/* Plant Builder 2D: AI agents that work offline on the running simulation.
   - Maintenance agent: learns how each motor normally behaves (current, winding temperature, vibration per speed),
     then warns on unusual values or rising trends and estimates the minutes left until a limit.
   - Troubleshooting agent: explains faults and finds stuck stations, blocked conveyors and missing commands.
   - PID tuning agent: step test on a copy of the plant, fits a model and suggests PI settings, then checks them.
   - Electrical agent: motor protection, fuse, cable and I/O module estimates from the plant.
   - PLC test agent: runs test cases (start, stop, emergency stop, drive faults, production) against the program
     that runs the plant (built-in logic or your PLC) and writes a report.
   An optional cloud assistant (the user's own API key, in the Windows app) can call these agents as tools. */
(function (root) {
'use strict';
const PB = root.PB;
const RAW = 27648;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fx = (v, d) => (Math.round(v * Math.pow(10, d)) / Math.pow(10, d)).toFixed(d);

/* ---------- maintenance agent ---------- */
const LIM = { vib: 7.1, T: 130, warnVib: 4.5, warnT: 110 };   // ISO 10816 class II "unsatisfactory" and a winding limit for class F
const BINS = 5;
/* what an agent says: one reason code (signal Msg) with its text, the same for the PLC, the HMI and Plant Builder */
const MSG = ['OK', 'Learning', 'Slower than normal', 'Stuck: no feedback', 'Vibration', 'Temperature', 'Current', 'Drive fault',
  'No running feedback', 'Running dry', 'Nearly full', 'Nearly empty', 'Signal does not change', 'Axis fault', 'Conveyor blocked', 'Suction tank low', 'Unusual behaviour'];
/* the reasons each kind of device can have (the HMI shows these lines on the agent's faceplate) */
const MSGS = { motor: [4, 5, 6, 16, 7], cycle: [2, 3], axis: [2, 3, 13], pump: [8, 9, 15], lane: [14], tank: [10, 11], sensor: [12] };
/* the code an agent reports: its first reason while it warns, else Learning or OK */
const msgOf = (M) => (M.warn || M.alarm ? (M.codes && M.codes[0]) || 16 : M.learned ? 0 : 1);
function newModel() {
  const b = () => ({ n: 0, m: 0, s: 0 });
  return { tLearn: 0, bins: Array.from({ length: BINS }, () => ({ vib: b(), T: b(), cur: b() })), hist: [], acc: 0, z: 0, health: 100, warn: false, alarm: false, rul: 32767, why: '', learned: false };
}
const add = (st, x) => { st.n++; const d = x - st.m; st.m += d / st.n; st.s += d * (x - st.m); };
const sd = (st) => (st.n > 1 ? Math.sqrt(st.s / (st.n - 1)) : 0);
function slope(pts, key) {
  if (pts.length < 8) return 0;
  let sx = 0, sy = 0, sxx = 0, sxy = 0; const n = pts.length;
  for (const p of pts) { sx += p.t; sy += p[key]; sxx += p.t * p.t; sxy += p.t * p[key]; }
  const d = n * sxx - sx * sx; return d ? (n * sxy - sx * sy) / d : 0;
}
function observe(sim, dt) {
  const A = sim.ai || (sim.ai = { mon: {}, dev: {}, diag: {}, test: null, t: 0 }); if (!A.dev) A.dev = {};
  A.t += dt;
  for (const d of sim.drives || []) {
    if (d.mon === false) continue;
    const e = sim.es[d.id], M = A.mon[d.id] || (A.mon[d.id] = newModel());
    M.acc += dt; if (M.acc < 0.5) continue;
    const step = M.acc; M.acc = 0;
    const s = Math.abs(e.spd || 0), run = s > 0.05, In = d.amps || 7.5;
    const x = { vib: e.vib || 0, T: e.T == null ? 25 : e.T, cur: (e.cur || 0) / In };
    /* the trend only on a steady speed: a start or a new set point changes vibration and heat without wear */
    if (M.lastS == null || Math.abs(s - M.lastS) > 0.03) { M.hist = []; M.lastS = s; }
    if (run && M.learned) M.hist.push({ t: A.t, vib: x.vib, T: x.T });
    while (M.hist.length && M.hist[0].t < A.t - 120) M.hist.shift();
    const learnFor = aiLearn(sim, d.id);
    const bin = M.bins[clamp(Math.floor(s * BINS), 0, BINS - 1)];
    /* learn while running and healthy; the first seconds after a start are skipped (motor still warming) */
    if (run && !e.code && M.tLearn < learnFor) { add(bin.vib, x.vib); add(bin.T, x.T); add(bin.cur, x.cur); M.tLearn += step; }
    M.learned = M.tLearn >= learnFor;
    let z = 0, why = [], codes = [];
    if (M.learned && run) {
      let b = bin;
      if (b.vib.n < 4) { let best = null, bd = 9; M.bins.forEach((c, i) => { if (c.vib.n >= 4 && Math.abs(i - Math.floor(s * BINS)) < bd) { bd = Math.abs(i - Math.floor(s * BINS)); best = c; } }); b = best || b; }
      if (b.vib.n >= 4) {
        /* temperature is slow and keeps rising for a while after learning, so it gets a wider band */
        /* the winding keeps warming up for minutes after a start, so temperature counts only when it is really hot */
        const zv = (x.vib - b.vib.m) / Math.max(sd(b.vib), 0.15), zt = x.T > 80 ? (x.T - b.T.m) / Math.max(sd(b.T), 8) : 0, zc = (x.cur - b.cur.m) / Math.max(sd(b.cur), 0.04);
        z = Math.max(zv, zt, zc);
        if (zv > 4) codes.push(4), why.push(`vibration ${fx(x.vib, 1)} mm/s, normal ${fx(b.vib.m, 1)}`);
        if (zt > 4) codes.push(5), why.push(`winding ${Math.round(x.T)} °C, normal ${Math.round(b.T.m)} °C`);
        if (zc > 4) codes.push(6), why.push(`current ${fx(x.cur * In, 1)} A, normal ${fx(b.cur.m * In, 1)} A`);
      }
    }
    const sv = slope(M.hist, 'vib') * 60, sT = slope(M.hist, 'T') * 60;   // per minute
    let rul = 32767;
    if (M.hist.length >= 30) {
      const rv = sv > 0.02 && x.vib < LIM.vib ? (LIM.vib - x.vib) / sv : Infinity, rt = sT > 0.3 && x.T > 80 && x.T < LIM.T ? (LIM.T - x.T) / sT : Infinity;
      const r = Math.min(rv, rt); if (isFinite(r)) rul = Math.round(clamp(r, 0, 32766));
      if (rv < 60) codes.push(4), why.push(`vibration rising ${fx(sv, 2)} mm/s per minute`);
      if (rt < 60) codes.push(5), why.push(`temperature rising ${fx(sT, 1)} °C per minute`);
    }
    /* health: 100 % in the normal range (vibration below 2.8 mm/s, ISO 10816 zone A/B; winding below 80 °C;
       current up to rated), falling towards the limits */
    const risk = Math.max((x.vib - 2.8) / (LIM.vib - 2.8), (x.T - 80) / (LIM.T - 80), (x.cur - 1.05) / (2.2 - 1.05), M.learned ? (z - 2) / 10 : 0);
    M.z = z; M.rul = rul; M.health = Math.round(100 * (1 - clamp(risk, 0, 1)));
    /* a tripped drive is not healthy even when it has cooled down: a broken bearing worst, a trip that a reset clears less */
    if (e.code) M.health = Math.min(M.health, e.code === 3 || e.code === 4 ? 10 : 40);
    M.alarm = !!e.code || x.vib >= LIM.vib || x.T >= LIM.T;
    M.warn = M.alarm || (M.learned && z > 4) || rul < 30 || x.vib > LIM.warnVib || x.T > LIM.warnT;
    /* above the warning limits without a learned reason: say which value */
    if (x.vib > LIM.warnVib && codes.indexOf(4) < 0) { codes.push(4); why.push(`vibration ${fx(x.vib, 1)} mm/s (limit ${LIM.vib})`); }
    if (x.T > LIM.warnT && codes.indexOf(5) < 0) { codes.push(5); why.push(`winding ${Math.round(x.T)} °C (limit ${LIM.T} °C)`); }
    if (e.code) { why.unshift(faultText(d, e.code)); codes.unshift(7); }
    M.why = why.join('; '); M.codes = codes; M.msg = msgOf(M);
  }
  /* Relearn from the PLC or the HMI ("maintenance done"): the device is repaired (practice wear) and learned again */
  A.rl = A.rl || {};
  for (const ag of sim.scene.els) {
    if (ag.type !== 'ai') continue;
    const v = !!sim.Q[ag.id + '_Relearn'];
    if (v && !A.rl[ag.id] && ag.target) maintain(sim, ag.target);
    A.rl[ag.id] = v;
  }
  diagTimers(sim, A, dt);
  devObserve(sim, A, dt);
  if (A.test) A.test.tick(sim, dt);
}

/* ---------- device agents: an "AI agent" element can watch any machine, station, valve, pump, robot, servo axis,
   conveyor, tank or sensor, not only a motor. Each kind has its own simple, explainable model:
   - cycle devices (stations, own machines, valves, robots): learns how long each action takes (command to its
     feedback), warns when it gets slower, estimates the minutes until it takes twice as long, alarms when the
     feedback does not come at all;
   - servo axis: move time against the ideal trapezoid, and its fault codes;
   - pump: no running feedback, dry running, minutes until its suction tank is empty;
   - conveyor: share of the running time it is blocked (products do not move);
   - tank: minutes until full or empty from the level trend;
   - sensor: products pass it but its signal does not change (stuck sensor or wire break).
   Signals to the PLC are the same for all: Health (%), Warn, Alarm, RUL (minutes), Learned. */
function watchKind(el) {
  if (!el) return '';
  if (el.type === 'drive') return 'motor';
  if (el.type === 'axis') return 'axis';
  if (el.type === 'tank') return 'tank';
  if (el.type === 'pump') return 'pump';
  if (PB.CAT[el.type] && PB.CAT[el.type].kind === 'lane') return 'lane';
  if ({ pe: 1, prox: 1, dist: 1, vision: 1, scale: 1, metal: 1 }[el.type]) return 'sensor';
  if (el.type === 'valve' || el.type === 'robot' || PB.stDef(el)) return 'cycle';
  return '';
}
const canWatch = (el) => !!watchKind(el);
/* the actions of a cycle device: when it works (command given, feedback not there yet) and when it is done */
function actionsOf(el) {
  const id = el.id, q = (Q, n) => !!Q[id + '_' + n], i = (I, n) => !!I[id + '_' + n];
  if (el.type === 'valve') {
    if (el.ctl === 'analog') return [{ n: 'stroke', work: (Q, I) => Math.abs((+Q[id + '_Set'] || 0) - (+I[id + '_Pos'] || 0)) > 1382, done: (Q, I) => Math.abs((+Q[id + '_Set'] || 0) - (+I[id + '_Pos'] || 0)) <= 553, norm: true }];
    return [{ n: 'opening', work: (Q, I) => q(Q, 'Open') && !i(I, 'ZSO'), done: (Q, I) => i(I, 'ZSO') }, { n: 'closing', work: (Q, I) => !q(Q, 'Open') && !i(I, 'ZSC'), done: (Q, I) => i(I, 'ZSC') }];
  }
  if (el.type === 'robot') return [{ n: 'cycle', work: (Q, I) => (q(Q, 'Start') || i(I, 'Busy')) && !i(I, 'Done'), done: (Q, I) => i(I, 'Done') }];
  const d = PB.stDef(el); if (!d) return [];
  if (d.kind === 'push') { const ext = d.ext || 'Ext'; return [{ n: 'stroke', work: (Q, I) => q(Q, d.cmd) && !i(I, ext), done: (Q, I) => i(I, ext) }]; }
  if (d.kind === 'press') { const dn = d.dn || 'Dn'; return [{ n: 'stroke', work: (Q, I) => q(Q, d.cmd) && !i(I, dn), done: (Q, I) => i(I, dn) }]; }
  const dn = d.done || 'Done';
  return [{ n: d.op || 'work', work: (Q, I) => q(Q, d.cmd) && i(I, 'Present') && !i(I, dn), done: (Q, I) => i(I, dn) }];
}
function newDev(kind) { return { kind, t: 0, acc: 0, health: 100, warn: false, alarm: false, rul: 32767, why: '', learned: false, act: {}, hist: [], tl: 0, blk: 0, run: 0, last: null }; }
const st0 = () => ({ n: 0, m: 0, s: 0 });
function devStep(sim, ag, tgt, M, dt) {
  const Q = sim.Q, I = sim.I, learnFor = ag.learn || 60, why = [], codes = [], say = (c, t) => { codes.push(c); why.push(t); };
  M.t += dt;
  let risk = 0, alarm = false, hard = false, warn = false, rul = 32767, rulWarn = 30;
  if (M.kind === 'cycle') {
    const acts = actionsOf(tgt);
    for (const a of acts) {
      const S = M.act[a.n] || (M.act[a.n] = { st: st0(), on: false, t: 0, dist: 1, r: [], last: 0 });
      const w = a.work(Q, I), dn = a.done(Q, I);
      if (!S.on && w) { S.on = true; S.t = 0; S.dist = a.norm ? Math.max(0.05, Math.abs((+Q[tgt.id + '_Set'] || 0) - (+I[tgt.id + '_Pos'] || 0)) / PB.RAW) : 1; }
      else if (S.on) {
        S.t += dt;
        if (dn) {
          const dur = S.t / S.dist; S.on = false; S.last = dur; S.stuck = false;
          if (!M.learned) add(S.st, dur);
          else { S.r.push({ t: M.t, r: dur / Math.max(1e-3, S.st.m) }); if (S.r.length > 20) S.r.shift(); }
        } else if (!w && !a.norm) S.on = false;   /* the command went away before the feedback: not a cycle (a control valve keeps moving to its set point) */
      }
      /* before anything is learned: an action that never gets its feedback within 20 s is an alarm too */
      if (S.on && (!M.learned || S.st.n < 2) && S.t > 20) S.stuck = true;
      if (S.stuck && (!M.learned || S.st.n < 2)) { hard = true; say(3, `${a.n}: no feedback after ${fx(S.t, 1)} s`); risk = 1; }
      if (!M.learned || S.st.n < 2) continue;
      const m = S.st.m, sdv = Math.max(sd(S.st), 0.03 * m, 0.02), lastR = S.r.length ? S.r[S.r.length - 1].r : 1;
      if (S.on && S.t / S.dist > 3 * m + 1) { S.stuck = true; S.st_t = S.t; }
      /* latched until the next good cycle: a stuck device stays an alarm even when the program stops commanding it */
      if (S.stuck) { hard = true; say(3, `${a.n}: no feedback after ${fx(S.on ? S.t : S.st_t, 1)} s (normal ${fx(m * S.dist, 1)} s)`); risk = Math.max(risk, 1); }
      else if (S.on) risk = Math.max(risk, (S.t / S.dist / m - 1.5) / 1.5);   /* a running cycle counts only when clearly late */
      if (S.r.length) {
        risk = Math.max(risk, (lastR - 1) / 1);
        if (lastR > 1.3 && S.last > m + 4 * sdv) { warn = true; say(2, `${a.n} ${fx(S.last, 2)} s, normal ${fx(m, 2)} s (${Math.round((lastR - 1) * 100)} % slower)`); }
        if (lastR >= 2) rul = 0;
        /* a trend needs at least 8 cycles over half a minute */
        else if (S.r.length >= 8 && S.r[S.r.length - 1].t - S.r[0].t >= 30) {
          const sl = slope(S.r.map((x) => ({ t: x.t, v: x.r })), 'v') * 60;   /* ratio per minute */
          if (sl > 0.002) { const left = Math.round((2 - lastR) / sl); rul = Math.min(rul, left); if (left < 30) say(2, `${a.n} gets slower: twice the normal time ${left < 1 ? 'within a minute' : `in about ${left} min`}`); }
        }
      }
    }
    M.learned = M.learned || (M.t >= learnFor && acts.every((a) => M.act[a.n] && M.act[a.n].st.n >= 2));
  } else if (M.kind === 'axis') {
    const e = sim.es[tgt.id], S = M.act.move || (M.act.move = { st: st0(), on: false, t: 0, ideal: 1, r: [], last: 0 });
    const busy = !!I[tgt.id + '_Busy'];
    if (!S.on && busy && e.mode === 'move') {
      const vs = Math.min(+Q[tgt.id + '_VelSet'] || tgt.vmax || 250, tgt.vmax || 250), acc = tgt.acc || 1000, dist = Math.abs(((+Q[tgt.id + '_PosSet'] || 0) / 100) - (e.ap || 0));
      S.ideal = dist > vs * vs / acc ? dist / vs + vs / acc : 2 * Math.sqrt(dist / acc); S.on = e.mode === 'move' && dist > 0.5; S.t = 0;
    } else if (S.on) { S.t += dt; if (!busy) { S.on = false; if (I[tgt.id + '_InPos']) { const r = S.t / Math.max(0.05, S.ideal); S.last = r; if (!M.learned) add(S.st, r); else { S.r.push({ t: M.t, r: r / Math.max(1e-3, S.st.m) }); if (S.r.length > 20) S.r.shift(); } } } }
    if (e.code) { hard = true; say(13, `axis fault ${e.code}`); risk = 1; }
    if (M.learned && S.r.length) { const lr = S.r[S.r.length - 1].r; risk = Math.max(risk, lr - 1); if (lr > 1.25) { warn = true; say(2, `moves take ${Math.round((lr - 1) * 100)} % longer than normal`); } }
    if (S.on && S.t > 3 * S.ideal * Math.max(1, S.st.m || 1) + 1) { hard = true; say(3, 'a move does not reach its position'); risk = 1; }
    M.learned = M.learned || (M.t >= learnFor && S.st.n >= 2);
  } else if (M.kind === 'pump') {
    const fb = !!I[tgt.id + '_FB'], run = !!Q[tgt.id + '_Run'], fr = tgt.from ? sim.tankFrac(tgt.from) : null;
    M.nofb = run && !fb ? (M.nofb || 0) + dt : 0;
    rulWarn = 5;
    if (M.nofb > 2) { hard = true; say(8, `Run is on for ${Math.round(M.nofb)} s, no running feedback`); risk = 1; }
    if (fb && fr != null && fr < 0.02) { hard = true; rul = 0; say(9, `runs dry: suction tank ${tgt.from} is empty`); risk = 1; }
    if (fr != null) { M.hist.push({ t: M.t, v: fr }); while (M.hist.length && M.hist[0].t < M.t - 20) M.hist.shift(); const sl = slope(M.hist, 'v') * 60; if (fb && sl < -1e-4 && fr > 0.02) { rul = Math.round((fr - 0.02) / -sl); if (rul < 5) { warn = true; say(15, `suction tank ${tgt.from} empty ${rul < 1 ? 'within a minute' : `in about ${rul} min`}`); } risk = Math.max(risk, clamp(1 - rul / 30, 0, 1) * 0.6); } }
    M.learned = M.t >= Math.min(learnFor, 10);
  } else if (M.kind === 'lane') {
    const L = (sim.lanes || []).find((x) => x.id === tgt.id), D = sim.ai.diag[tgt.id];
    const run = !!Q[tgt.id + '_Run'];
    M.hist.push({ t: M.t, dt, run, blk: run && !!(D && D.still > 2) }); while (M.hist.length && M.hist[0].t < M.t - 120) M.hist.shift();
    let rn = 0, bk = 0; for (const h of M.hist) { if (h.run) rn += h.dt; if (h.blk) bk += h.dt; }
    const frac = rn > 5 ? bk / rn : 0;
    risk = frac; if (run && D && D.still > 10) { warn = true; say(14, `runs, but the products have not moved for ${Math.round(D.still)} s`); }
    if (run && D && D.still > 30) { hard = true; risk = 1; }
    if (frac > 0.3) { warn = true; say(14, `blocked ${Math.round(frac * 100)} % of the running time in the last 2 min`); }
    if (!L) why.push('not a conveyor of this plant');
    M.learned = M.t >= Math.min(learnFor, 10);
  } else if (M.kind === 'tank') {
    const fr = sim.tankFrac(tgt.id) || 0; rulWarn = 5;
    M.hist.push({ t: M.t, v: fr }); while (M.hist.length && M.hist[0].t < M.t - 20) M.hist.shift();
    const sl = slope(M.hist, 'v') * 60;
    if (sl > 1e-3 && fr < 0.99) rul = Math.round((0.99 - fr) / sl); else if (sl < -1e-3 && fr > 0.01) rul = Math.round((fr - 0.01) / -sl);
    if (fr >= 0.99 || fr <= 0.01) { hard = true; rul = 0; say(fr >= 0.99 ? 10 : 11, fr >= 0.99 ? 'full: it can overflow' : 'empty'); }
    else if (fr > 0.97 || fr < 0.03) { warn = true; say(fr > 0.5 ? 10 : 11, `level ${Math.round(fr * 100)} %`); }
    if (rul < 5) { warn = true; say(sl > 0 ? 10 : 11, `${sl > 0 ? 'full' : 'empty'} ${rul < 1 ? 'within a minute' : `in about ${rul} min`}`); }
    /* a full or empty tank is a process state, not wear: Health stays 100 %, Warn, Alarm and RUL tell the state */
    M.learned = M.t >= Math.min(learnFor, 20);
  } else if (M.kind === 'sensor') {
    const a = sim.att[tgt.id], L = a && a.lane, mine = (sim.sig || []).filter((x) => x.el === tgt && x.d === 'I');
    const sig = mine.find((x) => x.n === 'Out') || mine.find((x) => x.n === 'Ready') || mine[0], v = sig ? sim.I[sig.tag] : null;
    /* only products this sensor should see count: an inductive sensor sees metal, a metal detector only contaminated products */
    const expect = (pr) => tgt.type === 'prox' ? tgt.sense === 'capacitive' || PB.METAL(pr) : tgt.type === 'metal' ? !!pr.bad
      : tgt.type === 'dist' && tgt.out !== 'analog' ? (PB.PRODUCTS[pr.t] ? PB.PRODUCTS[pr.t].h * PB.MM : 0) > (tgt.mount || 400) - (tgt.sp || 300)
      : !(tgt.type === 'vision' && tgt.trig === 'ext');
    if (M.last !== null && v !== M.last) { M.pass = 0; M.chg = (M.chg || 0) + 1; }
    M.last = v;
    if (L) {
      const pos = {}; for (const pr of L.prods) pos[pr.id] = pr.s;
      if (M.pos) for (const pr of L.prods) { const o = M.pos[pr.id]; if (o != null && ((o < a.s && pr.s >= a.s) || (o > a.s && pr.s <= a.s)) && expect(pr)) M.pass = (M.pass || 0) + 1; }
      M.pos = pos;
    }
    if ((M.pass || 0) >= 3) { hard = true; risk = 1; say(12, `${M.pass} products passed, but ${sig ? sig.tag : 'its signal'} did not change (stuck sensor or wire break)`); }
    else if ((M.pass || 0) >= 2) { warn = true; risk = 0.6; say(12, `2 products passed without a change of ${sig ? sig.tag : 'its signal'}`); }
    M.learned = M.t >= Math.min(learnFor, 5);
  }
  /* while learning only hard findings count (faults, missing feedback); slower-than-normal needs the learned normal */
  if (!M.learned) { warn = false; if (!hard) risk = 0; if (rulWarn > 5) rul = 32767; }
  alarm = alarm || hard;
  M.alarm = alarm; M.warn = warn || alarm || rul < rulWarn; M.rul = rul;
  M.health = Math.round(100 * (1 - clamp(risk, 0, 1))); if (alarm) M.health = Math.min(M.health, 15);
  M.why = why.join('; '); M.codes = codes; M.msg = msgOf(M);
}
function devObserve(sim, A, dt) {
  for (const ag of sim.scene.els) {
    if (ag.type !== 'ai' || !ag.target) continue;
    const tgt = sim.scene.els.find((e) => e.id === ag.target), kind = watchKind(tgt);
    if (!kind || kind === 'motor') continue;
    const M = A.dev[ag.id] && A.dev[ag.id].kind === kind && A.dev[ag.id].tid === tgt.id ? A.dev[ag.id] : (A.dev[ag.id] = Object.assign(newDev(kind), { tid: tgt.id }));
    devStep(sim, ag, tgt, M, dt);
  }
}
/* the model an AI agent element reports: the motor model, or its own device model */
function modelOf(sim, ag) {
  if (!sim.ai || !ag) return null;
  const tgt = sim.scene.els.find((e) => e.id === ag.target);
  if (tgt && tgt.type === 'drive') { const M = sim.ai.mon[tgt.id]; return M ? Object.assign({ kind: 'motor' }, M) : null; }
  const M = sim.ai.dev[ag.id];
  return M && tgt && M.tid === tgt.id && M.kind === watchKind(tgt) ? M : null;
}
function aiLearn(sim, id) { for (const el of sim.scene.els) if (el.type === 'ai' && el.target === id) return el.learn || 60; return 60; }
function readSig(sim, el, n) {
  const M = modelOf(sim, el);
  if (!M) return n === 'Health' ? 100 : n === 'RUL' ? 32767 : n === 'Msg' ? 1 : false;
  switch (n) { case 'Health': return M.health; case 'Warn': return M.warn; case 'Alarm': return M.alarm; case 'RUL': return M.rul; case 'Learned': return M.learned; case 'Msg': return M.msg == null ? msgOf(M) : M.msg; }
  return false;
}
/* maintenance done: repair the practice wear of the device and learn it again */
function maintain(sim, id) { if (sim.repair) sim.repair(id); relearn(sim, id); }
const msgText = (c) => MSG[c] || '';
function relearn(sim, id) { if (!sim.ai) return; for (const k of Object.keys(sim.ai.mon)) if (!id || k === id) sim.ai.mon[k] = newModel(); for (const k of Object.keys(sim.ai.dev || {})) if (!id || k === id || sim.ai.dev[k].tid === id) delete sim.ai.dev[k]; }

/* ---------- troubleshooting agent ---------- */
const DRV_FAULT = {
  1: ['overcurrent', 'The motor took more than 2.2 x rated current for a second: blocked or overloaded machine, or a too short ramp.', 'Check the mechanics and the load, make the ramp longer, then reset the fault.'],
  2: ['motor overtemperature', 'The winding passed 140 °C: overload for a long time, poor cooling, or running slowly with a high load.', 'Let it cool below 110 °C, reduce the load, then reset.'],
  3: ['bearing damage', 'Vibration grew until the bearing failed. A reset does not help.', 'Replace the bearing (Reset of the plant), and use the vibration trend to plan this before it fails.'],
  4: ['encoder', 'The encoder signal is missing; vector control with encoder cannot run without it. A reset does not help while the encoder is broken.', 'Check the encoder cable, the shield and the encoder; to keep running meanwhile, switch the drive to sensorless vector or V/f.'],
};
const AX_FAULT = {
  1: ['target outside the stroke', 'PosSet was outside 0..length.', 'Limit PosSet in your program, then reset.'],
  2: ['start without homing', 'A move was started before the axis knew its position.', 'Home first (Home, wait for Homed), then start.'],
  3: ['following error', 'The axis could not follow its set position: something blocks it.', 'Remove the obstacle, reset, and home again if needed.'],
};
function faultText(d, code) { const f = DRV_FAULT[code]; return f ? `fault ${code}: ${f[0]}` : `fault ${code}`; }
function diagTimers(sim, A, dt) {
  const D = A.diag;
  for (const st of sim.stations || []) {
    const e = sim.es[st.id], k = st.id, d = D[k] || (D[k] = { wait: 0, busy: 0, prog: -1 });
    const d2 = PB.ST[st.type];
    const cmd = d2 && d2.cmd ? !!sim.Q[st.id + '_' + d2.cmd] : false;
    d.wait = e.present && !cmd && e.pref && !doneFor(e.pref, d2) ? d.wait + dt : 0;
    const prog = e.pref ? (e.pref.prog || 0) + (e.pref.fill || 0) + e.pref.st : -1;
    d.busy = e.present && cmd && prog === d.prog ? d.busy + dt : 0; d.prog = prog;
  }
  for (const L of sim.lanes || []) {
    const d = D[L.id] || (D[L.id] = { still: 0, sum: -1 });
    const sum = L.prods.reduce((a, p) => a + p.s, 0);
    d.still = sim.Q[L.id + '_Run'] && L.prods.length && Math.abs(sum - d.sum) < 0.01 ? d.still + dt : 0; d.sum = sum;
  }
}
function doneFor(p, d) { if (!d || !d.op || !PB.PRODUCTS[p.t]) return true; const o = PB.OPS[d.op]; return PB.PRODUCTS[p.t].ops.indexOf(d.op) < 0 || p.st >= o[1]; }
function diagnose(sim) {
  const out = [], A = sim.ai || { mon: {}, diag: {} }, D = A.diag || {};
  const f = (sev, el, text, fix) => out.push({ sev, el, text, fix: fix || '' });
  if (sim.mode === 'plc' && !sim.linked) f('alarm', '', 'Logic is PLC, but no PLC is connected: every output stays off.', 'I/O tab: choose the driver and Connect (or use Logic: Built-in).');
  const pnl = sim.panel && sim.es[sim.panel.id];
  if (pnl && pnl.estop) f('warn', sim.panel.id, 'The emergency stop is pressed: the line cannot run.', 'Release the E-stop (click it again) and press Start.');
  for (const d of sim.drives || []) {
    const e = sim.es[d.id], M = A.mon && A.mon[d.id];
    if (e.code) { const t = DRV_FAULT[e.code] || ['fault', '', '']; f('alarm', d.id, `${d.label || d.id}: ${d.drive === 'dol' ? 'motor protection tripped' : 'drive fault ' + e.code} (${t[0]}). ${t[1]}`, t[2]); }
    else if (M && M.warn) f('warn', d.id, `${d.label || d.id}: maintenance warning, health ${M.health} %. ${M.why ? M.why.replace(/\.?$/, '.') : ''}${M.rul < 32767 ? ` About ${M.rul} min until a limit.` : ''}`, 'Plan maintenance; look at the bearing, the load and the cooling.');
    else if (M && !M.learned && (sim.ai && sim.ai.t > 1)) f('info', d.id, `${d.label || d.id}: the maintenance agent is still learning normal behaviour (${Math.round(M.tLearn)} of ${aiLearn(sim, d.id)} s running).`);
    if (sim.Q[d.id + '_Run'] && d.drive !== 'dol' && !(+sim.Q[d.id + '_Speed'] > 0) && !e.code) f('warn', d.id, `${d.label || d.id}: Run is on but the speed set point is 0, so the motor does not turn.`, `Write a speed to ${d.id}_Speed (0..27648).`);
    if (d.wear && d.wear !== 'none') f('info', d.id, `${d.label || d.id}: a practice fault is set (${d.wear}).`);
  }
  for (const x of sim.axes || []) {
    const e = sim.es[x.id];
    if (e.code) { const t = AX_FAULT[e.code] || ['fault', '', '']; f('alarm', x.id, `${x.label || x.id}: axis fault ${e.code} (${t[0]}). ${t[1]}`, t[2]); }
    else if (sim.Q[x.id + '_Start'] && !e.homed) f('warn', x.id, `${x.label || x.id}: Start is on, but the axis is not homed.`, 'Home the axis first.');
    else if (!sim.Q[x.id + '_Enable'] && (sim.Q[x.id + '_Start'] || sim.Q[x.id + '_Home'])) f('warn', x.id, `${x.label || x.id}: commands come, but Enable is off.`, `Set ${x.id}_Enable.`);
  }
  for (const st of sim.stations || []) {
    const d = D[st.id], e = sim.es[st.id], d2 = PB.ST[st.type]; if (!d || !d2) continue;
    if (d.wait > 8) f('warn', st.id, `${st.id}: a product waits for ${Math.round(d.wait)} s, but ${st.id}_${d2.cmd} stays 0.`, `Your program should set ${st.id}_${d2.cmd} while ${st.id}_Present is 1 and the product is not done.`);
    if (d.busy > 6) {
      if (st.type === 'sealer' && e.temp < (st.temp || 180) * 0.9) f('warn', st.id, `${st.id}: Seal is on, but the jaws are only ${Math.round(e.temp)} °C (need ${Math.round((st.temp || 180) * 0.9)} °C).`, 'Wait for the temperature before sealing.');
      else if (st.type === 'filler' && st.tank && sim.tankFrac(st.tank) <= 0.001) f('warn', st.id, `${st.id}: fills, but its tank ${st.tank} is empty.`, 'Fill the tank.');
      else if (d2.kind !== 'press' && d2.kind !== 'push') f('warn', st.id, `${st.id}: ${d2.cmd} is on for ${Math.round(d.busy)} s, but the product does not change.`, 'Check that this product type needs this station.');
    }
  }
  for (const L of sim.lanes || []) {
    const d = D[L.id];
    if (d && d.still > 10) f('warn', L.id, `${L.id}: runs, but its products have not moved for ${Math.round(d.still)} s (a closed stopper or a full conveyor after it).`, 'Look at the stoppers on this conveyor and the conveyor it feeds.');
    if (L.el.drv === 'vfd' && sim.Q[L.id + '_Run'] && !(+sim.Q[L.id + '_Speed'] > 0)) f('warn', L.id, `${L.id}: Run is on but the belt speed set point is 0.`, `Write ${L.id}_Speed.`);
  }
  for (const el of sim.scene.els) {
    if (el.fault && el.fault !== 'none') f('info', el.id, `${el.id}: a practice sensor fault is set (${el.fault}).`);
    if (el.type === 'tank') { const fr = sim.tankFrac(el.id); if (fr != null && fr > 0.97) f('warn', el.id, `${el.id}: almost full (${Math.round(fr * 100)} %).`); else if (fr != null && fr < 0.02) f('info', el.id, `${el.id}: empty.`); }
  }
  if (sim.stats && sim.stats.badOut) f('warn', '', `${sim.stats.badOut} defective product(s) reached an exit.`, 'Reject them before the exit (camera or detector, then pusher).');
  const rank = { alarm: 0, warn: 1, info: 2 };
  out.sort((a, b) => rank[a.sev] - rank[b.sev]);
  if (!out.length) out.push({ sev: 'ok', el: '', text: 'Nothing unusual found.', fix: '' });
  return out;
}

/* ---------- PID tuning agent (step test on a copy of the plant) ---------- */
function analogSignals(scene) {
  const all = PB.allSignals(scene), act = [], meas = [];
  for (const s of all) if (s.t !== 'Bool') (s.d === 'Q' ? act : meas).push(s.tag);
  return { act, meas };
}
function tune(scene, act, meas, opt) {
  opt = opt || {};
  const sim = new PB.Sim(JSON.parse(JSON.stringify(scene)), 11); sim.mode = 'manual';
  const dt = 0.1, u0 = opt.u0 == null ? 0.4 : opt.u0, u1 = opt.u1 == null ? 0.6 : opt.u1, sig = PB.allSignals(sim.scene);
  const sAct = sig.find((s) => s.tag === act), sMeas = sig.find((s) => s.tag === meas);
  if (!sAct || !sMeas) return { ok: false, error: 'Choose an analog output and an analog input of this plant.' };
  const base = opt.hold || {};
  for (const k in base) sim.Q[k] = base[k];
  /* keep everything that the loop needs switched on (pumps, drives) as the user set it in "hold" */
  const y = () => +sim.I[meas] || 0, setU = (u) => { sim.Q[act] = Math.round(u * RAW); };
  const run = (sec, f) => { for (let t = 0; t < sec; t += dt) { if (f) f(); sim.step(dt); } };
  setU(u0);
  /* wait until steady: change below 0.2 % of the span over 20 s, at most 600 s */
  let prev = y(), t0 = 0;
  for (; t0 < 600; t0 += 20) { run(20); const v = y(); if (Math.abs(v - prev) < RAW * 0.002) break; prev = v; }
  const y0 = y(), pts = [];
  setU(u1);
  let tt = 0;
  for (; tt < (opt.max || 900); tt += dt) { sim.step(dt); pts.push({ t: tt + dt, y: y() }); if (tt > 30 && tt % 10 < dt) { const n = pts.length, a = pts[n - 1].y, b = pts[Math.max(0, n - 200)].y; if (Math.abs(a - b) < RAW * 0.001 && Math.abs(a - y0) > RAW * 0.005) break; } }
  const dy = pts[pts.length - 1].y - y0, du = (u1 - u0) * RAW;
  if (Math.abs(dy) < RAW * 0.002) return { ok: false, error: `${meas} did not react to ${act}. Switch on what the loop needs (pump, valve, drive) and try again.` };
  /* integrating process (a level that keeps rising): slope at the end is still large */
  const n = pts.length, tail = pts.slice(Math.floor(n * 0.7));
  const sl = (tail[tail.length - 1].y - tail[0].y) / Math.max(dt, tail[tail.length - 1].t - tail[0].t);
  const integrating = Math.abs(sl) * 60 > Math.abs(dy) * 0.15 && n * dt > 60;
  let K, T, L, Kc, Ti, model;
  if (integrating) {
    const Kv = sl / du;   // measurement change per second per output count
    const iDead = pts.findIndex((p) => Math.abs(p.y - y0) > Math.abs(dy) * 0.02); L = iDead > 0 ? pts[iDead].t : dt;
    const tc = Math.max(L, opt.tc || 10); Kc = 1 / (Kv * (tc + L)); Ti = 4 * (tc + L);
    model = `integrating: ${fx(Kv * RAW * 60 / RAW * 100, 2)} % per minute per % output, dead time ${fx(L, 1)} s`;
    K = Kv; T = 0;
  } else {
    K = dy / du;
    const at = (fr) => { const v = y0 + fr * dy; const i = pts.findIndex((p) => (dy > 0 ? p.y >= v : p.y <= v)); return i >= 0 ? pts[i].t : pts[n - 1].t; };
    const t28 = at(0.283), t63 = at(0.632);
    T = Math.max(dt, 1.5 * (t63 - t28)); L = Math.max(0, t63 - T);
    const tc = Math.max(L, opt.tc || T);   // SIMC with a smooth closed loop (tc = T): robust also for ramps and limits
    Kc = T / (K * (tc + L)); Ti = Math.min(T, 4 * (tc + L));
    model = `first order: gain ${fx(K, 3)}, time constant ${fx(T, 1)} s, dead time ${fx(L, 1)} s`;
  }
  /* check: closed loop on a fresh copy, set point step of 10 % of the span */
  const chk = new PB.Sim(JSON.parse(JSON.stringify(scene)), 11); chk.mode = 'manual';
  for (const k in base) chk.Q[k] = base[k];
  chk.Q[act] = Math.round(u0 * RAW);
  for (let t = 0; t < Math.max(60, t0 + 20); t += dt) chk.step(dt);
  const ys = +chk.I[meas] || 0, sp = ys + RAW * 0.1 * Math.sign(dy || 1);
  let I = u0 * RAW, peak = ys, tSet = null, trace = [];
  const span = Math.abs(sp - ys);
  for (let t = 0; t < Math.max(120, (integrating ? Ti : T + L) * 8); t += dt) {
    const yv = +chk.I[meas] || 0, e = sp - yv;
    I = clamp(I + Kc * dt / Ti * e, 0, RAW);
    chk.Q[act] = Math.round(clamp(Kc * e + I, 0, RAW));
    chk.step(dt);
    peak = dy > 0 ? Math.max(peak, yv) : Math.min(peak, yv);
    if (Math.abs(e) > span * 0.05) tSet = null; else if (tSet == null) tSet = t;
    if (trace.length < 400 && Math.round(t / dt) % 5 === 0) trace.push([+t.toFixed(1), Math.round(yv)]);
  }
  const over = Math.max(0, (Math.abs(peak - ys) - span) / span * 100);
  const yr = RAW, gainPct = Kc;   // both signals 0..27648, so the gain is the same in % per %
  return {
    ok: true, act, meas, integrating, model, K, T, L, Kc, Ti, Kp_pct: gainPct, overshoot: over, settle: tSet, y0, dy, u0, u1, trace,
    text: `Model ${model}. Suggested PI: gain ${fx(Kc, 3)} (output % per measurement %), Ti ${fx(Ti, 1)} s, Td 0. ` +
      `Check on a copy of the plant: overshoot ${fx(over, 0)} %, settles within 5 % in ${tSet == null ? 'more than the test time' : fx(tSet, 0) + ' s'}. ` +
      `For PID_Compact: Gain = ${fx(Kc * yr / RAW, 3)}, Ti = ${fx(Ti, 1)} s, Td = 0 (with input and output both scaled 0..100 %).`,
  };
}

/* ---------- electrical agent ---------- */
const CABLE = [[1.5, 16], [2.5, 22], [4, 30], [6, 38], [10, 52], [16, 69], [25, 90], [35, 111], [50, 133], [70, 168], [95, 201], [120, 232]];
const FUSE = [2, 4, 6, 10, 13, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250];
function electrical(scene) {
  const rows = [], all = PB.allSignals(scene);
  for (const d of scene.els.filter((e) => e.type === 'drive')) {
    const In = d.amps || 7.5, vfd = d.drive !== 'dol', P = Math.sqrt(3) * 400 * In * 0.85 * 0.9 / 1000;
    const Ifeed = vfd ? In * 1.1 : In, fuse = FUSE.find((v) => v >= (vfd ? 1.25 : 1.6) * In) || FUSE[FUSE.length - 1];
    const cab = (CABLE.find((c) => c[1] >= fuse) || CABLE[CABLE.length - 1])[0];
    rows.push({ id: d.id, label: d.label || d.id, In, P: fx(P, 1), start: vfd ? 'frequency converter' : 'direct on line',
      protect: vfd ? `drive's own motor protection set to ${fx(In, 1)} A` : `motor circuit breaker set to ${fx(In, 1)} A (class 10)`,
      fuse: vfd ? `${fuse} A gG fuses or a breaker for the drive input` : `${fuse} A (or the breaker's own short-circuit protection)`,
      cable: `${cab} mm² Cu${vfd ? ', shielded motor cable, shield on both ends' : ''}`, contactor: vfd ? 'mains contactor optional (safety: STO)' : `contactor AC-3 at least ${fx(Math.ceil(In), 0)} A` });
  }
  const n = { DI: 0, DQ: 0, AI: 0, AQ: 0, DInt: 0 };
  for (const s of all) { if (s.t === 'Bool') n[s.d === 'I' ? 'DI' : 'DQ']++; else if (s.t === 'DInt' && s.d === 'I') n.DInt++; else n[s.d === 'I' ? 'AI' : 'AQ']++; }
  const mods = { DI: Math.ceil(n.DI / 16), DQ: Math.ceil(n.DQ / 16), AI: Math.ceil(n.AI / 8), AQ: Math.ceil(n.AQ / 4) };
  return { rows, io: n, mods, note: 'Estimates for 400 V, cos φ 0.85, η 0.9, copper cable laid on a wall (IEC 60364-5-52, method C). Check with the motor plate, the drive manual and the local rules before you build.' };
}

/* ---------- PLC test agent ---------- */
function* tests(sim, rep) {
  const lanes = () => (sim.lanes || []).map((L) => L.id + '_Run');
  const motors = () => lanes().concat((sim.drives || []).map((d) => d.id + '_Run'), sim.scene.els.filter((e) => e.type === 'pump' || e.type === 'fan').map((e) => e.id + '_Run'));
  const anyOn = (tags) => tags.some((t) => !!sim.Q[t]), allOff = (tags) => tags.every((t) => !sim.Q[t]);
  const pnl = sim.panel;
  const wait = function* (sec, cond) { let t = 0; while (t < sec) { if (cond && cond()) return t; t += yield; } return cond ? null : t; };
  const res = (name, ok, detail) => rep.push({ name, ok, detail });
  if (!pnl) { res('Operator panel', null, 'No operator panel in the plant: start, stop and emergency stop tests are skipped.'); }
  else {
    const e = sim.es[pnl.id];
    if (e.estop) sim.press(pnl.id, 'EStop', true);
    sim.press(pnl.id, 'Start', true); yield* wait(0.4); sim.press(pnl.id, 'Start', false);
    const t1 = yield* wait(3, () => anyOn(motors()));
    res('Start button starts the line', t1 != null, t1 != null ? `a motor started after ${fx(t1 + 0.4, 1)} s` : 'no conveyor, motor, pump or fan started within 3 s');
    yield* wait(3);
    sim.press(pnl.id, 'Stop', true); yield* wait(0.4); sim.press(pnl.id, 'Stop', false);
    const t2 = yield* wait(2, () => allOff(lanes()));
    res('Stop button stops the conveyors', t2 != null, t2 != null ? `stopped after ${fx(t2 + 0.4, 1)} s` : `still running: ${lanes().filter((t) => sim.Q[t]).join(', ')}`);
    sim.press(pnl.id, 'Start', true); yield* wait(0.4); sim.press(pnl.id, 'Start', false); yield* wait(3);
    sim.press(pnl.id, 'EStop', true);
    const t3 = yield* wait(1, () => allOff(motors()));
    res('Emergency stop switches every motor off within 1 s', t3 != null, t3 != null ? `all off after ${fx(t3, 2)} s` : `still on: ${motors().filter((t) => sim.Q[t]).join(', ')}`);
    yield* wait(1); sim.press(pnl.id, 'EStop', true);
    sim.press(pnl.id, 'Start', true); yield* wait(0.4); sim.press(pnl.id, 'Start', false);
    const t4 = yield* wait(3, () => anyOn(motors()));
    res('Restart after the emergency stop', t4 != null, t4 != null ? 'the line runs again after release and Start' : 'the line did not start again');
  }
  for (const d of sim.drives || []) {
    const e = sim.es[d.id];
    yield* wait(3);
    if (!sim.Q[d.id + '_Run']) { res(`${d.id}: reaction to a drive fault`, null, 'skipped: the drive is not running'); continue; }
    e.code = 1;
    const t = yield* wait(2, () => !sim.Q[d.id + '_Run']);
    res(`${d.id}: Run goes off when the drive faults`, t != null, t != null ? `after ${fx(t, 1)} s` : 'Run stayed on for 2 s with a faulted drive');
    e.code = 0; e.oc = 0; yield* wait(1);
  }
  const s0 = Object.assign({}, sim.stats);
  if (pnl) { sim.press(pnl.id, 'Start', true); yield* wait(0.4); sim.press(pnl.id, 'Start', false); }
  yield* wait(60);
  const out = sim.stats.out - s0.out, bad = (sim.stats.badOut || 0) - (s0.badOut || 0), made = sim.stats.made - s0.made;
  res('Production for 60 s', out > 0, `made ${made}, out ${out}, rejected ${sim.stats.rej - s0.rej}`);
  const hasReject = sim.scene.els.some((e) => e.type === 'pusher');
  if (hasReject) res('No defective product reaches an exit', bad === 0, bad ? `${bad} defective product(s) went out` : 'all defective products were rejected');
  const stuck = diagnose(sim).filter((x) => x.sev === 'warn' && /waits|has not moved/.test(x.text));
  res('No station or conveyor stuck', !stuck.length, stuck.length ? stuck.map((x) => x.text).join(' ') : 'nothing stuck');
}
class Tester {
  constructor(sim) { this.rep = []; this.g = tests(sim, this.rep); this.done = false; this.g.next(); this.t = 0; }
  tick(sim, dt) { if (this.done) return; this.t += dt; const r = this.g.next(dt); if (r.done) { this.done = true; if (this.onDone) this.onDone(this.rep); } }
}
function runTests(sim, onDone) { if (!sim.ai) observe(sim, 0); const T = new Tester(sim); T.onDone = onDone; sim.ai.test = T; return T; }
function report(rep, sim) {
  const L = [`# PLC test report: ${sim.scene.name || 'plant'}`, '', `Logic: ${sim.mode === 'plc' ? 'PLC' : sim.mode === 'local' ? 'built-in' : sim.mode}, ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`, ''];
  for (const r of rep) L.push(`- ${r.ok === true ? 'PASS' : r.ok === false ? 'FAIL' : 'SKIP'}  ${r.name}: ${r.detail}`);
  const p = rep.filter((r) => r.ok === true).length, f = rep.filter((r) => r.ok === false).length;
  L.push('', `${p} passed, ${f} failed, ${rep.length - p - f} skipped.`);
  return L.join('\n');
}

/* ---------- state summary for the cloud assistant ---------- */
function snapshot(sim) {
  const s = { plant: sim.scene.name, logic: sim.mode, time_s: Math.round(sim.t), stats: sim.stats, motors: [], axes: [], findings: diagnose(sim).slice(0, 20) };
  for (const d of sim.drives || []) { const e = sim.es[d.id], M = sim.ai && sim.ai.mon[d.id]; s.motors.push({ id: d.id, name: d.label, type: d.drive, control: d.drive === 'dol' ? 'contactor' : e.ctl || d.ctl || 'vf', rpm: Math.round(Math.abs(e.spd || 0) * (d.rpm || 1450)), torque_pct: Math.round((e.trq || 0) * 100), current_A: +fx(e.cur || 0, 1), temp_C: Math.round(e.T || 25), vib_mm_s: +fx(e.vib || 0, 2), fault: e.code || 0, health: M ? M.health : null, rul_min: M ? M.rul : null }); }
  for (const x of sim.axes || []) { const e = sim.es[x.id]; s.axes.push({ id: x.id, pos_mm: +fx(e.ap || 0, 2), homed: !!e.homed, busy: !!e.mode, fault: e.code || 0 }); }
  s.device_agents = sim.scene.els.filter((e) => e.type === 'ai' && e.target).map((e) => { const M = modelOf(sim, e); return { id: e.id, watches: e.target, health: M ? M.health : null, state: !M ? 'not started' : M.alarm ? 'alarm' : M.warn ? 'warning' : M.learned ? 'normal' : 'learning', reason: (M && M.why) || '', minutes_left: M && M.rul < 32767 ? M.rul : null }; });
  return s;
}
const TOOLS = [
  { name: 'plant_state', description: 'Current state of the simulated plant: production counters, motors with current, temperature, vibration, faults and health, servo axes, and the troubleshooting findings and what the device agents report.', input_schema: { type: 'object', properties: {} } },
  { name: 'signals', description: 'PLC signals of the plant with their address, type, meaning and current value. Optional filter by element id or text.', input_schema: { type: 'object', properties: { filter: { type: 'string' } } } },
  { name: 'tune_loop', description: 'Step test on a copy of the plant between an analog output and an analog input, returns a model and PI settings.', input_schema: { type: 'object', properties: { output: { type: 'string', description: 'analog output tag, e.g. XV1_Set' }, input: { type: 'string', description: 'analog input tag, e.g. LT1_Val' } }, required: ['output', 'input'] } },
  { name: 'electrical', description: 'Motor protection, fuse and cable estimates and I/O module count for the plant.', input_schema: { type: 'object', properties: {} } },
];

PB.AI = { observe, readSig, relearn, maintain, MSG, MSGS, msgText, watchKind, canWatch, modelOf, diagnose, tune, analogSignals, electrical, runTests, report, snapshot, TOOLS, LIM };
})(typeof window !== 'undefined' ? window : globalThis);

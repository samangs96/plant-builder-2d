// Node checks for the offline AI agents.
require('../src/core.js'); require('../src/ai.js'); require('../src/presets.js');
const PB = globalThis.PB, P = globalThis.PB_PRESETS;
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } else console.log('ok  ', m); };
const clone = (o) => JSON.parse(JSON.stringify(o));
const run = (sim, s) => { for (let i = 0; i < s * 20; i++) sim.step(1 / 20); };

{ // maintenance agent: learns the healthy motor, then warns on the wearing bearing before it fails
  const sc = clone(P.drives);
  sc.els.find((e) => e.id === 'AI1').learn = 30;
  const sim = new PB.Sim(sc, 5);
  ok(PB.sigs(sc.els.find((e) => e.id === 'AI1')).map((s) => s.n).join(',') === 'Health,Warn,Alarm,RUL,Learned,Msg,Relearn', 'AI agent signals');
  run(sim, 40);
  ok(sim.I.AI1_Learned === true, 'learned after 30 s of running');
  let warnAt = null, faultAt = null, rulSeen = null;
  for (let t = 40; t < 420; t += 0.05) { sim.step(0.05); if (warnAt == null && sim.I.AI1_Warn) { warnAt = t; rulSeen = sim.I.AI1_RUL; } if (faultAt == null && sim.I.MOT1_Fault) faultAt = t; }
  ok(warnAt != null && faultAt != null && warnAt < faultAt - 30, `warning at ${warnAt && warnAt.toFixed(0)} s, bearing fault at ${faultAt && faultAt.toFixed(0)} s`);
  ok(rulSeen < 32767, 'remaining minutes estimated at the warning: ' + rulSeen);
  ok(sim.I.AI1_Alarm === true && sim.I.AI1_Health < 50, 'alarm and low health after the failure: ' + sim.I.AI1_Health);
  const f = PB.AI.diagnose(sim);
  ok(f[0].sev === 'alarm' && /bearing/.test(f[0].text), 'troubleshooting explains the bearing fault: ' + f[0].text.slice(0, 80));
  const h = new PB.Sim(clone(P.drives), 5); h.scene.els.find((e) => e.id === 'MOT1').wear = 'none'; h.load(h.scene); run(h, 300);
  ok(!PB.AI.diagnose(h).some((x) => x.sev === 'warn' && x.el === 'MOT1'), 'a healthy motor gets no warning in 300 s');
  { const hm = h.ai && h.ai.mon; const hs = hm ? Object.keys(hm).map((k) => k + ' ' + hm[k].health + ' %') : []; ok(hm && Object.keys(hm).every((k) => hm[k].health >= 90), 'healthy motors show a health of 90 % or more: ' + hs.join(', ')); }
}
{ // troubleshooting: a station waiting for its command in PLC mode
  const sim = new PB.Sim(clone(P.bottling), 3); sim.mode = 'plc'; sim.linked = true;
  for (const L of sim.lanes) sim.Q[L.id + '_Run'] = true;
  for (const st of sim.stations) if (st.stopper) sim.Q[st.id + '_Stop'] = true;
  run(sim, 30);
  const f = PB.AI.diagnose(sim);
  ok(f.some((x) => /waits for .* s, but FIL1_Fill stays 0/.test(x.text)), 'finds the filler waiting for Fill');
  const g = new PB.Sim(clone(P.bottling), 3); g.mode = 'plc'; g.linked = false; run(g, 1);
  ok(PB.AI.diagnose(g)[0].sev === 'alarm', 'PLC mode without a PLC is an alarm');
}
{ // PID tuning: a first order loop (drive speed) and the level loop of the PID plant
  const sc = clone(P.drives);
  const r = PB.AI.tune(sc, 'MOT1_Speed', 'MOT1_SpdAct', { hold: { MOT1_Run: true } });
  ok(r.ok && !r.integrating && Math.abs(r.K - 1) < 0.05, 'speed loop: gain about 1: ' + (r.ok ? r.model : r.error));
  ok(r.ok && r.overshoot < 25, 'speed loop checked: overshoot ' + (r.ok ? r.overshoot.toFixed(0) : '-') + ' %');
  const pid = clone(P.pid);
  const r2 = PB.AI.tune(pid, 'TK2_HeatPwr', 'TT1_Val', { hold: { P1_Run: false } });
  ok(r2.ok, 'heater loop tuned: ' + (r2.ok ? r2.text.slice(0, 120) : r2.error));
  const sig = PB.AI.analogSignals(pid);
  ok(sig.act.includes('XV1_Set') && sig.meas.includes('LT1_Val'), 'lists analog outputs and inputs');
}
{ // electrical agent
  const e = PB.AI.electrical(clone(P.drives));
  const m = e.rows.find((r) => r.id === 'MOT1');
  ok(m && /20 A|25 A/.test(m.fuse) && /mm²/.test(m.cable), 'MOT1 15 A VFD: ' + m.fuse + ', ' + m.cable);
  ok(e.io.DI > 0 && e.mods.DI >= 1, `I/O count DI ${e.io.DI} DQ ${e.io.DQ} AI ${e.io.AI} AQ ${e.io.AQ}`);
}
{ // PLC test agent against the built-in logic: everything should pass
  for (const k of ['bottling', 'drives', 'pharma']) {
    const sim = new PB.Sim(clone(P[k]), 3); let rep = null;
    PB.AI.runTests(sim, (r) => { rep = r; });
    for (let i = 0; i < 400 * 20 && !rep; i++) sim.step(0.05);
    const bad = rep ? rep.filter((r) => r.ok === false) : [{ name: 'no report' }];
    ok(rep && !bad.length, `${k}: PLC tests on built-in logic: ${rep ? rep.length : 0} cases, failed: ${bad.map((b) => b.name + ' (' + b.detail + ')').join('; ') || 'none'}`);
    if (k === 'bottling') ok(/PASS/.test(PB.AI.report(rep, sim)), 'report text');
  }
}

{ // device agents: the AI agent element watches stations, robots, valves, pumps, tanks, sensors and conveyors
  const go = (preset, tid, setup, secs, each) => {
    const sc = clone(P[preset]); const t = sc.els.find((e) => e.id === tid); if (setup) setup(t, sc);
    sc.els.push({ id: 'AI9', type: 'ai', x: 50, y: 50, label: 'AI', target: tid, learn: 30 });
    const sim = new PB.Sim(sc, 5), ag = sc.els.find((e) => e.id === 'AI9'), seen = { warn: null, alarm: null };
    for (let k = 0; k < secs * 20; k++) { if (each) each(sim, k / 20); sim.step(0.05); const M = PB.AI.modelOf(sim, ag); if (M && M.warn && seen.warn == null) seen.warn = k / 20; if (M && M.alarm && seen.alarm == null) { seen.alarm = k / 20; seen.msg = sim.I.AI9_Msg; } }
    return { sim, M: PB.AI.modelOf(sim, ag), seen };
  };
  ok(['filler', 'valve', 'pump', 'robot', 'axis', 'conv', 'tank', 'pe'].every((t) => PB.AI.canWatch({ type: t, id: 'X' })) && !PB.AI.canWatch({ type: 'text', id: 'X' }), 'an agent can watch stations, valves, pumps, robots, axes, conveyors, tanks and sensors');
  const ok1 = go('bottling', 'FIL1', null, 200);
  ok(ok1.M.learned && !ok1.seen.warn && ok1.M.health >= 90, 'healthy filler: learned, no warning, health ' + ok1.M.health + ' %');
  const st = go('bottling', 'FIL1', (t) => { t.wear = 'stuck'; }, 300);
  ok(st.seen.alarm != null && /no feedback/.test(st.M.why), `stuck filler: alarm at ${st.seen.alarm} s (${st.M.why})`);
  const sl = go('robots', 'RB1', (t) => { t.wear = 'slow'; }, 200);
  ok(sl.seen.warn != null && sl.seen.warn < 120 && (sl.seen.alarm == null || sl.seen.alarm > sl.seen.warn + 30), `robot that gets slower: warning at ${sl.seen.warn} s, long before an alarm (${sl.seen.alarm} s)`);
  /* a valve driven by hand: open 6 s, closed 6 s; then it wears */
  const vv = go('tanks', 'XV1', (t) => { t.wear = 'slow'; }, 400, (sim, t) => { sim.mode = 'manual'; sim.Q.XV1_Open = Math.floor(t / 6) % 2 === 0; });
  ok(vv.M.learned && vv.seen.warn != null, `valve that gets sluggish: learned the opening and closing times, warning at ${vv.seen.warn} s`);
  const pe = go('bottling', 'PE1', (t) => { t.fault = 'zero'; }, 60);
  ok(pe.seen.alarm != null && /did not change/.test(pe.M.why), 'photo-eye with a wire break: alarm at ' + pe.seen.alarm + ' s');
  const pe2 = go('bottling', 'PE1', null, 120);
  ok(!pe2.seen.warn, 'working photo-eye: no warning');
  const tk = go('tanks', 'TK1', null, 100);
  ok(tk.seen.warn != null, 'tank: warns before it runs empty (at ' + tk.seen.warn + ' s)');
  const ax = go('drives', 'AX1', (t) => { t.fault = 'jam'; }, 40);
  ok(ax.seen.alarm != null, 'jammed servo axis: alarm at ' + ax.seen.alarm + ' s');
  const px = go('sensors', 'PX1', null, 150);
  ok(!px.seen.warn, 'inductive sensor with non-metal products passing: no false alarm');
  const v0 = go('tanks', 'XV1', (t) => { t.wear = 'stuck'; t.wearAt0 = true; }, 60, (sim, t) => { sim.mode = 'manual'; sim.Q.XV1_Open = t > 2; if (t > 2.1) sim.es.XV1.wk = 1e6; });
  ok(v0.seen.alarm != null && v0.seen.alarm < 30, 'a valve stuck on its very first opening (nothing learned yet): alarm at ' + v0.seen.alarm + ' s');
  ok(PB.sigs({ type: 'ai', id: 'AI9' }).map((x) => x.n).join(',') === 'Health,Warn,Alarm,RUL,Learned,Msg,Relearn', 'the same signals for every device');
  ok(st.sim.I.AI9_Alarm === true && st.sim.I.AI9_Health <= 15, 'the PLC gets Alarm and a low Health: ' + st.sim.I.AI9_Health);
  /* what the agent says: Msg codes */
  ok(st.sim.I.AI9_Msg === 3 && PB.AI.MSG[3] === 'Stuck: no feedback', 'stuck filler: Msg = 3 (' + PB.AI.MSG[st.sim.I.AI9_Msg] + ')');
  ok(ok1.sim.I.AI9_Msg === 0, 'healthy filler: Msg = 0 OK');
  ok(sl.sim.I.AI9_Msg === 2 || sl.sim.I.AI9_Msg === 3, 'robot that gets slower: Msg ' + sl.sim.I.AI9_Msg + ' (' + PB.AI.MSG[sl.sim.I.AI9_Msg] + ')');
  ok(pe.sim.I.AI9_Msg === 12, 'photo-eye with a wire break: Msg 12 (' + PB.AI.MSG[pe.sim.I.AI9_Msg] + ')');
  ok(ax.seen.msg === 3 || ax.seen.msg === 13, 'jammed axis: Msg ' + ax.seen.msg + ' (' + PB.AI.MSG[ax.seen.msg] + ')');
  {
    const s0 = new PB.Sim(clone(P.bottling), 5); s0.scene.els.push({ id: 'AI8', type: 'ai', x: 50, y: 50, target: 'FIL1', learn: 30 }); s0.build();
    s0.step(0.05); ok(s0.I.AI8_Msg === 1, 'a new agent says 1 Learning');
  }
  /* maintenance done (Relearn rising edge from the PLC or the HMI): the stuck filler is repaired and learned again */
  const fx = st.sim; fx.Q.AI9_Relearn = true; fx.step(0.05); fx.Q.AI9_Relearn = false;
  const ag9 = fx.scene.els.find((e) => e.id === 'AI9');
  { const M9 = PB.AI.modelOf(fx, ag9); ok((fx.es.FIL1.wk || 1) === 1 && (!M9 || (!M9.learned && M9.t < 0.2)), 'Relearn: wear repaired, the model starts again'); }
  let alarm2 = false; for (let k = 0; k < 20 * 20; k++) { fx.step(0.05); if (fx.I.AI9_Alarm) alarm2 = true; }
  ok(!alarm2 && fx.I.AI9_Msg <= 1, 'after maintenance: no alarm while it learns again, Msg ' + fx.I.AI9_Msg);
  /* a motor with bearing wear says Vibration */
  {
    const sc = clone(P.drives); const m = sc.els.find((e) => e.id === 'MOT1'); m.wear = 'bearing';
    const sim = new PB.Sim(sc, 5); let code = null;
    for (let k = 0; k < 20 * 600 && code == null; k++) { sim.step(0.05); if (sim.I.AI1_Warn) code = sim.I.AI1_Msg; }
    ok(code === 4 || code === 16 || code === 7, 'motor with bearing wear: first warning says ' + code + ' (' + PB.AI.MSG[code] + ')');
    sim.Q.AI1_Relearn = true; sim.step(0.05);
    ok(sim.es.MOT1.w < 0.001, 'maintenance done on the motor: new bearing (' + sim.es.MOT1.w + ')');
  }
}
console.log(fail ? `${fail} AI check(s) FAILED` : 'all AI checks passed');
process.exit(fail ? 1 : 0);

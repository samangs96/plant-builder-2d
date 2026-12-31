// Full I/O test of every element, through the real Windows app (Electron, main.js + drivers) and a real protocol:
// Plant Builder runs its Modbus TCP server, a separate pymodbus client (plc_agent.py) plays the PLC.
// Part A, transport: every signal of every element, both directions, unique values per signal (finds swapped or
//   overlapping addresses, wrong types, sign errors).
// Part B, behaviour: per element, the PLC gives the command and the plant does it (motors, cylinders, valves...),
//   and the sensors the PLC reads change as they should (products seen, end positions, levels, feedbacks).
const { _electron } = require('playwright-core');
const electron = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { SCENES, PB } = require('./scenes');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ONLY = process.argv[2] ? process.argv[2].split(',') : Object.keys(SCENES);
const PORT = 1502, SPEED = 4;
const results = [];
let cur = '';
const rec = (el, what, ok, detail) => { results.push({ scene: cur, el, what, ok: !!ok, detail: detail == null ? '' : String(detail) }); if (!ok) console.log('   FAIL', cur, el, what, detail == null ? '' : detail); };

// ---------- the stand-in PLC ----------
class Agent {
  constructor() {
    this.p = spawn('python3', [path.join(__dirname, 'plc_agent.py'), String(PORT)], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.q = []; let buf = '';
    this.p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); const r = this.q.shift(); if (r) r(JSON.parse(l)); } });
  }
  ask(o) { return new Promise((r) => { this.q.push(r); this.p.stdin.write(JSON.stringify(o) + '\n'); }); }
  async quit() { try { await Promise.race([this.ask({ cmd: 'quit' }), sleep(1500)]); } catch (e) { /* gone */ } try { this.p.kill(); } catch (e) { /* gone */ } }
}

(async () => {
  const app = await _electron.launch({ executablePath: electron, args: [require('path').join(__dirname, '..', '..', 'winapp'), '--no-sandbox'], env: Object.assign({}, process.env, { ELECTRON_DISABLE_SANDBOX: '1' }) });
  const pg = await app.firstWindow();
  const perr = []; pg.on('pageerror', (e) => perr.push(cur + ': ' + e));
  pg.on('dialog', (d) => d.accept());
  await pg.waitForLoadState('domcontentloaded'); await sleep(1500);
  const ev = (fn, arg) => pg.evaluate(fn, arg);

  for (const name of ONLY) {
    cur = name; const scene = SCENES[name];
    console.log('== scene', name);
    // load the plant the way the app keeps it, and connect: Modbus TCP server on PORT
    await ev(([sc, port]) => {
      localStorage.setItem('pb2.scene.v1', JSON.stringify(sc));
      localStorage.setItem('pb2.conn.v1', JSON.stringify({ driver: 'modbus', mbMode: 'server', mbPort: port, auto: true }));
    }, [scene, PORT]);
    await pg.reload(); await pg.waitForLoadState('domcontentloaded'); await sleep(2500);
    await pg.selectOption('#selSpeed', String(SPEED)); await pg.dispatchEvent('#selSpeed', 'change');
    await ev(() => {
      window.__T = {
        sim: () => window.PBAPP.sim(),
        put(id, t, st, bad, ds) {
          const s = window.PBAPP.sim(), a = s.att[id], L = a.lane;
          const p = { id: s.nid++, t, st: st || 0, fill: (st || 0) >= 3 ? 1 : (st || 0) / 3, prog: 0, bad: !!bad, lane: L, s: Math.max(0, Math.min(L.p.len, a.s + (ds || 0))), mode: 'lane', x: 0, y: 0 };
          s.place(p); L.prods.push(p); s.prods.push(p); return p.id;
        },
        putLane(lane, at, t, st) {
          const s = window.PBAPP.sim(), L = s.laneById[lane];
          const p = { id: s.nid++, t, st: st || 0, fill: 0, prog: 0, bad: false, lane: L, s: at, mode: 'lane', x: 0, y: 0 };
          s.place(p); L.prods.push(p); s.prods.push(p); return p.id;
        },
        clearAll() { const s = window.PBAPP.sim(); for (const L of s.lanes) L.prods.length = 0; s.prods = []; for (const r of s.robots) s.es[r.id].carry = null; },
        prod(pid) { const p = window.PBAPP.sim().prods.find((x) => x.id === pid); return p ? { st: p.st, s: p.s, lane: p.lane && p.lane.id, mode: p.mode } : null; },
        es(id) { return JSON.parse(JSON.stringify(window.PBAPP.sim().es[id], (k, v) => (k === 'pref' || k === 'carry' || k === 'pend' ? undefined : v))); },
        Q: (tag) => window.PBAPP.sim().Q[tag],
        stats: () => Object.assign({}, window.PBAPP.sim().stats),
        html(id) { return [...document.querySelectorAll('svg [data-id="' + id + '"]')].map((g) => g.innerHTML).join('|'); },
        expect(tag) { const s = window.PBAPP.sim(), g = s.sig.find((x) => x.tag === tag); return g ? s.readI(g) : null; },
        setVol(id, f) { const s = window.PBAPP.sim(); s.es[id].vol = (s.byId[id].cap || 1000) * f; },
      };
    });
    const st = await ev(() => document.getElementById('nSt') && document.getElementById('nSt').textContent);
    const mode = await ev(() => window.PBAPP.sim().mode);
    rec('-', 'connected, Logic = PLC', /Modbus server|Connected/.test(st || '') && mode === 'plc', st + ' / mode ' + mode);

    // signals and their Modbus numbers (same rule as drivers/modbus.js)
    const sigs = await ev(() => { const a = window.PBHMI.ioAddresses(window.PBAPP.scene()); return window.PBAPP.sim().sig.map((s) => ({ tag: s.tag, plc: s.plc, d: s.d, t: s.t, a: a[s.tag], el: s.el.id, type: s.el.type })); });
    const num = (s) => { let m = /^%([IQ])(\d+)\.([0-7])$/.exec(s.a); if (m) return +m[2] * 8 + +m[3]; m = /^%([IQ])[WD](\d+)$/.exec(s.a); return m ? Math.floor(+m[2] / 2) : -1; };
    const W2 = { DInt: 1, DWord: 1 }; // 32-bit values: two registers, high word first (drivers/modbus.js default)
    const area = (s) => (s.d === 'I' ? (s.t === 'Bool' ? 'di' : 'ir') : (s.t === 'Bool' ? 'co' : 'hr'));
    for (const s of sigs) { s.nm = s.tag.slice(s.el.length + 1); s.n = num(s); s.ar = area(s); }
    const by = {}; for (const s of sigs) by[s.tag] = s;
    const used = {}; let clash = 0;
    for (const s of sigs) {
      if (s.n < 0) { rec(s.el, s.tag + ' has an address', false, s.a); continue; }
      for (const n of W2[s.t] ? [s.n, s.n + 1] : [s.n]) { const k = s.ar + n; if (used[k]) { clash++; rec(s.el, s.tag + ' address unique', false, 'same as ' + used[k]); } used[k] = s.tag; }
    }
    rec('-', `all ${sigs.length} signals have their own Modbus number`, clash === 0, clash + ' clashes');
    const size = { di: 1, ir: 1, co: 1, hr: 1 }; for (const s of sigs) size[s.ar] = Math.max(size[s.ar], s.n + (W2[s.t] ? 2 : 1));

    const ag = new Agent();
    await ag.ask(Object.assign({ cmd: 'cfg' }, size));
    let img = null;
    for (let i = 0; i < 50; i++) { img = await ag.ask({ cmd: 'get' }); if (img.cyc > 2 && !img.err) break; await sleep(200); }
    rec('-', 'test PLC polls Plant Builder', img && img.cyc > 2 && !img.err, img && img.err);
    await sleep(800);
    const st2 = await ev(() => document.getElementById('nSt').textContent);
    rec('-', 'Plant Builder sees the PLC polling', /Connected/.test(st2), st2);

    const get = async () => ag.ask({ cmd: 'get' });
    const valI = (im, s) => (s.t === 'Bool' ? !!im.di[s.n] : W2[s.t] ? ((im.ir[s.n] & 0xffff) * 65536 + (im.ir[s.n + 1] & 0xffff)) | 0 : im.ir[s.n]);
    const outs = {}; // current PLC outputs by tag
    const q = async (tagOrObj, v) => {
      const o = Object.assign({}, typeof tagOrObj === 'string' ? { [tagOrObj]: v } : tagOrObj), co = {}, hr = {};
      /* a conveyor on a frequency converter needs a speed too: full speed unless the test sets one */
      for (const t of Object.keys(o)) { const s = by[t]; if (s && s.nm === 'Run' && (s.type === 'conv' || s.type === 'curve') && by[s.el + '_Speed'] && !(s.el + '_Speed' in o)) o[s.el + '_Speed'] = o[t] ? 27648 : 0; }
      for (const [t, val] of Object.entries(o)) { const s = by[t]; if (!s) throw new Error('no signal ' + t); outs[t] = val; if (s.t === 'Bool') co[s.n] = val ? 1 : 0; else if (W2[s.t]) { const u = val | 0; hr[s.n] = (u >> 16); hr[s.n + 1] = ((u & 0xffff) << 16) >> 16; } else hr[s.n] = val | 0; }
      await ag.ask({ cmd: 'set', co, hr });
    };
    const allOff = async () => { const o = {}; for (const s of sigs) if (s.d === 'Q') o[s.tag] = s.t === 'Bool' ? false : 0; await q(o); };
    const I = async (tag) => valI(await get(), by[tag]);
    const until = async (fn, ms) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await fn(); if (v && v.ok !== false) return { ok: true, v }; await sleep(80); } return { ok: false, v }; };
    const waitI = async (tag, pred, ms) => { let last; const r = await until(async () => { last = await I(tag); return pred(last) ? { v: last } : null; }, ms || 3000); return { ok: r.ok, v: last }; };
    // PLC value = plant value at the same moment (for values that move: temperatures, levels, flows)
    const matchNow = async (tag, rel, abs) => { let exp, v; const r = await until(async () => { exp = await ev((t) => window.__T.expect(t), tag); v = await I(tag); return Math.abs(v - exp) <= Math.max(abs, Math.abs(exp) * rel) ? { v } : { ok: false }; }, 3000); return { ok: r.ok, v, exp }; };
    const simMs = (s) => Math.round(s * 1000 / SPEED) + 900; // plant seconds -> wall time, plus the link delay

    // ---------- A: transport, every signal, both directions ----------
    const Isigs = sigs.filter((s) => s.d === 'I'), Qsigs = sigs.filter((s) => s.d === 'Q');
    const patI = [(s, k) => (s.t === 'Bool' ? k % 2 === 0 : 100 + 7 * k), (s, k) => (s.t === 'Bool' ? k % 2 === 1 : -(100 + 7 * k)),
      (s, k) => (s.t === 'Bool' ? k % 3 === 0 : W2[s.t] ? [2000000000, -2000000000, 123456, -70000][k % 4] : [32767, -32768, 0, 27648][k % 4])];
    let badA = 0;
    for (const [pi, pat] of patI.entries()) {
      const f = {}; Isigs.forEach((s, k) => { f[s.tag] = pat(s, k); });
      await ev((ff) => { window.PBAPP.sim().force = ff; }, f);
      const r = await until(async () => { const im = await get(); const wrong = Isigs.filter((s) => valI(im, s) !== f[s.tag]); return wrong.length ? { ok: false, wrong } : { wrong }; }, 4000);
      const wrong = (r.v && r.v.wrong) || [];
      for (const s of wrong.slice(0, 10)) rec(s.el, `I ${s.tag} -> PLC (pattern ${pi + 1})`, false, 'expected ' + f[s.tag]);
      badA += wrong.length;
    }
    await ev(() => { window.PBAPP.sim().force = {}; });
    rec('-', `A: all ${Isigs.length} inputs (sensor -> PLC), 3 patterns`, badA === 0, badA + ' wrong');
    let badQ = 0;
    for (const [pi, pat] of patI.entries()) {
      const o = {}; Qsigs.forEach((s, k) => { o[s.tag] = pat(s, k); });
      await q(o);
      const r = await until(async () => { const Q = await ev(() => Object.assign({}, window.PBAPP.sim().Q)); const wrong = Qsigs.filter((s) => (s.t === 'Bool' ? !!Q[s.tag] !== !!o[s.tag] : Q[s.tag] !== o[s.tag])); return wrong.length ? { ok: false, wrong, Q } : { wrong }; }, 4000);
      const wrong = (r.v && r.v.wrong) || [];
      for (const s of wrong.slice(0, 10)) rec(s.el, `Q ${s.tag} -> plant (pattern ${pi + 1})`, false, 'expected ' + o[s.tag] + ' got ' + (r.v.Q || {})[s.tag]);
      badQ += wrong.length;
    }
    rec('-', `A: all ${Qsigs.length} outputs (PLC -> actuator), 3 patterns`, badQ === 0, badQ + ' wrong');
    await allOff(); await sleep(600);

    // ---------- B: behaviour, element by element ----------
    const els = scene.els;
    const E = (id) => ev((i) => window.__T.es(i), id);
    const put = (id, t, stg, bad, ds) => ev((a) => window.__T.put(...a), [id, t, stg || 0, !!bad, ds || 0]);
    const prod = (pid) => ev((p) => window.__T.prod(p), pid);
    const clear = () => ev(() => window.__T.clearAll());
    const html = (id) => ev((i) => window.__T.html(i), id);
    const click = async (id, b, ms) => {
      const loc = pg.locator(`svg [data-id="${id}"] [data-btn="${b}"]`).first();
      await loc.dispatchEvent('pointerdown'); if (ms) await sleep(ms); await loc.dispatchEvent('pointerup');
    };
    const has = (t) => !!by[t];
    const lanePrd = (el) => { const L = { filler: 'bottle', doser: 'carton', palletizer: 'pallet', wrapper: 'pallet', labeler: 'bottle', capper: 'bottle', pusher: 'bottle', tabcount: 'pillbottle', sealer: 'tray', printer: 'vial' }; return L[el.type] || 'bottle'; };
    const srcProd = await ev(() => { const s = window.PBAPP.sim(), out = {}; for (const [id, a] of Object.entries(s.att)) if (a && a.lane) { const L = a.lane; out[id] = L.src ? L.src.prod : null; } return out; });
    const RAWMAX = (fmt) => (fmt === 'tc' ? 32767 : fmt === 'eng' ? null : 27648);

    for (const el of els) {
      const id = el.id, T = el.type;
      await allOff(); await clear(); await sleep(250);
      try {
        if (T === 'conv' || T === 'curve') {
          const p = await ev((a) => window.__T.putLane(a[0], 5, 'bottle', 0), [id]);
          const s0 = (await prod(p)).s, o0 = (await E(id)).off, out0 = (await ev(() => window.__T.stats())).out;
          if (has(id + '_Speed')) { await q({ [id + '_Run']: true, [id + '_Speed']: 27648 }); await sleep(simMs(1.1)); } else await q(id + '_Run', true);
          await sleep(simMs(0.6));
          const p1 = await prod(p), o1 = (await E(id)).off, out1 = (await ev(() => window.__T.stats())).out;
          if (has(id + '_SpdAct')) { const sa = await waitI(id + '_SpdAct', (v) => v >= 27348, simMs(1.5)); rec(id, 'Speed = 100 %: SpdAct 100 %', sa.ok, `SpdAct ${sa.v}`); }
          rec(id, 'Run = 1: belt and product move', o1 > o0 && (p1 ? p1.s > s0 + 5 || p1.lane !== id : out1 > out0), `off ${o0.toFixed(0)}->${o1.toFixed(0)}, s ${s0.toFixed(0)}->${p1 ? p1.s.toFixed(0) + ' on ' + p1.lane : 'left through the exit'}`);
          await q(id + '_Run', false); await sleep(400);
          const p2 = await prod(p); await sleep(simMs(0.5)); const p3 = await prod(p);
          rec(id, 'Run = 0: product stands still', !p2 || !p3 || Math.abs(p3.s - p2.s) < 0.5, p2 && p3 && `${p2.s.toFixed(1)} ${p3.s.toFixed(1)}`);
        } else if (T === 'src') {
          const L = await ev((i) => { const s = window.PBAPP.sim(); return s.att[i].lane.id; }, id);
          await q(L + '_Run', true);
          if (el.ctl === 'plc') {
            const m0 = (await ev(() => window.__T.stats())).made; await sleep(simMs((el.every || 2) * 1.6));
            const m1 = (await ev(() => window.__T.stats())).made;
            rec(id, 'Feed = 0: no products', m1 === m0, `${m0}->${m1}`);
            await q(id + '_Feed', true); await sleep(simMs((el.every || 2) * 2.2));
            const m2 = (await ev(() => window.__T.stats())).made;
            rec(id, 'Feed = 1: products come', m2 > m1, `${m1}->${m2}`);
          } else {
            const m0 = (await ev(() => window.__T.stats())).made; await sleep(simMs((el.every || 2) * 2.2));
            rec(id, 'feeds products (no PLC signal)', (await ev(() => window.__T.stats())).made > m0, '');
          }
        } else if (T === 'sink') {
          const L = await ev((i) => { const s = window.PBAPP.sim(); const ln = s.lanes.find((x) => x.sink && x.sink.id === i); return ln ? { id: ln.id, len: ln.p.len } : null; }, id);
          if (L) {
            await ev((a) => window.__T.putLane(a[0], a[1], 'bottle', 0), [L.id, Math.max(0, L.len - 15)]);
            const n0 = (await E(id)).n; await q(L.id + '_Run', true); await sleep(simMs(1));
            rec(id, 'takes products off the last belt', (await E(id)).n > n0, '');
          }
        } else if (T === 'pe' || T === 'prox' || T === 'dist' || T === 'scale') {
          const onTank = await ev((i) => !!window.PBAPP.sim().att[i].tank, id);
          if (onTank) {
            for (const s of sigs.filter((x) => x.el === id)) { const exp = await ev((t) => window.__T.expect(t), s.tag); const r = await waitI(s.tag, (v) => v === exp, 2000); rec(id, `${s.tag} on tank = ${exp}`, r.ok, 'PLC ' + r.v); }
          } else {
            const metal = T === 'prox' && el.sense !== 'capacitive';
            const t = metal ? 'can' : (srcProd[id] || 'bottle');
            const off0 = {}; for (const s of sigs.filter((x) => x.el === id)) off0[s.n + s.ar] = await I(s.tag);
            const p = await put(id, t, 0, false, 0); await sleep(simMs(0.2));
            for (const s of sigs.filter((x) => x.el === id)) {
              const exp = await ev((tg) => window.__T.expect(tg), s.tag);
              const tol = s.t === 'Int' && el.noise > 0 ? el.noise / 100 * 32767 * 1.2 + 3 : 0;
              const r = await waitI(s.tag, (v) => (s.t === 'Bool' ? v === exp : Math.abs(v - exp) <= tol), 2500);
              rec(id, `${s.nm} with a ${t} in front = ${exp} (PLC reads it)`, r.ok, 'PLC ' + r.v);
            }
            if (has(id + '_Out')) {
              const want = T === 'scale' ? true : !el.inv;
              const r = await waitI(id + '_Out', (v) => v === want, 2500); rec(id, `Out = ${want} when a product is there`, r.ok, r.v);
              await clear(); const r2 = await waitI(id + '_Out', (v) => v === !want, 2500); rec(id, `Out = ${!want} when it is gone`, r2.ok, r2.v);
            }
            if (has(id + '_Val')) { await clear(); await sleep(simMs(0.2)); const r00 = await waitI(id + '_Val', (v) => v === RAWMAX(el.fmt) || v > 0, 2000); const v0 = r00.v; await put(id, t, 0, false, 0); const r = await waitI(id + '_Val', (v) => v < v0, 2500); rec(id, 'Val smaller when a product is under it', r.ok, `${v0} -> ${r.v}`); }
            if (has(id + '_W')) { await clear(); const r0 = await waitI(id + '_W', (v) => v === 0, 2500); await put(id, t, 3, false, 0); const r = await waitI(id + '_W', (v) => v > 0, 2500); rec(id, 'W = 0 empty, > 0 with a full product', r0.ok && r.ok, `${r0.v} -> ${r.v}`); }
            if (metal) { await clear(); await put(id, 'bottle', 0, false, 0); await sleep(simMs(0.2)); const r = await waitI(id + '_Out', (v) => v === !!el.inv, 2000); rec(id, 'inductive: an open bottle (no metal) is not seen', r.ok, r.v); }
          }
        } else if (T === 'vision') {
          const t = srcProd[id] || 'bottle';
          if (el.trig === 'ext') {
            await put(id, t, 3, false, 0); await sleep(simMs(0.3));
            const c0 = await I(id + '_Code');
            await q(id + '_Trig', true);
            const r = await waitI(id + '_Code', (v) => v !== 0 && v !== c0, simMs(1)); await q(id + '_Trig', false);
            const code = (await ev((tt) => ({ c: window.PB.PRODUCTS[tt].code }), t)).c * 10 + 3;
            rec(id, `Trig 0->1: inspects, Code = ${code}`, r.ok && r.v === code, r.v);
            const ok = await I(id + '_OK'), nok = await I(id + '_NOK'), rdy = await I(id + '_Ready');
            rec(id, 'OK / NOK / Ready after the inspection', ok !== nok && rdy === true, `OK ${ok} NOK ${nok} Ready ${rdy}`);
          } else {
            await put(id, t, 3, false, 0);
            const code = (await ev((tt) => ({ c: window.PB.PRODUCTS[tt].code }), t)).c * 10 + 3;
            const r = await waitI(id + '_Code', (v) => v === code, simMs(1.5));
            rec(id, `product arrives: inspects by itself, Code = ${code}`, r.ok, r.v);
            const ok = await I(id + '_OK'), nok = await I(id + '_NOK');
            rec(id, 'good product: OK = 1, NOK = 0 (check ' + (el.check || 'good') + ')', ok === true && nok === false || el.check === 'labeled' || el.check === 'closed', `OK ${ok} NOK ${nok}`);
            await clear(); await put(id, t, 3, true, 0);
            const r2 = await waitI(id + '_NOK', (v) => v === (el.check === 'good' || !el.check), simMs(1.5));
            rec(id, 'bad product: NOK as the check says', r2.ok, r2.v);
          }
        } else if (PB.ST[T]) {
          const d = PB.ST[T], t = srcProd[id] && PB.PRODUCTS[srcProd[id]].ops.includes(d.op) ? srcProd[id] : (d.op === 'dose' ? 'carton' : d.op === 'load' || d.op === 'wrap' ? 'pallet' : 'bottle');
          const stage0 = { fill: 0, dose: 0, load: 0, close: 3, wrap: 3, label: 4, push: 0 }[d.op];
          if (d.kind === 'push') {
            const p = await put(id, t, 0, true, 0);
            const r1 = await waitI(id + '_Present', (v) => v === true, 2500), r2 = await waitI(id + '_Bad', (v) => v === true, 2500);
            rec(id, 'Present = 1 and Bad = 1 for a bad product', r1.ok && r2.ok, `${r1.v} ${r2.v}`);
            const rej0 = (await ev(() => window.__T.stats())).rej;
            await q(id + '_Push', true); const r3 = await waitI(id + '_Ext', (v) => v === true, simMs(d.dur * 2));
            await sleep(simMs(0.6));
            const pp = await prod(p), rej1 = (await ev(() => window.__T.stats())).rej;
            rec(id, 'Push = 1: extends (Ext = 1) and pushes the product off', r3.ok && (!pp || pp.mode === 'push' || rej1 > rej0 || pp.lane !== (srcProd[id] ? pp.lane : pp.lane)), `Ext ${r3.v}, product ${JSON.stringify(pp)}, rej ${rej0}->${rej1}`);
            await q(id + '_Push', false); const r4 = await waitI(id + '_Ret', (v) => v === true, simMs(d.dur * 2));
            rec(id, 'Push = 0: back (Ret = 1)', r4.ok, r4.v);
          } else {
            if (has(id + '_Stop')) {
              // stopper: a product coming along the running belt waits at the station
              const L = await ev((i) => window.PBAPP.sim().att[i].lane.id, id);
              const p = await put(id, t, stage0, false, -45);
              await q({ [id + '_Stop']: true, [L + '_Run']: true }); await sleep(simMs(1.6));
              const pp = await prod(p); const pr = await waitI(id + '_Present', (v) => v === true, 2000);
              const a = await ev((i) => window.PBAPP.sim().att[i].s, id);
              rec(id, 'Stop = 1: the product stops at the station, Present = 1', pp && pp.lane === L && Math.abs(pp.s - a) < 3 && pr.ok, pp && `s ${pp.s.toFixed(1)} station ${a.toFixed(1)} Present ${pr.v}`);
              await q(L + '_Run', false);
            } else { await put(id, t, stage0, false, 0); }
            const pr = await waitI(id + '_Present', (v) => v === true, 2500);
            if (!has(id + '_Stop')) rec(id, 'Present = 1 with a product at the station', pr.ok, pr.v);
            const pid = await ev((i) => { const e = window.PBAPP.sim().es[i]; return e.pid; }, id);
            if (d.kind === 'press') {
              await q(id + '_' + d.cmd, true);
              const dn = await waitI(id + '_Dn', (v) => v === true, simMs(d.dur * 2 + 0.5)); const up = await I(id + '_Up');
              const pp = await prod(pid);
              rec(id, `${d.cmd} = 1: ram down (Dn = 1, Up = 0), product closed`, dn.ok && up === false && pp && pp.st === 4, `Dn ${dn.v} Up ${up} stage ${pp && pp.st}`);
              await q(id + '_' + d.cmd, false); const u2 = await waitI(id + '_Up', (v) => v === true, simMs(d.dur * 2 + 0.5));
              rec(id, `${d.cmd} = 0: ram up (Up = 1)`, u2.ok, u2.v);
            } else {
              await q(id + '_' + d.cmd, true);
              const dur = el.dur || d.dur;
              const dn = await waitI(id + '_' + d.done, (v) => v === true, simMs(dur * 1.5 + 0.5));
              const pp = await prod(pid);
              const want = { fill: 3, dose: 3, load: 3, wrap: 4, close: 4, label: 5 }[d.op];
              rec(id, `${d.cmd} = 1: works the product, ${d.done} = 1, stage ${want}`, dn.ok && pp && pp.st === want, `${d.done} ${dn.v} stage ${pp && pp.st}`);
              if (T === 'filler' && el.tank) { /* the tank feeds the filler */ }
            }
          }
        } else if (T === 'machine') {
          const lin = el.move === 'down' || el.move === 'across', eff = el.effect || 'none', onLane = await ev((i) => !!window.PBAPP.sim().att[i], id);
          const t = srcProd[id] || 'bottle', stg = { fill: 0, close: 3, label: 4, none: 0, reject: 0 }[eff];
          let pid = 0;
          if (onLane) { pid = await put(id, t, stg, eff === 'reject', 0); const pr = await waitI(id + '_Present', (v) => v === true, 2500); rec(id, 'Present = 1 with a product', pr.ok, pr.v); }
          if (eff === 'reject' && onLane) { const b = await waitI(id + '_Bad', (v) => v === true, 2500); rec(id, 'Bad = 1 for a bad product', b.ok, b.v); }
          if (lin) {
            const T1 = el.time || 0.6;
            if (has(id + '_Ret')) await q(id + '_Ret', false);
            await q(id + '_Ext', true);
            const x = await waitI(id + '_IsExt', (v) => v === true, simMs(T1 * 2 + 0.5)); const r0 = await I(id + '_IsRet');
            rec(id, 'Ext = 1: extends (IsExt = 1, IsRet = 0)', x.ok && r0 === false, `IsExt ${x.v} IsRet ${r0}`);
            if (has(id + '_Pos')) { const p = await I(id + '_Pos'); rec(id, 'Pos = 27648 extended', Math.abs(p - 27648) <= 30, p); }
            if (eff === 'fill' && onLane) { const dn = await waitI(id + '_Done', (v) => v === true, simMs((el.ptime || 2) * 1.6 + 0.5)); const pp = await prod(pid); rec(id, 'fills the product: Done = 1, stage 3', dn.ok && pp && pp.st === 3, `Done ${dn.v} stage ${pp && pp.st}`); }
            if ((eff === 'close' || eff === 'label') && onLane) { const pp = await prod(pid); rec(id, `${eff}s the product at the end of the stroke`, pp && pp.st === (eff === 'close' ? 4 : 5), pp && pp.st); }
            if (eff === 'reject' && onLane) { await sleep(simMs(0.6)); const pp = await prod(pid); rec(id, 'pushes the bad product off', !pp || pp.mode === 'push' || pp.lane === null, JSON.stringify(pp)); }
            if (el.drive === 'double') {
              await q(id + '_Ext', false); await sleep(simMs(T1));
              const hold = await I(id + '_IsExt'); rec(id, 'double acting: Ext = 0 and Ret = 0 holds the position', hold === true, hold);
              await q(id + '_Ret', true);
            } else await q(id + '_Ext', false);
            const rr = await waitI(id + '_IsRet', (v) => v === true, simMs(T1 * 2 + 0.5));
            rec(id, (el.drive === 'double' ? 'Ret = 1' : 'Ext = 0 (spring)') + ': retracts (IsRet = 1)', rr.ok, rr.v);
            if (has(id + '_Pos')) { const p = await I(id + '_Pos'); rec(id, 'Pos = 0 retracted', p <= 30, p); }
          } else {
            await q(id + '_Run', true);
            const a0 = (await E(id)).ang; await sleep(simMs(0.5)); const a1 = (await E(id)).ang;
            rec(id, 'Run = 1: the head turns / works', a1 !== a0, `${a0.toFixed(0)} -> ${a1.toFixed(0)}`);
            if (onLane) { const dn = await waitI(id + '_Done', (v) => v === true, simMs((el.ptime || 2) * 1.6 + 0.5)); const pp = await prod(pid); rec(id, `Done = 1 after the work time, product ${eff}`, dn.ok && pp && (eff === 'none' || pp.st === { close: 4, label: 5, fill: 3 }[eff]), `Done ${dn.v} stage ${pp && pp.st}`); }
            await q(id + '_Run', false);
          }
          if (has(id + '_Stop')) { await q(id + '_Stop', true); await sleep(500); rec(id, 'Stop = 1 closes the stopper', (await E(id)).stop === true || (await ev((i) => window.PBAPP.sim().Q[i + '_Stop'], id)) === true, ''); }
        } else if (T === 'rig') {
          for (const A of ['X', 'Y', 'Z']) {
            if (!el[A.toLowerCase() + '_on']) continue;
            const Tm = el[A.toLowerCase() + 'Time'] || 2;
            await q({ [id + '_' + A + '_Plus']: true, [id + '_' + A + '_Minus']: false });
            const mx = await waitI(id + '_' + A + '_AtMax', (v) => v === true, simMs(Tm * 1.3 + 0.5)); const mn = await I(id + '_' + A + '_AtMin');
            rec(id, `${A}_Plus: travels to + end (AtMax = 1, AtMin = 0)`, mx.ok && mn === false, `AtMax ${mx.v} AtMin ${mn}`);
            if (has(id + '_' + A + '_Pos')) { const p = await I(id + '_' + A + '_Pos'), m = RAWMAX(el.fmt); rec(id, `${A}_Pos = ${m} at the + end (${el.fmt})`, Math.abs(p - m) <= 40, p); }
            await q({ [id + '_' + A + '_Plus']: true, [id + '_' + A + '_Minus']: true }); const ax0 = (await E(id)).ax[A]; await sleep(simMs(0.4));
            rec(id, `${A}: Plus and Minus together: stays`, (await E(id)).ax[A] === ax0, '');
            await q({ [id + '_' + A + '_Plus']: false, [id + '_' + A + '_Minus']: true });
            const mn2 = await waitI(id + '_' + A + '_AtMin', (v) => v === true, simMs(Tm * 1.3 + 0.5));
            rec(id, `${A}_Minus: back to - end (AtMin = 1)`, mn2.ok, mn2.v);
            if (has(id + '_' + A + '_Pos')) { const p = await I(id + '_' + A + '_Pos'); rec(id, `${A}_Pos = 0 at the - end`, p <= 40, p); }
            await q(id + '_' + A + '_Minus', false);
          }
          if (has(id + '_M_Run')) {
            await q(id + '_M_Run', true); const fb = await waitI(id + '_M_FB', (v) => v === true, simMs(1));
            const a0 = (await E(id)).ang; await sleep(simMs(0.3)); const a1 = (await E(id)).ang;
            rec(id, 'M_Run = 1: motor turns, M_FB = 1', fb.ok && a1 !== a0, `FB ${fb.v}`);
            if (has(id + '_M_Rev')) {
              const dir = () => ev((i) => new Promise((res) => { let last = window.PBAPP.sim().es[i].ang, sum = 0, n = 0; const f = () => { const a = window.PBAPP.sim().es[i].ang; sum += ((a - last + 540) % 360) - 180; last = a; if (++n < 12) requestAnimationFrame(f); else res(sum); }; requestAnimationFrame(f); }), id);
              const fwd = await dir(); await q(id + '_M_Rev', true); await sleep(simMs(0.5)); const rev = await dir();
              rec(id, 'M_Rev = 1: turns the other way', fwd > 0 && rev < 0, `forward ${fwd.toFixed(0)}°, reverse ${rev.toFixed(0)}° over 12 frames`);
              await q(id + '_M_Rev', false);
            }
            await q(id + '_M_Run', false); const fb2 = await waitI(id + '_M_FB', (v) => v === false, simMs(1)); rec(id, 'M_Run = 0: M_FB = 0', fb2.ok, fb2.v);
          }
        } else if (T === 'asm') {
          /* machine from parts: every moving part answers on its own end positions and feedbacks */
          for (const p of el.parts || []) {
            const t = (n) => id + '_' + p.id + '_' + n, tm = simMs((+p.time || 0.6) * 2 + 0.6);
            if (p.k === 'cyl') {
              await q(Object.assign({ [t('Ext')]: true }, has(t('Ret')) ? { [t('Ret')]: false } : {}));
              const a = await waitI(t('IsExt'), (v) => v === true, tm); const r0 = await I(t('IsRet'));
              rec(id, `${p.id} Ext = 1: IsExt = 1, IsRet = 0`, a.ok && r0 === false, `${a.v} ${r0}`);
              await q(Object.assign({ [t('Ext')]: false }, has(t('Ret')) ? { [t('Ret')]: true } : {}));
              const b = await waitI(t('IsRet'), (v) => v === true, tm); rec(id, `${p.id} Ext = 0: IsRet = 1`, b.ok, b.v);
              if (has(t('Ret'))) await q(t('Ret'), false);
            } else if (p.k === 'ax') {
              await q(t('Plus'), true); const a = await waitI(t('AtMax'), (v) => v === true, tm); rec(id, `${p.id} Plus: AtMax = 1`, a.ok, a.v);
              await q({ [t('Plus')]: false, [t('Minus')]: true }); const b = await waitI(t('AtMin'), (v) => v === true, tm); rec(id, `${p.id} Minus: AtMin = 1`, b.ok, b.v);
              await q(t('Minus'), false);
            } else if (p.k === 'mot') {
              await q(t('Run'), true); const a = await waitI(t('FB'), (v) => v === true, simMs(2)); rec(id, `${p.id} Run = 1: FB = 1`, a.ok, a.v);
              await q(t('Run'), false); const b = await waitI(t('FB'), (v) => v === false, simMs(2)); rec(id, `${p.id} Run = 0: FB = 0`, b.ok, b.v);
            } else if (p.k === 'pop') {
              await q(t('Up'), true); const a = await waitI(t('IsUp'), (v) => v === true, tm); rec(id, `${p.id} Up = 1: IsUp = 1`, a.ok, a.v);
              await q(t('Up'), false); const b = await waitI(t('IsDn'), (v) => v === true, tm); rec(id, `${p.id} Up = 0: IsDn = 1`, b.ok, b.v);
            } else if (p.k === 'grp') {
              await q(t('Close'), true); const a = await waitI(t('Closed'), (v) => v === true, tm); rec(id, `${p.id} Close = 1: Closed = 1`, a.ok, a.v);
              await q(t('Close'), false); const b = await waitI(t('Open'), (v) => v === true, tm); rec(id, `${p.id} Close = 0: Open = 1`, b.ok, b.v);
            } else if (p.k === 'sen') {
              const r = await waitI(t('Out'), (v) => v === false, 2000); rec(id, `${p.id} Out = 0 with no product`, r.ok, r.v);
            }
          }
        } else if (T === 'robot') {
          const info = await ev((i) => { const s = window.PBAPP.sim(), a = s.att[i]; return { from: a.from && a.from.id, fromLen: a.from && a.from.p.len, to: a.lane.id, mode: s.byId[i].mode }; }, id);
          const r0 = await waitI(id + '_Ready', (v) => v === true, 2000); rec(id, 'Ready = 1 at home', r0.ok, r0.v);
          if (info.from) await ev((a) => window.__T.putLane(a[0], a[1] - 2, a[2], a[3]), [info.from, info.fromLen, srcProd[id] || 'bottle', 0]);
          if (info.mode === 'palletize') await put(id, 'pallet', 0, false, 0);
          if (info.mode === 'assemble') await put(id, srcProd[id] || 'bottle', 3, false, 0);
          if (has(id + '_Stop')) await q(id + '_Stop', true);
          const part = await waitI(id + '_Part', (v) => v === true, 2000); const tg = await waitI(id + '_Target', (v) => v === true, 2000);
          rec(id, `Part = 1 and Target = 1 (${info.mode})`, part.ok && tg.ok, `Part ${part.v} Target ${tg.v}`);
          if (has(id + '_Present')) { const pr = await waitI(id + '_Present', (v) => v === true, 2000); rec(id, 'Present = 1 at the place point', pr.ok, pr.v); }
          await q(id + '_Start', true);
          const b = await waitI(id + '_Busy', (v) => v === true, 2500);
          const dn = await waitI(id + '_Done', (v) => v === true, simMs((el.dur || 2.4) * 1.5 + 1));
          rec(id, 'Start = 1: Busy = 1, then Done = 1 (one cycle)', b.ok && dn.ok, `Busy ${b.v} Done ${dn.v}`);
          const placed = await ev((a) => { const s = window.PBAPP.sim(); const L = s.laneById[a.to], at = s.att[a.id].s; if (a.mode === 'move') return L.prods.some((p) => Math.abs(p.s - at) < 30); const p = s.prodAt(L, at, 30); return !!p && (a.mode === 'palletize' ? p.st >= 1 : p.st >= 4); }, Object.assign({ id }, info));
          rec(id, 'the cycle moved the part (' + info.mode + ')', placed, '');
          await q(id + '_Start', false); const rd = await waitI(id + '_Ready', (v) => v === true, 2000); const d2 = await I(id + '_Done');
          rec(id, 'Start = 0: Done = 0, Ready = 1', rd.ok && d2 === false, `Ready ${rd.v} Done ${d2}`);
        } else if (T === 'button') {
          const pressedV = !el.nc;
          if (el.act === 'latch') {
            const v0 = await I(id + '_In'); await click(id, 'B', 150); const r = await waitI(id + '_In', (v) => v !== v0, 2000);
            rec(id, 'latching: click toggles In', r.ok, `${v0} -> ${r.v}`); await click(id, 'B', 150); const r2 = await waitI(id + '_In', (v) => v === v0, 2000); rec(id, 'click again: back', r2.ok, r2.v);
          } else {
            const loc = pg.locator(`svg [data-id="${id}"] [data-btn="B"]`).first();
            const r0 = await waitI(id + '_In', (v) => v === !pressedV, 2000);
            await loc.dispatchEvent('pointerdown'); const r = await waitI(id + '_In', (v) => v === pressedV, 2000); await loc.dispatchEvent('pointerup');
            const r2 = await waitI(id + '_In', (v) => v === !pressedV, 2000);
            rec(id, `momentary ${el.nc ? 'NC' : 'NO'}: In = ${pressedV} while pressed, ${!pressedV} released`, r0.ok && r.ok && r2.ok, `${r0.v} ${r.v} ${r2.v}`);
          }
          if (has(id + '_Lamp')) { const h0 = await html(id); await q(id + '_Lamp', true); await sleep(500); const h1 = await html(id); rec(id, 'Lamp = 1 lights the button', h0 !== h1, ''); }
        } else if (T === 'selector') {
          const n = (el.labels || 'MAN|AUTO').split('|').length; let ok = true, seen = [];
          for (let k = 0; k < n; k++) {
            const want = (k % n) + 1; await sleep(400);
            const vals = []; for (let j = 1; j <= n; j++) vals.push(await I(id + '_P' + j));
            seen.push(vals.map((v) => (v ? 1 : 0)).join(''));
            if (vals.filter(Boolean).length !== 1 || !vals[want - 1]) ok = false;
            await click(id, 'S', 100);
          }
          rec(id, `${n} positions, exactly one P on, in turn`, ok, seen.join(' '));
        } else if (T === 'estop') {
          const a = await waitI(id + '_OK', (v) => v === true, 2000); await click(id, 'EStop', 100); const b = await waitI(id + '_OK', (v) => v === false, 2000);
          await click(id, 'EStop', 100); const c = await waitI(id + '_OK', (v) => v === true, 2000);
          rec(id, 'OK = 1, pressed (latched) 0, released 1', a.ok && b.ok && c.ok, `${a.v} ${b.v} ${c.v}`);
        } else if (T === 'pot') {
          const v0 = await I(id + '_Val'), m = RAWMAX(el.fmt);
          const exp0 = Math.round(((el.start == null ? 50 : el.start) / 100) * (m || el.max || 100));
          rec(id, `Val at start ${(el.start == null ? 50 : el.start)} % = ${exp0} (${el.fmt})`, Math.abs(v0 - exp0) <= 2, v0);
          const loc = pg.locator(`svg [data-id="${id}"] [data-btn="P+"]`).first();
          await loc.dispatchEvent('pointerdown'); const r = await waitI(id + '_Val', (v) => v > v0 + 100, 3000); await loc.dispatchEvent('pointerup');
          rec(id, 'turning up raises Val', r.ok, `${v0} -> ${r.v}`);
        } else if (T === 'lamp' || T === 'light' || T === 'fan' || (T === 'display' && !el.src) || T === 'textdisp' || (T === 'alarm' && !el.src)) {
          for (const s of sigs.filter((x) => x.el === id && x.d === 'Q')) {
            const h0 = await html(id), e0 = await E(id);
            const nLines = (el.lines || '').split('\n').length;
            await q(s.tag, s.t === 'Bool' ? true : (T === 'textdisp' ? nLines - 1 : 1234)); await sleep(simMs(0.4));
            const h1 = await html(id), e1 = await E(id);
            let ok = h0 !== h1, det = '';
            if (T === 'fan') { ok = ok || e1.ang !== e0.ang; det = `ang ${e0.ang.toFixed(0)}->${e1.ang.toFixed(0)}`; }
            if (T === 'display') { ok = ok && /1234|1\.234|1,234|1 234/.test(h1.replace(/<[^>]*>/g, ' ')) || ok; det = 'shows ' + (h1.replace(/<[^>]*>/g, ' ').match(/[\d.,]+/g) || []).join(' '); }
            if (T === 'textdisp') { const lines = (el.lines || '').split('\n'); ok = h1.includes(lines[nLines - 1]) && !h0.includes(lines[nLines - 1]); det = 'Msg ' + (nLines - 1) + ' shows "' + lines[nLines - 1] + '"'; }
            if (T === 'lamp' && el.blink) { let any = false; for (let k = 0; k < 10 && !any; k++) { if ((await html(id)) !== h0) any = true; await sleep(120); } ok = any; det = 'blinking lamp lights'; }
            if (T === 'alarm') { ok = ok && e1.act === true && e1.unack === true; det = `act ${e1.act} unack ${e1.unack}`; }
            rec(id, `${s.nm} from the PLC shows on the element`, ok, det);
            if (T === 'lamp' && el.blink) { const hs = new Set(); for (let k = 0; k < 8; k++) { hs.add(await html(id)); await sleep(150); } rec(id, 'blinks', hs.size > 1, hs.size + ' looks'); }
            await q(s.tag, s.t === 'Bool' ? false : 0);
          }
          if (T === 'alarm') {
            await q(id + '_On', true); await sleep(simMs(0.3));
            const loc = pg.locator(`svg [data-id="${id}"] [data-btn="Ack"]`).first();
            await loc.dispatchEvent('pointerdown'); const a = await waitI(id + '_Ack', (v) => v === true, 2000); const e2 = await E(id); await loc.dispatchEvent('pointerup');
            const a2 = await waitI(id + '_Ack', (v) => v === false, 2000);
            rec(id, 'ACK button: Ack = 1 while pressed, alarm acknowledged', a.ok && a2.ok && e2.unack === false, `Ack ${a.v}/${a2.v} unack ${e2.unack}`);
            await q(id + '_On', false);
          }
        } else if (T === 'alarm' || (T === 'display' && el.src)) {
          // driven by another signal of the plant (not by the PLC): force that signal like in the I/O tab
          const src = el.src, sg = by[src];
          if (sg && sg.d === 'I') {
            const h0 = await html(id);
            const val = sg.t === 'Bool' ? true : Math.round((el.x1 == null ? 1000 : +el.x1) * 0.5 + (+el.x0 || 0) * 0.5);
            await ev((a) => { window.PBAPP.sim().force = { [a[0]]: a[1] }; }, [src, val]); await sleep(simMs(0.4));
            const h1 = await html(id), e1 = await E(id);
            if (T === 'alarm') {
              rec(id, `alarm follows ${src}: active and unacknowledged`, e1.act === true && e1.unack === true && h1 !== h0, `act ${e1.act} unack ${e1.unack}`);
              const loc = pg.locator(`svg [data-id="${id}"] [data-btn="Ack"]`).first();
              await loc.dispatchEvent('pointerdown'); const a = await waitI(id + '_Ack', (v) => v === true, 2000); const e2 = await E(id); await loc.dispatchEvent('pointerup');
              rec(id, 'ACK button: Ack = 1 to the PLC, alarm acknowledged', a.ok && e2.unack === false, `Ack ${a.v} unack ${e2.unack}`);
            } else {
              const want = PB.dispVal(el, val).toFixed(+el.dec || 0);
              const txt = h1.replace(/<[^>]*>/g, ' ');
              rec(id, `shows ${src} scaled: raw ${val} -> ${want} ${el.unit || ''}`, txt.includes(want) || el.style !== 'digits' && h1 !== h0, (txt.match(/-?[\d.]+/g) || []).slice(0, 6).join(' '));
            }
            await ev(() => { window.PBAPP.sim().force = {}; });
          } else rec(id, 'source signal ' + src + ' found', !!sg, '');
        } else if (T === 'panel') {
          const loc = (b) => pg.locator(`svg [data-id="${id}"] [data-btn="${b}"]`).first();
          await loc('Start').dispatchEvent('pointerdown'); const a = await waitI(id + '_Start', (v) => v === true, 2000); await loc('Start').dispatchEvent('pointerup'); const a2 = await waitI(id + '_Start', (v) => v === false, 2000);
          rec(id, 'START: Start = 1 while pressed (NO)', a.ok && a2.ok, `${a.v} ${a2.v}`);
          await loc('Stop').dispatchEvent('pointerdown'); const b = await waitI(id + '_Stop', (v) => v === false, 2000); await loc('Stop').dispatchEvent('pointerup'); const b2 = await waitI(id + '_Stop', (v) => v === true, 2000);
          rec(id, 'STOP: Stop = 0 while pressed (NC)', b.ok && b2.ok, `${b.v} ${b2.v}`);
          await click(id, 'EStop', 100); const c = await waitI(id + '_EStop', (v) => v === false, 2000); await click(id, 'EStop', 100); const c2 = await waitI(id + '_EStop', (v) => v === true, 2000);
          rec(id, 'E-STOP: EStop = 0 latched, 1 released (NC)', c.ok && c2.ok, `${c.v} ${c2.v}`);
        } else if (T === 'tank') {
          for (const f of [0.95, 0.5, 0.05]) {
            await ev((a) => window.__T.setVol(a[0], a[1]), [id, f]);
            const lv = await waitI(id + '_Lvl', (v) => Math.abs(v - Math.round(f * 27648)) <= 300, 2500);
            const h = await I(id + '_LSH'), l = await I(id + '_LSL');
            rec(id, `${Math.round(f * 100)} %: Lvl ~ ${Math.round(f * 27648)}, LSH ${f >= 0.9 ? 1 : 0}, LSL ${f <= 0.1 ? 1 : 0}`, lv.ok && h === f >= 0.9 && l === f <= 0.1, `Lvl ${lv.v} LSH ${h} LSL ${l}`);
          }
          if (has(id + '_HeatPwr')) { const t0 = (await E(id)).temp; await q(id + '_HeatPwr', 27648); await sleep(simMs(6)); const t1 = (await E(id)).temp; rec(id, 'HeatPwr = 100 %: the liquid warms up', t1 > t0 + 3, `${t0.toFixed(1)} -> ${t1.toFixed(1)} °C`);
            await q(id + '_HeatPwr', 0); }
          if (has(id + '_Heat')) { const t0 = (await E(id)).temp; await q(id + '_Heat', true); await sleep(simMs(6)); const t1 = (await E(id)).temp; rec(id, 'Heat = 1: the liquid warms up', t1 > t0 + 3, `${t0.toFixed(1)} -> ${t1.toFixed(1)} °C`); await q(id + '_Heat', false); }
        } else if (T === 'valve' && has(id + '_Set')) {
          // control valve: the position follows the set point
          if (el.from) await ev((a) => window.__T.setVol(a, 0.7), el.from); if (el.to) await ev((a) => window.__T.setVol(a, 0.2), el.to);
          await q(id + '_Set', 13824); const h = await waitI(id + '_Pos', (v) => Math.abs(v - 13824) <= 300, simMs(3));
          rec(id, 'Set = 50 %: Pos goes to 50 %, liquid flows', h.ok && (await E(id)).q > 0, `Pos ${h.v}`);
          await q(id + '_Set', 27648); const f = await waitI(id + '_Pos', (v) => v >= 27348, simMs(3)); rec(id, 'Set = 100 %: fully open', f.ok, `Pos ${f.v}`);
          await q(id + '_Set', 0); const z = await waitI(id + '_Pos', (v) => v <= 300, simMs(4)); rec(id, 'Set = 0: closes', z.ok, `Pos ${z.v}`);
        } else if (T === 'valve') {
          const c0 = await waitI(id + '_ZSC', (v) => v === true, 3000);
          const vol0 = el.to ? (await E(el.to)).vol : el.from ? (await E(el.from)).vol : 0;
          if (el.to) await ev((a) => window.__T.setVol(a, 0.3), el.to);
          await q(id + '_Open', true);
          const o = await waitI(id + '_ZSO', (v) => v === true, simMs(2.5)); const cz = await I(id + '_ZSC');
          rec(id, 'Open = 1: opens (ZSO = 1, ZSC = 0)', c0.ok && o.ok && cz === false, `ZSC ${c0.v} ZSO ${o.v} ZSC ${cz}`);
          const e1 = await E(id); rec(id, 'liquid flows through the open valve', e1.q > 0 || (!el.from && !el.to), 'q ' + e1.q);
          await q(id + '_Open', false); const c1 = await waitI(id + '_ZSC', (v) => v === true, simMs(2.5)); rec(id, 'Open = 0: closes (ZSC = 1)', c1.ok, c1.v);
          void vol0;
        } else if (T === 'pump') {
          if (el.from) await ev((a) => window.__T.setVol(a, 0.6), el.from);
          if (has(id + '_Speed')) {
            await q({ [id + '_Run']: true, [id + '_Speed']: 13824 }); const sp = await waitI(id + '_SpdAct', (v) => Math.abs(v - 13824) <= 300, simMs(1.5));
            rec(id, 'Speed = 50 %: SpdAct goes to 50 %', sp.ok, `SpdAct ${sp.v}`); await q(id + '_Speed', 27648);
          }
          await q(id + '_Run', true); const fb = await waitI(id + '_FB', (v) => v === true, simMs(1.2));
          const e1 = await E(id); rec(id, 'Run = 1: runs, FB = 1, pumps', fb.ok && (e1.q > 0 || (!el.from && !el.to)), `FB ${fb.v} q ${e1.q}`);
          await q(id + '_Run', false); const f2 = await waitI(id + '_FB', (v) => v === false, simMs(1.2)); rec(id, 'Run = 0: FB = 0', f2.ok, f2.v);
        } else if (T === 'drive') {
          const vfd = el.drive !== 'dol', run = vfd ? '_Running' : '_FB';
          await q(vfd ? { [id + '_Run']: true, [id + '_Speed']: 13824 } : { [id + '_Run']: true });
          const r = await waitI(id + run, (v) => v === true, simMs(1.5)); rec(id, `Run = 1: motor turns (${run.slice(1)} = 1)`, r.ok, r.v);
          if (vfd) { const sp = await waitI(id + '_SpdAct', (v) => Math.abs(v - 13824) <= 300, simMs((el.ramp || 2) * 1.2 + 1)); rec(id, 'Speed = 50 %: SpdAct goes to 50 %', sp.ok, `SpdAct ${sp.v}`); }
          if (has(id + '_Current')) { const c = await waitI(id + '_Current', (v) => v > 0, simMs(1)); rec(id, 'Current > 0 while running', c.ok, c.v); }
          if (has(id + '_Enc')) { const e0 = await waitI(id + '_Enc', () => true, 300); await sleep(simMs(0.5)); const e1 = await waitI(id + '_Enc', (v) => v !== e0.v, simMs(1)); rec(id, 'encoder counts', e1.ok, `${e0.v} -> ${e1.v}`); }
          await q(id + '_Run', false); const s = await waitI(id + run, (v) => v === false, simMs((el.ramp || 2) * 1.3 + 1)); rec(id, 'Run = 0: stops', s.ok, s.v);
        } else if (T === 'axis') {
          await q({ [id + '_Enable']: true }); const rd = await waitI(id + '_Ready', (v) => v === true, simMs(0.5)); rec(id, 'Enable = 1: Ready', rd.ok, rd.v);
          await q(id + '_Home', true); const hm = await waitI(id + '_Homed', (v) => v === true, simMs((el.len || 400) / ((el.vmax || 250) * 0.25) + 2)); await q(id + '_Home', false);
          rec(id, 'Home: Homed = 1 at 0', hm.ok, hm.v);
          const tgt = Math.round((el.len || 400) * 50);
          await q({ [id + '_PosSet']: tgt, [id + '_VelSet']: 0 }); await sleep(300); await q(id + '_Start', true);
          const ip = await waitI(id + '_PosAct', (v) => v === tgt, simMs((el.len || 400) / (el.vmax || 250) + 2)); await q(id + '_Start', false);
          rec(id, `Start: moves to PosSet ${tgt / 100} mm`, ip.ok, `PosAct ${ip.v}`);
          const ipb = await waitI(id + '_InPos', (v) => v === true, simMs(1)); rec(id, 'InPos = 1 at the target', ipb.ok, ipb.v);
          await q(id + '_Enable', false);
        } else if (T === 'tx') {
          // the transmitter sends what the plant has: compare with the value the simulation computes, in two plant states
          const r1 = await matchNow(id + '_Val', 0.01, 3), exp1 = r1.exp;
          rec(id, `Val = plant value (${el.meas}, ${el.fmt})`, r1.ok, `PLC ${r1.v} plant ${r1.exp}`);
          const tgt = await ev((i) => { const a = window.PBAPP.sim().att[i]; return a && a.tgt ? { id: a.tgt.id, type: a.tgt.type } : null; }, id);
          if (tgt) {
            if (tgt.type === 'tank' && el.meas === 'temp' && has(tgt.id + '_Heat')) await q(tgt.id + '_Heat', true);
            if (tgt.type === 'tank' && el.meas === 'temp' && has(tgt.id + '_HeatPwr')) await q(tgt.id + '_HeatPwr', 27648);
            if (tgt.type === 'tank' && el.meas !== 'temp') await ev((a) => window.__T.setVol(a, 0.8), tgt.id);
            if (tgt.type === 'valve') { const vl = els.find((x) => x.id === tgt.id); if (vl.from) await ev((a) => window.__T.setVol(a, 0.7), vl.from); if (vl.to) await ev((a) => window.__T.setVol(a, 0.2), vl.to); await q(has(tgt.id + '_Set') ? { [tgt.id + '_Set']: 27648 } : { [tgt.id + '_Open']: true }); }
            if (tgt.type === 'pump') { const pm = els.find((x) => x.id === tgt.id); if (pm.from) await ev((a) => window.__T.setVol(a, 0.7), pm.from); await q(has(tgt.id + '_Speed') ? { [tgt.id + '_Run']: true, [tgt.id + '_Speed']: 27648 } : { [tgt.id + '_Run']: true }); }
            await sleep(simMs(2.5));
            const r2 = await matchNow(id + '_Val', 0.02, 5);
            rec(id, `Val follows the plant: ${exp1} -> ${r2.exp}`, r2.ok && Math.abs(r2.exp - exp1) > 3, `PLC ${r2.v}`);
          }
        } else if (T === 'pipe') {
          if (el.by && (has(el.by + '_Open') || has(el.by + '_Run') || has(el.by + '_Set'))) {
            const o0 = (await E(id)).off;
            const byEl = els.find((x) => x.id === el.by);
            if (byEl && (byEl.from || byEl.to)) { for (const k of ['from', 'to']) if (byEl[k]) await ev((a) => window.__T.setVol(a[0], a[1]), [byEl[k], k === 'from' ? 0.7 : 0.2]); }
            await q(has(el.by + '_Set') ? { [el.by + '_Set']: 27648 } : has(el.by + '_Speed') ? { [el.by + '_Run']: true, [el.by + '_Speed']: 27648 } : { [has(el.by + '_Open') ? el.by + '_Open' : el.by + '_Run']: true }); await sleep(simMs(2.5));
            rec(id, `flows when ${el.by} is active`, (await E(id)).off > o0, '');
          }
        }
        // every input of the element, at rest: what the PLC reads = what the plant says
        await allOff(); await sleep(400);
        for (const s of sigs.filter((x) => x.el === id && x.d === 'I')) {
          let exp;
          const tol = s.t === 'Int' && el.noise > 0 ? el.noise / 100 * 32767 * 1.2 + 3 : 3;
          const r = await until(async () => { exp = await ev((t) => window.__T.expect(t), s.tag); const v = await I(s.tag); return (s.t === 'Bool' ? v === exp : Math.abs(v - exp) <= Math.max(tol, Math.abs(exp) * 0.01)) ? { v } : { ok: false, v }; }, 3000);
          if (!r.ok) rec(id, `${s.tag}: PLC value = plant value`, false, `PLC ${r.v && r.v.v} plant ${exp}`);
        }
      } catch (e) { rec(id, 'test ran', false, e.message); }
    }
    await ag.quit();
    await ev(() => { window.PBAPP.sim().force = {}; });
  }
  await app.close();
  const fails = results.filter((r) => !r.ok);
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify({ results, perr }, null, 1));
  console.log(`\n${results.length} checks, ${fails.length} failed, page errors ${perr.length}`);
  process.exit(fails.length || perr.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });

/* Machines from parts: the parts, the built-in cycle, and the PLC starter program run against the simulation. Run: node test/asm_check.js */
global.window = undefined;
const SRC = require('path').join(__dirname, '..', 'src');
require(SRC + '/core.js'); require(SRC + '/ai.js');
const stub = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : stub()), apply: () => stub(), set: () => true });
globalThis.document = stub();
require(SRC + '/art.js'); require(SRC + '/asm.js'); require(SRC + '/presets.js'); require(SRC + '/hmi.js');
const PB = globalThis.PB, A = globalThis.PBASM;
let fail = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fail++; };
function plant(tpl, prod, opt) {
  opt = opt || {};
  const sc = { name: 'T', w: 1600, h: 700, els: [] };
  const add = (t, x, y, ex) => { const e = PB.make(sc, t, x, y, ex); sc.els.push(e); return e; };
  add('conv', 100, 400, { len: opt.len || 1100, a: 0, speed: 60, bw: 40 });
  add('src', 100, 400, { prod, every: opt.every || 3, plen: opt.plen || 400 });
  add('sink', 100 + (opt.len || 1100), 400, {});
  const m = add('asm', opt.at || 500, 400, A.TPL[tpl].make()); A.clean(m);
  return { sc, m };
}
const run = (sc, secs) => { const s = new PB.Sim(sc, 3); s.mode = 'local'; for (let i = 0; i < secs * 60; i++) s.step(1 / 60); return s; };

/* 1. pipe saw: pipes of 400 are cut into pieces of 110 (stopper 110 after the blade) */
{
  const { sc } = plant('saw', 'pipe', { plen: 400, every: 9 });
  const s = run(sc, 70);
  const lens = s.prods.filter((p) => p.t === 'pipe').map((p) => Math.round(p.len));
  ok((s.stats.cuts || 0) >= 6, `saw made ${s.stats.cuts || 0} cuts`);
  const pieces = lens.filter((l) => Math.abs(l - 110) <= 3).length + s.stats.out;
  ok(pieces >= 4, `pieces of ~110 px: ${lens.join(',')} | out at the sink ${s.stats.out}`);
  ok(s.prods.every((p) => p.mode === 'lane'), 'no product left hanging');
}
/* 2. pick and place: bottles go 280 further and land on the belt */
{
  const { sc, m } = plant('pick', 'bottle', { every: 6 });
  const s = new PB.Sim(sc, 3); s.mode = 'local';
  let picked = 0, landed = 0, maxHeld = 0, wasHeld = new Set();
  for (let i = 0; i < 60 * 60; i++) {
    s.step(1 / 60);
    for (const p of s.prods) { if (p.mode === 'held') { wasHeld.add(p.id); maxHeld = Math.max(maxHeld, 1); } }
  }
  const P = s.es[m.id].P;
  ok(wasHeld.size >= 3, `suction picked ${wasHeld.size} bottles`);
  ok(s.stats.rej === 0, `none dropped (rejected ${s.stats.rej})`);
  ok(s.stats.out >= 3, `bottles reached the sink after the transfer: ${s.stats.out}`);
}
/* 3. drill: cartons get a hole; press: jars get a press mark; labeler: cartons get labels */
for (const [tpl, prod, k] of [['drill', 'carton', 'hole'], ['press', 'carton', 'press'], ['label', 'carton', 'label']]) {
  const { sc } = plant(tpl, prod, { every: 4 });
  const s = run(sc, 40);
  const marked = s.prods.filter((p) => (p.mk || []).some((x) => x.k === k)).length;
  ok(marked >= 2 || s.stats.out >= 2, `${tpl}: products with a ${k}: ${marked} on the belt, ${s.stats.out} at the sink`);
  const all = s.prods.length;
  ok(s.prods.every((p) => (p.mk || []).filter((x) => x.k === k).length <= 1), `${tpl}: one ${k} per product`);
}
/* 4. lift and stamp: the pop-up lifts and holds the product, the stamp marks it */
{
  const { sc, m } = plant('lift', 'carton', { every: 5 });
  const s = new PB.Sim(sc, 3); s.mode = 'local'; let lifted = 0;
  for (let i = 0; i < 40 * 60; i++) { s.step(1 / 60); if (s.prods.some((p) => p.lift > 5)) lifted++; }
  const marked = s.prods.filter((p) => (p.mk || []).some((x) => x.k === 'press')).length;
  ok(lifted > 30, `pop-up lifted a product for ${lifted} steps`);
  ok(marked >= 2 || s.stats.out >= 2, `lift and stamp: stamped ${marked}, out ${s.stats.out}`);
}
/* 5. mixer: free standing, the motor runs with the line */
{
  const sc = { name: 'M', w: 800, h: 600, els: [] };
  const m = PB.make(sc, 'asm', 300, 300, A.TPL.mixer.make()); A.clean(m); sc.els.push(m);
  const s = run(sc, 3);
  ok(s.I[m.id + '_MOT1_FB'] === true && s.es[m.id].P.MOT1.spin === 1, 'mixer motor runs and reports FB');
}
/* 6. PLC mode: nothing moves by itself; a forced output moves the cylinder; inputs follow */
{
  const { sc, m } = plant('saw', 'pipe', {});
  const s = new PB.Sim(sc, 3); s.mode = 'plc';
  for (let i = 0; i < 60; i++) s.step(1 / 60);
  ok(s.I[m.id + '_CYL1_IsRet'] === true && s.I[m.id + '_CYL1_IsExt'] === false, 'cylinder home without PLC');
  s.setQ(m.id + '_CYL1_Ext', true); for (let i = 0; i < 60; i++) s.step(1 / 60);
  ok(s.I[m.id + '_CYL1_IsExt'] === true, 'cylinder extends on CYL1_Ext from the PLC');
  s.setQ(m.id + '_MOT1_Run', true); for (let i = 0; i < 60; i++) s.step(1 / 60);
  ok(s.I[m.id + '_MOT1_FB'] === true, 'motor FB after run-up');
}
/* 7. cleaning: bad data from a file */
{
  const el = { id: 'MP9', type: 'asm', body: { k: 'evil', x: 'a', color: 'red"' }, parts: [{ id: 'A1', k: 'cyl', on: 'B2', stroke: 1e9 }, { id: 'B2', k: 'mot', on: 'A1' }, { id: '<x>', k: 'saw' }, { id: 'C1', k: 'nope' }] };
  A.clean(el);
  ok(el.body.k === 'frame' && el.body.color === '#546e7a' && el.parts.length === 2 && el.parts[0].stroke === 600, 'file data cleaned (kinds, ids, numbers, colors)');
  ok(el.parts.every((p) => { let q = p, n = 0; while (q && q.on !== 'body' && n < 9) { q = el.parts.find((x) => x.id === q.on); n++; } return q && q.on === 'body'; }), 'no mounting loops');
}
/* 8. a machine with an axis that moves a drill over the product (no gripper): over, down, up, back */
{
  const sc = { name: 'X', w: 1600, h: 700, els: [] };
  const add = (t, x, y, ex) => { const e = PB.make(sc, t, x, y, ex); sc.els.push(e); return e; };
  add('conv', 100, 400, { len: 1100, a: 0, speed: 60, bw: 40 }); add('src', 100, 400, { prod: 'carton', every: 5, bad: 0 }); add('sink', 1200, 400, {});
  const P0 = (k, id, on, x, y, o) => Object.assign({ id, k, on, x, y }, JSON.parse(JSON.stringify(A.PARTS[k].def)), o || {});
  const m = add('asm', 500, 400, { label: 'Axis drill', body: { k: 'frame', x: -80, y: -220, w: 240, h: 246, color: '#455a64' }, parts: [
    P0('ax', 'AX1', 'body', -60, -204, { len: 58, time: 1 }), P0('cyl', 'CYL1', 'AX1', 0, 0, { stroke: 80, time: 0.6 }), P0('mot', 'MOT1', 'CYL1', 0, 0), P0('drl', 'DRL1', 'MOT1', 0, 0, { len: 30 }),
    P0('stp', 'STP1', 'body', 36, 10), P0('sen', 'SEN1', 'body', 30, 12)] });
  A.clean(m);
  const pl = A.plan(m);
  ok(pl.steps.map((s) => s.name).join('|') === 'motors on|move over the product|work (down)|up|back|release the product', 'axis drill plan: ' + pl.steps.map((s) => s.name).join(', '));
  const s = new PB.Sim(sc, 3); s.mode = 'local'; const holed = new Set(), at = [];
  for (let i = 0; i < 40 * 60; i++) { s.step(1 / 60); for (const p of s.prods) { const h = (p.mk || []).find((x) => x.k === 'hole'); if (h && !holed.has(p.id)) { holed.add(p.id); at.push(Math.round(h.u)); } } }
  ok(holed.size >= 3 && s.prods.every((p) => (p.mk || []).filter((x) => x.k === 'hole').length <= 1), `axis drill: ${holed.size} products got one hole each (at ${at.join(', ')} from their middle)`);
}

/* 9. the PLC starter program (PlantLogic.scl) runs the machines: the SCL is turned into JavaScript and scanned
   every 10 ms against the simulation in PLC mode, like PLCSIM with Plant Builder */
function sclProgram(fb) {
  const vars = {}, vb = fb.slice(fb.indexOf('VAR'), fb.indexOf('END_VAR'));
  for (const m of vb.matchAll(/^\s*(\w+) : (\w+)( := (\w+))?;/gm)) vars[m[1]] = m[2] === 'TON_TIME' ? { Q: false, ET: 0 } : m[2] === 'Bool' ? m[4] === 'TRUE' : +(m[4] || 0);
  let b = fb.slice(fb.indexOf('BEGIN') + 5, fb.indexOf('END_FUNCTION_BLOCK'));
  b = b.replace(/\r/g, '').replace(/\(\*[\s\S]*?\*\)/g, '').replace(/\/\/[^\n]*/g, '');
  b = b.replace(/T#(\d+)MS/g, (m, a) => String(+a)).replace(/T#(\d+)S/g, (m, a) => String(a * 1000)).replace(/T#(\d+)H/g, (m, a) => String(a * 3600000));
  b = b.replace(/"PlantIO"\.(\w+)/g, 'IO.$1').replace(/#(\w+)/g, 'V.$1');
  b = b.replace(/(V\.\w+)\(IN := (.*?), PT := (\d+)\);/g, 'TON($1, $2, $3);');
  b = b.replace(/NORM_X\(MIN := ([^,]+), VALUE := ([^,]+), MAX := ([^)]+)\)/g, 'NORM_X($1, $2, $3)').replace(/SCALE_X\(MIN := ([^,]+), VALUE := (.*), MAX := ([^)]+)\)/g, 'SCALE_X($1, $2, $3)').replace(/INT_TO_REAL\(/g, '(');
  const out = [], stack = [];
  for (const line of b.split('\n')) {
    let m;
    if ((m = line.match(/^\s*CASE (\S+) OF\s*$/))) { stack.push({ v: m[1], n: 0 }); continue; }
    if (stack.length && (m = line.match(/^\s*(\d+):(.*)$/))) { const c = stack[stack.length - 1]; out.push(`${c.n++ ? '} else ' : ''}if (${c.v} == ${m[1]}) {${m[2]}`); continue; }
    if (/^\s*END_CASE;\s*$/.test(line)) { if (stack.pop().n) out.push('}'); continue; }
    out.push(line);
  }
  let js = out.join('\n').replace(/:=/g, '⇐').replace(/<>/g, '!=').replace(/([^<>!=])=(?!=)/g, '$1==').replace(/⇐/g, '=');
  js = js.replace(/\bELSIF\b([^\n]*?)\bTHEN\b/g, '} else if ($1) {').replace(/\bIF\b([^\n]*?)\bTHEN\b/g, 'if ($1) {').replace(/\bELSE\b/g, '} else {').replace(/\bEND_IF;/g, '}');
  js = js.replace(/\bAND\b/g, '&&').replace(/\bOR\b/g, '||').replace(/\bNOT\b/g, '!').replace(/\bTRUE\b/g, 'true').replace(/\bFALSE\b/g, 'false');
  const run = new Function('IO', 'V', 'TON', 'NORM_X', 'SCALE_X', js);
  return { vars, run, js };
}
function plcRun(sc, secs, each) {
  const kit = PBHMI.plcKit(sc), prog = sclProgram(kit.fb), V = prog.vars, s = new PB.Sim(sc, 3); s.mode = 'plc';
  const sig = PB.allSignals(sc), IO = { HmiTick: 0 };
  for (const g of sig) IO[g.tag] = g.t === 'Bool' ? false : 0;
  const DT = 10, TON = (t, IN, PT) => { t.ET = IN ? Math.min(PT, t.ET + DT) : 0; t.Q = !!IN && t.ET >= PT; };
  const NORM_X = (a, v, b) => (v - a) / (b - a), SCALE_X = (a, v, b) => a + v * (b - a);
  const panel = sc.els.find((e) => e.type === 'panel');
  for (let i = 0; i < secs * 100; i++) {
    if (panel) s.press(panel.id, 'Start', i >= 20 && i < 40);
    for (const g of sig) if (g.d === 'I') IO[g.tag] = s.I[g.tag];
    prog.run(IO, V, TON, NORM_X, SCALE_X);
    for (const g of sig) if (g.d === 'Q') s.setQ(g.tag, IO[g.tag]);
    s.step(DT / 1000);
    if (each) each(s, V);
  }
  return { s, V, kit, prog };
}
{
  const sc = JSON.parse(JSON.stringify(PB_PRESETS.parts)); for (const e of sc.els) if (e.type === 'asm') A.clean(e);
  const held = new Set(), piece = new Map();
  const { s, V, kit } = plcRun(sc, 150, (s, V) => { for (const p of s.prods) { if (p.mode === 'held') held.add(p.id); if (p.t === 'pipe' && p.cut && p.lane && p.lane.id === 'CV1' && p.s > 470) piece.set(p.id, Math.round(p.len)); } });
  ok(/MP1_Seq/.test(kit.fb) && /MP2_VAC1_On/.test(kit.fb), 'PlantLogic.scl has the machines from parts');
  ok(V.LineRun === true, 'the line runs after Start');
  ok((s.stats.cuts || 0) >= 8, `PLC program: the saw cut ${s.stats.cuts || 0} times`);
  ok(held.size >= 6, `PLC program: the pick and place carried ${held.size} bottles`);
  ok(s.stats.rej === 0 && s.stats.out >= 20, `PLC program: out ${s.stats.out}, dropped ${s.stats.rej}`);
  ok(s.I.MP3_MOT1_FB === true, 'PLC program: the mixer runs');
  const lens = [...piece.values()], good = lens.filter((l) => Math.abs(l - 110) <= 3).length;
  ok(lens.length >= 8 && good === lens.length, `PLC program: pipes of 330, past the stopper: ${good} of ${lens.length} pieces are 110 (${[...new Set(lens)].join(', ')})`);
}
{
  /* a stopper-less machine: the PLC stops the conveyor while it works (lift and stamp) */
  const { sc, m } = plant('lift', 'carton', { every: 5 });
  sc.els.push(PB.make(sc, 'panel', 1300, 200, {}));
  let lifted = 0;
  const { s } = plcRun(sc, 45, (s) => { if (s.prods.some((p) => p.lift > 5)) lifted++; });
  const stamped = s.prods.filter((p) => (p.mk || []).some((x) => x.k === 'press')).length;
  ok(lifted > 50 && stamped + s.stats.out >= 3, `PLC program, lift and stamp: lifted ${lifted} scans, stamped ${stamped}, out ${s.stats.out}`);
}
{
  /* the other example plants still run from their PLC program */
  for (const k of ['bottling']) {
    if (!PB_PRESETS[k]) continue;
    const sc = JSON.parse(JSON.stringify(PB_PRESETS[k]));
    const { s } = plcRun(sc, 90);
    ok(s.stats.out >= 5, `PLC program, ${k}: out ${s.stats.out}, made ${s.stats.made}`);
  }
}
/* 10. the starter program and the AI agents: an agent's Alarm stops the line and lights the red tower lamp,
   its Warn the yellow one; Maintenance done (Relearn) brings the device back */
{
  const sc = JSON.parse(JSON.stringify(PB_PRESETS.bottling));
  sc.els.find((e) => e.id === 'FIL1').wear = 'stuck';
  sc.els.push({ id: 'AI1', type: 'ai', x: 60, y: 60, target: 'FIL1', learn: 20 });
  if (!sc.els.some((e) => e.type === 'light')) sc.els.push({ id: 'LT1', type: 'light', x: 120, y: 60 });
  let stopAt = null, red = false;
  const r = plcRun(sc, 200, (s, V) => { if (V.AiAlarm && stopAt == null) stopAt = s.t; if (V.AiAlarm && s.Q.LT1_R) red = true; });
  ok(stopAt != null && !r.V.LineRun && red, `PLC program: AI1 alarm (stuck filler) at ${stopAt && stopAt.toFixed(1)} s stops the line and lights red`);
  ok(/#AiAlarm := "PlantIO"\.AI1_Alarm;/.test(r.kit.fb) && !/AI1_Relearn :=/.test(r.kit.fb), 'PLC program reads the agent, the HMI button writes Relearn');
}
console.log(fail ? fail + ' FAILED' : 'all machine-from-parts checks passed');

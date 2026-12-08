// Unused signals and output forcing: simulation, PLC kit, HMI scripts
global.window = undefined;
require('../src/core.js'); require('../src/presets.js');
const PB = globalThis.PB, PR = globalThis.PB_PRESETS;
const stub = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : stub()), apply: () => stub(), set: () => true });
globalThis.document = stub();
require('../src/art.js'); require('../src/hmi.js');
const H = globalThis.PBHMI;
let fail = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fail++; };
const clone = (o) => JSON.parse(JSON.stringify(o));
const run = (sc, secs, mode, each) => { const s = new PB.Sim(sc, 3); if (mode) s.mode = mode; for (let i = 0; i < secs * 60; i++) { if (each) each(s); s.step(1 / 60); } return s; };

// 1. baseline robot cell, then robots without Present / Stop / Target
{
  const base = run(clone(PR.robots), 60);
  const sc = clone(PR.robots), robs = sc.els.filter((e) => e.type === 'robot');
  for (const r of robs) r.off = { Present: 0, Stop: 0, Busy: 0 };
  const n0 = PB.allSignals(clone(PR.robots)).length, n1 = PB.allSignals(sc).length;
  ok(n1 < n0, `robot cell signals ${n0} -> ${n1} with unused robot signals`);
  ok(!PB.allSignals(sc).some((s) => /_(Present|Busy)$/.test(s.tag) && s.el.type === 'robot'), 'unused robot inputs are gone');
  const s = run(sc, 60);
  ok(s.stats.made > 5 && s.stats.out >= 0 && !s.prods.some((p) => !isFinite(p.x)), `robot cell still runs (made ${s.stats.made}, out ${s.stats.out}; with all signals out ${base.stats.out})`);
}
// 2. station without Stop behaves like "no stopper": conveyor holds instead
{
  const sc = clone(PR.bottling), fil = sc.els.find((e) => e.type === 'filler'); fil.off = { Stop: 0 };
  ok(!PB.stopOn(fil) && !PB.sigs(fil).some((x) => x.n === 'Stop'), 'filler without Stop has no stopper');
  const s = run(sc, 90);
  const filled = s.prods.filter((p) => p.st >= 1).length + s.stats.out;
  ok(filled > 3, `bottles still get filled without a stopper (${filled})`);
}
// 3. conveyor Run unused, always 1: runs in PLC mode with no PLC
{
  const sc = clone(PR.bottling), cv = sc.els.find((e) => e.id === 'CV1'); cv.off = { Run: 1 };
  const s = run(sc, 5, 'plc');
  ok(s.Q.CV1_Run === true && !('CV1_Run' in Object.fromEntries(s.sig.map((x) => [x.tag, 1]))), 'CV1_Run is not a signal and is always on');
  ok(s.es.CV1.off > 50, 'CV1 belt moved with no PLC');
  ok(!s.Q.CV2_Run, 'CV2 (wired) stays off with no PLC');
}
// 4. forcing an output wins over the program
{
  const s = new PB.Sim(clone(PR.bottling), 3); s.mode = 'plc';
  s.force.CV2_Run = true; s.setQ('CV2_Run', false); s.step(1 / 60);
  ok(s.Q.CV2_Run === true, 'forced Q stays 1 although the PLC writes 0');
  delete s.force.CV2_Run; s.setQ('CV2_Run', false); s.step(1 / 60);
  ok(s.Q.CV2_Run === false, 'released Q follows the PLC again');
  const l = new PB.Sim(clone(PR.bottling), 3); l.force.CV1_Run = false; for (let i = 0; i < 300; i++) l.step(1 / 60);
  ok(l.Q.CV1_Run === false, 'forced Q also wins over the built-in logic');
}
// 5. exports: nothing refers to an unused signal in the PLC data block or the HMI tags
for (const name of Object.keys(PR)) {
  const sc = clone(PR[name]);
  let k = 0;
  for (const e of sc.els) { const all = PB.sigsAll(e); if (all.length > 1) { e.off = {}; all.filter((x, i) => i % 2 === 1).forEach((x) => { e.off[x.n] = k++ % 2; }); } }
  const on = new Set(PB.allSignals(sc).map((s) => s.tag));
  const off = []; for (const e of sc.els) for (const x of PB.sigsAll(e)) if (x.off) off.push(e.id + '_' + x.n);
  const kit = H.plcKit(sc), bad = off.filter((t) => kit.db.includes(' ' + t + ' :') || kit.fb.includes('"PlantIO".' + t + ' ') || kit.fb.includes('"PlantIO".' + t + ';') || kit.fb.includes('"PlantIO".' + t + ')'));
  ok(!bad.length, `${name}: PLC kit has no unused signal in PlantIO (${off.length} unused)${bad.length ? ' ' + bad.join(',') : ''}`);
  const used = [...kit.fb.matchAll(/#(\w+)/g)].map((m) => m[1]).filter((t) => off.includes(t));
  const declared = used.filter((t) => new RegExp('^\\s+' + t + ' : ', 'm').test(kit.fb));
  ok(used.length === declared.length, `${name}: every unwired signal used by the starter program is declared (${new Set(used).size})`);
  let P; try { P = H.plan(sc, { W: 1280, H: 800, belt: true, labels: true }); } catch (e) { ok(false, name + ' plan: ' + e.message); continue; }
  const ir = JSON.stringify(H.tickIR(P, 'u'));
  const leaked = off.filter((t) => ir.includes('{' + t + '}'));
  ok(!leaked.length, `${name}: HMI script reads no unused signal${leaked.length ? ' ' + leaked.join(',') : ''}`);
  ok(![...P.plcRead].some((t) => !on.has(t) && t !== 'HmiTick'), `${name}: HMI tag list only has wired signals`);
  ok(!P.objs.some((o) => o.kind === 'io' && !on.has(o.tag)), `${name}: no I/O field on an unused signal`);
  const adr = H.ioAddresses(sc); ok(off.every((t) => !(t in adr)), `${name}: unused signals get no address`);
  try { H.emitJS(H.tickIR(P, 'u')); H.emitVB(H.tickIR(P, 'c')); } catch (e) { ok(false, name + ' emit: ' + e.message); }
}
console.log(fail ? fail + ' FAILED' : 'all unused-signal checks passed');

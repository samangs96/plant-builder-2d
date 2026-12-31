// Test plants: the example plants plus one scene with the variants they do not use.
require('../../src/core.js');
{ const stub = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : stub()), apply: () => stub(), set: () => true }); if (!globalThis.document) globalThis.document = stub(); }
require('../../src/art.js'); require('../../src/asm.js'); require('../../src/presets.js'); require('../../src/hmi.js');
const PB = globalThis.PB, P = globalThis.PB_PRESETS;
const clone = (o) => JSON.parse(JSON.stringify(o));
const el = (type, id, x, y, extra) => Object.assign({ id, type, x, y }, clone(PB.CAT[type].def), extra || {});
const variants = { name: 'IO variants', w: 1500, h: 1000, els: [
  el('src', 'SRCV', 80, 120, { ctl: 'plc', prod: 'can', every: 1.5, bad: 0 }),
  el('conv', 'CVV1', 80, 120, { len: 900, speed: 150 }),
  el('prox', 'PXI', 200, 120, { sense: 'inductive' }),
  el('prox', 'PXC', 260, 120, { sense: 'capacitive', inv: true }),
  el('dist', 'DSA', 340, 120, { out: 'analog', fmt: 'tc' }),
  el('dist', 'DSD', 420, 120, { out: 'digital', sense: 'laser', inv: true }),
  el('vision', 'CAMX', 500, 120, { trig: 'ext', check: 'type', ptype: 'can' }),
  el('scale', 'WSN', 580, 120, { fmt: 'tc' }),
  el('machine', 'MD2', 680, 120, { move: 'down', drive: 'double', apos: true, effect: 'fill', stopper: true, label: 'FILL2' }),
  el('machine', 'MT', 800, 120, { move: 'turn', effect: 'label', stopper: true, label: 'TURN' }),
  el('sink', 'EXV', 980, 120),
  el('src', 'SRCW', 80, 320, { prod: 'jar', every: 3, bad: 0 }),
  el('conv', 'CVV2', 80, 320, { len: 700, speed: 120 }),
  el('machine', 'MRJ', 400, 320, { move: 'across', drive: 'single', effect: 'reject', side: 'L', stopper: false, label: 'REJ' }),
  el('machine', 'MW', 550, 320, { move: 'work', effect: 'close', stopper: false, label: 'OVEN' }),
  el('sink', 'EXW', 780, 320),
  el('button', 'SL', 100, 520, { label: 'LATCH', act: 'latch', nc: true, lamp: true, color: 'blue' }),
  el('selector', 'SA3', 200, 520, { labels: 'A|B|C', key: true }),
  el('estop', 'ES2', 300, 520),
  el('pot', 'RT', 400, 520, { fmt: 'tc', max: 50, start: 20 }),
  el('lamp', 'HB', 500, 520, { blink: true, color: 'yellow' }),
  el('display', 'DV', 620, 520, { src: '', style: 'bar' }),
  el('alarm', 'ALQ', 760, 520, { src: '', text: 'Motor fault' }),
  el('textdisp', 'TDV', 900, 520),
  el('tank', 'TKV', 220, 840, { heat: true, lvl: 0.5, cap: 400 }),
  el('valve', 'XVV', 100, 700, { from: '', to: 'TKV', rate: 20, auto: 'fill' }),
  el('pump', 'PMV', 420, 900, { from: 'TKV', to: '', rate: 15, auto: 'drain' }),
  el('tx', 'TTV', 320, 780, { meas: 'temp', target: 'TKV', fmt: 'tc' }),
  el('tx', 'LTV', 320, 830, { meas: 'level', target: 'TKV', fmt: 'eng' }),
  el('tx', 'PTV', 520, 860, { meas: 'press', target: 'PMV', fmt: 's7' }),
  el('tx', 'FTV', 520, 940, { meas: 'flow', target: 'PMV', fmt: 's7' }),
  el('tx', 'FTX', 100, 650, { meas: 'flow', target: 'XVV', fmt: 's7' }),
  el('rig', 'MKV', 1200, 560, { x_on: true, y_on: true, z_on: true, apos: true, fmt: 'tc', m_rev: true, tool: 'drill', body: 'table' }),
] };
const SCENES = { bottling: clone(P.bottling), packaging: clone(P.packaging), tanks: clone(P.tanks), robots: clone(P.robots), sensors: clone(P.sensors), own: clone(P.own), kit: clone(P.kit), parts: clone(P.parts), pid: clone(P.pid), drives: clone(P.drives), pharma: clone(P.pharma), food: clone(P.food), variants };
/* the test PLC finds the signals by address: every plant gets free addresses, like a click on "Assign free" */
for (const k of Object.keys(SCENES)) globalThis.PBHMI.assignFree(SCENES[k], 0);
module.exports = { SCENES, PB };
if (require.main === module) {
  const types = new Set(); let total = 0;
  for (const [k, sc] of Object.entries(SCENES)) {
    const A = PB.analyze(clone(sc)), sigs = PB.allSignals(sc); total += sigs.length;
    for (const e of sc.els) { types.add(e.type); if ((PB.CAT[e.type].kind === 'on' || e.type === 'src' || e.type === 'sink' || e.type === 'robot' || e.type === 'tx') && !A.att[e.id]) console.log('NOT ATTACHED', k, e.id); }
    console.log(k.padEnd(10), 'elements', sc.els.length, 'signals', sigs.length);
  }
  console.log('types', types.size, 'of', Object.keys(PB.CAT).length, 'signals total', total);
}

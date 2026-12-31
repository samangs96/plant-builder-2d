/* Plant Builder 2D - core: catalog, geometry and simulation.
   Shared by the builder page and by the exported HMI control, so it must not touch the DOM. */
(function (root) {
'use strict';
const D2R = Math.PI / 180, RAW = 27648, MM = 4;
/* PI controller of the built-in logic, output 0..1 with anti-windup: kp per unit of error, ti in s */
function PI(e, k, err, kp, ti, dt) {
  const ik = k + 'I'; let i = e[ik] || 0; const p = kp * err, y = p + i;
  if (!((y >= 1 && err > 0) || (y <= 0 && err < 0))) i += (kp / ti) * err * dt;
  e[ik] = clamp(i, -1, 1); return clamp(p + e[ik], 0, 1);
} /* MM = millimetres per drawing unit, for distances and heights */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const angDiff = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

/* Products: every type has six stages. 0 empty, 1-2 filling, 3 full, 4 closed, 5 labeled.
   HMI code = type code * 10 + stage (0 = empty pocket). */
const PRODUCTS = {
  bottle: { code: 1, name: 'Bottle', w: 20, h: 46, ops: ['fill', 'close', 'label'], liq: '#4fc3f7' },
  can:    { code: 2, name: 'Can', w: 22, h: 32, ops: ['fill', 'close', 'label'], liq: '#ff7043' },
  jar:    { code: 3, name: 'Jar', w: 26, h: 34, ops: ['fill', 'close', 'label'], liq: '#ffb300' },
  carton: { code: 4, name: 'Carton', w: 42, h: 36, ops: ['dose', 'close', 'label'] },
  tray:   { code: 5, name: 'Food tray', w: 44, h: 24, ops: ['dose', 'close', 'label'] },
  bag:    { code: 6, name: 'Bag', w: 32, h: 44, ops: ['dose', 'close', 'label'] },
  pallet: { code: 7, name: 'Pallet', w: 66, h: 54, ops: ['load', 'wrap', 'label'] },
  /* pharma: a glass vial (filled, stoppered and crimped, labeled), a pill bottle and a blister card (tablets counted in, sealed, printed) */
  vial:   { code: 9, name: 'Vial', w: 16, h: 32, ops: ['fill', 'close', 'label'], liq: '#f48fb1' },
  pillbottle: { code: 10, name: 'Pill bottle', w: 24, h: 38, ops: ['dose', 'close', 'label'] },
  blister: { code: 11, name: 'Blister card', w: 46, h: 20, ops: ['dose', 'close', 'label'] },
  /* a long product with its own length (p.len), lying along the belt; a saw cuts it into pieces */
  pipe:   { code: 8, name: 'Pipe', w: 240, h: 14, ops: [], long: true },
};
const PTYPES = Object.keys(PRODUCTS);
const STAGES = ['empty', 'filling 1/3', 'filling 2/3', 'full', 'closed', 'labeled'];
const OPS = { fill: [0, 3], dose: [0, 3], load: [0, 3], close: [3, 4], wrap: [3, 4], label: [4, 5] };
/* Weight in grams: container and content when full. A closed product gets 5 g (cap or lid), a label 1 g. */
const WEIGHT = { bottle: [350, 500], can: [15, 330], jar: [220, 380], carton: [120, 880], tray: [25, 400], bag: [8, 492], pallet: [25000, 24000], pipe: [1200, 0], vial: [12, 10], pillbottle: [22, 30], blister: [6, 9] };
/* Inductive sensors see metal only: cans, and the metal cap or lid of a closed bottle or jar. */
const METAL = (p) => p.t === 'can' || ((p.t === 'bottle' || p.t === 'jar' || p.t === 'vial') && p.st >= 4) || (p.t === 'blister' && p.st >= 4);
const SENS = { pe: 1, prox: 1, dist: 1, vision: 1, scale: 1, metal: 1 };
/* Raw value of an analog input. s7 = 0..27648 for 0..max (overrange up to 32511), tc = Beckhoff 0..32767, eng = the value itself. */
function anaRaw(v, max, fmt) {
  if (fmt === 'real') return Math.round(v * 100) / 100;
  if (fmt === 'eng') return clamp(Math.round(v), -32768, 32767);
  if (fmt === 'tc') return clamp(Math.round(v / (max || 1) * 32767), 0, 32767);
  return clamp(Math.round(v / (max || 1) * RAW), 0, 32511);
}
/* PLC data types of the signals: range and size in bytes */
const TYPES = { Bool: { b: 0 }, Int: { min: -32768, max: 32767, b: 2 }, Word: { min: 0, max: 65535, b: 2 }, DInt: { min: -2147483648, max: 2147483647, b: 4 }, DWord: { min: 0, max: 4294967295, b: 4 }, Real: { b: 4, real: true } };
const NUMT = ['Int', 'DInt', 'Real', 'Word', 'DWord'];
/* a value as the PLC type holds it */
function coerce(t, v) {
  if (t === 'Bool') return !!v;
  const T = TYPES[t] || TYPES.Int, x = +v;
  if (T.real) return isFinite(x) ? Math.fround(x) : 0;
  return isFinite(x) ? clamp(Math.round(x), T.min, T.max) : 0;
}
/* type of an analog value: Real when the format is engineering units as REAL */
const anaT = (fmt) => (fmt === 'real' ? 'Real' : 'Int');
const fmtDesc = (fmt, max, unit) => (fmt === 'real' ? `REAL in ${unit}` : fmt === 'eng' ? `in ${unit}` : fmt === 'tc' ? `0..32767 = 0..${max} ${unit} (Beckhoff)` : `0..27648 = 0..${max} ${unit} (S7)`);
const PE_KIND = { diffuse: 'Diffuse', retro: 'Retro-reflective', through: 'Through-beam' };

/* Stations sit on a conveyor. prog = timed operation, press = stroke with up/down limits, push = reject. */
const ST = {
  filler:     { op: 'fill',  cmd: 'Fill', done: 'Full', kind: 'prog',  dur: 2.4 },
  doser:      { op: 'dose',  cmd: 'Dose', done: 'Full', kind: 'prog',  dur: 2.4 },
  palletizer: { op: 'load',  cmd: 'Load', done: 'Full', kind: 'prog',  dur: 4.5 },
  capper:     { op: 'close', cmd: 'Down', kind: 'press', dur: 0.5 },
  wrapper:    { op: 'wrap',  cmd: 'Wrap', done: 'Done', kind: 'prog',  dur: 3 },
  labeler:    { op: 'label', cmd: 'Lab',  done: 'Done', kind: 'prog',  dur: 0.8 },
  pusher:     { op: 'push',  cmd: 'Push', kind: 'push',  dur: 0.25 },
  /* pharma and food */
  tabcount:   { op: 'dose',  cmd: 'Count', done: 'Full', kind: 'prog', dur: 2.2 },
  sealer:     { op: 'close', cmd: 'Seal', done: 'Done', kind: 'prog',  dur: 1.2 },
  printer:    { op: 'label', cmd: 'Print', done: 'Done', kind: 'prog', dur: 0.5 },
};

/* A machine the user builds: its motion, drive and what it does to the product decide which station kind it is. */
const LIN = (el) => el.move === 'down' || el.move === 'across';
function stDef(el) {
  if (!el) return null;
  if (el.type !== 'machine') return ST[el.type] || null;
  const eff = el.effect || 'none';
  if (LIN(el) && eff === 'reject') return { op: 'push', cmd: 'Ext', kind: 'push', dur: el.time || 0.5, ext: 'IsExt', ret: 'IsRet', mach: true };
  if (LIN(el) && eff === 'fill') return { op: 'fill', cmd: 'Ext', done: 'Done', kind: 'prog', dur: el.ptime || 2, mach: true };
  if (LIN(el)) return { op: eff, cmd: 'Ext', kind: 'press', dur: el.time || 0.6, dn: 'IsExt', up: 'IsRet', mach: true };
  return { op: eff, cmd: 'Run', done: 'Done', kind: 'prog', dur: el.ptime || 2, mach: true };
}
const EFF_TO = { fill: 3, close: 4, label: 5 };
/* the product's own operation that reaches the stage the machine's effect stands for (fill, dose or load; close or wrap; label) */
const opOf = (p, eff) => { const to = EFF_TO[eff]; if (!to) return null; for (const op of PRODUCTS[p.t].ops) if (OPS[op][1] === to) return op; return null; };
/* Transmitters: what they measure and their default range */
const TX = {
  temp: { name: 'Temperature', unit: '°C', range: 150, on: ['tank'] },
  press: { name: 'Pressure', unit: 'mbar', range: 100, on: ['tank', 'pump'] },
  flow: { name: 'Flow', unit: 'm³/h', range: 120, on: ['valve', 'pump'] },
  level: { name: 'Level', unit: '%', range: 100, on: ['tank'] },
};
const txUnit = (el, tg) => (el.meas === 'press' && tg && tg.type === 'pump' ? 'bar' : (TX[el.meas] || TX.temp).unit);
const txRange = (el, tg) => el.range > 0 ? el.range : (el.meas === 'press' && tg && tg.type === 'pump' ? 10 : (TX[el.meas] || TX.temp).range);
/* number display: linear scaling of a raw value */
function dispVal(el, raw) { const x0 = +el.x0 || 0, x1 = el.x1 == null ? 1000 : +el.x1, y0 = +el.y0 || 0, y1 = el.y1 == null ? 1000 : +el.y1; return x1 === x0 ? y0 : y0 + (raw - x0) * (y1 - y0) / (x1 - x0); }
const LAMPC = { green: '#00e676', red: '#ff1744', yellow: '#ffd600', blue: '#2979ff', white: '#f5f5f5', black: '#424242' };

/* kind: lane = carries products, on = sits on a lane, start/end = lane start/end, free = anywhere. */
const CAT = {
  conv:   { name: 'Conveyor', pre: 'CV', kind: 'lane', rot: 1, def: { a: 0, len: 240, speed: 80, bw: 40, enc: false, ppmm: 1 } },
  curve:  { name: 'Curve', pre: 'CU', kind: 'lane', rot: 1, def: { a: 0, r: 60, deg: 90, turn: 'R', speed: 80, bw: 40, enc: false, ppmm: 1 } },
  src:    { name: 'Feeder', pre: 'SRC', kind: 'start', def: { prod: 'bottle', every: 2.5, bad: 10, ctl: 'auto' } },
  sink:   { name: 'Exit', pre: 'EX', kind: 'end', def: { cnt: false } },
  pe:     { name: 'Photo-eye', pre: 'PE', kind: 'on', def: { kind: 'diffuse', laser: false, inv: false, fault: 'none' } },
  prox:   { name: 'Proximity sensor', pre: 'PX', kind: 'on', def: { sense: 'inductive', inv: false, fault: 'none' } },
  dist:   { name: 'Distance sensor', pre: 'DS', kind: 'on', def: { sense: 'ultrasonic', out: 'both', mount: 400, range: 600, sp: 300, fmt: 's7', inv: false, fault: 'none' } },
  vision: { name: 'Vision camera', pre: 'CAM', kind: 'on', def: { check: 'good', ptype: 'bottle', trig: 'self', dur: 0.15 } },
  scale:  { name: 'Checkweigher', pre: 'WS', kind: 'on', def: { len: 50, cap: 2000, fmt: 's7', noise: 0, fault: 'none' } },
  metal:  { name: 'Metal detector / X-ray', pre: 'MD', kind: 'on', def: { kind: 'metal', inv: false, fault: 'none' } },
  filler: { name: 'Filler', pre: 'FIL', kind: 'on', def: { dur: 2.4, stopper: true, tank: '', vol: 1 } },
  doser:  { name: 'Doser', pre: 'DOS', kind: 'on', def: { dur: 2.4, stopper: true } },
  capper: { name: 'Capper / press', pre: 'CAP', kind: 'on', def: { dur: 0.5, stopper: true } },
  labeler:{ name: 'Labeler', pre: 'LAB', kind: 'on', def: { dur: 0.8, stopper: true } },
  palletizer: { name: 'Palletizer', pre: 'PAL', kind: 'on', def: { dur: 4.5, stopper: true } },
  wrapper:{ name: 'Wrapper', pre: 'WRP', kind: 'on', def: { dur: 3, stopper: true } },
  pusher: { name: 'Pusher', pre: 'PSH', kind: 'on', def: { dur: 0.25, side: 'R', bin: true } },
  tabcount: { name: 'Tablet counter', pre: 'TC', kind: 'on', def: { dur: 2.2, stopper: true, tabs: 30 } },
  sealer: { name: 'Heat sealer', pre: 'SE', kind: 'on', def: { dur: 1.2, stopper: true, temp: 180 } },
  printer: { name: 'Serial printer', pre: 'PR', kind: 'on', def: { dur: 0.5, stopper: true, start: 1000 } },
  rig:    { name: 'Machine kit', pre: 'MK', kind: 'free', def: { label: 'Mixer', body: 'tank', tool: 'mixer', m_on: true, m_rev: false, x_on: false, xLen: 120, xTime: 3, y_on: false, yLen: 40, yTime: 2, z_on: true, zLen: 50, zTime: 2, apos: false, fmt: 's7', color: '#3949ab' } },
  robot:  { name: 'Robot arm', pre: 'RB', kind: 'free', def: { reach: 160, mode: 'move', from: '', to: '', at: -1, dur: 2.4 } },
  machine: { name: 'Own machine', pre: 'M', kind: 'on', def: { label: 'Press', move: 'down', drive: 'single', time: 0.6, ptime: 2, stroke: 26, effect: 'close', stopper: true, side: 'R', apos: false, body: 'frame', tool: 'ram', color: '#00897b' } },
  button: { name: 'Push button', pre: 'S', kind: 'free', def: { label: 'START', color: 'green', act: 'push', nc: false, lamp: false } },
  selector: { name: 'Selector / key switch', pre: 'SA', kind: 'free', def: { labels: 'MAN|AUTO', key: false } },
  estop:  { name: 'Emergency stop', pre: 'ES', kind: 'free', def: {} },
  lamp:   { name: 'Pilot lamp', pre: 'H', kind: 'free', def: { label: 'RUN', color: 'green', blink: false } },
  pot:    { name: 'Potentiometer', pre: 'R', kind: 'free', def: { label: 'SPEED', fmt: 's7', max: 100, unit: '%', start: 50 } },
  display: { name: 'Number display', pre: 'D', kind: 'free', def: { label: 'COUNTER', src: '', vt: 'Int', style: 'digits', x0: 0, x1: 1000, y0: 0, y1: 1000, dec: 0, unit: 'pcs', lo: '', hi: '' } },
  textdisp: { name: 'Text display', pre: 'TD', kind: 'free', def: { label: 'STATUS', lines: 'Stopped\nRunning\nFilling\nFault' } },
  alarm:  { name: 'Alarm', pre: 'AL', kind: 'free', def: { text: 'Tank level high', src: '' } },
  tx:     { name: 'Transmitter', pre: 'TT', kind: 'free', def: { meas: 'temp', target: '', fmt: 's7', range: 0 } },
  fan:    { name: 'Fan', pre: 'FAN', kind: 'free', def: { size: 1 } },
  drive:  { name: 'Motor with drive', pre: 'MOT', kind: 'free', def: { label: 'Motor', drive: 'vfd', ctl: 'vf', rev: false, rpm: 1450, amps: 7.5, ramp: 2, load: 60, tool: 'fan', mon: true, enc: false, ppr: 1024, wear: 'none', dsp: 75, trq0: 50, brake: false } },
  ai:     { name: 'AI agent', pre: 'AI', kind: 'free', def: { label: 'AI agent', target: '', learn: 60 } },
  axis:   { name: 'Servo axis', pre: 'AX', kind: 'free', rot: 1, def: { a: 0, label: 'Axis', len: 400, vmax: 250, acc: 1000, jog: true, enc: false, ppmm: 100, fault: 'none' } },
  light:  { name: 'Stack light', pre: 'LT', kind: 'free', def: {} },
  panel:  { name: 'Operator panel', pre: 'OP', kind: 'free', def: {} },
  tank:   { name: 'Tank', pre: 'TK', kind: 'free', def: { w: 80, h: 120, cap: 1000, lvl: 0.5, liq: '#4fc3f7', heat: false, tsp: 60, hm: 0 } },
  valve:  { name: 'Valve', pre: 'XV', kind: 'free', rot: 1, def: { a: 0, from: '', to: '', rate: 25, auto: 'fill' } },
  pump:   { name: 'Pump', pre: 'P', kind: 'free', rot: 1, def: { a: 0, from: '', to: '', rate: 30, auto: 'fill' } },
  pipe:   { name: 'Pipe', pre: 'PI', kind: 'free', rot: 1, def: { a: 0, len: 120, by: '', liq: '#4fc3f7' } },
  text:   { name: 'Text', pre: 'TX', kind: 'free', def: { text: 'Label', size: 18 } },
  pic:    { name: 'Picture', pre: 'PIC', kind: 'free', def: { w: 160, pic: null, photo: '', popt: null } },
  asm:    { name: 'Machine from parts', pre: 'MP', kind: 'on', def: { label: 'Machine', body: { k: 'frame', x: -100, y: -200, w: 200, h: 226, color: '#546e7a' }, parts: [] } },
};

/* Signals the user turned off on an element (not wired): el.off = { Name: fixed value }.
   An unused input is left out of the PLC. An unused output is left out too, and the part acts as if it were
   always at the fixed value (0 by default, 1 = always on). An unused Stop means the machine has no stopper. */
const isOff = (el, n) => !!(el && el.off && Object.prototype.hasOwnProperty.call(el.off, n));
const stopOn = (el) => el.stopper !== false && !isOff(el, 'Stop');
/* I = input of the PLC (sensor, plant -> PLC). Q = output of the PLC (actuator, PLC -> plant). */
function sigs(el) { return sigsAll(el).filter((x) => !x.off); }
function sigsAll(el) {
  const t = el.type, s = [];
  const q = (n, desc, ty) => s.push({ n, d: 'Q', t: ty || 'Bool', desc });
  const i = (n, desc, ty) => s.push({ n, d: 'I', t: ty || 'Bool', desc });
  if (t === 'conv' || t === 'curve') {
    q('Run', 'Conveyor motor run');
    if (el.drv === 'vfd') { q('Speed', `Belt speed set point (drive), 0..27648 = 0..${Math.round((el.speed || 80) * MM)} mm/s (100 %)`, 'Int'); i('SpdAct', 'Actual belt speed, 0..27648 = 0..100 %', 'Int'); }
    if (el.enc) i('Enc', `Encoder, ${el.ppmm || 1} pulses per mm of belt travel (counts up, wraps like a DINT)`, 'DInt');
  }
  else if (t === 'src') { if (el.ctl === 'plc') q('Feed', 'Feeder enable'); }
  else if (t === 'sink') { if (el.cnt) i('Cnt', 'Products that left the line here (counter)', 'DInt'); }
  else if (t === 'pe') i('Out', `${PE_KIND[el.kind] || 'Diffuse'} photo-eye${el.laser ? ' (laser)' : ''}, ${el.inv ? 'NC: 0' : 'NO: 1'} = product seen`);
  else if (t === 'prox') i('Out', `${el.sense === 'capacitive' ? 'Capacitive proximity, any material' : 'Inductive proximity, metal only (cans, metal caps)'}, ${el.inv ? 'NC: 0' : 'NO: 1'} = object seen`);
  else if (t === 'dist') {
    const nm = el.sense === 'laser' ? 'Laser distance' : 'Ultrasonic';
    if (el.out !== 'analog') i('Out', `${nm} switch, ${el.inv ? 'NC: 0' : 'NO: 1'} when closer than ${el.sp || 300} mm`);
    if (el.out !== 'digital') i('Val', `${nm} distance, ${fmtDesc(el.fmt, el.range || 600, 'mm')}`, anaT(el.fmt));
  }
  else if (t === 'vision') {
    if (el.trig === 'ext') q('Trig', 'Camera trigger, a rising edge starts one inspection');
    i('Ready', 'Camera ready (not inspecting)'); i('OK', 'Last inspection passed'); i('NOK', 'Last inspection failed');
    i('Code', 'Last inspected product: type*10+stage, 0 = none', 'Int');
  }
  else if (t === 'metal') { i('Out', `${el.kind === 'xray' ? 'X-ray' : 'Metal detector'}: contaminated product in the aperture${el.inv ? ' (NC: 0 = found)' : ''}`); i('Ready', 'Detector ready (self-test passed)'); }
  else if (t === 'scale') { i('Out', 'Product on the scale'); i('W', `Weight, ${fmtDesc(el.fmt, el.cap || 2000, 'g')}`, anaT(el.fmt)); }
  else if (t === 'machine') {
    const d = stDef(el), eff = el.effect || 'none';
    const what = { none: 'works', fill: 'fills', close: 'closes / presses', label: 'labels', reject: 'pushes off' }[eff] || 'works';
    if (LIN(el)) {
      q('Ext', el.drive === 'double' ? 'Extend' : 'Extend (spring returns at 0)');
      if (el.drive === 'double') q('Ret', 'Retract');
      if (d.kind !== 'push' && el.stopper !== false) q('Stop', 'Stopper holds the product at the machine');
      i('Present', 'Product at the machine'); i('IsExt', 'Extended end position'); i('IsRet', 'Retracted end position');
      if (eff === 'fill') i('Done', 'Product filled');
      if (eff === 'reject') i('Bad', 'Product at the machine is defective');
      if (el.apos) i('Pos', 'Position, 0..27648 = retracted..extended', 'Int');
    } else {
      q('Run', `${el.move === 'turn' ? 'Motor run' : 'Process on'}: ${what} the product`);
      if (el.stopper !== false) q('Stop', 'Stopper holds the product at the machine');
      i('Present', 'Product at the machine'); i('Done', 'Product finished at this machine');
    }
  }
  else if (t === 'button') {
    i('In', `${el.act === 'latch' ? 'Latching' : 'Momentary'} push button "${el.label || ''}", ${el.nc ? 'NC: 0 = pressed' : 'NO: 1 = pressed'}`);
    if (el.lamp) q('Lamp', 'Lamp in the button');
  }
  else if (t === 'selector') { (el.labels || 'MAN|AUTO').split('|').forEach((l, k) => i('P' + (k + 1), `Selector position ${k + 1} "${l.trim()}"`)); }
  else if (t === 'estop') i('OK', 'Emergency stop, NC: 0 = pressed (latched until released)');
  else if (t === 'lamp') q('On', `Pilot lamp "${el.label || ''}"`);
  else if (t === 'pot') i('Val', `Potentiometer "${el.label || ''}", ${fmtDesc(el.fmt, el.max || 100, el.unit || '%')}`, anaT(el.fmt));
  else if (t === 'display') { if (!el.src) s.push({ n: 'Val', d: 'Q', t: NUMT.indexOf(el.vt) >= 0 ? el.vt : 'Int', desc: `Value to show on "${el.label || ''}"` }); }
  else if (t === 'textdisp') s.push({ n: 'Msg', d: 'Q', t: 'Int', desc: 'Message number to show (0 = first line)' });
  else if (t === 'alarm') { if (!el.src) q('On', `Alarm "${el.text || ''}" active`); i('Ack', 'Acknowledge button'); }
  else if (t === 'tx') { const m = TX[el.meas] || TX.temp; i('Val', `${m.name} transmitter, ${fmtDesc(el.fmt, el.range > 0 ? el.range : m.range, m.unit)}`, anaT(el.fmt)); }
  else if (ST[t]) {
    const d = ST[t];
    if (d.kind === 'push') {
      q('Push', 'Pusher extend'); i('Present', 'Product in front of pusher'); i('Bad', 'Vision check: product is defective');
      i('Ext', 'Pusher extended'); i('Ret', 'Pusher retracted');
    } else {
      if (el.stopper !== false) q('Stop', 'Stopper closed, holds the next product at the station');
      q(d.cmd, d.kind === 'press' ? 'Ram down' : 'Start ' + d.op);
      i('Present', 'Product at station');
      if (d.kind === 'press') { i('Up', 'Ram up limit'); i('Dn', 'Ram down limit'); } else i(d.done, d.op + ' finished');
      if (t === 'tabcount') i('Tabs', `Tablets counted into the product at the station (target ${el.tabs || 30})`, 'Int');
      if (t === 'sealer') i('Temp', `Sealing jaw temperature in °C (set ${el.temp || 180} °C, seals only above ${Math.round((el.temp || 180) * 0.9)} °C)`, 'Int');
      if (t === 'printer') i('Serial', 'Serial number printed on the last product (track and trace)', 'DInt');
    }
  }
  else if (t === 'robot') {
    q('Start', 'Start one pick and place cycle');
    if (el.mode === 'palletize' || el.mode === 'assemble') { q('Stop', 'Stopper holds the target at the place point'); i('Present', 'Product at the place point'); }
    i('Ready', 'Robot at home, ready'); i('Busy', 'Cycle running'); i('Done', 'Cycle finished (until Start = 0)');
    i('Part', el.mode === 'assemble' ? 'Part in the magazine' : 'Product waiting at the pick point');
    i('Target', el.mode === 'move' ? 'Place point free' : el.mode === 'palletize' ? 'Pallet at the place point, not full' : 'Product at the place point needs the part');
  }
  else if (t === 'rig') {
    /* a machine put together from parts: up to three linear axes and one motor with a tool */
    const AX = { X: ['right', 'left'], Y: ['back', 'front'], Z: ['down', 'up'] };
    for (const A of ['X', 'Y', 'Z']) {
      if (!el[A.toLowerCase() + '_on']) continue;
      const len = el[A.toLowerCase() + 'Len'] || 50;
      q(A + '_Plus', `Axis ${A} moves ${AX[A][0]} (+)`); q(A + '_Minus', `Axis ${A} moves ${AX[A][1]} (-)`);
      i(A + '_AtMin', `Axis ${A} at its - end (${AX[A][1]})`); i(A + '_AtMax', `Axis ${A} at its + end (${AX[A][0]})`);
      if (el.apos) i(A + '_Pos', `Axis ${A} position, ${fmtDesc(el.fmt, len * MM, 'mm')}`, anaT(el.fmt));
    }
    if (el.m_on !== false) { q('M_Run', `Motor run (${el.tool || 'tool'})`); if (el.m_rev) q('M_Rev', 'Motor reverse'); i('M_FB', 'Motor running feedback'); }
  }
  else if (t === 'fan') q('Run', 'Fan run');
  else if (t === 'drive') {
    /* motor with a starter (DOL) or a frequency converter (VFD); speeds are 0..27648 = 0..rated speed */
    const vfd = el.drive !== 'dol', rpm = el.rpm || 1450;
    q('Run', vfd ? 'Drive run (ON command)' : 'Contactor on (direct on line)');
    if (el.rev) q('Rev', vfd ? 'Reverse direction' : 'Reverse contactor (direction)');
    q('Reset', vfd ? 'Fault reset (rising edge)' : 'Motor protection reset (rising edge)');
    if (vfd) q('Speed', el.ctl === 'trq' ? `Speed limit in torque control, 0..27648 = 0..${rpm} rpm` : `Speed set point, 0..27648 = 0..${rpm} rpm${el.ctl === 'plc' ? ' (speed limit in torque control)' : ''}`, 'Int');
    if (vfd && (el.ctl === 'trq' || el.ctl === 'plc')) q('TrqSet', 'Torque set point in 0.1 % of rated torque (1000 = 100 %, max 2000)', 'Int');
    if (vfd && el.ctl === 'plc') q('Mode', 'Control mode: 0 V/f, 1 sensorless vector, 2 vector with encoder, 3 torque', 'Int');
    if (vfd) { i('Ready', 'Drive ready (switched on, no fault)'); i('Running', 'Motor turning'); i('Fault', 'Drive fault'); i('Code', 'Fault code: 0 none, 1 overcurrent, 2 motor overtemperature, 3 bearing damage (vibration), 4 encoder', 'Int'); i('SpdAct', `Actual speed, 0..27648 = 0..${rpm} rpm`, 'Int'); }
    else { i('FB', 'Contactor feedback, motor running'); i('Trip', 'Motor protection tripped (1 = tripped)'); }
    if (el.mon !== false) { i('Current', `Motor current in 0.1 A (rated ${el.amps || 7.5} A = ${Math.round((el.amps || 7.5) * 10)})`, 'Int'); i('Temp', 'Winding temperature in °C', 'Int'); i('Vib', 'Vibration velocity in 0.1 mm/s (ISO 10816: > 71 = 7.1 mm/s is bad)', 'Int'); if (vfd) i('TrqAct', 'Actual motor torque in 0.1 % of rated torque (1000 = 100 %)', 'Int'); }
    if (el.enc) i('Enc', `Encoder on the motor shaft, ${(el.ppr || 1024) * 4} counts per revolution (4x ${el.ppr || 1024} ppr, wraps like a DINT)`, 'DInt');
  }
  else if (t === 'ai') {
    /* the offline maintenance agent watching one motor: its result goes to the PLC like any sensor */
    const tg = el.target || 'a motor';
    i('Health', `Health of ${tg} in % (100 = like when it was learned)`, 'Int'); i('Warn', `${tg}: maintenance warning (unusual or rising vibration, heat or current)`);
    i('Alarm', `${tg}: alarm (limit reached or drive fault)`); i('RUL', `${tg}: minutes until a limit is reached at the current trend (32767 = no trend)`, 'Int');
    i('Learned', 'Normal behaviour learned');
    i('Msg', 'What the agent says, as a code: ' + (root.PB.AI ? root.PB.AI.MSG.map((t, n) => n + ' ' + t).join(', ') : '0 OK'), 'Int');
    q('Relearn', `Maintenance done (rising edge): ${tg} is repaired and its normal behaviour is learned again`);
  }
  else if (t === 'axis') {
    /* linear servo axis: positions in 0.01 mm, like a drive with a position controller (no PROFIdrive telegram) */
    const L = el.len || 400;
    q('Enable', 'Servo enable (power on)'); q('Reset', 'Fault reset (rising edge)'); q('Home', 'Start homing (rising edge), goes to 0 mm');
    q('Start', 'Start the move to PosSet (rising edge)'); if (el.jog !== false) { q('JogP', 'Jog + while 1'); q('JogN', 'Jog - while 1'); }
    q('PosSet', `Target position in 0.01 mm, 0..${L * 100} = 0..${L} mm`, 'DInt'); q('VelSet', `Speed in mm/s, 0 = maximum ${el.vmax || 250} mm/s`, 'Int');
    i('Ready', 'Enabled and no fault'); i('Homed', 'Reference position known'); i('InPos', 'At the target position'); i('Busy', 'Moving (homing, positioning or jogging)');
    i('Fault', 'Axis fault'); i('Code', 'Fault code: 0 none, 1 target outside 0..length, 2 start without homing, 3 following error (axis blocked)', 'Int');
    i('PosAct', 'Actual position in 0.01 mm', 'DInt'); i('VelAct', 'Actual speed in mm/s (signed)', 'Int');
    if (el.enc) i('Enc', `Encoder, ${el.ppmm || 100} counts per mm (wraps like a DINT)`, 'DInt');
  }
  else if (t === 'light') { q('R', 'Red lamp'); q('Y', 'Yellow lamp'); q('G', 'Green lamp'); }
  else if (t === 'panel') { i('Start', 'Start button, NO'); i('Stop', 'Stop button, NC (0 = pressed)'); i('EStop', 'Emergency stop, NC (0 = pressed)'); }
  else if (t === 'tank') { i('Lvl', 'Level, 0..27648 = 0..100 %', 'Int'); i('LSH', 'Level switch high, 1 at >= 90 %'); i('LSL', 'Level switch low, 1 at <= 10 %'); if (el.heat) { if (el.hpwr) q('HeatPwr', 'Heater power, 0..27648 = 0..100 %', 'Int'); else q('Heat', 'Heater on'); } }
  else if (t === 'valve') {
    if (el.ctl === 'analog') { q('Set', 'Opening set point, 0..27648 = 0..100 %', 'Int'); i('Pos', 'Opening (position feedback), 0..27648 = 0..100 %', 'Int'); }
    else { q('Open', 'Open command'); i('ZSO', 'Open limit switch'); i('ZSC', 'Closed limit switch'); }
  }
  else if (t === 'pump') { q('Run', 'Run command'); if (el.vfd) q('Speed', 'Speed set point (drive), 0..27648 = 0..100 %', 'Int'); i('FB', 'Running feedback'); if (el.vfd) i('SpdAct', 'Actual speed, 0..27648 = 0..100 %', 'Int'); }
  else if (t === 'asm') { if (root.PBASM) root.PBASM.signals(el, q, i); }
  for (const x of s) x.off = isOff(el, x.n);
  return s;
}
function allSignals(scene) {
  const out = [];
  const nm = scene.names || {};
  for (const e of scene.els) for (const s of sigs(e)) { const tag = e.id + '_' + s.n; out.push(Object.assign({ tag, plc: nm[tag] || tag, el: e }, s)); }
  return out;
}

/* ---------- geometry ---------- */
function lanePath(el) {
  if (el.type === 'conv') {
    const a = el.a * D2R, c = Math.cos(a), s = Math.sin(a), L = Math.max(1, el.len);
    return {
      len: L, a0: el.a, a1: el.a, start: { x: el.x, y: el.y }, end: { x: el.x + c * L, y: el.y + s * L },
      at(d) { return { x: el.x + c * d, y: el.y + s * d, h: el.a }; },
      proj(p) {
        const t = clamp((p.x - el.x) * c + (p.y - el.y) * s, 0, L);
        const x = el.x + c * t, y = el.y + s * t;
        return { s: t, d: Math.hypot(p.x - x, p.y - y), x, y, h: el.a };
      },
    };
  }
  const r = Math.max(5, el.r), sw = el.deg * D2R, ds = el.turn === 'L' ? -1 : 1, a0 = el.a * D2R;
  const cx = el.x + r * Math.cos(a0 + ds * Math.PI / 2), cy = el.y + r * Math.sin(a0 + ds * Math.PI / 2);
  const p0 = a0 - ds * Math.PI / 2, L = r * sw;
  const at = (d) => { const f = clamp(d, 0, L) / r, g = p0 + ds * f; return { x: cx + r * Math.cos(g), y: cy + r * Math.sin(g), h: el.a + ds * f / D2R }; };
  return {
    len: L, a0: el.a, a1: el.a + ds * el.deg, start: { x: el.x, y: el.y }, end: at(L), at, c: { x: cx, y: cy },
    proj(p) {
      let g = Math.atan2(p.y - cy, p.x - cx), f = ds * (g - p0);
      f = ((f % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      if (f > sw) f = f - sw > 2 * Math.PI - f ? 0 : sw;
      const q = at(f * r);
      return { s: f * r, d: Math.hypot(p.x - q.x, p.y - q.y), x: q.x, y: q.y, h: q.h };
    },
  };
}

/* Links lanes (end of A feeds start or side of B) and attaches on-lane elements. */
function analyze(scene) {
  const byId = {}, lanes = [], att = {};
  for (const e of scene.els) byId[e.id] = e;
  for (const e of scene.els) if (CAT[e.type] && CAT[e.type].kind === 'lane')
    lanes.push({ id: e.id, el: e, p: lanePath(e), next: null, sink: null, src: null, stations: [], stoppers: [], pes: [], prods: [] });
  for (const A of lanes) {
    const E = A.p.end; let best = null, bd = 1e9;
    for (const B of lanes) {
      if (B === A) continue;
      const d0 = dist(E, B.p.start);
      if (d0 < 24 && angDiff(A.p.a1, B.p.a0) < 100 && d0 < bd) { best = { lane: B, s: 0 }; bd = d0; }
      const pr = B.p.proj(E);
      if (pr.d < B.el.bw / 2 + 4 && pr.s > 6 && pr.s < B.p.len - 6 && pr.d + 6 < bd) { best = { lane: B, s: pr.s }; bd = pr.d + 6; }
    }
    A.next = best;
  }
  for (const e of scene.els) {
    const k = CAT[e.type] && CAT[e.type].kind;
    if (k !== 'on' && k !== 'start' && k !== 'end') continue;
    let best = null, bd = 1e9;
    for (const L of lanes) {
      let pr;
      if (k === 'start') pr = { s: 0, d: dist(e, L.p.start) };
      else if (k === 'end') pr = { s: L.p.len, d: dist(e, L.p.end) };
      else pr = L.p.proj(e);
      const lim = k === 'on' ? L.el.bw / 2 + 24 : 40;
      if (pr.d <= lim && pr.d < bd) { bd = pr.d; best = { L, s: pr.s }; }
    }
    if (!best) continue;
    const pt = best.L.p.at(best.s);
    att[e.id] = { lane: best.L, s: best.s, x: pt.x, y: pt.y, h: pt.h, bw: best.L.el.bw };
    if (k === 'start') { if (!best.L.src) best.L.src = e; }
    else if (k === 'end') { if (!best.L.sink) best.L.sink = e; }
    else if (SENS[e.type]) best.L.pes.push(e);
    else { best.L.stations.push(e); const d = stDef(e); if (d && d.kind !== 'push' && stopOn(e)) best.L.stoppers.push(e); }
  }
  for (const e of scene.els) {
    if (e.type !== 'robot') continue;
    const reach = e.reach || 160;
    let from = lanes.find((L) => L.id === e.from) || null, to = lanes.find((L) => L.id === e.to) || null;
    if (!from && e.mode !== 'assemble') {
      let bd = reach;
      for (const L of lanes) { const d = dist(e, L.p.end); if (d < bd && L !== to) { bd = d; from = L; } }
    }
    if (!to) {
      let bd = reach;
      for (const L of lanes) { if (L === from) continue; const pr = L.p.proj(e); if (pr.d < bd) { bd = pr.d; to = L; } }
    }
    if (!to) continue;
    let s = e.at;
    if (!(s >= 0)) s = e.mode === 'move' ? Math.min(to.p.len, Math.max(0, to.p.proj(e).s)) : to.p.proj(e).s;
    s = clamp(s, 0, to.p.len);
    const pt = to.p.at(s);
    att[e.id] = { lane: to, s, x: pt.x, y: pt.y, h: pt.h, bw: to.el.bw, robot: true, from, ps: from ? from.p.len : 0 };
    if ((e.mode === 'palletize' || e.mode === 'assemble') && !isOff(e, 'Stop')) to.stoppers.push(e);
  }
  /* a distance sensor that is not on a conveyor can sit on top of a tank and measure its level */
  for (const e of scene.els) {
    if (e.type !== 'dist' || att[e.id]) continue;
    for (const tk of scene.els) {
      if (tk.type !== 'tank') continue;
      const w = tk.w || 80, h = tk.h || 120;
      if (Math.abs(e.x - tk.x) <= w / 2 + 8 && e.y >= tk.y - h / 2 - 50 && e.y <= tk.y + h / 2) { att[e.id] = { tank: tk, x: tk.x, y: tk.y - h / 2 - 10, h: 0, bw: 0, s: 0 }; break; }
    }
  }
  /* a transmitter measures the tank, pump or valve named in "target", or the nearest one that fits */
  for (const e of scene.els) {
    if (e.type !== 'tx') continue;
    const ok = (TX[e.meas] || TX.temp).on;
    let tg = e.target && byId[e.target] && ok.indexOf(byId[e.target].type) >= 0 ? byId[e.target] : null;
    if (!tg) { let bd = 140; for (const o of scene.els) if (ok.indexOf(o.type) >= 0) { const d = dist(e, o); if (d < bd) { bd = d; tg = o; } } }
    if (tg) att[e.id] = { tgt: tg, x: e.x, y: e.y, h: 0, bw: 0, s: 0 };
  }
  for (const L of lanes) L.stoppers.sort((a, b) => att[a.id].s - att[b.id].s);
  return { lanes, att, byId };
}

/* Robot arm: pick point, place point and home, and the pose along one cycle (u = 0..1). */
function robotGeo(rb, a) {
  const base = { x: rb.x, y: rb.y }, reach = rb.reach || 160;
  const D = a ? a.lane.p.at(a.s) : { x: rb.x + reach * 0.5, y: rb.y };
  let P;
  if (rb.mode === 'assemble') { const dx = D.x - base.x, dy = D.y - base.y, l = Math.hypot(dx, dy) || 1; P = { x: base.x - dx / l * reach * 0.5, y: base.y - dy / l * reach * 0.5 }; }
  else P = a && a.from ? a.from.p.end : { x: rb.x - reach * 0.5, y: rb.y };
  const ang = (q) => Math.atan2(q.y - base.y, q.x - base.x);
  let m = (ang(P) + ang(D)) / 2; if (Math.abs(ang(P) - ang(D)) > Math.PI) m += Math.PI;
  return { base, reach, P, D, H: { x: base.x + Math.cos(m) * reach * 0.45, y: base.y + Math.sin(m) * reach * 0.45 } };
}
function robotPose(rb, a, u, moving) {
  const g = robotGeo(rb, a), L = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }), ease = (t) => t * t * (3 - 2 * t);
  let tp = g.H;
  if (moving) tp = u < 0.35 ? L(g.H, g.P, ease(u / 0.35)) : u < 0.45 ? g.P : u < 0.8 ? L(g.P, g.D, ease((u - 0.45) / 0.35)) : u < 0.9 ? g.D : L(g.D, g.H, ease((u - 0.9) / 0.1));
  const dx = tp.x - g.base.x, dy = tp.y - g.base.y, d = Math.min(Math.hypot(dx, dy), g.reach * 0.98), th = Math.atan2(dy, dx);
  const l1 = g.reach / 2, al = Math.acos(clamp(d / (2 * l1), -1, 1));
  const o = { tx: Math.cos(th) * d, ty: Math.sin(th) * d, ex: Math.cos(th + al) * l1, ey: Math.sin(th + al) * l1 };
  o.ra = Math.atan2(o.ty - o.ey, o.tx - o.ex) / D2R;
  o.reachOk = Math.hypot(g.P.x - g.base.x, g.P.y - g.base.y) <= g.reach && Math.hypot(g.D.x - g.base.x, g.D.y - g.base.y) <= g.reach;
  return o;
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const applies = (p, op) => PRODUCTS[p.t].ops.indexOf(op) >= 0;
const needs = (p, op) => applies(p, op) && p.st >= OPS[op][0] && p.st < OPS[op][1];
const doneFor = (p, op) => applies(p, op) && p.st >= OPS[op][1];

/* ---------- simulation ---------- */
class Sim {
  constructor(scene, seed) { this.mode = 'local'; this.seed = seed || 7; this.load(scene); }
  load(scene) {
    this.scene = scene; this.t = 0; this.prods = []; this.nid = 1; this.Q = {}; this.I = {}; this.es = {};
    this.stats = { made: 0, out: 0, rej: 0, badOut: 0 }; this.lineRun = true; this.rnd = mulberry32(this.seed); this.build();
  }
  reset() { this.load(this.scene); }
  build() {
    const A = analyze(this.scene);
    this.lanes = A.lanes; this.att = A.att; this.byId = A.byId; this.laneById = {};
    for (const L of this.lanes) this.laneById[L.id] = L;
    /* a robot that was removed or detached drops what it carried */
    for (const r of this.scene.els) if (r.type === 'robot' && !this.att[r.id] && this.es[r.id]) { this.es[r.id].carry = null; this.es[r.id].cyc = false; this.es[r.id].u = 0; }
    const keep = [];
    for (const p of this.prods) {
      if (p.mode === 'push') { keep.push(p); continue; }
      /* products held by a gripper or a robot stay only while that machine is still in the plant */
      if (p.mode === 'held' || p.mode === 'fall') { if (p.by && this.byId[p.by]) keep.push(p); continue; }
      if (p.mode === 'robot') { if (this.scene.els.some((r) => r.type === 'robot' && this.att[r.id] && this.es[r.id] && this.es[r.id].carry === p)) keep.push(p); continue; }
      const L = p.lane && this.laneById[p.lane.id];
      if (!L || !PRODUCTS[p.t]) continue;
      p.lane = L; p.s = Math.min(p.s, L.p.len); L.prods.push(p); this.place(p); keep.push(p);
    }
    this.prods = keep;
    this.sig = allSignals(this.scene);
    const Q = {}, I = {};
    for (const s of this.sig) {
      if (s.d === 'Q') Q[s.tag] = s.tag in this.Q ? this.Q[s.tag] : false;
      else I[s.tag] = s.tag in this.I ? this.I[s.tag] : (s.t === 'Bool' ? false : 0);
    }
    this.Q = Q; this.I = I;
    /* outputs the user did not wire: fixed value */
    this.fixQ = [];
    for (const e of this.scene.els) for (const x of sigsAll(e)) if (x.off && x.d === 'Q' && x.n !== 'Stop') this.fixQ.push({ tag: e.id + '_' + x.n, v: coerce(x.t, e.off[x.n]) });
    const es = {};
    for (const e of this.scene.els) {
      es[e.id] = Object.assign({
        tm: 0, pos: 0, seq: 0, tw: 0, off: 0, ang: 0, n: 0, present: false, done: false, up: true, dn: false,
        ext: false, ret: true, bad: false, pref: null, pid: 0, lastP: 0, out: false, spin: 0, fb: false, q: 0, latch: false,
        start: false, stopP: false, estop: false, cmd: false, stop: false, fx: 0, u: 0, cyc: false, carry: null, rseq: 0,
        tx: 0, ty: 0, ex: 0, ey: 0, ra: 0, grip: false, part: false, target: false, tdone: false, tpres: false,
        dmm: 0, g: 0, ok: false, nok: false, code: 0, busy: 0, tp: false, bl: 0, cur: 0, pend: null,
        on: false, sel: 0, pv: e.type === 'pot' ? clamp((e.start == null ? 50 : e.start) / 100, 0, 1) : 0, pdir: 0, ack: false, act: false, unack: false,
        temp: 20, wt: 0, wp: 0,
        vol: e.type === 'tank' ? (e.cap || 1000) * clamp(e.lvl == null ? 0.5 : e.lvl, 0, 1) : 0,
      }, this.es[e.id] || {});
    }
    this.es = es;
    this.stations = this.scene.els.filter(e => stDef(e) && this.att[e.id]);
    this.mfree = this.scene.els.filter(e => e.type === 'machine' && !this.att[e.id]);
    this.txs = this.scene.els.filter(e => e.type === 'tx' && this.att[e.id]);
    this.force = this.force || {};
    for (const k of Object.keys(this.force)) if (!this.sig.some((s) => s.tag === k)) delete this.force[k];
    this.srcs = this.scene.els.filter(e => e.type === 'src' && this.att[e.id]);
    this.sens = this.scene.els.filter(e => SENS[e.type] && this.att[e.id]);
    this.valves = this.scene.els.filter(e => e.type === 'valve');
    this.pumps = this.scene.els.filter(e => e.type === 'pump');
    this.tanks = this.scene.els.filter(e => e.type === 'tank');
    this.panel = this.scene.els.find(e => e.type === 'panel') || null;
    this.robots = this.scene.els.filter(e => e.type === 'robot' && this.att[e.id]);
    this.rigs = this.scene.els.filter(e => e.type === 'rig');
    this.drives = this.scene.els.filter(e => e.type === 'drive');
    this.axes = this.scene.els.filter(e => e.type === 'axis');
    for (const d of this.drives) { const e = this.es[d.id]; if (e.T == null) Object.assign(e, { T: 25, w: 0, spd: 0, ref: 0, trq: 0, cur: 0, vib: 0, code: 0, oc: 0, enc: 0, rTime: 0, rst: false }); }
    for (const x of this.axes) { const e = this.es[x.id]; if (e.ap == null) Object.assign(e, { ap: (x.len || 400) * 0.3, av: 0, homed: false, code: 0, mode: '', tgt: 0, vs: 0, inpos: false, blk: 0, enc: 0, eS: false, eH: false, eR: false }); }
    this.asms = root.PBASM ? this.scene.els.filter(e => e.type === 'asm') : [];
    for (const m of this.asms) root.PBASM.init(this, m, this.es[m.id]);
    for (const L of this.lanes) L.xstops = [];
    for (const r of this.rigs) { const e = this.es[r.id]; if (!e.ax) e.ax = { X: 0, Y: 0, Z: 0 }; e.ang = e.ang || 0; e.spin = e.spin || 0; }
    for (const s of this.sig) if (s.d === 'I') this.I[s.tag] = coerce(s.t, s.tag in this.force ? this.force[s.tag] : this.readI(s));
  }
  place(p) { const pt = p.lane.p.at(p.s); p.x = pt.x; p.y = pt.y - (p.lift || 0); if (p.len) p.hd = pt.h; }
  /* footprint along the belt: a product type, or a product (a pipe lies along the belt with its own length) */
  fp(t, h) { if (t && typeof t === 'object') { if (t.len > 0) return t.len; t = t.t; } const d = PRODUCTS[t]; return Math.abs(Math.cos(h * D2R)) * d.w + Math.abs(Math.sin(h * D2R)) * d.h * 0.8; }
  gap(L, a, b, s) { const h = L.p.at(s).h; return (this.fp(a, h) + this.fp(b, h)) / 2 + 2; }
  canEnter(B, s0, t) { for (const q of B.prods) if (Math.abs(q.s - s0) < this.gap(B, q, t, s0)) return false; return true; }
  prodAt(L, s, tol) { let best = null, bd = tol; for (const p of L.prods) { const d = Math.abs(p.s - s); if (d <= bd) { bd = d; best = p; } } return best; }
  tol(L, s, t) { return Math.max(8, 0.45 * this.fp(t || 'bottle', L.p.at(s).h)); }
  setQ(tag, v) { if (tag in this.Q) this.Q[tag] = v; }
  press(id, btn, down) {
    const e = this.es[id], el = this.byId[id]; if (!e) return;
    if (btn === 'Start') e.start = down; else if (btn === 'Stop') e.stopP = down; else if (btn === 'EStop' && down) e.estop = !e.estop;
    else if (btn === 'B') { if (el && el.act === 'latch') { if (down) e.on = !e.on; } else e.on = down; }
    else if (btn === 'S' && down) { const n = ((el && el.labels) || 'MAN|AUTO').split('|').length; e.sel = (e.sel + 1) % n; }
    else if (btn === 'P+' || btn === 'P-') e.pdir = down ? (btn === 'P+' ? 1 : -1) : 0;
    else if (btn === 'Ack') e.ack = down;
  }
  tankFrac(id) { const t = this.byId[id]; return t && t.type === 'tank' ? this.es[id].vol / (t.cap || 1000) : null; }

  step(dt) {
    this.t += dt;
    if (this.mode === 'local') this.logic(dt);
    if (root.PB && root.PB.AI) root.PB.AI.observe(this, dt);
    const Q = this.Q, es = this.es;
    for (const f of this.fixQ || []) Q[f.tag] = f.v;
    /* forced outputs win over the program, like a force table */
    for (const t in this.force) if (t in Q) Q[t] = this.force[t];
    for (const L of this.lanes) {
      const el = L.el, e = es[L.id], on = !!Q[L.id + '_Run'];
      /* a conveyor on a frequency converter ramps to its speed set point in 1 s */
      if (el.drv === 'vfd') { const tg = on ? clamp((+Q[L.id + '_Speed'] || 0) / RAW, 0, 1) : 0; e.vf = (e.vf || 0) + clamp(tg - (e.vf || 0), -dt, dt); }
      else e.vf = on ? 1 : 0;
      L.v = (el.speed || 0) * e.vf;
    }
    for (const L of this.lanes) { L.run = L.v > 0.01; if (L.run) { es[L.id].off += L.v * dt; if (L.el.enc) es[L.id].enc = (es[L.id].enc || 0) + L.v * dt * MM * (L.el.ppmm || 1); } }
    for (const m of this.mfree) this.machineMove(m, stDef(m), es[m.id], dt);
    for (const L of this.lanes) L.xstops = [];
    for (const m of this.asms) root.PBASM.move(this, m, es[m.id], dt);
    for (const r of this.rigs) this.rigMove(r, es[r.id], dt);
    for (const d of this.drives) this.driveMove(d, es[d.id], dt);
    for (const x of this.axes) this.axisMove(x, es[x.id], dt);
    for (const st of this.stations) {
      const e = es[st.id], d = stDef(st);
      e.cmd = !!Q[st.id + '_' + d.cmd];
      e.stop = d.kind !== 'push' && stopOn(st) && !!Q[st.id + '_Stop'];
      if (d.mach) this.machineMove(st, d, e, dt);
      else if (d.kind !== 'prog') { const r = dt / (Math.max(0.05, st.dur || d.dur) * this.wearK(st)), p0 = e.pos; e.pos = clamp(e.pos + (e.cmd ? r : -r), 0, 1); if (p0 < 0.97 && e.pos >= 0.97) this.wearDone(st); }
      else if (e.cmd) e.ang += 360 * dt;
      if (st.type === 'wrapper' && e.cmd) e.fx = 38 * Math.sin(this.t * 4);
    }
    for (const rb of this.robots) this.es[rb.id].stop = rb.mode !== 'move' && !isOff(rb, 'Stop') && !!Q[rb.id + '_Stop'];
    /* feeders */
    for (const src of this.srcs) {
      const e = es[src.id], L = this.att[src.id].lane; e.tm += dt;
      const feed = src.ctl === 'plc' ? !!Q[src.id + '_Feed'] : true;
      const plen = PRODUCTS[src.prod] && PRODUCTS[src.prod].long ? clamp(+src.plen || PRODUCTS[src.prod].w, 20, 3000) : 0, s0 = plen ? Math.min(plen / 2, L.p.len / 2) : 0;
      if (feed && e.tm >= (src.every || 2) && PRODUCTS[src.prod] && this.canEnter(L, s0, plen ? { t: src.prod, len: plen } : src.prod)) {
        const p = { id: this.nid++, t: src.prod, st: 0, fill: 0, prog: 0, bad: this.rnd() * 100 < (src.bad || 0), lane: L, s: s0, mode: 'lane', x: 0, y: 0 };
        if (plen) p.len = plen;
        this.place(p); L.prods.push(p); this.prods.push(p); this.stats.made++; e.tm = 0;
      }
    }
    /* conveyors move products, front to back, with stoppers and transfers */
    for (const L of this.lanes) L.prods.sort((a, b) => b.s - a.s);
    const gone = new Set();
    for (const L of this.lanes) {
      if (!L.run) continue;
      const v = L.v, arr = L.prods.slice();
      for (let k = 0; k < arr.length; k++) {
        const p = arr[k];
        if (p.lane !== L || p.lift > 0.5) continue;
        let tgt = p.s + v * dt;
        for (let j = k - 1; j >= 0; j--) { const ld = arr[j]; if (ld.lane === L && !gone.has(ld)) { tgt = Math.min(tgt, ld.s - this.gap(L, ld, p, ld.s)); break; } }
        for (const st of L.stoppers) { const ss = this.att[st.id].s; if (es[st.id].stop && p.s <= ss + 0.5) tgt = Math.min(tgt, ss); }
        if (L.xstops && L.xstops.length) { const hp = this.fp(p, L.p.at(p.s).h) / 2; for (const xs of L.xstops) if (p.s + hp <= xs.s + 0.5) tgt = Math.min(tgt, xs.s - hp); }
        if (tgt > L.p.len) {
          if (L.next && this.canEnter(L.next.lane, L.next.s, p)) {
            const B = L.next.lane; L.prods.splice(L.prods.indexOf(p), 1); p.lane = B; p.s = L.next.s + Math.min(1, tgt - L.p.len);
            B.prods.push(p); this.place(p); continue;
          }
          if (!L.next && L.sink) { gone.add(p); es[L.sink.id].n++; this.stats.out++; if (p.bad) this.stats.badOut = (this.stats.badOut || 0) + 1; continue; }
          tgt = L.p.len;
        }
        if (tgt > p.s) { p.s = tgt; this.place(p); }
      }
    }
    /* pushed products fly sideways, then land on a lane or fall into the reject bin */
    for (const p of this.prods) {
      if (p.mode !== 'push') continue;
      p.k = Math.min(1, p.k + dt / 0.35); p.x = p.px + p.dx * p.k; p.y = p.py + p.dy * p.k;
      if (p.k < 1) continue;
      let landed = false;
      for (const L of this.lanes) {
        const pr = L.p.proj(p);
        if (pr.d < L.el.bw / 2 && pr.s > 2 && pr.s < L.p.len - 2 && this.canEnter(L, pr.s, p)) { p.mode = 'lane'; p.lane = L; p.s = pr.s; L.prods.push(p); this.place(p); landed = true; break; }
      }
      if (!landed) { gone.add(p); this.stats.rej++; if (es[p.by]) es[p.by].n++; }
    }
    /* stations work on the product in front of them */
    for (const st of this.stations) {
      const a = this.att[st.id], L = a.lane, d = stDef(st), e = es[st.id];
      const p0 = this.prodAt(L, a.s, this.tol(L, a.s, L.prods.length ? L.prods[0].t : 'bottle'));
      const p = p0 && !gone.has(p0) && p0.lane === L ? p0 : null;
      e.present = !!p; e.pref = p; e.pid = p ? p.id : 0; e.bad = !!(p && p.bad);
      if (d.mach) { this.machineWork(st, d, e, p, a, L, dt); continue; }
      if (d.kind === 'prog') {
        if (e.cmd && p && needs(p, d.op)) {
          if (OPS[d.op][1] === 3) {
            let r = dt / (Math.max(0.1, st.dur || d.dur) * this.wearK(st));
            if (st.type === 'filler' && st.tank && this.tankFrac(st.tank) != null) {
              const tk = es[st.tank], want = r * (st.vol || 1); if (tk.vol < want) r = tk.vol / (st.vol || 1); tk.vol = Math.max(0, tk.vol - r * (st.vol || 1));
            }
            const s0 = p.st; p.fill = Math.min(1, p.fill + r); p.st = Math.min(3, Math.floor(p.fill * 3 + 1e-9));
            if (s0 < 3 && p.st >= 3) this.wearDone(st);
          } else if (st.type !== 'sealer' || e.temp >= (st.temp || 180) * 0.9) {
            p.prog += dt / (Math.max(0.1, st.dur || d.dur) * this.wearK(st));
            if (p.prog >= 1) { p.st = OPS[d.op][1]; p.prog = 0; this.wearDone(st); if (st.type === 'printer') { e.ser = (e.ser == null ? (st.start == null ? 1000 : +st.start) - 1 : e.ser) + 1; p.ser = e.ser; } }
          }
        }
        if (st.type === 'tabcount') e.cnt = p ? Math.round(clamp(p.fill || (p.st >= 3 ? 1 : 0), 0, 1) * (st.tabs || 30)) : 0;
        e.done = !!p && doneFor(p, d.op);
      } else if (d.kind === 'press') {
        if (e.pos > 0.95 && p && needs(p, 'close')) p.st = 4;
        e.up = e.pos < 0.03; e.dn = e.pos > 0.97;
      } else {
        e.ext = e.pos > 0.97; e.ret = e.pos < 0.03;
        if (e.pos > 0.45 && p) {
          const sg = st.side === 'L' ? 1 : -1, h = (a.h + sg * 90) * D2R, dd = a.bw / 2 + PRODUCTS[p.t].w / 2 + 26;
          L.prods.splice(L.prods.indexOf(p), 1);
          Object.assign(p, { mode: 'push', k: 0, px: p.x, py: p.y, dx: Math.cos(h) * dd, dy: Math.sin(h) * dd, by: st.id });
          e.present = false; e.pref = null;
        }
      }
    }
    for (const m of this.asms) root.PBASM.work(this, m, es[m.id], dt, gone);
    this.sensorStep(dt);
    for (const rb of this.robots) this.robotStep(rb, dt, gone);
    if (gone.size) {
      this.prods = this.prods.filter(p => !gone.has(p));
      for (const L of this.lanes) L.prods = L.prods.filter(p => !gone.has(p));
    }
    /* process: valves and pumps move liquid between tanks */
    const move = (from, to, want) => {
      let v = want;
      if (from && this.tankFrac(from) != null) { v = Math.min(v, es[from].vol); es[from].vol -= v; }
      if (to && this.tankFrac(to) != null) { const t = this.byId[to]; es[to].vol = Math.min(t.cap || 1000, es[to].vol + v); }
      return v;
    };
    for (const v of this.valves) {
      const e = es[v.id];
      const vk = this.wearK(v), vp0 = e.pos;
      if (v.ctl === 'analog') { const r = dt / (3 * vk), tg = clamp((+Q[v.id + '_Set'] || 0) / RAW, 0, 1); e.pos += clamp(tg - e.pos, -r, r); if (Math.abs(tg - vp0) > 0.02 && Math.abs(tg - e.pos) <= 0.02) this.wearDone(v); } /* control valve: 3 s full stroke */
      else { const r = dt / (1.5 * vk); e.pos = clamp(e.pos + (Q[v.id + '_Open'] ? r : -r), 0, 1); if ((vp0 < 0.98 && e.pos >= 0.98) || (vp0 > 0.02 && e.pos <= 0.02)) this.wearDone(v); }
      e.q = e.pos > 0 ? move(v.from, v.to, (v.rate || 0) * e.pos * dt) / dt : 0; e.off += e.q > 0 ? 40 * dt : 0;
    }
    for (const pm of this.pumps) {
      const e = es[pm.id], on = !!Q[pm.id + '_Run'];
      if (pm.vfd) { const tg = on ? clamp((+Q[pm.id + '_Speed'] || 0) / RAW, 0, 1) : 0; e.spin += clamp(tg - e.spin, -dt / 0.8, dt / 0.6); e.fb = on && e.spin > 0.02 && Math.abs(e.spin - tg) < 0.03; }
      else { e.spin = on ? Math.min(1, e.spin + dt / 0.6) : Math.max(0, e.spin - dt / 0.8); e.fb = on && e.spin >= 1; }
      e.ang += 900 * e.spin * dt;
      e.q = e.spin > 0 ? move(pm.from, pm.to, (pm.rate || 0) * e.spin * dt) / dt : 0; e.off += e.q > 0 ? 40 * dt : 0;
    }
    for (const el of this.scene.els) {
      if (el.type === 'fan') { if (Q[el.id + '_Run']) es[el.id].ang += 720 * dt; }
      else if (el.type === 'pipe') { if (this.active(el.by)) es[el.id].off += 40 * dt; }
      else if (el.type === 'tank') {
        /* heater: first order towards 95 °C when on, back to 20 °C when off; little liquid heats up fast */
        const e = es[el.id], l = clamp(e.vol / (el.cap || 1000), 0, 1), tau = 8 + 60 * l;
        const pw = !el.heat ? 0 : el.hpwr ? clamp((+Q[el.id + '_HeatPwr'] || 0) / RAW, 0, 1) : Q[el.id + '_Heat'] ? 1 : 0, goal = 20 + 75 * pw; e.temp += (goal - e.temp) * Math.min(1, dt / tau);
      }
      else if (el.type === 'pot') { const e = es[el.id]; if (e.pdir) e.pv = clamp(e.pv + e.pdir * dt / 4, 0, 1); }
      else if (el.type === 'sealer') { const e = es[el.id]; e.temp += ((el.temp || 180) - e.temp) * Math.min(1, dt / 6); } /* heated sealing jaws */
      else if (el.type === 'alarm') {
        const e = es[el.id], on = el.src ? !!this.tagVal(el.src) : !!Q[el.id + '_On'];
        if (on && !e.act) e.unack = true; if (e.ack) e.unack = false; e.act = on;
      }
    }
    /* sensors to the PLC; a forced input keeps the value given in the I/O tab */
    for (const s of this.sig) if (s.d === 'I') this.I[s.tag] = coerce(s.t, s.tag in this.force ? this.force[s.tag] : this.readI(s));
  }
  /* motion of a machine's tool: linear stroke (single or double acting) or a rotating / working head */
  machineMove(m, d, e, dt) {
    const Q = this.Q;
    if (LIN(m)) {
      const r = dt / (Math.max(0.05, m.time || 0.6) * this.wearK(m)), ex = !!Q[m.id + '_Ext'];
      let dir = ex ? 1 : -1;
      if (m.drive === 'double') { const rt = !!Q[m.id + '_Ret']; dir = ex && !rt ? 1 : rt && !ex ? -1 : 0; }
      e.pos = clamp(e.pos + dir * r, 0, 1); e.cmd = ex;
    } else { e.cmd = !!Q[m.id + '_Run']; if (e.cmd) e.ang += (m.move === 'turn' ? 540 : 180) * dt; }
    e.ext = e.pos > 0.97; e.ret = e.pos < 0.03; e.dn = e.ext; e.up = e.ret;
  }
  /* Motor with a DOL starter or a VFD. Thermal, current and vibration values are simple models, enough to
     test monitoring and maintenance logic: wear 'bearing' raises vibration and heat until the bearing fails,
     'overload' runs the motor at 160 % of its set load, 'encoder' stops the encoder counting after a minute. */
  driveMove(d, e, dt) {
    const Q = this.Q, vfd = d.drive !== 'dol', In = d.amps || 7.5;
    const encBroken = d.wear === 'encoder' && e.rTime > 60;
    const ctl = !vfd ? 'dol' : d.ctl === 'plc' ? ['vf', 'slvc', 'vc', 'trq'][clamp(Math.round(+Q[d.id + '_Mode'] || 0), 0, 3)] : (d.ctl || 'vf');
    e.ctl = ctl;
    const rst = !!Q[d.id + '_Reset'];
    /* fault 4 stays only while the drive still runs vector control on the broken encoder: the PLC can switch Mode and reset */
    if (rst && !e.rst && e.code && e.T < 110 && !(e.code === 3 && e.w >= 1) && !(e.code === 4 && encBroken && ctl === 'vc')) { e.code = 0; e.oc = 0; }
    e.rst = rst;
    const on = !!Q[d.id + '_Run'] && !e.code, dir = d.rev && Q[d.id + '_Rev'] ? -1 : 1;
    e.on = on;
    const sp = on ? dir * (vfd ? clamp((+Q[d.id + '_Speed'] || 0) / RAW, 0, 1) : 1) : 0;
    /* load torque (per unit of rated torque): constant (belt, disc, bare shaft) or rising with speed² (fan, mixer) */
    const L = clamp((d.load == null ? 60 : d.load) / 100 * (d.wear === 'overload' ? 1.6 : 1), 0, 3) + (d.wear === 'bearing' ? 0.25 * e.w : 0);
    const quad = d.tool === 'fan' || d.tool === 'mixer', Tm = { fan: 1.2, mixer: 1.5, disc: 0.8, pulley: 0.5, none: 0.4 }[d.tool] || 0.6;
    const s0 = e.spd, sg = Math.sign(s0), TLm = L * (quad ? 0.15 + 0.85 * s0 * s0 : 1);
    /* ramp generator of the drive (a contactor has none) */
    const rate = 1 / Math.max(0.1, d.ramp || 2), r0 = e.ref || 0;
    e.ref = vfd ? r0 + clamp(sp - r0, -rate * dt, rate * dt) : sp;
    let T = 0, sN = s0, energized = on || (!e.code && Math.abs(s0) > 0.02 && vfd);
    /* the shaft: Tm ds/dt = T - load; the load only brakes, it never turns the shaft round */
    const shaft = (Tq) => { let n = s0 + (Tq - TLm * (sg || Math.sign(Tq))) / Tm * dt; if (sg === 0 && Math.abs(Tq) <= TLm) n = 0; else if (sg !== 0 && Math.sign(n) !== sg && Math.sign(Tq) !== Math.sign(n)) n = 0; return n; };
    /* the speed controller does not know the load: it estimates it (integral part) with the gain ki */
    const est = (ki) => { e.tl = (e.tl || 0) + (TLm * (sg || Math.sign(e.ref)) - (e.tl || 0)) * Math.min(1, ki * dt); return e.tl; };
    /* braking: a drive without a brake resistor takes back little energy (about 30 % torque); its DC-link
       controller then stretches the ramp, as a real drive does */
    const regen = vfd ? (d.brake ? 1.5 : 0.3) : 2.5;
    const follow = (goal, k, Tmax, ki) => {
      /* the speed error decays with the controller's bandwidth k (exact for any step), torque limited */
      const want = goal - (goal - s0) * Math.exp(-k * dt);
      const base = ki ? est(ki) : TLm * Math.sign(want || sg);
      T = clamp(base + Tm * (want - s0) / Math.max(dt, 1e-6), -Tmax, Tmax);
      const mv = Math.sign(s0 || want);
      if (mv && T * mv < -regen) { T = -regen * mv; sN = shaft(T); return; }
      sN = ki ? shaft(T) : Math.abs(T) < Tmax ? want : shaft(T);
    };
    /* speed after the slip: the slip lowers the speed, it never turns the motor the other way */
    const slipped = (k) => Math.sign(e.ref) * Math.max(0, Math.abs(e.ref) - k * TLm);
    if (e.code || (!energized && vfd)) { T = 0; sN = shaft(0); energized = false; e.tl = 0; e.ref = sN; }
    else if (ctl === 'dol') {
      /* induction motor on the line: torque from the slip, breakdown torque 2.5, rated slip 4 % */
      /* implicit step in the linear slip band, so it stays stable for long steps */
      if (on) { const a = 25 * dt / Tm; T = Math.abs(dir - s0) > 0.3 ? dir * 2.2 : clamp((25 * (dir - s0) + a * TLm * sg) / (1 + a), -2.5, 2.5); sN = shaft(T); }
      else { T = 0; sN = shaft(0); }
    }
    else if (ctl === 'vf') {
      /* V/f: no speed controller. The speed lags the frequency and drops with the load (slip 3 % at rated torque);
         above the pull-out torque (2.0) the motor stalls */
      /* the pull-out torque falls at low frequency (no boost) */
      const Tmx = 2.0 * clamp(0.4 + 6 * Math.abs(e.ref), 0.4, 1);
      follow(slipped(0.03), 4, Tmx);
      e.lim = Math.abs(T) >= Tmx - 1e-9;   /* at the pull-out torque the drive sits on its current limit */
    }
    else if (ctl === 'slvc') follow(slipped(0.004), 25, 1.6, 6);
    else if (ctl === 'vc') {
      /* closed-loop vector control needs the encoder: a broken encoder is fault 4 */
      if (encBroken || !d.enc) { if (on && !e.code && encBroken) e.code = 4; follow(slipped(0.004), 25, 1.6, 6); }
      else follow(e.ref, 60, 2.0, 20);
    }
    else if (ctl === 'trq') {
      /* torque control: the PLC sets the torque, the load decides the speed; Speed is the speed limit */
      const Tc = on ? dir * clamp((+Q[d.id + '_TrqSet'] || 0) / 1000, 0, 2) : 0, lim = Math.abs(sp);
      if (!on) follow(e.ref, 25, 1.6, 6);
      else if (Math.abs(s0) > lim + 1e-6 && Math.sign(Tc) === sg) follow(sg * lim, 25, 1.6, 6);   /* above the limit (limit lowered): back to it */
      else {
        T = Tc; sN = shaft(T);
        const sgn = Math.sign(sN);
        if (sgn && Math.abs(sN) > lim && Math.abs(s0) <= lim + 1e-6) {
          /* the speed limiter: only as much torque as holds the limit, never more than the set torque */
          const want = sgn * lim; T = clamp(TLm * sgn + Tm * (want - s0) / Math.max(dt, 1e-6), -2, 2); if (sgn * T > sgn * Tc) T = Tc; sN = shaft(T); if (Math.abs(sN) > lim) sN = want;
        }
        e.ref = sN;   /* bumpless when the PLC switches back to speed control */
      }
    }
    const acc = dt > 0 ? Math.abs(sN - s0) / dt : 0;
    e.spd = sN; e.trq = energized ? T : 0;
    const s = Math.abs(e.spd), run = s > 0.02;
    /* current: magnetising part plus torque part; a contactor start takes 4..6 x rated current */
    e.cur = !energized ? 0 : ctl === 'vf' && e.lim ? In * 2.5 : In * (0.3 + 0.7 * Math.abs(T)) + (!vfd && on ? In * 4.5 * clamp(Math.abs(dir - e.spd), 0, 1) : 0);
    if (ctl !== 'vf') e.lim = false;
    if (d.wear === 'bearing' && run) e.w = Math.min(1, e.w + dt * s / 300);
    const goal = 25 + 75 * Math.pow(e.cur / In, 2) * (vfd ? 1 : 1.1) + 45 * e.w * (run ? 1 : 0);
    e.T += (goal - e.T) * Math.min(1, dt / 90);
    e.vib = run ? (0.6 + 1.2 * s) * (1 + 0.05 * Math.sin(this.t * 7)) + 18 * e.w * e.w * s : 0;
    /* overcurrent: more than 2.2 x rated current for 1 s while not starting (a stalled or blocked motor) */
    e.oc = e.cur > 2.2 * In && (acc < 0.05 || s < 0.05) && !(!vfd && s < 0.9 && acc > 0.05) ? e.oc + dt : 0;
    if (!e.code) { if (e.oc > 1) e.code = 1; else if (e.T > 140) e.code = 2; else if (e.w >= 1) e.code = 3; }
    if (run) e.rTime += dt;
    if (d.enc && !encBroken) e.enc += e.spd * (d.rpm || 1450) / 60 * (d.ppr || 1024) * 4 * dt;
    e.ang = ((e.ang || 0) + e.spd * 720 * dt) % 360;
  }
  /* Servo axis: trapezoid moves with the set speed and acceleration. A move needs a reference (homing);
     fault 'jam' blocks the axis at 60 % of its length, which shows up as a following error. */
  axisMove(x, e, dt) {
    const Q = this.Q, L = x.len || 400, vmax = x.vmax || 250, acc = x.acc || 1000;
    const edge = (n, k) => { const v = !!Q[x.id + '_' + n], r = v && !e[k]; e[k] = v; return r; }, ap0 = e.ap;
    if (edge('Reset', 'eR')) { e.code = 0; e.blk = 0; }
    const en = !!Q[x.id + '_Enable'] && !e.code, hm = edge('Home', 'eH'), st = edge('Start', 'eS');
    let vt = 0;
    if (!en) e.mode = '';
    else {
      if (hm) { e.mode = 'home'; e.tgt = 0; e.vs = vmax * 0.25; e.homed = false; }
      if (st) {
        const p = (+Q[x.id + '_PosSet'] || 0) / 100, v = +Q[x.id + '_VelSet'] || 0;
        if (!e.homed) e.code = 2; else if (p < 0 || p > L) e.code = 1;
        else { e.mode = 'move'; e.tgt = p; e.vs = v > 0 ? Math.min(v, vmax) : vmax; e.inpos = false; }
      }
      const jp = x.jog !== false && !!Q[x.id + '_JogP'], jn = x.jog !== false && !!Q[x.id + '_JogN'];
      if (jp !== jn) { e.mode = 'jog'; vt = (jp ? 1 : -1) * vmax * 0.25; }
      else if (e.mode === 'jog') e.mode = '';
      if (e.mode === 'home' || e.mode === 'move') {
        const d = e.tgt - e.ap, stopV = Math.sqrt(2 * acc * Math.abs(d));
        vt = Math.sign(d) * Math.min(e.vs, stopV);
        /* arrived: within one step of the target at a speed the drive can stop from in one step */
        if (Math.abs(d) <= Math.max(0.005, Math.abs(e.av) * dt * 1.01) && Math.abs(e.av) <= acc * dt * 2 + 1) {
          e.ap = e.tgt; e.av = 0; vt = 0; if (e.mode === 'home') e.homed = true; else e.inpos = true; e.mode = '';
        }
      }
    }
    if (e.code) e.mode = '';
    if (e.mode === 'move' || e.mode === 'jog' || e.mode === 'home') e.inpos = false;
    e.av += clamp(vt - e.av, -acc * dt, acc * dt);
    let np = e.ap + e.av * dt;
    const lo = e.homed ? 0 : -L * 0.05, hi = e.homed ? L : L * 1.05;
    if (np < lo || np > hi) { np = clamp(np, lo, hi); e.av = 0; }
    if (x.fault === 'jam' && np > L * 0.6 && e.ap <= L * 0.6 + 0.01) { np = Math.min(np, L * 0.6); if (Math.abs(vt) > 1) { e.blk += dt; e.av = 0; } }
    else e.blk = 0;
    if (e.blk > 0.5 && !e.code) e.code = 3;
    e.ap = np;
    if (x.enc) e.enc += (e.ap - ap0) * (x.ppmm || 100);
  }
  /* machine kit: each axis travels its range in its time while + or - is on (both: stays); the motor spins up and
     reports its feedback after a short run-up */
  rigMove(r, e, dt) {
    const Q = this.Q;
    for (const A of ['X', 'Y', 'Z']) {
      if (!r[A.toLowerCase() + '_on']) continue;
      const p = !!Q[r.id + '_' + A + '_Plus'], m = !!Q[r.id + '_' + A + '_Minus'], T = Math.max(0.1, r[A.toLowerCase() + 'Time'] || 2);
      e.ax[A] = clamp(e.ax[A] + (p && !m ? 1 : m && !p ? -1 : 0) * dt / T, 0, 1);
    }
    const run = r.m_on !== false && !!Q[r.id + '_M_Run'];
    e.spin = clamp(e.spin + (run ? 1 : -1) * dt / 0.4, 0, 1);
    e.ang = (e.ang + e.spin * (Q[r.id + '_M_Rev'] ? -1 : 1) * 720 * dt) % 360;
    e.fb = run && e.spin > 0.9;
  }
  /* what a machine does to the product in front of it */
  machineWork(m, d, e, p, a, L, dt) {
    const eff = m.effect || 'none', pt = Math.max(0.1, m.ptime || 2) * this.wearK(m), d0 = e.done;
    if (eff === 'reject') {
      if (e.pos > 0.45 && p) {
        const sg = m.side === 'L' ? 1 : -1, h = (a.h + sg * 90) * D2R, dd = a.bw / 2 + PRODUCTS[p.t].w / 2 + 26;
        L.prods.splice(L.prods.indexOf(p), 1);
        Object.assign(p, { mode: 'push', k: 0, px: p.x, py: p.y, dx: Math.cos(h) * dd, dy: Math.sin(h) * dd, by: m.id });
        e.present = false; e.pref = null;
      }
      return;
    }
    if (!p) { e.done = false; e.wt = 0; e.wp = 0; return; }
    if (p.id !== e.wp) { e.wp = p.id; e.wt = 0; }
    const op = opOf(p, eff), at = LIN(m) ? e.pos > 0.95 : e.cmd;
    if (at) {
      e.wt += dt;
      if (eff === 'fill') { if (op && needs(p, op)) { p.fill = Math.min(1, p.fill + dt / pt); p.st = Math.min(3, Math.floor(p.fill * 3 + 1e-9)); } }
      else if (op && needs(p, op) && (LIN(m) || e.wt >= pt)) p.st = OPS[op][1];
    }
    /* a fill machine is done when its tool is down (or it has run a moment) and the product is full */
    /* every other machine is done once it has worked on this product (end of stroke, or its work time) */
    e.done = eff === 'fill' ? at && (!op || doneFor(p, op)) && e.wt >= (LIN(m) ? 0 : 0.3) : e.wt >= (LIN(m) ? 0.05 : pt);
    if (e.done && !d0) this.wearDone(m);
  }
  /* practice wear of a machine, station, valve or robot: 'slow' = after 10 good cycles each one 5 % slower (up to 4 x),
     'stuck' = it stops finishing after 8 cycles. The AI device agent should notice both. */
  /* maintenance done on a device: its practice wear starts again from new, a tripped drive with a broken bearing
     or encoder is repaired (the fault itself is reset by the PLC as usual) */
  repair(id) {
    const el = this.byId[id], e = this.es[id]; if (!el || !e) return;
    e.wk = 1; e.wn = 0;
    if (el.type === 'drive') { e.w = 0; e.rTime = 0; if (e.code === 3 || e.code === 4) e.code = 0; e.vib = Math.min(e.vib || 0, 1.5); }
  }
  wearK(el) { const e = this.es[el.id]; return el.wear && el.wear !== 'none' && e ? (e.wk || 1) : 1; }
  wearDone(el) {
    const e = this.es[el.id]; if (!e || !el.wear || el.wear === 'none') return;
    e.wn = (e.wn || 0) + 1;
    if (el.wear === 'slow' && e.wn > 10) e.wk = Math.min(4, (e.wk || 1) * 1.05);   /* runs normally for 10 cycles first */
    else if (el.wear === 'stuck' && e.wn >= 8) e.wk = 1e6;
  }
  /* is there anything for this machine to do on this product (built-in logic) */
  /* built-in logic: a machine works every product that arrives (a reject machine only the bad ones);
     its effect only changes a product that still needs it */
  machineWants(m, p) {
    if (!p) return false;
    if ((m.effect || 'none') === 'reject') return !!p.bad;
    return true;
  }
  /* flow transmitter mounted on a valve or pump */
  flowTx(el) { return this.scene.els.find((t) => t.type === 'tx' && t.meas === 'flow' && this.att[t.id] && this.att[t.id].tgt === el) || null; }
  tagVal(tag) { return tag in this.I ? this.I[tag] : tag in this.Q ? this.Q[tag] : 0; }
  /* engineering value a transmitter sends */
  txValue(el) {
    const a = this.att[el.id]; if (!a) return 0;
    const tg = a.tgt, e = this.es[tg.id];
    if (tg.type === 'tank') {
      const l = clamp(e.vol / (tg.cap || 1000), 0, 1);
      if (el.meas === 'temp') return e.temp;
      if (el.meas === 'level') return l * 100;
      return l * (tg.hm > 0 ? tg.hm : (tg.h || 120) * MM) * 0.0981; /* mbar of water */
    }
    if (el.meas === 'flow') return (e.q || 0) * 3.6; /* l/s to m³/h */
    if (tg.type === 'pump') return e.spin * (e.q > 0 ? 3.5 : 6); /* bar: lower while it pumps, dead head when nothing flows */
    return 0;
  }
  weight(p) {
    const w = WEIGHT[p.t] || [100, 0];
    return w[0] + w[1] * clamp(p.fill || 0, 0, 1) + (p.st >= 4 ? 5 : 0) + (p.st >= 5 ? 1 : 0);
  }
  sensorStep(dt) {
    for (const el of this.sens) {
      const a = this.att[el.id], e = this.es[el.id], t = el.type;
      if (a.tank) {
        /* on a tank: distance from the sensor down to the liquid */
        const tk = a.tank, l = clamp(this.es[tk.id].vol / (tk.cap || 1000), 0, 1), hp = tk.h || 120;
        e.bl = 10 + hp * (1 - l); e.dmm = e.bl * MM; e.out = e.dmm < (el.sp || 300);
        continue;
      }
      const L = a.lane, half = (p) => this.fp(p, a.h) / 2;
      if (t === 'metal') {
        let on = false;
        for (const p of L.prods) if (Math.abs(p.s - a.s) < half(p) + 1 && p.bad) { on = true; break; }
        e.out = on; continue;
      }
      if (t === 'pe' || t === 'prox') {
        let on = false;
        for (const p of L.prods) {
          if (Math.abs(p.s - a.s) >= half(p) + 1) continue;
          if (t === 'prox' && el.sense !== 'capacitive' && !METAL(p)) continue;
          on = true; break;
        }
        e.out = on;
      } else if (t === 'dist') {
        /* looks down on the belt: belt at the mounting height, a product is closer by its height */
        let top = 0;
        for (const p of L.prods) if (Math.abs(p.s - a.s) < half(p)) top = Math.max(top, PRODUCTS[p.t].h * MM);
        e.dmm = Math.max(0, (el.mount || 400) - top); e.out = e.dmm < (el.sp || 300);
      } else if (t === 'scale') {
        let w = 0, on = false; const hl = (el.len || 50) / 2;
        for (const p of L.prods) if (Math.abs(p.s - a.s) < hl) { w += this.weight(p); on = true; }
        if (el.noise > 0) w += (this.rnd() * 2 - 1) * (el.noise / 100) * (el.cap || 2000);
        e.g = Math.max(0, w); e.out = on;
      } else if (t === 'vision') {
        let p = null;
        for (const q of L.prods) if (Math.abs(q.s - a.s) < Math.max(4, half(q) * 0.5)) { p = q; break; }
        e.tpres = !!p; e.cur = p ? p.id : 0;
        const tr = el.trig === 'ext' ? !!this.Q[el.id + '_Trig'] : !!p && p.id !== e.lastP;
        const edge = el.trig === 'ext' ? tr && !e.tp : tr;
        e.tp = tr;
        if (e.busy > 0) {
          e.busy -= dt;
          if (e.busy <= 0) { e.busy = 0; const r = e.pend || { ok: false, code: 0 }; e.ok = r.ok; e.nok = !r.ok; e.code = r.code; e.pend = null; }
        } else if (edge) {
          e.ok = false; e.nok = false; e.busy = Math.max(dt, el.dur || 0.15); e.lastP = p ? p.id : e.lastP;
          e.pend = { ok: !!p && this.inspect(el, p), code: p ? PRODUCTS[p.t].code * 10 + p.st : 0 };
        }
      }
    }
  }
  inspect(el, p) {
    switch (el.check) {
      case 'present': return true;
      case 'type': return p.t === (el.ptype || 'bottle');
      case 'filled': return p.st >= 3;
      case 'closed': return p.st >= 4;
      case 'labeled': return p.st >= 5;
      default: return !p.bad;
    }
  }
  /* faults: zero = wire break, one = stuck at 1 / full scale, freeze = last value */
  faultB(el, e, v) {
    const f = el.fault || 'none';
    if (f === 'zero') return false; if (f === 'one') return true;
    if (f === 'freeze') { if (e.fzB == null) e.fzB = v; return e.fzB; }
    e.fzB = null; return v;
  }
  faultA(el, e, raw) {
    const f = el.fault || 'none', fmt = el.fmt || 's7';
    if (f === 'zero') return fmt === 's7' ? 32767 : fmt === 'tc' ? 0 : -1;
    if (f === 'one' && fmt === 'real') return 1e6;
    if (f === 'one') return fmt === 's7' ? 32511 : 32767;
    if (f === 'freeze') { if (e.fzA == null) e.fzA = raw; return e.fzA; }
    e.fzA = null; return raw;
  }
  readSens(s, el, e) {
    switch (s.n) {
      case 'Out': return this.faultB(el, e, el.type === 'scale' ? e.out : el.inv ? !e.out : e.out);
      case 'Val': return this.faultA(el, e, anaRaw(e.dmm, el.range || 600, el.fmt));
      case 'W': return this.faultA(el, e, anaRaw(e.g, el.cap || 2000, el.fmt));
      case 'Ready': return el.type === 'metal' ? true : !(e.busy > 0);
      case 'OK': return e.ok; case 'NOK': return e.nok; case 'Code': return e.code;
    }
    return false;
  }
  robotStep(rb, dt, gone) {
    const e = this.es[rb.id], a = this.att[rb.id], to = a.lane, from = a.from, start = !!this.Q[rb.id + '_Start'];
    const tolOf = (L, s) => this.tol(L, s, L.prods.length ? L.prods[0].t : 'bottle');
    let pk = from ? this.prodAt(from, from.p.len, tolOf(from, from.p.len)) : null;
    if (pk && gone.has(pk)) pk = null;
    let tg = this.prodAt(to, a.s, tolOf(to, a.s));
    if (tg && gone.has(tg)) tg = null;
    e.part = rb.mode === 'assemble' ? true : !!pk;
    if (rb.mode === 'move') e.target = this.canEnter(to, a.s, (e.carry && e.carry.t) || (pk && pk.t) || 'bottle');
    else if (rb.mode === 'palletize') e.target = !!(tg && tg.t === 'pallet' && tg.st < 3);
    else e.target = !!(tg && needs(tg, 'close'));
    e.tpres = !!tg; e.present = e.tpres; e.tdone = !!tg && (rb.mode === 'palletize' ? tg.st >= 3 : rb.mode === 'assemble' ? tg.st >= 4 : true);
    if (!e.cyc && start && !e.done) { e.cyc = true; e.u = 0; }
    if (!start && e.done) e.done = false;
    if (e.cyc) {
      let nu = e.u + dt / (Math.max(0.4, rb.dur || 2.4) * this.wearK(rb));
      if (e.u < 0.4 && nu >= 0.4) {
        if (rb.mode === 'assemble') e.carry = { part: true };
        else if (pk) { from.prods.splice(from.prods.indexOf(pk), 1); pk.mode = 'robot'; pk.lane = null; e.carry = pk; }
      }
      if (e.u < 0.85 && nu >= 0.85 && !this.robotPlace(rb, e, to, a, tg, gone)) nu = 0.8499;
      e.u = Math.min(1, nu);
      if (e.u >= 1) { e.u = 0; e.cyc = false; e.done = true; this.wearDone(rb); }
    }
    Object.assign(e, robotPose(rb, a, e.u, e.cyc));
    e.grip = !!e.carry;
    if (e.carry && e.carry.mode === 'robot') { e.carry.x = rb.x + e.tx; e.carry.y = rb.y + e.ty; }
  }
  robotPlace(rb, e, to, a, tg, gone) {
    const c = e.carry;
    if (!c) return true;
    if (rb.mode === 'assemble') { if (!tg || !needs(tg, 'close')) return false; tg.st = 4; e.carry = null; return true; }
    if (rb.mode === 'palletize') {
      if (!tg || tg.t !== 'pallet' || tg.st >= 3) return false;
      tg.st += 1; tg.fill = tg.st / 3; gone.add(c); e.carry = null; return true;
    }
    if (!this.canEnter(to, a.s, c.t)) return false;
    c.mode = 'lane'; c.lane = to; c.s = a.s; to.prods.push(c); this.place(c); e.carry = null; return true;
  }
  active(id) {
    const el = id && this.byId[id]; if (!el) return false; const e = this.es[id];
    if (el.type === 'valve' || el.type === 'pump') return e.q > 0;
    if (stDef(el)) return e.cmd;
    if (el.type === 'conv' || el.type === 'curve') return !!this.Q[id + '_Run'];
    return false;
  }
  readI(s) {
    const e = this.es[s.el.id], el = s.el;
    if (SENS[el.type]) return this.readSens(s, el, e);
    const dint = (v) => { const n = Math.round(v) % 4294967296; const u = n < 0 ? n + 4294967296 : n; return u >= 2147483648 ? u - 4294967296 : u; };
    if (el.type === 'ai') return root.PB.AI ? root.PB.AI.readSig(this, el, s.n) : (s.n === 'RUL' ? 32767 : s.n === 'Health' ? 100 : false);
    if (el.type === 'drive') {
      const run = Math.abs(e.spd || 0) > 0.02;
      switch (s.n) {
        case 'Ready': return !e.code; case 'Running': return run; case 'Fault': return !!e.code; case 'Code': return e.code || 0;
        case 'FB': return !!e.on;   /* contactor feedback: the contactor is closed (the motor may still coast after it opens) */ case 'Trip': return !!e.code;
        case 'SpdAct': return Math.round(clamp(Math.abs(e.spd || 0), 0, 1.2) * RAW);
        case 'Current': return Math.round((e.cur || 0) * 10); case 'Temp': return Math.round(e.T == null ? 25 : e.T); case 'Vib': return Math.round((e.vib || 0) * 10);
        case 'Enc': return dint(e.enc || 0); case 'TrqAct': return Math.round((e.trq || 0) * 1000);
      }
      return false;
    }
    if (el.type === 'axis') {
      switch (s.n) {
        case 'Ready': return !!this.Q[el.id + '_Enable'] && !e.code; case 'Homed': return !!e.homed; case 'InPos': return !!e.inpos && !e.mode;
        case 'Busy': return !!e.mode; case 'Fault': return !!e.code; case 'Code': return e.code || 0;
        case 'PosAct': return Math.round((e.ap || 0) * 100); case 'VelAct': return Math.round(e.av || 0); case 'Enc': return dint(e.enc || 0);
      }
      return false;
    }
    if (s.n === 'Enc') { const n = Math.floor(e.enc || 0) % 4294967296; return n >= 2147483648 ? n - 4294967296 : n; }
    if (s.n === 'Cnt') return e.n || 0;
    if (el.type === 'tabcount' && s.n === 'Tabs') return e.cnt || 0;
    if (el.type === 'sealer' && s.n === 'Temp') return Math.round(e.temp == null ? 25 : e.temp);
    if (el.type === 'printer' && s.n === 'Serial') return e.ser == null ? 0 : e.ser;
    if (el.type === 'asm') return root.PBASM ? root.PBASM.readI(this, el, e, s) : false;
    if (el.type === 'rig') {
      if (s.n === 'M_FB') return !!e.fb;
      const A = s.n[0], v = e.ax ? e.ax[A] : 0;
      if (s.n.endsWith('_AtMin')) return v < 0.01;
      if (s.n.endsWith('_AtMax')) return v > 0.99;
      if (s.n.endsWith('_Pos')) return anaRaw(v * (el[A.toLowerCase() + 'Len'] || 50) * MM, (el[A.toLowerCase() + 'Len'] || 50) * MM, el.fmt);
      return false;
    }
    switch (s.n) {
      case 'Present': return e.present;
      case 'Full': case 'Done': return e.done;
      case 'Up': return e.up; case 'Dn': return e.dn; case 'Bad': return e.bad; case 'Ext': return e.ext; case 'Ret': return e.ret;
      case 'Ready': return !e.cyc && !e.done; case 'Busy': return e.cyc; case 'Part': return e.part; case 'Target': return e.target;
      case 'Start': return e.start; case 'Stop': return !e.stopP; case 'EStop': return !e.estop;
      case 'Lvl': return Math.round(clamp(e.vol / (el.cap || 1000), 0, 1) * RAW);
      case 'LSH': return e.vol / (el.cap || 1000) >= 0.9; case 'LSL': return e.vol / (el.cap || 1000) <= 0.1;
      case 'ZSO': return e.pos > 0.98; case 'ZSC': return e.pos < 0.02;
      case 'FB': return e.fb; case 'SpdAct': return Math.round(clamp(el.type === 'conv' || el.type === 'curve' ? (e.vf || 0) : e.spin, 0, 1) * RAW);
      case 'IsExt': return e.pos > 0.97; case 'IsRet': return e.pos < 0.03; case 'Pos': return Math.round(e.pos * RAW);
      case 'In': return el.nc ? !e.on : e.on;
      case 'P1': case 'P2': case 'P3': case 'P4': return e.sel === +s.n.slice(1) - 1;
      case 'OK': return !e.estop;
      case 'Ack': return e.ack;
      case 'Val':
        if (el.type === 'pot') return anaRaw(e.pv * (el.max || 100), el.max || 100, el.fmt);
        if (el.type === 'tx') { const a = this.att[el.id]; return anaRaw(this.txValue(el), txRange(el, a && a.tgt), el.fmt); }
        return 0;
    }
    return false;
  }
  /* Built-in logic, used when no PLC is connected. It is also what the exported starter PLC program does. */
  logic(dt) {
    const Q = this.Q, es = this.es;
    let run = this.lineRun;
    /* start / stop from the operator panel, or from own buttons labeled START and STOP, and own emergency stops */
    const els = this.scene.els, pressed = (re) => els.some((b) => b.type === 'button' && re.test(b.label || '') && es[b.id].on);
    const eAny = els.some((b) => b.type === 'estop' && es[b.id].estop);
    const hasBtn = els.some((b) => b.type === 'button' && /start|stop/i.test(b.label || ''));
    if (this.panel || hasBtn) {
      const e = this.panel ? es[this.panel.id] : {};
      if (e.estop || e.stopP || eAny || pressed(/stop/i)) run = false; else if (e.start || pressed(/start/i)) run = true;
    } else run = !eAny;
    this.lineRun = run;
    const hold = {}; let busy = false;
    for (const st of this.stations) {
      const e = es[st.id], d = stDef(st), id = st.id, cmd = id + '_' + d.cmd, stopper = stopOn(st);
      if (d.kind === 'push') {
        if (e.seq === 0) { Q[cmd] = false; if (run && e.present && e.bad && e.lastP !== e.pid) { e.seq = 1; e.lastP = e.pid; } }
        else if (e.seq === 1) { Q[cmd] = true; if (e.ext) e.seq = 2; }
        else { Q[cmd] = false; if (e.ret) e.seq = 0; }
        if (d.mach && st.drive === 'double') Q[id + '_Ret'] = !Q[cmd];
        continue;
      }
      if (!run) { Q[cmd] = false; if (stopper) Q[id + '_Stop'] = true; continue; }
      if (e.seq === 0) {
        if (stopper) Q[id + '_Stop'] = true;
        Q[cmd] = false;
        if (e.present) { e.seq = e.pref && (d.mach ? this.machineWants(st, e.pref) : needs(e.pref, d.op)) ? 1 : 3; e.tw = 0; }
      } else if (e.seq === 1) {
        busy = true; e.tw += dt; if (!stopper) hold[this.att[id].lane.id] = true;
        Q[cmd] = true;
        if (d.kind === 'press' ? e.dn : e.done) { Q[cmd] = false; e.seq = d.kind === 'press' ? 2 : 3; }
        if (e.tw > 10) { Q[cmd] = false; e.seq = d.kind === 'press' ? 2 : 3; }
      } else if (e.seq === 2) {
        busy = true; Q[cmd] = false; if (!stopper) hold[this.att[id].lane.id] = true;
        if (e.up) e.seq = 3;
      } else {
        Q[cmd] = false; if (stopper) Q[id + '_Stop'] = false;
        if (!e.present) e.seq = 0;
      }
      if (d.mach && st.drive === 'double') Q[id + '_Ret'] = !Q[cmd];
    }
    for (const m of this.asms || []) {
      const a = this.att[m.id], r = root.PBASM.demo(this, m, es[m.id], dt, run, a && a.lane ? a.lane.id : null);
      if (r.busy) busy = true; if (r.hold) hold[r.hold] = true;
    }
    for (const rb of this.robots) {
      const e = es[rb.id], q = rb.id + '_Start';
      if (!run) Q[q] = false;
      else if (e.seq === 0) { Q[q] = false; if (!e.cyc && !e.done && e.part && e.target) e.seq = 1; }
      else if (e.seq === 1) { Q[q] = true; if (e.done) e.seq = 2; }
      else { Q[q] = false; if (!e.done) e.seq = 0; }
      if (e.cyc) busy = true;
      if (rb.mode !== 'move') {
        if (e.rseq === 0) { Q[rb.id + '_Stop'] = true; if (e.tpres && e.tdone && !e.cyc) e.rseq = 1; }
        else { Q[rb.id + '_Stop'] = false; if (!e.tpres) e.rseq = 0; }
      }
    }
    for (const el of this.scene.els) {
      if (el.type === 'tank' && el.heat) {
        const e = es[el.id], sp = el.tsp == null ? 60 : el.tsp;
        if (el.hpwr) Q[el.id + '_HeatPwr'] = Math.round(PI(e, 'pT', sp - e.temp, 0.08, 40, dt) * RAW); /* PI: 8 %/°C, Ti 40 s */
        else if (e.temp < sp - 2) Q[el.id + '_Heat'] = true; else if (e.temp > sp + 2) Q[el.id + '_Heat'] = false;
      }
      else if (el.type === 'lamp') Q[el.id + '_On'] = run;
      else if (el.type === 'textdisp') Q[el.id + '_Msg'] = run ? 1 : 0;
      else if (el.type === 'display' && !el.src) Q[el.id + '_Val'] = this.stats.out;
      else if (el.type === 'button' && el.lamp) Q[el.id + '_Lamp'] = /start/i.test(el.label || '') ? run : /stop/i.test(el.label || '') ? !run : es[el.id].on;
    }
    for (const el of this.sens) if (el.type === 'vision' && el.trig === 'ext') { const e = es[el.id]; Q[el.id + '_Trig'] = run && e.tpres && e.cur !== e.lastP && !(e.busy > 0); }
    /* machine kit demo cycle: X to +, Z down, motor 2 s, Z up, X back */
    for (const r of this.rigs || []) {
      const e = es[r.id], id = r.id, on = (A) => !!r[A.toLowerCase() + '_on'], at = (A, end) => !on(A) || (end ? e.ax[A] > 0.99 : e.ax[A] < 0.01);
      const set = (A, d) => { if (!on(A)) return; Q[id + '_' + A + '_Plus'] = d > 0; Q[id + '_' + A + '_Minus'] = d < 0; };
      e.seqT = (e.seqT || 0) + dt; let st = e.seq || 0;
      if (!run) { st = 0; set('X', -1); set('Y', -1); set('Z', -1); if (r.m_on !== false) Q[id + '_M_Run'] = false; }
      else if (st === 0) { set('Z', -1); if (at('Z', 0)) { st = 1; } }
      else if (st === 1) { set('X', 1); set('Y', 1); if (at('X', 1) && at('Y', 1)) st = 2; }
      else if (st === 2) { set('X', 0); set('Y', 0); set('Z', 1); if (at('Z', 1)) { st = 3; e.seqT = 0; } }
      else if (st === 3) { set('Z', 0); if (r.m_on !== false) Q[id + '_M_Run'] = true; if (e.seqT > 2) { st = 4; if (r.m_on !== false) Q[id + '_M_Run'] = false; } }
      else if (st === 4) { set('Z', -1); if (at('Z', 0)) st = 5; }
      else if (st === 5) { set('Z', 0); set('X', -1); set('Y', -1); if (at('X', 0) && at('Y', 0)) { st = 0; set('X', 0); set('Y', 0); } }
      e.seq = st;
    }
    for (const L of this.lanes) { Q[L.id + '_Run'] = run && !hold[L.id]; if (L.el.drv === 'vfd') Q[L.id + '_Speed'] = Math.round((L.el.dsp == null ? 100 : L.el.dsp) / 100 * RAW); }
    for (const d of this.drives || []) {
      Q[d.id + '_Run'] = run && !es[d.id].code; if (d.drive !== 'dol') Q[d.id + '_Speed'] = Math.round(clamp((d.dsp == null ? 75 : d.dsp) / 100, 0, 1) * RAW);
      if (d.drive !== 'dol' && (d.ctl === 'trq' || d.ctl === 'plc')) Q[d.id + '_TrqSet'] = Math.round(clamp(d.trq0 == null ? 50 : +d.trq0, 0, 200) * 10);
      Q[d.id + '_Reset'] = false;
    }
    /* servo axis demo: home once, then move between 20 % and 80 % of the length, a short pause at each end */
    for (const x of this.axes || []) {
      const e = es[x.id], id = x.id, L = x.len || 400; e.dT = (e.dT || 0) + dt;
      Q[id + '_Enable'] = true; Q[id + '_Start'] = false; Q[id + '_Home'] = false; Q[id + '_Reset'] = false;
      if (e.code) { if (e.dT > 2) { Q[id + '_Reset'] = true; e.dT = 0; } continue; }
      if (!run || e.mode) continue;
      if (!e.homed) { Q[id + '_Home'] = true; e.dT = 0; continue; }
      if (e.dT > 0.6) { e.dk = !e.dk; Q[id + '_PosSet'] = Math.round(L * (e.dk ? 0.8 : 0.2) * 100); Q[id + '_VelSet'] = 0; Q[id + '_Start'] = true; e.dT = 0; }
    }
    for (const s of this.srcs) if (s.ctl === 'plc') Q[s.id + '_Feed'] = run;
    const estop = (this.panel ? es[this.panel.id].estop : false) || eAny;
    for (const el of this.scene.els) {
      if (el.type === 'fan') Q[el.id + '_Run'] = run;
      else if (el.type === 'light') { Q[el.id + '_G'] = run; Q[el.id + '_Y'] = busy || (!run && !estop); Q[el.id + '_R'] = estop; }
      else if (el.type === 'valve' || el.type === 'pump') {
        const e = es[el.id]; let on = false;
        if (el.auto === 'fill') { const l = this.tankFrac(el.to); if (l == null) on = run; else { if (l < 0.25) e.latch = true; if (l > 0.85) e.latch = false; on = e.latch; } }
        else if (el.auto === 'drain') { const l = this.tankFrac(el.from); if (l == null) on = run; else { if (l > 0.75) e.latch = true; if (l < 0.15) e.latch = false; on = e.latch; } }
        else if (el.auto === 'line') on = run; else on = el.auto === 'on';
        const ana = el.type === 'valve' ? el.ctl === 'analog' : !!el.vfd;
        if (!ana) { Q[el.id + (el.type === 'valve' ? '_Open' : '_Run')] = on; continue; }
        /* analog: PI on the tank level (set point lsp %); a control valve with a flow transmitter runs a cascade:
           level (master) gives the flow set point, flow (slave) moves the valve */
        let y = el.auto === 'on' || el.auto === 'line' ? (el.auto === 'on' || run ? 1 : 0) : 0;
        const tk = el.auto === 'fill' ? el.to : el.auto === 'drain' ? el.from : '', l = tk ? this.tankFrac(tk) : null, sp = (el.lsp == null ? 60 : el.lsp) / 100;
        if (l != null) {
          const err = el.auto === 'fill' ? sp - l : l - sp, ft = this.flowTx(el);
          if (ft && el.type === 'valve') {
            const fmax = Math.max(1, (el.rate || 0) * 3.6), fsp = PI(e, 'pL', err, 4, 60, dt) * fmax, f = this.txValue(ft);
            y = PI(e, 'pF', (fsp - f) / fmax, 0.6, 2, dt);
          } else y = PI(e, 'pL', err, 4, 60, dt);
        } else if (el.auto === 'fill' || el.auto === 'drain') y = run ? 1 : 0;
        if (el.type === 'valve') Q[el.id + '_Set'] = Math.round(y * RAW);
        else { Q[el.id + '_Run'] = y > 0.01; Q[el.id + '_Speed'] = Math.round(y * RAW); }
      }
    }
  }
  /* State used by the drawing code. */
  rs(el) {
    const e = this.es[el.id] || {}, Q = this.Q, t = el.type;
    if (t === 'conv' || t === 'curve') return { run: !!Q[el.id + '_Run'], off: e.off };
    if (t === 'pe' || t === 'prox') return { on: !!e.out };
    if (t === 'dist') return { on: !!e.out, v: e.dmm, bl: e.bl };
    if (t === 'vision') return { busy: e.busy > 0, ok: e.ok, nok: e.nok };
    if (t === 'scale') return { on: !!e.out, g: e.g };
    if (t === 'metal') return { on: !!e.out };
    if (t === 'machine') return { cmd: e.cmd, pos: e.pos, ang: e.ang, stop: e.stop, n: e.n };
    if (t === 'rig') { const ax = e.ax || {}; return { px: ax.X || 0, py: ax.Y || 0, pz: ax.Z || 0, ang: e.ang || 0, run: !!Q[el.id + '_M_Run'], fb: !!e.fb,
      mX: !!(Q[el.id + '_X_Plus'] || Q[el.id + '_X_Minus']), mY: !!(Q[el.id + '_Y_Plus'] || Q[el.id + '_Y_Minus']), mZ: !!(Q[el.id + '_Z_Plus'] || Q[el.id + '_Z_Minus']) }; }
    if (t === 'asm') return root.PBASM ? root.PBASM.rs(this, el, e) : {};
    if (ST[t]) return { cmd: e.cmd, pos: e.pos, ang: e.ang, stop: e.stop, fx: e.fx, n: e.n, ser: e.ser, temp: e.temp, cnt: e.cnt };
    if (t === 'button') return { on: e.on, lamp: !!Q[el.id + '_Lamp'] };
    if (t === 'selector') return { sel: e.sel };
    if (t === 'estop') return { estop: e.estop };
    if (t === 'lamp') return { on: !!Q[el.id + '_On'] && (!el.blink || Math.floor(this.t * 2) % 2 === 0) };
    if (t === 'pot') return { pv: e.pv };
    if (t === 'display') { const raw = el.src ? +this.tagVal(el.src) || 0 : +Q[el.id + '_Val'] || 0; return { v: dispVal(el, raw) }; }
    if (t === 'textdisp') { const n = +Q[el.id + '_Msg'] || 0, L = String(el.lines || '').split('\n'); return { msg: L[n] == null ? '#' + n : L[n] }; }
    if (t === 'alarm') return { act: e.act, unack: e.unack, blink: Math.floor(this.t * 3) % 2 === 0 };
    if (t === 'tx') { const a = this.att[el.id]; return { v: a ? this.txValue(el) : null, unit: txUnit(el, a && a.tgt), tgt: a ? a.tgt : null }; }
    if (t === 'fan') return { ang: e.ang };
    if (t === 'drive') return { ang: e.ang || 0, run: Math.abs(e.spd || 0) > 0.02, flt: !!e.code, rpm: Math.abs(e.spd || 0) * (el.rpm || 1450), cur: e.cur || 0, temp: e.T == null ? 25 : e.T, vib: e.vib || 0, code: e.code || 0 };
    if (t === 'ai') { const M = root.PB.AI && root.PB.AI.modelOf(this, el); return M ? { health: M.health, warn: M.warn, alarm: M.alarm, learned: M.learned, msg: root.PB.AI.msgText(M.msg == null ? (M.learned ? 0 : 1) : M.msg) } : { health: null }; }
    if (t === 'axis') return { p: clamp((e.ap || 0) / (el.len || 400), -0.05, 1.05), flt: !!e.code, busy: !!e.mode, homed: !!e.homed, mm: e.ap || 0 };
    if (t === 'light') return { R: !!Q[el.id + '_R'], Y: !!Q[el.id + '_Y'], G: !!Q[el.id + '_G'] };
    if (t === 'panel') return { start: e.start, stopP: e.stopP, estop: e.estop };
    if (t === 'tank') { const l = clamp(e.vol / (el.cap || 1000), 0, 1); return { l, lsh: l >= 0.9, lsl: l <= 0.1, heat: !!(el.heat && Q[el.id + '_Heat']), temp: e.temp }; }
    if (t === 'valve') return { pos: e.pos };
    if (t === 'pump') return { fb: e.fb, ang: e.ang, spin: e.spin };
    if (t === 'pipe') return { off: e.off, on: this.active(el.by) };
    if (t === 'sink') return { n: e.n };
    if (t === 'robot') {
      if (!this.att[el.id]) return robotPose(el, null, 0, false);
      return { tx: e.tx, ty: e.ty, ex: e.ex, ey: e.ey, ra: e.ra, grip: e.grip, part: !!(e.carry && e.carry.part) };
    }
    return {};
  }
}

let idn = 0;
function newId(scene, type, pre0) {
  const pre = pre0 || CAT[type].pre; let n = 1;
  const used = new Set(scene.els.map(e => e.id.toUpperCase()));
  while (used.has((pre + n).toUpperCase())) n++;
  return pre + n;
}
function make(scene, type, x, y, extra) {
  idn++;
  const pre = type === 'tx' ? { temp: 'TT', press: 'PT', flow: 'FT', level: 'LT' }[(extra && extra.meas) || 'temp'] : null;
  return Object.assign({ id: newId(scene, type, pre), type, x: Math.round(x), y: Math.round(y) }, JSON.parse(JSON.stringify(CAT[type].def)), extra || {});
}

root.PB = { METAL, TYPES, NUMT, coerce, anaT, D2R, RAW, MM, clamp, dist, angDiff, PRODUCTS, PTYPES, STAGES, OPS, ST, CAT, SENS, WEIGHT, TX, LAMPC, stDef, opOf, dispVal, txUnit, txRange, anaRaw, sigs, sigsAll, isOff, stopOn, allSignals, lanePath, analyze, Sim, make, newId, applies, needs, robotGeo, robotPose };
})(typeof window !== 'undefined' ? window : globalThis);

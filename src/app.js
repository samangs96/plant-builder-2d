/* Plant Builder 2D - editor and run page. */
(function () {
'use strict';
const PB = window.PB, ART = window.ART, $ = (id) => document.getElementById(id);
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const KEY = 'pb2.scene.v1';
const svg = $('cv');
let scene, sim, R, sel = null, mode = 'run', playing = true, speed = 1, zoom = 1, showTags = false, drag = null, pressed = null;
const undo = [];
let DL = null;
(async () => { try { if (window.claude && window.claude.use) DL = await window.claude.use('downloads'); } catch (e) { DL = null; } })();

/* ---------- property editors ---------- */
const F = (k, label, type, a, b, c) => ({ k, label, type, a, b, c });
const W = (f, when) => Object.assign(f, { when }); /* field shown only when when(el) is true */
const LINM = (el) => el.move === 'down' || el.move === 'across';
const COLORS = ['green', 'red', 'yellow', 'blue', 'white', 'black'];
const COLL = { green: 'Green', red: 'Red', yellow: 'Yellow', blue: 'Blue', white: 'White', black: 'Black' };
const DUR = (l) => F('dur', l, 'num', 0.1, 60, 0.1), STOP = F('stopper', 'Stopper holds product', 'bool');
const ANG = F('a', 'Angle (°)', 'num', -360, 360, 5);
const NC = F('inv', 'Output NC (0 = seen)', 'bool'), FAULT = F('fault', 'Fault', 'sel', ['none', 'zero', 'one', 'freeze']);
const ENC = F('enc', 'Encoder output (Enc, DINT)', 'bool'), ENCP = W(F('ppmm', 'Encoder pulses per mm', 'num', 0.01, 1000, 0.01), (el) => el.enc);
const FMT = F('fmt', 'Analog value', 'sel', ['s7', 'tc', 'eng', 'real']);
const DRV = F('drv', 'Motor', 'sel', ['dol', 'vfd'], { dol: 'On/off (Run)', vfd: 'Frequency converter (Speed set point, SpdAct)' }),
  DSPC = W(F('dsp', 'Built-in speed (%)', 'num', 0, 100, 5), (el) => el.drv === 'vfd');
const PROPS = {
  conv: [F('len', 'Length', 'num', 20, 4000, 10), ANG, F('speed', 'Speed (px/s)', 'num', 0, 400, 5), F('bw', 'Belt width', 'num', 20, 140, 2), DRV, DSPC, ENC, ENCP],
  drive: [F('label', 'Name', 'text'), F('drive', 'Starter', 'sel', ['vfd', 'dol'], { vfd: 'Frequency converter (VFD)', dol: 'Direct on line (contactor)' }), F('rev', 'Can reverse (Rev)', 'bool'),
    W(F('ctl', 'Control mode', 'sel', ['vf', 'slvc', 'vc', 'trq', 'plc'], { vf: 'V/f', slvc: 'Sensorless vector', vc: 'Vector with encoder', trq: 'Torque (TrqSet)', plc: 'PLC chooses (Mode)' }), (el) => el.drive !== 'dol'),
    W(F('trq0', 'Built-in torque (%)', 'num', 0, 200, 5), (el) => el.drive !== 'dol' && (el.ctl === 'trq' || el.ctl === 'plc')),
    W(F('brake', 'Brake resistor (stops on the ramp)', 'bool'), (el) => el.drive !== 'dol'),
    F('rpm', 'Rated speed (rpm)', 'num', 100, 10000, 10), F('amps', 'Rated current (A)', 'num', 0.1, 2000, 0.1), W(F('ramp', 'Ramp time 0..100 % (s)', 'num', 0.1, 60, 0.1), (el) => el.drive !== 'dol'),
    F('load', 'Load (% of rated)', 'num', 0, 200, 5), F('tool', 'On the shaft', 'sel', ['fan', 'mixer', 'disc', 'pulley', 'none'], { fan: 'Fan', mixer: 'Mixer', disc: 'Saw / grinding disc', pulley: 'Pulley (belt drive)', none: 'Bare shaft' }),
    F('mon', 'Monitoring values (Current, Temp, Vib)', 'bool'), F('enc', 'Encoder on the shaft (Enc, DINT)', 'bool'), W(F('ppr', 'Encoder pulses per revolution', 'num', 1, 100000, 1), (el) => el.enc),
    F('wear', 'Fault to practice', 'sel', ['none', 'bearing', 'overload', 'encoder'], { none: 'None', bearing: 'Bearing wears out (vibration, heat, then fault)', overload: 'Overload (160 % load, current and heat)', encoder: 'Encoder stops counting after 60 s' }),
    W(F('dsp', 'Built-in speed (%)', 'num', 0, 100, 5), (el) => el.drive !== 'dol')],
  ai: [F('label', 'Name', 'text'), F('target', 'Watches', 'ref', 'watch'), F('learn', 'Learning time (s)', 'num', 5, 3600, 5)],
  axis: [F('label', 'Name', 'text'), F('len', 'Stroke (mm)', 'num', 20, 4000, 10), ANG, F('vmax', 'Maximum speed (mm/s)', 'num', 1, 5000, 5), F('acc', 'Acceleration (mm/s²)', 'num', 10, 50000, 10),
    F('jog', 'Jog buttons (JogP, JogN)', 'bool'), F('enc', 'Encoder (Enc, DINT)', 'bool'), W(F('ppmm', 'Encoder counts per mm', 'num', 0.01, 10000, 0.01), (el) => el.enc),
    F('fault', 'Fault to practice', 'sel', ['none', 'jam'], { none: 'None', jam: 'Blocked at 60 % (following error)' })],
  curve: [F('turn', 'Turn', 'sel', ['R', 'L']), F('deg', 'Sweep (°)', 'sel', [45, 90, 135, 180]), F('r', 'Radius', 'num', 30, 400, 5), F('a', 'Start angle (°)', 'num', -360, 360, 5), F('speed', 'Speed (px/s)', 'num', 0, 400, 5), F('bw', 'Belt width', 'num', 20, 140, 2), DRV, DSPC, ENC, ENCP],
  src: [F('prod', 'Product', 'sel', PB.PTYPES), W(F('plen', 'Pipe length', 'num', 20, 3000, 10), (el) => !!(PB.PRODUCTS[el.prod] && PB.PRODUCTS[el.prod].long)), F('every', 'One every (s)', 'num', 0.3, 60, 0.1), F('bad', 'Defective (%)', 'num', 0, 100, 1), F('ctl', 'Feeder', 'sel', ['auto', 'plc'])],
  sink: [F('cnt', 'Product counter (Cnt, DINT)', 'bool')],
  pe: [F('kind', 'Type', 'sel', ['diffuse', 'retro', 'through']), F('laser', 'Laser light', 'bool'), NC, FAULT],
  prox: [F('sense', 'Type', 'sel', ['inductive', 'capacitive']), NC, FAULT],
  dist: [F('sense', 'Type', 'sel', ['ultrasonic', 'laser']), F('out', 'Output', 'sel', ['both', 'digital', 'analog']),
    F('sp', 'Switch point (mm)', 'num', 10, 10000, 10), F('range', 'Analog range (mm)', 'num', 50, 20000, 10), F('mount', 'Height over the belt (mm)', 'num', 50, 5000, 10),
    FMT, NC, FAULT],
  vision: [F('check', 'Checks', 'sel', ['good', 'present', 'type', 'filled', 'closed', 'labeled']), F('ptype', 'Expected product', 'sel', PB.PTYPES),
    F('trig', 'Trigger', 'sel', ['self', 'ext']), F('dur', 'Inspection time (s)', 'num', 0.02, 5, 0.01)],
  scale: [F('len', 'Platform length', 'num', 20, 400, 5), F('cap', 'Full scale (g)', 'num', 10, 1e6, 10), FMT, F('noise', 'Noise (% of full scale)', 'num', 0, 20, 0.1), FAULT],
  filler: [DUR('Fill time (s)'), STOP, F('tank', 'Supply tank', 'ref', 'tank'), F('vol', 'Litres per product', 'num', 0.1, 1000, 0.1)],
  doser: [DUR('Dose time (s)'), STOP], capper: [DUR('Stroke time (s)'), STOP], labeler: [DUR('Label time (s)'), STOP],
  palletizer: [DUR('Load time (s)'), STOP], wrapper: [DUR('Wrap time (s)'), STOP],
  pusher: [DUR('Stroke time (s)'), F('side', 'Mounted on', 'sel', ['R', 'L']), F('bin', 'Reject bin', 'bool')],
  tabcount: [DUR('Count time (s)'), STOP, F('tabs', 'Tablets per product', 'num', 1, 1000, 1)],
  sealer: [DUR('Seal time (s)'), STOP, F('temp', 'Jaw temperature (°C)', 'num', 60, 300, 5)],
  printer: [DUR('Print time (s)'), STOP, F('start', 'First serial number', 'num', 0, 2e9, 1)],
  metal: [F('kind', 'Type', 'sel', ['metal', 'xray'], { metal: 'Metal detector', xray: 'X-ray inspection' }), NC, FAULT],
  robot: [F('mode', 'Job', 'sel', ['move', 'palletize', 'assemble']), F('from', 'Pick from end of', 'ref', 'lane'), F('to', 'Place on', 'ref', 'lane'),
    F('at', 'Place at (px, -1 = nearest)', 'num', -1, 4000, 5), F('reach', 'Reach', 'num', 60, 400, 5), F('dur', 'Cycle time (s)', 'num', 0.5, 30, 0.1)],
  fan: [F('size', 'Size', 'num', 0.5, 3, 0.1)], light: [], panel: [],
  tank: [F('w', 'Width', 'num', 30, 400, 5), F('h', 'Height', 'num', 40, 500, 5), F('cap', 'Capacity (L)', 'num', 1, 1e7, 10), F('lvl', 'Start level (0..1)', 'num', 0, 1, 0.05), F('liq', 'Liquid', 'color'),
    F('heat', 'Heater', 'bool'), W(F('hpwr', 'Heater power 0-100 % (Int output, for a PID)', 'bool'), (el) => el.heat), W(F('tsp', 'Built-in temperature set point (°C)', 'num', 20, 95, 1), (el) => el.heat), F('hm', 'Real height (mm, 0 = auto)', 'num', 0, 1e5, 10)],
  valve: [F('ctl', 'Valve', 'sel', ['onoff', 'analog'], { onoff: 'On/off (Open, limit switches)', analog: 'Control valve 0-100 % (Set, Pos)' }), F('from', 'From', 'ref', 'tank'), F('to', 'To', 'ref', 'tank'), F('rate', 'Flow when fully open (L/s)', 'num', 0, 10000, 1), F('auto', 'Built-in logic', 'sel', ['fill', 'drain', 'line', 'on', 'off']),
    W(F('lsp', 'Built-in level set point (%)', 'num', 5, 95, 1), (el) => el.ctl === 'analog'), ANG],
  pump: [F('vfd', 'Speed drive (Speed set point, for a PID)', 'bool'), F('from', 'From', 'ref', 'tank'), F('to', 'To', 'ref', 'tank'), F('rate', 'Flow at full speed (L/s)', 'num', 0, 10000, 1), F('auto', 'Built-in logic', 'sel', ['fill', 'drain', 'line', 'on', 'off']),
    W(F('lsp', 'Built-in level set point (%)', 'num', 5, 95, 1), (el) => !!el.vfd), ANG],
  pipe: [F('len', 'Length', 'num', 5, 4000, 5), ANG, F('by', 'Flows when', 'ref', 'active'), F('liq', 'Liquid', 'color')],
  text: [F('text', 'Text', 'text'), F('size', 'Size', 'num', 8, 96, 1)],
  pic: [F('w', 'Width', 'num', 20, 3000, 5)],
  asm: [F('label', 'Name on the machine', 'text')],
  rig: [F('label', 'Name on the machine', 'text'),
    F('body', 'Under the tool', 'sel', ['tank', 'table', 'none'], { tank: 'Vessel / tank (mixer)', table: 'Work table (cut, drill)', none: 'Nothing (open frame)' }),
    F('m_on', 'Motor with tool', 'bool'),
    W(F('tool', 'Tool on the motor', 'sel', ['mixer', 'cutter', 'drill', 'fan', 'gripper', 'none'], { mixer: 'Mixer paddles', cutter: 'Cutting disc', drill: 'Drill', fan: 'Propeller / fan', gripper: 'Gripper', none: 'Bare shaft' }), (el) => el.m_on !== false),
    W(F('m_rev', 'Motor can reverse (M_Rev)', 'bool'), (el) => el.m_on !== false),
    F('x_on', 'Axis X (left / right)', 'bool'), W(F('xLen', 'X travel', 'num', 10, 600, 5), (el) => el.x_on), W(F('xTime', 'X travel time (s)', 'num', 0.1, 60, 0.1), (el) => el.x_on),
    F('y_on', 'Axis Y (front / back)', 'bool'), W(F('yLen', 'Y travel', 'num', 10, 300, 5), (el) => el.y_on), W(F('yTime', 'Y travel time (s)', 'num', 0.1, 60, 0.1), (el) => el.y_on),
    F('z_on', 'Axis Z (up / down)', 'bool'), W(F('zLen', 'Z travel', 'num', 10, 300, 5), (el) => el.z_on), W(F('zTime', 'Z travel time (s)', 'num', 0.1, 60, 0.1), (el) => el.z_on),
    W(F('apos', 'Analog positions (X_Pos ...)', 'bool'), (el) => el.x_on || el.y_on || el.z_on), W(FMT, (el) => el.apos),
    F('color', 'Color', 'color')],
  machine: [F('label', 'Name on the machine', 'text'),
    F('move', 'Motion', 'sel', ['down', 'across', 'turn', 'work'], { down: 'Tool goes down (press, stamp, fill)', across: 'Tool moves across the belt (push, clamp)', turn: 'Turning head (screw, mix, drill)', work: 'Work zone / tunnel (heat, dry, cure)' }),
    W(F('drive', 'Cylinder', 'sel', ['single', 'double'], { single: 'Single-acting (spring return, 1 output)', double: 'Double-acting (Ext and Ret outputs)' }), LINM),
    W(F('time', 'Stroke time (s)', 'num', 0.05, 20, 0.05), LINM), W(F('stroke', 'Stroke length', 'num', 4, 120, 1), LINM),
    F('effect', 'Does to the product', 'sel', ['close', 'fill', 'label', 'reject', 'none'], { close: 'Close / press (cap, lid, wrap)', fill: 'Fill', label: 'Label / mark', reject: 'Push it off the belt (reject)', none: 'Nothing (only moves)' }),
    W(F('ptime', 'Work time (s)', 'num', 0.1, 60, 0.1), (el) => !LINM(el) || el.effect === 'fill'),
    W(F('stopper', 'Stopper holds the product', 'bool'), (el) => el.effect !== 'reject'),
    W(F('side', 'Mounted on', 'sel', ['R', 'L']), (el) => el.move === 'across'),
    W(F('apos', 'Analog position sensor (Pos)', 'bool'), LINM),
    W(F('body', 'Body', 'sel', ['frame', 'portal', 'box'], { frame: 'C-frame', portal: 'Portal over the belt', box: 'Head on a column' }), (el) => el.move === 'down' || el.move === 'turn'),
    W(F('tool', 'Tool', 'sel', ['ram', 'nozzle', 'pin', 'stamp', 'gripper'], { ram: 'Ram', nozzle: 'Nozzle', pin: 'Pin', stamp: 'Stamp', gripper: 'Gripper' }), LINM),
    F('color', 'Color', 'color')],
  button: [F('label', 'Label', 'text'), F('color', 'Color', 'sel', COLORS, COLL), F('act', 'Type', 'sel', ['push', 'latch'], { push: 'Momentary (springs back)', latch: 'Latching (push on, push off)' }),
    F('nc', 'Contact NC (0 = pressed)', 'bool'), F('lamp', 'Lamp in the button', 'bool')],
  selector: [F('labels', 'Positions, separated by |', 'text'), F('key', 'Key switch', 'bool')],
  estop: [],
  lamp: [F('label', 'Label', 'text'), F('color', 'Color', 'sel', COLORS, COLL), F('blink', 'Blink', 'bool')],
  pot: [F('label', 'Label', 'text'), F('max', 'Full scale', 'num', 1, 1e6, 1), F('unit', 'Unit', 'text'), F('fmt', 'Analog value', 'sel', ['s7', 'tc', 'eng', 'real']), F('start', 'Start position (%)', 'num', 0, 100, 1)],
  display: [F('label', 'Label', 'text'), F('src', 'Shows', 'sig', 'num'), W(F('vt', 'Value type', 'sel', ['Int', 'DInt', 'Real', 'Word', 'DWord'], { Int: 'INT (16 bit)', DInt: 'DINT (32 bit)', Real: 'REAL (decimals)', Word: 'WORD (0..65535)', DWord: 'DWORD (0..4294967295)' }), (el) => !el.src), F('style', 'Look', 'sel', ['digits', 'gauge', 'bar'], { digits: 'Digital display', gauge: 'Dial gauge', bar: 'Bar graph' }),
    F('x0', 'Raw value from', 'num', -1e9, 1e9, 1), F('x1', 'Raw value to', 'num', -1e9, 1e9, 1), F('y0', 'Shows from', 'num', -1e9, 1e9, 0.1), F('y1', 'Shows to', 'num', -1e9, 1e9, 0.1),
    F('dec', 'Decimals', 'num', 0, 4, 1), F('unit', 'Unit', 'text'), F('lo', 'Low alarm below', 'text'), F('hi', 'High alarm above', 'text')],
  textdisp: [F('label', 'Label', 'text'), F('lines', 'Messages, one per line (line 1 = 0)', 'area')],
  alarm: [F('text', 'Alarm text', 'text'), F('src', 'Alarm comes from', 'sig', 'Bool')],
  tx: [F('meas', 'Measures', 'sel', ['temp', 'press', 'flow', 'level'], { temp: 'Temperature (tank)', press: 'Pressure (tank or pump)', flow: 'Flow (valve or pump)', level: 'Level (tank)' }),
    F('target', 'At', 'ref', 'tx'), F('fmt', 'Analog value', 'sel', ['s7', 'tc', 'eng', 'real']), F('range', 'Range (0 = default)', 'num', 0, 1e6, 1)],
};
/* practice wear for the AI device agent: machines, stations, valves and robots get slower or stick */
const WEAR = F('wear', 'Fault to practice', 'sel', ['none', 'slow', 'stuck'], { none: 'None', slow: 'Wears: slower each cycle (after 10)', stuck: 'Sticks after 8 cycles' });
for (const k of ['filler', 'doser', 'capper', 'labeler', 'palletizer', 'wrapper', 'pusher', 'tabcount', 'sealer', 'printer', 'robot', 'valve', 'machine']) if (PROPS[k]) PROPS[k].push(WEAR);
const LBL = { diffuse: 'Diffuse (light back from the product)', retro: 'Retro-reflective (with reflector)', through: 'Through-beam (sender + receiver)',
  inductive: 'Inductive (metal only)', capacitive: 'Capacitive (any material)', ultrasonic: 'Ultrasonic', laser: 'Laser',
  both: 'Digital + analog', digital: 'Digital (switch point)', analog: 'Analog (distance)',
  s7: 'S7: 0..27648', tc: 'Beckhoff: 0..32767', eng: 'Engineering, INT (mm or g)', real: 'Engineering, REAL (decimals)',
  none: 'No fault', zero: 'Wire break (0, analog 7FFF)', one: 'Stuck at 1 / full scale', freeze: 'Frozen value',
  good: 'No defect', present: 'Product present', type: 'Right product type', filled: 'Filled', closed: 'Closed / capped', labeled: 'Labeled',
  self: 'Own trigger (product in view)', ext: 'PLC (Trig signal)',
  move: 'Pick and place', palletize: 'Palletize onto pallet', assemble: 'Assemble a part', R: 'Right', L: 'Left', auto: 'Always on', plc: 'PLC (Feed signal)', fill: 'Fill "to" tank (25–85 %, analog: to the set point)', drain: 'Drain "from" tank (75–15 %, analog: to the set point)', line: 'Run with the line', on: 'Always open/on', off: 'Always closed/off' };
const mainQ = (el) => (el.type === 'machine' ? PB.stDef(el).cmd : el.type === 'lamp' || (el.type === 'alarm' && !el.src) ? 'On' : MAIN[el.type]);
const MAIN = { ai: 'Warn', tabcount: 'Count', sealer: 'Seal', printer: 'Print', drive: 'Run', axis: 'Enable', rig: 'M_Run', robot: 'Start', conv: 'Run', curve: 'Run', fan: 'Run', valve: 'Open', pump: 'Run', src: 'Feed', filler: 'Fill', doser: 'Dose', palletizer: 'Load', capper: 'Down', wrapper: 'Wrap', labeler: 'Lab', pusher: 'Push' };
const GROUPS = [['Conveyors', ['conv', 'curve']], ['Flow', ['src', 'sink']], ['Build your own', ['asm', 'machine', 'rig']], ['My machines', []], ['Stations', ['filler', 'doser', 'capper', 'labeler', 'palletizer', 'wrapper', 'pusher']], ['Pharma and food', ['tabcount', 'sealer', 'printer', 'metal']], ['Robots', ['robot']],
  ['Sensors', ['pe', 'prox', 'dist', 'vision', 'scale']], ['Transmitters', ['tx:temp', 'tx:press', 'tx:flow', 'tx:level']],
  ['Operator', ['button', 'selector', 'estop', 'pot', 'lamp', 'panel', 'light']], ['Displays', ['display', 'textdisp', 'alarm']],
  ['Process', ['tank', 'valve', 'pump', 'pipe', 'fan']], ['Drives and motion', ['drive', 'axis', 'ai']], ['Other', ['text', 'pic']]];
/* palette entries like tx:press add a transmitter that measures pressure */
const ptype = (t) => { const [type, meas] = String(t).split(':'); return { type, extra: meas ? { meas } : {} }; };

const byId = (id) => scene.els.find((e) => e.id === id);
const esc = ART.esc;
const snap = (v, g) => Math.round(v / (g || 10)) * (g || 10);
const clone = (o) => JSON.parse(JSON.stringify(o));

/* ---------- scene load and validation ---------- */
function normalize(sc) {
  if (!sc || !Array.isArray(sc.els)) throw new Error('Not a Plant Builder scene');
  const strMap = (m, ok) => { const r = {}; if (m && typeof m === 'object') for (const k of Object.keys(m)) if (typeof m[k] === 'string' && ok.test(m[k])) r[k] = m[k]; return r; };
  const out = { name: String(sc.name || 'Plant'), w: +sc.w || 1400, h: +sc.h || 760, els: [], cwc: sc.cwc,
    io: strMap(sc.io, /^%[IQM]([WD]\d+|\d+\.[0-7])$/), names: strMap(sc.names, /^[A-Za-z_][A-Za-z0-9_]{0,63}$/) };
  const ags = PB.AGENTS.clean(sc.agents); if (ags.length) out.agents = ags;
  const seen = new Set();
  for (const e of sc.els) {
    if (!e || !PB.CAT[e.type]) continue;
    let id = /^[A-Za-z][A-Za-z0-9]{0,15}$/.test(e.id) && !seen.has(String(e.id).toUpperCase()) ? e.id : PB.newId(out, e.type);
    seen.add(id.toUpperCase());
    const ne = Object.assign(clone(PB.CAT[e.type].def), e, { id, x: +e.x || 0, y: +e.y || 0 });
    if (ne.type === 'asm' && window.PBASM) window.PBASM.clean(ne);
    out.els.push(ne);
  }
  return out;
}
function loadScene(sc, prerun) {
  scene = normalize(sc); sel = null; AIS.chat = []; AIS.ag = scene.agents ? scene.agents[0].id : '';
  if (!sim) sim = new PB.Sim(scene); else sim.load(scene);
  sim.mode = $('selLogic').value;
  if (prerun && sim.mode === 'local') for (let i = 0; i < prerun * 30; i++) sim.step(1 / 30);
  rebuild(); fit(); if (!$('p-ai').hidden) renderAI(true);
}
function persist() { try { localStorage.setItem(KEY, JSON.stringify(scene)); } catch (e) { if (e && /quota/i.test(e.name + e.message)) alertNote('This plant is too big for the automatic backup (pictures). Use Save to keep it in a file.'); } }
let saveT = 0;
function changed() { clearTimeout(saveT); saveT = setTimeout(persist, 400); }
function pushUndo() { undo.push(JSON.stringify(scene)); if (undo.length > 80) undo.shift(); }
function doUndo() {
  if (!undo.length) return;
  scene = JSON.parse(undo.pop()); sim.scene = scene; sel = sel && byId(sel) ? sel : null; rebuild(); changed(); if (!$('p-ai').hidden) renderAI(true);
}

/* ---------- drawing ---------- */
function grow() {
  /* the plant area grows when elements are placed past its edge */
  let w = scene.w, h = scene.h;
  for (const el of scene.els) {
    const b = R.bbox(el.id); if (!b) continue;
    w = Math.max(w, Math.ceil((b.x + b.w + 40) / 100) * 100); h = Math.max(h, Math.ceil((b.y + b.h + 40) / 100) * 100);
  }
  if (w !== scene.w || h !== scene.h) { scene.w = Math.min(w, 6000); scene.h = Math.min(h, 4000); R.build(scene, sim); }
}
function rebuild() {
  if (window.PBHMI) window.PBHMI.settleIo(scene);
  sim.scene = scene; sim.build();
  R.build(scene, sim); grow(); R.setGrid(mode === 'edit'); R.update(sim);
  svg.setAttribute('class', mode === 'edit' ? 'edit' : sim.mode === 'manual' ? 'run manual' : 'run');
  setZoom(zoom); drawUI(); renderProps(); renderIO();
}
function drawUI() {
  const ui = svg.querySelector('.L-ui'); if (!ui) return;
  let h = '';
  if (showTags) for (const el of scene.els) {
    if (el.type === 'text') continue;
    const b = R.bbox(el.id); if (!b) continue;
    h += `<text x="${ART.f(b.x)}" y="${ART.f(b.y - 4)}" font-family="Arial, sans-serif" font-size="11" font-weight="700" fill="#1565c0" paint-order="stroke" stroke="#fff" stroke-width="3" pointer-events="none">${esc(el.id)}</text>`;
  }
  const el = sel && byId(sel);
  if (el) {
    const b = R.bbox(el.id);
    if (b) h += `<rect x="${ART.f(b.x - 5)}" y="${ART.f(b.y - 5)}" width="${ART.f(b.w + 10)}" height="${ART.f(b.h + 10)}" rx="6" fill="none" stroke="#1565c0" stroke-width="1.5" stroke-dasharray="5 4" pointer-events="none"/>`;
    if (el.type === 'robot') h += `<circle cx="${ART.f(el.x)}" cy="${ART.f(el.y)}" r="${ART.f(el.reach || 160)}" fill="none" stroke="#1565c0" stroke-width="1.2" stroke-dasharray="4 7" opacity=".6" pointer-events="none"/>`;
    if (mode === 'edit' && (el.type === 'conv' || el.type === 'pipe')) {
      const a = el.a * PB.D2R, x = el.x + Math.cos(a) * el.len, y = el.y + Math.sin(a) * el.len;
      h += `<circle data-h="end" cx="${ART.f(x)}" cy="${ART.f(y)}" r="8" fill="#fff" stroke="#1565c0" stroke-width="3" style="cursor:crosshair"><title>Drag to change length and angle</title></circle>`;
    }
  }
  ui.innerHTML = h;
}
function setZoom(z) {
  zoom = PB.clamp(z, 0.25, 3);
  svg.setAttribute('width', Math.round(scene.w * zoom)); svg.setAttribute('height', Math.round(scene.h * zoom));
}
function fit() { const w = $('wrap'); setZoom(Math.min((w.clientWidth - 4) / scene.w, (w.clientHeight - 4) / scene.h) || 1); }
function toWorld(ev) {
  const p = svg.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY;
  const m = svg.getScreenCTM(); return m ? p.matrixTransform(m.inverse()) : { x: 0, y: 0 };
}
function viewCenter() {
  const w = $('wrap'); return { x: (w.scrollLeft + w.clientWidth / 2) / zoom, y: (w.scrollTop + w.clientHeight / 2) / zoom };
}

/* ---------- palette ---------- */
function thumb(t) {
  if (String(t).startsWith('my:')) { const m = myMachines()[+t.slice(3)]; return m ? ART.element(Object.assign({ id: 'TMY', type: 'asm', x: 0, y: 0 }, m), null, {}) : ''; }
  if (t === 'asm' && window.PBASM) return ART.element(window.PBASM.clean(Object.assign({ id: 'TMP1', type: 'asm', x: 0, y: 0 }, window.PBASM.TPL.saw.make())), null, {});
  const { type, extra: sub } = ptype(t);
  const extra = Object.assign({ conv: { len: 70 }, curve: { r: 34, bw: 26 }, pipe: { len: 60 }, tank: { w: 44, h: 64, lvl: 0.6 }, text: { text: 'Aa', size: 30 }, robot: { reach: 70 } }[type] || {}, sub);
  const el = Object.assign(clone(PB.CAT[type].def), { id: 'T' + type + '1', type, x: 0, y: 0 }, extra);
  const st = { conv: { run: true }, curve: { run: true }, light: { G: true }, pump: { fb: true }, valve: { pos: 1 }, pipe: { on: true }, tank: { l: 0.6 }, filler: { cmd: true },
    pe: { on: true }, prox: { on: true }, dist: { on: true }, vision: { ok: true }, scale: { on: true }, machine: { cmd: true, pos: 0.6 }, rig: { run: true, fb: true, pz: 0.6, ang: 30, mZ: true }, lamp: { on: true },
    display: { v: 128 }, textdisp: { msg: 'Running' }, alarm: { act: true }, pot: { pv: 0.5 }, selector: { sel: 1 },
    tx: { v: { temp: 62, press: 35, flow: 48, level: 60 }[el.meas] || 0, unit: { temp: '°C', press: 'mbar', flow: 'm³/h', level: '%' }[el.meas] } }[type];
  return ART.element(el, null, st ? ART.dyn(el, st, null) : null);
}
function buildPalette() {
  const meas = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  meas.setAttribute('style', 'position:absolute;left:-9999px;top:0;width:200px;height:200px'); document.body.appendChild(meas);
  let h = '';
  const mine = myMachines();
  for (const [g, types0] of GROUPS) {
    const types = g === 'My machines' ? mine.map((m, i) => 'my:' + i) : types0;
    if (!types.length) continue;
    h += `<h4>${g}</h4>`;
    for (const t of types) {
      meas.innerHTML = `<g>${thumb(t)}</g>`;
      const b = meas.firstChild.getBBox(), pad = 4, s = Math.max(b.width, b.height) + pad * 2;
      const vb = `${ART.f(b.x + b.width / 2 - s / 2)} ${ART.f(b.y + b.height / 2 - s / 2)} ${ART.f(s)} ${ART.f(s)}`;
      const my = t.startsWith('my:'), pt = my ? null : ptype(t);
      const nm = my ? esc(mine[+t.slice(3)].name) : pt.type === 'tx' ? PB.TX[pt.extra.meas].name + ' transmitter' : PB.CAT[pt.type].name;
      const tip = t === 'asm' ? 'Build a machine from parts (opens the machine editor)' : my ? 'Your machine. Click to add it. Right-click to edit or remove it.' : 'Click to add. If a conveyor is selected, it is added to that conveyor.';
      h += `<button class="pi" draggable="true" data-type="${esc(t)}" title="${tip}"><svg viewBox="${vb}">${meas.firstChild.innerHTML}</svg><span>${nm}</span></button>`;
    }
  }
  meas.remove();
  $('palette').innerHTML = h;
  for (const b of $('palette').querySelectorAll('.pi')) {
    const t = b.dataset.type;
    b.onclick = () => {
      if (t === 'asm') { if (window.PBASMEDIT) window.PBASMEDIT.open(null); return; }
      if (mode !== 'edit') setMode('edit');
      if (t === 'pic') openPic(null); else if (t.startsWith('my:')) addMine(+t.slice(3)); else addEl(t);
    };
    if (t.startsWith('my:')) b.oncontextmenu = (ev) => { ev.preventDefault(); myMenu(+t.slice(3), ev); };
    b.ondragstart = (ev) => { ev.dataTransfer.setData('text/plain', t); };
  }
}
svg.addEventListener('dragover', (ev) => ev.preventDefault());
svg.addEventListener('drop', (ev) => {
  ev.preventDefault(); const t = ev.dataTransfer.getData('text/plain');
  if (t === 'asm') { if (window.PBASMEDIT) window.PBASMEDIT.open(null, toWorld(ev)); return; }
  if (t.startsWith('my:')) { if (mode !== 'edit') setMode('edit'); addMine(+t.slice(3), toWorld(ev)); return; }
  if (PB.CAT[ptype(t).type]) { if (mode !== 'edit') setMode('edit'); addEl(t, toWorld(ev)); }
});
/* "My machines": machines from parts the user keeps (browser storage of this app) */
const MYKEY = 'pb2.machines.v1';
function myMachines() {
  let L = []; try { L = JSON.parse(localStorage.getItem(MYKEY) || '[]'); } catch (e) { L = []; }
  if (!Array.isArray(L) || !window.PBASM) return [];
  return L.filter((m) => m && typeof m === 'object').slice(0, 60).map((m) => Object.assign(window.PBASM.clean({ label: m.label, body: m.body, parts: m.parts }), { name: String(m.name || m.label || 'Machine').slice(0, 40), prod: PB.PRODUCTS[m.prod] ? m.prod : '' }));
}
function saveMine(m) {
  const L = myMachines().filter((x) => x.name.toLowerCase() !== String(m.name).toLowerCase());
  L.unshift(m);
  try { localStorage.setItem(MYKEY, JSON.stringify(L.slice(0, 60))); } catch (e) { alertNote('Could not keep it: ' + e.message); return false; }
  buildPalette(); return true;
}
/* a small text question (window.prompt does not exist in the Windows app) */
function askText(title, v) {
  return new Promise((res) => {
    const d = $('dlgAsk'), inp = $('askV'); let out = null;
    $('askT').textContent = title; inp.value = v || '';
    $('askOk').onclick = () => { out = inp.value.trim(); d.close(); };
    $('askNo').onclick = () => d.close();
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('askOk').click(); } };
    d.onclose = () => res(out);
    d.showModal(); inp.focus(); inp.select();
  });
}
/* a question with one list per choice: rows {key, label, options}; gives {key: value} or null */
function askPick(title, text, rows, ok) {
  return new Promise((res) => {
    const d = $('dlgPick'); let out = null;
    $('pickT').textContent = title; $('pickOk').textContent = ok || 'OK';
    $('pickB').innerHTML = (rows || []).map((r) => `<div class="row"><span>${esc(r.label)}</span><select data-pick="${esc(r.key)}">${r.options.map((o) => `<option value="${esc(o)}">${esc(o)}</option>`).join('')}</select></div>`).join('') + (text ? `<p>${esc(text)}</p>` : '');
    $('pickOk').onclick = () => { out = {}; for (const s of $('pickB').querySelectorAll('[data-pick]')) out[s.dataset.pick] = s.value; d.close(); };
    $('pickNo').onclick = () => d.close();
    d.onclose = () => res(out);
    d.showModal();
  });
}
/* a message that does not stop the plant (window.alert freezes the simulation until it is closed) */
function tell(text, title) {
  const t = String(text), d = $('dlgTell'), i = t.indexOf(': '), head = i > 0 && i < 20;
  $('tellT').textContent = title || (head ? t.slice(0, i) : 'Plant Builder 2D');
  $('tellB').innerHTML = `<p style="white-space:pre-wrap;overflow-wrap:anywhere;margin:0">${esc(head ? t.slice(i + 2) : t)}</p>`;
  $('tellOk').onclick = () => d.close();
  if (!d.open) d.showModal();
}
/* a small drop-down menu under a button: items {label, title, fn} or {head} (a grey heading) */
function popMenu(anchor, items) {
  let box = $('popMenu');
  if (!box) { box = document.createElement('div'); box.id = 'popMenu'; box.className = 'ctxm'; document.body.appendChild(box); }
  if (!box.hidden && box.dataset.for === anchor.id) { box.hidden = true; return; }
  box.dataset.for = anchor.id || '';
  box.innerHTML = items.map((it, k) => it.head ? `<div class="small mut" style="padding:6px 12px 2px">${esc(it.head)}</div>` : `<button data-k="${k}" title="${esc(it.title || '')}">${esc(it.label)}</button>`).join('');
  const r = anchor.getBoundingClientRect();
  box.hidden = false;
  box.style.left = Math.max(4, Math.min(r.left, window.innerWidth - box.offsetWidth - 8)) + 'px';
  box.style.top = Math.max(4, Math.min(r.bottom + 2, window.innerHeight - box.offsetHeight - 8)) + 'px';
  const close = () => { box.hidden = true; };
  /* one listener for the life of the page: a click anywhere else closes the menu */
  if (!popMenu.on) { popMenu.on = true; document.addEventListener('pointerdown', (e) => { const b = $('popMenu'); if (!b.hidden && !b.contains(e.target) && !(b.dataset.for && e.target.id === b.dataset.for)) b.hidden = true; }, true); }
  box.onclick = (e) => { const b = e.target.closest('[data-k]'); if (!b) return; close(); const it = items[+b.dataset.k]; if (it && it.fn) it.fn(); };
}
function myMenu(i, ev) {
  const m = myMachines()[i]; if (!m) return;
  let box = $('myMenu');
  if (!box) { box = document.createElement('div'); box.id = 'myMenu'; box.className = 'ctxm'; document.body.appendChild(box); }
  box.innerHTML = `<div class="small mut" style="padding:4px 10px">${esc(m.name)}</div><button data-a="add">Add to plant</button><button data-a="edit">Edit…</button><button data-a="ren">Rename…</button><button data-a="del" style="color:#c62828">Remove from My machines</button>`;
  box.style.left = Math.min(ev.clientX, window.innerWidth - 230) + 'px'; box.style.top = Math.min(ev.clientY, window.innerHeight - 170) + 'px'; box.hidden = false;
  const close = () => { box.hidden = true; document.removeEventListener('pointerdown', away, true); };
  const away = (e) => { if (!box.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
  box.onclick = async (e) => {
    const a = e.target.closest('[data-a]'); if (!a) return; close();
    const L = myMachines(), k = a.dataset.a;
    if (k === 'add') addMine(i);
    else if (k === 'edit' && window.PBASMEDIT) window.PBASMEDIT.open(null, null, m);
    else if (k === 'ren') {
      const n = ((await askText('New name for this machine', m.name)) || '').slice(0, 40);
      if (n && n !== m.name) { const M = myMachines(); if (M[i]) { M[i].name = n; try { localStorage.setItem(MYKEY, JSON.stringify(M)); } catch (er) { /* ok */ } buildPalette(); } }
    } else if (k === 'del' && window.confirm(`Remove "${m.name}" from My machines? Machines already in your plants stay.`)) {
      L.splice(i, 1); try { localStorage.setItem(MYKEY, JSON.stringify(L)); } catch (er) { /* ok */ } buildPalette();
    }
  };
}
function addMine(i, at) { const m = myMachines()[i]; if (m) addAsm({ label: m.label, body: m.body, parts: m.parts }, at); }
/* a machine from parts into the plant: on the selected conveyor, or where it was dropped */
function addAsm(data, at) {
  if (mode !== 'edit') setMode('edit');
  pushUndo();
  const L = sel && sim.laneById[sel];
  let x, y;
  if (at) { x = snap(at.x); y = snap(at.y); const s = laneSnap('asm', at); if (s) { x = s.x; y = s.y; } }
  else {
    /* a straight conveyor: the machine is drawn from the side, so a curve does not suit it */
    const c = L ? L.p.at(L.p.len / 2) : viewCenter();
    let f = L ? freeSpot(c, L) : null;
    if (!f && !L) for (const S of sim.lanes) { if (S.el.type !== 'conv' || S.el.a % 180) continue; const q = freeSpot(c, S); if (q && (!f || q.d < f.d)) f = q; }
    if (!f && !L) f = freeSpot(c);
    x = f ? f.x : snap(c.x); y = f ? f.y : snap(c.y);
  }
  const el = PB.make(scene, 'asm', x, y, JSON.parse(JSON.stringify({ label: data.label, body: data.body, parts: data.parts })));
  window.PBASM.clean(el);
  el.x = Math.round(x * 10) / 10; el.y = Math.round(y * 10) / 10;
  scene.els.push(el); sel = el.id; rebuild(); changed();
  return el;
}
function laneSnap(type, p) {
  const k = PB.CAT[type].kind; let best = null, bd = 40;
  for (const L of sim.lanes) {
    let q;
    if (k === 'start') q = Object.assign({ d: PB.dist(p, L.p.start) }, L.p.start);
    else if (k === 'end') q = Object.assign({ d: PB.dist(p, L.p.end) }, L.p.end);
    else q = L.p.proj(p);
    if (q.d < bd) { bd = q.d; best = q; }
  }
  return best;
}
/* the nearest conveyor to a point (or the given one), and a place on it with nothing else within 30 units */
function freeSpot(c, only) {
  let best = null;
  for (const L of only ? [only] : sim.lanes) {
    const used = []; for (const k in sim.att) if (sim.att[k].lane === L) used.push(sim.att[k].s);
    if (L.sink) used.push(L.p.len);
    for (let s = 30; s <= L.p.len - 30; s += 10) {
      const room = used.reduce((m, u) => Math.min(m, Math.abs(u - s)), 1e9);
      if (room < 45) continue;
      const p = L.p.at(s), d = Math.hypot(p.x - c.x, p.y - c.y) - 2 * Math.min(room, 120);
      if (!best || d < best.d) best = { d, x: p.x, y: p.y };
    }
  }
  return best;
}
/* a robot added from the palette: beside the end of a conveyor (it picks there), with another conveyor in reach to place on.
   Open conveyor ends (products stop there) come first, then the spot nearest to the view centre. */
function robotSpot(c, extra, only) {
  const base = JSON.parse(JSON.stringify(scene)), rb = PB.make(base, 'robot', 0, 0, Object.assign({}, extra));
  const others = base.els.filter((o) => PB.CAT[o.type] && PB.CAT[o.type].kind !== 'lane');
  let best = null;
  for (const L of only ? [only] : sim.lanes) {
    const E = L.p.at(L.p.len), h = (E.h * Math.PI) / 180;
    for (const side of [1, -1]) for (const off of [70, 100]) for (const back of [0, 40]) {
      const x = snap(E.x - Math.cos(h) * back + Math.cos(h + (side * Math.PI) / 2) * off), y = snap(E.y - Math.sin(h) * back + Math.sin(h + (side * Math.PI) / 2) * off);
      if (x < 40 || y < 40 || x > (scene.w || 1400) - 40 || y > (scene.h || 760) - 40) continue;
      if (others.some((o) => Math.hypot(o.x - x, o.y - y) < 55)) continue;
      if (sim.lanes.some((M) => M.p.proj({ x, y }).d < 40)) continue;
      rb.x = x; rb.y = y;
      let ok = false;
      try { const t = new PB.Sim(Object.assign({}, base, { els: base.els.concat([rb]) }), 1), a = t.att[rb.id]; ok = !!(a && a.lane && (rb.mode === 'assemble' || (a.from && a.from.id === L.id)) && PB.robotPose(rb, a, 0, false).reachOk); } catch (e) { ok = false; }
      if (!ok) continue;
      const score = Math.hypot(x - c.x, y - c.y) - (L.next || L.sink ? 0 : 2000);
      if (!best || score < best.score) best = { score, x, y };
    }
  }
  return best;
}
function addEl(t, at) {
  pushUndo();
  const { type, extra } = ptype(t);
  const k = PB.CAT[type].kind, L = sel && sim.laneById[sel];
  let x, y;
  if (!at && L && k === 'lane') { x = L.p.end.x; y = L.p.end.y; extra.a = Math.round(((L.p.a1 % 360) + 360) % 360); }
  else if (!at && L && k !== 'free') {
    const s = k === 'start' ? 0 : k === 'end' ? L.p.len : L.p.len / 2; const p = L.p.at(s); x = p.x; y = p.y;
    if (k === 'on') { const f = freeSpot(p, L); if (f) { x = f.x; y = f.y; } }
  }
  else {
    const c = at || viewCenter(); x = snap(c.x); y = snap(c.y);
    if (!at && type === 'robot') { const r = robotSpot(c, extra, L) || (L ? robotSpot(c, extra) : null); if (r) { x = r.x; y = r.y; } }
    if (k !== 'free' && k !== 'lane') {
      const s = laneSnap(type, { x: c.x, y: c.y });
      if (s) { x = s.x; y = s.y; }
      else if (!at && k === 'on') { const f = freeSpot(c); if (f) { x = f.x; y = f.y; } }
    }
  }
  const el = PB.make(scene, type, x, y, extra);
  if (el.x !== x) el.x = Math.round(x * 10) / 10;
  if (el.y !== y) el.y = Math.round(y * 10) / 10;
  scene.els.push(el); sel = el.id; rebuild(); changed();
}

/* ---------- pointer ---------- */
svg.addEventListener('pointerdown', (ev) => {
  const p = toWorld(ev), h = ev.target.closest('[data-h]'), btn = ev.target.closest('[data-btn]'), g = ev.target.closest('[data-id]');
  if (mode === 'run' && btn && g) { const id = g.getAttribute('data-id'); sim.press(id, btn.dataset.btn, true); pressed = { id, b: btn.dataset.btn }; try { svg.setPointerCapture(ev.pointerId); } catch (e) { /* ok */ } ev.preventDefault(); return; }
  if (mode === 'edit' && h && sel) { drag = { kind: 'end', id: sel, undo: false, keep: attached(sel) }; svg.setPointerCapture(ev.pointerId); return; }
  if (g) {
    const id = g.getAttribute('data-id'), el = byId(id);
    sel = id;
    if (mode === 'edit') {
      const att = [];
      if (sim.laneById[id]) for (const k in sim.att) if (sim.att[k].lane && sim.att[k].lane.id === id) { const e = byId(k); if (e) att.push({ e, x: e.x, y: e.y }); }
      drag = { kind: 'move', id, sx: p.x, sy: p.y, ox: el.x, oy: el.y, att, undo: false };
      svg.setPointerCapture(ev.pointerId);
    } else if (sim.mode === 'manual' && mainQ(el)) {
      const tag = el.id + '_' + mainQ(el);
      if (tag in sim.Q) sim.setQ(tag, !sim.Q[tag]);
      if (el.type === 'machine' && el.drive === 'double' && (el.id + '_Ret') in sim.Q) sim.setQ(el.id + '_Ret', !sim.Q[tag]);
    }
    drawUI(); renderProps(); return;
  }
  sel = null; drawUI(); renderProps();
});
svg.addEventListener('pointermove', (ev) => {
  if (!drag) return;
  const p = toWorld(ev), el = byId(drag.id); if (!el) return;
  if (!drag.undo) { pushUndo(); drag.undo = true; }
  if (drag.kind === 'end') {
    const dx = p.x - el.x, dy = p.y - el.y;
    let a = Math.atan2(dy, dx) / PB.D2R; if (!ev.altKey) a = Math.round(a / 15) * 15;
    el.a = Math.round(a * 10) / 10; el.len = Math.max(el.type === 'pipe' ? 5 : 20, ev.altKey ? Math.round(Math.hypot(dx, dy)) : snap(Math.hypot(dx, dy)));
    if (drag.keep) reattach(el, drag.keep);
  } else {
    let nx = drag.ox + p.x - drag.sx, ny = drag.oy + p.y - drag.sy;
    if (!ev.altKey) { nx = snap(nx); ny = snap(ny); }
    const k = PB.CAT[el.type].kind;
    if (k === 'on' || k === 'start' || k === 'end') {
      const s = laneSnap(el.type, { x: drag.ox + p.x - drag.sx, y: drag.oy + p.y - drag.sy });
      if (s) { nx = Math.round(s.x * 10) / 10; ny = Math.round(s.y * 10) / 10; }
    } else if (k === 'lane') {
      for (const L of sim.lanes) { if (L.id === el.id) continue; if (Math.hypot(L.p.end.x - nx, L.p.end.y - ny) < 16) { nx = Math.round(L.p.end.x * 10) / 10; ny = Math.round(L.p.end.y * 10) / 10; } }
      for (const o of drag.att) { o.e.x = Math.round((o.x + nx - drag.ox) * 10) / 10; o.e.y = Math.round((o.y + ny - drag.oy) * 10) / 10; }
    }
    el.x = nx; el.y = ny;
  }
  sim.build(); R.build(scene, sim); R.setGrid(true); R.update(sim); drawUI();
});
const endDrag = () => {
  if (pressed) { if (pressed.b !== 'EStop') sim.press(pressed.id, pressed.b, false); pressed = null; }
  if (drag) { const moved = drag.undo; drag = null; if (moved) { rebuild(); changed(); } }
};
svg.addEventListener('pointerup', endDrag); svg.addEventListener('pointercancel', endDrag);
window.addEventListener('pointerup', endDrag); window.addEventListener('blur', endDrag);

document.addEventListener('keydown', (ev) => {
  if (ev.target.closest('input, select, textarea, dialog')) return;
  if (ev.key === ' ' && !ev.target.closest('button') && mode !== 'edit') { ev.preventDefault(); setMode(playing ? 'pause' : 'run'); return; }
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); doUndo(); return; }
  if (ev.key === 'Escape') { sel = null; drawUI(); renderProps(); return; }
  const el = sel && byId(sel); if (!el || mode !== 'edit') return;
  if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); delSel(); }
  else if (ev.key.toLowerCase() === 'r') rotate(ev.shiftKey ? -90 : 90);
  else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'd') { ev.preventDefault(); dup(); }
  else if (ev.key.startsWith('Arrow')) {
    ev.preventDefault(); pushUndo(); const d = ev.shiftKey ? 1 : 10;
    if (ev.key === 'ArrowLeft') el.x -= d; if (ev.key === 'ArrowRight') el.x += d; if (ev.key === 'ArrowUp') el.y -= d; if (ev.key === 'ArrowDown') el.y += d;
    rebuild(); changed();
  }
});
/* elements sitting on a conveyor keep their place along it when the conveyor turns or changes length */
function attached(id) {
  if (!sim.laneById[id]) return null;
  const out = [];
  for (const k in sim.att) if (sim.att[k].lane && sim.att[k].lane.id === id) { const e = byId(k); if (e) out.push({ e, s: sim.att[k].s, end: PB.CAT[e.type].kind === 'end' }); }
  return out;
}
function reattach(el, keep) {
  const p = PB.lanePath(el);
  for (const o of keep) { const q = o.end ? p.end : p.at(Math.min(o.s, p.len)); o.e.x = Math.round(q.x * 10) / 10; o.e.y = Math.round(q.y * 10) / 10; }
}
function rotate(d) {
  const el = byId(sel); if (!el || !(PB.CAT[el.type].kind === 'lane' || PB.CAT[el.type].rot)) return;
  pushUndo(); const keep = attached(el.id);
  el.a = Math.round((((el.a || 0) + d) % 360 + 360) % 360 * 10) / 10;
  if (keep) reattach(el, keep);
  rebuild(); changed();
}
function delSel() {
  const el = byId(sel); if (!el) return;
  pushUndo(); scene.els = scene.els.filter((e) => e !== el); sel = null; rebuild(); changed();
}
function dup() {
  const el = byId(sel); if (!el) return;
  pushUndo(); const c = Object.assign(clone(el), { id: PB.newId(scene, el.type), x: el.x + 30, y: el.y + 30 });
  scene.els.push(c); sel = c.id; rebuild(); changed();
}
function renameRefs(a, b) {
  if (a === b) return;
  const move = (m) => { if (!m) return; const ks = Object.keys(m).filter((k) => k.indexOf(a + '_') === 0), v = ks.map((k) => m[k]); for (const k of ks) delete m[k]; ks.forEach((k, i) => { m[b + k.slice(a.length)] = v[i]; }); };
  move(scene.io); move(scene.names); move(sim.force);
  for (const e of scene.els) {
    for (const k of ['tank', 'from', 'to', 'by', 'target']) if (e[k] === a) e[k] = b;
    if (typeof e.src === 'string' && e.src.indexOf(a + '_') === 0) e.src = b + e.src.slice(a.length);
  }
}

/* ---------- side panel ---------- */
const val = (s) => { const v = s.d === 'Q' ? sim.Q[s.tag] : sim.I[s.tag]; return s.t === 'Bool' ? (v ? '1' : '0') : String(v); };
function sigRows(list, adr) {
  return list.map((s) => `<tr title="${esc(s.desc)}"><td class="tag"><input class="pname" data-tag="${esc(s.tag)}" value="${esc(s.plc)}" title="Name in the PLC (${esc(s.tag)}). Change it to match your program; empty = ${esc(s.tag)}"><span class="mean">${esc(s.desc)}</span></td>` +
    `<td class="ty"><span class="dir ${s.d}" title="${s.d === 'I' ? 'PLC input (sensor)' : 'PLC output (actuator)'}">${s.d}</span><span class="t">${s.t}</span></td>` +
    `<td><span class="val" data-tag="${esc(s.tag)}" data-d="${s.d}"></span></td>` +
    (adr ? `<td><input class="adr${scene.io && scene.io[s.tag] && !adr[s.tag] ? ' bad' : ''}" data-tag="${esc(s.tag)}" value="${esc(adr[s.tag] || (scene.io && scene.io[s.tag]) || '')}" placeholder="—" title="${adr[s.tag] ? 'PLC address' : scene.io && scene.io[s.tag] ? 'This address does not fit the signal type: it is not used' : 'No address: not connected to the PLC I/O. Type the address your program uses.'}"></td>` : '') +
    `</tr>`).join('');
}
function field(f, el) {
  const v = el[f.k];
  let inp;
  if (f.type === 'num') inp = `<input type="number" data-k="${f.k}" min="${f.a}" max="${f.b}" step="${f.c}" value="${v == null ? '' : v}">`;
  else if (f.type === 'bool') inp = `<input type="checkbox" data-k="${f.k}" ${v !== false && v ? 'checked' : ''}>`;
  else if (f.type === 'sel') inp = `<select data-k="${f.k}">${f.a.map((o) => `<option value="${o}" ${String(o) === String(v) ? 'selected' : ''}>${esc((f.b && f.b[o]) || LBL[o] || (PB.PRODUCTS[o] ? PB.PRODUCTS[o].name : o))}</option>`).join('')}</select>`;
  else if (f.type === 'ref') {
    const opts = scene.els.filter((e) => e !== el && (f.a === 'tank' ? e.type === 'tank' : f.a === 'drive' ? e.type === 'drive' : f.a === 'watch' ? PB.AI && PB.AI.canWatch(e) : f.a === 'lane' ? PB.CAT[e.type].kind === 'lane'
      : f.a === 'tx' ? (PB.TX[el.meas] || PB.TX.temp).on.indexOf(e.type) >= 0 : (e.type === 'valve' || e.type === 'pump' || PB.stDef(e) || PB.CAT[e.type].kind === 'lane')));
    inp = `<select data-k="${f.k}"><option value="">${f.a === 'tank' ? 'outside / none' : f.a === 'lane' || f.a === 'tx' ? 'nearest' : f.a === 'watch' ? 'nothing yet' : 'never'}</option>${opts.map((o) => `<option value="${esc(o.id)}" ${o.id === v ? 'selected' : ''}>${esc(o.id)}${f.a === 'watch' ? ' – ' + esc(o.label || PB.CAT[o.type].name) : ''}</option>`).join('')}</select>`;
  }
  else if (f.type === 'sig') {
    const own = el.type === 'alarm' ? 'Its own PLC output (On)' : 'Its own PLC value (Val)';
    const opts = sim.sig.filter((x) => (f.a === 'num' ? x.t !== 'Bool' : x.t === f.a) && x.el !== el);
    inp = `<select data-k="${f.k}"><option value="">${own}</option>${opts.map((x) => `<option value="${esc(x.tag)}" ${x.tag === v ? 'selected' : ''}>${esc(x.plc)} (${x.d})</option>`).join('')}</select>`;
  }
  else if (f.type === 'area') return `<label class="row" style="align-items:start"><span>${esc(f.label)}</span><textarea data-k="${f.k}" rows="4" style="width:100%;font:inherit">${esc(v || '')}</textarea></label>`;
  else if (f.type === 'color') inp = `<input type="color" data-k="${f.k}" value="${esc(v || '#4fc3f7')}">`;
  else inp = `<input type="text" data-k="${f.k}" value="${esc(v || '')}">`;
  return `<label class="row"><span>${esc(f.label)}</span>${inp}</label>`;
}
function renderProps() {
  const P = $('p-props'), el = sel && byId(sel);
  if (!el) {
    const lanes = sim.lanes.length, st = sim.stations.length;
    P.innerHTML = `<h3>${esc(scene.name)}</h3><div class="small mut">${scene.els.length} elements, ${lanes} conveyors, ${st} stations, ${sim.sig.length} signals</div>` +
      `<label class="row"><span>Name</span><input type="text" id="scName" value="${esc(scene.name)}"></label>` +
      `<label class="row"><span>Width</span><input type="number" id="scW" min="400" max="6000" step="20" value="${scene.w}"></label>` +
      `<label class="row"><span>Height</span><input type="number" id="scH" min="300" max="4000" step="20" value="${scene.h}"></label>` +
      `<div class="note blue">Click an element to see its properties and PLC signals. In <b>Edit</b>, drag to move, drag the round handle of a conveyor to set length and angle (15° steps, hold Alt for free), <b>R</b> rotates, <b>Delete</b> removes, <b>Ctrl+Z</b> undoes. Select a conveyor, then click a palette item to add it to that conveyor.</div>`;
    $('scName').onchange = (e) => { pushUndo(); scene.name = e.target.value.trim() || 'Plant'; changed(); renderProps(); };
    $('scW').onchange = (e) => { pushUndo(); scene.w = PB.clamp(+e.target.value || 1400, 400, 6000); rebuild(); changed(); };
    $('scH').onchange = (e) => { pushUndo(); scene.h = PB.clamp(+e.target.value || 760, 300, 4000); rebuild(); changed(); };
    return;
  }
  const cat = PB.CAT[el.type], a = sim.att[el.id], k = cat.kind;
  let info = '';
  if (k === 'on' || k === 'start' || k === 'end') info = a ? (a.tank ? `On top of ${esc(a.tank.id)}: measures the level` : `On ${esc(a.lane.id)} at ${Math.round(a.s)} px`)
    : el.type === 'asm' ? 'Stands free (not on a conveyor). Its tools still work on products that come under them.'
    : `<span style="color:#c62828">Not on a conveyor${el.type === 'dist' ? ' or a tank' : ''}. Drag it onto one.</span>`;
  if (el.type === 'asm') info = info.replace(/\.?$/, '.') + ` ${(el.parts || []).length} parts.`;
  if (k === 'lane') { const L = sim.laneById[el.id]; info = `Length ${Math.round(L.p.len)} px. ` + (L.next ? `Feeds ${esc(L.next.lane.id)}.` : L.sink ? `Ends in ${esc(L.sink.id)}.` : 'Open end: products stop there.'); }
  if (el.type === 'robot') {
    if (!a) info = '<span style="color:#c62828">No conveyor within reach. Move it next to the conveyors.</span>';
    else {
      const ok = PB.robotPose(el, a, 0, false).reachOk;
      info = (el.mode === 'assemble' ? 'Parts from its magazine' : `Picks at the end of ${esc(a.from ? a.from.id : '?')}`) + `, places on ${esc(a.lane.id)} at ${Math.round(a.s)} px.` +
        (ok ? '' : ' <span style="color:#c62828">A point is out of reach.</span>');
    }
  }
  let h = `<h3>${esc(cat.name)} <span class="mut" style="font-weight:400">${esc(el.id)}</span></h3><div class="small mut">${info}</div>`;
  h += `<label class="row"><span>Tag prefix</span><input type="text" id="fId" value="${esc(el.id)}" maxlength="16"></label>`;
  h += `<div class="row"><span>X / Y</span><span><input type="number" data-k="x" step="1" value="${el.x}"> <input type="number" data-k="y" step="1" value="${el.y}"></span></div>`;
  for (const f of PROPS[el.type] || []) if (!f.when || f.when(el)) h += field(f, el);
  h += aiBlock(el);
  h += '<div class="btns">';
  if (k === 'lane' || cat.rot) h += '<button data-act="rl" title="Rotate −90° (Shift+R)">⟲ 90°</button><button data-act="rr" title="Rotate +90° (R)">⟳ 90°</button><button data-act="r-15">−15°</button><button data-act="r15">+15°</button>';
  if (el.type === 'curve') h += '<button data-act="flip">Flip turn</button>';
  if (el.type === 'pic') h += '<button data-act="pic" class="pri">Edit picture…</button>';
  if (el.type === 'asm') h += '<button data-act="asm" class="pri">Edit machine…</button>';
  if (el.type === 'button') h += '<span class="small mut" style="width:100%">Quick setup:</span><button data-act="bp:START">Start (green, NO)</button><button data-act="bp:STOP">Stop (red, NC)</button><button data-act="bp:RESET">Reset (blue, NO)</button><button data-act="bp:ACK">Acknowledge (white, NO)</button><button data-act="bp:MODE">Latching (yellow, NO)</button>';
  if (k === 'lane') h += '<button data-act="addc">+ Conveyor</button><button data-act="addr">+ Curve right</button><button data-act="addl">+ Curve left</button>';
  h += '<button data-act="dup">Duplicate</button><button data-act="del" style="color:#c62828">Delete</button></div>';
  h += propSigs(el);
  P.innerHTML = h;
  $('fId').onchange = (e) => {
    const v = e.target.value.trim();
    if (v === el.id) return;
    if (!/^[A-Za-z][A-Za-z0-9]{0,15}$/.test(v) || scene.els.some((o) => o !== el && o.id.toUpperCase() === v.toUpperCase())) { e.target.value = el.id; alertNote('Tag prefix must start with a letter, use letters and digits only, and be unique.'); return; }
    pushUndo(); renameRefs(el.id, v); el.id = v; sel = v; rebuild(); changed();
  };
  for (const inp of P.querySelectorAll('[data-k]')) inp.onchange = () => {
    const kk = inp.dataset.k; pushUndo();
    const keep = kk !== 'x' && kk !== 'y' ? attached(el.id) : null;
    if (inp.type === 'checkbox') el[kk] = inp.checked;
    else if (inp.type === 'number') {
      const n = parseFloat(inp.value), lo = inp.min === '' ? -Infinity : +inp.min, hi = inp.max === '' ? Infinity : +inp.max;
      if (isFinite(n)) { el[kk] = Math.min(hi, Math.max(lo, n)); if (el[kk] !== n) inp.value = el[kk]; }
    }
    else if (kk === 'deg') el[kk] = +inp.value;
    else el[kk] = inp.value;
    if (keep) reattach(el, keep);
    rebuild(); changed();
  };
  for (const b of P.querySelectorAll('[data-act]')) b.onclick = () => {
    const act = b.dataset.act;
    if (act === 'rl') rotate(-90); else if (act === 'rr') rotate(90); else if (act === 'r-15') rotate(-15); else if (act === 'r15') rotate(15);
    else if (act === 'flip') { pushUndo(); const keep = attached(el.id); el.turn = el.turn === 'L' ? 'R' : 'L'; if (keep) reattach(el, keep); rebuild(); changed(); }
    else if (act === 'addc') addEl('conv');
    else if (act === 'addr' || act === 'addl') { addEl('curve'); const c = byId(sel); c.turn = act === 'addr' ? 'R' : 'L'; rebuild(); changed(); }
    else if (act === 'dup') dup(); else if (act === 'del') delSel();
    else if (act === 'pic') openPic(el);
    else if (act === 'asm') { if (window.PBASMEDIT) window.PBASMEDIT.open(el); }
    else if (act === 'aiadd') addAgent(el);
    else if (act.startsWith('aisel:')) { sel = act.slice(6); drawUI(); renderProps(); }
    else if (act.startsWith('aimnt:')) { const ag = byId(act.slice(6)); if (ag && ag.target && PB.AI) { PB.AI.maintain(sim, ag.target); alertNote(`Maintenance done: ${ag.target} is like new and ${ag.id} learns it again.`); renderProps(); } }
    else if (act.startsWith('bp:')) {
      /* the usual push buttons in one click: label, color, contact, function */
      const P = { START: ['START', 'green', false, 'push', false], STOP: ['STOP', 'red', true, 'push', false], RESET: ['RESET', 'blue', false, 'push', false], ACK: ['ACK', 'white', false, 'push', false], MODE: ['MODE', 'yellow', false, 'latch', true] }[act.slice(3)];
      if (P) { pushUndo(); Object.assign(el, { label: P[0], color: P[1], nc: P[2], act: P[3], lamp: P[4] }); rebuild(); changed(); renderProps(); }
    }
  };
  wirePropSigs(el, P);
  liveVals();
}
/* the element's signals: tick the ones that are wired to the PLC, click a value to test it */
/* the AI agent of a device in its Properties: one click makes it (signals with free addresses, an HMI faceplate),
   and it shows what the agent says now */
function aiBlock(el) {
  const AI = PB.AI; if (!AI) return '';
  if (el.type === 'ai') {
    if (!el.target) return '<div class="note blue">Pick the device it watches in <i>Watches</i>, or select a device and press <b>+ AI agent</b> there.</div>';
    return `<div class="aibox" data-ai="${esc(el.id)}"><b>Says now:</b> <span class="aisay"></span><div class="btns"><button data-act="aisel:${esc(el.target)}">Show ${esc(el.target)}</button>` +
      `<button data-act="aimnt:${esc(el.id)}" title="The device was serviced: its practice wear starts again from new and the agent learns its normal behaviour again (like a rising edge on ${esc(el.id)}_Relearn)">Maintenance done</button></div></div>`;
  }
  if (!AI.canWatch(el)) return '';
  const ags = scene.els.filter((x) => x.type === 'ai' && x.target === el.id);
  if (!ags.length) return `<div class="btns"><button data-act="aiadd" class="pri" title="Adds an AI agent next to it that watches it: Health, Warn, Alarm, RUL, Msg to the PLC and Relearn from the PLC, free addresses when your plant uses addresses, and a faceplate on the HMI">+ AI agent</button></div>`;
  return ags.map((ag) => `<div class="aibox" data-ai="${esc(ag.id)}"><b>${esc(ag.id)} says:</b> <span class="aisay"></span><div class="btns"><button data-act="aisel:${esc(ag.id)}">Show ${esc(ag.id)}</button>` +
    `<button data-act="aimnt:${esc(ag.id)}" title="The device was serviced: its practice wear starts again from new and the agent learns it again">Maintenance done</button></div></div>`).join('');
}
/* a spot for a new agent next to its device, not on other elements or conveyors */
function agentSpot(el) {
  const b = R.bbox(el.id) || { x: el.x - 30, y: el.y - 30, w: 60, h: 60 }, aw = 76, ah = 62;
  const boxes = scene.els.filter((o) => o !== el).map((o) => R.bbox(o.id)).filter(Boolean);
  const free = (x, y) => x - aw / 2 > 10 && y - ah / 2 > 10 && !boxes.some((q) => x - aw / 2 < q.x + q.w + 8 && q.x - 8 < x + aw / 2 && y - ah / 2 < q.y + q.h + 8 && q.y - 8 < y + ah / 2)
    && !sim.lanes.some((L) => L.p.proj({ x, y }).d < 45);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  for (const r of [0, 40, 80, 140, 220]) for (const [x, y] of [[b.x + b.w + aw / 2 + 12 + r, cy], [cx, b.y + b.h + ah / 2 + 12 + r], [cx, b.y - ah / 2 - 16 - r], [b.x - aw / 2 - 12 - r, cy],
    [b.x + b.w + aw / 2 + 12 + r, b.y + b.h + ah / 2 + 12], [b.x - aw / 2 - 12 - r, b.y + b.h + ah / 2 + 12]]) { const p = { x: snap(x), y: snap(y) }; if (free(p.x, p.y)) return p; }
  return { x: snap(b.x + b.w + aw / 2 + 12), y: snap(cy) };
}
function addAgent(dev) {
  pushUndo();
  const p = agentSpot(dev), ag = PB.make(scene, 'ai', p.x, p.y, { target: dev.id, label: 'AI agent' });
  scene.els.push(ag);
  /* the plant uses PLC addresses: the agent's signals get free ones (OPC UA and ADS find them by name) */
  let n = 0;
  if (window.PBHMI && Object.keys(window.PBHMI.ioAddresses(scene)).length) n = window.PBHMI.assignFree(scene, +scene.ioFrom || 0, new Set([ag.id]));
  sel = ag.id; rebuild(); changed();
  alertNote(`${ag.id} watches ${dev.id}: ${ag.id}_Health, _Warn, _Alarm, _RUL, _Msg to the PLC, ${ag.id}_Relearn from it${n ? `, ${n} free addresses` : ''}. It learns for ${ag.learn || 60} s of running, then reports.`);
}
function propSigs(el) {
  const all = PB.sigsAll(el); if (!all.length) return '';
  const nm = scene.names || {}, adr = window.PBHMI ? window.PBHMI.ioAddresses(scene) : {}, used = all.filter((x) => !x.off).length;
  let h = `<div class="sighead"><b>PLC signals</b> <span class="small mut">${used} of ${all.length} used</span></div>` +
    `<div class="small mut" title="An unticked signal leaves the PLC, the tag lists and the HMI. A forced Q wins over the PLC.">Untick what this machine does not need. Click a value to force it, again to release.</div><table class="psig">`;
  for (const x of all) {
    const tag = el.id + '_' + x.n, plc = nm[tag] || tag;
    h += `<tr class="${x.off ? 'off' : ''}" title="${esc(x.desc)}"><td><input type="checkbox" data-use="${esc(x.n)}" ${x.off ? '' : 'checked'} title="Wired to the PLC"></td>` +
      `<td class="tag">${esc(plc)}<div class="small mut mean">${esc(x.desc)}</div></td>` +
      `<td class="ty"><span class="dir ${x.d}">${x.d}</span><span class="t">${x.t}</span>${!x.off && adr[tag] ? `<div class="small mut">${esc(adr[tag])}</div>` : ''}</td><td>`;
    if (!x.off) h += `<span class="val" data-tag="${esc(tag)}" data-d="${x.d}"></span>`;
    else if (x.d === 'Q' && x.n === 'Stop') h += '<span class="small mut">no stopper</span>';
    else if (x.d === 'Q') h += `<select data-fix="${esc(x.n)}" title="The part acts as if this output were always…"><option value="0" ${+el.off[x.n] ? '' : 'selected'}>always 0</option><option value="1" ${+el.off[x.n] ? 'selected' : ''}>always 1</option></select>`;
    else h += '<span class="small mut">not used</span>';
    h += '</td></tr>';
  }
  return h + '</table>';
}
function wirePropSigs(el, P) {
  for (const c of P.querySelectorAll('[data-use]')) c.onchange = () => {
    pushUndo(); const n = c.dataset.use;
    if (c.checked) { if (el.off) { delete el.off[n]; if (!Object.keys(el.off).length) delete el.off; } }
    else { el.off = el.off || {}; el.off[n] = 0; }
    delete sim.force[el.id + '_' + n];
    rebuild(); changed(); renderProps();
  };
  for (const c of P.querySelectorAll('[data-fix]')) c.onchange = () => { pushUndo(); el.off[c.dataset.fix] = +c.value; rebuild(); changed(); };
}
function alertNote(s) { const st = $('st'); st.innerHTML = `<b style="color:#c62828">${esc(s)}</b>`; setTimeout(status, 4000); }

let ws = null, plcOk = false, plcErr = '', plcAt = 0;
/* ---------- address map: drag signals onto PLC addresses, like the driver page of Factory I/O ---------- */
const MAP = { more: 0, drag: null };
function openMap() { MAP.more = 0; $('mpB0').value = +scene.ioFrom || 0; renderMap(); if (!$('dlgMap').open) $('dlgMap').showModal(); }
function mapSet(tag, a) {
  scene.io = Object.assign({}, scene.io || {});
  if (a) scene.io[tag] = a; else delete scene.io[tag];
}
function renderMap() {
  const H = window.PBHMI, adr = H.ioAddresses(scene), sigs = sim.sig, by = {};
  for (const s of sigs) if (adr[s.tag]) by[adr[s.tag]] = s;
  const chip = (s, inSlot) => `<div class="mpchip ${s.d}${!inSlot && adr[s.tag] ? ' done' : ''}" draggable="true" data-tag="${esc(s.tag)}" title="${esc(s.desc)}"><span class="nm">${esc(s.plc)}</span><span class="ty">${s.t}</span>${!inSlot && adr[s.tag] ? `<span class="ad">${esc(adr[s.tag])}</span>` : ''}</div>`;
  const side = (d) => `<h4>${d === 'I' ? 'Sensors and buttons (PLC inputs)' : 'Actuators and lamps (PLC outputs)'}</h4>` + sigs.filter((s) => s.d === d).map((s) => chip(s, false)).join('') ||
    '<div class="small mut">none</div>';
  /* which addresses to show: the used ones, the start byte, and some free ones after them */
  const from = +scene.ioFrom || 0, slots = (d) => {
    const used = Object.keys(by).map((a) => H.adrSpan(a)).filter((x) => x && x.ar === d);
    const bits = used.filter((x) => x.bit >= 0).map((x) => x.b0), nb = sigs.filter((s) => s.d === d && s.t === 'Bool').length;
    const b0 = Math.min(from, ...(bits.length ? bits : [from])), b1 = Math.max(b0 + Math.max(1, Math.ceil(nb / 8)) - 1, ...(bits.length ? bits : [b0])) + MAP.more;
    const list = [];
    for (let b = b0; b <= b1; b++) for (let x = 0; x < 8; x++) list.push(`%${d}${b}.${x}`);
    const kinds = new Set(sigs.filter((s) => s.d === d && s.t !== 'Bool').map((s) => ((PB.TYPES[s.t] || PB.TYPES.Int).b === 4 ? 'D' : 'W')));
    for (const k of ['W', 'D']) {
      if (!kinds.has(k) && !used.some((x) => x.k === k)) continue;
      const have = used.filter((x) => x.k === k).map((x) => x.b0), n = sigs.filter((s) => s.d === d && s.t !== 'Bool' && ((PB.TYPES[s.t] || PB.TYPES.Int).b === 4 ? 'D' : 'W') === k).length;
      const st = k === 'D' ? 4 : 2, w0 = Math.min(Math.max(64, Math.ceil(from / st) * st), ...(have.length ? have : [Infinity]));
      const w1 = Math.max(w0 + st * (n + 1 + MAP.more), ...(have.length ? have : [0]));
      for (let w = w0; w <= w1; w += st) list.push(`%${d}${k}${w}`);
    }
    return list;
  };
  const slot = (a) => { const s = by[a]; return `<div class="mpslot" data-a="${a}"><span class="a">${a}</span>${s ? chip(s, true) + `<button class="x" data-un="${esc(s.tag)}" title="Take the address away">×</button>` : ''}</div>`; };
  $('mpIn').innerHTML = side('I'); $('mpOut').innerHTML = side('Q');
  $('mpSlots').innerHTML = `<h4>PLC addresses</h4><div class="cols"><div>${slots('I').map(slot).join('')}</div><div>${slots('Q').map(slot).join('')}</div></div>`;
  const n = sigs.filter((s) => adr[s.tag]).length;
  $('mpMsg').textContent = `${n} of ${sigs.length} signals have an address.`;
  wireMap();
}
function wireMap() {
  const D = $('dlgMap'), H = window.PBHMI;
  for (const c of D.querySelectorAll('.mpchip[draggable]')) {
    c.ondragstart = (ev) => { MAP.drag = c.dataset.tag; ev.dataTransfer.setData('text/x-sig', c.dataset.tag); ev.dataTransfer.effectAllowed = 'move'; };
    c.ondragend = () => { MAP.drag = null; for (const x of D.querySelectorAll('.ok, .no, .over')) x.classList.remove('ok', 'no', 'over'); };
  }
  const sigOf = (tag) => sim.sig.find((x) => x.tag === tag);
  const fits = (s, a) => !!s && (a[1] === s.d) && H.fitsType(a, s.t);
  for (const z of D.querySelectorAll('.mpslot')) {
    z.ondragover = (ev) => { const s = sigOf(MAP.drag); const ok = fits(s, z.dataset.a); z.classList.toggle('ok', ok); z.classList.toggle('no', !ok); if (ok) ev.preventDefault(); };
    z.ondragleave = () => z.classList.remove('ok', 'no');
    z.ondrop = (ev) => {
      ev.preventDefault(); z.classList.remove('ok', 'no');
      const s = sigOf(ev.dataTransfer.getData('text/x-sig') || MAP.drag), a = z.dataset.a; if (!fits(s, a)) return;
      const adr = H.ioAddresses(scene), old = adr[s.tag];
      pushUndo();
      /* whoever sits there (or overlaps) moves to the dragged signal's old address if it fits, else loses its address */
      for (const o of sim.sig) if (o !== s && adr[o.tag] && H.overlaps(adr[o.tag], a)) mapSet(o.tag, old && fits(o, old) && adr[o.tag] === a ? old : '');
      mapSet(s.tag, a);
      changed(); renderMap(); renderIO();
    };
  }
  for (const L of [$('mpIn'), $('mpOut')]) {
    L.ondragover = (ev) => { if (MAP.drag) { ev.preventDefault(); L.classList.add('over'); } };
    L.ondragleave = () => L.classList.remove('over');
    L.ondrop = (ev) => { ev.preventDefault(); L.classList.remove('over'); const t = ev.dataTransfer.getData('text/x-sig') || MAP.drag; if (!t || !(scene.io && scene.io[t])) return; pushUndo(); mapSet(t, ''); changed(); renderMap(); renderIO(); };
  }
  for (const b of D.querySelectorAll('[data-un]')) b.onclick = () => { pushUndo(); mapSet(b.dataset.un, ''); changed(); renderMap(); renderIO(); };
}
(function wireMapDialog() {
  const D = $('dlgMap'); if (!D) return;
  $('mpClose').onclick = () => D.close();
  $('mpMore').onclick = () => { MAP.more++; renderMap(); };
  const b0 = $('mpB0');
  b0.onchange = () => { const v = Math.max(0, Math.min(9999, Math.floor(+b0.value || 0))); if (v) scene.ioFrom = v; else delete scene.ioFrom; b0.value = v; changed(); };
  $('mpAuto').onclick = () => { pushUndo(); const n = window.PBHMI.assignFree(scene, +scene.ioFrom || 0); changed(); renderMap(); renderIO(); $('mpMsg').textContent = n ? n + ' signals got a free address.' : 'Every signal has an address already.'; };
  $('mpClr').onclick = () => { if (!scene.io || !Object.keys(scene.io).length) return; pushUndo(); scene.io = {}; changed(); renderMap(); renderIO(); };
  D.addEventListener('keydown', (ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z" && !ev.target.closest("input")) { ev.preventDefault(); doUndo(); renderMap(); } });
})();
function renderIO() {
  const P = $('p-io');
  let h = '';
  if (window.pbNative) h += nativePanel();
  else if (sim.mode === 'plc') {
    if (!LOCAL) h += `<div class="note">PLC mode needs the Windows app or the local bridge. With Plant Builder for Windows you connect straight to PLCSIM Advanced, OPC UA (S7-1500, CODESYS, TwinCAT) or TwinCAT ADS. With the bridge: start <b>start_bridge.bat</b> and open <b>http://localhost:8765</b>.</div>`;
    else h += `<div class="btns"><button id="plcConn" ${ws ? 'disabled' : ''}>Connect to bridge</button><span class="small" id="plcSt"></span></div>`;
  }
  const adr = window.PBHMI ? window.PBHMI.ioAddresses(scene) : null;
  const nAdr = adr ? sim.sig.filter((s) => adr[s.tag]).length : 0;
  h += `<div class="sechd"><b>Signals</b><span class="small mut">${sim.sig.length} signals, ${nAdr} with a PLC address</span></div>`;
  h += `<div class="btns"><button id="ioMap" title="Drag each signal onto a PLC address, like in Factory I/O">Address map…</button><button id="ioAuto" title="Give the signals without an address the next free ones (from the byte set in the address map). The addresses you typed stay.">Assign free</button><button id="ioExp" title="Signal list and tag tables for TIA Portal, CODESYS and TwinCAT">Export ▾</button></div>`;
  h += `<div class="small mut">Give each signal the address your PLC program uses (type it, or use the address map). Click an I value to force it.</div>`;
  h += `<div class="note" id="fNote" style="display:none"><b><span id="fCnt">0</span> forced signal(s).</b> Forced inputs go to the PLC; forced outputs win over the PLC program. <button id="fRel">Release all</button></div>`;
  h += `<table><thead><tr><th>Signal</th><th>I/Q</th><th>Value</th><th>Address</th></tr></thead><tbody>${sigRows(sim.sig, adr)}</tbody></table>`;
  P.innerHTML = h;
  const c = $('plcConn'); if (c) c.onclick = connectBridge;
  if (window.pbNative) wireNative();
  $('ioExp').onclick = () => popMenu($('ioExp'), [
    { head: 'Signal list' },
    { label: 'Copy to clipboard', fn: () => copyText(sigCsv()) },
    { label: 'Save as CSV file', fn: () => saveFile(fileBase() + '_signals.csv', sigCsv()) },
    { head: 'Siemens TIA Portal' },
    { label: 'Copy for the PLC tag table', title: 'Paste into a TIA PLC tag table (click the first Name cell, Ctrl+V). Only signals with an address.', fn: () => copyText(window.PBHMI.tiaPaste(scene)) },
    { label: 'Save PLC tag table (.xlsx)', fn: async () => saveFile(fileBase() + '_TIA_PLC_tags.xlsx', await window.PBHMI.xlsx('PLC Tags', window.PBHMI.tagTable(scene))) },
    { head: 'CODESYS and TwinCAT' },
    { label: 'Save CODESYS GVL PlantIO', fn: () => saveFile(fileBase() + '_CODESYS_GVL_PlantIO.txt', window.PBHMI.gvl(scene, 'codesys')) },
    { label: 'Save TwinCAT GVL PlantIO', fn: () => saveFile(fileBase() + '_TwinCAT_GVL_PlantIO.txt', window.PBHMI.gvl(scene, 'twincat')) },
  ]);
  const au = $('ioAuto'); if (au) au.onclick = () => { pushUndo(); const n = window.PBHMI.assignFree(scene, +scene.ioFrom || 0); changed(); renderIO(); alertNote(n ? n + ' signals got a free address. Ctrl+Z takes them back.' : 'Every signal has an address already.'); };
  const mp = $('ioMap'); if (mp) mp.onclick = () => openMap();
  $('fRel').onclick = () => { sim.force = {}; liveVals(); };
  for (const inp of P.querySelectorAll('input.pname')) inp.onchange = () => {
    const tag = inp.dataset.tag, v = inp.value.trim();
    if (v && !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(v)) { alertNote('PLC name: letters, digits and _, starting with a letter or _'); inp.value = (scene.names && scene.names[tag]) || tag; return; }
    if (v && /^(HmiTick|HmiInit|HmiLast|LineRun|Busy|TickTmr|PlantIO|PlantHMI)$/i.test(v)) { alertNote(v + ' is used by the exported PLC and HMI files; pick another name'); inp.value = (scene.names && scene.names[tag]) || tag; return; }
    if (v && v !== tag && sim.sig.some((s) => s.tag !== tag && (s.plc.toLowerCase() === v.toLowerCase() || s.tag.toLowerCase() === v.toLowerCase()))) { alertNote(v + ' is already used by another signal'); inp.value = (scene.names && scene.names[tag]) || tag; return; }
    pushUndo(); scene.names = scene.names || {}; if (v && v !== tag) scene.names[tag] = v; else delete scene.names[tag]; rebuild(); changed();
  };
  for (const inp of P.querySelectorAll('input.adr')) inp.onchange = () => {
    let v = inp.value.trim().toUpperCase().replace(/\s+/g, ''); if (v && v[0] !== '%') v = '%' + v;
    const s = sim.sig.find((x) => x.tag === inp.dataset.tag), all = window.PBHMI.ioAddresses(scene);
    const back = (msg) => { alertNote(msg); inp.value = all[inp.dataset.tag] || ''; };
    if (v && s) {
      if (!window.PBHMI.fitsType(v, s.t)) { back(s.t === 'Bool' ? 'A Bool signal needs a bit address like %I0.0, %Q1.7 or %M10.0' : PB.TYPES[s.t].b === 4 ? `A ${s.t} signal needs a double word address like %ID68, %QD68 or %MD104` : `An ${s.t} signal needs a word address like %IW64, %QW64 or %MW100`); return; }
      if (v[1] !== 'M' && v[1] !== s.d) { back(s.d === 'I' ? 'This is a PLC input (sensor, button): use %I… (or %M…)' : 'This is a PLC output: use %Q… (or %M…)'); return; }
      const other = sim.sig.find((x) => x.tag !== s.tag && window.PBHMI.overlaps(all[x.tag], v));
      if (other) { back(v + ' is already the address of ' + other.plc); return; }
    }
    pushUndo(); scene.io = scene.io || {}; if (v) scene.io[inp.dataset.tag] = v; else delete scene.io[inp.dataset.tag]; changed(); renderIO();
  };
  liveVals();
}

/* ---------- Windows app: direct PLC connections ---------- */
const NKEY = 'pb2.conn.v1';
let ncfg = { driver: 'plcsim', instance: '', prefix: '', endpoint: 'opc.tcp://192.168.0.1:4840', template: '', ams: '127.0.0.1.1.1', port: 851, adsPrefix: 'PlantIO.', cycle: 100 };
try { Object.assign(ncfg, JSON.parse(localStorage.getItem(NKEY) || '{}')); } catch (e) { /* default */ }
let nst = { on: false, busy: false, msg: 'Not connected.', info: '', key: '', want: false }, npw = '';
/* connected last time: connect again by itself when the app starts */
if (ncfg.auto) { nst.want = true; nst.msg = 'Connecting…'; }
const DRVNAME = { plcsim: 'S7-PLCSIM Advanced', opcua: 'OPC UA', ads: 'TwinCAT ADS', modbus: 'Modbus TCP' };
/* connected: one short line with the buttons used while testing; the settings open with "Settings" */
function nativeShort() {
  const d = ncfg.driver, where = d === 'plcsim' ? (ncfg.instance || '') + (ncfg.match === 'address' ? ', by address' : ', by PLC name') : d === 'opcua' ? ncfg.endpoint : d === 'ads' ? ncfg.ams + ':' + ncfg.port : (ncfg.mbMode === 'client' ? ncfg.mbHost || '' : 'server') + ':' + (ncfg.mbPort || 502);
  let h = `<div class="note blue conn"><div class="connst"><span class="dot on"></span><b>Connected</b><span class="small mut">${esc(DRVNAME[d] || d)} · ${esc(where)}</span></div><div class="btns">`;
  if (d === 'plcsim') h += `<button id="nRun">PLC Run</button><button id="nStop">PLC Stop</button>`;
  if (d !== 'modbus') h += `<button id="nTest" title="Checks every signal in both directions, with the PLC in STOP">Test all signals</button>`;
  h += `<button id="nDis" title="Disconnect, and stop trying to connect">Disconnect</button><button id="nSet">Settings…</button></div>`;
  h += `<div class="small" id="nSt">${esc(nst.msg)}</div>`;
  if (nst.info) h += `<div class="small mut">${esc(nst.info)}</div>`;
  return h + `</div>`;
}
function nativePanel() {
  if (nst.on && !nst.show) return nativeShort();
  const d = ncfg.driver, v = (x) => esc(x == null ? '' : String(x));
  let h = `<div class="note blue conn"><div class="connst"><span class="dot${nst.on ? ' on' : ''}"></span><b>PLC connection</b>${nst.on ? '<button id="nSet" style="margin-left:auto">Hide settings</button>' : ''}</div><div class="row"><span>Driver</span><select id="nDrv">
    <option value="plcsim" ${d === 'plcsim' ? 'selected' : ''}>S7-PLCSIM Advanced</option><option value="opcua" ${d === 'opcua' ? 'selected' : ''}>OPC UA</option><option value="ads" ${d === 'ads' ? 'selected' : ''}>TwinCAT ADS</option><option value="modbus" ${d === 'modbus' ? 'selected' : ''}>Modbus TCP</option></select></div>
    <div class="small mut">${d === 'plcsim' ? 'Writes the PLC inputs and reads the outputs of a PLCSIM Advanced instance, like Factory I/O.' : d === 'opcua' ? 'S7-1500 (also in PLCSIM Advanced), CODESYS, TwinCAT OPC UA server or any OPC UA PLC.' : d === 'modbus' ? 'Any PLC with Modbus TCP: S7 (MB_CLIENT / MB_SERVER), CODESYS, TwinCAT (TF6250), and others.' : 'TwinCAT 3 on this PC, or a remote PLC with a route.'}</div>`;
  if (d === 'plcsim') h += `<div class="row"><span>Match by</span><select id="nMatch"><option value="name" ${ncfg.match !== 'address' ? 'selected' : ''}>PLC name (tags)</option><option value="address" ${ncfg.match === 'address' ? 'selected' : ''}>Address (%I / %Q)</option></select></div>
    <div class="small mut">${ncfg.match === 'address' ? 'Writes the inputs and reads the outputs straight in the process image at the addresses of the I/O table. Tag names in TIA do not matter, and new downloads never break the link.' : 'Finds each signal by its PLC name (I/O table, first column) in the PLC tags.'}</div>
    <div class="row"><span>Instance</span><span><select id="nInst"><option>${v(ncfg.instance)}</option></select> <button id="nRef" title="List instances">↻</button></span></div>
    ${ncfg.match === 'address' ? '' : `<label class="row"><span>Tag prefix</span><input id="nPre" value="${v(ncfg.prefix)}" placeholder="empty = PLC tags"></label>
    <div class="small mut">Empty prefix: PLC tags named like the signals (I/O tab, TIA tags export). Or PlantIO. for the data block.</div>`}`;
  if (d === 'opcua') h += `<label class="row"><span>Endpoint</span><input id="nEp" value="${v(ncfg.endpoint)}"></label>
    <label class="row"><span>Node id</span><input id="nTpl" value="${v(ncfg.template)}" placeholder="empty = find by name"></label>
    <div class="row"><span>Security</span><select id="nSec"><option value="none" ${ncfg.security === 'none' || !ncfg.security ? 'selected' : ''}>None</option><option value="sign" ${ncfg.security === 'sign' ? 'selected' : ''}>Sign (Basic256Sha256)</option><option value="signencrypt" ${ncfg.security === 'signencrypt' ? 'selected' : ''}>Sign &amp; encrypt (Basic256Sha256)</option></select></div>
    <label class="row"><span>User</span><input id="nUser" value="${v(ncfg.user)}" placeholder="empty = anonymous"></label>
    ${ncfg.user ? '<label class="row"><span>Password</span><input id="nPw" type="password" value="' + v(npw) + '"></label>' : ''}
    <div class="small mut">Empty node id: Plant Builder browses the server and finds each variable by its name. Or a pattern, e.g. ns=3;s="PlantIO"."{tag}" (S7-1500) or ns=4;s=|var|CODESYS Control Win V3 x64.Application.PlantIO.{tag}</div>`;
  if (d === 'ads') h += `<label class="row"><span>AMS Net ID</span><input id="nAms" value="${v(ncfg.ams)}"></label><label class="row"><span>ADS port</span><input id="nPort" type="number" value="${v(ncfg.port)}"></label>
    <label class="row"><span>Symbol prefix</span><input id="nAp" value="${v(ncfg.adsPrefix)}"></label><div class="small mut">Local TwinCAT: 127.0.0.1.1.1, port 851, GVL PlantIO (I/O tab, TwinCAT GVL).</div>`;
  if (d === 'modbus') {
    const cl = ncfg.mbMode === 'client', im = ncfg.mbLayout === 'image';
    h += `<div class="row"><span>Plant Builder is</span><select id="nMbMode"><option value="server" ${cl ? '' : 'selected'}>Server (the PLC connects)</option><option value="client" ${cl ? 'selected' : ''}>Client (connects to the PLC)</option></select></div>
    ${cl ? `<label class="row"><span>PLC address</span><input id="nMbHost" value="${v(ncfg.mbHost || '192.168.0.1')}"></label>` : ''}
    <label class="row"><span>Port</span><input id="nMbPort" type="number" value="${v(ncfg.mbPort || 502)}"></label>
    ${cl ? `<label class="row"><span>Unit ID</span><input id="nMbUnit" type="number" value="${v(ncfg.mbUnit == null ? 1 : ncfg.mbUnit)}"></label>
    <div class="row"><span>Layout</span><select id="nMbLay"><option value="bits" ${im ? '' : 'selected'}>Coils / registers (CODESYS slave)</option><option value="image" ${im ? 'selected' : ''}>Process image in registers (S7 MB_SERVER)</option></select></div>
    ${im ? `<label class="row"><span>Inputs to register</span><input id="nMbWr" type="number" value="${v(ncfg.mbWr || 0)}"></label>
    <label class="row"><span>Outputs from register</span><input id="nMbRd" type="number" value="${v(ncfg.mbRd == null ? 100 : ncfg.mbRd)}"></label>
    <div class="row"><span>Outputs read with</span><select id="nMbFc"><option value="3" ${+ncfg.mbFc === 4 ? '' : 'selected'}>FC3 holding registers</option><option value="4" ${+ncfg.mbFc === 4 ? 'selected' : ''}>FC4 input registers</option></select></div>
    ` : ''}` : ''}
    <div class="row"><span>${im ? 'Byte order' : '32-bit values (DInt, Real)'}</span><select id="nMbBo"><option value="be" ${ncfg.mbOrder === 'le' ? '' : 'selected'}>${im ? 'First byte high (Siemens)' : 'High word first (Siemens, most devices)'}</option><option value="le" ${ncfg.mbOrder === 'le' ? 'selected' : ''}>${im ? 'First byte low (CODESYS, TwinCAT)' : 'Low word first (CODESYS, TwinCAT)'}</option></select></div>
    <div class="small mut">${cl ? (im ? 'Plant Builder writes the I image (sensors) into holding registers and reads the Q image (actuators) back: register = start + byte / 2.' : 'Sensors are written as coils / holding registers, actuators are read from discrete inputs / input registers.') : 'Like a remote I/O station: the PLC reads the sensors (discrete inputs, input registers) and writes the actuators (coils, holding registers). Set this PC\'s IP address and the port in the PLC.'} The numbers: Modbus map.</div>
    <div class="btns"><button id="nMbMap">Modbus map (CSV)</button></div>`;
  }
  h += `<div class="btns"><button id="nCon" class="pri" ${nst.on ? 'disabled' : ''}>Connect</button><button id="nDis" ${nst.on || nst.want ? '' : 'disabled'} title="Disconnect, and stop trying to connect">Disconnect</button>`;
  if (d === 'plcsim') h += `<button id="nRun">PLC Run</button><button id="nStop">PLC Stop</button>`;
  if (d !== 'modbus' && nst.on) h += `<button id="nTest" title="Checks every signal in both directions, with the PLC in STOP">Test all signals</button>`;
  h += `</div><div class="small" id="nSt">${esc(nst.msg)}</div>${nst.info ? `<div class="small mut">${esc(nst.info)}</div>` : ''}</div>`;
  return h;
}
function saveN() { try { localStorage.setItem(NKEY, JSON.stringify(ncfg)); } catch (e) { /* ignore */ } } /* the password stays in memory only */
const sigKey = () => { const a = window.PBHMI ? window.PBHMI.ioAddresses(scene) : {}; return ncfg.match + '|' + sim.sig.map((s) => s.plc + s.d + s.t + a[s.tag]).join(','); };
async function nConnect(quiet) {
  if (nst.connecting) return;
  nst.connecting = true;
  try { await nConnect1(quiet); } finally { nst.connecting = false; }
}
/* quiet: an automatic retry. It only updates the status line, so fields being edited (or a list that is open) stay as they are. */
function nShow(quiet) {
  const st = $('nSt');
  if (quiet && st) { st.textContent = nst.msg; const i = st.nextElementSibling; if (i && i.classList.contains('mut')) i.textContent = nst.info; return; }
  renderIO();
}
async function nConnect1(quiet) {
  nst.msg = 'Connecting…'; nst.key = sigKey(); nShow(quiet);
  const adr = window.PBHMI ? window.PBHMI.ioAddresses(scene) : {};
  const r = await window.pbNative.connect(Object.assign({}, ncfg, { password: npw, signals: sim.sig.map((s) => ({ tag: s.plc, d: s.d, t: s.t, a: adr[s.tag] || '' })) }));
  nst.on = !!r.ok; nst.msg = r.ok ? 'Connected. ' + (r.msg || '') : (nst.want ? 'Waiting for the PLC (retrying): ' : 'Not connected: ') + r.error;
  /* by address (PLCSIM by address, Modbus): signals without an address are not connected, which is not an error */
  const byAdr = ncfg.driver === 'modbus' || (ncfg.driver === 'plcsim' && ncfg.match === 'address');
  const noAdr = byAdr ? sim.sig.filter((s) => !adr[s.tag]).map((s) => s.plc) : [];
  const miss = (r.missing || []).map((t) => String(t).replace(/ \(no address\)$/, '')).filter((t) => noAdr.indexOf(t) < 0);
  const list = (head, l) => head + (l.length > 6 ? l.length + ' signals (' + l.slice(0, 4).join(', ') + ', …)' : l.join(', '));
  nst.info = (miss.length ? list('Not found in the PLC: ', miss) : '') + (noAdr.length ? (miss.length ? ' | ' : '') + list('No address, so not connected: ', noAdr) : '');
  if (r.ok && sim.mode !== 'plc') { sim.mode = 'plc'; $('selLogic').value = 'plc'; rebuild(); }
  nShow(quiet && !r.ok);
}
function wireNative() {
  const g = (id) => $(id);
  const say = (m) => { const st = g('nSt'); if (st) st.textContent = m; else alertNote(m); };
  if (g('nSet')) g('nSet').onclick = () => { nst.show = !nst.show; renderIO(); };
  g('nDis').onclick = async () => { nst.want = false; ncfg.auto = false; nst.show = false; saveN(); await window.pbNative.disconnect(); nst.on = false; nst.msg = 'Disconnected.'; nst.info = ''; renderIO(); };
  if (g('nRun')) g('nRun').onclick = async () => { const r = await window.pbNative.plcsimCmd('run'); say(r.ok ? 'PLC: ' + (r.state || 'Run') : r.error); };
  if (g('nStop')) g('nStop').onclick = async () => { const r = await window.pbNative.plcsimCmd('stop'); say(r.ok ? 'PLC: ' + (r.state || 'Stop') : r.error); };
  if (g('nTest')) g('nTest').onclick = () => selfTest();
  if (!g('nDrv')) return; /* connected, settings closed */
  g('nDrv').onchange = async (e) => {
    ncfg.driver = e.target.value; saveN();
    if (nst.on || nst.want) { nst.want = false; ncfg.auto = false; saveN(); try { await window.pbNative.disconnect(); } catch (x) { /* gone */ } nst.on = false; nst.msg = 'Disconnected (driver changed). Press Connect.'; nst.info = ''; }
    renderIO();
  };
  if (g('nMatch')) g('nMatch').onchange = (e) => { ncfg.match = e.target.value; saveN(); renderIO(); };
  const bind = (id, k, num) => { const n = g(id); if (n) n.onchange = () => { ncfg[k] = num ? +n.value : n.value.trim(); saveN(); }; };
  bind('nPre', 'prefix'); bind('nEp', 'endpoint'); bind('nTpl', 'template'); bind('nAms', 'ams'); bind('nPort', 'port', true); bind('nAp', 'adsPrefix');
  bind('nMbHost', 'mbHost'); bind('nMbPort', 'mbPort', true); bind('nMbUnit', 'mbUnit', true); bind('nMbWr', 'mbWr', true); bind('nMbRd', 'mbRd', true);
  const rebind = (id, k) => { const n = g(id); if (n) n.onchange = () => { ncfg[k] = n.value; saveN(); renderIO(); }; };
  rebind('nMbMode', 'mbMode'); rebind('nMbLay', 'mbLayout'); rebind('nMbFc', 'mbFc'); rebind('nMbBo', 'mbOrder');
  if (g('nMbMap')) g('nMbMap').onclick = () => saveFile(fileBase() + '_Modbus_map.csv', mbCsv());
  if (g('nSec')) g('nSec').onchange = (e) => { ncfg.security = e.target.value; saveN(); };
  if (g('nUser')) g('nUser').onchange = (e) => { ncfg.user = e.target.value.trim(); saveN(); renderIO(); };
  if (g('nPw')) g('nPw').onchange = (e) => { npw = e.target.value; };
  if (g('nInst')) g('nInst').onchange = (e) => { ncfg.instance = e.target.value; saveN(); };
  if (g('nRef')) g('nRef').onclick = async () => {
    const r = await window.pbNative.plcsimInstances();
    if (!r.ok) { nst.msg = 'PLCSIM Advanced: ' + r.error; renderIO(); return; }
    const sel = g('nInst'); sel.innerHTML = r.instances.map((n) => `<option ${n === ncfg.instance ? 'selected' : ''}>${esc(n)}</option>`).join('') || '<option value="">(no instance running)</option>';
    if (r.instances[0] && !r.instances.includes(ncfg.instance)) { ncfg.instance = r.instances[0]; saveN(); } /* the shown instance is the one used */
    nst.msg = r.instances.length + ' instance(s) found.'; g('nSt').textContent = nst.msg;
  };
  g('nCon').onclick = () => { nst.want = true; ncfg.auto = true; saveN(); return nConnect(); };
}
/* the link looks after itself: after a lost PLC, a stopped instance or a new download it reconnects every 3 s
   until it works again, until you press Disconnect */
let nFail = 0, nRetryAt = 0, nTries = 0;
/* problems that waiting does not fix: stop retrying and say so */
const nFatal = (m) => /blocked on this PC|API not found|could not be loaded|unknown driver|PowerShell not found|BadUserAccessDenied|BadIdentityToken|user token policy|BadServiceUnsupported/i.test(m || ''); /* a refused login is not retried: the PLC may lock the user */
setInterval(async () => {
  if (!window.pbNative || nst.busy || nst.connecting) return;
  if (!nst.on) {
    if (!nst.want || Date.now() < nRetryAt) return;
    nst.busy = true; nTries++;
    try { await nConnect(true); } catch (e) { /* next try */ }
    if (nst.on) nTries = 0;
    else if (nFatal(nst.msg)) { nst.want = false; ncfg.auto = false; saveN(); nst.msg = nst.msg.replace('Waiting for the PLC (retrying): ', 'Not connected: '); renderIO(); }
    nRetryAt = Date.now() + (nTries < 10 ? 3000 : 10000);
    nst.busy = false; return;
  }
  nst.busy = true;
  try {
    if (nst.key !== sigKey()) { await nConnect(); nst.busy = false; return; }
    const values = {}; for (const s of sim.sig) if (s.d === 'I') values[s.plc] = sim.I[s.tag];
    const r = await window.pbNative.exchange(values);
    if (r && r.skipped) { nst.busy = false; return; }
    const ok = !!(r && r.ok), vals = (ok && r.values) || {}, outs = sim.sig.filter((s) => s.d === 'Q');
    const got = outs.filter((s) => s.plc in vals).length;
    /* nothing came back: the link is down (instance gone, PLC unreachable, tag list out of date) */
    const bad = !ok || (!!r.warn && got === 0);
    nFail = bad && !r.wait ? nFail + 1 : 0;
    if (nFail >= 20 && nst.want) { nFail = 0; try { await window.pbNative.disconnect(); } catch (e) { /* gone */ } nst.on = false; nRetryAt = Date.now() + 1000; nst.msg = 'Link lost, reconnecting…'; renderIO(); nst.busy = false; return; }
    plcOk = !bad; plcErr = bad ? (ok ? r.warn : r.error) || 'no answer' : '';
    /* outputs the PLC answered for; any output it did not answer for is off */
    if (ok && !bad && sim.mode === 'plc') for (const s of outs) sim.Q[s.tag] = PB.coerce(s.t, s.plc in vals ? vals[s.plc] : 0);
    const n = $('nSt');
    if (n) n.textContent = r.wait ? 'Modbus server ready: ' + r.warn + '.' : bad ? 'Link problem: ' + plcErr + (nst.want ? '. Reconnecting by itself…' : '') : 'Connected' + (r.state ? '. PLC ' + r.state : '') + (r.warn ? '. Some signals fail: ' + r.warn : '.');
  } catch (e) { plcOk = false; plcErr = String(e); }
  nst.busy = false;
}, 100);
/* I/O self-test: every signal, both directions, through the real link. A second connection plays the PLC
   program (main.js pb:mirror): it reads the inputs and writes the outputs straight in the PLC's memory.
   3 patterns with a value of its own per signal, so swapped or doubled addresses show up. */
let testing = false;
async function selfTest() {
  if (testing || !nst.on || !window.pbNative || !window.pbNative.mirror) return;
  if (!window.confirm('Test all signals\n\nPut the PLC in STOP first: a running program would overwrite the outputs.\n\nPlant Builder then writes test values to every input and every output of this plant for about half a minute, and checks that each one arrives on the other side. Start?')) return;
  testing = true;
  const adr = window.PBHMI ? window.PBHMI.ioAddresses(scene) : {};
  const sigs = sim.sig.map((s) => ({ tag: s.plc, d: s.d, t: s.t, a: adr[s.tag] || '', key: s.tag }));
  const I = sigs.filter((s) => s.d === 'I'), Q = sigs.filter((s) => s.d === 'Q'), rows = [], wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const note = (t) => { const n = $('nSt'); if (n) n.textContent = 'Self-test: ' + t; };
  /* 3 patterns: a value of its own per signal, its opposite, the limits of the type */
  const P3 = { Int: [(i) => 100 + 7 * i, (i) => -(100 + 7 * i), (i) => [32767, -32768, 0, 27648][i % 4]],
    DInt: [(i) => 100000 + 7 * i, (i) => -(100000 + 7 * i), (i) => [2147483647, -2147483648, 0, 123456789][i % 4]],
    Word: [(i) => 1000 + 7 * i, (i) => 65535 - 7 * i, (i) => [65535, 0, 32768, 4660][i % 4]],
    DWord: [(i) => 70000 + 7 * i, (i) => 4294967295 - 7 * i, (i) => [4294967295, 0, 2147483648, 305419896][i % 4]],
    Real: [(i) => 1.5 + 0.25 * i, (i) => -(1.5 + 0.25 * i), (i) => [1234.5, -0.125, 0, 27648.75][i % 4]] };
  const pats = [0, 1, 2].map((k) => (s, i) => (s.t === 'Bool' ? [i % 2 === 0, i % 2 === 1, i % 3 === 0][k] : PB.coerce(s.t, (P3[s.t] || P3.Int)[k](i))));
  const same = (t, a, b) => (t === 'Bool' ? !!a === !!b : t === 'Real' ? Math.abs(+a - +b) <= Math.abs(+b) * 1e-6 + 1e-6 : +a === +b);
  let opened = null;
  try {
    note('opening the second link…');
    opened = await window.pbNative.mirror({ cmd: 'open', cfg: Object.assign({}, ncfg, { password: npw, signals: sigs }) });
    if (!opened.ok) throw new Error(opened.error);
    const miss = new Set(opened.missing || []);
    const bad = {}; for (const s of sigs) bad[s.key] = '';
    for (const [k, pat] of pats.entries()) {
      note(`inputs, pattern ${k + 1} of 3…`);
      const f = {}; I.forEach((s, i) => { f[s.key] = pat(s, i); }); sim.force = f;
      let wrong = I, last = {};
      for (let t = 0; t < 40 && wrong.length; t++) { await wait(200); const r = await window.pbNative.mirror({ cmd: 'x', values: {} }); last = (r && r.values) || {}; wrong = I.filter((s) => !same(s.t, last[s.tag], f[s.key])); }
      for (const s of wrong) if (!bad[s.key]) bad[s.key] = `pattern ${k + 1}: sent ${f[s.key]}, PLC has ${last[s.tag]}`;
    }
    sim.force = {};
    for (const [k, pat] of pats.entries()) {
      note(`outputs, pattern ${k + 1} of 3…`);
      const o = {}; Q.forEach((s, i) => { o[s.tag] = pat(s, i); });
      let wrong = Q;
      for (let t = 0; t < 40 && wrong.length; t++) { await window.pbNative.mirror({ cmd: 'x', values: o }); await wait(200); wrong = Q.filter((s) => !same(s.t, sim.Q[s.key], o[s.tag])); }
      for (const s of wrong) if (!bad[s.key]) bad[s.key] = `pattern ${k + 1}: PLC wrote ${o[s.tag]}, plant has ${sim.Q[s.key]}`;
    }
    const zero = {}; for (const s of Q) zero[s.tag] = s.t === 'Bool' ? false : 0; await window.pbNative.mirror({ cmd: 'x', values: zero });
    for (const s of sigs) rows.push([s.tag, s.d === 'I' ? 'I (sensor to PLC)' : 'Q (PLC to actuator)', s.t, s.a, miss.has(s.tag) ? 'not found in the PLC' : bad[s.key] ? 'FAILED' : 'OK', miss.has(s.tag) ? '' : bad[s.key]]);
  } catch (e) { window.alert('Self-test stopped: ' + e.message); }
  finally { sim.force = {}; try { await window.pbNative.mirror({ cmd: 'close' }); } catch (e) { /* ignore */ } testing = false; }
  if (!rows.length) { nShow(); return; }
  const ok = rows.filter((r) => r[4] === 'OK').length, fail = rows.filter((r) => r[4] !== 'OK');
  const csv = 'PLC name;Direction;Type;Address;Result;Detail\r\n' + rows.map((r) => r.join(';')).join('\r\n') + '\r\n';
  try { window.pbNative.log && window.pbNative.log('self-test: ' + ok + ' of ' + rows.length + ' OK' + (fail.length ? '; failed: ' + fail.map((r) => r[0] + ' ' + r[5]).join(' | ') : '')); } catch (e) { /* ignore */ }
  nShow();
  if (window.confirm(`Self-test (${ncfg.driver}): ${ok} of ${rows.length} signals OK in both directions.` + (fail.length ? '\n\nNot OK:\n' + fail.slice(0, 12).map((r) => r[0] + ': ' + (r[5] || r[4])).join('\n') + (fail.length > 12 ? '\n…' : '') : '') + '\n\nSave the full list (CSV)?')) saveFile(fileBase() + '_IO_selftest.csv', csv);
}

/* Modbus numbers of every signal, the same rule as drivers/modbus.js */
function mbRows() {
  const adr = window.PBHMI ? window.PBHMI.ioAddresses(scene) : {}, cl = ncfg.mbMode === 'client', im = cl && ncfg.mbLayout === 'image';
  const be = ncfg.mbOrder !== 'le', wr = +ncfg.mbWr || 0, rd = ncfg.mbRd == null || ncfg.mbRd === '' ? 100 : +ncfg.mbRd;
  return sim.sig.map((s) => {
    const a = adr[s.tag] || '', mb = /^%([IQ])(\d+)\.([0-7])$/i.exec(a), mw = /^%([IQ])[WD](\d+)$/i.exec(a), two = /^%[IQ]D/i.test(a);
    let area = '', no = '', ref = '';
    if (mb && s.t === 'Bool') {
      const byte = +mb[2], x = +mb[3];
      if (im) { const r = (s.d === 'I' ? wr : rd) + (byte >> 1), bit = (be ? (byte & 1 ? 0 : 8) : (byte & 1 ? 8 : 0)) + x; area = s.d === 'I' ? 'holding register (written by Plant Builder)' : (+ncfg.mbFc === 4 ? 'input register' : 'holding register') + ' (read by Plant Builder)'; no = r + ' bit ' + bit; ref = ((s.d === 'Q' && +ncfg.mbFc === 4) ? 300001 : 400001) + r; }
      else { const n = byte * 8 + x; area = s.d === 'I' ? (cl ? 'coil' : 'discrete input') : (cl ? 'discrete input' : 'coil'); no = n; ref = (area === 'coil' ? 1 : 100001) + n; }
    } else if (mw && s.t !== 'Bool') {
      const byte = +mw[2];
      if (im) { const r = (s.d === 'I' ? wr : rd) + (byte >> 1); area = s.d === 'I' ? 'holding register (written by Plant Builder)' : (+ncfg.mbFc === 4 ? 'input register' : 'holding register') + ' (read by Plant Builder)'; no = two ? r + '..' + (r + 1) : r; ref = ((s.d === 'Q' && +ncfg.mbFc === 4) ? 300001 : 400001) + r; }
      else { const n = byte >> 1; area = s.d === 'I' ? (cl ? 'holding register' : 'input register') : (cl ? 'input register' : 'holding register'); no = two ? n + '..' + (n + 1) + (be ? ' (high word first)' : ' (low word first)') : n; ref = (area === 'input register' ? 300001 : 400001) + n; }
    }
    return [s.plc, s.d === 'I' ? 'I (sensor to PLC)' : 'Q (PLC to actuator)', s.t, a, area, no, ref, s.desc];
  });
}
const mbCsv = () => {
  const cl = ncfg.mbMode === 'client', im = cl && ncfg.mbLayout === 'image';
  const head = `Plant Builder is the Modbus TCP ${cl ? 'client of ' + (ncfg.mbHost || '') + ':' + (ncfg.mbPort || 502) + ', unit ' + (ncfg.mbUnit == null ? 1 : ncfg.mbUnit) + (im ? ', layout process image, byte order ' + (ncfg.mbOrder === 'le' ? 'first byte low (CODESYS/TwinCAT)' : 'first byte high (Siemens)') : ', layout coils/registers') : 'server on port ' + (ncfg.mbPort || 502)}. Numbers start at 0; the 6-digit reference starts at 1.`;
  return head + '\r\nPLC name;Direction;Type;PLC address;Modbus area;Number (0-based);Reference;Meaning\r\n' + mbRows().map((r) => r.join(';')).join('\r\n') + '\r\n';
};
const sigCsv = () => { const adr = window.PBHMI ? window.PBHMI.ioAddresses(scene) : {}; return 'PLC name;Direction;Type;Address;Element;Meaning\r\n' + sim.sig.map((s) => [s.plc, s.d === 'I' ? 'I (sensor to PLC)' : 'Q (PLC to actuator)', s.t, adr[s.tag] || '', s.el.id, s.desc].join(';')).join('\r\n'); };
function liveVals() {
  for (const n of document.querySelectorAll('.val[data-tag]')) {
    const s = sim.sig.find((x) => x.tag === n.dataset.tag); if (!s) continue;
    const v = val(s); if (n.textContent !== v && !n.querySelector('input')) n.textContent = v;
    n.classList.toggle('t', v === '1');
    /* manual mode: a Bool Q switches on click; a number Q (axis set point, speed) takes a typed value */
    const qb = sim.mode === 'manual' && s.d === 'Q' && s.t === 'Bool';
    n.classList.toggle('click', qb);
    /* everything else takes a force (I/O tab and Properties alike); in manual mode a number Q takes a typed value */
    n.classList.toggle('fclick', !qb);
    n.classList.toggle('forced', s.tag in sim.force);
  }
  /* what each AI agent says, in Properties */
  for (const n of document.querySelectorAll('.aibox[data-ai]')) {
    const ag = byId(n.dataset.ai), M = ag && PB.AI && PB.AI.modelOf(sim, ag), sp = n.querySelector('.aisay'); if (!sp) continue;
    const t = !M ? (mode === 'run' ? 'waiting for the device to run' : 'starts in Run') : `${PB.AI.msgText(M.msg == null ? (M.learned ? 0 : 1) : M.msg)}, health ${M.health} %${M.rul < 32767 ? `, ${M.rul} min left` : ''}${(M.warn || M.alarm) && M.why ? ' – ' + M.why : ''}`;
    if (sp.textContent !== t) sp.textContent = t;
    n.classList.toggle('warn', !!(M && M.warn && !M.alarm)); n.classList.toggle('alarm', !!(M && M.alarm));
  }
  const fn = $('fNote'); if (fn) { const k = Object.keys(sim.force).length; fn.style.display = k ? '' : 'none'; const c = $('fCnt'); if (c) c.textContent = k; }
  const ps = $('plcSt'); if (ps) ps.textContent = !ws ? 'Not connected.' : plcOk ? 'PLC connected.' : 'Bridge connected, PLC not reachable: ' + (plcErr || 'waiting');
}
document.addEventListener('click', (ev) => {
  const f = ev.target.closest('.val.fclick');
  if (f && !ev.target.closest('input')) { forceInput(f); return; }
  const n = ev.target.closest('.val.click'); if (!n) return;
  const t = n.dataset.tag; if (t in sim.Q) { sim.setQ(t, !sim.Q[t]); liveVals(); }
});
/* force an input, like a force table: Bool flips, Int takes a typed number; click again (or empty) releases */
function forceInput(n) {
  const t = n.dataset.tag, s = sim.sig.find((x) => x.tag === t); if (!s) return;
  const cur = s.d === 'Q' ? sim.Q[t] : sim.I[t];
  if (s.t === 'Bool') {
    if (t in sim.force) { delete sim.force[t]; if (s.d === 'I') sim.I[t] = PB.coerce(s.t, sim.readI(s)); }
    else { sim.force[t] = !cur; if (s.d === 'Q') sim.Q[t] = !cur; else sim.I[t] = !cur; }
    liveVals(); return;
  }
  /* manual mode: a number output is set directly, not forced, so nothing stays forced in PLC mode */
  const manQ = sim.mode === 'manual' && s.d === 'Q';
  const inp = document.createElement('input'); inp.type = 'number'; inp.value = !manQ && (t in sim.force) ? sim.force[t] : cur; inp.style.width = '70px';
  n.textContent = ''; n.appendChild(inp); inp.focus(); inp.select();
  let fin = false;
  const done = (apply) => {
    if (fin) return; fin = true;
    if (apply) {
      const v = inp.value.trim();
      if (manQ) { if (v === '') sim.setQ(t, 0); else if (isFinite(+v)) sim.setQ(t, PB.coerce(s.t, +v)); }
      else if (v === '') { delete sim.force[t]; if (s.d === 'I') sim.I[t] = PB.coerce(s.t, sim.readI(s)); }
      else if (isFinite(+v)) { const cv = PB.coerce(s.t, +v); sim.force[t] = cv; if (s.d === 'Q') sim.Q[t] = cv; else sim.I[t] = cv; }
    }
    if (inp.parentNode) inp.remove(); liveVals();
  };
  inp.onkeydown = (e) => { if (e.key === 'Enter') done(true); else if (e.key === 'Escape') done(false); };
  inp.onblur = () => done(true);
}
function connectBridge() {
  if (ws) return;
  try { ws = new WebSocket(`ws://${location.host}/ws`); } catch (e) { plcErr = String(e); ws = null; return; }
  ws.onmessage = (ev) => {
    let d; try { d = JSON.parse(ev.data); } catch (e) { return; }
    if (d.type !== 'plc') return;
    plcOk = !!d.ok; plcErr = d.error || '';
    if (d.ok && d.values && sim.mode === 'plc') { for (const s of sim.sig) if (s.d === 'Q' && s.plc in d.values) sim.Q[s.tag] = PB.coerce(s.t, d.values[s.plc]); plcAt = performance.now(); }
  };
  ws.onclose = () => { ws = null; plcOk = false; renderIO(); };
  renderIO();
}
setInterval(() => {
  if (!ws || ws.readyState !== 1) return;
  const values = {}; for (const s of sim.sig) if (s.d === 'I') values[s.plc] = sim.I[s.tag];
  ws.send(JSON.stringify({ type: 'plant', values, t: sim.t }));
}, 100);

function helpHtml() {
  return `<h3>How it works</h3>
<p class="small"><b>Build.</b> Pick items on the left. Conveyors connect when the end of one touches the start (or the side) of another. Stations, photo-eyes, feeders and exits snap onto conveyors. Products are drawn upright, so a plant reads well at any conveyor angle.</p>
<p class="small"><b>Products.</b> Bottle, can, jar, carton, food tray, bag, pallet and pipe. Each goes empty → filled → closed → labeled. Filler (liquids) and doser (solids) fill, capper/press closes (caps, lids, seals, carton flaps), labeler labels, palletizer loads cartons on a pallet, wrapper wraps it, pusher rejects products the vision check marks as bad. A pipe lies along the conveyor; its length is set at the feeder, and a saw cuts it into two real pieces.</p>
<p class="small"><b>Machine from parts.</b> Opens the machine editor: a body (frame, box, column, table, tank, or your own photo) and parts you put on it. Cylinders, linear axes and motors carry other parts: drop a part on a green point and it moves with it, for example cylinder → motor → saw blade. Tools work where they touch the product: saw (cuts), drill (hole), press plate, label pad, suction cup and gripper (pick and place), mixer. Pop-ups lift the product, a stopper holds it, photo-eyes see it. Every part brings its own PLC signals, named <code>MACHINE_PART_Signal</code>, for example <code>MP1_CYL1_IsExt</code>. <i>Test</i> runs the machine on a short conveyor, with the built-in cycle or with your hand on each output. Keep machines under <i>My machines</i> (right-click for edit, rename, remove) or save them as a file to share. The export can add an example PLC program with the same cycle, if you ask for it.</p>
<p class="small"><b>Process and PID.</b> Tanks give the level (and the temperature with a heater), transmitters measure level, temperature, pressure and flow. For a PID loop use analog actuators: a valve set to <i>Control valve 0-100 %</i> (Set, Pos), a pump with a <i>speed drive</i> (Speed, SpdAct) and a heater with <i>power 0-100 %</i> (HeatPwr). The sample plant <i>PID and cascade control</i> has a level loop (master) giving the flow set point to a flow loop (slave) on the control valve, and a temperature loop on the heater. Built-in logic runs these loops with simple PI controllers; with <i>Logic: PLC</i> your own PID (for example PID_Compact) does it.</p>
<p class="small"><b>Drives, servo and encoder.</b> A <i>Motor with drive</i> runs on a contactor (Run, FB, Trip) or a frequency converter (Run, Speed 0..27648 = 0..rated rpm, SpdAct, Ready, Fault with a fault code, Reset). The frequency converter has a <i>Control mode</i> like a real drive: <b>V/f</b> (the speed drops a little with the load, about 3 % at rated torque, and recovers slowly), <b>sensorless vector</b> (holds the speed within about 0.5 %), <b>vector with encoder</b> (exact, needs the encoder; a broken encoder is fault 4), <b>torque control</b> (TrqSet in 0.1 % of rated torque, the load decides the speed and Speed is the speed limit, as for winders and tension control) or <b>chosen by the PLC</b> (Mode 0 V/f, 1 sensorless vector, 2 vector, 3 torque). TrqAct (0.1 %) reports the motor torque. Without a <i>brake resistor</i> the drive can brake with only about 30 % torque, so a big load stops slower than the ramp (as a real drive's DC-link controller does). A V/f drive that cannot hold the load stalls on its current limit and trips with overcurrent. A contactor start takes 4..6 × the rated current. With monitoring it also sends the motor current (0.1 A), the winding temperature (°C) and the vibration (0.1 mm/s), and an encoder on the shaft counts 4 × the pulses per revolution. Choose a <i>Fault to practice</i>: a bearing that wears out (vibration and heat rise, then a bearing fault), an overload, or an encoder that stops counting; good for maintenance warnings and troubleshooting. A <i>Servo axis</i> works like a positioning drive: Enable, Home, Start with PosSet (0.01 mm) and VelSet (mm/s), Jog; it answers Ready, Homed, Busy, InPos, PosAct and a fault code (target outside, no homing, axis blocked). A conveyor can run on a frequency converter too (Motor: Frequency converter). Your PLC uses its own blocks on these signals: a counter or high-speed-counter logic on Enc, PID on SpdAct, your own sequence or a motion block of your own on the axis. Sample plant: <i>Drives, servo and encoder</i>.</p>
<p class="small"><b>Pharma and food.</b> The <i>Tablet counter</i> counts tablets into a pill bottle or a blister card (Count, Full, Tabs = tablets counted). The <i>Heat sealer</i> seals blister foil and tray lids (Seal, Done, Temp); it seals only when its jaws are at 90 % of the set temperature, so a cold start is something your program has to wait for. The <i>Serial printer</i> prints a serial number for track and trace (Print, Done, Serial = last number printed). The <i>Metal detector / X-ray</i> sets Out for a contaminated product (the feeder's defective share); reject it with a pusher. Products: vial, pill bottle, blister card. Sample plants: <i>Pharma packaging</i> and <i>Food tray line</i>.</p>
<p class="small"><b>AI tab.</b> Offline agents that work on the running plant, with the built-in logic or with your PLC. <i>Troubleshooting</i> explains drive and axis faults and finds stations that wait for a command, blocked conveyors and set points that are 0. <i>Maintenance</i> learns each motor's normal current, temperature and vibration, then warns on unusual values or a rising trend and estimates the minutes left; the <i>AI agent</i> element watches one device and sends Health (%), Warn, Alarm, RUL (minutes left) and Learned to your PLC. It can watch a motor (current, temperature, vibration), a station, own machine, valve or robot (it learns how long each action takes and warns when it gets slower or the feedback does not come), a pump (no feedback, dry running, suction tank empty soon), a servo axis (move times, faults), a conveyor (blocked time), a tank (minutes until full or empty) or a sensor (products pass but the signal does not change). Stations, machines, valves and robots have a <i>Fault to practice</i>: slower each cycle, or stuck after 8 cycles. One click: select the device and press <b>+ AI agent</b> in Properties (free addresses included). <code>Msg</code> says why it warns (0 OK, 1 learning, 2 slower than normal, 3 stuck, ...), <code>Relearn</code> (rising edge, from your PLC or the HMI button <i>Maintenance done</i>) repairs the practice wear and learns again. HMI screens show each agent as a faceplate in a bar on the right. <i>PID tuning</i> makes a step test on a copy of the plant and suggests PI settings (also for PID_Compact). <i>PLC test</i> presses Start, Stop and the emergency stop, faults each drive and produces for a minute, then writes a report. <i>Electrical</i> estimates protection, fuses, cables and I/O modules. The <i>AI assistant</i> is optional: it answers questions about the plant and uses these agents as tools. Choose the service (Claude, GPT and Codex, Gemini, Antigravity, Azure, Mistral, Amazon Bedrock, NVIDIA, a company server and more) and save your own API key, sign in with your ChatGPT plan, or use a model on your PC with Ollama or LM Studio. Nothing leaves the PC until you ask an online service. <i>Project agents:</i> press New, give the agent a job, notes and project files (PLC code, tag table, alarm list), and press Teach under a wrong answer. They are saved in the plant file, so every project has its own.</p>
<p class="small"><b>Edit, Run, Pause.</b> <i>Edit</i> builds and changes the plant. <i>Run</i> runs the simulation. <i>Pause</i> freezes it where it is (sensors and buttons too); <i>Run</i> goes on from there. Space switches between Run and Pause, <i>Reset</i> removes all products and starts the time again.</p>
<p class="small"><b>Who moves the plant (Logic).</b></p>
<ul class="small" style="margin:0 0 8px 18px;padding:0">
<li><i>Built-in (demo)</i>: a small program inside the app runs the plant, so you can see it work without a PLC. START, STOP and E-stop buttons are wired to it, and every machine does a standard cycle (product arrives, stopper holds it, work, release).</li>
<li><i>Manual (by hand)</i>: nothing moves by itself. Click a machine or a Q value in the I/O tab to switch that output, for example to test one cylinder.</li>
<li><i>PLC (your program)</i>: the built-in program is off. Your PLC reads the sensors and buttons (I) and switches every output (Q): conveyors, cylinders, robots, lamps. Until the PLC is connected all outputs stay off. Connect in Plant Builder for Windows directly (S7-PLCSIM Advanced, OPC UA, TwinCAT ADS; I/O tab), in the browser through the local OPC UA bridge.</li>
</ul>
<p class="small"><b>Signals.</b> Every element gets tags named <code>PREFIX_Signal</code>, for example <code>CV1_Run</code> or <code>FIL1_Full</code>. I = sensor into the PLC, Q = PLC output. Rename the prefix in Properties. The I/O tab gives every signal a PLC name; change it to match your program. Plant Builder gives no PLC addresses by itself: type the ones your program uses (%I0.0, %Q1.2, %IW64), drag the signals onto addresses in the <i>Address map</i> (like in Factory I/O), or press <i>Assign free</i>. A signal without an address is not connected to the PLC's inputs and outputs (PLCSIM by address, Modbus); OPC UA and ADS find the signals by their PLC name. When the HMI is built in TIA Portal, a signal uses the PLC tag your project already has at its address (or with its name): no second tag is made. The I/O tab also exports the tag table for TIA Portal, CODESYS and TwinCAT.</p>
<p class="small"><b>Export to HMI.</b> Makes graphics, tags and scripts for WinCC Unified and for WinCC Comfort/Advanced/Professional, plus a PLC data block and tag tables (an example program only if you tick it). On the HMI, a conveyor moves its products while its run bit is on, a press goes down while its command is on, a fan turns while it runs. The motion lives in animation tags: in the HMI (VBScript or Unified script, your PLC program stays clean) or in one PLC block (for panels). Unified also gets a Custom Web Control that draws the whole plant. <b>Preview HMI</b> in the export window runs the exported script against this plant.</p>
<p class="small"><b>Your PLC program stays yours.</b> Plant Builder never writes into your PLC project. It only gives the sensors (I) and reads the outputs (Q) at the addresses in the I/O tab. The export adds an example program only when you tick it; do not run it next to your own program, both would write the same outputs.</p>
<p class="small mut">Your plant is saved in this browser. Use Save to keep a copy as a file.</p>`;
}

/* ---------- files ---------- */
const fileBase = () => (scene.name || 'plant').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'plant';
async function saveFile(name, data) {
  if (window.pbNative) {
    try { const buf = data instanceof Blob ? await data.arrayBuffer() : data; const r = await window.pbNative.saveFile(name, buf); alertNote(r && r.ok ? 'Saved ' + r.path : 'Not saved.'); return !!(r && r.ok); }
    catch (e) { alertNote('Save failed: ' + e.message); return false; }
  }
  if (DL) {
    try { await DL.save({ filename: name, data }); alertNote('Saved ' + name); return true; }
    catch (e) { alertNote(e && e.code === 'declined' ? 'Download cancelled.' : 'Download not available here.'); return false; }
  }
  if (!LOCAL && location.protocol !== 'file:') { alertNote('Downloads are not available in this view. Open the artifact in a browser, or use the local package.'); return false; }
  const blob = data instanceof Blob ? data : new Blob([data], { type: 'application/octet-stream' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000); return true;
}
async function copyText(s) {
  try { await navigator.clipboard.writeText(s); alertNote('Copied.'); }
  catch (e) { $('copybox').value = s; $('copywrap').hidden = false; $('copybox').select(); }
}
$('bSave').onclick = () => saveFile(fileBase() + '.plant.json', JSON.stringify(scene, null, 1));
$('bOpen').onclick = () => $('fileOpen').click();
$('fileOpen').onchange = async (ev) => {
  const f = ev.target.files[0]; if (!f) return;
  try { const sc = JSON.parse(await f.text()); pushUndo(); loadScene(sc, 0); changed(); }
  catch (e) { alertNote('Could not open: ' + e.message); }
  ev.target.value = '';
};

/* ---------- header ---------- */
/* Edit = build the plant. Run = the simulation runs. Pause = frozen where it is; Run goes on from there. */
function setMode(m) {
  const toEdit = m === 'edit', edgeChange = toEdit !== (mode === 'edit');
  mode = toEdit ? 'edit' : 'run'; if (!toEdit) playing = m !== 'pause';
  const shown = toEdit ? 'edit' : playing ? 'run' : 'pause';
  for (const b of $('modeSeg').children) b.classList.toggle('on', b.dataset.mode === shown);
  drag = null;
  if (edgeChange || !setMode.done) { setMode.done = true; rebuild(); } else status();
}
for (const b of $('modeSeg').children) b.onclick = () => setMode(b.dataset.mode);
$('bReset').onclick = () => { sim.reset(); sim.mode = $('selLogic').value; rebuild(); };
/* switching away from the built-in logic starts with every output off, like a PLC that has not written anything yet */
function zeroQ() { for (const k in sim.Q) sim.Q[k] = typeof sim.Q[k] === 'boolean' ? false : 0; }
$('selLogic').onchange = (e) => { sim.mode = e.target.value; if (sim.mode !== 'local') zeroQ(); rebuild(); if (sim.mode === 'plc') showTab('io'); };
const plcLinked = () => (window.pbNative ? nst.on && plcOk : !!ws && plcOk);
$('selSpeed').onchange = (e) => { speed = +e.target.value; };
const presets = window.PB_PRESETS;
$('selPreset').innerHTML = '<option value="">Choose…</option>' + Object.keys(presets).map((k) => `<option value="${k}">${esc(presets[k].name)}</option>`).join('');
$('selPreset').onchange = (e) => { const k = e.target.value; if (!k) return; pushUndo(); loadScene(clone(presets[k]), k === 'empty' ? 0 : 14); if (k === 'empty') setMode('edit'); changed(); e.target.value = ''; };
$('bTags').onclick = () => { showTags = !showTags; $('bTags').classList.toggle('on', showTags); drawUI(); };
$('zIn').onclick = () => setZoom(zoom * 1.25); $('zOut').onclick = () => setZoom(zoom / 1.25); $('zFit').onclick = fit;
$('wrap').addEventListener('wheel', (ev) => { if (!ev.ctrlKey) return; ev.preventDefault(); setZoom(zoom * (ev.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });
function showTab(t) {
  for (const b of $('tabs').children) b.classList.toggle('on', b.dataset.tab === t);
  for (const p of ['props', 'io', 'ai', 'help']) $('p-' + p).hidden = p !== t;
  if (t === 'io') renderIO();
  if (t === 'ai') renderAI(true);
}
for (const b of $('tabs').children) b.onclick = () => showTab(b.dataset.tab);
$('p-help').innerHTML = helpHtml();
$('bExport').onclick = () => window.PBHMI && window.PBHMI.open(api);

function status() {
  const t = Math.floor(sim.t), mm = String(Math.floor(t / 60)).padStart(2, '0'), ss = String(t % 60).padStart(2, '0');
  const lg = { local: 'Built-in logic', manual: 'Manual', plc: 'PLC' }[sim.mode];
  const plc = sim.mode === 'plc' ? (window.pbNative ? (nst.on ? (plcOk ? ' · PLC connected' : ' · PLC link problem') : ' · PLC not connected') : ws ? (plcOk ? ' · PLC connected' : ' · bridge up, PLC not reachable') : ' · PLC not connected') : '';
  $('st').innerHTML = `${mode === 'edit' ? '<b>Edit</b> (paused)' : playing ? '<b>Running</b>' : '<b>Paused</b>'} · ${mm}:${ss} · made <b>${sim.stats.made}</b> · done <b>${sim.stats.out}</b> · rejected <b>${sim.stats.rej}</b> · ${lg}${plc}`;
  const bn = $('modeBanner');
  if (bn) {
    const k = mode === 'edit' ? '' : sim.mode === 'local' ? 'demo' : sim.mode === 'manual' ? 'man' : plcLinked() ? 'plcok' : 'plcwait';
    const txt = {
      demo: '<b>Built-in demo logic</b> is running the plant, like a small PLC inside the app. The buttons and machines are wired to it. For your own PLC: Logic → PLC.',
      man: '<b>Manual:</b> nothing moves by itself. Click a machine or a Q value (I/O tab) to switch that output.',
      plcok: '<b>PLC:</b> your PLC program switches every output. The buttons and sensors only go to the PLC.',
      plcwait: '<b>PLC:</b> waiting for the PLC. All outputs stay off until it is connected (I/O tab → Connection).',
    }[k] || '';
    bn.className = 'banner ' + k; bn.innerHTML = txt && !playing ? '<b>Paused</b> (press Run or Space to go on). ' + txt : txt; bn.style.display = txt ? '' : 'none';
  }
}

/* ---------- loop ---------- */
let last = performance.now(), uiT = 0, aiT = 0;
/* the plant keeps running when the window is covered or minimized (TIA Portal or TwinCAT in front): the browser then
   slows or stops animation frames, so a timer takes over */
setInterval(() => { const n = performance.now(); if (n - last > 150) tick(n); }, 50);
function frame(now) { tick(now); requestAnimationFrame(frame); }
function tick(now) {
  const dt = Math.min(0.25, Math.max(0, now - last) / 1000); last = now;
  /* PLC mode without a working link: all outputs off, nothing moves by itself */
  if (sim.mode === 'plc' && !plcLinked()) zeroQ();
  if (mode === 'run' && playing) {
    let t = dt * speed;
    while (t > 1e-6) { const h = Math.min(1 / 60, t); sim.step(h); t -= h; }
    R.update(sim);
    if (window.PBHMI && window.PBHMI.live) window.PBHMI.live(sim, dt);
  }
  sim.linked = plcLinked();
  uiT += dt; if (uiT > 0.25) { uiT = 0; liveVals(); status(); aiT = (aiT || 0) + 1; if (aiT >= 4) { aiT = 0; if (!$('p-ai').hidden) renderAI(false); } }
}

/* ---------- AI tab: offline agents on the running plant, optional assistant in words ---------- */
const AIS = { tune: null, tests: null, testRun: null, chat: [], busy: false, key: null, list: [], models: [], ag: '', set: { provider: 'anthropic', model: {}, base: {} } };
try { const s = JSON.parse(localStorage.getItem('pb2.ai.v1') || 'null'); if (s && s.provider) AIS.set = { provider: String(s.provider), model: Object.assign({}, s.model), base: typeof s.base === 'string' ? { custom: s.base } : Object.assign({}, s.base) }; } catch (e) { /* first start */ }
/* the chosen AI service of the assistant in words (never the key) */
const aiSave = () => { try { localStorage.setItem('pb2.ai.v1', JSON.stringify(AIS.set)); } catch (e) { /* private mode */ } };
const aiProv = () => AIS.list.find((p) => p.id === AIS.set.provider) || { id: AIS.set.provider, name: 'Anthropic (Claude)', model: '' };
const aiModel = () => AIS.set.model[AIS.set.provider] || aiProv().model || '';
const aiBase = () => String(AIS.set.base[AIS.set.provider] || '');
const aiReq = (o) => Object.assign({ provider: AIS.set.provider, base: aiBase() }, o);
const aiAgent = () => (scene.agents || []).find((a) => a.id === AIS.ag) || null;
/* which models the service has: also shows at once whether the key works */
async function aiLoadModels() {
  const id = AIS.set.provider, r = await window.pbNative.aiModels(aiReq()); if (id !== AIS.set.provider) return;
  AIS.models = (r.ok && r.models) || [];
  if (r.ok && AIS.models.length && !AIS.models.includes(aiModel()) && (aiProv().local || !aiModel())) { AIS.set.model[id] = aiProv().local ? AIS.models[0] : ''; aiSave(); }
  AIS.note = r.ok ? (AIS.models.length ? `Connected. ${AIS.models.length} models: choose one in the list.` : 'Connected, but it has no model yet.') : 'Not connected: ' + r.error;
  renderAI(true);
}
function renderAI(full) {
  const AI = PB.AI, box = $('p-ai'); if (!AI || !box) return;
  if (!full && document.activeElement && box.contains(document.activeElement) && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { aiLive(); return; }
  const an = AI.analogSignals(scene), el = AI.electrical(scene);
  const opt = (l, v) => l.map((t) => `<option${t === v ? ' selected' : ''}>${esc(t)}</option>`).join('');
  const tu = AIS.tune || {};
  AIS.open = AIS.open || { diag: 1, mon: 1, dev: 1 };
  let h = `<p class="small mut" style="margin-top:0">Offline helpers that watch the plant while it runs (built-in logic or your PLC). Click a title to open it.</p>`;
  h += `<details class="aisec" data-sec="diag"${AIS.open['diag'] ? ' open' : ''}><summary>Troubleshooting</summary><div id="aiDiag"></div></details>`;
  h += `<details class="aisec" data-sec="mon"${AIS.open['mon'] ? ' open' : ''}><summary>Maintenance (motors)</summary><div id="aiMon"></div><p class="small mut">It learns each motor's normal current, temperature and vibration for each speed, then warns on unusual values or a rising trend and estimates the minutes left. To send this to your PLC, add an <i>AI agent</i> (Drives and motion) and pick the motor. <button id="aiRelearn">Learn again</button></p></details>`;
  h += `<details class="aisec" data-sec="dev"${AIS.open['dev'] ? ' open' : ''}><summary>Device agents</summary><div id="aiDev"></div></details>`;
  h += `<details class="aisec" data-sec="pid"${AIS.open['pid'] ? ' open' : ''}><summary>PID tuning</summary>${an.act.length && an.meas.length ? `<div class="row"><label class="small">Output <select id="aiAct">${opt(an.act, tu.act || an.act[0])}</select></label> <label class="small">Measurement <select id="aiMeas">${opt(an.meas, tu.meas || an.meas[0])}</select></label></div>
    <p class="small mut">Step test from 40 % to 60 % on a copy of the plant (outputs that are on now stay on), then a model, PI settings and a check of the closed loop. The running plant is not touched.</p><button id="aiTune">Run step test</button><div id="aiTuneR">${tu.html || ''}</div>` : '<p class="small mut">This plant has no analog output and input pair.</p>'}</details>`;
  h += `<details class="aisec" data-sec="test"${AIS.open['test'] ? ' open' : ''}><summary>PLC test</summary><p class="small mut">Presses Start, Stop and the emergency stop, faults each running drive and produces for 60 s, then checks what the program did. Use it with Logic: PLC to test your own program. It takes about 2 minutes of plant time.</p><button id="aiTest">${AIS.testRun && !AIS.testRun.done ? 'Running…' : 'Run tests'}</button> ${AIS.tests ? '<button id="aiTestSave">Save report</button>' : ''}<div id="aiTestR">${AIS.tests ? `<pre>${esc(AI.report(AIS.tests, sim))}</pre>` : ''}</div></details>`;
  h += `<details class="aisec" data-sec="el"${AIS.open['el'] ? ' open' : ''}><summary>Electrical (estimates)</summary>${el.rows.length ? `<table><tr><th>Motor</th><th>kW</th><th>Protection</th><th>Fuse</th><th>Cable</th></tr>${el.rows.map((r) => `<tr><td>${esc(r.label)}<br><span class="mut">${r.In} A, ${esc(r.start)}</span></td><td>${r.P}</td><td>${esc(r.protect)}</td><td>${esc(r.fuse)}</td><td>${esc(r.cable)}</td></tr>`).join('')}</table>` : '<p class="small mut">No motor with drive in this plant.</p>'}
    <p class="small">I/O: ${el.io.DI} DI, ${el.io.DQ} DQ, ${el.io.AI} AI, ${el.io.AQ} AQ${el.io.DInt ? `, ${el.io.DInt} counters (DInt)` : ''} → about ${el.mods.DI} × DI 16, ${el.mods.DQ} × DQ 16, ${el.mods.AI} × AI 8, ${el.mods.AQ} × AQ 4 modules.</p><p class="small mut">${esc(el.note)}</p></details>`;
  const ag = aiAgent(), pv = aiProv(), to = pv.local ? 'The model runs on this PC: nothing goes over the internet.' : `When you ask, the question${aiAgent() ? ', the plant state and what the agent knows' : ' and the plant state'} go to <b>${esc(pv.login ? 'OpenAI' : pv.id === 'custom' ? (aiBase() || 'this service') : pv.name)}</b>. ${pv.login ? 'It counts for your ChatGPT plan, not for Plant Builder: the app itself is free.' : 'The service charges you for it.'}`;
  h += `<details class="aisec" data-sec="cloud"${AIS.open['cloud'] ? ' open' : ''}><summary>AI assistant and project agents (optional)</summary>${window.pbNative && window.pbNative.aiModels ? `<p class="small mut">Choose an AI service. It uses the agents above as tools. Nothing leaves this PC until you ask an online service.</p>
    <div class="row"><span>Service</span><select id="aiProv" style="flex:1;min-width:0">${[['', 'AI services'], ['ind', 'For companies and industry'], ['pc', 'On this PC, offline']].map(([g, t]) => `<optgroup label="${t}">${AIS.list.filter((p) => (p.g || '') === g).map((p) => `<option value="${esc(p.id)}"${p.id === pv.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>`).join('')}</select></div>
    ${pv.addr ? `<div class="row"><span>Address</span><input id="aiBase" value="${esc(aiBase())}" placeholder="${esc(pv.addr)}" style="flex:1;min-width:0"></div>` : ''}
    ${pv.login ? `<div class="row">${AIS.key ? `<span style="flex:1;min-width:0;overflow-wrap:anywhere">${esc(AIS.who || 'Signed in')}</span> <button id="aiOut">Sign out</button>` : `<button id="aiIn" class="pri" style="flex:1">${AIS.wait ? 'Waiting for the browser… start again' : 'Continue with ChatGPT'}</button>`}</div>${AIS.key ? '<p class="small mut">Using ChatGPT plan. <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener">Manage usage</a></p>' : '<p class="small mut">Your browser opens the page of OpenAI. Sign in there and allow the use of your plan. Plant Builder never sees your password.</p>'}` : pv.local ? '' : `<div class="row"><input id="aiKey" type="password" placeholder="${AIS.key ? 'key saved' : 'API key'}" style="flex:1;min-width:0"> <button id="aiKeySave">Save key</button> ${AIS.key ? '<button id="aiKeyDel">Remove</button>' : ''}</div>`}
    <div class="row"><span>Model</span><input id="aiModel" list="aiModelL" value="${esc(aiModel())}" placeholder="choose or type" style="flex:1;min-width:0"> <button id="aiModels">Models</button><datalist id="aiModelL">${AIS.models.map((m) => `<option value="${esc(m)}">`).join('')}</datalist></div>
    ${AIS.note ? `<p class="small" id="aiNote">${esc(AIS.note)}</p>` : ''}<p class="small mut">${pv.hint ? esc(pv.hint) + ' ' : ''}${to}${pv.local || pv.login || pv.id === 'custom' ? '' : ' It needs an API key; a subscription is not one.'}</p>
    <div class="row"><span>Agent</span><select id="aiAg" style="flex:1;min-width:0"><option value="">General helper</option>${(scene.agents || []).map((a) => `<option value="${a.id}"${a.id === AIS.ag ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select> ${ag ? '<button id="aiAgEdit">Edit</button>' : ''} <button id="aiAgNew" title="Make an agent for this project">New</button></div>
    <p class="small mut">${ag ? `${esc(ag.name)} belongs to this plant: ${ag.files.length} file${ag.files.length === 1 ? '' : 's'}, ${ag.taught.length} corrected answer${ag.taught.length === 1 ? '' : 's'}. Is an answer wrong? Press <b>Teach</b> under it.` : 'Press <b>New</b> to make your own agent for this project: give it a job, notes and project files.'}</p>
    <div id="aiChat">${AIS.chat.map((m, k) => m.show ? `<div class="aif say ${m.role === 'user' ? '' : m.bad ? 'alarm' : 'ok'}">${esc(m.show)}${m.role === 'assistant' ? `<div class="acts"><button data-aicopy="${k}">Copy</button>${ag ? `<button data-aiteach="${k}">Teach</button>` : ''}</div>` : ''}</div>` : '').join('')}</div>
    <div class="row"><input id="aiQ" placeholder="Why does the line stop?" style="flex:1;min-width:0"> <button id="aiAsk"${AIS.busy ? ' disabled' : ''}>${AIS.busy ? '…' : 'Ask'}</button></div>` : '<p class="small mut">In the Windows app.</p>'}</details>`;
  box.innerHTML = h;
  for (const d of box.querySelectorAll('details[data-sec]')) d.ontoggle = () => { AIS.open[d.dataset.sec] = d.open ? 1 : 0; };
  aiLive();
  const on = (id, f) => { const b = $(id); if (b) b.onclick = f; };
  on('aiRelearn', () => { AI.relearn(sim); renderAI(true); });
  on('aiTune', () => {
    const act = $('aiAct').value, meas = $('aiMeas').value, hold = {};
    for (const s of PB.allSignals(scene)) if (s.d === 'Q' && s.t === 'Bool' && sim.Q[s.tag]) hold[s.tag] = true;
    $('aiTuneR').innerHTML = '<p class="small">Testing…</p>';
    setTimeout(() => {
      const r = AI.tune(scene, act, meas, { hold });
      AIS.tune = { act, meas, html: r.ok ? `<p class="small">${esc(r.text)}</p>${aiChart(r)}` : `<p class="small" style="color:#c62828">${esc(r.error)}</p>` };
      renderAI(true);
    }, 30);
  });
  on('aiTest', () => {
    if (AIS.testRun && !AIS.testRun.done) return;
    if (mode !== 'run') setMode('run'); playing = true;
    AIS.tests = null; AIS.testRun = AI.runTests(sim, (rep) => { AIS.tests = rep; renderAI(true); });
    renderAI(true);
  });
  on('aiTestSave', () => saveFile(fileBase() + '_PLC_test_report.md', AI.report(AIS.tests, sim)));
  const ask = async () => { const r = await window.pbNative.aiKey(aiReq()); AIS.list = (r && r.list) || AIS.list; AIS.key = !!(r && r.has); AIS.who = (r && r.who) || ''; renderAI(true); };
  on('aiKeySave', async () => { const k = $('aiKey').value.trim(); if (!k) return; const r = await window.pbNative.aiKey(aiReq({ set: k })); AIS.key = r.has; AIS.note = r.has ? 'Key saved on this PC. Checking it…' : 'Not saved: ' + (r.error || ''); renderAI(true); if (r.has) aiLoadModels(); });
  on('aiKeyDel', async () => { const r = await window.pbNative.aiKey(aiReq({ set: '' })); AIS.key = r.has; AIS.note = ''; AIS.models = []; renderAI(true); });
  on('aiIn', async () => {
    const no = AIS.wait = (AIS.wait || 0) + 1; AIS.note = ''; renderAI(true); const r = await window.pbNative.aiLogin(); if (AIS.wait !== no) return; /* a newer sign-in runs */
    AIS.wait = 0; AIS.note = r.ok ? '' : 'Not signed in: ' + r.error; await ask(); if (!r.ok) return; if (AIS.set.provider === 'chatgpt') aiLoadModels();
    let seen = 1; try { seen = localStorage.getItem('pb2.gpt.hello'); localStorage.setItem('pb2.gpt.hello', '1'); } catch (e) { /* private mode */ }
    if (!seen) tell('Questions to the AI assistant now count for the limits of your ChatGPT plan. With Manage usage you see it and can set a limit for this app.', "You're using your ChatGPT plan");
  });
  on('aiOut', async () => { const r = await window.pbNative.aiLogout(); AIS.models = []; AIS.chat = []; AIS.note = r.ok ? 'Signed out.' : 'Signed out on this PC. To be sure, disconnect Plant Builder 2D in the ChatGPT settings too.'; ask(); });
  on('aiModels', () => { AIS.note = 'Asking the service…'; renderAI(true); aiLoadModels(); });
  /* another service starts a new conversation: it does not get what was said to the one before */
  const sp = $('aiProv'); if (sp) sp.onchange = () => { AIS.set.provider = sp.value; AIS.chat = []; AIS.models = []; AIS.note = ''; aiSave(); ask(); };
  const sb = $('aiBase'); if (sb) sb.onchange = () => { AIS.set.base[AIS.set.provider] = sb.value.trim(); AIS.chat = []; AIS.models = []; AIS.note = ''; aiSave(); ask(); };
  const sa = $('aiAg'); if (sa) sa.onchange = () => { AIS.ag = sa.value; AIS.chat = []; renderAI(true); };
  on('aiAgNew', () => editAgent(null)); on('aiAgEdit', () => editAgent(aiAgent()));
  for (const b of box.querySelectorAll('[data-aicopy]')) b.onclick = () => copyText(AIS.chat[+b.dataset.aicopy].show);
  for (const b of box.querySelectorAll('[data-aiteach]')) b.onclick = () => teachAgent(+b.dataset.aiteach);
  on('aiAsk', () => aiAsk());
  const q = $('aiQ'); if (q) q.onkeydown = (ev) => { if (ev.key === 'Enter') aiAsk(); };
  const m = $('aiModel'); if (m) m.onchange = () => { AIS.set.model[AIS.set.provider] = m.value.trim(); aiSave(); };
  if (window.pbNative && window.pbNative.aiModels && AIS.key === null) { AIS.key = false; ask(); }
}
function aiLive() {
  const AI = PB.AI, d = $('aiDiag'), m = $('aiMon'); if (!d) return;
  d.innerHTML = AI.diagnose(sim).slice(0, 12).map((f) => `<div class="aif ${f.sev}">${esc(f.text)}${f.fix ? `<span class="fix">→ ${esc(f.fix)}</span>` : ''}</div>`).join('');
  const mon = (sim.ai && sim.ai.mon) || {}, ds = (sim.drives || []).filter((x) => x.mon !== false);
  m.innerHTML = ds.length ? `<table><tr><th>Motor</th><th>Health</th><th>State</th><th>Left</th></tr>${ds.map((x) => {
    const M = mon[x.id]; if (!M) return `<tr><td>${esc(x.label || x.id)}</td><td colspan="3" class="mut">not running yet</td></tr>`;
    const c = M.alarm ? '#e53935' : M.warn ? '#fb8c00' : '#43a047';
    return `<tr><td>${esc(x.label || x.id)}</td><td style="width:70px"><div class="aibar"><i style="width:${M.health}%;background:${c}"></i></div>${M.health} %</td><td>${M.alarm ? 'alarm' : M.warn ? 'warning' : M.learned ? 'normal' : `learning ${Math.round(M.tLearn)} s`}${M.why ? `<br><span class="mut">${esc(M.why)}</span>` : ''}</td><td>${M.rul < 32767 ? M.rul + ' min' : '–'}</td></tr>`;
  }).join('')}</table>` : '<p class="small mut">No motor with monitoring values in this plant (Motor with drive, Monitoring values on).</p>';
  /* agents that watch other devices: stations, machines, valves, pumps, robots, axes, conveyors, tanks, sensors */
  const ags = scene.els.filter((x) => x.type === 'ai' && x.target && PB.AI.watchKind(scene.els.find((e) => e.id === x.target)) && PB.AI.watchKind(scene.els.find((e) => e.id === x.target)) !== 'motor');
  const dv = $('aiDev');
  if (dv) dv.innerHTML = ags.length ? `<table><tr><th>Watches</th><th>Health</th><th>State</th><th>Left</th></tr>${ags.map((a) => {
    const M = PB.AI.modelOf(sim, a), c = M && M.alarm ? '#e53935' : M && M.warn ? '#fb8c00' : '#43a047';
    if (!M) return `<tr><td>${esc(a.target)}<br><span class="mut">${esc(a.id)}</span></td><td colspan="3" class="mut">not started</td></tr>`;
    return `<tr><td>${esc(a.target)}<br><span class="mut">${esc(a.id)}</span></td><td style="width:70px"><div class="aibar"><i style="width:${M.health}%;background:${c}"></i></div>${M.health} %</td><td>${M.alarm ? 'alarm' : M.warn ? 'warning' : M.learned ? 'normal' : 'learning'}${M.why ? `<br><span class="mut">${esc(M.why)}</span>` : ''}</td><td>${M.rul < 32767 ? M.rul + ' min' : '–'}</td></tr>`;
  }).join('')}</table>` : '<p class="small mut">Put an <i>AI agent</i> (Drives and motion) on the plant and choose what it watches: any station, machine, valve, pump, robot, servo axis, conveyor, tank or sensor. It learns the normal behaviour and sends Health, Warn, Alarm, RUL and Msg to your PLC. Quickest: select a device and press <b>+ AI agent</b> in Properties.</p>';
}
function aiChart(r) {
  if (!r.trace || !r.trace.length) return '';
  const w = 300, hh = 90, xs = r.trace.map((p) => p[0]), ys = r.trace.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs) || 1, y0 = Math.min(...ys), y1 = Math.max(...ys);
  const sx = (x) => ((x - x0) / Math.max(1e-6, x1 - x0)) * (w - 10) + 5, sy = (y) => hh - 5 - ((y - y0) / Math.max(1, y1 - y0)) * (hh - 10);
  return `<svg width="${w}" height="${hh}" style="background:#fafafa;border:1px solid #e0e0e0;border-radius:4px"><polyline fill="none" stroke="#1e88e5" stroke-width="1.6" points="${r.trace.map((p) => sx(p[0]).toFixed(1) + ',' + sy(p[1]).toFixed(1)).join(' ')}"/></svg><div class="small mut">Closed loop with the suggested PI: ${esc(r.meas)} after a set point step of 10 %.</div>`;
}
async function aiAsk() {
  const q = $('aiQ'); if (!q || AIS.busy) return; const text = q.value.trim(); if (!text) return;
  if (!AIS.key && !aiProv().optKey && !aiProv().local) { alertNote(aiProv().login ? 'Continue with ChatGPT first.' : 'Save your API key first.'); return; }
  const who = AIS.set.provider, where = aiBase(), model = aiModel(), ag = aiAgent(), chat = AIS.chat; /* of this question, also when the service is changed meanwhile */
  chat.push({ role: 'user', content: text, show: text }); AIS.busy = true; renderAI(true);
  const system = PB.AGENTS.system(ag, scene.name), tools = PB.AGENTS.tools(ag); let done = false;
  const msgs = chat.filter((m) => m.role).map((m) => ({ role: m.role, content: m.content }));
  try {
    for (let i = 0; i < 10 && !done; i++) {
      const r = await window.pbNative.aiChat({ provider: who, base: where, model, system, messages: msgs, tools });
      if (AIS.chat !== chat) break; /* another plant, agent or service was chosen meanwhile */
      if (!r.ok) { chat.push({ show: 'Error: ' + r.error, bad: 1 }); done = true; break; }
      const c = r.msg.content || []; msgs.push({ role: 'assistant', content: c });
      const uses = c.filter((b) => b.type === 'tool_use');
      if (!uses.length) { const t = c.filter((b) => b.type === 'text').map((b) => b.text).join('\n'); chat.push({ role: 'assistant', content: c, show: t, q: text }); done = true; break; }
      const res = uses.map((u) => ({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(aiTool(u.name, u.input || {}, ag)).slice(0, 20000) }));
      msgs.push({ role: 'user', content: res });
      chat.push({ role: 'assistant', content: c }, { role: 'user', content: res });
    }
    if (!done && AIS.chat === chat) chat.push({ show: 'The agent looked at many things but gave no answer. Ask a smaller question.', bad: 1 });
  } catch (e) { chat.push({ show: 'Error: ' + e.message, bad: 1 }); }
  AIS.busy = false; renderAI(true);
}
/* text of a picked file; some engineering tools write UTF-16 */
async function readText(f) { const b = new Uint8Array(await f.arrayBuffer()), e = b[0] === 255 && b[1] === 254 ? 'utf-16le' : b[0] === 254 && b[1] === 255 ? 'utf-16be' : 'utf-8'; return new TextDecoder(e).decode(b); }
/* make or change an agent of this project; all of it is saved in the plant file */
function editAgent(a) {
  const G = PB.AGENTS, d = $('dlgAgent'), w = a ? clone(a) : { name: '', job: '', know: '', files: [], taught: [] };
  const read = () => { const v = (id) => { const e = $(id); return e ? e.value : ''; }; w.name = v('agName'); w.job = v('agJob'); w.know = v('agKnow'); };
  const draw = (msg) => {
    $('agT').textContent = a ? 'Agent: ' + a.name : 'New agent for this project'; $('agDel').hidden = !a; $('agImp').hidden = !!a;
    $('agB').innerHTML = `${a ? '' : `<label class="f small">Start with<select id="agTpl" style="width:100%">${G.JOBS.map((j) => `<option value="${j.key}"${j.key === w.tpl ? ' selected' : ''}>${esc(j.key === 'own' ? 'Empty: my own job' : j.name)}</option>`).join('')}</select></label>`}
      <label class="f small">Name<input type="text" id="agName" maxlength="${G.MAX.name}" value="${esc(w.name)}" placeholder="My agent" style="width:100%;box-sizing:border-box"></label>
      <label class="f small">Job: what it does and how it answers<textarea id="agJob" rows="4" maxlength="${G.MAX.job}" class="agtx">${esc(w.job)}</textarea></label>
      <label class="f small">What it must know about this project: how the machine works, names, limits, rules<textarea id="agKnow" rows="5" maxlength="${G.MAX.know}" class="agtx" placeholder="Example: LT1 is the level of tank 1, normal 40 to 70 %. The pump may run dry for 5 s at most.">${esc(w.know)}</textarea></label>
      <div class="small"><b>Project files</b> (text: PLC code, tag table, alarm list, description) <button id="agAdd">Add files</button></div>
      ${w.files.map((f, k) => `<div class="it"><span>${esc(f.name)} <span class="mut">${Math.ceil(f.text.length / 1000)} k</span></span><button data-agf="${k}">Remove</button></div>`).join('')}
      ${w.taught.length ? `<div class="small" style="margin-top:10px"><b>Answers you corrected</b></div>${w.taught.map((t, k) => `<div class="it"><span><span class="mut">${esc(t.q)}</span><br>${esc(t.a)}</span><button data-agl="${k}">Remove</button></div>`).join('')}` : ''}
      ${msg ? `<p class="small" id="agMsg" style="color:#c62828">${esc(msg)}</p>` : ''}
      <p class="small mut">Saved in the plant file, not in HMI and PLC exports. Do not write passwords here. With an online service these texts go to the service when you ask.</p>`;
    const t = $('agTpl'); if (t) t.onchange = () => { read(); const j = G.JOBS.find((x) => x.key === t.value); w.tpl = j.key; w.name = j.key === 'own' ? '' : j.name; w.job = j.job; draw(); };
    $('agAdd').onclick = () => { read(); $('agFile').click(); };
    for (const b of d.querySelectorAll('[data-agf]')) b.onclick = () => { read(); w.files.splice(+b.dataset.agf, 1); draw(); };
    for (const b of d.querySelectorAll('[data-agl]')) b.onclick = () => { read(); w.taught.splice(+b.dataset.agl, 1); draw(); };
  };
  $('agFile').onchange = async (ev) => {
    read(); const bad = []; for (const f of [...ev.target.files]) { const r = f.size > 4 * G.MAX.file ? { error: f.name + ' is too big. Take only the important part.' } : G.fileText(f.name, await readText(f), w.files); if (r.error) { bad.push(r.error); continue; } w.files = w.files.filter((x) => x.name !== f.name); w.files.push({ name: f.name.slice(0, 80), text: r.text }); }
    ev.target.value = ''; draw(bad.join(' '));
  };
  $('agOpen').onchange = async (ev) => {
    const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
    try { const j = JSON.parse(await f.text()), x = G.clean([j.agent])[0]; if (!x || j.kind !== 'plant-builder-agent') throw new Error('this is not an agent file'); Object.assign(w, x); draw(); } catch (e) { read(); draw('Could not open: ' + e.message); }
  };
  $('agImp').onclick = () => { read(); $('agOpen').click(); };
  $('agExp').onclick = () => { read(); const x = G.clean([w])[0]; saveFile(x.name.replace(/[^A-Za-z0-9_-]+/g, '_') + '.agent.json', JSON.stringify({ kind: 'plant-builder-agent', agent: x }, null, 1)); };
  $('agNo').onclick = () => d.close();
  $('agDel').onclick = () => { pushUndo(); scene.agents = scene.agents.filter((x) => x.id !== a.id); if (!scene.agents.length) delete scene.agents; AIS.ag = ''; AIS.chat = []; changed(); d.close(); renderAI(true); alertNote('Agent deleted. Undo brings it back.'); };
  $('agOk').onclick = () => {
    read(); if (!a && (scene.agents || []).length >= G.MAX.agents) { draw(`At most ${G.MAX.agents} agents for one plant.`); return; }
    pushUndo(); const list = (scene.agents || []).slice(), k = a ? list.findIndex((x) => x.id === a.id) : -1; if (k >= 0) list[k] = Object.assign({}, w, { id: a.id }); else list.push(Object.assign({}, w, { id: '' }));
    scene.agents = G.clean(list); AIS.ag = (k >= 0 ? scene.agents[k] : scene.agents[scene.agents.length - 1]).id; if (k < 0) AIS.chat = []; changed(); d.close(); renderAI(true);
  };
  draw(); d.showModal();
}
function teachAgent(k) {
  const ag = aiAgent(), m = AIS.chat[k], d = $('dlgTeach'); if (!ag || !m) return;
  $('teT').textContent = 'Teach ' + ag.name; $('teQ').textContent = 'Question: ' + (m.q || ''); $('teA').value = '';
  $('teNo').onclick = () => d.close();
  $('teOk').onclick = () => { const v = $('teA').value.trim(); if (!v) return; pushUndo(); const x = aiAgent(); if (x && PB.AGENTS.teach(x, m.q || '', v)) { changed(); alertNote(x.name + ' uses this from now on.'); } d.close(); renderAI(true); };
  d.showModal(); $('teA').focus();
}
function aiTool(name, inp, ag) {
  const AI = PB.AI;
  if (name === 'project_file') return PB.AGENTS.readFile(ag, inp);
  if (name === 'plc_test_report') return AIS.tests ? { report: AI.report(AIS.tests, sim) } : { report: 'No test was run yet. The user can start it: AI tab, PLC test, Run tests.' };
  if (name === 'plant_state') return AI.snapshot(sim);
  if (name === 'signals') { const f = String(inp.filter || '').toLowerCase(); return PB.allSignals(scene).filter((s) => !f || s.tag.toLowerCase().includes(f) || (s.desc || '').toLowerCase().includes(f)).slice(0, 120).map((s) => ({ tag: s.plc, dir: s.d, type: s.t, addr: (scene.io || {})[s.tag] || '', meaning: s.desc, value: s.d === 'Q' ? sim.Q[s.tag] : sim.I[s.tag] })); }
  if (name === 'tune_loop') { const hold = {}; for (const s of PB.allSignals(scene)) if (s.d === 'Q' && s.t === 'Bool' && sim.Q[s.tag]) hold[s.tag] = true; const r = AI.tune(scene, inp.output, inp.input, { hold }); delete r.trace; return r; }
  if (name === 'electrical') return AI.electrical(scene);
  return { error: 'unknown tool' };
}

const api = { askText, scene: () => scene, sim: () => sim, R: () => R, select: (id) => { sel = id; renderProps(); }, saveFile, copyText, note: alertNote, fileBase, changed, pushUndo,
  rebuild: () => rebuild(), byId, addAsm, saveMine, myMachines, picFor: (cb) => openPic(null, cb), renameRefs, edit: () => { if (mode !== 'edit') setMode('edit'); } };
window.PBAPP = api;

/* ---------- start ---------- */
R = new window.PBRender(svg, { grid: false, hit: true });
buildPalette();
let start = null;
try { const s = localStorage.getItem(KEY); if (s) start = JSON.parse(s); } catch (e) { start = null; }
const pre = window.pbNative && ncfg.auto ? 0 : 14; /* connecting to the PLC at start-up: no demo run first */
try { loadScene(start || clone(presets.bottling), pre); } catch (e) { loadScene(clone(presets.bottling), pre); }
setMode('run');
/* HMI > Siemens TIA Portal > Build screen (Unified): ask the open TIA project for its screen size, then build */
if (window.pbNative && window.pbNative.onMenu) {
  let tiaRun = false;
  window.pbNative.onMenu(async (what) => {
    if (what === 'pic') { openPic(null); return; }
    if (what === 'cds-build' && !tiaRun) {
      tiaRun = true;
      try {
        const spec = window.PBHMI.tiaSpec(scene, 1024, 768), png = await window.PBHMI.specPngs(spec);
        const b = await window.pbNative.codesys({ spec, png, io: 'PlantIO' });
        if (b && b.msg && /starting/.test(b.msg)) alertNote(b.msg); else if (b && !b.ok) tell('CODESYS: ' + (b.error || b.msg));
      } catch (e) { tell('CODESYS: ' + e.message); } finally { tiaRun = false; }
      return;
    }
    if (what === 'tc-build' && !tiaRun) {
      tiaRun = true;
      try {
        alertNote('TwinCAT: building the screen…');
        const spec = window.PBHMI.tiaSpec(scene, 1024, 768), png = await window.PBHMI.specPngs(spec);
        const b = await window.pbNative.twincat({ cmd: 'build', spec, png, io: (ncfg.adsPrefix || 'PlantIO.').replace(/\.$/, '') || 'PlantIO' });
        tell('TwinCAT: ' + (b.ok ? b.msg : 'failed. ' + (b.error || b.msg)) + '\n\nDetails: Help > Connection log');
      } catch (e) { tell('TwinCAT: ' + e.message); } finally { tiaRun = false; }
      return;
    }
    if (what === 'tia-build-classic' && !tiaRun) {
      tiaRun = true;
      try {
        alertNote('TIA Portal: looking for the Comfort/Advanced panel…');
        const plant = clone(scene), name = window.PBHMI.tiaSpec(plant, 1024, 768).screen.name; /* the plant of this moment, whatever is opened meanwhile */
        const a = await window.pbNative.tia({ cmd: 'size_classic', name });
        if (!a.ok) { tell('TIA Portal: ' + (a.error || a.msg)); return; }
        const list = (a.data && a.data.panels) || [], pn = (p) => p.name + (p.w ? ` (${p.w} x ${p.h})` : '');
        let t = list[0], conn = '';
        if (!t) { tell('TIA Portal: no panel found.'); return; }
        if (list.length > 1) {
          const c = await askPick('Which panel?', 'Project ' + a.data.project, [{ key: 'p', label: 'Panel', options: list.map(pn) }], 'Next');
          if (!c) return; t = list.find((p) => pn(p) === c.p) || t;
        }
        if (!t.w) { tell(`TIA Portal: the screen size of ${t.name} is not known. Add one empty screen to this panel in TIA Portal, then try again.`); return; }
        if (t.conns.length > 1 || t.exists) {
          const c = await askPick(`Build ${name} on ${t.name}?`, t.exists ? `The panel already has this screen. It is replaced, with any change you made to it in TIA Portal; the old one is kept as a file in Documents\\Plant Builder\\TIA backup.` : 'The HMI tags of this screen use this connection.',
            t.conns.length > 1 ? [{ key: 'c', label: 'PLC connection', options: t.conns }] : [], 'Build');
          if (!c) return; conn = c.c || '';
        }
        const W = t.w, H = t.h;
        alertNote(`TIA Portal: building the Comfort/Advanced screen (${W} x ${H})…`);
        const spec = window.PBHMI.tiaSpec(plant, W, H), png = await window.PBHMI.specPngs(spec);
        const b = await window.pbNative.tia({ cmd: 'build_classic', spec, png, hmi: t.name, conn });
        tell('TIA Portal: ' + (b.ok ? b.msg : 'failed. ' + (b.error || b.msg)) + '\n\nDetails: Help > Connection log');
      } catch (e) { tell('TIA Portal: ' + e.message); } finally { tiaRun = false; }
      return;
    }
    if (what !== 'tia-build' || tiaRun) return;
    tiaRun = true;
    try {
      alertNote('TIA Portal: connecting to the open project…');
      const a = await window.pbNative.tia({ cmd: 'size' });
      if (!a.ok) { tell('TIA Portal: ' + (a.error || a.msg)); return; }
      const m = /(\d+)x(\d+)/.exec(a.msg || ''), W = m ? +m[1] : 800, H = m ? +m[2] : 480;
      alertNote(`TIA Portal: building the screen (${W} x ${H})…`);
      const spec = window.PBHMI.tiaSpec(scene, W, H);
      const b = await window.pbNative.tia({ cmd: 'build', spec });
      tell('TIA Portal: ' + (b.ok ? b.msg : 'failed. ' + (b.error || b.msg)) + '\n\nDetails: Help > Connection log');
    } catch (e) { tell('TIA Portal: ' + e.message); } finally { tiaRun = false; }
  });
}
/* ---------- Photo to HMI graphic (picture.js): photo -> flat HMI picture -> SVG / PNG / BMP and a Picture element ---------- */
const PIC = { src: null, opt: {}, crop: null, erase: [], over: {}, el: null, last: null, svg: '', t: 0, busy: false };
const picInputs = { pcStyle: 'style', pcBg: 'bg', pcTol: 'tol', pcColors: 'colors', pcDetail: 'detail', pcSmooth: 'smooth', pcOutline: 'outline', pcLines: 'lines', pcSize: 'size' };
const PHOTO_RE = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/;
function picMsg(s) { $('pcMsg').textContent = s; }
function picLoadUrl(url, name) {
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 900 / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k));
      const c = $('pcSrc'); c.width = w; c.height = h; const g = c.getContext('2d'); g.clearRect(0, 0, w, h); g.drawImage(im, 0, 0, w, h);
      PIC.src = g.getImageData(0, 0, w, h); $('pcDrop').hidden = true;
      if (name) $('pcName').value = String(name).replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_ -]/g, '').slice(0, 40) || 'Machine';
      res(true);
    };
    im.onerror = () => { picMsg('This file is not a picture the browser can read (use JPG or PNG).'); res(false); };
    im.src = url;
  });
}
async function picLoadFile(f) {
  if (!f || !/^image\//.test(f.type)) { picMsg('Please choose a JPG or PNG photo.'); return; }
  const url = URL.createObjectURL(f);
  PIC.crop = null; PIC.erase = []; PIC.over = {}; $('pcCrop').hidden = true;
  if (await picLoadUrl(url, f.name)) picRun(true);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function picOpt() {
  const o = {};
  for (const id in picInputs) o[picInputs[id]] = $(id).type === 'range' || $(id).id === 'pcSize' ? +$(id).value : $(id).value;
  o.accent = $('pcAccOn').checked ? $('pcAcc').value : '';
  return o;
}
function picSetOpt(o) {
  for (const id in picInputs) if (o && o[picInputs[id]] != null) $(id).value = o[picInputs[id]];
  $('pcAccOn').checked = !!(o && o.accent); if (o && o.accent && PBPIC.isHex(o.accent)) $('pcAcc').value = o.accent;
}
function picRun(now) {
  clearTimeout(PIC.t);
  PIC.t = setTimeout(() => {
    if (!PIC.src) return;
    const o = Object.assign(picOpt(), { crop: PIC.crop, eraseAt: PIC.erase, colorsOverride: PIC.over.list });
    try {
      const t0 = performance.now(), r = PBPIC.convert(PIC.src, o);
      PIC.last = r; PIC.svg = PBPIC.svgFile(r.pic, 480, $('pcName').value);
      $('pcOut').src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(PIC.svg);
      const used = r.colors.map((c, j) => j).filter((j) => r.counts[j]);
      $('pcSw').innerHTML = '<span class="small mut">Colors (click to change):</span>' + used.map((j) => `<label style="background:${r.colors[j]}" title="${r.colors[j]}"><input type="color" data-j="${j}" value="${r.colors[j]}"></label>`).join('');
      for (const inp of $('pcSw').querySelectorAll('input')) inp.oninput = () => { const L = (PIC.over.list = PIC.over.list || []); L[+inp.dataset.j] = inp.value; picRun(); };
      picMsg(`${r.w} × ${r.h} px traced, ${r.pic.layers.length} colors, SVG ${(PIC.svg.length / 1024).toFixed(0)} KB, ${Math.round(performance.now() - t0)} ms.` +
        (PIC.svg.length > 400000 ? ' Large: use fewer colors, more Simplify or a lower resolution.' : ''));
    } catch (e) { picMsg('Could not convert: ' + e.message); }
  }, now ? 0 : 160);
}
function openPic(el, forAsm) {
  const d = $('dlgPic');
  PIC.forAsm = forAsm || null;
  PIC.el = el && el.type === 'pic' ? el.id : null; PIC.erase = []; PIC.over = {}; PIC.crop = null; $('pcCrop').hidden = true;
  if (el && el.type === 'pic' && typeof el.photo === 'string' && PHOTO_RE.test(el.photo)) {
    const o = el.popt && typeof el.popt === 'object' ? el.popt : {};
    picSetOpt(o); $('pcName').value = String(o.name || el.id).slice(0, 40);
    PIC.crop = o.crop && typeof o.crop === 'object' ? { x: +o.crop.x || 0, y: +o.crop.y || 0, w: +o.crop.w || 0, h: +o.crop.h || 0 } : null;
    PIC.erase = Array.isArray(o.eraseAt) ? o.eraseAt.filter((p) => p && isFinite(p.x) && isFinite(p.y)).map((p) => ({ x: +p.x, y: +p.y })) : [];
    PIC.over = { list: Array.isArray(o.over) ? o.over.map((c) => (PBPIC.isHex(c) ? c : null)) : undefined };
    picLoadUrl(el.photo).then((ok) => { if (ok) { picShowCrop(); picRun(true); } });
  } else if (!PIC.src) { $('pcDrop').hidden = false; $('pcOut').removeAttribute('src'); $('pcSw').innerHTML = ''; picMsg(''); }
  else picRun(true);
  $('pcAdd').textContent = PIC.forAsm ? 'Use as machine body' : PIC.el ? 'Update picture' : 'Add to plant';
  if (!d.open) d.showModal();
}
function picShowCrop() {
  const c = PIC.crop, box = $('pcCrop'), cv = $('pcSrc');
  if (!c || !PIC.src) { box.hidden = true; return; }
  const r = cv.getBoundingClientRect(), pr = $('pcSrcBox').getBoundingClientRect(), k = r.width / cv.width;
  Object.assign(box.style, { left: (r.left - pr.left + c.x * k) + 'px', top: (r.top - pr.top + c.y * k) + 'px', width: (c.w * k) + 'px', height: (c.h * k) + 'px' }); box.hidden = false;
}
(function picWire() {
  $('pcClose').onclick = () => $('dlgPic').close();
  $('pcLoad').onclick = () => $('pcFile').click();
  $('pcFile').onchange = (ev) => { picLoadFile(ev.target.files[0]); ev.target.value = ''; };
  const box = $('pcSrcBox');
  box.addEventListener('dragover', (ev) => ev.preventDefault());
  box.addEventListener('drop', (ev) => { ev.preventDefault(); const f = ev.dataTransfer.files && ev.dataTransfer.files[0]; if (f) picLoadFile(f); });
  document.addEventListener('paste', (ev) => {
    if (!$('dlgPic').open) return;
    for (const it of (ev.clipboardData && ev.clipboardData.items) || []) if (/^image\//.test(it.type)) { picLoadFile(it.getAsFile()); ev.preventDefault(); return; }
  });
  for (const id in picInputs) $(id).addEventListener('input', () => { if (/pcColors|pcBg|pcTol|pcSmooth|pcSize/.test(id)) { PIC.over = {}; PIC.erase = []; } picRun(); });
  $('pcAcc').addEventListener('input', () => { $('pcAccOn').checked = true; picRun(); });
  $('pcAccOn').addEventListener('change', () => picRun());
  $('pcName').addEventListener('change', () => picRun());
  /* frame: drag on the photo */
  const cv = $('pcSrc'); let p0 = null;
  const at = (ev) => { const r = cv.getBoundingClientRect(), k = cv.width / r.width; return { x: PB.clamp((ev.clientX - r.left) * k, 0, cv.width), y: PB.clamp((ev.clientY - r.top) * k, 0, cv.height) }; };
  cv.addEventListener('pointerdown', (ev) => { if (!PIC.src) return; p0 = at(ev); cv.setPointerCapture(ev.pointerId); });
  cv.addEventListener('pointermove', (ev) => { if (!p0) return; const p = at(ev); PIC.crop = { x: Math.min(p0.x, p.x), y: Math.min(p0.y, p.y), w: Math.abs(p.x - p0.x), h: Math.abs(p.y - p0.y) }; picShowCrop(); });
  cv.addEventListener('pointerup', () => { if (!p0) return; p0 = null; if (PIC.crop && (PIC.crop.w < 8 || PIC.crop.h < 8)) PIC.crop = null; picShowCrop(); PIC.erase = []; PIC.over = {}; picRun(true); });
  $('pcReset').onclick = () => { PIC.crop = null; PIC.erase = []; PIC.over = {}; picShowCrop(); picRun(true); };
  /* click on the graphic: remove that part */
  $('pcOut').addEventListener('click', (ev) => {
    if (!PIC.last) return;
    const im = $('pcOut'), r = im.getBoundingClientRect(), p = PIC.last.pic, m = p.outline ? Math.ceil(p.outline.w) + 1 : 1;
    const x = ((ev.clientX - r.left) / r.width * (p.vw + 2 * m) - m) / p.vw, y = ((ev.clientY - r.top) / r.height * (p.vh + 2 * m) - m) / p.vh;
    if (x < 0 || y < 0 || x > 1 || y > 1) return;
    PIC.erase.push({ x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 }); picRun(true);
  });
  $('pcUndo').onclick = () => { if (PIC.erase.length) { PIC.erase.pop(); picRun(true); } };
  const base = () => (String($('pcName').value || 'Machine').trim().replace(/[^A-Za-z0-9_-]+/g, '_') || 'Machine');
  const pngOf = (w) => new Promise((res, rej) => {
    if (!PIC.last) { rej(new Error('No picture yet')); return; }
    const svg = PBPIC.svgFile(PIC.last.pic, w), m = /height="(\d+)"/.exec(svg), h = m ? +m[1] : w, im = new Image();
    im.onload = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(im, 0, 0, w, h); res({ c, g, w, h }); };
    im.onerror = () => rej(new Error('PNG failed')); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
  const blob = (c) => new Promise((res) => c.toBlob(res, 'image/png'));
  const pngW = () => PB.clamp(Math.round(+$('pcPngW').value || 256), 16, 4000);
  $('pcSvg').onclick = () => { if (PIC.last) saveFile(base() + '.svg', new Blob([PBPIC.svgFile(PIC.last.pic, pngW(), $('pcName').value)], { type: 'image/svg+xml' })); };
  $('pcPng').onclick = async () => { try { const r = await pngOf(pngW()); saveFile(base() + '.png', await blob(r.c)); } catch (e) { picMsg(e.message); } };
  $('pcZip').onclick = async () => {
    if (!PIC.last) return;
    if (!window.JSZip) { picMsg('ZIP is not available here (no JSZip). Save SVG and PNG one by one.'); return; }
    try {
      const n = base(), z = new window.JSZip(), w = pngW(), a = await pngOf(w), b = await pngOf(w * 2);
      z.file(n + '.svg', PBPIC.svgFile(PIC.last.pic, w, $('pcName').value));
      z.file(n + '.png', await blob(a.c)); z.file(n + '@2x.png', await blob(b.c));
      z.file(n + '.bmp', PBPIC.bmp24(a.g.getImageData(0, 0, a.w, a.h).data, a.w, a.h));
      z.file('README.txt', PBPIC.README(n));
      saveFile(n + '_HMI_graphic.zip', await z.generateAsync({ type: 'blob' }));
    } catch (e) { picMsg('ZIP failed: ' + e.message); }
  };
  $('pcAdd').onclick = () => {
    if (!PIC.last || !PIC.src) { picMsg('Load a photo first.'); return; }
    if (PIC.forAsm) { const cb = PIC.forAsm; PIC.forAsm = null; $('dlgPic').close(); cb(PBPIC.clean(PIC.last.pic)); return; }
    /* keep the photo (JPEG) and the settings, so the picture can be edited later */
    const cv2 = document.createElement('canvas'); cv2.width = PIC.src.width; cv2.height = PIC.src.height;
    const g2 = cv2.getContext('2d'); g2.fillStyle = '#fff'; g2.fillRect(0, 0, cv2.width, cv2.height); g2.drawImage($('pcSrc'), 0, 0);
    const photo = cv2.toDataURL('image/jpeg', 0.85);
    const popt = Object.assign(picOpt(), { name: $('pcName').value, crop: PIC.crop, eraseAt: PIC.erase, over: PIC.over.list || [] });
    pushUndo();
    let el = PIC.el && byId(PIC.el);
    if (!el) { if (mode !== 'edit') setMode('edit'); const c = viewCenter(); el = PB.make(scene, 'pic', snap(c.x), snap(c.y), {}); scene.els.push(el); }
    el.pic = PBPIC.clean(PIC.last.pic); el.photo = photo; el.popt = popt;
    if (!el.w || !PIC.el) el.w = Math.round(PB.clamp(PIC.last.w * 0.6, 60, 400));
    sel = el.id; rebuild(); changed(); $('dlgPic').close();
    alertNote(`Picture ${el.id} ${PIC.el ? 'updated' : 'added'}. It goes into the HMI screens too.`);
  };
})();

window.addEventListener('resize', () => { if (Math.abs(zoom - 1) < 2) fit(); });
requestAnimationFrame(frame);
})();

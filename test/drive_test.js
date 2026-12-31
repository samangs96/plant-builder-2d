// Node checks for motors with drives, servo axes and conveyors on a frequency converter.
require('../src/core.js');
const PB = globalThis.PB;
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } else console.log('ok  ', m); };
const mk = (els) => ({ name: 't', w: 1400, h: 800, els, names: {} });
const run = (sim, s, f) => { for (let i = 0; i < s * 60; i++) { if (f) f(sim); sim.step(1 / 60); } };
const I = (sim, t) => sim.I[t];

{ // VFD: ramps to the set point, reports speed, current and temperature, stops, faults and resets
  const sim = new PB.Sim(mk([{ id: 'MOT1', type: 'drive', x: 300, y: 300, drive: 'vfd', ctl: 'slvc', rpm: 1500, amps: 10, ramp: 2, load: 60, mon: true, enc: true, ppr: 1000, wear: 'none', tool: 'fan', label: 'M' }]), 3);
  sim.mode = 'plc';
  const sig = PB.sigs(sim.scene.els[0]).map((s) => s.n).join(',');
  ok(sig === 'Run,Reset,Speed,Ready,Running,Fault,Code,SpdAct,Current,Temp,Vib,TrqAct,Enc', 'VFD signals: ' + sig);
  sim.Q.MOT1_Run = true; sim.Q.MOT1_Speed = 13824;
  run(sim, 0.5); const half = I(sim, 'MOT1_SpdAct');
  ok(half > 3000 && half < 10000, 'VFD ramps (0.5 s: ' + half + ')');
  run(sim, 2.5);
  ok(Math.abs(I(sim, 'MOT1_SpdAct') - 13824) < 50, 'VFD at 50 % set point: ' + I(sim, 'MOT1_SpdAct'));
  ok(I(sim, 'MOT1_Running') && I(sim, 'MOT1_Ready') && !I(sim, 'MOT1_Fault'), 'running, ready, no fault');
  const enc0 = I(sim, 'MOT1_Enc'); run(sim, 1); const de = I(sim, 'MOT1_Enc') - enc0;
  ok(Math.abs(de - 750 / 60 * 4000) < 400, 'encoder counts 4x ppr at 750 rpm: ' + de + ' per s');
  ok(I(sim, 'MOT1_Current') > 40 && I(sim, 'MOT1_Current') < 100, 'current in 0.1 A: ' + I(sim, 'MOT1_Current'));
  run(sim, 200);
  ok(I(sim, 'MOT1_Temp') > 30 && I(sim, 'MOT1_Temp') < 90, 'winding temperature settles: ' + I(sim, 'MOT1_Temp') + ' °C');
  sim.Q.MOT1_Run = false; run(sim, 3);
  ok(I(sim, 'MOT1_SpdAct') === 0 && !I(sim, 'MOT1_Running'), 'stops when Run = 0');
}
{ // bearing wear: vibration rises, then a bearing fault (code 3) that a reset does not clear
  const sim = new PB.Sim(mk([{ id: 'MOT1', type: 'drive', x: 300, y: 300, drive: 'vfd', rpm: 1450, amps: 7.5, ramp: 1, load: 60, mon: true, wear: 'bearing' }]), 3);
  sim.mode = 'plc'; sim.Q.MOT1_Run = true; sim.Q.MOT1_Speed = 27648;
  run(sim, 10); const v0 = I(sim, 'MOT1_Vib');
  run(sim, 200); const v1 = I(sim, 'MOT1_Vib');
  ok(v1 > v0 * 2 && v1 > 71, 'vibration rises with wear: ' + v0 + ' -> ' + v1 + ' (0.1 mm/s)');
  run(sim, 120);
  ok(I(sim, 'MOT1_Fault') && I(sim, 'MOT1_Code') === 3, 'bearing fault code 3');
  sim.Q.MOT1_Reset = true; run(sim, 0.1); sim.Q.MOT1_Reset = false; run(sim, 0.1);
  ok(I(sim, 'MOT1_Fault'), 'a broken bearing stays faulted after reset');
}
{ // overload: overtemperature trip, cools down, reset clears it
  const sim = new PB.Sim(mk([{ id: 'MOT1', type: 'drive', x: 300, y: 300, drive: 'vfd', rpm: 1450, amps: 7.5, ramp: 1, load: 100, mon: true, wear: 'overload' }]), 3);
  sim.mode = 'plc'; sim.Q.MOT1_Run = true; sim.Q.MOT1_Speed = 27648;
  run(sim, 600, (s) => { if (s.I.MOT1_Fault) s.Q.MOT1_Run = false; });
  ok(I(sim, 'MOT1_Code') === 2 || I(sim, 'MOT1_Code') === 1, 'overload trips (code ' + I(sim, 'MOT1_Code') + ')');
  run(sim, 600); sim.Q.MOT1_Reset = true; run(sim, 0.1); sim.Q.MOT1_Reset = false; run(sim, 0.1);
  ok(!I(sim, 'MOT1_Fault'), 'reset after cooling clears the fault');
}
{ // control modes: V/f slips with the load, vector control holds the speed, torque control follows TrqSet
  const mot = (ctl, extra) => Object.assign({ id: 'MOT1', type: 'drive', x: 300, y: 300, drive: 'vfd', ctl, rpm: 1450, amps: 10, ramp: 1, load: 100, mon: true, tool: 'pulley', label: 'M' }, extra || {});
  const at = (ctl, extra, f) => { const sim = new PB.Sim(mk([mot(ctl, extra)]), 3); sim.mode = 'plc'; sim.Q.MOT1_Run = true; sim.Q.MOT1_Speed = 27648; if (f) f(sim); run(sim, 4); return sim; };
  const vf = at('vf'), sl = at('slvc'), vc = at('vc', { enc: true });
  const sv = I(vf, 'MOT1_SpdAct'), ss = I(sl, 'MOT1_SpdAct'), sc = I(vc, 'MOT1_SpdAct');
  ok(sv < 27648 * 0.985 && sv > 27648 * 0.95, 'V/f: speed drops about 3 % at rated load: ' + sv);
  ok(ss > 27648 * 0.99 && ss < sc + 1, 'sensorless vector: almost exact: ' + ss);
  ok(Math.abs(sc - 27648) <= 3, 'vector with encoder: exact: ' + sc);
  ok(Math.abs(I(vc, 'MOT1_TrqAct') - 1000) < 30, 'TrqAct 100 % at rated load: ' + I(vc, 'MOT1_TrqAct'));
  /* a load step: V/f sags more and recovers slower than vector control */
  const step = (ctl, extra) => { const sim = at(ctl, extra); sim.scene.els[0].load = 150; let lo = 1e9; run(sim, 1, (x) => { lo = Math.min(lo, x.I.MOT1_SpdAct); }); return { lo, end: x0(sim) }; }, x0 = (sim) => sim.I.MOT1_SpdAct;
  const a = step('vf'), b = step('vc', { enc: true });
  ok(a.lo < b.lo - 200 && Math.abs(b.end - 27648) <= 3, `load step 100 -> 150 %: V/f down to ${a.lo}, vector down to ${b.lo}, back to ${b.end}`);
  /* torque control: the speed rises until the speed limit; with a light load the limit holds it */
  const t = at('trq', { load: 20, tool: 'pulley' }, (x) => { x.Q.MOT1_TrqSet = 600; x.Q.MOT1_Speed = 13824; });
  ok(Math.abs(I(t, 'MOT1_SpdAct') - 13824) < 60, 'torque control: held at the 50 % speed limit: ' + I(t, 'MOT1_SpdAct'));
  const t2 = at('trq', { load: 80, tool: 'fan' }, (x) => { x.Q.MOT1_TrqSet = 500; });
  const s2 = I(t2, 'MOT1_SpdAct');
  ok(s2 > 27648 * 0.6 && s2 < 27648 * 0.85 && Math.abs(I(t2, 'MOT1_TrqAct') - 500) < 10, 'torque 50 % on a fan load: the fan finds its own speed ' + s2 + ', TrqAct ' + I(t2, 'MOT1_TrqAct'));
  ok(PB.sigs(mot('trq')).some((x) => x.n === 'TrqSet') && !PB.sigs(mot('vf')).some((x) => x.n === 'TrqSet'), 'TrqSet only in torque control');
  /* the PLC picks the mode */
  const p = at('plc', { enc: true }, (x) => { x.Q.MOT1_Mode = 0; });
  const p0 = I(p, 'MOT1_SpdAct'); p.Q.MOT1_Mode = 2; run(p, 2);
  ok(p0 < 27648 * 0.985 && Math.abs(I(p, 'MOT1_SpdAct') - 27648) <= 3, `Mode 0 (V/f) ${p0}, Mode 2 (vector) ${I(p, 'MOT1_SpdAct')}`);
  /* vector control with an encoder that fails: fault 4, a reset does not clear it */
  const e = at('vc', { enc: true, wear: 'encoder', load: 50 }); run(e, 62);
  ok(I(e, 'MOT1_Fault') && I(e, 'MOT1_Code') === 4, 'encoder failure in vector control: fault 4');
  e.Q.MOT1_Reset = true; run(e, 0.1); e.Q.MOT1_Reset = false; run(e, 0.1);
  ok(I(e, 'MOT1_Code') === 4, 'fault 4 stays while the encoder is broken');
  /* V/f with a load above the pull-out torque: the motor stalls on the current limit and trips with overcurrent */
  const st = at('vf', { load: 240 }); run(st, 3);
  ok(I(st, 'MOT1_Code') === 1, 'V/f stall at 240 % load: overcurrent fault (code ' + I(st, 'MOT1_Code') + ')');
  const vs = at('vc', { enc: true, load: 180 });
  ok(Math.abs(I(vs, 'MOT1_SpdAct') - 27648) <= 3 && !I(vs, 'MOT1_Fault'), 'vector control carries 180 % load: ' + I(vs, 'MOT1_SpdAct'));
  /* checks from the review (Antigravity): long steps, low speed, reverse, braking, Mode switch after fault 4 */
  const runS = (sim, secs, h) => { for (let i = 0; i < secs / h; i++) sim.step(h); };
  { const d2 = new PB.Sim(mk([{ id: 'MOT1', type: 'drive', x: 0, y: 0, drive: 'dol', rpm: 1450, amps: 10, load: 60, mon: true, tool: 'none' }]), 3);
    d2.mode = 'plc'; d2.Q.MOT1_Run = true; runS(d2, 3, 0.05); const a1 = d2.I.MOT1_TrqAct === undefined ? 0 : 0; const s1 = d2.es.MOT1.spd; runS(d2, 0.05, 0.05); const s2 = d2.es.MOT1.spd;
    ok(Math.abs(s1 - s2) < 0.002 && s1 > 0.95 && s1 < 1, 'DOL steady with 50 ms steps: ' + s1.toFixed(4) + ' -> ' + s2.toFixed(4) + a1); }
  { const lo = at('vf', { load: 150, ramp: 2 }, (x) => { x.Q.MOT1_Speed = 300; }); let neg = false; run(lo, 2, (x) => { if (x.es.MOT1.spd < -1e-6) neg = true; });
    ok(!neg && lo.es.MOT1.spd >= 0, 'V/f at 1 % speed with a heavy load does not run backwards'); }
  { const rv = at('trq', { rev: true, load: 20 }, (x) => { x.Q.MOT1_TrqSet = 800; x.Q.MOT1_Speed = 20000; }); let jump = 0, last = rv.es.MOT1.spd;
    rv.Q.MOT1_Rev = true; run(rv, 4, (x) => { jump = Math.max(jump, Math.abs(x.es.MOT1.spd - last)); last = x.es.MOT1.spd; });
    ok(jump < 0.05 && rv.I.MOT1_SpdAct > 19000 && rv.es.MOT1.spd < 0, `torque control reverses smoothly (largest step ${jump.toFixed(3)}), now at ${rv.I.MOT1_SpdAct} backwards`); }
  { const br = at('vc', { enc: true, load: 5, tool: 'pulley', ramp: 0.5 }); br.Q.MOT1_Run = false; let t = 0; run(br, 6, (x) => { if (x.es.MOT1.spd > 0.02) t += 1 / 60; });
    ok(t > 1 && t < 4, 'no brake resistor: a light load stops in ' + t.toFixed(1) + ' s instead of the 0.5 s ramp');
    const bk = at('vc', { enc: true, load: 5, tool: 'pulley', ramp: 0.5, brake: true }); bk.Q.MOT1_Run = false; let t2 = 0; run(bk, 6, (x) => { if (x.es.MOT1.spd > 0.02) t2 += 1 / 60; });
    ok(t2 < 0.8, 'with a brake resistor it follows the ramp: ' + t2.toFixed(2) + ' s'); }
  { const m = at('plc', { enc: true, wear: 'encoder', load: 50 }, (x) => { x.Q.MOT1_Mode = 2; }); run(m, 62);
    ok(m.I.MOT1_Code === 4, 'Mode 2 with a broken encoder: fault 4');
    m.Q.MOT1_Mode = 1; m.Q.MOT1_Reset = true; run(m, 0.1); m.Q.MOT1_Reset = false; run(m, 3);
    ok(!m.I.MOT1_Fault && m.I.MOT1_SpdAct > 27000, 'switched to Mode 1 (sensorless), reset: runs again at ' + m.I.MOT1_SpdAct); }
  /* a contactor start takes several times the rated current */
  const d = new PB.Sim(mk([{ id: 'MOT1', type: 'drive', x: 300, y: 300, drive: 'dol', rpm: 1450, amps: 10, load: 60, mon: true, tool: 'fan' }]), 3);
  d.mode = 'plc'; d.Q.MOT1_Run = true; let pk = 0; run(d, 3, (x) => { pk = Math.max(pk, x.I.MOT1_Current); });
  ok(pk > 400 && !I(d, 'MOT1_Trip') && I(d, 'MOT1_Current') < 150, 'DOL start current peak ' + pk / 10 + ' A, running ' + I(d, 'MOT1_Current') / 10 + ' A, no trip');
}
{ // DOL starter
  const sim = new PB.Sim(mk([{ id: 'MOT1', type: 'drive', x: 300, y: 300, drive: 'dol', rev: true, rpm: 1450, amps: 7.5, load: 60, mon: false }]), 3);
  sim.mode = 'plc';
  ok(PB.sigs(sim.scene.els[0]).map((s) => s.n).join(',') === 'Run,Rev,Reset,FB,Trip', 'DOL signals');
  sim.Q.MOT1_Run = true; run(sim, 1);
  ok(I(sim, 'MOT1_FB') && !I(sim, 'MOT1_Trip'), 'DOL runs with feedback');
}
{ // servo axis: needs homing, moves with a trapezoid, InPos, limits and the jam fault
  const sim = new PB.Sim(mk([{ id: 'AX1', type: 'axis', x: 200, y: 200, a: 0, len: 400, vmax: 200, acc: 1000, jog: true, enc: true, ppmm: 100, fault: 'none' }]), 3);
  sim.mode = 'plc'; const Q = sim.Q;
  Q.AX1_Enable = true; run(sim, 0.1);
  ok(I(sim, 'AX1_Ready') && !I(sim, 'AX1_Homed'), 'enabled, not homed');
  Q.AX1_PosSet = 30000; Q.AX1_Start = true; run(sim, 0.1); Q.AX1_Start = false; run(sim, 0.1);
  ok(I(sim, 'AX1_Fault') && I(sim, 'AX1_Code') === 2, 'start without homing: fault 2');
  Q.AX1_Reset = true; run(sim, 0.1); Q.AX1_Reset = false;
  Q.AX1_Home = true; run(sim, 0.1); Q.AX1_Home = false; run(sim, 5);
  ok(I(sim, 'AX1_Homed') && I(sim, 'AX1_PosAct') === 0, 'homed at 0');
  const e0 = I(sim, 'AX1_Enc');
  Q.AX1_Start = true; run(sim, 0.05); Q.AX1_Start = false;
  run(sim, 0.5); ok(I(sim, 'AX1_Busy') && I(sim, 'AX1_VelAct') > 100, 'moving: ' + I(sim, 'AX1_VelAct') + ' mm/s');
  run(sim, 2.5);
  ok(I(sim, 'AX1_InPos') && I(sim, 'AX1_PosAct') === 30000 && !I(sim, 'AX1_Busy'), 'in position at 300.00 mm: ' + I(sim, 'AX1_PosAct'));
  ok(Math.abs(I(sim, 'AX1_Enc') - e0 - 30000) < 2, 'encoder 100 counts/mm: ' + (I(sim, 'AX1_Enc') - e0) + ' for 300 mm');
  Q.AX1_PosSet = 50000; Q.AX1_Start = true; run(sim, 0.05); Q.AX1_Start = false; run(sim, 0.1);
  ok(I(sim, 'AX1_Code') === 1, 'target outside the stroke: fault 1');
  Q.AX1_Reset = true; run(sim, 0.05); Q.AX1_Reset = false; Q.AX1_JogP = true; run(sim, 5); Q.AX1_JogP = false; run(sim, 0.5);
  ok(I(sim, 'AX1_PosAct') === 40000, 'jog stops at the soft limit: ' + I(sim, 'AX1_PosAct'));
  const j = new PB.Sim(mk([{ id: 'AX1', type: 'axis', x: 200, y: 200, a: 0, len: 400, vmax: 200, acc: 1000, fault: 'jam' }]), 3);
  j.mode = 'plc'; j.Q.AX1_Enable = true; j.Q.AX1_Home = true; run(j, 0.05); j.Q.AX1_Home = false; run(j, 4);
  j.Q.AX1_PosSet = 35000; j.Q.AX1_Start = true; run(j, 0.05); j.Q.AX1_Start = false; run(j, 5);
  ok(j.I.AX1_Code === 3 && Math.abs(j.I.AX1_PosAct - 24000) < 50, 'jam: following error at 240 mm (' + j.I.AX1_PosAct + ')');
}
{ // built-in logic runs both
  const sim = new PB.Sim(mk([{ id: 'MOT1', type: 'drive', x: 300, y: 300, drive: 'vfd', ctl: 'slvc', rpm: 1450, amps: 7.5, ramp: 1, load: 60, mon: true, dsp: 75 },
    { id: 'AX1', type: 'axis', x: 200, y: 500, a: 0, len: 400, vmax: 250, acc: 1000 }]), 3);
  const seen = new Set(); run(sim, 12, (s) => seen.add(Math.round(s.I.AX1_PosAct / 1000)));
  ok(Math.abs(sim.I.MOT1_SpdAct - 20736) < 120, 'demo: motor at 75 % (sensorless vector, 0.4 % error at load): ' + sim.I.MOT1_SpdAct);
  ok(seen.has(8) && seen.has(32), 'demo: axis moves between 80 mm and 320 mm');
}
{ // conveyor on a frequency converter: products move at the set speed
  const els = [{ id: 'SRC1', type: 'src', x: 100, y: 300, prod: 'bottle', every: 1, bad: 0, ctl: 'auto' },
    { id: 'CV1', type: 'conv', x: 100, y: 300, a: 0, len: 600, speed: 80, bw: 40, drv: 'vfd' }];
  const sim = new PB.Sim(mk(els), 3); sim.mode = 'plc';
  ok(PB.sigs(els[1]).map((s) => s.n).join(',') === 'Run,Speed,SpdAct', 'VFD conveyor signals');
  sim.Q.CV1_Run = true; sim.Q.CV1_Speed = 13824; run(sim, 3);
  const p = sim.prods[0]; const x0 = p.x; run(sim, 2);
  ok(Math.abs((p.x - x0) / 2 - 40) < 2, 'belt at 50 %: ' + ((p.x - x0) / 2).toFixed(1) + ' px/s');
  ok(Math.abs(sim.I.CV1_SpdAct - 13824) < 50, 'SpdAct of the belt');
}
{ // no element type may have two signals with the same name (an output and an input both called Count, say)
  for (const t of Object.keys(PB.CAT)) {
    const el = Object.assign({ id: 'X1', type: t, x: 0, y: 0 }, JSON.parse(JSON.stringify(PB.CAT[t].def || {})));
    for (const v of [{}, { drive: 'dol', rev: true }, { drv: 'vfd', enc: true }, { mon: true, enc: true }]) {
      let names; try { names = PB.sigs(Object.assign({}, el, v)).map((s) => s.n); } catch (e) { continue; }
      const dup = names.filter((n, i) => names.indexOf(n) !== i);
      if (dup.length) ok(false, `${t}: duplicate signal ${dup.join(',')}`);
    }
  }
  ok(true, 'no duplicate signal names in any element type');
}
console.log(fail ? `${fail} drive check(s) FAILED` : 'all drive checks passed');
process.exit(fail ? 1 : 0);

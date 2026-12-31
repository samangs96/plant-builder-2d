// Node checks for motors with drives, servo axes and conveyors on a frequency converter.
require('../src/core.js');
const PB = globalThis.PB;
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } else console.log('ok  ', m); };
const mk = (els) => ({ name: 't', w: 1400, h: 800, els, names: {} });
const run = (sim, s, f) => { for (let i = 0; i < s * 60; i++) { if (f) f(sim); sim.step(1 / 60); } };
const I = (sim, t) => sim.I[t];

{ // VFD: ramps to the set point, reports speed, current and temperature, stops, faults and resets
  const sim = new PB.Sim(mk([{ id: 'MOT1', type: 'drive', x: 300, y: 300, drive: 'vfd', rpm: 1500, amps: 10, ramp: 2, load: 60, mon: true, enc: true, ppr: 1000, wear: 'none', tool: 'fan', label: 'M' }]), 3);
  sim.mode = 'plc';
  const sig = PB.sigs(sim.scene.els[0]).map((s) => s.n).join(',');
  ok(sig === 'Run,Reset,Speed,Ready,Running,Fault,Code,SpdAct,Current,Temp,Vib,Enc', 'VFD signals: ' + sig);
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
  const sim = new PB.Sim(mk([{ id: 'MOT1', type: 'drive', x: 300, y: 300, drive: 'vfd', rpm: 1450, amps: 7.5, ramp: 1, load: 60, mon: true, dsp: 75 },
    { id: 'AX1', type: 'axis', x: 200, y: 500, a: 0, len: 400, vmax: 250, acc: 1000 }]), 3);
  const seen = new Set(); run(sim, 12, (s) => seen.add(Math.round(s.I.AX1_PosAct / 1000)));
  ok(Math.abs(sim.I.MOT1_SpdAct - 20736) < 50, 'demo: motor at 75 %');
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

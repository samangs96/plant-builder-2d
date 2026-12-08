// Node checks for the simulation core: run each preset with the built-in logic and check the flow.
require('../src/core.js'); require('../src/presets.js');
const PB = globalThis.PB, P = globalThis.PB_PRESETS;
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } else console.log('ok  ', m); };

function run(name, secs) {
  const sc = JSON.parse(JSON.stringify(P[name]));
  const sim = new PB.Sim(sc, 3);
  const stages = {};
  let nan = false;
  const dt = 1 / 60;
  for (let i = 0; i < secs * 60; i++) {
    sim.step(dt);
    for (const p of sim.prods) if (!isFinite(p.x) || !isFinite(p.y)) nan = true;
  }
  for (const p of sim.prods) stages[p.st] = (stages[p.st] || 0) + 1;
  return { sim, stages, nan };
}

{ // links and attachments
  const sc = JSON.parse(JSON.stringify(P.bottling));
  const A = PB.analyze(sc);
  const L = Object.fromEntries(A.lanes.map(l => [l.id, l]));
  ok(L.CV1.next && L.CV1.next.lane.id === 'CV2', 'CV1 feeds CV2');
  ok(L.CV2.next && L.CV2.next.lane.id === 'CU1', 'CV2 feeds curve CU1');
  ok(L.CU1.next && L.CU1.next.lane.id === 'CV3', 'CU1 feeds CV3');
  ok(L.CV3.next && L.CV3.next.lane.id === 'CU2', 'CV3 feeds CU2');
  ok(L.CU2.next && L.CU2.next.lane.id === 'CV4', 'CU2 feeds CV4');
  ok(!L.CV4.next && L.CV4.sink && L.CV4.sink.id === 'EX1', 'CV4 ends in EX1');
  ok(L.CV1.src && L.CV1.src.id === 'SRC1', 'SRC1 feeds CV1');
  ok(A.att.FIL1 && A.att.FIL1.lane.id === 'CV1' && Math.abs(A.att.FIL1.s - 210) < 1, 'FIL1 on CV1 at s=210');
  ok(A.att.LAB1 && A.att.LAB1.lane.id === 'CV3', 'LAB1 on vertical CV3');
  const e = L.CU1.p.end; ok(Math.abs(e.x - 820) < 0.01 && Math.abs(e.y - 360) < 0.01, 'curve CU1 ends at 820,360');
  const e2 = L.CU2.p.end; ok(Math.abs(e2.x - 880) < 0.01 && Math.abs(e2.y - 620) < 0.01, 'curve CU2 ends at 880,620');
  const pr = L.CU1.p.proj({ x: 802, y: 318 }); ok(pr.d < 1 && pr.s > 40 && pr.s < 55, 'curve projection works: s=' + pr.s.toFixed(1));
}
{ // bottling: products filled, capped, labeled, bad ones rejected
  const { sim, stages, nan } = run('bottling', 150);
  console.log('   bottling stats', sim.stats, 'on belts by stage', stages, 'TK1', sim.es.TK1.vol.toFixed(1));
  ok(!nan, 'no NaN positions');
  ok(sim.stats.out >= 25, 'bottles reach the exit: ' + sim.stats.out);
  ok(sim.stats.rej >= 2, 'bad bottles rejected: ' + sim.stats.rej);
  ok(sim.es.TK1.vol > 20 && sim.es.TK1.vol <= 300, 'product tank kept between limits by XV1');
  let wrong = 0; for (const p of sim.prods) if (p.lane && p.lane.id === 'CV4' && p.s > 240 && p.st !== 5) wrong++;
  ok(wrong === 0, 'every bottle past the pusher is labeled');
  // overlap check
  let overlap = 0;
  for (const L of sim.lanes) { const a = L.prods.slice().sort((x, y) => x.s - y.s); for (let i = 1; i < a.length; i++) if (a[i].s - a[i - 1].s < 12) overlap++; }
  ok(overlap === 0, 'no overlapping products');
}
{ // exit counts only fully processed bottles
  const sc = JSON.parse(JSON.stringify(P.bottling));
  const sim = new PB.Sim(sc, 3);
  const seen = []; const orig = sim.step.bind(sim);
  for (let i = 0; i < 120 * 60; i++) { const before = new Map(sim.prods.map(p => [p.id, p])); sim.step(1 / 60); const now = new Set(sim.prods.map(p => p.id)); for (const [id, p] of before) if (!now.has(id) && p.mode === 'lane') seen.push(p.st); }
  ok(seen.length > 0 && seen.every(s => s === 5), 'bottles leaving at the exit are labeled: ' + seen.length);
}
{ // packaging and tanks presets run
  const a = run('packaging', 120); console.log('   packaging', a.sim.stats, a.stages);
  ok(!a.nan && a.sim.stats.out >= 20, 'packaging lines deliver: ' + a.sim.stats.out);
  const b = run('tanks', 120); console.log('   tanks', b.sim.stats, 'levels', ['TK1', 'TK2', 'TK3'].map(t => (b.sim.tankFrac(t) * 100).toFixed(0) + '%').join(' '));
  ok(!b.nan && b.sim.stats.out >= 10, 'drum line delivers: ' + b.sim.stats.out);
  ok(['TK1', 'TK2', 'TK3'].every(t => b.sim.tankFrac(t) > 0.02 && b.sim.tankFrac(t) <= 1), 'tank levels stay in range');
}
{ // manual mode: nothing runs until the PLC (or user) sets outputs
  const sc = JSON.parse(JSON.stringify(P.bottling));
  const sim = new PB.Sim(sc, 3); sim.mode = 'manual';
  for (let i = 0; i < 600; i++) sim.step(1 / 60);
  const moved = sim.prods.some(p => p.s > 1);
  ok(!moved, 'manual mode: conveyors stand still with outputs off');
  sim.setQ('CV1_Run', true); for (let i = 0; i < 300; i++) sim.step(1 / 60);
  ok(sim.prods.some(p => p.s > 100), 'manual mode: CV1_Run moves the product');
  ok(sim.I.PE1_Out === false || sim.I.PE1_Out === true, 'photo-eye signal is boolean');
  const sigs = PB.allSignals(sc).map(s => s.tag);
  ok(sigs.includes('FIL1_Fill') && sigs.includes('CAP1_Dn') && sigs.includes('PSH1_Bad') && sigs.includes('TK1_Lvl'), 'signal list has station and tank tags');
}
{ // panel stop and e-stop
  const sc = JSON.parse(JSON.stringify(P.bottling));
  const sim = new PB.Sim(sc, 3);
  for (let i = 0; i < 300; i++) sim.step(1 / 60);
  sim.press('OP1', 'EStop', true); for (let i = 0; i < 60; i++) sim.step(1 / 60);
  ok(sim.Q.CV1_Run === false && sim.Q.LT1_R === true && sim.I.OP1_EStop === false, 'e-stop stops the line, red lamp on');
  sim.press('OP1', 'EStop', true); sim.press('OP1', 'Start', true); sim.step(1 / 60); sim.press('OP1', 'Start', false);
  for (let i = 0; i < 30; i++) sim.step(1 / 60);
  ok(sim.Q.CV1_Run === true && sim.Q.LT1_G === true, 'start restarts the line');
}
{ // robot cell: palletizing, pick and place, assembly
  const { sim, stages, nan } = run('robots', 150);
  const e = sim.es;
  console.log('   robots', sim.stats, 'RB1', e.RB1.u.toFixed(2), 'RB2', e.RB2.u.toFixed(2), 'RB3', e.RB3.u.toFixed(2));
  ok(!nan, 'robot cell: no NaN');
  ok(sim.att.RB1 && sim.att.RB1.from && sim.att.RB1.from.id === 'CV1' && sim.att.RB1.lane.id === 'CV2', 'RB1 picks from CV1 and places on CV2');
  ok(sim.att.RB3 && sim.att.RB3.lane.id === 'CV4', 'RB3 assembles on CV4');
  const pose = PB.robotPose(sim.byId.RB1, sim.att.RB1, 0.4, true);
  ok(pose.reachOk, 'RB1 reaches pick and place points');
  ok(sim.stats.out >= 10, 'products leave the robot cell: ' + sim.stats.out);
  let caps = 0, bad = 0; for (const p of sim.prods) if (p.lane && p.lane.id === 'CV4' && p.s > sim.att.RB3.s + 30) { if (p.st >= 4) caps++; else bad++; }
  ok(bad === 0, 'every bottle past RB3 has its cap (' + caps + ')');
  let full = 0; for (const p of sim.prods) if (p.t === 'pallet' && p.lane && p.lane.id === 'CV2' && p.s > sim.att.RB1.s + 40 && p.st >= 3) full++;
  const exits = sim.es.EX1.n;
  ok(exits >= 1 || full >= 1, 'palletized pallets move on (exit ' + exits + ', loaded on belt ' + full + ')');
  ok(sim.sig.some(s => s.tag === 'RB1_Stop') && !sim.sig.some(s => s.tag === 'RB2_Stop'), 'stopper signal only for palletize/assemble robots');
}
{ // sensors: what each type sees, analog values, NC, faults, camera, tank level
  const { sim } = run('sensors', 90);
  const tags = new Set(sim.sig.map((x) => x.tag));
  ok(['PE1_Out', 'PX1_Out', 'PX2_Out', 'DS1_Out', 'DS1_Val', 'DS2_Val', 'CAM1_OK', 'CAM1_NOK', 'CAM1_Code', 'CAM1_Ready', 'WS1_Out', 'WS1_W'].every((t) => tags.has(t)), 'sensor signals exist');
  ok(!tags.has('DS2_Out') && !tags.has('CAM1_Trig'), 'analog-only sensor has no Out, own-trigger camera has no Trig');
  ok(sim.sig.find((x) => x.tag === 'DS1_Val').t === 'Int' && sim.sig.find((x) => x.tag === 'WS1_W').t === 'Int', 'analog values are Int');
  ok(sim.stats.out >= 10, 'products leave the sensor line: ' + sim.stats.out + ', rejected ' + sim.stats.rej);
  ok(sim.att.DS2 && sim.att.DS2.tank && sim.att.DS2.tank.id === 'TK1', 'DS2 sits on tank TK1');
  // a fresh sim to place products by hand
  const sc = JSON.parse(JSON.stringify(P.sensors)); const s2 = new PB.Sim(sc, 3); s2.mode = 'manual';
  const put = (lane, sx, t, st, bad) => { const L = s2.laneById[lane]; const p = { id: s2.nid++, t, st, fill: st >= 3 ? 1 : st / 3, prog: 0, bad: !!bad, lane: L, s: sx, mode: 'lane', x: 0, y: 0 }; s2.place(p); L.prods.push(p); s2.prods.push(p); return p; };
  const at = (id) => s2.att[id].s, I = () => { s2.step(1 / 60); return s2.I; };
  let v = I(); ok(!v.PX1_Out && !v.PX2_Out && !v.PE1_Out, 'nothing seen on empty belts');
  ok(v.PE2_Out === true, 'PE2 is NC: 1 while nothing is seen');
  ok(v.DS1_Val === Math.round(400 / 600 * 27648), 'DS1 sees the belt at 400 mm: ' + v.DS1_Val);
  const glass = put('CV2', at('PX1'), 'bottle', 3); v = I();
  ok(!v.PX1_Out, 'inductive does not see an open glass bottle');
  glass.st = 4; v = I(); ok(v.PX1_Out, 'inductive sees the metal cap');
  put('CV3', at('PX2'), 'bottle', 0); v = I(); ok(v.PX2_Out, 'capacitive sees an empty bottle');
  put('CV3', at('DS1'), 'bottle', 3); v = I();
  ok(v.DS1_Val === Math.round((400 - 46 * PB.MM) / 600 * 27648) && v.DS1_Out, 'DS1 measures 216 mm over a bottle and switches: ' + v.DS1_Val);
  put('CV2', at('WS1'), 'bottle', 5); v = I();
  const g = s2.es.WS1.g; ok(g > 850 && g < 862 && v.WS1_Out, 'WS1 weighs a full labeled bottle at about 856 g: ' + g.toFixed(1));
  put('CV4', at('PE2'), 'bottle', 5); v = I(); ok(v.PE2_Out === false, 'NC photo-eye goes to 0 with a product');
  // camera: one good, then one bad
  const good = put('CV4', at('CAM1'), 'bottle', 5, false);
  for (let i = 0; i < 20; i++) v = I();
  ok(v.CAM1_OK && !v.CAM1_NOK && v.CAM1_Code === 15 && v.CAM1_Ready, 'camera passes a good bottle, code 15');
  s2.laneById.CV4.prods.splice(s2.laneById.CV4.prods.indexOf(good), 1); s2.prods.splice(s2.prods.indexOf(good), 1);
  put('CV4', at('CAM1'), 'bottle', 5, true);
  v = I(); ok(!v.CAM1_Ready, 'camera busy while inspecting');
  for (let i = 0; i < 20; i++) v = I();
  ok(!v.CAM1_OK && v.CAM1_NOK, 'camera rejects a defective bottle');
  // faults
  s2.byId.WS1.fault = 'zero'; v = I(); ok(v.WS1_W === 32767 && v.WS1_Out === false, 'wire break: analog 7FFF, digital 0');
  s2.byId.WS1.fault = 'one'; v = I(); ok(v.WS1_W === 32511 && v.WS1_Out === true, 'stuck: analog overrange 32511, digital 1');
  s2.byId.DS1.fault = 'freeze'; const fz = I().DS1_Val; s2.laneById.CV3.prods.length = 0; v = I(); ok(v.DS1_Val === fz, 'frozen value holds when the product leaves');
  s2.byId.DS1.fault = 'none'; v = I(); ok(v.DS1_Val === Math.round(400 / 600 * 27648), 'back to the live value');
  s2.byId.DS1.fmt = 'eng'; v = I(); ok(v.DS1_Val === 400, 'engineering format gives mm: ' + v.DS1_Val);
  s2.byId.DS1.fmt = 'tc'; v = I(); ok(v.DS1_Val === Math.round(400 / 600 * 32767), 'Beckhoff format 0..32767: ' + v.DS1_Val);
  // tank level from the top: level 0.6 of a 120 high tank -> 10 + 48 = 58 units = 232 mm
  const lv = s2.es.TK1.vol / 300; const want = Math.round(((10 + 120 * (1 - lv)) * PB.MM) / 600 * 27648);
  ok(Math.abs(s2.I.DS2_Val - want) <= 1, 'DS2 measures the distance down to the liquid: ' + s2.I.DS2_Val + ' (want ' + want + ')');
  // camera with PLC trigger, built-in logic gives the trigger pulse
  const sc3 = JSON.parse(JSON.stringify(P.sensors)); sc3.els.find((e) => e.id === 'CAM1').trig = 'ext';
  const s3 = new PB.Sim(sc3, 3); let n = 0, last = false;
  for (let i = 0; i < 60 * 60; i++) { s3.step(1 / 60); if (s3.I.CAM1_OK && !last) n++; last = s3.I.CAM1_OK; }
  ok(s3.sig.some((x) => x.tag === 'CAM1_Trig') && n >= 5, 'PLC-triggered camera inspects with the built-in trigger: ' + n + ' passes');
}
{ // build your own: machines, operator devices, displays, alarm, transmitters, forcing
  const { sim } = run('own', 120);
  ok(sim.stats.out >= 20 && sim.stats.rej >= 1, 'own machines run the line: done ' + sim.stats.out + ', rejected ' + sim.stats.rej);
  ok(Math.abs(sim.es.TK1.temp - 60) < 4, 'heater holds about 60 °C: ' + sim.es.TK1.temp.toFixed(1));
  ok(sim.Q.D1_Val === sim.stats.out && sim.Q.TD1_Msg === 1 && sim.Q.H1_On === true, 'counter, status text and RUN lamp from the built-in logic');
  const sc = JSON.parse(JSON.stringify(P.own)); const s2 = new PB.Sim(sc, 3); s2.mode = 'manual';
  const st = (n) => { for (let i = 0; i < n; i++) s2.step(1 / 60); return s2.I; };
  // single-acting press: 0.5 s stroke, spring return
  s2.setQ('M2_Ext', true); let v = st(15); ok(!v.M2_IsExt && !v.M2_IsRet && v.M2_Pos > 5000 && v.M2_Pos < 22000, 'M2 half way after 0.25 s, Pos ' + v.M2_Pos);
  v = st(20); ok(v.M2_IsExt && v.M2_Pos === 27648, 'M2 extended');
  s2.setQ('M2_Ext', false); v = st(40); ok(v.M2_IsRet && v.M2_Pos === 0, 'M2 springs back');
  // double-acting stamp: stays where it is with no output
  s2.setQ('M3_Ext', true); st(12); s2.setQ('M3_Ext', false); v = st(30); ok(!v.M3_IsExt && !v.M3_IsRet, 'double-acting M3 holds its position without Ext or Ret');
  s2.setQ('M3_Ret', true); v = st(40); ok(v.M3_IsRet, 'M3 retracts with Ret');
  // what the machines do to a product
  const put = (lane, id, t, stg, bad) => { const L = s2.laneById[lane]; const p = { id: s2.nid++, t, st: stg, fill: stg >= 3 ? 1 : 0, prog: 0, bad: !!bad, lane: L, s: s2.att[id].s, mode: 'lane', x: 0, y: 0 }; s2.place(p); L.prods.push(p); s2.prods.push(p); return p; };
  const b1 = put('CV1', 'M1', 'bottle', 0); s2.setQ('M1_Ext', true); v = st(60 * 3);
  ok(b1.st === 3 && v.M1_Done, 'M1 fills the bottle while extended');
  const b2 = put('CV2', 'M2', 'bottle', 3); s2.setQ('M2_Ext', true); st(45); ok(b2.st === 4, 'M2 presses the cap at the end of the stroke');
  s2.setQ('M3_Ret', false);
  const b3 = put('CV2', 'M3', 'bottle', 4); s2.setQ('M3_Ext', true); st(40); ok(b3.st === 5, 'M3 stamps the label');
  const c1 = put('CV3', 'M4', 'carton', 3); s2.byId.M4.effect = 'close'; s2.setQ('M4_Run', true); v = st(30); ok(c1.st === 3 && !v.M4_Done, 'M4 needs its work time');
  v = st(80); ok(c1.st === 4 && v.M4_Done, 'M4 closes (wraps) the carton after 1.5 s of work');
  const n0 = s2.stats.rej; put('CV3', 'M5', 'bottle', 5, true); v = st(2); ok(v.M5_Bad && v.M5_Present, 'M5 sees a bad product');
  s2.setQ('M5_Ext', true); st(40); ok(s2.stats.rej === n0 + 1, 'M5 pushes it off the belt');
  // operator devices
  s2.press('S1', 'B', true); v = st(1); ok(v.S1_In === true, 'momentary NO button gives 1 while pressed');
  s2.press('S1', 'B', false); v = st(1); ok(v.S1_In === false, 'and 0 when released');
  v = st(1); ok(v.S2_In === true, 'NC button gives 1 when not pressed');
  s2.press('S2', 'B', true); v = st(1); ok(v.S2_In === false, 'NC button gives 0 when pressed');
  s2.press('S2', 'B', false);
  s2.byId.S1.act = 'latch'; s2.press('S1', 'B', true); s2.press('S1', 'B', false); v = st(1); ok(v.S1_In === true, 'latching button stays on');
  s2.press('S1', 'B', true); s2.press('S1', 'B', false); v = st(1); ok(v.S1_In === false, 'and goes off with the next push');
  ok(v.SA1_P1 === true && v.SA1_P2 === false, 'selector starts in position 1');
  s2.press('SA1', 'S', true); v = st(1); ok(v.SA1_P1 === false && v.SA1_P2 === true, 'selector turns to position 2');
  ok(v.ES1_OK === true, 'E-stop NC: 1 when not pressed');
  s2.press('ES1', 'EStop', true); v = st(1); ok(v.ES1_OK === false, 'E-stop latched');
  s2.press('ES1', 'EStop', true); v = st(1); ok(v.ES1_OK === true, 'E-stop released');
  const r0 = v.R1_Val; ok(r0 === Math.round(0.5 * 27648), 'potentiometer starts at 50 %: ' + r0);
  s2.press('R1', 'P+', true); v = st(60); s2.press('R1', 'P+', false); ok(v.R1_Val > r0 + 5000, 'potentiometer turns up: ' + v.R1_Val);
  // display scaling, alarm acknowledge
  ok(Math.abs(PB.dispVal(s2.byId.D2, 13824) - 75) < 1e-9, 'gauge scaling 13824 -> 75 °C');
  s2.es.TK1.vol = 0.95 * 400; v = st(2); ok(s2.es.AL1.act && s2.es.AL1.unack, 'alarm comes and waits for ACK');
  s2.press('AL1', 'Ack', true); v = st(1); ok(v.AL1_Ack === true, 'ACK button is an input');
  s2.press('AL1', 'Ack', false); v = st(1); ok(s2.es.AL1.act && !s2.es.AL1.unack && v.AL1_Ack === false, 'ACK acknowledges, the alarm stays while active');
  // transmitters
  ok(Math.abs(s2.txValue(s2.byId.PT1) - 0.95 * 560 * 0.0981) < 0.6, 'PT1 hydrostatic pressure ' + s2.txValue(s2.byId.PT1).toFixed(1) + ' mbar');
  s2.setQ('XV1_Open', true); st(120); ok(s2.txValue(s2.byId.FT1) > 10, 'FT1 sees flow through the open valve: ' + s2.txValue(s2.byId.FT1).toFixed(1) + ' m³/h');
  s2.setQ('TK1_Heat', true); const t0 = s2.es.TK1.temp; st(600); ok(s2.es.TK1.temp > t0 + 5, 'heater warms the tank: ' + s2.es.TK1.temp.toFixed(1) + ' °C');
  ok(s2.I.TT1_Val === PB.anaRaw(s2.es.TK1.temp, 150, 's7'), 'TT1 sends the temperature 0..150 °C as 0..27648');
  // forcing an input
  s2.force.TT1_Val = 12345; s2.force.S1_In = true; v = st(1); ok(v.TT1_Val === 12345 && v.S1_In === true, 'forced inputs keep the forced value');
  delete s2.force.TT1_Val; delete s2.force.S1_In; v = st(1); ok(v.TT1_Val !== 12345, 'released');
  // signals of a machine follow its options
  const m = PB.make({ els: [] }, 'machine', 0, 0, { move: 'turn', effect: 'close' });
  ok(PB.sigs(m).map((x) => x.n).join() === 'Run,Stop,Present,Done', 'turning machine signals: ' + PB.sigs(m).map((x) => x.n).join());
  ok(PB.make({ els: [] }, 'tx', 0, 0, { meas: 'flow' }).id === 'FT1', 'a flow transmitter is called FT1');
}
console.log(fail ? `${fail} FAILED` : 'all core checks passed');
process.exit(fail ? 1 : 0);

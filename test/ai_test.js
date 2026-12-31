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
  ok(PB.sigs(sc.els.find((e) => e.id === 'AI1')).map((s) => s.n).join(',') === 'Health,Warn,Alarm,RUL,Learned', 'AI agent signals');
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
console.log(fail ? `${fail} AI check(s) FAILED` : 'all AI checks passed');
process.exit(fail ? 1 : 0);

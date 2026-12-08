// PLCSIM Advanced driver (JS side) with a mock helper that speaks the same JSON-line protocol as plcsim.ps1.
const path = require('path');
process.env.PB_POWERSHELL = path.join(__dirname, 'mock_plcsim_helper.py');
const P = require(path.join(__dirname, '..', 'winapp', 'drivers', 'plcsim.js'));
const m = require(path.join(__dirname, '..', 'bridge', 'mapping.json'));
const signals = m.signals.map((s) => ({ tag: s.name, d: s.dir === 'to' ? 'I' : 'Q', t: s.type })).concat([{ tag: 'NOPE_X', d: 'I', t: 'Bool' }]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const fails = [];
  const li = await P.instances(); console.log('instances', li);
  if (!li.ok || li.instances[0] !== 'PLC_1') fails.push('list');
  const d = new P(console.log);
  const r = await d.connect({ instance: 'PLC_1', prefix: '', signals }); console.log(r.msg, r.missing);
  if (r.missing.join() !== 'NOPE_X') fails.push('missing');
  const I = {}; for (const s of signals) if (s.d === 'I') I[s.tag] = s.t === 'Bool' ? false : 0;
  I.OP1_Stop = true; I.OP1_EStop = true;
  await d.exchange(I); I.OP1_Start = true; await d.exchange(I); I.OP1_Start = false;
  let x = await d.exchange(I); console.log('after START', x.ok, x.values.CV1_Run, x.state);
  if (!x.values.CV1_Run) fails.push('CV1_Run after START');
  console.log('stop cmd', await P.cmd('stop')); x = await d.exchange(I); if (x.values.CV1_Run) fails.push('runs in Stop');
  console.log('run cmd', await P.cmd('run')); x = await d.exchange(I); if (!x.values.CV1_Run) fails.push('not back in Run');
  const bad = new P(); try { await bad.connect({ instance: 'XYZ', signals }); fails.push('no error for unknown instance'); } catch (e) { console.log('unknown instance ->', e.message); }
  await d.disconnect(); P.shutdown(); await sleep(1000);
  console.log(fails.length ? 'FAILED: ' + fails.join('; ') : 'plcsim driver (JS side) passed');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('ERROR', e); process.exit(1); });

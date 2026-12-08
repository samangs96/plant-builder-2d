// OPC UA driver against the fake S7-1500 (bridge/fake_plc.py): browse auto-map, then the node id pattern.
const path = require('path');
const OpcUa = require(path.join(__dirname, '..', 'winapp', 'drivers', 'opcua.js'));
const m = require(path.join(__dirname, '..', 'bridge', 'mapping.json'));
const signals = m.signals.map((s) => ({ tag: s.name, d: s.dir === 'to' ? 'I' : 'Q', t: s.type })).concat([{ tag: 'NOPE_X', d: 'I', t: 'Bool' }]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const fails = [];
  for (const template of ['', 'ns=3;s="PlantIO"."{tag}"']) {
    const d = new OpcUa(console.log);
    const t0 = Date.now();
    const r = await d.connect({ endpoint: 'opc.tcp://127.0.0.1:4840', template, signals });
    console.log(template || 'browse', '->', r.msg, 'missing:', r.missing, (Date.now() - t0) + ' ms');
    if (r.missing.length !== 1 || r.missing[0] !== 'NOPE_X') fails.push('missing list wrong: ' + r.missing);
    // NC stop and e-stop closed, press START, then the line must run
    const I = {}; for (const s of signals) if (s.d === 'I') I[s.tag] = s.t === 'Bool' ? false : 0;
    I.OP1_Stop = true; I.OP1_EStop = true; I.TK1_Lvl = 5000;
    let x = await d.exchange(I); await sleep(300);
    I.OP1_Start = true; x = await d.exchange(I); await sleep(400); I.OP1_Start = false;
    let q = {};
    for (let k = 0; k < 20; k++) { x = await d.exchange(I); if (!x.ok) { fails.push('exchange: ' + x.error); break; } q = x.values; await sleep(100); }
    console.log('Q after START:', JSON.stringify(q).slice(0, 220));
    if (!q.CV1_Run) fails.push('CV1_Run not on after START (' + (template || 'browse') + ')');
    if (typeof q.CV1_Run !== 'boolean') fails.push('type of CV1_Run');
    I.OP1_Stop = false; await d.exchange(I); await sleep(400); x = await d.exchange(I); await sleep(200); x = await d.exchange(I);
    if (x.values.CV1_Run) fails.push('CV1_Run still on after STOP');
    I.OP1_Stop = true; await d.exchange(I);
    await d.disconnect();
  }
  const bad = new OpcUa();
  try { await bad.connect({ endpoint: 'opc.tcp://127.0.0.1:4999', signals }); fails.push('no error for a dead endpoint'); }
  catch (e) { console.log('dead endpoint ->', e.message.slice(0, 120)); }
  console.log(fails.length ? 'FAILED: ' + fails.join('; ') : 'opcua driver passed');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error('ERROR', e); process.exit(1); });

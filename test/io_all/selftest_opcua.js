// The new "Test all signals" button, against an OPC UA server (asyncua), and once with a broken signal.
const { _electron } = require('playwright-core');
const electron = require('electron');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs');
const { SCENES, PB } = require('./scenes'); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  for (const name of ['bottling', 'variants']) {
    const sigs = PB.allSignals(SCENES[name]).map((s) => ({ tag: s.tag, d: s.d, t: s.t }));
    if (name === 'variants') sigs.find((s) => s.tag === 'MKV_X_Pos').t = 'Bool'; // a wrong type in the "PLC": must be reported
    const ag = spawn('python3', [path.join(__dirname, 'opcua_agent.py'), '4842', JSON.stringify(sigs)], { stdio: ['pipe', 'pipe', 'ignore'] });
    await new Promise((r) => ag.stdout.once('data', r));
    const app = await _electron.launch({ executablePath: electron, args: [require('path').join(__dirname, '..', '..', 'winapp'), '--no-sandbox'], env: Object.assign({}, process.env, { ELECTRON_DISABLE_SANDBOX: '1' }) });
    const pg = await app.firstWindow(); const msgs = []; pg.on('dialog', (d) => { msgs.push(d.message()); d.accept(); });
    await app.evaluate(({ dialog }) => { dialog.showSaveDialog = async (w, o) => ({ canceled: false, filePath: '/tmp/selftest_' + String(o.defaultPath).split(/[\\/]/).pop() }); });
    await pg.waitForLoadState('domcontentloaded'); await sleep(800);
    await pg.evaluate((sc) => { localStorage.setItem('pb2.scene.v1', JSON.stringify(sc)); localStorage.setItem('pb2.conn.v1', JSON.stringify({ driver: 'opcua', endpoint: 'opc.tcp://127.0.0.1:4842', template: '', security: 'none', auto: true })); }, SCENES[name]);
    await pg.reload(); await pg.waitForLoadState('domcontentloaded');
    for (let i = 0; i < 40; i++) { await sleep(500); if (/^Connected/.test(await pg.evaluate(() => (document.getElementById('nSt') || {}).textContent || ''))) break; }
    await pg.evaluate(() => { const b = document.querySelector('[data-tab="io"]'); if (b) b.click(); });
    const t0 = Date.now(); await pg.click('#nTest');
    for (let i = 0; i < 240 && msgs.length < 2; i++) await sleep(500);
    console.log(name, ((Date.now() - t0) / 1000).toFixed(0) + ' s:', (msgs[1] || '(no result)').split('\n').slice(0, 5).join(' / '));
    const f = fs.readdirSync('/tmp').filter((x) => x.startsWith('selftest_') && x.includes('IO_selftest')); if (f.length) { console.log('  csv lines', fs.readFileSync('/tmp/' + f[0], 'utf8').trim().split('\n').length); fs.unlinkSync('/tmp/' + f[0]); }
    await app.close(); ag.kill(); await sleep(500);
  }
})();

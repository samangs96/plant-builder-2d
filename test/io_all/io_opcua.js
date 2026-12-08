// Transport test of every signal of every test plant through the OPC UA driver of the Windows app.
const { _electron } = require('playwright-core');
const electron = require('electron');
const { spawn } = require('child_process'); const path = require('path'); const fs = require('fs');
const { SCENES, PB } = require('./scenes');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 4841; const results = []; let cur = '';
const rec = (what, ok, d) => { results.push({ scene: cur, what, ok, d }); console.log((ok ? '   ok  ' : '   FAIL ') + what + ' ' + (d || '')); };
class Agent {
  constructor(sigs) { this.p = spawn('python3', [path.join(__dirname, 'opcua_agent.py'), String(PORT), JSON.stringify(sigs)], { stdio: ['pipe', 'pipe', 'ignore'] }); this.q = []; let buf = ''; this.ready = new Promise((r) => { this.r0 = r; });
    this.p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (l.ready) { this.r0(l); continue; } const r = this.q.shift(); if (r) r(l); } }); }
  ask(o) { return new Promise((r) => { this.q.push(r); this.p.stdin.write(JSON.stringify(o) + '\n'); }); }
  async quit() { try { await Promise.race([this.ask({ cmd: 'quit' }), sleep(1500)]); } catch (e) { /* gone */ } try { this.p.kill(); } catch (e) { /* gone */ } }
}
(async () => {
  const app = await _electron.launch({ executablePath: electron, args: [require('path').join(__dirname, '..', '..', 'winapp'), '--no-sandbox'], env: Object.assign({}, process.env, { ELECTRON_DISABLE_SANDBOX: '1' }) });
  const pg = await app.firstWindow(); const perr = []; pg.on('pageerror', (e) => perr.push(String(e))); pg.on('dialog', (d) => d.accept());
  await pg.waitForLoadState('domcontentloaded'); await sleep(1200);
  const ev = (fn, a) => pg.evaluate(fn, a);
  const names = Object.keys(SCENES);
  for (const [k, name] of names.entries()) {
    cur = name; console.log('== ' + name);
    const sigs = PB.allSignals(SCENES[name]).map((s) => ({ tag: s.tag, d: s.d, t: s.t }));
    const ag = new Agent(sigs); await ag.ready;
    const tpl = k % 2 ? 'ns=2;s=PlantIO.{tag}' : ''; // half of the plants by node id pattern, half found by browsing
    await ev(([sc, port, tp]) => { localStorage.setItem('pb2.scene.v1', JSON.stringify(sc)); localStorage.setItem('pb2.conn.v1', JSON.stringify({ driver: 'opcua', endpoint: 'opc.tcp://127.0.0.1:' + port, template: tp, security: 'none', auto: true })); }, [SCENES[name], PORT, tpl]);
    await pg.reload(); await pg.waitForLoadState('domcontentloaded');
    let st = ''; for (let i = 0; i < 60; i++) { await sleep(500); st = await ev(() => (document.getElementById('nSt') || {}).textContent || ''); if (/^Connected/.test(st)) break; }
    rec(`connected (${tpl ? 'node id pattern' : 'found by browsing'})`, /^Connected/.test(st), st.slice(0, 120));
    const I = sigs.filter((s) => s.d === 'I'), Q = sigs.filter((s) => s.d === 'Q');
    const pats = [(s, i) => (s.t === 'Bool' ? i % 2 === 0 : 100 + 7 * i), (s, i) => (s.t === 'Bool' ? i % 2 === 1 : -(100 + 7 * i)), (s, i) => (s.t === 'Bool' ? i % 3 === 0 : [32767, -32768, 0, 27648][i % 4])];
    let bad = 0;
    for (const p of pats) {
      const f = {}; I.forEach((s, i) => { f[s.tag] = p(s, i); });
      await ev((ff) => { window.PBAPP.sim().force = ff; }, f);
      let wrong = I; for (let t = 0; t < 40 && wrong.length; t++) { await sleep(150); const v = (await ag.ask({ cmd: 'get' })).v; wrong = I.filter((s) => v[s.tag] !== f[s.tag]); }
      bad += wrong.length; for (const s of wrong.slice(0, 5)) rec('I ' + s.tag, false, 'expected ' + f[s.tag]);
    }
    await ev(() => { window.PBAPP.sim().force = {}; });
    rec(`all ${I.length} inputs reach the PLC (3 patterns)`, bad === 0, bad + ' wrong');
    bad = 0;
    for (const p of pats) {
      const o = {}; Q.forEach((s, i) => { o[s.tag] = p(s, i); });
      await ag.ask({ cmd: 'set', v: o });
      let wrong = Q; for (let t = 0; t < 40 && wrong.length; t++) { await sleep(150); const sq = await ev(() => Object.assign({}, window.PBAPP.sim().Q)); wrong = Q.filter((s) => (s.t === 'Bool' ? !!sq[s.tag] !== !!o[s.tag] : sq[s.tag] !== o[s.tag])); }
      bad += wrong.length; for (const s of wrong.slice(0, 5)) rec('Q ' + s.tag, false, 'expected ' + o[s.tag]);
    }
    rec(`all ${Q.length} outputs reach the plant (3 patterns)`, bad === 0, bad + ' wrong');
    await ev(() => { const b = document.getElementById('nDis'); if (b) b.click(); }); await sleep(500);
    await ag.quit(); await sleep(500);
  }
  await app.close();
  const f = results.filter((r) => !r.ok);
  fs.writeFileSync(path.join(__dirname, 'results_opcua.json'), JSON.stringify({ results, perr }, null, 1));
  console.log(`\n${results.length} checks, ${f.length} failed, page errors ${perr.length}`); process.exit(f.length || perr.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });

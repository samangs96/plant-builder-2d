'use strict';
/* Plant Builder 2D for Windows: the same plant editor and simulator as the web version,
   plus direct PLC connections (S7-PLCSIM Advanced, OPC UA, TwinCAT ADS) and normal file saving. */
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
/* English everywhere, whatever the Windows language: menus, context menus, pickers, number formats */
app.commandLine.appendSwitch('lang', 'en-US');
const path = require('path');
const fs = require('fs');

const DRIVERS = { opcua: './drivers/opcua', ads: './drivers/ads', plcsim: './drivers/plcsim', modbus: './drivers/modbus' };
let win = null, drv = null, drvName = '', busy = false;
const logLines = [];
const log = (s) => { logLines.push(new Date().toISOString().slice(11, 19) + ' ' + s); if (logLines.length > 300) logLines.shift(); };

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

function createWindow() {
  const kiosk = process.argv.includes('--kiosk');
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 600, title: 'Plant Builder 2D', backgroundColor: '#eef1f5',
    icon: path.join(__dirname, 'icon.png'), kiosk, fullscreen: process.argv.includes('--fullscreen'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
  });
  win.loadFile(path.join(__dirname, 'page', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
  win.on('closed', () => { win = null; });
}

function menu() {
  const send = (what) => () => { if (win) win.webContents.send('pb:menu', what); };
  const check = (name, kind) => () => runTia({ cmd: 'info' }, kind).then((r) => dialog.showMessageBox(win, { type: r.ok ? 'info' : 'warning', title: name, message: r.ok ? name + ': connection OK' : name + ': check failed', detail: (r.msg || r.error || '') + '\n\nDetails: ' + tiaLog(kind) }));
  /* one submenu per engineering tool: build the screen there, or check that Plant Builder can reach it */
  const t = [
    { label: 'File', submenu: [
      { label: 'Open export folder', click: () => shell.openPath(outDir()) },
      { type: 'separator' }, { role: 'quit', label: 'Exit' }] },
    { label: 'View', submenu: [
      { role: 'resetZoom', label: 'Actual size' }, { role: 'zoomIn', label: 'Zoom in' }, { role: 'zoomOut', label: 'Zoom out' },
      { type: 'separator' },
      { role: 'togglefullscreen', label: 'Full screen' },
      { label: 'Touch panel mode (kiosk)', type: 'checkbox', checked: process.argv.includes('--kiosk'), click: (m) => { if (win) win.setKiosk(m.checked); } },
      { type: 'separator' },
      { role: 'reload', label: 'Reload' }] },
    { label: 'HMI', submenu: [
      { label: 'Siemens TIA Portal', submenu: [
        { label: 'Build screen: WinCC Unified panel', click: send('tia-build') },
        { label: 'Build screen: Comfort / Advanced panel', click: send('tia-build-classic') },
        { type: 'separator' },
        { label: 'Check connection to TIA Portal', click: check('TIA Portal') }] },
      { label: 'Beckhoff TwinCAT', submenu: [
        { label: 'Build screen (TwinCAT HMI)', click: send('tc-build') },
        { type: 'separator' },
        { label: 'Check connection to TwinCAT', click: check('TwinCAT', 'tc') }] },
      { label: 'CODESYS', submenu: [
        { label: 'Build screen (CODESYS visualization)', click: send('cds-build') }] },
      { type: 'separator' },
      { label: 'Photo to HMI graphic…', click: send('pic') }] },
    { label: 'Help', submenu: [
      { label: 'Read me', click: () => shell.openPath(path.join(__dirname, 'README.txt')) },
      { label: 'Connection log', click: () => dialog.showMessageBox(win, { type: 'info', title: 'Connection log', message: 'Last messages', detail: logLines.slice(-40).join('\n') || '(empty)' }) },
      { type: 'separator' },
      { role: 'toggleDevTools', label: 'Developer tools' },
      { label: 'About', click: () => dialog.showMessageBox(win, { type: 'info', title: 'Plant Builder 2D', message: 'Plant Builder 2D ' + app.getVersion(), detail: 'Electron ' + process.versions.electron + ', Node ' + process.versions.node }) }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

function outDir() {
  const d = path.join(app.getPath('documents'), 'Plant Builder');
  try { fs.mkdirSync(d, { recursive: true }); } catch (e) { /* ignore */ }
  return d;
}

ipcMain.handle('pb:save', async (ev, name, data) => {
  const safe = String(name || 'plant.txt').replace(/[\\/:*?"<>|]+/g, '_');
  const ext = path.extname(safe).slice(1) || 'txt';
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(outDir(), safe), filters: [{ name: ext.toUpperCase(), extensions: [ext] }, { name: 'All files', extensions: ['*'] }] });
  if (r.canceled || !r.filePath) return { ok: false };
  const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data);
  fs.writeFileSync(r.filePath, buf);
  return { ok: true, path: r.filePath };
});
ipcMain.handle('pb:reveal', (ev, p) => { if (p) shell.showItemInFolder(p); else shell.openPath(outDir()); return true; });

let connSeq = 0;
async function drop() {
  connSeq++;
  const d = drv; drv = null; drvName = ''; lastErr = '';
  if (d) { try { await d.disconnect(); } catch (e) { /* ignore */ } }
}
ipcMain.handle('pb:connect', async (ev, cfg) => {
  await drop();
  const seq = ++connSeq;
  const file = DRIVERS[cfg && cfg.driver]; if (!file) return { ok: false, error: 'unknown driver' };
  const D = require(file), d = new D(log);
  log(`connect ${cfg.driver} ${cfg.endpoint || cfg.instance || cfg.ams || ''}`);
  try {
    const r = await d.connect(cfg);
    if (seq !== connSeq) { try { await d.disconnect(); } catch (x) { /* stale */ } return { ok: false, error: 'connection superseded' }; }
    drv = d; drvName = cfg.driver;
    log('connected: ' + r.msg + (r.missing && r.missing.length ? ' missing: ' + r.missing.join(',') : ''));
    return r;
  } catch (e) {
    log('connect failed: ' + e.message);
    try { await d.disconnect(); } catch (x) { /* ignore */ }
    return { ok: false, error: e.message };
  }
});
/* I/O self-test: a second connection to the same PLC that plays the PLC program. It writes the outputs (Q) and
   reads the inputs (I) straight in the PLC's memory, so every signal can be checked in both directions.
   The PLC should be in STOP (or its program must not write these outputs). */
let mir = null;
ipcMain.handle('pb:log', (ev, m) => { log(String(m)); return true; });
ipcMain.handle('pb:mirror', async (ev, m) => {
  try {
    if (m.cmd === 'open') {
      if (mir) { try { await mir.disconnect(); } catch (e) { /* ignore */ } mir = null; }
      if (m.cfg.driver === 'modbus') return { ok: false, error: 'The self-test needs a PLC driver (PLCSIM Advanced, TwinCAT ADS or OPC UA). For Modbus the PLC is the other side of the link.' };
      const file = DRIVERS[m.cfg.driver]; if (!file) return { ok: false, error: 'unknown driver' };
      const D = require(file), d = new D((x) => log('self-test: ' + x));
      const cfg = Object.assign({}, m.cfg, { mirror: true, signals: m.cfg.signals.map((s) => Object.assign({}, s, { d: s.d === 'I' ? 'Q' : 'I' })) });
      if (m.cfg.driver === 'plcsim') cfg.signals = m.cfg.signals; // plcsim.ps1 swaps the areas itself
      const r = await d.connect(cfg); mir = d; log('self-test link: ' + (r.msg || 'open')); return r;
    }
    if (m.cmd === 'x') { if (!mir) return { ok: false, error: 'self-test link not open' }; return await mir.exchange(m.values || {}); }
    if (m.cmd === 'close') { if (mir) { try { await mir.disconnect(); } catch (e) { /* ignore */ } } mir = null; return { ok: true }; }
    return { ok: false, error: 'unknown' };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('pb:disconnect', async () => { await drop(); log('disconnected'); return { ok: true }; });
let lastErr = '';
ipcMain.handle('pb:exchange', async (ev, values) => {
  if (!drv) return { ok: false, error: 'not connected' };
  if (busy) return { ok: true, values: {}, skipped: true };
  busy = true;
  try {
    const r = await drv.exchange(values || {});
    const e = r.ok ? (r.warn || '') : r.error; if (e && e !== lastErr) log(drvName + ': ' + e); lastErr = e;
    return r;
  } catch (e) { return { ok: false, error: e.message }; } finally { busy = false; }
});
ipcMain.handle('pb:plcsim-list', async () => require('./drivers/plcsim').instances(log));
ipcMain.handle('pb:plcsim-cmd', async (ev, c) => (c === 'run' || c === 'stop') ? require('./drivers/plcsim').cmd(c) : { ok: false, error: 'unknown' });
/* TIA Portal Openness: drivers/tia.ps1 runs in a new PowerShell for every job (so it never keeps TIA attached).
   Only the open project on this PC is changed; nothing goes online and nothing is deleted. */
function tiaLog(k) {
  const name = (k || 'tia') + '_last.log', local = path.join(__dirname, name);
  try { fs.accessSync(__dirname, fs.constants.W_OK); return local; } catch (e) { return path.join(outDir(), name); }
}
let tiaBusy = false, tiaProc = null;
app.on('before-quit', () => { if (tiaProc) { try { tiaProc.kill(); } catch (e) { /* gone */ } } });
/* kind 'tia' (drivers/tia.ps1, TIA Portal Openness) or 'tc' (drivers/tc.ps1, TwinCAT Automation Interface) */
function runTia(job, kind) {
  kind = kind || 'tia';
  if (tiaBusy) return Promise.resolve({ ok: false, error: 'A TIA Portal / TwinCAT job is already running.' });
  tiaBusy = true;
  return new Promise((resolve) => {
    const { spawn } = require('child_process');
    const jobFile = path.join(app.getPath('temp'), 'pb_' + kind + '_job.json');
    try { fs.writeFileSync(jobFile, JSON.stringify(job)); fs.writeFileSync(tiaLog(kind), ''); } catch (e) { tiaBusy = false; resolve({ ok: false, error: e.message }); return; }
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    let p, last = null, err = '';
    try { p = spawn(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'drivers', kind + '.ps1'), '-Job', jobFile, '-Out', tiaLog(kind)], { windowsHide: true }); }
    catch (e) { tiaBusy = false; resolve({ ok: false, error: e.message }); return; }
    tiaProc = p;
    const t = setTimeout(() => { try { p.kill(); } catch (e) { /* gone */ } }, 15 * 60000);
    require('readline').createInterface({ input: p.stdout }).on('line', (line) => {
      let m; try { m = JSON.parse(line.replace(/^\uFEFF/, '')); } catch (e) { log(kind + ': ' + line); return; }
      if (m.log) { log(kind + ': ' + m.log); if (win) win.webContents.send('pb:tia-progress', m.log); }
      if (m.done) last = m;
    });
    p.stderr.on('data', (d) => { err = (err + d.toString()).slice(-3000); });
    p.on('close', (code) => { clearTimeout(t); tiaBusy = false; tiaProc = null; resolve(last || { ok: false, error: 'PowerShell ended (' + code + '). ' + err.slice(-600) }); });
    p.on('error', (e) => { clearTimeout(t); tiaBusy = false; tiaProc = null; resolve({ ok: false, error: e.message }); });
  });
}
ipcMain.handle('pb:tia', (ev, job) => {
  job = job || { cmd: 'info' };
  if (job.cmd !== 'build_classic') return runTia(job);
  if (tiaBusy) return { ok: false, error: 'A TIA Portal / TwinCAT job is already running.' };
  /* WinCC Basic / Comfort / Advanced: the screen, the tags and the pictures as SimaticML files; tia_classic.ps1 imports them */
  try {
    delete require.cache[require.resolve('./drivers/wincc_classic')];
    const C = require('./drivers/wincc_classic'), r = C.build(job.spec, {});
    const dir = path.join(app.getPath('temp'), 'pb_classic'); /* the same folder every time: written over, it does not grow */
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'screen.xml'), r.screen); fs.writeFileSync(path.join(dir, 'tags.xml'), r.tags);
    const graphics = [];
    for (const g of r.graphics) {
      const b64 = job.png && job.png[g.src]; if (!b64) continue;
      const sub = path.join(dir, g.name + ' files'); fs.mkdirSync(sub, { recursive: true });
      fs.writeFileSync(path.join(sub, 'DefaultImageStream.png'), Buffer.from(b64, 'base64'));
      fs.writeFileSync(path.join(dir, g.name + '.xml'), C.graphicXml(g.name, g.name + ' files\\DefaultImageStream.png'));
      graphics.push({ name: g.name });
    }
    return runTia({ cmd: 'build_classic', dir, name: job.spec.screen.name, count: r.count, tagCount: r.tagCount, graphics, hmi: job.hmi || '', conn: job.conn || '', backup: path.join(outDir(), 'TIA backup') });
  } catch (e) { return Promise.resolve({ ok: false, error: e.message }); }
});
/* TwinCAT: the page sends the screen spec and the pictures as PNG; the visualization file is made here */
ipcMain.handle('pb:tc', (ev, job) => {
  job = job || { cmd: 'info' };
  if (job.cmd !== 'build') return runTia({ cmd: job.cmd || 'info' }, 'tc');
  const V = require('./drivers/visu_tc'), spec = job.spec, pool = spec.screen.name + '_Img';
  const r = V.build(spec, { pool, io: job.io || 'PlantIO', hmi: 'PlantHMI' });
  const g = V.gvl('PlantHMI', r.hmiVars, 'Plant Builder: HMI buttons of the screens. TRUE while the button is pressed. OR them with the PlantIO inputs in your program.');
  return runTia({ cmd: 'build', name: spec.screen.name, w: spec.screen.w, h: spec.screen.h, fragment: r.fragment, count: r.count, texts: r.texts, types: V.TYPES,
    images: r.images.filter((n) => job.png && job.png[n]).map((n) => ({ name: n, png: job.png[n] })), pool, ipo: V.imagePool(pool, r.images.filter((n) => job.png && job.png[n])),
    gvlName: r.hmiVars.length ? 'PlantHMI' : '', gvlFile: g.file, gvlDecl: g.decl }, 'tc');
});
/* CODESYS: the screen is made by a script inside CODESYS (its own visualization scripting). Plant Builder writes the
   job, the pictures and the script to Documents\Plant Builder\CODESYS; the script runs in the open CODESYS
   (Tools > Scripting > Execute Script File...), or Plant Builder starts CODESYS with it for a project file. */
function codesysExe() {
  const roots = [process.env.ProgramW6432, process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
  const found = [];
  for (const r of roots) {
    let ds = []; try { ds = fs.readdirSync(r).filter((d) => /^CODESYS/i.test(d)); } catch (e) { /* none */ }
    for (const d of ds) {
      const exe = path.join(r, d, 'CODESYS', 'Common', 'CODESYS.exe'), prof = path.join(r, d, 'CODESYS', 'Profiles');
      if (fs.existsSync(exe)) { let ps = []; try { ps = fs.readdirSync(prof).filter((f) => /\.profile\.xml$/i.test(f)).map((f) => f.replace(/\.profile\.xml$/i, '')); } catch (e) { /* none */ } found.push({ exe, profiles: ps.sort() }); }
    }
  }
  return found.sort((a, b) => (a.exe < b.exe ? 1 : -1))[0] || null;
}
ipcMain.handle('pb:cds', async (ev, job) => {
  const V = require('./drivers/visu_tc'), spec = job.spec, pool = spec.screen.name + '_Img';
  const dir = path.join(outDir(), 'CODESYS'), idir = path.join(dir, 'images');
  try { fs.mkdirSync(idir, { recursive: true }); } catch (e) { return { ok: false, error: e.message }; }
  const r = V.plain(spec, { io: job.io || 'PlantIO', hmi: 'PlantHMI' });
  const g = V.gvl('PlantHMI', r.hmiVars, 'Plant Builder: HMI buttons of the screens. TRUE while the button is pressed. OR them with the PlantIO inputs in your program.');
  const images = r.images.filter((n) => job.png && job.png[n]);
  for (const n of images) fs.writeFileSync(path.join(idir, n + '.png'), Buffer.from(job.png[n], 'base64'));
  const data = { name: spec.screen.name, w: spec.screen.w, h: spec.screen.h, pool, io: job.io || 'PlantIO', elements: r.elements, images: images.map((n) => ({ name: n })),
    gvlName: r.hmiVars.length ? 'PlantHMI' : '', gvlDecl: g.decl };
  const script = path.join(dir, 'PlantBuilder_Screen.py');
  fs.copyFileSync(path.join(__dirname, 'drivers', 'codesys_screen.py'), script);
  const save = () => fs.writeFileSync(path.join(dir, 'PlantBuilder_job.json'), JSON.stringify(data, null, 1));
  save();
  log('codesys: job for ' + data.name + ': ' + r.elements.length + ' elements, ' + images.length + ' pictures in ' + dir);
  const c = codesysExe();
  const a = await dialog.showMessageBox(win, { type: 'info', title: 'CODESYS', message: 'The screen "' + data.name + '" is ready for CODESYS',
    detail: 'In the CODESYS that has your project open:\nTools > Scripting > Execute Script File... and choose\n' + script + '\n\n(The path is on the clipboard.)' + (c ? '\n\nOr Plant Builder starts CODESYS with a project file and builds the screen there.' : ''),
    buttons: c ? ['OK', 'Start CODESYS with a project...', 'Open folder'] : ['OK', 'Open folder'], defaultId: 0 });
  require('electron').clipboard.writeText(script);
  const pick = c ? a.response : (a.response === 1 ? 2 : 0);
  if (pick === 2) shell.showItemInFolder(script);
  if (pick === 1) {
    const f = await dialog.showOpenDialog(win, { title: 'CODESYS project', properties: ['openFile'], filters: [{ name: 'CODESYS project', extensions: ['project'] }] });
    if (f.canceled || !f.filePaths[0]) return { ok: true, msg: 'Files ready in ' + dir };
    data.project = f.filePaths[0]; save();
    const prof = c.profiles[c.profiles.length - 1];
    /* CODESYS reads its own command line and needs the documented form --option="value" (quotes after '=').
       Node's normal quoting gives "--option=value", which CODESYS ignores: it then only opens the start page. */
    const q = (s) => '"' + String(s).replace(/"/g, '') + '"';
    const args = (prof ? ['--profile=' + q(prof)] : []).concat(['--runscript=' + q(script)]);
    log('codesys: start ' + q(c.exe) + ' ' + args.join(' '));
    try { require('child_process').spawn(c.exe, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: true, argv0: q(c.exe) }).unref(); } catch (e) { return { ok: false, error: e.message }; }
    return { ok: true, msg: 'CODESYS is starting with ' + path.basename(data.project) + ' and builds the screen "' + data.name + '". Check it there, build, then save.' };
  }
  return { ok: true, msg: 'Files ready. Run ' + script + ' in CODESYS (Tools > Scripting > Execute Script File...).' };
});
/* Optional assistant that answers in words (AI tab): Claude, GPT, Gemini, DeepSeek, Kimi, OpenRouter, Ollama, LM Studio ...
   (drivers/ai_providers.js). Nothing goes out unless the user saved a key or chose a local model, and asks. One key for
   each service, sent only to that service; kept in the user's profile, encrypted with Windows when that is available. */
const keyFile = () => path.join(app.getPath('userData'), 'ai-keys.json');
const keyFile1 = () => path.join(app.getPath('userData'), 'ai-key.bin'); /* first beta: one key, for Anthropic */
function unseal(b) {
  const { safeStorage } = require('electron'); if (!b || b.length < 3) return '';
  return b.slice(0, 2).toString() === 'E1' ? safeStorage.decryptString(b.slice(2)) : b.slice(2).toString();
}
function seal(k) { const { safeStorage } = require('electron'); return safeStorage && safeStorage.isEncryptionAvailable() ? Buffer.concat([Buffer.from('E1'), safeStorage.encryptString(k)]) : Buffer.from('P1' + k); }
function keys() {
  let o = {}; try { o = JSON.parse(fs.readFileSync(keyFile(), 'utf8')) || {}; } catch (e) { o = {}; }
  if (o.anthropic === undefined) try { const b = fs.readFileSync(keyFile1()); if (b.length > 2) o.anthropic = b.toString('base64'); } catch (e) { /* none */ }
  return o;
}
const readKey = (slot) => { const k = keys(); return Object.prototype.hasOwnProperty.call(k, slot) ? unseal(Buffer.from(k[slot] || '', 'base64')) : ''; };
/* {provider, base, set}: set undefined = only ask, '' = remove */
ipcMain.handle('pb:ai-key', (ev, q) => {
  const AP = require('./drivers/ai_providers'), q1 = q || {};
  try {
    const ep = AP.endpoint(q1.provider || 'anthropic', q1.base);
    if (q1.set !== undefined && !ep.p.login) { const o = keys(); o[ep.slot] = q1.set ? seal(String(q1.set)).toString('base64') : ''; fs.writeFileSync(keyFile(), JSON.stringify(o)); if (ep.id === 'anthropic' && !q1.set && fs.existsSync(keyFile1())) fs.writeFileSync(keyFile1(), ''); }
    if (ep.p.login) { const r = gptStore.get(); return { has: !!r.access_token, who: r.access_token ? r.email || 'signed in' : '', list: AP.list() }; }
    return { has: !!readKey(ep.slot), list: AP.list() };
  } catch (e) { return { has: false, error: String(e.message || e), list: AP.list() }; }
});
/* "Continue with ChatGPT": the record with the tokens lies in the same encrypted store and never goes to the page */
const gptStore = { get: () => { try { return JSON.parse(readKey('chatgpt')) || {}; } catch (e) { return {}; } }, set: (r) => { const o = keys(); o.chatgpt = seal(JSON.stringify(r)).toString('base64'); fs.writeFileSync(keyFile(), JSON.stringify(o), { mode: 0o600 }); } };
ipcMain.handle('pb:ai-login', async () => { try { const r = await require('./drivers/ai_chatgpt').login(gptStore, (u) => shell.openExternal(u)); if (win && !win.isDestroyed()) win.focus(); return { ok: true, who: r.email || 'signed in' }; } catch (e) { return { ok: false, error: String(e.message || e) }; } });
ipcMain.handle('pb:ai-logout', async () => { try { return { ok: await require('./drivers/ai_chatgpt').logout(gptStore) }; } catch (e) { return { ok: false }; } });
const aiEnd = async (q) => { const AP = require('./drivers/ai_providers'), ep = AP.endpoint(q.provider || 'anthropic', q.base), key = ep.p.login ? await require('./drivers/ai_chatgpt').token(gptStore) : readKey(ep.slot); if (!key && !ep.p.local && !ep.p.optKey) throw new Error('No API key saved for ' + ep.p.name + '.'); return { AP, ep, key }; };
ipcMain.handle('pb:ai-models', async (ev, q) => { try { const { AP, ep, key } = await aiEnd(q || {}); return { ok: true, models: await AP.models(ep, key) }; } catch (e) { return { ok: false, error: String(e.message || e) }; } });
ipcMain.handle('pb:ai-chat', async (ev, q) => { try { const { AP, ep, key } = await aiEnd(q || {}); return { ok: true, msg: await AP.chat(ep, key, q) }; } catch (e) { return { ok: false, error: String(e.message || e) }; } });
ipcMain.handle('pb:info', () => ({ version: app.getVersion(), electron: process.versions.electron, out: outDir() }));

app.whenReady().then(() => { menu(); createWindow(); });
app.on('window-all-closed', async () => { await drop(); try { require('./drivers/plcsim').shutdown(); } catch (e) { /* ignore */ } try { require('./drivers/pshelper').shutdown(); } catch (e) { /* ignore */ } app.quit(); });

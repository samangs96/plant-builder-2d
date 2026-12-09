'use strict';
/* A PowerShell script kept running as a helper: one JSON request per line on stdin, one JSON answer per line on stdout.
   Used for vendor APIs that only exist as Windows DLLs (TwinCAT ADS through TcAdsDll.dll). */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const readline = require('readline');

function psCandidates() {
  if (process.env.PB_POWERSHELL) return [process.env.PB_POWERSHELL];
  if (process.platform !== 'win32') return ['pwsh'];
  const sys = process.env.SystemRoot || 'C:\\Windows';
  const list = [path.join(sys, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')];
  for (const base of [process.env.ProgramFiles, process.env.ProgramW6432]) if (base) list.push(path.join(base, 'PowerShell', '7', 'pwsh.exe'));
  return list.filter((p, i) => list.indexOf(p) === i && (!path.isAbsolute(p) || fs.existsSync(p)));
}

class Helper {
  constructor(exe, script, log) { this.exe = exe; this.script = script; this.log = log; this.p = null; this.wait = new Map(); this.seq = 1; this.hello = null; this.err = ''; }
  start() {
    return new Promise((resolve) => {
      let p, done = false;
      const fin = (r) => { if (!done) { done = true; resolve(r); } };
      try { p = spawn(this.exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.script], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); }
      catch (e) { fin({ ok: false, error: e.message }); return; }
      this.p = p;
      p.stdin.on('error', () => {});
      const t = setTimeout(() => fin({ ok: false, error: 'PowerShell did not answer in 30 s. ' + this.err.slice(-300) }), 30000);
      p.on('error', (e) => { clearTimeout(t); fin({ ok: false, error: e.message }); });
      p.stderr.on('data', (d) => { this.err = (this.err + d.toString()).slice(-4000); });
      p.on('exit', (code) => {
        this.p = null;
        for (const [, w] of this.wait) w({ ok: false, error: 'helper stopped (' + code + '). ' + this.err.slice(-300) });
        this.wait.clear();
        clearTimeout(t); fin({ ok: false, error: 'PowerShell ended (' + code + '). ' + this.err.slice(-300) });
      });
      readline.createInterface({ input: p.stdout }).on('line', (line) => {
        let m; try { m = JSON.parse(line.replace(/^\uFEFF/, '')); } catch (e) { this.log(path.basename(this.script) + ': ' + line); return; }
        if (m.hello) { clearTimeout(t); this.hello = m; fin(m); return; }
        const w = this.wait.get(m.id); if (w) { this.wait.delete(m.id); w(m); }
      });
    });
  }
  call(cmd, args, ms) {
    if (!this.p) return Promise.resolve({ ok: false, error: 'helper is not running' });
    const id = this.seq++;
    return new Promise((resolve) => {
      const t = setTimeout(() => { this.wait.delete(id); resolve({ ok: false, error: cmd + ': no answer' }); }, ms || 8000);
      this.wait.set(id, (m) => { clearTimeout(t); resolve(m); });
      try { this.p.stdin.write(JSON.stringify(Object.assign({ id, cmd }, args || {})) + '\n'); }
      catch (e) { clearTimeout(t); this.wait.delete(id); resolve({ ok: false, error: e.message }); }
    });
  }
  stop() { if (this.p) { try { this.p.stdin.write(JSON.stringify({ id: 0, cmd: 'quit' }) + '\n'); } catch (e) { /* gone */ } const p = this.p; setTimeout(() => { try { p.kill(); } catch (e) { /* gone */ } }, 800); } }
}

const shared = {};
/* one running helper per script; started on first use */
async function helper(script, log, own) {
  const s = shared[script];
  if (!own && s && s.p) return { h: s };
  let last = 'PowerShell not found';
  for (const exe of psCandidates()) {
    const h = new Helper(exe, script, log || (() => {}));
    const r = await h.start();
    if (r && r.ok) { if (!own) shared[script] = h; return { h }; }
    last = (r && r.error) || last;
    h.stop();
    if (/running scripts is disabled|execution policy|Ausführung von Skripts|Skriptausführung/i.test(last)) return { error: 'PowerShell scripts are blocked on this PC by a policy. Details: ' + last.slice(0, 200), blocked: true };
    if (r && r.hello) break; /* the script ran and said why it cannot work: another PowerShell will not change that */
  }
  return { error: last };
}
function shutdown() { for (const k of Object.keys(shared)) { if (shared[k]) shared[k].stop(); delete shared[k]; } }
module.exports = { helper, shutdown };

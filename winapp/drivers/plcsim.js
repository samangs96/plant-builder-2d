'use strict';
/* S7-PLCSIM Advanced driver: like Factory I/O, the plant writes the PLC inputs and reads the PLC outputs
   of a PLCSIM Advanced instance by tag name. The API is .NET, so a small PowerShell helper (plcsim.ps1) loads it. */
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
  constructor(exe, log) { this.exe = exe; this.log = log; this.p = null; this.wait = new Map(); this.seq = 1; this.hello = null; this.err = ''; }
  start() {
    return new Promise((resolve) => {
      const script = path.join(__dirname, 'plcsim.ps1');
      let p;
      try { p = spawn(this.exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); }
      catch (e) { resolve({ ok: false, error: e.message }); return; }
      this.p = p;
      p.stdin.on('error', () => {});
      const t = setTimeout(() => resolve({ ok: false, error: 'PowerShell did not answer in 20 s. ' + this.err.slice(-300) }), 20000);
      p.on('error', (e) => { clearTimeout(t); resolve({ ok: false, error: e.message }); });
      p.stderr.on('data', (d) => { this.err = (this.err + d.toString()).slice(-4000); });
      p.on('exit', (code) => {
        this.p = null;
        for (const [, w] of this.wait) w({ ok: false, error: 'PLCSIM helper stopped (' + code + '). ' + this.err.slice(-300) });
        this.wait.clear();
        clearTimeout(t); resolve({ ok: false, error: 'PowerShell ended (' + code + '). ' + this.err.slice(-300) });
      });
      readline.createInterface({ input: p.stdout }).on('line', (line) => {
        let m; try { m = JSON.parse(line.replace(/^\uFEFF/, '')); } catch (e) { this.log('plcsim: ' + line); return; }
        if (m.hello) { clearTimeout(t); this.hello = m; resolve(m); return; }
        const w = this.wait.get(m.id); if (w) { this.wait.delete(m.id); w(m); }
      });
    });
  }
  call(cmd, args, ms) {
    if (!this.p) return Promise.resolve({ ok: false, error: 'PLCSIM helper is not running' });
    const id = this.seq++;
    return new Promise((resolve) => {
      const t = setTimeout(() => { this.wait.delete(id); resolve({ ok: false, error: cmd + ': no answer from PLCSIM Advanced' }); }, ms || 8000);
      this.wait.set(id, (m) => { clearTimeout(t); resolve(m); });
      try { this.p.stdin.write(JSON.stringify(Object.assign({ id, cmd }, args || {})) + '\n'); }
      catch (e) { clearTimeout(t); this.wait.delete(id); resolve({ ok: false, error: e.message }); }
    });
  }
  stop() { if (this.p) { try { this.p.stdin.write(JSON.stringify({ id: 0, cmd: 'quit' }) + '\n'); } catch (e) { /* gone */ } const p = this.p; setTimeout(() => { try { p.kill(); } catch (e) { /* gone */ } }, 800); } }
}

let shared = null;
async function helper(log, own) {
  if (!own && shared && shared.p) return { h: shared };
  let last = 'PowerShell not found';
  for (const exe of psCandidates()) {
    const h = new Helper(exe, log || (() => {}));
    const r = await h.start();
    if (r && r.ok) { if (!own) shared = h; return { h }; }
    last = (r && r.error) || last;
    if (/running scripts is disabled|execution policy|Ausführung von Skripts|Skriptausführung/i.test(last)) last = 'PowerShell scripts are blocked on this PC by a policy, so the PLCSIM Advanced helper cannot start. Use the OPC UA driver instead (OPC UA server of the PLCSIM Advanced instance), or ask IT. Details: ' + last.slice(0, 200);
    h.stop();
    /* Windows PowerShell 5.1 runs .NET Framework; if the API needs newer .NET, PowerShell 7 is tried next */
  }
  return { error: last };
}

class PlcSimDriver {
  constructor(log) { this.log = log || (() => {}); this.h = null; this.last = {}; this.n = 0; this.open = false; }

  static async instances(log) {
    const r = await helper(log); if (r.error) return { ok: false, error: r.error };
    return r.h.call('list');
  }
  static async cmd(c) {
    if (!shared || !shared.p) return { ok: false, error: 'Connect first.' };
    return shared.call(c, {}, 70000);
  }

  async connect(cfg) {
    const r = await helper(this.log, !!cfg.mirror); if (r.error) throw new Error(r.error); /* the self-test link gets its own helper */
    this.own = !!cfg.mirror; this.h = r.h; this.cfg = cfg; this.sigs = cfg.signals || [];
    const o = await this.h.call('open', { instance: cfg.instance || '', prefix: cfg.prefix || '', match: cfg.match === 'address' ? 'address' : 'name', mirror: !!cfg.mirror, signals: this.sigs.map((s) => ({ tag: s.tag, d: s.d, t: s.t, a: s.a || '' })) }, 60000);
    if (!o.ok) throw new Error(o.error);
    this.open = true; this.last = {};
    const missing = o.missing || [];
    const found = this.sigs.length - missing.length;
    if (!found && o.mode === 'address') throw new Error(`None of the ${this.sigs.length} signals has an %I / %Q address. Check the Address column of the I/O table.`);
    if (!found) throw new Error(`None of the ${this.sigs.length} signals is a tag in "${o.instance}". Import the tag table (I/O tab) or set the prefix (PlantIO. for the data block), load the PLC and connect again.`);
    return { ok: true, msg: `PLCSIM Advanced "${o.instance}" (${o.state || 'state unknown'}): ${found} of ${this.sigs.length} signals${o.mode === 'address' ? ' by address' : ''}.`, missing, state: o.state };
  }

  async exchange(values) {
    if (!this.open || !this.h) return { ok: false, error: 'not connected' };
    const full = this.n++ % 20 === 0, w = {};
    for (const t in values) { if (full || this.last[t] !== values[t]) w[t] = values[t]; }
    const r = await this.h.call('x', { w }, 4000);
    if (r.ok) { Object.assign(this.last, w); if (r.warn && /DoesNotExist|not exist|Tag list|NotUpToDate/i.test(r.warn) && this.n % 50 === 1) this.h.call('retag', {}, 30000); }
    else this.last = {};
    return r.ok ? { ok: true, values: r.values || {}, state: r.state, warn: r.warn } : { ok: false, error: r.error };
  }

  async disconnect() { this.open = false; if (this.h) { await this.h.call('close'); if (this.own) { this.h.stop(); this.h = null; } } }
}
PlcSimDriver.shutdown = () => { if (shared) shared.stop(); shared = null; };
module.exports = PlcSimDriver;

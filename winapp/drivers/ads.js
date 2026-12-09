'use strict';
/* TwinCAT ADS driver. Reaches the PLC variables by symbol name (default GVL PlantIO, e.g. PlantIO.CV1_Run)
   through the TwinCAT router on this PC: local runtime 127.0.0.1.1.1 port 851, or a remote PLC with a route.
   On a PC with TwinCAT installed it goes through Beckhoff's TcAdsDll.dll (adsnative.ps1): that also works with the
   user-mode runtime of TwinCAT 3.1.4026, whose router closes local TCP connections. Without TwinCAT it uses ADS over TCP. */
const path = require('path');
const { Client } = require('ads-client');
const { helper } = require('./pshelper');

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(+v || 0)));
const ENC = {
  BOOL: [1, (b, v) => b.writeUInt8(v ? 1 : 0, 0), (b) => b.readUInt8(0) !== 0],
  BIT: [1, (b, v) => b.writeUInt8(v ? 1 : 0, 0), (b) => b.readUInt8(0) !== 0],
  BYTE: [1, (b, v) => b.writeUInt8(clamp(v, 0, 255), 0), (b) => b.readUInt8(0)],
  USINT: [1, (b, v) => b.writeUInt8(clamp(v, 0, 255), 0), (b) => b.readUInt8(0)],
  SINT: [1, (b, v) => b.writeInt8(clamp(v, -128, 127), 0), (b) => b.readInt8(0)],
  INT: [2, (b, v) => b.writeInt16LE(clamp(v, -32768, 32767), 0), (b) => b.readInt16LE(0)],
  UINT: [2, (b, v) => b.writeUInt16LE(clamp(v, 0, 65535), 0), (b) => b.readUInt16LE(0)],
  WORD: [2, (b, v) => b.writeUInt16LE(clamp(v, 0, 65535), 0), (b) => b.readUInt16LE(0)],
  DINT: [4, (b, v) => b.writeInt32LE(clamp(v, -2147483648, 2147483647), 0), (b) => b.readInt32LE(0)],
  UDINT: [4, (b, v) => b.writeUInt32LE(clamp(v, 0, 4294967295), 0), (b) => b.readUInt32LE(0)],
  DWORD: [4, (b, v) => b.writeUInt32LE(clamp(v, 0, 4294967295), 0), (b) => b.readUInt32LE(0)],
  REAL: [4, (b, v) => b.writeFloatLE(+v || 0, 0), (b) => b.readFloatLE(0)],
  LREAL: [8, (b, v) => b.writeDoubleLE(+v || 0, 0), (b) => b.readDoubleLE(0)],
};

class AdsDriver {
  constructor(log) { this.log = log || (() => {}); this.client = null; this.map = {}; this.last = {}; this.n = 0; this.stale = false; }

  async connect(cfg) {
    this.cfg = cfg; this.sigs = cfg.signals || [];
    const ams = String(cfg.ams || '127.0.0.1.1.1').trim();
    if (!/^(localhost|\d+\.\d+\.\d+\.\d+\.\d+\.\d+)$/.test(ams)) throw new Error('AMS Net ID looks like 127.0.0.1.1.1 or 192.168.0.10.1.1');
    const pre = cfg.adsPrefix == null ? 'PlantIO.' : String(cfg.adsPrefix);
    if (process.platform === 'win32' && !process.env.PB_ADS_TCP) {
      const r = await helper(path.join(__dirname, 'adsnative.ps1'), this.log, !!cfg.mirror); /* the self-test link gets its own helper */
      this.own = !!cfg.mirror && !r.error;
      if (!r.error) {
        const o = await r.h.call('open', { ams, port: +cfg.port || 851, prefix: pre, signals: this.sigs.map((s) => ({ tag: s.tag, d: s.d, t: s.t })) }, 30000);
        if (!o.ok) throw new Error(o.error);
        this.native = r.h; this.last = {}; this.n = 0;
        const missing = o.missing || [], found = this.sigs.length - missing.length;
        if (!found) throw new Error(`No symbol ${pre}<signal> found on ${o.target}. Add the GVL "PlantIO" (I/O tab, TwinCAT GVL), activate, log in and start the PLC, then connect again.`);
        return { ok: true, msg: `${found} of ${this.sigs.length} signals as ${pre}<signal> (${o.target}).`, missing };
      }
      if (r.blocked) throw new Error(r.error);
      this.log('ads: no TwinCAT ADS DLL here (' + r.error + '), using ADS over TCP');
    }
    this.client = new Client({ targetAmsNetId: ams, targetAdsPort: +cfg.port || 851, autoReconnect: true, reconnectInterval: 2000, timeoutDelay: 3000 });
    this.client.on('plcSymbolVersionChange', () => { this.stale = true; });
    this.client.on('reconnect', () => { this.stale = true; });
    await this.client.connect();
    return this.resolve();
  }

  async resolve() {
    const pre = this.cfg.adsPrefix == null ? 'PlantIO.' : String(this.cfg.adsPrefix);
    const map = {}, missing = [];
    for (const s of this.sigs) {
      try {
        const sym = await this.client.getSymbol(pre + s.tag);
        const type = String(sym.type || '').toUpperCase(), enc = ENC[type];
        if (!enc) { missing.push(s.tag + ' (type ' + type + ')'); continue; }
        map[s.tag] = { d: s.d, ig: sym.indexGroup, io: sym.indexOffset, size: enc[0], enc };
      } catch (e) { missing.push(s.tag); }
    }
    this.map = map; this.last = {};
    this.qTags = this.sigs.filter((s) => s.d === 'Q' && map[s.tag]).map((s) => s.tag);
    const found = Object.keys(map).length;
    if (!found) throw new Error(`No symbol ${pre}<signal> found. Add the GVL "PlantIO" (I/O tab, TwinCAT GVL), activate and log in, then connect again.`);
    return { ok: true, msg: `${found} of ${this.sigs.length} signals as ${pre}<signal>.`, missing };
  }

  async exchange(values) {
    if (this.native) {
      const full = this.n++ % 20 === 0, w = {};
      for (const t in values) if (full || this.last[t] !== values[t]) w[t] = values[t];
      const r = await this.native.call('x', { w }, 4000);
      if (r.ok) Object.assign(this.last, w); else this.last = {};
      return r.ok ? { ok: true, values: r.values || {}, warn: r.warn } : { ok: false, error: r.error };
    }
    if (!this.client) return { ok: false, error: 'not connected' };
    try {
      if (this.stale) { this.stale = false; await this.resolve(); }
      const full = this.n++ % 20 === 0, w = [], wt = [];
      for (const t in values) {
        const m = this.map[t]; if (!m || m.d !== 'I') continue;
        const v = values[t]; if (!full && this.last[t] === v) continue;
        const b = Buffer.alloc(m.size); m.enc[1](b, typeof v === 'boolean' ? v : (+v || 0));
        w.push({ indexGroup: m.ig, indexOffset: m.io, value: b }); wt.push(t);
      }
      let werr = '';
      if (w.length) {
        const res = await this.client.writeRawMulti(w);
        res.forEach((r, i) => { if (r.success) this.last[wt[i]] = values[wt[i]]; else if (!werr) werr = `${wt[i]}: ${r.errorStr || 'error'}`; });
      }
      const out = {};
      if (this.qTags.length) {
        const res = await this.client.readRawMulti(this.qTags.map((t) => ({ indexGroup: this.map[t].ig, indexOffset: this.map[t].io, size: this.map[t].size })));
        res.forEach((r, i) => { if (r.success && r.value) out[this.qTags[i]] = this.map[this.qTags[i]].enc[2](r.value); });
      }
      return werr ? { ok: true, values: out, warn: 'write refused: ' + werr } : { ok: true, values: out };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  async disconnect() {
    const h = this.native; this.native = null;
    if (h) { try { await h.call('close', {}, 3000); } catch (e) { /* gone */ } if (this.own) h.stop(); }
    const c = this.client; this.client = null;
    try { if (c) await c.disconnect(); } catch (e) { /* already gone */ }
  }
}
module.exports = AdsDriver;

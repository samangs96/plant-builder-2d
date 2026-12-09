'use strict';
/* Modbus TCP driver, no extra packages.
   Server mode (default): Plant Builder is the Modbus TCP server, like a remote I/O station. The PLC is the client
     (S7 MB_CLIENT, CODESYS Modbus TCP Master, TwinCAT TF6250 client blocks, any Modbus master).
       sensor  Bool %Ib.x  -> discrete input  b*8+x   (FC2)      actuator Bool %Qb.x -> coil             b*8+x (FC1/5/15)
       sensor  Int  %IWn   -> input register  n/2     (FC4)      actuator Int  %QWn  -> holding register n/2   (FC3/6/16)
   Client mode: the PLC is the server (S7 MB_SERVER, CODESYS Modbus TCP Slave Device, TF6250 server) and Plant Builder
     polls it. Layout "bits": the same numbers as above, seen from the other side: sensors are written as coils /
     holding registers, actuators are read from discrete inputs / input registers (CODESYS slave device).
     Layout "image": the I and Q process images as holding registers: the I image is written at offset wr (register
     wr + byte/2), the Q image is read at offset rd (FC3, or FC4). Byte order "be": the first byte is the high byte
     (Siemens); "le": the first byte is the low byte (CODESYS, TwinCAT).
   32-bit values (DInt, DWord, Real at %IDn / %QDn) use two registers n/2 and n/2+1: high word first, or low word
   first with byte order "le" (CODESYS, TwinCAT). Word = unsigned register, Int = signed register. */
const net = require('net');

const BIT = /^%([IQ])(\d+)\.([0-7])$/i, WORD = /^%([IQ])W(\d+)$/i, DWORD = /^%([IQ])D(\d+)$/i;
const FOUR = { DInt: 1, DWord: 1, Real: 1 };
function where(s) {
  const a = String(s.a || '').trim(), t = s.t || 'Int';
  let m = BIT.exec(a); if (m && t === 'Bool') return { bit: true, byte: +m[2], n: +m[2] * 8 + +m[3], x: +m[3] };
  m = WORD.exec(a); if (m && t !== 'Bool' && !FOUR[t]) return { bit: false, t, k: 1, byte: +m[2], n: Math.floor(+m[2] / 2) };
  m = DWORD.exec(a); if (m && FOUR[t]) return { bit: false, t, k: 2, byte: +m[2], n: Math.floor(+m[2] / 2) };
  return null;
}
const clampInt = (v) => { v = Math.round(+v || 0); return Math.max(-32768, Math.min(32767, v)); };
const u16 = (v) => clampInt(v) & 0xffff, s16 = (v) => (v & 0x8000 ? v - 0x10000 : v);
const lim = (v, lo, hi) => { v = Math.round(+v || 0); return v < lo ? lo : v > hi ? hi : v; };
/* value -> bytes of its type (big-endian, or little-endian with le) */
function enc(t, v, le) {
  const b = Buffer.alloc(FOUR[t] ? 4 : 2);
  if (t === 'Real') le ? b.writeFloatLE(+v || 0, 0) : b.writeFloatBE(+v || 0, 0);
  else if (t === 'DInt') le ? b.writeInt32LE(lim(v, -2147483648, 2147483647), 0) : b.writeInt32BE(lim(v, -2147483648, 2147483647), 0);
  else if (t === 'DWord') le ? b.writeUInt32LE(lim(v, 0, 4294967295), 0) : b.writeUInt32BE(lim(v, 0, 4294967295), 0);
  else if (t === 'Word') le ? b.writeUInt16LE(lim(v, 0, 65535), 0) : b.writeUInt16BE(lim(v, 0, 65535), 0);
  else le ? b.writeInt16LE(clampInt(v), 0) : b.writeInt16BE(clampInt(v), 0);
  return b;
}
function dec(t, b, le) {
  if (t === 'Real') return le ? b.readFloatLE(0) : b.readFloatBE(0);
  if (t === 'DInt') return le ? b.readInt32LE(0) : b.readInt32BE(0);
  if (t === 'DWord') return le ? b.readUInt32LE(0) : b.readUInt32BE(0);
  if (t === 'Word') return le ? b.readUInt16LE(0) : b.readUInt16BE(0);
  return le ? b.readInt16LE(0) : b.readInt16BE(0);
}
/* value <-> registers: one register, or two (high word first, low word first with le) */
function toRegs(e, v, le) { const b = enc(e.t, v, false); if (e.k === 1) return [b.readUInt16BE(0)]; const hi = b.readUInt16BE(0), lo = b.readUInt16BE(2); return le ? [lo, hi] : [hi, lo]; }
function fromRegs(e, r, le) { const b = Buffer.alloc(2 * e.k); if (e.k === 1) b.writeUInt16BE(r[0] & 0xffff, 0); else { b.writeUInt16BE((le ? r[1] : r[0]) & 0xffff, 0); b.writeUInt16BE((le ? r[0] : r[1]) & 0xffff, 2); } return dec(e.t, b, false); }
const EXC = { 1: 'illegal function', 2: 'illegal data address', 3: 'illegal data value', 4: 'server device failure', 6: 'server busy', 10: 'gateway path unavailable', 11: 'gateway target did not respond' };

function plan(sigs) {
  const p = { di: [], ir: [], co: [], hr: [], bad: [], bytes: { I: 0, Q: 0 } };
  for (const s of sigs) {
    const w = where(s); if (!w) { p.bad.push(s.tag); continue; }
    const e = Object.assign({ tag: s.tag, d: s.d }, w);
    if (s.d === 'I') (w.bit ? p.di : p.ir).push(e); else (w.bit ? p.co : p.hr).push(e);
    p.bytes[s.d] = Math.max(p.bytes[s.d], w.byte + (w.bit ? 1 : 2 * w.k));
  }
  return p;
}
const top = (list) => list.reduce((m, e) => Math.max(m, e.n + (e.k || 1)), 0);

/* ---------- server ---------- */
class Server {
  constructor(log, p, cfg) {
    this.log = log; this.p = p; this.unit = cfg.unit; this.le = cfg.order === 'le'; this.clients = new Set(); this.lastReq = 0; this.lastPeer = ''; this.reqs = 0;
    /* the whole Modbus address range: a PLC may read more than the used numbers, that must not fail */
    this.di = new Uint8Array(65536); this.co = new Uint8Array(65536); this.ir = new Uint16Array(65536); this.hr = new Uint16Array(65536);
  }
  listen(port, host) {
    return new Promise((res, rej) => {
      this.srv = net.createServer((c) => this.accept(c));
      this.srv.once('error', (e) => rej(e.code === 'EADDRINUSE' ? new Error(`Port ${port} is already used by another program (another Modbus server or simulator?). Close it or choose another port.`) : e.code === 'EACCES' ? new Error(`Port ${port} is not allowed for this user. Use a port above 1024, e.g. 1502, and set the same port in the PLC.`) : e));
      this.srv.listen(port, host, () => { this.srv.removeAllListeners('error'); this.srv.on('error', (e) => this.log('modbus server: ' + e.message)); res(); });
    });
  }
  accept(c) {
    this.clients.add(c); const peer = (c.remoteAddress || '').replace(/^::ffff:/, '') + ':' + c.remotePort; this.log('modbus: client connected ' + peer);
    let buf = Buffer.alloc(0);
    c.setNoDelay(true);
    c.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 7) {
        const len = buf.readUInt16BE(4); if (buf.readUInt16BE(2) !== 0 || len < 2 || len > 254) { c.destroy(); return; }
        if (buf.length < 6 + len) break;
        const fr = buf.subarray(0, 6 + len); buf = buf.subarray(6 + len);
        const out = this.handle(fr.readUInt8(7), fr.subarray(8));
        const h = Buffer.alloc(7); h.writeUInt16BE(fr.readUInt16BE(0), 0); h.writeUInt16BE(0, 2); h.writeUInt16BE(out.length + 1, 4); h.writeUInt8(fr.readUInt8(6), 6);
        c.write(Buffer.concat([h, out]));
        this.lastReq = Date.now(); this.lastPeer = peer; this.reqs++;
      }
    });
    c.on('close', () => { this.clients.delete(c); this.log('modbus: client closed ' + peer); });
    c.on('error', () => {});
  }
  handle(fc, pdu) {
    const ex = (code) => Buffer.from([fc | 0x80, code]);
    const bits = (arr, a, n) => { if (n < 1 || n > 2000) return ex(3); if (a + n > arr.length) return ex(2); const nb = Math.ceil(n / 8), o = Buffer.alloc(2 + nb); o[0] = fc; o[1] = nb; for (let i = 0; i < n; i++) if (arr[a + i]) o[2 + (i >> 3)] |= 1 << (i & 7); return o; };
    const regs = (arr, a, n) => { if (n < 1 || n > 125) return ex(3); if (a + n > arr.length) return ex(2); const o = Buffer.alloc(2 + 2 * n); o[0] = fc; o[1] = 2 * n; for (let i = 0; i < n; i++) o.writeUInt16BE(arr[a + i], 2 + 2 * i); return o; };
    if (pdu.length < 4 && fc !== 0x11) return ex(3);
    const a = pdu.length >= 2 ? pdu.readUInt16BE(0) : 0, n = pdu.length >= 4 ? pdu.readUInt16BE(2) : 0;
    switch (fc) {
      case 1: return bits(this.co, a, n);
      case 2: return bits(this.di, a, n);
      case 3: return regs(this.hr, a, n);
      case 4: return regs(this.ir, a, n);
      case 5: if (a >= this.co.length) return ex(2); if (n !== 0 && n !== 0xff00) return ex(3); this.co[a] = n ? 1 : 0; return Buffer.concat([Buffer.from([5]), pdu.subarray(0, 4)]);
      case 6: if (a >= this.hr.length) return ex(2); this.hr[a] = n; return Buffer.concat([Buffer.from([6]), pdu.subarray(0, 4)]);
      case 15: { if (n < 1 || n > 1968 || pdu.length < 5 + Math.ceil(n / 8)) return ex(3); if (a + n > this.co.length) return ex(2); for (let i = 0; i < n; i++) this.co[a + i] = (pdu[5 + (i >> 3)] >> (i & 7)) & 1; return Buffer.concat([Buffer.from([15]), pdu.subarray(0, 4)]); }
      case 16: { if (n < 1 || n > 123 || pdu.length < 5 + 2 * n) return ex(3); if (a + n > this.hr.length) return ex(2); for (let i = 0; i < n; i++) this.hr[a + i] = pdu.readUInt16BE(5 + 2 * i); return Buffer.concat([Buffer.from([16]), pdu.subarray(0, 4)]); }
      case 23: { /* read/write multiple registers: write first, then read */
        if (pdu.length < 9) return ex(3);
        const wa = pdu.readUInt16BE(4), wn = pdu.readUInt16BE(6);
        if (wn < 1 || wn > 121 || pdu.length < 9 + 2 * wn) return ex(3); if (wa + wn > this.hr.length) return ex(2);
        for (let i = 0; i < wn; i++) this.hr[wa + i] = pdu.readUInt16BE(9 + 2 * i);
        const r = regs(this.hr, a, n); return r;
      }
      default: return ex(1);
    }
  }
  exchange(values) {
    const p = this.p;
    for (const e of p.di) if (e.tag in values) this.di[e.n] = values[e.tag] ? 1 : 0;
    for (const e of p.ir) if (e.tag in values) toRegs(e, values[e.tag], this.le).forEach((r, i) => { this.ir[e.n + i] = r; });
    const out = {};
    for (const e of p.co) out[e.tag] = !!this.co[e.n];
    for (const e of p.hr) out[e.tag] = fromRegs(e, Array.from(this.hr.subarray(e.n, e.n + e.k)), this.le);
    const idle = Date.now() - this.lastReq;
    if (!this.clients.size) return { ok: true, values: {}, wait: true, warn: 'waiting for the PLC (Modbus client) to connect to this PC, port ' + this.port };
    if (idle > 3000) return { ok: true, values: {}, wait: true, warn: `the PLC is connected (${this.lastPeer}) but sends no requests` };
    return { ok: true, values: out, state: 'polling (' + this.lastPeer + ')' };
  }
  close() { for (const c of this.clients) c.destroy(); this.clients.clear(); return new Promise((r) => { if (this.srv) this.srv.close(() => r()); else r(); }); }
}

/* ---------- client ---------- */
class Client {
  constructor(log, p, cfg) { this.log = log; this.p = p; this.cfg = cfg; this.tid = 0; this.wait = new Map(); this.buf = Buffer.alloc(0); }
  open() {
    const { host, port } = this.cfg;
    return new Promise((res, rej) => {
      const s = net.createConnection({ host, port }); this.s = s; s.setNoDelay(true);
      const t = setTimeout(() => { s.destroy(); rej(new Error(`no answer from ${host}:${port} (is the Modbus server of the PLC on, and the port open?)`)); }, 4000);
      const onErr = (e) => { clearTimeout(t); rej(e.code === 'ECONNREFUSED' ? new Error(`${host}:${port} refused the connection: no Modbus TCP server is running there`) : e); };
      s.once('connect', () => { clearTimeout(t); s.removeListener('error', onErr); s.on('error', (e) => { this.dead = true; this.log('modbus client: ' + e.message); }); res(); });
      s.once('error', onErr);
      s.on('data', (d) => this.rx(d));
      s.on('close', () => { this.dead = true; for (const [, w] of this.wait) w.rej(new Error('connection closed')); this.wait.clear(); });
    });
  }
  rx(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 7) {
      const len = this.buf.readUInt16BE(4);
      if (this.buf.readUInt16BE(2) !== 0 || len < 2 || len > 254) { this.s.destroy(); return; }
      if (this.buf.length < 6 + len) break;
      const fr = this.buf.subarray(0, 6 + len); this.buf = this.buf.subarray(6 + len);
      const w = this.wait.get(fr.readUInt16BE(0)); if (!w) continue;
      this.wait.delete(fr.readUInt16BE(0)); clearTimeout(w.t);
      const pdu = fr.subarray(7);
      if (pdu[0] & 0x80) w.rej(new Error(`Modbus exception ${pdu[1]} (${EXC[pdu[1]] || '?'}) for function ${pdu[0] & 0x7f} at ${w.what}`)); else w.res(pdu);
    }
  }
  req(pdu, what) {
    if (this.dead) return Promise.reject(new Error('connection closed'));
    const id = (this.tid = (this.tid + 1) & 0xffff), h = Buffer.alloc(7);
    h.writeUInt16BE(id, 0); h.writeUInt16BE(0, 2); h.writeUInt16BE(pdu.length + 1, 4); h.writeUInt8(this.cfg.unit & 0xff, 6);
    return new Promise((res, rej) => { const t = setTimeout(() => { this.wait.delete(id); rej(new Error('timeout at ' + what)); }, 3000); this.wait.set(id, { res, rej, t, what }); this.s.write(Buffer.concat([h, pdu])); });
  }
  async readBits(fc, a, n) { const out = []; for (let o = 0; o < n; o += 2000) { const k = Math.min(2000, n - o), q = Buffer.alloc(5); q[0] = fc; q.writeUInt16BE(a + o, 1); q.writeUInt16BE(k, 3); const r = await this.req(q, `${fc === 1 ? 'coil' : 'discrete input'} ${a + o}`); if (r.length < 2 + Math.ceil(k / 8)) throw new Error('short Modbus response at bit ' + (a + o)); for (let i = 0; i < k; i++) out.push((r[2 + (i >> 3)] >> (i & 7)) & 1); } return out; }
  async readRegs(fc, a, n) { const out = []; for (let o = 0; o < n; o += 125) { const k = Math.min(125, n - o), q = Buffer.alloc(5); q[0] = fc; q.writeUInt16BE(a + o, 1); q.writeUInt16BE(k, 3); const r = await this.req(q, `${fc === 3 ? 'holding' : 'input'} register ${a + o}`); if (r.length < 2 + 2 * k) throw new Error('short Modbus response at register ' + (a + o)); for (let i = 0; i < k; i++) out.push(r.readUInt16BE(2 + 2 * i)); } return out; }
  async writeBits(a, arr) { for (let o = 0; o < arr.length; o += 1968) { const k = Math.min(1968, arr.length - o), nb = Math.ceil(k / 8), q = Buffer.alloc(6 + nb); q[0] = 15; q.writeUInt16BE(a + o, 1); q.writeUInt16BE(k, 3); q[5] = nb; for (let i = 0; i < k; i++) if (arr[o + i]) q[6 + (i >> 3)] |= 1 << (i & 7); await this.req(q, 'coil ' + (a + o)); } }
  async writeRegs(a, arr) { for (let o = 0; o < arr.length; o += 123) { const k = Math.min(123, arr.length - o), q = Buffer.alloc(6 + 2 * k); q[0] = 16; q.writeUInt16BE(a + o, 1); q.writeUInt16BE(k, 3); q[5] = 2 * k; for (let i = 0; i < k; i++) q.writeUInt16BE(arr[o + i] & 0xffff, 6 + 2 * i); await this.req(q, 'holding register ' + (a + o)); } }

  /* span of the used numbers of a list: write / read only that block */
  static span(list) { if (!list.length) return null; let lo = Infinity, hi = -1; for (const e of list) { lo = Math.min(lo, e.n); hi = Math.max(hi, e.n + (e.k || 1) - 1); } return [lo, hi - lo + 1]; }

  async exchange(values) {
    const p = this.p, c = this.cfg, out = {};
    if (c.layout === 'image') {
      const be = c.order !== 'le';
      const nI = Math.ceil(p.bytes.I / 2), nQ = Math.ceil(p.bytes.Q / 2);
      if (nI) {
        const img = Buffer.alloc(nI * 2);
        for (const e of p.di) if (values[e.tag]) img[e.byte] |= 1 << e.x;
        /* each value in the byte order of the PLC's process image; registers read the image in the same order,
           so an INT is the register value in both orders */
        for (const e of p.ir) enc(e.t, values[e.tag], !be).copy(img, e.byte);
        const regs = []; for (let r = 0; r < nI; r++) regs.push(be ? img.readUInt16BE(2 * r) : img.readUInt16LE(2 * r));
        await this.writeRegs(c.wr, regs);
      }
      if (nQ) {
        const regs = await this.readRegs(c.fc === 4 ? 4 : 3, c.rd, nQ), img = Buffer.alloc(nQ * 2);
        regs.forEach((v, r) => { if (be) img.writeUInt16BE(v, 2 * r); else img.writeUInt16LE(v, 2 * r); });
        for (const e of p.co) out[e.tag] = !!((img[e.byte] >> e.x) & 1);
        for (const e of p.hr) out[e.tag] = dec(e.t, img.subarray(e.byte, e.byte + 2 * e.k), !be);
      }
      return { ok: true, values: out };
    }
    /* layout "bits" */
    let sp = Client.span(p.di); if (sp) { const a = new Array(sp[1]).fill(0); for (const e of p.di) a[e.n - sp[0]] = values[e.tag] ? 1 : 0; await this.writeBits(sp[0], a); }
    const le = c.order === 'le';
    sp = Client.span(p.ir); if (sp) { const a = new Array(sp[1]).fill(0); for (const e of p.ir) toRegs(e, values[e.tag], le).forEach((r, i) => { a[e.n - sp[0] + i] = r; }); await this.writeRegs(sp[0], a); }
    sp = Client.span(p.co); if (sp) { const r = await this.readBits(2, sp[0], sp[1]); for (const e of p.co) out[e.tag] = !!r[e.n - sp[0]]; }
    sp = Client.span(p.hr); if (sp) { const r = await this.readRegs(4, sp[0], sp[1]); for (const e of p.hr) out[e.tag] = fromRegs(e, r.slice(e.n - sp[0], e.n - sp[0] + e.k), le); }
    return { ok: true, values: out };
  }
  /* read-only check on connect: verifies the configured Modbus areas exist without overwriting PLC coils/registers with 0 */
  async probe() {
    const p = this.p, c = this.cfg;
    if (c.layout === 'image') {
      const nI = Math.ceil(p.bytes.I / 2), nQ = Math.ceil(p.bytes.Q / 2);
      if (nI) await this.readRegs(3, c.wr, nI);
      if (nQ) await this.readRegs(c.fc === 4 ? 4 : 3, c.rd, nQ);
      return;
    }
    let sp = Client.span(p.di); if (sp) await this.readBits(1, sp[0], sp[1]);
    sp = Client.span(p.ir); if (sp) await this.readRegs(3, sp[0], sp[1]);
    sp = Client.span(p.co); if (sp) await this.readBits(2, sp[0], sp[1]);
    sp = Client.span(p.hr); if (sp) await this.readRegs(4, sp[0], sp[1]);
  }
  close() { try { this.s.destroy(); } catch (e) { /* gone */ } return Promise.resolve(); }
}

class ModbusDriver {
  constructor(log) { this.log = log || (() => {}); this.x = null; }
  async connect(cfg) {
    const sigs = cfg.signals || [], p = plan(sigs);
    if (!(p.di.length + p.ir.length + p.co.length + p.hr.length)) throw new Error('no signal has a usable address (I/O table: %I0.0, %Q0.0, %IW64 …)');
    const mode = cfg.mbMode === 'client' ? 'client' : 'server';
    const port = +cfg.mbPort || 502, unit = cfg.mbUnit == null || cfg.mbUnit === '' ? 1 : +cfg.mbUnit;
    const missing = p.bad.map((t) => t + ' (no address)');
    if (mode === 'server') {
      const s = new Server(this.log, p, { unit, order: cfg.mbOrder === 'le' ? 'le' : 'be' });
      s.port = port; await s.listen(port, cfg.mbBind || '0.0.0.0'); this.x = s;
      return { ok: true, msg: `Modbus TCP server on port ${port}: ${p.di.length} discrete inputs, ${p.ir.length} input registers, ${p.co.length} coils, ${p.hr.length} holding registers. The PLC is the client.`, missing };
    }
    const host = String(cfg.mbHost || '127.0.0.1').trim();
    const c = new Client(this.log, p, { host, port, unit, layout: cfg.mbLayout === 'image' ? 'image' : 'bits', wr: +cfg.mbWr || 0, rd: cfg.mbRd == null || cfg.mbRd === '' ? 100 : +cfg.mbRd, fc: +cfg.mbFc === 4 ? 4 : 3, order: cfg.mbOrder === 'le' ? 'le' : 'be' });
    await c.open();
    try { await c.probe(); } catch (e) { await c.close(); throw new Error(`connected to ${host}:${port}, but ${e.message}. Check the Modbus areas of the PLC (Connection > Modbus map).`); }
    this.x = c;
    return { ok: true, msg: `Modbus TCP client to ${host}:${port} (unit ${unit}, layout ${c.cfg.layout}).`, missing };
  }
  async exchange(values) {
    if (!this.x) return { ok: false, error: 'not connected' };
    try { return await this.x.exchange(values); } catch (e) { return { ok: false, error: e.message }; }
  }
  async disconnect() { const x = this.x; this.x = null; if (x) await x.close(); }
}
ModbusDriver.where = where; ModbusDriver.plan = plan; ModbusDriver.toRegs = toRegs; ModbusDriver.fromRegs = fromRegs; ModbusDriver.Server = Server;
module.exports = ModbusDriver;

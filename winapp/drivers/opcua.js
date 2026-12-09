'use strict';
/* OPC UA driver: S7-1500 (also in PLCSIM Advanced), CODESYS, TwinCAT OPC UA server, any OPC UA PLC.
   The plant writes the I signals (sensors) and reads the Q signals (actuators).
   Node ids: a pattern with {tag}, or found by browsing the server for variables named like the signals. */
let opc = null;
const load = async () => opc || (opc = await import('node-opcua-client'));
/* "localhost" and PC names: IPv4 first. On some PCs a second OPC UA program (a discovery server) answers on the
   IPv6 address of port 4840 (::1), so the default order reached it instead of the PLC (CODESYS: ERR
   BadServiceUnsupported). The PLC is tried on IPv4 first; IPv6 is still tried when IPv4 is refused. */
try { require('dns').setDefaultResultOrder('ipv4first'); } catch (e) { /* older Node: nothing to do */ }
const good = (sc) => !!sc && ((sc.value >>> 30) === 0);
const path = require('path'), os = require('os'), crypto = require('crypto');

/* Plant Builder's own OPC UA certificate store (<user data>/opcua-pki). It holds the Plant Builder certificate (the PLC
   must trust it for Sign / Sign & encrypt) and the PLC certificates. A PLC certificate is trusted on first use, like
   pressing "Trust" in other OPC UA clients; it stays in trusted/certs (delete it there to stop trusting that PLC). */
let cmLoad = null;
function certManager() {
  if (!cmLoad) cmLoad = (async () => {
    const { OPCUACertificateManager } = await import('node-opcua-certificate-manager');
    let dir = null;
    try { const e = require('electron'); if (e && e.app && e.app.getPath) dir = path.join(e.app.getPath('userData'), 'opcua-pki'); } catch (x) { /* not in Electron */ }
    if (!dir) dir = path.join(os.homedir(), '.plantbuilder', 'opcua-pki');
    const cm = new OPCUACertificateManager({ name: 'PKI', rootFolder: dir, automaticallyAcceptUnknownCertificate: true });
    await cm.initialize();
    cm.referenceCounter++; /* our own hold: the store lives as long as the app */
    return cm;
  })().catch((e) => { cmLoad = null; throw e; });
  return cmLoad;
}
/* SHA-1 thumbprint of the first certificate in a DER buffer (a chain is several certificates one after another) */
function thumb(der) {
  if (!der || der.length < 4) return '';
  let n = der[1], len = 2 + n;
  if (n & 0x80) { const k = n & 0x7f; n = 0; for (let i = 0; i < k; i++) n = n * 256 + der[2 + i]; len = 2 + k + n; }
  return crypto.createHash('sha1').update(der.subarray(0, Math.min(len, der.length))).digest('hex').toUpperCase();
}

class OpcUaDriver {
  constructor(log) { this.log = log || (() => {}); this.client = null; this.session = null; this.map = {}; this.last = {}; this.n = 0; this.cfg = null; this.broken = false; this.retryAt = 0; }

  async connect(cfg) {
    const o = await load();
    this.cfg = cfg; this.sigs = cfg.signals || [];
    const ep = String(cfg.endpoint || '').trim();
    if (!/^opc\.tcp:\/\//i.test(ep)) throw new Error('Endpoint must start with opc.tcp://, for example opc.tcp://192.168.0.1:4840');
    const M = o.MessageSecurityMode, S = o.SecurityPolicy;
    const mode = cfg.security === 'sign' ? M.Sign : cfg.security === 'signencrypt' ? M.SignAndEncrypt : M.None;
    /* Sign / Sign & encrypt: the policies most PLCs offer, the most common first; the first one the server has is taken */
    const policies = mode === M.None ? [S.None] : [S.Basic256Sha256, S.Aes128_Sha256_RsaOaep, S.Aes256_Sha256_RsaPss];
    const cm = await certManager();
    const noEndpoint = /Cannot find an Endpoint matching|cannot find endpoint for securityMode/i;
    for (const policy of policies) {
      try { return await this.connect1(o, cfg, ep, mode, policy, cm); }
      catch (e) {
        await this.close();
        if (!noEndpoint.test(e.message)) throw e;
        this.log('opcua: the server has no ' + M[mode] + ' endpoint with ' + String(policy).split('#')[1]);
      }
    }
    throw new Error('connect: the server offers no ' + (mode === M.Sign ? 'Sign' : 'Sign & encrypt') + ' connection (does the PLC\'s OPC UA server have a certificate?). Use Security None, or create the OPC UA server certificate in the PLC (CODESYS: Security Screen > Devices > OPC UA Server).');
  }

  async connect1(o, cfg, ep, mode, policy, cm) {
    const secure = mode !== o.MessageSecurityMode.None;
    this.client = o.OPCUAClient.create({
      applicationName: 'Plant Builder 2D', endpointMustExist: false,
      securityMode: mode, securityPolicy: policy, clientCertificateManager: cm,
      connectionStrategy: { maxRetry: 1, initialDelay: 400, maxDelay: 1500 },
      keepSessionAlive: true, requestedSessionTimeout: 60000, transportTimeout: 8000,
    });
    this.client.on('connection_lost', () => { this.broken = true; });
    this.client.on('connection_reestablished', () => { this.broken = false; });
    /* the messages of the connect, one line in Help > Connection log ("> request", "< response") */
    const trace = [], nm = (m) => String((m && m.schema && m.schema.name) || (m && m.constructor && m.constructor.name) || '?');
    const onSend = (m) => { if (trace.length < 40) trace.push('>' + nm(m).replace(/Request$/, '')); };
    const onRecv = (m) => { if (trace.length < 40) { const r = m && m.responseHeader && m.responseHeader.serviceResult; trace.push('<' + nm(m).replace(/Response$/, '') + (r && r.value ? ' ' + r.name : '')); } };
    const client = this.client;
    client.on('send_request', onSend); client.on('receive_response', onRecv);
    const endTrace = () => { client.removeListener('send_request', onSend); client.removeListener('receive_response', onRecv); if (trace.length) this.log('opcua: messages ' + trace.splice(0).join(' ')); };
    /* each step says which one failed, in the message and (with the call chain) in Help > Connection log */
    const step = async (name, fn) => {
      try { const r = await fn(); this.log('opcua: ' + name + ' ok'); return r; }
      catch (e) { this.log('opcua: ' + name + ' failed: ' + e.message + ' | ' + String(e.stack || '').split('\n').slice(1, 7).map((x) => x.trim()).join(' < ')); const msg = String(e.message || e).trim().replace(/^serviceResult = /, ''); throw new Error(name + ': ' + msg + this.hint(msg)); }
    };
    try {
      await step('connect', () => client.connect(ep));
      if (secure) this.log('opcua: secure connection ' + o.MessageSecurityMode[mode] + ' ' + String(policy).split('#')[1] + ', PLC certificate ' + thumb(client.serverCertificate) + ' trusted');
      this.logins(o);
      const user = cfg.user ? { type: o.UserTokenType.UserName, userName: cfg.user, password: cfg.password || '' } : undefined;
      this.session = await step('session' + (cfg.user ? ' (user ' + cfg.user + ')' : ' (anonymous)'), () => client.createSession(user));
    } finally {
      endTrace();
      if (secure) { try { this.log('opcua: Plant Builder certificate "Plant Builder 2D", thumbprint ' + thumb(client.getCertificate()) + ', in ' + cm.rootDir); } catch (e) { /* none yet */ } }
    }
    const res = await step('signals', () => this.resolve());
    this.broken = false;
    return res;
  }

  /* What the server offers, into the log. An endpoint that lists no login types at all (CODESYS 3.5.21 and SP22 do
     this) would make node-opcua give up before asking the server: then the usual ones are offered, anonymous and
     user name, and the server itself decides. */
  logins(o) {
    const eps = (this.client && this.client._serverEndpoints) || [];
    const pol = (u) => String(u || '').split('#')[1] || '';
    if (!eps.length) return;
    this.log('opcua: server endpoints: ' + eps.map((e) => e.endpointUrl + ' ' + o.MessageSecurityMode[e.securityMode] + (pol(e.securityPolicyUri) ? '/' + pol(e.securityPolicyUri) : '') +
      ', certificate ' + (e.serverCertificate && e.serverCertificate.length ? 'yes' : 'no') + ', logins ' +
      ((e.userIdentityTokens || []).map((t) => o.UserTokenType[t.tokenType] + (pol(t.securityPolicyUri) ? '/' + pol(t.securityPolicyUri) : '')).join('+') || 'none listed')).join(' | '));
    let n = 0;
    for (const e of eps) {
      if (e.userIdentityTokens && e.userIdentityTokens.length) continue;
      e.userIdentityTokens = [
        new o.UserTokenPolicy({ policyId: 'Anonymous', tokenType: o.UserTokenType.Anonymous }),
        new o.UserTokenPolicy({ policyId: '', tokenType: o.UserTokenType.UserName }),
      ];
      n++;
    }
    if (n) this.log('opcua: the server lists no login types; the login is sent anyway and the server decides');
  }

  /* a short tip for the errors people meet when they connect */
  hint(m) {
    if (/BadSecurityChecksFailed|BadCertificateUntrusted|BadCertificateInvalid|rejected by (the )?server|socket has been disconnected by third party/i.test(m) && this.cfg && this.cfg.security && this.cfg.security !== 'none')
      return '. The PLC does not trust the Plant Builder certificate yet: trust "Plant Builder 2D" in the PLC (CODESYS: Security Screen > Devices > Quarantined Certificates, move it to Trusted Certificates). Plant Builder keeps trying and connects by itself after that.';
    if (/BadServiceUnsupported/.test(m)) return '. This address answers like an OPC UA discovery server, not like a PLC: use the address of the PLC itself (on this PC try opc.tcp://127.0.0.1:4840).';
    if (/BadUserAccessDenied/.test(m)) return '. User name or password is wrong, or this user may not use OPC UA.';
    if (/BadIdentityToken|user token policy/i.test(m)) return (this.cfg && this.cfg.user)
      ? '. The PLC refused this login. Check the user and password; some PLCs take a password only with Security Sign & encrypt.'
      : '. The PLC does not allow anonymous login: enter User and Password.';
    return '';
  }

  async resolve() {
    const o = opc, cfg = this.cfg, tags = this.sigs.map((s) => s.tag);
    const ids = {}; let how = '';
    const tpl = String(cfg.template || '').trim();
    if (tpl && tpl.includes('{tag}')) { for (const t of tags) ids[t] = tpl.split('{tag}').join(t); how = 'node id pattern'; }
    else { const f = await this.browseFor(new Set(tags)); Object.assign(ids, f.ids); how = `found by name (${f.nodes} nodes browsed${f.amb.length ? ', several matches for ' + f.amb.slice(0, 4).join(', ') : ''})`; }
    const missing = [], map = {}, list = tags.filter((t) => ids[t]);
    const nodes = [];
    for (const t of list) { try { nodes.push({ t, id: o.resolveNodeId(ids[t]) }); } catch (e) { missing.push(t); } }
    const dvs = nodes.length ? await this.session.read(nodes.map((n) => ({ nodeId: n.id, attributeId: o.AttributeIds.Value }))) : [];
    dvs.forEach((dv, i) => {
      const n = nodes[i], s = this.sigs.find((x) => x.tag === n.t);
      if (good(dv.statusCode) && dv.value) map[n.t] = { id: n.id, d: s.d, dt: dv.value.dataType };
      else missing.push(n.t);
    });
    for (const t of tags) if (!ids[t]) missing.push(t);
    this.map = map; this.last = {};
    this.qTags = this.sigs.filter((s) => s.d === 'Q' && map[s.tag]).map((s) => s.tag);
    this.qRead = this.qTags.map((t) => ({ nodeId: map[t].id, attributeId: o.AttributeIds.Value }));
    const found = Object.keys(map).length;
    if (!found) throw new Error('None of the plant signals was found on this server (' + how + '). Check the node id pattern, or that the PLC has the PlantIO variables.');
    return { ok: true, msg: `${found} of ${tags.length} signals, ${how}.`, missing };
  }

  async browseFor(want) {
    const o = opc, ids = {}, cand = {}, amb = [];
    let level = [{ id: o.resolveNodeId('ObjectsFolder'), path: '' }];
    const seen = new Set(); let count = 0;
    const done = () => [...want].every((t) => cand[t] && cand[t].some((c) => /plantio/i.test(c.path)));
    for (let depth = 0; depth < 10 && level.length && count < 40000 && !done(); depth++) {
      const next = [];
      for (let i = 0; i < level.length; i += 40) {
        const chunk = level.slice(i, i + 40);
        const res = await this.session.browse(chunk.map((n) => ({
          nodeId: n.id, browseDirection: o.BrowseDirection.Forward, referenceTypeId: 'HierarchicalReferences',
          includeSubtypes: true, nodeClassMask: o.NodeClassMask.Object | o.NodeClassMask.Variable, resultMask: 63,
        })));
        for (let k = 0; k < res.length; k++) {
          let refs = res[k].references || []; let cp = res[k].continuationPoint;
          while (cp && cp.length) { const r2 = await this.session.browseNext([cp], false); refs = refs.concat(r2[0].references || []); cp = r2[0].continuationPoint; }
          for (const r of refs) {
            if (r.nodeId.namespace === 0) continue; /* Server object and standard nodes */
            const key = r.nodeId.toString(); if (seen.has(key)) continue; seen.add(key); count++;
            const name = r.browseName && r.browseName.name, path = chunk[k].path + '/' + name;
            const isVar = r.nodeClass === o.NodeClass.Variable;
            if (isVar && want.has(name)) (cand[name] = cand[name] || []).push({ id: key, path });
            if (!isVar || depth < 7) next.push({ id: r.nodeId, path });
          }
        }
      }
      level = next;
    }
    for (const t of want) {
      const c = cand[t]; if (!c) continue;
      const pref = c.filter((x) => /plantio/i.test(x.path));
      const pick = (pref.length ? pref : c)[0];
      if ((pref.length || c.length) > 1) amb.push(t);
      ids[t] = pick.id;
    }
    return { ids, nodes: count, amb };
  }

  conv(dt, v) {
    const D = opc.DataType;
    if (dt === D.Boolean) return !!v;
    if (dt === D.Float || dt === D.Double) return +v || 0;
    if (dt === D.Int64) { const x = Math.round(+v) || 0; return [Math.floor(x / 0x100000000) | 0, x >>> 0]; }
    if (dt === D.UInt64) { const x = Math.max(0, Math.round(+v) || 0); return [Math.floor(x / 0x100000000) >>> 0, x >>> 0]; }
    /* clamp to the type, so an out-of-range value is written as the limit instead of being refused */
    const R = { [D.SByte]: [-128, 127], [D.Byte]: [0, 255], [D.Int16]: [-32768, 32767], [D.UInt16]: [0, 65535], [D.Int32]: [-2147483648, 2147483647], [D.UInt32]: [0, 4294967295] }[dt];
    const x = Math.round(+v) || 0;
    return R ? Math.max(R[0], Math.min(R[1], x)) : x;
  }

  async exchange(values) {
    if (!this.cfg) return { ok: false, error: 'not connected' };
    if (this.broken || !this.session) {
      if (Date.now() < this.retryAt) return { ok: false, error: 'connection lost, retrying' };
      this.retryAt = Date.now() + 3000;
      try { await this.close(); await this.connect(this.cfg); } catch (e) { return { ok: false, error: 'reconnect failed: ' + e.message }; }
    }
    const o = opc;
    try {
      const full = this.n++ % 20 === 0, w = [], wt = [];
      for (const t in values) {
        const m = this.map[t]; if (!m || m.d !== 'I') continue;
        const v = values[t]; if (!full && this.last[t] === v) continue;
        w.push({ nodeId: m.id, attributeId: o.AttributeIds.Value, value: { value: { dataType: m.dt, value: this.conv(m.dt, v) } } }); wt.push(t);
      }
      let werr = '';
      if (w.length) {
        const sc = await this.session.write(w);
        sc.forEach((s, i) => { if (good(s)) this.last[wt[i]] = values[wt[i]]; else if (!werr) werr = `${wt[i]}: ${s.name || s.toString()}`; });
      }
      const out = {};
      if (this.qRead.length) {
        const dvs = await this.session.read(this.qRead);
        dvs.forEach((dv, i) => {
          if (!good(dv.statusCode) || !dv.value) return;
          let v = dv.value.value;
          if (Array.isArray(v)) v = (dv.value.dataType === o.DataType.Int64 ? (v[0] | 0) : (v[0] >>> 0)) * 0x100000000 + (v[1] >>> 0);
          out[this.qTags[i]] = typeof v === 'boolean' ? v : +v;
        });
      }
      return werr ? { ok: true, values: out, warn: 'write refused: ' + werr } : { ok: true, values: out };
    } catch (e) {
      this.broken = true; this.retryAt = Date.now() + 1500;
      return { ok: false, error: e.message };
    }
  }

  async close() {
    const s = this.session, c = this.client; this.session = null; this.client = null;
    try { if (s) await s.close(); } catch (e) { /* already gone */ }
    try { if (c) await c.disconnect(); } catch (e) { /* already gone */ }
  }
  async disconnect() { this.cfg = null; await this.close(); this.broken = false; }
}
module.exports = OpcUaDriver;

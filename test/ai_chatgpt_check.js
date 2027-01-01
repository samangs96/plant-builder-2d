/* "Continue with ChatGPT" with a fake OpenAI: sign-in, checks of the answer, renewal, sign-out. No internet. */
'use strict';
const http = require('http'), crypto = require('crypto'), assert = require('assert'), L = require('../winapp/drivers/ai_chatgpt');
let n = 0; const ok = (c, t) => { assert.ok(c, t); n++; }, no = async (p, re) => { await assert.rejects(p, re); n++; };
const kp = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), bad = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), E = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (c, k) => { const s = E({ alg: 'RS256', kid: 'k1' }) + '.' + E(c); return s + '.' + crypto.sign('sha256', Buffer.from(s), (k || kp).privateKey).toString('base64url'); };
(async () => {
  let rec = null, mode = '', nonce = '', chal = '', seen = [], refreshes = 0; const store = { get: () => rec, set: (r) => { rec = JSON.parse(JSON.stringify(r)); } };
  const srv = http.createServer((q, s) => { let d = ''; q.on('data', (c) => { d += c; }); q.on('end', () => {
    const f = Object.fromEntries(new URLSearchParams(d)), J = (c, o) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(o ? JSON.stringify(o) : ''); }; if (d) seen.push({ url: q.url, f });
    if (q.url === '/conf') return J(200, { jwks_uri: B + '/jwks', revocation_endpoint: B + '/revoke' }); if (q.url === '/jwks') return J(200, { keys: [Object.assign(kp.publicKey.export({ format: 'jwk' }), { kid: 'k1' })] }); if (q.url === '/revoke') return J(mode === 'norevoke' ? 500 : 200);
    if (f.grant_type === 'refresh_token') { refreshes++; return mode === 'dead' ? J(400, { error: 'invalid_grant' }) : mode === 'down' ? J(503) : setTimeout(() => J(200, { access_token: 'AT' + refreshes, refresh_token: 'RT' + refreshes, expires_in: 3600 }), 50); }
    if (crypto.createHash('sha256').update(f.code_verifier).digest('base64url') !== chal) return J(400, { error: 'invalid_grant' });
    const c = { iss: mode === 'iss' ? 'https://evil.example' : L.ISS, aud: f.client_id, sub: 'u1', email: 'a@b.de', nonce: mode === 'nonce' ? 'x' : nonce, exp: Date.now() / 1000 + 600 };
    J(200, { id_token: jwt(c, mode === 'sig' ? bad : kp), access_token: 'AT', refresh_token: 'RT', expires_in: 3600, scope: mode === 'scope' ? 'openid' : 'openid ' + L.PLAN });
  }); }); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const B = `http://127.0.0.1:${srv.address().port}`, o = { urls: { authorize: B + '/authorize', token: B + '/token', conf: B + '/conf' } };
  let au = null; const get = (u) => new Promise((r) => http.get(u, (s) => { s.resume(); s.on('end', () => r(s.statusCode)); }).on('error', () => r(0)));
  const browser = (extra) => async (u) => { const p = new URL(u).searchParams; au = p; nonce = p.get('nonce'); chal = p.get('code_challenge'); const cb = p.get('redirect_uri'), id = p.get('client_id') === 'dynamic_agent_client' ? '&client_id=oaiapp_1' : '';
    if (extra === 'attack') { ok(await get(cb + '?code=evil&state=wrong') === 400 && await get(cb.replace('/auth/callback', '/other')) === 404, 'foreign calls refused'); }
    get(cb + (extra === 'deny' ? '?error=access_denied' : '?code=c1' + (extra || '&x=').replace('attack', '') + id) + '&state=' + p.get('state')); };
  await no(L.login(store, browser('deny'), o), /cancelled/); ok(rec.host_id && !rec.client_id && !rec.access_token, 'number of this PC is kept'); const host = rec.host_id;
  for (const m of ['iss', 'nonce', 'sig', 'scope']) { mode = m; await no(L.login(store, browser(), o), m === 'scope' ? /not allowed/ : /ID token/); ok(!rec.access_token, 'nothing saved: ' + m); } mode = '';
  const r = await L.login(store, browser('attack'), o); ok(r.email === 'a@b.de' && rec.client_id === 'oaiapp_1' && rec.access_token === 'AT', 'signed in');
  ok(au.get('ext_agent_host_id') === host && /^urn:uuid:/.test(host) && au.get('agent_name_hint') === 'Plant Builder 2D' && au.get('code_challenge_method') === 'S256' && /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/.test(au.get('redirect_uri')) && au.get('scope').includes(L.PLAN), 'form of the sign-in');
  ok(await L.token(store, o) === 'AT' && refreshes === 0, 'token still good'); rec.exp = Date.now() + 1000;
  const t = await Promise.all([L.token(store, o), L.token(store, o), L.token(store, o)]); ok(refreshes === 1 && t.every((x) => x === 'AT1') && rec.refresh_token === 'RT1', 'renewed once for three questions');
  rec.exp = 0; mode = 'down'; await no(L.token(store, o), /later/); ok(rec.refresh_token === 'RT1', 'kept when OpenAI is down'); mode = 'dead'; await no(L.token(store, o), /again/); ok(!rec.access_token && rec.client_id === 'oaiapp_1', 'ended: tokens gone, registration kept'); mode = '';
  await L.login(store, browser(), o); ok(au.get('client_id') === 'oaiapp_1' && !au.get('agent_name_hint') && au.get('ext_agent_host_id') === host, 'second sign-in uses the same registration');
  ok(await L.logout(store, o) && !rec.access_token && !rec.id_token && seen.pop().f.token === 'RT', 'signed out and revoked'); await no(L.token(store, o), /first/);
  await L.login(store, browser(), o); mode = 'norevoke'; ok(await L.logout(store, o) === false && !rec.access_token, 'says when OpenAI did not confirm'); mode = '';
  const p1 = L.login(store, () => {}, o), p2 = L.login(store, browser(), o); await no(p1, /new sign-in/); ok((await p2).sub === 'u1', 'a second click starts again'); await no(L.login(store, () => {}, { ...o, ms: 80 }), /5 minutes/);
  console.log('ai_chatgpt_check: ' + n + ' checks OK'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

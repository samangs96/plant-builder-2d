/* Plant Builder 2D - "Continue with ChatGPT": the assistant uses the ChatGPT plan of the user, without an API key.
   The official way of OpenAI for open-source apps on the own PC (developers.openai.com/siwc/token-sharing-open-source):
   sign-in in the normal browser, PKCE, the answer comes back to 127.0.0.1. The app never sees the password. */
'use strict';
const crypto = require('crypto'), http = require('http'), https = require('https');
const ISS = 'https://auth.openai.com', RES = 'https://api.openai.com/v1', PLAN = 'chatgpt.tokens.use.direct';
const URLS = { authorize: ISS + '/api/accounts/authorize', token: ISS + '/api/accounts/oauth/token', conf: ISS + '/.well-known/openid-configuration' };
const b64 = (b) => Buffer.from(b).toString('base64url'), rnd = (n) => b64(crypto.randomBytes(n));
function call(method, url, form, ms) {
  return new Promise((resolve, reject) => {
    const u = new URL(url), b = form ? Buffer.from(new URLSearchParams(form).toString()) : null;
    const r = (u.protocol === 'http:' ? http : https).request(u, { method, timeout: ms || 30000, headers: Object.assign({ accept: 'application/json' }, b ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': b.length } : {}) }, (s) => {
      const d = []; s.on('data', (c) => d.push(c)); s.on('error', reject); s.on('end', () => { let j = null; try { j = JSON.parse(Buffer.concat(d).toString('utf8')); } catch (e) { /* empty */ } resolve({ status: s.statusCode, j }); });
    });
    r.on('error', reject); r.on('timeout', () => r.destroy(new Error('No answer from OpenAI in time.'))); if (b) r.write(b); r.end();
  });
}
/* signature, issuer, audience, time and nonce of the ID token */
function verify(tok, jwks, aud, nonce, now) {
  const p = String(tok || '').split('.'); if (p.length !== 3) throw new Error('bad ID token');
  const h = JSON.parse(Buffer.from(p[0], 'base64url')), c = JSON.parse(Buffer.from(p[1], 'base64url')), k = (jwks.keys || []).find((x) => x.kid === h.kid);
  if (!k || !/^(RS|ES)256$/.test(h.alg) || (k.kty === 'RSA') !== (h.alg === 'RS256')) throw new Error('unknown key of the ID token');
  const key = crypto.createPublicKey({ key: k, format: 'jwk' });
  if (!crypto.verify('sha256', Buffer.from(p[0] + '.' + p[1]), h.alg === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' } : key, Buffer.from(p[2], 'base64url'))) throw new Error('wrong signature of the ID token');
  const t = (now || Date.now()) / 1000, a = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (c.iss !== ISS || !a.includes(aud) || !(c.exp > t - 60) || c.nonce !== nonce || !c.sub) throw new Error('the ID token is not for this sign-in');
  return c;
}
const page = (t) => `<!doctype html><meta charset="utf-8"><title>Plant Builder 2D</title><body style="font:16px system-ui;text-align:center;padding-top:18vh"><h2>Plant Builder 2D</h2><p>${t}</p>`;
let cur = null; /* only one sign-in at a time */
/* store: { get() -> record, set(record) }; open(url) opens the browser. Resolves with the record. */
function login(store, open, o) {
  const U = Object.assign({}, URLS, o && o.urls), old = store.get() || {}; if (cur) cur(new Error('A new sign-in was started.'));
  const host = old.host_id || 'urn:uuid:' + crypto.randomUUID(), first = !old.client_id, state = rnd(24), nonce = rnd(24), ver = rnd(48);
  if (!old.host_id) store.set(Object.assign({}, old, { host_id: host }));
  return new Promise((resolve, reject) => {
    let srv = null, tm = null, busy = false;
    const end = (e, v) => { if (!srv) return; clearTimeout(tm); const s = srv; srv = null; cur = null; s.close(); if (s.closeAllConnections) setTimeout(() => s.closeAllConnections(), 500); if (e) reject(e); else resolve(v); };
    srv = http.createServer(async (q, s) => {
      const say = (c, t) => { s.writeHead(c, { 'content-type': 'text/html; charset=utf-8', connection: 'close', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }); s.end(page(t)); };
      const u = new URL(q.url, 'http://127.0.0.1'), g = (k) => u.searchParams.get(k) || '';
      if (q.method !== 'GET' || u.pathname !== '/auth/callback') return say(404, 'Not found.');
      if (g('state') !== state || busy) return say(400, 'This sign-in is not valid. Start again in Plant Builder.');
      busy = true;
      if (g('error')) { say(200, 'Sign-in was cancelled. You can close this page.'); return end(new Error(g('error') === 'access_denied' ? 'Sign-in was cancelled.' : 'OpenAI refused the sign-in: ' + g('error').slice(0, 80))); }
      try {
        const id = g('client_id') || old.client_id || ''; if (!id || id === 'dynamic_agent_client') throw new Error('OpenAI did not finish the registration. Try again.');
        if (!first && id !== old.client_id) throw new Error('OpenAI answered for another registration.');
        const r = await call('POST', U.token, { grant_type: 'authorization_code', client_id: id, code: g('code'), code_verifier: ver, redirect_uri: uri, resource: RES });
        if (r.status !== 200 || !r.j || !r.j.access_token) throw new Error('OpenAI did not accept the sign-in (HTTP ' + r.status + ').');
        const conf = await call('GET', U.conf), jw = conf.j && conf.j.jwks_uri ? await call('GET', conf.j.jwks_uri) : { j: null }; if (!jw.j) throw new Error('The sign-in could not be checked. Try again.');
        const c = verify(r.j.id_token, jw.j, id, nonce);
        const scope = String(r.j.scope || (Array.isArray(r.j.scopes) ? r.j.scopes.join(' ') : r.j.scopes) || g('scope')).split(/\s+/);
        if (!scope.includes(PLAN)) throw new Error('The use of your ChatGPT plan was not allowed on the page of OpenAI. Sign in again and allow it.');
        const rec = { host_id: host, client_id: id, sub: c.sub, email: c.email || '', id_token: r.j.id_token, access_token: r.j.access_token, refresh_token: r.j.refresh_token || '', exp: Date.now() + (r.j.expires_in || 3600) * 1000 };
        store.set(rec); say(200, 'You are signed in. You can close this page and go back to Plant Builder.'); end(null, rec);
      } catch (e) { say(200, 'The sign-in did not work. Look in Plant Builder.'); end(e); }
    });
    let uri = ''; cur = end;
    srv.on('error', (e) => end(e));
    srv.listen(0, '127.0.0.1', () => {
      uri = `http://127.0.0.1:${srv.address().port}/auth/callback`;
      const p = { client_id: first ? 'dynamic_agent_client' : old.client_id, ext_agent_host_id: host, response_type: 'code', redirect_uri: uri, scope: 'openid profile email offline_access resource.invoke ' + PLAN, resource: RES, state, nonce, code_challenge_method: 'S256', code_challenge: b64(crypto.createHash('sha256').update(ver).digest()) };
      if (first) p.agent_name_hint = 'Plant Builder 2D'; else if (old.id_token) p.id_token_hint = old.id_token;
      Promise.resolve(open(U.authorize + '?' + new URLSearchParams(p).toString())).catch(() => end(new Error('The browser did not open.')));
    });
    tm = setTimeout(() => end(new Error('Nobody signed in for 5 minutes.')), (o && o.ms) || 300000);
  });
}
/* a valid access token; refreshed one at a time, because each refresh token works only once */
let ref = null;
const DEAD = /invalid_grant|invalid_refresh_token|token_expired|refresh_token_(expired|invalidated|reused)/;
function token(store, o) {
  const r = store.get(); if (!r || !r.access_token) return Promise.reject(new Error('Sign in with ChatGPT first.'));
  if (r.exp - Date.now() > 120000) return Promise.resolve(r.access_token);
  if (!ref) ref = (async () => {
    const a = await call('POST', (o && o.urls && o.urls.token) || URLS.token, { grant_type: 'refresh_token', client_id: r.client_id, refresh_token: r.refresh_token, resource: RES }), now = store.get() || {};
    if (now.access_token !== r.access_token) throw new Error('Signed out.');
    if (a.status === 200 && a.j && a.j.access_token) { const n = Object.assign({}, now, { access_token: a.j.access_token, refresh_token: a.j.refresh_token || now.refresh_token, id_token: a.j.id_token || now.id_token, exp: Date.now() + (a.j.expires_in || 3600) * 1000 }); store.set(n); return n.access_token; }
    const e = a.j && (a.j.error && a.j.error.code ? a.j.error.code : a.j.error) || '';
    if (DEAD.test(String(e))) { store.set({ host_id: now.host_id, client_id: now.client_id }); throw new Error('The sign-in has ended. Sign in with ChatGPT again.'); }
    throw new Error('OpenAI did not renew the sign-in (HTTP ' + a.status + '). Try again later.');
  })().finally(() => { ref = null; });
  return ref;
}
/* the tokens go at once; the registration of this PC stays for the next sign-in */
async function logout(store, o) {
  const r = store.get() || {}; if (cur) cur(new Error('Sign-in was cancelled.')); store.set({ host_id: r.host_id, client_id: r.client_id }); if (!r.refresh_token) return true;
  try { const c = await call('GET', (o && o.urls && o.urls.conf) || URLS.conf, null, 10000), u = c.j && c.j.revocation_endpoint; if (!u) return false; const a = await call('POST', u, { token: r.refresh_token, token_type_hint: 'refresh_token', client_id: r.client_id }, 10000); return a.status === 200; } catch (e) { return false; }
}
module.exports = { login, token, logout, verify, ISS, PLAN };

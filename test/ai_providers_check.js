/* The assistant in words with fake services: request form, tool loop, extra fields of thinking models, keys, errors. No internet. */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert'), Module = require('module');
const AP = require('../winapp/drivers/ai_providers');
let n = 0; const ok = (c, t) => { assert.ok(c, t); n++; };
const TOOLS = [{ name: 'plant_state', description: 'state', input_schema: { type: 'object', properties: {} } }];
(async () => {
  /* addresses */
  for (const id of Object.keys(AP.PROVIDERS)) if (AP.PROVIDERS[id].base) ok(AP.endpoint(id).url === AP.PROVIDERS[id].base, id);
  for (const b of ['http://example.com/v1', 'ftp://x/v1', '', 'https://u:p@x.com/v1', 'https://x.com/v1?key=1', 'http://127.0.0.1.evil.com/v1', 'http://10.evil.com/v1']) { let e = 0; try { AP.endpoint('custom', b); } catch (x) { e = 1; } ok(e, 'refused: ' + b); }
  ok(AP.endpoint('custom', 'http://192.168.0.5:8000/v1/').url === 'http://192.168.0.5:8000/v1', 'own network');
  ok(AP.endpoint('custom', 'https://a.example/v1/chat/completions').url === 'https://a.example/v1', 'full address');
  ok(AP.endpoint('gemini', 'https://evil.example').url.includes('googleapis'), 'base only for custom');
  for (const id of ['constructor', '__proto__', 'nope']) { let e = 0; try { AP.endpoint(id); } catch (x) { e = 1; } ok(e, id); }
  const no = (id, b) => { try { AP.endpoint(id, b); return false; } catch (x) { return true; } };
  ok(AP.endpoint('azure', 'https://r1.openai.azure.com/openai/deployments/d/chat/completions?api-version=1').url === 'https://r1.openai.azure.com/openai/v1' && AP.endpoint('azure', 'https://r1.services.ai.azure.com/api/projects/p').url === 'https://r1.services.ai.azure.com/openai/v1', 'azure address');
  ok(AP.endpoint('bedrock', 'https://bedrock-mantle.eu-central-1.api.aws').url === 'https://bedrock-mantle.eu-central-1.api.aws/v1' && AP.endpoint('bedrock', 'https://bedrock-runtime.eu-west-1.amazonaws.com/openai/v1').url === 'https://bedrock-runtime.eu-west-1.amazonaws.com/v1', 'bedrock address');
  for (const b of ['', 'http://r1.openai.azure.com', 'https://r1.openai.azure.com.evil.com', 'https://evil.com/r1.openai.azure.com', 'https://u:p@r1.openai.azure.com']) ok(no('azure', b), 'azure refused: ' + b);
  for (const b of ['https://s3.eu-west-1.amazonaws.com', 'https://bedrock-runtime.x.evil.amazonaws.com.evil.com']) ok(no('bedrock', b), 'bedrock refused: ' + b);
  const az = AP.chatRequest(AP.endpoint('azure', 'https://r1.openai.azure.com'), 'K', { model: 'dep', messages: [] }); ok(az.headers['api-key'] === 'K' && !az.headers.authorization && az.body.max_completion_tokens, 'azure form');
  ok(AP.endpoint('azure', 'https://r1.openai.azure.com').slot !== AP.endpoint('azure', 'https://r2.openai.azure.com').slot, 'azure key belongs to one resource');
  const an = AP.chatRequest(AP.endpoint('anthropic'), 'K', { model: 'm', system: 's', messages: [{ role: 'user', content: 'q' }], tools: TOOLS });
  ok(an.url === 'https://api.anthropic.com/v1/messages' && an.headers['x-api-key'] === 'K' && !an.headers.authorization && an.body.tools[0].input_schema, 'anthropic form');
  ok(AP.chatRequest(AP.endpoint('openai'), 'K', { model: 'm', messages: [] }).body.max_completion_tokens && AP.chatRequest(AP.endpoint('kimi'), 'K', { model: 'm', messages: [] }).body.max_tokens, 'token limit name');
  /* main.js with a fake electron */
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pbai')), H = {};
  const el = { app: { getPath: () => dir, getVersion: () => '0', whenReady: () => new Promise(() => {}), on() {}, requestSingleInstanceLock: () => true, setAppUserModelId() {}, quit() {}, commandLine: { appendSwitch() {} } }, ipcMain: { handle: (k, f) => { H[k] = f; }, on() {} }, BrowserWindow: class {}, Menu: {}, dialog: {}, shell: {}, clipboard: {}, nativeTheme: {},
    safeStorage: { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from([...s].reverse().join('')), decryptString: (b) => [...b.toString()].reverse().join('') } };
  const load = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? el : load.call(this, r, ...a); };
  fs.writeFileSync(path.join(dir, 'ai-key.bin'), Buffer.concat([Buffer.from('E1'), el.safeStorage.encryptString('old-key')]));
  require('../winapp/main.js');
  /* fake service */
  const seen = []; let mode = 'ok';
  const srv = http.createServer((q, s) => { let d = ''; q.on('data', (c) => { d += c; }); q.on('end', () => {
    const b = d ? JSON.parse(d) : null; seen.push({ url: q.url, auth: q.headers.authorization, body: b }); const send = (c, o) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(typeof o === 'string' ? o : JSON.stringify(o)); };
    if (mode === '401') return send(401, [{ error: { message: 'bad key' } }]); if (mode === 'html') return send(502, '<h1>Bad gateway</h1>'); if (mode === 'long') return send(200, { choices: [{ finish_reason: 'length', message: { content: '' } }] });
    if (q.url.endsWith('/models')) return send(200, { data: [{ id: 'models/b-chat' }, { id: 'a-chat' }, { id: 'text-embedding-1' }, { id: 'a-chat' }] });
    const last = b.messages[b.messages.length - 1];
    if (last.role === 'tool') return send(200, { choices: [{ message: { role: 'assistant', content: 'The belt M1 is off.' } }] });
    send(200, { choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, reasoning_content: 'think', tool_calls: [{ id: 'c1', type: 'function', extra_content: { google: { thought_signature: 'SIG' } }, function: { name: 'plant_state', arguments: '{"a":1}' } }] } }] });
  }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}/v1`;
  const key = (q) => H['pb:ai-key'](null, q), chat = (q) => H['pb:ai-chat'](null, q), mods = (q) => H['pb:ai-models'](null, q);
  ok(key({ provider: 'anthropic' }).has && key().list.length === 13, 'key of the first beta still works');
  ok(!key({ provider: 'gemini' }).has && key({ provider: 'gemini', set: 'G-KEY' }).has && !key({ provider: 'kimi' }).has, 'one key for each service');
  ok(!fs.readFileSync(path.join(dir, 'ai-keys.json'), 'utf8').includes(Buffer.from('G-KEY').toString('base64').slice(0, 5)), 'not in clear text');
  ok(!JSON.stringify(key({ provider: 'gemini' })).includes('G-KEY'), 'page never sees the key');
  ok(!key({ provider: 'anthropic', set: '' }).has && !key({ provider: 'anthropic' }).has, 'removed');
  ok((await chat({ provider: 'kimi', model: 'x' })).error.includes('No API key'), 'no key, no request');
  ok(key({ provider: 'custom', base, set: 'C-KEY' }).has && !key({ provider: 'custom', base: 'https://other.example/v1' }).has, 'custom key belongs to one address');
  const m = await mods({ provider: 'custom', base }); ok(m.ok && m.models.join() === 'a-chat,b-chat', 'models');
  const msgs = [{ role: 'user', content: 'why?' }], q = { provider: 'custom', base, model: 'a-chat', system: 'sys', tools: TOOLS };
  const a = await chat({ ...q, messages: msgs }); ok(a.ok, a.error); const u = a.msg.content.find((x) => x.type === 'tool_use');
  ok(u && u.name === 'plant_state' && u.input.a === 1, 'tool call'); msgs.push({ role: 'assistant', content: a.msg.content }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: u.id, content: '{"M1":0}' }] });
  const b = await chat({ ...q, messages: msgs }); ok(b.ok && b.msg.content[0].text === 'The belt M1 is off.', 'answer');
  const l = seen[seen.length - 1]; ok(l.auth === 'Bearer C-KEY' && l.url === '/v1/chat/completions', 'header');
  ok(l.body.messages.map((x) => x.role).join() === 'system,user,assistant,tool' && l.body.messages[3].tool_call_id === 'c1', 'order');
  ok(l.body.messages[2].tool_calls[0].extra_content.google.thought_signature === 'SIG' && l.body.messages[2].reasoning_content === 'think', 'extra fields go back');
  mode = '401'; let e = await chat({ ...q, messages: msgs }); ok(!e.ok && /not accepted.*bad key/.test(e.error), e.error);
  mode = 'html'; e = await chat({ ...q, messages: msgs }); ok(!e.ok && /502/.test(e.error), e.error);
  mode = 'long'; e = await chat({ ...q, messages: msgs }); ok(!e.ok && /thinking/.test(e.error), e.error);
  ok((await chat({ ...q, model: '', messages: msgs })).error.includes('model'), 'no model');
  srv.close(); srv.closeAllConnections && srv.closeAllConnections();
  e = await chat({ ...q, messages: msgs }); ok(!e.ok && /Nothing answers/.test(e.error), e.error);
  console.log('ai_providers_check: ' + n + ' checks OK'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

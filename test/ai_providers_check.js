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
  ok(AP.chatRequest(AP.endpoint('openai'), 'K', { model: 'm', messages: [] }).url.endsWith('/v1/responses') && AP.chatRequest(AP.endpoint('kimi'), 'K', { model: 'm', messages: [] }).body.max_tokens, 'token limit name');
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
  ok(key({ provider: 'anthropic' }).has && key().list.length === 15, 'key of the first beta still works');
  ok(!key({ provider: 'gemini' }).has && key({ provider: 'gemini', set: 'G-KEY' }).has && !key({ provider: 'kimi' }).has, 'one key for each service');
  ok(!fs.readFileSync(path.join(dir, 'ai-keys.json'), 'utf8').includes(Buffer.from('G-KEY').toString('base64').slice(0, 5)), 'not in clear text');
  ok(!JSON.stringify(key({ provider: 'gemini' })).includes('G-KEY'), 'page never sees the key');
  ok(!key({ provider: 'anthropic', set: '' }).has && !key({ provider: 'anthropic' }).has, 'removed');
  ok((await chat({ provider: 'kimi', model: 'x' })).error.includes('No API key'), 'no key, no request');
  ok(key({ provider: 'antigravity' }).has, 'the Gemini key is used for Antigravity too'); ok(!key({ provider: 'chatgpt', set: 'x' }).has && /Sign in/.test((await chat({ provider: 'chatgpt', model: 'x' })).error), 'ChatGPT plan: no key, only the sign-in');
  ok(H['pb:ai-login'] && (await H['pb:ai-logout'](null)).ok && !key({ provider: 'chatgpt' }).has && key({ provider: 'gemini' }).has, 'sign-out touches only ChatGPT');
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
  /* OpenAI Responses (API key) and ChatGPT plan (streamed) */
  const G = []; let gm = ''; const gs = http.createServer((q, s) => { let d = ''; q.on('data', (c) => { d += c; }); q.on('end', () => {
    const b = d ? JSON.parse(d) : null; G.push({ m: q.method, url: q.url, h: q.headers, b }); const J = (c, o) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
    if (q.url.startsWith('/o/models')) return J(200, { models: [{ slug: 'gpt-6.2-sol', visibility: 'list' }, { slug: 'gpt-hidden', visibility: 'hide' }, { slug: 'text-other', visibility: 'list' }] });
    if (q.url === '/o/responses') {
      if (gm === 'limit') return J(429, { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'x' } });
      const two = b.input.some((x) => x.type === 'function_call_output'), out = two ? [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'M1 is off.' }] }] : [{ type: 'reasoning', id: 'rs1', encrypted_content: 'ENC' }, { type: 'function_call', id: 'fc1', call_id: 'c9', name: 'plant_state', arguments: '{"a":2}' }];
      if (!b.stream) return J(200, { status: 'completed', output: out });
      s.writeHead(200, { 'content-type': 'text/event-stream' }); for (const i of out) s.write('event: x\r\ndata: ' + JSON.stringify({ type: 'response.output_item.done', item: i }) + '\r\n\r\n');
      if (gm !== 'cut') s.write('data: ' + JSON.stringify(gm === 'late' ? { type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } } } : { type: 'response.completed', response: { status: 'completed', output: [] } }) + '\n\n'); return s.end();
    }
    if (q.url.startsWith('/g/models')) return J(q.headers['x-goog-api-key'] === 'G' ? 200 : 400, { error: { message: 'API key not valid' } });
    if (q.method === 'GET') return J(200, { id: 'int2', status: 'completed', environment_id: 'env1', steps: [{ type: 'function_call', id: 'z', name: 'plant_state' }, { type: 'model_output', content: [{ type: 'text', text: 'Found ' }] }, { type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: 'it.' }] }] });
    if (gm === 'inc') return J(200, { id: 'i', status: 'incomplete', steps: [] });
    if (!b.previous_interaction_id) return J(200, { id: 'int1', status: 'requires_action', environment_id: 'env1', steps: [{ type: 'function_call', id: 'f0', name: 'read_file', arguments: {} }, { type: 'function_call', id: 'f1', name: 'plant_state', arguments: { a: 3 } }, { type: 'function_call', id: 'f2', name: 'plant_state', arguments: {} }, { type: 'function_result', call_id: 'f2' }] });
    J(200, { id: 'int2', status: 'in_progress', steps: [] });
  }); });
  await new Promise((r) => gs.listen(0, '127.0.0.1', r)); const gb = `http://127.0.0.1:${gs.address().port}`;
  for (const id of ['openai', 'chatgpt']) {
    const ep = Object.assign(AP.endpoint(id), { url: gb + '/o' }), ms = [{ role: 'user', content: 'why?' }], rq = { model: 'gpt-6.2-sol', system: 'SYS', tools: TOOLS, messages: ms };
    const r1 = await AP.chat(ep, 'K', rq), tu = r1.content.find((x) => x.type === 'tool_use'); ok(tu.id === 'c9' && tu.input.a === 2, id + ' tool call');
    ms.push({ role: 'assistant', content: r1.content }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: tu.id, content: '{}' }] }); const r2 = await AP.chat(ep, 'K', rq); ok(r2.content[0].text === 'M1 is off.', id + ' answer');
    const w = G[G.length - 1]; ok(w.h.authorization === 'Bearer K' && w.b.store === false && w.b.stream === (id === 'chatgpt') && w.b.instructions === 'SYS' && !w.b.input.some((x) => x.role === 'system') && !('max_output_tokens' in w.b) && !('temperature' in w.b), id + ' form');
    ok(w.b.input.map((x) => x.type || x.role).join() === 'user,reasoning,function_call,function_call_output' && AP.toResponses({ ...rq, model: 'other' }, ep.p).input.every((x) => x.type !== 'reasoning'), id + ' order, thinking only for the same model');
    ms.push({ role: 'assistant', content: r2.content }, { role: 'user', content: 'and now?' }); ok(AP.toResponses(rq, ep.p).input.slice(-2).map((x) => x.role + ':' + x.content).join() === 'assistant:M1 is off.,user:and now?', id + ' goes on');
    gm = 'limit'; await assert.rejects(AP.chat(ep, 'K', rq), /limit of your ChatGPT plan/); n++; gm = '';
  }
  const gp = Object.assign(AP.endpoint('chatgpt'), { url: gb + '/o' }), one = { model: 'm', messages: [{ role: 'user', content: 'x' }] };
  gm = 'late'; await assert.rejects(AP.chat(gp, 'K', one), /limit of your ChatGPT plan/); gm = 'cut'; await assert.rejects(AP.chat(gp, 'K', one), /cut off/); n += 2; gm = '';
  ok((await AP.models(Object.assign(AP.endpoint('openai'), { url: gb + '/o' }), 'K')).join() === 'gpt-6.2-sol', 'GPT models only, hidden ones not');
  /* Antigravity agent */
  const ae = Object.assign(AP.endpoint('antigravity'), { url: gb + '/g' }), am = [{ role: 'user', content: 'why?' }], aq = { model: 'gemini-3.8-flash', system: 'SYS', tools: TOOLS, messages: am };
  ok(ae.slot === 'gemini' && AP.endpoint('antigravity').url === 'https://generativelanguage.googleapis.com/v1beta', 'same key as Gemini'); ok((await AP.models(ae, 'G')).includes('gemini-4-argon'), 'agent models'); await assert.rejects(AP.models(ae, 'bad'), /not valid/); n++;
  const a1 = await AP.chat(ae, 'G', aq), at = a1.content.filter((x) => x.type === 'tool_use'); ok(at.length === 1 && at[0].id === 'f1' && at[0].input.a === 3, 'only the open calls of our own tools');
  let w = G[G.length - 1]; ok(w.h['x-goog-api-key'] === 'G' && !w.h.authorization && w.b.agent.startsWith('antigravity-') && w.b.environment === 'remote' && w.b.agent_config.model === 'gemini-3.8-flash' && w.b.agent_config.max_total_tokens && w.b.system_instruction === 'SYS' && !w.b.previous_interaction_id, 'first question');
  am.push({ role: 'assistant', content: a1.content }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'f1', content: '{"M1":0}' }] }); const a2 = await AP.chat(ae, 'G', aq); ok(a2.content[0].text === 'Found it.', 'waits for the agent, text in parts');
  w = G.filter((x) => x.m === 'POST').pop(); ok(w.b.previous_interaction_id === 'int1' && w.b.environment === 'env1' && w.b.input.length === 1 && w.b.input[0].type === 'function_result' && w.b.input[0].call_id === 'f1' && w.b.input[0].name === 'plant_state' && w.b.tools.length === 4, 'result of our tool');
  am.push({ role: 'assistant', content: a2.content }, { role: 'user', content: 'and now?' }); const tb = AP.toAgent(aq); ok(tb.previous_interaction_id === 'int2' && tb.input.length === 1 && tb.input[0].content[0].text === 'and now?', 'only the new question goes out');
  gm = 'inc'; ok(/limit for one question/.test((await AP.chat(ae, 'G', { ...aq, messages: [{ role: 'user', content: 'x' }] })).content[0].text), 'limit'); gm = ''; gs.close(); gs.closeAllConnections();
  srv.close(); srv.closeAllConnections && srv.closeAllConnections();
  e = await chat({ ...q, messages: msgs }); ok(!e.ok && /Nothing answers/.test(e.error), e.error);
  console.log('ai_providers_check: ' + n + ' checks OK'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

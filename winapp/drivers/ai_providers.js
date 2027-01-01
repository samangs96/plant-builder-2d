/* Plant Builder 2D - the optional assistant that answers in words: one way to talk to many AI services.
   The app works with messages in the form of Anthropic (text, tool_use, tool_result). Every other service here speaks
   "OpenAI chat completions", OpenAI itself "Responses" and the Antigravity agent "Interactions", so this file translates
   in both directions. Nothing in here runs without a question. */
'use strict';
/* api: another form than chat completions. slot: shares the key with that service. g: group in the list. host + path: the user types the address of the own resource, only this kind of host is taken. */
const PROVIDERS = {
  anthropic: { name: 'Anthropic (Claude)', base: 'https://api.anthropic.com/v1', model: 'claude-sonnet-5-6' },
  openai: { name: 'OpenAI API (GPT, Codex)', base: 'https://api.openai.com/v1', model: 'gpt-6.2-sol', api: 'resp', only: /^(gpt|chatgpt|codex|o\d)/, hint: 'Codex uses the same models and the same key: there is no extra Codex API. With a ChatGPT subscription, choose ChatGPT plan instead.' },
  chatgpt: { name: 'ChatGPT plan (sign in, no key)', base: 'https://api.openai.com/v1', model: 'gpt-6.2-sol', api: 'resp', login: true },
  gemini: { name: 'Google (Gemini)', base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.8-flash', hint: 'Key from Google AI Studio.' },
  antigravity: { name: 'Google (Antigravity agent)', base: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-3.8-flash', api: 'agent', slot: 'gemini', models: ['gemini-3.8-flash', 'gemini-4-argon', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'], hint: 'Same key as Gemini (Google AI Studio). This agent can also search the web and run code at Google, so an answer takes longer and costs more. Google stores the conversation.' },
  deepseek: { name: 'DeepSeek', base: 'https://api.deepseek.com', model: 'deepseek-flash' },
  kimi: { name: 'Moonshot (Kimi)', base: 'https://api.moonshot.ai/v1', model: 'kimi-k3' },
  openrouter: { name: 'OpenRouter (many models)', base: 'https://openrouter.ai/api/v1', model: '' },
  azure: { g: 'ind', name: 'Microsoft Azure (OpenAI, Foundry)', host: /^[a-z0-9-]+\.(openai|services\.ai|cognitiveservices)\.azure\.com$/, path: '/openai/v1', ph: 'https://my-resource.openai.azure.com', model: '', limit: 'max_completion_tokens', auth: 'api-key', hint: 'Model is the name of your deployment.' },
  mistral: { g: 'ind', name: 'Mistral (servers in the EU)', base: 'https://api.eu.mistral.ai/v1', model: 'mistral-medium-latest' },
  bedrock: { g: 'ind', name: 'Amazon Bedrock', host: /^bedrock-(mantle\.[a-z0-9-]+\.api\.aws|runtime\.[a-z0-9-]+\.amazonaws\.com)$/, path: '/v1', ph: 'https://bedrock-mantle.eu-central-1.api.aws', model: '', hint: 'The key is an Amazon Bedrock API key.' },
  nvidia: { g: 'ind', name: 'NVIDIA NIM', base: 'https://integrate.api.nvidia.com/v1', model: '' },
  custom: { g: 'ind', name: 'Company server or other (OpenAI compatible)', base: '', ph: 'https://ai.my-company.com/v1', model: '', optKey: true },
  ollama: { g: 'pc', name: 'Ollama on this PC', base: 'http://127.0.0.1:11434/v1', model: '', local: true },
  lmstudio: { g: 'pc', name: 'LM Studio on this PC', base: 'http://127.0.0.1:1234/v1', model: '', local: true },
};
/* a key never goes over the network unencrypted: http only on this PC or in the own network */
const PRIVATE = /^(localhost|127(\.\d+){3}|\[::1\]|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2})$/;
function endpoint(id, base) {
  const p = Object.prototype.hasOwnProperty.call(PROVIDERS, id) ? PROVIDERS[id] : null; if (!p) throw new Error('unknown AI service');
  const own = id === 'custom' || !!p.host;
  let u; try { u = new URL(own ? String(base || '').trim() : p.base); } catch (e) { throw new Error('Type the address of the service, for example ' + (p.ph || p.base)); }
  if (p.host) { /* only the computer name counts: a longer address copied from the portal is fine too */
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !p.host.test(u.hostname)) throw new Error('This is not an address of ' + p.name + '. It looks like ' + p.ph);
    return { p, id, url: u.origin + p.path, slot: id + ' ' + u.origin };
  }
  if (u.username || u.password || u.search || u.hash) throw new Error('The address must not hold a user, a key or a question mark.');
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && PRIVATE.test(u.hostname))) throw new Error('Only https addresses, or http on this PC and in your own network.');
  return { p, id, url: u.origin + u.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, ''), slot: id === 'custom' ? 'custom ' + u.origin : p.slot || id };
}
/* Anthropic messages -> OpenAI messages */
function toOpenAI(req, p) {
  const out = []; if (req.system) out.push({ role: 'system', content: req.system });
  for (const m of req.messages || []) {
    if (typeof m.content === 'string') { out.push({ role: m.role, content: m.content }); continue; }
    const b = m.content || [], raw = b.find((x) => x.type === 'raw');
    if (m.role === 'assistant') {
      if (raw) { out.push(raw.message); continue; }
      const t = b.filter((x) => x.type === 'text').map((x) => x.text).join('\n'), u = b.filter((x) => x.type === 'tool_use');
      const a = { role: 'assistant', content: t || null }; if (u.length) a.tool_calls = u.map((x) => ({ id: x.id, type: 'function', function: { name: x.name, arguments: JSON.stringify(x.input || {}) } })); out.push(a);
    } else for (const x of b) out.push(x.type === 'tool_result' ? { role: 'tool', tool_call_id: x.tool_use_id, content: String(x.content) } : { role: 'user', content: x.text || '' });
  }
  const body = { model: req.model, messages: out, [p.limit || 'max_tokens']: Math.max(4000, req.max_tokens || 0) };
  if (req.tools && req.tools.length) body.tools = req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }));
  return body;
}
/* OpenAI answer -> Anthropic message. The raw message stays with it: models that think (Gemini, DeepSeek, Kimi) want their
   own extra fields back after a tool call. */
function fromOpenAI(j) {
  const c = (j.choices || [])[0], m = c && c.message; if (!m) throw new Error('The service sent an empty answer.');
  const content = [], calls = m.tool_calls || [];
  const text = Array.isArray(m.content) ? m.content.map((x) => x.text || '').join('') : m.content; if (text) content.push({ type: 'text', text });
  calls.forEach((t, i) => { let input = {}; try { input = JSON.parse((t.function && t.function.arguments) || '{}'); } catch (e) { input = {}; } if (!t.id) t.id = 'call_' + Date.now() + '_' + i; content.push({ type: 'tool_use', id: t.id, name: t.function && t.function.name, input: input && typeof input === 'object' ? input : {} }); });
  if (calls.length) { const r = { role: 'assistant', content: m.content == null ? null : m.content, tool_calls: calls }; for (const k of ['reasoning_content', 'reasoning', 'reasoning_details', 'extra_content']) if (m[k] != null) r[k] = m[k]; content.push({ type: 'raw', message: r }); }
  if (!content.length) throw new Error(c.finish_reason === 'length' ? 'The model used all its tokens for thinking. Try a smaller or faster model.' : 'The service sent an empty answer.');
  return { role: 'assistant', content };
}
/* Anthropic messages <-> OpenAI Responses. Nothing is stored at OpenAI, so the thinking goes back (encrypted) after a
   tool call; it belongs to one model. */
function toResponses(req, p) {
  const input = [];
  for (const m of req.messages || []) {
    if (typeof m.content === 'string') { input.push({ role: m.role, content: m.content }); continue; }
    const b = m.content || [], raw = b.find((x) => x.type === 'raw' && x.items);
    if (raw) { input.push(...raw.items.filter((x) => x.type !== 'reasoning' || raw.model === req.model)); continue; }
    const t = b.filter((x) => x.type === 'text').map((x) => x.text).join('\n'); if (t) input.push({ role: m.role, content: t });
    for (const x of b) if (x.type === 'tool_result') input.push({ type: 'function_call_output', call_id: x.tool_use_id, output: String(x.content) });
  }
  const body = { model: req.model, instructions: req.system || '', input, store: false, stream: !!p.login, include: ['reasoning.encrypted_content'] };
  if (req.tools && req.tools.length) body.tools = req.tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.input_schema, strict: false }));
  return body;
}
const args = (a) => { if (a && typeof a === 'object') return a; try { const o = JSON.parse(a || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } };
function fromResponses(j, model) {
  const content = [], out = j.output || [], text = [];
  for (const x of out) { if (x.type === 'message') for (const c of x.content || []) { if (c.type === 'output_text') text.push(c.text); else if (c.type === 'refusal') text.push(c.refusal); } }
  if (text.join('')) content.push({ type: 'text', text: text.join('\n') });
  const calls = out.filter((x) => x.type === 'function_call'); for (const x of calls) content.push({ type: 'tool_use', id: x.call_id, name: x.name, input: args(x.arguments) });
  if (calls.length) content.push({ type: 'raw', model, items: out });
  if (!content.length || j.status === 'failed') throw new Error((j.error && j.error.message) || 'The service sent an empty answer.');
  return { role: 'assistant', content };
}
/* "data: {...}" lines of a streamed answer -> the finished response */
function fromStream(t) {
  const items = [];
  for (const l of t.split(/\r?\n/)) {
    if (!l.startsWith('data:')) continue; let e; try { e = JSON.parse(l.slice(5)); } catch (x) { continue; }
    if (e.type === 'response.output_item.done' && e.item) items.push(e.item);
    if (e.type === 'response.completed') { const r = e.response || {}; if (!(r.output && r.output.length)) r.output = items; return r; }
    if (e.type === 'response.failed' || e.type === 'response.incomplete' || e.type === 'error') { const r = e.response || {}, x = r.error || e.error || e; throw new Error(planError(x.code) || x.message || (r.incomplete_details && 'The answer was cut off: ' + r.incomplete_details.reason) || 'The service stopped the answer.'); }
  }
  throw new Error('The answer was cut off. Ask again.');
}
/* errors of the ChatGPT plan in plain words */
function planError(c) {
  return { subscription_sharing_usage_limit_exceeded: 'The limit of your ChatGPT plan for this app is reached. Look at Manage usage, or use an API key.', subscription_sharing_user_not_eligible: 'Your ChatGPT plan or workspace does not allow this. Use an API key instead.', subscription_sharing_usage_unavailable: 'The ChatGPT plan is not available now. Try again later.', subscription_sharing_user_unavailable: 'The ChatGPT plan is not available now. Try again later.', subscription_sharing_unsupported_capability: 'The ChatGPT plan does not offer this model here. Choose another one (button Models).', subscription_sharing_invalid_user: 'OpenAI did not accept this sign-in.' }[c] || '';
}
/* Anthropic messages <-> Interactions of Google (Antigravity agent). Google keeps the conversation: only what is new goes
   out, with the number of the last answer and of its sandbox. */
const LIMIT = 400000;
function toAgent(req) {
  const ms = req.messages || []; let k = ms.length - 1, last = null; for (; k >= 0; k--) { const r = Array.isArray(ms[k].content) && ms[k].content.find((x) => x.type === 'raw' && x.agent); if (r) { last = r.agent; break; } }
  const name = {}; if (last) for (const x of ms[k].content) if (x.type === 'tool_use') name[x.id] = x.name;
  const input = [], say = (t) => { if (t) input.push({ type: 'user_input', content: [{ type: 'text', text: t }] }); };
  for (const m of ms.slice(k + 1)) { if (m.role !== 'user') continue; if (typeof m.content === 'string') { say(m.content); continue; }
    for (const x of m.content) if (x.type === 'tool_result') input.push({ type: 'function_result', call_id: x.tool_use_id, name: name[x.tool_use_id], result: { output: String(x.content) } }); else say(x.text); }
  const body = { agent: 'antigravity-preview-09-2026', agent_config: { type: 'antigravity', model: req.model, max_total_tokens: LIMIT }, system_instruction: req.system || '', environment: (last && last.env) || 'remote', input,
    tools: [{ type: 'code_execution' }, { type: 'google_search' }, { type: 'url_context' }].concat((req.tools || []).map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.input_schema }))) };
  if (last) body.previous_interaction_id = last.id;
  return body;
}
function fromAgent(j, tools) {
  const S = j.steps || [], own = new Set((tools || []).map((t) => t.name)), done = new Set(S.filter((x) => x.type === 'function_result').map((x) => x.call_id)), content = [];
  const calls = j.status === 'requires_action' ? S.filter((x) => x.type === 'function_call' && own.has(x.name) && !done.has(x.id)) : [];
  let t = j.output_text || ''; if (!t) for (let i = S.length - 1; i >= 0 && (S[i].type === 'model_output' || S[i].type === 'thought'); i--) if (S[i].type === 'model_output') t = (S[i].content || []).filter((c) => c.type === 'text').map((c) => c.text).join('') + t;
  if (j.status === 'incomplete') t = (t ? t + '\n\n' : '') + 'The agent stopped at the limit for one question. Ask a smaller question.';
  if (t) content.push({ type: 'text', text: t });
  for (const x of calls) content.push({ type: 'tool_use', id: x.id, name: x.name, input: args(x.arguments) });
  if (!content.length || j.status === 'failed' || j.status === 'cancelled') throw new Error((j.error && j.error.message) || 'The agent gave no answer (' + (j.status || 'empty') + ').');
  content.push({ type: 'raw', agent: { id: j.id, env: j.environment_id || '' } });
  return { role: 'assistant', content };
}
/* the request for a question; the key goes only into the header */
function chatRequest(ep, key, req) {
  if (!req.model) throw new Error('Choose a model first (button Models).');
  if (ep.id === 'anthropic') return { url: ep.url + '/messages', headers: heads(ep, key), body: { model: req.model, max_tokens: req.max_tokens || 1500, system: req.system || '', messages: req.messages || [], tools: req.tools || [] } };
  if (ep.p.api === 'resp') return { url: ep.url + '/responses', headers: heads(ep, key), body: toResponses(req, ep.p) };
  if (ep.p.api === 'agent') return { url: ep.url + '/interactions', headers: heads(ep, key), body: toAgent(req) };
  return { url: ep.url + '/chat/completions', headers: heads(ep, key), body: toOpenAI(req, ep.p) };
}
function heads(ep, key) { if (ep.id === 'anthropic') return { 'x-api-key': key, 'anthropic-version': '2023-06-01' }; if (ep.p.api === 'agent') return { 'x-goog-api-key': key }; if (ep.p.auth && key) return { [ep.p.auth]: key }; return key ? { authorization: 'Bearer ' + key } : {}; }
/* names of the models that can chat */
function modelNames(j) {
  return [...new Set((j.data || j.models || []).filter((m) => !m.visibility || m.visibility === 'list').map((m) => String(m.slug || m.id || m.name || '').replace(/^models\//, '')).filter((n) => n && !/embed|image|imagen|veo|tts|audio|whisper|dall-e|moderation|realtime|transcribe|sora|-live|rerank|aqa/i.test(n)))].sort();
}
function errorText(status, j, raw) {
  const e = Array.isArray(j) ? j[0] && j[0].error : j && j.error, t = (e && (e.message || (typeof e === 'string' ? e : ''))) || (j && j.message) || String(raw || '').replace(/<[^>]*>/g, ' ').trim().slice(0, 200);
  const pe = planError(e && e.code); if (pe) return pe;
  const h = { 401: 'The key was not accepted.', 402: 'No credit left at this service.', 403: 'This key may not use it.', 404: 'Model or address not found.', 429: 'Too many questions, or no credit left.' }[status];
  return `${h ? h + ' ' : ''}(HTTP ${status}${t ? ': ' + t : ''})`;
}
function send(method, url, headers, body, ms) {
  return new Promise((resolve, reject) => {
    const u = new URL(url), b = body ? Buffer.from(JSON.stringify(body)) : null;
    const r = require(u.protocol === 'http:' ? 'http' : 'https').request(u, { method, timeout: ms || 180000, headers: Object.assign({ accept: 'application/json' }, b ? { 'content-type': 'application/json', 'content-length': b.length } : {}, headers) }, (res) => {
      const d = []; res.on('data', (c) => d.push(c)); res.on('error', reject);
      res.on('end', () => { const t = Buffer.concat(d).toString('utf8'); let j = null; try { j = JSON.parse(t); } catch (e) { /* no JSON */ } if (res.statusCode === 200 && j) resolve(j); else if (res.statusCode === 200 && b && /^(event|data|:)/.test(t)) { try { resolve(fromStream(t)); } catch (e) { reject(e); } } else reject(new Error(errorText(res.statusCode, j, t))); });
    });
    r.on('error', (e) => reject(new Error(e.code === 'ECONNREFUSED' ? 'Nothing answers at ' + u.origin + '. Is the program started?' : String(e.message || e))));
    r.on('timeout', () => r.destroy(new Error('No answer in time.')));
    if (b) r.write(b); r.end();
  });
}
async function chat(ep, key, req) {
  const q = chatRequest(ep, key, req), long = ep.p.api ? 900000 : 180000; let j = await send('POST', q.url, q.headers, q.body, long);
  if (ep.id === 'anthropic') return j;
  if (ep.p.api === 'resp') return fromResponses(j, req.model);
  if (ep.p.api !== 'agent') return fromOpenAI(j);
  for (const end = Date.now() + long; j.status === 'in_progress' && j.id; ) { if (Date.now() > end) throw new Error('No answer in time.'); await new Promise((r) => setTimeout(r, 3000)); j = await send('GET', ep.url + '/interactions/' + encodeURIComponent(j.id), q.headers, null, 30000); }
  return fromAgent(j, req.tools);
}
async function models(ep, key) {
  if (ep.p.api === 'agent') { await send('GET', ep.url + '/models?pageSize=1', heads(ep, key), null, 20000); return ep.p.models; } /* only to see that the key works */
  const n = modelNames(await send('GET', ep.url + '/models' + (ep.id === 'anthropic' ? '?limit=100' : ''), heads(ep, key), null, 20000)); return ep.p.only ? n.filter((x) => ep.p.only.test(x) && !/instruct|search/.test(x)) : n;
}
const list = () => Object.keys(PROVIDERS).map((id) => { const p = PROVIDERS[id]; return { id, g: p.g || '', name: p.name, model: p.model, local: !!p.local, optKey: !!(p.local || p.optKey), addr: p.ph || '', hint: p.hint || '', login: !!p.login }; });
module.exports = { PROVIDERS, list, endpoint, toOpenAI, fromOpenAI, toResponses, fromResponses, fromStream, toAgent, fromAgent, chatRequest, modelNames, errorText, chat, models };

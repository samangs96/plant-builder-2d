/* Plant Builder 2D - the optional assistant that answers in words: one way to talk to many AI services.
   The app works with messages in the form of Anthropic (text, tool_use, tool_result). Every other service here speaks
   "OpenAI chat completions", so this file translates in both directions. Nothing in here runs without a question. */
'use strict';
/* g: group in the list. host + path: the user types the address of the own resource, only this kind of host is taken. */
const PROVIDERS = {
  anthropic: { name: 'Anthropic (Claude)', base: 'https://api.anthropic.com/v1', model: 'claude-sonnet-5-6' },
  openai: { name: 'OpenAI (GPT)', base: 'https://api.openai.com/v1', model: '', limit: 'max_completion_tokens' },
  gemini: { name: 'Google (Gemini)', base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.8-flash' },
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
  return { p, id, url: u.origin + u.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, ''), slot: id === 'custom' ? 'custom ' + u.origin : id };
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
/* the request for a question; the key goes only into the header */
function chatRequest(ep, key, req) {
  if (!req.model) throw new Error('Choose a model first (button Models).');
  if (ep.id === 'anthropic') return { url: ep.url + '/messages', headers: heads(ep, key), body: { model: req.model, max_tokens: req.max_tokens || 1500, system: req.system || '', messages: req.messages || [], tools: req.tools || [] } };
  return { url: ep.url + '/chat/completions', headers: heads(ep, key), body: toOpenAI(req, ep.p) };
}
function heads(ep, key) { if (ep.id === 'anthropic') return { 'x-api-key': key, 'anthropic-version': '2023-06-01' }; if (ep.p.auth && key) return { [ep.p.auth]: key }; return key ? { authorization: 'Bearer ' + key } : {}; }
const answer = (ep, j) => (ep.id === 'anthropic' ? j : fromOpenAI(j));
/* names of the models that can chat */
function modelNames(j) {
  return [...new Set((j.data || j.models || []).map((m) => String(m.id || m.name || '').replace(/^models\//, '')).filter((n) => n && !/embed|image|imagen|veo|tts|audio|whisper|dall-e|moderation|realtime|transcribe|sora|-live|rerank|aqa/i.test(n)))].sort();
}
function errorText(status, j, raw) {
  const e = Array.isArray(j) ? j[0] && j[0].error : j && j.error, t = (e && (e.message || (typeof e === 'string' ? e : ''))) || (j && j.message) || String(raw || '').replace(/<[^>]*>/g, ' ').trim().slice(0, 200);
  const h = { 401: 'The key was not accepted.', 402: 'No credit left at this service.', 403: 'This key may not use it.', 404: 'Model or address not found.', 429: 'Too many questions, or no credit left.' }[status];
  return `${h ? h + ' ' : ''}(HTTP ${status}${t ? ': ' + t : ''})`;
}
function send(method, url, headers, body, ms) {
  return new Promise((resolve, reject) => {
    const u = new URL(url), b = body ? Buffer.from(JSON.stringify(body)) : null;
    const r = require(u.protocol === 'http:' ? 'http' : 'https').request(u, { method, timeout: ms || 180000, headers: Object.assign({ accept: 'application/json' }, b ? { 'content-type': 'application/json', 'content-length': b.length } : {}, headers) }, (res) => {
      const d = []; res.on('data', (c) => d.push(c)); res.on('error', reject);
      res.on('end', () => { const t = Buffer.concat(d).toString('utf8'); let j = null; try { j = JSON.parse(t); } catch (e) { /* no JSON */ } if (res.statusCode === 200 && j) resolve(j); else reject(new Error(errorText(res.statusCode, j, t))); });
    });
    r.on('error', (e) => reject(new Error(e.code === 'ECONNREFUSED' ? 'Nothing answers at ' + u.origin + '. Is the program started?' : String(e.message || e))));
    r.on('timeout', () => r.destroy(new Error('No answer in time.')));
    if (b) r.write(b); r.end();
  });
}
async function chat(ep, key, req) { const q = chatRequest(ep, key, req); return answer(ep, await send('POST', q.url, q.headers, q.body)); }
async function models(ep, key) { return modelNames(await send('GET', ep.url + '/models' + (ep.id === 'anthropic' ? '?limit=100' : ''), heads(ep, key), null, 20000)); }
const list = () => Object.keys(PROVIDERS).map((id) => { const p = PROVIDERS[id]; return { id, g: p.g || '', name: p.name, model: p.model, local: !!p.local, optKey: !!(p.local || p.optKey), addr: p.ph || '', hint: p.hint || '' }; });
module.exports = { PROVIDERS, list, endpoint, toOpenAI, fromOpenAI, chatRequest, modelNames, errorText, chat, models };

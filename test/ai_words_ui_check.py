# AI tab, "Ask in your own words": service, key, model and a question, with a fake Windows part.
import pathlib, json
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
fails = []
def check(c, m):
    print(('ok   ' if c else 'FAIL ') + m)
    if not c: fails.append(m)
lst = [dict(id='anthropic', name='Anthropic (Claude)', model='c-1'), dict(id='gemini', name='Google (Gemini)', model='g-1'), dict(id='ollama', name='Ollama on this PC', model='', local=True, optKey=True), dict(id='custom', name='Other (OpenAI compatible)', model='', optKey=True)]
fake = """(() => { const keys = {}, log = []; window.__log = log; window.__keys = keys;
  const base = { aiKey: async (q) => { const s = q.provider + (q.provider === 'custom' ? q.base : ''); if (q.set !== undefined) keys[s] = q.set; return { has: !!keys[s], list: %s }; },
    aiModels: async (q) => (keys[q.provider] || q.provider === 'ollama' ? { ok: true, models: ['m-1', 'm-2'] } : { ok: false, error: 'bad <b>key</b>' }),
    aiChat: async (q) => { log.push(JSON.parse(JSON.stringify(q))); const l = q.messages[q.messages.length - 1];
      return typeof l.content === 'string' ? { ok: true, msg: { content: [{ type: 'tool_use', id: 'c1', name: 'plant_state', input: {} }, { type: 'raw', message: { k: 1 } }] } } : { ok: true, msg: { content: [{ type: 'text', text: 'Answer <i>1</i>' }] } }; } };
  window.pbNative = new Proxy(base, { get: (t, k) => k in t ? t[k] : (typeof k === 'string' && /^on/.test(k) ? () => {} : async () => ({})) }); })()""" % json.dumps(lst)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1500, 'height': 950})
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script(fake)
    pg.route('**/cdnjs.cloudflare.com/**', lambda r: r.fulfill(path=str(root / 'test' / 'jszip.min.js')))
    def start():
        pg.goto((root / 'web/index.html').as_uri()); pg.wait_for_timeout(700)
        pg.evaluate("() => [...document.querySelectorAll('[data-tab]')].find(b => /^AI/.test(b.textContent.trim())).click()"); pg.wait_for_timeout(300)
        if not pg.evaluate("() => document.querySelector('[data-sec=cloud]').open"): pg.click('[data-sec=cloud] summary')
        pg.wait_for_timeout(200)
    start(); W = lambda: pg.wait_for_timeout(250); sec = lambda: pg.inner_text('[data-sec=cloud]')
    check(pg.locator('#aiProv option').count() == 4 and pg.input_value('#aiModel') == 'c-1', 'services and the model of the first one')
    pg.select_option('#aiProv', 'gemini'); W()
    check(pg.input_value('#aiModel') == 'g-1' and 'Google (Gemini)' in sec(), 'another service: its model, and the text says where the data goes')
    pg.fill('#aiQ', 'why?'); pg.click('#aiAsk'); W(); check(pg.evaluate('() => window.__log.length') == 0, 'no key: nothing is sent')
    pg.fill('#aiKey', 'SECRET-1'); pg.click('#aiKeySave'); W()
    check('Connected. 2 models' in sec() and pg.input_value('#aiKey') == '', 'key saved and checked')
    pg.fill('#aiModel', 'm-2'); pg.press('#aiModel', 'Tab'); pg.fill('#aiQ', 'why?'); pg.click('#aiAsk'); pg.wait_for_timeout(600)
    log = pg.evaluate('() => window.__log')
    check(len(log) == 2 and all(q['provider'] == 'gemini' and q['model'] == 'm-2' for q in log), 'question goes to the chosen service and model')
    check(log and log[-1]['messages'][-1]['content'][0]['type'] == 'tool_result' and any(x['type'] == 'raw' for x in log[-1]['messages'][-2]['content']), 'tool answer and raw message go back')
    check('Answer <i>1</i>' in sec(), 'answer shown as text')
    check('SECRET-1' not in pg.evaluate('() => JSON.stringify(localStorage)') and 'SECRET-1' not in json.dumps(log), 'the key is not in the page storage')
    pg.select_option('#aiProv', 'ollama'); W()
    check('Answer' not in sec() and pg.locator('#aiKey').count() == 0 and 'nothing goes over the internet' in sec(), 'local model: new conversation, no key')
    pg.click('#aiModels'); W(); check(pg.input_value('#aiModel') == 'm-1', 'first local model chosen')
    pg.select_option('#aiProv', 'custom'); W(); pg.fill('#aiBase', 'https://x.example/v1'); pg.press('#aiBase', 'Tab'); W(); pg.click('#aiModels'); W()
    check('https://x.example/v1' in sec() and 'bad <b>key</b>' in sec(), 'own address, error shown as text')
    over = pg.evaluate("() => { const s = document.querySelector('[data-sec=cloud]'), r = s.getBoundingClientRect(); return [...s.querySelectorAll('input,select,button')].filter(e => e.getBoundingClientRect().right > r.right + 1).map(e => e.id) }")
    check(not over, 'everything fits the panel: %s' % over)
    pg.locator('[data-sec=cloud]').screenshot(path='/tmp/ai_custom.png')
    pg.select_option('#aiProv', 'gemini'); W(); start(); check(pg.input_value('#aiProv') == 'gemini' and pg.input_value('#aiModel') == 'm-2', 'choice kept after a restart')
    pg.locator('[data-sec=cloud]').screenshot(path='/tmp/ai_gem.png')
    check(not errs, 'no page errors: %s' % errs); b.close()
print('FAILED: %d' % len(fails) if fails else 'ALL OK'); raise SystemExit(1 if fails else 0)

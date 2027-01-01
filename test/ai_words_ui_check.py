# AI tab, "Ask in your own words": service, key, model and a question, with a fake Windows part.
import pathlib, json
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
fails = []
def check(c, m):
    print(('ok   ' if c else 'FAIL ') + m)
    if not c: fails.append(m)
lst = [dict(id='anthropic', name='Anthropic (Claude)', model='c-1'), dict(id='gemini', name='Google (Gemini)', model='g-1'), dict(id='chatgpt', name='ChatGPT plan (sign in, no key)', model='gpt-1', login=True), dict(id='ollama', name='Ollama on this PC', model='', g='pc', local=True, optKey=True), dict(id='custom', name='Other (OpenAI compatible)', model='', optKey=True, addr='https://ai.my-company.com/v1', g='ind')]
fake = """(() => { const keys = {}, log = []; window.__log = log; window.__keys = keys;
  const base = { aiKey: async (q) => { const s = q.provider + (q.provider === 'custom' ? q.base : ''); if (q.set !== undefined) keys[s] = q.set; return { has: !!keys[s], who: q.provider === 'chatgpt' && keys[s] ? 'a<b>@c.de' : '', list: %s }; },
    aiLogin: async () => { window.__login = (window.__login || 0) + 1; const k = window.__login; await new Promise((r) => setTimeout(r, k === 1 ? 900 : 150)); if (k === 2) return { ok: false, error: 'Sign-in was cancelled.' }; keys.chatgpt = 'x'; return { ok: true }; }, aiLogout: async () => { keys.chatgpt = ''; return { ok: true }; },
    aiModels: async (q) => (keys[q.provider] || q.provider === 'ollama' ? { ok: true, models: ['m-1', 'm-2'] } : { ok: false, error: 'bad <b>key</b>' }),
    aiChat: async (q) => { log.push(JSON.parse(JSON.stringify(q))); const l = q.messages[q.messages.length - 1];
      if (typeof l.content === 'string' && /alarm list/.test(l.content)) return { ok: true, msg: { content: [{ type: 'tool_use', id: 'f1', name: 'project_file', input: { find: 'E17' } }] } };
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
    check(pg.locator('#aiProv option').count() == 5 and pg.input_value('#aiModel') == 'c-1', 'services and the model of the first one')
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
    pg.select_option('#aiProv', 'gemini'); W(); start(); check(pg.input_value('#aiProv') == 'gemini' and pg.input_value('#aiModel') == 'm-2', 'choice kept after a restart')
    # ChatGPT plan: sign in with the browser instead of a key
    pg.select_option('#aiProv', 'chatgpt'); W(); check(pg.locator('#aiKey').count() == 0 and 'Continue with ChatGPT' in sec() and 'never sees your password' in sec(), 'ChatGPT plan: button instead of a key')
    pg.fill('#aiQ', 'why?'); k0 = pg.evaluate('() => window.__log.length'); pg.click('#aiAsk'); W(); check(pg.evaluate('() => window.__log.length') == k0, 'not signed in: nothing is sent')
    pg.click('#aiIn'); pg.wait_for_timeout(80); check('Waiting for the browser' in sec(), 'waits'); pg.click('#aiIn'); pg.wait_for_timeout(400); check('Sign-in was cancelled' in sec() and 'Continue with ChatGPT' in sec(), 'second click starts again; cancelled is shown')
    pg.wait_for_timeout(700); pg.click('#aiIn'); pg.wait_for_timeout(500)
    check(pg.locator('#dlgTell[open]').count() == 1 and "You're using your ChatGPT plan" in pg.inner_text('#dlgTell'), 'welcome once'); pg.click('#tellOk')
    check('a<b>@c.de' in sec() and 'Using ChatGPT plan' in sec() and pg.get_attribute('[data-sec=cloud] a', 'href') == 'https://chatgpt.com/settings/usage' and 'Connected. 2 models' in sec(), 'signed in, link to the usage')
    over = pg.evaluate("() => { const s = document.querySelector('[data-sec=cloud]'), r = s.getBoundingClientRect(); return [...s.querySelectorAll('input,select,button')].filter(e => e.getBoundingClientRect().right > r.right + 1).map(e => e.id) }"); check(not over, 'fits: %s' % over)
    pg.click('#aiOut'); W(); check('Signed out.' in sec() and 'Continue with ChatGPT' in sec(), 'signed out'); pg.click('#aiIn'); pg.wait_for_timeout(500); check(pg.locator('#dlgTell[open]').count() == 0, 'no second welcome')
    pg.select_option('#aiProv', 'gemini'); W()
    # an agent of this project: template, notes, file, question, correction, save and open, undo, other plant
    sc = lambda: pg.evaluate('() => window.PBAPP.scene().agents || []')
    check(pg.locator('#aiAgEdit').count() == 0 and sc() == [], 'no agent at first')
    pg.click('#aiAgNew'); pg.select_option('#agTpl', 'fault'); check(pg.input_value('#agName') == 'Troubleshooter' and 'why the plant stops' in pg.input_value('#agJob'), 'template fills name and job')
    pg.fill('#agName', 'Filler <b>expert</b>'); pg.fill('#agKnow', 'LT1 normal 40 to 70 %')
    pg.set_input_files('#agFile', [dict(name='alarms.csv', mimeType='text/csv', buffer=('No;Text\n' + 'x;y\n' * 30 + 'E17;Filler valve stuck').encode()), dict(name='u16.txt', mimeType='text/plain', buffer=b'\xff\xfe' + 'hello äö'.encode('utf-16-le')), dict(name='manual.pdf', mimeType='application/pdf', buffer=b'%PDF-1.7 x')]); W()
    check('alarms.csv' in pg.inner_text('#agB') and 'u16.txt' in pg.inner_text('#agB') and 'not a text file' in pg.inner_text('#agMsg') and pg.input_value('#agKnow') == 'LT1 normal 40 to 70 %', 'text files taken, PDF refused, fields kept')
    pg.click('#agOk'); W(); a = sc()
    check(len(a) == 1 and a[0]['files'][1]['text'] == 'hello äö' and pg.input_value('#aiAg') == a[0]['id'] and pg.locator('[data-sec=cloud] b b').count() == 0, 'agent saved in the plant and chosen')
    pg.fill('#aiKey', 'K2'); pg.click('#aiKeySave'); W();     pg.evaluate('() => { window.__log.length = 0 }'); pg.fill('#aiQ', 'What is E17 in the alarm list?'); pg.click('#aiAsk'); pg.wait_for_timeout(600); log = pg.evaluate('() => window.__log')
    sy = log[0]['system']; check('LT1 normal 40 to 70 %' in sy and 'alarms.csv' in sy and 'Filler valve stuck' not in sy and any(t['name'] == 'project_file' for t in log[0]['tools']), 'job, notes and file names go with the question, not the whole file')
    check('Filler valve stuck' in json.dumps(log[-1]['messages']), 'the agent found the line in the file')
    pg.locator('[data-aiteach]').last.click(); pg.fill('#teA', 'E17 means no air pressure. Check PS1 first.'); pg.click('#teOk'); W()
    pg.evaluate('() => { window.__log.length = 0 }'); pg.fill('#aiQ', 'And now?'); pg.click('#aiAsk'); pg.wait_for_timeout(600)
    check('Check PS1 first' in pg.evaluate('() => window.__log[0].system') and '1 corrected answer' in sec(), 'the correction is used in the next question')
    over = pg.evaluate("() => { const s = document.querySelector('[data-sec=cloud]'), r = s.getBoundingClientRect(); return [...s.querySelectorAll('input,select,button')].filter(e => e.getBoundingClientRect().right > r.right + 1).map(e => e.id) }"); check(not over, 'agent row fits: %s' % over)
    js = pg.evaluate('() => JSON.stringify(window.PBAPP.scene())')
    pg.click('#aiAgEdit'); check('no air pressure' in pg.inner_text('#agB'), 'corrected answers are listed'); pg.click('#agDel'); W(); check(sc() == [], 'deleted')
    pg.evaluate('() => document.activeElement.blur()'); pg.keyboard.press('Control+z'); W(); check(len(sc()) == 1, 'undo brings it back')
    pg.select_option('#selPreset', 'tank'  if pg.locator('#selPreset option[value=tank]').count() else 'empty'); pg.wait_for_timeout(500); check(sc() == [] and pg.input_value('#aiAg') == '' and 'Answer' not in sec(), 'another plant: its own agents, new conversation')
    pg.set_input_files('#fileOpen', dict(name='p.plant.json', mimeType='application/json', buffer=js.encode())); pg.wait_for_timeout(600); a = sc()
    check(len(a) == 1 and len(a[0]['files']) == 2 and a[0]['taught'][0]['a'].startswith('E17 means') and pg.input_value('#aiAg') == a[0]['id'], 'opened again from the plant file with all it knows')
    check(not errs, 'no page errors: %s' % errs); b.close()
print('FAILED: %d' % len(fails) if fails else 'ALL OK'); raise SystemExit(1 if fails else 0)

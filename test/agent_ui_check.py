# One-click AI agent: "+ AI agent" in a device's Properties makes an agent that watches it, with free addresses when the
# plant uses addresses; Properties shows what it says; "Maintenance done" repairs and relearns; the HMI gets a faceplate.
import pathlib
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
fails = []
def check(c, m):
    print(('ok   ' if c else 'FAIL ') + m)
    if not c: fails.append(m)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1500, 'height': 950})
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/cdnjs.cloudflare.com/**', lambda r: r.fulfill(path=str(root / 'test' / 'jszip.min.js')))
    pg.goto((root / 'web/index.html').as_uri()); pg.wait_for_timeout(600)
    pg.select_option('#selPreset', 'bottling'); pg.wait_for_timeout(400)
    # the plant uses addresses: assign them first, then add the agent
    pg.evaluate("() => { const sc = window.PBAPP.scene(); window.PBHMI.assignFree(sc, 0); window.PBAPP.rebuild(); }")
    nAdr0 = pg.evaluate("() => Object.keys(window.PBHMI.ioAddresses(window.PBAPP.scene())).length")
    pg.evaluate("() => window.PBAPP.select('FIL1')"); pg.wait_for_timeout(200)
    btn = pg.locator('#p-props [data-act="aiadd"]')
    check(btn.count() == 1, '"+ AI agent" button on the filler')
    btn.click(); pg.wait_for_timeout(300)
    ag = pg.evaluate("() => { const e = window.PBAPP.scene().els.find(x => x.type === 'ai'); return e && { id: e.id, target: e.target, x: e.x, y: e.y } }")
    check(ag and ag['target'] == 'FIL1', 'agent made, watches FIL1: %s' % ag)
    adr = pg.evaluate("() => { const a = window.PBHMI.ioAddresses(window.PBAPP.scene()); return Object.keys(a).filter(k => /^AI1_/.test(k)).map(k => k + '=' + a[k]) }")
    check(len(adr) == 7, 'its 7 signals got free addresses: %s' % adr)
    nAdr1 = pg.evaluate("() => Object.keys(window.PBHMI.ioAddresses(window.PBAPP.scene())).length")
    check(nAdr1 == nAdr0 + 7, 'only the new signals got addresses (%d -> %d)' % (nAdr0, nAdr1))
    over = pg.evaluate("""() => { const R = window.PBAPP.R(), sc = window.PBAPP.scene(), a = R.bbox('AI1');
      return sc.els.filter(e => e.id !== 'AI1' && R.bbox(e.id)).filter(e => { const b = R.bbox(e.id); return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }).map(e => e.id) }""")
    check(not over, 'the agent stands free, not on other elements: %s' % over)
    # Properties of the filler now show the agent and what it says
    pg.evaluate("() => window.PBAPP.select('FIL1')"); pg.wait_for_timeout(200)
    check(pg.locator('#p-props .aibox[data-ai="AI1"]').count() == 1 and pg.locator('#p-props [data-act="aiadd"]').count() == 0, 'the filler shows its agent instead of the button')
    pg.click('#modeSeg [data-mode="run"]'); pg.wait_for_timeout(1500)
    say = pg.locator('#p-props .aibox .aisay').inner_text()
    check('Learning' in say, 'the agent says: %s' % say)
    # wear: stuck filler; run until the alarm, then maintenance done
    pg.evaluate("() => { const sc = window.PBAPP.scene(); sc.els.find(e => e.id === 'FIL1').wear = 'stuck'; sc.els.find(e => e.id === 'AI1').learn = 20; window.PBAPP.rebuild(); }")
    res = pg.evaluate("""() => { const s = window.PBAPP.sim(); for (let k = 0; k < 20 * 260 && !s.I.AI1_Alarm; k++) s.step(0.05); return { alarm: s.I.AI1_Alarm, msg: s.I.AI1_Msg, wk: s.es.FIL1.wk } }""")
    check(res['alarm'] and res['msg'] == 3, 'stuck filler: alarm, Msg 3 (%s)' % res)
    pg.evaluate("() => window.PBAPP.select('FIL1')"); pg.wait_for_timeout(600)
    say = pg.locator('#p-props .aibox .aisay').inner_text()
    check('Stuck' in say and 'alarm' in (pg.locator('#p-props .aibox').get_attribute('class') or ''), 'Properties say: %s' % say)
    pg.click('#p-props [data-act="aimnt:AI1"]'); pg.wait_for_timeout(300)
    res2 = pg.evaluate("() => { const s = window.PBAPP.sim(); s.step(0.05); return { alarm: s.I.AI1_Alarm, msg: s.I.AI1_Msg, wk: s.es.FIL1.wk || 1 } }")
    check(not res2['alarm'] and res2['msg'] == 1 and res2['wk'] == 1, 'Maintenance done: repaired, learning again (%s)' % res2)
    # HMI faceplate
    spec = pg.evaluate("""() => { const sp = window.PBHMI.tiaSpec(window.PBAPP.scene(), 1280, 800); const it = sp.items.filter(i => /^PB_AI1_/.test(i.name) && i.name !== 'PB_AI1_Name');
      return { n: it.length, btn: it.filter(i => i.t === 'Button').map(i => i.tap), msg: it.filter(i => i.lamp && i.lamp.eq != null).map(i => i.lamp.eq), bar: it.filter(i => i.level).length,
        inside: it.every(i => { const p = i.p; const x = p.Left != null ? p.Left : p.CenterX; return x >= 1280 - 190 && x < 1280; }) } }""")
    check(spec['btn'] == ['AI1_Relearn'] and spec['msg'] == [2, 3] and spec['bar'] == 10 and spec['inside'], 'HMI faceplate in the agent bar: %s' % spec)
    tc = pg.evaluate("() => window.PBHMI.tiaSpec(window.PBAPP.scene(), 1280, 800).items.filter(i => i.lamp && i.lamp.eq === 3).length")
    check(tc == 1, 'reason lamp for Msg = 3')
    check(not errs, 'no page errors %s' % errs)
    b.close()
print('agent UI checks passed' if not fails else '%d agent UI check(s) FAILED' % len(fails))
raise SystemExit(1 if fails else 0)

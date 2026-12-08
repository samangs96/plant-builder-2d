# Editor interactions: select, append conveyor and curve, attach a station, drag the end handle, delete, undo.
import pathlib, json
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
    pg.select_option('#selPreset', 'empty'); pg.wait_for_timeout(300)
    n = lambda: pg.evaluate("() => window.PBAPP.scene().els.length")
    check(n() == 0, 'empty plant')
    pg.click('.pi[data-type="conv"]'); pg.wait_for_timeout(200)
    check(n() == 1, 'conveyor added')
    pg.click('.pi[data-type="curve"]'); pg.wait_for_timeout(200)   # conveyor selected -> curve appended at its end
    pg.click('.pi[data-type="conv"]'); pg.wait_for_timeout(200)    # curve selected -> conveyor appended
    links = pg.evaluate("() => window.PBAPP.sim().lanes.map(l => [l.id, l.next ? l.next.lane.id : null])")
    print(links)
    check(links == [['CV1', 'CU1'], ['CU1', 'CV2'], ['CV2', None]], 'conveyor -> curve -> conveyor linked')
    a2 = pg.evaluate("() => window.PBAPP.scene().els.find(e => e.id === 'CV2').a")
    check(a2 == 90, 'appended conveyor follows the curve (90°): %s' % a2)
    pg.evaluate("() => { const s = window.PBAPP.sim(); }")
    # select CV1 and add a filler and a feeder and an exit
    pg.locator('#cv [data-id="CV1"]').click(); pg.wait_for_timeout(100)
    pg.click('.pi[data-type="src"]'); pg.locator('#cv [data-id="CV1"]').click(position={'x': 40, 'y': 10}); pg.click('.pi[data-type="filler"]')
    pg.locator('#cv [data-id="CV2"]').click(); pg.click('.pi[data-type="sink"]'); pg.wait_for_timeout(200)
    att = pg.evaluate("() => { const s = window.PBAPP.sim(); return Object.fromEntries(Object.entries(s.att).map(([k, v]) => [k, [v.lane.id, Math.round(v.s)]])) }")
    print(att)
    check(att.get('SRC1', [None])[0] == 'CV1' and att.get('FIL1', [None])[0] == 'CV1' and att.get('EX1', [None])[0] == 'CV2', 'feeder, filler and exit attached')
    # drag the end handle of CV2 to make it longer
    pg.locator('#cv [data-id="CV2"]').click(); pg.wait_for_timeout(100)
    h = pg.locator('#cv [data-h="end"]'); bb = h.bounding_box()
    pg.mouse.move(bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2); pg.mouse.down()
    pg.mouse.move(bb['x'] + 5, bb['y'] + 120, steps=8); pg.mouse.up(); pg.wait_for_timeout(200)
    l2 = pg.evaluate("() => window.PBAPP.scene().els.find(e => e.id === 'CV2').len")
    check(l2 > 240, 'end handle makes CV2 longer: %s' % l2)
    ex = pg.evaluate("() => { const s = window.PBAPP.sim(); return s.att.EX1 ? [s.att.EX1.lane.id, Math.round(s.att.EX1.s), Math.round(s.laneById.CV2.p.len)] : null }")
    check(ex and ex[0] == 'CV2' and ex[1] == ex[2], 'exit moved with the end of CV2: %s' % ex)
    # run: products go through
    pg.click('[data-mode="run"]'); pg.wait_for_timeout(18000)
    st = pg.evaluate("() => window.PBAPP.sim().stats"); print(st)
    check(st['made'] >= 2 and st['out'] >= 1, 'products made and done in the new plant')
    # delete and undo
    pg.click('[data-mode="edit"]'); pg.locator('#cv [data-id="FIL1"]').click(); pg.keyboard.press('Delete'); pg.wait_for_timeout(150)
    gone = pg.evaluate("() => !window.PBAPP.scene().els.some(e => e.id === 'FIL1')")
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(150)
    back = pg.evaluate("() => window.PBAPP.scene().els.some(e => e.id === 'FIL1')")
    check(gone and back, 'delete and undo')
    # rename prefix updates references
    cb = pg.locator('#cv [data-id="CV1"]').bounding_box()
    pg.locator('#cv [data-id="CV1"]').click(position={'x': cb['width'] * 0.88, 'y': cb['height'] / 2}); pg.fill('#fId', 'INFEED'); pg.press('#fId', 'Enter'); pg.wait_for_timeout(200)
    tags = pg.evaluate("() => window.PBAPP.sim().sig.map(s => s.tag)")
    check('INFEED_Run' in tags, 'renamed tag prefix INFEED_Run')
    pg.screenshot(path=str(root / 'test' / 'shots' / 'edit_built.png'))
    check(not errs, 'no page errors %s' % errs[:2])
    b.close()
print('FAILED %d' % len(fails) if fails else 'editor checks passed')

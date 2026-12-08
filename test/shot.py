# Load the page headless, collect errors, take screenshots.
import sys, json, pathlib
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
url = (root / 'web/index.html').as_uri()
out = root / 'test' / 'shots'; out.mkdir(exist_ok=True)
errs = []
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1500, 'height': 900})
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' else None)
    pg.route('**/cdnjs.cloudflare.com/**', lambda r: r.fulfill(path=str(root / 'test' / 'jszip.min.js')) if (root / 'test' / 'jszip.min.js').exists() else r.abort())
    pg.goto(url)
    pg.wait_for_timeout(2500)
    pg.screenshot(path=str(out / 'run.png'))
    for arg in sys.argv[1:]:
        if arg == 'edit':
            pg.click('[data-mode="edit"]'); pg.wait_for_timeout(300); pg.screenshot(path=str(out / 'edit.png'))
        elif arg.startswith('preset:'):
            pg.select_option('#selPreset', arg.split(':')[1]); pg.click('[data-mode="run"]'); pg.wait_for_timeout(2500); pg.screenshot(path=str(out / (arg.split(':')[1] + '.png')))
    info = pg.evaluate("() => ({st: document.getElementById('st').textContent, n: document.querySelectorAll('#cv [data-id]').length, prods: document.querySelectorAll('#cv .L-prod > g').length})")
    print(json.dumps(info))
    b.close()
print('\n'.join(errs) if errs else 'no errors')

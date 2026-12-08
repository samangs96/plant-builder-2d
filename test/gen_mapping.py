# Generate bridge/mapping.json for the bottling preset with the page's own PLC kit generator.
import json, pathlib
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page()
    pg.route('**/cdnjs.cloudflare.com/**', lambda r: r.fulfill(path=str(root / 'test' / 'jszip.min.js')))
    pg.goto((root / 'web/index.html').as_uri()); pg.wait_for_timeout(400)
    m = pg.evaluate("() => window.PBHMI.plcKit(JSON.parse(JSON.stringify(window.PB_PRESETS.bottling))).map")
    b.close()
(root / 'bridge' / 'mapping.json').write_text(m, encoding='utf-8')
d = json.loads(m); print(len(d['signals']), 'signals,', len(d['plant']), 'plant elements')

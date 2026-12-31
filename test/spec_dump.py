import json, pathlib, sys
from playwright.sync_api import sync_playwright
root = pathlib.Path('/home/claude/plant-builder-2d')
scene = json.loads(pathlib.Path(sys.argv[1]).read_text())
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page()
    pg.route('**/cdnjs.cloudflare.com/**', lambda r: r.fulfill(path=str(root / 'test' / 'jszip.min.js')))
    pg.goto((root / 'web' / 'index.html').as_uri()); pg.wait_for_timeout(800)
    sp = pg.evaluate("([sc]) => PBHMI.tiaSpec(sc, 1280, 800)", [scene])
    pathlib.Path(sys.argv[2]).write_text(json.dumps(sp))
    b.close()

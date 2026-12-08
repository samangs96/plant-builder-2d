# Capture the HMI preview over time to check that stations hold and change products.
import pathlib, sys
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
out = root / 'test' / 'shots'
flav = sys.argv[1] if len(sys.argv) > 1 else 'classic'
preset = sys.argv[2] if len(sys.argv) > 2 else 'bottling'
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1500, 'height': 950})
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/cdnjs.cloudflare.com/**', lambda r: r.fulfill(path=str(root / 'test' / 'jszip.min.js')))
    pg.goto((root / 'web/index.html').as_uri()); pg.wait_for_timeout(500)
    if preset != 'bottling': pg.select_option('#selPreset', preset); pg.wait_for_timeout(300)
    pg.evaluate("(f) => window.PBHMI.openPreview(window.PBAPP, {W:1280,H:800,pitch:0,tick:100,cyc:250,belt:true,labels:true,u:true,c:true,p:true}, f)", flav)
    for i in range(6):
        pg.wait_for_timeout(5000)
        pg.locator('#hmiSvg').screenshot(path=str(out / f'seq_{flav}_{preset}_{i}.png'))
    print(pg.inner_text('#hmiInfo')); print(errs or 'no errors')
    b.close()

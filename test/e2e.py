# End to end: fake PLC (OPC UA) <-> bridge <-> page in PLC mode. The PLC must run the bottling line.
import json, pathlib, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
br = root / 'bridge'
plc = subprocess.Popen([sys.executable, str(br / 'fake_plc.py')], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
time.sleep(4)
bridge = subprocess.Popen([sys.executable, str(br / 'bridge.py'), '--no-browser'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
time.sleep(3)
fails = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1500, 'height': 950})
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.route('**/cdnjs.cloudflare.com/**', lambda r: r.abort())
        pg.goto('http://localhost:8765'); pg.wait_for_timeout(1500)
        pg.select_option('#selLogic', 'plc'); pg.wait_for_timeout(300)
        pg.click('#plcConn'); pg.wait_for_timeout(2000)
        pg.click('[data-mode="run"]')
        # an S7 line starts stopped: press START on the operator panel, like on the real machine
        btn = pg.locator('#cv [data-btn="Start"]')
        btn.dispatch_event('pointerdown'); pg.wait_for_timeout(600); btn.dispatch_event('pointerup')
        pg.wait_for_timeout(45000)
        st = pg.inner_text('#st'); print(st)
        stats = pg.evaluate("() => { const s = window.PBAPP.sim(); return {made: s.stats.made, out: s.stats.out, rej: s.stats.rej, mode: s.mode, q: s.Q.CV1_Run, fill: s.Q.FIL1_Fill, stop: s.Q.FIL1_Stop} }")
        print(stats)
        if 'PLC connected' not in st: fails.append('PLC not connected')
        if stats['out'] < 5: fails.append('too few products done: %s' % stats['out'])
        if stats['mode'] != 'plc': fails.append('mode is not plc')
        # export still works offline through the bridge (JSZip served locally)
        pg.click('#bExport'); pg.wait_for_timeout(300)
        pg.uncheck('#xC'); pg.uncheck('#xU')
        with pg.expect_download(timeout=30000) as dl: pg.click('#xGo')
        print('offline export:', dl.value.suggested_filename)
        pg.screenshot(path=str(root / 'test' / 'shots' / 'e2e.png'))
        if errs: fails.append('page errors: %s' % errs[:3])
        b.close()
    h = json.loads(urllib.request.urlopen('http://localhost:8765/health').read()); print('health', h)
finally:
    bridge.terminate(); plc.terminate()
    time.sleep(1)
    print('--- fake plc ---'); print((plc.stdout.read() or '')[-800:])
print('FAILED: ' + '; '.join(fails) if fails else 'e2e passed')
sys.exit(1 if fails else 0)

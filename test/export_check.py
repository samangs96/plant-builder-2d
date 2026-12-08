# Export check: build the ZIP in the page, inspect it, run the HMI preview and the Custom Web Control.
import io, json, pathlib, re, sys, zipfile
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent
url = (root / 'web/index.html').as_uri()
out = root / 'test' / 'shots'; out.mkdir(exist_ok=True)
tmp = root / 'test' / 'tmp'; tmp.mkdir(exist_ok=True)
preset = sys.argv[1] if len(sys.argv) > 1 else 'bottling'
errs, fails = [], []
def check(c, m):
    print(('ok   ' if c else 'FAIL ') + m)
    if not c: fails.append(m)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1500, 'height': 950}, accept_downloads=True)
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' else None)
    pg.route('**/cdnjs.cloudflare.com/**', lambda r: r.fulfill(path=str(root / 'test' / 'jszip.min.js')))
    pg.goto(url)
    pg.wait_for_timeout(800)
    if preset != 'bottling':
        pg.select_option('#selPreset', preset); pg.wait_for_timeout(500)
    pg.click('[data-mode="run"]')
    # export zip
    pg.click('#bExport'); pg.wait_for_timeout(300)
    check(not pg.is_checked('#xEx'), 'example program is off by default')
    pg.check('#xEx')
    with pg.expect_download(timeout=60000) as dl:
        pg.click('#xGo')
    d = dl.value
    zpath = tmp / d.suggested_filename
    d.save_as(str(zpath))
    print('msg:', pg.inner_text('#xMsg'))
    z = zipfile.ZipFile(zpath)
    names = z.namelist()
    print(len(names), 'files,', zpath.stat().st_size // 1024, 'KB')
    top = names[0].split('/')[0]
    def has(suffix): return any(n.endswith(suffix) for n in names)
    for s in ['WinCC_Unified/README.txt', 'WinCC_Unified/PlantTick_Unified.js', 'WinCC_Unified/hmi_tags.csv', 'WinCC_Unified/screen_objects.csv',
              'WinCC_Unified/graphic_lists.csv', 'WinCC_Unified/CustomWebControl/make_cwc.bat', 'control/index.html', 'control/plant.js', 'manifest.json', 'assets/icon.png',
              'WinCC_Classic/PlantTick.vbs', 'Animation_in_PLC/PlantAnim.scl', 'Animation_in_PLC/PlantHMI.db', 'Animation_in_PLC/hmi_tags_plc.csv', 'WinCC_Classic/README.txt', 'WinCC_Classic/screen_objects.csv', 'PLC/PlantIO.db', 'PLC/Example_program/PlantLogic.scl', 'PLC/mapping.json', 'scene.plant.json']:
        check(has(s), 'zip has ' + s)
    pngs = [n for n in names if n.startswith(top + '/WinCC_Classic/graphics/') and n.endswith('.png')]
    svgs = [n for n in names if n.startswith(top + '/WinCC_Unified/graphics/') and n.endswith('.svg')]
    check(len(pngs) == len(svgs) and len(pngs) > 20, f'{len(pngs)} PNG and {len(svgs)} SVG graphics')
    bad_png = [n for n in pngs if z.read(n)[:8] != b'\x89PNG\r\n\x1a\n']
    check(not bad_png, 'all PNG files are real PNGs')
    man = json.loads(z.read([n for n in names if n.endswith('manifest.json')][0]))
    guid = man['control']['identity']['type'].replace('guid://', '')
    check(re.fullmatch(r'[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}', guid) is not None, 'manifest GUID ' + guid)
    check(any(('{%s}/manifest.json' % guid) in n for n in names), 'CWC folder named after the GUID')
    check('CV1_Run' in man['control']['contracts']['api']['properties'] if preset != 'tanks' else True, 'manifest has property CV1_Run')
    vbs = z.read([n for n in names if n.endswith('PlantTick.vbs')][0]).decode('utf-8')
    opens = len(re.findall(r'^\s*If .* Then\s*$', vbs, re.M)); ends = len(re.findall(r'^\s*End If\s*$', vbs, re.M))
    check(opens == ends and opens > 10, f'VBScript If/End If balanced ({opens})')
    check('Math.' not in vbs and '&&' not in vbs and '!=' not in vbs and '==' not in vbs, 'VBScript has no JavaScript leftovers')
    check(vbs.strip().startswith("'") and 'Sub PlantTick()' in vbs and vbs.strip().endswith('End Sub'), 'VBScript is one Sub')
    ujs = z.read([n for n in names if n.endswith('PlantTick_Unified.js')][0]).decode('utf-8')
    scl = z.read([n for n in names if n.endswith('PlantLogic.scl')][0]).decode('utf-8')
    check(scl.count('CASE ') == scl.count('END_CASE;'), 'SCL CASE blocks balanced')
    check(len(re.findall(r'\bIF\b', scl)) == scl.count('END_IF;'), 'SCL IF blocks balanced')
    db = z.read([n for n in names if n.endswith('PlantIO.db')][0]).decode('utf-8')
    anim = z.read([n for n in names if n.endswith('PlantAnim.scl')][0]).decode('utf-8')
    hdb = z.read([n for n in names if n.endswith('PlantHMI.db')][0]).decode('utf-8')
    (tmp / 'PlantAnim.scl').write_text(anim); (tmp / 'PlantHMI.db').write_text(hdb)
    check(len(re.findall(r'\bIF\b', anim)) == anim.count('END_IF;'), 'PlantAnim IF blocks balanced')
    used = set(re.findall(r'"PlantHMI"\.(\w+)', anim)); members = set(re.findall(r'^\s+(\w+) : (?:Real|DInt);', hdb, re.M))
    check(used <= members, 'every PlantHMI member used by PlantAnim is declared: missing %s' % sorted(used - members)[:5])
    locs = set(re.findall(r'(?<![A-Za-z0-9])#(\w+)', anim)); decl = set(re.findall(r'^\s+(\w+) : (?:Real|DInt|Bool|TON_TIME);', anim, re.M))
    check(locs <= decl, 'every #local in PlantAnim is declared: missing %s' % sorted(locs - decl)[:5])
    check('Math.' not in anim and '&&' not in anim and '!=' not in anim and '@' not in anim, 'PlantAnim has no leftovers')
    mp = json.loads(z.read([n for n in names if n.endswith('mapping.json')][0]))
    check(all(('%s :' % s['name']) in db for s in mp['signals']), 'every mapped signal is in PlantIO.db')
    (tmp / 'PlantTick.vbs').write_text(vbs); (tmp / 'PlantTick_Unified.js').write_text(ujs); (tmp / 'PlantLogic.scl').write_text(scl); (tmp / 'PlantIO.db').write_text(db)
    for n in names:
        if n.endswith('.csv') or n.endswith('README.txt'): (tmp / n.replace('/', '__')).write_bytes(z.read(n))
    # the Unified script must be valid JavaScript
    ok = pg.evaluate('(s) => { try { new Function("Tags", "Screen", s); return true } catch (e) { return String(e) } }', ujs)
    check(ok is True, 'Unified script compiles as JavaScript: %s' % ok)
    pg.click('#xClose'); pg.wait_for_timeout(200)
    # preview, both flavours
    for flav in ['unified', 'classic']:
        pg.evaluate("(f) => { window.PBHMI.openPreview(window.PBAPP, {W:1280,H:800,pitch:34,tick:200,cyc:250,belt:true,labels:true,u:true,c:true,p:true}, f) }", flav)
        pg.wait_for_timeout(6000)
        info = pg.inner_text('#hmiInfo')
        print(flav, 'preview:', info)
        check('error' not in info.lower(), flav + ' preview script runs')
        moved = pg.evaluate("() => [...document.querySelectorAll('#hmiSvg image')].filter(n => /_P\\d+$/.test(n.dataset.o) && n.getAttribute('href') && !n.getAttribute('href').includes(encodeURIComponent('viewBox')) ).length")
        prods = pg.evaluate("() => { const im = [...document.querySelectorAll('#hmiSvg image')].filter(n => /_P\\d+$/.test(n.dataset.o)); return im.filter(n => (n.getAttribute('href')||'').length > 600).length }")
        check(prods > 0, f'{flav} preview shows products ({prods})')
        pg.screenshot(path=str(out / f'hmi_{flav}_{preset}.png'))
    pg.click('#hmiClose')
    # custom web control standalone (no webcc.min.js -> demo mode)
    cdir = tmp / 'cwc'; cdir.mkdir(exist_ok=True)
    for n in names:
        if '/control/' in n and not n.endswith('/'):
            (cdir / pathlib.Path(n).name).write_bytes(z.read(n))
    p2 = ctx.new_page(); e2 = []
    p2.on('pageerror', lambda e: e2.append(str(e)))
    p2.goto((cdir / 'index.html').as_uri()); p2.wait_for_timeout(4000)
    np = p2.evaluate("() => document.querySelectorAll('.L-prod > g').length")
    for _ in range(8):   # feeders with a long interval make their first product later
        if np: break
        p2.wait_for_timeout(1000); np = p2.evaluate("() => document.querySelectorAll('.L-prod > g').length")
    check(not e2 and np > 0, f'Custom Web Control runs standalone (products {np}, errors {e2[:2]})')
    p2.set_viewport_size({'width': 900, 'height': 500}); p2.wait_for_timeout(500)
    p2.screenshot(path=str(out / f'cwc_{preset}.png'))
    b.close()
real = [e for e in errs if 'ERR_FILE_NOT_FOUND' not in e]
print('\n'.join(real) if real else 'no page errors')
print('FAILED: %d' % len(fails) if fails else 'export checks passed')
sys.exit(1 if fails or real else 0)

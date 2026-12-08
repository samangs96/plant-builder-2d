"""Every picture the HMI exports must show its whole element: nothing may reach the picture's edge.
   Renders the Unified (Openness) pictures and the graphic-list frames of every example plant at 4x and
   looks at the outermost pixel ring. Run: python3 test/clip_check.py [scenes.json]"""
import json, pathlib, sys
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
extra = json.loads(pathlib.Path(sys.argv[1]).read_text()) if len(sys.argv) > 1 else {}
JS = """async ([extra]) => {
  const scenes = Object.assign({}, JSON.parse(JSON.stringify(PB_PRESETS)), extra || {});
  delete scenes.empty;
  const bad = [], seen = {};
  const check = async (svg, w, h) => {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
    const S = 4, cw = Math.max(2, Math.round(w * S)), ch = Math.max(2, Math.round(h * S));
    const c = document.createElement('canvas'); c.width = cw; c.height = ch; const g = c.getContext('2d'); g.drawImage(img, 0, 0, cw, ch);
    const d = g.getImageData(0, 0, cw, ch).data, A = (x, y) => d[(y * cw + x) * 4 + 3];
    let n = 0; for (let x = 0; x < cw; x++) { if (A(x, 0) > 60) n++; if (A(x, ch - 1) > 60) n++; } for (let y = 0; y < ch; y++) { if (A(0, y) > 60) n++; if (A(cw - 1, y) > 60) n++; }
    return n;
  };
  let total = 0;
  for (const [k, sc] of Object.entries(scenes)) {
    for (const e of sc.els) if (e.type === 'asm' && window.PBASM) PBASM.clean(e);
    const spec = PBHMI.tiaSpec(sc, 1024, 768);
    for (const g of spec.graphics) { const m = /width="(\\d+)" height="(\\d+)"/.exec(g.svg); total++; const n = await check(g.svg, +m[1], +m[2]); if (n > 2) bad.push(`${k} ${g.name} (Unified picture): ${n} edge pixels`); }
    const P = PBHMI.plan(sc, { W: 1024, H: 768, belt: true, labels: false, cyc: 250, tick: 200 });
    for (const g of P.graphics) { if (g.blank || /^BG_/.test(g.name)) continue; total++; const n = await check(g.svg, g.w, g.h); if (n > 2) bad.push(`${k} ${g.name} (graphic list): ${n} edge pixels`); }
  }
  return { total, bad };
}"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/cdnjs.cloudflare.com/**', lambda r: r.fulfill(path=str(root / 'test' / 'jszip.min.js')))
    pg.goto((root / 'web' / 'index.html').as_uri()); pg.wait_for_timeout(800)
    r = pg.evaluate(JS, [extra])
    b.close()
for x in r['bad']: print('CLIPPED', x)
print(f"{r['total']} pictures, {len(r['bad'])} clipped", errs or '')
sys.exit(1 if r['bad'] or errs else 0)

# Inline the modules into the page -> web/index.html
import pathlib, sys
root = pathlib.Path(__file__).parent
page = (root / 'src/page.html').read_text(encoding='utf-8')
for mod in ['core', 'ai', 'agents', 'tracer', 'picture', 'art', 'asm', 'render', 'presets', 'hmi', 'app', 'asmedit']:
    f = root / 'src' / f'{mod}.js'
    code = f.read_text(encoding='utf-8') if f.exists() else ''
    assert '</script' not in code.lower(), mod + ' contains a closing script tag'
    key = f'/*@@{mod}@@*/'
    assert key in page, key
    page = page.replace(key, code)
# everything works offline: JSZip comes from a local copy next to each page, never from the internet
cdn = '<script src="https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"></script>'
assert cdn in page
page = page.replace(cdn, '<script src="jszip.min.js"></script>')
zipjs = (root / 'bridge' / 'web' / 'jszip.min.js').read_bytes()
(root / 'web').mkdir(exist_ok=True)
(root / 'web/index.html').write_text(page, encoding='utf-8')
(root / 'web/jszip.min.js').write_bytes(zipjs)
print('web/index.html', len(page), 'bytes (offline JSZip)')
wp = root / 'winapp' / 'page'
if wp.parent.exists():
    wp.mkdir(exist_ok=True)
    (wp / 'index.html').write_text(page, encoding='utf-8')
    (wp / 'jszip.min.js').write_bytes(zipjs)
    print('winapp/page/index.html (offline JSZip)')
(root / 'bridge' / 'web' / 'index.html').write_text(page, encoding='utf-8')

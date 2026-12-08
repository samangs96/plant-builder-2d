# Inline the modules into the page -> web/index.html
import pathlib, sys
root = pathlib.Path(__file__).parent
page = (root / 'src/page.html').read_text(encoding='utf-8')
for mod in ['core', 'tracer', 'picture', 'art', 'asm', 'render', 'presets', 'hmi', 'app', 'asmedit']:
    f = root / 'src' / f'{mod}.js'
    code = f.read_text(encoding='utf-8') if f.exists() else ''
    assert '</script' not in code.lower(), mod + ' contains a closing script tag'
    key = f'/*@@{mod}@@*/'
    assert key in page, key
    page = page.replace(key, code)
(root / 'web').mkdir(exist_ok=True)
(root / 'web/index.html').write_text(page, encoding='utf-8')
print('web/index.html', len(page), 'bytes')
cdn = '<script src="https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"></script>'
assert cdn in page
wp = root / 'winapp' / 'page'
if wp.parent.exists():
    wp.mkdir(exist_ok=True)
    (wp / 'index.html').write_text(page.replace(cdn, '<script src="jszip.min.js"></script>'), encoding='utf-8')
    (wp / 'jszip.min.js').write_bytes((root / 'bridge' / 'web' / 'jszip.min.js').read_bytes())
    print('winapp/page/index.html (offline JSZip)')
(root / 'bridge' / 'web' / 'index.html').write_text(page, encoding='utf-8')

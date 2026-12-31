import base64, pathlib, sys
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent
html = (root / 'dist' / 'RenPy本地素材分析器.html').resolve().as_uri()
game = pathlib.Path('/tmp/playgame/MyGame/game')

files = []
for p in ('archive.rpa', 'script.rpyc'):
    data = (game / p).read_bytes()
    files.append({'path': 'MyGame/game/' + p, 'name': p, 'b64': base64.b64encode(data).decode()})

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch()
    page = b.new_page(viewport={'width': 1280, 'height': 860})
    page.on('pageerror', lambda e: errors.append('PAGEERROR: ' + str(e)))
    page.on('console', lambda m: errors.append('CONSOLE ' + m.type + ': ' + m.text) if m.type == 'error' else None)
    page.goto(html)
    page.evaluate("""(files) => {
        const mk = (x) => ({ path: x.path, file: new File([Uint8Array.from(atob(x.b64), c => c.charCodeAt(0))], x.name) });
        return window.RenApp.load(files.map(mk));
    }""", files)
    page.wait_for_selector('#tabs:not([hidden])', timeout=30000)
    print('STAT:', page.inner_text('#stat'))
    print('OVERVIEW:', ' '.join(page.inner_text('#view').split())[:220])
    page.click('#tabs button[data-t="chars"]')
    page.wait_for_timeout(400)
    print('CHARS:', ' '.join(page.inner_text('#view').split())[:260])
    page.click('#tabs button[data-t="story"]')
    page.wait_for_timeout(400)
    print('STORY:', ' '.join(page.inner_text('#view').split())[:260])
    page.screenshot(path=str(root / 'test' / 'shot-story.png'))
    page.click('#tabs button[data-t="media"]')
    page.wait_for_timeout(500)
    print('MEDIA:', ' '.join(page.inner_text('#view').split())[:200])
    page.screenshot(path=str(root / 'test' / 'shot-media.png'))
    page.click('#tabs button[data-t="chars"]')
    page.wait_for_timeout(300)
    page.click('.charcard')
    page.wait_for_timeout(500)
    print('DETAIL:', ' '.join(page.inner_text('#view').split())[:200])
    page.screenshot(path=str(root / 'test' / 'shot-char.png'))
    b.close()

print('ERRORS:', errors if errors else 'none')
sys.exit(1 if errors else 0)

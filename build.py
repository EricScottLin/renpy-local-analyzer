import datetime
import pathlib

root = pathlib.Path(__file__).parent
VERSION = '1.3.0'

def make(mode):
    tpl = (root / 'src/index.html').read_text('utf-8')
    for name in ('core', 'inventory', 'app'):
        js = (root / ('src/%s.js' % name)).read_text('utf-8')
        tpl = tpl.replace('<!--INLINE:%s-->' % name.upper(), '<script>\n%s\n</script>' % js)
    cfg = ("<script>window.__BUILD__={version:'%s',mode:'%s',time:'%s'};</script>"
           % (VERSION, mode, datetime.datetime.now().strftime('%Y-%m-%d %H:%M')))
    tpl = tpl.replace('<!--CONFIG-->', cfg)
    assert '<!--INLINE' not in tpl
    return tpl

out = root / 'dist'
out.mkdir(exist_ok=True)
stable = out / '游戏素材浏览器.html'
dev = out / '游戏素材浏览器-开发版.html'
stable.write_text(make('stable'), 'utf-8')
dev.write_text(make('dev'), 'utf-8')
print('built', stable.name, stable.stat().st_size, '|', dev.name, dev.stat().st_size)

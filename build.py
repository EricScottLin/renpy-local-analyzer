import pathlib

root = pathlib.Path(__file__).parent
tpl = (root / 'src/index.html').read_text('utf-8')
for name in ('core', 'inventory', 'app'):
    js = (root / ('src/%s.js' % name)).read_text('utf-8')
    tpl = tpl.replace('<!--INLINE:%s-->' % name.upper(), '<script>\n%s\n</script>' % js)

out = root / 'dist'
out.mkdir(exist_ok=True)
target = out / "游戏素材浏览器.html"
target.write_text(tpl, 'utf-8')
print('built', target, len(tpl), 'bytes')
assert '<!--INLINE' not in tpl

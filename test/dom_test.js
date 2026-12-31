/* 页面级测试：jsdom 跑成品 HTML，验证浏览页、键盘、下载、剧情 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require(process.env.JSDOM_PATH || '/tmp/domtest/node_modules/jsdom');

const html = fs.readFileSync(path.join(__dirname, '..', 'dist', '游戏素材浏览器.html'), 'utf8');
const ROOT = '/tmp/justbros/JustBros-2.28-pc';
let n = 0;
const downloads = [];

const dom = new JSDOM(html, {
  runScripts: 'dangerously', url: 'file:///app.html', pretendToBeVisual: true,
  beforeParse(w) {
    w.DecompressionStream = DecompressionStream;
    w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder;
    w.Blob = Blob; w.File = File;
    w.URL.createObjectURL = () => 'blob:test/' + (++n);
    w.URL.revokeObjectURL = () => {};
    w.HTMLAnchorElement.prototype.click = function () { downloads.push({ href: this.href, name: this.download }); };
    w.alert = (m) => console.log('ALERT:', m);
  },
});
const errors = [];
dom.window.addEventListener('error', (e) => errors.push(String(e.error || e.message)));

function walk(dir, base, out) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const rel = base ? base + '/' + name : name;
    if (fs.statSync(p).isDirectory()) walk(p, rel, out);
    else out.push({ path: rel, file: new File([fs.readFileSync(p)], name) });
  }
  return out;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await wait(200);
  const doc = dom.window.document;
  const text = (sel) => (doc.querySelector(sel) || { textContent: '' }).textContent.replace(/\s+/g, ' ').trim();
  const key = (k) => doc.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: k, bubbles: true }));

  await dom.window.RenApp.load(walk(ROOT, '', []));
  await wait(400);

  console.log('顶栏:', text('#stat'));
  console.log('侧栏条目:', doc.querySelectorAll('.item').length);
  console.log('左侧选中:', text('.item.on .iname'));
  console.log('预览:', text('.toolbar .idx'), '|', text('.toolbar .tinfo').slice(0, 60));

  key('ArrowDown'); await wait(150);
  console.log('↓ 之后:', text('.toolbar .idx'), '|', text('.item.on .iname'));
  key('ArrowUp'); await wait(150);
  console.log('↑ 之后:', text('.toolbar .idx'), '|', text('.item.on .iname'));

  const chipBefore = text('.chip.on');
  key('ArrowRight'); await wait(200);
  const chipAfter = text('.chip.on');
  console.log('→ 角色切换:', chipBefore, '=>', chipAfter, '| 侧栏条目', doc.querySelectorAll('.item').length);
  key('ArrowLeft'); await wait(200);
  console.log('← 切回:', text('.chip.on'));

  key('d'); await wait(250);
  console.log('下载触发:', downloads.length ? downloads[downloads.length - 1].name : '无');

  doc.querySelector('#tabs button[data-t="story"]').click(); await wait(250);
  console.log('剧情页台词行:', doc.querySelectorAll('.story .line').length, '|', text('.story').slice(0, 120));

  console.log('运行时错误:', errors.length ? errors : 'none');
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });

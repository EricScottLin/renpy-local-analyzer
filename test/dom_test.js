/* 页面级测试：jsdom 跑真实成品 HTML，喂 JustBros 测试游戏 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require(process.env.JSDOM_PATH || '/tmp/domtest/node_modules/jsdom');

const html = fs.readFileSync(path.join(__dirname, '..', 'dist', '游戏素材浏览器.html'), 'utf8');
const ROOT = '/tmp/justbros/JustBros-2.28-pc';
let n = 0;

const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  url: 'file:///app.html',
  pretendToBeVisual: true,
  beforeParse(w) {
    w.DecompressionStream = DecompressionStream;
    w.TextDecoder = TextDecoder;
    w.TextEncoder = TextEncoder;
    w.Blob = Blob;
    w.File = File;
    w.URL.createObjectURL = () => 'blob:test/' + (++n);
    w.URL.revokeObjectURL = () => {};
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
  console.log('拖拽区:', !!doc.querySelector('#drop'), '| RenApp:', typeof dom.window.RenApp);
  const files = walk(ROOT, '', []);
  await dom.window.RenApp.load(files);
  await wait(500);

  const text = (sel) => (doc.querySelector(sel) || { textContent: '' }).textContent.replace(/\s+/g, ' ').trim();
  console.log('顶栏:', text('#stat'));
  console.log('文件页:', text('#view').slice(0, 200));
  console.log('图片卡片:', doc.querySelectorAll('.card').length, '| 文件行:', doc.querySelectorAll('.row').length);

  doc.querySelector('#tabs button[data-t="chars"]').click(); await wait(300);
  console.log('角色页:', text('#view').slice(0, 160), '| 卡片:', doc.querySelectorAll('.charcard').length);

  doc.querySelector('.charcard').click(); await wait(300);
  console.log('角色详情:', text('#view').slice(0, 160));

  doc.querySelector('#tabs button[data-t="story"]').click(); await wait(300);
  console.log('剧情页:', text('#view').slice(0, 220));
  console.log('台词行:', doc.querySelectorAll('.story .line').length);

  doc.querySelector('#tabs button[data-t="files"]').click(); await wait(300);
  doc.querySelector('.row').click(); await wait(300);
  const lb = doc.querySelector('.lb');
  console.log('预览弹层:', !!lb, '| 内容:', lb ? lb.textContent.replace(/\s+/g, ' ').slice(0, 90) : '');
  console.log('运行时错误:', errors.length ? errors : 'none');
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });

/* DOM 级冒烟测试：用 jsdom 跑真实页面，喂入测试游戏，检查三个页签渲染结果 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require(process.env.JSDOM_PATH || '/tmp/domtest/node_modules/jsdom');

const html = fs.readFileSync(path.join(__dirname, '..', 'dist', 'RenPy本地素材分析器.html'), 'utf8');
const game = '/tmp/playgame/MyGame/game';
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
    w.URL.createObjectURL = () => 'blob:fake/' + (++n);
    w.URL.revokeObjectURL = () => {};
    w.alert = (m) => console.log('ALERT:', m);
  },
});

const errors = [];
dom.window.addEventListener('error', (e) => errors.push(String(e.error || e.message)));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await wait(300);
  const doc = dom.window.document;
  console.log('初始页面有拖拽区:', !!doc.querySelector('#drop'), '| RenApp:', typeof dom.window.RenApp);

  const files = ['archive.rpa', 'script.rpyc'].map((name) => ({
    path: 'MyGame/game/' + name,
    file: new File([fs.readFileSync(path.join(game, name))], name),
  }));

  await dom.window.RenApp.load(files);
  await wait(400);

  const text = (sel) => (doc.querySelector(sel) || { textContent: '' }).textContent.replace(/\s+/g, ' ').trim();
  console.log('顶栏:', text('#stat'));
  console.log('总览:', text('#view').slice(0, 180));

  const tab = (id) => doc.querySelector('#tabs button[data-t="' + id + '"]').click();
  tab('chars'); await wait(300);
  console.log('角色页:', text('#view').slice(0, 200));
  console.log('角色卡片数:', doc.querySelectorAll('.charcard').length);

  doc.querySelector('.charcard').click(); await wait(300);
  console.log('角色详情:', text('#view').slice(0, 200));

  doc.querySelector('#tabs button[data-t="story"]').click(); await wait(300);
  console.log('剧情页:', text('#view').slice(0, 240));
  console.log('剧情行数:', doc.querySelectorAll('.story .line').length);

  doc.querySelector('#tabs button[data-t="media"]').click(); await wait(600);
  console.log('素材页:', text('#view').slice(0, 160));
  console.log('缩略图数:', doc.querySelectorAll('.grid .card').length);

  console.log('运行时错误:', errors.length ? errors : 'none');
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });

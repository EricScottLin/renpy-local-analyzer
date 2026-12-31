const fs = require('fs');
const path = require('path');
require('../src/core.js');
require('../src/inventory.js');

const ROOT = '/tmp/justbros/JustBros-2.28-pc';
function walk(dir, base, out) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const rel = base ? base + '/' + name : name;
    if (fs.statSync(p).isDirectory()) walk(p, rel, out);
    else out.push({ path: rel, file: new Blob([fs.readFileSync(p)]) });
  }
  return out;
}

(async () => {
  const files = walk(ROOT, '', []);
  console.log('磁盘文件数:', files.length);
  const model = await globalThis.Inventory.build(files, (m, f) => process.stdout.write(`  [${(f * 100) | 0}%] ${m}\n`));
  console.log('\n记录数:', model.records.length, '| 类型:', JSON.stringify(model.stats.byKind));
  console.log('引擎忽略:', model.stats.ignored.engine, '| 目录外:', model.stats.ignored.outside);
  console.log('归档:', JSON.stringify(model.archives));
  console.log('角色:', model.chars.map(c => `${c.name}(img:${c.images.length} lines:${c.lines.length} cg:${c.cg.length})`).join(', '));
  console.log('台词:');
  model.lines.forEach(l => console.log('   ', (l.name || '旁白') + ':', l.text, '|', l.label));
  const names = model.records.map(r => r.path);
  const checks = [
    ['列出归档内图片', names.includes('images/eileen happy.png')],
    ['列出归档内音频', names.includes('audio/music/theme.ogg')],
    ['列出 loose 图片', names.includes('images/loc/schoolfield.jpeg')],
    ['列出文本', names.includes('audio/music/Credits.txt')],
    ['列出脚本', names.includes('chapter1.rpyc')],
    ['引擎/目录外文件不计入', model.stats.ignored.engine + model.stats.ignored.outside === 3],
    ['解析出 Eileen', model.chars.some(c => c.name === 'Eileen')],
    ['解析出 Lucy', model.chars.some(c => c.name === 'Lucy')],
    ['台词 4 条', model.lines.length === 4],
    ['CG 归到 Lucy', model.chars.some(c => c.cg.length === 1)],
  ];
  console.log('');
  let bad = 0;
  checks.forEach(([n, ok]) => { console.log((ok ? '  ✓ ' : '  ✗ ') + n); if (!ok) bad++; });

  const txt = model.records.find(r => r.name === 'Credits.txt');
  const pv = await globalThis.Inventory.preview({}, txt);
  console.log('文本预览:', JSON.stringify(pv.text.slice(0, 20)));
  const jpg = model.records.find(r => r.name === 'schoolfield.jpeg');
  const pv2 = await globalThis.Inventory.preview({}, jpg);
  console.log('图片预览类型:', pv2.type);
  const unsup = model.records.find(r => r.kind === 'other');
  if (unsup) { const pv3 = await globalThis.Inventory.preview(model, unsup); console.log('不支持类型提示:', pv3.reason); }
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error('ERR', e); process.exit(1); });

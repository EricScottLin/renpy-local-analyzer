const fs = require('fs');
require('../src/core.js');
require('../src/pipeline.js');

const mk = (p) => ({ path: p, file: new Blob([fs.readFileSync(__dirname + '/fixtures/' + p.split('/').pop())]) });
const files = [
  mk('game/archive.rpa'),
  mk('game/script.rpyc'),
  { path: 'game/images/bg forest.png', file: new Blob([Buffer.from('89504e470d0a1a0a', 'hex')]) },
];

(async () => {
  const model = await globalThis.Pipeline.buildModel(files, (s, p) => console.log('  [' + (p * 100).toFixed(0) + '%]', s));
  console.log('\n统计:', JSON.stringify({ ...model.stats, archives: model.stats.archives, warnings: model.stats.warnings }, null, 1));
  console.log('角色:', model.chars.map(c => `${c.name}(img:${c.images.length}, lines:${c.lines.length}, cg:${c.cg.length})`));
  console.log('分组:', model.groups.map(g => `${g.label}:${g.items.length}`));
  console.log('台词前3:', model.lines.slice(0, 3).map(l => `${l.name}|${l.text.slice(0, 24)}`));
  console.log('媒体:', model.media.map(m => `${m.name}(${m.kind},${m.tag})`));
})().catch(e => { console.error('ERR', e); process.exit(1); });

const fs = require('fs');
require('../src/core.js');
const C = globalThis.RenCore;

const buf = fs.readFileSync(__dirname + '/fixtures/script.rpyc');
const tree = C.loads(new Uint8Array(buf));
console.log('root is array:', Array.isArray(tree), 'len', tree.length);
const first = tree[0];
console.log('node0:', first.__class__, Object.keys(first).slice(0, 8));

const res = C.analyzeScript(tree, 'script.rpyc');
console.log('chars:', JSON.stringify(res.chars));
console.log('labels:', res.labels, 'stats:', res.stats);
console.log('lines:', res.lines.length);
res.lines.forEach(l => console.log('   ', l.who, '|', l.text, '|', l.label, '| tags:', l.tags.join(',')));

(async () => {
  const rbuf = fs.readFileSync(__dirname + '/fixtures/archive.rpa');
  const blob = new Blob([rbuf]);
  const arc = await C.readArchive(blob, 'archive.rpa');
  console.log('\narchive:', arc.version, arc.entries.length);
  arc.entries.forEach(e => console.log('   ', e.name, e.offset, e.length));
  const data = await C.readEntry(arc, arc.entries.find(e => e.name.includes('lucy')));
  console.log('lucy head:', Buffer.from(data.slice(0, 8)).toString('hex'), 'size', data.length);
})().catch(e => { console.error('ERR', e); process.exit(1); });

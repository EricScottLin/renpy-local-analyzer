/* pipeline.js —— 把拖进来的文件变成可展示的数据模型（不含 UI，可单独测试） */
(function (g) {
  'use strict';

  const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'tga', 'jfif'];
  const VIDEO_EXT = ['webm', 'mp4', 'ogv', 'mkv', 'avi', 'mov', 'mpg', 'mpeg', 'm4v'];
  const BUCKETS = {
    bg: '背景', back: '背景', background: '背景', backdrop: '背景',
    cg: '事件CG', ev: '事件CG', event: '事件CG',
    gui: '界面', ui: '界面', icon: '界面', button: '界面', bar: '界面',
    menu: '界面', logo: '界面', title: '界面', frame: '界面', window: '界面', textbox: '界面',
    movie: '视频', video: '视频', op: '视频', ed: '视频',
  };

  const extOf = (p) => (p.split('.').pop() || '').toLowerCase();
  const baseOf = (p) => p.split('/').pop();
  const stemOf = (p) => baseOf(p).replace(/\.[^.]+$/, '');

  function kindOf(p) {
    const e = extOf(p);
    if (IMAGE_EXT.indexOf(e) >= 0) return 'image';
    if (VIDEO_EXT.indexOf(e) >= 0) return 'video';
    return null;
  }

  function tagOf(rel) {
    const stem = stemOf(rel);
    const low = stem.toLowerCase();
    if (low.startsWith('side ') || low.startsWith('side_')) {
      const rest = stem.replace(/^side[ _]/i, '');
      return (rest.split(/[ _-]+/)[0] || low).toLowerCase();
    }
    for (const sep of [' ', '_', '-']) {
      if (stem.indexOf(sep) > 0) return stem.split(sep)[0].toLowerCase();
    }
    return low;
  }

  function pickRoot(paths) {
    for (const p of paths) {
      const low = p.toLowerCase();
      const i = low.indexOf('/game/');
      if (i >= 0) return p.slice(0, i + 6);
      if (low.startsWith('game/')) return 'game/';
    }
    return '';
  }

  function mimeOf(name) {
    const e = extOf(name);
    const map = {
      png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
      gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif', svg: 'image/svg+xml',
      webm: 'video/webm', mp4: 'video/mp4', ogv: 'video/ogg', mkv: 'video/x-matroska',
      mov: 'video/quicktime', avi: 'video/x-msvideo', m4v: 'video/mp4', tga: 'image/x-tga',
    };
    return map[e] || 'application/octet-stream';
  }

  async function buildModel(files, report) {
    report = report || function () {};
    const t0 = Date.now();
    const paths = files.map((f) => f.path);
    const root = pickRoot(paths);

    const media = [];
    const archives = [];
    const scripts = [];
    let skipped = 0;

    files.forEach((f) => {
      const rel = f.path.slice(root.length);
      const e = extOf(rel);
      if (e === 'rpa') archives.push({ rel, file: f.file });
      else if (e === 'rpy' || e === 'rpyc' || e === 'rpym' || e === 'rpymc') scripts.push({ rel, file: f.file });
      else if (kindOf(rel)) media.push({ rel, name: baseOf(rel), kind: kindOf(rel), src: { type: 'file', file: f.file } });
      else skipped += 1;
    });

    /* --- 归档 --- */
    const arcInfos = [];
    for (let i = 0; i < archives.length; i += 1) {
      const a = archives[i];
      report('读取归档 ' + a.rel, (i / Math.max(1, archives.length)) * 0.45);
      try {
        const arc = await g.RenCore.readArchive(a.file, a.rel);
        arcInfos.push({ name: a.rel, version: arc.version, count: arc.entries.length });
        for (const entry of arc.entries) {
          const k = kindOf(entry.name);
          if (!k) continue;
          media.push({
            rel: entry.name,
            name: baseOf(entry.name),
            kind: k,
            src: { type: 'rpa', arc, entry },
          });
        }
      } catch (err) {
        arcInfos.push({ name: a.rel, error: String(err.message || err) });
      }
      await new Promise((r) => setTimeout(r, 0));
    }

    /* --- 去重：同一个相对路径只留一份（散装文件优先于归档） --- */
    const seenRel = new Set();
    const deduped = [];
    for (const m of media) {
      const k = m.rel.toLowerCase();
      if (seenRel.has(k)) continue;
      seenRel.add(k);
      deduped.push(m);
    }
    media.length = 0;
    for (const m of deduped) media.push(m);

    /* --- 脚本 --- */
    const charDefs = {};
    const lines = [];
    const labels = [];
    const warnings = [];
    for (let i = 0; i < scripts.length; i += 1) {
      const s = scripts[i];
      report('解析脚本 ' + s.rel, 0.45 + (i / Math.max(1, scripts.length)) * 0.45);
      try {
        const buf = new Uint8Array(await s.file.arrayBuffer());
        let res;
        if (extOf(s.rel).endsWith('c')) {
          const tree = g.RenCore.loads(buf);
          res = g.RenCore.analyzeScript(tree, s.rel);
        } else {
          res = g.RenCore.analyzeRpySource(new TextDecoder('utf-8').decode(buf), s.rel);
        }
        Object.assign(charDefs, res.chars);
        for (const ln of res.lines) lines.push(ln);
        for (const lb of res.labels) if (labels.indexOf(lb) < 0) labels.push(lb);
      } catch (err) {
        warnings.push(s.rel + '：' + (err.message || err));
      }
      await new Promise((r) => setTimeout(r, 0));
    }

    /* --- 名字表 --- */
    const nameByTag = {};
    for (const v of Object.keys(charDefs)) {
      const d = charDefs[v];
      const tag = (d.image || v).toLowerCase();
      if (!nameByTag[tag]) nameByTag[tag] = d.name || tag;
      if (!nameByTag[v.toLowerCase()]) nameByTag[v.toLowerCase()] = d.name || v;
    }

    /* --- 媒体按 tag 归并 --- */
    const mediaByTag = {};
    media.forEach((m, idx) => {
      m.id = idx;
      const t = tagOf(m.rel);
      m.tag = t;
      (mediaByTag[t] = mediaByTag[t] || []).push(m);
    });

    /* --- 角色 --- */
    const chars = [];
    const usedTags = new Set();
    const addChar = (tag, name) => {
      if (usedTags.has(tag)) return;
      usedTags.add(tag);
      const imgs = (mediaByTag[tag] || []).filter((m) => m.kind === 'image');
      chars.push({
        id: tag, tag, name: name || tag,
        images: imgs.map((m) => m.id),
        videos: (mediaByTag[tag] || []).filter((m) => m.kind === 'video').map((m) => m.id),
        lines: [], cg: [], labels: new Set(),
      });
    };

    for (const v of Object.keys(charDefs)) {
      const d = charDefs[v];
      addChar((d.image || v).toLowerCase(), d.name);
    }
    for (const tag of Object.keys(mediaByTag)) {
      if (usedTags.has(tag) || BUCKETS[tag]) continue;
      if (/^(cg|ev|event|bg)/.test(tag)) continue;
      if (!/^[a-z][a-z0-9]*$/.test(tag)) continue;
      const n = mediaByTag[tag].filter((m) => m.kind === 'image').length;
      if (n >= 2) addChar(tag, nameByTag[tag] || tag);
    }

    /* --- 台词归属 + CG --- */
    const charByVar = {};
    for (const v of Object.keys(charDefs)) charByVar[v] = (charDefs[v].image || v).toLowerCase();

    const cgTagRe = /^(cg|ev|event)/i;
    lines.forEach((ln, idx) => {
      ln.id = idx;
      const varName = ln.who;
      const tag = varName && charByVar[varName] ? charByVar[varName] : (varName ? varName.toLowerCase() : null);
      ln.charId = tag && usedTags.has(tag) ? tag : null;
      ln.name = ln.charId ? (chars.find((c) => c.id === tag) || {}).name : (varName || '旁白');
      ln.cg = [];
      (ln.tags || []).forEach((t) => {
        if (!cgTagRe.test(t)) return;
        (mediaByTag[t] || []).forEach((m) => {
          ln.cg.push(m.id);
          const c = ln.charId && chars.find((x) => x.id === ln.charId);
          if (c && c.cg.indexOf(m.id) < 0) c.cg.push(m.id);
        });
      });
      if (ln.charId) {
        const c = chars.find((x) => x.id === ln.charId);
        if (c) { c.lines.push(idx); if (ln.label) c.labels.add(ln.label); }
      }
    });

    /* --- 素材分组 --- */
    const groups = [];
    const gmap = {};
    const pushGroup = (id, label, order) => {
      if (!gmap[id]) { gmap[id] = { id, label, order, items: [] }; groups.push(gmap[id]); }
      return gmap[id];
    };
    media.forEach((m) => {
      if (m.kind === 'video') { pushGroup('video', '视频', 6).items.push(m.id); return; }
      const t = m.tag;
      if (usedTags.has(t)) { pushGroup('char', '角色立绘', 0).items.push(m.id); return; }
      const label = BUCKETS[t] || (/^cg/.test(t) ? '事件CG'
        : /^ev/.test(t) ? '事件CG'
        : /^bg/.test(t) ? '背景' : null);
      if (label) { pushGroup('b:' + label, label, label === '背景' ? 1 : label === '事件CG' ? 2 : 3).items.push(m.id); }
      else pushGroup('other', '其他 / 未分类', 5).items.push(m.id);
    });
    groups.sort((a, b) => a.order - b.order || b.items.length - a.items.length);

    const labelsOut = labels.slice();
    const stats = {
      files: files.length,
      media: media.length,
      images: media.filter((m) => m.kind === 'image').length,
      videos: media.filter((m) => m.kind === 'video').length,
      chars: chars.filter((c) => c.lines.length || c.images.length).length,
      lines: lines.length,
      labels: labelsOut.length,
      archives: arcInfos,
      warnings,
      skipped,
      ms: Date.now() - t0,
    };

    return {
      root, rootName: (root ? root.split('/').filter(Boolean).pop() : '') || '游戏素材',
      media, chars: chars.filter((c) => c.lines.length || c.images.length),
      lines, labels: labelsOut, groups, stats, mediaByTag,
      charById: Object.fromEntries(chars.map((c) => [c.id, c])),
    };
  }

  g.Pipeline = { buildModel, kindOf, tagOf, mimeOf };
})(typeof globalThis !== 'undefined' ? globalThis : window);

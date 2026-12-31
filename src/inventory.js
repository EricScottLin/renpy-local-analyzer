/* inventory.js —— 把拖进来的文件整理成可浏览的数据模型（无 DOM，可单测） */
(function (g) {
  'use strict';

  const KINDS = {
    image: ['png', 'jpg', 'jpeg', 'jfif', 'webp', 'gif', 'bmp', 'avif', 'svg', 'ico'],
    video: ['mp4', 'webm', 'ogv', 'mov', 'm4v', 'mkv', 'avi', 'wmv', 'flv', 'mpg', 'mpeg'],
    audio: ['mp3', 'ogg', 'opus', 'wav', 'flac', 'm4a', 'aac', 'wma', 'mid', 'midi'],
    text: ['txt', 'rpy', 'rpym', 'json', 'csv', 'xml', 'html', 'htm', 'js', 'css',
      'md', 'ini', 'cfg', 'yaml', 'yml', 'log', 'py', 'sh', 'bat', 'tlog', 'lua'],
    script: ['rpyc', 'rpymc'],
    archive: ['rpa', 'zip', '7z', 'rar', 'pak', 'apk', 'xp3', 'arc'],
    unity: ['assets', 'bundle', 'unity3d', 'resource', 'ress', 'ab', 'bndl', 'assetbundle', 'skins'],
  };

  const EXT_KIND = {};
  Object.keys(KINDS).forEach((k) => KINDS[k].forEach((e) => { EXT_KIND[e] = k; }));

  const extOf = (p) => (p.indexOf('.') < 0 ? '' : p.split('.').pop().toLowerCase());
  const baseOf = (p) => p.split('/').pop();
  const kindOf = (p) => EXT_KIND[extOf(p)] || 'other';
  const ENGINE_DIR = /^(lib|renpy|\.git|node_modules)\//i;

  function mimeOf(name) {
    const e = extOf(name);
    const m = {
      png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg',
      webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif', svg: 'image/svg+xml',
      mp4: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime',
      m4v: 'video/mp4', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
      mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav',
      flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac',
    };
    return m[e] || 'application/octet-stream';
  }

  /* 找到要扫描的目录前缀与游戏名 */
  function locate(paths) {
    for (const p of paths) {
      const m = /^(.*?)\/game\//i.exec(p);
      if (m) return { prefix: m[1] + '/game/', hasGame: true, name: m[1].split('/').filter(Boolean).pop() || '' };
      if (/^game\//i.test(p)) return { prefix: 'game/', hasGame: true, name: '' };
    }
    if (paths.length) {
      const seg = paths[0].split('/')[0];
      if (paths[0].indexOf('/') > 0 && paths.every((p) => p.split('/')[0] === seg)) {
        return { prefix: seg + '/', hasGame: false, name: seg };
      }
    }
    return { prefix: '', hasGame: false, name: '' };
  }

  async function build(files, report) {
    report = report || function () {};
    const t0 = Date.now();
    const paths = files.map((f) => f.path);
    const loc = locate(paths);
    const recs = [];
    const archives = [];
    const scripts = [];
    const ignored = { engine: 0, outside: 0, other: 0, dirs: {} };

    files.forEach((f) => {
      const p = f.path;
      let rel = p;
      if (loc.prefix) {
        if (p.indexOf(loc.prefix) === 0) rel = p.slice(loc.prefix.length);
        else if (loc.hasGame) {
          const m = /^(.*?game\/)(.*)$/i.exec(p);
          if (m) rel = m[2];
          else { ignored.outside += 1; return; }
        }
      }
      if (!rel) return;
      if (ENGINE_DIR.test(rel)) { ignored.engine += 1; return; }
      const kind = kindOf(rel);
      const rec = { path: rel, name: baseOf(rel), kind, size: f.file.size || 0, src: { type: 'file', file: f.file } };
      if (kind === 'other') {
        ignored.other += 1;
        const e = extOf(rel) || '(无扩展名)';
        ignored.dirs[e] = (ignored.dirs[e] || 0) + 1;
      }
      recs.push(rec);
      if (kind === 'archive' && /\.rpa$/i.test(rel)) archives.push(rec);
      if (kind === 'script') scripts.push(rec);
    });

    /* 归档 */
    const arcInfo = [];
    for (let i = 0; i < archives.length; i += 1) {
      const a = archives[i];
      report('读取归档 ' + a.path, (i / Math.max(1, archives.length)) * 0.5);
      try {
        const arc = await g.RenCore.readArchive(a.src.file, a.path);
        arcInfo.push({ name: a.path, version: arc.version, count: arc.entries.length, error: null });
        for (const entry of arc.entries) {
          const kind = kindOf(entry.name);
          recs.push({
            path: entry.name, name: baseOf(entry.name), kind,
            size: entry.length, from: a.path,
            src: { type: 'rpa', arc, entry },
          });
        }
      } catch (err) {
        arcInfo.push({ name: a.path, version: '', count: 0, error: String(err.message || err) });
      }
      await new Promise((r) => setTimeout(r, 0));
    }

    /* 脚本 */
    const charDefs = {};
    const lines = [];
    const labels = [];
    const scriptErrors = [];
    for (let i = 0; i < scripts.length; i += 1) {
      const s = scripts[i];
      report('解析脚本 ' + s.path, 0.5 + (i / Math.max(1, scripts.length)) * 0.45);
      try {
        const buf = s.src.type === 'file'
          ? new Uint8Array(await s.src.file.arrayBuffer())
          : await g.RenCore.readEntry(s.src.arc, s.src.entry);
        if (/\.rpyc$/i.test(s.path) || /\.rpymc$/i.test(s.path)) {
          const res = g.RenCore.analyzeScript(await g.RenCore.loadRpyc(buf), s.path);
          Object.assign(charDefs, res.chars);
          for (const ln of res.lines) lines.push(ln);
          for (const lb of res.labels) if (labels.indexOf(lb) < 0) labels.push(lb);
        } else {
          const res = g.RenCore.analyzeRpySource(new TextDecoder('utf-8').decode(buf), s.path);
          Object.assign(charDefs, res.chars);
          for (const ln of res.lines) lines.push(ln);
          for (const lb of res.labels) if (labels.indexOf(lb) < 0) labels.push(lb);
        }
      } catch (err) {
        scriptErrors.push(s.path + '：' + (err.message || err));
      }
      await new Promise((r) => setTimeout(r, 0));
    }

    /* Unity 识别 */
    const unity = { detected: false, dataDirs: [], bundles: [], engine: null };
    const dataDirs = new Set();
    recs.forEach((r) => {
      const m = /^(.*_Data)\//i.exec(r.path);
      if (m) dataDirs.add(m[1]);
      if (r.kind === 'unity') unity.bundles.push(r);
    });
    unity.detected = dataDirs.size > 0 || unity.bundles.length > 0
      || recs.some((r) => /(^|\/)globalgamemanagers$/i.test(r.path) || /UnityPlayer\.dll$/i.test(r.path));
    unity.dataDirs = Array.from(dataDirs).slice(0, 8);
    for (const b of unity.bundles.slice(0, 3)) {
      try {
        const bytes = b.src.type === 'file'
          ? new Uint8Array(await b.src.file.slice(0, 256).arrayBuffer())
          : (await g.RenCore.readEntry(b.src.arc, b.src.entry)).subarray(0, 256);
        const hd = g.RenCore.unityHeader(bytes);
        if (hd && hd.engine && !unity.engine) unity.engine = hd.engine;
        if (hd && !b.unity) b.unity = hd;
      } catch (e) { /* 忽略 */ }
    }

    /* 角色归并 */
    const byTag = {};
    recs.forEach((r, i) => {
      r.i = i;
      if (r.kind !== 'image' && r.kind !== 'video') return;
      const tag = tagOf(r.name);
      (byTag[tag] = byTag[tag] || []).push(r);
    });

    const names = {};
    Object.keys(charDefs).forEach((v) => {
      const d = charDefs[v];
      const tag = (d.image || v).toLowerCase();
      if (!names[tag]) names[tag] = d.name || tag;
    });
    const chars = [];
    const seen = new Set();
    const addChar = (tag, name) => {
      if (seen.has(tag) || !tag) return;
      seen.add(tag);
      chars.push({ id: tag, tag, name: name || tag, images: [], lines: [], cg: [], labels: new Set() });
    };
    Object.keys(charDefs).forEach((v) => addChar((charDefs[v].image || v).toLowerCase(), charDefs[v].name));
    Object.keys(byTag).forEach((tag) => {
      if (seen.has(tag) || BUCKETS[tag] || /^(bg|cg|ev|gui|ui)/.test(tag)) return;
      if (!/^[a-z][a-z0-9_]*$/.test(tag)) return;
      if (byTag[tag].filter((r) => r.kind === 'image').length >= 2) addChar(tag, names[tag] || tag);
    });
    const charById = {};
    chars.forEach((c) => { charById[c.id] = c; });
    Object.keys(byTag).forEach((tag) => {
      const c = charById[tag];
      if (!c) return;
      byTag[tag].forEach((r) => { if (r.kind === 'image') c.images.push(r.i); });
    });

    const varToTag = {};
    Object.keys(charDefs).forEach((v) => { varToTag[v] = (charDefs[v].image || v).toLowerCase(); });
    lines.forEach((ln, idx) => {
      ln.id = idx;
      const tag = ln.who && varToTag[ln.who] ? varToTag[ln.who] : (ln.who ? ln.who.toLowerCase() : null);
      ln.charId = tag && charById[tag] ? tag : null;
      ln.name = ln.charId ? charById[ln.charId].name : (ln.who || '旁白');
      ln.cg = [];
      (ln.tags || []).forEach((t) => {
        if (!/^(cg|ev)/i.test(t)) return;
        (byTag[t] || []).forEach((r) => {
          if (ln.cg.indexOf(r.i) < 0) ln.cg.push(r.i);
          if (ln.charId && charById[ln.charId].cg.indexOf(r.i) < 0) charById[ln.charId].cg.push(r.i);
        });
      });
      if (ln.charId) {
        charById[ln.charId].lines.push(idx);
        if (ln.label) charById[ln.charId].labels.add(ln.label);
      }
    });

    const byKind = {};
    recs.forEach((r) => { byKind[r.kind] = (byKind[r.kind] || 0) + 1; });

    return {
      rootName: loc.name || '游戏',
      hasGame: loc.hasGame,
      unity,
      records: recs,
      byTag,
      chars: chars.filter((c) => c.images.length || c.lines.length || c.cg.length),
      charById,
      lines,
      labels,
      archives: arcInfo,
      scriptErrors,
      stats: {
        total: recs.length, byKind, ignored,
        files: files.length,
        chars: chars.filter((c) => c.images.length || c.lines.length).length,
        lines: lines.length, labels: labels.length,
        ms: Date.now() - t0,
      },
    };
  }

  function tagOf(name) {
    const stem = name.replace(/\.[^.]+$/, '');
    const low = stem.toLowerCase();
    if (/^side[ _]/.test(low)) return low.replace(/^side[ _]/, '').split(/[ _-]+/)[0] || low;
    for (const sep of [' ', '_', '-']) {
      const i = stem.indexOf(sep);
      if (i > 0) return stem.slice(0, i).toLowerCase();
    }
    return low;
  }

  const BUCKETS = {
    bg: 1, back: 1, background: 1, cg: 1, ev: 1, gui: 1, ui: 1, icon: 1,
    button: 1, bar: 1, menu: 1, logo: 1, title: 1, frame: 1, textbox: 1, window: 1,
  };

  async function bytesOf(model, rec) {
    if (rec.src.type === 'file') return new Uint8Array(await rec.src.file.arrayBuffer());
    return g.RenCore.readEntry(rec.src.arc, rec.src.entry);
  }

  /* 预览 */
  async function preview(model, rec) {
    const R = g.RenCore;
    if (rec.kind === 'image' || rec.kind === 'video' || rec.kind === 'audio') {
      if (rec.src.type === 'file') return { type: rec.kind, url: URL.createObjectURL(rec.src.file) };
      const bytes = await R.readEntry(rec.src.arc, rec.src.entry);
      return { type: rec.kind, url: URL.createObjectURL(new Blob([bytes], { type: mimeOf(rec.name) })) };
    }
    if (rec.kind === 'text') {
      const bytes = rec.src.type === 'file'
        ? new Uint8Array(await rec.src.file.arrayBuffer())
        : await R.readEntry(rec.src.arc, rec.src.entry);
      const cut = bytes.subarray(0, 200 * 1024);
      return { type: 'text', text: R.decodeText(cut), truncated: bytes.length > cut.length };
    }
    if (rec.kind === 'script') {
      return { type: 'none', reason: 'Ren\'Py 编译脚本，不能直接预览；已在「角色」「剧情」页解析' };
    }
    if (rec.kind === 'unity') {
      let hd = rec.unity || null;
      if (!hd) {
        try {
          const bytes = rec.src.type === 'file'
            ? new Uint8Array(await rec.src.file.slice(0, 256).arrayBuffer())
            : (await R.readEntry(rec.src.arc, rec.src.entry)).subarray(0, 256);
          hd = R.unityHeader(bytes);
        } catch (e) { hd = null; }
      }
      const info = hd ? (hd.format + (hd.engine ? ' · Unity ' + hd.engine : '') + (hd.version ? ' · v' + hd.version : '')) : '不是标准 UnityFS 包';
      return {
        type: 'none',
        reason: 'Unity 资源包（' + info + '）。里面的贴图/模型需要 AssetRipper 导出，'
          + '本工具只负责列出和定位文件。',
      };
    }
    if (rec.kind === 'archive') {
      return { type: 'none', reason: '归档文件，不能直接预览；已展开到列表里' };
    }
    const bytes = rec.src.type === 'file'
      ? new Uint8Array(await rec.src.file.slice(0, 64).arrayBuffer())
      : (await R.readEntry(rec.src.arc, rec.src.entry)).subarray(0, 64);
    const head = Array.from(bytes.subarray(0, 48)).map((b) => b.toString(16).padStart(2, '0')).join(' ');
    return { type: 'none', reason: '不支持预览的文件类型', head };
  }

  g.Inventory = { build, preview, bytesOf, kindOf, mimeOf, tagOf, extOf };
})(typeof globalThis !== 'undefined' ? globalThis : window);

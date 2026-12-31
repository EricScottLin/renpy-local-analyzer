/* app.js —— 界面与交互：左侧文件列表 + 右侧预览，键盘翻页 */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const h = (tag, props, ...kids) => {
    const el = document.createElement(tag);
    if (props) {
      for (const k of Object.keys(props)) {
        const v = props[k];
        if (v == null) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'style') el.style.cssText = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2).toLowerCase(), v);
        else el.setAttribute(k, v);
      }
    }
    kids.flat().forEach((kid) => {
      if (kid == null || kid === false) return;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    });
    return el;
  };

  let MODEL = null;
  let TAB = 'browse';
  let QUERY = '';
  const S = { mode: 'chars', charId: null, filter: 'all', sel: 0, list: [] };
  let videoShown = false;
  const urlCache = new Map();
  let VIEW = null;

  const KIND_LABEL = { image: '图片', video: '视频', audio: '音频', text: '文本', script: '脚本', archive: '归档', other: '其他' };
  const FILTERS = ['all', 'image', 'video', 'audio', 'text', 'script', 'archive', 'other'];

  /* ------------------------------------------------ 文件收集 */
  async function walkHandle(handle, prefix, out) {
    if (handle.kind === 'file') {
      out.push({ path: prefix + handle.name, file: await handle.getFile() });
      return;
    }
    for await (const [name, child] of handle.entries()) await walkHandle(child, prefix + handle.name + '/', out);
  }

  function walkEntry(entry, prefix, out) {
    return new Promise((resolve, reject) => {
      if (entry.isFile) {
        entry.file((f) => { out.push({ path: prefix + entry.name, file: f }); resolve(); }, reject);
        return;
      }
      const reader = entry.createReader();
      const step = () => reader.readEntries((batch) => {
        if (!batch.length) { resolve(); return; }
        Promise.all(batch.map((e) => walkEntry(e, prefix + entry.name + '/', out))).then(step, reject);
      }, reject);
      step();
    });
  }

  function snapshot(dt) {
    const items = Array.from(dt.items || []);
    return {
      handles: items.map((it) => (it.getAsFileSystemHandle ? it.getAsFileSystemHandle() : null)),
      entries: items.map((it) => (it.webkitGetAsEntry ? it.webkitGetAsEntry() : null)),
      files: Array.from(dt.files || []),
    };
  }

  async function collect(snap) {
    if (snap.handles.some(Boolean)) {
      try {
        const handles = await Promise.all(snap.handles.map((p) => (p ? p.catch(() => null) : null)));
        const out = [];
        for (const hd of handles) if (hd) await walkHandle(hd, '', out);
        if (out.length) return out;
      } catch (e) { /* 换老办法 */ }
    }
    const out = [];
    for (const en of snap.entries) if (en) await walkEntry(en, '', out);
    if (out.length) return out;
    return snap.files.map((f) => ({ path: f.name, file: f }));
  }

  /* ------------------------------------------------ 数据 */
  const charsWithContent = () => MODEL.chars.filter((c) => c.images.length || c.lines.length);

  function currentChar() {
    const list = charsWithContent();
    return list.find((c) => c.id === S.charId) || list[0] || null;
  }

  function buildList() {
    if (S.mode === 'chars') {
      const c = currentChar();
      if (!c) return [];
      const ids = c.images.concat(c.cg.filter((i) => c.images.indexOf(i) < 0));
      return ids.map((i) => MODEL.records[i]);
    }
    return MODEL.records.filter((r) => (S.filter === 'all' || r.kind === S.filter)
      && (!QUERY || r.name.toLowerCase().indexOf(QUERY) >= 0));
  }

  function visibleFilters() {
    const c = MODEL.stats.byKind;
    return FILTERS.filter((f) => f === 'all' || c[f]);
  }

  /* ------------------------------------------------ 预览 */
  async function previewOf(rec) {
    if (!rec) return null;
    if (urlCache.has(rec.i)) return { type: rec.kind, url: urlCache.get(rec.i) };
    const p = await window.Inventory.preview(MODEL, rec);
    if (p.url) urlCache.set(rec.i, p.url);
    return p;
  }

  function fmtSize(n) {
    if (n == null) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }

  /* 下载到浏览器默认下载目录 */
  async function download(rec) {
    if (!rec) return;
    let url;
    const p = await previewOf(rec);
    if (p && p.url) {
      url = p.url;
    } else {
      const bytes = await window.Inventory.bytesOf(MODEL, rec);
      url = URL.createObjectURL(new Blob([bytes], { type: window.Inventory.mimeOf(rec.name) }));
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = rec.name;
    document.body.append(a);
    a.click();
    a.remove();
  }

  /* ------------------------------------------------ 浏览页 */
  function renderBrowse() {
    const wrap = h('div', { class: 'browse' });
    const side = h('aside', { class: 'side' });
    const chips = h('div', { class: 'chips' });
    const search = h('input', { class: 'search', placeholder: '搜索文件…' });
    search.value = QUERY;
    const listBox = h('div', { class: 'list' });
    const pane = h('section', { class: 'pane' });
    side.append(chips, search, listBox);
    wrap.append(side, pane);
    VIEW = { wrap, chips, search, listBox, pane };

    const rebuild = () => {
      buildChips();
      S.list = buildList();
      if (S.sel >= S.list.length) S.sel = Math.max(0, S.list.length - 1);
      fillList();
      paintList();
      paintPane();
    };

    const buildChips = () => {
      chips.innerHTML = '';
      const row0 = h('div', { class: 'chiprow' });
      row0.append(
        h('button', { class: 'chip' + (S.mode === 'chars' ? ' on' : ''), onclick: () => { S.mode = 'chars'; S.charId = null; S.sel = 0; rebuild(); } }, '按角色浏览'),
        h('button', { class: 'chip' + (S.mode === 'all' ? ' on' : ''), onclick: () => { S.mode = 'all'; S.sel = 0; rebuild(); } }, '全部文件'),
      );
      chips.append(row0);
      if (S.mode === 'chars') {
        const list = charsWithContent();
        const row = h('div', { class: 'chiprow' });
        list.forEach((c) => row.append(h('button', {
          class: 'chip' + (c.id === (currentChar() || {}).id ? ' on' : ''),
          onclick: () => { S.charId = c.id; S.sel = 0; rebuild(); },
        }, c.name + ' · ' + c.images.length)));
        chips.append(h('div', { class: 'chiphdr', text: '角色（← → 切换）' }), row);
      } else {
        const row = h('div', { class: 'chiprow' });
        visibleFilters().forEach((f) => row.append(h('button', {
          class: 'chip' + (S.filter === f ? ' on' : ''),
          onclick: () => { S.filter = f; S.sel = 0; rebuild(); },
        }, (f === 'all' ? '全部 ' + MODEL.records.length : KIND_LABEL[f] + ' ' + MODEL.stats.byKind[f]))));
        chips.append(h('div', { class: 'chiphdr', text: '类型（← → 切换）' }), row);
      }
    };

    const fillList = () => {
      listBox.innerHTML = '';
      if (!S.list.length) {
        listBox.append(h('div', { class: 'note', text: '这里没有文件。' }));
        return;
      }
      S.list.forEach((rec, i) => {
        const row = h('div', { class: 'item', 'data-i': i, onclick: () => { S.sel = i; paintList(); paintPane(); } },
          h('div', { class: 'mini' }, h('span', { class: 'tag ' + rec.kind, text: KIND_LABEL[rec.kind] || '' })),
          h('div', { class: 'iname', text: rec.name, title: rec.path }),
          h('div', { class: 'isize', text: fmtSize(rec.size) }));
        if (rec.kind === 'image') {
          const mini = $('.mini', row);
          const im = h('img', { loading: 'lazy', alt: rec.name });
          previewOf(rec).then((p) => { if (p && p.url) { im.src = p.url; mini.innerHTML = ''; mini.append(im); } }).catch(() => {});
        }
        listBox.append(row);
      });
    };

    const paintList = () => {
      Array.from(listBox.children).forEach((el, i) => {
        if (!el.classList) return;
        el.classList.toggle('on', i === S.sel);
        if (i === S.sel && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
      });
    };

    const paintPane = () => {
      pane.innerHTML = '';
      const rec = S.list[S.sel];
      if (!rec) {
        pane.append(h('div', { class: 'note', text: '没有可预览的文件。' }));
        return;
      }
      const bar = h('div', { class: 'toolbar' },
        h('div', { class: 'tinfo' },
          h('b', { text: rec.name }),
          h('span', { class: 'dim', text: '  ' + rec.path + (rec.from ? '  ← ' + rec.from : '') + '  ' + fmtSize(rec.size) })),
        h('button', { class: 'btn', text: '下载', onclick: () => download(rec) }));
      const body = h('div', { class: 'stage' }, h('div', { class: 'ph', text: '读取中…' }));
      const nav = h('div', { class: 'hint', text: '↑ ↓ 切换文件　← → 切换角色　D 下载' });
      pane.append(bar, body, nav);

      const idx = h('span', {
        class: 'idx',
        text: (S.mode === 'chars' && currentChar() ? '［' + currentChar().name + '］ ' : '') + (S.sel + 1) + ' / ' + S.list.length,
      });
      bar.insertBefore(idx, bar.firstChild);

      previewOf(rec).then((p) => {
        body.innerHTML = '';
        if (!p) { body.append(h('div', { class: 'nope' }, h('b', { text: '打不开' }))); return; }
        if (p.type === 'image') body.append(h('img', { src: p.url, alt: rec.name }));
        else if (p.type === 'video') {
          const v = h('video', { src: p.url, controls: 'controls' });
          body.append(v);
          if (videoShown) v.play && v.play().catch(() => {});
        } else if (p.type === 'audio') body.append(h('audio', { src: p.url, controls: 'controls' }));
        else if (p.type === 'text') body.append(h('pre', { text: p.text + (p.truncated ? '\n\n…（已截断）' : '') }));
        else body.append(h('div', { class: 'nope' },
          h('b', { text: p.reason || '不支持该文件' }), p.head ? h('code', { text: p.head }) : null));
      }).catch((err) => {
        body.innerHTML = '';
        body.append(h('div', { class: 'nope' }, h('b', { text: '打不开：' + (err.message || err) })));
      });
    };

    search.addEventListener('input', (e) => {
      QUERY = e.target.value.trim().toLowerCase();
      S.sel = 0;
      S.list = buildList();
      fillList(); paintList(); paintPane();
    });

    rebuild();
    return wrap;
  }

  /* ------------------------------------------------ 键盘 */
  function move(dir) {
    if (!S.list.length) return;
    S.sel = Math.min(S.list.length - 1, Math.max(0, S.sel + dir));
    if (!VIEW) return;
    VIEW.listBox.children[S.sel] && VIEW.listBox.children[S.sel].scrollIntoView
      && VIEW.listBox.children[S.sel].scrollIntoView({ block: 'nearest' });
    Array.from(VIEW.listBox.children).forEach((el, i) => el.classList && el.classList.toggle('on', i === S.sel));
    const rec = S.list[S.sel];
    const pane = VIEW.pane;
    pane.innerHTML = '';
    const bar = h('div', { class: 'toolbar' },
      h('span', {
        class: 'idx',
        text: (S.mode === 'chars' && currentChar() ? '［' + currentChar().name + '］ ' : '') + (S.sel + 1) + ' / ' + S.list.length,
      }),
      h('div', { class: 'tinfo' },
        h('b', { text: rec.name }),
        h('span', { class: 'dim', text: '  ' + rec.path + (rec.from ? '  ← ' + rec.from : '') + '  ' + fmtSize(rec.size) })),
      h('button', { class: 'btn', text: '下载', onclick: () => download(rec) }));
    const body = h('div', { class: 'stage' }, h('div', { class: 'ph', text: '读取中…' }));
    const hint = h('div', { class: 'hint', text: '↑ ↓ 切换文件　← → 切换角色　D 下载' });
    pane.append(bar, body, hint);
    previewOf(rec).then((p) => {
      body.innerHTML = '';
      if (!p) return;
      if (p.type === 'image') body.append(h('img', { src: p.url, alt: rec.name }));
      else if (p.type === 'video') body.append(h('video', { src: p.url, controls: 'controls' }));
      else if (p.type === 'audio') body.append(h('audio', { src: p.url, controls: 'controls' }));
      else if (p.type === 'text') body.append(h('pre', { text: p.text + (p.truncated ? '\n\n…（已截断）' : '') }));
      else body.append(h('div', { class: 'nope' }, h('b', { text: p.reason || '不支持该文件' }), p.head ? h('code', { text: p.head }) : null));
    }).catch(() => {});
  }

  function cycleChar(dir) {
    if (!VIEW) return;
    if (S.mode === 'chars') {
      const list = charsWithContent();
      if (list.length < 2) return;
      const i = Math.max(0, list.findIndex((c) => c.id === currentChar().id));
      S.charId = list[(i + dir + list.length) % list.length].id;
      S.sel = 0;
      rerenderBrowse();
    } else {
      const fs = visibleFilters();
      if (fs.length < 2) return;
      const i = Math.max(0, fs.indexOf(S.filter));
      S.filter = fs[(i + dir + fs.length) % fs.length];
      S.sel = 0;
      rerenderBrowse();
    }
  }

  function rerenderBrowse() {
    if (TAB !== 'browse') return;
    const view = $('#view');
    view.innerHTML = '';
    view.append(renderBrowse());
  }

  function onKey(e) {
    if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) {
      if (e.key === 'Escape') e.target.blur();
      return;
    }
    if (TAB !== 'browse') return;
    const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'];
    if (keys.indexOf(e.key) >= 0) e.preventDefault();
    if (e.key === 'ArrowDown') move(1);
    else if (e.key === 'ArrowUp') move(-1);
    else if (e.key === 'PageDown') move(8);
    else if (e.key === 'PageUp') move(-8);
    else if (e.key === 'Home') { S.sel = 0; move(0); }
    else if (e.key === 'End') { S.sel = S.list.length - 1; move(0); }
    else if (e.key === 'ArrowRight') cycleChar(1);
    else if (e.key === 'ArrowLeft') cycleChar(-1);
    else if (e.key === 'd' || e.key === 'D') download(S.list[S.sel]);
  }

  /* ------------------------------------------------ 剧情页 */
  function renderStory() {
    const wrap = h('div', { class: 'view' });
    if (!MODEL.lines.length) {
      wrap.append(h('div', { class: 'note', text: '没有解析到台词。' }));
      return wrap;
    }
    let who = null;
    let shown = 400;
    const chips = h('div', { class: 'chips' });
    const list = h('div', { class: 'story' });
    const search = h('input', { class: 'search', placeholder: '搜索台词或角色…' });
    search.value = QUERY;

    const paint = () => {
      chips.innerHTML = '';
      chips.append(h('button', { class: 'chip' + (who === null ? ' on' : ''), onclick: () => { who = null; shown = 400; paint(); } }, '全部'));
      MODEL.chars.filter((c) => c.lines.length).slice(0, 40).forEach((c) => chips.append(h('button', {
        class: 'chip' + (who === c.id ? ' on' : ''), onclick: () => { who = c.id; shown = 400; paint(); },
      }, c.name)));
      list.innerHTML = '';
      let last = null;
      let n = 0;
      for (const ln of MODEL.lines) {
        if (who && ln.charId !== who) continue;
        if (QUERY && ln.text.toLowerCase().indexOf(QUERY) < 0 && (ln.name || '').toLowerCase().indexOf(QUERY) < 0) continue;
        if (n >= shown) break;
        if (ln.label && ln.label !== last) { list.append(h('h3', { class: 'label', text: ln.label })); last = ln.label; }
        list.append(h('div', { class: 'line' },
          h('span', { class: 'who' + (ln.charId ? '' : ' narr'), text: ln.name || '旁白' }),
          h('span', { text: ln.text })));
        n += 1;
      }
      if (n >= shown) list.append(h('button', { class: 'more', onclick: () => { shown += 400; paint(); } }, '加载更多'));
      if (!n) list.append(h('div', { class: 'note', text: '没有匹配的台词。' }));
    };
    search.addEventListener('input', (e) => { QUERY = e.target.value.trim().toLowerCase(); shown = 400; paint(); });
    wrap.append(search, chips, list);
    paint();
    return wrap;
  }

  /* ------------------------------------------------ 渲染 */
  function render() {
    $('#drop').hidden = true;
    $('#loading').hidden = true;
    $('#tabs').hidden = false;
    $('#view').hidden = false;
    const s = MODEL.stats;
    const k = s.byKind || {};
    $('#stat').textContent = MODEL.rootName + ' · 文件 ' + s.total + ' · 图片 ' + (k.image || 0)
      + ' · 视频 ' + (k.video || 0) + ' · 音频 ' + (k.audio || 0) + ' · 角色 ' + s.chars + ' · 台词 ' + s.lines;
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === TAB));
    const view = $('#view');
    view.innerHTML = '';
    view.append(TAB === 'browse' ? renderBrowse() : renderStory());
  }

  /* ------------------------------------------------ 载入 */
  function fail(msg) {
    $('#loading').hidden = true;
    const err = $('#err');
    err.hidden = false;
    err.textContent = msg;
  }

  async function loadFiles(files) {
    if (!files || !files.length) {
      fail('没有拿到文件。拖入含 game 目录的那一层，或点「选择文件夹」。');
      return;
    }
    $('#drop').hidden = true;
    $('#err').hidden = true;
    $('#loading').hidden = false;
    const bar = $('#progbar i');
    const stage = $('#stage');
    const report = (msg, frac) => {
      stage.textContent = msg;
      bar.style.width = Math.round((frac || 0) * 100) + '%';
    };
    try {
      MODEL = await window.Inventory.build(files, report);
      if (!MODEL.records.length) {
        fail('没有找到 game 目录里的文件。请选游戏根目录（含 game 子目录的那一层）。');
        return;
      }
      TAB = 'browse';
      QUERY = '';
      S.mode = charsWithContent().length ? 'chars' : 'all';
      S.charId = null;
      S.filter = 'all';
      S.sel = 0;
      $('#reset').hidden = false;
      render();
    } catch (err) {
      console.error(err);
      fail('解析失败：' + (err && err.message ? err.message : err));
    }
  }

  function wire() {
    const drop = $('#drop');
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => {
      e.preventDefault(); e.stopPropagation(); drop.classList.add('over');
    }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => {
      e.preventDefault(); e.stopPropagation(); drop.classList.remove('over');
    }));
    drop.addEventListener('drop', (e) => {
      let snap;
      try { snap = snapshot(e.dataTransfer); } catch (err) { fail('拖拽读取失败，请改用「选择文件夹」'); return; }
      collect(snap).then(loadFiles).catch((err) => fail('拖拽读取失败：' + (err.message || err) + '。请改用「选择文件夹」。'));
    });

    const pick = document.createElement('input');
    pick.type = 'file';
    pick.webkitdirectory = true;
    pick.multiple = true;
    pick.style.display = 'none';
    document.body.append(pick);
    pick.addEventListener('change', () => {
      const out = [];
      for (const f of pick.files) out.push({ path: f.webkitRelativePath || f.name, file: f });
      loadFiles(out);
    });
    $('#pick').addEventListener('click', () => pick.click());
    $('#pick-file').addEventListener('click', () => {
      const one = document.createElement('input');
      one.type = 'file';
      one.multiple = true;
      one.addEventListener('change', () => {
        const out = [];
        for (const f of one.files) out.push({ path: f.name, file: f });
        loadFiles(out);
      });
      one.click();
    });

    document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => {
      TAB = b.dataset.t;
      QUERY = '';
      render();
    }));
    $('#reset').addEventListener('click', () => location.reload());
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => e.preventDefault());
    document.addEventListener('keydown', onKey);
  }

  document.addEventListener('DOMContentLoaded', wire);
  window.RenApp = { load: loadFiles, state: S, download: (r) => download(r) };
})();

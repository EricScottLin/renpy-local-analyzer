/* app.js —— 多标签页 + 左侧列表 / 右侧预览 + 键盘翻页 */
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

  const SESSIONS = [];
  let ACTIVE = -1;
  let BUSY = false;
  const urlCache = new Map();
  let VIEW = null;

  const KIND_LABEL = { image: '图片', video: '视频', audio: '音频', text: '文本', script: '脚本', archive: '归档', other: '其他' };
  const FILTERS = ['all', 'image', 'video', 'audio', 'text', 'script', 'archive', 'other'];

  const cur = () => SESSIONS[ACTIVE] || null;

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

  /* ------------------------------------------------ 会话 */
  function showBusy(msg) {
    $('#drop').hidden = true;
    $('#view').hidden = true;
    $('#games').hidden = true;
    $('#tabs').hidden = true;
    $('#err').hidden = true;
    $('#loading').hidden = false;
    $('#stage').textContent = msg || '准备中…';
    $('#progbar i').style.width = '0%';
  }

  function report(msg, frac) {
    $('#stage').textContent = msg;
    $('#progbar i').style.width = Math.round((frac || 0) * 100) + '%';
  }

  function fail(msg) {
    $('#loading').hidden = true;
    $('#view').hidden = false;
    const err = $('#err');
    err.hidden = false;
    err.textContent = msg;
    if (SESSIONS.length) render();
  }

  async function addSession(files) {
    if (BUSY) return;
    if (!files || !files.length) {
      fail('没有拿到文件。拖入含 game 目录的那一层，或点「选择文件夹」。');
      return;
    }
    BUSY = true;
    showBusy('准备中…');
    try {
      const model = await window.Inventory.build(files, report);
      if (!model.records.length) {
        fail('没有找到 game 目录里的文件。请选游戏根目录（含 game 子目录的那一层）。');
        return;
      }
      const hasChars = model.chars.some((c) => c.images.length || c.lines.length);
      let name = model.rootName;
      if (!name || name === 'game' || name === '游戏') name = '游戏 ' + (SESSIONS.length + 1);
      const dup = SESSIONS.filter((x) => x.name === name).length;
      if (dup) name = name + ' (' + (dup + 1) + ')';
      SESSIONS.push({
        id: 'g' + (SESSIONS.length + 1) + '-' + Date.now().toString(36),
        name,
        model,
        tab: 'browse',
        mode: hasChars ? 'chars' : 'all',
        charId: null,
        filter: 'all',
        sel: 0,
        query: '',
        listScroll: 0,
        marked: new Set(),
      });
      ACTIVE = SESSIONS.length - 1;
      $('#loading').hidden = true;
      render();
    } catch (err) {
      console.error(err);
      fail('解析失败：' + (err && err.message ? err.message : err));
    } finally {
      BUSY = false;
    }
  }

  function closeSession(idx) {
    const s = SESSIONS[idx];
    if (s) {
      Array.from(urlCache.keys()).forEach((k) => {
        if (k.indexOf(s.id + ':') === 0) {
          try { URL.revokeObjectURL(urlCache.get(k)); } catch (e) { /* ignore */ }
          urlCache.delete(k);
        }
      });
    }
    SESSIONS.splice(idx, 1);
    if (!SESSIONS.length) {
      ACTIVE = -1;
      $('#games').hidden = true;
      $('#tabs').hidden = true;
      $('#view').hidden = true;
      $('#drop').hidden = false;
      $('#stat').textContent = '把游戏文件夹拖进来';
      return;
    }
    if (ACTIVE >= SESSIONS.length) ACTIVE = SESSIONS.length - 1;
    else if (ACTIVE > idx) ACTIVE -= 1;
    render();
  }

  function activate(idx) {
    const s = cur();
    if (s && VIEW && VIEW.listBox) s.listScroll = VIEW.listBox.scrollTop;
    ACTIVE = idx;
    render();
  }

  /* ------------------------------------------------ 标签条 */
  function renderGameTabs() {
    const bar = $('#games');
    bar.hidden = false;
    bar.innerHTML = '';
    SESSIONS.forEach((s, i) => {
      const tab = h('div', {
        class: 'gtab' + (i === ACTIVE ? ' on' : ''),
        onclick: () => activate(i),
        title: s.name,
      },
      h('span', { class: 'gname', text: s.name }),
      h('span', { class: 'gcount', text: s.model.records.length + '' }),
      h('span', {
        class: 'x', text: '✕',
        onclick: (e) => { e.stopPropagation(); closeSession(i); },
      }));
      bar.append(tab);
    });
    bar.append(h('button', { id: 'addgame', text: '＋ 加游戏', onclick: () => pickDir() }));
  }

  /* ------------------------------------------------ 预览 */
  function cacheKey(s, rec) { return s.id + ':' + rec.i; }

  async function previewOf(s, rec) {
    if (!rec) return null;
    const key = cacheKey(s, rec);
    if (urlCache.has(key)) return { type: rec.kind, url: urlCache.get(key) };
    const p = await window.Inventory.preview(s.model, rec);
    if (p.url) urlCache.set(key, p.url);
    return p;
  }

  function fmtSize(n) {
    if (n == null) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }

  async function download(rec) {
    const s = cur();
    if (!s || !rec) return;
    let url;
    const p = await previewOf(s, rec);
    if (p && p.url) {
      url = p.url;
    } else {
      const bytes = await window.Inventory.bytesOf(s.model, rec);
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

  /* ------------------------------------------------ 数据视图 */
  const charsWithContent = (s) => s.model.chars.filter((c) => c.images.length || c.lines.length);

  function currentChar(s) {
    const list = charsWithContent(s);
    return list.find((c) => c.id === s.charId) || list[0] || null;
  }

  function buildList(s) {
    if (s.mode === 'chars') {
      const c = currentChar(s);
      if (!c) return [];
      const ids = c.images.concat(c.cg.filter((i) => c.images.indexOf(i) < 0));
      return ids.map((i) => s.model.records[i]);
    }
    return s.model.records.filter((r) => (s.filter === 'all' || r.kind === s.filter)
      && (!s.query || r.name.toLowerCase().indexOf(s.query) >= 0));
  }

  function visibleFilters(s) {
    const c = s.model.stats.byKind;
    return FILTERS.filter((f) => f === 'all' || c[f]);
  }

  /* ------------------------------------------------ 浏览页 */
  function renderBrowse() {
    const s = cur();
    const wrap = h('div', { class: 'browse' });
    const side = h('aside', { class: 'side' });
    const chips = h('div', { class: 'chips' });
    const search = h('input', { class: 'search', placeholder: '搜索文件…' });
    search.value = s.query;
    const listBox = h('div', { class: 'list' });
    const pane = h('section', { class: 'pane' });
    side.append(chips, search, listBox);
    wrap.append(side, pane);
    VIEW = { listBox, pane };

    const rebuild = () => {
      buildChips();
      s.list = buildList(s);
      if (s.sel >= s.list.length) s.sel = Math.max(0, s.list.length - 1);
      fillList();
      paintPane();
    };

    const buildChips = () => {
      chips.innerHTML = '';
      const row0 = h('div', { class: 'chiprow' });
      row0.append(
        h('button', { class: 'chip' + (s.mode === 'chars' ? ' on' : ''), onclick: () => { s.mode = 'chars'; s.sel = 0; rebuild(); } }, '按角色浏览'),
        h('button', { class: 'chip' + (s.mode === 'all' ? ' on' : ''), onclick: () => { s.mode = 'all'; s.sel = 0; rebuild(); } }, '全部文件'),
      );
      chips.append(row0);
      if (s.mode === 'chars') {
        const row = h('div', { class: 'chiprow' });
        charsWithContent(s).forEach((c) => row.append(h('button', {
          class: 'chip' + (c.id === (currentChar(s) || {}).id ? ' on' : ''),
          onclick: () => { s.charId = c.id; s.sel = 0; rebuild(); },
        }, c.name + ' · ' + c.images.length)));
        chips.append(h('div', { class: 'chiphdr', text: '角色（← → 切换）' }), row);
      } else {
        const row = h('div', { class: 'chiprow' });
        visibleFilters(s).forEach((f) => row.append(h('button', {
          class: 'chip' + (s.filter === f ? ' on' : ''),
          onclick: () => { s.filter = f; s.sel = 0; rebuild(); },
        }, (f === 'all' ? '全部 ' + s.model.records.length : KIND_LABEL[f] + ' ' + s.model.stats.byKind[f]))));
        chips.append(h('div', { class: 'chiphdr', text: '类型（← → 切换）' }), row);
      }
    };

    const fillList = () => {
      listBox.innerHTML = '';
      if (!s.list.length) {
        listBox.append(h('div', { class: 'note', text: '这里没有文件。' }));
        return;
      }
      s.list.forEach((rec, i) => {
        const row = h('div', {
          class: 'item' + (i === s.sel ? ' on' : ''), 'data-i': i,
          onclick: () => { s.sel = i; selectRow(i); paintPane(); },
        },
        h('div', { class: 'mini' }, h('span', { class: 'tag ' + rec.kind, text: KIND_LABEL[rec.kind] || '' })),
        h('div', { class: 'iname', text: rec.name, title: rec.path }),
        h('button', {
          class: 'flag' + (s.marked.has(rec.i) ? ' on' : ''), text: '⚑', title: '标记为有问题，导出时会带上',
          onclick: (e) => {
            e.stopPropagation();
            if (s.marked.has(rec.i)) s.marked.delete(rec.i); else s.marked.add(rec.i);
            e.currentTarget.classList.toggle('on');
          },
        }),
        h('div', { class: 'isize', text: fmtSize(rec.size) }));
        if (rec.kind === 'image') {
          const mini = $('.mini', row);
          previewOf(s, rec).then((p) => { if (p && p.url) { mini.innerHTML = ''; mini.append(h('img', { loading: 'lazy', src: p.url, alt: rec.name })); } }).catch(() => {});
        }
        listBox.append(row);
      });
      listBox.scrollTop = s.listScroll || 0;
    };

    const selectRow = (i) => {
      Array.from(listBox.children).forEach((el, j) => el.classList && el.classList.toggle('on', j === i));
      const el = listBox.children[i];
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    };

    const paintPane = () => {
      pane.innerHTML = '';
      const rec = s.list[s.sel];
      if (!rec) {
        pane.append(h('div', { class: 'note', text: '没有可预览的文件。' }));
        return;
      }
      const c = s.mode === 'chars' ? currentChar(s) : null;
      const bar = h('div', { class: 'toolbar' },
        h('span', { class: 'idx', text: (c ? '［' + c.name + '］ ' : '') + (s.sel + 1) + ' / ' + s.list.length }),
        h('div', { class: 'tinfo' },
          h('b', { text: rec.name }),
          h('span', { class: 'dim', text: '  ' + rec.path + (rec.from ? '  ← ' + rec.from : '') + '  ' + fmtSize(rec.size) })),
        h('button', { class: 'btn', text: '下载', onclick: () => download(rec) }));
      const body = h('div', { class: 'stage' }, h('div', { class: 'ph', text: '读取中…' }));
      const hint = h('div', {
        class: 'hint',
        text: s.mode === 'chars'
          ? '↑ ↓ 切换文件　← → 切换角色　PageUp/Down 翻页　D 下载'
          : '↑ ↓ 切换文件　← → 切换类型　PageUp/Down 翻页　D 下载',
      });
      pane.append(bar, body, hint);
      previewOf(s, rec).then((p) => {
        body.innerHTML = '';
        if (!p) return;
        if (p.type === 'image') body.append(h('img', { src: p.url, alt: rec.name }));
        else if (p.type === 'video') body.append(h('video', { src: p.url, controls: 'controls' }));
        else if (p.type === 'audio') body.append(h('audio', { src: p.url, controls: 'controls' }));
        else if (p.type === 'text') body.append(h('pre', { text: p.text + (p.truncated ? '\n\n…（已截断）' : '') }));
        else body.append(h('div', { class: 'nope' },
          h('b', { text: p.reason || '不支持该文件' }), p.head ? h('code', { text: p.head }) : null));
      }).catch((err) => {
        body.innerHTML = '';
        body.append(h('div', { class: 'nope' }, h('b', { text: '打不开：' + (err.message || err) })));
      });
    };

    search.addEventListener('input', (e) => {
      s.query = e.target.value.trim().toLowerCase();
      s.sel = 0;
      s.list = buildList(s);
      fillList();
      paintPane();
    });

    rebuild();
    return wrap;
  }

  /* ------------------------------------------------ 剧情页 */
  function renderStory() {
    const s = cur();
    const wrap = h('div', { class: 'view' });
    if (!s.model.lines.length) {
      wrap.append(h('div', { class: 'note', text: '没有解析到台词。' }));
      return wrap;
    }
    let who = null;
    let shown = 400;
    const chips = h('div', { class: 'chips' });
    const list = h('div', { class: 'story' });
    const search = h('input', { class: 'search', placeholder: '搜索台词或角色…' });
    search.value = s.query;

    const paint = () => {
      chips.innerHTML = '';
      chips.append(h('button', { class: 'chip' + (who === null ? ' on' : ''), onclick: () => { who = null; shown = 400; paint(); } }, '全部'));
      s.model.chars.filter((c) => c.lines.length).slice(0, 40).forEach((c) => chips.append(h('button', {
        class: 'chip' + (who === c.id ? ' on' : ''),
        onclick: () => { who = c.id; shown = 400; paint(); },
      }, c.name)));
      list.innerHTML = '';
      let last = null;
      let n = 0;
      for (const ln of s.model.lines) {
        if (who && ln.charId !== who) continue;
        if (s.query && ln.text.toLowerCase().indexOf(s.query) < 0 && (ln.name || '').toLowerCase().indexOf(s.query) < 0) continue;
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
    search.addEventListener('input', (e) => { s.query = e.target.value.trim().toLowerCase(); shown = 400; paint(); });
    wrap.append(search, chips, list);
    paint();
    return wrap;
  }

  /* ------------------------------------------------ 渲染 */
  function render() {
    const s = cur();
    if (!s) return;
    $('#drop').hidden = true;
    $('#loading').hidden = true;
    $('#err').hidden = true;
    $('#games').hidden = false;
    $('#tabs').hidden = false;
    $('#view').hidden = false;
    const st = s.model.stats;
    const k = st.byKind || {};
    $('#stat').textContent = s.name + ' · 文件 ' + st.total + ' · 图片 ' + (k.image || 0)
      + ' · 视频 ' + (k.video || 0) + ' · 音频 ' + (k.audio || 0) + ' · 角色 ' + st.chars + ' · 台词 ' + st.lines;
    renderGameTabs();
    const showBar = !!s;
    ['#copy', '#export'].forEach((sel) => { if ($(sel)) $(sel).hidden = !showBar; });
    if ($('#devbtn')) $('#devbtn').hidden = !(showBar && BUILD().mode === 'dev');
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === s.tab));
    const view = $('#view');
    view.innerHTML = '';
    view.append(s.tab === 'browse' ? renderBrowse() : renderStory());
  }

  /* ------------------------------------------------ 导出与开发信息 */
  const BUILD = () => window.__BUILD__ || { version: 'dev', mode: 'dev', time: null };

  function buildExport(s) {
    const m = s.model;
    return {
      tool: 'game-asset-browser',
      version: BUILD().version,
      mode: BUILD().mode,
      buildTime: BUILD().time,
      generatedAt: new Date().toISOString(),
      userAgent: (typeof navigator !== 'undefined' ? navigator.userAgent : ''),
      game: { name: s.name, rootName: m.rootName, hasGame: m.hasGame },
      unity: m.unity,
      stats: m.stats,
      archives: m.archives,
      scriptErrors: m.scriptErrors,
      unknownExtensions: m.stats.ignored.dirs,
      markedPaths: Array.from(s.marked).map((i) => (m.records[i] || {}).path).filter(Boolean),
      files: m.records.map((r) => ({
        path: r.path, size: r.size, kind: r.kind, from: r.from || null, marked: s.marked.has(r.i),
      })),
    };
  }

  function downloadText(name, text, mime) {
    const url = URL.createObjectURL(new Blob([text], { type: mime || 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function listText(s) {
    const head = ['# ' + s.name + ' 文件清单',
      '# 版本 ' + BUILD().version + ' (' + BUILD().mode + ')  ' + (BUILD().time || ''),
      '# 格式：类型\t大小\t路径\t来源\t标记', ''];
    const body = s.model.records.map((r) => [r.kind, String(r.size), r.path,
      r.from ? '<- ' + r.from : '', s.marked.has(r.i) ? '[有问题]' : ''].join('\t'));
    return head.concat(body).join('\n');
  }

  function fallbackCopy(txt) {
    const ta = document.createElement('textarea');
    ta.value = txt;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    ta.remove();
  }

  function copyText(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(txt).catch(() => fallbackCopy(txt));
    }
    return Promise.resolve(fallbackCopy(txt));
  }

  function closeModal() {
    const m = $('#modal');
    if (!m) return;
    m.hidden = true;
    m.innerHTML = '';
  }

  function showModal(title, bodyEl, buttons) {
    const box = $('#modal');
    box.hidden = false;
    box.innerHTML = '';
    const bts = h('div', { class: 'mbtns' });
    (buttons || []).forEach((b) => bts.append(h('button', { class: 'btn', text: b.label, onclick: b.action })));
    bts.append(h('button', { class: 'btn', text: '关闭', onclick: closeModal }));
    box.append(h('div', { class: 'mbox' },
      h('div', { class: 'mhead' }, h('b', { text: title }), h('button', { class: 'hbtn', text: '✕', onclick: closeModal })),
      h('div', { class: 'mbody' }, bodyEl), bts));
    box.onclick = (e) => { if (e.target === box) closeModal(); };
  }

  function openDev() {
    const s = cur();
    if (!s) return;
    const m = s.model;
    const info = {
      build: BUILD(),
      game: s.name,
      文件总数: m.stats.total,
      类型统计: m.stats.byKind,
      Unity: m.unity,
      归档: m.archives,
      脚本错误: m.scriptErrors,
      无法识别的扩展名: m.stats.ignored.dirs,
      标记数: s.marked.size,
    };
    const body = h('div', null,
      h('h3', { text: '概览' }),
      h('pre', { text: JSON.stringify(info, null, 2) }),
      h('h3', { text: '操作' }),
      h('div', { class: 'hint', text: '「复制列表」把文件清单复制到剪贴板（类型 / 大小 / 路径 / 来源 / 标记）；'
        + '「导出清单」下载 JSON，包含完整文件列表、无法识别的扩展名、Unity 识别结果和标记文件。' }));
    showModal('开发信息', body, [
      { label: '复制列表', action: () => copyText(listText(s)) },
      { label: '导出清单 JSON', action: () => downloadText(listName(s, 'json'), JSON.stringify(buildExport(s), null, 2), 'application/json') },
    ]);
  }

  function listName(s, ext) {
    const safe = s.name.replace(/[\\/:*?"<>|]/g, '_');
    const d = new Date();
    const stamp = d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2)
      + '-' + ('0' + d.getHours()).slice(-2) + ('0' + d.getMinutes()).slice(-2);
    return safe + '-清单-' + stamp + '.' + ext;
  }

  /* ------------------------------------------------ 键盘 */
  function move(dir) {
    const s = cur();
    if (!s || !s.list || !s.list.length || !VIEW) return;
    s.sel = Math.min(s.list.length - 1, Math.max(0, s.sel + dir));
    Array.from(VIEW.listBox.children).forEach((el, i) => el.classList && el.classList.toggle('on', i === s.sel));
    const el = VIEW.listBox.children[s.sel];
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    const fakeClick = el && el.click;
    if (fakeClick) el.click();
  }

  function cycleChar(dir) {
    const s = cur();
    if (!s) return;
    if (s.mode === 'chars') {
      const list = charsWithContent(s);
      if (list.length < 2) return;
      const now = currentChar(s);
      const i = Math.max(0, list.findIndex((c) => now && c.id === now.id));
      s.charId = list[(i + dir + list.length) % list.length].id;
      s.sel = 0;
      render();
    } else {
      const fs = visibleFilters(s);
      if (fs.length < 2) return;
      const i = Math.max(0, fs.indexOf(s.filter));
      s.filter = fs[(i + dir + fs.length) % fs.length];
      s.sel = 0;
      render();
    }
  }

  function onKey(e) {
    if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) {
      if (e.key === 'Escape') e.target.blur();
      return;
    }
    const s = cur();
    if (!s || s.tab !== 'browse') return;
    const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'];
    if (keys.indexOf(e.key) >= 0) e.preventDefault();
    if (e.key === 'ArrowDown') move(1);
    else if (e.key === 'ArrowUp') move(-1);
    else if (e.key === 'PageDown') move(8);
    else if (e.key === 'PageUp') move(-8);
    else if (e.key === 'Home') { s.sel = 0; move(0); }
    else if (e.key === 'End') { s.sel = s.list.length - 1; move(0); }
    else if (e.key === 'ArrowRight') cycleChar(1);
    else if (e.key === 'ArrowLeft') cycleChar(-1);
    else if (e.key === 'd' || e.key === 'D') download(s.list[s.sel]);
  }

  /* ------------------------------------------------ 载入入口 */
  let pickEl = null;
  function pickDir() {
    if (!pickEl) {
      pickEl = document.createElement('input');
      pickEl.type = 'file';
      pickEl.webkitdirectory = true;
      pickEl.multiple = true;
      pickEl.style.display = 'none';
      document.body.append(pickEl);
      pickEl.addEventListener('change', () => {
        const out = [];
        for (const f of pickEl.files) out.push({ path: f.webkitRelativePath || f.name, file: f });
        addSession(out);
        pickEl.value = '';
      });
    }
    pickEl.click();
  }

  function pickFiles() {
    const one = document.createElement('input');
    one.type = 'file';
    one.multiple = true;
    one.addEventListener('change', () => {
      const out = [];
      for (const f of one.files) out.push({ path: f.name, file: f });
      addSession(out);
    });
    one.click();
  }

  function wire() {
    document.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (SESSIONS.length) $('#drophint').hidden = false;
      else $('#drop').classList.add('over');
    });
    document.addEventListener('dragleave', (e) => {
      if (e.relatedTarget == null) {
        $('#drophint').hidden = true;
        $('#drop').classList.remove('over');
      }
    });
    document.addEventListener('drop', (e) => {
      e.preventDefault();
      $('#drophint').hidden = true;
      $('#drop').classList.remove('over');
      let snap;
      try { snap = snapshot(e.dataTransfer); } catch (err) { fail('拖拽读取失败，请改用「选择文件夹」'); return; }
      collect(snap).then(addSession).catch((err) => fail('拖拽读取失败：' + (err.message || err) + '。请改用「选择文件夹」。'));
    });

    $('#pick').addEventListener('click', pickDir);
    $('#pick-file').addEventListener('click', pickFiles);
    if ($('#copy')) $('#copy').addEventListener('click', () => { const s = cur(); if (s) copyText(listText(s)); });
    if ($('#export')) $('#export').addEventListener('click', () => {
      const s = cur();
      if (s) downloadText(listName(s, 'json'), JSON.stringify(buildExport(s), null, 2), 'application/json');
    });
    if ($('#devbtn')) $('#devbtn').addEventListener('click', openDev);
    document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => {
      const s = cur();
      if (!s) return;
      s.tab = b.dataset.t;
      render();
    }));
    document.addEventListener('keydown', onKey);
  }

  document.addEventListener('DOMContentLoaded', wire);
  window.RenApp = { load: addSession, sessions: SESSIONS };
})();

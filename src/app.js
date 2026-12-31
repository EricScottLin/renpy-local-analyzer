/* app.js —— 界面与交互 */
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
  let TAB = 'files';
  let FILTER = 'all';
  let QUERY = '';
  let CHAR = null;
  const shown = { files: 300, story: 400 };
  const urlCache = new Map();

  /* ------------------------------------------------ 文件收集 */
  async function walkHandle(handle, prefix, out) {
    if (handle.kind === 'file') {
      const f = await handle.getFile();
      out.push({ path: prefix + handle.name, file: f });
      return;
    }
    for await (const [name, child] of handle.entries()) {
      await walkHandle(child, prefix + handle.name + '/', out);
    }
  }

  function walkEntry(entry, prefix, out) {
    return new Promise((resolve, reject) => {
      if (entry.isFile) {
        entry.file((f) => { out.push({ path: prefix + entry.name, file: f }); resolve(); }, reject);
        return;
      }
      const reader = entry.createReader();
      const step = () => {
        reader.readEntries((batch) => {
          if (!batch.length) { resolve(); return; }
          Promise.all(batch.map((e) => walkEntry(e, prefix + entry.name + '/', out))).then(step, reject);
        }, reject);
      };
      step();
    });
  }

  /* 拖拽时 DataTransferItem 只在事件同步阶段有效，先同步快照再异步处理 */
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
    for (const en of snap.entries) {
      if (en) await walkEntry(en, '', out);
    }
    if (out.length) return out;
    return snap.files.map((f) => ({ path: f.name, file: f }));
  }

  /* ------------------------------------------------ 预览 */
  async function previewOf(rec) {
    if (urlCache.has(rec.i)) return { type: rec.kind, url: urlCache.get(rec.i) };
    const p = await window.Inventory.preview(MODEL, rec);
    if (p.url) urlCache.set(rec.i, p.url);
    return p;
  }

  function fmtSize(n) {
    if (!n && n !== 0) return '';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }

  function openPreview(rec) {
    const body = h('div', { class: 'lb-body' }, h('div', { class: 'ph', text: '读取中…' }));
    const meta = h('div', { class: 'lb-meta' }, rec.name + (rec.from ? '  ·  来自 ' + rec.from : ''));
    const lb = h('div', { class: 'lb' }, h('span', { class: 'lb-x', text: '✕' }), body, meta);
    lb.addEventListener('click', (e) => {
      const t = e.target;
      if (t === lb || t.className === 'lb-x') { lb.remove(); body.innerHTML = ''; }
    });
    document.body.append(lb);
    previewOf(rec).then((p) => {
      body.innerHTML = '';
      if (p.type === 'image') body.append(h('img', { src: p.url, alt: rec.name }));
      else if (p.type === 'video') body.append(h('video', { src: p.url, controls: 'controls' }));
      else if (p.type === 'audio') body.append(h('audio', { src: p.url, controls: 'controls' }));
      else if (p.type === 'text') body.append(h('pre', { text: p.text + (p.truncated ? '\n\n…（已截断）' : '') }));
      else body.append(h('div', { class: 'nope' },
        h('b', { text: p.reason || '不支持该文件' }),
        p.head ? h('code', { text: p.head }) : null));
    }).catch((err) => {
      body.innerHTML = '';
      body.append(h('div', { class: 'nope' }, h('b', { text: '打不开：' + (err.message || err) })));
    });
  }

  /* ------------------------------------------------ 文件页 */
  const KIND_LABEL = { image: '图片', video: '视频', audio: '音频', text: '文本', script: '脚本', archive: '归档', other: '其他' };

  function filteredRecords() {
    const list = MODEL.records.filter((r) => (FILTER === 'all' || r.kind === FILTER)
      && (!QUERY || r.name.toLowerCase().indexOf(QUERY) >= 0));
    return list;
  }

  function fileRow(rec) {
    const row = h('div', { class: 'row', onclick: () => openPreview(rec) },
      h('span', { class: 'tag ' + rec.kind, text: KIND_LABEL[rec.kind] || '其他' }),
      h('span', { class: 'rname', text: rec.path + (rec.from ? '  ← ' + rec.from : '') }),
      h('span', { class: 'rsize', text: fmtSize(rec.size) }));
    return row;
  }

  function imageCard(rec) {
    const card = h('div', { class: 'card', onclick: () => openPreview(rec) },
      h('div', { class: 'ph', text: '…' }), h('div', { class: 'cap', text: rec.name }));
    previewOf(rec).then((p) => {
      if (!p.url) return;
      const img = h('img', { loading: 'lazy', src: p.url, alt: rec.name });
      const ph = $('.ph', card);
      if (ph) ph.replaceWith(img);
    }).catch(() => { $('.ph', card).textContent = '×'; });
    return card;
  }

  function viewFiles() {
    const wrap = h('div', { class: 'view' });
    const chips = h('div', { class: 'chips' });
    const list = h('div');

    const paint = () => {
      chips.innerHTML = '';
      const counts = MODEL.stats.byKind;
      const total = MODEL.records.length;
      const defs = [['all', '全部 ' + total]].concat(
        ['image', 'video', 'audio', 'text', 'script', 'archive', 'other']
          .filter((k) => counts[k]).map((k) => [k, KIND_LABEL[k] + ' ' + counts[k]]));
      defs.forEach(([k, label]) => chips.append(h('button', {
        class: 'chip' + (FILTER === k ? ' on' : ''),
        onclick: () => { FILTER = k; shown.files = 300; paint(); },
      }, label)));

      const all = filteredRecords();
      const slice = all.slice(0, shown.files);
      list.innerHTML = '';

      if (FILTER === 'image' || (FILTER === 'all' && all.some((r) => r.kind === 'image'))) {
        const imgs = slice.filter((r) => r.kind === 'image');
        if (imgs.length) {
          const grid = h('div', { class: 'grid' });
          imgs.forEach((r) => grid.append(imageCard(r)));
          list.append(h('h3', null, '图片'), grid);
        }
        const rest = slice.filter((r) => r.kind !== 'image');
        if (rest.length) {
          const box = h('div', { class: 'rows' });
          rest.forEach((r) => box.append(fileRow(r)));
          list.append(h('h3', null, '文件'), box);
        }
      } else {
        const box = h('div', { class: 'rows' });
        slice.forEach((r) => box.append(fileRow(r)));
        list.append(box);
      }

      if (all.length > shown.files) {
        list.append(h('button', { class: 'more', onclick: () => { shown.files += 300; paint(); } },
          '显示更多（还有 ' + (all.length - shown.files) + '）'));
      }
      if (!all.length) list.append(h('div', { class: 'note', text: '没有匹配的文件。' }));
    };

    const search = h('input', { class: 'search', placeholder: '按文件名筛选…' });
    search.value = QUERY;
    search.addEventListener('input', (e) => { QUERY = e.target.value.trim().toLowerCase(); shown.files = 300; paint(); });
    wrap.append(search, chips, list);
    paint();
    return wrap;
  }

  /* ------------------------------------------------ 角色页 */
  function viewChars() {
    if (CHAR) return viewCharDetail(CHAR);
    const wrap = h('div', { class: 'view' });
    if (!MODEL.chars.length) {
      wrap.append(h('div', { class: 'note', text: '没有识别出角色。可以先去「文件」页翻素材。' }));
      return wrap;
    }
    const grid = h('div', { class: 'chargrid' });
    MODEL.chars.slice().sort((a, b) => b.lines.length - a.lines.length || b.images.length - a.images.length)
      .forEach((c) => {
        const card = h('div', { class: 'charcard', onclick: () => { CHAR = c.id; render(); } },
          h('div', { class: 'face' }),
          h('div', { class: 'cname', text: c.name }),
          h('div', { class: 'cmeta', text: c.images.length + ' 张图 · ' + c.lines.length + ' 句台词' }));
        const face = $('.face', card);
        if (c.images.length) {
          previewOf(MODEL.records[c.images[0]]).then((p) => {
            if (p.url) face.append(h('img', { src: p.url, alt: c.name }));
            else face.append(h('div', { class: 'ph', text: c.name.slice(0, 1) }));
          }).catch(() => face.append(h('div', { class: 'ph', text: c.name.slice(0, 1) })));
        } else {
          face.append(h('div', { class: 'ph', text: c.name.slice(0, 1) }));
        }
        grid.append(card);
      });
    wrap.append(grid);
    return wrap;
  }

  function viewCharDetail(id) {
    const c = MODEL.charById[id];
    const wrap = h('div', { class: 'view' });
    wrap.append(h('button', { class: 'back', text: '← 返回', onclick: () => { CHAR = null; render(); } }));
    wrap.append(h('h1', { class: 'charname' }, c.name, h('span', { class: 'dim', text: '  #' + c.tag })));
    wrap.append(h('p', { class: 'dim', text: c.images.length + ' 张素材 · ' + c.lines.length + ' 句台词 · ' + c.labels.size + ' 个剧情段' }));
    if (c.images.length) {
      wrap.append(h('h2', null, '素材'));
      const grid = h('div', { class: 'grid' });
      c.images.forEach((i) => grid.append(imageCard(MODEL.records[i])));
      wrap.append(grid);
    }
    if (c.cg.length) {
      wrap.append(h('h2', null, '相关 CG'));
      const grid = h('div', { class: 'grid' });
      c.cg.forEach((i) => grid.append(imageCard(MODEL.records[i])));
      wrap.append(grid);
    }
    if (c.lines.length) {
      wrap.append(h('h2', null, '台词'));
      const box = h('div', { class: 'lines' });
      c.lines.slice(0, 300).forEach((i) => {
        const ln = MODEL.lines[i];
        box.append(h('div', { class: 'line' },
          h('span', { class: 'who', text: ln.label || '—' }), h('span', { text: ln.text })));
      });
      wrap.append(box);
    }
    return wrap;
  }

  /* ------------------------------------------------ 剧情页 */
  function viewStory() {
    const wrap = h('div', { class: 'view' });
    if (!MODEL.lines.length) {
      wrap.append(h('div', { class: 'note', text: '没有解析到台词。可以先在「文件」页看素材。' }));
      return wrap;
    }
    let who = null;
    const chips = h('div', { class: 'chips' });
    const list = h('div', { class: 'story' });

    const paint = () => {
      chips.innerHTML = '';
      chips.append(h('button', { class: 'chip' + (who === null ? ' on' : ''), onclick: () => { who = null; shown.story = 400; paint(); } }, '全部'));
      MODEL.chars.filter((c) => c.lines.length).slice(0, 40).forEach((c) => chips.append(h('button', {
        class: 'chip' + (who === c.id ? ' on' : ''), onclick: () => { who = c.id; shown.story = 400; paint(); },
      }, c.name)));
      list.innerHTML = '';
      let last = null;
      let n = 0;
      for (const ln of MODEL.lines) {
        if (who && ln.charId !== who) continue;
        if (QUERY && ln.text.toLowerCase().indexOf(QUERY) < 0 && (ln.name || '').toLowerCase().indexOf(QUERY) < 0) continue;
        if (n >= shown.story) break;
        if (ln.label && ln.label !== last) { list.append(h('h3', { class: 'label', text: ln.label })); last = ln.label; }
        list.append(h('div', { class: 'line' },
          h('span', { class: 'who' + (ln.charId ? '' : ' narr'), text: ln.name || '旁白' }),
          h('span', { text: ln.text })));
        n += 1;
      }
      if (n >= shown.story) list.append(h('button', { class: 'more', onclick: () => { shown.story += 400; paint(); } }, '加载更多'));
      if (!n) list.append(h('div', { class: 'note', text: '没有匹配的台词。' }));
    };

    const search = h('input', { class: 'search', placeholder: '搜索台词或角色…' });
    search.value = QUERY;
    search.addEventListener('input', (e) => { QUERY = e.target.value.trim().toLowerCase(); shown.story = 400; paint(); });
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
    $('#stat').textContent = MODEL.rootName + ' · ' + s.total + ' 个文件 · ' + s.chars + ' 个角色 · ' + s.lines + ' 句台词';
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === TAB));
    const view = $('#view');
    view.innerHTML = '';
    view.append({ files: viewFiles, chars: viewChars, story: viewStory }[TAB]());
    view.scrollTop = 0;
  }

  /* ------------------------------------------------ 载入 */
  function fail(msg) {
    $('#loading').hidden = true;
    $('#err').hidden = false;
    $('#err').textContent = msg;
  }

  async function loadFiles(files) {
    if (!files || !files.length) {
      fail('没有拿到文件。请拖入游戏文件夹（里面有 game 目录的那一层），或点「选择文件夹」。');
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
        fail('这个文件夹里没有找到 game 目录，或者里面没有可浏览的文件。请选游戏根目录（含 game 子目录的那一层）。');
        return;
      }
      TAB = 'files';
      FILTER = 'all';
      CHAR = null;
      QUERY = '';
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
      collect(snap).then(loadFiles).catch((err) => {
        fail('拖拽读取失败：' + (err.message || err) + '。请改用「选择文件夹」。');
      });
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
      CHAR = null;
      QUERY = '';
      render();
    }));
    $('#reset').addEventListener('click', () => location.reload());
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => e.preventDefault());
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const lb = document.querySelector('.lb');
        if (lb) lb.remove();
      }
    });
  }

  document.addEventListener('DOMContentLoaded', wire);
  window.RenApp = { load: loadFiles };
})();

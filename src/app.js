/* app.js —— 界面与交互 */
(function () {
  'use strict';
  const $ = (sel, root) => (root || document).querySelector(sel);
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
    const flat = [];
    kids.forEach((k) => (Array.isArray(k) ? flat.push(...k) : flat.push(k)));
    for (const kid of flat) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  };

  let MODEL = null;
  let TAB = 'overview';
  let CHAR = null;
  const urlCache = new Map();
  const MAX_CACHE = 300;

  /* ------------------------------------------------------------ 文件收集 */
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
          Promise.all(batch.map((e) => walkEntry(e, prefix + entry.name + '/', out)))
            .then(step).catch(reject);
        }, reject);
      };
      step();
    });
  }

  async function filesFromDrop(dt) {
    const out = [];
    const items = Array.from(dt.items || []);
    for (const item of items) {
      const entry = item.webkitGetAsEntry && item.webkitGetAsEntry();
      if (entry) await walkEntry(entry, '', out);
      else if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) out.push({ path: f.name, file: f });
      }
    }
    return out;
  }

  /* ------------------------------------------------------------ 图片地址 */
  async function urlOf(id) {
    if (urlCache.has(id)) return urlCache.get(id);
    const m = MODEL.media[id];
    let url;
    if (m.src.type === 'file') {
      url = URL.createObjectURL(m.src.file);
    } else {
      const bytes = await window.RenCore.readEntry(m.src.arc, m.src.entry);
      url = URL.createObjectURL(new Blob([bytes], { type: window.Pipeline.mimeOf(m.name) }));
    }
    if (urlCache.size >= MAX_CACHE) {
      const k = urlCache.keys().next().value;
      URL.revokeObjectURL(urlCache.get(k));
      urlCache.delete(k);
    }
    urlCache.set(id, url);
    return url;
  }

  function thumb(id, onOpen) {
    const m = MODEL.media[id];
    const box = h('div', { class: 'card' }, h('div', { class: 'ph', text: m.kind === 'video' ? '▶' : '…' }));
    const mediaEl = m.kind === 'video' ? h('video', { muted: 'muted', preload: 'metadata' }) : h('img', { loading: 'lazy', alt: m.name });
    box.append(mediaEl);
    box.append(h('div', { class: 'cap', text: m.name, title: m.rel }));
    box.addEventListener('click', () => onOpen(id));
    urlOf(id).then((u) => { mediaEl.src = u; const ph = $('.ph', box); if (ph) ph.remove(); }).catch(() => {
      const ph = $('.ph', box); if (ph) ph.textContent = '×';
    });
    return box;
  }

  function mediaGrid(ids, opts) {
    opts = opts || {};
    let shown = 0;
    const wrap = h('div', { class: 'grid' });
    const more = h('button', { class: 'more', hidden: 'hidden' }, '显示更多');
    const paint = (n) => {
      const end = Math.min(ids.length, shown + n);
      for (let i = shown; i < end; i += 1) wrap.append(thumb(ids[i], openLightbox));
      shown = end;
      if (shown >= ids.length) more.hidden = true;
      else { more.hidden = false; more.textContent = '显示更多（还有 ' + (ids.length - shown) + '）'; }
    };
    more.addEventListener('click', () => paint(opts.batch || 120));
    paint(opts.first || 120);
    const box = h('div', null, wrap);
    if (ids.length > 120) box.append(more);
    return box;
  }

  /* ------------------------------------------------------------ 灯箱 */
  function openLightbox(id) {
    const m = MODEL.media[id];
    const body = h('div', { class: 'lb-body' });
    const lb = h('div', { class: 'lb' }, h('span', { class: 'lb-x', text: '✕' }), body,
      h('div', { class: 'lb-cap', text: m.name }));
    lb.addEventListener('click', (e) => { if (e.target === lb || e.target.className === 'lb-x') lb.remove(); });
    document.body.append(lb);
    urlOf(id).then((u) => {
      if (m.kind === 'video') body.append(h('video', { src: u, controls: 'controls', autoplay: 'autoplay' }));
      else body.append(h('img', { src: u, alt: m.name }));
    });
  }

  /* ------------------------------------------------------------ 视图 */
  function statCard(n, label) {
    return h('div', { class: 'stat' }, h('b', { text: String(n) }), h('span', { text: label }));
  }

  function viewOverview() {
    const s = MODEL.stats;
    const wrap = h('div', { class: 'view' });
    wrap.append(h('div', { class: 'stats' },
      statCard(s.chars, '角色'), statCard(s.images, '图片'), statCard(s.videos, '视频'),
      statCard(s.lines, '台词'), statCard(s.labels, '剧情段'), statCard(s.media, '素材总数')));

    const top = MODEL.chars.slice().sort((a, b) => b.lines.length - a.lines.length).slice(0, 8);
    if (top.length) {
      const row = h('div', { class: 'chips' });
      top.forEach((c) => row.append(h('button', {
        class: 'chip',
        onclick: () => { CHAR = c.id; TAB = 'chars'; render(); },
      }, c.name + ' · ' + c.lines.length + ' 句')));
      wrap.append(h('h2', null, '出场最多的角色'), row);
    }

    const info = h('div', { class: 'panel' });
    info.append(h('h2', null, '分析概况'));
    info.append(h('p', { class: 'dim', text: '文件 ' + s.files + ' 个，识别媒体 ' + s.media + ' 个，忽略其他类型 ' + s.skipped + ' 个，耗时 ' + (s.ms / 1000).toFixed(1) + ' 秒。' }));
    if (s.archives.length) {
      info.append(h('h3', null, '归档'));
      s.archives.forEach((a) => info.append(h('div', {
        class: 'line' + (a.error ? ' bad' : ''),
        text: a.name + (a.error ? '  ✕ ' + a.error : '  ✓ ' + a.version + ' · ' + a.count + ' 个条目'),
      })));
    }
    if (s.warnings.length) {
      info.append(h('h3', null, '解析警告'));
      s.warnings.slice(0, 12).forEach((w) => info.append(h('div', { class: 'line bad', text: w })));
    }
    if (!s.lines) {
      info.append(h('div', { class: 'note', text: '没有解析到台词。若游戏只带 .rpyc，说明脚本格式与当前解析器不匹配；素材浏览仍然可用。' }));
    }
    wrap.append(info);
    return wrap;
  }

  function viewChars() {
    if (CHAR) return viewCharDetail(CHAR);
    const wrap = h('div', { class: 'view' });
    const list = MODEL.chars.slice().sort((a, b) => b.lines.length - a.lines.length || b.images.length - a.images.length);
    if (!list.length) {
      wrap.append(h('div', { class: 'note', text: '没有识别出角色。素材可以在「素材」页查看。' }));
      return wrap;
    }
    const grid = h('div', { class: 'chargrid' });
    list.forEach((c) => {
      const card = h('div', { class: 'charcard', onclick: () => { CHAR = c.id; render(); } },
        h('div', { class: 'face' }),
        h('div', { class: 'cname', text: c.name }),
        h('div', { class: 'cmeta', text: c.images.length + ' 张图 · ' + c.lines.length + ' 句台词' }));
      const face = $('.face', card);
      if (c.images.length) {
        urlOf(c.images[0]).then((u) => { const im = h('img', { src: u, alt: c.name }); face.append(im); }).catch(() => {});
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
    wrap.append(h('button', { class: 'back', text: '← 返回角色列表', onclick: () => { CHAR = null; render(); } }));
    wrap.append(h('h1', { class: 'charname' }, c.name, h('span', { class: 'dim', text: '  #' + c.tag })));
    wrap.append(h('p', { class: 'dim', text: c.images.length + ' 张立绘 / 素材 · ' + c.lines.length + ' 句台词 · 出现在 ' + c.labels.size + ' 个剧情段' }));

    if (c.images.length) {
      wrap.append(h('h2', null, '立绘与图片'));
      wrap.append(mediaGrid(c.images));
    }
    if (c.cg.length) {
      wrap.append(h('h2', null, '相关 CG'));
      wrap.append(mediaGrid(c.cg));
    }
    if (c.videos.length) {
      wrap.append(h('h2', null, '相关视频'));
      wrap.append(mediaGrid(c.videos));
    }
    if (c.lines.length) {
      wrap.append(h('h2', null, '台词'));
      const box = h('div', { class: 'lines' });
      c.lines.slice(0, 300).forEach((idx) => {
        const ln = MODEL.lines[idx];
        box.append(h('div', { class: 'line' },
          h('span', { class: 'who', text: ln.label || '—' }),
          h('span', { text: ln.text })));
      });
      wrap.append(box);
      if (c.lines.length > 300) wrap.append(h('p', { class: 'dim', text: '只显示前 300 句，完整内容见「剧情」页。' }));
    }
    return wrap;
  }

  function viewMedia() {
    const wrap = h('div', { class: 'view' });
    const chips = h('div', { class: 'chips' });
    let cur = MODEL.groups[0] ? MODEL.groups[0].id : null;
    const holder = h('div');
    const paint = () => {
      chips.innerHTML = '';
      MODEL.groups.forEach((g) => chips.append(h('button', {
        class: 'chip' + (g.id === cur ? ' on' : ''),
        onclick: () => { cur = g.id; paint(); },
      }, g.label + ' ' + g.items.length)));
      const g = MODEL.groups.find((x) => x.id === cur);
      holder.innerHTML = '';
      if (g) holder.append(mediaGrid(g.items));
    };
    wrap.append(chips, holder);
    paint();
    return wrap;
  }

  function viewStory() {
    const wrap = h('div', { class: 'view' });
    if (!MODEL.lines.length) {
      wrap.append(h('div', { class: 'note', text: '没有解析到剧情文本。.rpyc 解析失败时这里会为空，素材与角色分组不受影响。' }));
      return wrap;
    }
    let who = null;
    let q = '';
    const chips = h('div', { class: 'chips' });
    const list = h('div', { class: 'story' });
    let shown = 400;

    const paint = () => {
      chips.innerHTML = '';
      chips.append(h('button', { class: 'chip' + (who === null ? ' on' : ''), onclick: () => { who = null; shown = 400; paint(); } }, '全部'));
      MODEL.chars.filter((c) => c.lines.length).slice(0, 40).forEach((c) => chips.append(h('button', {
        class: 'chip' + (who === c.id ? ' on' : ''),
        onclick: () => { who = c.id; shown = 400; paint(); },
      }, c.name)));
      list.innerHTML = '';
      let lastLabel = null;
      let count = 0;
      for (const ln of MODEL.lines) {
        if (who && ln.charId !== who) continue;
        if (q && ln.text.toLowerCase().indexOf(q) < 0 && (ln.name || '').toLowerCase().indexOf(q) < 0) continue;
        if (count >= shown) break;
        if (ln.label && ln.label !== lastLabel) {
          list.append(h('h3', { class: 'label', text: ln.label }));
          lastLabel = ln.label;
        }
        list.append(h('div', { class: 'line' },
          h('span', { class: 'who' + (ln.charId ? '' : ' narr'), text: ln.name || '旁白' }),
          h('span', { text: ln.text })));
        count += 1;
      }
      if (count >= shown) {
        list.append(h('button', { class: 'more', onclick: () => { shown += 400; paint(); } }, '加载更多'));
      }
      if (!count) list.append(h('div', { class: 'note', text: '没有匹配的台词。' }));
    };

    const search = h('input', { class: 'search', placeholder: '搜索台词或角色名…' });
    search.addEventListener('input', (e) => { q = e.target.value.trim().toLowerCase(); shown = 400; paint(); });
    wrap.append(search, chips, list);
    paint();
    return wrap;
  }

  /* ------------------------------------------------------------ 渲染 */
  function render() {
    document.body.classList.add('ready');
    $('#drop').hidden = true;
    $('#tabs').hidden = false;
    $('#view').hidden = false;
    const s = MODEL.stats;
    $('#stat').textContent = MODEL.rootName + ' · ' + s.chars + ' 角色 · ' + s.media + ' 素材 · ' + s.lines + ' 台词';
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === TAB));
    const view = $('#view');
    view.innerHTML = '';
    const fn = { overview: viewOverview, chars: viewChars, media: viewMedia, story: viewStory }[TAB];
    view.append(fn());
    view.scrollTop = 0;
  }

  /* ------------------------------------------------------------ 载入 */
  async function load(files) {
    if (!files.length) { alert('没有拿到任何文件。请直接拖整个游戏文件夹。'); return; }
    $('#drop').hidden = true;
    $('#loading').hidden = false;
    const bar = $('#progbar i');
    const stage = $('#stage');
    const report = (msg, frac) => {
      stage.textContent = msg;
      bar.style.width = Math.round((frac || 0) * 100) + '%';
    };
    try {
      MODEL = await window.Pipeline.buildModel(files, report);
      report('完成', 1);
      await new Promise((r) => setTimeout(r, 60));
      $('#loading').hidden = true;
      TAB = 'overview';
      CHAR = null;
      render();
    } catch (err) {
      stage.textContent = '出错了：' + (err && err.message ? err.message : err);
      console.error(err);
      $('#loading').append(h('button', { class: 'btn', text: '重新来过', onclick: () => location.reload() }));
    }
  }

  function wire() {
    const drop = $('#drop');
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => {
      e.preventDefault(); drop.classList.add('over');
    }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => {
      e.preventDefault(); drop.classList.remove('over');
    }));
    drop.addEventListener('drop', async (e) => {
      const files = await filesFromDrop(e.dataTransfer);
      load(files);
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
      load(out);
    });
    $('#pick').addEventListener('click', () => pick.click());

    document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => {
      TAB = b.dataset.t; CHAR = null; render();
    }));
    $('#reset').addEventListener('click', () => location.reload());

    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => e.preventDefault());
  }

  document.addEventListener('DOMContentLoaded', wire);

  /* 供自动化测试/命令行复用 */
  window.RenApp = { load: load, filesFromDrop: filesFromDrop, urlOf: urlOf };
})();

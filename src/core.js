/* core.js —— Ren'Py 归档与脚本解析（纯浏览器端，无依赖）
 * Pickle 虚拟机 + .rpa 读取 + .rpyc/.rpy 剧情角色分析
 */
(function (g) {
  'use strict';

  const utf8 = new TextDecoder('utf-8');
  const latin1 = new TextDecoder('latin1');

  /* ============================ Pickle ============================ */
  const MARK = { __mark__: true };

  function Stub(cls, args) {
    this.__stub__ = true;
    this.__class__ = cls || '?';
    this.args = args || [];
    this.state = null;
  }

  function mapToObj(m) {
    const o = {};
    for (const [k, v] of m) o[String(k)] = v;
    return o;
  }

  function toPlain(v, seen) {
    if (v === null || typeof v !== 'object') return v;
    if (v instanceof Uint8Array) return v;
    seen = seen || new WeakSet();
    if (seen.has(v)) return null;
    seen.add(v);
    if (Array.isArray(v)) return v.map((x) => toPlain(x, seen));
    if (v instanceof Map) {
      const o = {};
      for (const [k, val] of v) o[String(k)] = toPlain(val, seen);
      return o;
    }
    if (v.__stub__) {
      const o = { __class__: v.__class__ };
      let st = v.state;
      if (Array.isArray(st) && st.length === 2) {
        const a = st[0] instanceof Map ? mapToObj(st[0]) : st[0];
        const b = st[1] instanceof Map ? mapToObj(st[1]) : st[1];
        st = Object.assign({}, a || {}, b || {});
      } else if (st instanceof Map) {
        st = mapToObj(st);
      }
      if (st && typeof st === 'object') {
        for (const k of Object.keys(st)) {
          if (k === 'next' || k === '__dict__') continue;
          o[k] = toPlain(st[k], seen);
        }
      }
      if (v.args && v.args.length) {
        if (v.args.length === 1 && typeof v.args[0] === 'string') o.value = v.args[0];
        else o.args = toPlain(v.args, seen);
      }
      return o;
    }
    return v;
  }

  class Unpickler {
    constructor(buf) {
      this.b = buf;
      this.v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      this.p = 0;
      this.stack = [];
      this.memo = new Map();
    }
    byte() { const x = this.b[this.p]; this.p += 1; return x; }
    u16() { const x = this.v.getUint16(this.p, true); this.p += 2; return x; }
    u32() { const x = this.v.getUint32(this.p, true); this.p += 4; return x; }
    i32() { const x = this.v.getInt32(this.p, true); this.p += 4; return x; }
    f64() { const x = this.v.getFloat64(this.p, false); this.p += 8; return x; }
    bytes(n) { const s = this.b.subarray(this.p, this.p + n); this.p += n; return s; }
    str(n) { return utf8.decode(this.bytes(n)); }
    line() {
      const s = this.p;
      while (this.p < this.b.length && this.b[this.p] !== 10) this.p += 1;
      const t = utf8.decode(this.b.subarray(s, this.p));
      this.p += 1;
      return t;
    }
    push(x) { this.stack.push(x); }
    pop() { return this.stack.pop(); }
    top() { return this.stack[this.stack.length - 1]; }
    popMark() {
      const out = [];
      for (;;) {
        if (!this.stack.length) throw new Error('pickle: 标记不匹配');
        const x = this.stack.pop();
        if (x === MARK) return out.reverse();
        out.push(x);
      }
    }
    longN(n) {
      let val = 0;
      for (let i = n - 1; i >= 0; i -= 1) val = val * 256 + this.b[this.p + i];
      this.p += n;
      if (n && this.b[this.p - 1] & 0x80) val -= Math.pow(256, n);
      return val;
    }
    call(fn, args, kw) {
      const name = fn && fn.__global__;
      const list = args || [];
      if (name) {
        if (/(^|\.)set$/.test(name)) return new Set(list[0] || []);
        if (/(^|\.)frozenset$/.test(name)) return new Set(list[0] || []);
        if (/OrderedDict$/.test(name)) return new Map(list[0] || []);
        if (/_reconstructor$/.test(name)) {
          const base = list[1] && list[1].__global__;
          if (list.length >= 3 && /(^|\.)(str|unicode)$/.test(base || '') && typeof list[2] === 'string') return list[2];
          if (list.length >= 3 && /(^|\.)(int|long|float)$/.test(base || '') && typeof list[2] === 'number') return list[2];
          return new Stub(list[0] && list[0].__global__, []);
        }
        if (/_codecs\.encode$/.test(name)) return list[0];
        if (/(^|\.)dict$/.test(name)) return new Map(list[0] || []);
        if (/(^|\.)list$/.test(name)) return (list[0] || []).slice();
        if (/(^|\.)tuple$/.test(name)) return (list[0] || []).slice();
        return new Stub(name, list);
      }
      if (fn instanceof Stub) return new Stub(fn.__class__, list);
      return new Stub('?', list);
    }
    load() {
      const b = this.b;
      for (;;) {
        if (this.p >= b.length) throw new Error('pickle: 数据提前结束');
        const op = this.byte();
        switch (op) {
          case 0x80: this.p += 1; break;                       // PROTO
          case 0x95: this.p += 8; break;                       // FRAME
          case 0x2e: return toPlain(this.top());               // STOP
          case 0x28: this.push(MARK); break;                   // MARK
          case 0x30: this.pop(); break;                        // POP
          case 0x31: this.popMark(); break;                    // POP_MARK
          case 0x32: this.push(this.top()); break;             // DUP
          case 0x4e: this.push(null); break;                   // NONE
          case 0x88: this.push(true); break;                   // NEWTRUE
          case 0x89: this.push(false); break;                  // NEWFALSE
          case 0x4a: this.push(this.i32()); break;             // BININT
          case 0x4b: this.push(this.byte()); break;            // BININT1
          case 0x4d: this.push(this.u16()); break;             // BININT2
          case 0x49: this.push(parseInt(this.line(), 10)); break;
          case 0x4c: this.push(parseInt(this.line().replace(/L$/, ''), 10)); break;
          case 0x46: this.push(parseFloat(this.line())); break;
          case 0x47: this.push(this.f64()); break;
          case 0x8a: this.push(this.longN(this.byte())); break;               // LONG1
          case 0x8b: { const n = this.i32(); this.push(this.longN(n)); break; } // LONG4
          case 0x54: this.push(latin1.decode(this.bytes(this.u32()))); break; // BINSTRING
          case 0x55: this.push(latin1.decode(this.bytes(this.byte()))); break; // SHORT_BINSTRING
          case 0x58: this.push(this.str(this.u32())); break;                  // BINUNICODE
          case 0x8c: this.push(this.str(this.byte())); break;                 // SHORT_BINUNICODE
          case 0x8d: this.push(this.str(Number(this.v.getBigUint64(this.p, true)))); this.p += 8; break;
          case 0x42: this.push(this.bytes(this.u32())); break;                // BINBYTES
          case 0x43: this.push(this.bytes(this.byte())); break;               // SHORT_BINBYTES
          case 0x53: {                                                       // STRING
            const s = this.line().trim();
            this.push(s.replace(/^['"]|['"]$/g, ''));
            break;
          }
          case 0x29: this.push([]); break;                                    // EMPTY_TUPLE
          case 0x74: this.push(this.popMark()); break;                        // TUPLE
          case 0x85: { const a = this.pop(); this.push([a]); break; }         // TUPLE1
          case 0x86: { const a = this.pop(); const c = this.pop(); this.push([c, a]); break; }
          case 0x87: { const a = this.pop(); const c = this.pop(); const d = this.pop(); this.push([d, c, a]); break; }
          case 0x5d: this.push([]); break;                                    // EMPTY_LIST
          case 0x6c: this.push(this.popMark()); break;                        // LIST
          case 0x61: { const v = this.pop(); this.top().push(v); break; }     // APPEND
          case 0x65: { const vs = this.popMark(); const l = this.top(); vs.forEach((x) => l.push(x)); break; }
          case 0x7d: this.push(new Map()); break;                             // EMPTY_DICT
          case 0x64: { const kv = this.popMark(); const m = new Map();
            for (let i = 0; i < kv.length; i += 2) m.set(kv[i], kv[i + 1]);
            this.push(m); break; }
          case 0x73: { const val = this.pop(); const k = this.pop(); this.top().set(k, val); break; }
          case 0x75: { const kv = this.popMark(); const m = this.top();
            for (let i = 0; i < kv.length; i += 2) m.set(kv[i], kv[i + 1]);
            break; }
          case 0x8f: this.push(new Set()); break;                             // EMPTY_SET
          case 0x90: { const vs = this.popMark(); const s = this.top(); vs.forEach((x) => s.add(x)); break; }
          case 0x91: { const vs = this.popMark(); this.push(new Set(vs)); break; }
          case 0x67: this.push(this.memo.get(parseInt(this.line(), 10))); break;
          case 0x68: this.push(this.memo.get(this.byte())); break;
          case 0x6a: this.push(this.memo.get(this.u32())); break;
          case 0x70: this.memo.set(parseInt(this.line(), 10), this.top()); break;
          case 0x71: this.memo.set(this.byte(), this.top()); break;
          case 0x72: this.memo.set(this.u32(), this.top()); break;
          case 0x94: this.memo.set(this.memo.size, this.top()); break;        // MEMOIZE
          case 0x63: { const mod = this.line(); const nm = this.line();
            this.push({ __global__: mod + '.' + nm }); break; }
          case 0x93: { const nm = this.pop(); const mod = this.pop();
            this.push({ __global__: String(mod) + '.' + String(nm) }); break; }
          case 0x52: { const args = this.pop(); const fn = this.pop();
            this.push(this.call(fn, args)); break; }                          // REDUCE
          case 0x81: { const args = this.pop(); const cls = this.pop();
            this.push(new Stub(cls && cls.__global__, args)); break; }         // NEWOBJ
          case 0x92: { const kw = this.pop(); const args = this.pop(); const cls = this.pop();
            this.push(new Stub(cls && cls.__global__, args)); break; }         // NEWOBJ_EX
          case 0x62: {                                                       // BUILD
            const state = this.pop();
            const obj = this.top();
            if (obj && obj.__stub__) {
              let st = state;
              if (Array.isArray(st) && st.length === 2) {
                const a = st[0] instanceof Map ? mapToObj(st[0]) : st[0];
                const bb = st[1] instanceof Map ? mapToObj(st[1]) : st[1];
                st = Object.assign({}, a || {}, bb || {});
              } else if (st instanceof Map) {
                st = mapToObj(st);
              }
              obj.state = st;
            } else if (obj instanceof Map && state instanceof Map) {
              for (const [k, v] of state) obj.set(k, v);
            }
            break;
          }
          case 0x69: { const mod = this.line(); const nm = this.line();
            const args = this.pop(); this.push(new Stub(mod + '.' + nm, args)); break; }
          case 0x6f: { const items = this.popMark(); this.push(new Stub('obj', items)); break; }
          case 0x50: { const s = this.line(); this.push(s); break; }           // PERSID
          case 0x51: { this.pop(); this.push(null); break; }                    // BINPERSID
          default:
            throw new Error('pickle: 未支持的操作码 0x' + op.toString(16) + ' @' + (this.p - 1));
        }
      }
    }
  }

  function loads(bytes) { return new Unpickler(bytes).load(); }

  /* ============================ 归档 ============================ */
  async function inflate(bytes) {
    const gzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
    const ds = new DecompressionStream(gzip ? 'gzip' : 'deflate');
    const write = (async () => {
      const w = ds.writable.getWriter();
      await w.write(bytes);
      await w.close();
    })();
    const read = (async () => {
      const reader = ds.readable.getReader();
      const chunks = [];
      let total = 0;
      for (;;) {
        const r = await reader.read();
        if (r.done) break;
        chunks.push(r.value);
        total += r.value.length;
      }
      const out = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) { out.set(c, off); off += c.length; }
      return out;
    })();
    await write;
    return read;
  }

  async function readArchive(blob, name) {
    const head = latin1.decode(await blob.slice(0, 40).arrayBuffer());
    if (head.startsWith('RPA-3.')) {
      const offset = parseInt(head.slice(8, 24), 16);
      const key = parseInt(head.slice(25, 33), 16);
      const raw = await inflate(new Uint8Array(await blob.slice(offset).arrayBuffer()));
      const index = loads(raw);
      const out = [];
      for (const path of Object.keys(index)) {
        for (const e of index[path]) {
          if (!Array.isArray(e)) continue;
          if (e.length === 2) out.push({ name: path, offset: (e[0] ^ key) >>> 0, length: (e[1] ^ key) >>> 0, prefix: null });
          else if (e.length >= 3) out.push({ name: path, offset: (e[0] ^ key) >>> 0, length: (e[1] ^ key) >>> 0, prefix: e[2] || null });
        }
      }
      return { name, version: 'RPA-3.x', entries: out, blob };
    }
    if (head.startsWith('RPA-2.0')) {
      const offset = parseInt(head.slice(8, 24), 16);
      const raw = await inflate(new Uint8Array(await blob.slice(offset).arrayBuffer()));
      const index = loads(raw);
      const out = [];
      for (const path of Object.keys(index)) {
        for (const e of index[path]) {
          out.push({ name: path, offset: e[0], length: e[1], prefix: null });
        }
      }
      return { name, version: 'RPA-2.0', entries: out, blob };
    }
    throw new Error('不认识的归档格式');
  }

  async function readEntry(archive, entry) {
    let buf = new Uint8Array(await archive.blob.slice(entry.offset, entry.offset + entry.length).arrayBuffer());
    if (entry.prefix && entry.prefix.length) {
      const merged = new Uint8Array(entry.prefix.length + buf.length);
      merged.set(entry.prefix, 0);
      merged.set(buf, entry.prefix.length);
      buf = merged;
    }
    return buf;
  }

  /* ============================ 脚本分析 ============================ */
  const TAG_RE = /\{[^{}]*\}/g;
  const CHAR_RE = /Character\s*\(([\s\S]*)\)/;
  const QUOTED_RE = /["']([^"']*)["']/g;
  const IMG_KW_RE = /image\s*=\s*["']([\w\-]+)["']/;

  function cleanText(s) {
    if (typeof s !== 'string') return '';
    return s.replace(TAG_RE, '').replace(/\s+/g, ' ').trim();
  }

  function parseCharDefine(src) {
    if (typeof src !== 'string' || !CHAR_RE.test(src)) return null;
    const body = CHAR_RE.exec(src)[1];
    const quoted = [];
    let m;
    QUOTED_RE.lastIndex = 0;
    while ((m = QUOTED_RE.exec(body))) quoted.push(m[1]);
    const name = quoted.length ? quoted[0] : null;
    const tagm = IMG_KW_RE.exec(body);
    return { name, image: tagm ? tagm[1] : null };
  }

  function imspecTag(node) {
    const spec = node.imspec || node.image;
    if (!spec) return null;
    if (typeof spec === 'string') return spec.split(/\s+/)[0];
    if (Array.isArray(spec)) {
      if (spec[0]) return String(spec[0]).split(/\s+/)[0];
      if (Array.isArray(spec[1]) && spec[1].length) return String(spec[1][0]).split(/\s+/)[0];
    }
    if (spec && typeof spec === 'object') {
      if (spec.tag) return String(spec.tag);
      if (spec.name) return String(spec.name).split(/\s+/)[0];
    }
    return null;
  }

  function analyzeScript(tree, fileName) {
    const res = {
      chars: {},          // var -> {name, image}
      lines: [],          // {who, text, label, tags, cls, file}
      labels: [],
      stats: { say: 0, image: 0, menu: 0 },
    };
    const ctx = { label: null, visible: new Set(), file: fileName || '' };

    function addLabel(name) {
      if (name && res.labels[res.labels.length - 1] !== name) res.labels.push(name);
    }

    function recordSay(node) {
      let text = node.what;
      if (Array.isArray(text)) text = text.join('');
      if (typeof text !== 'string') return;
      text = cleanText(text);
      if (!text) return;
      const who = typeof node.who === 'string' ? node.who : null;
      res.lines.push({
        who,
        text,
        label: ctx.label,
        tags: Array.from(ctx.visible),
        file: ctx.file,
      });
      res.stats.say += 1;
    }

    function recordImage(node, cls) {
      const tag = imspecTag(node);
      res.stats.image += 1;
      const isScene = /Scene/.test(cls);
      const isHide = /Hide/.test(cls);
      if (isScene) { ctx.visible.clear(); if (tag) ctx.visible.add(tag); }
      else if (isHide) { if (tag) ctx.visible.delete(tag); }
      else if (tag) ctx.visible.add(tag);
    }

    function walk(list) {
      if (!Array.isArray(list)) return;
      for (const node of list) {
        if (!node || typeof node !== 'object') continue;
        const cls = node.__class__ || '';

        if (Node_isSay(node)) recordSay(node);
        else if (node.varname && node.code !== undefined) {
          const src = typeof node.code === 'string' ? node.code
            : (node.code && (node.code.source || node.code.value)) || null;
          const parsed = parseCharDefine(src);
          if (parsed && parsed.name) res.chars[node.varname] = parsed;
        } else if (node.imspec || (node.image && typeof node.image !== 'string')) {
          recordImage(node, cls);
        } else if (/Menu$/.test(cls) || Array.isArray(node.items)) {
          res.stats.menu += 1;
        }

        if (Array.isArray(node.block)) {
          if (node.name && /Label$/.test(cls)) { ctx.label = node.name; addLabel(node.name); }
          walk(node.block);
        }
        if (Array.isArray(node.entries)) {
          for (const e of node.entries) if (Array.isArray(e) && Array.isArray(e[1])) walk(e[1]);
        }
        if (Array.isArray(node.items) && !Array.isArray(node.what)) {
          for (const it of node.items) if (Array.isArray(it) && Array.isArray(it[1])) walk(it[1]);
        }
      }
    }

    function Node_isSay(node) {
      return ('who' in node) && typeof node.what === 'string';
    }

    walk(tree);
    return res;
  }

  /* 纯文本 .rpy 兜底解析 */
  function analyzeRpySource(src, fileName) {
    const res = { chars: {}, lines: [], labels: [], stats: { say: 0, image: 0, menu: 0 } };
    const charRe = /^\s*define\s+([A-Za-z_]\w*)\s*=\s*Character\s*\((.*?)\)\s*$/gm;
    let m;
    while ((m = charRe.exec(src))) {
      const parsed = parseCharDefine('Character(' + m[2] + ')');
      if (parsed && parsed.name) res.chars[m[1]] = parsed;
    }
    const lines = src.split(/\r?\n/);
    let label = null;
    let visible = new Set();
    for (const raw of lines) {
      const s = raw.trim();
      if (!s || s.startsWith('#')) continue;
      let mm = /^label\s+([\w.]+)/.exec(s);
      if (mm) { label = mm[1]; res.labels.push(label); continue; }
      mm = /^scene\s+(.+)$/.exec(s);
      if (mm) { visible = new Set([mm[1].split(/\s+/)[0]]); res.stats.image += 1; continue; }
      mm = /^show\s+(.+)$/.exec(s);
      if (mm) { visible.add(mm[1].split(/\s+/)[0]); res.stats.image += 1; continue; }
      mm = /^hide\s+(.+)$/.exec(s);
      if (mm) { visible.delete(mm[1].split(/\s+/)[0]); continue; }
      mm = /^([A-Za-z_]\w*)\s*(?:["']([^"']*)["'])?\s*:\s*$/.exec(s);
      if (mm && res.chars[mm[1]]) { label = label; continue; }
      mm = /^([A-Za-z_]\w*)\s+"(.*)"\s*$/.exec(s) || /^([A-Za-z_]\w*)\s+'(.*)'\s*$/.exec(s);
      if (mm && (res.chars[mm[1]] || mm[1] === 'narrator')) {
        res.lines.push({ who: mm[1], text: cleanText(mm[2]), label, tags: Array.from(visible) });
        res.stats.say += 1;
        continue;
      }
      mm = /^"(.*)"\s*$/.exec(s);
      if (mm) {
        res.lines.push({ who: null, text: cleanText(mm[1]), label, tags: Array.from(visible) });
        res.stats.say += 1;
      }
    }
    return res;
  }


  /* ---------------- RPG Maker MV/MZ 加密素材 ---------------- */
  function decryptRpgMaker(bytes, keyHex) {
    if (!keyHex || keyHex.length < 2) return null;
    const key = new Uint8Array(keyHex.length / 2);
    for (let i = 0; i < key.length; i += 1) key[i] = parseInt(keyHex.substr(i * 2, 2), 16);
    if (!key.length) return null;
    const out = new Uint8Array(bytes.length);
    out.set(bytes);
    for (let i = 16; i < out.length; i += 1) out[i] ^= key[(i - 16) % key.length];
    return out;
  }

  /* 文本解码：先 UTF-8，替换符过多再试 GBK */
  function decodeText(bytes) {
    let s = utf8.decode(bytes);
    const bad = (s.match(/\uFFFD/g) || []).length;
    if (bad > 8 && bad > s.length * 0.01) {
      try {
        const gbk = new TextDecoder('gbk');
        const s2 = gbk.decode(bytes);
        if ((s2.match(/\uFFFD/g) || []).length < bad) s = s2;
      } catch (e) { /* 浏览器不支持 gbk 就保持 UTF-8 */ }
    }
    return s;
  }

  /* ---------------- .rpyc：RENPY RPC2 容器 + zlib + pickle ---------------- */
  const latin1d = new TextDecoder('latin1');
  function u32at(b, p) {
    return (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0;
  }
  async function tryInflate(bytes) {
    try { return await inflate(bytes); } catch (e) { return null; }
  }

  async function loadRpyc(bytes) {
    const head = latin1d.decode(bytes.subarray(0, 10));
    let payload = null;
    if (head === 'RENPY RPC2') {
      let p = 10;
      const slots = {};
      while (p + 12 <= bytes.length) {
        const slot = u32at(bytes, p);
        const start = u32at(bytes, p + 4);
        const len = u32at(bytes, p + 8);
        p += 12;
        if (slot === 0) break;
        if (start + len <= bytes.length) slots[slot] = bytes.subarray(start, start + len);
      }
      payload = slots[1] || slots[2] || slots[3] || null;
      if (!payload) throw new Error('RPC2 容器里没有数据槽');
    } else {
      payload = bytes;
    }
    const inflated = await tryInflate(payload);
    for (const cand of [inflated, payload]) {
      if (!cand || !cand.length) continue;
      try { return loads(cand); } catch (e) { /* 换一种再试 */ }
    }
    throw new Error('不是有效的 RPC2 / pickle 数据');
  }

  /* ---------------- Unity 资源包头部 ---------------- */
  function unityHeader(bytes) {
    const sig = latin1d.decode(bytes.subarray(0, 16));
    const m = /^(UnityFS|UnityWeb|UnityRaw|UnityArchive)/.exec(sig);
    if (!m) return null;
    const out = { format: m[1], version: null, engine: null, revision: null };
    if (m[1] === 'UnityFS' && bytes.length >= 12) {
      out.version = (bytes[8] * 16777216 + bytes[9] * 65536 + bytes[10] * 256 + bytes[11]) >>> 0;
      let i = 12;
      const cstr = () => {
        const st = i;
        while (i < bytes.length && bytes[i] !== 0) i += 1;
        const v = latin1d.decode(bytes.subarray(st, i));
        i += 1;
        return v;
      };
      out.engine = cstr();
      out.revision = cstr();
    }
    return out;
  }

  g.RenCore = { loads, readArchive, readEntry, analyzeScript, analyzeRpySource, cleanText, inflate,
    loadRpyc, decryptRpgMaker, decodeText, unityHeader };
})(typeof globalThis !== 'undefined' ? globalThis : window);

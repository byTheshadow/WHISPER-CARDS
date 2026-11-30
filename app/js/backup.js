/* 备份与导出（P0：导出 / 备份）
   ------------------------------------------------------------------
   四种导出：
     1. 全量：会话列表 + 每场的历史（ev:<No>）+ 偏好 + 三堆牌，一个 JSON 包；
     2. 单场会话：JSON（可回灌）；
     3. 单场会话：一张长图（PNG，纯 canvas 画，不依赖任何外部库）；
     4. 牌堆：单堆或三堆一个 JSON 包。

   导入：只做加法。会话按 No 跳过已存在的；牌堆按条目内容去重追加；
   偏好默认不覆盖（要用户显式打开），且永远不恢复「当前会话号」——
   恢复偏好不该把正在写的那一场换掉。

   规矩：纯前端、零网络、零依赖；JSON 带 schema 版本号，读不认识的版本就直说。
   Chrome 61 基线：不用可选链、箭头函数、模板串、padStart、Object.assign。
   ------------------------------------------------------------------ */
(function (win) {
  'use strict';
  var O = win.Oracle = win.Oracle || {};
  var doc = win.document;

  var APP = 'whisper-cards';
  var SCHEMA = 1;
  var PRODUCT = '低语 · 传讯字卡';
  var FILE_PREFIX = '低语';
  var DECK_NAMES = { word: '字卡', special: '特殊卡', tarot: '塔罗' };

  var FONT = '"PingFang SC","Hiragino Sans GB","Noto Sans CJK SC","Source Han Sans SC","Microsoft YaHei",sans-serif';

  /* 长图：版心宽、页高、像素密度。单页高度压在 4096（css px）以内，
     是为了不撞 iOS Safari 的画布面积上限（约 16.7M 像素）。 */
  var PNG_W = 720;
  var PNG_PAD = 48;
  var PNG_PAGE_H = 4096;
  var PNG_DPR = 2;
  var C = {
    ink: '#121214',
    mute: 'rgba(18,18,20,0.45)',
    hair: 'rgba(18,18,20,0.14)',
    paper: '#f4f4f2'
  };

  function el(tag, cls, text) { return O.ui.el(tag, cls, text); }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  /* 跨 realm 可靠：instanceof Array 在 iframe / WebView 里会误判 */
  function isArray(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  function fail(msg) { var e = new Error(msg); return e; }

  /* ---------- 时间与文件名 ---------- */

  function stamp(ts) {
    var d = new Date(ts || Date.now());
    return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' +
      pad2(d.getHours()) + pad2(d.getMinutes());
  }

  function dayLabel(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
  }

  function hhmm(ts) {
    var d = new Date(ts);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function spanText(sess) {
    if (!sess || !sess.startedAt) { return ''; }
    var a = dayLabel(sess.startedAt) + ' ' + hhmm(sess.startedAt);
    var b = sess.endedAt ? hhmm(sess.endedAt) : '';
    return b && b !== hhmm(sess.startedAt) ? a + ' — ' + b : a;
  }

  function fileName(kind, no, ext) {
    var mid = kind === 'session' ? '会话-' + no : (kind === 'decks' ? '牌堆' : '全部备份');
    return FILE_PREFIX + '-' + mid + '-' + stamp() + '.' + ext;
  }

  /* ---------- 打包（纯函数，方便单测） ---------- */

  function packCounts(pack) {
    var d = (pack && pack.data) || {};
    var sessions = d.sessions || [];
    var events = d.events || {};
    var msgs = 0;
    var k;
    for (k in events) {
      if (own(events, k)) { msgs += (events[k] || []).length; }
    }
    var deckItems = 0;
    var decks = d.decks || {};
    for (k in decks) {
      if (own(decks, k) && decks[k] && decks[k].items) { deckItems += decks[k].items.length; }
    }
    return { sessions: sessions.length, messages: msgs, deckItems: deckItems };
  }

  function envelope(kind, data, exportedAt) {
    var pack = {
      app: APP,
      product: PRODUCT,
      schema: SCHEMA,
      kind: kind,
      exportedAt: exportedAt || Date.now(),
      generator: 'app/js/backup.js',
      data: data
    };
    pack.counts = packCounts(pack);
    return pack;
  }

  function buildAll(bundle) {
    var b = bundle || {};
    return envelope('full', {
      prefs: b.prefs ? clone(b.prefs) : null,
      decks: b.decks ? clone(b.decks) : null,
      sessions: clone(b.sessions || []),
      events: clone(b.events || {})
    }, b.exportedAt);
  }

  function buildSession(sess, items, exportedAt) {
    var events = {};
    if (sess && sess.no) { events[sess.no] = clone(items || []); }
    return envelope('session', {
      prefs: null,
      decks: null,
      sessions: sess ? [clone(sess)] : [],
      events: events
    }, exportedAt);
  }

  function buildDecks(decks, keys, exportedAt) {
    var all = decks || {};
    var want = keys && keys.length ? keys : Object.keys(all);
    var out = {};
    var i;
    for (i = 0; i < want.length; i++) {
      var k = want[i];
      if (all[k]) { out[k] = clone(all[k]); }
    }
    return envelope('decks', {
      prefs: null,
      decks: out,
      sessions: [],
      events: {}
    }, exportedAt);
  }

  /* ---------- 读回与校验 ---------- */

  function parse(text) {
    var pack;
    try {
      pack = JSON.parse(String(text || ''));
    } catch (e) {
      throw fail('这不是一个 JSON 文件。请选择由「导出备份」生成的文件。');
    }
    if (!pack || typeof pack !== 'object') {
      throw fail('文件内容不是一份备份。');
    }
    if (pack.app !== APP) {
      throw fail('这不是低语的备份文件。');
    }
    if (!pack.schema || pack.schema > SCHEMA) {
      throw fail('这份备份来自更新的版本（schema ' + pack.schema + '），当前只认到 ' + SCHEMA + '。');
    }
    if (!pack.data || typeof pack.data !== 'object') {
      throw fail('备份里没有 data 段，可能已经损坏。');
    }
    if (pack.data.sessions && !isArray(pack.data.sessions)) {
      throw fail('备份里的会话列表格式不对。');
    }
    if (pack.data.events && typeof pack.data.events !== 'object') {
      throw fail('备份里的历史记录格式不对。');
    }
    return pack;
  }

  function packSummary(pack) {
    var d = pack.data || {};
    var c = packCounts(pack);
    var decks = d.decks || {};
    var names = [];
    var k;
    for (k in decks) {
      if (own(decks, k) && decks[k]) {
        names.push((decks[k].name || DECK_NAMES[k] || k) + ' ' + ((decks[k].items || []).length) + ' 张');
      }
    }
    return {
      kind: pack.kind || 'full',
      exportedAt: pack.exportedAt || 0,
      sessions: c.sessions,
      messages: c.messages,
      deckItems: c.deckItems,
      deckNames: names,
      hasPrefs: !!(d.prefs && typeof d.prefs === 'object')
    };
  }

  /* ---------- 合并计划（纯函数：算出要写什么，不落盘） ---------- */

  function planDecks(packDecks, curDecks) {
    var out = { decks: {}, added: 0, created: 0, touched: 0 };
    if (!packDecks) { return out; }
    var keys = Object.keys(packDecks);
    var i;
    for (i = 0; i < keys.length; i++) {
      var key = keys[i];
      var pd = packDecks[key];
      if (!pd || !isArray(pd.items)) { continue; }
      var cur = curDecks && curDecks[key];
      var base = cur || { name: pd.name || DECK_NAMES[key] || '自定义牌堆', source: pd.source || 'imported', updatedAt: 0, items: [] };
      var items = isArray(base.items) ? base.items.slice(0) : [];
      var seen = {};
      var j;
      for (j = 0; j < items.length; j++) { seen[JSON.stringify(items[j])] = true; }
      var added = 0;
      for (j = 0; j < pd.items.length; j++) {
        var sig = JSON.stringify(pd.items[j]);
        if (seen[sig]) { continue; }
        seen[sig] = true;
        items.push(clone(pd.items[j]));
        added += 1;
      }
      if (!cur) { out.created += 1; }
      if (added > 0 || !cur) {
        out.decks[key] = {
          name: base.name || (DECK_NAMES[key] || '自定义牌堆'),
          source: base.source || 'imported',
          updatedAt: Date.now(),
          items: items
        };
        out.touched += 1;
        out.added += added;
      }
    }
    return out;
  }

  /* current = { sessions: [...], decks: {...} }；返回要新增的会话 / 事件与牌堆结果。 */
  function planImport(pack, current, opts) {
    var o = opts || {};
    var cur = current || {};
    var existing = {};
    var i;
    var list = cur.sessions || [];
    for (i = 0; i < list.length; i++) {
      if (list[i] && list[i].no) { existing[list[i].no] = true; }
    }

    var packSessions = (pack.data && pack.data.sessions) || [];
    var packEvents = (pack.data && pack.data.events) || {};
    var addSessions = [];
    var addEvents = {};
    var skipped = 0;
    for (i = 0; i < packSessions.length; i++) {
      var s = packSessions[i];
      if (!s || !s.no) { continue; }
      if (existing[s.no]) { skipped += 1; continue; }
      existing[s.no] = true;
      addSessions.push(clone(s));
      var evs = packEvents[s.no];
      addEvents[s.no] = isArray(evs) ? clone(evs) : [];
    }

    var prefs = null;
    if (o.prefs && pack.data && pack.data.prefs) {
      prefs = clone(pack.data.prefs);
      delete prefs.session;   /* 不恢复当前会话号 */
    }

    return {
      sessions: addSessions,
      events: addEvents,
      skipped: skipped,
      decks: planDecks(pack.data && pack.data.decks, cur.decks || {}),
      prefs: prefs
    };
  }

  /* ---------- 落盘 / 下载 ---------- */

  function downloadText(name, text) {
    var blob = new win.Blob([text], { type: 'application/json;charset=utf-8' });
    return downloadBlob(name, blob);
  }

  function downloadBlob(name, blob) {
    /* Android 壳：WebView 不认 a[download]，交给原生「保存到」对话框 */
    var bridge = win.WhisperAndroid;
    if (bridge && typeof bridge.saveFile === 'function') {
      try {
        var reader = new win.FileReader();
        reader.onload = function () {
          var s = String(reader.result || '');
          var comma = s.indexOf(',');
          try {
            bridge.saveFile(name, blob.type || 'application/octet-stream',
              comma >= 0 ? s.slice(comma + 1) : '');
          } catch (e) { /* 静默：导出失败不该把页面弄崩 */ }
        };
        reader.onerror = function () { /* 静默 */ };
        reader.readAsDataURL(blob);
        return true;
      } catch (e) { /* 落回浏览器路径 */ }
    }

    var url = win.URL.createObjectURL(blob);
    var a = doc.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    a.style.display = 'none';
    doc.body.appendChild(a);
    try {
      a.click();
    } finally {
      win.setTimeout(function () {
        if (a.parentNode) { a.parentNode.removeChild(a); }
        win.URL.revokeObjectURL(url);
      }, 4000);
    }
    return true;
  }

  function readFile(file) {
    return new Promise(function (resolve, reject) {
      var r = new win.FileReader();
      r.onload = function () { resolve(String(r.result || '')); };
      r.onerror = function () { reject(fail('这个文件读不出来。')); };
      r.readAsText(file);
    });
  }

  /* ---------- 收集与导出 ---------- */

  function findSession(list, no) {
    var i;
    for (i = 0; i < (list || []).length; i++) {
      if (list[i] && list[i].no === no) { return list[i]; }
    }
    return null;
  }

  function collectAll() {
    if (!O.db) { return Promise.reject(fail('存储模块没有加载。')); }
    return O.db.ready().then(function () {
      return O.db.loadSessions();
    }).then(function (sessions) {
      var list = sessions || [];
      var events = {};
      var chain = Promise.resolve(true);
      var i;
      for (i = 0; i < list.length; i++) {
        (function (sess) {
          chain = chain.then(function () {
            return O.db.loadEvents(sess.no).then(function (items) {
              events[sess.no] = items || [];
            }, function () {
              events[sess.no] = [];
            });
          });
        })(list[i]);
      }
      return chain.then(function () {
        return O.decks.load().then(function () { return true; }, function () { return false; });
      }).then(function () {
        return {
          prefs: O.storage.prefs(),
          decks: O.decks.snapshot(),
          sessions: list,
          events: events
        };
      });
    }, function () {
      throw fail('本机存储不可用，暂时导不出来。重开一次页面再试。');
    });
  }

  function exportAll() {
    return collectAll().then(function (b) {
      var pack = buildAll(b);
      downloadText(fileName('full'), JSON.stringify(pack, null, 2));
      return pack;
    });
  }

  function exportSession(no) {
    return O.db.loadSessions().then(function (list) {
      var sess = findSession(list, no);
      if (!sess) { throw fail('这一场会话已经不在了。'); }
      return O.db.loadEvents(no).then(function (items) {
        var pack = buildSession(sess, items || []);
        downloadText(fileName('session', no), JSON.stringify(pack, null, 2));
        return pack;
      });
    }, function () {
      throw fail('本机存储不可用，暂时导不出来。');
    });
  }

  function exportDecks(keys) {
    return O.decks.load().then(function () {
      var pack = buildDecks(O.decks.snapshot(), keys);
      downloadText(fileName('decks'), JSON.stringify(pack, null, 2));
      return pack;
    }, function () {
      throw fail('牌堆读不出来，暂时导不出来。');
    });
  }

  /* ---------- 长图 ---------- */

  function cfont(size, weight) { return (weight || 400) + ' ' + size + 'px ' + FONT; }

  function measureCtx() {
    return doc.createElement('canvas').getContext('2d');
  }

  function wrapText(ctx, text, maxW) {
    var out = [];
    var raw = String(text == null ? '' : text).split('\n');
    var i;
    var j;
    for (i = 0; i < raw.length; i++) {
      var line = '';
      var para = raw[i];
      if (!para) { out.push(''); continue; }
      for (j = 0; j < para.length; j++) {
        var ch = para.charAt(j);
        var test = line + ch;
        if (line && ctx.measureText(test).width > maxW) {
          out.push(line);
          line = ch;
        } else {
          line = test;
        }
      }
      out.push(line);
    }
    return out;
  }

  function imageSrcs(items) {
    var srcs = [];
    var seen = {};
    var i;
    var j;
    for (i = 0; i < (items || []).length; i++) {
      var cards = (items[i] && items[i].cards) || [];
      for (j = 0; j < cards.length; j++) {
        var src = cards[j] && cards[j].kind === 'image' ? cards[j].image : '';
        if (src && !seen[src]) { seen[src] = true; srcs.push(src); }
      }
    }
    return srcs;
  }

  function loadImages(srcs) {
    var jobs = [];
    var i;
    for (i = 0; i < srcs.length; i++) {
      (function (src) {
        jobs.push(new Promise(function (resolve) {
          var img = new win.Image();
          img.onload = function () { resolve({ src: src, img: img }); };
          img.onerror = function () { resolve({ src: src, img: null }); };
          img.src = src;
        }));
      })(srcs[i]);
    }
    return Promise.all(jobs).then(function (list) {
      var map = {};
      var k;
      for (k = 0; k < list.length; k++) { map[list[k].src] = list[k].img; }
      return map;
    });
  }

  /* 一次 layout：算出每一行文字的基线位置与总高，渲染时再按页裁。 */
  function layoutSession(sess, items, imgs) {
    var m = measureCtx();
    var ops = [];
    var pad = PNG_PAD;
    var W = PNG_W;
    var contentX = pad + 62;
    var contentW = W - pad * 2 - 62;

    function put(str, x, y, size, weight, color) {
      ops.push({ k: 't', s: str, x: x, y: y, f: cfont(size, weight), c: color, a: 'left' });
    }

    function putRight(str, xRight, y, size, weight, color) {
      ops.push({ k: 't', s: str, x: xRight, y: y, f: cfont(size, weight), c: color, a: 'right' });
    }

    function para(str, x, y, size, weight, color, maxW, lh) {
      m.font = cfont(size, weight);
      var lines = wrapText(m, str, maxW);
      var i;
      for (i = 0; i < lines.length; i++) {
        put(lines[i], x, y + i * lh, size, weight, color);
      }
      return lines.length * lh;
    }

    function hair(y) {
      ops.push({ k: 'l', x1: pad, y1: y, x2: W - pad, y2: y, c: C.hair, w: 1 });
    }

    function cardBlock(card, x, y, w) {
      if (!card) { return 0; }
      if (card.kind === 'tarot') {
        var kw = card.side === 'reversed' ? (card.reversed || '') : (card.upright || '');
        m.font = cfont(12.5, 400);
        var kwLines = kw ? wrapText(m, kw, w - 32) : [];
        var h = 14 + 26 + (kwLines.length ? 8 + kwLines.length * 20 : 0) + 14;
        ops.push({ k: 'r', x: x, y: y, w: w, h: h, c: C.hair });
        put(card.name || '', x + 16, y + 14, 16.5, 400, C.ink);
        putRight(card.side === 'reversed' ? '逆位' : '正位', x + w - 16, y + 17, 11, 400, C.mute);
        var i;
        for (i = 0; i < kwLines.length; i++) {
          put(kwLines[i], x + 16, y + 14 + 26 + 8 + i * 20, 12.5, 400, C.mute);
        }
        return h + 12;
      }
      if (card.kind === 'gift') {
        m.font = cfont(13, 400);
        var mLines = card.meaning ? wrapText(m, card.meaning, w - 32) : [];
        var gh = 14 + 26 + (mLines.length ? 8 + mLines.length * 21 : 0) + 14;
        ops.push({ k: 'r', x: x, y: y, w: w, h: gh, c: C.hair });
        put(card.name || '礼物', x + 16, y + 14, 16.5, 400, C.ink);
        var j;
        for (j = 0; j < mLines.length; j++) {
          put(mLines[j], x + 16, y + 14 + 26 + 8 + j * 21, 13, 400, C.mute);
        }
        return gh + 12;
      }
      if (card.kind === 'image') {
        var img = imgs[card.image];
        if (img && img.width) {
          var iw = Math.min(300, w);
          var ih = Math.round(iw * img.height / img.width);
          ops.push({ k: 'i', img: img, x: x, y: y, w: iw, h: ih });
          ops.push({ k: 'r', x: x, y: y, w: iw, h: ih, c: C.hair });
          return ih + 14;
        }
        put('（一张图片，没有读出来）', x, y, 12.5, 400, C.mute);
        return 26;
      }
      /* 字卡：左侧一根细线，像板上的落字 */
      m.font = cfont(16, 400);
      var lines = wrapText(m, card.text || '', w - 20);
      var th = lines.length * 25;
      ops.push({ k: 'l', x1: x + 1, y1: y + 3, x2: x + 1, y2: y + th - 3, c: C.hair, w: 1 });
      var k;
      for (k = 0; k < lines.length; k++) {
        put(lines[k], x + 14, y + k * 25, 16, 400, C.ink);
      }
      return th + 12;
    }

    /* 抬头 */
    var y = pad;
    put('低语 · 传讯字卡', pad, y, 12.5, 400, C.mute);
    y += 30;
    put('No.' + (sess.no || '----'), pad, y, 32, 300, C.ink);
    y += 46;

    /* 抬头信息分两行：连结对象单独一行（名字最长 20 字，和日期挤一行会出界），
       第二行是时间 / 段数 / 牌堆名；两行都按版心宽度折。 */
    var nameBit = sess.recipient ? '连结 · ' + sess.recipient : '';
    var timeBit = spanText(sess);
    var restBits = [];
    if (timeBit) { restBits.push(timeBit); }
    restBits.push(items.length + ' 段');
    if (sess.decks && sess.decks.length) { restBits.push('牌堆 · ' + sess.decks.join('、')); }

    if (nameBit) {
      y += para(nameBit, pad, y, 12.5, 400, C.mute, W - pad * 2, 20);
      y += 4;
    }
    y += para(restBits.join('　'), pad, y, 12, 400, C.mute, W - pad * 2, 20);
    y += 16;
    hair(y);
    y += 34;

    /* 正文 */
    var i;
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      put(hhmm(it.at || Date.now()), pad, y + 2, 11.5, 400, C.mute);
      if (it.who === 'me') {
        y += 22;
        y += para(it.text || '', contentX, y, 16.5, 400, C.ink, contentW, 29);
      } else {
        var cards = it.cards || [];
        y += 22;
        var j;
        for (j = 0; j < cards.length; j++) {
          y += cardBlock(cards[j], contentX, y, contentW);
        }
      }
      y += 26;
    }

    /* 页脚 */
    y += 6;
    hair(y);
    y += 22;
    put('本机随机生成 · 没有 AI · 不经过任何服务器', pad, y, 11.5, 400, C.mute);
    y += 20;
    put('导出 ' + stamp() + ' · WHISPER CARDS', pad, y, 11, 400, C.mute);

    return { ops: ops, height: Math.ceil(y + pad) };
  }

  function drawOps(ctx, ops) {
    var i;
    for (i = 0; i < ops.length; i++) {
      var o = ops[i];
      if (o.k === 't') {
        ctx.font = o.f;
        ctx.fillStyle = o.c;
        ctx.textAlign = o.a || 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(o.s, o.x, o.y);
      } else if (o.k === 'l') {
        ctx.beginPath();
        ctx.strokeStyle = o.c;
        ctx.lineWidth = o.w || 1;
        ctx.moveTo(o.x1, o.y1);
        ctx.lineTo(o.x2, o.y2);
        ctx.stroke();
      } else if (o.k === 'r') {
        ctx.beginPath();
        ctx.strokeStyle = o.c;
        ctx.lineWidth = 1;
        ctx.strokeRect(o.x + 0.5, o.y + 0.5, o.w - 1, o.h - 1);
      } else if (o.k === 'i' && o.img) {
        ctx.drawImage(o.img, o.x, o.y, o.w, o.h);
      }
    }
  }

  function renderPages(lay) {
    var total = lay.height;
    var pages = Math.max(1, Math.ceil(total / PNG_PAGE_H));
    var out = [];
    var p;
    for (p = 0; p < pages; p++) {
      var from = p * PNG_PAGE_H;
      var h = Math.min(PNG_PAGE_H, total - from);
      if (h < 1) { h = 1; }
      var cv = doc.createElement('canvas');
      cv.width = Math.round(PNG_W * PNG_DPR);
      cv.height = Math.round(h * PNG_DPR);
      var ctx = cv.getContext('2d');
      ctx.scale(PNG_DPR, PNG_DPR);
      ctx.fillStyle = C.paper;
      ctx.fillRect(0, 0, PNG_W, h);
      ctx.translate(0, -from);
      drawOps(ctx, lay.ops);
      if (pages > 1) {
        ctx.font = cfont(10.5, 400);
        ctx.fillStyle = C.mute;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText('第 ' + (p + 1) + ' / ' + pages + ' 张', PNG_W - PNG_PAD, from + h - 30);
      }
      out.push(cv);
    }
    return out;
  }

  /* ---------- 覆盖层（会话挑选 / 牌堆 / 长图 / 导入） ---------- */

  var ovCache = {};

  function overlay(key, title) {
    var hit = ovCache[key];
    if (hit) {
      hit.titleNode.textContent = title;
      hit.body.textContent = '';
      O.ui.openOv(hit.root);
      return hit;
    }
    var root = el('div', 'ov');
    root.hidden = true;
    var box = el('div', 'ovc');
    var top = el('div', 'ov-top');
    var titleNode = el('span', 'ov-ttl', title);
    top.appendChild(titleNode);
    top.appendChild(el('span', 'ov-sp'));
    var close = el('button', 'ov-tbtn', '收起');
    close.type = 'button';
    top.appendChild(close);
    box.appendChild(top);
    var body = el('div', 'bk-body');
    box.appendChild(body);
    root.appendChild(box);
    doc.body.appendChild(root);
    O.ui.bindEsc(root, function () { O.ui.closeOv(root); });
    close.addEventListener('click', function () { O.ui.closeOv(root); });
    var api = { root: root, body: body, titleNode: titleNode };
    ovCache[key] = api;
    O.ui.openOv(root);
    return api;
  }

  function btn(text, cls) {
    var b = el('button', cls || 'btn-ink bk-btn', text);
    b.type = 'button';
    return b;
  }

  function note(text, cls) { return el('p', cls || 'bk-note', text); }

  /* 会话挑选：一场一行，两个动作（JSON / 长图）。 */
  function openSessionPicker() {
    var ui = overlay('sessions', '导出会话');
    var body = ui.body;
    body.appendChild(note('选一场会话：存成 JSON 可以回灌，存成一张长图可以发给人看。'));
    var list = el('div', 'bk-list');
    body.appendChild(list);
    var status = note('', 'bk-fb');
    body.appendChild(status);

    var loading = note('正在读会话…', 'bk-note');
    list.appendChild(loading);

    function setStatus(text, bad) {
      status.textContent = text || '';
      status.className = 'bk-fb' + (bad ? ' bad' : '');
    }

    function act(row, label, fn) {
      var b = btn(label, 'bk-btn');
      b.addEventListener('click', function () {
        if (b.disabled) { return; }
        b.disabled = true;
        var old = b.textContent;
        b.textContent = '…';
        var p;
        try { p = fn(); } catch (e) { p = Promise.reject(e); }
        Promise.resolve(p).then(function (msg) {
          b.disabled = false;
          b.textContent = old;
          setStatus(msg || '好了');
        }, function (e) {
          b.disabled = false;
          b.textContent = old;
          setStatus((e && e.message) || '没有成功', true);
        });
      });
      row.appendChild(b);
      return b;
    }

    O.db.loadSessions().then(function (sessions) {
      list.textContent = '';
      var arr = (sessions || []).slice(0);
      if (!arr.length) {
        list.appendChild(note('还没有会话。完成一次会话并「送走」之后，它会出现在这里。'));
        return;
      }
      arr.sort(function (a, b) { return (b.startedAt || 0) - (a.startedAt || 0); });
      var i;
      for (i = 0; i < arr.length; i++) {
        (function (sess) {
          var row = el('div', 'bk-item');
          var l1 = el('div', 'bk-l1');
          l1.appendChild(el('b', null, 'No.' + sess.no));
          l1.appendChild(el('span', null, (sess.startedAt ? dayLabel(sess.startedAt) + ' ' + hhmm(sess.startedAt) : '') + ' · ' + (sess.msgCount || 0) + ' 段'));
          row.appendChild(l1);
          if (sess.recipient) { row.appendChild(el('div', 'bk-l2', '连结 · ' + sess.recipient)); }
          var acts = el('div', 'bk-acts');
          act(acts, '存 JSON', function () {
            return exportSession(sess.no).then(function () { return '已导出 No.' + sess.no + ' 的 JSON'; });
          });
          act(acts, '存长图', function () {
            return exportSessionPng(sess.no);
          });
          row.appendChild(acts);
          list.appendChild(row);
        })(arr[i]);
      }
    }, function () {
      list.textContent = '';
      list.appendChild(note('会话读不出来：本机存储可能不可用。重开一次页面再试。'));
    });
  }

  /* 长图：生成后不直接下载，先给一张可长按保存的预览——
     iOS 上 a[download] 经常只是把图片打开，预览反而更可靠。 */
  function openShotOverlay(sess, canvases) {
    var ui = overlay('shot', '长图 · No.' + sess.no);
    var body = ui.body;
    body.appendChild(note('长按图片可以存进相册；桌面上点「保存图片」直接下载。' +
      (canvases.length > 1 ? '这条会话太长，分成了 ' + canvases.length + ' 张。' : '')));
    var i;
    for (i = 0; i < canvases.length; i++) {
      (function (cv, idx) {
        var wrap = el('div', 'bk-shot');
        var img = doc.createElement('img');
        var url;
        if (cv.toBlob) {
          cv.toBlob(function (blob) {
            if (!blob) { return; }
            url = win.URL.createObjectURL(blob);
            img.src = url;
          }, 'image/png');
        } else {
          img.src = cv.toDataURL('image/png');
        }
        img.alt = 'No.' + sess.no + ' 的第 ' + (idx + 1) + ' 张长图';
        wrap.appendChild(img);
        var acts = el('div', 'bk-acts');
        var save = btn('保存图片', 'bk-btn');
        save.addEventListener('click', function () {
          var name = FILE_PREFIX + '-会话-' + sess.no + '-' + stamp() +
            (canvases.length > 1 ? '-' + (idx + 1) : '') + '.png';
          if (cv.toBlob) {
            cv.toBlob(function (blob) {
              if (blob) { downloadBlob(name, blob); }
            }, 'image/png');
          } else {
            var a = doc.createElement('a');
            a.href = cv.toDataURL('image/png');
            a.download = name;
            doc.body.appendChild(a);
            a.click();
            doc.body.removeChild(a);
          }
        });
        acts.appendChild(save);
        wrap.appendChild(acts);
        body.appendChild(wrap);
      })(canvases[i], i);
    }
  }

  function exportSessionPng(no) {
    return O.db.loadSessions().then(function (list) {
      var sess = findSession(list, no);
      if (!sess) { throw fail('这一场会话已经不在了。'); }
      return O.db.loadEvents(no).then(function (items) {
        var list2 = items || [];
        if (!list2.length) { throw fail('这一场还没有可以入图的内容。'); }
        return loadImages(imageSrcs(list2)).then(function (imgs) {
          var lay = layoutSession(sess, list2, imgs);
          openShotOverlay(sess, renderPages(lay));
          return '长图做好了';
        });
      });
    }, function () {
      throw fail('会话读不出来，长图没做成。');
    });
  }

  /* 牌堆：单堆或三堆。 */
  function openDeckPicker() {
    var ui = overlay('decks', '导出牌堆');
    var body = ui.body;
    body.appendChild(note('每一堆都能单独导出，也可以全部装一个包。自己新建的牌堆和内置三堆一样算。'));
    var list = el('div', 'bk-list');
    body.appendChild(list);
    var status = note('', 'bk-fb');
    body.appendChild(status);

    function setStatus(text, bad) {
      status.textContent = text || '';
      status.className = 'bk-fb' + (bad ? ' bad' : '');
    }

    function addRow(title, hint, keys) {
      var row = el('div', 'bk-item');
      var l1 = el('div', 'bk-l1');
      l1.appendChild(el('b', null, title));
      l1.appendChild(el('span', null, hint));
      row.appendChild(l1);
      var acts = el('div', 'bk-acts');
      var b = btn('导出', 'bk-btn');
      b.addEventListener('click', function () {
        if (b.disabled) { return; }
        b.disabled = true;
        exportDecks(keys).then(function (pack) {
          b.disabled = false;
          setStatus('已导出 ' + pack.counts.deckItems + ' 张');
        }, function (e) {
          b.disabled = false;
          setStatus((e && e.message) || '没有成功', true);
        });
      });
      acts.appendChild(b);
      row.appendChild(acts);
      list.appendChild(row);
    }

    list.appendChild(note('正在读牌堆…', 'bk-note'));
    O.decks.load().then(function () {
      list.textContent = '';
      /* 牌堆不是写死的三堆：用户可以在牌库页新建，键名是 deck_<时间戳>。
         这里一律以 meta() 为准，新堆自动出现在列表里。 */
      var meta = O.decks.meta();
      if (!meta.length) {
        list.appendChild(note('还没有牌堆。'));
        return;
      }
      var keys = [];
      var i;
      for (i = 0; i < meta.length; i++) {
        keys.push(meta[i].key);
        addRow(meta[i].name, meta[i].count + ' 张', [meta[i].key]);
      }
      if (meta.length > 1) {
        addRow('全部 ' + meta.length + ' 堆', '牌堆装一个包，会话不进去', keys);
      }
    }, function () {
      list.textContent = '';
      list.appendChild(note('牌堆读不出来：本机存储可能不可用。重开一次页面再试。'));
    });
  }

  /* 导入：选文件 → 看摘要 → 决定要不要连偏好一起恢复 → 执行。 */
  function openImport() {
    var ui = overlay('import', '导入备份');
    var body = ui.body;
    var pack = null;
    var wantPrefs = false;
    var busy = false;

    body.appendChild(note('导入只做加法：已有的会话按编号跳过，牌堆按内容去重追加，不会删掉本机现有的东西。'));

    var picker = el('div', 'bk-act-line');
    var choose = btn('选择备份文件', 'btn-ink bk-btn');
    picker.appendChild(choose);
    body.appendChild(picker);

    var input = doc.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.style.display = 'none';
    body.appendChild(input);

    var sum = el('div', 'bk-sum');
    sum.hidden = true;
    body.appendChild(sum);

    var opts = el('div', 'bk-opts');
    opts.hidden = true;
    var prefRow = el('div', 'bk-sw');
    var prefLabel = el('div', 'bk-sw__label');
    prefLabel.appendChild(doc.createTextNode('同时恢复偏好'));
    prefLabel.appendChild(el('small', null, '主题 / 声音 / 引擎参数会被备份里的值覆盖；当前会话号不动'));
    prefRow.appendChild(prefLabel);
    var prefSw = O.ui.switchCtl({ label: '同时恢复偏好', value: false, onChange: function (v) { wantPrefs = v; } });
    prefRow.appendChild(prefSw.node);
    opts.appendChild(prefRow);
    body.appendChild(opts);

    var go = btn('开始导入', 'btn-ink bk-btn');
    go.disabled = true;
    var acts = el('div', 'bk-act-line');
    acts.appendChild(go);
    body.appendChild(acts);

    var status = note('', 'bk-fb');
    body.appendChild(status);

    function setStatus(text, bad) {
      status.textContent = text || '';
      status.className = 'bk-fb' + (bad ? ' bad' : '');
    }

    function showSummary() {
      var s = packSummary(pack);
      sum.textContent = '';
      sum.hidden = false;
      var lines = [];
      lines.push('来源：' + (s.kind === 'session' ? '单场会话' : (s.kind === 'decks' ? '牌堆' : '全量备份')));
      if (s.exportedAt) { lines.push('导出时间：' + dayLabel(s.exportedAt) + ' ' + hhmm(s.exportedAt)); }
      lines.push('会话 ' + s.sessions + ' 场 · 消息 ' + s.messages + ' 段' + (s.deckItems ? ' · 牌堆 ' + s.deckItems + ' 张' : ''));
      if (s.deckNames.length) { lines.push('牌堆：' + s.deckNames.join('，')); }
      if (!s.hasPrefs) { lines.push('这份备份不含偏好。'); }
      var i;
      for (i = 0; i < lines.length; i++) { sum.appendChild(el('p', null, lines[i])); }
      opts.hidden = !s.hasPrefs;
      go.disabled = false;
    }

    choose.addEventListener('click', function () { input.click(); });

    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      input.value = '';
      if (!file) { return; }
      setStatus('正在读…');
      /* 注意：parse 抛错发生在「成功回调」里，必须用下一个 then(null, ...) 接，
         写成 then(ok, bad) 的话 bad 只接 readFile 的失败，坏文件会卡在"正在读…"。 */
      readFile(file).then(function (text) {
        pack = parse(text);
        showSummary();
        setStatus('读好了。确认后开始导入。');
      }).then(null, function (e) {
        pack = null;
        sum.hidden = true;
        opts.hidden = true;
        go.disabled = true;
        setStatus((e && e.message) || '文件读不出来。', true);
      });
    });

    go.addEventListener('click', function () {
      if (!pack || busy) { return; }
      busy = true;
      go.disabled = true;
      var old = go.textContent;
      go.textContent = '正在写入…';
      setStatus('');

      O.db.loadSessions().then(function (list) {
        var cur = { sessions: list || [], decks: O.decks.snapshot() || {} };
        var plan = planImport(pack, cur, { prefs: wantPrefs });
        return applyPlan(plan).then(function (res) {
          return { plan: plan, res: res };
        });
      }).then(function (r) {
        busy = false;
        go.disabled = false;
        go.textContent = old;
        var bits = [];
        bits.push('新增 ' + r.plan.sessions.length + ' 场会话');
        if (r.plan.skipped) { bits.push('跳过 ' + r.plan.skipped + ' 场已有的'); }
        if (r.plan.decks.added) { bits.push('牌堆新增 ' + r.plan.decks.added + ' 张'); }
        if (r.plan.decks.added === 0 && r.plan.decks.touched) { bits.push('牌堆没有新的可加'); }
        if (r.plan.prefs) { bits.push('偏好已恢复'); }
        setStatus(bits.join('；') + '。');
        pack = null;
        sum.hidden = true;
        opts.hidden = true;
        if (r.res && r.res.prefsChanged) { afterApply(true); } else { afterApply(false); }
      }, function (e) {
        busy = false;
        go.disabled = false;
        go.textContent = old;
        setStatus((e && e.message) || '没有写入完整，请重试。已经写进去的不会重复。', true);
      });
    });
  }

  /* 落盘：会话列表一次写，事件按场写，牌堆有变化才写，偏好显式才写。
     顺序上先会话后事件：中途失败时，星图至多多一场空会话，不会出现"有历史没会话"。 */
  function applyPlan(plan) {
    var prefsChanged = false;
    return O.db.loadSessions().then(function (list) {
      var all = (list || []).slice(0);
      var i;
      for (i = 0; i < plan.sessions.length; i++) { all.push(plan.sessions[i]); }
      return O.db.saveSessions(all);
    }).then(function () {
      var keys = Object.keys(plan.events || {});
      var chain = Promise.resolve(true);
      var i;
      for (i = 0; i < keys.length; i++) {
        (function (no) {
          chain = chain.then(function () {
            return O.db.saveEvents(no, plan.events[no] || []).then(function () { return true; }, function () { return false; });
          });
        })(keys[i]);
      }
      return chain;
    }).then(function () {
      var deckKeys = Object.keys(plan.decks.decks || {});
      if (!deckKeys.length) { return true; }
      return O.db.loadDecks().then(function (cur) {
        var next = cur && typeof cur === 'object' ? cur : {};
        var i;
        for (i = 0; i < deckKeys.length; i++) { next[deckKeys[i]] = plan.decks.decks[deckKeys[i]]; }
        return O.db.saveDecks(next);
      }, function () {
        return O.db.saveDecks(plan.decks.decks);
      });
    }).then(function () {
      if (!plan.prefs) { return true; }
      /* 恢复偏好但不能把当前会话号一起抹掉：sanitize 会把缺省的 session 补成空串，
         那样下次打开就找不到正在写的这场了。当前编号一律以本机为准。 */
      var cur = O.storage.prefs();
      if (cur && cur.session) { plan.prefs.session = cur.session; }
      O.storage.save(plan.prefs);
      prefsChanged = true;
      return true;
    }).then(function () {
      return { prefsChanged: prefsChanged };
    });
  }

  function afterApply(prefsChanged) {
    if (O.chat && O.chat.syncSessions) { O.chat.syncSessions(); }
    if (prefsChanged && O.app && O.app.applyPrefs) {
      O.app.applyPrefs(O.storage.prefs(), false);
    }
    var done = function () {
      if (O.app && O.app.renderSettings) { O.app.renderSettings(); }
    };
    if (O.decks && O.decks.load) { O.decks.load().then(done, done); } else { done(); }
  }

  O.backup = {
    APP: APP,
    SCHEMA: SCHEMA,
    buildAll: buildAll,
    buildSession: buildSession,
    buildDecks: buildDecks,
    parse: parse,
    packSummary: packSummary,
    planImport: planImport,
    exportAll: exportAll,
    exportSession: exportSession,
    exportSessionPng: exportSessionPng,
    exportDecks: exportDecks,
    openSessionPicker: openSessionPicker,
    openDeckPicker: openDeckPicker,
    openImport: openImport,
    /* 只给验收用：在 Node 里量长图版式，不依赖真实画布（chat.debug 同例）。 */
    _debug: {
      layoutSession: layoutSession,
      renderPages: renderPages,
      imageSrcs: imageSrcs,
      wrapText: wrapText
    }
  };
})(window);

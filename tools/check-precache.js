#!/usr/bin/env node
/* 预缓存一致性检查：index.html 引用的 css/js、manifest 的图标、sw.js 的清单三者必须对齐。
 * 用法：node tools/check-precache.js
 */
'use strict';

var fs = require('fs');
var path = require('path');

var ROOT = path.dirname(__dirname);
var APP = path.join(ROOT, 'app');
var problems = [];
var notes = [];

function read(p) { return fs.readFileSync(p, 'utf8'); }
function uniq(list) { return list.filter(function (v, i) { return list.indexOf(v) === i; }); }

var html = read(path.join(APP, 'index.html'));
var sw = read(path.join(APP, 'sw.js'));
var manifest = JSON.parse(read(path.join(APP, 'manifest.webmanifest')));

/* ---- 1. index.html 里真正加载的资源 ---- */
var cssRefs = [], jsRefs = [];
html.replace(/<link[^>]*rel="stylesheet"[^>]*>/g, function (tag) {
  var m = /href="([^"]+)"/.exec(tag);
  if (m) cssRefs.push(m[1]);
  return tag;
});
html.replace(/<script[^>]*src="([^"]+)"[^>]*>/g, function (_tag, src) {
  jsRefs.push(src);
  return _tag;
});
cssRefs = uniq(cssRefs);
jsRefs = uniq(jsRefs);

/* ---- 2. sw.js 的清单与缓存名 ---- */
var cacheName = (function () {
  var m = /var\s+CACHE\s*=\s*'([^']+)'/.exec(sw);
  return m ? m[1] : null;
})();
if (!cacheName) problems.push('sw.js 里找不到 var CACHE');
else if (!/^whisper-v\d+-\d{8}$/.test(cacheName)) {
  problems.push('缓存名不符合 whisper-v<整数>-<YYYYMMDD>：' + cacheName);
}

var precache = [];
(function () {
  var block = /var\s+PRECACHE\s*=\s*\[([\s\S]*?)\]/.exec(sw);
  if (!block) { problems.push('sw.js 里找不到 PRECACHE 数组'); return; }
  var re = /'([^']+)'/g, m;
  while ((m = re.exec(block[1]))) precache.push(m[1]);
})();
precache = uniq(precache);

/* ---- 3. 清单与 index.html 双向对齐 ---- */
cssRefs.forEach(function (h) {
  if (precache.indexOf(h) === -1) problems.push('index.html 加载但未预缓存：' + h);
});
jsRefs.forEach(function (h) {
  if (precache.indexOf(h) === -1) problems.push('index.html 加载但未预缓存：' + h);
});
precache.forEach(function (p) {
  if (/^\.\/(css|js)\//.test(p) && cssRefs.indexOf(p) === -1 && jsRefs.indexOf(p) === -1) {
    problems.push('预缓存里有、index.html 未加载（清单过期？）：' + p);
  }
});

/* ---- 4. 文件是否真的存在 ---- */
precache.forEach(function (p) {
  if (p === './') return;
  var f = path.join(APP, p.replace(/^\.\//, ''));
  if (!fs.existsSync(f)) problems.push('预缓存条目不存在于磁盘：' + p);
});

/* ---- 5. manifest ---- */
if (manifest.start_url !== './') problems.push('manifest.start_url 必须是 "./"，当前：' + manifest.start_url);
if (manifest.scope !== './') problems.push('manifest.scope 必须是 "./"，当前：' + manifest.scope);

var requiredSizes = ['192x192', '512x512'];
var iconFiles = [];
(manifest.icons || []).forEach(function (ic) {
  iconFiles.push(ic.src);
  var f = path.join(APP, ic.src.replace(/^\.\//, ''));
  if (!fs.existsSync(f)) problems.push('manifest 图标不存在：' + ic.src);
  if (precache.indexOf(ic.src) === -1) problems.push('manifest 图标未预缓存：' + ic.src);
});
requiredSizes.forEach(function (s) {
  var hit = (manifest.icons || []).some(function (ic) { return ic.sizes === s; });
  if (!hit) problems.push('manifest 缺少 ' + s + ' 图标');
});
if (!(manifest.icons || []).some(function (ic) { return /maskable/.test(ic.purpose || ''); })) {
  problems.push('manifest 缺少 purpose: maskable 的图标');
}

/* ---- 6. apple-touch-icon 链接可解析 ---- */
var appleHref = (function () {
  var m = /<link[^>]*rel="apple-touch-icon"[^>]*href="([^"]+)"/.exec(html);
  return m ? m[1] : null;
})();
if (!appleHref) problems.push('index.html 缺少 apple-touch-icon');
else {
  var f = path.join(APP, appleHref.replace(/^\.\//, ''));
  if (!fs.existsSync(f)) problems.push('apple-touch-icon 文件不存在：' + appleHref);
  if (precache.indexOf(appleHref) === -1) problems.push('apple-touch-icon 未预缓存：' + appleHref);
}

/* ---- 报告 ---- */
notes.push('css 引用 ' + cssRefs.length + ' 个 / script 引用 ' + jsRefs.length + ' 个');
notes.push('预缓存条目 ' + precache.length + ' 个，缓存名 ' + cacheName);

notes.forEach(function (n) { console.log('  ' + n); });
if (problems.length) {
  console.error('\nFAIL —— ' + problems.length + ' 个问题：');
  problems.forEach(function (p) { console.error('  - ' + p); });
  process.exit(1);
}
console.log('\nPRECACHE OK');

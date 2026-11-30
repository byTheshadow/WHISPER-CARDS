#!/usr/bin/env node
/* 把 app/ 打成单个 HTML：双击即用，不依赖目录结构。
 * 用法：node tools/build-single-file.js [输出路径]
 * 只做内联，不改任何业务代码；SW / manifest 在单文件版里没有意义，直接去掉。
 */
'use strict';

var fs = require('fs');
var path = require('path');

var ROOT = path.dirname(__dirname);
var APP = path.join(ROOT, 'app');
var OUT = process.argv[2] || path.join(ROOT, 'dist', 'whisper-cards-single.html');

function read(rel) {
  return fs.readFileSync(path.join(APP, rel), 'utf8');
}

function stripBom(s) { return s.replace(/^\uFEFF/, ''); }

var html = read('index.html');
var inlined = { css: 0, js: 0 };
var problems = [];

/* 1. 样式表 → <style>（保持原顺序） */
html = html.replace(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, function (tag, href) {
  var src = stripBom(read(href.replace(/^\.\//, '')));
  if (/<\/style/i.test(src)) problems.push('CSS 里出现 </style>：' + href);
  inlined.css++;
  return '<style>\n/* ' + href + ' */\n' + src + '\n</style>';
});

/* 2. 脚本 → <script>（保持原顺序，且不能提前闭合） */
html = html.replace(/<script\s+src="([^"]+)"\s*><\/script>/g, function (tag, src) {
  var code = stripBom(read(src.replace(/^\.\//, '')));
  if (/<\/script/i.test(code)) problems.push('JS 里出现 </script：' + src);
  if (/<!--/.test(code)) problems.push('JS 里出现 <!--：' + src);
  inlined.js++;
  return '<script>\n/* ' + src + ' */\n' + code + '\n</script>';
});

/* 3. 单文件版没有 manifest / SW / 主屏图标 */
html = html
  .replace(/<link[^>]*rel="manifest"[^>]*>\s*/g, '')
  .replace(/<link[^>]*rel="apple-touch-icon"[^>]*>\s*/g, '')
  .replace(/<meta name="apple-mobile-web-app-[^"]*"[^>]*>\s*/g, '')
  .replace(/<meta name="mobile-web-app-capable"[^>]*>\s*/g, '');

/* 4. 还剩外链就是没打干净 */
var leftovers = html.match(/<(?:script|link)[^>]+(?:src|href)="\.\/[^"]+"/g) || [];
leftovers.forEach(function (l) { problems.push('仍有外链：' + l); });

if (problems.length) {
  console.error('FAIL：');
  problems.forEach(function (p) { console.error('  - ' + p); });
  process.exit(1);
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html, 'utf8');

var kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(0);
console.log('css 内联 ' + inlined.css + ' 个，js 内联 ' + inlined.js + ' 个');
console.log('输出 ' + OUT + '（' + kb + ' KB）');

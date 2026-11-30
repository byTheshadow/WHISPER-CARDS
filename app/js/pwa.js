/* 低语 · 传讯字卡 —— PWA 收尾：SW 注册 + 存储持久化 + 安卓壳适配
 * 只在 http(s) 下工作；file:// 与容器里注册失败都静默，不影响 app/ 正常跑。
 */
(function () {
  'use strict';

  var httpish = location.protocol === 'http:' || location.protocol === 'https:';
  if (!httpish) return;

  /* 安卓壳：资产已在 APK 里，SW 只会让升级后继续吃旧缓存，所以不注册 */
  var embedded = location.hostname === 'appassets.androidplatform.net';

  /* 存储持久化：一次，失败不提示。放在首次交互或 2.5s 后，成功率更高。 */
  var asked = false;
  function askPersist() {
    if (asked) return;
    asked = true;
    try {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        var p = navigator.storage.persist();
        if (p && typeof p.catch === 'function') p.catch(function () {});
      }
    } catch (e) { /* 忽略 */ }
  }
  window.addEventListener('pointerdown', askPersist, { once: true, passive: true });
  setTimeout(askPersist, 2500);

  /* 安卓返回键：不在 chat 页就先切回去，已经在 chat 了才由壳退出 */
  window.__whisperBack = function () {
    try {
      var cur = document.querySelector('.page:not([hidden])');
      var name = cur ? cur.getAttribute('data-page') : '';
      if (name && name !== 'chat' && window.Oracle && typeof window.Oracle.showPage === 'function') {
        window.Oracle.showPage('chat');
        return true;
      }
    } catch (e) { /* 忽略 */ }
    return false;
  };

  if (embedded) return;
  if (!('serviceWorker' in navigator)) return;

  try {
    var reg = navigator.serviceWorker.register('./sw.js', { scope: './' });
    if (reg && typeof reg.catch === 'function') reg.catch(function () {});
  } catch (e) { /* 静默 */ }
})();

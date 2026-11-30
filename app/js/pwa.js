/* 低语 · 传讯字卡 —— PWA 收尾：SW 注册 + 存储持久化
 * 只在 http(s) 下工作；file:// 与容器里注册失败都静默，不影响 app/ 正常跑。
 */
(function () {
  'use strict';

  var httpish = location.protocol === 'http:' || location.protocol === 'https:';
  if (!httpish) return;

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

  if (!('serviceWorker' in navigator)) return;

  try {
    var reg = navigator.serviceWorker.register('./sw.js', { scope: './' });
    if (reg && typeof reg.catch === 'function') reg.catch(function () {});
  } catch (e) { /* 静默 */ }
})();

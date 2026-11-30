# 低语 · 传讯字卡 / WHISPER CARDS

一块会回话的板。

你写下想说的话，放到板上，递出去；对面用你自己导入的字卡、塔罗、礼物卡，一张一张拼出回应。

## 它是什么

- **纯前端、离线可跑**：`app/` 双击 `index.html` 就能用，不需要构建、不需要服务器
- **对面没有 AI**：每一次落卡都来自本机随机（`crypto` + 拒绝采样），没有语义判断，意义由你自己赋予
- **数据只在这台设备上**：IndexedDB 优先，打不开就降到 `localStorage`，再不行进内存——界面会如实写出当前存在哪里
- **零外链、零音频文件**：没有网络请求；音效全部是 Web Audio 现场合成

## 打开

直接双击 `app/index.html`。

`file://` 下第一次打开 IndexedDB 可能需要十几秒（会先降级到 `localStorage`，恢复后一次性搬回去）。用任意静态服务器打开也行，行为一致。

## 目录

```
app/index.html      唯一入口；四个 .page：chat / settings / decks / starmap
app/manifest.webmanifest  PWA 清单
app/sw.js           Service Worker：版本化预缓存（清单与 index.html 必须一致）
app/icons/          图标：192 / 512 / maskable 512 / apple-touch-icon 180
app/css/            theme（变量）→ base（骨骼/纸面/控件）→ anim → 各页面样式 → 礼物卡 / 仪式 / 引导 / 备份
app/js/             按依赖顺序加载：
                    rng → starfield → candle → storage → db → deck-builtin →
                    gift-icons → gift-card → engine → chat → ui → sfx → decks →
                    rite → guide → settings → backup → starmap → app → pwa
tools/              gen-icons.py（生成图标）、check-precache.js（清单一致性检查）
_原型参考/          星图与背景的视觉原型 html：只作参考，不被 app/ 引用，不发布
```

几个关键的：

| 文件 | 职责 |
|---|---|
| `engine.js` | 回合引擎（纯逻辑，不碰 DOM、不读系统时钟） |
| `chat.js` | 对话页：板面交互、时间线播放、落卡/撤回/显影动效、历史落库与恢复 |
| `db.js` | IndexedDB 封装（20s 超时降级、降级期数据回搬） |
| `backup.js` | 导出 / 导入：带版本号的 JSON 包、单场 PNG 长图、牌堆包 |
| `deck-builtin.js` | 内置 40 张字卡 / 16 张特殊卡 / 78 张塔罗 |

## 离开与回来

时间线按真实时间走，不按"你看了多久"。

- 切出去接电话、锁屏、关掉标签页，对面不会跟着停笔：回来时这段时间该落的卡已经落完，
  直接摆成"刚写完"的样子，不重播动画、不补音效；
- 离开超过一分钟，板上浮一行小字「离开 12 分钟 · 对面写完了这一段」，几秒后淡出，不进历史；
- 万一进程被系统杀掉，重开也能接上：这一轮的时间线存在 `rt:<会话号>`，重开时按墙钟结算一次；
  超过 6 小时的存档直接丢弃——昨天的一段话不该在今天的板上突然冒出来。

## 备份

设置 → 数据，四件事：

- **导出备份**：会话 + 每场历史 + 偏好 + 三堆牌，装进一个 `schema: 1` 的 JSON 包；
- **导出会话**：挑一场存 JSON（可回灌），或存成一张 PNG 长图（可以发给人看）；
- **导出牌堆**：内置三堆和自己新建的牌堆都算；每一堆单独一个包，或全部装一个包；
- **导入备份**：会话按 No 跳过、牌堆按内容去重追加、偏好要手动打开开关才会覆盖，
  **当前会话号永远不动**——恢复设置不该把正在写的那一场换掉。

重复导入同一份包不会翻倍。包的结构与合并规则见工作区根的 `WHISPER-CARDS-交付形态与分发方案.md` §11。

## 词表

这套产品里不用「AI / 算法 / 预测」这些词：

**连接**（开场）· **显影**（按住看清历史；也是落卡动效的名字）· **落卡**（对面写出一张）· **送走**（结束这一次会话）

## 安装（PWA）

- 线上用 GitHub Pages（https）。浏览器打开后「加到主屏 / 安装」即可，装完无地址栏、断网可开；
- **两套存储**：主屏 App 与浏览器各有一份 IndexedDB / localStorage，互不相通。先在浏览器里试、
  再安装，打开是空的——这是浏览器的规矩，不是数据丢了。要带走就用「导出备份 → 导入备份」；
- **iOS 删掉主屏图标 = 清空这份数据**（Safari 那份还在，但不是同一份）；
- 更新不发通知：新版本下次冷启动才接管，旧版本写完的字不会被打断；
- 改了 `app/` 里的文件，记得同步 `app/sw.js` 的 `PRECACHE` 和版本号，然后跑
  `node tools/check-precache.js`。

## 安装（Android）

`android/` 是一个 WebView 壳，构建时把 `app/` 整个拷进 assets，用 `WebViewAssetLoader`
以 `https://appassets.androidplatform.net` 提供——离线可用、不需要任何网络权限。

- 构建在 GitHub Actions 里做（`.github/workflows/android.yml`），产物在 Actions 的 `whisper-apk`；
- 壳里**不注册 Service Worker**（资产就在包里，SW 只会让升级后吃旧缓存）；
- 返回键：不在 chat 页先切回 chat，已在 chat 才退出；
- 签名密钥不进仓库：CI 从 `ANDROID_KEYSTORE_B64` / `ANDROID_KEYSTORE_PASSWORD` / `ANDROID_KEY_ALIAS` 三个 secret 读；
  没有 secret 时退回 debug 签名，只能验证构建，不能覆盖升级；
- 版本号改 `android/version.properties`。

## 单文件版

`node tools/build-single-file.js` → `dist/whisper-cards-single.html`，一个文件双击就能用。

- 内联全部 css / js，零外链；没有 manifest、没有 Service Worker；
- `file://` 下 IndexedDB 可能不可用，会降到 `localStorage` 或内存（界面会写明当前存在哪）；
- 「加到主屏」在单文件里不可用，需要那个能力就用 PWA 或 APK。

## 兼容性

- 目标容器：PWA（GitHub Pages，https）为主；`file://` 仍可直接打开，但没有 Service Worker
- 基线 Chrome 61：不用 `?.` / `??` / flex `gap` / `inset` 简写 / `clamp` / `:is()` / `:has()` / `type="module"`
- **真机（iOS / Android）与 Chrome 61 均未实测**

## 状态

对话 / 引擎 / 牌库 / 设置 / 星图 / 会话回放 / 音效 / 落卡动效 / 显影 / 送走 / 本地持久化已完成；
**导出与备份（JSON 包 + 单场长图 + 导入恢复）已完成**（2026-11-30）；
**PWA（manifest / 图标 / 预缓存 SW / 注册 / 存储持久化）已完成**（2026-11-30）。

真机安装、断网、更新尚未实测；APK 与单文件版是后续阶段，见交付方案 §10。
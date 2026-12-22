# twitch去广告（Twitch AdBlock）

![version](https://img.shields.io/badge/version-1.0.1-9147ff)
![license](https://img.shields.io/badge/license-MIT-green)

一个面向 Tampermonkey / Violentmonkey 的 Twitch 去广告脚本：既清理页面广告位、推广弹窗与广告网络请求，也处理**直播和点播视频流里的插播广告**。

- 安装 / 自动更新地址（GitHub raw）：  
  `https://raw.githubusercontent.com/StayAlivez/Web-scripts/main/twitch/twitch-adblock.user.js`
- GreasyFork 页面：  
  `https://greasyfork.org/zh-CN/scripts/508342`
- 反馈 / Issue：  
  `https://github.com/StayAlivez/Web-scripts/issues`

> 请只保留**一个** Twitch 去广告脚本处于启用状态。多个换流引擎会互相抢占播放器控制权，导致黑屏、卡缓冲或脚本互相停用。

---

## 功能

| 广告类型 | 处理方式 | 由哪一层负责 |
| --- | --- | --- |
| 直播前贴片 / 中插广告（SSAI、CSAI） | 在播放器 Worker 内识别 `m3u8` 的广告标记，改用 `popout/site/mobile_web/embed/autoplay` 等备份 `playerType` 申请干净播放列表并换流；全部备份都带广告时剥离广告段 | 内嵌 TwitchAdSolutions vaft 引擎 |
| 点播（VOD）/ 精彩集锦中的广告 | vaft 的 `DisableVodAdBlock` 逻辑阻止客户端广告请求 | vaft 引擎 |
| 视频广告倒计时 / 覆盖层、`stream-display-ad` 等页面广告位 | CSS 隐藏 + DOM 清理 | 页面层（本仓库） |
| 推广 / 免费试用 / 升级 Turbo 的自动弹窗 | 仅匹配明确的促销弹窗后点击关闭；含密码/邮箱输入框的对话框绝不处理 | 页面层（本仓库） |
| 广告网络请求 | `fetch` / `XMLHttpRequest` / `sendBeacon` 对明确的广告域名直接短路（返回 204 空响应） | 页面层（本仓库） |
| 换流失败时漏出的广告画面 | 检测广告指示器后自动静音并尝试点击 “Skip ad”，广告结束后恢复原静音状态 | 页面层（本仓库） |
| 其他去广告脚本 / 旧版脚本误拦 `assets.twitch.tv` | 不拦截 Twitch 自身静态资源、`gql.twitch.tv`、`usher.ttvnw.net`、`video-weaver` 播放链路 | — |

## 为什么选当前实现（时效性说明）

Twitch 的直播广告主要走 **SSAI（服务端广告拼接）**：广告片直接编进 HLS 播放列表，与直播片段同域同 CDN。普通的“屏蔽广告请求”或“隐藏 DOM”无法去掉这类广告，必须**在播放列表进入播放器前换成干净流**；而 Twitch 的投放策略、广告标记与可用备份 `playerType` 会持续变化，所以不能照搬很早以前的脚本。

本脚本的换流引擎来自持续维护的 [TwitchAdSolutions](https://github.com/ryanbr/TwitchAdSolutions)：

- 上游版本：`vaft v68.5.144`，对应上游提交 `1d1fb240`（**2026-12-18**）。
- 上游许可：MIT（`ryanbr/TwitchAdSolutions`，源自 `pixeltris/TwitchAdSolutions` 与 `cleanlock/VideoAdBlockForTwitch` 的社区成果）。
- 上游近期仍在针对 Twitch 变更迭代（2026-12 的提交涉及备份 `playerType`、广告 pod 长度、签名/登录态备份令牌、广告结束判定等）。
- 本脚本没有采用“拦截 `assets.twitch.tv` 全部请求”这类旧思路——那会连页面字体、图片与脚本一起拦掉，导致页面异常，且对直播插播广告无效。

上游一旦失效，最省事的做法是把 `twitch-adblock.user.js` 里的 vaft 引擎整段替换为新版 `vaft.user.js` 主体；升级后请重新做一次页面冒烟测试（见“开发与验证”）。

## 安装与更新

1. 在 Chrome / Edge 安装 [Tampermonkey](https://www.tampermonkey.net/) 或 Violentmonkey。Chrome Manifest V3 下请到 `chrome://extensions` 为脚本管理器打开“允许用户脚本 / Allow user scripts”。
2. 打开上面的 GitHub raw 地址或 GreasyFork 页面安装脚本。
3. 打开 `https://www.twitch.tv/`，按 `F12` 在 Console 中应能看到：
   - `[twitch去广告·页面层] 页面广告清理层已加载……`
   - `[AD DEBUG] TwitchAdSolutions vaft v230 loading`
   - `[AD DEBUG] Worker intercepted — injecting ad-block hooks`
4. 自动更新（GitHub 是唯一源头）：
   - **从 GitHub 直装**：脚本头中的 `@updateURL` / `@downloadURL` 指向 GitHub raw：
     `https://raw.githubusercontent.com/StayAlivez/Web-scripts/main/twitch/twitch-adblock.user.js`
     脚本管理器按该地址检查新版本；更新仓库里的 `twitch/twitch-adblock.user.js` 并提升 `@version`、推送即可。
   - **从 GreasyFork 安装**：按 GreasyFork 的平台规则（[脚本改写说明](https://greasyfork.org/zh-CN/help/rewriting)），GreasyFork 会在分发脚本时把 `@updateURL` / `@downloadURL` 强制改写为 `update.greasyfork.org`，无法在 GreasyFork 分发的代码里保留 GitHub 更新链接。
   - 因此 GreasyFork 脚本的“**源代码同步**”已设置为上面的 GitHub raw 地址、同步方式为“自动”：GitHub 上 `@version` 递增后，GreasyFork 会自动拉取并发布同一版本；GreasyFork 用户通过 GreasyFork 更新，GitHub 直装用户直接走 GitHub 更新。需要在推送后立即同步时，可在 GreasyFork 管理页配置 Webhook 并在 GitHub 仓库 Settings → Webhooks 添加对应推送地址。

> 国内访问 raw.githubusercontent.com 需要代理时，请在浏览器或脚本管理器的请求层配置代理；脚本本身不内置任何代理地址，也不发起额外网络请求。

## 配置

在 Twitch 页面按 `F12` 打开 Console，执行对应语句后刷新页面。

### 页面层（本仓库新增）

| 键（`localStorage`） | 默认 | 作用 |
| --- | --- | --- |
| `twitchAdBlockExtra_disable` | `false` | 设为 `true` 关闭页面层（广告请求拦截 / DOM 清理 / 弹窗关闭 / 静音兜底），只保留 vaft 视频流引擎 |
| `twitchAdBlockExtra_muteAds` | `true` | 设为 `false` 关闭“漏网广告自动静音 + 自动跳过”兜底 |
| `twitchAdBlockExtra_log` | `false` | 设为 `true` 打开页面层调试日志 |

```js
localStorage.setItem('twitchAdBlockExtra_muteAds', 'false'); // 关闭静音兜底
localStorage.setItem('twitchAdBlockExtra_log', 'true');      // 打开页面层日志
```

### vaft 引擎常用项

| 键（`localStorage`） | 默认 | 作用 |
| --- | --- | --- |
| `twitchAdSolutions_playerType` | `popout` | 页面主令牌请求使用的 `playerType` |
| `twitchAdSolutions_pinBackupPlayerType` | `true` | 记住上次成功的备份 `playerType`，下次广告时优先使用 |
| `twitchAdSolutions_reloadPlayerAfterAd` | `true` | 广告结束后重载播放器以恢复直播延迟（更稳但略慢） |
| `twitchAdSolutions_reloadCooldownSeconds` | `30` | 广告结束后重载的最小间隔（秒） |
| `twitchAdSolutions_hideAdOverlay` | 未设置 | 设为 `true` 隐藏 “Blocking ads” 提示条 |
| `twitchAdSolutions_disableVodAdBlock` | `false` | 设为 `true` 关闭 VOD 广告请求拦截 |
| `twitchAdSolutions_backupTokensSignedOut` | `true` | 备份流令牌使用匿名请求（上游 68.5.126 起的默认策略） |

完整可调项见 `twitch-adblock.user.js` 内 vaft 的 `declareOptions()` 注释。

## 已知限制

- Twitch 的 SSAI 广告无法像普通网络请求一样“删除请求”，只能换流绕过或剥离广告段。社区方案都存在代价：换流瞬间可能黑屏/卡缓冲/画质短暂下降；广告结束后可能要重载播放器追回直播进度。
- 如果所有备份 `playerType` 都返回带广告的流，脚本会尽量剥离广告段（观众看到黑屏/占位而不是广告）；Twitch 改版时个别广告可能漏出，此时页面层的静音兜底会降低影响，但无法保证 100% 无广告。
- 只支持浏览器端；移动端 Twitch App 不适用本脚本。
- 不建议与其他 Twitch 去广告扩展/脚本（如 TTV LOL、其他 vaft 变体）同时开启。

## 开发与验证

- 仓库内 `twitch/twitch-adblock.user.js` 是唯一发布产物（约 0.5 MB，远低于 GreasyFork 的 3 MB 代码上限，无需压缩）。
- 结构：脚本头元数据 → 页面层（自研）→ vaft v68.5.144 引擎（原样内嵌，MIT）。
- 语法检查：`node --check twitch/twitch-adblock.user.js`。
- 页面层逻辑可通过无头 Chrome + CDP 注入脚本验证；本次制作时的验证结果（v1.0.1）：
  - Chrome 159 无头 + 本地代理 `127.0.0.1:7897`，注入脚本访问 `https://www.twitch.tv/` 与直播频道页 `https://www.twitch.tv/fubgun`（约 26–45 秒）：vaft v230 加载、Worker 拦截、直播会话建立，无脚本异常；视频正常播放。
  - 本地测试页：广告域 `fetch` 返回 204（含 `edge.ads.twitch.tv` 与 `paets.advertising.amazon.dev`）、`XMLHttpRequest` 模拟 204、`sendBeacon` 返回已发送的假结果；正常 URL 请求不受影响；广告元素被隐藏而普通元素正常；促销弹窗被关闭；含密码输入框的对话框不会被关闭；嵌套 iframe 中的页面层不会重复运行。
- 版本记录：`v1.0.0` 首个重写版本；`v1.0.1` 页面层只运行在顶层/官方嵌入上下文，补充拦截 `*.paets.advertising.amazon.dev` 广告 API 域，修正被拦截 `fetch` 返回 204 时的空响应构造。
- 若 Twitch 改版导致失效：先查看 Console 中 `[AD DEBUG]` 日志；上游有新版时按上文替换引擎；页面选择器变化时只需要更新 `twitch-adblock.user.js` 中的页面层选择器并升版本。

## 目录

```
twitch/
├─ twitch-adblock.user.js   # 发布脚本（GitHub raw / GreasyFork 同步）
├─ LICENSE                  # MIT（本项目 + TwitchAdSolutions）
└─ README.md
```

## 许可与致谢

- 页面层与本仓库代码：MIT，© 2026 alive。
- 视频流换流引擎：[TwitchAdSolutions](https://github.com/ryanbr/TwitchAdSolutions) `vaft v68.5.144`，© 2020-present TwitchAdSolutions Contributors，MIT；原始项目为 `pixeltris/TwitchAdSolutions`，并包含 `cleanlock/VideoAdBlockForTwitch` 等社区贡献。
- 完整 MIT 许可文本见 [LICENSE](https://github.com/StayAlivez/Web-scripts/blob/main/twitch/LICENSE)。

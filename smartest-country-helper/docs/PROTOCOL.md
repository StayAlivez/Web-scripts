# Smartest Country 协议与实现笔记（2026-12-22 版）

站点在 2026-12-20 ~ 12-21 进行了一次大改版（`app.js` 从 22 KB 变为 134 KB）。本文件记录新版协议、题型、反作弊点，以及本项目的应对方式，便于以后站点再变时快速维护。

## 1. 对局连接（新版为常驻 WebSocket）

```
wss://smartestcountry.com/ws?lang=<lang>[&mode=<mode>][&c=3]
```

- 页面加载时 `open()` 就会连上并保持，**不再**是旧版的 `POST /api/join` + `/ws?id=...`。
- `mode`：不传 = 综合知识（general）；`sports` / `history` / `math` / `flags` / `shapes` / `capitals`。
- 页面可选 `adv=1`（高级模式，综合/国旗/轮廓）与 `rnd`（随机分类，前端本地状态）。
- 语言：`en es pt fr de tr ru ar hi id ja ko it zh zt pl sr hr th fa uk vi mn`（`zh` 简体，`zt` 繁体）。

### 消息流程

| 方向 | 消息 | 说明 |
|---|---|---|
| S→C | `hi` | 连接问候：`cc`（服务器判定的国家）、`board`（排行榜）、`tk`（Turnstile sitekey）、`pg`（是否支持 ping）、`online` 等 |
| C→S | `play` | 入队：`{type:'play', seen:'id1,id2,...'}`；`seen` 是最近做过的题号（新版页面最多 2000 个） |
| S→C | `waiting` | 已入队 |
| S→C | `rdy` | 即将开赛，询问客户端是否在场 |
| C→S | `go` / `nogo` | 在场则 `go`，否则 `nogo`（离开队列） |
| S→C | `start` | `{you:{cc,r}, opp:{cc,kind:'live'|'bot'|'ghost',...}, n:5, in:3200, rs}` |
| S→C | `q` | 题目（见下） |
| C→S | `a` | 作答：`{type:'a', i, c, ms, f?}`；`i` 题号，`c` 选项下标，`ms` 用时，`f` 反作弊标记 |
| S→C | `r` | 公布：`{i, correct, you:{c,pts,score}, opp:{c,pts,score}}` |
| S→C | `oa` | 对手已作答 |
| S→C | `sup` | 服务器确认页面是否还在（有人超时未答时）→ 客户端回 `{type:'here'}` |
| S→C | `end` | 结算：`{result, you:{score,correct,cc}, opp:{...}, n, ...}`；同一连接可立刻再发 `play` 开下一局 |
| C→S | `?` | ping，服务器回文本 `!` |
| C→S | `cancel` / `bye` / `hid` | 离队 / 离开对局 / 页面可见性 |

`/api/me` 仍存在（返回 `{cc, tk}`），国家由服务器按出口 IP 判定；`?cc=` 等开发参数在正式服被忽略（新版把 `cc/who/rate` 标为 "Local development only (the live site ignores them)"）。

## 2. 题目格式（`type:"q"`）

```jsonc
// 知识题（文字）
{"kind":"text","id":"geo1056","cat":"geography","text":"...","choices":[{"t":"..."}],"i":0,"n":5,"ms":10000,"watch":true}
// 看旗选国名 / 看国名选旗
{"kind":"flag","id":"flag:py","flag":"py","choices":[{"cc":"rs"},{"cc":"tr"},{"cc":"py"},{"cc":"ml"}]}
{"kind":"flagpick","id":"flag:th","cc":"th","choices":[{"flag":"ch"},{"flag":"tt"},{"flag":"th"},{"flag":"cr"}]}
// 轮廓题（新版 shapes 模式）
{"kind":"shape","id":"shape:in","shape":"in","choices":[{"cc":"cd"},{"cc":"in"},{"cc":"cl"},{"cc":"bo"}]}
// 计算题（math 模式与综合模式都会出现；新版带随机 id m:xxxx）
{"kind":"math","id":"m:h1lz52","qk":"pct","prompt":null,"args":[20,180],"choices":[{"t":"39"},...]}
{"kind":"math","id":"m:popx1k","qk":"x","prompt":"x + 396 = 855","choices":[{"t":"449"},...]}
{"kind":"math","id":"m:308aqu","qk":null,"prompt":"25 + 61 + 57 = ?","choices":[{"t":"123"},...]}
{"kind":"math","qk":"next","prompt":"4, 11, 18, 25, ?","choices":[{"t":"32"},...]}
```

要点：

- 选项顺序每次下发都会乱序；正确答案只在作答后由 `r` 消息公布。题库只能存「题号 → 正确答案文本」，答题时按文本匹配。
- 知识题题号前缀：综合 `geo nat his sci cul tec bod spa`（大题量）+ `mus eco foo spo art lan myt ...`（小类别，新版扩到 500+）；体育 `bkb soc bsb crk crt gol ten rug tbt mot mix ice oly ath vol cmb oth win grd fhk ...`；历史 `wwa wwb rom chn nam cld lat rus trd ind egy rev mdv gbr grk afr ren bor inv isl sea per exp mon jpk ...`；首都模式 `cap:<n>`；国旗/轮廓/数学为 `flag:` / `shape:` / `m:` 前缀。
- 高级模式（`adv=1`）与随机分类（`rnd`）未纳入题库采集。

## 3. 新版反作弊（脚本必须绕开的点）

1. **不受信任的点击无效**：`answer(i, e)` 第一行 `if (e && e.isTrusted === false) return;`。旧版 `btn.click()` 自动答题在新版完全无效。
   → 脚本改为在拦截到的页面 WebSocket 上直接发送与页面相同的 `{type:'a', i, c, ms}`，随后手动禁用按钮并加 `.picked` 类；`r` 消息回来后页面自己会按 `you.c` 渲染对错。
2. **作答行为标记 `f`**：`navigator.webdriver` → 1；1500ms 内没有真实按键/触摸/鼠标按下 → 2；鼠标移动 <2 次 → 4。脚本直接发送不带 `f` 的答案。
3. **切走页面判错**：`visibilitychange` / `blur` 时若题目未答会 `send({type:'away'})` 并锁选项。挂机时标签页要保持前台。
4. **`watch:true`**：题目带监控标记；离开页面即算错。
5. **国家/排名**：服务器按 IP 给 `cc`，`?cc=` 被忽略；新版用等级分（chess style rating）与赛季/周榜。

## 4. 采集器（harvest/harvest.mjs）

- 每个 worker 维护一条常驻 WebSocket：`hi` → `play`（带 `seen` 列表）→ `rdy` 自动回 `go` → `sup` 回 `here` → `q` 后 70–110ms 发送随机选项的 `a` → `r` 到达即把「题号 + 选项 + 正确下标」追加到 `data/raw/raw_*.jsonl` → `end` 后 120–340ms 在同一连接上发下一次 `play`。
- **`seen` 上限实测**：站点页面自己最多发 2000 个题号。用体育题库做的对照实验：`seen` 传 0 / 500 / 1000 / 2000 / 2200 / 2500 个已收录题号时，抽到的题 0 次落入所传列表（说明都被服务器排除了）；传全部 2577~2604 个（约 20.8 KB JSON）时，抽到的题 89% 落在所传列表里（说明超长列表被服务器整体忽略，退化为自然重复率）。所以采集器默认且最多传 **2000** 个题号（`seenStr()` 取最新一半 + 均匀抽样旧一半）。
- 超时/断线：40 秒无消息重连；队列 25 秒无 `rdy` 重发 `play`；每条连接最长 10 分钟回收；到 `--minutes` 自动收尾退出。
- 题量估计（tools/lib.mjs）：对每个题号前缀，把题号看作 `[下界, 最大值]` 均匀分布，区间长度估计 `(max−lo+1)×(1+1/n)`；各前缀相加得到模式估计总量，再汇总。样本越大越准，未出现的前缀不计入。

## 5. 油猴脚本（v1.1.0）

- `@run-at document-start` 包装 `unsafeWindow.WebSocket`（无 `unsafeWindow` 时用 `window`），在页面 `onmessage` 之前读取 `hi/start/q/r/end/waiting`。
- 题型求解：`src/engine.js`（四则/乘方/开方/阶乘/百分数/解一元一次方程/数列规律；flag/flagpick/shape 按代码直接匹配；text 走题库）。
- 存储：检测到 `GM_getValue/GM_setValue` 时优先用油猴存储（`sc_v1_settings` / `sc_v1_bank`，首次自动迁移 localStorage 里的旧数据），否则退回 `localStorage`（`sc_helper_v1_settings` / `sc_helper_v1_bank`）。面板底部显示「油猴存储 / 本地存储」。
- 自动作答：`{type:'a', i, c, ms}` 直接经页面 WebSocket 发送；「仅提示」只高亮与显示答案。
- 自动下一局：`end` 后约 1.9 秒点击 `#again`（页面自己的 `play()`，走常驻连接）。

## 8. 「进阶」难度（2026-12-22 新增）

- 不是新 mode：仍是 `mode=''`（常识问答）、`flags`、`shapes` 三个房间，`play` 消息多带 `adv: 1`（仅这三个 quiz 可用，`rnd` 随机模式不参与）；`start` 消息会回 `adv` 标记。
- 题目格式与常规完全一致（`kind: 'text'` 等，id 同命名空间，共 23 个分类前缀：geo/sci/nat/cul/his/bod/tec/foo/spa/mus/lan/art/myt/eco/spo/bok/arc/bel/trn…），每局 5 道难题，难度更高（多为各分类的冷门题）。
- 进阶对局同样认 `play.seen` 排除列表（实测 2,402 个题号 / 18.1KB 时 0 命中）；上限仍为 2500 个题号。多个 worker 同时在进阶队列里会互相匹配到同一局，同一道题会被两条连接各记一次（重复率偏高属正常）。
- 进阶池估计约 4,986 道：8 轮采集（36–48 worker，共约 70 分钟）得到 4,939 道唯一 ID（覆盖率 99.1%，估计还差约 47 道）；最后 300 条采样新题率 2.0%–2.3%，已饱和。其中 2,637 道是常规题库没有的新题，其余 2,302 道与常规题库 ID 重叠。
- 采集命令：`node harvest/harvest.mjs --lang zh --mode "" --adv 1 --workers 36 --minutes 12 --seen 2500 --out data/raw/raw_zh_gen_adv.jsonl`（或 `node tools/pm.mjs harvest --modes gen_adv`）。统计上按 `adv: 1` 单独分桶为 `adv` 模式。

## 9. 「科学」类别（2026-12-23 新增）

- 新增独立 mode：`science`（`/ws?...&mode=science`，页面路径 `/science`），每局 5 道科学题；20 个学科题号前缀（phy 物理、chm 化学、bio 生物、ast 天文、csx 计算机、mat 数学、eng 工程、med 医学、neu 神经、qnt 量子、rob 电子/机器人、cli 气候、env 环境、mic 微生物、hst 科学史、ear 地球科学、pal 古生物、nuc 核、gen 遗传、eco 生态等），标准池 id 约 1001–1456。
- 支持「进阶」：`ADV = { '': 'adv', flags: 'adv_flags', shapes: 'adv_shapes', science: 'adv_science' }`，`play` 带 `adv: 1`；进阶科学题号集中在 1141–1312，与标准科学池不重叠；`advNoteScience` 说明为五道高难度科学题、仅匹配进阶玩家、获胜多得 50% Elo。
- 采集结果（2026-12-23）：标准科学 4 轮（28→48 worker）得 5,273 唯一 ID（12,299 行，估计总量 5,523，覆盖 95.5%，约缺 250）；进阶科学 3 轮（28→18 worker）得 2,509 唯一 ID（5,239 行），最后 300 条采样 0 新题，已探完。进阶科学每局匹配比标准慢（约 45–50 行/分钟）。
- 采集命令：`node harvest/harvest.mjs --lang zh --mode science --workers 40 --minutes 25 --seen 2500 --out data/raw/raw_zh_science.jsonl`；进阶加 `--adv 1`、输出 `raw_zh_science_adv.jsonl`。统计按 `science` / `science_adv` 分桶。

## 10. 账号、设备标识与停用

- 匿名：`/api/me` 下发 `sc_gid`（HttpOnly，90 天）设备 cookie；`play` 带 `card`（localStorage `card`）与 `seen`。
- 账号：Google / Apple 登录，`/api/acct/me` 返回 `me`；WebSocket 连接带 `&tok=`（sessionStorage `who`）或发 `iam` 消息标识账号。
- 停用：`/api/acct/me` 返回 `ban:{until, why}` 或 WS `hi.ban` / `banned`；页面在 `#banNote` 显示「此账号已被停用至 …」并加 `html.isBanned`。
- Cookie 清单（Chrome 网络服务内存里实测，均 host-only、无 Domain）：`sc_gid`（设备标识，90 天）、`sc_ban`（停用状态）、`sc_pass`（Turnstile 通过标记，24h）、`g_state`（Google One Tap）；账号 Cookie 为 `__Host-sc`（host-only）与 `__Secure-scu`（Domain=smartestcountry.com）。`/api/acct/logout` 的响应只 `Set-Cookie` 清除 `__Host-sc` 与 `__Secure-scu`，不碰 `sc_ban` / `sc_gid`；且页面 JS 不引用 `sc_ban`（HttpOnly，`document.cookie` 删不掉）。
- 所以停用后仅「退出登录 + 同域刷新」仍会被 `sc_ban` / `sc_gid` 判为停用（v1.3.0 的 bug）。匿名 WS（不带任何 Cookie）实测正常匹配、答题，说明不是 IP 封禁。
- 双域名：`smartestcountry.com` 与 `www.smartestcountry.com` 跑同一套应用（首页 200、`/api/me` 各自下发新的 `sc_gid`、`wss://www.smartestcountry.com/ws` 匿名 `hi` 无 ban 并可匹配答题）。host-only Cookie 不跨这两个域名共享；`www` 上 `account.js` 的 `across()` 会带 `credentials:'include'` 去主域问一次 `/api/acct/me` 判断是否登录。v1.3.1 的「退出登录并匿名继续」= `POST /api/acct/logout`（账号 Cookie 失效）+ 清 `sessionStorage` 与本站 `localStorage`（保留 `sc_helper_*`）+ 跳到另一域名（带 `?sc_anon=1` 标记，只换一次；再停用则提示清站点 Cookie 或开无痕）。

## 11. 进阶国旗 / 轮廓（flags_adv / shapes_adv，2026-12-24 探测）

- 协议：WS 仍是 `?lang=zh&mode=flags|shapes&c=3`，`play` 带 `adv: 1`。站点 12-24 改版后页面 WS 加 `&pic=1`、`a` 带 `cid/f/p/qn` 等，但采集器发 `{type:'a', i, c, ms}` 仍被接受。
- 题目结构：每局 5 题 = 3 道国家题 + 2 道地区题：
  - 国家题：`flag:xx`（`kind:'flag'`，`flag:'xx'`，看旗选国名）或 `flagpick`（`cc:'xx'`，看国名选旗）；轮廓为 `shape:xx`（`shape:'xx'`）。引擎 `solveFlag` / `solveShape` 直接识别，不进题库。
  - 地区题：`rflag:<8位hex>`（`kind:'flag'`，`flag:null`，`sub:'province'|'state'|…`，`of:'<国家cc>'`，choices 为 `{t:'地名'}`）与 `rshape:<8位hex>`（`kind:'shape'`，`shape:null`，`sub`/`of` 同上）。图片是州/省旗或轮廓，答案只能靠题库；id 是随机 hex（无数字区间）。
- 引擎：`solve()` 对 flag/shape 先走 `solveFlag` / `solveShape`，无解时回退 `solveText` 按 id 查题库（`rflag:` / `rshape:` 命中）；`rememberAnswer` 不排除 `rflag:` / `rshape:`，答完自动学。
- `seen` 对 `rflag:` / `rshape:` 生效（实测 3 个已知 id 被排除，新轮次不再出现）；只把 `r*` 题号放进 seen，不要放 `flag:xx` / `shape:xx`（否则国家题被排除）。r 题号 14 字符，受 19950 字符上限约束一次最多约 1330 个 → 池子更大时每次随机子集（`seenStr()` 洗牌采样）。
- 并发与限流（实测）：单 IP 640 并发前 40 秒约 60 局，随后同 IP 连接在队列挂起（48 秒 0 局）；换出口 IP 立即恢复 60 局/48 秒（两模式各 60 局 → ≈120 局/分/IP）。每出口最优 ≈ 64–96 并发 × 48 秒。直连（CN）与代理（7897）可并行叠加。
- 多节点（Clash Verge / verge-mihomo 1.19.35）：`clash-verge.yaml` 的 `external-controller` 为空、无 TCP 控制口；实际控制口是 named pipe `\\.\pipe\verge-mihomo-production-<hash>`（yaml 里写 `sidecar-release`，需替换为 `production`）。HTTP over pipe 调 `/proxies`、`PUT /proxies/一元机场 {name}` 切换节点；「一元机场」组 18 个节点 = 9 地区 × 小/大萝莉，同地区两者出口 IP 相同（大萝莉轮次 0 局）。工具：`harvest/mihomo-pipe.mjs` + `harvest/rotate.mjs`（每节点 48 秒两模式各 60 局，结束恢复原节点）。
- 结果：`rflag` 95 道、`rshape` 126 道（9 个不同出口 IP 各 60 局/模式，除首个 IP +5 外全部 +0 → 两池见底）。`raw_zh_flags_adv.jsonl` 5,786 行、`raw_zh_shapes_adv.jsonl` 7,877 行。
- 采集命令：`node harvest/harvest.mjs --lang zh --mode flags --adv 1 --workers 64 --minutes 10 --seen 2500 --out data/raw/raw_zh_flags_adv.jsonl`（shapes 同理）；或 `node harvest/rotate.mjs`。

## 12. pic=1 新协议与哈希题（2026-12-24 晚）

- 触发：页面 WS 改为 `/ws?lang=..&c=4&pic=1`（app.js 的 `okPic` 只接受 `/regions/(flags|shapes)/<hex>.(png|svg)`）。不带 `pic=1` 时服务器仍按旧格式下发（`flag:'xx'`、`shape:'xx'` 带国家代码），所以旧采集器抓不到哈希题。
- 新格式题型：
  - `flag:<10hex>`，`kind:'flag'`，`pic:'/regions/flags/<hex>.svg'`，choices `{cc:'xx'}` → 看旗选国名，答案 = 正确选项的 cc。
  - `shape:<10hex>`，`kind:'shape'`，`pic:'/regions/shapes/<hex>.svg'`，choices `{cc:'xx'}` → 看轮廓选国名，答案 = cc。
  - `flagpick`：`id:'flag:<cc>'`，`cc` 仍在题干，choices `{pic:'/regions/flags/<hex>.svg'}` → 看国名选旗，答案 = 正确选项的 pic 路径（同一国家旗 pic 固定）。
  - 地区题 `rflag:<8hex>` / `rshape:<8hex>`：id、`sub`、`of`、choices `{t}` 与旧格式一致（1.4.0 的 95/126 题库直接兼容），另带 `pic:'/regions/flags/<8hex>.png'`。
- general 模式已是混合模式：每局 5 题 = text + 旗帜题（flag / flagpick）+ text + 数学题 + text；`raw_zh_gen2.jsonl` 346 行验证。
- 引擎改动：`solve()` 对 flag/flagpick/shape 先走 `solveFlag/solveShape`，无解时回退 `solveText`：题库答案可为文本（t）、国家代码（cc）、旗帜代码（flag）或图片地址（pic），`solveText` 依次按 t、cc/flag/pic 匹配。`rememberAnswer` 改为排除 `m:`（数学）与旧格式短 id（`flag:xx`/`shape:xx`），哈希题与新格式 flagpick（pic）答完自动学习（存 t/cc/pic）。
- 题库规则（buildBank）：text→t；`rflag:/rshape:`→t；`flagpick` 且 choices[correct].pic→pic；`flag:<hex>` / `shape:<hex>`→cc；旧格式 `flag:xx`/`shape:xx` 跳过（引擎直接解，且 id 与新 flagpick 冲突）。
- 采集结果（64 并发 flags 3 轮、shapes 2 轮）：`raw_zh_flags2.jsonl` 2,865 行 → 193 道 `flag:<hex>` + 183 道 `flagpick`；`raw_zh_shapes2.jsonl` 2,023 行 → 176 道 `shape:<hex>`；两池均饱和（后续轮次 +0）。
- 体积压缩（v1.5.0）：题库改为 `base64(deflateRaw(JSON))` 内嵌（base64 按 1800 字符分块拼接），模板内置 puff 风格 inflate `inflateRawB64` 同步解压；成品 764,872 → 452,758 字节（-41%）。

## 13. 2026-12-25 改版：全类别进阶 + qn 反作弊 + 好友房自配对（vs）

- 版本指纹：`version.txt` 仍是 `d3e4351eeb1161aa`，但 `app.js` 变为 260,875 字节（12-24 约 215 KB）；`ADV` 表扩到 7 类；答题消息多了 `qn`/`cid` 校验；页面 WS 仍是 `c=4&pic=1`。
- 参考公开分享页《探讨更高效题库获取方案》的协议观察（V1 `seen` 40KB 静默丢弃、V2 好友房自配对、V3 答题元数据可伪造、V4 `/i18n/` 穿越）；本轮把 V2+V3 用进采集器，并复核 V1 仍成立。

### 13.1 全类别进阶（7 类）

`const ADV = { '': 'adv', flags: 'adv_flags', shapes: 'adv_shapes', science: 'adv_science', math: 'adv_math', history: 'adv_history', capitals: 'adv_capitals' }`：新增 **数学·进阶**（`mode=math`）、**历史·进阶**（`mode=history`）、**首都·进阶**（`mode=capitals`）；`sports` 不支持进阶。协议不变：`play{seen, adv:1, vs?}`，`start` 回 `adv:1`。

- **首都·进阶**（`mode=capitals&adv=1`）：新题号前缀 `capa:<n>`（进阶专有题，如「以下哪个城市是一个国家的首都？」「以下哪个城市位于智利？」），另有少量标准前缀 `cap:<n>` 混入。全是文本题（城市名），进题库。
- **历史·进阶**（`mode=history&adv=1`）：沿用 25 个历史前缀与 1038–1257 题号段（如 `gbr1153`、`jpk1204`、`rev1199`）。与标准历史池约 1/4 重叠（重叠题答案一致、无冲突），其余为标准历史池未采到的难题，需单独采集。
- **数学·进阶**（`mode=math&adv=1`）：`kind:'math'`，题号 `m:<base36 hash>`；同一模板换参数就是新题号（样本间 id 几乎不重复），无法靠题库，只能引擎现场算。新模板（已加入 `SCEngine.solveMath`）：
  - `a mod b = ?`
  - `∛N = ?`
  - `log_b(n) + log_d(m) = ?`、`log_b(n) × log_d(m) = ?`（下标数字 ₀–₉，底数 2–5）
  - `f(x) = ax² ± bx ± c,  f(k) = ?`
  - `ax² ± c = d  (x > 0)`（qk=`x`）
  - `x + y = A,  Bx + y = C  ⇒  x = ?`（qk=`x`，2×2 一次方程组）
  - `a + b + c + … + last = ?`（等差求和）
  - 其余（`a! ÷ b!`、`a(x ± c)`、`ax − b = cx + d`、`a² ± b²` 等）由既有求值器覆盖。
  - 实测首采 382 道进阶数学唯一题 382/382 全解，标准数学 2659/2659 仍全解。

### 13.2 qn 反作弊：作答必须回传题面 nonce

- `q` 消息新增 `qn`（6 位 hex）与 `cids`（恒为 `["c0","c1","c2","c3"]`）。
- `a` 消息必须原样带回 `qn`，否则服务端回 `{"type":"rej","code":"bad_nonce","i":…}`，**该回答不计分**（`r` 公布仍会到达，所以旧脚本看起来还在作答，实际整局作废）。
- 实测组合：
  - `{type:'a', i, c, cid:'c0'}`（无 qn）→ `rej bad_nonce`；
  - `{type:'a', i, c, qn}`（无 cid）→ `ack`（服务端把 cid 补成 `c0`）；
  - `{type:'a', i, c, cid, qn, f:0, p:[…], ms}` → `ack`。`f`（输入指纹位：1=`navigator.webdriver`、2=无真实按键、4=鼠标未动）、`p=[dx,dy,按住ms,移动次数,设备类型]`、`ms` 服务端不校验（V3 仍成立），但会被记录。
- **v1.6.0 脚本**：自动作答改为发送 `{type:'a', i, c, cid: q.cids[idx], ms: ms+260~960 随机, f: 0, p: [55~99, 30~84, 70~159, 6~16, 0], qn: q.qn}`，伪造一份自洽的「鼠标点击所选按钮」输入样本；并处理 `rej` 消息（提示「站点拒收作答：bad_nonce」）。**旧版 v1.5.0 不带 qn，在新站会被整局拒收。**
- 采集器（`harvest/vs.mjs`）同样带 `qn`/`cid` 与伪造指纹（`f:0, p:[…], ms:850~1450`）。

### 13.3 好友房自配对（vs）—— 免排队批量采集

- 连接：`wss://smartestcountry.com/ws?lang=zh&mode=<mode>&vs=<8–16位 [a-z0-9]>&c=4&pic=1`。两个连接用同一个 `vs`，`hi` 后各自发 `play{seen, adv?, vs}`，约 0.15–0.4 s 内双方收到 `start{priv:true}`（不计排名），**免 Cloudflare Turnstile、免公共匹配排队**。
- 一局仍是 5 题，服务端固定节奏：`start` 后约 3.2 s 发第 1 题，之后约每 3.2 s 一题，一局约 20.3 s；提前作答不会加快节奏。`end` 后等 150–300 ms 同一连接再发 `play`（同一 `vs` 码一直有效）即可连打，无需重连。
- 单出口 IP 并发上限：8 对（16 socket）稳定；12 对（24 socket）起有连接被 close code **1008** 断开；16 对以上大量 1008。每个出口 8 对 × 60 秒约 110–120 行（19–24 局）。各节点质量波动大（有的 24 局 0 错，有的 14 个 1008、仅 12 局）。
- V1 复核：`seen` 仍以 ≤2500 个题号、≤19950 字符为安全窗口；全量题库当 `seen`（≥40KB）会被服务端整段静默忽略并卡在 waiting。旧 `harvest.mjs` 的随机 2500 子集策略保持不变。
- 工具：
  - `harvest/vs.mjs`：好友房采集器（`--lang --mode --adv --pairs --minutes --seen --known --out --reuses --quiet --debug`），输出格式与 `harvest.mjs` 一致（含 `qk/args/prompt/choices/correct/s`）。
  - `harvest/rotate-vs.mjs`：按 Clash 出口 IP 去重（9 个地区），依次切节点各跑 60 s，结束恢复原节点；用法 `ROTATE_SECS=60 ROTATE_PAIRS=8 node harvest/rotate-vs.mjs -- --lang zh --mode capitals --adv 1 --out … --known …`。
  - 直连（本机 IPv6，`env -u HTTPS_PROXY -u HTTP_PROXY -u NODE_USE_ENV_PROXY`）与代理（7897）是不同出口 IP，可并行叠加。
### 13.4 新版题库采集结果（2026-12-26）

- 采集流：直连 IPv6 + Clash 9 出口轮换 并行。工具 `harvest/vs.mjs`（好友房 8 对/出口）与 `harvest/rotate-vs.mjs`；每轮（9 节点×60s）约 1,000 行；进阶首都共 2 轮轮换 + 2 段直连，进阶历史 1 轮轮换 + 2 段直连；进阶数学另采 382 道唯一题做模板验证。
- 新增原始文件：`raw_zh_capitals_adv.jsonl`（3,864 行）、`raw_zh_history_adv.jsonl`（1,999 行）、`raw_zh_math_adv.jsonl`（382 行）。raw 合计 168,841 行 / 20 个文件。
- 题库（zh）30,466 → **33,524** 题（嵌入成品 33,521，EMBED_EXCLUDE 排除 3 条）；覆盖报告 zh 唯一知识题 **33,341**（+3,058）。
- 首都·进阶：3,864 行 → 唯一 **2,630**（其中 `capa:` 2,231 题 + `cap:` 399 题），区间 0–3451；末窗口新增率仍约 40%，工具估计总量 2,747（覆盖 95.7%）——鉴于 `capa:` 题号 0–3451 仍稀疏，后续可再轮 1–2 轮补全。
- 历史·进阶：1,999 行 → 唯一 **960**（其中 678 题是标准历史池没有的新题；与标准历史重叠 282 题、答案一致无冲突）；末窗口新增率约 14%，工具估计总量 5,454（覆盖 17.6%），远未饱和，可继续采集。
- 数学·进阶：题号 `m:` 按题生成不可入题库；引擎 8 类新模板上线后，382/382 唯一题全解；全量单测 168,841 / 168,841 通过（含标准数学 2,659 唯一题）。
- 采集命令见 README「重新构建 / 继续扩库」。

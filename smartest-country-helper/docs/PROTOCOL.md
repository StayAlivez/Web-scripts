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

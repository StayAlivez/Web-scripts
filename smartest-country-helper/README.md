# Smartest Country 助手

在 [smartestcountry.com](https://smartestcountry.com/) 的答题对局中提示答案、自动作答，并带本地题库自学习。

- Greasy Fork 安装页：<https://greasyfork.org/zh-CN/scripts/612360>
- 直接安装（raw）：<https://raw.githubusercontent.com/StayAlivez/Web-scripts/main/smartest-country-helper/smartest-country-helper.user.js>

## 功能

- **答案提示**：每题在右上角面板显示推荐答案，并给正确选项加高亮和角标（`实时计算` / `直接识别` / `题库命中` / `未知`）。
- **自动答题**：`仅提示`（只高亮不点）、`提示+自动`（默认，确定能解的题自动选）、`全部自动`（不会的知识题也猜选一个）。延迟 0–3 秒可调。
- **自动下一局**：结算约 1.9 秒后自动点「Play another stranger」。
- **题库自学习**：每题公布答案后自动记住「题号 → 正确答案」；内置 33,521 道中文题（综合、进阶难题、科学、进阶科学、进阶国旗/轮廓地区题、新格式哈希国旗/轮廓题、看国名选旗图片题、历史、体育、首都）+ 207 道英文题；支持导出 / 导入 JSON。
- **账号停用提示**：页面提示账号被停用时，面板自动出现「退出登录并匿名继续」按钮：退出登录（清掉账号 Cookie）、清空本站本地存储（保留助手设置与题库），再自动切到另一条匿名线路（`www` 子域，host-only 的 `sc_ban` / `sc_gid` 停用与设备 Cookie 不共享），以新访客身份继续；另一域名也被停用时会提示清除本站 Cookie 或使用无痕窗口。
- **国家显示**：显示服务器按出口 IP 判定的国家，可点「重新检测」（只显示，不能修改）。

## 安装

1. 安装 Tampermonkey / Violentmonkey / ScriptCat 等用户脚本管理器。
2. 打开 [Greasy Fork 页面](https://greasyfork.org/zh-CN/scripts/612360) 点「安装此脚本」，或直接打开上面的 raw 链接安装。
3. 打开 <https://smartestcountry.com/>，右上角出现面板（窄窗口收起为右下角 `SC` 圆钮）。

> Edge 用户：篡改猴（MV3）需要在 `edge://extensions` → 篡改猴 → 详细信息 → 打开「允许用户脚本」，否则任何用户脚本都不会运行。

## 类别与题库

- 计算题（四则、括号、乘方、开方、阶乘、百分数、一元一次方程、数列规律）、国旗题、轮廓题由脚本现场求解，不依赖题库。
- 知识题命中内置题库或本地已学题库时直接给出答案；未收录的题第一次显示「未知」，答完自动记住。
- 站点 2026-12 新增「进阶」难度（常识问答 / 国旗 / 轮廓 / 科学，五道难题）与「科学」类别（物理、化学、生物、天文、计算机、工程、医学…）：脚本对这两类对局同样生效，对应题库均已并入内置题库。
- 完整统计：中文唯一题号 33,341（33,521 嵌入成品 + 3 条被 Greasy Fork 代码过滤命中的答案不嵌入，遇题自动学）；进阶题 4,939；科学（标准）5,273；科学（进阶）2,509；进阶国旗地区题 95；进阶轮廓地区题 126；哈希国旗题 193；哈希轮廓题 176；看国名选旗图片题 183。
- 进阶国旗 / 轮廓的地区题（2026-12-24 并入）：每局 5 题 = 3 道国家题（`flag:xx` / `shape:xx`，引擎直接识别）+ 2 道地区题（`rflag:<8hex>` 州/省旗、`rshape:<8hex>` 州/省轮廓，靠题库）；共 95 + 126 道。

## 文件结构

```
smartest-country-helper.user.js   成品脚本（Greasy Fork 同步源）
README.md
additional_info.zh-CN.md          Greasy Fork 页面简介（中文，同步源）
additional_info.en.md             Greasy Fork 页面简介（英文）
project.config.json / package.json
src/engine.js                     解题引擎（Node / 浏览器通用）
src/userscript.template.js        油猴脚本模板（题库由 build 注入）
tools/lib.mjs / build.mjs / merge.mjs
harvest/harvest.mjs               采集器（常驻 WebSocket，多 worker）
harvest/rotate.mjs                多节点轮换采集（Clash Verge / mihomo 命名管道控制，每节点 48 秒）
harvest/vs.mjs                    好友房 vs 采集器（双连接自配对，免 Turnstile / 免排队）
harvest/rotate-vs.mjs             好友房多节点轮换（9 个出口 IP 各 60 秒，结束恢复原节点）
harvest/mihomo-pipe.mjs           mihomo 控制管道客户端（HTTP over Windows named pipe）
harvest/probes/                   协议探测脚本
docs/PROTOCOL.md                  协议与采集笔记（含 seen 上限、adv 标志等）
data/bank.json                    题库（lang -> {题号: 答案}），无 raw 数据时 build 直接用它
```

## 自己探测新题库

站点会不定期新增类别（例如 2026-12-23 的「科学」）。仓库自带采集器与构建脚本，任何人可以自己探测、合并、重新生成脚本（零依赖，Node 22+）：

```bash
# 1) 采集某个类别（--mode 为空=综合知识；sports/history/capitals/math/flags/shapes/science）
node harvest/harvest.mjs --lang zh --mode science --workers 28 --minutes 25 --seen 2500 --out data/raw/raw_zh_science.jsonl

# 2) 进阶（难题）对局：在 play 消息里带 adv=1（常识、国旗、轮廓、科学支持）
node harvest/harvest.mjs --lang zh --mode science --adv 1 --workers 28 --minutes 25 --seen 2500 --out data/raw/raw_zh_science_adv.jsonl

# 2b) 进阶国旗 / 轮廓：每局 3 道国家题（引擎识别）+ 2 道地区题（rflag: / rshape:，只能靠题库）
node harvest/harvest.mjs --lang zh --mode flags --adv 1 --workers 64 --minutes 10 --seen 2500 --out data/raw/raw_zh_flags_adv.jsonl
node harvest/harvest.mjs --lang zh --mode shapes --adv 1 --workers 64 --minutes 10 --seen 2500 --out data/raw/raw_zh_shapes_adv.jsonl
# 多节点轮换（Clash Verge / mihomo，每节点 48 秒，结束恢复原节点；同 IP 只在前 ~48 秒有产出）
ROTATE_ORIG="<原节点名>" node harvest/rotate.mjs

# 2c) 新协议（2026-12-24 晚）：页面带 &c=4&pic=1，旗帜/轮廓题变成哈希题号 + pic 图片地址（flag:<hex>、shape:<hex>、flagpick 的选项是 {pic}）
node harvest/harvest.mjs --lang zh --mode flags --pic 1 --workers 64 --minutes 5 --seen 2500 --out data/raw/raw_zh_flags2.jsonl
node harvest/harvest.mjs --lang zh --mode shapes --pic 1 --workers 64 --minutes 5 --seen 2500 --out data/raw/raw_zh_shapes2.jsonl

# 2d) 2026-12-25：所有主要类别都支持进阶；好友房（vs）双连接自配对，免排队 / 免 Turnstile，每出口 8 对 × 60 秒
node harvest/vs.mjs --lang zh --mode capitals --adv 1 --pairs 8 --minutes 12 --seen 2500 --known data/raw/raw_zh_capitals.jsonl --out data/raw/raw_zh_capitals_adv.jsonl
node harvest/vs.mjs --lang zh --mode history --adv 1 --pairs 8 --minutes 12 --seen 2500 --known data/raw/raw_zh_history.jsonl --out data/raw/raw_zh_history_adv.jsonl
ROTATE_SECS=60 ROTATE_PAIRS=8 node harvest/rotate-vs.mjs -- --lang zh --mode capitals --adv 1 --out data/raw/raw_zh_capitals_adv.jsonl --known data/raw/raw_zh_capitals.jsonl

# 3) 把新采到的 raw 合并进 data/bank.json
node tools/merge.mjs data/raw

# 4) 重新生成成品脚本（没有 data/raw 时会直接用 data/bank.json）
node tools/build.mjs
```

采集要点（详见 `docs/PROTOCOL.md`）：

- 每局 5 题，正确答案只在作答后由服务器公布；采集器每题随机选一个选项作答即可拿到 `题号 + 正确选项`。
- `play.seen` 排除列表最多约 2500 个题号（≤19950 字符）；超过会被服务器整段忽略。传已收录题号可显著减少重复。
- 多个 worker 在同一个队列里容易互相匹配到同一局（同一题记两次），重复率偏高属正常。
- 服务器按出口 IP 限流：单 IP 并发 640 时前 40 秒约 60 局，随后该 IP 的连接挂起 0 局；每出口 64–96 并发 × 48 秒最划算，多出口（直连 + 多个 Clash 节点）可叠加。
- 进阶国旗 / 轮廓：`seen` 只放 `rflag:` / `rshape:` 题号，**不要**放 `flag:xx` / `shape:xx`（否则每局的国家题会被排除）；r 题号 14 字符，受 19950 字符上限约束一次最多约 1330 个。
- 新类别/新题型如果协议有变，先用 `harvest/probes/probe_ws.mjs`、`probe_modes.mjs` 看消息结构，再改 `harvest.mjs`。

## 更新机制

Greasy Fork 脚本页的「源代码同步」指向本目录的 raw 文件，同步方式为自动：递增 `@version` 推送到本仓库 `main` 分支后，Greasy Fork 会定期拉取；也可以到脚本管理页点「更新设置并立即同步」。

## 许可

MIT

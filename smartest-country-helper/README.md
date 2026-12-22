# Smartest Country 助手

在 [smartestcountry.com](https://smartestcountry.com/) 的答题对局中提示答案、自动作答，并带本地题库自学习。

- Greasy Fork 安装页：<https://greasyfork.org/zh-CN/scripts/612360>
- 直接安装（raw）：<https://raw.githubusercontent.com/StayAlivez/Web-scripts/main/smartest-country-helper/smartest-country-helper.user.js>

## 功能

- **答案提示**：每题在右上角面板显示推荐答案，并给正确选项加高亮和角标（`实时计算` / `直接识别` / `题库命中` / `未知`）。
- **自动答题**：`仅提示`（只高亮不点）、`提示+自动`（默认，确定能解的题自动选）、`全部自动`（不会的知识题也猜选一个）。延迟 0–3 秒可调。
- **自动下一局**：结算约 1.9 秒后自动点「Play another stranger」。
- **题库自学习**：每题公布答案后自动记住「题号 → 正确答案」；内置约 22,417 道中文题（综合、进阶难题、历史、体育、首都）+ 207 道英文题；支持导出 / 导入 JSON。
- **国家显示**：显示服务器按出口 IP 判定的国家，可点「重新检测」（只显示，不能修改）。

## 安装

1. 安装 Tampermonkey / Violentmonkey / ScriptCat 等用户脚本管理器。
2. 打开 [Greasy Fork 页面](https://greasyfork.org/zh-CN/scripts/612360) 点「安装此脚本」，或直接打开上面的 raw 链接安装。
3. 打开 <https://smartestcountry.com/>，右上角出现面板（窄窗口收起为右下角 `SC` 圆钮）。

## 题型与「进阶」难题

- 计算题（四则、括号、乘方、开方、阶乘、百分数、一元一次方程、数列规律）、国旗题、轮廓题由脚本现场求解，不依赖题库。
- 知识题命中内置题库或本地已学题库时直接给出答案；未收录的题第一次显示「未知」，答完自动记住。
- 站点 2026-12 新增「进阶」难度（常识问答 / 国旗 / 轮廓，五道难题）：脚本对进阶对局同样生效；进阶题库（约 4,939 道，多为各分类里的冷门题）已并入内置题库。

## 文件

- `smartest-country-helper.user.js` — 成品脚本，也是 Greasy Fork 的同步源
- `additional_info.zh-CN.md` / `additional_info.en.md` — Greasy Fork 页面简介（同步源）
- `README.md`

## 更新机制

Greasy Fork 脚本页的「源代码同步」指向本目录的 raw 文件，同步方式为自动：递增 `@version` 推送到本仓库 `main` 分支后，Greasy Fork 会定期拉取；也可以到脚本管理页点「更新设置并立即同步」。

## 许可

MIT

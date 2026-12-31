# 哔哩净化 Pro · 全站广告屏蔽 + 直播画质锁定

> Bilibili 网页端净化油猴脚本 v1.0.0 — 安装 [GreasyFork](https://greasyfork.org/zh-CN) 或直接导入 `bilibili-purifier-pro.user.js`

## 功能

- **全站广告清除（三层防线）**
  - 接口级：hook `fetch`/`XHR`，推荐流过滤 `goto=cm`/`is_ad`/`ad_cb`/`creative_id`/活动卡，动态流过滤官方推广位 — 广告不渲染，无空洞不错位
  - CSS 级：`:has()` 容器级隐藏 + 20+ 独立广告位选择器
  - DOM 级：MutationObserver + 槽位安全闸（候选宽 ≤700px 才整卡隐藏，防白屏）+ ShadowDOM 评论区置顶广告
- **直播自动降画质解除（三层防线）**
  - `getRoomPlayInfo` 请求 qn 改写 → 初始进房即最高档
  - 运行中降质的 playurl 重请求被顶回目标档
  - `livePlayer.getPlayQuality()/switchQuality` 实例守卫（12s 冷却 + 无权限自动暂停防循环）
  - `auto` 档位从响应 `base_qn/accept_qn` 收敛到服务端实际授权档，永不空切
- **视频页最高画质**：`qn=127 + fnval=4048`（DASH/HDR/4K/杜比/8K/AV1 全档），服务端按权限优雅降档；DASH 视频轨降序重排兜底
- **附加**：自动点击「继续观看」、隐藏登录遮罩、隐藏首页活动横幅
- **前台控制台**（Alt+B）：可拖拽毛玻璃面板，实时拦截计数、直播/视频档位监控、9 项开关即时生效 + GM 持久化、内置日志窗

## 安装

1. 安装 [Tampermonkey](https://www.tampermonkey.net/) / Violentmonkey
2. 新建脚本粘贴全文，或拖入 `.user.js` 文件
3. 打开 bilibili.com，`Ctrl+F5` 强刷

## License

MIT

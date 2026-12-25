Answer helper for quizzes on [smartestcountry.com](https://smartestcountry.com/): shows the answer for every question and can answer automatically.

## Features

- **Answer hint**: the floating panel shows the recommended answer and highlights the correct choice with a badge:
  - `实时计算` — arithmetic, parentheses, powers, roots, factorials, percentages, linear equations, number sequences (computed live);
  - `直接识别` — flag questions (flag → country, country → flag) and shape/outline questions;
  - `题库命中` — knowledge questions found in the built-in or locally learned bank;
  - `未知` — knowledge question not in the bank yet.
- **Auto answer**: three modes
  - `仅提示` hint only — highlight, never click;
  - `提示+自动` (default) — auto-answer only questions that are certain (math / flags / shapes / bank hits), leave unknown knowledge questions to you;
  - `全部自动` — also guess unknown knowledge questions (longest option + random), good for unattended play.
  - Configurable 0–3 s delay with 0–220 ms random jitter.
- **Auto next match**: about 1.9 s after a match ends, clicks "Play another stranger".
- **Self-learning bank**: after each reveal the script stores question id → correct answer; ships with ~30.5k Chinese questions (general, advanced hard sets, science, advanced flags/shapes region questions, hashed flag/outline questions, "pick the flag" picture questions, history, sports, capitals) and 207 English questions; supports JSON export / import.
- **Country display**: shows the country assigned by the server (based on your egress IP) and lets you re-check it.
- **Suspended account helper**: when the page says the account is suspended, the panel offers a one-click "sign out and continue anonymously" button: it signs the account out, clears the site's local storage (keeping the helper's settings and bank), then switches to the other host (www, where the host-only ban / device cookies are not shared) and the game continues as a fresh anonymous visitor. If the other host is still suspended it tells you to clear the site's cookies or use a private window instead.

## Advanced matches & the Science quiz

- **Advanced**: the site added an **Advanced** difficulty in Dec 2026 (general knowledge / flags / shapes / science, five hard questions, paired with other advanced players). The script works the same there: the advanced pools (~4,940 general, ~2,510 science) are merged into the built-in bank.
- **Science**: a **Science** quiz was added on 2026-12-23 (20 subject prefixes such as physics, chemistry, biology, astronomy, CS, engineering, medicine, climate). The standard science pool (~5,270 questions, estimated total ~5,520) is merged into the built-in bank as well.
- **Advanced flags / shapes**: region questions of the advanced flags quiz (95 state/province flags, `rflag:`) and the advanced shapes quiz (126 region outlines, `rshape:`) were added on 2026-12-24. The first three questions are still countries (recognised live by the solver); the last two are regions answered from the built-in bank, and misses are learned after the reveal.

## Usage

1. Open https://smartestcountry.com/ and reload. A panel appears in the top-right corner (collapsed to an `SC` button on narrow windows).
2. Pick a mode and delay, optionally enable auto-next, then click "Play a stranger".

## Storage & privacy

- No data is collected or sent anywhere; the script only talks to `smartestcountry.com`.
- Settings and learned answers are stored with the userscript manager (`GM_getValue` / `GM_setValue`, keys `sc_v1_settings` / `sc_v1_bank`), falling back to the page's localStorage when GM storage is unavailable.

## Notes & limitations

- The correct answer is revealed by the server only after answering, so a knowledge question seen for the first time and not present in the bank cannot be guaranteed; it is remembered after the first reveal. Math, flag and shape questions do not depend on the bank.
- The country is decided by the server from your network egress IP; the script only displays it and cannot change it.
- Keep the tab in the foreground when playing automatically (the site penalises leaving the page during a match).

## Changelog

- **1.6.0** Adapted to the 2026-12-25 site update (advanced quiz for every main category + qn anti-cheat): answers now echo the per-question `qn` nonce and `cid` (without `qn` the room rejects with `bad_nonce` and scores 0), plus forged input metadata `f`/`p`/`ms`; the solver adds 8 new advanced-math templates; the built-in bank gains 2,630 Advanced Capitals and 960 Advanced History questions (Chinese bank now 33,521).
- **1.5.0** Adapted to the 2026-12-24 site protocol (pic=1: flag/outline questions use hashed ids and picture addresses): added 193 hashed flag questions, 176 hashed outline questions and 183 "pick the flag" picture questions (Chinese bank now 33,521); the bank is embedded as deflate+base64 and unpacked synchronously at start-up (script size 746.9 KB → 442.1 KB).
- **1.4.0** Added the advanced flags / shapes region-question bank (95 region flags + 126 region shapes; Chinese bank now 29,907); the solver falls back to the bank for `rflag:` / `rshape:` questions.
- **1.3.1** Fixed the suspended-account "sign out and continue anonymously" helper: the ban is also remembered in host-only cookies (sc_ban / sc_gid) that page JavaScript cannot remove, so signing out and reloading stayed banned; now it signs out, clears storage, then hops to the www host (host-only cookies are not shared there) with a one-hop guard and a fallback message.
- **1.3.0** Added the Science quiz (5,273 standard + 2,509 advanced science questions; Chinese bank now 29,686); added a one-click suspended-account helper.
- **1.2.0** Added the Advanced hard-question bank (~4,900 questions; Chinese bank now 22,417); supports advanced matches.
- **1.1.0** Adapted to the new site version (persistent WebSocket, outline questions, math / flags / capitals categories); GM storage support; bank expanded to 19,783 Chinese + 207 English questions.
- **1.0.0** First release: hints, auto answer, self-learning bank, auto next match, country display.

## License

MIT License

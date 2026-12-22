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
- **Self-learning bank**: after each reveal the script stores question id → correct answer; ships with ~22.4k Chinese questions (general, advanced hard set, history, sports, capitals) and 207 English questions; supports JSON export / import.
- **Country display**: shows the country assigned by the server (based on your egress IP) and lets you re-check it.

## Advanced matches

The site added an **Advanced** difficulty in Dec 2026 (general knowledge / flags / shapes, five hard questions, paired with other advanced players). The script works the same there: the advanced pool (~4,900 hard questions) is merged into the built-in bank, hits are answered instantly and misses are learned after the reveal.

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

- **1.2.0** Added the Advanced hard-question bank (~4,900 questions; Chinese bank now 22,417); supports advanced matches.
- **1.1.0** Adapted to the new site version (persistent WebSocket, outline questions, math / flags / capitals categories); GM storage support; bank expanded to 19,783 Chinese + 207 English questions.
- **1.0.0** First release: hints, auto answer, self-learning bank, auto next match, country display.

## License

MIT License

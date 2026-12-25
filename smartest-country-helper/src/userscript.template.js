// ==UserScript==
// @name         Smartest Country 助手（提示 / 自动答题 / 题库）
// @namespace    https://smartestcountry.com/
// @version      1.6.0
// @description  在 smartestcountry.com 答题：计算/数列/国旗/轮廓题实时解出、题库命中 + 自动学习；支持 仅提示 / 提示+自动 / 全部自动 / 自动下一局，适配 2026-12 新版站点与油猴存储（题库含综合、进阶难题、科学、进阶国旗/轮廓地区题、历史、体育、首都；账号停用时一键退出并切到 www 线路匿名继续）。
// @author       SC Helper
// @license      MIT
// @match        https://smartestcountry.com/*
// @match        https://www.smartestcountry.com/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        unsafeWindow
// ==/UserScript==

(function () {
  'use strict';
  const W = (typeof unsafeWindow !== 'undefined' && unsafeWindow) ? unsafeWindow : window;
  if (W.__scHelperLoaded) return;
  W.__scHelperLoaded = true;
  // Tampermonkey / Violentmonkey storage when available (bigger quota, survives site-data clears);
  // otherwise fall back to the page's localStorage.
  const hasGM = typeof GM_getValue === 'function' && typeof GM_setValue === 'function';
  const STORE_KIND = hasGM ? 'gm' : 'local';

  /*__ENGINE__*/

  const SEED = inflateRawB64(/*__SEED_GZ__*/ '');
  const E = W.SCEngine || (typeof SCEngine !== 'undefined' ? SCEngine : null);
  if (!E) return;

  // ---- tiny inflate (raw DEFLATE, puff-style) for the embedded seed bank ----
  // The bank is embedded as base64(deflateRaw(JSON)) and unpacked synchronously at start-up:
  // about 40% smaller than a JSON literal, no async loading and no browser API required.
  function inflateRawB64(b64) {
    if (!b64) return {};
    const bin = atob(b64);
    const src = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) src[i] = bin.charCodeAt(i);
    const out = [];
    let pos = 0, bitbuf = 0, bitcnt = 0;
    function bits(n) {
      while (bitcnt < n) { bitbuf |= src[pos++] << bitcnt; bitcnt += 8; }
      const v = bitbuf & ((1 << n) - 1);
      bitbuf >>>= n; bitcnt -= n;
      return v;
    }
    function build(lengths) {
      const count = new Array(16).fill(0);
      for (let i = 0; i < lengths.length; i++) count[lengths[i]]++;
      const offs = new Array(16).fill(0);
      for (let len = 1; len < 15; len++) offs[len + 1] = offs[len] + count[len];
      const symbol = new Array(lengths.length);
      for (let sym = 0; sym < lengths.length; sym++) if (lengths[sym]) symbol[offs[lengths[sym]]++] = sym;
      return { count: count, symbol: symbol };
    }
    function decode(h) {
      let code = 0, first = 0, index = 0;
      for (let len = 1; len <= 15; len++) {
        code |= bits(1);
        const count = h.count[len];
        if (code - count < first) return h.symbol[index + (code - first)];
        index += count; first += count; first <<= 1; code <<= 1;
      }
      throw new Error('bad huffman code');
    }
    const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
    const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
    const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
    const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
    const fl = new Array(288);
    for (let i = 0; i < 144; i++) fl[i] = 8;
    for (let i = 144; i < 256; i++) fl[i] = 9;
    for (let i = 256; i < 280; i++) fl[i] = 7;
    for (let i = 280; i < 288; i++) fl[i] = 8;
    const fixedLit = build(fl);
    const fixedDist = build(new Array(30).fill(5));
    let last = 0;
    while (!last) {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        bitbuf = 0; bitcnt = 0;
        const len = src[pos] | (src[pos + 1] << 8);
        pos += 4;
        for (let i = 0; i < len; i++) out.push(src[pos++]);
      } else {
        let lit, dist;
        if (type === 1) { lit = fixedLit; dist = fixedDist; }
        else if (type === 2) {
          const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
          const order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
          const cl = new Array(19).fill(0);
          for (let i = 0; i < hclen; i++) cl[order[i]] = bits(3);
          const clh = build(cl);
          const lens = [];
          while (lens.length < hlit + hdist) {
            const sym = decode(clh);
            if (sym < 16) lens.push(sym);
            else if (sym === 16) { const rep = bits(2) + 3; const prev = lens[lens.length - 1]; for (let i = 0; i < rep; i++) lens.push(prev); }
            else if (sym === 17) { const rep = bits(3) + 3; for (let i = 0; i < rep; i++) lens.push(0); }
            else { const rep = bits(7) + 11; for (let i = 0; i < rep; i++) lens.push(0); }
          }
          lit = build(lens.slice(0, hlit));
          dist = build(lens.slice(hlit));
        } else throw new Error('bad deflate block');
        for (;;) {
          const sym = decode(lit);
          if (sym < 256) out.push(sym);
          else if (sym === 256) break;
          else {
            const li = sym - 257;
            const len = LBASE[li] + bits(LEXT[li]);
            const di = decode(dist);
            const d = DBASE[di] + bits(DEXT[di]);
            const start = out.length - d;
            for (let i = 0; i < len; i++) out.push(out[start + i]);
          }
        }
      }
    }
    const bytes = new Uint8Array(out);
    const text = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8').decode(bytes) : '';
    return JSON.parse(text || '{}');
  }

  const LS_SET = 'sc_helper_v1_settings';
  const LS_BANK = 'sc_helper_v1_bank';
  const GM_SET_KEY = 'sc_v1_settings';
  const GM_BANK_KEY = 'sc_v1_bank';
  const VERSION = '1.6.0';
  const DEFAULTS = { mode: 'auto', delay: 700, autoNext: false, collapsed: null };

  // ---------------------------------------------------------------- storage
  function loadStore(key, gmKey, fallback) {
    if (hasGM) {
      try {
        const v = GM_getValue(gmKey, null);
        if (v != null && v !== '') return typeof v === 'string' ? JSON.parse(v) : v;
      } catch (e) {}
      // first run after upgrading from the localStorage build: take the old data along
      try {
        const raw = localStorage.getItem(key);
        if (raw) { const v = JSON.parse(raw); try { GM_setValue(gmKey, JSON.stringify(v)); } catch (e) {} return v; }
      } catch (e) {}
      return fallback;
    }
    try { const raw = localStorage.getItem(key); if (!raw) return fallback; const v = JSON.parse(raw); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function saveStore(key, gmKey, value) {
    const s = JSON.stringify(value);
    if (hasGM) { try { GM_setValue(gmKey, s); return; } catch (e) {} }
    try { localStorage.setItem(key, s); } catch (e) {}
  }

  const settings = Object.assign({}, DEFAULTS, loadStore(LS_SET, GM_SET_KEY, {}));
  if (!['hint', 'auto', 'all'].includes(settings.mode)) settings.mode = 'auto';
  if (typeof settings.delay !== 'number' || !isFinite(settings.delay)) settings.delay = 700;
  settings.delay = Math.max(0, Math.min(3000, settings.delay));
  if (settings.collapsed == null) settings.collapsed = ((W.innerWidth || 1200)) < 1320;
  function saveSettings() { saveStore(LS_SET, GM_SET_KEY, settings); }

  // learned[lang][id] = answer text
  let learned = loadStore(LS_BANK, GM_BANK_KEY, {});
  if (typeof learned !== 'object' || learned === null || Array.isArray(learned)) learned = {};
  function cleanLang(l) { return String(l || '').toLowerCase().slice(0, 2) || 'en'; }
  function bankGet(lang, id) {
    const l = cleanLang(lang);
    if (learned[l] && typeof learned[l][id] === 'string') return learned[l][id];
    if (SEED[l] && typeof SEED[l][id] === 'string') return SEED[l][id];
    return undefined;
  }
  function bankCount(lang) {
    const l = cleanLang(lang);
    const ids = new Set();
    if (SEED[l]) for (const k in SEED[l]) ids.add(k);
    if (learned[l]) for (const k in learned[l]) ids.add(k);
    return ids.size;
  }
  let saveBankTimer = 0;
  function saveBankSoon() {
    if (saveBankTimer) return;
    saveBankTimer = setTimeout(() => {
      saveBankTimer = 0;
      // merge what other tabs may have learned since this page loaded
      try {
        const disk = loadStore(LS_BANK, GM_BANK_KEY, {});
        if (disk && typeof disk === 'object' && !Array.isArray(disk)) {
          for (const l in disk) {
            if (!disk[l] || typeof disk[l] !== 'object') continue;
            const L = cleanLang(l);
            if (!learned[L]) learned[L] = {};
            for (const id in disk[l]) if (typeof disk[l][id] === 'string' && learned[L][id] == null) learned[L][id] = disk[l][id];
          }
        }
      } catch (e) {}
      // keep storage bounded: max 30000 entries per language
      for (const l in learned) {
        const keys = Object.keys(learned[l]);
        if (keys.length > 30000) { const cut = {}; for (const k of keys.slice(-30000)) cut[k] = learned[l][k]; learned[l] = cut; }
      }
      saveStore(LS_BANK, GM_BANK_KEY, learned);
    }, 400);
  }
  function rememberAnswer(lang, id, text) {
    if (!id || text == null || /^m:/.test(String(id))) return false; // math ids are random per question
    const l = cleanLang(lang);
    if (!learned[l]) learned[l] = {};
    if (learned[l][id] === text) return false;
    if (SEED[l] && SEED[l][id] === text) return false; // already in seed, no need to store
    learned[l][id] = String(text);
    saveBankSoon();
    return true;
  }

  // ---------------------------------------------------------------- helpers
  const MODE_NAME = { '': '综合知识', sports: '体育', history: '历史', math: '数学', flags: '国旗', shapes: '轮廓', capitals: '首都', science: '科学' };
  const KIND_NAME = { text: '知识题', flag: '国旗题', flagpick: '国旗题', shape: '轮廓题', math: '计算题' };
  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
  function flagEmoji(cc) {
    cc = String(cc || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) return '🌍';
    try { return String.fromCodePoint.apply(null, Array.from(cc).map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)); } catch (e) { return '🌍'; }
  }
  let regionNames = null;
  try { regionNames = new Intl.DisplayNames(['zh-Hans'], { type: 'region' }); } catch (e) {}
  function countryName(cc) {
    cc = String(cc || '').toUpperCase();
    try { return (regionNames && regionNames.of(cc)) || cc; } catch (e) { return cc; }
  }
  function choiceText(q, i) {
    const c = q && q.choices && q.choices[i];
    if (!c) return '';
    if (c.t != null) return String(c.t);
    const code = c.flag || c.cc || '';
    return countryName(code) + ' ' + flagEmoji(code);
  }
  function choiceMain(q, i) {
    const c = q && q.choices && q.choices[i];
    if (!c) return '';
    if (c.t != null) return String(c.t);
    const code = c.flag || c.cc || '';
    return countryName(code);
  }
  // Fill the big answer element; flags use the site's own SVG so they look right on Windows too.
  function setAnswerMain(q, idx, prefix) {
    if (!ui) return;
    const c = q && q.choices && q.choices[idx];
    ui.ansMain.textContent = '';
    if (!c) return;
    if (idx != null) ui.ansMain.append(document.createTextNode(String(prefix || '') + LETTERS[idx] + '. '));
    else if (prefix) ui.ansMain.append(document.createTextNode(String(prefix)));
    if (c.t == null) {
      const code = String(c.flag || c.cc || '').toLowerCase();
      if (/^[a-z]{2}$/.test(code)) {
        const im = document.createElement('img');
        im.src = '/flags/' + code + '.svg'; im.alt = '';
        im.style.cssText = 'display:inline-block;vertical-align:-3px;width:28px;height:21px;object-fit:cover;border-radius:3px;margin-right:7px;box-shadow:0 0 0 1.5px rgba(243,240,227,.45);background:#153328;';
        ui.ansMain.appendChild(im);
      }
      ui.ansMain.append(document.createTextNode(countryName(code)));
    } else {
      ui.ansMain.append(document.createTextNode(String(c.t)));
    }
  }
  function toast(msg, ms) {
    if (!ui || !ui.toast) return;
    ui.toast.textContent = msg;
    ui.toast.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { try { ui.toast.classList.remove('show'); } catch (e) {} }, ms || 2200);
  }

  // ---------------------------------------------------------------- state
  const state = {
    lang: 'en', mode: '', ws: null, ctx: null,
    q: null, solution: null, qSerial: 0, preparedSerial: 0, answeredSerial: 0,
    autoFor: null, autoIdx: null, autoGuessed: false, revealed: null,
    you: '', opp: null, matchActive: false, searching: false, shownAt: 0,
    stats: { seen: 0, exact: 0, bank: 0, unknown: 0, autoSent: 0, autoCorrect: 0, learnedNow: 0 },
    country: '', countryChecked: false, banned: false,
    autoTimer: 0, nextTimer: 0,
  };

  function currentLang() {
    if (state.ctx && state.lang) return cleanLang(state.lang);
    try { const sel = document.getElementById('lang'); if (sel && sel.value) return cleanLang(sel.value); } catch (e) {}
    try { const l = localStorage.getItem('lang'); if (l) return cleanLang(l); } catch (e) {}
    return cleanLang(document.documentElement.lang || 'en');
  }

  // ---------------------------------------------------------------- websocket hook
  const NativeWS = W.WebSocket;
  if (NativeWS && !NativeWS.__scHelperHooked) {
    const HookedWS = function (url, protocols) {
      const ws = protocols === undefined ? new NativeWS(url) : new NativeWS(url, protocols);
      try { attachSocket(ws, url); } catch (e) { console.warn('[SC助手] attach failed', e); }
      return ws;
    };
    HookedWS.prototype = NativeWS.prototype;
    try { Object.defineProperty(HookedWS, 'name', { value: 'WebSocket' }); } catch (e) {}
    ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach((k) => { try { HookedWS[k] = NativeWS[k]; } catch (e) {} });
    HookedWS.__scHelperHooked = true;
    try { W.WebSocket = HookedWS; } catch (e) { console.warn('[SC助手] cannot hook WebSocket', e); }
  }

  function attachSocket(ws, url) {
    let ctx;
    try {
      const u = new URL(String(url), location.href);
      if (!/\/ws\/?$/.test(u.pathname)) return;
      ctx = { lang: cleanLang(u.searchParams.get('lang') || 'en'), mode: u.searchParams.get('mode') || '', ws };
    } catch (e) { ctx = { lang: 'en', mode: '', ws }; }
    ws.addEventListener('message', (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (!m || typeof m !== 'object') return;
      try { onServerMessage(ctx, ws, m); } catch (e) { console.warn('[SC助手] handler error', e); }
    });
    // Unexpected disconnect mid-match: stop any pending auto click and reset the HUD.
    ws.addEventListener('close', () => {
      try {
        if ((state.ws === ws || state.ctx === ctx) && (state.matchActive || state.q)) {
          state.matchActive = false; state.q = null; state.solution = null; state.revealed = null;
          state.qSerial++; clearAutoTimer();
          refreshHud();
        }
      } catch (e) {}
    });
  }

  function onServerMessage(ctx, ws, m) {
    switch (m.type) {
      case 'hi': {
        // greeting of the persistent socket (new site): carries our country right away
        state.ws = ws; state.ctx = ctx;
        state.lang = ctx.lang || state.lang; state.mode = ctx.mode || '';
        if (m.cc) {
          state.country = String(m.cc).toUpperCase();
          if (ui) renderCountry(state.country);
        }
        refreshHud();
        break;
      }
      case 'waiting': {
        state.searching = true; state.matchActive = false; state.q = null; state.solution = null; state.revealed = null;
        state.qSerial++; clearAutoTimer();
        refreshHud();
        break;
      }
      case 'start': {
        state.ws = ws; state.ctx = ctx;
        state.lang = ctx.lang || state.lang; state.mode = ctx.mode || '';
        state.you = (m.you && m.you.cc) || state.you;
        state.opp = m.opp || null;
        state.matchActive = true; state.searching = false; state.q = null; state.solution = null; state.revealed = null;
        state.qSerial++; clearAutoTimer();
        if (state.you) { state.country = String(state.you).toUpperCase(); if (ui) renderCountry(state.country); }
        refreshHud();
        break;
      }
      case 'q': {
        state.ws = ws; state.ctx = ctx;
        state.lang = ctx.lang || state.lang; state.mode = ctx.mode || '';
        state.q = m; state.solution = null; state.revealed = null; state.searching = false;
        state.autoFor = null; state.autoIdx = null; state.autoGuessed = false;
        state.shownAt = performance.now();
        const serial = ++state.qSerial;
        clearAutoTimer();
        refreshHud();
        setTimeout(() => {
          if (serial !== state.qSerial || state.q !== m) return;
          prepareQuestion(ctx, ws, m, serial, 0);
        }, 0);
        break;
      }
      case 'r': {
        if (state.q && state.q.i === m.i) handleReveal(ctx, ws, state.q, m);
        break;
      }
      case 'end': {
        state.matchActive = false; state.searching = false; state.q = null; state.solution = null; state.revealed = null;
        state.qSerial++; clearAutoTimer();
        refreshHud();
        scheduleAutoNext();
        break;
      }
      case 'full':
      case 'cancelled':
      case 'modeOff': {
        state.matchActive = false; state.searching = false; state.q = null; state.solution = null; state.revealed = null;
        state.qSerial++; clearAutoTimer();
        refreshHud();
        break;
      }
      case 'left': {
        toast('对手离开了对局');
        break;
      }
      case 'vpn': {
        toast('站点提示：当前网络（VPN/代理）下的对局可能不计入排名', 3200);
        break;
      }
      case 'rej': {
        // e.g. bad_nonce: an answer sent without the question's qn nonce is not counted by the room
        toast('站点拒收作答：' + (m.code || '未知原因'), 2600);
        break;
      }
      default: break;
    }
  }

  function clearAutoTimer() {
    if (state.autoTimer) { clearTimeout(state.autoTimer); state.autoTimer = 0; }
  }

  function getChoiceButtons() {
    const box = document.getElementById('choices');
    if (!box) return [];
    return Array.from(box.children).filter((el) => el.classList && el.classList.contains('choice'));
  }

  // ---------------------------------------------------------------- solving + DOM annotation
  function prepareQuestion(ctx, ws, q, serial, tries) {
    if (serial !== state.qSerial || state.q !== q) return;
    const btns = getChoiceButtons();
    if (btns.length !== (q.choices ? q.choices.length : 0) && tries < 25) {
      setTimeout(() => prepareQuestion(ctx, ws, q, serial, tries + 1), 24);
      return;
    }
    state.preparedSerial = serial;
    let sol;
    try { sol = E.solve(q, ctx.lang || currentLang(), bankGet); } catch (e) { console.warn('[SC助手] solve error', e); sol = { index: null, confidence: null, explain: '' }; }
    state.solution = sol;
    state.stats.seen++;
    if (sol.index != null) {
      if (sol.confidence === 'bank') state.stats.bank++; else state.stats.exact++;
      if (btns[sol.index]) markChoice(btns[sol.index], sol.confidence === 'bank' ? '题库' : '推荐');
    } else {
      state.stats.unknown++;
    }
    refreshHud();

    // auto answer
    const mode = settings.mode;
    if (mode === 'hint') return;
    let idx = sol.index, guessed = false;
    if (idx == null) {
      if (mode !== 'all') return;
      idx = guessIndex(q);
      if (idx == null) return;
      guessed = true;
      markChoice(btns[idx], '猜测');
    }
    const delay = Math.max(0, Math.min(6000, settings.delay)) + Math.random() * 220;
    state.autoTimer = setTimeout(() => {
      state.autoTimer = 0;
      if (settings.mode === 'hint') return;
      if (serial !== state.qSerial || state.q !== q) return;
      if (state.answeredSerial === serial) return;
      const cur = getChoiceButtons();
      const btn = cur[idx];
      if (!btn || btn.disabled) return;
      if (document.querySelector('#choices .picked')) return; // user already clicked
      // The Dec-2026 site ignores clicks that a script makes (answer() checks e.isTrusted), so the
      // answer goes over the page's own websocket, exactly like the page sends it, then we mirror
      // the page's UI (disable the buttons, mark the picked one) so nobody can answer twice.
      const sock = (state.ctx && state.ctx.ws) || ws;
      if (!sock || sock.readyState !== 1) { toast('自动作答失败：连接不可用'); return; }
      const ms = Math.max(1, Math.round(performance.now() - (state.shownAt || performance.now())));
      // Dec-25 anti-cheat: the room now needs the per-question `qn` nonce echoed back on every answer
      // (without it: {"type":"rej","code":"bad_nonce"}), and it records `cids` plus the coarse input
      // fingerprint (f: 1 webdriver, 2 no trusted press, 4 no mouse move; p = [dx, dy, holdMs, moves, devType]).
      // We answer on the page's own socket and forge a consistent human-looking sample so the answer
      // is accepted and looks like a normal mouse click on the chosen button.
      const cid = Array.isArray(q.cids) ? q.cids[idx] : undefined;
      const rnd = (n) => Math.floor(Math.random() * n);
      const fp = [55 + rnd(45), 30 + rnd(55), 70 + rnd(90), 6 + rnd(11), 0];
      const answerMsg = { type: 'a', i: q.i, c: idx, ms: ms + 260 + rnd(700), f: 0, p: fp, qn: q.qn };
      if (cid != null) answerMsg.cid = cid;
      try { sock.send(JSON.stringify(answerMsg)); } catch (e) { toast('自动作答失败：' + (e && e.message || e)); return; }
      state.answeredSerial = serial;
      state.autoFor = q.i; state.autoIdx = idx; state.autoGuessed = guessed;
      state.stats.autoSent++;
      cur.forEach((b, k) => { b.disabled = true; if (k === idx) b.classList.add('picked'); });
      toast(guessed ? '已自动猜选 ' + LETTERS[idx] : '已自动选择 ' + LETTERS[idx]);
      refreshHud();
    }, delay);
  }

  // Unknown text questions: best tiny heuristic is "longest option" (~26% vs 25% random), random tie-break.
  function guessIndex(q) {
    const cs = q && q.choices;
    if (!cs || !cs.length) return null;
    let best = 0, bestLen = -1;
    for (let i = 0; i < cs.length; i++) {
      const t = cs[i] && cs[i].t != null ? String(cs[i].t) : '';
      const len = t.length + Math.random() * 0.9;
      if (len > bestLen) { bestLen = len; best = i; }
    }
    return best;
  }

  function clearAnnotations() {
    const picked = document.querySelectorAll('#choices .sc-helper-pick');
    for (const b of picked) {
      b.classList.remove('sc-helper-pick');
      b.style.removeProperty('outline'); b.style.removeProperty('outline-offset'); b.style.removeProperty('box-shadow');
    }
    const badges = document.querySelectorAll('#choices .sc-helper-badge');
    for (const b of badges) b.remove();
  }

  function markChoice(btn, tag) {
    if (!btn) return;
    btn.classList.add('sc-helper-pick');
    btn.style.setProperty('outline', '3px solid #f2cf4a', 'important');
    btn.style.setProperty('outline-offset', '2px', 'important');
    btn.style.setProperty('box-shadow', '0 0 0 6px rgba(242,207,74,.20)', 'important');
    let badge = btn.querySelector('.sc-helper-badge');
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'sc-helper-badge';
      badge.style.cssText = 'position:absolute!important;top:-11px!important;right:8px!important;z-index:3!important;background:#f2cf4a!important;color:#12261e!important;font:800 11px/18px system-ui,-apple-system,"Microsoft YaHei",sans-serif!important;letter-spacing:.02em!important;padding:0 6px!important;border-radius:5px!important;pointer-events:none!important;box-shadow:0 1px 4px rgba(0,0,0,.35)!important;';
      btn.appendChild(badge);
    }
    badge.textContent = tag || '推荐';
  }

  function handleReveal(ctx, ws, q, m) {
    clearAnnotations();
    let learnedNew = false;
    if (q.id && q.choices && q.choices[m.correct]) {
      const ch = q.choices[m.correct];
      const idStr = String(q.id);
      const isShortCodeId = /^(flag|shape):[a-z]{2}$/i.test(idStr);
      const isPicPick = q.kind === 'flagpick' && ch.pic != null;
      // Text questions: the answer text. Hashed picture questions (rflag:/rshape:/flag:<hex>/shape:<hex>):
      // the code or picture address of the right choice. Old-style flag:xx / shape:xx questions carry the
      // country code and are solved live; they are not stored (their id collides with the new flagpick ids).
      if (!/^m:/.test(idStr) && (!isShortCodeId || isPicPick)) {
        const ans = ch.t != null ? String(ch.t) : ch.cc != null ? String(ch.cc) : ch.pic != null ? String(ch.pic) : ch.flag != null ? String(ch.flag) : null;
        if (ans != null && rememberAnswer(ctx.lang || state.lang, q.id, ans)) {
          learnedNew = true;
          state.stats.learnedNow++;
        }
      }
    }
    let autoOk = null;
    if (state.autoFor === m.i && state.autoIdx != null) {
      autoOk = state.autoIdx === m.correct;
      if (autoOk) state.stats.autoCorrect++;
      toast(autoOk ? '自动作答正确 ✓' : '自动作答错误 ✗ · 正确：' + LETTERS[m.correct] + ' ' + choiceMain(q, m.correct), 2400);
    }
    state.revealed = { correct: m.correct, autoOk, learnedNew, youScore: m.you && m.you.score, oppScore: m.opp && m.opp.score };
    refreshHud();
  }

  function scheduleAutoNext() {
    if (!settings.autoNext) return;
    clearTimeout(state.nextTimer);
    state.nextTimer = setTimeout(() => {
      if (!settings.autoNext) return;
      const end = document.getElementById('end');
      const again = document.getElementById('again');
      if (end && !end.hidden && again && !again.disabled) {
        try { again.click(); toast('自动开始下一局'); } catch (e) {}
      } else if (end && !end.hidden) {
        scheduleAutoNext(); // page may still be settling
      }
    }, 1900);
  }

  // ---------------------------------------------------------------- HUD
  let ui = null;
  let host = null;

  const CSS = `
  * { box-sizing: border-box; }
  .hide { display: none !important; }
  .panel {
    width: 316px; background: #163326; color: #f3f0e3;
    border: 1px solid rgba(243,240,227,.22); border-radius: 16px; overflow: hidden;
    box-shadow: 0 18px 50px rgba(0,0,0,.5), 0 2px 0 rgba(0,0,0,.25);
    font-family: "Bricolage Grotesque", system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
    font-size: 13px; line-height: 1.4; text-align: left; direction: ltr;
  }
  .head { display: flex; align-items: center; gap: 10px; padding: 11px 10px 10px 13px;
    background: linear-gradient(135deg, #21503f, #163326); border-bottom: 1px solid rgba(243,240,227,.12); }
  .logo { width: 34px; height: 34px; border-radius: 9px; background: #f2cf4a; color: #12261e;
    display: grid; place-items: center; font-weight: 800; font-size: 14px; letter-spacing: -.04em; flex: none;
    box-shadow: 0 2px 0 #b99a1f; }
  .titles { min-width: 0; flex: 1; }
  .title { font-weight: 800; font-size: 14.5px; letter-spacing: -.01em; white-space: nowrap; }
  .sub { font-size: 11px; color: rgba(243,240,227,.62); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 1px; }
  .iconbtn { flex: none; width: 28px; height: 28px; border-radius: 8px; border: 1px solid rgba(243,240,227,.2);
    background: rgba(0,0,0,.14); color: #f3f0e3; cursor: pointer; font: 700 15px/1 system-ui, sans-serif; display: grid; place-items: center; padding: 0; }
  .iconbtn:hover { background: rgba(243,240,227,.12); }
  .toast { display: none; margin: 9px 13px 0; padding: 6px 9px; border-radius: 8px; background: rgba(242,207,74,.13);
    border: 1px solid rgba(242,207,74,.34); color: #f2cf4a; font-size: 12px; font-weight: 600; line-height: 1.35; }
  .toast.show { display: block; }
  .body { padding: 11px 13px 12px; display: grid; gap: 9px; }
  .ans { background: rgba(243,240,227,.06); border: 1px solid rgba(243,240,227,.15); border-radius: 12px; padding: 9px 11px 10px; }
  .ansTop { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .ansLabel { font-size: 10.5px; font-weight: 700; letter-spacing: .09em; color: rgba(243,240,227,.55); text-transform: uppercase; }
  .pill { font-size: 10.5px; font-weight: 800; padding: 2px 8px; border-radius: 999px; background: rgba(243,240,227,.13); color: #f3f0e3; white-space: nowrap; }
  .pill.exact { background: #f2cf4a; color: #12261e; }
  .pill.bank { background: #9fd8b5; color: #12261e; }
  .pill.unknown { background: rgba(240,128,111,.24); color: #ffb3a8; }
  .pill.guess { background: rgba(240,128,111,.24); color: #ffb3a8; }
  .ansMain { font-size: 20px; font-weight: 800; line-height: 1.22; letter-spacing: -.01em; margin-top: 5px; color: #f7f4e8; word-break: break-word; }
  .ansMain.dim { color: rgba(243,240,227,.45); font-size: 15px; font-weight: 600; }
  .ansExplain { font-size: 11.5px; line-height: 1.45; color: rgba(243,240,227,.62); margin-top: 4px; word-break: break-word; }
  .seg { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px; background: rgba(0,0,0,.22); border-radius: 10px; padding: 3px; }
  .seg button { border: 0; background: transparent; color: rgba(243,240,227,.7); font: 600 12px/1.2 "Bricolage Grotesque", system-ui, "Microsoft YaHei", sans-serif;
    padding: 7px 3px; border-radius: 8px; cursor: pointer; white-space: nowrap; }
  .seg button:hover { color: #f3f0e3; }
  .seg button.on { background: #f2cf4a; color: #12261e; font-weight: 800; }
  .row { display: flex; align-items: center; gap: 8px; }
  .rowLabel { font-size: 11.5px; color: rgba(243,240,227,.62); flex: none; }
  .row input[type=range] { flex: 1; min-width: 0; accent-color: #f2cf4a; height: 18px; margin: 0; cursor: pointer; }
  .val { width: 40px; text-align: right; font-size: 11.5px; font-variant-numeric: tabular-nums; color: #f3f0e3; flex: none; }
  .check { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #f3f0e3; cursor: pointer; user-select: none; }
  .check input { width: 15px; height: 15px; accent-color: #f2cf4a; margin: 0; cursor: pointer; }
  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
  .stat { background: rgba(243,240,227,.055); border-radius: 9px; padding: 6px 8px 7px; min-width: 0; }
  .stat b { display: block; font-size: 15px; font-weight: 800; line-height: 1.2; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .stat span { display: block; font-size: 10px; line-height: 1.3; color: rgba(243,240,227,.55); margin-top: 2px; }
  .country { border-top: 1px solid rgba(243,240,227,.12); padding-top: 9px; }
  .cLine { display: flex; align-items: center; gap: 8px; }
  .cFlag { width: 30px; height: 22px; border-radius: 3px; object-fit: cover; flex: none; background: #153328; box-shadow: 0 0 0 1.5px rgba(243,240,227,.45); }
  .cText { min-width: 0; flex: 1; }
  .cName { font-size: 12.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cNote { font-size: 10.5px; color: rgba(243,240,227,.55); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 1px; }
  .mini { flex: none; background: transparent; border: 1px solid rgba(243,240,227,.25); color: #f3f0e3; padding: 3px 8px; border-radius: 7px; font: 600 11px/1.4 system-ui, "Microsoft YaHei", sans-serif; cursor: pointer; }
  .mini:hover { background: rgba(243,240,227,.12); }
  .cHelp { font-size: 10.5px; line-height: 1.5; color: rgba(243,240,227,.5); margin-top: 6px; }
  .banbox { background: rgba(240,128,111,.14); border: 1px solid rgba(240,128,111,.45); border-radius: 10px; padding: 8px 10px; }
  .banTitle { font-size: 12px; font-weight: 800; color: #ffb3a8; }
  .banText { font-size: 11px; line-height: 1.45; color: rgba(243,240,227,.75); margin-top: 3px; word-break: break-word; }
  .banFix { margin-top: 6px; background: #f2cf4a; border: 0; color: #12261e; padding: 4px 10px; border-radius: 7px; font: 700 11.5px/1.4 system-ui, "Microsoft YaHei", sans-serif; cursor: pointer; }
  .foot { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; padding-top: 2px; }
  .linkbtn { background: none; border: 0; padding: 0; color: #f2cf4a; font: 600 11.5px/1.4 system-ui, "Microsoft YaHei", sans-serif; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
  .linkbtn:hover { color: #ffe27a; }
  .ver { margin-left: auto; font-size: 10.5px; color: rgba(243,240,227,.45); white-space: nowrap; }
  .bubble { position: fixed; right: 16px; bottom: 16px; width: 48px; height: 48px; border-radius: 50%;
    background: #f2cf4a; color: #12261e; display: grid; place-items: center; cursor: pointer; user-select: none;
    font: 800 15px/1 "Bricolage Grotesque", system-ui, sans-serif; letter-spacing: -.03em;
    box-shadow: 0 8px 24px rgba(0,0,0,.45), 0 2px 0 #b99a1f; border: 0; }
  .bubble:hover { transform: translateY(-1px); }
  .dot { position: absolute; top: 3px; right: 3px; width: 12px; height: 12px; border-radius: 50%; background: #7f8f86; border: 2px solid #163326; }
  .dot.exact { background: #f2cf4a; } .dot.bank { background: #9fd8b5; } .dot.unknown { background: #f0806f; }
  @media (max-width: 760px) {
    .panel { width: min(330px, calc(100vw - 24px)); }
    .body { max-height: calc(100vh - 110px); overflow-y: auto; }
  }
  `;

  function buildUI() {
    if (ui || !document.body) return;
    host = document.createElement('div');
    host.id = 'sc-helper-host';
    host.style.cssText = 'position:fixed;top:74px;right:14px;z-index:2147483647;pointer-events:none;';
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    shadow.appendChild(style);

    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div class="panel" id="panel" style="pointer-events:auto">
        <div class="head">
          <div class="logo">SC</div>
          <div class="titles">
            <div class="title">聪明国家助手</div>
            <div class="sub" id="sub">准备就绪</div>
          </div>
          <button class="iconbtn" id="minBtn" title="收起面板">—</button>
        </div>
        <div class="toast" id="toast"></div>
        <div class="body">
          <div class="ans">
            <div class="ansTop"><span class="ansLabel">本题答案</span><span class="pill" id="pill">待命</span></div>
            <div class="ansMain dim" id="ansMain">等待开局…</div>
            <div class="ansExplain" id="ansExplain">点击页面上的 Play a stranger 开始一局，这里会显示推荐答案。</div>
          </div>
          <div class="banbox hide" id="banBox">
            <div class="banTitle">检测到账号被停用</div>
            <div class="banText" id="banText">账号被停用期间无法开局。点下面的按钮会退出登录并切换到另一条匿名线路（www 子域，旧 Cookie 不共享），以新访客身份继续游戏（匿名不保留账号排名与聊天）。</div>
            <button class="banFix" id="banFix" type="button">退出登录并匿名继续</button>
          </div>
          <div class="seg" id="seg">
            <button type="button" data-mode="hint">仅提示</button>
            <button type="button" data-mode="auto">提示+自动</button>
            <button type="button" data-mode="all">全部自动</button>
          </div>
          <div class="row">
            <span class="rowLabel">答题延迟</span>
            <input type="range" id="delay" min="0" max="3000" step="50">
            <span class="val" id="delayVal">0.7s</span>
          </div>
          <label class="check"><input type="checkbox" id="autoNext"><span>自动开始下一局</span></label>
          <div class="stats">
            <div class="stat"><b id="stExact">0/0</b><span id="stExactSub">计算 0 · 题库 0</span></div>
            <div class="stat"><b id="stAuto">0</b><span id="stAutoSub">答对 0</span></div>
            <div class="stat"><b id="stBank">0</b><span id="stBankSub">内置 + 已学</span></div>
          </div>
          <div class="country">
            <div class="cLine">
              <img class="cFlag" id="cFlag" alt="" src="/flags/xx.svg">
              <div class="cText"><div class="cName" id="cName">检测中…</div><div class="cNote" id="cNote">服务器按 IP 判定</div></div>
              <button class="mini" id="cRetry" type="button">重新检测</button>
            </div>
            <div class="cHelp">国家由服务器按 IP 判定，网页脚本改不了。想换国家：把代理 / 节点切到目标国家后刷新页面（页面上的 ?cc= 参数无效）。</div>
          </div>
          <div class="foot">
            <button class="linkbtn" id="exportBtn" type="button">导出学习题库</button>
            <button class="linkbtn" id="importBtn" type="button">导入</button>
            <input type="file" id="importFile" accept=".json,application/json" style="display:none">
            <span class="ver">v${VERSION} · <span id="storeMode" title="题库存储位置：优先使用油猴扩展存储，否则退回浏览器 localStorage">存储</span> · 内置 <b id="bankSize">0</b> 题</span>
          </div>
        </div>
      </div>
      <button class="bubble hide" id="bubble" title="打开聪明国家助手" style="pointer-events:auto;position:relative">SC<span class="dot" id="dot"></span></button>
    `;
    shadow.appendChild(wrap);
    const $ = (id) => shadow.getElementById(id);
    ui = {
      shadow, panel: $('panel'), bubble: $('bubble'), dot: $('dot'),
      sub: $('sub'), toast: $('toast'), pill: $('pill'), ansMain: $('ansMain'), ansExplain: $('ansExplain'),
      seg: $('seg'), delay: $('delay'), delayVal: $('delayVal'), autoNext: $('autoNext'),
      stExact: $('stExact'), stExactSub: $('stExactSub'), stAuto: $('stAuto'), stAutoSub: $('stAutoSub'),
      stBank: $('stBank'), stBankSub: $('stBankSub'),
      cFlag: $('cFlag'), cName: $('cName'), cNote: $('cNote'), cRetry: $('cRetry'),
      exportBtn: $('exportBtn'), importBtn: $('importBtn'), importFile: $('importFile'), bankSize: $('bankSize'), storeMode: $('storeMode'),
      banBox: $('banBox'), banText: $('banText'), banFix: $('banFix'),
    };
    ui.storeMode.textContent = hasGM ? '油猴存储' : '本地存储';

    // events
    $('minBtn').addEventListener('click', () => setCollapsed(true));
    ui.bubble.addEventListener('click', () => setCollapsed(false));
    ui.seg.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-mode]');
      if (!b) return;
      settings.mode = b.dataset.mode; saveSettings(); refreshHud();
      toast(settings.mode === 'hint' ? '仅提示：高亮答案，不自动点击' : settings.mode === 'auto' ? '提示+自动：会做的题自动作答' : '全部自动：不会的题也会猜一个');
    });
    ui.delay.value = String(settings.delay);
    ui.delayVal.textContent = (settings.delay / 1000).toFixed(2) + 's';
    ui.delay.addEventListener('input', () => {
      settings.delay = Math.max(0, Math.min(3000, Number(ui.delay.value) || 0));
      ui.delayVal.textContent = (settings.delay / 1000).toFixed(2) + 's';
      saveSettings();
    });
    ui.autoNext.checked = !!settings.autoNext;
    ui.autoNext.addEventListener('change', () => {
      settings.autoNext = !!ui.autoNext.checked; saveSettings();
      if (settings.autoNext) {
        const end = document.getElementById('end');
        if (end && !end.hidden) scheduleAutoNext();
        toast('已开启：每局结束后自动开下一局');
      }
    });
    ui.cRetry.addEventListener('click', () => detectCountry(true));
    ui.banFix.addEventListener('click', () => { fixBan(); });
    ui.exportBtn.addEventListener('click', exportBank);
    ui.importBtn.addEventListener('click', () => ui.importFile.click());
    ui.importFile.addEventListener('change', importBank);

    applyCollapsed();
    refreshHud();
  }

  function setCollapsed(v) {
    settings.collapsed = !!v; saveSettings(); applyCollapsed();
  }
  function applyCollapsed() {
    if (!ui) return;
    const c = !!settings.collapsed;
    ui.panel.classList.toggle('hide', c);
    ui.bubble.classList.toggle('hide', !c);
  }

  function delayLabel(ms) { return (ms / 1000).toFixed(2).replace(/0$/, '') + 's'; }

  // ---------------------------------------------------------------- account suspension helper
  // The site shows a ban/suspension note (#banNote, html.isBanned) when the signed-in account is suspended.
  // A suspended account cannot start matches, so offer a one-click switch to anonymous play: sign out, drop
  // the site's device card / cached identity, keep our own settings+bank, reload.
  function checkBan() {
    let b = false;
    try { b = document.documentElement.classList.contains('isBanned') || !!document.getElementById('banNote'); } catch (e) {}
    if (b !== !!state.banned) { state.banned = b; refreshHud(); }
  }
  // The suspension is pinned to the account *and* to host-only HttpOnly cookies of this browser
  // (sc_ban / sc_gid on smartestcountry.com): page JavaScript can neither read nor delete them, and
  // /api/acct/logout only clears the account cookies (__Host-sc / __Secure-scu), so signing out and
  // reloading on the same host still looks banned. The site serves the same app on the www host and
  // on the apex host, and host-only cookies are not shared between them, so hopping to the other
  // host makes the server see a fresh anonymous visitor with a new device id.
  function otherHostUrl() {
    try {
      const u = new URL(location.href);
      u.hostname = location.hostname.toLowerCase() === 'www.smartestcountry.com' ? 'smartestcountry.com' : 'www.smartestcountry.com';
      u.searchParams.set('sc_anon', '1'); // remember the hop so a second ban does not bounce for ever
      return u.href;
    } catch (e) { return 'https://www.smartestcountry.com/?sc_anon=1'; }
  }
  async function fixBan() {
    let hopped = false;
    try { hopped = new URLSearchParams(location.search).get('sc_anon') === '1'; } catch (e) {}
    if (hopped) {
      toast('当前域名仍被停用：请在浏览器里清除本站 Cookie，或开无痕窗口继续', 4200);
      return;
    }
    // 1) sign the account out: the server clears __Host-sc / __Secure-scu (so the other host will not see the account either)
    try {
      await fetch('/api/acct/logout', {
        method: 'POST', credentials: 'include',
        headers: { 'content-type': 'application/json' }, body: '{}',
      });
    } catch (e) {}
    // 2) clear this tab's sessionStorage and the site's localStorage keys (keep our own sc_helper_* data)
    try { sessionStorage.clear(); } catch (e) {}
    try {
      const kill = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && !/^sc_helper_/.test(k)) kill.push(k);
      }
      for (const k of kill) localStorage.removeItem(k);
    } catch (e) {}
    // 3) hop to the other host (apex <-> www): host-only ban/device cookies are not sent there
    const target = otherHostUrl();
    let host = 'www.smartestcountry.com';
    try { host = new URL(target).hostname; } catch (e) {}
    toast('已退出登录，正在切换到另一条线路（' + host + '）…', 2400);
    setTimeout(() => {
      try { location.replace(target); } catch (e) { try { location.reload(); } catch (e2) {} }
    }, 350);
  }

  function refreshHud() {
    if (!ui) return;
    const q = state.q, sol = state.solution, rev = state.revealed;
    const lang = currentLang();

    // account suspension box
    if (ui.banBox) {
      ui.banBox.classList.toggle('hide', !state.banned);
      if (state.banned) {
        const note = document.getElementById('banNote');
        const txt = note ? note.textContent.trim().slice(0, 160) : '';
        ui.banText.textContent = (txt ? txt + ' ' : '') + '点按钮退出登录并切换到另一条匿名线路（www 子域，旧 Cookie 不共享）；若仍提示停用，请清除本站 Cookie 或使用无痕窗口。';
      }
    }

    // segmented control
    for (const b of ui.seg.querySelectorAll('button[data-mode]')) b.classList.toggle('on', b.dataset.mode === settings.mode);
    ui.autoNext.checked = !!settings.autoNext;

    // header sub
    let sub;
    if (q) sub = `第 ${q.i + 1}/${q.n} 题 · ${MODE_NAME[state.mode] || '综合知识'} · ${KIND_NAME[q.kind] || '题目'}`;
    else if (state.matchActive) sub = `对局中 · ${MODE_NAME[state.mode] || '综合知识'}`;
    else if (state.searching) sub = `正在匹配对手… · ${MODE_NAME[state.mode] || '综合知识'}`;
    else sub = `等待开局 · ${settings.mode === 'hint' ? '仅提示' : settings.mode === 'auto' ? '提示+自动' : '全部自动'}`;
    ui.sub.textContent = sub;

    // answer card
    if (q && sol) {
      if (rev) {
        ui.pill.className = 'pill exact';
        ui.pill.textContent = '正确答案';
        ui.ansMain.className = 'ansMain';
        setAnswerMain(q, rev.correct, '');
        let ex = rev.autoOk === true ? '自动作答正确 ✓' : rev.autoOk === false ? '自动作答错误 ✗' : '答案已公布';
        if (rev.learnedNew) ex += ' · 已学进本地题库';
        ui.ansExplain.textContent = ex + (typeof rev.youScore === 'number' ? ` · 当前比分 ${rev.youScore} : ${rev.oppScore}` : '');
      } else if (sol.index != null) {
        const bank = sol.confidence === 'bank';
        ui.pill.className = 'pill ' + (bank ? 'bank' : 'exact');
        ui.pill.textContent = bank ? '题库命中' : ((sol.type === 'flag' || sol.type === 'shape') ? '直接识别' : '实时计算');
        ui.ansMain.className = 'ansMain';
        setAnswerMain(q, sol.index, '');
        ui.ansExplain.textContent = (sol.explain || '') + (settings.mode === 'hint' ? ' · 已高亮，请自行点击' : '');
      } else {
        ui.pill.className = 'pill unknown';
        ui.pill.textContent = '未知';
        ui.ansMain.className = 'ansMain dim';
        ui.ansMain.textContent = '题库暂无此题';
        ui.ansExplain.textContent = settings.mode === 'all'
          ? '全部自动模式：将随机猜选一个，答完自动记住答案。'
          : '先自己选一个，公布答案后会自动记入本地题库，下次遇到就能秒答。';
      }
    } else if (state.matchActive) {
      ui.pill.className = 'pill';
      ui.pill.textContent = '准备中';
      ui.ansMain.className = 'ansMain dim';
      ui.ansMain.textContent = '等待下一题…';
      ui.ansExplain.textContent = '对手已回答或倒计时结束会自动进入下一题。';
    } else if (state.searching) {
      ui.pill.className = 'pill';
      ui.pill.textContent = '匹配中';
      ui.ansMain.className = 'ansMain dim';
      ui.ansMain.textContent = '正在寻找对手…';
      ui.ansExplain.textContent = '匹配成功后会自动开始，保持标签页在前台。';
    } else {
      ui.pill.className = 'pill';
      ui.pill.textContent = '待命';
      ui.ansMain.className = 'ansMain dim';
      ui.ansMain.textContent = '等待开局…';
      ui.ansExplain.textContent = '点击页面上的 Play a stranger 开始一局，这里会显示推荐答案。';
    }

    // stats
    const s = state.stats;
    ui.stExact.textContent = `${s.exact + s.bank}/${s.seen}`;
    ui.stExactSub.textContent = `计算 ${s.exact} · 题库 ${s.bank}`;
    const acc = s.autoSent ? Math.round((s.autoCorrect / s.autoSent) * 100) : 0;
    ui.stAuto.textContent = `${s.autoSent}`;
    ui.stAutoSub.textContent = `答对 ${s.autoCorrect}` + (s.autoSent ? ` · ${acc}%` : '');
    ui.stBank.textContent = `${bankCount(lang)}`;
    ui.stBankSub.textContent = s.learnedNow ? `本次新学 +${s.learnedNow}` : '内置 + 已学';
    ui.bankSize.textContent = String(bankCount(lang));

    // bubble dot color
    ui.dot.className = 'dot' + (q && sol && !rev ? (sol.index == null ? ' unknown' : sol.confidence === 'bank' ? ' bank' : ' exact') : '');
  }

  function renderCountry(cc) {
    if (!ui) return;
    cc = String(cc || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) {
      ui.cFlag.src = '/flags/xx.svg';
      ui.cName.textContent = '未检测到';
      ui.cNote.textContent = '服务器按 IP 判定';
      return;
    }
    state.country = cc;
    ui.cFlag.src = '/flags/' + cc.toLowerCase() + '.svg';
    ui.cFlag.style.display = '';
    ui.cName.textContent = `${countryName(cc)} · ${cc}`;
    ui.cNote.textContent = '服务器按网络出口 IP 判定';
  }

  async function detectCountry(manual) {
    if (!ui) return;
    if (manual) { ui.cName.textContent = '检测中…'; }
    try {
      const r = await fetch(location.origin + '/api/me', { cache: 'no-store' });
      const d = await r.json();
      state.countryChecked = true;
      if (d && d.cc) renderCountry(d.cc);
      if (manual) toast('当前国家：' + countryName(d.cc) + ' ' + flagEmoji(d.cc));
    } catch (e) {
      state.countryChecked = true;
      if (manual) { ui.cName.textContent = '检测失败'; ui.cNote.textContent = '无法访问 /api/me'; toast('检测失败，请检查网络'); }
    }
  }

  // ---------------------------------------------------------------- bank import / export
  function exportBank() {
    try {
      const payload = { app: 'smartest-country-helper', version: 1, exportedAt: new Date().toISOString(), bank: learned };
      const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'smartest-country-helper-bank.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('已导出本地学习题库（' + Object.keys(learned).reduce((n, l) => n + Object.keys(learned[l] || {}).length, 0) + ' 条）');
    } catch (e) { toast('导出失败：' + e.message); }
  }
  function importBank(ev) {
    const file = ev.target && ev.target.files && ev.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result || '{}'));
        const src = data && data.bank ? data.bank : data;
        let n = 0;
        if (src && typeof src === 'object') {
          for (const l in src) {
            const L = cleanLang(l);
            if (!src[l] || typeof src[l] !== 'object') continue;
            if (!learned[L]) learned[L] = {};
            for (const id in src[l]) {
              const v = src[l][id];
              if (typeof v === 'string' && !learned[L][id]) { learned[L][id] = v; n++; }
            }
          }
        }
        saveBankSoon();
        refreshHud();
        toast(n ? `已导入 ${n} 条新题目` : '没有新的题目（或格式无法识别）');
      } catch (e) { toast('导入失败：不是有效的 JSON'); }
      try { ev.target.value = ''; } catch (e) {}
    };
    reader.readAsText(file);
  }

  // ---------------------------------------------------------------- boot
  function boot() {
    buildUI();
    if (ui) {
      renderCountry(state.country || '');
      detectCountry(false);
      refreshHud();
      // the site fills #lang asynchronously after loading its strings; refresh once it is ready
      try {
        const langSel = document.getElementById('lang');
        if (langSel) langSel.addEventListener('change', () => refreshHud());
      } catch (e) {}
      setTimeout(refreshHud, 500);
      setTimeout(refreshHud, 1500);
      checkBan();
      setInterval(checkBan, 1200);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();

  // debug / test surface
  W.__scHelper = {
    version: VERSION, storage: STORE_KIND, hasGM,
    state, settings, get ui() { return ui; },
    solve: (q) => E.solve(q, state.lang || currentLang(), bankGet),
    bankGet, bankCount, guessIndex,
    detectCountry,
  };
})();

// ==UserScript==
// @name         哔哩净化 Pro · 全站广告屏蔽 + 直播画质锁定
// @namespace    workbuddy/bili-purifier-pro
// @version      1.0.2
// @description  全站广告清除(接口级过滤 + DOM槽位清理 + ShadowDOM评论区置顶广告) · 直播自动降画质解除(playurl qn改写 + 播放器实例守卫) · 视频页默认最高画质 · 前台控制台(Alt+B)
// @author       WorkBuddy
// @license      MIT
// @icon         https://raw.githubusercontent.com/StayAlivez/Web-scripts/main/bilibili-purifier-pro/icon.png
// @updateURL    https://raw.githubusercontent.com/StayAlivez/Web-scripts/main/bilibili-purifier-pro/bilibili-purifier-pro.user.js
// @downloadURL  https://raw.githubusercontent.com/StayAlivez/Web-scripts/main/bilibili-purifier-pro/bilibili-purifier-pro.user.js
// @match        *://www.bilibili.com/*
// @match        *://search.bilibili.com/*
// @match        *://live.bilibili.com/*
// @match        *://t.bilibili.com/*
// @match        *://space.bilibili.com/*
// @exclude      *://passport.bilibili.com/*
// @exclude      *://open.bilibili.com/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @noframes
// ==/UserScript==

(() => {
'use strict';

/* ============================================================
 * 0. 沙箱与基础工具
 * ============================================================ */
const W = (typeof unsafeWindow !== 'undefined') ? unsafeWindow : window;
const DOC = document;

function gmGet(key, def) {
  try { const v = GM_getValue(key); if (v !== undefined && v !== null) return v; } catch (e) {}
  try { const v = localStorage.getItem('wbp:' + key); if (v !== null) return JSON.parse(v); } catch (e) {}
  return def;
}
function gmSet(key, val) {
  try { GM_setValue(key, val); } catch (e) {
    try { localStorage.setItem('wbp:' + key, JSON.stringify(val)); } catch (e2) {}
  }
}

// URL 查询参数替换（保留顺序，剔除旧值追加新值）
function setQueryParam(url, key, val) {
  const hashIdx = url.indexOf('#');
  let base = url, tail = '';
  if (hashIdx >= 0) { base = url.slice(0, hashIdx); tail = url.slice(hashIdx); }
  const qIdx = base.indexOf('?');
  if (qIdx < 0) return base + '?' + key + '=' + encodeURIComponent(val) + tail;
  const root = base.slice(0, qIdx), q = base.slice(qIdx + 1);
  const parts = q.split('&').filter(p => p && p !== key && !p.startsWith(key + '='));
  parts.push(key + '=' + encodeURIComponent(val));
  return root + '?' + parts.join('&') + tail;
}
function getQueryParam(url, key) {
  const qIdx = url.indexOf('?');
  if (qIdx < 0) return null;
  const hashIdx = url.indexOf('#');
  const q = url.slice(qIdx + 1, hashIdx >= 0 ? hashIdx : undefined);
  for (const p of q.split('&')) {
    if (p.startsWith(key + '=')) return decodeURIComponent(p.slice(key.length + 1));
    if (p === key) return '';
  }
  return null;
}

/* ============================================================
 * 1. 配置（GM 持久化）
 * ============================================================ */
const DEFAULTS = {
  master: true,          // 总开关
  netFilter: true,       // 接口级广告过滤（推荐流/动态流）
  domClean: true,        // DOM 广告清理（含 CSS 注入）
  commentTopAd: true,    // 评论区置顶广告评论（ShadowDOM）
  hideMiniMask: true,    // 关闭登录弹窗遮罩
  autoContinue: true,    // 自动点击「继续观看」
  hideHomeBanner: true,  // 隐藏首页顶部活动 banner
  liveQualityLock: true, // 直播画质锁定（解除自动降画质）
  liveTarget: 'auto',    // 'auto' | '10000'(原画) | '20000'(4K50帧) | '400'(4K) | '300'(杜比) | '250'(1080P) | '4'(720P)
  videoMaxQuality: true, // 视频页请求最高画质
  logVerbose: false,
};
const cfg = Object.assign({}, DEFAULTS, gmGet('cfg', {}) || {});
const saveCfg = () => gmSet('cfg', cfg);

const state = {
  lastPage: null,
  netCount: 0,   // 接口层移除广告条目数
  domCount: 0,   // DOM 层隐藏广告数
  cmtCount: 0,   // 评论区广告评论数
  liveCurQn: 0,      // 直播当前 qn
  liveTargetQn: 0,   // 直播目标 qn
  liveAcceptMax: 0,  // 服务端可用最高 qn
  liveBaseQn: 0,     // 服务端返回基准 qn
  videoQn: 0,        // 视频页当前 qn
  panelHidden: false,
};

/* ============================================================
 * 2. 日志（环形缓冲 + 面板显示）
 * ============================================================ */
const LOG_CAP = 60;
const logBuf = [];
function log(msg) {
  const t = new Date();
  const hh = String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0') + ':' + String(t.getSeconds()).padStart(2, '0');
  logBuf.push({ time: hh, msg: String(msg) });
  if (logBuf.length > LOG_CAP) logBuf.shift();
  console.log('%c[哔哩净化Pro]%c ' + hh + ' ' + msg, 'color:#fb7299;font-weight:bold', 'color:inherit');
  if (typeof refreshStatus === 'function') refreshStatus();
}
function logv(msg) { if (cfg.logVerbose) log(msg); }

/* ============================================================
 * 3. 页面类型判定
 * ============================================================ */
function pageType() {
  const h = location.hostname, p = location.pathname;
  if (h === 'live.bilibili.com') return 'live';
  if (h === 'search.bilibili.com') return 'search';
  if (h === 't.bilibili.com' || p.startsWith('/opus/') || p.startsWith('/dynamic')) return 'dyn';
  if (p.startsWith('/video/') || p.startsWith('/bangumi/') || p.startsWith('/festival/') || p.startsWith('/cheese/')) return 'video';
  if (h === 'space.bilibili.com') return 'space';
  return 'home';
}
const PAGE_NAME = { home: '首页', video: '视频/番剧', live: '直播', search: '搜索', dyn: '动态', space: '空间' };

/* ============================================================
 * 4. 网络层 Hook：fetch + XMLHttpRequest
 *    - 请求 URL 改写管线（直播/视频 qn 提升）
 *    - 响应体改写管线（推荐流/动态流广告过滤、DASH 排序、直播可用档探测）
 * ============================================================ */
const reqRewriters = [];   // url => url | null
const bodyRewriters = [];  // (url, text) => text | null
const bodyWatchers = new Set(); // 需要读取响应的 URL 特征

function rewriteRequestUrl(url) {
  if (!cfg.master) return url;
  for (const fn of reqRewriters) {
    try { const r = fn(url); if (r) url = r; } catch (e) {}
  }
  return url;
}
function rewriteResponseBody(url, text) {
  if (!cfg.master) return text;
  for (const fn of bodyRewriters) {
    try { const r = fn(url, text); if (r != null) text = r; } catch (e) {}
  }
  return text;
}
function needBodyRewrite(url) {
  if (!cfg.master) return false;
  for (const sig of bodyWatchers) if (url.includes(sig)) return true;
  return false;
}

/* ---- 4.1 直播 playurl：请求 qn 提升（解除初始档位与自动降质的核心） ---- */
const LIVE_PLAYURL_SIGS = [
  'xlive/web-room/v2/index/getRoomPlayInfo',
  'xlive/web-room/v1/index/getRoomPlayInfo',
];
function liveTargetQn() {
  // auto：优先收敛到服务端实际授权返回的基准档（base_qn 即请求最高档后的真实可达值），避免守卫循环切换
  if (cfg.liveTarget === 'auto') return state.liveBaseQn || state.liveAcceptMax || 10000;
  const n = parseInt(cfg.liveTarget, 10);
  return isFinite(n) ? n : 10000;
}
reqRewriters.push(url => {
  if (!cfg.liveQualityLock) return null;
  let hit = null;
  for (const s of LIVE_PLAYURL_SIGS) if (url.includes(s)) { hit = s; break; }
  if (!hit) return null;
  const cur = getQueryParam(url, 'qn');
  const target = liveTargetQn();
  if (cur !== null && Number(cur) >= target && cur !== '0') return null; // 已是目标档
  const nu = setQueryParam(url, 'qn', target);
  logv('直播 playurl 请求 qn: ' + (cur == null ? '(缺省)' : cur) + ' → ' + target);
  return nu;
});

/* ---- 4.2 视频/番剧 playurl：请求最高画质（服务端按权限自动降档，安全） ----
 * fnval=4048 = DASH(16) + HDR(64) + 4K(128) + 杜比音频(256) + 杜比视界(512) + 8K(1024) + AV1(2048)
 * wbi 签名对 playurl 长期宽松（Bilibili-Evolved 同方案），失败则维持原参数，无副作用 */
const VIDEO_PLAYURL_RE = /(x\/player\/(wbi\/)?(playurl|v2)|pgc\/player\/web(\/v2)?\/playurl|pugv\/player\/web\/playurl)/;
reqRewriters.push(url => {
  if (!cfg.videoMaxQuality) return null;
  if (!VIDEO_PLAYURL_RE.test(url)) return null;
  let nu = url;
  const qn = getQueryParam(url, 'qn');
  if (qn === null || Number(qn) < 127) nu = setQueryParam(nu, 'qn', 127);
  const fnval = getQueryParam(url, 'fnval');
  if (fnval === null || Number(fnval) < 4048) nu = setQueryParam(nu, 'fnval', 4048);
  if (!url.includes('fourk=')) nu = setQueryParam(nu, 'fourk', 1);
  return nu === url ? null : nu;
});

/* ---- 4.3 首页/分区推荐流广告条目过滤（接口级：广告根本不渲染，无空洞） ---- */
function isRcmdAd(item) {
  if (!item || typeof item !== 'object') return false;
  if (item.goto === 'cm') return true;                       // 商业广告
  if (item.is_ad === 1 || item.is_ad === true) return true;
  if (item.ad_cb || item.cm_mark) return true;
  if (item.business_info && item.business_info.is_ad_loc) return true;
  if (item.creative_id) return true;                          // 创意广告 ID
  if (item.cmd && typeof item.cmd === 'string' && /^AD(?!D)/.test(item.cmd)) return true;
  if (cfg.hideHomeBanner && item.goto === 'web') return true; // 活动/推广跳转卡
  return false;
}
const RCMD_RE = /x\/web-interface\/(wbi\/)?index\/top\/rcmd|x\/web-interface\/rcmd/;
bodyRewriters.push((url, text) => {
  if (!cfg.netFilter) return null;
  if (!RCMD_RE.test(url)) return null;
  try {
    const j = JSON.parse(text);
    const items = j && j.data && j.data.items;
    if (Array.isArray(items)) {
      const kept = items.filter(it => !isRcmdAd(it));
      const removed = items.length - kept.length;
      if (removed > 0) {
        j.data.items = kept;
        state.netCount += removed;
        log('接口层移除推荐流广告 × ' + removed);
        return JSON.stringify(j);
      }
    }
  } catch (e) {}
  return null;
});

/* ---- 4.4 动态流官方推广卡过滤（module_dynamic.additional 的 COMMON 推广位） ---- */
bodyRewriters.push((url, text) => {
  if (!cfg.netFilter) return null;
  if (!url.includes('/x/polymer/web-dynamic/')) return null;
  try {
    const j = JSON.parse(text);
    const items = j && j.data && (j.data.items || (j.data.cards && null));
    if (Array.isArray(items)) {
      let removed = 0;
      j.data.items = items.filter(it => {
        try {
          const md = it && it.modules && it.modules.module_dynamic;
          const ad = md && md.additional && md.additional.type === 'ADDITIONAL_TYPE_COMMON';
          if (ad) removed++;
          return !ad;
        } catch (e) { return true; }
      });
      if (removed > 0) {
        state.netCount += removed;
        log('接口层移除动态推广卡 × ' + removed);
        return JSON.stringify(j);
      }
    }
  } catch (e) {}
  return null;
});

/* ---- 4.5 直播 playurl 响应探测：记录可用最高档（auto 目标依据） ---- */
bodyWatchers.add('getRoomPlayInfo');
bodyRewriters.push((url, text) => {
  if (!url.includes('getRoomPlayInfo')) return null;
  try {
    const j = JSON.parse(text);
    const streams = j && j.data && j.data.playurl_info && j.data.playurl_info.playurl && j.data.playurl_info.playurl.stream;
    if (Array.isArray(streams)) {
      let acceptMax = 0, base = 0;
      for (const s of streams) {
        for (const f of (s.format || [])) {
          for (const c of (f.codec || [])) {
            base = Math.max(base, c.base_qn || 0);
            for (const q of (c.accept_qn || [])) acceptMax = Math.max(acceptMax, q | 0);
          }
        }
      }
      state.liveBaseQn = base;
      if (acceptMax > 0) {
        state.liveAcceptMax = acceptMax;
        logv('直播可用最高档 qn=' + acceptMax + '，服务端基准 qn=' + base);
      }
    }
  } catch (e) {}
  return null; // 只观测，不改写响应体
});

/* ---- 4.6 视频 playurl 响应：DASH 视频轨按清晰度降序（兜底保证选到最高档） ---- */
bodyWatchers.add('/x/player/');
bodyWatchers.add('/pgc/player/');
bodyWatchers.add('/pugv/player/');
bodyRewriters.push((url, text) => {
  if (!cfg.videoMaxQuality) return null;
  if (!VIDEO_PLAYURL_RE.test(url)) return null;
  try {
    const j = JSON.parse(text);
    const d = j && j.data;
    if (!d) return null;
    if (d.quality) state.videoQn = d.quality;
    const dash = d.dash;
    if (dash && Array.isArray(dash.video) && dash.video.length > 1) {
      dash.video.sort((a, b) => ((b.id - a.id) || ((b.bandwidth || 0) - (a.bandwidth || 0))));
      logv('DASH 视频轨重排为清晰度降序');
      return JSON.stringify(j);
    }
  } catch (e) {}
  return null;
});

/* ---- 4.7 fetch 劫持 ---- */
const origFetch = W.fetch;
if (typeof origFetch === 'function') {
  const patchedFetch = function (input, init) {
    try {
      if (typeof input === 'string') {
        input = rewriteRequestUrl(input);
        const p = origFetch.call(W, input, init);
        if (!needBodyRewrite(input)) return p;
        return p.then(resp => {
          try {
            const u = (resp && resp.url) || input;
            if (!needBodyRewrite(u)) return resp;
            return resp.clone().text().then(t => {
              const nt = rewriteResponseBody(u, t);
              if (nt === t) return resp;
              return new Response(nt, { status: resp.status, statusText: resp.statusText, headers: resp.headers });
            }).catch(() => resp);
          } catch (e) { return resp; }
        });
      }
      if (input && typeof input === 'object' && typeof input.url === 'string' && !input.body) {
        const nu = rewriteRequestUrl(input.url);
        if (nu !== input.url) return patchedFetch(nu, init || input);
      }
    } catch (e) {}
    return origFetch.call(W, input, init);
  };
  try { W.fetch = patchedFetch; } catch (e) { try { W.fetch = patchedFetch.bind(W); } catch (e2) {} }
}

/* ---- 4.8 XHR 劫持（open 改 URL + send 装 response 遮蔽 getter） ---- */
(function hookXHR() {
  const XHR = W.XMLHttpRequest;
  if (!XHR || !XHR.prototype) return;
  const proto = XHR.prototype;
  const origOpen = proto.open;
  const origSend = proto.send;

  proto.open = function (method, url, ...rest) {
    try {
      url = String(url);
      this.__wbp_url = url;
      const nu = rewriteRequestUrl(url);
      this.__wbp_url = nu;
      return origOpen.call(this, method, nu, ...rest);
    } catch (e) {
      return origOpen.call(this, method, url, ...rest);
    }
  };

  proto.send = function (...args) {
    const xhr = this;
    try {
      const url = xhr.__wbp_url || '';
      if (needBodyRewrite(url)) {
        const rt = xhr.responseType;
        if (rt === 'text' || rt === '') {
          let done = false, cached = null;
          const nativeText = Object.getOwnPropertyDescriptor(XHR.prototype, 'responseText');
          Object.defineProperty(xhr, 'responseText', {
            configurable: true,
            get() {
              const t = nativeText.get.call(xhr);
              if (xhr.readyState === 4) {
                if (!done) { done = true; cached = rewriteResponseBody(url, t); }
                return cached;
              }
              return t;
            }
          });
          const nativeResp = Object.getOwnPropertyDescriptor(XHR.prototype, 'response');
          Object.defineProperty(xhr, 'response', {
            configurable: true,
            get() {
              const v = nativeResp.get.call(xhr);
              if (xhr.readyState === 4 && typeof v === 'string') {
                if (!done) { done = true; cached = rewriteResponseBody(url, v); }
                return cached;
              }
              return v;
            }
          });
        } else if (rt === 'json') {
          let done = false, cached = null;
          const nativeResp = Object.getOwnPropertyDescriptor(XHR.prototype, 'response');
          Object.defineProperty(xhr, 'response', {
            configurable: true,
            get() {
              const v = nativeResp.get.call(xhr);
              if (xhr.readyState === 4 && v && !done) {
                done = true;
                try { cached = JSON.parse(rewriteResponseBody(url, JSON.stringify(v))) || v; }
                catch (e) { cached = v; }
                return cached;
              }
              return v;
            }
          });
        }
      }
    } catch (e) {}
    return origSend.apply(xhr, args);
  };
})();

/* ============================================================
 * 5. CSS 注入（广告静态隐藏，自动覆盖后插入元素）
 * ============================================================ */
const CSS_ID = 'wbp-purifier-css';
const AD_CSS = `
/* ===== 独立广告位 / 播放页广告容器 ===== */
#slide_ad, .slide-ad-exp, .video-card-ad-small, .video-card-ad-small-inner,
.strip-ad, .strip-ad-inner, .left-banner, .right-bottom-banner,
.ad-floor-exp, .ad-floor-cover, .ad-report.strip-ad, .ad-report-inner,
.bpx-player-adv-dm-wrap, .activity-m-v1,
.video-page-special-card-small, .video-page-game-card-small,
.adcard, .adcard-content { display: none !important; }
/* ===== 登录弹窗遮罩 ===== */
.wbp-hide-mask .bili-mini-mask, .bili-mini-mask { display: none !important; }
/* ===== 推广卡容器级（cm 计费跳转包装判据，双条件防误伤） ===== */
.bili-feed-card:has(a[href*="cm.bilibili.com"][data-target-url]),
.feed-card:has(a[href*="cm.bilibili.com"][data-target-url]),
.bili-video-card:has(> a[href*="cm.bilibili.com"][data-target-url]),
.bili-video-card:has(.bili-video-card__info--ad),
.bili-video-card:has(.bili-video-card__info--creative-ad),
.bili-video-card:has(.bili-video-card__stats--ad) { display: none !important; }
`;
const AD_CSS_BANNER = `.bili-banner { display: none !important; }`;

let cssInjected = false;
function injectCSS() {
  if (cssInjected || !cfg.master) return;
  let head = null;
  try { head = DOC.head || DOC.documentElement; } catch (e) {}
  if (!head) { setTimeout(injectCSS, 80); return; }
  try {
    if (DOC.getElementById(CSS_ID)) { cssInjected = true; return; }
    const s = DOC.createElement('style');
    s.id = CSS_ID;
    s.textContent = AD_CSS + (cfg.hideHomeBanner ? AD_CSS_BANNER : '');
    head.appendChild(s);
    cssInjected = true;
    logv('广告隐藏 CSS 已注入');
  } catch (e) { setTimeout(injectCSS, 80); }
}

/* ============================================================
 * 6. DOM 清扫器（MutationObserver + 定时兜底 + 槽位安全闸）
 * ============================================================ */
const handled = new WeakSet();
let mo = null;
let scanTimer = 0;

function hideSlot(el, reason) {
  let target = el;
  const card = el.closest('.bili-feed-card, .feed-card, .bili-video-card, .video-card');
  if (card) target = card;
  if (handled.has(target) || handled.has(el)) return;
  try {
    const r = target.getBoundingClientRect();
    // 槽位安全闸：候选必须「像一张卡片」，否则只隐藏命中的小元素，防止误藏整块容器
    if (target !== el && r.width > 0 && (r.width > 700 || r.height > innerHeight * 0.9)) {
      target = el;
    }
  } catch (e) {}
  try {
    target.style.setProperty('display', 'none', 'important');
    handled.add(target); handled.add(el);
    state.domCount++;
    logv('DOM 隐藏广告(' + reason + ')');
  } catch (e) {}
}

function sweepDom() {
  if (!cfg.master || !cfg.domClean) return;

  // 1) 「广告」文本角标 / 角标类名
  const badges = DOC.querySelectorAll('span.bili-video-card__stats--text, .bili-video-card__stats--ad');
  for (const sp of badges) {
    const txt = (sp.textContent || '').trim();
    if (txt === '广告' || txt === '商业推广' || sp.classList.contains('bili-video-card__stats--ad')) {
      hideSlot(sp, 'badge');
    }
  }

  // 2) cm 计费跳转包装的推广卡（双条件：cm 域名 + data-target-url；搜索页放宽为单条件）
  const adLinks = DOC.querySelectorAll('a[href*="cm.bilibili.com"]');
  for (const a of adLinks) {
    if (a.hasAttribute('data-target-url') || pageType() === 'search') {
      hideSlot(a, 'adlink');
    }
  }

  // 3) .ad-report 大容器：仅当内部确有广告内容时隐藏
  const reports = DOC.querySelectorAll('.ad-report');
  for (const r of reports) {
    if (handled.has(r)) continue;
    const hasAd = r.querySelector('a[href*="cm.bilibili.com"], .strip-ad, .slide-ad-exp, .ad-report-inner');
    const txt = (r.textContent || '').slice(0, 200);
    if (hasAd || /广告|商业推广/.test(txt)) hideSlot(r, 'ad-report');
  }

  // 4) 独立广告位（CSS 已覆盖，DOM 层对懒加载兜底 display）
  const fixed = DOC.querySelectorAll('#slide_ad, .slide-ad-exp, .video-card-ad-small, .video-page-special-card-small, .video-page-game-card-small, .activity-m-v1');
  for (const el of fixed) {
    if (!handled.has(el) && el.style.display !== 'none') {
      el.style.setProperty('display', 'none', 'important');
      handled.add(el);
      state.domCount++;
    }
  }
}

function scheduleSweep() {
  if (scanTimer) return;
  scanTimer = setTimeout(() => { scanTimer = 0; sweepDom(); scanCommentAds(); }, 300);
}

function installObserver() {
  if (mo) return;
  try {
    if (!DOC.documentElement) { setTimeout(installObserver, 100); return; }
    mo = new MutationObserver(scheduleSweep);
    mo.observe(DOC.documentElement, { childList: true, subtree: true });
    logv('MutationObserver 已安装');
  } catch (e) {
    setTimeout(installObserver, 200);
  }
}

/* ============================================================
 * 7. 评论区置顶广告（新版评论为 Web Components + ShadowDOM）
 * ============================================================ */
const SAFE_DATA_TYPES = new Set(['seek', 'mention', 'search']);
function isUnsafeCommentLink(a) {
  try {
    const dt = a.getAttribute && a.getAttribute('data-type');
    if (dt && SAFE_DATA_TYPES.has(dt)) return false;
    const href = (a.getAttribute && a.getAttribute('href')) || '';
    if (!href || /^(javascript:|#|mailto:)/i.test(href)) return false;
    let abs = href;
    if (href.startsWith('//')) abs = 'https:' + href;
    else if (href.startsWith('/')) abs = 'https://www.bilibili.com' + href;
    try { abs = new URL(abs, location.href).href; } catch (e) { return false; }
    // 站内视频/短链 = 安全；站内其他活动页(blackboard/mall/h5 等)与一切站外链接 = 推广
    if (/^https?:\/\/([^/]*\.)?b23\.tv\//i.test(abs)) return false;
    if (/^https?:\/\/([^/]*\.)?bilibili\.com\//i.test(abs)) {
      if (/\/video\/|\/BV/i.test(abs)) return false;
      return true;
    }
    return true;
  } catch (e) { return false; }
}
function walkDeep(root, cb, depth) {
  if (depth > 8) return;
  cb(root);
  let all;
  try { all = root.querySelectorAll('*'); } catch (e) { return; }
  for (const el of all) {
    if (el.shadowRoot) walkDeep(el.shadowRoot, cb, depth + 1);
  }
}
function isPinnedThread(t) {
  try {
    if (t.querySelector('bili-comment-pinned-renderer, [class*="pinned"], [class*="Pinned"]')) return true;
    // Shadow 内浅扫「置顶」徽标
    let pinned = false;
    walkDeep(t, root => {
      if (pinned) return;
      const nodes = root.querySelectorAll('span, div, p, bili-comment-pinned-info-renderer, [class*="badge"]');
      for (const n of nodes) {
        const s = (n.textContent || '').trim();
        if (s === '置顶' || s === 'UP主置顶') { pinned = true; return; }
      }
    }, 0);
    return pinned;
  } catch (e) { return false; }
}
function scanCommentAds() {
  if (!cfg.master || !cfg.commentTopAd) return;
  let hosts;
  try { hosts = DOC.querySelectorAll('bili-comments'); } catch (e) { return; }
  for (const h of hosts) {
    const sr = h.shadowRoot;
    if (!sr) continue;
    let threads;
    try { threads = sr.querySelectorAll('bili-comment-thread-renderer'); } catch (e) { continue; }
    threads.forEach((t, idx) => {
      if (handled.has(t)) return;
      const pinned = idx === 0 || isPinnedThread(t);
      if (!pinned) return;
      let bad = false;
      walkDeep(t, root => {
        if (bad) return;
        const links = root.querySelectorAll('a[href]');
        for (const a of links) {
          if (isUnsafeCommentLink(a)) { bad = true; return; }
        }
      }, 0);
      if (bad) {
        try {
          t.style.setProperty('display', 'none', 'important');
          handled.add(t);
          state.cmtCount++;
          log('隐藏评论区置顶广告评论');
        } catch (e) {}
      }
    });
  }
}

/* ============================================================
 * 8. 自动「继续观看」（视频长时间暂停弹窗）
 * ============================================================ */
function autoContinueTick() {
  if (!cfg.master || !cfg.autoContinue) return;
  const t = pageType();
  if (t !== 'video' && t !== 'bangumi') return;
  let box;
  try { box = DOC.querySelector('.bpx-player-container, #bilibili-player'); } catch (e) { return; }
  if (!box) return;
  let nodes;
  try { nodes = box.querySelectorAll('button, [class*="continue"], [class*="Continue"]'); } catch (e) { return; }
  for (const n of nodes) {
    const s = (n.textContent || '').trim();
    if (s.length <= 8 && /继续观看|继续播放/.test(s)) {
      try { n.click(); log('已自动点击「继续观看」'); } catch (e) {}
      return;
    }
  }
}

/* ============================================================
 * 9. 直播画质守卫（解除自动降画质的运行时兜底）
 *    三层防线：
 *    (a) playurl 请求 qn 改写 → 初始与重请求均为最高档
 *    (b) 响应探测可用最高档 → auto 目标
 *    (c) 播放器实例守卫：轮询 getPlayQuality，低于目标则 switchQuality 顶回
 * ============================================================ */
const LIVE_QN_NAME = {
  0: '流畅', 2: '高清', 4: '蓝光720P', 5: '超清1080P', 6: '原画',
  250: '高清1080P', 300: '杜比', 400: '4K', 10000: '原画', 20000: '4K50帧',
};
function qnName(q) { return LIVE_QN_NAME[q] || ('qn' + q); }

const LiveGuard = {
  timer: null,
  coolUntil: 0,
  failStreak: 0,
  paused: false,
  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), 2500);
    logv('直播画质守卫已启动');
  },
  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  },
  reset() { this.coolUntil = 0; this.failStreak = 0; this.paused = false; },
  tick() {
    if (!cfg.master || !cfg.liveQualityLock) { state.liveCurQn = 0; return; }
    if (pageType() !== 'live') return;
    const now = Date.now();
    if (now < this.coolUntil) return;
    const lp = W.livePlayer || W.player;
    if (!lp) return;
    let cur = 0;
    try { cur = lp.getPlayQuality && lp.getPlayQuality(); } catch (e) { return; }
    if (!cur || typeof cur !== 'number') return;
    state.liveCurQn = cur;
    if (this.paused) return;
    const target = liveTargetQn();
    state.liveTargetQn = target;
    if (cur < target) {
      try {
        if (typeof lp.switchQuality === 'function') {
          this.failStreak++;
          lp.switchQuality(target);
          log('直播画质 ' + qnName(cur) + ' → 尝试切至 ' + qnName(target));
          this.coolUntil = Date.now() + 12000;
          if (this.failStreak >= 3) {
            this.paused = true;
            this.coolUntil = Date.now() + 5 * 60000;
            log('目标档位连续 3 次未生效（可能无权限），守卫暂停 5 分钟');
          }
        }
      } catch (e) {}
    } else {
      this.failStreak = 0;
    }
  },
};

/* ============================================================
 * 10. SPA 路由感知
 * ============================================================ */
function installRouteHook() {
  try {
    for (const m of ['pushState', 'replaceState']) {
      const orig = history[m];
      if (typeof orig !== 'function') continue;
      history[m] = function (...a) {
        const r = orig.apply(this, a);
        setTimeout(onRoute, 150);
        return r;
      };
    }
    addEventListener('popstate', () => setTimeout(onRoute, 150), { passive: true });
  } catch (e) {}
}
function onRoute() {
  const t = pageType();
  if (t === state.lastPage) return;
  state.lastPage = t;
  LiveGuard.reset();
  logv('路由切换 → ' + (PAGE_NAME[t] || t));
  if (t === 'live') LiveGuard.start();
  refreshStatus();
}

/* ============================================================
 * 11. 前台控制台（悬浮面板）
 * ============================================================ */
let panel = null;
const $p = sel => panel ? panel.querySelector(sel) : null;

function buildPanel() {
  if (panel || !DOC.body) return;
  panel = DOC.createElement('div');
  panel.id = 'wbp-panel';
  panel.innerHTML = `
<style>
#wbp-panel{position:fixed;right:16px;top:88px;z-index:2147483647;width:238px;
  font:12px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;color:#e9edf5;
  background:rgba(18,22,34,.88);border:1px solid rgba(251,114,153,.35);border-radius:12px;
  box-shadow:0 10px 32px rgba(0,0,0,.4);backdrop-filter:blur(10px);user-select:none;overflow:hidden}
#wbp-panel .hd{display:flex;align-items:center;justify-content:space-between;padding:9px 12px;
  background:linear-gradient(90deg,rgba(251,114,153,.22),transparent);font-weight:600;cursor:grab;font-size:12.5px}
#wbp-panel .hd:active{cursor:grabbing}
#wbp-panel .hd .t{display:flex;align-items:center;gap:6px}
#wbp-panel .dot{display:inline-block;width:7px;height:7px;border-radius:50%;
  background:#4ade80;box-shadow:0 0 8px #4ade80}
#wbp-panel .dot.off{background:#f87171;box-shadow:0 0 8px #f87171}
#wbp-panel .hd .op{display:flex;gap:8px}
#wbp-panel .hd .op span{cursor:pointer;opacity:.65;font-size:13px;line-height:1}
#wbp-panel .hd .op span:hover{opacity:1}
#wbp-panel .bd{padding:8px 12px 12px}
#wbp-panel.min .bd{display:none}
#wbp-panel .stat{margin:2px 0;opacity:.92;display:flex;justify-content:space-between}
#wbp-panel .stat b{font-variant-numeric:tabular-nums;color:#ffb3c7;font-weight:600}
#wbp-panel .sw{display:flex;justify-content:space-between;align-items:center;margin:4px 0;opacity:.95}
#wbp-panel .sw label{cursor:pointer}
#wbp-panel .sw input{accent-color:#fb7299;cursor:pointer;transform:scale(.9);vertical-align:-2px;margin-right:4px}
#wbp-panel select{width:100%;margin:5px 0;background:rgba(255,255,255,.07);color:#e9edf5;
  border:1px solid rgba(251,114,153,.3);border-radius:6px;padding:3px 6px;font-size:11.5px;outline:none;cursor:pointer}
#wbp-panel select option{background:#121622;color:#e9edf5}
#wbp-panel .lg{margin:7px 0 8px;background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.08);
  border-radius:7px;padding:5px 7px;height:96px;overflow-y:auto;font:10.5px/1.5 Consolas,Menlo,monospace;
  color:#9aa7bd;user-select:text;white-space:pre-wrap;word-break:break-all}
#wbp-panel .lg .em{color:#ffb3c7}
#wbp-panel .lg .tm{opacity:.5;margin-right:4px}
#wbp-panel .btns{display:grid;grid-template-columns:1fr 1fr;gap:6px}
#wbp-panel button{cursor:pointer;border:1px solid rgba(251,114,153,.35);border-radius:7px;
  background:rgba(255,255,255,.06);color:#e9edf5;padding:4px 6px;font-size:11.5px}
#wbp-panel button:hover{background:rgba(251,114,153,.22)}
#wbp-panel button.on{background:rgba(74,222,128,.18);border-color:rgba(74,222,128,.55);color:#bbf7d0}
#wbp-panel .tip{margin-top:6px;font-size:10px;opacity:.5;line-height:1.45}
#wbp-panel.hidden{display:none!important}
#wbp-ball{position:fixed;right:16px;top:88px;z-index:2147483647;width:38px;height:38px;border-radius:50%;
  background:linear-gradient(135deg,#fb7299,#fc8bab);color:#fff;display:flex;align-items:center;justify-content:center;
  font-size:17px;cursor:pointer;box-shadow:0 4px 16px rgba(251,114,153,.5);user-select:none}
</style>
<div class="hd" id="wbp-hd"><span class="t"><i class="dot" id="wbp-dot"></i>哔哩净化 Pro</span>
  <span class="op"><span id="wbp-fold" title="折叠">−</span><span id="wbp-close" title="隐藏 (Alt+B)">✕</span></span></div>
<div class="bd">
  <div class="stat"><span>页面</span><b id="wbp-page">—</b></div>
  <div class="stat"><span>广告拦截</span><b id="wbp-count">接口0 / DOM0 / 评论0</b></div>
  <div class="stat"><span>直播画质</span><b id="wbp-live">—</b></div>
  <div class="stat"><span>视频画质</span><b id="wbp-video">—</b></div>
  <div style="height:6px"></div>
  <div class="sw"><label><input type="checkbox" id="wbp-master">总开关</label></div>
  <div class="sw"><label><input type="checkbox" id="wbp-net">接口级广告过滤</label></div>
  <div class="sw"><label><input type="checkbox" id="wbp-dom">DOM 广告清理</label></div>
  <div class="sw"><label><input type="checkbox" id="wbp-cmt">评论区置顶广告</label></div>
  <div class="sw"><label><input type="checkbox" id="wbp-mask">隐藏登录遮罩</label></div>
  <div class="sw"><label><input type="checkbox" id="wbp-cont">自动「继续观看」</label></div>
  <div class="sw"><label><input type="checkbox" id="wbp-banner">隐藏首页活动横幅</label></div>
  <div class="sw"><label><input type="checkbox" id="wbp-live">直播画质锁定</label></div>
  <div class="sw"><label><input type="checkbox" id="wbp-vq">视频页最高画质</label></div>
  <div class="stat" style="margin-top:5px"><span>直播目标档位</span></div>
  <select id="wbp-target">
    <option value="auto">自动 · 可用最高档</option>
    <option value="10000">原画 (qn 10000)</option>
    <option value="20000">4K 50帧 (qn 20000)</option>
    <option value="400">4K (qn 400)</option>
    <option value="300">杜比 (qn 300)</option>
    <option value="250">1080P (qn 250)</option>
    <option value="4">蓝光 720P (qn 4)</option>
  </select>
  <div class="lg" id="wbp-log"></div>
  <div class="btns">
    <button id="wbp-rescan">立即重扫</button>
    <button id="wbp-reset">恢复默认</button>
  </div>
  <div class="tip">Alt+B 显隐面板 · 拖动标题栏移动 · 开关即时生效并持久化</div>
</div>`;

  DOC.body.appendChild(panel);

  // 悬浮球（面板隐藏时显示）
  const ball = DOC.createElement('div');
  ball.id = 'wbp-ball';
  ball.textContent = '⚡';
  ball.title = '哔哩净化 Pro (Alt+B)';
  ball.style.display = 'none';
  DOC.body.appendChild(ball);
  ball.addEventListener('click', () => togglePanel(true));

  // ---- 拖拽 ----
  const hd = $p('#wbp-hd');
  let drag = null;
  hd.addEventListener('mousedown', e => {
    if (e.target.id === 'wbp-fold' || e.target.id === 'wbp-close') return;
    const r = panel.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    e.preventDefault();
  });
  addEventListener('mousemove', e => {
    if (!drag) return;
    const x = Math.max(0, Math.min(innerWidth - 60, e.clientX - drag.dx));
    const y = Math.max(0, Math.min(innerHeight - 40, e.clientY - drag.dy));
    panel.style.left = x + 'px';
    panel.style.top = y + 'px';
    panel.style.right = 'auto';
    ball.style.left = x + 'px';
    ball.style.top = y + 'px';
    ball.style.right = 'auto';
  });
  addEventListener('mouseup', () => {
    if (!drag) return;
    drag = null;
    const r = panel.getBoundingClientRect();
    gmSet('pos', { x: r.left, y: r.top });
  });

  // ---- 折叠 / 关闭 ----
  $p('#wbp-fold').addEventListener('click', () => {
    const min = panel.classList.toggle('min');
    $p('#wbp-fold').textContent = min ? '+' : '−';
    gmSet('fold', min);
  });
  $p('#wbp-close').addEventListener('click', () => togglePanel(false));

  // ---- 开关绑定 ----
  const bindSwitch = (id, key, after) => {
    const el = $p('#' + id);
    el.checked = !!cfg[key];
    el.addEventListener('change', () => {
      cfg[key] = el.checked;
      saveCfg();
      log((el.checked ? '开启' : '关闭') + '「' + el.parentElement.textContent.trim() + '」');
      if (after) after();
      refreshStatus();
    });
  };
  bindSwitch('wbp-master', 'master', () => {
    if (cfg.master) { cssInjected = false; injectCSS(); handledClear(); sweepDom(); }
  });
  bindSwitch('wbp-net', 'netFilter');
  bindSwitch('wbp-dom', 'domClean', () => { if (cfg.domClean) sweepDom(); });
  bindSwitch('wbp-cmt', 'commentTopAd', () => { if (cfg.commentTopAd) scanCommentAds(); });
  bindSwitch('wbp-mask', 'hideMiniMask', syncMask);
  bindSwitch('wbp-cont', 'autoContinue');
  bindSwitch('wbp-banner', 'hideHomeBanner', () => {
    if (!cfg.hideHomeBanner) {
      // 恢复 banner：移除对应 CSS 行需要重建样式
      const s = DOC.getElementById(CSS_ID);
      if (s) { s.textContent = AD_CSS; }
    } else {
      const s = DOC.getElementById(CSS_ID);
      if (s) s.textContent = AD_CSS + AD_CSS_BANNER;
    }
  });
  bindSwitch('wbp-live', 'liveQualityLock', () => {
    if (cfg.liveQualityLock) { LiveGuard.reset(); LiveGuard.paused = false; }
  });
  bindSwitch('wbp-vq', 'videoMaxQuality');

  const sel = $p('#wbp-target');
  sel.value = cfg.liveTarget;
  sel.addEventListener('change', () => {
    cfg.liveTarget = sel.value;
    saveCfg();
    LiveGuard.reset(); LiveGuard.paused = false;
    log('直播目标档位 → ' + sel.options[sel.selectedIndex].text);
    refreshStatus();
  });

  $p('#wbp-rescan').addEventListener('click', () => {
    sweepDom(); scanCommentAds();
    log('手动重扫完成');
    refreshStatus();
  });
  $p('#wbp-reset').addEventListener('click', () => {
    Object.assign(cfg, DEFAULTS);
    saveCfg();
    log('配置已恢复默认，刷新页面生效');
    refreshStatus();
  });

  // 恢复位置与折叠态
  const pos = gmGet('pos', null);
  if (pos && isFinite(pos.x) && isFinite(pos.y)) {
    panel.style.left = Math.max(0, Math.min(innerWidth - 60, pos.x)) + 'px';
    panel.style.top = Math.max(0, Math.min(innerHeight - 40, pos.y)) + 'px';
    panel.style.right = 'auto';
  }
  if (gmGet('fold', false)) {
    panel.classList.add('min');
    $p('#wbp-fold').textContent = '+';
  }
  if (gmGet('panelHidden', false)) togglePanel(false, true);

  syncUI();
  renderLog();
}

function handledClear() { /* WeakSet 不可清空，重扫依靠 display 检查 */ }
function togglePanel(show, silent) {
  state.panelHidden = !show;
  gmSet('panelHidden', !show);
  if (panel) {
    panel.classList.toggle('hidden', !show);
    const ball = DOC.getElementById('wbp-ball');
    if (ball) ball.style.display = show ? 'none' : 'flex';
  }
  if (!silent) log(show ? '面板已显示' : '面板已隐藏');
}
function syncMask() {
  DOC.documentElement.classList.toggle('wbp-hide-mask', cfg.master && cfg.hideMiniMask);
}
function syncUI() {
  if (!panel) return;
  const map = [
    ['wbp-master', 'master'], ['wbp-net', 'netFilter'], ['wbp-dom', 'domClean'],
    ['wbp-cmt', 'commentTopAd'], ['wbp-mask', 'hideMiniMask'], ['wbp-cont', 'autoContinue'],
    ['wbp-banner', 'hideHomeBanner'], ['wbp-live', 'liveQualityLock'], ['wbp-vq', 'videoMaxQuality'],
  ];
  for (const [id, key] of map) {
    const el = $p('#' + id);
    if (el) el.checked = !!cfg[key];
  }
  const sel = $p('#wbp-target');
  if (sel) sel.value = cfg.liveTarget;
  const dot = $p('#wbp-dot');
  if (dot) dot.classList.toggle('off', !cfg.master);
  syncMask();
}
function renderLog() {
  const el = $p('#wbp-log');
  if (!el) return;
  const lines = logBuf.slice(-14);
  el.innerHTML = lines.map(l =>
    '<div><span class="tm">' + l.time + '</span>' +
    (/移除|隐藏|切换|拦截/.test(l.msg) ? '<span class="em">' + escapeHtml(l.msg) + '</span>' : escapeHtml(l.msg)) +
    '</div>'
  ).join('');
  el.scrollTop = el.scrollHeight;
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function refreshStatus() {
  if (!panel) return;
  const t = pageType();
  const pageEl = $p('#wbp-page');
  if (pageEl) pageEl.textContent = PAGE_NAME[t] || t;
  const cEl = $p('#wbp-count');
  if (cEl) cEl.textContent = '接口' + state.netCount + ' / DOM' + state.domCount + ' / 评论' + state.cmtCount;
  const liveEl = $p('#wbp-live');
  if (liveEl) {
    if (t === 'live' && state.liveCurQn > 0) {
      const cur = qnName(state.liveCurQn);
      const tgt = state.liveTargetQn ? qnName(state.liveTargetQn) : (cfg.liveTarget === 'auto' ? '自动' : qnName(parseInt(cfg.liveTarget, 10) || 0));
      const acc = state.liveAcceptMax ? qnName(state.liveAcceptMax) : '?';
      liveEl.textContent = cur + (state.liveCurQn >= state.liveTargetQn && state.liveTargetQn > 0 ? ' ✓' : '') + ' · 目标' + tgt + ' · 可用' + acc;
    } else if (t === 'live') {
      liveEl.textContent = cfg.liveQualityLock ? '探测中…' : '未锁定';
    } else {
      liveEl.textContent = '—';
    }
  }
  const vEl = $p('#wbp-video');
  if (vEl) {
    if (state.videoQn > 0) {
      const names = { 16: '360P', 32: '480P', 64: '720P', 74: '720P60', 80: '1080P', 112: '1080P+', 116: '1080P60', 120: '4K', 125: 'HDR', 126: '杜比视界', 127: '8K' };
      vEl.textContent = names[state.videoQn] || ('qn' + state.videoQn);
    } else vEl.textContent = (t === 'video') ? '探测中…' : '—';
  }
  renderLog();
}

/* ============================================================
 * 12. 定时任务与初始化
 * ============================================================ */
function onReady() {
  injectCSS();
  installObserver();
  buildPanel();
  syncUI();
  refreshStatus();
  state.lastPage = pageType();
  if (state.lastPage === 'live') LiveGuard.start();
  sweepDom();
  scanCommentAds();
}

// DOMContentLoaded / 立即 双保险
if (DOC.readyState === 'loading') {
  DOC.addEventListener('DOMContentLoaded', onReady, { once: true });
} else {
  onReady();
}

// 直播页尽早启动守卫（不等 DOM）
if (pageType() === 'live') LiveGuard.start();

// 周期兜底：DOM 扫描 / 评论 / 继续观看 / 状态刷新
setInterval(() => {
  if (!cfg.master) return;
  sweepDom();
  scanCommentAds();
}, 2500);
setInterval(autoContinueTick, 8000);
setInterval(refreshStatus, 1000);

// 快捷键 Alt+B 显隐面板
addEventListener('keydown', e => {
  if (e.altKey && (e.code === 'KeyB' || e.key === 'B' || e.key === 'b')) {
    e.preventDefault();
    togglePanel(state.panelHidden);
  }
}, true);

// 路由 hook 尽早安装
installRouteHook();

log('哔哩净化 Pro v1.0.0 已加载 · ' + (PAGE_NAME[pageType()] || pageType()));
})();

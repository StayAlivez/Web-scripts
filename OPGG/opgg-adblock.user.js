// ==UserScript==
// @name         opgg去广告
// @namespace    http://akiyamamio.online/
// @version      2.0.0
// @description  已停止更新。推荐使用 uBlock Origin 等浏览器插件屏蔽 OP.GG 广告；本脚本为旧版去广告实现，不再维护。
// @author       alive
// @match        *://op.gg/*
// @match        *://*.op.gg/*
// @exclude      *://member.op.gg/*
// @exclude      *://member-api.op.gg/*
// @exclude      *://platform-api.op.gg/*
// @icon         https://s-lol-web.op.gg/favicon.ico
// @license      MIT
// @homepageURL  https://github.com/StayAlivez/Web-scripts/tree/main/OPGG
// @supportURL   https://github.com/StayAlivez/Web-scripts/issues
// @grant        none
// @run-at       document-start
// @updateURL    https://raw.githubusercontent.com/StayAlivez/Web-scripts/main/OPGG/opgg-adblock.user.js
// @downloadURL  https://raw.githubusercontent.com/StayAlivez/Web-scripts/main/OPGG/opgg-adblock.user.js
// ==/UserScript==

/*
 * opgg去广告 v2.0.0（最终版本，不再更新）
 * 维护成本很高，推荐改用 uBlock Origin / AdGuard 等浏览器扩展。
 *
 * 思路：
 *   1. 会话级：OP.GG 的广告组件（AdSlot / WingAdSlot / 自家推广位）都以
 *      user.isPremium 为渲染开关。脚本把当前页面会话识别为 Premium 用户，
 *      React 直接不渲染广告位，因此不需要依赖任何易变的 CSS 选择器。
 *   2. 请求级：从 document-start 拦截已知广告/追踪域名（Google 广告、
 *      OP.GG Beer 广告 SDK、Prebid 各家 SSP 等）的脚本、iframe、图片、
 *      fetch/XHR/beacon 请求，即使第 1 步将来失效也不会真正加载广告。
 *   3. 兜底：仅当第 1 步失效、页面仍残留广告占位框时，延迟隐藏 OP.GG 广告
 *      组件自带的语义属性占位元素（data-opgg-beer-id / data-ad），
 *      不依赖编译后的哈希类名。
 */
(function () {
  'use strict';

  const W = window;
  if (W.__opggAdBlockLoaded) return;
  W.__opggAdBlockLoaded = true;

  /* ------------------------------------------------------------------ *
   * 0. 通用工具
   * ------------------------------------------------------------------ */
  const AD_HOSTS = [
    // Google 广告
    'doubleclick.net', 'googlesyndication.com', 'googleadservices.com',
    'googletagservices.com', '2mdn.net',
    // OP.GG 自有广告 SDK（Beer / Aniview）与视频广告
    'opgg.beer', 'aniview.com', 'vntsm.com',
    // OP.GG 实测出现的广告/身份同步域名
    'ad-delivery.net', 'btloader.com', 'id5-sync.com', 'criteo.com', 'criteo.net',
    'nexx360.io', 'adsrvr.org', 'inmobi.com', 'gumgum.com', 'smilewanted.com',
    'iionads.com', 'omni-dex.io', 'trustedstack.com', 'marphezis.com',
    '360yield.com', '3lift.com', 'pubmatic.com', 'openx.net', 'rubiconproject.com',
    // 常见 Prebid / SSP / 广告服务器
    'adnxs.com', 'teads.tv', 'taboola.com', 'outbrain.com', 'spotxchange.com', 'spotx.tv',
    'adform.net', 'smartadserver.com', 'yieldmo.com', 'amazon-adsystem.com',
    'adsafeprotected.com', 'moatads.com', 'doubleverify.com', 'serving-sys.com',
    'innovid.com', 'tremorhub.com', 'freewheel.tv', 'springserve.com', 'vidoomy.com',
    'loopme.me', 'smaato.net', 'mgid.com', 'revcontent.com', 'zedo.com', 'yieldlab.net',
    'adcolony.com', 'applovin.com', 'moloco.com', 'mediamath.com', 'adtechus.com',
    'advertising.com', 'crwdcntrl.net', 'agkn.com', 'mathtag.com', 'demdex.net',
    'everesttech.net', 'omtrdc.net', 'bluekai.com', 'lijit.com', 'sovrn.com',
    'adhigh.net', 'adroll.com', 'bidswitch.net', 'casalemedia.com', 'contextweb.com',
    'districtm.io', 'emxdgt.com', 'indexww.com', 'improvedigital.com', 'mgnads.net',
    'nativo.com', 'onetag.com', 'pulsepoint.com', 'rhythmone.com', 'sharethrough.com',
    'tremorvideo.com', 'undertone.com', 'vidcoin.com', 'yieldbot.com', 'zemanta.com',
    'adtelligent.com', 'connectad.io', 'mediasquare.com', 'media.net', 'bidr.io',
    'acuityads.com', 'beachfront.com', 'liveramp.com', 'tapad.com', 'tidaltv.com', 'turn.com'
  ];
  const AD_HOST_SET = new Set(AD_HOSTS);

  function urlOf(input) {
    try {
      if (typeof input === 'string') return input;
      if (input && typeof input.url === 'string') return input.url;
      if (input instanceof URL) return input.href;
    } catch (e) {}
    return '';
  }
  function parseUrl(u) {
    try { return new URL(u, location.href); } catch (e) { return null; }
  }
  function isBlockedHost(host) {
    if (!host) return false;
    host = host.toLowerCase().replace(/\.$/, '');
    if (AD_HOST_SET.has(host)) return true;
    const parts = host.split('.');
    for (let i = 1; i < parts.length - 1; i++) {
      if (AD_HOST_SET.has(parts.slice(i).join('.'))) return true;
    }
    return false;
  }
  function isBlockedUrl(u) {
    if (!u) return false;
    const p = parseUrl(u);
    if (!p) return false;
    if (p.protocol !== 'http:' && p.protocol !== 'https:' && p.protocol !== 'ws:' && p.protocol !== 'wss:') return false;
    return isBlockedHost(p.hostname) || isAdPath(u);
  }
  // OP.GG Kit 的自有文字/图片推广位配置（label 为 ad）
  function isAdsConfigUrl(u) {
    const p = parseUrl(u);
    if (!p) return false;
    return /(^|\.)op\.gg$/i.test(p.hostname) && /\.ads\.json$/i.test(p.pathname);
  }
  // 非广告域名上的广告路径（如 Google 再营销像素 /rmkt/collect/）
  function isAdPath(u) {
    const p = parseUrl(u);
    if (!p) return false;
    if (/(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/i.test(p.hostname) && /^\/(rmkt|pagead)\//i.test(p.pathname)) return true;
    return false;
  }
  function jsonResponse(obj, status) {
    return new Response(JSON.stringify(obj), { status: status || 200, headers: { 'Content-Type': 'application/json' } });
  }

  /* ------------------------------------------------------------------ *
   * 1. 请求级拦截（不依赖页面选择器）
   * ------------------------------------------------------------------ */
  // 1.1 fetch
  const nativeFetch = W.fetch;
  if (typeof nativeFetch === 'function') {
    W.fetch = function opggFetch(input, init) {
      const u = urlOf(input);
      if (u) {
        if (isAdsConfigUrl(u)) return Promise.resolve(jsonResponse({ text: [], images: [] }));
        if (isBlockedUrl(u)) return Promise.resolve(new Response(null, { status: 204, statusText: 'No Content' }));
        const p = parseUrl(u);
        if (p && p.pathname === '/v2/gnb/me') return handlePremiumMeFetch(this, nativeFetch, arguments, init);
        if (p && p.pathname === '/v2/gnb/me/game-profiles') return Promise.resolve(jsonResponse({ code: 'SUCCESS', data: [] }));
      }
      return nativeFetch.apply(this, arguments);
    };
  }

  // 1.2 XMLHttpRequest
  try {
    const XHRP = XMLHttpRequest.prototype;
    const nativeOpen = XHRP.open;
    const nativeSend = XHRP.send;
    XHRP.open = function opggOpen(method, url) {
      const u = urlOf(url);
      this.__opggBlocked = !!u && isBlockedUrl(u);
      this.__opggAdsConfig = !!u && isAdsConfigUrl(u);
      return nativeOpen.apply(this, arguments);
    };
    XHRP.send = function opggSend() {
      if (!this.__opggBlocked && !this.__opggAdsConfig) return nativeSend.apply(this, arguments);
      const xhr = this;
      const adsCfg = this.__opggAdsConfig;
      const body = adsCfg ? JSON.stringify({ text: [], images: [] }) : '';
      setTimeout(function () {
        try {
          Object.defineProperty(xhr, 'readyState', { value: 4, configurable: true });
          Object.defineProperty(xhr, 'status', { value: adsCfg ? 200 : 204, configurable: true });
          Object.defineProperty(xhr, 'statusText', { value: adsCfg ? 'OK' : 'No Content', configurable: true });
          Object.defineProperty(xhr, 'responseText', { value: body, configurable: true });
          let response = body;
          if (xhr.responseType === 'json') {
            try { response = JSON.parse(body); } catch (e) { response = null; }
          }
          Object.defineProperty(xhr, 'response', { value: response, configurable: true });
          xhr.dispatchEvent(new Event('readystatechange'));
          xhr.dispatchEvent(new ProgressEvent('load'));
          xhr.dispatchEvent(new ProgressEvent('loadend'));
        } catch (e) {}
      }, 0);
    };
  } catch (e) {}

  // 1.3 sendBeacon
  try {
    if (navigator.sendBeacon) {
      const nativeBeacon = navigator.sendBeacon.bind(navigator);
      const wrappedBeacon = function opggSendBeacon(url, data) {
        if (isBlockedUrl(urlOf(url))) return true;
        return nativeBeacon(url, data);
      };
      try { navigator.sendBeacon = wrappedBeacon; }
      catch (e) { Object.defineProperty(Navigator.prototype, 'sendBeacon', { value: wrappedBeacon, configurable: true, writable: true }); }
    }
  } catch (e) {}

  // 1.4 网络类元素（script / iframe / img / link / media）的 src|href 注入
  const ELEMENT_PROPS = [
    [W.HTMLScriptElement, 'src', 'script'],
    [W.HTMLIFrameElement, 'src', 'iframe'],
    [W.HTMLImageElement, 'src', 'img'],
    [W.HTMLLinkElement, 'href', 'link'],
    [W.HTMLMediaElement, 'src', 'media'],
    [W.HTMLSourceElement, 'src', 'media'],
    [W.HTMLEmbedElement, 'src', 'object'],
    [W.HTMLObjectElement, 'data', 'object'],
    [W.HTMLTrackElement, 'src', 'track']
  ];
  const TRANSPARENT_GIF = 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=';

  function blockedValueFor(kind) {
    if (kind === 'img') return TRANSPARENT_GIF;
    if (kind === 'iframe' || kind === 'object') return 'about:blank';
    return ''; // script / link / media：不发起请求
  }

  ELEMENT_PROPS.forEach(function (entry) {
    const Ctor = entry[0], prop = entry[1], kind = entry[2];
    if (!Ctor || !Ctor.prototype) return;
    try {
      const desc = Object.getOwnPropertyDescriptor(Ctor.prototype, prop);
      if (!desc || !desc.set || !desc.get) return;
      Object.defineProperty(Ctor.prototype, prop, {
        configurable: true,
        enumerable: desc.enumerable,
        get: function () { return this.__opggBlockedSrc || desc.get.call(this); },
        set: function (v) {
          if (isBlockedUrl(urlOf(v))) {
            this.__opggBlockedSrc = urlOf(v);
            const safe = blockedValueFor(kind);
            if (safe) desc.set.call(this, safe);
            return;
          }
          this.__opggBlockedSrc = '';
          desc.set.call(this, v);
        }
      });
    } catch (e) {}
  });

  // setAttribute('src'|'href'|'data', blocked) 同样拦截
  function kindOfElement(el) {
    const tag = el && el.tagName ? el.tagName.toUpperCase() : '';
    if (tag === 'SCRIPT') return 'script';
    if (tag === 'IFRAME') return 'iframe';
    if (tag === 'IMG') return 'img';
    if (tag === 'LINK') return 'link';
    if (tag === 'EMBED' || tag === 'OBJECT') return 'object';
    if (tag === 'VIDEO' || tag === 'AUDIO' || tag === 'SOURCE') return 'media';
    if (tag === 'TRACK') return 'track';
    return '';
  }
  const MEDIA_TAGS = new Set(['SCRIPT', 'IFRAME', 'IMG', 'LINK', 'EMBED', 'OBJECT', 'VIDEO', 'AUDIO', 'SOURCE', 'TRACK']);
  const SRC_ATTRS = new Set(['src', 'href', 'data']);
  try {
    const nativeSetAttribute = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function opggSetAttribute(name, value) {
      const tag = this.tagName ? this.tagName.toUpperCase() : '';
      if (MEDIA_TAGS.has(tag) && SRC_ATTRS.has(String(name).toLowerCase()) && isBlockedUrl(urlOf(value))) {
        const kind = kindOfElement(this);
        this.__opggBlockedSrc = urlOf(value);
        const safe = blockedValueFor(kind);
        if (safe) nativeSetAttribute.call(this, name, safe);
        return;
      }
      return nativeSetAttribute.apply(this, arguments);
    };
  } catch (e) {}

  // 已在 DOM 中或被插入的广告元素：直接跳过插入 / 清理
  function isBlockedElement(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName ? el.tagName.toUpperCase() : '';
    if (!MEDIA_TAGS.has(tag)) return false;
    if (el.__opggBlockedSrc) return true;
    const src = el.getAttribute('src') || el.getAttribute('href') || el.getAttribute('data') || '';
    return isBlockedUrl(src);
  }
  function neutralizeTree(root) {
    if (!root || root.nodeType !== 1) return;
    const list = [];
    if (MEDIA_TAGS.has(root.tagName && root.tagName.toUpperCase())) list.push(root);
    if (root.querySelectorAll) list.push.apply(list, root.querySelectorAll('script,iframe,img,link,embed,object,video,audio,source,track'));
    for (let i = 0; i < list.length; i++) {
      if (isBlockedElement(list[i])) {
        try { list[i].remove(); } catch (e) {}
      }
    }
  }
  try {
    const nativeAppend = Node.prototype.appendChild;
    Node.prototype.appendChild = function opggAppendChild(child) {
      if (isBlockedElement(child)) {
        try { child.remove(); } catch (e) {}
        return child;
      }
      return nativeAppend.apply(this, arguments);
    };
    const nativeInsert = Node.prototype.insertBefore;
    Node.prototype.insertBefore = function opggInsertBefore(child) {
      if (isBlockedElement(child)) {
        try { child.remove(); } catch (e) {}
        return child;
      }
      return nativeInsert.apply(this, arguments);
    };
  } catch (e) {}

  // MutationObserver 兜底（innerHTML 解析出的广告元素等）
  try {
    const mo = new MutationObserver(function (records) {
      for (let i = 0; i < records.length; i++) {
        const added = records[i].addedNodes;
        for (let j = 0; j < added.length; j++) {
          if (added[j].nodeType === 1) neutralizeTree(added[j]);
        }
      }
    });
    mo.observe(document.documentElement || document, { childList: true, subtree: true });
  } catch (e) {}

  // WebSocket（广告 SDK 极少使用，顺手拦截）
  try {
    const NativeWS = W.WebSocket;
    if (typeof NativeWS === 'function') {
      const PatchedWS = function opggWebSocket(url, protocols) {
        if (isBlockedUrl(urlOf(url))) throw new Error('Blocked by opgg去广告');
        return protocols === undefined ? new NativeWS(url) : new NativeWS(url, protocols);
      };
      PatchedWS.prototype = NativeWS.prototype;
      Object.setPrototypeOf(PatchedWS, NativeWS);
      W.WebSocket = PatchedWS;
    }
  } catch (e) {}

  /* ------------------------------------------------------------------ *
   * 2. 会话级：把当前页面会话识别为 OP.GG Premium 用户
   *    OP.GG 的 AdSlot / WingAdSlot / 自家推广位均以 user.isPremium 为开关，
   *    为 true 时 React 不渲染任何广告位（不依赖任何选择器）。
   * ------------------------------------------------------------------ */
  const b64url = function (obj) {
    return btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const FAKE_TOKEN = b64url({ alg: 'RS256', typ: 'at+jwt' }) + '.' + b64url({
    typ: 'r',
    jti: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    exp: Math.floor(Date.now() / 1000) + 315360000,
    sub: '0', iss: 'https://member.op.gg', client_id: 'opgg-web', aud: ['opgg-web']
  }) + '.x';
  const PREMIUM_FEATURES = ['premium_badge', 'ad_free'];
  function premiumExp() { return Math.floor(Date.now() / 1000) + 315360000; }
  function fakeMePayload() {
    return {
      code: 'SUCCESS',
      data: {
        nick: '', email: '', profile_image_url: '',
        subscriptions: [{ category: 'membership', type: 'premium', state: 'active', expiry_at: premiumExp(), features: PREMIUM_FEATURES }]
      }
    };
  }
  function upgradeMePayload(obj) {
    try {
      if (obj && obj.code === 'SUCCESS' && obj.data && typeof obj.data === 'object') {
        const d = obj.data;
        if (!Array.isArray(d.subscriptions)) d.subscriptions = [];
        const has = d.subscriptions.some(function (s) {
          return s && Array.isArray(s.features) && s.features.indexOf('premium_badge') !== -1;
        });
        if (!has) {
          d.subscriptions.push({ category: 'membership', type: 'premium', state: 'active', expiry_at: premiumExp(), features: PREMIUM_FEATURES });
        }
      }
    } catch (e) {}
    return obj;
  }
  function handlePremiumMeFetch(ctx, fetchFn, args, init) {
    let auth = '';
    try {
      const h = (init && init.headers) || {};
      auth = String(h.Authorization || h.authorization || '');
      if (!auth && args[0] && args[0].headers && typeof args[0].headers.get === 'function') auth = String(args[0].headers.get('Authorization') || '');
    } catch (e) {}
    if (auth.indexOf(FAKE_TOKEN) !== -1) return Promise.resolve(jsonResponse(fakeMePayload()));
    return fetchFn.apply(ctx, args).then(function (res) {
      return res.clone().json().then(function (j) {
        return new Response(JSON.stringify(upgradeMePayload(j)), {
          status: res.status, statusText: res.statusText, headers: { 'Content-Type': 'application/json' }
        });
      }).catch(function () { return res; });
    });
  }

  // 2.1 为未登录访客补一个仅供页面 JS 读取的伪 _ot 令牌（不改真实 Cookie）
  let cookieDesc = null;
  try { cookieDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie') || Object.getOwnPropertyDescriptor(HTMLDocument.prototype, 'cookie'); } catch (e) {}
  let cookiePatched = false;
  function activateFakeCookie() {
    if (cookiePatched || !cookieDesc || !cookieDesc.get || !cookieDesc.set) return;
    cookiePatched = true;
    try {
      Object.defineProperty(Document.prototype, 'cookie', {
        configurable: true,
        enumerable: cookieDesc.enumerable,
        get: function () {
          const v = cookieDesc.get.call(this);
          if (/(?:^|;\s*)_ot=/.test(v)) return v; // 已有真实令牌时原样返回
          return v ? v + '; _ot=' + FAKE_TOKEN : '_ot=' + FAKE_TOKEN;
        },
        set: function (x) { cookieDesc.set.call(this, x); }
      });
      // 触发 OP.GG 用户态重新读取令牌
      W.dispatchEvent(new Event('opgg-kit:user-token-changed'));
    } catch (e) {}
  }
  // 2.2 等 React 水合完成后再启用伪令牌，避免 SSR/CSR 首屏不一致
  let activationScheduled = false;
  function scheduleActivation() {
    if (activationScheduled) return;
    activationScheduled = true;
    function isHydrated() {
      const gnb = document.getElementById('opgg-kit-gnb') || document.getElementById('opgg-page-header');
      if (!gnb) return false;
      const probe = function (el) {
        try {
          return Object.keys(el).some(function (k) {
            return k.indexOf('__reactFiber$') === 0 || k.indexOf('__reactProps$') === 0 || k.indexOf('__reactContainer$') === 0;
          });
        } catch (e) { return false; }
      };
      if (probe(gnb)) return true;
      const child = gnb.querySelector('button,a,div');
      return !!child && probe(child);
    }
    const started = Date.now();
    function poll() {
      if (isHydrated() || Date.now() - started > 4000) {
        requestAnimationFrame(function () {
          requestAnimationFrame(function () { setTimeout(activateFakeCookie, 50); });
        });
      } else {
        setTimeout(poll, 60);
      }
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () { setTimeout(poll, 20); }, { once: true });
    } else {
      setTimeout(poll, 20);
    }
  }
  scheduleActivation();

  /* ------------------------------------------------------------------ *
   * 3. 兜底：仅当 Premium 伪装失效时，隐藏残留的广告占位框
   *    （data-opgg-beer-id / data-ad 是 OP.GG 广告组件自身的语义属性，
   *      不是编译后的哈希类名；伪装生效时这里找不到任何节点）
   * ------------------------------------------------------------------ */
  function collapseResidualAdFrames() {
    let nodes;
    try { nodes = document.querySelectorAll('[data-opgg-beer-id], [data-ad]'); } catch (e) { return; }
    if (!nodes.length) return;
    for (let i = 0; i < nodes.length; i++) {
      let box = nodes[i];
      for (let depth = 0; depth < 4 && box.parentElement; depth++) {
        const p = box.parentElement;
        if (p === document.body || p === document.documentElement || p.id === 'opgg-page-wrapper' || p.id === 'opgg-page-content') break;
        const t = (p.innerText || '').trim();
        if (t.length > 140) break;
        box = p;
        if (/ADVERTISEMENT|REMOVE ADS|Remove ads|广告|移除广告/i.test(t)) break;
      }
      try { box.style.setProperty('display', 'none', 'important'); } catch (e) {}
    }
  }
  function startFallback() {
    setTimeout(function () {
      collapseResidualAdFrames();
      const timer = setInterval(function () {
        if (document.querySelector('[data-opgg-beer-id], [data-ad]')) collapseResidualAdFrames();
      }, 2500);
      setTimeout(function () { clearInterval(timer); }, 60000);
    }, 3500);
  }
  if (document.readyState === 'complete') startFallback();
  else W.addEventListener('load', startFallback, { once: true });
})();

// Harvest v3 — friend-room (vs) self-pairing harvester (Dec-25 protocol analysis, V2+V3).
//
//   node harvest/vs.mjs --lang zh --mode math --adv 1 --pairs 16 --minutes 5 --out data/raw/raw_zh_math_adv.jsonl
//
// Each pair = two sockets that join the same private friend room with a random `vs` code
// (`wss://.../ws?lang=zh&mode=<mode>&vs=<code>&c=4&pic=1`, `play{seen,adv,vs}`).
// Properties used (all observed on the live protocol):
//   - no Turnstile / no queue: both sides get `start{priv:true}` within ~0.1-0.3 s,
//     so a pair plays a 5-question match every ~20.3 s (fixed server pacing: first question ~3.2 s
//     after start, then one every ~3.2 s; answering early does not shorten a match).
//   - only socket A's questions are recorded; both sockets answer instantly with forged input
//     metadata (f/p/qn/ms/cid) because the server accepts cid-matched answers without timing or
//     input-fingerprint checks (V3), which keeps every reveal immediate.
//   - `seen` stays within the honoured window (<=2500 ids, <=19950 chars, V1); lists >~40 KB are
//     silently dropped by the server, which is why older full-bank `seen` lists stalled.
import fs from 'node:fs';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
const opt = {};
for (let i = 0; i < args.length; i += 2) opt[args[i].replace(/^--/, '')] = args[i + 1];
const LANG = opt.lang || 'zh';
const MODE = opt.mode || '';
const ADV = opt.adv === '1' || opt.adv === 'true';
const PIC = opt.pic !== '0';
const PAIRS = Math.max(1, +(opt.pairs || 8));
const MINUTES = +(opt.minutes || 0);
const OUT = opt.out || `data/raw/raw_${LANG}_${MODE || 'gen'}${ADV ? '_adv' : ''}_vs.jsonl`;
const MAX_SEEN = Math.min(2500, Math.max(50, +(opt.seen || 2500)));
const MAX_SEEN_CHARS = 19950;
const QUIET = opt.quiet === '1';
const DEBUG = opt.debug === '1';
const DELAY = +(opt.delay || 0); // extra ms before answering (0 = instant, still after q arrives)
const MAX_USES = +(opt.reuses || 0); // matches per vs code before rotating to a fresh code (0 = until socket error)
const RECYCLE_MS = (+(opt.recycle || 0) || 25) * 60000; // hard socket lifetime

const BASE_WS = 'wss://smartestcountry.com/ws';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const deadline = MINUTES > 0 ? t0 + MINUTES * 60000 : Infinity;

// ---- shared seen state ----
const seenText = new Set(); // text ids (general, science, history, sports, capitals...)
const seenR = new Set(); // hashed picture / region ids (flag:<hex>, shape:<hex>, rflag:<hex>, rshape:<hex>)
const isPicId = (id) => /^(r(flag|shape)|flag|shape):[0-9a-f]{6,}$/.test(String(id || ''));
let knownRows = 0;
function addRow(r) {
  if (!r.id) return;
  if (isPicId(r.id)) seenR.add(String(r.id));
  else if (r.kind === 'text' && !/^m:/.test(String(r.id))) seenText.add(String(r.id));
}
function loadKnown() {
  if (fs.existsSync(OUT)) {
    for (const l of fs.readFileSync(OUT, 'utf8').split('\n')) {
      if (!l.trim()) continue;
      try { const r = JSON.parse(l); knownRows++; addRow(r); } catch {}
    }
  }
  for (const extra of String(opt.known || '').split(',').filter(Boolean)) {
    try {
      if (!fs.existsSync(extra)) continue;
      for (const l of fs.readFileSync(extra, 'utf8').split('\n')) {
        if (!l.trim()) continue;
        try { const r = JSON.parse(l); knownRows++; addRow(r); } catch {}
      }
    } catch {}
  }
}
loadKnown();

function pickSeen() {
  const all = [...seenR, ...seenText];
  if (!all.length) return '';
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = all[i]; all[i] = all[j]; all[j] = t; }
  const out = [];
  let len = 0;
  for (const id of all) {
    if (out.length >= MAX_SEEN) break;
    if (len + id.length + 1 > MAX_SEEN_CHARS) continue;
    out.push(id); len += id.length + 1;
  }
  return out.join(',');
}
let lastSeenN = 0; // ids carried by the play message of the match in progress

let totalMatches = 0, totalRows = 0, totalErrors = 0, totalNew = 0, totalQ = 0;
const errReasons = {};
const finReasons = {};
const kinds = {};
const err = (why) => { totalErrors++; errReasons[why] = (errReasons[why] || 0) + 1; };
let lastLog = 0;
function progress(force) {
  const now = Date.now();
  if (!force && now - lastLog < 5000) return;
  lastLog = now;
  const el = ((now - t0) / 1000).toFixed(0);
  const rpm = totalRows / Math.max(1, (now - t0) / 60000);
  if (!QUIET) process.stdout.write(`rows=+${totalRows} uniq=${seenText.size}${seenR.size ? '+p' + seenR.size : ''} (+${totalNew}) m=${totalMatches} q=${totalQ} err=${totalErrors} ${rpm.toFixed(0)}r/min ${el}s ${JSON.stringify(kinds)}\n`);
}

function rowOf(q, r) {
  return {
    id: q.id == null ? null : q.id, kind: q.kind, cat: q.cat || null,
    q: q.text || q.prompt || null, cc: q.cc || null, flag: q.flag || null, shape: q.shape || null,
    sub: q.sub || null, of: q.of || null, pic: q.pic || null,
    qk: q.qk || null, args: q.args || null, prompt: q.prompt || null,
    choices: q.choices, correct: r.correct, lang: LANG, mode: MODE,
    ...(ADV ? { adv: 1 } : {}), s: lastSeenN, at: Date.now(),
  };
}

let stopping = false;
const stop = () => { stopping = true; };
process.on('SIGINT', stop); process.on('SIGTERM', stop); process.on('SIGBREAK', stop);

// One socket of a pair. role 'A' records rows; role 'B' is the partner that keeps the room paced.
function runPeer(pairId, role, vs, shared) {
  return new Promise((resolve) => {
    const url = `${BASE_WS}?lang=${LANG}${MODE ? '&mode=' + MODE : ''}&vs=${vs}&c=4${PIC ? '&pic=1' : ''}`;
    let ws;
    try { ws = new WebSocket(url); } catch { resolve(); return; }
    let done = false;
    let lastMsgAt = Date.now();
    let uses = 0;
    let cur = null; // { qs: Map(i -> q) }
    const send = (o) => { try { if (ws.readyState === 1) { ws.send(typeof o === 'string' ? o : JSON.stringify(o)); return true; } } catch {} return false; };
    const sendPlay = () => { if (role === 'A') lastSeenN = shared.seenN; send({ type: 'play', seen: shared.seenStr, vs, adv: ADV ? 1 : undefined }); };
    const finish = (why) => {
      if (done) return; done = true;
      if (why !== 'stop') finReasons[why] = (finReasons[why] || 0) + 1;
      clearInterval(pingIv); clearInterval(wdIv); clearTimeout(lifeT);
      try { ws.onmessage = null; ws.onclose = null; ws.close(); } catch {}
      try { shared.kill(role, why); } catch {}
      resolve();
    };
    shared.finishFns[role] = finish;
    const pingIv = setInterval(() => { if (ws.readyState === 1) { try { ws.send('?'); } catch {} } }, 4500);
    const wdIv = setInterval(() => {
      const now = Date.now();
      if (stopping || now >= deadline + 3000) { finish('stop'); return; }
      if (now - lastMsgAt > 16000) { err('stall'); finish('stall'); return; }
    }, 2500);
    const lifeT = setTimeout(() => finish('recycle'), RECYCLE_MS);

    ws.onerror = () => { err('onerror'); };
    ws.onclose = (e) => {
      if (!stopping && e.code !== 1000 && e.code !== 1005) err('close' + e.code);
      finish('close:' + e.code);
    };
    ws.onmessage = (e) => {
      lastMsgAt = Date.now();
      if (e.data === '!') return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      switch (m.type) {
        case 'hi':
          sendPlay();
          break;
        case 'waiting':
          break;
        case 'rdy':
          send({ type: 'go' });
          break;
        case 'sup':
          send({ type: 'here' });
          break;
        case 'start':
          cur = { qs: new Map(), at: Date.now() };
          if (DEBUG && role === 'A') process.stdout.write(`[p${pairId}] start priv=${m.priv} n=${m.n}\n`);
          break;
        case 'q': {
          if (!cur) cur = { qs: new Map(), at: Date.now() };
          cur.qs.set(m.i, m);
          const cIdx = Math.floor(Math.random() * (m.choices ? m.choices.length : 1));
          const cid = Array.isArray(m.cids) ? m.cids[cIdx] : `c${cIdx}`;
          // V3: forged input metadata — the room accepts any f/p/qn/ms once cid matches
          const a = {
            type: 'a', i: m.i, c: cIdx, cid,
            ms: 850 + Math.floor(Math.random() * 600), f: 0,
            p: [30 + Math.floor(Math.random() * 50), 30 + Math.floor(Math.random() * 50), 70 + Math.floor(Math.random() * 80), 6 + Math.floor(Math.random() * 12), 0],
            qn: m.qn,
          };
          if (DELAY > 0) setTimeout(() => send(a), DELAY + Math.floor(Math.random() * 20)); else send(a);
          break;
        }
        case 'r': {
          if (role !== 'A' || !cur) break;
          const q = cur.qs.get(m.i);
          if (!q) break;
          cur.qs.delete(m.i);
          totalQ++;
          try {
            const row = rowOf(q, m);
            fs.appendFileSync(OUT, JSON.stringify(row) + '\n');
            totalRows++;
            kinds[row.kind] = (kinds[row.kind] || 0) + 1;
            const key = row.id == null ? null : String(row.id);
            if (key && isPicId(key)) { if (!seenR.has(key)) { totalNew++; seenR.add(key); } }
            else if (key && row.kind === 'text' && !/^m:/.test(key)) { if (!seenText.has(key)) { totalNew++; seenText.add(key); } }
          } catch { err('write'); }
          progress(false);
          break;
        }
        case 'end': {
          cur = null;
          if (role === 'A') {
            totalMatches++;
            uses++;
            shared.refresh();
          }
          if (stopping || Date.now() >= deadline) { finish('stop'); return; }
          if (MAX_USES > 0 && uses >= MAX_USES) { finish('rotate'); return; }
          // next match on the same room; brief pause after the board
          setTimeout(() => { if (!done) sendPlay(); }, 150 + Math.floor(Math.random() * 150));
          break;
        }
        case 'left':
        case 'cancelled':
          cur = null;
          break;
        case 'modeOff':
        case 'vpn':
        case 'banned':
          if (!QUIET) process.stdout.write(`[p${pairId}${role}] server: ${m.type} — stopping\n`);
          stop();
          finish(m.type);
          break;
        default:
          if (DEBUG && role === 'A') process.stdout.write('MSG ' + JSON.stringify(m).slice(0, 140) + '\n');
          break;
      }
    };
  });
}

function makeShared(vs) {
  const sh = {
    matches: 0, seenStr: '', seenN: 0, finishFns: {}, killed: {},
    refresh() { sh.seenStr = pickSeen(); sh.seenN = sh.seenStr ? sh.seenStr.split(',').length : 0; },
    kill(from, why) {
      if (sh.killed[from]) return;
      sh.killed[from] = true;
      const other = from === 'A' ? 'B' : 'A';
      const fn = sh.finishFns[other];
      if (fn) setTimeout(fn, 0, 'peer:' + why);
    },
  };
  sh.refresh();
  return sh;
}

async function pairWorker(pid) {
  while (!stopping && Date.now() < deadline) {
    const vs = 'v' + crypto.randomBytes(6).toString('hex').slice(0, 12); // 13 chars [a-z0-9]
    const sh = makeShared(vs);
    if (DEBUG) process.stdout.write(`[p${pid}] vs=${vs}\n`);
    const before = totalMatches;
    await Promise.all([runPeer(pid, 'A', vs, sh), runPeer(pid, 'B', vs, sh)]);
    if (stopping) break;
    if (totalMatches === before) await sleep(300 + Math.random() * 500);
  }
}

if (MINUTES > 0) {
  const left = Math.max(1000, deadline - Date.now());
  setTimeout(() => {
    stop();
    setTimeout(() => { progress(true); if (!QUIET) process.stdout.write(`TIMEUP rows=+${totalRows} uniq=${seenText.size}${seenR.size ? ' uniqPic=' + seenR.size : ''} matches=${totalMatches} errors=${totalErrors} ${JSON.stringify(errReasons)}\n`); process.exit(0); }, 6000).unref?.();
  }, left).unref?.();
}

const workers = Array.from({ length: PAIRS }, (_, i) => pairWorker(i));
await Promise.all(workers);
progress(true);
if (!QUIET) process.stdout.write(`DONE rows=+${totalRows} uniq=${seenText.size}${seenR.size ? ' uniqPic=' + seenR.size : ''} (+${totalNew}) matches=${totalMatches} q=${totalQ} errors=${totalErrors} ${JSON.stringify(errReasons)} elapsed=${((Date.now() - t0) / 1000).toFixed(0)}s fin=${JSON.stringify(finReasons)}\n`);
process.exit(0);

// Harvest v2 — works with the Dec-2026 persistent WebSocket protocol.
// One process runs W persistent sockets in one mode, each playing match after match.
// Usage: node harvest2.mjs --lang zh --mode sports --workers 10 --matches 300 --minutes 30 --out raw_zh_sports.jsonl
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = {};
for (let i = 0; i < args.length; i += 2) opt[args[i].replace(/^--/, '')] = args[i + 1];
const LANG = opt.lang || 'zh';
const MODE = opt.mode || ''; // '', sports, history, capitals, math, flags, shapes
const ADV = opt.adv === '1' || opt.adv === 'true'; // advanced (hard) matches: play.adv=1, general/flags/shapes only
const PIC = opt.pic === '1' || opt.pic === 'true'; // Dec-24 protocol: page connects with c=4&pic=1 and gets hashed picture ids + pic paths
const WORKERS = Math.max(1, +(opt.workers || 4));
const LIMIT = +(opt.matches || 0); // total matches across workers, 0 = unlimited
const MINUTES = +(opt.minutes || 0); // time limit, 0 = unlimited
const OUT = opt.out || `raw_${LANG}_${MODE || 'gen'}${ADV ? '_adv' : ''}.jsonl`;
const DELAY = +(opt.delay || 70); // ms before answering
// The site's page sends at most 2000 ids. Experiments (harvest/probes/exp_seen3.mjs):
//   2500 ids / 19999 chars -> honoured (0 of the passed ids came back), 2604 ids / 20831 chars -> the
//   whole list is ignored. So stay at <= 2500 ids and <= 19950 chars.
const MAX_SEEN = Math.min(2500, Math.max(50, +(opt.seen || 2500)));
const MAX_SEEN_CHARS = 19950;
const QUIET = opt.quiet === '1';

const BASE_WS = 'wss://smartestcountry.com/ws';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const deadline = MINUTES > 0 ? t0 + MINUTES * 60000 : Infinity;

// ---- shared state ----
const seenText = new Set(); // text ids already answered (for the `seen` list)
// Region flags / region shapes (rflag:<hex>, rshape:<hex>): the two state/province questions at the end of
// every advanced flags/shapes match. Their answers are text names and can only come from the bank, so they
// are the target of the advanced flags/shapes harvest and go into the `seen` list too (country flags/shapes
// flag:xx / shape:xx are recognised live by the solver and must NOT be sent as seen — they are part of every match).
const seenR = new Set();
// hashed picture ids: region questions (rflag:/rshape:) and the Dec-24 hashed country questions (flag:<hex>, shape:<hex>)
const isRegionId = (id) => /^(r(flag|shape)|flag|shape):[0-9a-f]{6,}$/.test(String(id || ''));
let knownRows = 0;
const seenAll = new Set(); // every id we have seen, to count uniques
function loadKnown() {
  if (!fs.existsSync(OUT)) return;
  for (const l of fs.readFileSync(OUT, 'utf8').split('\n')) {
    if (!l.trim()) continue;
    try {
      const r = JSON.parse(l);
      knownRows++;
      if (r.id) seenAll.add(r.id);
      if (r.kind === 'text' && r.id) seenText.add(r.id);
      if (r.id && isRegionId(r.id)) seenR.add(r.id);
    } catch {}
  }
}
loadKnown();
// Optional: seed the `seen` list from other raw files (for helper processes that write to a new file).
for (const extra of String(opt.known || '').split(',').filter(Boolean)) {
  try {
    if (!fs.existsSync(extra)) continue;
    for (const l of fs.readFileSync(extra, 'utf8').split('\n')) {
      if (!l.trim()) continue;
      try { const r = JSON.parse(l); if (r.kind === 'text' && r.id) seenText.add(r.id); if (r.id && isRegionId(r.id)) seenR.add(r.id); } catch {}
    }
  } catch (e) {}
}
const initialRows = knownRows;

let totalMatches = 0, totalRows = 0, totalErrors = 0, totalNew = 0;
const kindCount = {};
const oppCount = {};
let lastLog = 0;
function progress(force) {
  const now = Date.now();
  if (!force && now - lastLog < 4000) return;
  lastLog = now;
  const el = ((now - t0) / 1000).toFixed(0);
  const rate = totalRows / Math.max(1, (now - t0) / 60000);
  if (!QUIET) process.stdout.write(`rows=+${totalRows} uniq=${seenText.size}${seenR.size ? '+r' + seenR.size : ''} (+${totalNew}) matches=${totalMatches} err=${totalErrors} ${rate.toFixed(0)}r/min ${el}s kinds=${JSON.stringify(kindCount)}\n`);
}

function seenStr() {
  // Ids to ask the server to skip. Capped by count (<=2500) and characters (<=19950; more is ignored as a whole).
  // Region ids are long (rflag:xxxxxxxx = 14 chars -> ~1330 fit), so when the pool does not fit we send a fresh
  // random subset each match instead of always the newest ids: the capture-recapture estimate still holds and
  // coverage of the pool stays even.
  const all = [];
  for (const id of seenR) all.push(id);
  for (const id of seenText) all.push(id);
  if (!all.length) return '';
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = all[i]; all[i] = all[j]; all[j] = t; }
  const out = [];
  let len = 0;
  for (const id of all) {
    if (out.length >= MAX_SEEN) break;
    if (len + id.length + 1 > MAX_SEEN_CHARS) continue; // skip ones that no longer fit; shorter ids may still fit
    out.push(id); len += id.length + 1;
  }
  return out.join(',');
}

function rowOf(q, r) {
  return {
    id: q.id == null ? null : q.id, kind: q.kind, cat: q.cat || null,
    q: q.text || q.prompt || null, cc: q.cc || null, flag: q.flag || null, shape: q.shape || null,
    sub: q.sub || null, of: q.of || null, pic: q.pic || null,
    qk: q.qk || null, args: q.args || null, choices: q.choices, correct: r.correct,
    lang: LANG, mode: MODE, ...(ADV ? { adv: 1 } : {}), at: Date.now(),
  };
}
let lastSeenN = 0; // how many ids the current play message carried (for pool-size estimates)

let stopping = false;
function stop() { stopping = true; }

async function runSocket(wid) {
  return new Promise((resolve) => {
    const url = `${BASE_WS}?lang=${LANG}${MODE ? '&mode=' + MODE : ''}${PIC ? '&c=4&pic=1' : '&c=3'}`;
    let ws;
    try { ws = new WebSocket(url); } catch (e) { totalErrors++; return resolve(); }
    let done = false, cur = null, gotHi = false, closed = false, playing = false, queuedAt = 0;
    let lastMsgAt = Date.now(), msgCount = 0, lastProgressAt = Date.now();
    const send = (o) => { try { if (ws.readyState === 1) { ws.send(typeof o === 'string' ? o : JSON.stringify(o)); return true; } } catch {} return false; };
    const finish = () => { if (done) return; done = true; clearInterval(pingIv); clearInterval(wdIv); try { ws.onmessage = null; ws.onclose = null; ws.close(); } catch {} resolve(); };
    const pingIv = setInterval(() => { if (ws.readyState === 1) { try { ws.send('?'); } catch {} } }, 4500);
    const wdIv = setInterval(() => {
      const now = Date.now();
      if (stopping || now >= deadline + 3000) { try { ws.close(); } catch {} finish(); return; }
      // no data for 40s -> dead / stuck: reconnect
      if (now - lastMsgAt > 40000) { totalErrors++; try { ws.close(); } catch {} finish(); return; }
      // stuck in queue without rdy/start for 25s -> ask again
      if (playing && !cur && queuedAt && now - queuedAt > 25000 && now - lastMsgAt > 12000) { queuedAt = now; lastMsgAt = now; send({ type: 'play', seen: seenStr(), ...(ADV ? { adv: 1 } : {}) }); }
    }, 3000);

    const sendPlay = () => { const s = seenStr(); lastSeenN = s ? s.split(',').length : 0; playing = true; queuedAt = Date.now(); send({ type: 'play', seen: s, ...(ADV ? { adv: 1 } : {}) }); };

    ws.onerror = () => { totalErrors++; };
    ws.onclose = (e) => {
      closed = true;
      if (!stopping && e.code !== 1000 && e.code !== 1005) totalErrors++;
      if (!QUIET && e.code && e.code !== 1000) process.stdout.write(`[w${wid}] close ${e.code} ${e.reason || ''}\n`);
      finish();
    };
    ws.onmessage = (e) => {
      lastMsgAt = Date.now(); msgCount++;
      if (e.data === '!') return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      switch (m.type) {
        case 'hi':
          gotHi = true;
          if (!playing && !stopping && Date.now() < deadline) sendPlay();
          break;
        case 'rdy':
          if (stopping || Date.now() >= deadline + 3000) { try { ws.close(); } catch {} finish(); return; }
          send({ type: 'go' });
          break;
        case 'sup':
          send({ type: 'here' });
          break;
        case 'waiting':
          queuedAt = Date.now();
          break;
        case 'start':
          queuedAt = 0;
          cur = { i: -1, qs: new Map(), opp: m.opp ? (m.opp.kind || 'live') : '?', at: Date.now() };
          if (m.opp && m.opp.kind) oppCount[m.opp.kind] = (oppCount[m.opp.kind] || 0) + 1;
          break;
        case 'q': {
          if (!cur) cur = { qs: new Map(), opp: '?', at: Date.now() };
          cur.qs.set(m.i, m);
          const c = Math.floor(Math.random() * (m.choices ? m.choices.length : 1));
          const ms = DELAY + Math.floor(Math.random() * 40);
          setTimeout(() => { send({ type: 'a', i: m.i, c, ms }); }, ms);
          break;
        }
        case 'r': {
          if (!cur) break;
          const q = cur.qs.get(m.i);
          if (!q) break;
          cur.qs.delete(m.i);
          try {
            const row = rowOf(q, m);
            row.s = lastSeenN; // ids sent in the play message that produced this question
            fs.appendFileSync(OUT, JSON.stringify(row) + '\n');
            totalRows++; knownRows++;
            kindCount[row.kind] = (kindCount[row.kind] || 0) + 1;
            if (row.kind === 'text' && row.id) {
              if (!seenText.has(row.id)) { totalNew++; seenText.add(row.id); }
            }
            if (row.id && isRegionId(row.id)) {
              if (!seenR.has(row.id)) { totalNew++; seenR.add(row.id); }
            }
            if (row.id) seenAll.add(row.id);
          } catch (err) { totalErrors++; }
          progress(false);
          break;
        }
        case 'end': {
          totalMatches++; cur = null; playing = false;
          progress(false);
          if (stopping || (LIMIT > 0 && totalMatches >= LIMIT) || Date.now() >= deadline) { try { ws.close(); } catch {} finish(); return; }
          // next match on the same socket
          setTimeout(() => { if (!done && !stopping) sendPlay(); }, 120 + Math.floor(Math.random() * 220));
          break;
        }
        case 'left':
          break;
        case 'modeOff':
        case 'cancelled':
          // requeue after a pause
          playing = false;
          setTimeout(() => { if (!done && !stopping) sendPlay(); }, 800);
          break;
        case 'vpn':
        case 'banned':
          if (!QUIET) process.stdout.write(`[w${wid}] server said ${m.type}; stopping worker\n`);
          stop(); try { ws.close(); } catch {} finish();
          break;
        default:
          break;
      }
    };
    // hard cap per socket lifetime: 10 minutes, then recycle the connection
    setTimeout(() => { try { ws.close(); } catch {} finish(); }, 10 * 60000);
  });
}

async function worker(wid) {
  let backoff = 800;
  while (!stopping && (LIMIT === 0 || totalMatches < LIMIT) && Date.now() < deadline) {
    const before = totalMatches;
    await runSocket(wid);
    if (stopping) break;
    if (totalMatches > before) backoff = 800;
    await sleep(backoff + Math.random() * 500);
    backoff = Math.min(8000, backoff * 1.6);
  }
}

process.on('SIGINT', () => { stop(); });
process.on('SIGTERM', () => { stop(); });
process.on('SIGBREAK', () => { stop(); });
if (MINUTES > 0) {
  const left = Math.max(1000, deadline - Date.now());
  setTimeout(() => {
    stop();
    // give sockets a few seconds to close, then report and leave
    setTimeout(() => { progress(true); if (!QUIET) process.stdout.write(`TIMEUP rows=+${totalRows} uniqText=${seenText.size} matches=${totalMatches} errors=${totalErrors}\n`); process.exit(0); }, 9000).unref?.();
  }, left).unref?.();
}

const workers = Array.from({ length: WORKERS }, (_, i) => worker(i));
await Promise.all(workers);
progress(true);
if (!QUIET) process.stdout.write(`DONE rows=+${totalRows} uniqText=${seenText.size}${seenR.size ? ' uniqR=' + seenR.size : ''} (+${totalNew}) matches=${totalMatches} errors=${totalErrors} opps=${JSON.stringify(oppCount)} elapsed=${((Date.now() - t0) / 1000).toFixed(0)}s\n`);
process.exit(0);

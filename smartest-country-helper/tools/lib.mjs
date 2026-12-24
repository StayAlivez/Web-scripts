// Shared helpers for the project manager CLI, build, reports and tests.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const P = {
  root: ROOT,
  rawDir: path.join(ROOT, 'data', 'raw'),
  bankJson: path.join(ROOT, 'data', 'bank.json'),
  bankPretty: path.join(ROOT, 'data', 'bank_pretty.json'),
  state: path.join(ROOT, 'data', 'state.json'),
  reportsDir: path.join(ROOT, 'data', 'reports'),
  logsDir: path.join(ROOT, 'data', 'logs'),
  engine: path.join(ROOT, 'src', 'engine.js'),
  template: path.join(ROOT, 'src', 'userscript.template.js'),
  userscript: path.join(ROOT, 'smartest-country-helper.user.js'),
  config: path.join(ROOT, 'project.config.json'),
  pids: path.join(ROOT, 'data', 'harvest.pids.json'),
  testsDir: path.join(ROOT, 'tests'),
  harvestScript: path.join(ROOT, 'harvest', 'harvest.mjs'),
};

export function loadConfig() {
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(P.config, 'utf8')); } catch {}
  return Object.assign({
    name: 'smartest-country-helper',
    site: 'https://smartestcountry.com/',
    target: { zhTextQuestions: 10000 },
    harvest: {
      minutes: 30,
      seen: 2500,
      modes: {
        gen: { mode: '', workers: 14, out: 'raw_zh_gen.jsonl', label: '综合知识' },
        gen_adv: { mode: '', adv: 1, workers: 20, out: 'raw_zh_gen_adv.jsonl', label: '综合知识·进阶' },
        science: { mode: 'science', workers: 28, out: 'raw_zh_science.jsonl', label: '科学' },
        science_adv: { mode: 'science', adv: 1, workers: 28, out: 'raw_zh_science_adv.jsonl', label: '科学·进阶' },
        sports: { mode: 'sports', workers: 20, out: 'raw_zh_sports.jsonl', label: '体育' },
        history: { mode: 'history', workers: 20, out: 'raw_zh_history.jsonl', label: '历史' },
        capitals: { mode: 'capitals', workers: 20, out: 'raw_zh_capitals.jsonl', label: '首都' },
      },
    },
  }, cfg);
}

export function loadState() {
  try { return JSON.parse(fs.readFileSync(P.state, 'utf8')); } catch { return {}; }
}
export function saveState(patch) {
  const cur = loadState();
  const next = Object.assign({}, cur, patch, { updatedAt: new Date().toISOString() });
  fs.mkdirSync(path.dirname(P.state), { recursive: true });
  fs.writeFileSync(P.state, JSON.stringify(next, null, 2));
  return next;
}

// ---------- raw data ----------
export function rawFiles() {
  if (!fs.existsSync(P.rawDir)) return [];
  return fs.readdirSync(P.rawDir).filter((f) => /^raw_.*\.jsonl$/.test(f)).sort().map((f) => path.join(P.rawDir, f));
}

export function readRawRows() {
  const rows = [], bad = 0, files = [];
  for (const file of rawFiles()) {
    let n = 0;
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { rows.push(JSON.parse(line)); n++; } catch { bad++; }
    }
    files.push({ file: path.basename(file), rows: n });
  }
  return { rows, bad, files };
}

export function buildBank(rows) {
  const bank = {}; // lang -> {id: answer}
  const conflicts = [];
  // What goes into the bank (everything else is solved live by the engine):
  //   text questions                 -> the answer text
  //   rflag:<hex> / rshape:<hex>     -> region flag / region outline (advanced flags/shapes): the place name
  //   flagpick with picture choices  -> id flag:<cc> (Dec-24 pic=1 protocol): the picture address of the right flag
  //   flag:<hex>  (hashed)           -> "which country's flag is this?": the country code (choices[i].cc)
  //   shape:<hex> (hashed)           -> "which country's outline is this?": the country code (choices[i].cc)
  // Plain flag:xx / shape:xx questions of the old protocol carry the country code in the question and are
  // solved by solveFlag/solveShape, so they are skipped here (and never conflict with the flagpick rows).
  const isHash = (id) => /^[0-9a-f]{6,}$/.test(id);
  for (const r of rows) {
    if (!r.id) continue;
    const id = String(r.id);
    const lang = r.lang || 'zh';
    const ch = r.choices && r.choices[r.correct];
    if (!ch) continue;
    let ans = null;
    if (r.kind === 'text') ans = ch.t != null ? ch.t : null;
    else if (/^r(flag|shape):/.test(id) && isHash(id.slice(id.indexOf(':') + 1))) ans = ch.t != null ? ch.t : null;
    else if (r.kind === 'flagpick' && ch.pic != null) ans = ch.pic;
    else if (r.kind === 'flag' && /^flag:/.test(id) && isHash(id.slice(5))) ans = ch.cc != null ? ch.cc : (ch.t != null ? ch.t : null);
    else if (r.kind === 'shape' && /^shape:/.test(id) && isHash(id.slice(6))) ans = ch.cc != null ? ch.cc : (ch.t != null ? ch.t : null);
    if (ans == null) continue;
    if (!bank[lang]) bank[lang] = {};
    const prev = bank[lang][id];
    if (prev != null && prev !== ans) { conflicts.push({ id, lang, prev, ans }); continue; }
    bank[lang][id] = String(ans);
  }
  return { bank, conflicts };
}

// ---------- coverage analysis ----------
const BIG_GEN = new Set(['geo', 'nat', 'his', 'sci', 'cul', 'tec', 'bod', 'spa']);
function splitId(id) {
  const m = /^([a-z]+):(\d+)$/.exec(id || '');
  if (m) return { prefix: m[1] + ':', num: +m[2], colon: true };
  const m2 = /^([a-z]+)(\d+)$/.exec(id || '');
  if (m2) return { prefix: m2[1], num: +m2[2], colon: false };
  return null;
}
function lowerBound(prefix, mode, colon) {
  if (colon) return 0; // cap:0 ...
  if (mode === '' || mode === 'gen_adv') return BIG_GEN.has(prefix) ? 1 : 101; // small general categories start around 101
  return 1001; // sports / history ids start at 1001
}

export function analyzeCoverage(rows, config) {
  const target = config.target.zhTextQuestions || 10000;
  const byLang = {};
  for (const r of rows) {
    const lang = r.lang || 'zh';
    if (!byLang[lang]) byLang[lang] = { rows: 0, kinds: {}, textRows: 0, modes: {} };
    const L = byLang[lang];
    L.rows++;
    L.kinds[r.kind] = (L.kinds[r.kind] || 0) + 1;
    const isBank = r.kind === 'text' || (r.kind !== 'math' && /^[a-z]+:[0-9a-f]{6,}$/.test(String(r.id || '')));
    if (!isBank || !r.id) continue;
    L.textRows++;
    const mode = r.adv ? (((r.mode || 'gen')) + '_adv') : (r.mode || ''); // advanced (hard) matches are tracked as their own pool per quiz
    if (!L.modes[mode]) L.modes[mode] = { rows: 0, ids: new Set(), prefixes: {}, list: [] };
    const M = L.modes[mode];
    M.rows++;
    if (r.at || true) M.list.push({ id: r.id, at: r.at || 0, s: typeof r.s === 'number' ? r.s : undefined });
    if (M.ids.has(r.id)) continue;
    M.ids.add(r.id);
    const sp = splitId(r.id);
    if (!sp) continue;
    if (!M.prefixes[sp.prefix]) M.prefixes[sp.prefix] = { n: 0, min: Infinity, max: -Infinity, colon: sp.colon };
    const pr = M.prefixes[sp.prefix];
    pr.n++; pr.min = Math.min(pr.min, sp.num); pr.max = Math.max(pr.max, sp.num);
  }

  const summary = { generatedAt: new Date().toISOString(), target, langs: {} };
  for (const [lang, L] of Object.entries(byLang)) {
    const modes = {};
    let totalUnique = 0;
    const allIds = new Set();
    for (const [mode, M] of Object.entries(L.modes)) {
      if (!M.ids.size) continue; // quizzes without text questions (flags / shapes / math) are not part of the bank
      let rangeUpper = 0;
      const prefixes = [];
      for (const [prefix, pr] of Object.entries(M.prefixes)) {
        const lo = lowerBound(prefix, mode, pr.colon);
        const span = pr.max - lo + 1;
        const estN = Math.round(span * (1 + 1 / pr.n));
        rangeUpper += estN;
        prefixes.push({ prefix, unique: pr.n, min: pr.min, max: pr.max, est: estN, cover: +(pr.n / estN * 100).toFixed(1) });
      }
      prefixes.sort((a, b) => b.unique - a.unique);
      const unique = M.ids.size;
      // ---- capture estimate from the most recent rows ----
      // Recent rounds pass the server a `seen` list of S ids (S <= 2500, honoured; > ~2600 ignored).
      // If K ids were already known before the window and a share p of the window's questions was new:
      //   p = (N - K) / (N - S)  ->  N = (K - p*S) / (1 - p)
      const list = (M.list || []).slice().sort((a, b) => a.at - b.at); // rows of this mode sorted by time
      let estCapture = null, recentNewRate = null, recentNewPerMin = null, recentRows = 0;
      const S = config.harvest && config.harvest.seen ? config.harvest.seen : 2500;
      if (list && list.length >= 60) {
        // recent stats from the last 200 rows
        {
          const W0 = Math.min(list.length, Math.max(120, 200));
          const win = list.slice(-W0), before = list.slice(0, list.length - W0);
          const beforeSet = new Set(before.map((r) => r.id));
          let newCnt = 0; const winSet = new Set();
          for (const r of win) { if (!beforeSet.has(r.id) && !winSet.has(r.id)) newCnt++; winSet.add(r.id); }
          recentRows = win.length;
          recentNewRate = +(newCnt / win.length * 100).toFixed(1);
          const t0 = win[0].at, t1 = win[win.length - 1].at;
          if (t0 && t1 && t1 > t0) recentNewPerMin = +(newCnt / ((t1 - t0) / 60000)).toFixed(1);
        }
        // capture estimates over several window sizes; take the median to damp noise
        const Ns = [];
        for (const W of [150, 250, 350]) {
          if (list.length < W + 30) continue;
          const win = list.slice(-W), before = list.slice(0, list.length - W);
          const beforeSet = new Set(before.map((r) => r.id));
          const K0 = beforeSet.size;
          let newCnt = 0, seenSum = 0, seenCnt = 0; const winSet = new Set();
          for (const r of win) {
            if (!beforeSet.has(r.id) && !winSet.has(r.id)) newCnt++;
            winSet.add(r.id);
            if (typeof r.s === 'number') { seenSum += r.s; seenCnt++; }
          }
          const Sw = seenCnt ? seenSum / seenCnt : S;
          const p = newCnt / win.length;
          if (p > 0.0005 && p < 0.995) {
            const N = (K0 - p * Sw) / (1 - p);
            if (isFinite(N) && N >= unique) Ns.push(N);
          }
        }
        if (Ns.length) { Ns.sort((a, b) => a - b); estCapture = Math.round(Ns[Math.floor(Ns.length / 2)]); }
      }
      // A pool whose recent window (>=120 rows) produced no new question at all is treated as exhausted:/n      // the capture-recapture formula degenerates at p = 0 (falls back to the loose range upper bound).
      const saturated = !!(recentRows >= 120 && recentNewRate === 0 && list.length >= 500);
      // Pools with random hex ids (rflag:/rshape:) have no numeric range bound (rangeUpper = 0); there the
      // capture-recapture estimate is used directly without clamping to a range upper bound.
      const bound = rangeUpper > 0 ? rangeUpper : Infinity;
      const estTotal = saturated ? unique : (estCapture != null ? Math.max(unique, Math.min(bound, estCapture)) : (rangeUpper || unique));
      modes[mode] = {
        unique, rows: M.rows, dupRate: M.rows ? +((1 - unique / M.rows) * 100).toFixed(1) : 0,
        estTotal, estCapture, rangeUpper, saturated, estMissing: Math.max(0, estTotal - unique),
        recentNewRate, recentNewPerMin, recentRows, prefixes,
      };
      totalUnique += unique;
      for (const id of M.ids) allIds.add(id);
    }
    const estTotal = Object.values(modes).reduce((n, m) => n + m.estTotal, 0);
    const rangeUpper = Object.values(modes).reduce((n, m) => n + m.rangeUpper, 0);
    summary.langs[lang] = {
      rows: L.rows, kinds: L.kinds, textRows: L.textRows,
      uniqueText: allIds.size, uniqueTextSum: totalUnique,
      estTotal, rangeUpper, estMissing: Math.max(0, estTotal - allIds.size),
      modes,
    };
  }
  return summary;
}

export function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

export function fmtNum(n) { return Number(n || 0).toLocaleString('en-US'); }

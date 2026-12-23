// Build data/bank.json and the installable userscript from src/ + data/raw/.
// Usage: node tools/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { P, loadConfig, readRawRows, buildBank, sha256, saveState, fmtNum } from './lib.mjs';

const cfg = loadConfig();
const raw = readRawRows();
let rows = raw.rows, bad = raw.bad, files = raw.files;
let bank, conflicts = 0, bankSource = 'raw';
if (rows.length) {
  ({ bank, conflicts } = buildBank(rows));
} else if (fs.existsSync(P.bankJson)) {
  // Standalone toolkit mode: no raw samples present, build from the committed answer bank.
  bank = JSON.parse(fs.readFileSync(P.bankJson, 'utf8'));
  bankSource = 'bank.json';
} else {
  console.error('No raw rows found in data/raw and no data/bank.json. Run harvest first.'); process.exit(1);
}

fs.mkdirSync(path.dirname(P.bankJson), { recursive: true });
fs.writeFileSync(P.bankJson, JSON.stringify(bank));
fs.writeFileSync(P.bankPretty, JSON.stringify(bank, null, 1));

const engine = fs.readFileSync(P.engine, 'utf8');
const template = fs.readFileSync(P.template, 'utf8');
if (!template.includes('/*__ENGINE__*/') || !template.includes('/*__SEED_BANK__*/ {}')) throw new Error('template markers missing');

// Pretty-print the seed bank as readable data (one language block, entries wrapped at ~1600 chars per
// line). Keeps every line far below the "minified" heuristic used by script hosts (line > 5000 chars
// containing "function") and lets reviewers actually read the data before installing.
function bankLiteral(b) {
  const MAX = 1600;
  const langs = Object.entries(b).map(([lang, m]) => {
    const lines = [];
    let cur = '';
    for (const [k, v] of Object.entries(m)) {
      const piece = JSON.stringify(k) + ':' + JSON.stringify(v);
      if (cur && cur.length + 1 + piece.length > MAX) { lines.push(cur); cur = ''; }
      cur += (cur ? ',' : '') + piece;
    }
    if (cur) lines.push(cur);
    return JSON.stringify(lang) + ': {\n' + lines.join(',\n') + '\n}';
  });
  return '{\n' + langs.join(',\n') + '\n}';
}

// Greasy Fork's automated code filter rejects any script whose code contains certain unrelated
// substrings ("野猫", "试管" are two that occur in quiz answers; message: "This script is not
// allowed."). Three bank answers contain them, so those three entries are left out of the embedded
// seed bank. The questions are still handled normally: they show as unknown once, then the script
// learns them at runtime and stores them in the user's own bank.
const EMBED_EXCLUDE = { zh: ['nat1948', 'bod1405', 'sci1726'] };
const embedBank = {};
for (const [l, m] of Object.entries(bank)) embedBank[l] = { ...m };
for (const [l, ids] of Object.entries(EMBED_EXCLUDE)) for (const id of ids) if (embedBank[l]) delete embedBank[l][id];

const out = template
  .replace('/*__ENGINE__*/', () => engine.trim())
  .replace('/*__SEED_BANK__*/ {}', () => bankLiteral(embedBank));
fs.writeFileSync(P.userscript, out);
// syntax check of the generated file
execFileSync(process.execPath, ['--check', P.userscript], { stdio: 'inherit' });

const buf = fs.readFileSync(P.userscript);
const bankSizes = Object.fromEntries(Object.entries(embedBank).map(([l, m]) => [l, Object.keys(m).length]));
const versionMatch = /@version\s+([\w.-]+)/.exec(out);
const buildInfo = {
  at: new Date().toISOString(), version: versionMatch ? versionMatch[1] : '?',
  bytes: buf.length, kb: +(buf.length / 1024).toFixed(1), sha256: sha256(buf).slice(0, 16),
  bank: bankSizes, rawRows: rows.length, rawFiles: files.length, conflicts: conflicts.length,
};
saveState({ build: buildInfo });

console.log(`built ${path.relative(P.root, P.userscript)}  ${buildInfo.kb} KB  v${buildInfo.version}  sha256:${buildInfo.sha256}`);
if (bankSource === 'raw') console.log(`raw rows ${fmtNum(rows.length)} (${files.length} files, bad ${bad})  conflicts ${conflicts.length}`);
else console.log('bank source: data/bank.json (no data/raw samples present)');
console.log(`bank: zh ${fmtNum(bankSizes.zh || 0)}  en ${fmtNum(bankSizes.en || 0)}  other ${Object.keys(bank).filter((l) => l !== 'zh' && l !== 'en').map((l) => l + ' ' + bankSizes[l]).join(', ') || '-'}`);
if (conflicts.length) console.log('conflicts (kept first answer):', conflicts.slice(0, 5));

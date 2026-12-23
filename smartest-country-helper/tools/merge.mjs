#!/usr/bin/env node
// Merge harvested raw_*.jsonl (kind = "text" rows) into data/bank.json (lang -> { id: answer }).
//
//   node tools/merge.mjs                       # 默认读 data/raw/*.jsonl，写入 data/bank.json
//   node tools/merge.mjs data/raw/raw_zh_science.jsonl
//   node tools/merge.mjs data/raw               # 目录：读其中所有 raw_*.jsonl
//   node tools/merge.mjs --bank data/bank.json --out data/bank.json file1.jsonl file2.jsonl
//
// 合并规则：答案文本按 id 覆盖前先比对；同一 id 不同答案记为冲突并保留已有答案。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = {};
const inputs = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--bank' || a === '--out') { opt[a.slice(2)] = argv[++i]; }
  else inputs.push(a);
}
const bankPath = path.resolve(ROOT, opt.bank || 'data/bank.json');
const outPath = path.resolve(ROOT, opt.out || opt.bank || 'data/bank.json');

function expand(p) {
  const abs = path.resolve(process.cwd(), p);
  if (!fs.existsSync(abs)) { console.error('skip (not found): ' + p); return []; }
  if (fs.statSync(abs).isDirectory()) {
    return fs.readdirSync(abs).filter((f) => /^raw_.*\.jsonl$/.test(f)).sort().map((f) => path.join(abs, f));
  }
  return [abs];
}
let files = [];
if (inputs.length) for (const p of inputs) files.push(...expand(p));
else {
  const dir = path.join(ROOT, 'data', 'raw');
  if (fs.existsSync(dir)) files = fs.readdirSync(dir).filter((f) => /^raw_.*\.jsonl$/.test(f)).sort().map((f) => path.join(dir, f));
}
if (!files.length) {
  console.error('没有找到 raw_*.jsonl。先运行采集器，例如：');
  console.error('  node harvest/harvest.mjs --lang zh --mode science --workers 16 --minutes 20 --out data/raw/raw_zh_science.jsonl');
  process.exit(1);
}

let bank = {};
if (fs.existsSync(bankPath)) {
  try { bank = JSON.parse(fs.readFileSync(bankPath, 'utf8')); } catch (e) { console.error('bank.json 读取失败:', e.message); process.exit(1); }
}
if (typeof bank !== 'object' || bank === null || Array.isArray(bank)) bank = {};

const added = {}, conflicts = [];
let rows = 0, text = 0;
for (const f of files) {
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    rows++;
    let r; try { r = JSON.parse(line); } catch { continue; }
    if (r.kind !== 'text' || !r.id || !Array.isArray(r.choices) || !r.choices[r.correct]) continue;
    const ans = r.choices[r.correct].t;
    if (ans == null) continue;
    text++;
    const lang = r.lang || 'zh';
    if (!bank[lang]) bank[lang] = {};
    const prev = bank[lang][r.id];
    if (prev == null) { bank[lang][r.id] = String(ans); added[lang] = (added[lang] || 0) + 1; }
    else if (prev !== String(ans)) conflicts.push({ lang, id: r.id, kept: prev, other: String(ans) });
  }
}
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(bank));
const sizes = Object.fromEntries(Object.entries(bank).map(([l, m]) => [l, Object.keys(m).length]));
console.log(`read ${files.length} file(s), ${rows} rows (${text} text rows)`);
console.log('added:', JSON.stringify(added));
if (conflicts.length) { console.log(`conflicts: ${conflicts.length} (kept the existing answer)`); for (const c of conflicts.slice(0, 5)) console.log('  ', JSON.stringify(c)); }
console.log('bank:', JSON.stringify(sizes), '->', path.relative(ROOT, outPath));
console.log('next: node tools/build.mjs');

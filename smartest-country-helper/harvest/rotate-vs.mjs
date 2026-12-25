// Multi-node rotation for harvest/vs.mjs (Clash Verge / mihomo, Windows).
// The room throttles / closes connections by egress IP (policy close 1008 appears when one IP holds
// more than ~16-24 sockets at once; see §V2 writeup). One egress IP is reliable with 8 pairs
// (= 16 sockets) for a ~60 s burst (~110 questions, ~19-23 matches). This script walks the Clash
// selector through the nodes that have distinct exit IPs, runs a burst of vs.mjs on each, and
// restores the original node when done.
//
// Usage:
//   ROTATE_ORIG="<original node>" node harvest/rotate-vs.mjs -- --lang zh --mode capitals --adv 1 --pairs 8 --minutes 1 --out data/raw/raw_zh_capitals_adv.jsonl
//   (everything after `--` is passed through to harvest/vs.mjs; --pairs / --minutes are set here)
// Env:
//   ROTATE_GROUP (default 一元机场)   ROTATE_SECS (default 60)   ROTATE_CYCLES (default 1)
//   ROTATE_PAIRS (default 8)          ROTATE_PROXY (default http://127.0.0.1:7897)
//   ROTATE_ORIG (restore target; default: current node)
//   ROTATE_MAX_NODES (0 = all distinct-IP nodes)
// Stop: create data/logs/rotate-vs.stop — ends after the current burst.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api } from './mihomo-pipe.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VS = path.join(ROOT, 'harvest', 'vs.mjs');
const LOGDIR = path.join(ROOT, 'data', 'logs');
fs.mkdirSync(LOGDIR, { recursive: true });
const LOG = path.join(LOGDIR, 'rotate-vs.log');
const GROUP = process.env.ROTATE_GROUP || '一元机场';
const SECS = +(process.env.ROTATE_SECS || 60);
const CYCLES = Math.max(1, +(process.env.ROTATE_CYCLES || 1));
const PAIRS = Math.max(1, +(process.env.ROTATE_PAIRS || 8));
const PROXY = process.env.ROTATE_PROXY || 'http://127.0.0.1:7897';
const MAX_NODES = +(process.env.ROTATE_MAX_NODES || 0);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (s) => { const line = `[${new Date().toISOString().slice(11, 19)}] ${s}`; console.log(line); fs.appendFileSync(LOG, line + '\n'); };

const dash = process.argv.indexOf('--');
const passArgs = dash >= 0 ? process.argv.slice(dash + 1) : process.argv.slice(2);

function runBurst(seconds, extraArgs) {
  return new Promise((resolve) => {
    const minutes = ((seconds + 1.5) / 60).toFixed(3);
    const args = [VS, ...extraArgs, '--pairs', String(PAIRS), '--minutes', minutes];
    const env = Object.assign({}, process.env, { HTTPS_PROXY: PROXY, HTTP_PROXY: PROXY, NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' });
    const ch = spawn(process.execPath, args, { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', errOut = '';
    ch.stdout.on('data', (d) => { out = (out + d.toString()).slice(-4000); });
    ch.stderr.on('data', (d) => { errOut = (errOut + d.toString()).slice(-4000); });
    const timer = setTimeout(() => { try { ch.kill(); } catch {} }, (seconds + 18) * 1000);
    ch.on('close', () => {
      clearTimeout(timer);
      const lines = out.trim().split(/\r?\n/).filter((x) => x.trim());
      resolve({ last: lines[lines.length - 1] || '(no output)', err: errOut.trim().split(/\r?\n/).pop() || '' });
    });
  });
}

function exitIp() {
  for (let k = 0; k < 2; k++) {
    const r = spawnSync('curl', ['-sS', '-m', '12', '-x', PROXY, 'https://api.ipify.org'], { encoding: 'utf8' });
    const ip = (r.stdout || '').trim();
    if (/^[0-9a-f.:]+$/i.test(ip) && ip.length >= 7) return ip;
    spawnSync('sleep', ['1']);
  }
  return '';
}

const proxies = JSON.parse((await api('GET', '/proxies')).body).proxies[GROUP];
const orig = process.env.ROTATE_ORIG || proxies.now;
const skip = /自动选择|故障转移|剩余流量|距离下次重置|套餐到期|3元100G|DIRECT|REJECT|info|过期/i;
const allNodes = proxies.all.filter((n) => !skip.test(n));
log(`start: orig="${orig}" current="${proxies.now}" candidates=${allNodes.length} pairs=${PAIRS} secs=${SECS} cycles=${CYCLES}`);
log(`job: ${passArgs.join(' ')}`);
fs.writeFileSync(path.join(LOGDIR, 'rotate_vs_orig.txt'), orig);

// pick one node per distinct exit IP (regions repeat with 小/大萝莉 names sharing an IP)
const picked = [];
const seenIps = new Set();
for (const node of allNodes) {
  if (MAX_NODES && picked.length >= MAX_NODES) break;
  if (fs.existsSync(path.join(LOGDIR, 'rotate-vs.stop'))) break;
  const put = await api('PUT', '/proxies/' + encodeURIComponent(GROUP), { name: node });
  if (put.status !== 204) { log(`switch "${node}" -> HTTP ${put.status}; skip`); continue; }
  await sleep(450);
  const ip = exitIp();
  if (!ip) { log(`node "${node}" no ip; skip`); continue; }
  if (seenIps.has(ip)) { log(`node "${node}" ip=${ip} duplicate; skip`); continue; }
  seenIps.add(ip);
  picked.push({ node, ip });
  log(`pick #${picked.length} "${node}" ip=${ip}`);
}
log(`picked ${picked.length} distinct-IP nodes`);

try {
  for (let c = 1; c <= CYCLES; c++) {
    for (const { node, ip } of picked) {
      if (fs.existsSync(path.join(LOGDIR, 'rotate-vs.stop'))) { log('stop file found'); break; }
      const put = await api('PUT', '/proxies/' + encodeURIComponent(GROUP), { name: node });
      if (put.status !== 204) { log(`cycle ${c} switch "${node}" -> HTTP ${put.status}; skip`); continue; }
      await sleep(400);
      const t = Date.now();
      const r = await runBurst(SECS, passArgs);
      log(`cycle ${c} "${node}" (${ip}) ${((Date.now() - t) / 1000).toFixed(0)}s :: ${r.last}${r.err ? ' ERR ' + r.err : ''}`);
    }
    if (fs.existsSync(path.join(LOGDIR, 'rotate-vs.stop'))) break;
  }
} finally {
  const back = await api('PUT', '/proxies/' + encodeURIComponent(GROUP), { name: orig });
  log(`restore "${orig}" -> HTTP ${back.status}`);
  log('done');
}
process.exit(0);

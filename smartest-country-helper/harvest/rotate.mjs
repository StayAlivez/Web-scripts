// Multi-node rotation harvester for the advanced flags / shapes pools (Clash Verge / mihomo, Windows).
// The server throttles one egress IP after ~60 matches: a burst of 64-96 workers per mode is productive
// for ~48 s, then connections from the same IP sit in the queue without being matched. This script
// switches the Clash selector group through its nodes one at a time (mihomo named-pipe controller),
// runs a short harvest burst for both advanced modes on each egress IP, and restores the original node.
//
// Usage:  ROTATE_ORIG="<original node name>" node harvest/rotate.mjs
// Env:    ROTATE_GROUP (default 一元机场)  ROTATE_SECS (default 46)  ROTATE_WORKERS (default 64, per mode)
//         ROTATE_PROXY (default http://127.0.0.1:7897)  ROTATE_ORIG (node to restore; default: current node)
// Stop:   create data/logs/rotate.stop to end after the current node.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api } from './mihomo-pipe.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HARVEST = path.join(ROOT, 'harvest', 'harvest.mjs');
const LOGDIR = path.join(ROOT, 'data', 'logs');
fs.mkdirSync(LOGDIR, { recursive: true });
const LOG = path.join(LOGDIR, 'rotate.log');
const GROUP = process.env.ROTATE_GROUP || '一元机场';
const SECS = +(process.env.ROTATE_SECS || 46);
const WORKERS = +(process.env.ROTATE_WORKERS || 64);
const PROXY = process.env.ROTATE_PROXY || 'http://127.0.0.1:7897';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (s) => { const line = `[${new Date().toISOString().slice(11, 19)}] ${s}`; console.log(line); fs.appendFileSync(LOG, line + '\n'); };

function runBurst(mode, workers, seconds, out) {
  return new Promise((resolve) => {
    const minutes = ((seconds + 2) / 60).toFixed(3);
    const args = [HARVEST, '--lang', 'zh', '--mode', mode, '--adv', '1', '--workers', String(workers), '--minutes', minutes, '--seen', '2500', '--out', out];
    const env = Object.assign({}, process.env, { HTTPS_PROXY: PROXY, HTTP_PROXY: PROXY, NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' });
    const ch = spawn(process.execPath, args, { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let tail = '';
    ch.stdout.on('data', (d) => { tail = (tail + d.toString()).slice(-3000); });
    ch.stderr.on('data', () => {});
    const timer = setTimeout(() => { try { ch.kill(); } catch {} }, (seconds + 16) * 1000);
    ch.on('close', () => {
      clearTimeout(timer);
      const lines = tail.trim().split(/\r?\n/).filter((x) => x.trim());
      resolve(lines[lines.length - 1] || '(no output)');
    });
  });
}

const proxies = JSON.parse((await api('GET', '/proxies')).body).proxies[GROUP];
const orig = process.env.ROTATE_ORIG || proxies.now;
const skip = /自动选择|故障转移|剩余流量|距离下次重置|套餐到期|3元100G|DIRECT|REJECT/i;
const nodes = proxies.all.filter((n) => !skip.test(n));
log(`start: orig="${orig}" current="${proxies.now}" nodes=${nodes.length} workers=${WORKERS}/mode secs=${SECS}`);
fs.writeFileSync(path.join(LOGDIR, 'rotate_orig.txt'), orig);

const flagOut = path.join(ROOT, 'data', 'raw', 'raw_zh_flags_adv.jsonl');
const shapeOut = path.join(ROOT, 'data', 'raw', 'raw_zh_shapes_adv.jsonl');
const seenIps = new Map();
try {
  for (const node of nodes) {
    if (fs.existsSync(path.join(LOGDIR, 'rotate.stop'))) { log('stop file found'); break; }
    const put = await api('PUT', '/proxies/' + encodeURIComponent(GROUP), { name: node });
    if (put.status !== 204) { log(`switch "${node}" -> HTTP ${put.status}; skip`); continue; }
    await sleep(500);
    const ip = (spawnSync('curl', ['-sS', '-m', '8', '-x', PROXY, 'https://api.ipify.org'], { encoding: 'utf8' }).stdout || '').trim();
    const dup = ip && seenIps.has(ip);
    log(`node "${node}" ip=${ip || '?'}${dup ? ' (same ip as ' + seenIps.get(ip) + ')' : ''}`);
    if (ip) seenIps.set(ip, node);
    const [a, b] = await Promise.all([
      runBurst('flags', WORKERS, SECS, flagOut),
      runBurst('shapes', WORKERS, SECS, shapeOut),
    ]);
    log(`  flags: ${a}`);
    log(`  shapes: ${b}`);
  }
} finally {
  const back = await api('PUT', '/proxies/' + encodeURIComponent(GROUP), { name: orig });
  log(`restore "${orig}" -> HTTP ${back.status}`);
}
log('done');

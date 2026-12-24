// Minimal HTTP-over-named-pipe client for the Clash Verge / mihomo controller (Windows).
// Reads the controller pipe name and secret from the running clash-verge.yaml; Clash Verge's service-mode
// core listens on a "production" pipe name even when the yaml says "sidecar-release".
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function loadConfig() {
  const dir = process.env.CLASH_VERGE_DIR || path.join(os.homedir(), 'AppData', 'Roaming', 'io.github.clash-verge-rev.clash-verge-rev');
  const yml = fs.readFileSync(path.join(dir, 'clash-verge.yaml'), 'utf8');
  const lines = yml.split(/\r?\n/);
  const pipeLine = lines.find((l) => l.startsWith('external-controller-pipe:')) || '';
  let pipe = pipeLine.slice(pipeLine.indexOf(':') + 1).trim().replace(/^['"]|['"]$/g, '');
  if (pipe.includes('sidecar-release')) pipe = pipe.replace('sidecar-release', 'production');
  const secretLine = lines.find((l) => l.startsWith('secret:')) || '';
  const secret = secretLine.slice(secretLine.indexOf(':') + 1).trim();
  return { pipe, secret };
}

export function mihomo(method, apiPath, body) {
  const { pipe, secret } = loadConfig();
  return new Promise((resolve, reject) => {
    const sock = net.connect(pipe);
    const payload = body ? JSON.stringify(body) : '';
    const chunks = [];
    let done = false;
    const fin = (err) => { if (done) return; done = true; try { sock.destroy(); } catch {} err ? reject(err) : resolve(Buffer.concat(chunks)); };
    sock.on('connect', () => {
      sock.write(method + ' ' + apiPath + ' HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer ' + secret + '\r\nContent-Type: application/json\r\nContent-Length: ' + Buffer.byteLength(payload) + '\r\nConnection: close\r\n\r\n' + payload);
    });
    sock.on('data', (d) => { chunks.push(d); });
    sock.on('end', () => fin());
    sock.on('error', (e) => fin(e));
    sock.setTimeout(20000, () => fin(new Error('pipe timeout')));
  });
}

export function parseHttp(buf) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(String(buf), 'utf8');
  const hi = buf.indexOf('\r\n\r\n');
  if (hi < 0) return { status: 0, body: buf.toString('utf8') };
  const head = buf.slice(0, hi).toString('latin1');
  const status = +((/^HTTP\/1\.1 (\d+)/.exec(head) || [])[1] || 0);
  let body = buf.slice(hi + 4);
  if (/transfer-encoding:\s*chunked/i.test(head)) {
    const out = [];
    let i = 0;
    while (i < body.length) {
      const j = body.indexOf('\r\n', i);
      if (j < 0) break;
      const n = parseInt(body.slice(i, j).toString('latin1'), 16);
      if (!n) break;
      out.push(body.slice(j + 2, j + 2 + n));
      i = j + 2 + n + 2;
    }
    body = Buffer.concat(out);
  }
  return { status, body: body.toString('utf8') };
}

export function api(method, apiPath, body) {
  return mihomo(method, apiPath, body).then((raw) => parseHttp(raw));
}

if (process.argv[1] && process.argv[1].endsWith('mihomo-pipe.mjs')) {
  const r = await api('GET', '/version');
  console.log('version', r.status, r.body);
  const p = await api('GET', '/proxies');
  const proxies = JSON.parse(p.body).proxies || {};
  const groups = Object.values(proxies).filter((x) => x.all && x.all.length);
  for (const g of groups) console.log('GROUP', JSON.stringify(g.name), 'type', g.type, 'now', JSON.stringify(g.now), 'n', g.all.length);
  console.log('total proxies', Object.keys(proxies).length, 'groups', groups.length);
  const c = await api('GET', '/configs');
  if (c.status === 200) { const j = JSON.parse(c.body); console.log('mode', j.mode, 'mixed-port', j['mixed-port']); }
}

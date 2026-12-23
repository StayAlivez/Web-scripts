// Probe the NEW (Dec 2026) persistent-websocket protocol.
// Usage: node probe2.mjs --mode flags --lang zh --matches 2
const args = process.argv.slice(2); const opt = {};
for (let i = 0; i < args.length; i += 2) opt[args[i].replace(/^--/, '')] = args[i + 1];
const MODE = opt.mode || '', LANG = opt.lang || 'zh', MATCHES = +(opt.matches || 1), ADV = opt.adv || '';
const url = `wss://smartestcountry.com/ws?lang=${LANG}${MODE ? '&mode=' + MODE : ''}${ADV ? '&adv=' + ADV : ''}&c=3`;
console.log('URL', url);
const ws = new WebSocket(url);
let matches = 0, matchMsgs = [], t0 = Date.now();
const stamp = () => ((Date.now() - t0) / 1000).toFixed(1) + 's';
const send = (o) => { try { ws.send(JSON.stringify(o)); } catch (e) { console.log('send err', e.message); } };
ws.onopen = () => console.log(stamp(), 'OPEN');
ws.onerror = (e) => console.log(stamp(), 'ERR', e.message || e);
ws.onclose = (e) => { console.log(stamp(), 'CLOSE', e.code, e.reason); process.exit(0); };
ws.onmessage = (e) => {
  if (e.data === '!') { console.log(stamp(), 'PONG !'); return; }
  let m; try { m = JSON.parse(e.data); } catch { console.log(stamp(), 'RAW', String(e.data).slice(0, 120)); return; }
  if (m.type === 'q') {
    console.log(stamp(), 'Q', JSON.stringify(m).slice(0, 1200));
    setTimeout(() => send({ type: 'a', i: m.i, c: 0, ms: 90 }), 90);
  } else if (m.type === 'r') {
    console.log(stamp(), 'R', JSON.stringify(m).slice(0, 300));
  } else if (m.type === 'start') {
    console.log(stamp(), 'START', JSON.stringify(m).slice(0, 400));
  } else if (m.type === 'end') {
    console.log(stamp(), 'END', JSON.stringify(m).slice(0, 600));
    matches++;
    if (matches >= MATCHES) { setTimeout(() => { try { ws.close(); } catch {} process.exit(0); }, 300); }
    else setTimeout(() => { console.log(stamp(), '-> next play'); send({ type: 'play', seen: '' }); }, 500);
  } else if (m.type === 'hi') {
    console.log(stamp(), 'HI', JSON.stringify(m).slice(0, 500));
    setTimeout(() => { console.log(stamp(), '-> play'); send({ type: 'play', seen: '' }); }, 200);
  } else if (m.type === 'rdy') {
    console.log(stamp(), 'RDY', JSON.stringify(m).slice(0, 200), '-> go'); send({ type: 'go' });
  } else if (m.type === 'sup') {
    console.log(stamp(), 'SUP -> here'); send({ type: 'here' });
  } else if (m.type === 'waiting' || m.type === 'oa' || m.type === 'board') {
    if (m.type !== 'board') console.log(stamp(), m.type.toUpperCase(), JSON.stringify(m).slice(0, 200));
  } else {
    console.log(stamp(), m.type.toUpperCase(), JSON.stringify(m).slice(0, 260));
  }
};
// keepalive ping
const pingIv = setInterval(() => { if (ws.readyState === 1) { try { ws.send('?'); } catch {} } }, 4000);
setTimeout(() => { console.log('TIMEOUT'); process.exit(0); }, 110000);

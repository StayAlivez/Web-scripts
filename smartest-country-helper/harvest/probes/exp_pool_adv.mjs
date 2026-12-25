// Clean pool-size estimate for advanced (adv:1) matches: run ONE socket at a time with an empty seen
// list so nothing is excluded and sockets cannot be paired with each other. Fraction of served
// questions already known (K) estimates the pool: known/total = K/N  ->  N = K / (known/total).
import fs from 'node:fs';
const rows = fs.readFileSync('data/raw/raw_zh_gen_adv.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const known = [...new Set(rows.filter((r) => r.kind === 'text' && r.id).map((r) => r.id))];
const K = new Set(known);
console.log('known adv ids', known.length);
const MATCHES = +(process.argv[2] || 6);
function play(matches) {
  return new Promise((resolve) => {
    const ws = new WebSocket('wss://smartestcountry.com/ws?lang=zh&c=3');
    let textQ = 0, hitKnown = 0, ended = 0, err = null; const ids = [];
    const send = (o) => { try { ws.send(JSON.stringify(o)); } catch {} };
    const timer = setTimeout(() => { try { ws.close(); } catch {} resolve({ textQ, hitKnown, ended, err: err || 'timeout', ids }); }, 600000);
    ws.onerror = (e) => { err = e.message || 'ws err'; };
    ws.onclose = (e) => { clearTimeout(timer); resolve({ textQ, hitKnown, ended, err: err || 'close ' + e.code, ids }); };
    ws.onmessage = (e) => {
      if (e.data === '!') return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'hi') send({ type: 'play', seen: '', adv: 1 });
      else if (m.type === 'rdy') send({ type: 'go' });
      else if (m.type === 'sup') send({ type: 'here' });
      else if (m.type === 'q') {
        if (m.kind === 'text') { textQ++; if (K.has(m.id)) hitKnown++; ids.push(m.id); }
        setTimeout(() => send({ type: 'a', i: m.i, c: 0, ms: 70 }), 70);
      } else if (m.type === 'end') {
        ended++;
        if (ended >= matches) { clearTimeout(timer); try { ws.close(); } catch {} resolve({ textQ, hitKnown, ended, err, ids }); }
        else setTimeout(() => send({ type: 'play', seen: '', adv: 1 }), 150);
      }
    };
  });
}
const r = await play(MATCHES);
const uniq = new Set(r.ids);
const frac = r.textQ ? r.hitKnown / r.textQ : 0;
console.log(JSON.stringify({ ...r, ids: undefined, uniq: uniq.size, knownFrac: +frac.toFixed(3), estN: frac > 0 ? Math.round(K.size / frac) : null, estN2: uniq.size < r.textQ ? Math.round(K.size / (1 - uniq.size / r.textQ)) : null }));
process.exit(0);

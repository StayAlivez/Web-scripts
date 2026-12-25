// Does the server honour `seen` for advanced (adv:1) matches? Run a few matches per config and count
// how many served ids were passed in the seen list.
import fs from 'node:fs';
const rows = fs.readFileSync('data/raw/raw_zh_gen_adv.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const known = [...new Set(rows.filter((r) => r.kind === 'text' && r.id).map((r) => r.id))];
const K = new Set(known);
console.log('known adv ids', known.length);
const CFG = [
  { name: 'empty', list: [] },
  { name: 'last600', list: known.slice(-600) },
  { name: 'last1200', list: known.slice(-1200) },
  { name: 'all', list: known.slice(-2500) },
];
function play(cfg, matches = 3) {
  return new Promise((resolve) => {
    const seenList = cfg.list, seenSet = new Set(seenList), seenStr = seenList.join(',');
    const ws = new WebSocket('wss://smartestcountry.com/ws?lang=zh&c=3');
    let textQ = 0, hitKnown = 0, hitSeen = 0, ended = 0, err = null; const ids = [];
    const send = (o) => { try { ws.send(JSON.stringify(o)); } catch {} };
    const timer = setTimeout(() => { try { ws.close(); } catch {} resolve({ cfg: cfg.name, textQ, hitKnown, hitSeen, ended, err: err || 'timeout', bytes: seenStr.length }); }, 220000);
    ws.onerror = (e) => { err = e.message || 'ws err'; };
    ws.onclose = (e) => { clearTimeout(timer); resolve({ cfg: cfg.name, textQ, hitKnown, hitSeen, ended, err: err || 'close ' + e.code, bytes: seenStr.length }); };
    ws.onmessage = (e) => {
      if (e.data === '!') return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'hi') send({ type: 'play', seen: seenStr, adv: 1 });
      else if (m.type === 'rdy') send({ type: 'go' });
      else if (m.type === 'sup') send({ type: 'here' });
      else if (m.type === 'q') {
        if (m.kind === 'text') { textQ++; if (K.has(m.id)) hitKnown++; if (seenSet.has(m.id)) hitSeen++; ids.push(m.id); }
        setTimeout(() => send({ type: 'a', i: m.i, c: 0, ms: 70 }), 70);
      } else if (m.type === 'end') {
        ended++;
        if (ended >= matches) { clearTimeout(timer); try { ws.close(); } catch {} resolve({ cfg: cfg.name, textQ, hitKnown, hitSeen, ended, err, bytes: seenStr.length }); }
        else setTimeout(() => send({ type: 'play', seen: seenStr, adv: 1 }), 150);
      }
    };
  });
}
const res = await Promise.all(CFG.map((c) => play(c, 4)));
for (const r of res) console.log(JSON.stringify(r));
process.exit(0);

// Find the effective cap on the `seen` list for advanced (adv:1) matches: run a few matches with
// seen lists of different sizes drawn from the same known set and count served ids that were in seen.
import fs from 'node:fs';
const rows = fs.readFileSync('data/raw/raw_zh_gen_adv.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const known = [...new Set(rows.filter((r) => r.kind === 'text' && r.id).map((r) => r.id))];
const K = new Set(known);
console.log('known adv ids', known.length);
const SIZES = [800, 1200, 1500, 1700, 1850, 2000, 2100];
const CFG = SIZES.map((n) => ({ name: 'n' + n, list: known.slice(-n) }));
function play(cfg, matches = 3) {
  return new Promise((resolve) => {
    const seenList = cfg.list, seenSet = new Set(seenList), seenStr = seenList.join(',');
    const ws = new WebSocket('wss://smartestcountry.com/ws?lang=zh&c=3');
    let textQ = 0, hitKnown = 0, hitSeen = 0, ended = 0, err = null;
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
        if (m.kind === 'text') { textQ++; if (K.has(m.id)) hitKnown++; if (seenSet.has(m.id)) hitSeen++; }
        setTimeout(() => send({ type: 'a', i: m.i, c: 0, ms: 70 }), 70);
      } else if (m.type === 'end') {
        ended++;
        if (ended >= matches) { clearTimeout(timer); try { ws.close(); } catch {} resolve({ cfg: cfg.name, textQ, hitKnown, hitSeen, ended, err, bytes: seenStr.length }); }
        else setTimeout(() => send({ type: 'play', seen: seenStr, adv: 1 }), 150);
      }
    };
  });
}
const res = await Promise.all(CFG.map((c) => play(c, 3)));
for (const r of res) console.log(JSON.stringify(r));
process.exit(0);

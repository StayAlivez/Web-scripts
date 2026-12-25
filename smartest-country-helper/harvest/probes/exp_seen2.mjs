// Does the server honour the whole `seen` list in `play`? Test different lengths on sports questions.
import fs from 'node:fs';
const rows = fs.readFileSync('data/raw/raw_zh_sports.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const known = [...new Set(rows.filter((r) => r.kind === 'text' && r.id).map((r) => r.id))];
console.log('known sports ids', known.length);
const CFG = [{name:'seen0',n:0},{name:'seen1000',n:1000},{name:'seen2000',n:2000},{name:'seen2200',n:2200},{name:'seen2500',n:2500},{name:'seenAll',n:known.length}];
function play(cfg, matches = 2) {
  return new Promise((resolve) => {
    const seenList = cfg.n ? known.slice(-cfg.n) : [];
    const seenSet = new Set(seenList);
    const ws = new WebSocket('wss://smartestcountry.com/ws?lang=zh&mode=sports&c=3');
    let got = 0, hits = 0, textQ = 0, ended = 0, err = null;
    const send = (o) => { try { ws.send(JSON.stringify(o)); } catch {} };
    const timer = setTimeout(() => { try { ws.close(); } catch {} resolve({ cfg: cfg.name, got, hits, textQ, ended, err: err || 'timeout', seenLen: seenList.join(',').length }); }, 150000);
    ws.onerror = (e) => { err = e.message || 'ws err'; };
    ws.onclose = (e) => { if (ended < matches) { clearTimeout(timer); resolve({ cfg: cfg.name, got, hits, textQ, ended, err: err || 'close ' + e.code, seenLen: seenList.join(',').length }); } };
    ws.onmessage = (e) => {
      if (e.data === '!') return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'hi') send({ type: 'play', seen: seenList.join(',') });
      else if (m.type === 'rdy') send({ type: 'go' });
      else if (m.type === 'sup') send({ type: 'here' });
      else if (m.type === 'q') {
        got++; if (m.kind === 'text') { textQ++; if (seenSet.has(m.id)) hits++; }
        setTimeout(() => send({ type: 'a', i: m.i, c: 0, ms: 70 }), 70);
      } else if (m.type === 'end') {
        ended++;
        if (ended >= matches) { clearTimeout(timer); try { ws.close(); } catch {} resolve({ cfg: cfg.name, got, hits, textQ, ended, err, seenLen: seenList.join(',').length }); }
        else setTimeout(() => send({ type: 'play', seen: seenList.join(',') }), 150);
      }
    };
  });
}
const res = await Promise.all(CFG.map((c) => play(c, 4)));
for (const r of res) console.log(JSON.stringify(r), 'hitRate=' + (r.textQ ? (r.hits / r.textQ * 100).toFixed(0) + '%' : '-'));
process.exit(0);

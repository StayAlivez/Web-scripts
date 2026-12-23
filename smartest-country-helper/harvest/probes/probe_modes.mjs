// Probe each mode concurrently with the new protocol; print the first match's question shapes.
const MODES = process.argv.slice(2).filter((x) => !x.startsWith('--'));
const list = MODES.length ? MODES : ['', 'math', 'shapes', 'capitals', 'sports', 'history'];
function runMode(mode) {
  return new Promise((resolve) => {
    const url = `wss://smartestcountry.com/ws?lang=zh${mode ? '&mode=' + mode : ''}&c=3`;
    const ws = new WebSocket(url);
    const qs = []; let start = null, end = null, err = null; const t0 = Date.now();
    const send = (o) => { try { ws.send(JSON.stringify(o)); } catch {} };
    const timer = setTimeout(() => { try { ws.close(); } catch {} resolve({ mode, err: 'timeout', qs, start, end }); }, 70000);
    ws.onerror = (e) => { err = e.message || 'ws error'; };
    ws.onclose = (e) => { clearTimeout(timer); resolve({ mode, err: err || ('close ' + e.code), qs, start, end, dur: Date.now() - t0 }); };
    ws.onmessage = (e) => {
      if (e.data === '!') return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'hi') send({ type: 'play', seen: '' });
      else if (m.type === 'rdy') send({ type: 'go' });
      else if (m.type === 'sup') send({ type: 'here' });
      else if (m.type === 'start') start = { opp: m.opp, n: m.n, in: m.in };
      else if (m.type === 'q') { qs.push(m); setTimeout(() => send({ type: 'a', i: m.i, c: 0, ms: 80 }), 80); }
      else if (m.type === 'r') { const q = qs.find((x) => x.i === m.i); if (q) q.correct = m.correct; }
      else if (m.type === 'end') { end = { result: m.result, n: m.n }; clearTimeout(timer); try { ws.close(); } catch {} resolve({ mode, qs, start, end, dur: Date.now() - t0 }); }
    };
    const iv = setInterval(() => { if (ws.readyState === 1) send('?'); }, 4000);
    ws.addEventListener('close', () => clearInterval(iv));
  });
}
const res = await Promise.all(list.map(runMode));
for (const r of res) {
  console.log('\n=== mode=' + (r.mode || 'general') + ' err=' + (r.err || '-') + ' dur=' + (r.dur || 0) + 'ms opp=' + (r.start && r.start.opp && (r.start.opp.kind + ':' + r.start.opp.cc)) + ' n=' + (r.start && r.start.n));
  for (const q of r.qs) console.log('  ', JSON.stringify({ i: q.i, kind: q.kind, id: q.id, qk: q.qk, cat: q.cat, shape: q.shape, flag: q.flag, cc: q.cc, sub: q.sub, of: q.of, pic: q.pic, text: q.text, prompt: q.prompt, args: q.args, choices: q.choices, correct: q.correct }).slice(0, 700));
}
process.exit(0);

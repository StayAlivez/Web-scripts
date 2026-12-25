/*
 * SCEngine — answer engine for Smartest Country questions.
 * Works in browser (window.SCEngine) and Node (globalThis.SCEngine).
 *
 * Question shapes (from the game's websocket):
 *   text      : { id, text, choices:[{t}] }         -> trivia, needs look-up
 *   flag      : { id:'flag:xx', flag:'xx', choices:[{cc}] } -> pick the country name of a flag
 *   flagpick  : { id:'flag:xx', cc:'xx', choices:[{flag}] } -> pick the flag of a country
 *   math      : { id:null, qk, args, prompt, choices:[{t}] } -> qk: 'pct' | 'x' | 'next' | ''/null
 */
(function (root) {
  'use strict';

  const norm = (s) => String(s == null ? '' : s).replace(/[\s\u00a0\u2009\u202f]+/g, ' ').trim();
  const keyOf = (s) => norm(s).toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  const near = (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

  function fmt(n) {
    if (!isFinite(n)) return String(n);
    const r = Math.round(n * 1e6) / 1e6;
    return String(r);
  }

  // Parse a choice like "1,234", "5%", "−3", "12.5 %" into { v, pct }.
  function toNum(text) {
    if (typeof text === 'number') return isFinite(text) ? { v: text, pct: false } : null;
    let t = norm(text).replace(/[\u2212\u2012\u2013\u2014]/g, '-').replace(/[‘’]/g, "'").replace(/[,\u00a0\s]/g, '');
    let pct = false;
    if (/[%％]$/.test(t)) { pct = true; t = t.slice(0, -1); }
    t = t.replace(/。/g, '.').replace(/٫/g, '.');
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(t)) return null;
    const v = Number(t);
    return isFinite(v) ? { v, pct } : null;
  }

  // ---------- expression evaluator (supports x, + - * / ^, parentheses, implicit multiplication) ----------
  const SUP = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-' };
  function prepExpr(src) {
    return String(src == null ? '' : src)
      .replace(/[×✕✖·⋅∗]/g, '*')
      .replace(/[÷∕]/g, '/')
      .replace(/[\u2212\u2012\u2013\u2014]/g, '-')
      .replace(/[（]/g, '(').replace(/[）]/g, ')')
      .replace(/[［\[]/g, '(').replace(/[］\]]/g, ')')
      .replace(/[’']/g, '')
      .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, (m) => '^(' + Array.from(m).map((c) => SUP[c]).join('') + ')');
  }

  function tokenize(src) {
    const s = prepExpr(src);
    const out = [];
    let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (/[\s,;\u00a0]/.test(ch)) { i++; continue; }
      if (/[0-9.]/.test(ch)) {
        let j = i;
        while (j < s.length && /[0-9.]/.test(s[j])) j++;
        const piece = s.slice(i, j);
        // "1.2.3" is not a number -> bail out
        if ((piece.match(/\./g) || []).length > 1) return null;
        out.push({ t: 'num', v: parseFloat(piece) });
        i = j; continue;
      }
      if (ch === 'x' || ch === 'X' || ch === 'χ') { out.push({ t: 'x' }); i++; continue; }
      if (ch === '=') { out.push({ t: '=' }); i++; continue; }
      if (ch === '?') { out.push({ t: '?' }); i++; continue; }
      if (ch === '√') { out.push({ t: 'sqrt' }); i++; continue; }
      if ('+-*/^()!'.indexOf(ch) >= 0) { out.push({ t: ch }); i++; continue; }
      return null; // unsupported character
    }
    return out;
  }

  // Parse and evaluate tokens. Returns NaN on failure. Stops at '='/'?' if stopAtEq.
  function evalTokens(tokens, xv, stopAtEq) {
    if (!tokens || !tokens.length) return NaN;
    let p = 0;
    const peek = () => tokens[p];
    const take = () => tokens[p++];
    function expr() {
      let v = term();
      while (peek() && (peek().t === '+' || peek().t === '-')) {
        const op = take().t; const r = term();
        v = op === '+' ? v + r : v - r;
      }
      return v;
    }
    function term() {
      let v = unary();
      while (peek()) {
        const t = peek().t;
        if (t === '*' || t === '/') {
          take(); const r = unary();
          v = t === '*' ? v * r : v / r;
        } else if (t === 'num' || t === 'x' || t === '(' || t === 'sqrt') {
          // implicit multiplication: 2x, 3(x+1), (x+1)(x-1), 2√9
          const r = unary(); v = v * r;
        } else break;
      }
      return v;
    }
    function unary() {
      if (peek() && (peek().t === '-' || peek().t === '+')) {
        const op = take().t; const v = unary();
        return op === '-' ? -v : v;
      }
      if (peek() && peek().t === 'sqrt') { take(); return Math.sqrt(unary()); }
      return power();
    }
    function power() {
      const base = primary();
      if (peek() && peek().t === '^') { take(); const ex = unary(); return Math.pow(base, ex); }
      return base;
    }
    function factorial(k) {
      if (k < 0 || Math.floor(k) !== k || k > 170) return NaN;
      let r = 1; for (let j = 2; j <= k; j++) r *= j; return r;
    }
    function primary() {
      let tk = take();
      if (!tk) throw new Error('eof');
      let v;
      if (tk.t === 'num') v = tk.v;
      else if (tk.t === 'x') v = xv;
      else if (tk.t === '(') {
        v = expr();
        if (!peek() || peek().t !== ')') throw new Error(')');
        take();
      } else throw new Error('tok');
      while (peek() && peek().t === '!') { take(); v = factorial(v); }
      return v;
    }
    let v;
    try { v = expr(); } catch (e) { return NaN; }
    if (p < tokens.length) {
      const t = tokens[p].t;
      if (!(stopAtEq && (t === '=' || t === '?'))) return NaN; // trailing junk
    }
    return v;
  }

  // Pick the choice matching a real number R. Handles % choices (x% == x/100).
  function matchValue(choices, R) {
    if (!isFinite(R)) return -1;
    let best = -1, bestD = Infinity;
    for (let i = 0; i < choices.length; i++) {
      const c = toNum(choices[i] && choices[i].t);
      if (!c) continue;
      const cv = c.pct ? c.v / 100 : c.v;
      const d = Math.abs(cv - R);
      if (near(cv, R)) return i;
      if (d < bestD) { bestD = d; best = i; }
    }
    // tolerate answers rounded to 1-2 decimals (e.g. 33.33%)
    if (best >= 0 && bestD <= 0.0100001 && Math.abs(R) <= 1e6) return best;
    return -1;
  }

  // ---------- sequences ----------
  function nextPrime(n) {
    let k = Math.max(2, Math.floor(n) + 1);
    const isP = (m) => { if (m < 2) return false; for (let d = 2; d * d <= m; d++) if (m % d === 0) return false; return true; };
    while (!isP(k)) k++;
    return k;
  }
  function isPrime(n) { if (n < 2 || Math.floor(n) !== n) return false; for (let d = 2; d * d <= n; d++) if (n % d === 0) return false; return true; }

  function sequenceCandidates(nums) {
    const n = nums.length, cands = [];
    if (n < 2) return cands;
    const add = (v, why, pri) => { if (isFinite(v)) cands.push({ v, why, pri }); };

    // polynomial via finite differences (degree 1..4)
    let diffs = nums.slice();
    const lasts = [];
    for (let deg = 1; deg <= 4; deg++) {
      lasts[deg - 1] = diffs[diffs.length - 1];
      const d = [];
      for (let i = 1; i < diffs.length; i++) d.push(diffs[i] - diffs[i - 1]);
      if (d.length >= 1 && d.every((v) => near(v, d[0]))) {
        let v = d[0];
        for (let k = deg - 1; k >= 0; k--) v = lasts[k] + v;
        if (deg === 1) add(v, d[0] >= 0 ? `等差数列，每次 +${fmt(d[0])}` : `等差数列，每次 ${fmt(d[0])}`, 1);
        else add(v, `${deg} 阶差分恒定`, 1 + deg * 0.1);
        break;
      }
      diffs = d;
    }
    // geometric
    if (nums[0] !== 0) {
      const r = nums[1] / nums[0];
      if (r !== 0 && nums.every((v, i) => i === 0 || near(v, nums[i - 1] * r))) add(nums[n - 1] * r, `等比数列，每次 ×${fmt(r)}`, 1.5);
    }
    // a[n+1] = m*a[n] + b
    if (n >= 3 && Math.abs(nums[1] - nums[0]) > 1e-12) {
      const m = (nums[2] - nums[1]) / (nums[1] - nums[0]);
      const b = nums[1] - m * nums[0];
      if (nums.every((v, i) => i === 0 || near(v, m * nums[i - 1] + b))) {
        add(m * nums[n - 1] + b, `每项 ×${fmt(m)} ${b >= 0 ? '+' : '−'} ${fmt(Math.abs(b))}`, 2);
      }
    }
    // factorial-like: ratios grow by 1 each step (or stay at an integer k)
    if (nums.every((v) => v !== 0)) {
      const rs = []; for (let i = 1; i < n; i++) rs.push(nums[i] / nums[i - 1]);
      if (rs.length >= 2 && rs.every((r, i) => i === 0 || near(r, rs[i - 1] + 1))) add(nums[n - 1] * (rs[rs.length - 1] + 1), '比值逐次 +1（阶乘型）', 2.2);
    }
    // fibonacci-like (with 5+ matching terms this is far more likely than a 4th-degree polynomial)
    if (n >= 3 && nums.every((v, i) => i < 2 || near(v, nums[i - 1] + nums[i - 2]))) {
      add(nums[n - 1] + nums[n - 2], '前两项之和（斐波那契型）', n >= 5 ? 1.15 : 2.5);
    }
    // tribonacci-like
    if (n >= 6 && nums.every((v, i) => i < 3 || near(v, nums[i - 1] + nums[i - 2] + nums[i - 3]))) {
      add(nums[n - 1] + nums[n - 2] + nums[n - 3], '前三项之和', 1.18);
    }
    // interleaved arithmetic sequences
    if (n >= 4) {
      const even = nums.filter((_, i) => i % 2 === 0), odd = nums.filter((_, i) => i % 2 === 1);
      const arith = (a) => {
        if (a.length < 2) return null;
        const d = a[1] - a[0];
        return a.every((v, i) => i === 0 || near(v, a[i - 1] + d)) ? d : null;
      };
      const de = arith(even), dod = arith(odd);
      if (de != null && dod != null) {
        const next = n % 2 === 0 ? even[even.length - 1] + de : odd[odd.length - 1] + dod;
        add(next, '奇数位、偶数位各自成等差数列', 3);
      }
    }
    // consecutive primes
    if (n >= 3 && nums.every((v) => isPrime(v) && Math.floor(v) === v)) {
      let ok = true;
      for (let i = 1; i < n; i++) { if (nextPrime(nums[i - 1]) !== nums[i]) { ok = false; break; } }
      if (ok) add(nextPrime(nums[n - 1]), '连续质数', 4);
    }
    cands.sort((a, b) => a.pri - b.pri);
    return cands;
  }

  function parseSeqNums(prompt) {
    const m = String(prompt == null ? '' : prompt).match(/[+-]?\d+(?:[.,]\d+)?/g);
    if (!m || m.length < 3) return null;
    return m.map((x) => Number(x.replace(',', '.')));
  }

  // ---------- individual solvers ----------
  function solveFlag(q) {
    if (q.kind === 'flag' && q.flag) {
      const code = String(q.flag).toUpperCase();
      const i = q.choices.findIndex((c) => String(c.cc || '').toUpperCase() === code);
      if (i >= 0) return { index: i, confidence: 'exact', type: 'flag', explain: '题干图片即 /flags/' + code.toLowerCase() + '.svg', flag: code };
    }
    if (q.kind === 'flagpick' && q.cc) {
      const code = String(q.cc).toUpperCase();
      const i = q.choices.findIndex((c) => String(c.flag || '').toUpperCase() === code);
      if (i >= 0) return { index: i, confidence: 'exact', type: 'flag', explain: '题干国家代码 ' + code + '，对应 /flags/' + code.toLowerCase() + '.svg', flag: code };
    }
    return null;
  }

  function solveShape(q) {
    const code = String(q.shape || '').toUpperCase();
    if (!code) return null;
    let i = q.choices.findIndex((c) => String(c.cc || '').toUpperCase() === code);
    if (i < 0) i = q.choices.findIndex((c) => String(c.flag || '').toUpperCase() === code);
    if (i >= 0) return { index: i, confidence: 'exact', type: 'shape', explain: '题干轮廓即 /shapes/' + code.toLowerCase() + '.svg' };
    return null;
  }

  // ---------- advanced math (Dec-25 hard math pool) ----------
  // New templates seen in the advanced math quiz:
  //   "280 mod 13 = ?"                     -> remainder
  //   "∛2744 = ?"                          -> cube root
  //   "log₂(32) + log₂(128) = ?"           -> log expression (sum / product)
  //   "f(x) = 2x² + 6x + 9,  f(7) = ?"     -> polynomial evaluation
  //   "3x² − 18 = 225  (x > 0)"            -> quadratic (qk 'x')
  //   "x + y = 23, 3x + y = 43 ⇒ x = ?"    -> 2x2 linear system (qk 'x')
  //   "3 + 5 + 7 + … + 21 = ?"             -> arithmetic series sum
  const SUBS = (s) => String(s).replace(/[₀-₉]/g, (c) => String.fromCharCode(48 + c.charCodeAt(0) - 0x2080));

  function parseLinSide(src) {
    const s = String(src || '').replace(/\s+/g, '');
    if (!s) return null;
    let i = 0, a = 0, b = 0, k = 0;
    while (i < s.length) {
      let sign = 1;
      if (s[i] === '+') i++;
      else if (s[i] === '-' || s[i] === '−' || s[i] === '–') { sign = -1; i++; }
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      const numStr = s.slice(i, j);
      if (j < s.length && (s[j] === 'x' || s[j] === 'X' || s[j] === 'y' || s[j] === 'Y')) {
        const v = numStr ? parseFloat(numStr) : 1;
        if (s[j] === 'x' || s[j] === 'X') a += sign * v; else b += sign * v;
        i = j + 1;
      } else if (numStr) {
        k += sign * parseFloat(numStr);
        i = j;
      } else return null;
    }
    return { a, b, k };
  }

  function solveLinearSystem(prompt, askChar) {
    const eqs = [];
    const body = String(prompt).replace(/(?:⇒|=>)[\s\S]*$/, '');
    for (const part of body.split(/[,;]/)) {
      const q = part.split('=');
      if (q.length !== 2) continue;
      const L = parseLinSide(q[0]), R = parseLinSide(q[1]);
      if (!L || !R) return null;
      eqs.push({ a: L.a - R.a, b: L.b - R.b, c: R.k - L.k });
    }
    if (eqs.length < 2) return null;
    const E1 = eqs[0], E2 = eqs[1];
    const det = E1.a * E2.b - E2.a * E1.b;
    if (Math.abs(det) < 1e-12) return null;
    const x = (E1.c * E2.b - E2.c * E1.b) / det;
    const y = (E1.a * E2.c - E2.a * E1.c) / det;
    return (askChar === 'y') ? y : x;
  }

  function solveMathAdvanced(q, choices, qk, prompt) {
    // modular arithmetic: "280 mod 13 = ?"
    let m = /^\s*(-?\d+(?:[.,]\d+)?)\s+mod\s+(-?\d+(?:[.,]\d+)?)\s*=\s*\?/i.exec(prompt);
    if (m) {
      const a = Number(m[1].replace(',', '.')), b = Number(m[2].replace(',', '.'));
      if (b !== 0) {
        const bb = Math.abs(b);
        const r = a - bb * Math.floor(a / bb);
        const i = matchValue(choices, r);
        if (i >= 0) return { index: i, confidence: 'exact', type: 'math', explain: `${a} mod ${b} = ${fmt(r)}` };
      }
      return null;
    }
    // polynomial evaluation: "f(x) = 2x² + 6x + 9,  f(7) = ?"
    m = /^\s*f\(x\)\s*=\s*(.+?),\s*f\(\s*(-?[\d.,]+)\s*\)\s*=\s*\?/i.exec(prompt);
    if (m) {
      const toks = tokenize(m[1]);
      if (toks) {
        const xv = Number(m[2].replace(',', '.'));
        const v = evalTokens(toks, xv, false);
        if (isFinite(v)) {
          const i = matchValue(choices, v);
          if (i >= 0) return { index: i, confidence: 'exact', type: 'math', explain: `f(${xv}) = ${fmt(v)}` };
        }
      }
      return null;
    }
    // arithmetic series with ellipsis: "3 + 5 + 7 + … + 21 = ?"
    if (/…|\.\.\./.test(prompt)) {
      const em = /^\s*([0-9.,+\-\s]+?)\s*\+\s*(?:…|\.\.\.)\s*\+\s*(-?[0-9.,]+)\s*=\s*\?/.exec(prompt);
      if (em) {
        const parts = em[1].split('+').map((s) => Number(s.trim().replace(',', '.'))).filter((v) => isFinite(v));
        const last = Number(em[2].replace(',', '.'));
        if (parts.length >= 2) {
          const d0 = parts[1] - parts[0];
          const steps = (last - parts[0]) / d0;
          const apOk = d0 !== 0 && steps > 0 && Math.abs(steps - Math.round(steps)) < 1e-9 && parts.every((v, i) => near(v, parts[0] + d0 * i));
          if (apOk) {
            const n = Math.round(steps) + 1;
            const sum = n * (parts[0] + last) / 2;
            const i = matchValue(choices, sum);
            if (i >= 0) return { index: i, confidence: 'exact', type: 'math', explain: `等差数列 ${n} 项，和 = ${fmt(sum)}` };
          }
        }
      }
      return null;
    }
    // logs: "log₂(32) + log₂(128) = ?" / "log₃(9) × log₂(256) = ?"
    if (/log\s*[_\{]?[0-9₀-₉]/i.test(prompt)) {
      let s2 = prompt.replace(/=\s*\?.*$/, '');
      let changed = false;
      const rep = (mm, b, n) => {
        const B = parseFloat(SUBS(b)), N = parseFloat(String(n).replace(',', '.'));
        if (B > 0 && B !== 1 && N > 0) { changed = true; return String(Math.log(N) / Math.log(B)); }
        return mm;
      };
      s2 = s2.replace(/log\s*[_\{]?\s*([0-9₀-₉]+)\s*\}?\s*\(\s*([0-9.,]+)\s*\)/gi, rep);
      s2 = s2.replace(/log\s*[_\{]?\s*([0-9₀-₉]+)\s*\}?\s+([0-9.,]+)/gi, rep);
      if (changed) {
        const toks = tokenize(s2);
        if (toks) {
          const R = evalTokens(toks, 0, false);
          if (isFinite(R)) {
            const i = matchValue(choices, R);
            if (i >= 0) return { index: i, confidence: 'exact', type: 'math', explain: `${norm(s2)} = ${fmt(R)}` };
          }
        }
      }
      return null;
    }
    // cube root: "∛2744 = ?"
    if (prompt.indexOf('∛') >= 0) {
      let s2 = prompt.replace(/=\s*\?.*$/, '');
      let changed = false;
      s2 = s2.replace(/∛\s*\(?\s*(-?[0-9.,]+)\s*\)?/g, (mm, n) => {
        const v = Math.cbrt(Number(String(n).replace(',', '.')));
        changed = true;
        return String(Math.round(v * 1e9) / 1e9);
      });
      if (changed) {
        const toks = tokenize(s2);
        if (toks) {
          const R = evalTokens(toks, 0, false);
          if (isFinite(R)) {
            const i = matchValue(choices, R);
            if (i >= 0) return { index: i, confidence: 'exact', type: 'math', explain: `${norm(prompt).replace(/\s*=\s*\?\s*$/, '')} = ${fmt(R)}` };
          }
        }
      }
      return null;
    }
    // qk 'x' extras: 2x2 linear system and quadratic (x²) equations
    if (qk === 'x') {
      if ((/⇒|=>/.test(prompt)) && /y/.test(prompt)) {
        const ask = /(?:⇒|=>)\s*([xy])\s*=\s*\?/i.exec(prompt);
        const v = solveLinearSystem(prompt, ask ? ask[1] : 'x');
        if (v != null && isFinite(v)) {
          const i = matchValue(choices, v);
          if (i >= 0) return { index: i, confidence: 'exact', type: 'math', explain: `解方程组得 ${ask ? ask[1] : 'x'} = ${fmt(v)}` };
        }
        return null;
      }
      if (/²|\^2/.test(prompt)) {
        const cond = /x\s*([<>])\s*0/.exec(prompt);
        const wantPos = cond ? cond[1] === '>' : null;
        const clean = prompt.replace(/\(\s*x\s*[<>]=?\s*0\s*\)/g, '').replace(/x\s*[<>]=?\s*0/g, '');
        const toks = tokenize(clean);
        if (toks) {
          const eqi = toks.findIndex((t) => t.t === '=');
          if (eqi > 0) {
            const L = toks.slice(0, eqi), R = toks.slice(eqi + 1).filter((t) => t.t !== '?');
            const f = (xv) => evalTokens(L, xv, true) - evalTokens(R, xv, true);
            const f0 = f(0), f1 = f(1), f2 = f(2);
            if (isFinite(f0) && isFinite(f1) && isFinite(f2)) {
              const A = (f2 - 2 * f1 + f0) / 2, B = f1 - f0 - A, C = f0;
              const roots = [];
              if (Math.abs(A) < 1e-9) {
                if (Math.abs(B) > 1e-12) roots.push(-C / B);
              } else {
                const D = B * B - 4 * A * C;
                if (D >= -1e-9) {
                  const sq = Math.sqrt(Math.max(0, D));
                  roots.push((-B + sq) / (2 * A));
                  if (sq > 1e-9) roots.push((-B - sq) / (2 * A));
                }
              }
              for (const rt of roots) {
                if (wantPos === true && rt < -1e-9) continue;
                if (wantPos === false && rt > 1e-9) continue;
                let i = matchValue(choices, rt);
                if (i < 0) i = matchValue(choices, Math.round(rt));
                if (i >= 0) return { index: i, confidence: 'exact', type: 'math', explain: `解得 x = ${fmt(rt)}` };
              }
            }
          }
        }
        return null;
      }
      return null;
    }
    return null;
  }

  function solveMath(q) {
    const choices = q.choices || [];
    const qk = q.qk || '';
    const prompt = String(q.prompt == null ? '' : q.prompt);
    const adv = solveMathAdvanced(q, choices, qk, prompt);
    if (adv) return adv;
    // percent-of question: args [pct, base]
    if (qk === 'pct' && Array.isArray(q.args)) {
      const R = (Number(q.args[0]) / 100) * Number(q.args[1]);
      const i = matchValue(choices, R);
      if (i >= 0) return { index: i, confidence: 'exact', type: 'math', explain: `${q.args[0]}% × ${q.args[1]} = ${fmt(R)}` };
      return null;
    }
    // "What comes next?" sequences
    if (qk === 'next') {
      const nums = parseSeqNums(prompt);
      if (nums) {
        const cands = sequenceCandidates(nums);
        for (const c of cands) {
          const i = matchValue(choices, c.v);
          if (i >= 0) return { index: i, confidence: 'exact', type: 'math', explain: `${c.why} → 下一项 ${fmt(c.v)}` };
        }
      }
      return null;
    }
    // solve for x : e.g. "3x + 12 = 21"
    if (qk === 'x') {
      const toks = tokenize(prompt);
      if (toks) {
        const eq = toks.findIndex((t) => t.t === '=');
        if (eq > 0) {
          const L = toks.slice(0, eq), R = toks.slice(eq + 1).filter((t) => t.t !== '?');
          const evalAt = (xv) => { const l = evalTokens(L, xv, true), r = evalTokens(R, xv, true); return l - r; };
          const f0 = evalAt(0), f1 = evalAt(1);
          if (isFinite(f0) && isFinite(f1) && Math.abs(f1 - f0) > 1e-12) {
            const root = -f0 / (f1 - f0);
            if (isFinite(root)) {
              let i = matchValue(choices, root);
              if (i < 0) i = matchValue(choices, Math.round(root));
              if (i >= 0) return { index: i, confidence: 'exact', type: 'math', explain: `解得 x = ${fmt(root)}` };
            }
          }
        }
      }
      return null;
    }
    // plain arithmetic: "4 + 9 × 6 = ?"  /  "1/20 = ?"
    {
      let expr = prompt;
      // If prompt has words around an equation (localised), keep the part before '=' and strip words.
      const toks = tokenize(expr);
      if (!toks) return null;
      const eq = toks.findIndex((t) => t.t === '=');
      const body = eq >= 0 ? toks.slice(0, eq) : toks.filter((t) => t.t !== '?');
      const R = evalTokens(body, 0, false);
      if (isFinite(R)) {
        const i = matchValue(choices, R);
        if (i >= 0) {
          // choose a readable explanation
          let ex = `${norm(expr).replace(/\s*=\s*\??\s*$/, '')} = ${fmt(R)}`;
          if (choices[i].t && /[%％]/.test(choices[i].t)) ex = `${norm(expr).replace(/\s*=\s*\??\s*$/, '')} = ${fmt(R)} = ${fmt(R * 100)}%`;
          return { index: i, confidence: 'exact', type: 'math', explain: ex };
        }
      }
    }
    return null;
  }

  function solveText(q, lang, bankGet) {
    if (!q.id || typeof bankGet !== 'function') return null;
    const ans = bankGet(lang, q.id);
    if (!ans) return null;
    const want = keyOf(ans);
    const choices = q.choices || [];
    let i = choices.findIndex((c) => keyOf(c && c.t) === want);
    if (i < 0) i = choices.findIndex((c) => { const k = keyOf(c && c.t); return k && (k.includes(want) || want.includes(k)); });
    if (i < 0) {
      // Hashed picture questions (flag:<hex>, shape:<hex>, flagpick with picture choices): the bank keeps
      // the code / picture address of the right choice instead of a text.
      const raw = String(ans).trim().toLowerCase();
      i = choices.findIndex((c) => c && (String(c.cc || '').toLowerCase() === raw || String(c.flag || '').toLowerCase() === raw || String(c.pic || '').toLowerCase() === raw));
    }
    if (i >= 0) return { index: i, confidence: 'bank', type: 'text', explain: `题库命中（${q.id}）` };
    return null;
  }

  /**
   * Solve a question.
   * @param q    raw question message
   * @param lang language code used by the socket
   * @param bankGet (lang, id) => answer text | undefined
   */
  function solve(q, lang, bankGet) {
    if (!q || !Array.isArray(q.choices) || !q.choices.length) return { index: null, confidence: null, type: 'unknown', explain: '' };
    let r = null;
    if (q.kind === 'flag' || q.kind === 'flagpick') r = solveFlag(q);
    else if (q.kind === 'shape') r = solveShape(q);
    else if (q.kind === 'math') r = solveMath(q);
    else r = solveText(q, lang, bankGet);
    if ((!r || r.index == null) && (q.kind === 'flag' || q.kind === 'flagpick' || q.kind === 'shape')) {
      // Region flags / region shapes (advanced flags & shapes; ids rflag:<hex>, rshape:<hex>): the question
      // carries no country code (flag/shape is null), the picture is a state/province flag or outline and the
      // choices are place names. Their answer lives in the bank under the question id.
      const b = solveText(q, lang, bankGet);
      if (b && b.index != null) r = Object.assign({}, b, { type: q.kind });
    }
    if (r && r.index != null && r.index >= 0 && r.index < q.choices.length) return Object.assign({ type: q.kind || 'text' }, r);
    return { index: null, confidence: null, type: q.kind || 'text', explain: '' };
  }

  root.SCEngine = { solve, solveFlag, solveShape, solveMath, solveText, sequenceCandidates, evalTokens, tokenize, toNum, matchValue, norm, keyOf, fmt, near };
})(typeof globalThis !== 'undefined' ? globalThis : this);

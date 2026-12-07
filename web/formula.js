'use strict';
// Spreadsheet formulas: cells whose text starts with "=" are worked out when shown.
// Addresses work like Excel: column A is the first column, row 1 is the header row and row 2 the first data row,
// so formulas mean the same in Excel, Google Sheets and here. Internally r = 0 is the header row, r = n is rows[n - 1].
// Supports + - * / ^ & % = <> < > <= >=, ranges (A1:B9, A:A, Sheet2!A1, 'My sheet'!A1:C3) and ~90 functions.
const Formula = (() => {
  class FErr { constructor(code) { this.code = code; } toString() { return this.code; } }
  const ERR = {}; for (const c of ['#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#N/A', '#NUM!', '#CYCLE!']) ERR[c] = new FErr(c);
  const isErr = v => v instanceof FErr;
  class Range { constructor(si, r0, c0, r1, c1) { Object.assign(this, { si, r0, c0, r1, c1 }); } }

  const colIndex = s => { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const colName = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

  // ---------------------------------------------------------------- tokens
  const SHEET = String.raw`(?:'((?:[^']|'')+)'|([A-Za-z_][\w.]*))!`;
  const CELL = String.raw`(\$?)([A-Za-z]{1,3})(\$?)(\d+)`;
  const RE = {
    ws: /^\s+/,
    num: /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/,
    str: /^"((?:[^"]|"")*)"/,
    ref: new RegExp(`^(?:${SHEET})?${CELL}(?::${CELL})?(?![\\w(])`),
    col: new RegExp(`^(?:${SHEET})?(\\$?)([A-Za-z]{1,3}):(\\$?)([A-Za-z]{1,3})(?![\\w(])`),
    err: /^#(DIV\/0!|VALUE!|REF!|NAME\?|N\/A|NUM!)/i,
    name: /^[A-Za-z_][\w.]*/,
    op: /^(<>|<=|>=|[-+*/^&=<>%(),;:])/,
  };
  function tokenize(src) {
    const out = [];
    let s = src;
    while (s.length) {
      let m;
      if ((m = RE.ws.exec(s))) { s = s.slice(m[0].length); continue; }
      if ((m = RE.str.exec(s))) out.push({ t: 'str', v: m[1].replace(/""/g, '"') });
      else if ((m = RE.col.exec(s))) out.push({ t: 'range', sheet: m[1]?.replace(/''/g, "'") ?? m[2] ?? null, c0: colIndex(m[4]), c1: colIndex(m[6]), r0: 0, r1: Infinity, abs: [true, !!m[3], true, !!m[5]] });
      else if ((m = RE.ref.exec(s))) {
        const sheet = m[1]?.replace(/''/g, "'") ?? m[2] ?? null;
        const a = { c: colIndex(m[4]), r: +m[6] - 1, ac: !!m[3], ar: !!m[5] };
        if (m[8]) {
          const b = { c: colIndex(m[8]), r: +m[10] - 1, ac: !!m[7], ar: !!m[9] };
          out.push({ t: 'range', sheet, r0: Math.min(a.r, b.r), c0: Math.min(a.c, b.c), r1: Math.max(a.r, b.r), c1: Math.max(a.c, b.c) });
        } else out.push({ t: 'cell', sheet, r: a.r, c: a.c });
      }
      else if ((m = RE.num.exec(s))) out.push({ t: 'num', v: parseFloat(m[0]) });
      else if ((m = RE.err.exec(s))) out.push({ t: 'err', v: ERR['#' + m[1].toUpperCase()] });
      else if ((m = RE.name.exec(s))) out.push({ t: 'name', v: m[0].toUpperCase() });
      else if ((m = RE.op.exec(s))) out.push({ t: 'op', v: m[0] === ';' ? ',' : m[0] });
      else throw new Error('bad token');
      s = s.slice(m[0].length);
    }
    return out;
  }

  // ---------------------------------------------------------------- parser (precedence climbing)
  const BIN = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 };
  function parse(src) {
    const tk = tokenize(src);
    let i = 0;
    const peek = () => tk[i], next = () => tk[i++];
    const isOp = (v, t = peek()) => t && t.t === 'op' && t.v === v;
    function expr(minPrec = 1) {
      let left = unary();
      for (;;) {
        const t = peek();
        if (!t || t.t !== 'op' || !BIN[t.v] || BIN[t.v] < minPrec) return left;
        next();
        const p = BIN[t.v];
        left = { k: 'bin', op: t.v, a: left, b: expr(t.v === '^' ? p : p + 1) };
      }
    }
    function unary() {
      if (isOp('-')) { next(); return { k: 'neg', a: unary() }; }
      if (isOp('+')) { next(); return unary(); }
      return postfix(primary());
    }
    function postfix(n) { while (isOp('%')) { next(); n = { k: 'pct', a: n }; } return n; }
    function primary() {
      const t = next();
      if (!t) throw new Error('unexpected end');
      if (t.t === 'num') return { k: 'num', v: t.v };
      if (t.t === 'str') return { k: 'str', v: t.v };
      if (t.t === 'err') return { k: 'err', v: t.v };
      if (t.t === 'cell') return { k: 'cell', sheet: t.sheet, r: t.r, c: t.c };
      if (t.t === 'range') return { k: 'range', sheet: t.sheet, r0: t.r0, c0: t.c0, r1: t.r1, c1: t.c1 };
      if (t.t === 'op' && t.v === '(') { const e = expr(); if (!isOp(')')) throw new Error('missing )'); next(); return e; }
      if (t.t === 'name') {
        if (isOp('(')) {
          next();
          const args = [];
          if (isOp(')')) { next(); return { k: 'fn', name: t.v, args }; }
          for (;;) {
            args.push(isOp(',') || isOp(')') ? { k: 'blank' } : expr());
            const s = next();
            if (s?.t === 'op' && s.v === ')') break;
            if (!(s?.t === 'op' && s.v === ',')) throw new Error('expected , or )');
          }
          return { k: 'fn', name: t.v, args };
        }
        if (t.v === 'TRUE' || t.v === 'FALSE') return { k: 'bool', v: t.v === 'TRUE' };
        return { k: 'err', v: ERR['#NAME?'] };
      }
      throw new Error('unexpected ' + t.v);
    }
    const tree = expr();
    if (i < tk.length) throw new Error('unexpected ' + tk[i].v);
    return tree;
  }
  const cache = new Map();
  function compile(src) {
    let c = cache.get(src);
    if (c === undefined) {
      try { c = parse(src); } catch { c = null; }
      if (cache.size > 20000) cache.clear();
      cache.set(src, c);
    }
    return c;
  }

  // ---------------------------------------------------------------- values
  const NUM_RE = /^\s*[-+]?[$€£₹]?\s*(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?([eE][-+]?\d+)?\s*%?\s*$/;
  const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/;
  // raw cell text → number | string | boolean | null (blank)
  function literal(v) {
    if (v == null) return null;
    if (typeof v !== 'string') return v;
    if (v === '') return null;
    const t = v.trim();
    if (/\d/.test(t) && NUM_RE.test(t)) {
      const n = Number(t.replace(/[$€£₹,\s%]/g, ''));
      if (!isNaN(n)) return t.endsWith('%') ? n / 100 : n;
    }
    const u = t.toUpperCase();
    if (u === 'TRUE') return true;
    if (u === 'FALSE') return false;
    return v;
  }
  const DAY = 86400000, EPOCH = Date.UTC(1899, 11, 30);
  const toSerial = s => { const m = DATE_RE.exec(String(s).trim()); if (!m) return null; return (Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) - EPOCH) / DAY; };
  const fromSerial = n => new Date(EPOCH + Math.round(n * DAY));
  const isoDate = n => fromSerial(n).toISOString().slice(0, 10);
  // dates travel as ISO text ("2026-01-31") so they show and save as dates
  class DateVal { constructor(serial) { this.serial = serial; } toString() { return isoDate(this.serial); } }

  function num(v) {
    if (isErr(v)) return v;
    if (v == null) return 0;
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return +v;
    if (v instanceof DateVal) return v.serial;
    const l = literal(String(v));
    if (typeof l === 'number') return l;
    const d = toSerial(v);
    if (d != null) return d;
    return String(v).trim() === '' ? 0 : ERR['#VALUE!'];
  }
  const str = v => v == null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : typeof v === 'number' ? fmt(v) : String(v);
  function bool(v) {
    if (isErr(v)) return v;
    if (typeof v === 'boolean') return v;
    if (v == null) return false;
    if (typeof v === 'number') return v !== 0;
    const u = String(v).toUpperCase();
    if (u === 'TRUE') return true;
    if (u === 'FALSE' || u === '') return false;
    return ERR['#VALUE!'];
  }
  const fmt = n => !isFinite(n) ? ERR['#NUM!'].code : Number.isInteger(n) ? String(n) : String(+n.toPrecision(12));

  // ---------------------------------------------------------------- the workbook
  // getSheets() → [{ name, headers, rows, cached? }]. cached: Map "r:c" → { f, v } with the results Excel stored,
  // shown instead of #NAME? for functions this engine doesn't know.
  function book(getSheets) {
    const memo = new Map(), busy = new Set();
    const sheetIndex = (name, si) => {
      if (name == null) return si;
      const i = getSheets().findIndex(s => s.name.toLowerCase() === name.toLowerCase());
      return i < 0 ? -1 : i;
    };
    function raw(si, r, c) { const s = getSheets()[si]; return r === 0 ? s?.headers[c] : s?.rows[r - 1]?.[c]; }
    function value(si, r, c) {
      const v = raw(si, r, c);
      if (typeof v !== 'string' || v[0] !== '=' || v.length < 2) return literal(v);
      const key = si + ':' + r + ':' + c;
      if (memo.has(key)) return memo.get(key);
      if (busy.has(key)) return ERR['#CYCLE!'];
      busy.add(key);
      let out;
      try {
        const tree = compile(v.slice(1));
        out = tree ? scalar(ev(tree, si, r, c)) : ERR['#NAME?'];
      } catch (e) { out = e instanceof FErr ? e : ERR['#VALUE!']; }
      busy.delete(key);
      if (out == null) out = 0;
      if (out === ERR['#NAME?']) { const k = getSheets()[si]?.cached?.get(r + ':' + c); if (k && k.f === v) out = literal(k.v); }
      memo.set(key, out);
      return out;
    }
    const height = si => (getSheets()[si]?.rows.length ?? -1) + 1, width = si => getSheets()[si]?.headers.length || 0;
    function cells(rg) { // values in a range, row by row
      const r1 = Math.min(rg.r1, height(rg.si) - 1), c1 = rg.c1;
      const out = [];
      for (let r = rg.r0; r <= r1; r++) for (let c = rg.c0; c <= c1; c++) out.push(value(rg.si, r, c));
      return out;
    }
    function grid(rg) {
      const r1 = rg.r1 === Infinity ? height(rg.si) - 1 : rg.r1, c1 = rg.c1 === Infinity ? width(rg.si) - 1 : rg.c1;
      const out = [];
      for (let r = rg.r0; r <= r1; r++) { const row = []; for (let c = rg.c0; c <= c1; c++) row.push(value(rg.si, r, c)); out.push(row); }
      return out;
    }
    const dims = rg => [(rg.r1 === Infinity ? height(rg.si) - 1 : rg.r1) - rg.r0 + 1, (rg.c1 === Infinity ? width(rg.si) - 1 : rg.c1) - rg.c0 + 1];
    // a range used where one value is wanted: its top-left cell (one row/column ranges: the matching cell)
    function scalar(v, r, c) {
      if (!(v instanceof Range)) return v;
      if (r != null && v.c0 === v.c1 && r >= v.r0 && r <= v.r1) return value(v.si, r, v.c0);
      if (c != null && v.r0 === v.r1 && c >= v.c0 && c <= v.c1) return value(v.si, v.r0, c);
      return value(v.si, v.r0, v.c0);
    }

    function ev(n, si, r, c) {
      switch (n.k) {
        case 'num': case 'str': case 'bool': case 'err': return n.v;
        case 'blank': return null;
        case 'cell': {
          const s = sheetIndex(n.sheet, si);
          if (s < 0) return ERR['#REF!'];
          return value(s, n.r, n.c);
        }
        case 'range': {
          const s = sheetIndex(n.sheet, si);
          if (s < 0) return ERR['#REF!'];
          return new Range(s, n.r0, n.c0, n.r1, n.c1);
        }
        case 'neg': { const x = num(scalar(ev(n.a, si, r, c), r, c)); return isErr(x) ? x : -x; }
        case 'pct': { const x = num(scalar(ev(n.a, si, r, c), r, c)); return isErr(x) ? x : x / 100; }
        case 'bin': {
          const a = scalar(ev(n.a, si, r, c), r, c), b = scalar(ev(n.b, si, r, c), r, c);
          if (isErr(a)) return a;
          if (isErr(b)) return b;
          if (n.op === '&') return str(a) + str(b);
          if (BIN[n.op] === 1) return compare(n.op, a, b);
          const x = num(a), y = num(b);
          if (isErr(x)) return x;
          if (isErr(y)) return y;
          const dateA = a instanceof DateVal || (typeof a === 'string' && toSerial(a) != null);
          const dateB = b instanceof DateVal || (typeof b === 'string' && toSerial(b) != null);
          switch (n.op) {
            case '+': return dateA !== dateB && (dateA || dateB) ? new DateVal(x + y) : x + y;
            case '-': return dateA && !dateB ? new DateVal(x - y) : x - y;
            case '*': return x * y;
            case '/': return y === 0 ? ERR['#DIV/0!'] : x / y;
            case '^': { const p = Math.pow(x, y); return isFinite(p) ? p : ERR['#NUM!']; }
          }
          return ERR['#VALUE!'];
        }
        case 'fn': {
          const f = FN[n.name];
          if (!f) return ERR['#NAME?'];
          if (f.lazy) return f((i) => n.args[i] ? ev(n.args[i], si, r, c) : undefined, n.args.length, { r, c, scalar: v => scalar(v, r, c) });
          const args = n.args.map(a => ev(a, si, r, c));
          return f(args, { r, c, si, scalar: v => scalar(v, r, c) });
        }
      }
      return ERR['#VALUE!'];
    }

    // ---- helpers for functions
    const flat = args => args.flatMap(a => a instanceof Range ? cells(a) : [a]);
    // numbers for SUM & co: from ranges only real numbers count, typed-in arguments are converted
    function nums(args) {
      const out = [];
      for (const a of args) {
        if (a instanceof Range) { for (const v of cells(a)) { if (isErr(v)) throw v; if (typeof v === 'number') out.push(v); else if (v instanceof DateVal) out.push(v.serial); } }
        else if (a != null) { const x = num(a); if (isErr(x)) throw x; out.push(x); }
      }
      return out;
    }
    const one = (args, i) => { const v = args[i] instanceof Range ? scalar(args[i]) : args[i]; if (isErr(v)) throw v; return v; };
    const n1 = (args, i, dflt) => { if (args[i] == null && dflt !== undefined) return dflt; const x = num(one(args, i)); if (isErr(x)) throw x; return x; };
    const s1 = (args, i, dflt = '') => args[i] === undefined ? dflt : str(one(args, i));
    const b1 = (args, i, dflt) => { if (args[i] == null && dflt !== undefined) return dflt; const x = bool(one(args, i)); if (isErr(x)) throw x; return x; };
    const listOf = a => a instanceof Range ? cells(a) : [a];
    function criterion(c) {
      if (isErr(c)) throw c;
      if (typeof c === 'number' || typeof c === 'boolean') return v => literalEq(v, c);
      const m = /^(<>|<=|>=|=|<|>)?(.*)$/s.exec(str(c));
      const op = m[1] || '=', rhs = m[2], rn = literal(rhs);
      const wild = /[*?]/.test(rhs) ? new RegExp('^' + rhs.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/~\*/g, '\0').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\0/g, '\\*') + '$', 'i') : null;
      return v => {
        if (isErr(v)) return false;
        if (op === '=' || op === '<>') {
          let eq;
          if (rhs === '') eq = v == null || v === '';
          else if (wild) eq = typeof v === 'string' && wild.test(v);
          else eq = literalEq(v, rn);
          return op === '=' ? eq : !eq;
        }
        const x = typeof v === 'number' ? v : v instanceof DateVal ? v.serial : null;
        const y = typeof rn === 'number' ? rn : toSerial(rhs);
        if (x == null || y == null) {
          if (typeof v !== 'string' || typeof rn !== 'string') return false;
          const k = v.localeCompare(rn, undefined, { sensitivity: 'base' });
          return op === '<' ? k < 0 : op === '>' ? k > 0 : op === '<=' ? k <= 0 : k >= 0;
        }
        return op === '<' ? x < y : op === '>' ? x > y : op === '<=' ? x <= y : x >= y;
      };
    }
    function ifs(args, start) { // (range1, crit1, range2, crit2…) → mask over cells
      let mask = null;
      for (let i = start; i < args.length; i += 2) {
        const vals = listOf(args[i]), test = criterion(one(args, i + 1));
        const m = vals.map(test);
        mask = mask ? mask.map((x, k) => x && m[k]) : m;
      }
      return mask || [];
    }
    function lookupIndex(needle, list, mode = 0) { // mode 0 exact, 1 largest ≤, -1 smallest ≥
      if (isErr(needle)) throw needle;
      const test = mode === 0 && typeof needle === 'string' && /[*?]/.test(needle) ? criterion(needle) : null;
      let best = -1;
      for (let i = 0; i < list.length; i++) {
        const v = list[i];
        if (test ? test(v) : literalEq(v, needle)) return i;
        if (mode !== 0 && v != null) {
          const k = cmp(v, needle);
          if (mode === 1 && k < 0 && (best < 0 || cmp(v, list[best]) > 0)) best = i;
          if (mode === -1 && k > 0 && (best < 0 || cmp(v, list[best]) < 0)) best = i;
        }
      }
      return best;
    }
    const stat = (args, fn) => { const a = nums(args); return a.length ? fn(a) : ERR['#DIV/0!']; };
    const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
    const variance = (a, sample) => { if (a.length < (sample ? 2 : 1)) throw ERR['#DIV/0!']; const m = mean(a); return a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - (sample ? 1 : 0)); };
    const roundTo = (x, d, how = Math.round) => { const k = 10 ** d; return how(Math.abs(x) * k + 1e-9 * (how === Math.round)) / k * Math.sign(x); };
    const dateArg = (args, i) => { const v = one(args, i); if (v instanceof DateVal) return v.serial; const x = num(v); if (isErr(x)) throw x; return x; };
    const parts = serial => { const d = fromSerial(serial); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), dow: d.getUTCDay() }; };
    const mkDate = (y, m, d) => (Date.UTC(y, m - 1, d) - EPOCH) / DAY;

    const FN = {
      // math
      SUM: a => nums(a).reduce((s, x) => s + x, 0),
      PRODUCT: a => nums(a).reduce((s, x) => s * x, 1),
      AVERAGE: a => stat(a, mean),
      MIN: a => { const x = nums(a); return x.length ? Math.min(...x) : 0; },
      MAX: a => { const x = nums(a); return x.length ? Math.max(...x) : 0; },
      MEDIAN: a => stat(a, x => { x = x.slice().sort((p, q) => p - q); const m = x.length >> 1; return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2; }),
      MODE: a => stat(a, x => { const f = new Map(); x.forEach(v => f.set(v, (f.get(v) || 0) + 1)); const [v, n] = [...f].sort((p, q) => q[1] - p[1])[0]; return n > 1 ? v : ERR['#N/A']; }),
      STDEV: a => Math.sqrt(variance(nums(a), true)), 'STDEV.S': a => Math.sqrt(variance(nums(a), true)),
      STDEVP: a => Math.sqrt(variance(nums(a), false)), 'STDEV.P': a => Math.sqrt(variance(nums(a), false)),
      VAR: a => variance(nums(a), true), 'VAR.S': a => variance(nums(a), true), VARP: a => variance(nums(a), false), 'VAR.P': a => variance(nums(a), false),
      LARGE: a => { const x = nums([a[0]]).sort((p, q) => q - p), k = n1(a, 1); return x[k - 1] ?? ERR['#NUM!']; },
      SMALL: a => { const x = nums([a[0]]).sort((p, q) => p - q), k = n1(a, 1); return x[k - 1] ?? ERR['#NUM!']; },
      RANK: a => { const v = n1(a, 0), x = nums([a[1]]), asc = n1(a, 2, 0); if (!x.includes(v)) return ERR['#N/A']; return 1 + x.filter(y => asc ? y < v : y > v).length; },
      COUNT: a => flat(a).filter(v => typeof v === 'number' || v instanceof DateVal).length,
      COUNTA: a => flat(a).filter(v => v != null && v !== '').length,
      COUNTBLANK: a => flat(a).filter(v => v == null || v === '').length,
      ROUND: a => roundTo(n1(a, 0), n1(a, 1, 0)),
      ROUNDUP: a => roundTo(n1(a, 0), n1(a, 1, 0), x => Math.ceil(x - 1e-9)),
      ROUNDDOWN: a => roundTo(n1(a, 0), n1(a, 1, 0), x => Math.floor(x + 1e-9)),
      INT: a => Math.floor(n1(a, 0)), TRUNC: a => Math.trunc(n1(a, 0)),
      ABS: a => Math.abs(n1(a, 0)), SIGN: a => Math.sign(n1(a, 0)),
      SQRT: a => { const x = n1(a, 0); return x < 0 ? ERR['#NUM!'] : Math.sqrt(x); },
      POWER: a => Math.pow(n1(a, 0), n1(a, 1)), EXP: a => Math.exp(n1(a, 0)),
      LN: a => { const x = n1(a, 0); return x <= 0 ? ERR['#NUM!'] : Math.log(x); },
      LOG: a => { const x = n1(a, 0), b = n1(a, 1, 10); return x <= 0 ? ERR['#NUM!'] : Math.log(x) / Math.log(b); },
      LOG10: a => Math.log10(n1(a, 0)),
      MOD: a => { const x = n1(a, 0), d = n1(a, 1); return d === 0 ? ERR['#DIV/0!'] : x - d * Math.floor(x / d); },
      CEILING: a => { const x = n1(a, 0), s = n1(a, 1, 1); return s ? Math.ceil(x / s) * s : 0; },
      FLOOR: a => { const x = n1(a, 0), s = n1(a, 1, 1); return s ? Math.floor(x / s) * s : 0; },
      PI: () => Math.PI, RAND: () => Math.random(),
      RANDBETWEEN: a => { const lo = Math.ceil(n1(a, 0)), hi = Math.floor(n1(a, 1)); return lo + Math.floor(Math.random() * (hi - lo + 1)); },
      SUMPRODUCT: a => { const ls = a.map(listOf); return ls[0].reduce((s, _, i) => s + ls.reduce((p, l) => p * (typeof l[i] === 'number' ? l[i] : 0), 1), 0); },
      // conditional
      COUNTIF: a => listOf(a[0]).filter(criterion(one(a, 1))).length,
      COUNTIFS: a => ifs(a, 0).filter(Boolean).length,
      SUMIF: a => { const vals = listOf(a[0]), test = criterion(one(a, 1)), sum = a[2] ? listOf(a[2]) : vals; return vals.reduce((s, v, i) => s + (test(v) && typeof sum[i] === 'number' ? sum[i] : 0), 0); },
      SUMIFS: a => { const sum = listOf(a[0]), m = ifs(a, 1); return sum.reduce((s, v, i) => s + (m[i] && typeof v === 'number' ? v : 0), 0); },
      AVERAGEIF: a => { const vals = listOf(a[0]), test = criterion(one(a, 1)), src = a[2] ? listOf(a[2]) : vals; const x = src.filter((v, i) => test(vals[i]) && typeof v === 'number'); return x.length ? mean(x) : ERR['#DIV/0!']; },
      AVERAGEIFS: a => { const src = listOf(a[0]), m = ifs(a, 1); const x = src.filter((v, i) => m[i] && typeof v === 'number'); return x.length ? mean(x) : ERR['#DIV/0!']; },
      MAXIFS: a => { const src = listOf(a[0]), m = ifs(a, 1); const x = src.filter((v, i) => m[i] && typeof v === 'number'); return x.length ? Math.max(...x) : 0; },
      MINIFS: a => { const src = listOf(a[0]), m = ifs(a, 1); const x = src.filter((v, i) => m[i] && typeof v === 'number'); return x.length ? Math.min(...x) : 0; },
      // logic
      AND: a => flat(a).every(v => { const b = bool(v); if (isErr(b)) throw b; return b; }),
      OR: a => flat(a).some(v => { const b = bool(v); if (isErr(b)) throw b; return b; }),
      XOR: a => flat(a).filter(v => bool(v) === true).length % 2 === 1,
      NOT: a => !b1(a, 0),
      TRUE: () => true, FALSE: () => false,
      NA: () => ERR['#N/A'],
      ISBLANK: a => { const v = one(a, 0); return v == null || v === ''; },
      ISNUMBER: a => { const v = a[0] instanceof Range ? scalar(a[0]) : a[0]; return typeof v === 'number' || v instanceof DateVal; },
      ISTEXT: a => { const v = a[0] instanceof Range ? scalar(a[0]) : a[0]; return typeof v === 'string'; },
      ISERROR: a => isErr(a[0] instanceof Range ? scalar(a[0]) : a[0]),
      ISNA: a => (a[0] instanceof Range ? scalar(a[0]) : a[0]) === ERR['#N/A'],
      ISEVEN: a => Math.trunc(n1(a, 0)) % 2 === 0, ISODD: a => Math.abs(Math.trunc(n1(a, 0)) % 2) === 1,
      // lookup
      VLOOKUP: a => {
        const g = grid(a[1]), col = n1(a, 2) - 1, approx = b1(a, 3, true);
        if (col < 0 || col >= (g[0]?.length || 0)) return ERR['#REF!'];
        const i = lookupIndex(one(a, 0), g.map(r => r[0]), approx ? 1 : 0);
        return i < 0 ? ERR['#N/A'] : g[i][col];
      },
      HLOOKUP: a => {
        const g = grid(a[1]), row = n1(a, 2) - 1, approx = b1(a, 3, true);
        if (row < 0 || row >= g.length) return ERR['#REF!'];
        const i = lookupIndex(one(a, 0), g[0], approx ? 1 : 0);
        return i < 0 ? ERR['#N/A'] : g[row][i];
      },
      XLOOKUP: a => {
        const i = lookupIndex(one(a, 0), listOf(a[1]), a[4] == null ? 0 : -n1(a, 4));
        if (i < 0) return a[3] !== undefined && a[3] !== null ? one(a, 3) : ERR['#N/A'];
        return listOf(a[2])[i];
      },
      MATCH: a => { const i = lookupIndex(one(a, 0), listOf(a[1]), n1(a, 2, 1)); return i < 0 ? ERR['#N/A'] : i + 1; },
      INDEX: a => {
        if (!(a[0] instanceof Range)) return a[0];
        const [h, w] = dims(a[0]);
        let r = n1(a, 1, 1), c = n1(a, 2, 1);
        if (a[2] == null && h === 1) { c = r; r = 1; }
        if (r < 1 || c < 1 || r > h || c > w) return ERR['#REF!'];
        return value(a[0].si, a[0].r0 + r - 1, a[0].c0 + c - 1);
      },
      CHOOSE: a => { const i = n1(a, 0); return i >= 1 && i < a.length ? one(a, i) : ERR['#VALUE!']; },
      ROWS: a => a[0] instanceof Range ? dims(a[0])[0] : 1,
      COLUMNS: a => a[0] instanceof Range ? dims(a[0])[1] : 1,
      ROW: (a, x) => a[0] instanceof Range ? a[0].r0 + 1 : x.r + 1,
      COLUMN: (a, x) => a[0] instanceof Range ? a[0].c0 + 1 : x.c + 1,
      // text
      LEN: a => s1(a, 0).length,
      LEFT: a => s1(a, 0).slice(0, n1(a, 1, 1)),
      RIGHT: a => { const s = s1(a, 0), n = n1(a, 1, 1); return n ? s.slice(-n) : ''; },
      MID: a => s1(a, 0).substr(n1(a, 1) - 1, n1(a, 2)),
      UPPER: a => s1(a, 0).toUpperCase(), LOWER: a => s1(a, 0).toLowerCase(),
      PROPER: a => s1(a, 0).toLowerCase().replace(/(^|[^\p{L}'])(\p{L})/gu, (m, p, ch) => p + ch.toUpperCase()),
      TRIM: a => s1(a, 0).trim().replace(/ {2,}/g, ' '),
      CLEAN: a => s1(a, 0).replace(/[\x00-\x1F]/g, ''),
      CONCAT: a => flat(a).map(v => { if (isErr(v)) throw v; return str(v); }).join(''),
      CONCATENATE: a => a.map((_, i) => s1(a, i)).join(''),
      TEXTJOIN: a => { const sep = s1(a, 0), skip = b1(a, 1, true); return flat(a.slice(2)).map(v => { if (isErr(v)) throw v; return str(v); }).filter(v => !skip || v !== '').join(sep); },
      SUBSTITUTE: a => {
        const s = s1(a, 0), from = s1(a, 1), to = s1(a, 2);
        if (!from) return s;
        if (a[3] == null) return s.split(from).join(to);
        let n = n1(a, 3), i = -1;
        while (n-- > 0) { i = s.indexOf(from, i + 1); if (i < 0) return s; }
        return s.slice(0, i) + to + s.slice(i + from.length);
      },
      REPLACE: a => { const s = s1(a, 0), st = n1(a, 1) - 1; return s.slice(0, st) + s1(a, 3) + s.slice(st + n1(a, 2)); },
      FIND: a => { const i = s1(a, 1).indexOf(s1(a, 0), n1(a, 2, 1) - 1); return i < 0 ? ERR['#VALUE!'] : i + 1; },
      SEARCH: a => { const i = s1(a, 1).toLowerCase().indexOf(s1(a, 0).toLowerCase(), n1(a, 2, 1) - 1); return i < 0 ? ERR['#VALUE!'] : i + 1; },
      REPT: a => s1(a, 0).repeat(Math.max(0, n1(a, 1))),
      EXACT: a => s1(a, 0) === s1(a, 1),
      VALUE: a => { const v = one(a, 0); const x = num(v); return x; },
      TEXT: a => textFormat(one(a, 0), s1(a, 1)),
      CHAR: a => String.fromCharCode(n1(a, 0)), CODE: a => s1(a, 0).charCodeAt(0) || ERR['#VALUE!'],
      // dates
      TODAY: () => new DateVal(Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000 - EPOCH) / DAY)),
      NOW: () => (Date.now() - new Date().getTimezoneOffset() * 60000 - EPOCH) / DAY,
      DATE: a => new DateVal(mkDate(n1(a, 0), n1(a, 1), n1(a, 2))),
      YEAR: a => parts(dateArg(a, 0)).y, MONTH: a => parts(dateArg(a, 0)).m, DAY: a => parts(dateArg(a, 0)).d,
      WEEKDAY: a => { const d = parts(dateArg(a, 0)).dow, t = n1(a, 1, 1); return t === 2 ? (d + 6) % 7 + 1 : t === 3 ? (d + 6) % 7 : d + 1; },
      DAYS: a => Math.round(dateArg(a, 0) - dateArg(a, 1)),
      EDATE: a => { const p = parts(dateArg(a, 0)); return new DateVal(mkDate(p.y, p.m + n1(a, 1), p.d)); },
      EOMONTH: a => { const p = parts(dateArg(a, 0)); return new DateVal(mkDate(p.y, p.m + n1(a, 1) + 1, 0)); },
      DATEDIF: a => {
        const s = dateArg(a, 0), e = dateArg(a, 1), u = s1(a, 2).toUpperCase();
        if (e < s) return ERR['#NUM!'];
        const p = parts(s), q = parts(e);
        const months = (q.y - p.y) * 12 + q.m - p.m - (q.d < p.d ? 1 : 0);
        return u === 'D' ? Math.floor(e - s) : u === 'M' ? months : u === 'Y' ? Math.floor(months / 12) : ERR['#NUM!'];
      },
      NETWORKDAYS: a => { let s = Math.floor(dateArg(a, 0)), e = Math.floor(dateArg(a, 1)), k = 0; const step = s <= e ? 1 : -1; for (let d = s; step > 0 ? d <= e : d >= e; d += step) { const w = parts(d).dow; if (w && w !== 6) k++; } return k * step; },
    };
    // IF & co only work out the branch they need
    const lazy = f => Object.assign(f, { lazy: true });
    FN.IF = lazy((arg, n, x) => { const t = bool(x.scalar(arg(0))); if (isErr(t)) return t; return t ? (n > 1 ? arg(1) ?? 0 : true) : (n > 2 ? arg(2) ?? 0 : false); });
    FN.IFERROR = lazy((arg, n, x) => { const v = x.scalar(arg(0)); return isErr(v) ? arg(1) ?? 0 : arg(0); });
    FN.IFNA = lazy((arg, n, x) => { const v = x.scalar(arg(0)); return v === ERR['#N/A'] ? arg(1) ?? 0 : arg(0); });
    FN.IFS = lazy((arg, n, x) => { for (let i = 0; i < n; i += 2) { const t = bool(x.scalar(arg(i))); if (isErr(t)) return t; if (t) return arg(i + 1); } return ERR['#N/A']; });
    FN.SWITCH = lazy((arg, n, x) => { const v = x.scalar(arg(0)); for (let i = 1; i + 1 < n; i += 2) if (literalEq(v, x.scalar(arg(i)))) return arg(i + 1); return n % 2 === 0 ? arg(n - 1) : ERR['#N/A']; });
    // wrap so thrown errors become the cell's error value
    for (const [k, f] of Object.entries(FN)) {
      if (f.lazy) continue;
      FN[k] = (a, x) => { try { return f(a, x); } catch (e) { if (e instanceof FErr) return e; throw e; } };
    }

    return {
      value,
      // text shown in the cell
      display(si, r, c) { return show(value(si, r, c)); },
      invalidate() { memo.clear(); },
    };
  }

  function cmp(a, b) {
    const x = a instanceof DateVal ? a.serial : a, y = b instanceof DateVal ? b.serial : b;
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    if (typeof x === 'number' && typeof y === 'string') { const d = toSerial(y); return d != null ? x - d : -1; }
    if (typeof x === 'string' && typeof y === 'number') { const d = toSerial(x); return d != null ? d - y : 1; }
    return str(x).localeCompare(str(y), undefined, { sensitivity: 'base' });
  }
  function literalEq(a, b) {
    if (a == null) a = '';
    if (b == null) b = '';
    if (a instanceof DateVal || b instanceof DateVal) return cmp(a, b) === 0;
    if (typeof a === 'number' || typeof b === 'number') return cmp(a, b) === 0 && typeof a === typeof b || (typeof a === 'string' && literal(a) === b) || (typeof b === 'string' && literal(b) === a);
    if (typeof a === 'boolean' || typeof b === 'boolean') return a === b;
    return String(a).toLowerCase() === String(b).toLowerCase();
  }
  function compare(op, a, b) {
    const k = a == null && b == null ? 0 : cmp(a ?? (typeof b === 'number' ? 0 : ''), b ?? (typeof a === 'number' ? 0 : ''));
    switch (op) {
      case '=': return literalEq(a, b);
      case '<>': return !literalEq(a, b);
      case '<': return k < 0; case '>': return k > 0; case '<=': return k <= 0; case '>=': return k >= 0;
    }
  }
  // TEXT(value, "0.00" | "#,##0" | "0%" | "yyyy-mm-dd" | "dd/mm/yyyy" | "mmm d, yyyy")
  function textFormat(v, f) {
    if (v instanceof DateVal || (/[dmy]/i.test(f) && !/[0#]/.test(f))) {
      const n = v instanceof DateVal ? v.serial : num(v);
      if (isErr(n)) return n;
      const d = fromSerial(n), M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const p2 = x => String(x).padStart(2, '0');
      return f.replace(/yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|ss/gi, t => {
        switch (t.toLowerCase()) {
          case 'yyyy': return d.getUTCFullYear(); case 'yy': return p2(d.getUTCFullYear() % 100);
          case 'mmmm': return d.toLocaleString('en', { month: 'long', timeZone: 'UTC' }); case 'mmm': return M[d.getUTCMonth()];
          case 'mm': return p2(d.getUTCMonth() + 1); case 'm': return d.getUTCMonth() + 1;
          case 'dddd': return d.toLocaleString('en', { weekday: 'long', timeZone: 'UTC' }); case 'ddd': return d.toLocaleString('en', { weekday: 'short', timeZone: 'UTC' });
          case 'dd': return p2(d.getUTCDate()); case 'd': return d.getUTCDate();
          case 'hh': return p2(d.getUTCHours()); case 'ss': return p2(d.getUTCSeconds());
        }
        return t;
      });
    }
    let n = num(v);
    if (isErr(n)) return n;
    const pct = f.includes('%');
    if (pct) n *= 100;
    const dec = (/\.([0#]+)/.exec(f)?.[1] || '').length;
    const grouped = /#,##|0,0/.test(f);
    const body = n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: grouped });
    const pre = (/^[^0#.,]*/.exec(f)?.[0] || '').replace(/"/g, ''), post = (/[^0#.,%]*%?[^0#.,]*$/.exec(f)?.[0] || '').replace(/"/g, '');
    return pre + body + (pct && !post.includes('%') ? '%' : '') + post;
  }
  function show(v) {
    if (v == null) return '';
    if (isErr(v)) return v.code;
    if (v instanceof DateVal) return isoDate(v.serial);
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    if (typeof v === 'number') return fmt(v);
    return String(v);
  }

  // ---------------------------------------------------------------- moving formulas (fill down, sorting, Excel rows)
  // Calls fn(ref) for every reference in a formula. ref = { sheet, r, c, ar, ac } for cells (r null for whole
  // columns like A:A, whose two ends come one by one). fn returns { r, c }, or null for a reference that is gone (#REF!).
  const REF_RE = /"(?:[^"]|"")*"|(?:'((?:[^']|'')+)'|([A-Za-z_][\w.]*))!|(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?![\w(])|(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?![\w(])/g;
  function mapRefs(formula, fn) {
    if (!isFormula(formula)) return formula;
    let sheet = null, lost = false;
    const out = formula.slice(1).replace(REF_RE, (m, qs, ps, ac, col, ar, row, wc0, c0, wc1, c1, offset, whole) => {
      if (m[0] === '"') { sheet = null; return m; }
      if (m.endsWith('!')) { sheet = qs != null ? qs.replace(/''/g, "'") : ps; return m; }
      const prev = whole[offset - 1];
      const target = prev === '!' ? sheet : (prev === ':' ? sheet : null);
      if (prev !== ':') sheet = prev === '!' ? sheet : null;
      if (prev && /[\w.]/.test(prev)) return m; // part of a name
      if (col != null) {
        const end = whole[offset + m.length] === ':' ? 'start' : prev === ':' ? 'end' : null;
        const to = fn({ sheet: target, r: +row - 1, c: colIndex(col), ar: !!ar, ac: !!ac, end });
        if (!to) { lost = true; return '#REF!'; }
        return `${ac}${colName(to.c)}${ar}${to.r + 1}`;
      }
      const a = fn({ sheet: target, r: null, c: colIndex(c0), ac: !!wc0, end: 'start' }), b = fn({ sheet: target, r: null, c: colIndex(c1), ac: !!wc1, end: 'end' });
      if (!a || !b) { lost = true; return '#REF!'; }
      return `${wc0}${colName(a.c)}:${wc1}${colName(b.c)}`;
    });
    return { formula: '=' + out, lost };
  }
  // relative references move by dr rows and dc columns (every reference when `all`); null if one falls off the sheet
  function shift(formula, dr, dc, all = false) {
    if (!isFormula(formula)) return formula;
    const res = mapRefs(formula, ({ r, c, ar, ac }) => {
      const nc = all || !ac ? c + dc : c, nr = r == null ? null : all || !ar ? r + dr : r;
      return nc < 0 || (nr != null && nr < 0) ? null : { r: nr, c: nc };
    });
    return res.lost ? null : res.formula;
  }
  // rows or columns inserted (count > 0) or removed (count < 0) at `at` on sheet `sheetName`:
  // references after them move, references to removed ones become #REF!. `home` = name of the sheet the formula is on.
  function adjust(formula, { axis, at, count, sheetName, home }) {
    if (!isFormula(formula)) return formula;
    return mapRefs(formula, ref => {
      const onSheet = (ref.sheet ?? home)?.toLowerCase() === sheetName?.toLowerCase();
      if (!onSheet) return { r: ref.r, c: ref.c };
      const k = axis === 'row' ? ref.r : ref.c;
      if (k == null) return { r: ref.r, c: ref.c };
      let nk = k;
      if (count > 0 && k >= at) nk = k + count;
      if (count < 0) {
        if (k >= at && k < at - count) { // removed: the ends of a range shrink onto what is left
          if (ref.end === 'start') nk = at;
          else if (ref.end === 'end' && at > 0) nk = at - 1;
          else return null;
        } else if (k >= at - count) nk = k + count;
      }
      return axis === 'row' ? { r: nk, c: ref.c } : { r: ref.r, c: nk };
    }).formula;
  }
  const isFormula = v => typeof v === 'string' && v.length > 1 && v[0] === '=';

  // ---------------------------------------------------------------- function reference (autocomplete, hints, help)
  // NAME: [group, arguments, what it does]
  const DOCS = {};
  `math|SUM|number1, [number2], …|Adds numbers and ranges
math|AVERAGE|number1, [number2], …|Average (arithmetic mean)
math|MIN|number1, [number2], …|Smallest number
math|MAX|number1, [number2], …|Largest number
math|COUNT|value1, [value2], …|Counts cells that hold numbers
math|COUNTA|value1, [value2], …|Counts cells that aren't empty
math|COUNTBLANK|range|Counts empty cells
math|MEDIAN|number1, [number2], …|Middle value
math|MODE|number1, [number2], …|Most common value
math|PRODUCT|number1, [number2], …|Multiplies numbers
math|ROUND|number, digits|Rounds to a number of digits
math|ROUNDUP|number, digits|Rounds away from zero
math|ROUNDDOWN|number, digits|Rounds towards zero
math|INT|number|Rounds down to a whole number
math|TRUNC|number, [digits]|Cuts off decimals
math|ABS|number|Absolute value
math|SQRT|number|Square root
math|POWER|number, power|Number raised to a power
math|MOD|number, divisor|Remainder after division
math|CEILING|number, [significance]|Rounds up to a multiple
math|FLOOR|number, [significance]|Rounds down to a multiple
math|LOG|number, [base]|Logarithm (base 10 by default)
math|LN|number|Natural logarithm
math|EXP|number|e raised to a power
math|PI||The number π
math|RAND||Random number from 0 to 1
math|RANDBETWEEN|bottom, top|Random whole number between two numbers
math|SUMPRODUCT|array1, [array2], …|Multiplies ranges item by item and adds the results
math|STDEV|number1, [number2], …|Standard deviation of a sample
math|VAR|number1, [number2], …|Variance of a sample
math|LARGE|range, k|k-th largest value
math|SMALL|range, k|k-th smallest value
math|RANK|number, range, [ascending]|Position of a number in a list
logic|IF|test, value_if_true, [value_if_false]|Picks a value depending on a test
logic|IFS|test1, value1, [test2, value2], …|First value whose test is true
logic|IFERROR|value, value_if_error|Replaces an error with another value
logic|IFNA|value, value_if_na|Replaces #N/A with another value
logic|SWITCH|expression, case1, value1, …, [default]|Matches a value against a list
logic|AND|test1, [test2], …|TRUE when every test is true
logic|OR|test1, [test2], …|TRUE when any test is true
logic|XOR|test1, [test2], …|TRUE when an odd number of tests are true
logic|NOT|test|Reverses TRUE and FALSE
logic|ISBLANK|value|TRUE for an empty cell
logic|ISNUMBER|value|TRUE for a number
logic|ISTEXT|value|TRUE for text
logic|ISERROR|value|TRUE for any error
logic|ISNA|value|TRUE for #N/A
conditional|COUNTIF|range, criteria|Counts cells that match, e.g. ">10" or "a*"
conditional|COUNTIFS|range1, criteria1, [range2, criteria2], …|Counts rows that match every condition
conditional|SUMIF|range, criteria, [sum_range]|Adds the cells that match
conditional|SUMIFS|sum_range, range1, criteria1, …|Adds cells whose rows match every condition
conditional|AVERAGEIF|range, criteria, [average_range]|Average of the cells that match
conditional|AVERAGEIFS|average_range, range1, criteria1, …|Average where every condition matches
conditional|MAXIFS|max_range, range1, criteria1, …|Largest value where conditions match
conditional|MINIFS|min_range, range1, criteria1, …|Smallest value where conditions match
lookup|VLOOKUP|value, table, column, [approximate]|Finds a value in the first column of a table
lookup|HLOOKUP|value, table, row, [approximate]|Finds a value in the first row of a table
lookup|XLOOKUP|value, lookup_range, return_range, [if_not_found]|Finds a value and returns the matching item
lookup|INDEX|range, row, [column]|Value at a position in a range
lookup|MATCH|value, range, [match_type]|Position of a value in a range
lookup|CHOOSE|index, value1, [value2], …|Picks a value from a list by number
lookup|ROW|[cell]|Row number
lookup|COLUMN|[cell]|Column number
lookup|ROWS|range|Number of rows in a range
lookup|COLUMNS|range|Number of columns in a range
text|LEN|text|Number of characters
text|LEFT|text, [count]|First characters
text|RIGHT|text, [count]|Last characters
text|MID|text, start, count|Characters from the middle
text|UPPER|text|CAPITALS
text|LOWER|text|lower case
text|PROPER|text|Capitalises Each Word
text|TRIM|text|Removes extra spaces
text|CLEAN|text|Removes non-printing characters
text|CONCAT|text1, [text2], …|Joins text
text|CONCATENATE|text1, [text2], …|Joins text
text|TEXTJOIN|separator, ignore_empty, text1, …|Joins text with a separator
text|SUBSTITUTE|text, old, new, [which]|Replaces text by content
text|REPLACE|text, start, count, new|Replaces text by position
text|FIND|find, within, [start]|Position of text (case-sensitive)
text|SEARCH|find, within, [start]|Position of text (any case, wildcards)
text|REPT|text, times|Repeats text
text|EXACT|text1, text2|TRUE when two texts are identical
text|VALUE|text|Turns text into a number
text|TEXT|value, format|Formats a number or date as text, e.g. "0.00" or "yyyy-mm-dd"
text|CHAR|number|Character for a code
text|CODE|text|Code of the first character
date|TODAY||Today's date
date|NOW||Date and time now
date|DATE|year, month, day|Builds a date
date|YEAR|date|Year of a date
date|MONTH|date|Month (1–12)
date|DAY|date|Day of the month
date|WEEKDAY|date, [type]|Day of the week (1 = Sunday)
date|DAYS|end, start|Days between two dates
date|DATEDIF|start, end, unit|Difference in "Y", "M" or "D"
date|EDATE|date, months|Same day some months later
date|EOMONTH|date, months|Last day of a month
date|NETWORKDAYS|start, end|Working days between two dates`.split('\n').forEach(l => { const [g, n, a, d] = l.split('|'); DOCS[n] = { group: g, args: a, desc: d }; });
  const ERRORS = {
    '#DIV/0!': 'Division by zero or by an empty cell',
    '#VALUE!': 'A value has the wrong type, e.g. text where a number is needed',
    '#REF!': 'The formula points at a cell that was deleted',
    '#NAME?': 'Unknown function or name. Check the spelling',
    '#N/A': 'The value wasn\'t found',
    '#NUM!': 'The number is out of range',
    '#CYCLE!': 'The formula depends on its own result',
  };

  return { book, shift, adjust, mapRefs, isFormula, colName, colIndex, show, literal, FErr, DOCS, ERRORS };
})();

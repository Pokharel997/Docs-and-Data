'use strict';
// Read-only SQLite reader: walks the file's B-trees directly (no SQL engine) and returns each table's rows.
const Sqlite = (() => {
  const MAGIC = 'SQLite format 3\u0000';

  function open(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (u8.length < 100 || new TextDecoder().decode(u8.subarray(0, 16)) !== MAGIC) throw new Error('This isn’t an SQLite database.');
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let pageSize = dv.getUint16(16);
    if (pageSize === 1) pageSize = 65536;
    const usable = pageSize - u8[20];
    const enc = dv.getUint32(56);
    const dec = new TextDecoder(enc === 2 ? 'utf-16le' : enc === 3 ? 'utf-16be' : 'utf-8');
    const pageCount = Math.floor(u8.length / pageSize);
    const page = n => {
      if (n < 1 || n > pageCount) throw new Error(`The database is damaged (page ${n} is missing).`);
      return (n - 1) * pageSize;
    };

    function varint(p) {
      let v = 0n;
      for (let i = 0; i < 8; i++) {
        const b = u8[p + i];
        v = (v << 7n) | BigInt(b & 0x7f);
        if (!(b & 0x80)) return [v, i + 1];
      }
      return [(v << 8n) | BigInt(u8[p + 8]), 9];
    }
    const vnum = p => { const [v, n] = varint(p); return [Number(v), n]; };

    // payload of a cell, following overflow pages when it doesn't fit
    function payload(p, size, index) {
      const X = index ? Math.floor((usable - 12) * 64 / 255) - 23 : usable - 35;
      if (size <= X) return u8.subarray(p, p + size);
      const M = Math.floor((usable - 12) * 32 / 255) - 23;
      let K = M + (size - M) % (usable - 4);
      const local = K <= X ? K : M;
      const out = new Uint8Array(size);
      out.set(u8.subarray(p, p + local));
      let got = local, next = dv.getUint32(p + local), guard = 0;
      while (got < size && next && guard++ < pageCount) {
        const o = page(next);
        const take = Math.min(usable - 4, size - got);
        out.set(u8.subarray(o + 4, o + 4 + take), got);
        got += take;
        next = dv.getUint32(o);
      }
      return out;
    }

    function record(buf) {
      const bdv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      const vi = p => { let v = 0; for (let i = 0; i < 9; i++) { const b = buf[p + i]; if (i === 8) return [v * 256 + b, 9]; v = v * 128 + (b & 0x7f); if (!(b & 0x80)) return [v, i + 1]; } return [v, 9]; };
      const [hlen, n0] = vi(0);
      const types = [];
      for (let p = n0; p < hlen;) { const [t, n] = vi(p); types.push(t); p += n; }
      const vals = [];
      let p = hlen;
      for (const t of types) {
        if (t === 0) vals.push(null);
        else if (t >= 1 && t <= 6) {
          const len = [0, 1, 2, 3, 4, 6, 8][t];
          let v = 0n;
          for (let i = 0; i < len; i++) v = (v << 8n) | BigInt(buf[p + i]);
          if (buf[p] & 0x80) v -= 1n << BigInt(len * 8);
          vals.push(v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString());
          p += len;
        } else if (t === 7) { vals.push(bdv.getFloat64(p)); p += 8; }
        else if (t === 8) vals.push(0);
        else if (t === 9) vals.push(1);
        else if (t >= 12 && t % 2 === 0) { const n = (t - 12) / 2; vals.push({ blob: buf.subarray(p, p + n) }); p += n; }
        else if (t >= 13) { const n = (t - 13) / 2; vals.push(dec.decode(buf.subarray(p, p + n))); p += n; }
        else vals.push(null);
      }
      return vals;
    }

    // every row of a table B-tree, in rowid order: callback(rowid, values); return false to stop
    function walkTable(root, cb) {
      const stack = [root], seen = new Set();
      let go = true;
      const visit = n => {
        if (!go || seen.has(n)) return;
        seen.add(n);
        const o = page(n), h = n === 1 ? o + 100 : o, type = u8[h], cells = dv.getUint16(h + 3);
        if (type === 0x0d) {
          for (let i = 0; i < cells && go; i++) {
            let p = o + dv.getUint16(h + 8 + i * 2);
            const [size, a] = vnum(p); p += a;
            const [rowid, b] = varint(p); p += b;
            if (cb(rowid, record(payload(p, size, false))) === false) go = false;
          }
        } else if (type === 0x05) {
          for (let i = 0; i < cells && go; i++) visit(dv.getUint32(o + dv.getUint16(h + 12 + i * 2)));
          if (go) visit(dv.getUint32(h + 8));
        } else throw new Error('The database is damaged (unexpected page type).');
      };
      visit(stack[0]);
    }
    // every entry of an index B-tree (used for WITHOUT ROWID tables), in key order
    function walkIndex(root, cb) {
      let go = true;
      const visit = n => {
        if (!go) return;
        const o = page(n), h = o, type = u8[h], cells = dv.getUint16(h + 3);
        if (type === 0x0a) {
          for (let i = 0; i < cells && go; i++) {
            let p = o + dv.getUint16(h + 8 + i * 2);
            const [size, a] = vnum(p); p += a;
            if (cb(record(payload(p, size, true))) === false) go = false;
          }
        } else if (type === 0x02) {
          for (let i = 0; i < cells && go; i++) {
            let p = o + dv.getUint16(h + 12 + i * 2);
            visit(dv.getUint32(p)); p += 4;
            const [size, a] = vnum(p); p += a;
            if (go && cb(record(payload(p, size, true))) === false) go = false;
          }
          if (go) visit(dv.getUint32(h + 8));
        } else throw new Error('The database is damaged (unexpected index page).');
      };
      visit(root);
    }

    const schema = [];
    walkTable(1, (_, v) => { schema.push({ type: v[0], name: v[1], table: v[2], root: v[3], sql: v[4] || '' }); });
    return { schema, walkTable, walkIndex, pageSize, pageCount };
  }

  // ---- column names from CREATE TABLE
  const unquote = s => s.replace(/^["`[]|["`\]]$/g, '').replace(/""/g, '"');
  function splitTop(s) {
    const out = []; let depth = 0, cur = '', q = null;
    for (const ch of s) {
      if (q) { cur += ch; if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'" || ch === '`') { q = ch; cur += ch; continue; }
      if (ch === '[') { q = ']'; cur += ch; continue; }
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
      cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  function columnsOf(sql) {
    const a = sql.indexOf('('), b = sql.lastIndexOf(')');
    if (a < 0 || b < a) return null;
    const defs = splitTop(sql.slice(a + 1, b));
    const cols = [];
    let tablePk = null;
    for (const d of defs) {
      if (/^(constraint|primary\s+key|unique|check|foreign\s+key)\b/i.test(d)) {
        const m = /primary\s+key\s*\(([^)]*)\)/i.exec(d);
        if (m) tablePk = m[1].split(',').map(x => unquote(x.trim().split(/\s+/)[0]).toLowerCase());
        continue;
      }
      const m = /^("(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]|\S+)\s*(.*)$/s.exec(d);
      if (!m) continue;
      const rest = m[2];
      const type = (/^([a-z_ ]+?)(?:\s*\(|\s+(?:not|null|primary|unique|default|check|references|collate|generated|as|constraint)\b|$)/i.exec(rest)?.[1] || '').trim();
      const dflt = /\bdefault\s+('(?:[^']|'')*'|"(?:[^"]|"")*"|[-+]?[\d.]+|\w+)/i.exec(rest)?.[1];
      cols.push({ name: unquote(m[1]), type, dflt: dflt == null || /^null$/i.test(dflt) ? '' : dflt.replace(/^['"]|['"]$/g, ''), pk: /\bprimary\s+key\b/i.test(rest), generated: /\b(generated\s+always\s+)?as\s*\(/i.test(rest) && /\b(virtual)\b/i.test(rest) });
    }
    if (tablePk) for (const c of cols) if (tablePk.includes(c.name.toLowerCase())) c.pk = true;
    const pks = cols.filter(c => c.pk);
    // an INTEGER PRIMARY KEY column is stored as the rowid
    const alias = pks.length === 1 && /^integer$/i.test(pks[0].type) ? cols.indexOf(pks[0]) : -1;
    return { cols, alias, withoutRowid: /\)\s*without\s+rowid\s*;?\s*$/i.test(sql), pkOrder: tablePk || pks.map(c => c.name.toLowerCase()) };
  }

  const cell = v => v == null ? '' : typeof v === 'object' && v.blob ? `[${v.blob.length.toLocaleString()} bytes]` : typeof v === 'number' && !Number.isInteger(v) ? String(+v.toPrecision(15)) : String(v);

  // → { tables: [{ name, headers, rows, total, truncated, note }], schema }
  function read(bytes, { maxRows = 200000 } = {}) {
    const db = open(bytes);
    const tables = [];
    const user = db.schema.filter(s => s.type === 'table' && !/^sqlite_/.test(s.name));
    for (const t of user) {
      const def = columnsOf(t.sql);
      if (!t.root) { tables.push({ name: t.name, headers: def?.cols.map(c => c.name) || ['(virtual table)'], rows: [], total: 0, note: 'virtual table (not stored in the file)' }); continue; }
      const cols = def?.cols.filter(c => !c.generated) || [];
      const rows = [];
      let total = 0, width = cols.length;
      try {
        if (def?.withoutRowid) {
          // stored as an index: primary key columns first, then the rest in order
          const pk = def.pkOrder.map(n => cols.findIndex(c => c.name.toLowerCase() === n)).filter(i => i >= 0);
          const order = [...pk, ...cols.map((_, i) => i).filter(i => !pk.includes(i))];
          db.walkIndex(t.root, vals => {
            total++;
            if (rows.length < maxRows) { const r = []; order.forEach((ci, k) => r[ci] = cell(vals[k])); rows.push(r); }
          });
        } else {
          db.walkTable(t.root, (rowid, vals) => {
            total++;
            if (rows.length >= maxRows) return;
            const r = vals.map(cell);
            if (def && def.alias >= 0 && vals[def.alias] == null) r[def.alias] = String(rowid);
            width = Math.max(width, r.length);
            rows.push(r);
          });
        }
      } catch (e) { tables.push({ name: t.name, headers: ['Error'], rows: [[e.message]], total: 0 }); continue; }
      const headers = Array.from({ length: Math.max(width, 1) }, (_, i) => cols[i]?.name || `Column ${i + 1}`);
      // older rows may be shorter than the current table (columns added later get their default)
      for (const r of rows) while (r.length < headers.length) r.push(cols[r.length]?.dflt ?? '');
      tables.push({ name: t.name, headers, rows, total, truncated: total > rows.length });
    }
    const schema = db.schema.filter(s => !/^sqlite_autoindex/.test(s.name)).map(s => [s.type, s.name, s.table, s.sql.replace(/\s+/g, ' ')]);
    return { tables, schema };
  }

  return { read, columnsOf };
})();

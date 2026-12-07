'use strict';
// PowerPoint (.pptx) reader and slide viewer. Reads the XML inside the zip and draws each slide
// with HTML: shapes, text, pictures, tables and groups, using the theme's colours and fonts.
const Slides = (() => {
  const RID = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const kids = (el, name) => el ? [...el.children].filter(c => c.localName === name) : [];
  const kid = (el, name) => el ? [...el.children].find(c => c.localName === name) || null : null;
  const path = (el, ...names) => names.reduce((e, n) => kid(e, n), el);
  const num = (v, d = 0) => v == null || v === '' ? d : +v;
  const dirOf = p => p.slice(0, p.lastIndexOf('/') + 1);
  const relsOf = p => dirOf(p) + '_rels/' + p.slice(p.lastIndexOf('/') + 1) + '.rels';
  function resolve(base, target) {
    if (target.startsWith('/')) return target.slice(1);
    const parts = (dirOf(base) + target).split('/'), out = [];
    for (const s of parts) { if (s === '..') out.pop(); else if (s !== '.') out.push(s); }
    return out.join('/');
  }
  const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff' };

  // ---- colours
  const hex2rgb = h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) || 0);
  function rgb2hsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return [0, 0, l];
    const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
  }
  function hsl2rgb([h, s, l]) {
    if (!s) return [l, l, l].map(v => Math.round(v * 255));
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map(v => Math.round(Math.min(1, Math.max(0, v)) * 255));
  }
  const PRESET = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080', orange: 'FFA500', darkBlue: '00008B', darkRed: '8B0000', lightGray: 'D3D3D3' };

  // ---- one deck
  async function read(bytes, { media = true } = {}) {
    const z = await Zip.read(bytes);
    // read every XML part and picture up front so the rest can be synchronous
    const texts = new Map(), bins = new Map();
    await Promise.all(z.names.map(async n => {
      if (/\.(xml|rels)$/i.test(n)) texts.set(n, await z.text(n));
      else if (media && MIME[extOf(n)]) bins.set(n, await z.bytes(n));
    }));
    const zip = { has: n => texts.has(n) || bins.has(n), text: n => texts.get(n), bytes: n => bins.get(n) };
    const xmlCache = new Map();
    const xml = p => {
      if (!xmlCache.has(p)) xmlCache.set(p, texts.has(p) ? new DOMParser().parseFromString(texts.get(p), 'application/xml') : null);
      return xmlCache.get(p);
    };
    const rels = p => {
      const d = xml(relsOf(p)), out = {};
      if (d) for (const r of d.getElementsByTagName('Relationship')) out[r.getAttribute('Id')] = { type: (r.getAttribute('Type') || '').split('/').pop(), target: r.getAttribute('TargetMode') === 'External' ? null : resolve(p, r.getAttribute('Target') || ''), url: r.getAttribute('Target') };
      return out;
    };
    const relOfType = (p, type) => Object.values(rels(p)).find(r => r.type === type)?.target || null;
    const imgCache = new Map();
    const imageURL = p => {
      if (!media || !p || !bins.has(p)) return null;
      if (!imgCache.has(p)) {
        const mime = MIME[extOf(p)];
        imgCache.set(p, mime ? URL.createObjectURL(new Blob([zip.bytes(p)], { type: mime })) : null);
      }
      return imgCache.get(p);
    };

    const presPath = 'ppt/presentation.xml';
    const pres = xml(presPath);
    if (!pres) throw new Error('This isn’t a PowerPoint file (no presentation found).');
    const sz = path(pres.documentElement, 'sldSz');
    const W = num(sz?.getAttribute('cx'), 12192000), H = num(sz?.getAttribute('cy'), 6858000);
    const presRels = rels(presPath);
    const defaultStyle = path(pres.documentElement, 'defaultTextStyle');
    const order = kids(path(pres.documentElement, 'sldIdLst'), 'sldId').map(s => presRels[s.getAttributeNS(RID, 'id')]?.target).filter(Boolean);

    // ---- theme, colour map and fonts belong to a master
    const masters = new Map();
    function masterInfo(mPath) {
      if (masters.has(mPath)) return masters.get(mPath);
      const m = xml(mPath), theme = xml(relOfType(mPath, 'theme') || ''), scheme = {}, fonts = {};
      const cs = theme?.getElementsByTagNameNS('*', 'clrScheme')[0];
      if (cs) for (const c of cs.children) {
        const s = kid(c, 'srgbClr'), y = kid(c, 'sysClr');
        scheme[c.localName] = s ? s.getAttribute('val') : y ? (y.getAttribute('lastClr') || (y.getAttribute('val') === 'window' ? 'FFFFFF' : '000000')) : '000000';
      }
      const fs = theme?.getElementsByTagNameNS('*', 'fontScheme')[0];
      fonts.mj = path(fs, 'majorFont', 'latin')?.getAttribute('typeface') || '';
      fonts.mn = path(fs, 'minorFont', 'latin')?.getAttribute('typeface') || '';
      const map = {};
      const cm = path(m?.documentElement, 'clrMap');
      if (cm) for (const a of cm.attributes) map[a.name] = a.value;
      const ts = path(m?.documentElement, 'txStyles');
      const info = { doc: m, path: mPath, scheme, fonts, map, styles: { title: kid(ts, 'titleStyle'), body: kid(ts, 'bodyStyle'), other: kid(ts, 'otherStyle') } };
      masters.set(mPath, info);
      return info;
    }

    function colorOf(el, ctx, ph = null) {
      if (!el) return null;
      let base;
      if (el.localName === 'srgbClr') base = el.getAttribute('val');
      else if (el.localName === 'sysClr') base = el.getAttribute('lastClr') || '000000';
      else if (el.localName === 'prstClr') base = PRESET[el.getAttribute('val')] || '000000';
      else if (el.localName === 'scrgbClr') base = ['r', 'g', 'b'].map(k => Math.round(num(el.getAttribute(k)) / 100000 * 255).toString(16).padStart(2, '0')).join('');
      else if (el.localName === 'schemeClr') {
        let v = el.getAttribute('val');
        if (v === 'phClr') return ph;
        v = ctx.master.map[v] || { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' }[v] || v;
        base = ctx.master.scheme[v] || '000000';
      } else if (el.localName === 'hslClr') base = hsl2rgb([num(el.getAttribute('hue')) / 21600000, num(el.getAttribute('sat')) / 100000, num(el.getAttribute('lum')) / 100000]).map(v => v.toString(16).padStart(2, '0')).join('');
      else return null;
      let rgb = hex2rgb(base), alpha = 1;
      for (const m of el.children) {
        const v = num(m.getAttribute('val')) / 100000;
        if (m.localName === 'lumMod' || m.localName === 'lumOff') { const h = rgb2hsl(rgb); h[2] = m.localName === 'lumMod' ? h[2] * v : h[2] + v; rgb = hsl2rgb(h); }
        else if (m.localName === 'tint') rgb = rgb.map(c => Math.round(c + (255 - c) * (1 - v)));
        else if (m.localName === 'shade') rgb = rgb.map(c => Math.round(c * v));
        else if (m.localName === 'alpha') alpha = v;
        else if (m.localName === 'satMod') { const h = rgb2hsl(rgb); h[1] = Math.min(1, h[1] * v); rgb = hsl2rgb(h); }
      }
      return alpha < 1 ? `rgba(${rgb.join(',')},${+alpha.toFixed(3)})` : `rgb(${rgb.join(',')})`;
    }
    const colorIn = (el, ctx, ph) => el && colorOf([...el.children].find(c => /Clr$/.test(c.localName)), ctx, ph);

    // a CSS background from <a:solidFill>, <a:gradFill> or <a:blipFill> inside el; undefined = not set, 'none' = no fill
    function fillOf(el, ctx, ph) {
      if (!el) return undefined;
      if (kid(el, 'noFill')) return 'none';
      const s = kid(el, 'solidFill');
      if (s) return colorIn(s, ctx, ph) || undefined;
      const g = kid(el, 'gradFill');
      if (g) {
        const stops = kids(kid(g, 'gsLst'), 'gs').map(gs => `${colorIn(gs, ctx, ph) || 'transparent'} ${num(gs.getAttribute('pos')) / 1000}%`);
        const lin = kid(g, 'lin'), ang = lin ? num(lin.getAttribute('ang')) / 60000 + 90 : 180;
        if (stops.length) return kid(g, 'path') ? `radial-gradient(circle, ${stops.join(', ')})` : `linear-gradient(${ang}deg, ${stops.join(', ')})`;
      }
      const b = kid(el, 'blipFill');
      if (b) {
        const id = kid(b, 'blip')?.getAttributeNS(RID, 'embed'), u = id && imageURL(rels(ctx.part)[id]?.target);
        if (u) return `center / cover no-repeat url("${u}")`;
      }
      if (kid(el, 'pattFill')) return colorIn(kid(kid(el, 'pattFill'), 'fgClr'), ctx, ph) || undefined;
      return undefined;
    }

    // ---- text properties: plain objects merged from the master's text styles down to the run
    function runProps(el, ctx) {
      if (!el) return {};
      const o = {};
      if (el.hasAttribute('sz')) o.sz = num(el.getAttribute('sz')) / 100;
      if (el.hasAttribute('b')) o.b = /^(1|true)$/.test(el.getAttribute('b'));
      if (el.hasAttribute('i')) o.i = /^(1|true)$/.test(el.getAttribute('i'));
      if (el.hasAttribute('u')) o.u = el.getAttribute('u') !== 'none';
      if (el.hasAttribute('strike')) o.s = el.getAttribute('strike') !== 'noStrike';
      if (el.hasAttribute('baseline')) o.base = num(el.getAttribute('baseline'));
      if (el.hasAttribute('cap')) o.caps = el.getAttribute('cap');
      if (el.hasAttribute('spc')) o.spc = num(el.getAttribute('spc')) / 100;
      const f = kid(el, 'solidFill');
      if (f) o.color = colorIn(f, ctx);
      const hl = kid(el, 'highlight');
      if (hl) o.hl = colorIn(hl, ctx);
      const lat = kid(el, 'latin')?.getAttribute('typeface');
      if (lat) o.font = lat;
      return o;
    }
    function paraProps(el, ctx) {
      if (!el) return {};
      const o = {};
      if (el.hasAttribute('algn')) o.algn = el.getAttribute('algn');
      if (el.hasAttribute('marL')) o.marL = num(el.getAttribute('marL'));
      if (el.hasAttribute('indent')) o.indent = num(el.getAttribute('indent'));
      const sp = (n) => { const e = kid(el, n); if (!e) return undefined; const pct = kid(e, 'spcPct'), pts = kid(e, 'spcPts'); return pct ? { pct: num(pct.getAttribute('val')) / 100000 } : pts ? { pt: num(pts.getAttribute('val')) / 100 } : undefined; };
      const ln = sp('lnSpc'), bef = sp('spcBef'), aft = sp('spcAft');
      if (ln) o.ln = ln; if (bef) o.bef = bef; if (aft) o.aft = aft;
      if (kid(el, 'buNone')) o.bu = { none: true };
      else if (kid(el, 'buChar')) o.bu = { char: kid(el, 'buChar').getAttribute('char') };
      else if (kid(el, 'buAutoNum')) o.bu = { auto: kid(el, 'buAutoNum').getAttribute('type') || 'arabicPeriod', start: num(kid(el, 'buAutoNum').getAttribute('startAt'), 1) };
      if (kid(el, 'buClr')) o.buColor = colorIn(kid(el, 'buClr'), ctx);
      if (kid(el, 'buSzPct')) o.buSz = num(kid(el, 'buSzPct').getAttribute('val')) / 100000;
      if (kid(el, 'buFont')) o.buFont = kid(el, 'buFont').getAttribute('typeface');
      const d = kid(el, 'defRPr');
      if (d) o.r = runProps(d, ctx);
      return o;
    }
    const merge = (...list) => list.reduce((a, b) => b ? { ...a, ...b, r: { ...a.r, ...b.r } } : a, { r: {} });
    const lvlOf = (lst, lvl, ctx) => lst ? paraProps(kid(lst, `lvl${lvl + 1}pPr`), ctx) : null;
    const defPOf = (lst, ctx) => lst ? paraProps(kid(lst, 'defPPr'), ctx) : null;

    // ---- placeholders: a slide shape takes its position and text style from the layout and master
    const phKey = sp => { const ph = path(sp, 'nvSpPr', 'nvPr', 'ph') || path(sp, 'nvPicPr', 'nvPr', 'ph') || path(sp, 'nvGraphicFramePr', 'nvPr', 'ph'); return ph ? { type: ph.getAttribute('type') || 'body', idx: ph.getAttribute('idx') } : null; };
    const phClass = t => t === 'title' || t === 'ctrTitle' ? 'title' : ['body', 'subTitle', 'obj'].includes(t) ? 'body' : 'other';
    function findPh(doc, ph) {
      if (!doc) return null;
      const shapes = [...doc.getElementsByTagNameNS('*', 'sp')].map(s => ({ s, k: phKey(s) })).filter(x => x.k);
      const norm = t => t === 'ctrTitle' ? 'title' : t === 'subTitle' || t === 'obj' ? 'body' : t;
      return (ph.idx != null && shapes.find(x => x.k.idx === ph.idx && (x.k.type === ph.type || ph.type === 'body' || x.k.type === 'body'))
        || shapes.find(x => x.k.type === ph.type) || shapes.find(x => norm(x.k.type) === norm(ph.type))
        || (ph.idx != null && shapes.find(x => x.k.idx === ph.idx)))?.s || null;
    }

    // ---- geometry
    const xfrmOf = el => {
      const x = kid(el, 'xfrm');
      if (!x) return null;
      const off = kid(x, 'off'), ext = kid(x, 'ext');
      if (!off || !ext) return null;
      return { x: num(off.getAttribute('x')), y: num(off.getAttribute('y')), w: num(ext.getAttribute('cx')), h: num(ext.getAttribute('cy')),
        rot: num(x.getAttribute('rot')) / 60000, fh: x.getAttribute('flipH') === '1', fv: x.getAttribute('flipV') === '1',
        cx: num(kid(x, 'chOff')?.getAttribute('x')), cy: num(kid(x, 'chOff')?.getAttribute('y')), cw: num(kid(x, 'chExt')?.getAttribute('cx')), ch: num(kid(x, 'chExt')?.getAttribute('cy')) };
    };
    const ID = b => b;
    const pct = (v, of) => +(v / of * 100).toFixed(4) + '%';
    const cq = emu => +(emu / W * 100).toFixed(4) + 'cqw'; // EMU → share of slide width
    const ptq = pt => +(pt * 12700 / W * 100).toFixed(4) + 'cqw'; // points → share of slide width
    const boxCSS = b => `left:${pct(b.x, W)};top:${pct(b.y, H)};width:${pct(b.w, W)};height:${pct(b.h, H)};`
      + (b.rot || b.fh || b.fv ? `transform:rotate(${b.rot}deg)${b.fh ? ' scaleX(-1)' : ''}${b.fv ? ' scaleY(-1)' : ''};` : '');
    const CLIP = {
      triangle: 'polygon(50% 0,100% 100%,0 100%)', rtTriangle: 'polygon(0 0,100% 100%,0 100%)', diamond: 'polygon(50% 0,100% 50%,50% 100%,0 50%)',
      hexagon: 'polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%)', pentagon: 'polygon(50% 0,100% 38%,82% 100%,18% 100%,0 38%)',
      homePlate: 'polygon(0 0,80% 0,100% 50%,80% 100%,0 100%)', chevron: 'polygon(0 0,75% 0,100% 50%,75% 100%,0 100%,25% 50%)',
      rightArrow: 'polygon(0 25%,65% 25%,65% 0,100% 50%,65% 100%,65% 75%,0 75%)', leftArrow: 'polygon(100% 25%,35% 25%,35% 0,0 50%,35% 100%,35% 75%,100% 75%)',
      parallelogram: 'polygon(25% 0,100% 0,75% 100%,0 100%)', trapezoid: 'polygon(20% 0,80% 0,100% 100%,0 100%)', octagon: 'polygon(30% 0,70% 0,100% 30%,100% 70%,70% 100%,30% 100%,0 70%,0 30%)',
      star5: 'polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)', plus: 'polygon(35% 0,65% 0,65% 35%,100% 35%,100% 65%,65% 65%,65% 100%,35% 100%,35% 65%,0 65%,0 35%,35% 35%)',
    };

    const AUTONUM = (type, n) => {
      const alpha = n => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(97 + (n - 1) % 26) + s; return s; };
      const roman = n => [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']].reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v; } return s; }, '');
      const base = /^alphaLc/.test(type) ? alpha(n) : /^alphaUc/.test(type) ? alpha(n).toUpperCase() : /^romanLc/.test(type) ? roman(n) : /^romanUc/.test(type) ? roman(n).toUpperCase() : String(n);
      return /ParenBoth$/.test(type) ? `(${base})` : /ParenR$/.test(type) ? `${base})` : /Plain$/.test(type) ? base : `${base}.`;
    };
    const fontCSS = (f, ctx) => {
      if (!f) return '';
      const name = f === '+mj-lt' ? ctx.master.fonts.mj : f === '+mn-lt' ? ctx.master.fonts.mn : f.startsWith('+') ? ctx.master.fonts.mn : f;
      return name ? `font-family:"${name.replace(/"/g, '')}",var(--brand),sans-serif;` : '';
    };

    // text body → HTML; chain = list of { lst, bodyPr } from master style down to the shape
    function textHTML(txBody, chain, ctx, { scale = 1, cls = 'body', fontRef = null } = {}) {
      const paras = kids(txBody, 'p');
      let html = '';
      const counters = [];
      let plain = '';
      for (const p of paras) {
        const pPr = kid(p, 'pPr'), lvl = num(pPr?.getAttribute('lvl'));
        const inherited = merge(...chain.flatMap(c => [defPOf(c.lst, ctx), lvlOf(c.lst, lvl, ctx)])), own = paraProps(pPr, ctx);
        if (fontRef) inherited.r.color = fontRef; // the shape's style colour beats the master's, not the shape's own
        const props = merge(inherited, own);
        const runs = [...p.children].filter(c => ['r', 'br', 'fld'].includes(c.localName));
        const endR = runProps(kid(p, 'endParaRPr'), ctx);
        const baseR = props.r;
        const size = (r) => (r.sz || baseR.sz || 18) * scale;
        let inner = '', text = '';
        for (const r of runs) {
          if (r.localName === 'br') { inner += '<br>'; text += '\n'; continue; }
          const rp = { ...baseR, ...runProps(kid(r, 'rPr'), ctx) };
          let t = path(r, 't')?.textContent ?? '';
          text += t;
          if (rp.caps === 'all') t = t.toUpperCase();
          const st = `font-size:${ptq(size(rp))};` + (rp.b ? 'font-weight:700;' : '') + (rp.i ? 'font-style:italic;' : '')
            + (rp.u || rp.s ? `text-decoration:${rp.u ? 'underline' : ''} ${rp.s ? 'line-through' : ''};` : '') + (rp.color ? `color:${rp.color};` : '')
            + (rp.hl ? `background:${rp.hl};` : '') + fontCSS(rp.font, ctx) + (rp.caps === 'small' ? 'font-variant:small-caps;' : '')
            + (rp.spc ? `letter-spacing:${ptq(rp.spc)};` : '') + (rp.base ? `vertical-align:${rp.base > 0 ? 'super' : 'sub'};font-size:${ptq(size(rp) * 0.7)};` : '');
          const link = path(r, 'rPr', 'hlinkClick')?.getAttributeNS(RID, 'id'), url = link && rels(ctx.part)[link]?.url;
          inner += url && /^(https?:|mailto:)/i.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener" style="${st}">${esc(t)}</a>` : `<span style="${st}">${esc(t)}</span>`;
        }
        plain += text + '\n';
        const empty = !text.trim();
        // bullets: only for paragraphs with text
        let bu = '';
        const b = props.bu;
        counters.length = lvl + 1;
        if (b?.auto) counters[lvl] = (counters[lvl] ?? (b.start - 1)) + 1;
        else counters[lvl] = undefined;
        if (b && !b.none && !empty) {
          const mark = b.char ? b.char : AUTONUM(b.auto, counters[lvl]);
          const font = b.buFont || props.buFont;
          const sym = /Wingdings|Symbol/i.test(font || '') ? ({ '§': '■', 'Ø': '➢', 'ü': '✓', 'q': '❑', 'v': '❖', 'l': '●', 'n': '■', 'Ÿ': '•' }[mark] || '•') : mark;
          bu = `<span class="sl-bu" style="font-size:${ptq(size(baseR) * (props.buSz || 1))};${props.buColor || baseR.color ? `color:${props.buColor || baseR.color};` : ''}">${esc(sym)}</span>`;
        }
        const marL = props.marL || 0, indent = props.indent || 0;
        const lnH = props.ln?.pct ? props.ln.pct * 1.2 * (scale < 1 && ctx.lnReduce ? 1 - ctx.lnReduce : 1) : null;
        const pst = `text-align:${{ ctr: 'center', r: 'right', just: 'justify', dist: 'justify' }[props.algn] || 'left'};`
          + (marL || indent ? `padding-left:${cq(marL)};text-indent:${cq(indent)};` : '')
          + (lnH ? `line-height:${lnH.toFixed(3)};` : props.ln?.pt ? `line-height:${ptq(props.ln.pt * scale)};` : '')
          + (props.bef ? `margin-top:${props.bef.pt != null ? ptq(props.bef.pt * scale) : `${(props.bef.pct * size(baseR) * 1.2).toFixed(2)}pt`};` : '')
          + (props.aft ? `margin-bottom:${props.aft.pt != null ? ptq(props.aft.pt * scale) : '0'};` : '')
          + (empty ? `font-size:${ptq(size({ ...baseR, ...endR }))};` : '');
        html += `<p style="${pst}">${bu}${inner || '&#8203;'}</p>`;
      }
      return { html, text: plain.replace(/\n+$/, '') };
    }

    function bodyPrOf(chain, txBody) {
      const list = [...chain.map(c => c.bodyPr), kid(txBody, 'bodyPr')].filter(Boolean);
      const get = (a, d) => { for (let i = list.length - 1; i >= 0; i--) if (list[i].hasAttribute(a)) return list[i].getAttribute(a); return d; };
      let fit = null;
      for (let i = list.length - 1; i >= 0 && !fit; i--) fit = kid(list[i], 'normAutofit') ? kid(list[i], 'normAutofit') : kid(list[i], 'noAutofit') || kid(list[i], 'spAutoFit') ? 'off' : null;
      return { anchor: get('anchor', 't'), l: num(get('lIns'), 91440), t: num(get('tIns'), 45720), r: num(get('rIns'), 91440), b: num(get('bIns'), 45720),
        wrap: get('wrap', 'square'), vert: get('vert', 'horz'),
        scale: fit && fit !== 'off' ? num(fit.getAttribute('fontScale'), 100000) / 100000 : 1, lnReduce: fit && fit !== 'off' ? num(fit.getAttribute('lnSpcReduction')) / 100000 : 0 };
    }

    // ---- shapes → HTML
    function shapeHTML(el, ctx, tf, out) {
      const name = el.localName;
      if (name === 'grpSp') {
        const x = xfrmOf(kid(el, 'grpSpPr'));
        let inner = tf;
        if (x && x.cw && x.ch) {
          const sx = x.w / x.cw, sy = x.h / x.ch;
          inner = b => tf({ ...b, x: x.x + (b.x - x.cx) * sx, y: x.y + (b.y - x.cy) * sy, w: b.w * sx, h: b.h * sy });
        }
        for (const c of el.children) shapeHTML(c, ctx, inner, out);
        return;
      }
      if (name === 'AlternateContent') { const ch = kid(el, 'Choice') || kid(el, 'Fallback'); if (ch) for (const c of ch.children) shapeHTML(c, ctx, tf, out); return; }
      if (!['sp', 'pic', 'cxnSp', 'graphicFrame'].includes(name)) return;
      const ph = phKey(el);
      if (ctx.layer !== 'slide' && ph) return; // layout and master placeholders are prompts, not content
      const spPr = kid(el, 'spPr');
      const lay = ph ? findPh(ctx.layout, ph) : null, mas = ph ? findPh(ctx.master.doc, ph) : null;
      let x = xfrmOf(spPr) || (name === 'graphicFrame' ? xfrmOf(el) : null) || xfrmOf(kid(lay, 'spPr')) || xfrmOf(kid(mas, 'spPr'));
      if (!x) return;
      const box = tf(x);
      if (x.rot) box.rot = x.rot; if (x.fh) box.fh = true; if (x.fv) box.fv = true;
      let css = boxCSS(box);

      if (name === 'graphicFrame') {
        const tbl = el.getElementsByTagNameNS('*', 'tbl')[0];
        if (tbl) { out.html += `<div class="sl-it sl-tbl" style="${css}">${tableHTML(tbl, ctx)}</div>`; out.text.push(kids(tbl, 'tr').map(tr => kids(tr, 'tc').map(tc => [...tc.getElementsByTagNameNS('*', 't')].map(t => t.textContent).join('')).join('\t')).join('\n')); return; }
        const uri = path(el, 'graphic', 'graphicData')?.getAttribute('uri') || '';
        const label = /chart/.test(uri) ? 'Chart' : /diagram/.test(uri) ? 'Diagram' : 'Object';
        out.html += `<div class="sl-it sl-obj" style="${css}"><span>${label}</span></div>`;
        return;
      }

      const style = kid(el, 'style');
      const refClr = n => { const r = kid(style, n); return r && num(r.getAttribute('idx')) > 0 ? colorIn(r, ctx) : null; };
      const fontRef = style ? colorIn(kid(style, 'fontRef'), ctx) : null;
      let fill = fillOf(spPr, ctx);
      if (fill === undefined && ph) fill = fillOf(kid(lay, 'spPr'), ctx) ?? fillOf(kid(mas, 'spPr'), ctx);
      if (fill === undefined) fill = refClr('fillRef') || 'none';
      const ln = kid(spPr, 'ln');
      let line = null, lw = 0;
      if (ln && kid(ln, 'noFill')) line = null;
      else if (ln && kid(ln, 'solidFill')) line = colorIn(kid(ln, 'solidFill'), ctx);
      else if (refClr('lnRef') && !(ln && kid(ln, 'noFill'))) line = refClr('lnRef');
      if (line) lw = Math.max(9525, num(ln?.getAttribute('w'), 12700));
      const dash = path(ln, 'prstDash')?.getAttribute('val');
      const geom = path(spPr, 'prstGeom')?.getAttribute('prst') || (kid(spPr, 'custGeom') ? 'rect' : 'rect');

      if (name === 'cxnSp' || /^(line|straightConnector1|bentConnector\d|curvedConnector\d)$/.test(geom)) {
        if (!line) return;
        const sw = Math.max(lw / W * 100, 0.05);
        const head = path(ln, 'tailEnd')?.getAttribute('type'), tail = path(ln, 'headEnd')?.getAttribute('type');
        const flip = (box.fh ? 1 : 0) ^ (box.fv ? 1 : 0);
        out.html += `<svg class="sl-it" style="${boxCSS({ ...box, rot: box.rot, fh: false, fv: false })}overflow:visible" viewBox="0 0 100 100" preserveAspectRatio="none">`
          + `<line x1="${flip ? 0 : 0}" y1="${flip ? 100 : 0}" x2="100" y2="${flip ? 0 : 100}" stroke="${line}" stroke-width="${(sw * 1.333).toFixed(3)}cqw" vector-effect="non-scaling-stroke" ${dash && dash !== 'solid' ? 'stroke-dasharray="6 4"' : ''}/></svg>`;
        void head; void tail;
        return;
      }

      if (name === 'pic') {
        const blip = path(el, 'blipFill', 'blip'), id = blip?.getAttributeNS(RID, 'embed') || blip?.getAttributeNS(RID, 'link');
        const target = id && rels(ctx.part)[id]?.target;
        const u = imageURL(target);
        const src = path(el, 'blipFill', 'srcRect');
        let img = u ? `<img src="${u}" alt="" draggable="false">` : `<span>${esc(extOf(target || '').toUpperCase() || 'Picture')}</span>`;
        if (u && src) {
          const l = num(src.getAttribute('l')) / 1000, t = num(src.getAttribute('t')) / 1000, r = num(src.getAttribute('r')) / 1000, b = num(src.getAttribute('b')) / 1000;
          const w = 100 - l - r, h = 100 - t - b;
          if (w > 0 && h > 0 && (l || t || r || b)) img = `<img src="${u}" alt="" draggable="false" style="position:absolute;width:${(10000 / w).toFixed(3)}%;height:${(10000 / h).toFixed(3)}%;left:${(-l * 100 / w).toFixed(3)}%;top:${(-t * 100 / h).toFixed(3)}%;max-width:none">`;
        }
        const round = geom === 'ellipse' ? 'border-radius:50%;' : geom === 'roundRect' ? `border-radius:${cq(Math.min(box.w, box.h) * 0.1667)};` : '';
        out.html += `<div class="sl-it sl-pic${u ? '' : ' sl-obj'}" style="${css}${round}${CLIP[geom] ? `clip-path:${CLIP[geom]};` : ''}${line ? `outline:${cq(lw)} solid ${line};outline-offset:-${cq(lw)};` : ''}">${img}</div>`;
        return;
      }

      // ordinary shape with optional text
      const clip = CLIP[geom];
      if (geom === 'ellipse') css += 'border-radius:50%;';
      else if (geom === 'roundRect') {
        const adj = path(spPr, 'prstGeom', 'avLst', 'gd')?.getAttribute('fmla')?.match(/val (\d+)/)?.[1];
        css += `border-radius:${cq(Math.min(box.w, box.h) * (adj ? +adj / 100000 : 0.1667))};`;
      }
      const shapeCSS = (fill !== 'none' ? `background:${fill};` : '') + (clip ? `clip-path:${clip};` : '')
        + (line && !clip ? `box-shadow:inset 0 0 0 ${cq(lw)} ${line};` : '');
      const tx = kid(el, 'txBody');
      let textPart = '';
      if (tx) {
        const cls = ph ? phClass(ph.type) : 'other';
        const chain = [];
        const ms = ph ? ctx.master.styles[cls] : defaultStyle;
        if (ms) chain.push({ lst: ms });
        if (mas) chain.push({ lst: path(mas, 'txBody', 'lstStyle'), bodyPr: path(mas, 'txBody', 'bodyPr') });
        if (lay) chain.push({ lst: path(lay, 'txBody', 'lstStyle'), bodyPr: path(lay, 'txBody', 'bodyPr') });
        chain.push({ lst: kid(tx, 'lstStyle') });
        const bp = bodyPrOf(chain, tx);
        ctx.lnReduce = bp.lnReduce;
        const t = textHTML(tx, chain, ctx, { scale: bp.scale, cls, fontRef });
        if (t.text.trim()) {
          out.text.push(t.text);
          if (ph?.type === 'title' || ph?.type === 'ctrTitle') out.title = out.title || t.text.replace(/\s+/g, ' ').trim();
          const vert = /^(vert|eaVert|wordArtVert)$/.test(bp.vert) ? 'writing-mode:vertical-rl;' : bp.vert === 'vert270' ? 'writing-mode:vertical-rl;transform:rotate(180deg);' : '';
          textPart = `<div class="sl-tx" style="padding:${cq(bp.t)} ${cq(bp.r)} ${cq(bp.b)} ${cq(bp.l)};justify-content:${{ t: 'flex-start', ctr: 'center', b: 'flex-end' }[bp.anchor] || 'flex-start'};${bp.wrap === 'none' ? 'white-space:nowrap;' : ''}${vert}${box.fh || box.fv ? `transform:${box.fh ? 'scaleX(-1)' : ''} ${box.fv ? 'scaleY(-1)' : ''};` : ''}">${t.html}</div>`;
        }
      }
      if (!textPart && fill === 'none' && !line) return;
      out.html += clip && textPart
        ? `<div class="sl-it" style="${css}"><div class="sl-fill" style="${shapeCSS}"></div>${textPart}</div>`
        : `<div class="sl-it" style="${css}${shapeCSS}">${textPart}</div>`;
    }

    function tableHTML(tbl, ctx) {
      const cols = kids(kid(tbl, 'tblGrid'), 'gridCol').map(c => num(c.getAttribute('w')));
      const total = cols.reduce((a, b) => a + b, 0) || 1;
      const tp = kid(tbl, 'tblPr'), first = tp?.getAttribute('firstRow') === '1', band = tp?.getAttribute('bandRow') === '1';
      const accent = ctx.master.scheme[ctx.master.map.accent1 || 'accent1'] || ctx.master.scheme.accent1 || '4472C4';
      let html = `<table><colgroup>${cols.map(w => `<col style="width:${(w / total * 100).toFixed(3)}%">`).join('')}</colgroup>`;
      kids(tbl, 'tr').forEach((tr, ri) => {
        html += '<tr>';
        for (const tc of kids(tr, 'tc')) {
          if (tc.getAttribute('hMerge') === '1' || tc.getAttribute('vMerge') === '1') continue;
          const pr = kid(tc, 'tcPr');
          let bg = fillOf(pr, ctx);
          const head = first && ri === 0;
          if (bg === undefined) bg = head ? `#${accent}` : band && ri % 2 === (first ? 1 : 0) ? `color-mix(in srgb, #${accent} 18%, white)` : `color-mix(in srgb, #${accent} 8%, white)`;
          const t = textHTML(kid(tc, 'txBody'), [{ lst: defaultStyle || ctx.master.styles.other }], ctx, { fontRef: head ? '#fff' : null });
          const span = (tc.hasAttribute('gridSpan') ? ` colspan="${tc.getAttribute('gridSpan')}"` : '') + (tc.hasAttribute('rowSpan') ? ` rowspan="${tc.getAttribute('rowSpan')}"` : '');
          const anchor = { ctr: 'middle', b: 'bottom' }[pr?.getAttribute('anchor')] || 'top';
          html += `<td${span} style="background:${bg === 'none' ? 'transparent' : bg};vertical-align:${anchor};${head ? 'font-weight:700;' : ''}">${t.html}</td>`;
        }
        html += '</tr>';
      });
      return html + '</table>';
    }

    function bgOf(doc, ctx) {
      const bg = path(doc?.documentElement, 'cSld', 'bg');
      if (!bg) return undefined;
      const pr = kid(bg, 'bgPr');
      if (pr) return fillOf(pr, ctx);
      const ref = kid(bg, 'bgRef');
      if (ref) {
        const c = colorIn(ref, ctx), idx = num(ref.getAttribute('idx'));
        if (idx >= 1001) { // background fill style from the theme, with phClr = the given colour
          const theme = xml(relOfType(ctx.master.path, 'theme') || '');
          const list = theme?.getElementsByTagNameNS('*', 'bgFillStyleLst')[0];
          const item = list?.children[idx - 1001];
          if (item) { const w = document.implementation.createDocument('', 'w'); w.documentElement.append(w.importNode(item, true)); return fillOf(w.documentElement, ctx, c) || c; }
        }
        return c || undefined;
      }
      return undefined;
    }

    const slides = [];
    for (const sPath of order) {
      const sd = xml(sPath);
      if (!sd) continue;
      const lPath = relOfType(sPath, 'slideLayout'), mPath = lPath && relOfType(lPath, 'slideMaster');
      const master = masterInfo(mPath || '');
      const ld = lPath ? xml(lPath) : null;
      // a slide or layout can override the master's colour map
      const ovr = path(sd.documentElement, 'clrMapOvr', 'overrideClrMapping');
      const map = ovr ? Object.fromEntries([...ovr.attributes].map(a => [a.name, a.value])) : master.map;
      const m = { ...master, map };
      const ctxFor = (part, layer) => ({ part, layer, master: m, layout: ld });
      const out = { html: '', text: [], title: '' };
      const bg = bgOf(sd, ctxFor(sPath)) ?? bgOf(ld, ctxFor(lPath)) ?? bgOf(master.doc, ctxFor(mPath)) ?? '#fff';
      const showMaster = el => el?.documentElement.getAttribute('showMasterSp') !== '0';
      if (showMaster(sd) && showMaster(ld)) for (const c of path(master.doc?.documentElement, 'cSld', 'spTree')?.children || []) shapeHTML(c, ctxFor(mPath, 'master'), ID, out);
      if (showMaster(sd) && ld) for (const c of path(ld.documentElement, 'cSld', 'spTree')?.children || []) shapeHTML(c, ctxFor(lPath, 'layout'), ID, out);
      const layoutText = out.text.length;
      for (const c of path(sd.documentElement, 'cSld', 'spTree')?.children || []) shapeHTML(c, ctxFor(sPath, 'slide'), ID, out);
      // speaker notes
      let notes = '';
      const nPath = relOfType(sPath, 'notesSlide'), nd = nPath && xml(nPath);
      if (nd) for (const sp of nd.getElementsByTagNameNS('*', 'sp')) {
        if (phKey(sp)?.type !== 'body') continue;
        notes += kids(kid(sp, 'txBody'), 'p').map(p => [...p.getElementsByTagNameNS('*', 't')].map(t => t.textContent).join('')).join('\n');
      }
      slides.push({ html: out.html, bg, title: out.title, text: out.text.slice(layoutText).join('\n'), notes: notes.trim(), hidden: sd.documentElement.getAttribute('show') === '0' });
    }
    return { width: W, height: H, slides, dispose: () => imgCache.forEach(u => u && URL.revokeObjectURL(u)) };
  }

  return { read };
})();

// ---------------------------------------------------------------- slide viewer
function SlidesView(tab, deck) {
  const { slides } = deck, ar = deck.width / deck.height;
  if (!slides.length) throw new Error('This presentation has no slides.');
  const slideEl = (s, i) => `<div class="sl" data-i="${i}" style="--ar:${ar};background:${s.bg === 'none' ? '#fff' : s.bg}">${s.html}</div>`;
  tab.el.innerHTML = `
    <div class="toolbar">
      <button data-a="rail" class="on" title="Show slide thumbnails">Slides</button>
      <span class="sep"></span>
      <button data-a="prev" class="icon" title="Previous slide (←)">‹</button>
      <span class="info sl-count"></span>
      <button data-a="next" class="icon" title="Next slide (→)">›</button>
      <span class="sep"></span>
      <button data-a="notes" title="Show speaker notes">Notes</button>
      <span class="sp"></span>
      <button data-a="more">Export ▾</button>
      <button data-a="present" class="primary" title="Present full screen (F5)">▶ Present</button>
    </div>
    <div class="body sl-body">
      <nav class="sl-rail" aria-label="Slides">${slides.map((s, i) => `<button class="sl-thumb${s.hidden ? ' hidden-slide' : ''}" data-i="${i}" title="${esc(s.title || `Slide ${i + 1}`)}"><b>${i + 1}</b>${slideEl(s, i)}</button>`).join('')}</nav>
      <div class="sl-main">
        <div class="sl-stage"><div class="sl-frame"></div></div>
        <div class="sl-notes hide"></div>
      </div>
    </div>`;
  const q = s => tab.el.querySelector(s);
  const rail = q('.sl-rail'), frame = q('.sl-frame'), notesBox = q('.sl-notes');
  frame.style.setProperty('--ar', ar);
  let cur = 0;
  function show(i, scroll = true) {
    cur = Math.max(0, Math.min(slides.length - 1, i));
    frame.innerHTML = slideEl(slides[cur], cur);
    q('.sl-count').textContent = `${cur + 1} / ${slides.length}`;
    for (const t of rail.children) t.classList.toggle('on', +t.dataset.i === cur);
    if (scroll) rail.children[cur]?.scrollIntoView({ block: 'nearest' });
    const n = slides[cur].notes;
    notesBox.innerHTML = n ? esc(n).replace(/\n/g, '<br>') : '<span class="muted">No notes for this slide.</span>';
  }
  rail.addEventListener('click', ev => { const b = ev.target.closest('.sl-thumb'); if (b) show(+b.dataset.i, false); });

  function present(from = cur) {
    const ov = document.createElement('div');
    ov.className = 'sl-show';
    ov.tabIndex = -1;
    ov.innerHTML = '<div class="sl-frame"></div><div class="sl-hud"><button data-a="p">‹</button><span></span><button data-a="n">›</button><button data-a="x" title="End (Esc)">✕</button></div>';
    ov.style.setProperty('--ar', ar);
    document.body.append(ov);
    const order = slides.map((s, i) => i).filter(i => !slides[i].hidden || i === from);
    let k = Math.max(0, order.indexOf(from));
    const draw = () => { ov.querySelector('.sl-frame').innerHTML = slideEl(slides[order[k]], order[k]); ov.querySelector('.sl-hud span').textContent = `${order[k] + 1} / ${slides.length}`; };
    const end = () => { removeEventListener('keydown', key, true); document.fullscreenElement && document.exitFullscreen?.().catch(() => {}); ov.remove(); show(order[k]); };
    const go = d => { const n = k + d; if (n >= order.length) return end(); k = Math.max(0, n); draw(); };
    const key = ev => {
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n'].includes(ev.key)) go(1);
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p'].includes(ev.key)) go(-1);
      else if (ev.key === 'Home') { k = 0; draw(); } else if (ev.key === 'End') { k = order.length - 1; draw(); }
      else if (ev.key === 'Escape') end();
      else return;
      ev.preventDefault(); ev.stopPropagation();
    };
    addEventListener('keydown', key, true);
    ov.addEventListener('click', ev => {
      const a = ev.target.closest('[data-a]')?.dataset.a;
      if (a === 'x') end(); else if (a === 'p') go(-1); else if (a === 'n' || !ev.target.closest('.sl-hud, a')) go(1);
    });
    ov.addEventListener('contextmenu', ev => { ev.preventDefault(); go(-1); });
    document.addEventListener('fullscreenchange', function fc() { if (!document.fullscreenElement) { document.removeEventListener('fullscreenchange', fc); if (ov.isConnected) end(); } });
    ov.requestFullscreen?.().catch(() => {});
    ov.focus();
    draw();
  }

  const outline = () => slides.map((s, i) => {
    const lines = s.text.split('\n').map(l => l.trim()).filter(Boolean);
    const title = s.title || lines[0] || `Slide ${i + 1}`;
    const rest = lines.filter(l => l !== title && l !== s.title);
    return `## ${i + 1}. ${title}\n\n${rest.map(l => `- ${l}`).join('\n')}${s.notes ? `\n\n> ${s.notes.replace(/\n/g, '\n> ')}` : ''}`;
  }).join('\n\n');
  const allText = () => slides.map((s, i) => `Slide ${i + 1}\n${s.text}${s.notes ? `\n\nNotes:\n${s.notes}` : ''}`).join('\n\n');
  function print() {
    const w = Math.round(deck.width / 9525), h = Math.round(deck.height / 9525);
    printSheets(slides.map((s, i) => {
      const d = document.createElement('div');
      d.className = 'sl-print';
      d.style.width = w + 'px';
      d.innerHTML = slideEl(s, i);
      return d;
    }), { w, h, css: `${w * 0.75}pt ${h * 0.75}pt` });
  }
  const exports = () => [
    { label: `Print or save as PDF (${MOD}P)…`, action: print },
    { label: 'Save outline as Markdown (.md)…', action: () => exportOut({ data: `# ${baseName(tab.name)}\n\n${outline()}\n`, name: baseName(tab.name) + '.md', mime: 'text/markdown' }) },
    { label: 'Open outline as document', action: () => { const t = addTab('doc', baseName(tab.name) + ' outline.docx'); DocView(t, Formats.mdToHtml(`# ${baseName(tab.name)}\n\n${outline()}`)); setDirty(t); } },
    { label: 'Copy all text', action: async () => { await navigator.clipboard.writeText(allText()); toast('Copied the text of every slide'); } },
  ];

  q('.toolbar').addEventListener('click', ev => {
    const b = ev.target.closest('[data-a]'), a = b?.dataset.a;
    if (a === 'prev') show(cur - 1);
    else if (a === 'next') show(cur + 1);
    else if (a === 'rail') { rail.classList.toggle('hide'); b.classList.toggle('on', !rail.classList.contains('hide')); }
    else if (a === 'notes') { notesBox.classList.toggle('hide'); b.classList.toggle('on', !notesBox.classList.contains('hide')); }
    else if (a === 'present') present();
  });
  tab.el.tabIndex = -1;
  tab.el.addEventListener('keydown', ev => {
    if (isTyping(ev.target) || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const k = ev.key;
    if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown') show(cur + 1);
    else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp') show(cur - 1);
    else if (k === 'Home') show(0);
    else if (k === 'End') show(slides.length - 1);
    else if (k === 'F5') present(ev.shiftKey ? cur : 0);
    else return;
    ev.preventDefault();
  });
  show(0);
  wireToolbar(tab);
  tab.view = {
    onShow: () => {},
    print,
    exports,
    text: allText,
    dispose: () => deck.dispose?.(),
  };
}

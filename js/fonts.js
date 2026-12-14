'use strict';
/* Pixel Nest — fonts.
   A font is a sprite in the Fonts section of Art: one frame per letter (in the order of F.CHARS),
   plus a few settings (spacing, baseline …) kept in doc.font. The built-in fonts are drawn here
   from little row pictures, and every one of them can be copied into Art as a starting point.
   Text never breaks: a letter a font doesn't have is borrowed (other case → the built-in Pixel font). */
(function () {
  const U = PN.util;
  const F = (PN.fonts = {});

  /** Every letter a font can have, in frame order (A first, so a font's thumbnail shows its A). */
  F.CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789' + '!?.,:;\'"-+=*/\\()[]{}<>_#$%&@^~`|' + '♥★●→←↑↓';
  F.DEFAULT = 'Smooth';
  const EDGE_INK = '#1b1626';

  // ---------------- the built-in letters ('#' = ink, rows top to bottom, '|' between rows) ----------------
  // Pixel: 5×7 capitals, lowercase with descenders (rows 8–9 hang below the line).
  const PIXEL = {
    A: '.###.|#...#|#...#|#####|#...#|#...#|#...#', B: '####.|#...#|#...#|####.|#...#|#...#|####.', C: '.###.|#...#|#....|#....|#....|#...#|.###.',
    D: '####.|#...#|#...#|#...#|#...#|#...#|####.', E: '#####|#....|#....|####.|#....|#....|#####', F: '#####|#....|#....|####.|#....|#....|#....',
    G: '.###.|#...#|#....|#.###|#...#|#...#|.####', H: '#...#|#...#|#...#|#####|#...#|#...#|#...#', I: '###|.#.|.#.|.#.|.#.|.#.|###',
    J: '..###|...#.|...#.|...#.|...#.|#..#.|.##..', K: '#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#', L: '#....|#....|#....|#....|#....|#....|#####',
    M: '#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#', N: '#...#|##..#|#.#.#|#..##|#...#|#...#|#...#', O: '.###.|#...#|#...#|#...#|#...#|#...#|.###.',
    P: '####.|#...#|#...#|####.|#....|#....|#....', Q: '.###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#', R: '####.|#...#|#...#|####.|#.#..|#..#.|#...#',
    S: '.####|#....|#....|.###.|....#|....#|####.', T: '#####|..#..|..#..|..#..|..#..|..#..|..#..', U: '#...#|#...#|#...#|#...#|#...#|#...#|.###.',
    V: '#...#|#...#|#...#|#...#|#...#|.#.#.|..#..', W: '#...#|#...#|#...#|#.#.#|#.#.#|#.#.#|.#.#.', X: '#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#',
    Y: '#...#|#...#|.#.#.|..#..|..#..|..#..|..#..', Z: '#####|....#|...#.|..#..|.#...|#....|#####',
    a: '.....|.....|.###.|....#|.####|#...#|.####', b: '#....|#....|####.|#...#|#...#|#...#|####.', c: '....|....|.###|#...|#...|#...|.###',
    d: '....#|....#|.####|#...#|#...#|#...#|.####', e: '.....|.....|.###.|#...#|#####|#....|.###.', f: '..##|.#..|####|.#..|.#..|.#..|.#..',
    g: '.....|.....|.####|#...#|#...#|#...#|.####|....#|.###.', h: '#....|#....|####.|#...#|#...#|#...#|#...#', i: '.#.|...|##.|.#.|.#.|.#.|###',
    j: '..#|...|.##|..#|..#|..#|..#|#.#|.#.', k: '#...|#...|#..#|#.#.|##..|#.#.|#..#', l: '##.|.#.|.#.|.#.|.#.|.#.|###',
    m: '.....|.....|####.|#.#.#|#.#.#|#.#.#|#.#.#', n: '.....|.....|####.|#...#|#...#|#...#|#...#', o: '.....|.....|.###.|#...#|#...#|#...#|.###.',
    p: '.....|.....|####.|#...#|#...#|#...#|####.|#....|#....', q: '.....|.....|.####|#...#|#...#|#...#|.####|....#|....#', r: '....|....|#.##|##..|#...|#...|#...',
    s: '.....|.....|.####|#....|.###.|....#|####.', t: '.#..|.#..|####|.#..|.#..|.#..|..##', u: '.....|.....|#...#|#...#|#...#|#...#|.####',
    v: '.....|.....|#...#|#...#|#...#|.#.#.|..#..', w: '.....|.....|#...#|#...#|#.#.#|#.#.#|.#.#.', x: '.....|.....|#...#|.#.#.|..#..|.#.#.|#...#',
    y: '.....|.....|#...#|#...#|#...#|#...#|.####|....#|.###.', z: '.....|.....|#####|...#.|..#..|.#...|#####',
    0: '.###.|#...#|#..##|#.#.#|##..#|#...#|.###.', 1: '..#..|.##..|..#..|..#..|..#..|..#..|.###.', 2: '.###.|#...#|....#|...#.|..#..|.#...|#####',
    3: '####.|....#|....#|.###.|....#|....#|####.', 4: '...#.|..##.|.#.#.|#..#.|#####|...#.|...#.', 5: '#####|#....|####.|....#|....#|#...#|.###.',
    6: '.###.|#....|#....|####.|#...#|#...#|.###.', 7: '#####|....#|...#.|..#..|.#...|.#...|.#...', 8: '.###.|#...#|#...#|.###.|#...#|#...#|.###.',
    9: '.###.|#...#|#...#|.####|....#|....#|.###.',
    '!': '#|#|#|#|#|.|#', '?': '.###.|#...#|....#|...#.|..#..|.....|..#..', '.': '.|.|.|.|.|.|#', ',': '..|..|..|..|..|.#|.#|#.',
    ':': '.|.|#|.|.|#|.', ';': '..|..|.#|..|..|.#|.#|#.', "'": '#|#', '"': '#.#|#.#', '-': '....|....|....|####', '+': '.....|..#..|..#..|#####|..#..|..#..',
    '=': '....|....|####|....|####', '*': '.....|..#..|#.#.#|.###.|#.#.#|..#..', '/': '....#|....#|...#.|..#..|.#...|#....|#....',
    '\\': '#....|#....|.#...|..#..|...#.|....#|....#', '(': '.#|#.|#.|#.|#.|#.|.#', ')': '#.|.#|.#|.#|.#|.#|#.', '[': '##|#.|#.|#.|#.|#.|##', ']': '##|.#|.#|.#|.#|.#|##',
    '{': '..#|.#.|.#.|#..|.#.|.#.|..#', '}': '#..|.#.|.#.|..#|.#.|.#.|#..', '<': '...#|..#.|.#..|#...|.#..|..#.|...#', '>': '#...|.#..|..#.|...#|..#.|.#..|#...',
    _: '.....|.....|.....|.....|.....|.....|.....|#####', '#': '.#.#.|.#.#.|#####|.#.#.|#####|.#.#.|.#.#.', $: '..#..|.####|#.#..|.###.|..#.#|####.|..#..',
    '%': '##..#|##..#|...#.|..#..|.#...|#..##|#..##', '&': '.##..|#..#.|#.#..|.#...|#.#.#|#..#.|.##.#', '@': '.###.|#...#|#.###|#.#.#|#.###|#....|.####',
    '^': '..#..|.#.#.|#...#', '~': '.....|.....|.#...|#.#.#|...#.', '`': '#.|.#', '|': '#|#|#|#|#|#|#|#',
    '♥': '.....|.#.#.|#####|#####|.###.|..#..', '★': '..#..|..#..|#####|.###.|.#.#.|#...#', '●': '.....|.###.|#####|#####|#####|.###.',
    '→': '.....|..#..|...#.|#####|...#.|..#..', '←': '.....|..#..|.#...|#####|.#...|..#..', '↑': '..#..|.###.|#.#.#|..#..|..#..|..#..|..#..', '↓': '..#..|..#..|..#..|..#..|#.#.#|.###.|..#..',
  };
  // Tiny: 3×5, capitals only (lowercase borrows them).
  const TINY = {
    A: '.#.|#.#|###|#.#|#.#', B: '##.|#.#|##.|#.#|##.', C: '.##|#..|#..|#..|.##', D: '##.|#.#|#.#|#.#|##.', E: '###|#..|##.|#..|###', F: '###|#..|##.|#..|#..',
    G: '.##|#..|#.#|#.#|.##', H: '#.#|#.#|###|#.#|#.#', I: '###|.#.|.#.|.#.|###', J: '..#|..#|..#|#.#|.#.', K: '#.#|#.#|##.|#.#|#.#', L: '#..|#..|#..|#..|###',
    M: '#.#|###|###|#.#|#.#', N: '##.|#.#|#.#|#.#|#.#', O: '.#.|#.#|#.#|#.#|.#.', P: '##.|#.#|##.|#..|#..', Q: '.#.|#.#|#.#|##.|.##', R: '##.|#.#|##.|#.#|#.#',
    S: '.##|#..|.#.|..#|##.', T: '###|.#.|.#.|.#.|.#.', U: '#.#|#.#|#.#|#.#|###', V: '#.#|#.#|#.#|#.#|.#.', W: '#.#|#.#|###|###|#.#', X: '#.#|#.#|.#.|#.#|#.#',
    Y: '#.#|#.#|.#.|.#.|.#.', Z: '###|..#|.#.|#..|###',
    0: '###|#.#|#.#|#.#|###', 1: '.#.|##.|.#.|.#.|###', 2: '##.|..#|.#.|#..|###', 3: '##.|..#|.#.|..#|##.', 4: '#.#|#.#|###|..#|..#',
    5: '###|#..|##.|..#|##.', 6: '.##|#..|###|#.#|###', 7: '###|..#|.#.|.#.|.#.', 8: '###|#.#|###|#.#|###', 9: '###|#.#|###|..#|##.',
    '!': '#|#|#|.|#', '?': '##.|..#|.#.|...|.#.', '.': '.|.|.|.|#', ',': '..|..|..|.#|#.', ':': '.|#|.|#|.', ';': '..|.#|..|.#|#.', "'": '#|#', '"': '#.#|#.#',
    '-': '...|...|###', '+': '...|.#.|###|.#.', '=': '...|###|...|###', '/': '..#|..#|.#.|#..|#..', '(': '.#|#.|#.|#.|.#', ')': '#.|.#|.#|.#|#.',
    '%': '#.#|..#|.#.|#..|#.#', '*': '#.#|.#.|#.#', _: '...|...|...|...|###', '<': '..#|.#.|#..|.#.|..#', '>': '#..|.#.|..#|.#.|#..', '♥': '#.#|###|###|.#.',
  };

  // ---------------- fonts ----------------
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  let ver = 1;
  /** A glyph: the picture, where its ink starts (sx) and how wide it is (sw), dy = moved down. */
  function makeFont(name, o) {
    return Object.assign({ name, key: norm(name) + ':' + ver++, h: 9, base: 7, spacing: 1, space: 3, lineGap: 2, glyphs: new Map(), kern: {}, tint: true, edge: 'none', builtin: false }, o);
  }
  function rowsGlyph(rows, h, wide, bold) {
    let lines = rows.split('|');
    if (wide) lines = lines.map((r) => [...r].map((ch) => ch + ch).join(''));
    let w = Math.max(...lines.map((r) => r.length)) + (bold ? 1 : 0);
    const c = document.createElement('canvas');
    c.width = Math.max(1, w); c.height = h;
    const x = c.getContext('2d');
    x.fillStyle = '#ffffff';
    lines.forEach((r, y) => [...r].forEach((ch, i) => { if (ch === '#') { x.fillRect(i, y, 1, 1); if (bold) x.fillRect(i + 1, y, 1, 1); } }));
    return { img: c, sx: 0, sw: w, dy: 0 };
  }
  function builtFrom(name, table, o, wide, bold) {
    const f = makeFont(name, Object.assign({ builtin: true, edge: 'shadow' }, o));
    for (const ch in table) f.glyphs.set(ch, rowsGlyph(table[ch], f.h, wide, bold));
    return f;
  }
  const BUILT = [
    makeFont('Smooth', { smooth: true, builtin: true, desc: 'Soft, round letters (the classic Pixel Nest look)' }),
    builtFrom('Pixel', PIXEL, { desc: 'Clean 5×7 pixel letters' }),
    builtFrom('Bold', PIXEL, { desc: 'Thick pixel letters for titles and buttons' }, false, true),
    builtFrom('Wide', PIXEL, { desc: 'Big, wide arcade letters', space: 5, spacing: 2 }, true, false),
    builtFrom('Tiny', TINY, { desc: 'Very small 3×5 letters for tight spaces', h: 5, base: 5, space: 2, lineGap: 2 }),
  ];
  const PIX = BUILT[1];
  F.builtins = () => BUILT.slice();
  F.builtin = (name) => BUILT.find((f) => norm(f.name) === norm(name)) || null;
  F.pixel = () => PIX;

  // ---------------- fonts made in Art ----------------
  const user = {}; // project id -> { list: [font], loading: promise }
  /** The settings a new font starts with. */
  // case: 'both' (A and a drawn apart), 'upper' (one set: your capitals show for both), 'lower' (one set: your small letters show for both)
  // boldFont / italicFont: another of your fonts to use for bold / italic text ('' = make it automatically)
  F.meta = (o) => Object.assign({ chars: F.CHARS, base: 8, spacing: 1, space: 3, lineGap: 2, widths: {}, kern: {}, colors: 'auto', edge: 'none', case: 'both', boldFont: '', italicFont: '' }, o || {});
  const isUpper = (ch) => ch !== ch.toLowerCase() && ch === ch.toUpperCase();
  const isLower = (ch) => ch !== ch.toUpperCase() && ch === ch.toLowerCase();
  /** Is this letter one the font draws (with one set of letters, the other case isn't used)? */
  F.usesChar = (meta, ch) => !meta || !meta.case || meta.case === 'both' || (meta.case === 'upper' ? !isLower(ch) : !isUpper(ch));
  /** Make a font from one canvas per frame (letters in meta.chars order). */
  F.fromFrames = function (name, frames, meta, w, h) {
    meta = F.meta(meta);
    const f = makeFont(name, { h, base: meta.base, spacing: +meta.spacing || 0, space: Math.max(0, +meta.space || 0), lineGap: +meta.lineGap || 0, kern: meta.kern || {}, edge: meta.edge || 'none', variants: { bold: meta.boldFont || '', italic: meta.italicFont || '' } });
    const inks = new Set();
    [...meta.chars].forEach((ch, i) => {
      const c = frames[i];
      if (!c || !F.usesChar(meta, ch)) return; // one set of letters: the other case borrows it
      const p = c.getContext('2d').getImageData(0, 0, w, h).data;
      let x0 = w, x1 = -1;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const k = (y * w + x) * 4;
        if (p[k + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (inks.size < 3) inks.add((p[k] << 16) | (p[k + 1] << 8) | p[k + 2]); }
      }
      if (x1 < 0) return; // not drawn yet: borrowed when used
      const ow = meta.widths && meta.widths[ch];
      f.glyphs.set(ch, { img: c, sx: x0, sw: ow > 0 ? ow : x1 - x0 + 1, dy: 0 });
    });
    f.tint = meta.colors === 'text' ? true : meta.colors === 'mine' ? false : inks.size <= 1; // one color: the text's color replaces it
    f.count = f.glyphs.size;
    return f;
  };
  async function loadOne(meta) {
    const d = await PN.db.getData(meta.id).catch(() => null);
    if (!d || !d.layers || !d.font) return null;
    const frames = [];
    for (let fi = 0; fi < (d.frameCount || 1); fi++) {
      const c = document.createElement('canvas');
      c.width = d.w; c.height = d.h;
      const x = c.getContext('2d');
      for (const l of d.layers) {
        if (l.visible === false || l.guide || !l.cels || !l.cels[fi]) continue;
        try { const img = await U.loadImage(l.cels[fi]); x.globalAlpha = l.opacity == null ? 1 : l.opacity; x.drawImage(img, 0, 0); } catch (e) { /* skip a broken layer */ }
      }
      frames.push(c);
    }
    const f = F.fromFrames(meta.name, frames, d.font, d.w, d.h);
    f.id = meta.id; f.pid = meta.projectId;
    return f;
  }
  const fontAssets = (pid) => (PN.db.index[pid] || []).filter((a) => a.cat === 'fonts' && a.kind === 'sprite');
  /** Load every font of a project (once; edits reload just that font). */
  F.loadProject = function (pid) {
    if (!pid) return Promise.resolve([]);
    const u = user[pid] || (user[pid] = { list: [], loading: null });
    if (!u.loading) u.loading = Promise.all(fontAssets(pid).map(loadOne)).then((l) => { u.list = l.filter(Boolean); PN.emit('fonts', pid); return u.list; });
    return u.loading;
  };
  F.userFonts = (pid) => (user[pid] ? user[pid].list : []);
  PN.on('assetSaved', (meta) => { if (meta && meta.cat === 'fonts' && user[meta.projectId]) user[meta.projectId].loading = null, F.loadProject(meta.projectId); });
  /** Font names to pick from (built-in first, then the project's own). */
  F.names = (pid) => [...BUILT.map((f) => f.name), ...fontAssets(pid).map((a) => a.name)];
  /** Find a font by name, any spelling ("My Font", "my-font", "my_font"). null = there isn't one. */
  F.find = function (name, pid) {
    if (name && typeof name === 'object' && name.glyphs) return name;
    const n = norm(name || F.DEFAULT);
    if (pid) {
      if (!user[pid] || !user[pid].loading) F.loadProject(pid);
      const mine = user[pid].list.find((f) => norm(f.name) === n);
      if (mine) return mine;
    }
    return BUILT.find((f) => norm(f.name) === n) || null;
  };
  /** Is that a font name the project has (even if it's still loading)? */
  F.exists = (name, pid) => !!F.builtin(name) || fontAssets(pid).some((a) => norm(a.name) === norm(name));

  // ---------------- letters, with fallbacks ----------------
  function glyph(f, ch) {
    let g = f.glyphs.get(ch);
    if (g) return [g, false];
    const other = ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase();
    if ((g = f.glyphs.get(other))) return [g, false];
    const plain = ch.normalize('NFD')[0]; // é → e
    if (plain !== ch && (g = f.glyphs.get(plain) || f.glyphs.get(plain.toUpperCase()))) return [g, false];
    if (f !== PIX) { const r = glyph(PIX, ch); return [Object.assign({}, r[0], { dy: f.base - PIX.base }), true]; }
    return [PIX.glyphs.get('?'), true];
  }
  F.glyph = glyph;
  F.has = (f, ch) => f.glyphs.has(ch);
  // ---------------- styles: bold, italic, underline, strike ----------------
  F.STYLES = ['bold', 'italic', 'underline', 'strike'];
  /** "bold italic" → { bold: true, italic: true }. Unknown words are listed in bad. */
  F.style = function (s) {
    if (s && typeof s === 'object') return s;
    const st = { bold: false, italic: false, underline: false, strike: false, bad: [] };
    for (const w of String(s || '').toLowerCase().split(/[\s,+]+/)) {
      if (!w) continue;
      const k = w === 'strikethrough' || w === 'crossed' ? 'strike' : w;
      if (k in st && k !== 'bad') st[k] = true; else st.bad.push(w);
    }
    return st;
  };
  const styleKey = (st) => F.STYLES.filter((k) => st[k]).join(' ');
  /** Your own bold / italic font, if this font names one: then it's used instead of the automatic look. */
  function styled(f, st) {
    st = Object.assign({}, st);
    for (const k of ['bold', 'italic']) {
      const name = st[k] && f.variants && f.variants[k];
      const v = name && F.find(name, f.pid);
      if (v && v !== f && !v.smooth) { f = v; st[k] = false; }
    }
    return [f, st];
  }
  F.styled = styled;
  const slantOf = (h) => Math.floor((h - 1) / 3); // how far the top of an italic letter leans
  const slanted = new WeakMap();
  function slant(img) {
    let c = slanted.get(img);
    if (c) return c;
    const S = slantOf(img.height);
    c = document.createElement('canvas');
    c.width = img.width + S; c.height = img.height;
    const x = c.getContext('2d');
    for (let y = 0; y < img.height; y++) x.drawImage(img, 0, y, img.width, 1, Math.floor((img.height - 1 - y) / 3), y, img.width, 1);
    slanted.set(img, c);
    return c;
  }
  /** Width of one line in font pixels. */
  F.measure = function (f, s, style) {
    let st = style ? F.style(style) : null;
    if (st) [f, st] = styled(f, st);
    let w = 0, prev = '';
    for (const ch of String(s)) {
      if (ch === ' ') w += f.space + f.spacing;
      else { w += glyph(f, ch)[0].sw + f.spacing + (st && st.bold ? 1 : 0) + (prev && f.kern[prev + ch] ? +f.kern[prev + ch] : 0); }
      prev = ch;
    }
    return Math.max(0, w - f.spacing);
  };
  F.lineHeight = (f) => f.h + f.lineGap;

  // ---------------- drawing ----------------
  const tinted = new Map(); // "font key|color" -> Map(glyph -> canvas)
  function tint(g, color) {
    const k = color;
    let m = tinted.get(k);
    if (!m) { if (tinted.size > 64) tinted.clear(); m = new WeakMap(); tinted.set(k, m); }
    let c = m.get(g.img);
    if (!c) {
      c = document.createElement('canvas');
      c.width = g.img.width; c.height = g.img.height;
      const x = c.getContext('2d');
      x.drawImage(g.img, 0, 0);
      x.globalCompositeOperation = 'source-in';
      x.fillStyle = color; x.fillRect(0, 0, c.width, c.height);
      m.set(g.img, c);
    }
    return c;
  }
  const lines = new Map();
  /** One line of text as a canvas, 1 font pixel = 1 canvas pixel, with its edge (shadow/outline) baked in. pad = how far the edge sticks out on the left/top. */
  F.line = function (f, s, color = '#ffffff', edge, style) {
    let st = F.style(style);
    [f, st] = styled(f, st);
    edge = edge || f.edge || 'none';
    const key = f.key + '|' + color + '|' + edge + '|' + styleKey(st) + '|' + s;
    let r = lines.get(key);
    if (r) return r;
    const pad = edge === 'outline' ? 1 : 0, extra = edge === 'none' ? 0 : 1;
    // borrowed letters can stick out above or below this font's own box
    let up = 0, down = 0;
    for (const ch of String(s)) { if (ch === ' ') continue; const g = glyph(f, ch)[0]; up = Math.max(up, -(g.dy || 0)); down = Math.max(down, (g.dy || 0) + g.img.height - f.h); }
    const w = F.measure(f, s, st), h = f.h + up + down, lean = st.italic ? slantOf(f.h) : 0;
    const c = document.createElement('canvas');
    c.width = Math.max(1, w + lean + pad + extra); c.height = Math.max(1, h + pad + extra);
    const x = c.getContext('2d');
    const put = (col, ox, oy) => {
      let cx = pad + ox, prev = '';
      oy += up;
      for (const ch of String(s)) {
        if (ch === ' ') { cx += f.space + f.spacing; prev = ch; continue; }
        const [g, borrowed] = glyph(f, ch);
        if (prev && f.kern[prev + ch]) cx += +f.kern[prev + ch];
        let img = col ? tint(g, col) : (f.tint || borrowed ? tint(g, color) : g.img);
        let sw = g.sw;
        if (st.italic) { img = slant(img); sw += slantOf(img.height); }
        for (let b = 0; b <= (st.bold ? 1 : 0); b++) x.drawImage(img, g.sx, 0, sw, img.height, cx + b, pad + oy + (g.dy || 0), sw, img.height);
        cx += g.sw + f.spacing + (st.bold ? 1 : 0); prev = ch;
      }
      // lines go the whole width, in the text's color
      x.fillStyle = col || color;
      const thick = st.bold ? 2 : 1;
      if (st.underline) x.fillRect(pad + ox, pad + oy + Math.min(f.h - thick, f.base + 1), w + lean, thick);
      if (st.strike) x.fillRect(pad + ox, pad + oy + Math.round(f.base * 0.62) - (thick > 1 ? 1 : 0), w + lean, thick);
    };
    if (edge === 'shadow') put(EDGE_INK, 1, 1);
    else if (edge === 'outline') for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) put(EDGE_INK, ox, oy);
    put(null, 0, 0);
    r = { c, pad, top: pad + up, w };
    if (lines.size > 600) lines.clear();
    lines.set(key, r);
    return r;
  };
  /** Split text into lines that fit in maxW font pixels (at spaces). */
  F.wrap = function (f, s, maxW, style) {
    const out = [];
    for (const ln of String(s).split('\n')) {
      if (!(maxW > 0)) { out.push(ln); continue; }
      let cur = '';
      for (const word of ln.split(' ')) {
        const tryIt = cur ? cur + ' ' + word : word;
        if (cur && F.measure(f, tryIt, style) > maxW) { out.push(cur); cur = word; } else cur = tryIt;
      }
      out.push(cur);
    }
    return out;
  };
  /** Draw text onto a canvas. scale = screen pixels per font pixel. o: align, width (screen px), valign ('top' | 'middle'), edge, style. */
  F.draw = function (ctx, f, s, x, y, scale, color, o = {}) {
    const ls = F.wrap(f, s, o.width ? o.width / scale : 0, o.style), lh = F.lineHeight(f) * scale;
    let top = y;
    if (o.valign === 'middle') top = y - ((ls.length - 1) * lh + f.base * scale) / 2;
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ls.forEach((ln, i) => {
      if (!ln) return;
      const r = F.line(f, ln, color, o.edge, o.style);
      const w = r.w * scale;
      let X = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x;
      X = Math.round(X - r.pad * scale); const Y = Math.round(top + i * lh - r.top * scale);
      ctx.drawImage(r.c, X, Y, r.c.width * scale, r.c.height * scale);
    });
    ctx.imageSmoothingEnabled = smooth;
  };

  // ---------------- the Smooth font (the computer's own letters) ----------------
  let family = null;
  F.smoothFont = (px, style) => { const st = F.style(style); family = family || getComputedStyle(document.body).fontFamily; return `${st.italic ? 'italic ' : ''}${st.bold ? 900 : 800} ${px}px ${family}`; };
  /** One line in the Smooth font, with a dark edge and underline / strike lines. ctx.textAlign and textBaseline ('top' or 'middle') are used as set. */
  F.smoothLine = function (ctx, s, X, Y, px, color, style, lineW) {
    const st = F.style(style);
    ctx.font = F.smoothFont(px, st);
    if (lineW) { ctx.lineWidth = lineW; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(27,22,38,.9)'; ctx.strokeText(s, X, Y); }
    ctx.fillStyle = color; ctx.fillText(s, X, Y);
    if (!st.underline && !st.strike) return;
    const w = ctx.measureText(s).width, x0 = ctx.textAlign === 'center' ? X - w / 2 : ctx.textAlign === 'right' ? X - w : X;
    const top = ctx.textBaseline === 'middle' ? Y - px * 0.5 : Y, t = Math.max(1, Math.round(px / 11));
    const bar = (yy) => { if (lineW) { ctx.fillStyle = 'rgba(27,22,38,.9)'; ctx.fillRect(x0 - lineW / 2, yy - lineW / 2, w + lineW, t + lineW); } ctx.fillStyle = color; ctx.fillRect(x0, yy, w, t); };
    if (st.underline) bar(Math.round(top + px * 0.98));
    if (st.strike) bar(Math.round(top + px * 0.55));
  };
  /** How big some text is in game pixels (font size 1 = the normal size): for fitting a text box around it. */
  F.box = function (name, pid, s, size = 1, style) {
    const f = F.find(name, pid) || F.builtin('Smooth'), ls = String(s || ' ').split('\n');
    if (f.smooth) {
      const c = (F._mc = F._mc || document.createElement('canvas').getContext('2d'));
      c.font = F.smoothFont(80 * size, style);
      return { w: Math.ceil(Math.max(...ls.map((l) => c.measureText(l).width)) / 10), h: Math.ceil(ls.length * 10 * size) };
    }
    const st = F.style(style), lean = st.italic ? slantOf(f.h) : 0;
    return { w: Math.ceil((Math.max(...ls.map((l) => F.measure(f, l, st))) + lean) * size), h: Math.ceil(((ls.length - 1) * F.lineHeight(f) + f.h) * size) };
  };

  // ---------------- a built-in font as a drawing to start from ----------------
  /** A font sprite (one frame per letter) copied from a built-in font, or blank. ink: the color it's drawn in. */
  F.makeDoc = function (fromName, ink = [58, 44, 78, 255], letterCase) {
    const src = fromName ? F.builtin(fromName) : null;
    const cellW = src ? Math.max(8, ...[...src.glyphs.values()].map((g) => g.sw + 2)) : 8;
    const top = 1, h = (src ? src.h : 9) + top + 1;
    const doc = PN.newDoc(cellW, h, F.CHARS.length);
    doc.name = src ? src.name.toLowerCase() + '-font' : 'my-font';
    doc.fps = 4;
    const l = PN.addLayer(doc, 'Letters');
    if (src) {
      const c = document.createElement('canvas'), x = c.getContext('2d');
      c.width = cellW; c.height = h;
      [...F.CHARS].forEach((ch, i) => {
        const g = src.glyphs.get(ch);
        if (!g) return;
        x.clearRect(0, 0, cellW, h);
        x.drawImage(g.img, 1, top);
        const p = x.getImageData(0, 0, cellW, h).data, out = l.cels[i].data;
        for (let k = 0; k < p.length; k += 4) if (p[k + 3] > 0) out.set(ink, k);
        l.cels[i].dirty = true;
      });
    }
    doc.font = F.meta({ base: (src ? src.base : 7) + top, spacing: src ? src.spacing : 1, space: src ? src.space : 3, lineGap: src ? src.lineGap : 2, case: letterCase || (src && src.name !== 'Tiny' ? 'both' : 'upper') });
    return doc;
  };
})();

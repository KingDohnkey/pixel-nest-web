'use strict';
/* Pixel Nest — starter templates for game art.
   Blue/green/pink lines live on a "Guide" layer: you see them while drawing, they never export. */
(function () {
  const U = PN.util;
  const BLUE = [90, 180, 255, 170], GREEN = [110, 210, 120, 170], PINK = [255, 110, 160, 190], GRAY = [150, 140, 170, 90];

  function P(doc, cel, x, y, c) {
    if (x < 0 || y < 0 || x >= doc.w || y >= doc.h) return;
    cel.data.set(c, (y * doc.w + x) * 4);
  }
  const line = (doc, cel, x0, y0, x1, y1, c, dotted) => U.linePts(x0, y0, x1, y1).forEach(([x, y], i) => { if (!dotted || i % 2 === 0) P(doc, cel, x, y, c); });
  const rect = (doc, cel, x0, y0, x1, y1, c, filled) => U.rectPts(x0, y0, x1, y1, filled).forEach(([x, y]) => P(doc, cel, x, y, c));
  const ell = (doc, cel, x0, y0, x1, y1, c, filled) => U.ellipsePts(x0, y0, x1, y1, filled).forEach(([x, y]) => P(doc, cel, x, y, c));
  function map(doc, cel, rows, colors, ox = 0, oy = 0) {
    const cols = {};
    for (const k in colors) cols[k] = U.hexToRgba(colors[k]);
    rows.forEach((r, y) => {
      if (r.length !== rows[0].length) console.warn('template row length mismatch', y, r);
      [...r].forEach((ch, x) => { if (cols[ch]) P(doc, cel, ox + x, oy + y, cols[ch]); });
    });
  }
  const even = (v) => Math.max(2, Math.round(v / 2) * 2);

  function charGuide(doc, cel, opt = {}) {
    const w = doc.w, h = doc.h;
    line(doc, cel, 0, h - 1, w - 1, h - 1, PINK, true); // ground
    const hw = even(w * 0.56), hh = Math.round(h * 0.42), hx = (w - hw) / 2, hy = Math.round(h * 0.06) - (opt.bob || 0);
    rect(doc, cel, hx, hy, hx + hw - 1, hy + hh - 1, BLUE); // head
    line(doc, cel, hx + 1, hy + Math.round(hh * 0.55), hx + hw - 2, hy + Math.round(hh * 0.55), GRAY, true); // eye line
    const bw = even(w * 0.38), bx = (w - bw) / 2, by = hy + hh, bh = Math.round(h * 0.28);
    rect(doc, cel, bx, by, bx + bw - 1, by + bh - 1, GREEN); // body
    line(doc, cel, bx + 1, by + bh, bx + 1, h - 2, GRAY, true); // legs
    line(doc, cel, bx + bw - 2, by + bh, bx + bw - 2, h - 2, GRAY, true);
  }
  function guideLayer(doc, draw) {
    const g = PN.addLayer(doc, 'Guide', { guide: true, locked: true, opacity: 0.8 }, 0);
    g.cels.forEach((cel, f) => draw(cel, f));
    return g;
  }

  const HERO = [
    '................',
    '.....oooooo.....',
    '....ohhhhhho....',
    '...ohhhhhhhho...',
    '...ohssssssho...',
    '...ossessesso...',
    '...oscsssscso...',
    '....osssssso....',
    '...oobbbbbboo...',
    '..osobbbbbboso..',
    '..osobbbbbboso..',
    '....oppppppo....',
    '....oppooppo....',
    '....oppooppo....',
    '...offo..offo...',
    '...oooo..oooo...',
  ];
  const HERO_C = { o: '#3b2a40', h: '#8a4f2e', s: '#f6c7a0', e: '#3b2a40', c: '#f29a9a', b: '#5aa0e0', p: '#3d4a7a', f: '#7a4a32' };
  const POTION = [
    '................',
    '......oooo......',
    '......okko......',
    '......okko......',
    '.....oooooo.....',
    '......oggo......',
    '.....ogggwo.....',
    '....oggggwwo....',
    '...orrrrrrrro...',
    '...orrrrrrwro...',
    '...orrrrrrwro...',
    '...oRrrrrrrro...',
    '...oRRrrrrrro...',
    '....oRRRrrro....',
    '.....oooooo.....',
    '................',
  ];
  const POTION_C = { o: '#3b2a40', k: '#a8744c', g: '#cfeffa', w: '#ffffff', r: '#e85a6b', R: '#a8324a' };

  const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
  function scene(doc) {
    const w = doc.w, h = doc.h;
    const sky = PN.addLayer(doc, 'Sky').cels[0];
    const far = PN.addLayer(doc, 'Far hills').cels[0];
    const near = PN.addLayer(doc, 'Ground').cels[0];
    PN.addLayer(doc, 'Details');
    const stops = ['#6cc4e8', '#9adcf0', '#c9f0f5', '#fff3c4'].map(U.hexToRgba);
    for (let y = 0; y < h; y++) {
      const t = Math.min(0.999, y / (h * 0.75)) * (stops.length - 1);
      const i = Math.floor(t), frac = t - i;
      for (let x = 0; x < w; x++) P(doc, sky, x, y, frac * 16 > BAYER[y & 3][x & 3] + 0.5 ? stops[Math.min(i + 1, stops.length - 1)] : stops[i]);
    }
    ell(doc, sky, Math.round(w * 0.74), Math.round(h * 0.1), Math.round(w * 0.74 + h * 0.16), Math.round(h * 0.26), U.hexToRgba('#ffffff'), true);
    const hill = U.hexToRgba('#8f9fd6'), hillTop = U.hexToRgba('#b4c0ea');
    const grass = U.hexToRgba('#3c8c4f'), grassTop = U.hexToRgba('#7bc96f'), grassMid = U.hexToRgba('#5cae4f');
    for (let x = 0; x < w; x++) {
      const fy = Math.round(h * 0.56 + Math.sin(x * (6 / w) + 0.6) * h * 0.07 + Math.sin(x * (17 / w) + 2) * h * 0.03);
      for (let y = fy; y < h; y++) P(doc, far, x, y, y === fy ? hillTop : hill);
      const ny = Math.round(h * 0.76 + Math.sin(x * (9 / w) + 2.2) * h * 0.04);
      for (let y = ny; y < h; y++) P(doc, near, x, y, y < ny + 2 ? grassTop : y < ny + 5 && (x + y) % 2 ? grassMid : grass);
    }
  }
  function grassTile(doc) {
    const cel = PN.addLayer(doc, 'Grass').cels[0];
    const rnd = U.rng(7), w = doc.w, h = doc.h;
    const base = U.hexToRgba('#5cae4f'), lite = U.hexToRgba('#8fd46a'), dark = U.hexToRgba('#3c8c4f');
    const fl = [U.hexToRgba('#ffffff'), U.hexToRgba('#ffe08a'), U.hexToRgba('#ff9fb5')];
    rect(doc, cel, 0, 0, w - 1, h - 1, base, true);
    for (let i = 0; i < (w * h) / 10; i++) {
      const x = Math.floor(rnd() * w), y = Math.floor(rnd() * h);
      P(doc, cel, x, y, dark);
      P(doc, cel, x, (y + h - 1) % h, lite);
    }
    for (let i = 0; i < 2; i++) P(doc, cel, Math.floor(rnd() * w), Math.floor(rnd() * h), fl[Math.floor(rnd() * 3)]);
  }
  function button(doc) {
    const cel = PN.addLayer(doc, 'Button').cels[0], w = doc.w, h = doc.h;
    const o = U.hexToRgba('#3b2a40'), f = U.hexToRgba('#ff9fb5'), hi = U.hexToRgba('#ffd1dc'), sh = U.hexToRgba('#e0708a');
    rect(doc, cel, 1, 1, w - 2, h - 2, f, true);
    rect(doc, cel, 1, h - 4, w - 2, h - 2, sh, true);
    line(doc, cel, 2, 2, w - 3, 2, hi);
    line(doc, cel, 1, 0, w - 2, 0, o); line(doc, cel, 1, h - 1, w - 2, h - 1, o);
    line(doc, cel, 0, 1, 0, h - 2, o); line(doc, cel, w - 1, 1, w - 1, h - 2, o);
  }
  /** A button picture in one of its looks (normal, hover, pressed, greyed out). dy pushes it down when pressed. */
  function buttonLook(doc, cel, c, dy) {
    const w = doc.w, h = doc.h, o = U.hexToRgba(c.o), f = U.hexToRgba(c.f), hi = U.hexToRgba(c.hi), sh = U.hexToRgba(c.sh);
    rect(doc, cel, 1, 1 + dy, w - 2, h - 2, f, true);
    if (!dy) rect(doc, cel, 1, h - 4, w - 2, h - 2, sh, true);
    line(doc, cel, 2, 2 + dy, w - 3, 2 + dy, hi);
    line(doc, cel, 1, dy, w - 2, dy, o); line(doc, cel, 1, h - 1, w - 2, h - 1, o);
    line(doc, cel, 0, 1 + dy, 0, h - 2, o); line(doc, cel, w - 1, 1 + dy, w - 1, h - 2, o);
  }
  const LOOKS = [
    { o: '#3b2a40', f: '#ff9fb5', hi: '#ffd1dc', sh: '#e0708a' }, // normal
    { o: '#3b2a40', f: '#ffbccc', hi: '#ffe8ee', sh: '#ee8aa2' }, // the mouse is over it
    { o: '#3b2a40', f: '#e8708f', hi: '#f59ab0', sh: '#c95574' }, // pressed
    { o: '#6d6177', f: '#c9bfd1', hi: '#e6e0ea', sh: '#9d8fa8' }, // greyed out (enabled = false)
  ];
  /** A bar: picture 1 empty, picture 2 full. */
  function barLook(doc, cel, full) {
    const w = doc.w, h = doc.h, o = U.hexToRgba('#3b2a40');
    rect(doc, cel, 1, 1, w - 2, h - 2, U.hexToRgba(full ? '#ff5d73' : '#2a2238'), true);
    if (full) { line(doc, cel, 1, 1, w - 2, 1, U.hexToRgba('#ff9fb5')); line(doc, cel, 1, h - 2, w - 2, h - 2, U.hexToRgba('#c43c55')); }
    else line(doc, cel, 1, 1, w - 2, 1, U.hexToRgba('#1b1626'));
    line(doc, cel, 1, 0, w - 2, 0, o); line(doc, cel, 1, h - 1, w - 2, h - 1, o);
    line(doc, cel, 0, 1, 0, h - 2, o); line(doc, cel, w - 1, 1, w - 1, h - 2, o);
  }
  function nineSlice(doc, cel, m) {
    line(doc, cel, m, 0, m, doc.h - 1, BLUE, true); line(doc, cel, doc.w - 1 - m, 0, doc.w - 1 - m, doc.h - 1, BLUE, true);
    line(doc, cel, 0, m, doc.w - 1, m, BLUE, true); line(doc, cel, 0, doc.h - 1 - m, doc.w - 1, doc.h - 1 - m, BLUE, true);
  }

  // ---------------- puppets: a character already split into named parts, with bones ----------------
  // Every part is its own layer, named like its bone, so the Person skeleton pins them all by itself.
  const PART_ORDER = ['arm_back', 'hand_back', 'leg_back', 'foot_back', 'hips', 'body', 'leg_front', 'foot_front', 'head', 'arm_front', 'hand_front'];
  const PUP = { o: '#2b1e33', skin: '#f6c7a0', skinD: '#d99a78', shirt: '#5aa0e0', shirtD: '#3d78b8', pants: '#3d4a7a', pantsD: '#2c3560', shoe: '#7a4a32', shoeD: '#5a3423', hair: '#8a4f2e', hairD: '#6a3a20', cheek: '#f29a9a', face: true };
  // the mannequin: plain greys (back limbs darker) to paint over, no face
  const MANNEQUIN = { o: '#5e4f6c', skin: '#e4dce9', skinD: '#c7bccf', shirt: '#e4dce9', shirtD: '#c7bccf', pants: '#d3c9da', pantsD: '#b3a7be', shoe: '#c7bccf', shoeD: '#a397ae', hair: '#e4dce9', hairD: '#c7bccf', face: false };
  /** Fill one part's pixels: a fat line ("capsule") along a bone, with a 1px outline and a shaded back edge. */
  function capsule(doc, cel, x0, y0, x1, y1, r, fill, shade, outline) {
    const F = U.hexToRgba(fill), Sd = U.hexToRgba(shade), O = U.hexToRgba(outline);
    const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1, L = Math.sqrt(L2);
    for (let y = Math.floor(Math.min(y0, y1) - r - 2); y <= Math.ceil(Math.max(y0, y1) + r + 2); y++)
      for (let x = Math.floor(Math.min(x0, x1) - r - 2); x <= Math.ceil(Math.max(x0, x1) + r + 2); x++) {
        const px = x + 0.5, py = y + 0.5, t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / L2));
        const d = Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
        if (d > r + 1) continue;
        const side = ((px - x0) * -dy + (py - y0) * dx) / L; // which side of the bone: the left (back) side is shaded
        P(doc, cel, x, y, d > r ? O : side > r * 0.3 ? Sd : F);
      }
  }
  function disc(doc, cel, cx, cy, r, outline, colorAt) {
    const O = U.hexToRgba(outline);
    for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++)
      for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d <= r + 1) P(doc, cel, x, y, d > r ? O : U.hexToRgba(colorAt(x + 0.5 - cx, y + 0.5 - cy)));
      }
  }
  /** A side-view character facing right, drawn part by part (each on its own layer) along the Person skeleton's bones. */
  function drawPuppetArt(doc, E, k, cel, C) {
    const seg = (n, r, fill, shade, f0 = 0, f1 = 1) => {
      const [x0, y0, x1, y1] = E[n];
      capsule(doc, cel(n), x0 + (x1 - x0) * f0, y0 + (y1 - y0) * f0, x0 + (x1 - x0) * f1, y0 + (y1 - y0) * f1, r * k, fill, shade, C.o);
    };
    const hand = (n, back) => { const [, , x1, y1] = E[n]; disc(doc, cel(n), x1, y1 - k, 2.6 * k, C.o, (dx) => (back || dx < -1 ? C.skinD : C.skin)); };
    const shoe = (n, back) => { const [, , x1, y1] = E[n]; capsule(doc, cel(n), x1 - 2 * k, y1 - 2.2 * k, x1 + 3.5 * k, y1 - 2.2 * k, 2.2 * k, back ? C.shoeD : C.shoe, C.shoeD, C.o); };
    // back limbs are a shade darker, so the front ones read as nearer
    seg('arm_back', 2.6, C.shirtD, C.shirtD);
    seg('hand_back', 2.1, C.skinD, C.skinD, 0, 0.75); hand('hand_back', true);
    seg('leg_back', 3.2, C.pantsD, C.pantsD);
    seg('foot_back', 2.8, C.pantsD, C.pantsD, 0, 0.8); shoe('foot_back', true);
    seg('hips', 5.2, C.pants, C.pantsD);
    seg('body', 5.6, C.shirt, C.shirtD, -0.05, 0.95);
    seg('leg_front', 3.2, C.pants, C.pantsD);
    seg('foot_front', 2.8, C.pants, C.pantsD, 0, 0.8); shoe('foot_front', false);
    { // head: hair over the top and back, an eye and a cheek looking right
      const [x0, y0, x1, y1] = E.head, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 + 0.5 * k, r = 7.2 * k;
      disc(doc, cel('head'), cx, cy, r, C.o, (dx, dy) => (dy < -r * 0.3 || (dx < -r * 0.35 && dy < r * 0.35) ? (dx < -r * 0.6 ? C.hairD : C.hair) : dx < -r * 0.1 ? C.skinD : C.skin));
      if (C.face) {
        const ex = Math.round(cx + r * 0.45), ey = Math.round(cy);
        for (let i = 0; i < Math.max(2, Math.round(2 * k)); i++) P(doc, cel('head'), ex, ey + i, U.hexToRgba(C.o));
        P(doc, cel('head'), ex - 1, Math.round(cy + r * 0.35), U.hexToRgba(C.cheek));
      }
    }
    seg('arm_front', 2.6, C.shirt, C.shirtD);
    seg('hand_front', 2.1, C.skin, C.skinD, 0, 0.75); hand('hand_front', false);
  }
  /** The hero's turn views: how the head, body and hips look turned towards you (front, and three-quarter for the head). */
  function drawPuppetViews(doc, E, k, cel, C) {
    const O = U.hexToRgba(C.o);
    const [hx0, hy0, hx1, hy1] = E.head, cx = (hx0 + hx1) / 2, cy = (hy0 + hy1) / 2 + 0.5 * k, r = 7.2 * k;
    const eyes = (layer, xs) => { for (const x of xs) for (let i = 0; i < Math.max(2, Math.round(2 * k)); i++) P(doc, cel(layer), Math.round(x), Math.round(cy) + i, O); };
    // front: hair on top and both sides, two eyes, two cheeks
    disc(doc, cel('head_front'), cx, cy, r, C.o, (dx, dy) => (dy < -r * 0.3 || (Math.abs(dx) > r * 0.72 && dy < r * 0.2) ? (dy < -r * 0.7 || Math.abs(dx) > r * 0.85 ? C.hairD : C.hair) : Math.abs(dx) > r * 0.55 ? C.skinD : C.skin));
    eyes('head_front', [cx - r * 0.35, cx + r * 0.3]);
    for (const x of [cx - r * 0.55, cx + r * 0.5]) P(doc, cel('head_front'), Math.round(x), Math.round(cy + r * 0.35), U.hexToRgba(C.cheek));
    // three-quarter: the face has moved round to the right, both eyes showing
    disc(doc, cel('head_3q'), cx, cy, r, C.o, (dx, dy) => (dy < -r * 0.3 || (dx < -r * 0.55 && dy < r * 0.3) ? (dx < -r * 0.7 ? C.hairD : C.hair) : dx < -r * 0.3 ? C.skinD : C.skin));
    eyes('head_3q', [cx + r * 0.05, cx + r * 0.55]);
    P(doc, cel('head_3q'), Math.round(cx - r * 0.12), Math.round(cy + r * 0.35), U.hexToRgba(C.cheek));
    // front body and hips: wider, shaded on both edges
    const wide = (layer, bone, rr, fill, shade, f0, f1) => {
      const [x0, y0, x1, y1] = E[bone], F = U.hexToRgba(fill), Sd = U.hexToRgba(shade);
      const ax = x0 + (x1 - x0) * f0, ay = y0 + (y1 - y0) * f0, bx = x0 + (x1 - x0) * f1, by = y0 + (y1 - y0) * f1, R = rr * k;
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
      for (let y = Math.floor(Math.min(ay, by) - R - 2); y <= Math.ceil(Math.max(ay, by) + R + 2); y++)
        for (let x = Math.floor(Math.min(ax, bx) - R - 2); x <= Math.ceil(Math.max(ax, bx) + R + 2); x++) {
          const t = Math.max(0, Math.min(1, ((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / L2)), d = Math.hypot(x + 0.5 - (ax + t * dx), y + 0.5 - (ay + t * dy));
          if (d <= R + 1) P(doc, cel(layer), x, y, d > R ? O : d > R * 0.7 ? Sd : F);
        }
    };
    wide('body_front', 'body', 7.6, C.shirt, C.shirtD, -0.05, 0.95);
    wide('hips_front', 'hips', 6.6, C.pants, C.pantsD, 0, 1);
  }
  /** A puppet sprite: 11 named part layers, the Person skeleton fitted to the canvas, its 4 starter animations, all pinned. */
  function puppet(N, colors) {
    const RIG = PN.rig, doc = PN.newDoc(N, N, 1);
    const rig = (doc.rig = RIG.empty());
    RIG.applySkeleton(rig, 'humanoid', 64, 64);
    const kFit = RIG.fitSkeleton(rig, { x: N * 0.2, y: N * 0.05, w: N * 0.6, h: N * 0.88 });
    const E = {};
    for (const [id, e] of Object.entries(RIG.ends(rig, RIG.rest(rig)))) E[RIG.bone(rig, id).name] = e;
    const layers = {};
    for (const n of PART_ORDER) layers[n] = PN.addLayer(doc, n);
    drawPuppetArt(doc, E, N / 64, (n) => layers[n].cels[0], colors);
    rig.anims = RIG.starterAnims(rig, 'humanoid', 64 * kFit);
    RIG.autoPin(doc);
    if (colors.face) { // the finished hero can also turn round: front and three-quarter pictures, and a "turn" animation
      const VIEWS = [['head', 'head_3q', 45], ['head', 'head_front', 90], ['body', 'body_front', 90], ['hips', 'hips_front', 90]];
      for (const [base, n] of VIEWS) layers[n] = PN.addLayer(doc, n, { visible: false }, doc.layers.indexOf(layers[base]) + 1); // hidden while drawing: the puppet shows them when it turns
      drawPuppetViews(doc, E, N / 64, (n) => layers[n].cels[0], colors);
      for (const [base, n, at] of VIEWS) { const part = rig.parts.find((q) => q.layer === layers[base].key); (part.views = part.views || []).push({ layer: layers[n].key, at }); }
      const hips = rig.bones.find((b) => b.name === 'hips').id, a = { id: RIG.id('a'), name: 'turn', fps: 12, frames: 36, loop: true, keys: {} };
      for (const [f, v] of [[0, 0], [8, 90], [14, 90], [22, 180], [28, 180]]) RIG.setKey(a, hips, 'turn', f, v);
      rig.anims.push(a);
    }
    return doc;
  }

  // ---------------- the template list ----------------
  function blank(w, h, frames = 1, layerName = 'Layer 1') {
    const doc = PN.newDoc(w, h, frames);
    PN.addLayer(doc, layerName);
    return doc;
  }
  PN.templates = [
    {
      id: 'hero', cat: 'Characters', name: 'Starter Hero', size: '16×16', desc: 'A ready-made little hero to recolor and remix. Great first project!',
      make() { const doc = blank(16, 16, 1, 'Hero'); doc.name = 'hero'; map(doc, doc.layers[0].cels[0], HERO, HERO_C); return { doc, settings: { mirrorX: true } }; },
    },
    {
      id: 'puppetHero', cat: 'Characters', name: 'Puppet Hero', size: '64×64 · bones', desc: 'A finished example puppet: every body part on its own layer, with bones and walk, idle, jump, attack and turn ready. Its head, body and hips have front views, so it can turn round to face you. Open it and click the bone button on the left to see how puppets work.',
      make() { const doc = puppet(64, PUP); doc.name = 'puppet-hero'; return { doc, settings: {} }; },
    },
    {
      id: 'puppet64', cat: 'Characters', name: 'Puppet Mannequin', size: '64×64 · bones', desc: 'Make your own puppet: a grey mannequin with every body part already on its own named layer, with bones. Pick a layer and paint over its grey part: it walks, jumps and attacks by itself.',
      make() { const doc = puppet(64, MANNEQUIN); doc.name = 'puppet'; return { doc, settings: {} }; },
    },
    {
      id: 'puppet128', cat: 'Characters', name: 'Big Puppet Mannequin', size: '128×128 · bones', desc: 'The same mannequin with room for detailed art. Bones keep big characters easy to animate: you draw each part once.',
      make() { const doc = puppet(128, MANNEQUIN); doc.name = 'big-puppet'; return { doc, settings: {} }; },
    },
    {
      id: 'char16', cat: 'Characters', name: 'Tiny Character', size: '16×16', desc: 'Classic tiny sprite with a head/body guide. Mirror drawing is on.',
      make() { const doc = blank(16, 16, 1, 'Character'); doc.name = 'character'; guideLayer(doc, (c) => charGuide(doc, c)); return { doc, settings: { mirrorX: true } }; },
    },
    {
      id: 'char32', cat: 'Characters', name: 'Character', size: '32×32', desc: 'Room for more detail. Blue = head, green = body, pink = ground.',
      make() { const doc = blank(32, 32, 1, 'Character'); doc.name = 'character'; guideLayer(doc, (c) => charGuide(doc, c)); return { doc, settings: { mirrorX: true } }; },
    },
    {
      id: 'char48', cat: 'Characters', name: 'Big Character', size: '48×48', desc: 'Bosses, NPC close-ups and detailed heroes.',
      make() { const doc = blank(48, 48, 1, 'Character'); doc.name = 'big-character'; guideLayer(doc, (c) => charGuide(doc, c)); return { doc, settings: { mirrorX: true } }; },
    },
    {
      id: 'portrait', cat: 'Characters', name: 'Portrait', size: '64×64', desc: 'Dialogue-box face with eye, nose and mouth lines.',
      make() {
        const doc = blank(64, 64, 1, 'Face'); doc.name = 'portrait';
        guideLayer(doc, (c) => {
          ell(doc, c, 16, 8, 47, 47, BLUE);
          line(doc, c, 16, 28, 47, 28, GRAY, true);
          line(doc, c, 26, 36, 37, 36, GRAY, true);
          line(doc, c, 24, 41, 39, 41, PINK, true);
          rect(doc, c, 6, 50, 57, 63, GREEN);
        });
        return { doc, settings: { mirrorX: true } };
      },
    },
    {
      id: 'walk', cat: 'Animation', name: 'Walk Cycle', size: '32×32 · 4 frames', desc: 'Four frames with guides. Onion skin is on so you can see the frame before.',
      make() {
        const doc = blank(32, 32, 4, 'Character'); doc.name = 'walk-cycle';
        guideLayer(doc, (c, f) => {
          charGuide(doc, c, { bob: f % 2 ? 1 : 0 });
          const feet = f % 2 === 0 ? [9, 21] : [14, 16];
          feet.forEach((x) => rect(doc, c, x, 30, x + 2, 31, PINK, true));
        });
        doc.fps = 8;
        return { doc, settings: { onion: true } };
      },
    },
    {
      id: 'idle', cat: 'Animation', name: 'Idle Bounce', size: '32×32 · 4 frames', desc: 'A gentle breathing loop — the easiest animation to start with.',
      make() {
        const doc = blank(32, 32, 4, 'Character'); doc.name = 'idle';
        guideLayer(doc, (c, f) => charGuide(doc, c, { bob: f === 1 || f === 2 ? -1 : 0 }));
        doc.fps = 5;
        return { doc, settings: { onion: true, mirrorX: true } };
      },
    },
    {
      id: 'fx', cat: 'Animation', name: 'Effect / Sparkle', size: '32×32 · 6 frames', desc: 'Explosions, magic, hits and pickups. Starts small, grows, fades.',
      make() {
        const doc = blank(32, 32, 6, 'Effect'); doc.name = 'effect';
        guideLayer(doc, (c, f) => {
          line(doc, c, 15, 0, 15, 31, GRAY, true); line(doc, c, 0, 15, 31, 15, GRAY, true);
          const r = 3 + f * 2.2;
          ell(doc, c, Math.round(15.5 - r), Math.round(15.5 - r), Math.round(15.5 + r), Math.round(15.5 + r), BLUE);
        });
        doc.fps = 12;
        return { doc, settings: { onion: true } };
      },
    },
    {
      id: 'tile16', cat: 'World', name: 'Tile', size: '16×16', desc: 'Tile Mode is on: your tile repeats around itself so you can spot seams.',
      make() { const doc = blank(16, 16, 1, 'Tile'); doc.name = 'tile'; return { doc, settings: { tileMode: true } }; },
    },
    {
      id: 'grass', cat: 'World', name: 'Grass Tile', size: '16×16', desc: 'A seamless starter grass tile to learn from and recolor.',
      make() { const doc = PN.newDoc(16, 16, 1); doc.name = 'grass-tile'; grassTile(doc); return { doc, settings: { tileMode: true } }; },
    },
    {
      id: 'tile32', cat: 'World', name: 'Big Tile', size: '32×32', desc: 'More detailed tiles for walls, floors and terrain.',
      make() { const doc = blank(32, 32, 1, 'Tile'); doc.name = 'tile'; return { doc, settings: { tileMode: true } }; },
    },
    {
      id: 'tileset', cat: 'World', name: 'Tileset Sheet', size: '128×128 · 16px grid', desc: 'An 8×8 grid of 16px tiles — make a whole set in one file.',
      make() {
        const doc = blank(128, 128, 1, 'Tiles'); doc.name = 'tileset';
        guideLayer(doc, (c) => { for (let ty = 0; ty < 8; ty++) for (let tx = 0; tx < 8; tx++) if ((tx + ty) % 2) rect(doc, c, tx * 16, ty * 16, tx * 16 + 15, ty * 16 + 15, [180, 160, 220, 28], true); });
        return { doc, settings: { showTileGrid: true, gridSize: 16 } };
      },
    },
    {
      id: 'bg', cat: 'World', name: 'Background Scene', size: '320×180', desc: 'A starter landscape split into Sky / Hills / Ground layers for parallax.',
      make() { const doc = PN.newDoc(320, 180, 1); doc.name = 'background'; scene(doc); return { doc, settings: {} }; },
    },
    {
      id: 'bgsmall', cat: 'World', name: 'Small Background', size: '160×90', desc: 'Same idea, smaller and quicker to fill in.',
      make() { const doc = PN.newDoc(160, 90, 1); doc.name = 'background'; scene(doc); return { doc, settings: {} }; },
    },
    {
      id: 'item16', cat: 'Items & UI', name: 'Item / Icon', size: '16×16', desc: 'Swords, coins, keys... The dotted box is a safe area that leaves room for an outline.',
      make() { const doc = blank(16, 16, 1, 'Item'); doc.name = 'item'; guideLayer(doc, (c) => rect(doc, c, 1, 1, 14, 14, BLUE)); return { doc, settings: {} }; },
    },
    {
      id: 'potion', cat: 'Items & UI', name: 'Potion', size: '16×16', desc: 'A finished starter item. Try recoloring it with Image › Replace color!',
      make() { const doc = blank(16, 16, 1, 'Potion'); doc.name = 'potion'; map(doc, doc.layers[0].cels[0], POTION, POTION_C); return { doc, settings: { mirrorX: false } }; },
    },
    {
      id: 'icon32', cat: 'Items & UI', name: 'Big Icon', size: '32×32', desc: 'Inventory art, skill icons and achievements.',
      make() { const doc = blank(32, 32, 1, 'Icon'); doc.name = 'icon'; guideLayer(doc, (c) => rect(doc, c, 2, 2, 29, 29, BLUE)); return { doc, settings: {} }; },
    },
    {
      id: 'button', cat: 'Items & UI', name: 'UI Button', size: '48×16', desc: 'A starter button. Blue lines show the 9-slice edges game engines stretch between.',
      make() { const doc = PN.newDoc(48, 16, 1); doc.name = 'button'; guideLayer(doc, (c) => nineSlice(doc, c, 3)); button(doc); return { doc, settings: { slice: [3, 3, 3, 3] } }; },
    },
    {
      id: 'buttonStates', cat: 'Items & UI', name: 'Button with states', size: '48×16 · 4 frames', desc: 'Normal, hover, pressed and greyed out — a Button in the Editor switches between them by itself.',
      make() {
        const doc = PN.newDoc(48, 16, 4); doc.name = 'button'; doc.fps = 4;
        guideLayer(doc, (c) => nineSlice(doc, c, 3));
        const l = PN.addLayer(doc, 'Button');
        l.cels.forEach((cel, f) => buttonLook(doc, cel, LOOKS[f], f === 2 ? 1 : 0));
        return { doc, settings: { slice: [3, 3, 3, 3] } };
      },
    },
    {
      id: 'bar', cat: 'Items & UI', name: 'Bar', size: '64×8 · 2 frames', desc: 'Health, energy, loading. Picture 1 is empty, picture 2 is full: a Bar in the Editor fills between them.',
      make() {
        const doc = PN.newDoc(64, 8, 2); doc.name = 'bar'; doc.fps = 2;
        guideLayer(doc, (c) => nineSlice(doc, c, 2));
        const l = PN.addLayer(doc, 'Bar');
        l.cels.forEach((cel, f) => barLook(doc, cel, f === 1));
        return { doc, settings: { slice: [2, 2, 2, 2] } };
      },
    },
    {
      id: 'panel', cat: 'Items & UI', name: 'UI Panel', size: '48×48', desc: 'Dialog boxes and menus. Keep corners inside the blue 9-slice lines.',
      make() { const doc = blank(48, 48, 1, 'Panel'); doc.name = 'panel'; guideLayer(doc, (c) => nineSlice(doc, c, 6)); return { doc, settings: { slice: [6, 6, 6, 6] } }; },
    },
    // fonts: one frame per letter, copied from a built-in font so you can restyle it (or blank)
    ...[['fontPixel', 'Pixel'], ['fontBold', 'Bold'], ['fontWide', 'Wide'], ['fontTiny', 'Tiny']].map(([id, from]) => ({
      id, cat: 'Fonts', name: from + ' font', size: 'every letter ready', desc: `A copy of the built-in ${from} font. Change any letter: add faces, sparkles, serifs … letters you clear borrow the built-in one.`,
      make() { return { doc: PN.fonts.makeDoc(from), settings: {} }; },
    })),
    { id: 'fontBlank', cat: 'Fonts', name: 'Blank font', size: '8×11 letters', desc: 'Draw your letters yourself: one set of capitals to start (A and a both use it), or switch to capitals and small letters in the Font panel. Letters you haven’t drawn yet use the built-in Pixel font, so text never breaks.', make() { return { doc: PN.fonts.makeDoc(null), settings: {} }; } },
  ];
  PN.templateCats = ['Characters', 'Animation', 'World', 'Items & UI'];
  PN.blankDoc = (w, h, frames) => { const d = blank(w, h, frames); return d; };
})();

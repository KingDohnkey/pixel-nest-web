'use strict';
/* Pixel Nest — the Art studio's helpers for each kind of art.
   Every category draws on the same canvas with the same tools; what changes is the Preview panel:
   characters walk, items sit in an inventory slot, tiles show their seams, backgrounds scroll in
   parallax, UI art stretches and reacts like a real button, effects play once or burst as particles.
   Some categories also get a few tools of their own (9-slice edges for UI, shifting tiles by half …). */
(function () {
  const U = PN.util, S = PN.state, R = PN.render, el = U.el;
  const ico = (n, s = 13) => PN.icon(n, s);
  const toast = (m) => PN.ui.toast(m);

  // ---------------- what each category shows ----------------
  const KINDS = {
    characters: { title: 'Character preview', modes: [['anim', 'Still', 'Your animation, standing still'], ['walk', 'Walking', 'Walks across a little stage and turns around'], ['both', 'Both ways', 'Facing right and left, side by side']] },
    items: { title: 'Item preview', modes: [['sizes', 'Real size', 'How big it really is in a game, next to 2× and 4×'], ['slot', 'In a slot', 'In an inventory bar'], ['pickup', 'Pickup', 'Floating and sparkling, waiting to be picked up']] },
    tiles: { title: 'Tile preview', modes: [['grid', '3 × 3', 'Repeated around itself'], ['ground', 'As ground', 'A strip of ground under the sky'], ['seams', 'Seams', 'Red marks show edges that don’t match the other side']] },
    backgrounds: { title: 'Background preview', modes: [['screen', 'Whole', 'The whole picture'], ['scroll', 'Scrolling', 'Moving sideways, the way a level scrolls: watch for the join'], ['parallax', 'Parallax', 'Each layer slides at its own speed: the bottom layer is the farthest away']] },
    ui: { title: 'UI preview', modes: [['stretch', 'Stretched', 'Stretched like a real menu box: corners stay sharp (9-slice)'], ['button', 'Button', 'Try it: point at it and click. Pictures: 1 normal, 2 hover, 3 pressed, 4 greyed out'], ['bar', 'Bar', 'Filling up: picture 1 is empty, picture 2 is full']] },
    fonts: { title: 'Font preview', modes: [['type', 'Type', 'Type anything below and see it in your font'], ['all', 'Every letter', 'All the letters: faded ones aren’t drawn yet and borrow the built-in Pixel font'], ['sizes', 'Sizes', 'Your words at 1×, 2× and 3×']] },
    effects: { title: 'Effect preview', modes: [['once', 'Plays once', 'Plays through once and is gone, like in a game'], ['burst', 'As particles', 'Lots of them, flying out like a particle effect'], ['loop', 'Looping', 'Over and over']] },
  };
  const GENERIC = { title: 'Preview', modes: [['anim', 'Animated', 'Your animation'], ['grid', '3 × 3', 'Repeated around itself']] };
  const ICONS = { characters: 'characters', items: 'items', tiles: 'tiles', backgrounds: 'backgrounds', ui: 'ui', effects: 'effects', fonts: 'fonts' };

  const St = (PN.studio = {});
  let mode = {};
  try { mode = JSON.parse(localStorage.getItem('pixelnest.previewModes') || '{}') || {}; } catch (e) { mode = {}; }
  let playing = true, cv = null, toolsBox = null, chips = null, built = null;
  const pointer = { x: -1, y: -1, over: false, down: false }; // for trying out buttons in the preview
  St.cat = () => (S.asset && KINDS[S.asset.cat] ? S.asset.cat : null);
  const kind = () => KINDS[St.cat()] || GENERIC;
  const curMode = () => { const k = kind(), m = mode[St.cat() || 'none']; return k.modes.some((x) => x[0] === m) ? m : k.modes[0][0]; };

  // ---------------- the panel ----------------
  St.build = function () {
    const root = document.getElementById('previewPanel');
    if (!root) return;
    root.innerHTML = '';
    const cat = St.cat(), k = kind();
    built = cat;
    const playBtn = el('button', { class: 'btn icon tiny' + (playing ? ' on' : ''), 'data-tip': 'Play the animation in the preview', html: ico('play') });
    playBtn.onclick = () => { playing = !playing; playBtn.classList.toggle('on', playing); St.draw(); };
    const head = el('div', { class: 'panel-title' }, el('span', { class: 'pt-ico', html: ico(cat ? ICONS[cat] : 'eye', 14) }), el('span', null, k.title), el('div', { class: 'spacer' }), playBtn);
    chips = el('div', { class: 'pv-modes' });
    k.modes.forEach(([id, name, tip]) => chips.append(el('button', { class: 'pv-mode' + (curMode() === id ? ' on' : ''), 'data-tip': tip, onclick: () => setMode(id) }, name)));
    cv = el('canvas', { id: 'prevCanvas', width: 260, height: 120 });
    cv.addEventListener('mousemove', (e) => { const r = cv.getBoundingClientRect(); pointer.x = (e.clientX - r.left) * (cv.width / r.width); pointer.y = (e.clientY - r.top) * (cv.height / r.height); pointer.over = true; });
    cv.addEventListener('mouseleave', () => { pointer.over = false; pointer.down = false; });
    cv.addEventListener('mousedown', () => { pointer.down = true; if (curMode() === 'burst') burstNow(); });
    window.addEventListener('mouseup', () => { pointer.down = false; });
    toolsBox = el('div', { class: 'pv-tools' });
    root.append(head, chips, el('div', { class: 'prev-wrap checker' }, cv), toolsBox);
    buildTools();
    St.draw();
  };
  function setMode(id) {
    mode[St.cat() || 'none'] = id;
    try { localStorage.setItem('pixelnest.previewModes', JSON.stringify(mode)); } catch (e) { /* ignore */ }
    [...chips.children].forEach((b, i) => b.classList.toggle('on', kind().modes[i][0] === id));
    parts.length = 0; nextBurst = 0;
    buildTools();
    St.draw();
  }
  /** A different sprite was opened: its category may have changed. */
  St.refresh = function () {
    if (built !== St.cat() || !cv || !cv.isConnected) St.build();
    else { buildTools(); St.draw(); }
  };

  // ---------------- drawing helpers ----------------
  const tmp = document.createElement('canvas'), tctx = tmp.getContext('2d');
  /** One frame of the sprite as a canvas (no guide lines), redone at most once per screen refresh. */
  let cache = { frames: [] }; // emptied at the start of every draw, so edits show right away
  function frameCanvas(f) {
    const d = S.doc;
    if (PN.rigmode && PN.rigmode.on) return cache.rig || (cache.rig = PN.rigmode.frameCanvas()); // a puppet: its animation, playing
    if (!cache.frames[f]) {
      const c = document.createElement('canvas');
      c.width = d.w; c.height = d.h;
      R.composite(c.getContext('2d'), f, { live: f === S.frame });
      cache.frames[f] = c;
    }
    return cache.frames[f];
  }
  const clock = () => performance.now() / 1000;
  /** The frame to show: the animation playing, or the one you're drawing. */
  function animFrame(t) {
    const d = S.doc;
    if (!playing || d.frameCount < 2 || PN.app.playing) return S.frame;
    return Math.floor(t * d.fps) % d.frameCount;
  }
  /** The biggest whole-number zoom that fits (or a fraction for big art). */
  function fit(w, h, W, H) { const s = Math.min(W / w, H / h); return s >= 1 ? Math.floor(s) : s; }
  function sky(c, top = '#bfe6ff', bottom = '#e6f6ff') {
    const g = c.createLinearGradient(0, 0, 0, cv.height);
    g.addColorStop(0, top); g.addColorStop(1, bottom);
    c.fillStyle = g; c.fillRect(0, 0, cv.width, cv.height);
  }
  function tag(c, s, x, y, align = 'center') {
    c.font = '700 10px system-ui'; c.textAlign = align; c.textBaseline = 'top';
    c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,.85)'; c.strokeText(s, x, y);
    c.fillStyle = '#4a3b52'; c.fillText(s, x, y);
    c.textAlign = 'left';
  }
  function shadow(c, x, y, w) { c.fillStyle = 'rgba(40,30,60,.22)'; c.beginPath(); c.ellipse(x, y, Math.max(2, w / 2), Math.max(1, w / 8), 0, 0, Math.PI * 2); c.fill(); }
  function nine(c, img, sl, x, y, W, H, z) {
    const [l, t, r, b] = sl, sw = img.width, sh = img.height, cw = sw - l - r, ch = sh - t - b;
    const L = l * z, T = t * z, Rr = r * z, B = b * z, MW = Math.max(0, W - L - Rr), MH = Math.max(0, H - T - B);
    const P = [[0, 0, l, t, 0, 0, L, T], [l, 0, cw, t, L, 0, MW, T], [sw - r, 0, r, t, L + MW, 0, Rr, T], [0, t, l, ch, 0, T, L, MH], [l, t, cw, ch, L, T, MW, MH], [sw - r, t, r, ch, L + MW, T, Rr, MH], [0, sh - b, l, b, 0, T + MH, L, B], [l, sh - b, cw, b, L, T + MH, MW, B], [sw - r, sh - b, r, b, L + MW, T + MH, Rr, B]];
    for (const p of P) if (p[2] > 0 && p[3] > 0 && p[6] > 0 && p[7] > 0) c.drawImage(img, p[0], p[1], p[2], p[3], Math.round(x + p[4]), Math.round(y + p[5]), Math.round(p[6]), Math.round(p[7]));
  }
  const sliceOf = () => (Array.isArray(S.slice) ? S.slice : null);
  const guessSlice = () => { const d = S.doc, m = Math.max(1, Math.min(8, Math.floor(Math.min(d.w, d.h) / 4))); return [m, m, m, m]; };

  // ---------------- particles for effects ("As particles") ----------------
  const parts = [];
  let nextBurst = 0, lastT = 0, burstZ = 1;
  const FX = { count: [6, 9], life: [0.5, 0.9], speed: [30, 75], dir: -90, spread: 360, gravity: 70, drag: 0.5, size: [1, 1], colors: ['#ffffff'], fade: false, sprite: '__doc', spin: 0, area: 'center', rate: 0, anim: 'life' };
  function burstNow() { PN.fx.spawn(parts, FX, cv.width / 2 / burstZ, cv.height / 2 / burstZ, 0, 0); }

  // ---------------- draw the preview ----------------
  St.draw = function () {
    const d = S.doc;
    if (!cv || !cv.isConnected || !d) return;
    const c = cv.getContext('2d'), W = cv.width, H = cv.height, t = clock(), m = curMode(), cat = St.cat();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.imageSmoothingEnabled = false;
    c.clearRect(0, 0, W, H);
    cache = { frames: [] };
    const f = animFrame(t), img = frameCanvas(f);
    const center = (im, s, yOff = 0) => { const w = im.width * s, h = im.height * s; c.drawImage(im, Math.floor((W - w) / 2), Math.floor((H - h) / 2) + yOff, w, h); };
    if (cat === 'fonts') { drawFont(c, W, H, m); return; }
    if (cat === 'characters') {
      if (m === 'walk') {
        sky(c);
        const s = fit(d.w, d.h, 90, 80), gy = H - 18;
        c.fillStyle = '#7bc96f'; c.fillRect(0, gy, W, 3); c.fillStyle = '#c08552'; c.fillRect(0, gy + 3, W, H);
        c.fillStyle = '#9a6a42'; for (let x = (-(t * 40) % 16 + 16) % 16 - 16; x < W; x += 16) c.fillRect(Math.round(x), gy + 8, 6, 2);
        const w = d.w * s, span = W - w - 12, period = (span / 40) * 2, p = (t % period) / period, goingRight = p < 0.5;
        const x = 6 + (goingRight ? p * 2 : (1 - p) * 2) * span;
        shadow(c, x + w / 2, gy, w * 0.7);
        c.save();
        if (!goingRight) { c.translate(Math.round(x) + w, 0); c.scale(-1, 1); c.drawImage(img, 0, gy - d.h * s, w, d.h * s); } else c.drawImage(img, Math.round(x), gy - d.h * s, w, d.h * s);
        c.restore();
      } else if (m === 'both') {
        const s = fit(d.w, d.h, 110, 96), w = d.w * s, h = d.h * s, y = Math.floor((H - h) / 2) - 4;
        c.drawImage(img, Math.floor(W / 4 - w / 2), y, w, h);
        c.save(); c.translate(Math.floor((3 * W) / 4 + w / 2), y); c.scale(-1, 1); c.drawImage(img, 0, 0, w, h); c.restore();
        tag(c, 'facing right', W / 4, H - 13); tag(c, 'facing left', (3 * W) / 4, H - 13);
      } else center(img, fit(d.w, d.h, W - 8, H - 8));
    } else if (cat === 'items') {
      if (m === 'slot') {
        c.fillStyle = '#2a2238'; c.fillRect(0, 0, W, H);
        const n = 4, s = Math.max(1, fit(d.w, d.h, 48, 48)), box = Math.max(d.w, d.h) * s + 10, gap = 6, x0 = Math.floor((W - (n * box + (n - 1) * gap)) / 2), y0 = Math.floor((H - box) / 2);
        for (let i = 0; i < n; i++) {
          const x = x0 + i * (box + gap), sel = i === 1;
          c.fillStyle = sel ? '#ffd36e' : '#4a3b52'; c.fillRect(x, y0, box, box);
          c.fillStyle = '#3a3050'; c.fillRect(x + 2, y0 + 2, box - 4, box - 4);
          c.fillStyle = 'rgba(255,255,255,.06)'; c.fillRect(x + 2, y0 + 2, box - 4, 3);
          if (i === 1 || i === 2) c.drawImage(img, x + Math.floor((box - d.w * s) / 2), y0 + Math.floor((box - d.h * s) / 2), d.w * s, d.h * s);
        }
        c.font = '800 10px system-ui'; c.fillStyle = '#fff'; c.textAlign = 'right'; c.fillText('3', x0 + 2 * (box + gap) + box - 3, y0 + box - 4); c.textAlign = 'left';
      } else if (m === 'pickup') {
        sky(c, '#cdeec4', '#eaf8e4');
        const s = fit(d.w, d.h, 64, 56), w = d.w * s, h = d.h * s, bob = Math.round(Math.sin(t * 3) * 4), gy = H - 22;
        c.fillStyle = '#9ad77a'; c.fillRect(0, gy, W, H);
        shadow(c, W / 2, gy + 2, w * (0.75 - bob * 0.03));
        c.drawImage(img, Math.floor((W - w) / 2), gy - h - 8 + bob, w, h);
        for (let i = 0; i < 3; i++) { // little twinkles
          const k = (t * 1.3 + i / 3) % 1, a = Math.sin(k * Math.PI), sx = Math.floor(W / 2 + Math.cos(i * 2.1 + 1) * (w / 2 + 10)), sy = Math.floor(gy - h / 2 - 8 + Math.sin(i * 2.7) * (h / 2));
          c.globalAlpha = a; c.fillStyle = '#ffffff'; const r = Math.round(1 + a * 2); c.fillRect(sx - r, sy, 2 * r + 1, 1); c.fillRect(sx, sy - r, 1, 2 * r + 1); c.globalAlpha = 1;
        }
      } else {
        const sizes = [1, 2, 4].filter((k) => d.w * k <= 120 && d.h * k <= H - 20);
        if (!sizes.length) sizes.push(fit(d.w, d.h, W - 8, H - 24));
        const total = sizes.reduce((a, k) => a + d.w * k, 0) + (sizes.length - 1) * 18;
        let x = Math.floor((W - total) / 2);
        const base = H - 18;
        for (const k of sizes) { c.drawImage(img, x, base - d.h * k, d.w * k, d.h * k); tag(c, (k < 1 ? k.toFixed(2) : k) + '×', x + (d.w * k) / 2, base + 3); x += d.w * k + 18; }
      }
    } else if (cat === 'tiles') {
      if (m === 'ground') {
        sky(c);
        const s = Math.max(1, fit(d.w, d.h, 32, 32)), tw = d.w * s, th = d.h * s, rows = Math.max(1, Math.min(3, Math.floor((H * 0.45) / th))), y0 = H - rows * th;
        for (let r = 0; r < rows; r++) for (let x = 0; x < W; x += tw) c.drawImage(img, x, y0 + r * th, tw, th);
      } else if (m === 'seams') {
        const s = fit(d.w * 2, d.h * 2, W - 8, H - 8), tw = d.w * s, th = d.h * s, ox = Math.floor((W - tw * 2) / 2), oy = Math.floor((H - th * 2) / 2);
        for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) c.drawImage(img, ox + x * tw, oy + y * th, tw, th);
        const bad = seams(img);
        c.fillStyle = 'rgba(255,60,90,.9)';
        for (const y of bad.side) { c.fillRect(ox + tw - 1, oy + y * s, 2, s); c.fillRect(ox + tw - 1, oy + th + y * s, 2, s); }
        for (const x of bad.top) { c.fillRect(ox + x * s, oy + th - 1, s, 2); c.fillRect(ox + tw + x * s, oy + th - 1, s, 2); }
        const n = bad.side.length + bad.top.length;
        tag(c, n ? `${n} edge pixel${n > 1 ? 's' : ''} don’t match` : 'Seamless!', W / 2, H - 13);
      } else {
        const s = fit(d.w * 3, d.h * 3, W - 8, H - 8), tw = d.w * s, th = d.h * s, ox = Math.floor((W - tw * 3) / 2), oy = Math.floor((H - th * 3) / 2);
        for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) c.drawImage(img, ox + x * tw, oy + y * th, tw, th);
      }
    } else if (cat === 'backgrounds') {
      const s = fit(d.w, d.h, W, H), w = d.w * s, h = d.h * s, oy = Math.floor((H - h) / 2);
      if (m === 'scroll') {
        const off = (t * 30) % w;
        for (let x = -off; x < W; x += w) c.drawImage(img, Math.round(x), oy, w, h);
        const jx = Math.round(w - off);
        if (jx > 0 && jx < W) { c.fillStyle = '#ff3fa4'; c.fillRect(jx, oy, 1, 4); c.fillRect(jx, oy + h - 4, 1, 4); }
      } else if (m === 'parallax') {
        const ls = d.layers.filter((l) => l.visible && !l.guide);
        ls.forEach((l, i) => {
          const speed = ls.length > 1 ? 6 + (i / (ls.length - 1)) * 40 : 20, off = (t * speed) % w;
          c.globalAlpha = l.opacity;
          const lc = PN.celCanvas(l.cels[f], d.w, d.h);
          for (let x = -off; x < W; x += w) c.drawImage(lc, Math.round(x), oy, w, h);
        });
        c.globalAlpha = 1;
        if (ls.length < 2) tag(c, 'Split it into layers (sky, hills, ground) to see parallax', W / 2, H - 13);
      } else c.drawImage(img, Math.floor((W - w) / 2), oy, w, h);
    } else if (cat === 'ui') {
      const sl = sliceOf() || guessSlice();
      if (m === 'button') {
        sky(c, '#3a3050', '#2a2238');
        const n = d.frameCount, bw = Math.min(W - 40, Math.max(d.w * 2, 120)), z = Math.max(1, Math.min(3, Math.floor((H - 30) / d.h))), bh = d.h * z, bx = Math.floor((W - bw) / 2), by = Math.floor((H - bh) / 2) - 6;
        const over = pointer.over && pointer.x >= bx && pointer.x < bx + bw && pointer.y >= by && pointer.y < by + bh;
        const state = over && pointer.down ? 2 : over ? 1 : 0, fr = Math.min(state, n - 1);
        nine(c, frameCanvas(n > 1 ? fr : S.frame), sl, bx, by, bw, bh, z);
        tag(c, n < 2 ? 'Add pictures 2–4 for hover, pressed and greyed out' : ['normal', 'hover', 'pressed'][state] + (fr !== state ? ' (no picture yet: shows ' + (fr + 1) + ')' : ''), W / 2, H - 14);
      } else if (m === 'bar') {
        sky(c, '#3a3050', '#2a2238');
        const z = Math.max(1, Math.min(3, Math.floor((H - 30) / d.h))), bw = Math.min(W - 24, Math.max(d.w * z, 160)), bh = d.h * z, bx = Math.floor((W - bw) / 2), by = Math.floor((H - bh) / 2) - 6;
        const k = (Math.sin(t * 1.2) + 1) / 2;
        if (d.frameCount >= 2) {
          nine(c, frameCanvas(0), sl, bx, by, bw, bh, z);
          c.save(); c.beginPath(); c.rect(bx, by, Math.round(bw * k), bh); c.clip(); nine(c, frameCanvas(1), sl, bx, by, bw, bh, z); c.restore();
          tag(c, Math.round(k * 100) + '%', W / 2, H - 14);
        } else { nine(c, img, sl, bx, by, bw, bh, z); tag(c, 'A bar needs 2 pictures: empty, then full', W / 2, H - 14); }
      } else {
        const z = Math.max(1, Math.min(2, Math.floor((H - 12) / (d.h * 2)) || 1));
        const boxes = [[8, 8, Math.min(150, W * 0.56), H - 16], [W * 0.56 + 16, 8, W * 0.44 - 24, 44], [W * 0.56 + 16, 60, W * 0.44 - 24, H - 68]];
        for (const [x, y, w, h] of boxes) nine(c, img, sl, Math.round(x), Math.round(y), Math.round(Math.max(w, (sl[0] + sl[2]) * z)), Math.round(Math.max(h, (sl[1] + sl[3]) * z)), z);
        if (!sliceOf()) tag(c, 'Set its 9-slice edges below', W / 2, H - 14);
      }
    } else if (cat === 'effects') {
      sky(c, '#3a3050', '#2a2238');
      const s = fit(d.w, d.h, W - 16, H - 16);
      if (m === 'burst') {
        burstZ = Math.max(1, Math.min(2, s));
        const dt = Math.min(0.05, t - (lastT || t)); lastT = t;
        if (t > nextBurst) { burstNow(); nextBurst = t + 1.4; }
        PN.fx.update(parts, dt);
        const frames = []; for (let i = 0; i < d.frameCount; i++) frames.push(frameCanvas(i));
        PN.fx.draw(c, parts, 0, 0, burstZ, () => ({ frames, fps: d.fps }));
        const blank = frames.every((f) => { const g = f.getContext('2d').getImageData(0, 0, f.width, f.height).data; for (let i = 3; i < g.length; i += 4) if (g[i]) return false; return true; });
        if (blank) tag(c, 'Draw your effect to see it fly', W / 2, H - 14);
      } else if (m === 'once') {
        const len = d.frameCount / d.fps, k = playing ? t % (len + 0.7) : 0, fr = playing ? Math.floor(k * d.fps) : S.frame;
        if (fr < d.frameCount) center(frameCanvas(fr), s);
      } else center(img, s);
    } else if (m === 'grid') {
      const s = fit(d.w * 3, d.h * 3, W - 8, H - 8), tw = d.w * s, th = d.h * s, ox = Math.floor((W - tw * 3) / 2), oy = Math.floor((H - th * 3) / 2);
      for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) c.drawImage(img, ox + x * tw, oy + y * th, tw, th);
    } else center(img, fit(d.w, d.h, W - 8, H - 8));
  };
  /** Edge pixels of a tile that don't match the opposite edge (they show as a seam when tiles repeat). */
  function seams(img) {
    const w = img.width, h = img.height, p = img.getContext('2d').getImageData(0, 0, w, h).data;
    const at = (x, y) => (y * w + x) * 4;
    const differ = (i, j) => Math.abs(p[i + 3] - p[j + 3]) > 100 || (p[i + 3] > 0 && p[j + 3] > 0 && Math.abs(p[i] - p[j]) + Math.abs(p[i + 1] - p[j + 1]) + Math.abs(p[i + 2] - p[j + 2]) > 140);
    const side = [], top = [];
    for (let y = 0; y < h; y++) if (differ(at(w - 1, y), at(0, y))) side.push(y);
    for (let x = 0; x < w; x++) if (differ(at(x, h - 1), at(x, 0))) top.push(x);
    return { side, top };
  }

  // ---------------- fonts: one frame per letter ----------------
  let fontFrames = { uid: null, list: [] }, glyphCells = [], sampleIn = null, sampleColor = localStorage.getItem('pixelnest.fontColor') || '#ffffff';
  PN.on('doc', () => { fontFrames.uid = null; });
  PN.on('history', () => { fontFrames.uid = null; });
  /** The font as it is right now in the editor (only the letter being drawn is redone each time). */
  function liveFont() {
    const d = S.doc;
    if (!d.font) return null;
    if (fontFrames.uid !== d.uid || fontFrames.list.length !== d.frameCount) fontFrames = { uid: d.uid, list: [] };
    for (let f = 0; f < d.frameCount; f++) if (!fontFrames.list[f] || f === S.frame) {
      const c = fontFrames.list[f] || document.createElement('canvas');
      c.width = d.w; c.height = d.h;
      R.composite(c.getContext('2d'), f, { live: f === S.frame });
      fontFrames.list[f] = c;
    }
    const f = PN.fonts.fromFrames(d.name, fontFrames.list, d.font, d.w, d.h);
    f.pid = S.asset && S.asset.projectId; // so its own bold / italic versions can be found
    return f;
  }
  let sampleStyle = localStorage.getItem('pixelnest.fontStyle') || '';
  const sample = () => localStorage.getItem('pixelnest.fontSample') || 'The quick brown fox jumps! 123';
  function drawFont(c, W, H, m) {
    const d = S.doc, F = PN.fonts;
    c.fillStyle = '#3a2c4e'; c.fillRect(0, 0, W, H);
    const f = liveFont();
    if (!f) { tag(c, 'This drawing isn’t a font yet', W / 2, H / 2 - 6); return; }
    const col = sampleColor;
    if (m === 'all') {
      const all = [...d.font.chars].join(' '), z = F.wrap(f, all, (W - 8) / 2).length * F.lineHeight(f) * 2 <= H - 8 ? 2 : 1;
      F.draw(c, f, all, 4, 4, z, col, { width: W - 8, style: sampleStyle });
    } else if (m === 'sizes') {
      let y = 4;
      for (const z of [1, 2, 3]) { F.draw(c, f, sample(), 4, y, z, col, { width: W - 8, style: sampleStyle }); y += (F.wrap(f, sample(), (W - 8) / z, sampleStyle).length * F.lineHeight(f) + 3) * z; }
    } else {
      const lines = (z) => F.wrap(f, sample(), (W - 8) / z, sampleStyle).length * F.lineHeight(f) * z;
      let z = 4; while (z > 1 && lines(z) > H - 8) z--;
      F.draw(c, f, sample(), 4, Math.max(4, Math.floor((H - lines(z)) / 2)), z, col, { width: W - 8, style: sampleStyle });
    }
    // the letter grid follows along
    [...d.font.chars].forEach((ch, i) => {
      const gc = glyphCells[i];
      if (!gc) return;
      if (!F.usesChar(d.font, ch)) return; // hidden: one set of letters
      const g = f.glyphs.get(ch), x = gc.getContext('2d');
      x.clearRect(0, 0, gc.width, gc.height);
      gc.parentNode.classList.toggle('on', i === S.frame);
      gc.parentNode.classList.toggle('missing', !g);
      if (g) { const s = Math.max(1, Math.floor(Math.min(gc.width / Math.max(g.sw, 1), gc.height / d.h))); x.imageSmoothingEnabled = false; x.drawImage(g.img, g.sx, 0, g.sw, d.h, Math.floor((gc.width - g.sw * s) / 2), Math.floor((gc.height - d.h * s) / 2), g.sw * s, d.h * s); }
    });
  }
  function fontTools() {
    const d = S.doc, fm = d.font;
    glyphCells = [];
    if (!fm) { toolsBox.append(el('p', { class: 'pv-help' }, 'This drawing isn’t set up as a font. To make a font, use one of the cards in Art › Fonts: every letter gets its own frame.')); return; }
    const changed = (rebuild) => { S.dirty = true; PN.emit('edited'); fontFrames.uid = null; if (rebuild) buildTools(); St.draw(); };
    const stop = (n) => { n.addEventListener('keydown', (e) => e.stopPropagation()); return n; };
    // try it out
    sampleIn = stop(el('input', { class: 'field', value: sample(), placeholder: 'Type to try your font…', style: { flex: '1', minWidth: '0' } }));
    sampleIn.oninput = () => { localStorage.setItem('pixelnest.fontSample', sampleIn.value); St.draw(); };
    const colIn = el('input', { type: 'color', class: 'fx-color', value: sampleColor, 'data-tip': 'Text color (fonts drawn in one color take the text’s color, like in a game)' });
    colIn.oninput = () => { sampleColor = colIn.value; localStorage.setItem('pixelnest.fontColor', sampleColor); St.draw(); };
    // every letter: click one to draw it
    const grid = el('div', { class: 'pv-glyphs' });
    [...fm.chars].forEach((ch, i) => {
      if (!PN.fonts.usesChar(fm, ch)) return; // one set of letters: the other case isn't drawn
      const gc = el('canvas', { width: 18, height: 22 });
      glyphCells[i] = gc;
      grid.append(el('button', { class: 'pv-glyph' + (i === S.frame ? ' on' : ''), 'data-tip': `Draw “${ch}”`, 'data-ch': ch, onclick: () => PN.ops.gotoFrame(i) }, gc));
    });
    const ch = fm.chars[S.frame] || '';
    const num = (val, min, max, tip, set) => { const n = stop(el('input', { type: 'number', class: 'field pv-num', min, max, value: val, 'data-tip': tip })); n.onchange = () => set(Math.max(min, Math.min(max, Math.round(+n.value || 0)))); return n; };
    const wIn = stop(el('input', { type: 'number', class: 'field pv-num', min: 0, max: d.w, value: (fm.widths || {})[ch] || '', placeholder: 'auto', 'data-tip': 'How wide this letter is. Empty = just as wide as you drew it' }));
    wIn.onchange = () => { fm.widths = fm.widths || {}; const v = Math.round(+wIn.value || 0); if (v > 0) fm.widths[ch] = v; else delete fm.widths[ch]; changed(); };
    const pick = (val, opts, tip, set) => { const s = el('select', { class: 'field small-sel', 'data-tip': tip }, opts.map(([v, t]) => el('option', { value: v }, t))); s.value = val; s.onchange = () => set(s.value); return s; };
    const kern = stop(el('input', { class: 'field', value: Object.entries(fm.kern || {}).map(([p, v]) => p + ' ' + v).join(', '), placeholder: 'AV -1, To -1', style: { flex: '1', minWidth: '0' }, 'data-tip': 'Pairs of letters that sit closer (or further apart): two letters, then how many pixels' }));
    kern.onchange = () => {
      const out = {};
      for (const part of kern.value.split(',')) { const mm = part.trim().match(/^(\S\S)\s*(-?\d+)$/u); if (mm) out[mm[1]] = +mm[2]; }
      fm.kern = out; changed();
    };
    // one set of letters, or capitals and small letters apart
    const caseSel = pick(fm.case || 'both', [['upper', 'One set: capitals (A and a both show your A)'], ['lower', 'One set: small letters (A and a both show your a)'], ['both', 'Capitals and small letters, drawn apart']], 'Most pixel fonts only need one set of letters', (v) => {
      fm.case = v; changed(true);
      if (!PN.fonts.usesChar(fm, fm.chars[S.frame] || 'A')) { const other = fm.chars[S.frame]; PN.ops.gotoFrame(fm.chars.indexOf(v === 'upper' ? other.toUpperCase() : other.toLowerCase())); }
    });
    caseSel.style.flex = '1';
    // B I U S on the sample, and your own bold / italic versions
    const st = PN.fonts.style(sampleStyle);
    const sBtn = (k, txt, css) => el('button', { class: 'btn tiny txt-style' + (st[k] ? ' on' : ''), 'data-tip': 'Try ' + k + ' on the sample', style: css, onclick: () => { st[k] = !st[k]; sampleStyle = PN.fonts.STYLES.filter((x) => st[x]).join(' '); localStorage.setItem('pixelnest.fontStyle', sampleStyle); buildTools(); St.draw(); } }, txt);
    const pid = S.asset && S.asset.projectId;
    const others = PN.fonts.names(pid).filter((n) => n !== 'Smooth' && n.toLowerCase() !== d.name.toLowerCase());
    const version = (k, auto) => pick(fm[k] || '', [['', auto], ...others.map((n) => [n, 'Use my font: ' + n])], 'Make a separate font for it (like “' + d.name + ' ' + (k === 'boldFont' ? 'Bold' : 'Italic') + '”) and pick it here, or leave it automatic', (v) => { fm[k] = v; changed(); });
    if (pid) PN.fonts.loadProject(pid);
    const more = el('details', { class: 'pv-more' }, el('summary', null, 'Spacing, baseline and colors'),
      el('div', { class: 'pv-row' }, el('small', null, 'Between letters'), num(fm.spacing, -4, 16, 'Pixels between letters', (v) => { fm.spacing = v; changed(); }),
        el('small', null, 'Space'), num(fm.space, 0, 32, 'How wide a space is', (v) => { fm.space = v; changed(); })),
      el('div', { class: 'pv-row' }, el('small', null, 'Between lines'), num(fm.lineGap, -4, 32, 'Pixels between lines', (v) => { fm.lineGap = v; changed(); }),
        el('small', null, 'Baseline'), num(fm.base, 1, d.h, 'The line letters sit on (pink on the canvas). Tails of g, p, y hang below it', (v) => { fm.base = v; changed(); R.request(); })),
      el('div', { class: 'pv-row' }, el('small', null, 'Colors'), pick(fm.colors || 'auto', [['auto', 'Automatic'], ['text', 'Text color'], ['mine', 'Keep my colors']], 'Automatic: drawn in one color → the text’s color replaces it; more colors → your colors stay', (v) => { fm.colors = v; changed(); }),
        el('small', null, 'Edge'), pick(fm.edge || 'none', [['none', 'None'], ['shadow', 'Shadow'], ['outline', 'Outline']], 'A dark shadow or outline so the words show on any background', (v) => { fm.edge = v; changed(); })),
      el('div', { class: 'pv-row' }, el('small', null, 'Pairs'), kern));
    const styles = el('details', { class: 'pv-more' }, el('summary', null, 'Bold and italic versions'),
      el('div', { class: 'pv-row' }, el('small', null, 'Bold'), version('boldFont', 'Automatic: thicker letters')),
      el('div', { class: 'pv-row' }, el('small', null, 'Italic'), version('italicFont', 'Automatic: leaning letters')),
      el('p', { class: 'pv-help' }, 'Underline and strike are lines drawn across your letters.'));
    toolsBox.append(
      el('div', { class: 'pv-row' }, caseSel),
      el('div', { class: 'pv-row' }, sampleIn, colIn),
      el('div', { class: 'pv-row' }, sBtn('bold', 'B', { fontWeight: 900 }), sBtn('italic', 'I', { fontStyle: 'italic' }), sBtn('underline', 'U', { textDecoration: 'underline' }), sBtn('strike', 'S', { textDecoration: 'line-through' })),
      grid,
      el('div', { class: 'pv-row' }, el('b', { class: 'small' }, ch ? `Letter “${ch}”` : 'Letter'), el('div', { class: 'spacer' }), el('small', null, 'Width'), wIn),
      more, styles,
      el('p', { class: 'pv-help' }, 'Click a letter to draw it. Faded letters aren’t drawn yet: text borrows the built-in Pixel font for them, so nothing breaks. Use it in code: text("Hi", 4, 4, {font: "' + d.name + '"}).'));
  }
  PN.on('frame', () => { if (St.cat() === 'fonts') buildTools(); });

  /** Image › Add text…: words in any pixel font, pasted onto the drawing in the main color (drag to place). */
  St.textDialog = async function () {
    if (!S.doc) return;
    const F = PN.fonts, pid = S.asset && S.asset.projectId;
    await F.loadProject(pid);
    const names = F.names(pid).filter((n) => n !== 'Smooth');
    const last = localStorage.getItem('pixelnest.textFont');
    const fontIn = el('select', { class: 'field' }, names.map((n) => el('option', { value: n }, n)));
    fontIn.value = names.includes(last) ? last : 'Pixel';
    const textIn = el('textarea', { class: 'field', rows: 2, style: { width: '100%', resize: 'vertical' } }, localStorage.getItem('pixelnest.textWords') || 'Hello!');
    const sizeIn = el('select', { class: 'field' }, [1, 2, 3, 4].map((n) => el('option', { value: n }, n + '×')));
    const edgeIn = el('select', { class: 'field' }, el('option', { value: 'none' }, 'No edge'), el('option', { value: 'shadow' }, 'Shadow'), el('option', { value: 'outline' }, 'Outline'));
    const tst = PN.fonts.style(localStorage.getItem('pixelnest.textStyle') || '');
    const styleOf = () => PN.fonts.STYLES.filter((k) => tst[k]).join(' ');
    const tBtn = (k, txt, css) => { const b = el('button', { class: 'btn tiny txt-style' + (tst[k] ? ' on' : ''), style: css, 'data-tip': k[0].toUpperCase() + k.slice(1) }, txt); b.onclick = () => { tst[k] = !tst[k]; b.classList.toggle('on', tst[k]); draw(); }; return b; };
    const pv = el('canvas', { width: 300, height: 90, class: 'checker', style: { width: '100%', imageRendering: 'pixelated' } });
    const color = `rgba(${S.primary[0]},${S.primary[1]},${S.primary[2]},${S.primary[3] / 255})`;
    const make = () => {
      const f = F.find(fontIn.value, pid) || F.pixel(), z = +sizeIn.value || 1, ls = textIn.value.split(/\n/);
      const parts = ls.map((ln) => (ln ? F.line(f, ln, color, edgeIn.value, styleOf()) : null));
      const w = Math.max(1, ...parts.map((p) => (p ? p.c.width : 1))) * z, lh = F.lineHeight(f) * z, h = Math.max(1, (ls.length - 1) * lh + f.h * z + 2 * z);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const x = c.getContext('2d');
      x.imageSmoothingEnabled = false;
      parts.forEach((p, i) => { if (p) x.drawImage(p.c, 0, i * lh, p.c.width * z, p.c.height * z); });
      return c;
    };
    const draw = () => {
      const c = make(), x = pv.getContext('2d'), s = Math.max(1, Math.min(4, Math.floor(Math.min(pv.width / c.width, pv.height / c.height))));
      x.clearRect(0, 0, pv.width, pv.height); x.imageSmoothingEnabled = false;
      x.drawImage(c, 4, 4, c.width * s, c.height * s);
    };
    [fontIn, sizeIn, edgeIn].forEach((n) => (n.onchange = draw));
    textIn.oninput = draw;
    textIn.addEventListener('keydown', (e) => e.stopPropagation());
    PN.ui.modal({
      title: 'Add text',
      body: el('div', { class: 'col', style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
        textIn, el('div', { class: 'row', style: { display: 'flex', gap: '6px', alignItems: 'center' } }, fontIn, sizeIn, edgeIn, tBtn('bold', 'B', { fontWeight: 900 }), tBtn('italic', 'I', { fontStyle: 'italic' }), tBtn('underline', 'U', { textDecoration: 'underline' }), tBtn('strike', 'S', { textDecoration: 'line-through' })), pv,
        el('p', { class: 'small muted' }, 'It’s drawn in your main color and pasted as a selection: drag it where you want, then press Enter. Make your own fonts in Art › Fonts.')),
      buttons: [{ label: 'Cancel' }, { label: 'Add', primary: true, action: () => {
        localStorage.setItem('pixelnest.textFont', fontIn.value); localStorage.setItem('pixelnest.textWords', textIn.value); localStorage.setItem('pixelnest.textStyle', styleOf());
        const c = make(), cut = Math.min(c.width, PN.MAX_CANVAS), ch = Math.min(c.height, PN.MAX_CANVAS);
        PN.tools.paste({ w: cut, h: ch, data: c.getContext('2d').getImageData(0, 0, cut, ch).data });
      } }],
    });
    setTimeout(() => { draw(); textIn.focus(); textIn.select(); }, 20);
  };

  // ---------------- tools for some categories ----------------
  function buildTools() {
    if (!toolsBox) return;
    toolsBox.innerHTML = '';
    const cat = St.cat();
    if (cat === 'fonts') return fontTools();
    const btn = (icon, text, tip, fn) => el('button', { class: 'btn tiny', html: ico(icon, 12) + `<span>${text}</span>`, 'data-tip': tip, onclick: fn });
    if (cat === 'ui') {
      const sl = sliceOf();
      const nums = ['Left', 'Top', 'Right', 'Bottom'].map((name, i) => {
        const n = el('input', { type: 'number', class: 'field pv-num', min: 0, max: 256, value: sl ? sl[i] : '', placeholder: '–', 'data-tip': name + ' edge, in pixels' });
        n.addEventListener('keydown', (e) => e.stopPropagation());
        n.onchange = () => { const v = Math.max(0, Math.min(256, Math.round(+n.value || 0))); const s2 = (sliceOf() || guessSlice()).slice(); s2[i] = v; setSlice(s2); };
        return el('label', { class: 'pv-numwrap' }, el('small', null, name[0]), n);
      });
      toolsBox.append(
        el('div', { class: 'pv-row' }, el('b', { class: 'small' }, '9-slice edges'), el('div', { class: 'spacer' }),
          el('button', { class: 'btn tiny' + (S.showSlice ? ' on' : ''), 'data-tip': 'Show the edges as blue lines on the canvas', html: ico('grid', 12), onclick: () => { S.showSlice = !S.showSlice; R.request(); buildTools(); } }),
          btn('magic', 'Guess', 'Pick edges from the sprite’s size', () => setSlice(guessSlice()))),
        el('div', { class: 'pv-row' }, ...nums),
        el('p', { class: 'pv-help' }, sl ? 'Corners stay sharp, edges and middle stretch. Objects in the Editor that use this sprite get these edges.' : 'Set how far in the corners go, so menus and buttons can stretch to any size without blurring.'));
    } else if (cat === 'tiles' || cat === 'backgrounds') {
      const both = cat === 'tiles';
      toolsBox.append(el('div', { class: 'pv-row' },
        btn('swap', both ? 'Shift by half' : 'Shift sideways', both ? 'Moves the edges into the middle (wrapping around) so you can paint over the seam. Press again to put it back.' : 'Moves the left and right edges into the middle so you can hide the join when it scrolls. Press again to put it back.', () => shiftHalf(both))),
        el('p', { class: 'pv-help' }, both ? 'Shift, paint over the cross in the middle, shift back: the tile repeats without a seam.' : 'Shift, smooth out the join in the middle, shift back: it scrolls forever without a seam.'));
    } else if (cat === 'items') {
      toolsBox.append(el('div', { class: 'pv-row' },
        btn('rect', 'Add outline', 'A dark outline around the drawing on this layer: items stand out on any background', () => PN.ops.outline(false))));
    } else if (cat === 'characters') {
      toolsBox.append(el('div', { class: 'pv-row' },
        el('button', { class: 'btn tiny' + (S.onion ? ' on' : ''), html: ico('onion', 12) + '<span>Onion skin</span>', 'data-tip': 'See the frames before (pink) and after (blue) while you animate', onclick: () => { S.onion = !S.onion; PN.emit('options'); R.request(); buildTools(); } }),
        el('button', { class: 'btn tiny' + (S.mirrorX ? ' on' : ''), html: ico('mirror', 12) + '<span>Mirror</span>', 'data-tip': 'Draw both halves at once (great for faces and fronts)', onclick: () => { S.mirrorX = !S.mirrorX; PN.emit('options'); R.request(); buildTools(); } })));
    } else if (cat === 'effects') {
      toolsBox.append(el('div', { class: 'pv-row' },
        el('button', { class: 'btn tiny' + (S.onion ? ' on' : ''), html: ico('onion', 12) + '<span>Onion skin</span>', 'data-tip': 'See the frames before and after', onclick: () => { S.onion = !S.onion; PN.emit('options'); R.request(); buildTools(); } })),
        el('p', { class: 'pv-help' }, 'Effects usually grow, then break apart and fade. In the Editor, a particle effect can use this sprite.'));
    }
  }
  function setSlice(sl) {
    const d = S.doc;
    S.slice = sl.map((v, i) => Math.max(0, Math.min(i % 2 ? d.h : d.w, v)));
    S.dirty = true;
    PN.emit('edited');
    R.request();
    buildTools();
    St.draw();
  }
  /** Wrap every layer and frame around by half: left↔right (and top↔bottom for tiles). */
  function shiftHalf(vertical) {
    const d = S.doc, dx = Math.floor(d.w / 2), dy = vertical ? Math.floor(d.h / 2) : 0;
    PN.tools.commitFloating();
    PN.history.pushDoc();
    for (const l of d.layers) {
      if (l.guide) continue;
      for (const cel of l.cels) {
        const src = cel.data, out = new Uint8ClampedArray(src.length);
        for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) {
          const i = (y * d.w + x) * 4, j = (((y + dy) % d.h) * d.w + ((x + dx) % d.w)) * 4;
          out[j] = src[i]; out[j + 1] = src[i + 1]; out[j + 2] = src[i + 2]; out[j + 3] = src[i + 3];
        }
        cel.data = out; cel.dirty = true;
      }
    }
    PN.emit('doc'); PN.emit('pixels'); R.request();
    toast(vertical ? 'Shifted by half: the edges now meet in the middle' : 'Shifted sideways: the join is in the middle now');
  }

  // ---------------- the canvas: 9-slice lines over the drawing ----------------
  St.drawOnCanvas = function (ctx, ox, oy, z) {
    if (St.cat() === 'fonts' && S.doc.font) { // the baseline, and which letter this frame is
      const d = S.doc, by = Math.round(oy + d.font.base * z) + 0.5, ch = d.font.chars[S.frame];
      ctx.save();
      ctx.setLineDash([5, 4]); ctx.strokeStyle = '#ff6fa3'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(ox - 10, by); ctx.lineTo(ox + d.w * z + 10, by); ctx.stroke();
      const both = d.font.case && d.font.case !== 'both' && ch && ch.toLowerCase() !== ch.toUpperCase();
      if (ch) { ctx.font = '800 14px system-ui'; ctx.textBaseline = 'bottom'; ctx.fillStyle = '#ff6fa3'; ctx.fillText(both ? `“${ch.toUpperCase()}” and “${ch.toLowerCase()}”` : `“${ch}”`, ox, oy - 6); }
      ctx.restore();
      return;
    }
    if (!S.showSlice || St.cat() !== 'ui') return;
    const d = S.doc, sl = sliceOf() || guessSlice();
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = '#4aa8ff'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const x of [sl[0], d.w - sl[2]]) { const sx = Math.round(ox + x * z) + 0.5; ctx.moveTo(sx, oy - 8); ctx.lineTo(sx, oy + d.h * z + 8); }
    for (const y of [sl[1], d.h - sl[3]]) { const sy = Math.round(oy + y * z) + 0.5; ctx.moveTo(ox - 8, sy); ctx.lineTo(ox + d.w * z + 8, sy); }
    ctx.stroke();
    ctx.restore();
  };

  // keep moving previews moving (about 30 times a second)
  let lastDraw = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    if (!cv || !cv.isConnected || !S.doc || now - lastDraw < 33) return;
    const m = curMode(), cat = St.cat();
    const moving = (playing && S.doc.frameCount > 1) || (PN.rigmode && PN.rigmode.on) || ['walk', 'pickup', 'scroll', 'parallax', 'burst', 'bar', 'button', 'once'].includes(m) || (cat === 'items' && m === 'pickup');
    if (!moving) return;
    lastDraw = now;
    St.draw();
  }
  requestAnimationFrame(loop);

  // the Preview panel is this now
  PN.panels.buildPreview = St.build;
  PN.panels.drawPreview = () => St.draw();
})();

'use strict';
/* Pixel Nest — the room view in the game editor: draws a room and handles the mouse tools
   (select/move, place objects, paint tiles, erase, rectangle fill, camera, camera zones) and undo. */
(function () {
  const G = PN.game, CH = G.CHUNK;
  const V = (PN.roomView = {
    room: null, zoom: 2, ox: 0, oy: 0,
    tool: 'select', layer: 0,
    sel: null, // { type: 'inst' | 'zone' | 'camera', id }
    brush: null, // { asset, tile, cols, rows } (a stamp of one or more tiles from a tileset)
    placeObj: null,
    showGrid: true, showColl: false, snap: true,
    onChange: () => {}, // the editor listens: selection / room changed
    onHover: () => {},
  });
  let cv, ctx, vw = 0, vh = 0, dpr = 1, raf = 0, spaceDown = false;
  let tilesetVer = 1;
  PN.on('gameSprite', () => { tilesetVer++; V.request(); });
  PN.on('fonts', () => V.request()); // a font made in Art finished loading (or changed)

  V.init = function (canvas) {
    cv = canvas;
    ctx = cv.getContext('2d');
    new ResizeObserver(V.resize).observe(cv.parentElement);
    cv.addEventListener('pointerdown', down);
    cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => { hover = null; V.onHover(null); V.request(); });
    cv.addEventListener('wheel', wheel, { passive: false });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => { if (e.code === 'Space' && PN.app.view === 'engine' && !PN.ui.isTyping()) { if (!spaceDown) { spaceDown = true; cursor(); } e.preventDefault(); } });
    window.addEventListener('keyup', (e) => { if (e.code === 'Space') { spaceDown = false; cursor(); } });
  };
  V.resize = function () {
    if (!cv) return;
    const r = cv.parentElement.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1;
    vw = Math.max(1, Math.floor(r.width)); vh = Math.max(1, Math.floor(r.height));
    cv.width = vw * dpr; cv.height = vh * dpr;
    cv.style.width = vw + 'px'; cv.style.height = vh + 'px';
    V.request();
  };
  V.request = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
  V.setRoom = function (r) {
    V.room = r;
    V.sel = null;
    V.layer = Math.min(V.layer, r ? r.layers.length - 1 : 0);
    if (r) V.fit();
    V.request();
  };
  /** Show the whole room (F), or with near=true the area around the camera (used when a room opens). */
  V.fit = function (near) {
    const r = V.room;
    if (!r || !vw) return;
    let target = { x: 0, y: 0, w: r.w, h: r.h };
    if (near && Math.min((vw - 40) / r.w, (vh - 40) / r.h) < 1) {
      // a big room: start zoomed in around where the game starts, with some of the level around it
      const c = camRect(r), w = Math.min(r.w, c.w * 2.5), h = Math.min(r.h, c.h * 2.5);
      target = { x: Math.max(0, Math.min(r.w - w, c.x + c.w / 2 - w / 2)), y: Math.max(0, Math.min(r.h - h, c.y + c.h / 2 - h / 2)), w, h };
    }
    const z = Math.min((vw - 40) / target.w, (vh - 40) / target.h);
    V.zoom = niceZoom(z);
    V.ox = Math.round(vw / 2 - (target.x + target.w / 2) * V.zoom);
    V.oy = Math.round(vh / 2 - (target.y + target.h / 2) * V.zoom);
    V.request();
    V.onChange('view');
  };
  const ZOOMS = [0.0625, 0.125, 0.25, 0.33, 0.4, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 16];
  function niceZoom(z) { let best = ZOOMS[0]; for (const s of ZOOMS) if (s <= z) best = s; return best; }
  V.zoomBy = function (dir, cx = vw / 2, cy = vh / 2) {
    const i = ZOOMS.indexOf(niceZoom(V.zoom));
    const nz = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + dir))];
    const wx = (cx - V.ox) / V.zoom, wy = (cy - V.oy) / V.zoom;
    V.zoom = nz;
    V.ox = Math.round(cx - wx * nz); V.oy = Math.round(cy - wy * nz);
    V.request();
    V.onChange('view');
  };
  // mouse position inside the canvas, from the canvas's own rectangle (reliable at any screen scaling)
  const sxOf = (e) => e.clientX - cv.getBoundingClientRect().left;
  const syOf = (e) => e.clientY - cv.getBoundingClientRect().top;
  const toWorld = (sx, sy) => ({ x: (sx - V.ox) / V.zoom, y: (sy - V.oy) / V.zoom });
  const snap = (v, g) => Math.round(v / g) * g;
  const floorTo = (v, g) => Math.floor(v / g) * g;

  // ---------------- camera rectangle (where the game starts looking) ----------------
  function camRect(r) {
    const c = r.camera;
    let x = c.x, y = c.y;
    if (c.follow && ['side', 'topdown', 'fighting'].includes(c.template)) {
      const i = r.inst.find((n) => n.obj === c.follow);
      if (i) { x = i.x + i.w / 2 - c.w / 2; y = i.y + i.h / 2 - c.h / 2; }
    }
    if (c.template === 'screens') { x = floorTo(x + c.w / 2, c.w); y = floorTo(y + c.h / 2, c.h); }
    x = Math.max(0, Math.min(r.w - c.w, x)); y = Math.max(0, Math.min(r.h - c.h, y));
    return { x: Math.round(x), y: Math.round(y), w: c.w, h: c.h };
  }
  V.camRect = camRect;

  // ---------------- drawing ----------------
  const chunkCache = new WeakMap();
  function chunkCanvas(r, c) {
    let e = chunkCache.get(c);
    const size = CH * r.grid;
    if (!e) { e = { cv: document.createElement('canvas'), coll: null, ver: 0, grid: 0 }; chunkCache.set(c, e); }
    if (c.dirty || e.ver !== tilesetVer || e.grid !== r.grid) {
      e.cv.width = e.cv.height = size;
      const x = e.cv.getContext('2d');
      x.imageSmoothingEnabled = false;
      x.clearRect(0, 0, size, size);
      for (let i = 0; i < c.length; i++) {
        const v = c[i];
        if (!v) continue;
        const t = G.tileOf(v), asset = r.tilesets[t.ts], sp = G.spriteNow(asset);
        if (!sp || !sp.frames[0]) continue;
        const cols = Math.max(1, Math.floor(sp.w / r.grid));
        const sx = (t.tile % cols) * r.grid, sy = Math.floor(t.tile / cols) * r.grid;
        G.drawTile(x, sp.frames[0], sx, sy, r.grid, (i % CH) * r.grid, Math.floor(i / CH) * r.grid, r.grid, t.rot, t.flip);
      }
      e.coll = null;
      e.ver = tilesetVer; e.grid = r.grid;
      c.dirty = false;
    }
    return e;
  }
  function collCanvas(r, c, e) {
    if (e.coll) return e.coll;
    const cc = document.createElement('canvas');
    cc.width = cc.height = CH * r.grid;
    const x = cc.getContext('2d');
    for (let i = 0; i < c.length; i++) {
      const v = c[i];
      if (!v) continue;
      const t = G.tileOf(v), type = G.tileColl(r.tilesets[t.ts], t.tile), col = G.COLL[type] && G.COLL[type].color;
      if (!col) continue;
      x.fillStyle = col;
      x.globalAlpha = 0.45;
      x.fillRect((i % CH) * r.grid, Math.floor(i / CH) * r.grid, r.grid, r.grid);
      x.globalAlpha = 1;
      x.strokeStyle = col;
      x.strokeRect((i % CH) * r.grid + 0.5, Math.floor(i / CH) * r.grid + 0.5, r.grid - 1, r.grid - 1);
    }
    return (e.coll = cc);
  }
  V.tileChunk = chunkCanvas; // play mode draws tiles from the same cache
  V.collChanged = () => { tilesetVer++; V.request(); };

  function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888'; }

  /** Draw one placed copy. noText: the game draws labels itself, sharper, on top. */
  function drawInst(c, r, inst, ox, oy, z, alpha, frame, noText) {
    const o = G.object(inst.obj);
    const sp = o && G.spriteNow(inst.sprite !== undefined ? inst.sprite : o.sprite); // a playing object can switch sprites
    const X = ox + inst.x * z, Y = oy + inst.y * z, W = inst.w * z, H = inst.h * z;
    const label = inst.label !== undefined ? inst.label : o && o.label;
    const kit = o && o.kit;
    const on = inst.enabled !== false, down = !!(inst.pressed || inst.flash > 0);
    const text = () => {
      if (noText || label === '' || label == null) return;
      const al = (kit === 'label' || kit === 'text') ? (o.align || 'left') : 'center';
      const F = PN.fonts, s = String(label), color = (o && o.textColor) || '#ffffff', size = (o && o.textSize) || 1, style = (o && o.textStyle) || '';
      const TX = al === 'left' ? X + z : al === 'right' ? X + W - z : X + W / 2, TY = Y + H / 2;
      const pf = F.find((o && o.font) || G.data.font || 'Smooth', G.pid);
      if (pf && !pf.smooth) { F.draw(c, pf, s, TX, TY, z * size, color, { align: al, valign: 'middle', style }); return; }
      c.save();
      c.textAlign = al; c.textBaseline = 'middle';
      const ls = s.split(/\n/), p = Math.max(8, Math.round(8 * z * size));
      ls.forEach((ln, i) => F.smoothLine(c, ln, TX, TY + (i - (ls.length - 1) / 2) * 10 * z * size, p, color, style, Math.max(2, 1.5 * z)));
      c.restore();
    };
    c.save();
    if (alpha) c.globalAlpha = alpha;
    const k = Math.max(1, Math.round(z));
    if (!sp || !sp.frames[0]) {
      // UI pieces have a plain look of their own, so they work before you draw any art
      if (kit === 'label' || kit === 'text') { c.restore(); text(); if (!noText && !label) placeholder(c, o, X, Y, W, H); return; }
      if (kit === 'panel') { plainPanel(c, X, Y, W, H, k); c.restore(); text(); return; }
      if (kit === 'bar') { plainBar(c, X, Y, W, H, k, fill(inst), inst.barColor || '#7bd36b'); c.restore(); return; }
      if (o && (o.label || label || kit === 'button')) { plainButton(c, X, Y, W, H, k, inst.hovered || inst.focused, down, on); c.restore(); text(); return; }
      if (noText) { c.restore(); return; } // in the game, things with no picture are invisible (managers, triggers)
      c.restore();
      placeholder(c, o, X, Y, W, H);
      return;
    }
    if (!on && !(o.anim === 'states' && sp.frames.length >= 4)) c.globalAlpha = (alpha || 1) * 0.5; // no "disabled" picture: fade it
    const pic = (f) => sp.frames[f ? f % sp.frames.length : 0];
    if (inst.flip) { c.translate(X + W, Y); c.scale(-1, 1); } else c.translate(X, Y);
    if (kit === 'bar' && sp.frames.length >= 2) {
      // a Bar drawn in Art: picture 1 is empty, picture 2 is full; the full one shows up to how full it is
      paint(c, o, sp, pic(0), W, H, z);
      c.beginPath(); c.rect(0, 0, Math.round(W * fill(inst)), H); c.clip();
      paint(c, o, sp, pic(1), W, H, z);
    } else paint(c, o, sp, pic(frame), W, H, z);
    c.restore();
    text();
  }
  V.drawInst = drawInst;
  /** Background layers (pictures from Art › Backgrounds) in one place: 'back' behind the tiles, 'middle' between
      the tiles and the objects, 'front' in front of everything. Each slides with the camera by its scroll amount
      (1 = with the room, 0 = stays on the screen, between = far away, above 1 = close up), counted from where the
      room's camera starts: so the editor shows them exactly as the game starts. The game and the editor both draw
      with this. camX, camY: where the camera is; vx…vh: the part of the room being drawn; t: seconds (animates). */
  V.drawBacks = function (c, r, place, ox, oy, z, camX, camY, vx, vy, vw, vh, t) {
    const list = r.backs;
    if (!list || !list.length) return;
    let clipped = false;
    for (let i = list.length - 1; i >= 0; i--) { // top of the list draws in front, like tile layers
      const b = list[i];
      if (b.visible === false || (b.place || 'back') !== place) continue;
      const sp = G.spriteNow(b.sprite, b.layer);
      if (!sp || sp.missing || !sp.frames.length) continue;
      if (!clipped) { c.save(); c.beginPath(); c.rect(ox, oy, r.w * z, r.h * z); c.clip(); clipped = true; } // only inside the room
      const k = b.scale || 1, w = sp.w * k, h = sp.h * k;
      const img = sp.frames[sp.frames.length > 1 && t != null ? Math.floor(t * (sp.fps || 8)) % sp.frames.length : 0];
      const fx = b.scrollX == null ? 1 : b.scrollX, fy = b.scrollY == null ? 1 : b.scrollY;
      const x0 = Math.round((b.x || 0) + (camX - r.camera.x) * (1 - fx)), y0 = Math.round((b.y || 0) + (camY - r.camera.y) * (1 - fy));
      // repeating: from the first copy that reaches into view, to the last
      const xa = b.repeatX ? x0 + Math.floor((vx - x0) / w) * w : x0, xb = b.repeatX ? vx + vw : x0;
      const ya = b.repeatY ? y0 + Math.floor((vy - y0) / h) * h : y0, yb = b.repeatY ? vy + vh : y0;
      c.globalAlpha = b.alpha == null ? 1 : b.alpha;
      for (let y = ya; y <= yb; y += h) for (let x = xa; x <= xb; x += w) c.drawImage(img, Math.round(ox + x * z), Math.round(oy + y * z), Math.round(w * z), Math.round(h * z));
      c.globalAlpha = 1;
    }
    if (clipped) c.restore();
  };
  /** How full a bar is, 0 to 1 (the editor shows it three-quarters full). */
  function fill(inst) {
    if (inst.value === undefined) return 0.75;
    const m = +inst.maxValue || 1;
    return Math.max(0, Math.min(1, (+inst.value || 0) / m));
  }
  /** A sprite in its size mode: normal, stretched, repeated or 9-sliced. */
  function paint(c, o, sp, img, W, H, z) {
    const mode = o.mode || 'normal';
    if (mode === 'repeat') {
      c.save(); c.beginPath(); c.rect(0, 0, W, H); c.clip();
      const tw = sp.w * z, th = sp.h * z;
      for (let yy = 0; yy < H; yy += th) for (let xx = 0; xx < W; xx += tw) c.drawImage(img, xx, yy, tw, th);
      c.restore();
    } else if (mode === 'nine') {
      const [l, t, rr, b] = (sp.slice || o.slice || [4, 4, 4, 4]).map((v) => Math.max(0, v)); // edges set in Art win
      const sw = sp.w, sh = sp.h, cw = sw - l - rr, chh = sh - t - b;
      const L = l * z, T = t * z, R = rr * z, B = b * z, MW = Math.max(0, W - L - R), MH = Math.max(0, H - T - B);
      const parts = [
        [0, 0, l, t, 0, 0, L, T], [l, 0, cw, t, L, 0, MW, T], [sw - rr, 0, rr, t, L + MW, 0, R, T],
        [0, t, l, chh, 0, T, L, MH], [l, t, cw, chh, L, T, MW, MH], [sw - rr, t, rr, chh, L + MW, T, R, MH],
        [0, sh - b, l, b, 0, T + MH, L, B], [l, sh - b, cw, b, L, T + MH, MW, B], [sw - rr, sh - b, rr, b, L + MW, T + MH, R, B],
      ];
      for (const p of parts) if (p[2] > 0 && p[3] > 0 && p[6] > 0 && p[7] > 0) c.drawImage(img, p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7]);
    } else if (mode === 'stretch') c.drawImage(img, 0, 0, W, H);
    else c.drawImage(img, 0, 0, sp.w * z, sp.h * z);
  }
  function placeholder(c, o, X, Y, W, H) {
    c.save();
    c.fillStyle = 'rgba(183,156,240,.5)';
    c.fillRect(X, Y, W, H);
    c.strokeStyle = '#7a5fc0'; c.lineWidth = 1;
    c.strokeRect(X + 0.5, Y + 0.5, W - 1, H - 1);
    if (W > 30) { c.fillStyle = '#4a3b52'; c.font = '700 11px system-ui'; c.fillText(o ? o.name : '?', X + 3, Y + 12); }
    c.restore();
  }
  // the built-in looks: chunky pixel boxes in Pixel Nest's colors
  function plainButton(c, X, Y, W, H, k, lit, down, on) {
    const face = !on ? '#b8adc2' : down ? '#e8708f' : lit ? '#ffb3c6' : '#ff8fab';
    const dy = down && on ? k : 0;
    c.fillStyle = '#4a3b52'; c.fillRect(X + k, Y, W - 2 * k, H); c.fillRect(X, Y + k, W, H - 2 * k);
    c.fillStyle = face; c.fillRect(X + k, Y + k + dy, W - 2 * k, H - 3 * k);
    if (!down) { c.fillStyle = on ? '#d9587a' : '#8d8199'; c.fillRect(X + k, Y + H - 2 * k, W - 2 * k, k); }
    c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(X + 2 * k, Y + k + dy, W - 4 * k, k);
  }
  function plainPanel(c, X, Y, W, H, k) {
    c.fillStyle = '#4a3b52'; c.fillRect(X + k, Y, W - 2 * k, H); c.fillRect(X, Y + k, W, H - 2 * k);
    c.fillStyle = '#fff3e3'; c.fillRect(X + k, Y + k, W - 2 * k, H - 2 * k);
    c.fillStyle = '#f2d9c0'; c.fillRect(X + k, Y + H - 3 * k, W - 2 * k, 2 * k); c.fillRect(X + W - 3 * k, Y + k, 2 * k, H - 2 * k);
    c.fillStyle = '#ffffff'; c.fillRect(X + 2 * k, Y + 2 * k, W - 5 * k, k);
  }
  function plainBar(c, X, Y, W, H, k, f, col) {
    c.fillStyle = '#4a3b52'; c.fillRect(X + k, Y, W - 2 * k, H); c.fillRect(X, Y + k, W, H - 2 * k);
    c.fillStyle = '#2a2238'; c.fillRect(X + k, Y + k, W - 2 * k, H - 2 * k);
    const fw = Math.round((W - 2 * k) * f);
    if (fw > 0) {
      c.fillStyle = col; c.fillRect(X + k, Y + k, fw, H - 2 * k);
      c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(X + k, Y + k, fw, k);
      c.fillStyle = 'rgba(0,0,0,.2)'; c.fillRect(X + k, Y + H - 2 * k, fw, k);
    }
  }

  function draw() {
    if (!ctx || !vw) return;
    const r = V.room, z = V.zoom;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = css('--panel-2');
    ctx.fillRect(0, 0, vw, vh);
    if (!r) return;
    const ox = V.ox, oy = V.oy, g = r.grid;
    // room background
    ctx.fillStyle = r.bg || '#bfe6ff';
    ctx.fillRect(ox, oy, r.w * z, r.h * z);
    const a = toWorld(0, 0), b = toWorld(vw, vh), cs = CH * g;
    // background pictures, shown as the game starts (the camera at its box)
    const backs = (place) => V.drawBacks(ctx, r, place, ox, oy, z, r.camera.x, r.camera.y, a.x, a.y, b.x - a.x, b.y - a.y, null);
    backs('back');
    // tiles, chunk by chunk (only the chunks on screen)
    const cx0 = Math.max(0, Math.floor(a.x / cs)), cy0 = Math.max(0, Math.floor(a.y / cs));
    const cx1 = Math.min(Math.ceil(r.w / cs) - 1, Math.floor(b.x / cs)), cy1 = Math.min(Math.ceil(r.h / cs) - 1, Math.floor(b.y / cs));
    const drawLayer = (l, li) => {
      if (!l.visible) return;
      const dim = V.tool !== 'select' && isTileTool() && li !== V.layer;
      if (dim) ctx.globalAlpha = 0.45;
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
        const c = l.chunks[cx + ',' + cy];
        if (!c) continue;
        const e = chunkCanvas(r, c);
        ctx.drawImage(e.cv, ox + cx * cs * z, oy + cy * cs * z, cs * z, cs * z);
        if (V.showColl && l.collide) ctx.drawImage(collCanvas(r, c, e), ox + cx * cs * z, oy + cy * cs * z, cs * z, cs * z);
      }
      ctx.globalAlpha = 1;
    };
    // Decor layers (no collision) behind objects, collision layers too: objects always on top for now
    r.layers.slice().reverse().forEach((l) => drawLayer(l, r.layers.indexOf(l)));
    backs('middle');
    // objects
    const dep = (i) => { const o = G.object(i.obj); return o && o.depth ? +o.depth : 0; }; // "Draw order" set on the object
    const order = r.inst.some((i) => dep(i)) ? r.inst.map((i, k) => [i, k]).sort((a, b) => (dep(a[0]) - dep(b[0])) || (a[1] - b[1])).map((a) => a[0]) : r.inst;
    for (const inst of order) {
      if (inst.x * z + ox > vw || inst.y * z + oy > vh || (inst.x + inst.w) * z + ox < 0 || (inst.y + inst.h) * z + oy < 0) continue;
      const look = PN.looks && PN.looks.of(G.object(inst.obj) || {}); // see-through, tint, outline, glow, size set in the object's Look
      if (look) PN.looks.draw(ctx, inst, ox, oy, z, look, (c, x, y) => drawInst(c, r, inst, x - inst.x * z, y - inst.y * z, z));
      else drawInst(ctx, r, inst, ox, oy, z);
    }
    backs('front');
    // grid
    if (V.showGrid && g * z >= 6) {
      ctx.strokeStyle = 'rgba(74,59,82,.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const gx0 = Math.max(0, floorTo(a.x, g)), gx1 = Math.min(r.w, b.x), gy0 = Math.max(0, floorTo(a.y, g)), gy1 = Math.min(r.h, b.y);
      for (let x = gx0; x <= gx1; x += g) { const sx = Math.round(ox + x * z) + 0.5; ctx.moveTo(sx, Math.max(oy, 0)); ctx.lineTo(sx, Math.min(oy + r.h * z, vh)); }
      for (let y = gy0; y <= gy1; y += g) { const sy = Math.round(oy + y * z) + 0.5; ctx.moveTo(Math.max(ox, 0), sy); ctx.lineTo(Math.min(ox + r.w * z, vw), sy); }
      ctx.stroke();
    }
    // room edge
    ctx.strokeStyle = '#4a3b52'; ctx.lineWidth = 2;
    ctx.strokeRect(ox - 1, oy - 1, r.w * z + 2, r.h * z + 2);
    // camera zones
    ctx.font = '700 11px system-ui';
    for (const zn of r.zones) {
      const sel = V.sel && V.sel.type === 'zone' && V.sel.id === zn.id;
      const X = ox + zn.x * z, Y = oy + zn.y * z, W = zn.w * z, H = zn.h * z;
      ctx.fillStyle = 'rgba(183,156,240,.12)'; ctx.fillRect(X, Y, W, H);
      ctx.setLineDash([6, 4]); ctx.strokeStyle = sel ? '#ff5d73' : '#7a5fc0'; ctx.lineWidth = sel ? 3 : 2;
      ctx.strokeRect(X, Y, W, H); ctx.setLineDash([]);
      label(X, Y, (zn.name || 'Zone') + ' · ' + (G.ZONES[zn.mode] || G.ZONES.lock).name, sel ? '#ff5d73' : '#7a5fc0');
    }
    // camera
    const cam = camRect(r), csel = V.sel && V.sel.type === 'camera';
    {
      const X = ox + cam.x * z, Y = oy + cam.y * z, W = cam.w * z, H = cam.h * z;
      ctx.strokeStyle = csel ? '#ff5d73' : '#ff8c42'; ctx.lineWidth = csel ? 3 : 2;
      ctx.strokeRect(X, Y, W, H);
      const k = Math.min(12, W / 4);
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (const [px, py, dx, dy] of [[X, Y, 1, 1], [X + W, Y, -1, 1], [X, Y + H, 1, -1], [X + W, Y + H, -1, -1]]) { ctx.moveTo(px + dx * k, py); ctx.lineTo(px, py); ctx.lineTo(px, py + dy * k); }
      ctx.stroke();
      label(X, Y + H, 'Camera · ' + (G.CAMERAS[r.camera.template] || {}).name + ` · ${cam.w}×${cam.h}`, csel ? '#ff5d73' : '#ff8c42', true);
    }
    // selection
    // hitboxes: on the selected copy, or on every copy while collision is shown
    ctx.setLineDash([4, 3]); ctx.strokeStyle = '#ff3f5a'; ctx.lineWidth = 1.5;
    for (const i of r.inst) {
      const o = G.object(i.obj), hb = o && o.hitbox;
      if (!hb || !(V.showColl || (V.sel && V.sel.type === 'inst' && V.sel.id === i.id))) continue;
      const hx = i.x + (i.flip ? hb[2] : hb[0]), hy = i.y + hb[1], hw = Math.max(1, i.w - hb[0] - hb[2]), hh = Math.max(1, i.h - hb[1] - hb[3]);
      ctx.strokeRect(ox + hx * z, oy + hy * z, hw * z, hh * z);
    }
    ctx.setLineDash([]);
    if (V.sel && V.sel.type === 'inst') {
      const i = r.inst.find((n) => n.id === V.sel.id);
      if (i) selBox(ox + i.x * z, oy + i.y * z, i.w * z, i.h * z, canResize(i));
    }
    if (alignLines) {
      ctx.strokeStyle = '#ff3fa4'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (const x of alignLines.x) { const sx = Math.round(ox + x * z) + 0.5; ctx.moveTo(sx, oy); ctx.lineTo(sx, oy + r.h * z); }
      for (const y of alignLines.y) { const sy = Math.round(oy + y * z) + 0.5; ctx.moveTo(ox, sy); ctx.lineTo(ox + r.w * z, sy); }
      ctx.stroke();
    }
    if (V.sel && V.sel.type === 'zone') {
      const zn = r.zones.find((n) => n.id === V.sel.id);
      if (zn) selBox(ox + zn.x * z, oy + zn.y * z, zn.w * z, zn.h * z, true);
    }
    // hover previews
    if (hover && !drag) {
      if (isTileTool() && V.tool !== 'rect') {
        const cols = V.tool === 'erase' ? 1 : brushW(), rows = V.tool === 'erase' ? 1 : brushH();
        const X = ox + hover.cx * g * z, Y = oy + hover.cy * g * z;
        if (V.tool === 'brush' && V.brush) { ctx.globalAlpha = 0.6; drawStamp(ctx, r, V.brush, X, Y, z); ctx.globalAlpha = 1; }
        ctx.strokeStyle = V.tool === 'erase' ? '#ff5d73' : '#fff'; ctx.lineWidth = 2;
        ctx.strokeRect(X, Y, cols * g * z, rows * g * z);
      } else if (V.tool === 'place' && V.placeObj) {
        const ghost = placeAt(hover.wx, hover.wy, false);
        if (ghost) drawInst(ctx, r, ghost, ox, oy, z, 0.55);
      }
    }
    if (rectPreview) {
      const p = rectPreview;
      ctx.fillStyle = p.erase ? 'rgba(255,93,115,.25)' : 'rgba(255,255,255,.25)';
      ctx.fillRect(ox + p.x * g * z, oy + p.y * g * z, p.w * g * z, p.h * g * z);
      ctx.strokeStyle = p.erase ? '#ff5d73' : '#fff'; ctx.lineWidth = 2;
      ctx.strokeRect(ox + p.x * g * z, oy + p.y * g * z, p.w * g * z, p.h * g * z);
    }
    if (zonePreview) {
      const p = zonePreview;
      ctx.setLineDash([6, 4]); ctx.strokeStyle = '#7a5fc0'; ctx.lineWidth = 2;
      ctx.strokeRect(ox + p.x * z, oy + p.y * z, p.w * z, p.h * z); ctx.setLineDash([]);
    }
  }
  function label(x, y, text, color, below) {
    ctx.font = '700 11px system-ui';
    const w = ctx.measureText(text).width + 10;
    const yy = below ? y + 2 : y - 18;
    ctx.fillStyle = color;
    ctx.fillRect(x, yy, w, 16);
    ctx.fillStyle = '#fff';
    ctx.fillText(text, x + 5, yy + 12);
  }
  function selBox(x, y, w, h, handles) {
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.strokeRect(x - 1.5, y - 1.5, w + 3, h + 3);
    ctx.strokeStyle = '#ff5d73'; ctx.lineWidth = 1.5; ctx.strokeRect(x - 1.5, y - 1.5, w + 3, h + 3);
    if (!handles) return;
    for (const [hx, hy] of handlePts(x, y, w, h)) { ctx.fillStyle = '#fff'; ctx.fillRect(hx - 4, hy - 4, 8, 8); ctx.strokeStyle = '#ff5d73'; ctx.lineWidth = 1.5; ctx.strokeRect(hx - 4, hy - 4, 8, 8); }
  }
  const handlePts = (x, y, w, h) => [[x, y, 'nw'], [x + w, y, 'ne'], [x, y + h, 'sw'], [x + w, y + h, 'se'], [x + w / 2, y, 'n'], [x + w / 2, y + h, 's'], [x, y + h / 2, 'w'], [x + w, y + h / 2, 'e']];
  function drawStamp(c, r, br, X, Y, z) {
    const sp = G.spriteNow(br.asset);
    if (!sp || !sp.frames[0]) return;
    const g = r.grid, cols = Math.max(1, Math.floor(sp.w / g));
    for (const [dx, dy, ox, oy] of G.stampCells(br.cols, br.rows, br.rot, br.flip).cells) {
      const t = br.tile + oy * cols + ox;
      G.drawTile(c, sp.frames[0], (t % cols) * g, Math.floor(t / cols) * g, g, X + dx * g * z, Y + dy * g * z, g * z, br.rot, br.flip);
    }
  }
  /** How many cells the brush covers, after turning. */
  const brushW = () => (V.brush ? (V.brush.rot & 1 ? V.brush.rows : V.brush.cols) : 1), brushH = () => (V.brush ? (V.brush.rot & 1 ? V.brush.cols : V.brush.rows) : 1);
  /** Turn (+1 clockwise, -1 the other way) or mirror ('x' left-right, 'y' up-down) the brush. */
  V.turnBrush = function (how) {
    const b = V.brush;
    if (!b) return false;
    const rot = b.rot || 0, flip = b.flip || 0;
    if (how === 1 || how === -1) b.rot = (rot + how + 4) & 3;
    else if (how === 'x') { b.rot = (4 - rot) & 3; b.flip = flip ^ 1; }
    else if (how === 'y') { b.rot = (6 - rot) & 3; b.flip = flip ^ 1; }
    else { b.rot = 0; b.flip = 0; }
    V.onChange('brush'); V.request();
    return true;
  };
  const isTileTool = () => ['brush', 'erase', 'rect'].includes(V.tool);
  const canResize = (i) => { const o = G.object(i.obj); return o && o.mode && o.mode !== 'normal'; };

  // ---------------- undo / redo (one history per room) ----------------
  const hist = {};
  const H = () => (hist[V.room.id] = hist[V.room.id] || { undo: [], redo: [] });
  function push(a) { const h = H(); h.undo.push(a); if (h.undo.length > 200) h.undo.shift(); h.redo = []; V.onChange('history'); }
  V.undo = () => { if (!V.room) return false; const a = H().undo.pop(); if (!a) return false; a.undo(); H().redo.push(a); after(); return true; };
  V.redo = () => { if (!V.room) return false; const a = H().redo.pop(); if (!a) return false; a.redo(); H().undo.push(a); after(); return true; };
  V.forget = (id) => { delete hist[id]; };
  V.canUndo = () => !!(V.room && hist[V.room.id] && hist[V.room.id].undo.length);
  V.canRedo = () => !!(V.room && hist[V.room.id] && hist[V.room.id].redo.length);
  function after() { G.touch(V.room.id); V.request(); V.onChange('room'); }
  /** Record a change to placed objects, zones or the camera (small, so a full copy is fine). */
  const snapState = (r) => JSON.stringify({ inst: r.inst, zones: r.zones, camera: r.camera, backs: r.backs });
  const applyState = (r, s) => { const o = JSON.parse(s); r.inst = o.inst; r.zones = o.zones; r.camera = o.camera; r.backs = o.backs || []; };
  V.change = function (fn) {
    const r = V.room, before = snapState(r);
    fn(r);
    const aft = snapState(r);
    if (aft === before) return;
    push({ undo: () => applyState(r, before), redo: () => applyState(r, aft) });
    after();
  };
  // tile strokes remember only the chunks they touched
  let stroke = null;
  function strokeStart() { stroke = { r: V.room, before: new Map() }; }
  function strokeTouch(li, key) {
    if (!stroke || !key) return;
    const id = li + '|' + key;
    if (!stroke.before.has(id)) stroke.before.set(id, null);
  }
  function strokeRemember(li, cx, cy) {
    const id = li + '|' + cx + ',' + cy;
    if (stroke.before.has(id)) return;
    const c = stroke.r.layers[li].chunks[cx + ',' + cy];
    stroke.before.set(id, c ? Int32Array.from(c) : null);
  }
  function strokeEnd() {
    if (!stroke || !stroke.before.size) { stroke = null; return; }
    const r = stroke.r, before = stroke.before, aftr = new Map();
    for (const id of before.keys()) { const [li, k] = id.split('|'); const c = r.layers[li].chunks[k]; aftr.set(id, c ? Int32Array.from(c) : null); }
    const put = (m) => { for (const [id, c] of m) { const [li, k] = id.split('|'); if (c) { const n = Int32Array.from(c); n.dirty = true; r.layers[li].chunks[k] = n; } else delete r.layers[li].chunks[k]; } };
    push({ undo: () => put(before), redo: () => put(aftr) });
    stroke = null;
    G.touch(r.id);
    V.onChange('room');
  }
  function paintCell(cx, cy, v) {
    const r = V.room, li = V.layer, CHk = (n) => Math.floor(n / CH);
    if (cx < 0 || cy < 0) return;
    strokeRemember(li, CHk(cx), CHk(cy));
    strokeTouch(li, G.setTile(r, r.layers[li], cx, cy, v));
  }
  function stampAt(cx, cy, erase) {
    const r = V.room, br = V.brush;
    if (erase || !br) { paintCell(cx, cy, 0); return; }
    const ts = G.tilesetIndex(r, br.asset), sp = G.spriteNow(br.asset), cols = sp ? Math.max(1, Math.floor(sp.w / r.grid)) : 1;
    for (const [dx, dy, ox, oy] of G.stampCells(br.cols, br.rows, br.rot, br.flip).cells) paintCell(cx + dx, cy + dy, G.tileValue(ts, br.tile + oy * cols + ox, br.rot, br.flip));
  }

  // ---------------- mouse ----------------
  let drag = null, hover = null, rectPreview = null, zonePreview = null, alignLines = null;
  function hitInst(wx, wy) {
    const r = V.room;
    for (let i = r.inst.length - 1; i >= 0; i--) { const n = r.inst[i]; if (wx >= n.x && wy >= n.y && wx < n.x + n.w && wy < n.y + n.h) return n; }
    return null;
  }
  function hitEdge(rc, sx, sy, band = 7) {
    const X = V.ox + rc.x * V.zoom, Y = V.oy + rc.y * V.zoom, W = rc.w * V.zoom, Hh = rc.h * V.zoom;
    const inside = sx >= X - band && sy >= Y - band && sx <= X + W + band && sy <= Y + Hh + band;
    const nearEdge = sx < X + band || sy < Y + band || sx > X + W - band || sy > Y + Hh - band;
    return inside && nearEdge;
  }
  function hitHandle(rc, sx, sy) {
    const X = V.ox + rc.x * V.zoom, Y = V.oy + rc.y * V.zoom;
    for (const [hx, hy, k] of handlePts(X, Y, rc.w * V.zoom, rc.h * V.zoom)) if (Math.abs(sx - hx) <= 6 && Math.abs(sy - hy) <= 6) return k;
    return null;
  }
  function selected() {
    const r = V.room, s = V.sel;
    if (!s) return null;
    if (s.type === 'inst') return r.inst.find((n) => n.id === s.id);
    if (s.type === 'zone') return r.zones.find((n) => n.id === s.id);
    return null;
  }
  V.selected = selected;
  function select(type, id) { V.sel = type ? { type, id } : null; V.onChange('select'); V.request(); }
  V.select = select;
  /** A new instance of the chosen object, centred on the mouse and snapped to the grid. */
  function placeAt(wx, wy, free) {
    const r = V.room, o = G.object(V.placeObj);
    if (!o) return null;
    const sp = G.spriteNow(o.sprite);
    const kit = o.kit && PN.lang.KIT[o.kit];
    const w = sp && sp.w ? (kit && o.mode !== 'normal' ? Math.max(sp.w, kit.w) : sp.w) : kit ? kit.w : r.grid;
    const h = sp && sp.h ? (kit && o.mode !== 'normal' ? Math.max(sp.h, kit.h) : sp.h) : kit ? kit.h : r.grid;
    let x = wx - w / 2, y = wy - h / 2;
    if (!free) { x = snap(x, r.grid); y = snap(y, r.grid); }
    return { id: G.newId('i'), obj: o.id, x: Math.round(x), y: Math.round(y), w, h, flip: false };
  }

  function down(e) {
    if (!V.room) return;
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
    const r = V.room, p = toWorld(sxOf(e), syOf(e)), g = r.grid;
    const cx = Math.floor(p.x / g), cy = Math.floor(p.y / g);
    if (e.button === 1 || spaceDown || V.tool === 'hand') { drag = { kind: 'pan', sx: sxOf(e), sy: syOf(e), ox: V.ox, oy: V.oy }; cursor('grabbing'); return; }
    const free = e.altKey || !V.snap; // hold Alt (or turn Snap off) to place things off the grid
    if (V.tool === 'select') {
      const cur = selected();
      if (cur && (V.sel.type === 'zone' || canResize(cur))) {
        const hdl = hitHandle(cur, sxOf(e), syOf(e));
        if (hdl) { drag = { kind: 'resize', hdl, start: { ...cur }, p, before: snapState(r) }; return; }
      }
      const n = hitInst(p.x, p.y);
      if (n) { select('inst', n.id); drag = { kind: 'move', target: n, start: { x: n.x, y: n.y }, p, before: snapState(r), free, copy: e.ctrlKey }; return; }
      for (let i = r.zones.length - 1; i >= 0; i--) {
        const zn = r.zones[i];
        if (hitEdge(zn, sxOf(e), syOf(e)) || labelHit(zn, sxOf(e), syOf(e))) { select('zone', zn.id); drag = { kind: 'move', target: zn, start: { x: zn.x, y: zn.y }, p, before: snapState(r), free }; return; }
      }
      const cam = camRect(r);
      if (hitEdge(cam, sxOf(e), syOf(e), 9)) { select('camera'); startCamDrag(p, free); return; }
      select(null);
      drag = { kind: 'pan', sx: sxOf(e), sy: syOf(e), ox: V.ox, oy: V.oy }; // dragging empty space pans
      cursor('grabbing');
      return;
    }
    if (V.tool === 'text') { // click a text to edit it, or empty space to write a new one
      const n = hitInst(p.x, p.y), o = n && G.object(n.obj);
      if (V.onTextTool) V.onTextTool(o && ['text', 'label', 'button'].includes(o.kit) ? n : null, p);
      return;
    }
    if (V.tool === 'place') {
      if (e.button === 2) { const n = hitInst(p.x, p.y); if (n) V.change((rr) => { rr.inst = rr.inst.filter((x) => x !== n); }); return; }
      const before = snapState(r);
      const n = placeAt(p.x, p.y, free);
      if (!n) return PN.ui.toast('Pick an object in the explorer first');
      r.inst.push(n);
      drag = { kind: 'place', before, last: n.x + ',' + n.y, free };
      select('inst', n.id);
      return;
    }
    if (V.tool === 'brush' || V.tool === 'erase') {
      if (e.altKey && V.tool === 'brush') { pickTile(cx, cy); return; }
      if (!r.layers[V.layer]) return;
      if (V.tool === 'brush' && !V.brush && e.button !== 2) return PN.ui.toast('Pick a tile on the right first');
      strokeStart();
      const erase = V.tool === 'erase' || e.button === 2;
      stampAt(cx, cy, erase);
      drag = { kind: 'paint', erase, last: [cx, cy] };
      V.request();
      return;
    }
    if (V.tool === 'rect') {
      if (V.tool === 'rect' && !V.brush && e.button !== 2) return PN.ui.toast('Pick a tile on the right first');
      drag = { kind: 'rect', c0: [cx, cy], erase: e.button === 2 };
      rectPreview = { x: cx, y: cy, w: 1, h: 1, erase: drag.erase };
      V.request();
      return;
    }
    if (V.tool === 'camera') { select('camera'); startCamDrag(p, free); return; }
    if (V.tool === 'zone') {
      for (let i = r.zones.length - 1; i >= 0; i--) {
        const zn = r.zones[i];
        if (hitEdge(zn, sxOf(e), syOf(e)) || labelHit(zn, sxOf(e), syOf(e))) { select('zone', zn.id); drag = { kind: 'move', target: zn, start: { x: zn.x, y: zn.y }, p, before: snapState(r), free }; return; }
      }
      drag = { kind: 'zone', p0: p, free };
      zonePreview = { x: p.x, y: p.y, w: 0, h: 0 };
    }
  }
  function labelHit(zn, sx, sy) {
    const X = V.ox + zn.x * V.zoom, Y = V.oy + zn.y * V.zoom;
    return sx >= X && sx <= X + 140 && sy >= Y - 18 && sy <= Y;
  }
  function startCamDrag(p, free) {
    const r = V.room, cam = camRect(r);
    drag = { kind: 'camera', p, start: { x: cam.x, y: cam.y }, before: snapState(r), free };
  }
  function move(e) {
    if (!V.room) return;
    const r = V.room, p = toWorld(sxOf(e), syOf(e)), g = r.grid;
    const cx = Math.floor(p.x / g), cy = Math.floor(p.y / g);
    hover = { wx: p.x, wy: p.y, cx, cy };
    V.onHover(hover);
    if (!drag) { hoverCursor(e, p); V.request(); return; }
    const free = e.altKey || !V.snap || drag.free;
    if (drag.kind === 'pan') { V.ox = drag.ox + sxOf(e) - drag.sx; V.oy = drag.oy + syOf(e) - drag.sy; V.request(); return; }
    if (drag.kind === 'move') {
      const t = drag.target;
      let nx = drag.start.x + (p.x - drag.p.x), ny = drag.start.y + (p.y - drag.p.y);
      alignLines = null;
      if (!free) {
        const rx = nx, ry = ny;
        nx = snap(nx, g); ny = snap(ny, g);
        if (V.sel && V.sel.type === 'inst') [nx, ny] = align(t, rx, ry, nx, ny);
      }
      t.x = Math.round(nx); t.y = Math.round(ny);
      drag.moved = true;
    } else if (drag.kind === 'resize') {
      const t = selected(), s = drag.start, k = drag.hdl;
      let x0 = s.x, y0 = s.y, x1 = s.x + s.w, y1 = s.y + s.h;
      let px = p.x, py = p.y;
      if (!free) { px = snap(px, g); py = snap(py, g); }
      if (k.includes('w')) x0 = Math.min(px, x1 - 1);
      if (k.includes('e')) x1 = Math.max(px, x0 + 1);
      if (k.includes('n')) y0 = Math.min(py, y1 - 1);
      if (k.includes('s')) y1 = Math.max(py, y0 + 1);
      Object.assign(t, { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) });
    } else if (drag.kind === 'place') {
      const n = placeAt(p.x, p.y, free);
      const key = n.x + ',' + n.y;
      if (key !== drag.last && !r.inst.some((i) => i.obj === n.obj && Math.abs(i.x - n.x) < n.w && Math.abs(i.y - n.y) < n.h)) { r.inst.push(n); drag.last = key; select('inst', n.id); }
    } else if (drag.kind === 'paint') {
      const [lx, ly] = drag.last;
      const step = V.brush && !drag.erase ? Math.max(brushW(), brushH()) : 1;
      if (step === 1) for (const [x, y] of PN.util.linePts(lx, ly, cx, cy)) stampAt(x, y, drag.erase);
      else if (Math.abs(cx - lx) >= brushW() || Math.abs(cy - ly) >= brushH()) stampAt(cx, cy, false);
      else { V.request(); return; }
      drag.last = [cx, cy];
    } else if (drag.kind === 'rect') {
      const [x0, y0] = drag.c0;
      rectPreview = { x: Math.min(x0, cx), y: Math.min(y0, cy), w: Math.abs(cx - x0) + 1, h: Math.abs(cy - y0) + 1, erase: drag.erase };
    } else if (drag.kind === 'camera') {
      let nx = drag.start.x + (p.x - drag.p.x), ny = drag.start.y + (p.y - drag.p.y);
      const on = r.camera.snap && !free;
      if (on) { nx = snap(nx, g); ny = snap(ny, g); }
      // snapped, the farthest it goes is the last tile line that keeps it inside the room
      const mx = r.w - r.camera.w, my = r.h - r.camera.h;
      r.camera.x = Math.round(Math.max(0, Math.min(on ? Math.floor(mx / g) * g : mx, nx)));
      r.camera.y = Math.round(Math.max(0, Math.min(on ? Math.floor(my / g) * g : my, ny)));
      if (r.camera.follow && ['side', 'topdown', 'fighting'].includes(r.camera.template) && !drag.told) { drag.told = true; PN.ui.toast('This camera follows the player: move the player to move where it starts'); }
    } else if (drag.kind === 'zone') {
      let x0 = drag.p0.x, y0 = drag.p0.y, x1 = p.x, y1 = p.y;
      if (r.camera.snap && !free) { x0 = snap(x0, g); y0 = snap(y0, g); x1 = snap(x1, g); y1 = snap(y1, g); }
      zonePreview = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
    }
    V.request();
    if (drag.kind !== 'paint' && drag.kind !== 'rect' && drag.kind !== 'zone') V.onChange('live');
  }
  /** Line a moved copy up with the room's middle or other copies' edges and middles when it comes close. */
  function align(t, rx, ry, nx, ny) {
    const r = V.room, near = 6 / V.zoom, lines = { x: [], y: [] };
    const xs = [r.w / 2], ys = [r.h / 2];
    for (const o of r.inst) if (o !== t) { xs.push(o.x, o.x + o.w / 2, o.x + o.w); ys.push(o.y, o.y + o.h / 2, o.y + o.h); }
    const pick = (raw, size, cands, out) => {
      let best = null;
      for (const c of cands) for (const k of [0, 0.5, 1]) {
        const d = Math.abs(raw + size * k - c);
        if (d <= near && (!best || d < best.d)) best = { d, v: c - size * k, line: c };
      }
      if (!best) return null;
      out.push(best.line);
      return best.v;
    };
    const ax = pick(rx, t.w, xs, lines.x), ay = pick(ry, t.h, ys, lines.y);
    if (ax != null) nx = ax;
    if (ay != null) ny = ay;
    alignLines = lines.x.length || lines.y.length ? lines : null;
    return [nx, ny];
  }
  function up(e) {
    alignLines = null;
    if (!drag) return;
    const r = V.room, d = drag;
    drag = null;
    cursor();
    if (d.kind === 'paint') strokeEnd();
    else if (d.kind === 'rect' && rectPreview) {
      const p = rectPreview;
      rectPreview = null;
      strokeStart();
      const bw = d.erase || !V.brush ? 1 : brushW(), bh = d.erase || !V.brush ? 1 : brushH();
      for (let y = p.y; y < p.y + p.h; y += bh) for (let x = p.x; x < p.x + p.w; x += bw) stampAt(x, y, d.erase);
      strokeEnd();
    } else if (d.kind === 'zone' && zonePreview) {
      const p = zonePreview;
      zonePreview = null;
      if (p.w >= 8 && p.h >= 8) {
        const zn = { id: G.newId('z'), name: 'Zone ' + (r.zones.length + 1), x: Math.round(p.x), y: Math.round(p.y), w: Math.round(p.w), h: Math.round(p.h), mode: 'lock', zoom: 1 };
        V.change((rr) => rr.zones.push(zn));
        select('zone', zn.id);
      }
    } else if (d.kind === 'move' && d.copy && d.moved) {
      // Ctrl+drag leaves a copy behind
      const t = d.target, copy = Object.assign({}, t, { id: G.newId('i'), x: d.start.x, y: d.start.y });
      r.inst.splice(r.inst.indexOf(t), 0, copy);
      record(d.before);
    } else if (d.before) record(d.before);
    V.request();
    V.onChange('room');
  }
  function record(before) {
    const r = V.room, aft = snapState(r);
    if (aft === before) return;
    push({ undo: () => applyState(r, before), redo: () => applyState(r, aft) });
    G.touch(r.id);
  }
  function pickTile(cx, cy) {
    const r = V.room;
    for (let li = 0; li < r.layers.length; li++) {
      const v = G.getTile(r.layers[li], cx, cy);
      if (v) { const t = G.tileOf(v); V.brush = { asset: r.tilesets[t.ts], tile: t.tile, cols: 1, rows: 1, rot: t.rot, flip: t.flip }; V.layer = li; V.onChange('brush'); return; }
    }
  }
  function wheel(e) {
    e.preventDefault();
    // a mouse wheel zooms (like the sprite editor); trackpads and Shift+wheel scroll
    if (e.ctrlKey || (!e.shiftKey && e.deltaX === 0 && (e.deltaMode || Math.abs(e.deltaY) >= 50))) { V.zoomBy(e.deltaY < 0 ? 1 : -1, sxOf(e), syOf(e)); return; }
    V.ox -= e.shiftKey ? e.deltaY : e.deltaX;
    V.oy -= e.shiftKey ? 0 : e.deltaY;
    V.request();
  }
  function hoverCursor(e, p) {
    if (spaceDown) return cursor('grab');
    if (V.tool === 'select') {
      const cur = selected();
      if (cur && (V.sel.type === 'zone' || canResize(cur))) {
        const h = hitHandle(cur, sxOf(e), syOf(e));
        if (h) return cursor(({ n: 'ns', s: 'ns', e: 'ew', w: 'ew', nw: 'nwse', se: 'nwse', ne: 'nesw', sw: 'nesw' })[h] + '-resize');
      }
      if (hitInst(p.x, p.y)) return cursor('move');
      if (hitEdge(camRect(V.room), sxOf(e), syOf(e), 9)) return cursor('move');
      return cursor('default');
    }
    cursor();
  }
  function cursor(c) {
    if (!cv) return;
    if (c) { cv.style.cursor = c; return; }
    cv.style.cursor = spaceDown || V.tool === 'hand' ? 'grab' : ({ select: 'default', place: 'copy', camera: 'move', text: 'text' })[V.tool] || 'crosshair';
  }
  V.cursor = cursor;

  // ---------------- keyboard actions (called by the editor) ----------------
  V.deleteSelection = function () {
    const s = V.sel;
    if (!s || s.type === 'camera') return false;
    V.change((r) => { if (s.type === 'inst') r.inst = r.inst.filter((n) => n.id !== s.id); else r.zones = r.zones.filter((n) => n.id !== s.id); });
    select(null);
    return true;
  };
  V.duplicate = function () {
    const t = selected();
    if (!t || V.sel.type !== 'inst') return false;
    const copy = Object.assign({}, t, { id: G.newId('i'), x: t.x + V.room.grid, y: t.y });
    V.change((r) => r.inst.push(copy));
    select('inst', copy.id);
    return true;
  };
  V.nudge = function (dx, dy, big) {
    const t = selected(), s = big ? V.room.grid : 1;
    if (t) { V.change(() => { t.x += dx * s; t.y += dy * s; }); return true; }
    if (V.sel && V.sel.type === 'camera') { V.change((r) => { r.camera.x = Math.max(0, r.camera.x + dx * s); r.camera.y = Math.max(0, r.camera.y + dy * s); }); return true; }
    return false;
  };
  V.setTool = function (t) { V.tool = t; cursor(); V.request(); V.onChange('tool'); };
  /** Center the view on something (used by search and the explorer). */
  V.centerOn = function (x, y) { V.ox = Math.round(vw / 2 - x * V.zoom); V.oy = Math.round(vh / 2 - y * V.zoom); V.request(); };
})();

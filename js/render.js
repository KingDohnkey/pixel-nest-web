'use strict';
/* Pixel Nest — drawing the canvas view (zoom, pan, grid, onion skin, tile mode, previews) */
(function () {
  const U = PN.util, S = PN.state;
  const R = (PN.render = {});
  let cv, ctx, dpr = 1, vw = 0, vh = 0, pending = false, checker = null;
  const comp = document.createElement('canvas'), compCtx = comp.getContext('2d');
  const tmp = document.createElement('canvas'), tmpCtx = tmp.getContext('2d');
  R.ov = { data: null, canvas: document.createElement('canvas'), active: false, dirty: false };
  R.hover = null;
  R.ants = 0;
  R.colors = {};
  R.afterDraw = [];

  R.init = function (canvas) {
    cv = canvas;
    ctx = cv.getContext('2d');
    new ResizeObserver(() => R.resize()).observe(cv.parentElement);
    R.resize();
    R.setTheme();
    setInterval(() => { if (S.selection) { R.ants = (R.ants + 1) % 8; R.request(); } }, 110);
  };
  R.setTheme = function () {
    const cs = getComputedStyle(document.documentElement);
    const v = (n) => cs.getPropertyValue(n).trim();
    R.colors = {
      canvasBg: v('--canvas-bg'), check1: v('--check-1'), check2: v('--check-2'),
      grid: v('--grid'), gridStrong: v('--grid-strong'), border: v('--border-strong'),
      accent: v('--accent'), cursor: v('--ink'),
    };
    const p = document.createElement('canvas');
    p.width = p.height = 16;
    const x = p.getContext('2d');
    x.fillStyle = R.colors.check1; x.fillRect(0, 0, 16, 16);
    x.fillStyle = R.colors.check2; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8);
    checker = ctx ? ctx.createPattern(p, 'repeat') : null;
    R.request();
  };
  R.resize = function () {
    const p = cv.parentElement;
    dpr = window.devicePixelRatio || 1;
    const first = !vw;
    vw = p.clientWidth; vh = p.clientHeight;
    cv.width = Math.max(1, Math.round(vw * dpr));
    cv.height = Math.max(1, Math.round(vh * dpr));
    cv.style.width = vw + 'px';
    cv.style.height = vh + 'px';
    if (first && S.doc) R.fit();
    R.request();
  };
  R.viewSize = () => ({ w: vw, h: vh });
  R.request = function () {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; draw(); });
  };
  R.ensureSize = function () {
    const d = S.doc;
    for (const c of [comp, tmp, R.ov.canvas]) if (c.width !== d.w || c.height !== d.h) { c.width = d.w; c.height = d.h; }
    if (!R.ov.data || R.ov.data.length !== d.w * d.h * 4) R.ov.data = new Uint8ClampedArray(d.w * d.h * 4);
  };
  R.clearOverlay = function () { R.ov.data.fill(0); R.ov.dirty = true; };

  /** Composite one frame of a doc into a 2D context the size of the doc. */
  R.composite = function (c2, frame, opts = {}) {
    const d = opts.doc || S.doc;
    c2.clearRect(0, 0, d.w, d.h);
    c2.imageSmoothingEnabled = false;
    d.layers.forEach((l, i) => {
      if (!l.visible) return;
      if (l.guide && (!opts.guides || (opts.live && l.name === 'Guide' && S.guides === false))) return;
      c2.globalAlpha = l.opacity;
      c2.drawImage(PN.celCanvas(l.cels[frame], d.w, d.h), 0, 0);
      if (opts.live && i === S.layer && frame === S.frame) {
        c2.globalAlpha = 1;
        if (R.ov.active) {
          if (R.ov.dirty) { R.ov.canvas.getContext('2d').putImageData(new ImageData(R.ov.data, d.w, d.h), 0, 0); R.ov.dirty = false; }
          c2.drawImage(R.ov.canvas, 0, 0);
        }
        const f = S.floating;
        if (f) c2.drawImage(f.canvas, f.x, f.y);
      }
    });
    c2.globalAlpha = 1;
  };

  function drawChecker(x, y, w, h) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = checker || R.colors.check1;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  function draw() {
    if (!ctx || !S.doc || !vw) return;
    const d = S.doc, z = S.zoom;
    R.ensureSize();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = R.colors.canvasBg;
    ctx.fillRect(0, 0, vw, vh);
    const ox = Math.round(S.panX), oy = Math.round(S.panY), W = d.w * z, Hh = d.h * z;

    const RM = PN.rigmode, rigOn = !!(RM && RM.on);
    if (!(rigOn && RM.composite(compCtx))) R.composite(compCtx, S.frame, { guides: true, live: true });
    const T = PN.tools;

    // tile mode: show the sprite repeated around itself, to spot seams
    if (S.tileMode && !rigOn) {
      for (let ty = -1; ty <= 1; ty++)
        for (let tx = -1; tx <= 1; tx++) {
          if (!tx && !ty) continue;
          const x = ox + tx * W, y = oy + ty * Hh;
          drawChecker(x, y, W, Hh);
          ctx.drawImage(comp, x, y, W, Hh);
        }
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(ox - W, oy - Hh, W * 3, Hh);
      ctx.fillRect(ox - W, oy + Hh, W * 3, Hh);
      ctx.fillRect(ox - W, oy, W, Hh);
      ctx.fillRect(ox + W, oy, W, Hh);
    }

    drawChecker(ox, oy, W, Hh);

    if (S.onion && d.frameCount > 1 && !rigOn) {
      const onion = (f, color) => {
        if (f < 0 || f >= d.frameCount) return;
        R.composite(tmpCtx, f, {});
        tmpCtx.globalCompositeOperation = 'source-atop';
        tmpCtx.globalAlpha = 0.55;
        tmpCtx.fillStyle = color;
        tmpCtx.fillRect(0, 0, d.w, d.h);
        tmpCtx.globalAlpha = 1;
        tmpCtx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 0.38;
        ctx.drawImage(tmp, ox, oy, W, Hh);
        ctx.globalAlpha = 1;
      };
      onion(S.frame - 1, '#ff5a8a');
      onion(S.frame + 1, '#4aa8ff');
    }

    ctx.drawImage(comp, ox, oy, W, Hh);

    // visible range in doc pixels
    const x0 = Math.max(0, Math.floor(-ox / z)), x1 = Math.min(d.w, Math.ceil((vw - ox) / z));
    const y0 = Math.max(0, Math.floor(-oy / z)), y1 = Math.min(d.h, Math.ceil((vh - oy) / z));
    const lines = (step, color) => {
      ctx.beginPath();
      for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) { const sx = ox + x * z + 0.5; ctx.moveTo(sx, oy + y0 * z); ctx.lineTo(sx, oy + y1 * z); }
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) { const sy = oy + y * z + 0.5; ctx.moveTo(ox + x0 * z, sy); ctx.lineTo(ox + x1 * z, sy); }
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.stroke();
    };
    if (S.grid && z >= 6) lines(1, R.colors.grid);
    if (S.showTileGrid && S.gridSize > 1) lines(S.gridSize, R.colors.gridStrong);

    ctx.strokeStyle = R.colors.border;
    ctx.lineWidth = 1;
    ctx.strokeRect(ox - 0.5, oy - 0.5, W + 1, Hh + 1);

    // mirror axes
    if (S.mirrorX || S.mirrorY) {
      ctx.save();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = R.colors.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (S.mirrorX) { ctx.moveTo(ox + W / 2, oy - 12); ctx.lineTo(ox + W / 2, oy + Hh + 12); }
      if (S.mirrorY) { ctx.moveTo(ox - 12, oy + Hh / 2); ctx.lineTo(ox + W + 12, oy + Hh / 2); }
      ctx.stroke();
      ctx.restore();
    }

    if (PN.studio) PN.studio.drawOnCanvas(ctx, ox, oy, z); // 9-slice lines for UI art

    // hover brush preview
    const hv = R.hover;
    if (hv && T && !T.busyWith('hand') && !rigOn) {
      const eff = T.effective();
      if (T.paintsWithBrush(eff)) {
        const pts = T.footprint(hv.x, hv.y);
        ctx.fillStyle = eff === 'eraser' ? 'rgba(255,255,255,.5)' : eff === 'shade' ? 'rgba(0,0,0,.18)' : U.css(S.primary, 0.55);
        for (const [x, y] of pts) if (x >= 0 && y >= 0 && x < d.w && y < d.h) ctx.fillRect(ox + x * z, oy + y * z, z, z);
      }
      if (hv.x >= 0 && hv.y >= 0 && hv.x < d.w && hv.y < d.h && z >= 4 && eff !== 'hand') {
        ctx.strokeStyle = R.colors.cursor;
        ctx.lineWidth = 1;
        ctx.strokeRect(ox + hv.x * z + 0.5, oy + hv.y * z + 0.5, z - 1, z - 1);
      }
    }

    // selection marching ants
    const s = S.selection;
    if (s) {
      const rx = ox + s.x * z + 0.5, ry = oy + s.y * z + 0.5, rw = s.w * z - 1, rh = s.h * z - 1;
      ctx.save();
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#000';
      ctx.lineDashOffset = -R.ants;
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.strokeStyle = '#fff';
      ctx.lineDashOffset = -R.ants + 4;
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
      // stretch handles (Select / Move tools)
      const eff = T && T.effective();
      if (T && (eff === 'select' || eff === 'move') && !T.busyWith('move')) {
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = R.colors.accent;
        ctx.lineWidth = 2;
        for (const h of T.handles()) { ctx.fillRect(Math.round(h.x) - 4, Math.round(h.y) - 4, 8, 8); ctx.strokeRect(Math.round(h.x) - 4, Math.round(h.y) - 4, 8, 8); }
      }
    }
    // snap lines while moving
    const sl = R.snapLines;
    if (sl) {
      ctx.save();
      ctx.strokeStyle = '#ff3fa4';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const x of sl.x) { const sx = Math.round(ox + x * z) + 0.5; ctx.moveTo(sx, oy - 16); ctx.lineTo(sx, oy + Hh + 16); }
      for (const y of sl.y) { const sy = Math.round(oy + y * z) + 0.5; ctx.moveTo(ox - 16, sy); ctx.lineTo(ox + W + 16, sy); }
      ctx.stroke();
      ctx.restore();
    }
    if (rigOn) RM.overlay(ctx, ox, oy, z); // bones
    R.afterDraw.forEach((fn) => fn());
  }

  // ---------- view helpers ----------
  R.toDoc = function (e) {
    const r = cv.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    return { x: Math.floor((sx - S.panX) / S.zoom), y: Math.floor((sy - S.panY) / S.zoom), sx, sy };
  };
  R.fit = function () {
    const d = S.doc;
    if (!vw) return;
    let z = Math.floor(Math.min((vw - 80) / d.w, (vh - 80) / d.h));
    z = U.clamp(z, 1, 64);
    S.zoom = z;
    S.panX = Math.round((vw - d.w * z) / 2);
    S.panY = Math.round((vh - d.h * z) / 2);
    R.request();
    PN.emit('view');
  };
  R.zoomAt = function (nz, cx, cy) {
    nz = U.clamp(nz, 1, 64);
    if (cx == null) { cx = vw / 2; cy = vh / 2; }
    const dx = (cx - S.panX) / S.zoom, dy = (cy - S.panY) / S.zoom;
    S.zoom = nz;
    S.panX = cx - dx * nz;
    S.panY = cy - dy * nz;
    R.request();
    PN.emit('view');
  };
  const LEVELS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64];
  R.zoomStep = function (dir, cx, cy) {
    let i = LEVELS.findIndex((v) => v >= S.zoom);
    if (i < 0) i = LEVELS.length - 1;
    if (dir > 0) i = LEVELS[i] === S.zoom ? i + 1 : i;
    else i = i - 1;
    R.zoomAt(LEVELS[U.clamp(i, 0, LEVELS.length - 1)], cx, cy);
  };

  /** Draw a thumbnail of a frame (or a single layer) of the current doc */
  R.thumb = function (c, frame, layerIdx) {
    const d = S.doc;
    R.ensureSize();
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = false;
    x.clearRect(0, 0, c.width, c.height);
    let s = Math.min(c.width / d.w, c.height / d.h);
    if (s >= 1) s = Math.floor(s);
    const tw = d.w * s, th = d.h * s, tx = Math.floor((c.width - tw) / 2), ty = Math.floor((c.height - th) / 2);
    if (layerIdx != null) {
      const l = d.layers[layerIdx];
      if (l && l.cels[frame]) x.drawImage(PN.celCanvas(l.cels[frame], d.w, d.h), tx, ty, tw, th);
    } else {
      R.composite(tmpCtx, frame, {});
      x.drawImage(tmp, tx, ty, tw, th);
    }
  };
  /** Thumbnail of any doc. Returns false if nothing visible was drawn. */
  R.docThumb = function (c, doc, guides = true) {
    const t = document.createElement('canvas');
    t.width = doc.w; t.height = doc.h;
    R.composite(t.getContext('2d'), 0, { doc, guides });
    const px = t.getContext('2d').getImageData(0, 0, doc.w, doc.h).data;
    let any = false;
    for (let i = 3; i < px.length; i += 4) if (px[i]) { any = true; break; }
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = false;
    x.clearRect(0, 0, c.width, c.height);
    let s = Math.min(c.width / doc.w, c.height / doc.h);
    if (s >= 1) s = Math.floor(s);
    const tw = doc.w * s, th = doc.h * s;
    x.drawImage(t, Math.floor((c.width - tw) / 2), Math.floor((c.height - th) / 2), tw, th);
    return any;
  };
  /** Render a frame (no guides) to a new canvas at a given scale */
  R.frameCanvas = function (frame, scale = 1) {
    const d = S.doc;
    const c = document.createElement('canvas');
    c.width = d.w; c.height = d.h;
    R.composite(c.getContext('2d'), frame, {});
    if (scale === 1) return c;
    const c2 = document.createElement('canvas');
    c2.width = d.w * scale; c2.height = d.h * scale;
    const x = c2.getContext('2d');
    x.imageSmoothingEnabled = false;
    x.drawImage(c, 0, 0, c2.width, c2.height);
    return c2;
  };
})();

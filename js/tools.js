'use strict';
/* Pixel Nest — drawing tools */
(function () {
  const U = PN.util, S = PN.state, H = PN.history, R = PN.render;
  const T = (PN.tools = {});

  T.list = [
    { id: 'pencil', name: 'Pencil', key: 'B', icon: 'pencil', tip: 'Draw pixels. Right-click paints with your 2nd color.' },
    { id: 'eraser', name: 'Eraser', key: 'E', icon: 'eraser', tip: 'Erase pixels back to see-through.' },
    { id: 'bucket', name: 'Fill Bucket', key: 'G', icon: 'bucket', tip: 'Fill an area that has the same color.' },
    { id: 'picker', name: 'Color Picker', key: 'I', icon: 'picker', tip: 'Grab a color from your art. Tip: hold Alt with any tool!' },
    { id: 'line', name: 'Line', key: 'L', icon: 'line', tip: 'Drag to draw a line. Hold Shift for clean angles.' },
    { id: 'rect', name: 'Rectangle', key: 'U', icon: 'rect', tip: 'Drag to draw a box. Hold Shift for a square.' },
    { id: 'ellipse', name: 'Ellipse', key: 'O', icon: 'ellipse', tip: 'Drag to draw a circle or oval. Hold Shift for a perfect circle.' },
    { id: 'dither', name: 'Dither Brush', key: 'D', icon: 'dither', tip: 'Paints a pattern — great for texture and soft color blends.' },
    { id: 'shade', name: 'Shading Brush', key: 'S', icon: 'shade', tip: 'Brush over pixels to make them darker or lighter (with a pro hue-shift!). Right-click does the opposite.' },
    { id: 'select', name: 'Select', key: 'M', icon: 'select', tip: 'Drag to select an area, or click a shape to select all of it. Drag inside to move it; drag the squares on the edges to stretch it (Shift keeps its shape).' },
    { id: 'move', name: 'Move', key: 'V', icon: 'move', tip: 'Drag to move the selection — or the whole layer if nothing is selected. Arrow keys nudge.' },
    { id: 'hand', name: 'Hand', key: 'H', icon: 'hand', tip: 'Drag to look around. Tip: hold Space, or use the middle mouse button.' },
  ];
  T.byId = (id) => T.list.find((t) => t.id === id);
  const BRUSHY = new Set(['pencil', 'eraser', 'dither', 'shade', 'line', 'rect', 'ellipse']);
  T.paintsWithBrush = (id) => BRUSHY.has(id);
  T.usesSize = (id) => BRUSHY.has(id);
  T.usesMirror = (id) => BRUSHY.has(id) || id === 'bucket';
  T.altPick = false;
  T.spacePan = false;
  T.midPan = false;
  T.effective = () => (T.midPan || T.spacePan ? 'hand' : T.altPick ? 'picker' : S.tool);

  let stroke = null;
  T.isBusy = () => !!stroke;
  T.busyWith = (id) => !!stroke && stroke.tool === id;

  T.setTool = function (id) {
    if (!T.byId(id)) return;
    // picking a drawing tool drops the selection (and sets down anything being moved), so you can draw straight away
    if (!['move', 'select', 'hand', 'picker'].includes(id)) { if (S.selection || S.floating) T.deselect(); }
    S.tool = id;
    PN.emit('tool');
    R.request();
  };

  // ---------- brush footprint ----------
  const offCache = {};
  function brushOffsets() {
    const s = S.brush, sh = S.brushShape, k = s + sh;
    if (offCache[k]) return offCache[k];
    const out = [], r0 = -Math.floor((s - 1) / 2), c = (s - 1) / 2, rr = (s / 2 - 0.3) * (s / 2 - 0.3);
    for (let y = 0; y < s; y++)
      for (let x = 0; x < s; x++) {
        if (sh === 'round' && s > 2 && (x - c) * (x - c) + (y - c) * (y - c) > rr) continue;
        out.push([r0 + x, r0 + y]);
      }
    return (offCache[k] = out);
  }
  function mirrorAll(pts) {
    if (!S.mirrorX && !S.mirrorY) return pts;
    const d = S.doc, out = pts.slice();
    for (const [x, y] of pts) {
      if (S.mirrorX) out.push([d.w - 1 - x, y]);
      if (S.mirrorY) out.push([x, d.h - 1 - y]);
      if (S.mirrorX && S.mirrorY) out.push([d.w - 1 - x, d.h - 1 - y]);
    }
    return out;
  }
  /** All pixels touched when stamping at x,y (brush size + mirror). single = ignore brush size */
  T.footprint = function (x, y, single) {
    const base = single ? [[x, y]] : brushOffsets().map(([dx, dy]) => [x + dx, y + dy]);
    return mirrorAll(base);
  };

  // ---------- pixel helpers ----------
  function inSel(x, y) {
    const s = S.selection;
    return !s || (x >= s.x && y >= s.y && x < s.x + s.w && y < s.y + s.h);
  }
  function put(data, x, y, c) {
    const d = S.doc;
    if (x < 0 || y < 0 || x >= d.w || y >= d.h || !inSel(x, y)) return;
    const i = (y * d.w + x) * 4;
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = c[3];
  }
  const CLEAR = [0, 0, 0, 0];
  function ditherOn(x, y) {
    switch (S.ditherPattern) {
      case 'sparse': return (x & 1) === 0 && (y & 1) === 0;
      case 'dense': return !((x & 1) === 1 && (y & 1) === 1);
      case 'lines': return (y & 1) === 0;
      case 'diag': return (x + y) % 3 === 0;
      default: return ((x + y) & 1) === 0;
    }
  }
  T.shadeColor = function (rgb, dir, amount = 0.08) {
    let [h, s, l] = U.rgbToHsl(rgb[0], rgb[1], rgb[2]);
    const target = dir > 0 ? 55 : 250; // light -> warm yellow, shadow -> cool blue/purple
    const diff = ((target - h + 540) % 360) - 180;
    if (s > 0.06) h += U.clamp(diff, -9, 9);
    l = U.clamp(l + dir * amount, 0, 1);
    if (dir < 0 && s > 0.06) s = Math.min(1, s * 1.04 + 0.02);
    return U.hslToRgb(h, s, l);
  };
  function shadePx(data, x, y) {
    const d = S.doc;
    if (x < 0 || y < 0 || x >= d.w || y >= d.h || !inSel(x, y)) return;
    const key = y * d.w + x;
    if (stroke.touched.has(key)) return;
    stroke.touched.add(key);
    const i = key * 4;
    if (!data[i + 3]) return;
    const c = T.shadeColor([data[i], data[i + 1], data[i + 2]], stroke.shadeDir);
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2];
  }
  function paintAt(data, x, y, mode, color) {
    for (const [px, py] of T.footprint(x, y)) {
      if (mode === 'paint') put(data, px, py, color);
      else if (mode === 'erase') put(data, px, py, CLEAR);
      else if (mode === 'dither') { if (ditherOn(px, py)) put(data, px, py, color); }
      else if (mode === 'shade') shadePx(data, px, py);
    }
  }
  function changed(cel, live) {
    cel.dirty = true;
    R.request();
    if (!live) PN.emit('pixels');
  }
  function canEdit() {
    const l = PN.curLayer();
    if (!l.visible) { PN.ui.toast('This layer is hidden — show it to draw on it'); return false; }
    if (l.locked) { PN.ui.toast('This layer is locked — unlock it in the Layers panel'); return false; }
    return true;
  }

  // ---------- pointer handling ----------
  T.down = function (p, e) {
    const tool = T.effective();
    const right = e.button === 2;
    const color = right ? S.secondary : S.primary;
    if (tool === 'hand') { stroke = { tool, sx: p.sx, sy: p.sy, px: S.panX, py: S.panY }; return; }
    if (tool === 'picker') { pick(p, right); stroke = { tool, right }; return; }
    if ((tool === 'select' || tool === 'move') && !right && S.selection) {
      const h = T.handleAt(p);
      if (h) { if (!canEdit()) return; startScale(h, p); return; }
    }
    if (tool === 'select') {
      const s = S.selection;
      if (s && !right && p.x >= s.x && p.y >= s.y && p.x < s.x + s.w && p.y < s.y + s.h) {
        if (!canEdit()) return;
        startMove(p);
        return;
      }
      T.commitFloating();
      stroke = { tool, x0: p.x, y0: p.y, moved: false };
      S.selection = null;
      return;
    }
    if (!canEdit()) return;
    if (tool === 'move') { startMove(p); return; }
    T.commitFloating();
    const cel = PN.curCel();
    if (tool === 'bucket') {
      H.beginCel();
      for (const [x, y] of T.footprint(p.x, p.y, true)) fill(cel.data, x, y, color);
      H.endCel();
      changed(cel);
      PN.ui.useColor(color);
      return;
    }
    if (tool === 'line' || tool === 'rect' || tool === 'ellipse') {
      stroke = { tool, color, x0: p.x, y0: p.y, x1: p.x, y1: p.y, shift: e.shiftKey };
      R.clearOverlay();
      R.ov.active = true;
      drawShape(R.ov.data, stroke);
      R.request();
      return;
    }
    const mode = tool === 'eraser' ? 'erase' : tool === 'dither' ? 'dither' : tool === 'shade' ? 'shade' : 'paint';
    H.beginCel();
    stroke = {
      tool, mode, color, lx: p.x, ly: p.y, touched: new Set(), pts: [], hits: new Map(),
      shadeDir: (S.shadeMode === 'darken' ? -1 : 1) * (right ? -1 : 1),
      pp: tool === 'pencil' && S.pixelPerfect && S.brush === 1,
    };
    freehandTo(cel, p.x, p.y, true);
  };

  T.move = function (p, e) {
    R.hover = p;
    PN.emit('hover', p);
    if (!stroke) { R.request(); return; }
    const d = S.doc;
    switch (stroke.tool) {
      case 'hand':
        S.panX = stroke.px + (p.sx - stroke.sx);
        S.panY = stroke.py + (p.sy - stroke.sy);
        R.request();
        PN.emit('view');
        break;
      case 'picker': pick(p, stroke.right); break;
      case 'select': {
        const s = stroke;
        if (p.x !== s.x0 || p.y !== s.y0) s.moved = true;
        if (!s.moved) break;
        const ax = U.clamp(Math.min(s.x0, p.x), 0, d.w - 1), bx = U.clamp(Math.max(s.x0, p.x), 0, d.w - 1);
        const ay = U.clamp(Math.min(s.y0, p.y), 0, d.h - 1), by = U.clamp(Math.max(s.y0, p.y), 0, d.h - 1);
        S.selection = { x: ax, y: ay, w: bx - ax + 1, h: by - ay + 1 };
        PN.emit('measure', `${S.selection.w} × ${S.selection.h}`);
        R.request();
        break;
      }
      case 'move': moveTo(p, e); break;
      case 'scale': scaleTo(p, e); break;
      case 'line': case 'rect': case 'ellipse':
        stroke.x1 = p.x; stroke.y1 = p.y; stroke.shift = e.shiftKey;
        R.clearOverlay();
        drawShape(R.ov.data, stroke);
        R.request();
        break;
      default: freehandTo(PN.curCel(), p.x, p.y);
    }
  };

  T.up = function () {
    if (!stroke) return;
    const s = stroke;
    stroke = null;
    switch (s.tool) {
      case 'line': case 'rect': case 'ellipse': {
        R.ov.active = false;
        R.clearOverlay();
        const cel = PN.curCel();
        H.beginCel();
        drawShape(cel.data, s);
        H.endCel();
        changed(cel);
        PN.ui.useColor(s.color);
        PN.emit('measure', '');
        break;
      }
      case 'select':
        if (!s.moved) S.selection = shapeAt(s.x0, s.y0);
        PN.emit('selection');
        PN.emit('measure', '');
        break;
      case 'move':
        if (s.whole) { H.endCel(); changed(PN.curCel()); }
        R.snapLines = null;
        PN.emit('measure', '');
        break;
      case 'scale':
        PN.emit('measure', '');
        break;
      case 'hand': case 'picker': break;
      default:
        H.endCel();
        changed(PN.curCel());
        if (s.mode === 'paint' || s.mode === 'dither') PN.ui.useColor(s.color);
    }
    R.request();
  };
  T.cancel = function () {
    if (stroke) T.up();
  };

  // ---------- freehand ----------
  function freehandTo(cel, x, y, first) {
    const pts = first ? [[x, y]] : U.linePts(stroke.lx, stroke.ly, x, y).slice(1);
    for (const [px, py] of pts) {
      if (stroke.pp) { const k = py * S.doc.w + px; stroke.hits.set(k, (stroke.hits.get(k) || 0) + 1); }
      paintAt(cel.data, px, py, stroke.mode, stroke.color);
      if (stroke.pp) pixelPerfect(cel, px, py);
    }
    // only the box this bit of stroke covered needs re-uploading (mirroring touches far-away pixels: then all of it)
    if (S.mirrorX || S.mirrorY) cel.dirty = true;
    else {
      const d = S.doc, pad = S.brush + 1;
      const x0 = U.clamp(Math.min(stroke.lx, x) - pad, 0, d.w), y0 = U.clamp(Math.min(stroke.ly, y) - pad, 0, d.h);
      const x1 = U.clamp(Math.max(stroke.lx, x) + pad + 1, 0, d.w), y1 = U.clamp(Math.max(stroke.ly, y) + pad + 1, 0, d.h);
      if (x1 > x0 && y1 > y0) PN.markCel(cel, x0, y0, x1 - x0, y1 - y0);
    }
    stroke.lx = x; stroke.ly = y;
    R.request(); // like changed(cel, true): live, so no 'pixels' event mid-stroke
  }
  // removes "L" shaped double corners so 1px lines look clean
  function pixelPerfect(cel, x, y) {
    const P = stroke.pts;
    P.push([x, y]);
    if (P.length < 3) return;
    const [a, b, c] = P.slice(-3);
    if ((a[0] === b[0] || a[1] === b[1]) && (c[0] === b[0] || c[1] === b[1]) && a[0] !== c[0] && a[1] !== c[1]) {
      const before = H.pendingBefore(), d = S.doc, bk = b[1] * d.w + b[0];
      // only tidy a corner pixel this stroke drew just once: scribbling back over pixels must keep them
      if (before && stroke.hits.get(bk) === 1)
        for (const [mx, my] of T.footprint(b[0], b[1], true)) {
          if (mx < 0 || my < 0 || mx >= d.w || my >= d.h) continue;
          const i = (my * d.w + mx) * 4;
          cel.data[i] = before[i]; cel.data[i + 1] = before[i + 1]; cel.data[i + 2] = before[i + 2]; cel.data[i + 3] = before[i + 3];
        }
      P.splice(P.length - 2, 1);
    }
  }

  // ---------- shapes ----------
  function shapeEnd(s) {
    let { x0, y0, x1, y1 } = s;
    if (s.shift) {
      const dx = x1 - x0, dy = y1 - y0, ax = Math.abs(dx), ay = Math.abs(dy);
      if (s.tool === 'line') {
        if (ax > ay * 2) y1 = y0;
        else if (ay > ax * 2) x1 = x0;
        else { const m = Math.max(ax, ay); x1 = x0 + (dx < 0 ? -m : m); y1 = y0 + (dy < 0 ? -m : m); }
      } else {
        const m = Math.max(ax, ay);
        x1 = x0 + (dx < 0 ? -m : m);
        y1 = y0 + (dy < 0 ? -m : m);
      }
    }
    return { x0, y0, x1, y1 };
  }
  function drawShape(data, s) {
    const { x0, y0, x1, y1 } = shapeEnd(s);
    let pts;
    if (s.tool === 'line') pts = U.linePts(x0, y0, x1, y1);
    else if (s.tool === 'rect') pts = U.rectPts(x0, y0, x1, y1, S.fillShape);
    else pts = U.ellipsePts(x0, y0, x1, y1, S.fillShape);
    const filled = s.tool !== 'line' && S.fillShape;
    for (const [x, y] of pts) {
      if (filled) for (const [mx, my] of T.footprint(x, y, true)) put(data, mx, my, s.color);
      else paintAt(data, x, y, 'paint', s.color);
    }
    const w = Math.abs(x1 - x0) + 1, h = Math.abs(y1 - y0) + 1;
    PN.emit('measure', s.tool === 'line' ? `${Math.max(w, h)} px long` : `${w} × ${h}`);
  }

  // ---------- fill ----------
  function fill(data, x, y, color) {
    const d = S.doc, w = d.w, h = d.h;
    if (x < 0 || y < 0 || x >= w || y >= h || !inSel(x, y)) return;
    const i0 = (y * w + x) * 4;
    const t = [data[i0], data[i0 + 1], data[i0 + 2], data[i0 + 3]];
    if (U.eq(t, color)) return;
    const same = (i) => (t[3] === 0 ? data[i + 3] === 0 : data[i] === t[0] && data[i + 1] === t[1] && data[i + 2] === t[2] && data[i + 3] === t[3]);
    const set = (i) => { data[i] = color[0]; data[i + 1] = color[1]; data[i + 2] = color[2]; data[i + 3] = color[3]; };
    if (!S.contiguous) {
      for (let yy = 0; yy < h; yy++)
        for (let xx = 0; xx < w; xx++) {
          const i = (yy * w + xx) * 4;
          if (same(i) && inSel(xx, yy)) set(i);
        }
      return;
    }
    // scanline fill: fill a whole horizontal run, then look for new runs just above and below it
    const s = S.selection;
    const bx0 = s ? Math.max(0, s.x) : 0, by0 = s ? Math.max(0, s.y) : 0;
    const bx1 = s ? Math.min(w, s.x + s.w) - 1 : w - 1, by1 = s ? Math.min(h, s.y + s.h) - 1 : h - 1;
    const seen = new Uint8Array(w * h);
    const ok = (xx, yy) => { const k = yy * w + xx; return !seen[k] && same(k * 4); };
    let stack = new Int32Array(1024), sp = 0;
    const push = (xx, yy) => { if (sp + 2 > stack.length) { const n = new Int32Array(stack.length * 2); n.set(stack); stack = n; } stack[sp++] = xx; stack[sp++] = yy; };
    push(x, y);
    while (sp) {
      const yy = stack[--sp], sx = stack[--sp];
      if (!ok(sx, yy)) continue;
      let l = sx, r = sx;
      while (l > bx0 && ok(l - 1, yy)) l--;
      while (r < bx1 && ok(r + 1, yy)) r++;
      for (let xx = l; xx <= r; xx++) { const k = yy * w + xx; seen[k] = 1; set(k * 4); }
      for (const ny of [yy - 1, yy + 1]) {
        if (ny < by0 || ny > by1) continue;
        let inRun = false;
        for (let xx = l; xx <= r; xx++) {
          const hit = ok(xx, ny);
          if (hit && !inRun) push(xx, ny);
          inRun = hit;
        }
      }
    }
  }

  // ---------- picker ----------
  T.sample = function (x, y) {
    const d = S.doc;
    if (x < 0 || y < 0 || x >= d.w || y >= d.h) return null;
    for (let i = d.layers.length - 1; i >= 0; i--) {
      const l = d.layers[i];
      if (!l.visible || l.guide) continue;
      const data = l.cels[S.frame].data, k = (y * d.w + x) * 4;
      if (data[k + 3] > 0) return [data[k], data[k + 1], data[k + 2], 255];
    }
    return null;
  };
  function pick(p, right) {
    const c = T.sample(p.x, p.y);
    if (!c) return;
    if (right) S.secondary = c; else S.primary = c;
    PN.emit('color');
  }

  // ---------- selection / move ----------
  function makeFloat(data, w, h, x, y) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
    return { data, w, h, x, y, canvas: c, layerId: PN.curLayer().id, frame: S.frame };
  }
  T.refreshFloat = function () {
    const f = S.floating;
    if (f) f.canvas.getContext('2d').putImageData(new ImageData(f.data, f.w, f.h), 0, 0);
  };
  function lift() {
    const cel = PN.curCel(), d = S.doc, s = S.selection;
    H.beginCel();
    const data = new Uint8ClampedArray(s.w * s.h * 4);
    for (let y = 0; y < s.h; y++)
      for (let x = 0; x < s.w; x++) {
        const tx = s.x + x, ty = s.y + y;
        if (tx < 0 || ty < 0 || tx >= d.w || ty >= d.h) continue;
        if (s.mask && !s.mask[y * s.w + x]) continue;
        const si = (ty * d.w + tx) * 4, di = (y * s.w + x) * 4;
        for (let k = 0; k < 4; k++) { data[di + k] = cel.data[si + k]; cel.data[si + k] = 0; }
      }
    S.floating = makeFloat(data, s.w, s.h, s.x, s.y);
    cel.dirty = true;
  }
  function startMove(p) {
    const cel = PN.curCel();
    if (S.selection) {
      if (!S.floating) lift();
      const f = S.floating, b = opaqueBox(f.data, f.w, f.h);
      stroke = { tool: 'move', sx: p.x, sy: p.y, fx: f.x, fy: f.y, box: b && { x: f.x + b.x, y: f.y + b.y, w: b.w, h: b.h } };
    } else {
      H.beginCel();
      stroke = { tool: 'move', whole: true, sx: p.x, sy: p.y, orig: U.copy(cel.data), box: opaqueBox(cel.data, S.doc.w, S.doc.h) };
    }
  }
  /** The smallest box around the pixels that are not see-through (null if none). */
  function opaqueBox(data, w, h) {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (data[(y * w + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  /** Pull a moved box onto the canvas middle or edges when it is close. Hold Ctrl to place freely. */
  function snapMove(box, dx, dy, e) {
    R.snapLines = null;
    if (!S.snap || !box || (e && (e.ctrlKey || e.metaKey))) return [dx, dy];
    const d = S.doc, near = Math.max(1, Math.ceil(6 / S.zoom)), lines = { x: [], y: [] };
    const axis = (pos, size, total, out) => {
      // [where the box's left/top would be, the guide line to draw]
      const opts = [[Math.floor((total - size) / 2), total / 2], [0, 0], [total - size, total]];
      for (const [want, line] of opts) if (Math.abs(want - pos) <= near) { out.push(line); return want - pos; }
      return 0;
    };
    dx += axis(box.x + dx, box.w, d.w, lines.x);
    dy += axis(box.y + dy, box.h, d.h, lines.y);
    if (lines.x.length || lines.y.length) R.snapLines = lines;
    return [dx, dy];
  }
  function moveTo(p, e) {
    const s = stroke, d = S.doc;
    const [dx, dy] = snapMove(s.box, p.x - s.sx, p.y - s.sy, e);
    if (s.whole) {
      const cel = PN.curCel(), out = cel.data, w = d.w, h = d.h;
      out.fill(0);
      for (let y = 0; y < h; y++) {
        let sy = y - dy;
        if (S.tileMode) sy = ((sy % h) + h) % h; else if (sy < 0 || sy >= h) continue;
        for (let x = 0; x < w; x++) {
          let sx = x - dx;
          if (S.tileMode) sx = ((sx % w) + w) % w; else if (sx < 0 || sx >= w) continue;
          const si = (sy * w + sx) * 4, di = (y * w + x) * 4;
          out[di] = s.orig[si]; out[di + 1] = s.orig[si + 1]; out[di + 2] = s.orig[si + 2]; out[di + 3] = s.orig[si + 3];
        }
      }
      cel.dirty = true;
    } else if (S.floating) {
      S.floating.x = s.fx + dx;
      S.floating.y = s.fy + dy;
      S.selection = { x: S.floating.x, y: S.floating.y, w: S.floating.w, h: S.floating.h };
    }
    PN.emit('measure', `moved ${dx >= 0 ? '+' : ''}${dx}, ${dy >= 0 ? '+' : ''}${dy}`);
    R.request();
  }
  /** Click (no drag) with Select: select the whole connected shape under the mouse. */
  function shapeAt(x, y) {
    const d = S.doc, w = d.w, h = d.h, data = PN.curCel().data;
    if (x < 0 || y < 0 || x >= w || y >= h || !data[(y * w + x) * 4 + 3]) return null;
    const seen = new Uint8Array(w * h), stack = [x, y], pts = [];
    let x0 = x, y0 = y, x1 = x, y1 = y;
    while (stack.length) {
      const yy = stack.pop(), xx = stack.pop();
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const k = yy * w + xx;
      if (seen[k] || !data[k * 4 + 3]) continue;
      seen[k] = 1;
      pts.push(xx, yy);
      if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (ox || oy) stack.push(xx + ox, yy + oy);
    }
    const sw = x1 - x0 + 1, sh = y1 - y0 + 1, mask = new Uint8Array(sw * sh);
    for (let i = 0; i < pts.length; i += 2) mask[(pts[i + 1] - y0) * sw + (pts[i] - x0)] = 1;
    PN.emit('measure', `${sw} × ${sh} — drag the squares on the edges to stretch`);
    return { x: x0, y: y0, w: sw, h: sh, mask };
  }

  // ---------- stretch handles ----------
  /** The 8 squares around the selection, in screen pixels. */
  T.handles = function () {
    const s = S.selection;
    if (!s) return [];
    const z = S.zoom, L = S.panX + s.x * z, Tp = S.panY + s.y * z, Rt = L + s.w * z, B = Tp + s.h * z, mx = (L + Rt) / 2, my = (Tp + B) / 2;
    return [
      { id: 'nw', x: L, y: Tp }, { id: 'n', x: mx, y: Tp }, { id: 'ne', x: Rt, y: Tp }, { id: 'e', x: Rt, y: my },
      { id: 'se', x: Rt, y: B }, { id: 's', x: mx, y: B }, { id: 'sw', x: L, y: B }, { id: 'w', x: L, y: my },
    ];
  };
  T.handleAt = function (p) {
    const s = S.selection;
    if (!s || stroke) return null;
    const tool = T.effective();
    if (tool !== 'select' && tool !== 'move') return null;
    for (const h of T.handles()) if (Math.abs(p.sx - h.x) <= 6 && Math.abs(p.sy - h.y) <= 6) return h.id;
    return null;
  };
  function startScale(id, p) {
    if (!S.floating) lift();
    const f = S.floating;
    if (!f.src) f.src = { data: U.copy(f.data), w: f.w, h: f.h };
    stroke = { tool: 'scale', id, box: { x: f.x, y: f.y, w: f.w, h: f.h } };
  }
  function scaleTo(p, e) {
    const s = stroke, b = s.box, f = S.floating, id = s.id, z = S.zoom;
    // the dragged edge goes to the pixel line nearest the mouse
    const mx = Math.round((p.sx - S.panX) / z), my = Math.round((p.sy - S.panY) / z);
    let x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h;
    if (id.includes('w')) x0 = Math.min(mx, x1 - 1);
    if (id.includes('e')) x1 = Math.max(mx, x0 + 1);
    if (id.includes('n')) y0 = Math.min(my, y1 - 1);
    if (id.includes('s')) y1 = Math.max(my, y0 + 1);
    if (e.shiftKey && id.length === 2) {
      // keep the shape: follow whichever side moved more
      const k = Math.max((x1 - x0) / b.w, (y1 - y0) / b.h), nw = Math.max(1, Math.round(b.w * k)), nh = Math.max(1, Math.round(b.h * k));
      if (id.includes('w')) x0 = x1 - nw; else x1 = x0 + nw;
      if (id.includes('n')) y0 = y1 - nh; else y1 = y0 + nh;
    }
    const w = x1 - x0, h = y1 - y0, src = f.src, out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const sy = Math.min(src.h - 1, Math.floor(((y + 0.5) * src.h) / h));
      for (let x = 0; x < w; x++) {
        const sx = Math.min(src.w - 1, Math.floor(((x + 0.5) * src.w) / w)), si = (sy * src.w + sx) * 4, di = (y * w + x) * 4;
        out[di] = src.data[si]; out[di + 1] = src.data[si + 1]; out[di + 2] = src.data[si + 2]; out[di + 3] = src.data[si + 3];
      }
    }
    f.data = out; f.w = w; f.h = h; f.x = x0; f.y = y0;
    f.canvas.width = w; f.canvas.height = h;
    T.refreshFloat();
    S.selection = { x: x0, y: y0, w, h };
    PN.emit('measure', `${w} × ${h}  (${Math.round((w / src.w) * 100)}% × ${Math.round((h / src.h) * 100)}%)`);
    R.request();
  }

  T.commitFloating = function () {
    const f = S.floating;
    if (!f) return;
    S.floating = null;
    const d = S.doc, l = PN.layerById(f.layerId);
    if (l && l.cels[f.frame]) {
      const cel = l.cels[f.frame];
      for (let y = 0; y < f.h; y++)
        for (let x = 0; x < f.w; x++) {
          const tx = f.x + x, ty = f.y + y;
          if (tx < 0 || ty < 0 || tx >= d.w || ty >= d.h) continue;
          const si = (y * f.w + x) * 4;
          if (!f.data[si + 3]) continue;
          const di = (ty * d.w + tx) * 4;
          for (let k = 0; k < 4; k++) cel.data[di + k] = f.data[si + k];
        }
      cel.dirty = true;
    }
    H.endCel();
    // keep the selection, clipped to the canvas
    const s = S.selection;
    if (s) {
      const ax = Math.max(0, s.x), ay = Math.max(0, s.y), bx = Math.min(d.w, s.x + s.w), by = Math.min(d.h, s.y + s.h);
      S.selection = bx > ax && by > ay ? { x: ax, y: ay, w: bx - ax, h: by - ay } : null;
    }
    PN.emit('pixels');
    R.request();
  };
  T.nudge = function (dx, dy) {
    if (!S.selection) return false;
    if (!canEdit()) return true;
    if (!S.floating) lift();
    S.floating.x += dx;
    S.floating.y += dy;
    S.selection = { x: S.floating.x, y: S.floating.y, w: S.floating.w, h: S.floating.h };
    R.request();
    return true;
  };
  T.selectAll = function () {
    T.commitFloating();
    S.selection = { x: 0, y: 0, w: S.doc.w, h: S.doc.h };
    R.request();
  };
  T.deselect = function () {
    T.commitFloating();
    S.selection = null;
    R.request();
  };
  function region() {
    return S.selection || { x: 0, y: 0, w: S.doc.w, h: S.doc.h };
  }
  T.copy = function (cut) {
    const d = S.doc;
    let clip;
    if (S.floating) {
      clip = { w: S.floating.w, h: S.floating.h, data: U.copy(S.floating.data) };
    } else {
      const cel = PN.curCel(), s = region();
      const data = new Uint8ClampedArray(s.w * s.h * 4);
      for (let y = 0; y < s.h; y++)
        for (let x = 0; x < s.w; x++) {
          const si = ((s.y + y) * d.w + (s.x + x)) * 4, di = (y * s.w + x) * 4;
          for (let k = 0; k < 4; k++) data[di + k] = cel.data[si + k];
        }
      clip = { w: s.w, h: s.h, data };
    }
    S.clipboard = clip;
    if (cut) T.clear();
    PN.ui.toast(cut ? 'Cut' : 'Copied');
  };
  T.clear = function () {
    if (!canEdit()) return;
    if (S.floating) { S.floating = null; H.endCel(); PN.emit('pixels'); R.request(); return; }
    const d = S.doc, cel = PN.curCel(), s = region();
    H.beginCel();
    for (let y = s.y; y < s.y + s.h; y++)
      for (let x = s.x; x < s.x + s.w; x++) {
        if (s.mask && !s.mask[(y - s.y) * s.w + (x - s.x)]) continue;
        const i = (y * d.w + x) * 4;
        cel.data[i] = cel.data[i + 1] = cel.data[i + 2] = cel.data[i + 3] = 0;
      }
    H.endCel();
    changed(cel);
  };
  T.paste = function (clip) {
    clip = clip || S.clipboard;
    if (!clip) return PN.ui.toast('Nothing to paste yet — copy something first');
    if (!canEdit()) return;
    T.commitFloating();
    let x = 0, y = 0;
    if (S.selection) { x = S.selection.x; y = S.selection.y; }
    else { x = Math.max(0, Math.floor((S.doc.w - clip.w) / 2)); y = Math.max(0, Math.floor((S.doc.h - clip.h) / 2)); }
    H.beginCel();
    S.floating = makeFloat(U.copy(clip.data), clip.w, clip.h, x, y);
    S.selection = { x, y, w: clip.w, h: clip.h };
    T.setTool('move');
    PN.ui.toast('Pasted! Drag it where you want, then press Enter');
    R.request();
  };
})();

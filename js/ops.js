'use strict';
/* Pixel Nest — layer, frame and image operations */
(function () {
  const U = PN.util, S = PN.state, H = PN.history, R = PN.render, T = PN.tools;
  const O = (PN.ops = {});
  const toast = (m) => PN.ui.toast(m);
  function done() { R.request(); PN.emit('doc'); }

  // ================= LAYERS =================
  O.selectLayer = function (i) {
    if (i === S.layer) return;
    T.commitFloating();
    S.layer = U.clamp(i, 0, S.doc.layers.length - 1);
    PN.emit('layer');
    R.request();
  };
  O.addLayer = function () {
    const d = S.doc;
    if (!PN.checkSize(d.w, d.h, d.layers.length + 1, d.frameCount)) return;
    H.pushDoc();
    let n = d.layers.length + 1;
    while (d.layers.some((l) => l.name === 'Layer ' + n)) n++;
    PN.addLayer(d, 'Layer ' + n, {}, S.layer + 1);
    S.layer++;
    done();
  };
  O.duplicateLayer = function () {
    if (!PN.checkSize(S.doc.w, S.doc.h, S.doc.layers.length + 1, S.doc.frameCount)) return;
    H.pushDoc();
    const d = S.doc, l = PN.curLayer();
    const c = Object.assign({}, l, { id: PN.nextLayerId(), key: PN.layerKey(), name: l.name + ' copy', cels: l.cels.map((cel) => PN.newCel(d.w, d.h, U.copy(cel.data))) });
    d.layers.splice(S.layer + 1, 0, c);
    S.layer++;
    done();
  };
  O.deleteLayer = async function () {
    const d = S.doc;
    if (d.layers.length <= 1) return toast('A sprite needs at least one layer!');
    const l = PN.curLayer();
    if (!l.cels.every((c) => U.isEmpty(c.data))) {
      if (!(await PN.ui.confirm(`Delete the layer “${l.name}”? (You can undo this with Ctrl+Z.)`, 'Delete layer'))) return;
    }
    H.pushDoc();
    d.layers.splice(S.layer, 1);
    if (d.rig) PN.rig.dropLayer(d.rig, l.key); // its puppet part goes too (undo brings both back)
    S.layer = U.clamp(S.layer - 1, 0, d.layers.length - 1);
    done();
  };
  O.moveLayer = function (dir) {
    const d = S.doc, i = S.layer, j = i + dir;
    if (j < 0 || j >= d.layers.length) return;
    H.pushDoc();
    [d.layers[i], d.layers[j]] = [d.layers[j], d.layers[i]];
    S.layer = j;
    done();
  };
  function blendInto(dst, src, op) {
    for (let i = 0; i < src.length; i += 4) {
      const sa = (src[i + 3] / 255) * op;
      if (sa <= 0) continue;
      const da = dst[i + 3] / 255, oa = sa + da * (1 - sa);
      for (let k = 0; k < 3; k++) dst[i + k] = (src[i + k] * sa + dst[i + k] * da * (1 - sa)) / oa;
      dst[i + 3] = oa * 255;
    }
  }
  /** Merging puppet parts into each other loses the parts: ask first. */
  const pinned = (d, layers) => !!(d.rig && layers.some((l) => PN.rig.partOf(d.rig, l.key)));
  O.mergeDown = async function () {
    const d = S.doc, i = S.layer;
    if (i === 0) return toast('There is no layer below to merge into');
    if (pinned(d, [d.layers[i]]) && !(await PN.ui.confirm(`“${d.layers[i].name}” is a puppet part. Merging it unpins it from its bone (you can undo this with Ctrl+Z).`, 'Merge anyway'))) return;
    H.pushDoc();
    const top = d.layers[i], bot = d.layers[i - 1];
    if (d.rig) PN.rig.dropLayer(d.rig, top.key);
    for (let f = 0; f < d.frameCount; f++) { blendInto(bot.cels[f].data, top.cels[f].data, top.opacity); bot.cels[f].dirty = true; }
    d.layers.splice(i, 1);
    S.layer = i - 1;
    done();
    toast(`Merged into “${bot.name}”`);
  };
  O.flattenAll = async function () {
    const d = S.doc;
    if (pinned(d, d.layers) && !(await PN.ui.confirm('This sprite is a puppet: flattening joins all its parts into one picture and unpins them from their bones (you can undo this with Ctrl+Z).', 'Flatten anyway'))) return;
    H.pushDoc();
    if (d.rig) for (const l of d.layers) if (!l.guide) PN.rig.dropLayer(d.rig, l.key);
    const keep = d.layers.filter((l) => l.guide);
    const merged = PN.addLayer(d, 'Flattened', {});
    d.layers.pop();
    for (const l of d.layers) {
      if (l.guide || !l.visible) continue;
      for (let f = 0; f < d.frameCount; f++) blendInto(merged.cels[f].data, l.cels[f].data, l.opacity);
    }
    d.layers = [...keep, merged];
    S.layer = d.layers.length - 1;
    done();
    toast('All visible layers flattened into one');
  };
  O.toggleGuide = function () {
    H.pushDoc();
    const l = PN.curLayer();
    l.guide = !l.guide;
    if (l.guide && l.opacity === 1) l.opacity = 0.6;
    if (!l.guide && l.opacity === 0.6) l.opacity = 1;
    done();
    toast(l.guide ? 'Now a reference layer: you can see it while drawing, but it never gets exported' : 'Now a normal layer');
  };
  O.renameLayer = function (i, name) {
    name = String(name || '').trim();
    const l = S.doc.layers[i];
    if (!l || !name || name === l.name) return;
    H.pushDoc();
    l.name = name.slice(0, 40);
    done();
  };
  O.clearLayerFrame = function () {
    T.selectAll();
    T.clear();
    T.deselect();
  };

  // ================= FRAMES =================
  O.gotoFrame = function (f) {
    const n = S.doc.frameCount;
    T.commitFloating();
    S.frame = ((f % n) + n) % n;
    PN.emit('frame');
    R.request();
  };
  const fontFrames = () => { if (!S.doc.font) return false; toast('In a font every frame is one letter: pick letters in the Font panel instead'); return true; };
  O.addFrame = function (duplicate) {
    if (fontFrames()) return;
    if (PN.rig && PN.rig.has(S.doc)) return toast('Puppets animate with bones, not frames: use the animation bar in Puppet mode. For another picture of a part (like a different hand), add a layer.');
    if (!PN.checkSize(S.doc.w, S.doc.h, S.doc.layers.length, S.doc.frameCount + 1)) return;
    H.pushDoc();
    const d = S.doc, at = S.frame + 1;
    d.layers.forEach((l) => l.cels.splice(at, 0, PN.newCel(d.w, d.h, duplicate || l.guide ? U.copy(l.cels[S.frame].data) : undefined)));
    d.frameCount++;
    S.frame = at;
    done();
    if (!duplicate && d.frameCount === 2 && !S.onion) toast('Tip: turn on Onion Skin (K) to see the previous frame while you draw');
  };
  O.deleteFrame = async function () {
    if (fontFrames()) return;
    const d = S.doc;
    if (d.frameCount <= 1) return toast('A sprite needs at least one frame!');
    const has = d.layers.some((l) => !l.guide && !U.isEmpty(l.cels[S.frame].data));
    if (has && !(await PN.ui.confirm(`Delete frame ${S.frame + 1}? (You can undo this with Ctrl+Z.)`, 'Delete frame'))) return;
    H.pushDoc();
    d.layers.forEach((l) => l.cels.splice(S.frame, 1));
    d.frameCount--;
    S.frame = Math.min(S.frame, d.frameCount - 1);
    done();
  };
  O.moveFrame = function (dir) {
    if (fontFrames()) return;
    const d = S.doc, i = S.frame, j = i + dir;
    if (j < 0 || j >= d.frameCount) return;
    H.pushDoc();
    d.layers.forEach((l) => { [l.cels[i], l.cels[j]] = [l.cels[j], l.cels[i]]; });
    S.frame = j;
    done();
  };
  O.setFps = function (fps) {
    fps = U.clamp(Math.round(fps) || 8, 1, 60);
    if (fps === S.doc.fps) return;
    H.pushDoc();
    S.doc.fps = fps;
    PN.emit('doc');
  };

  // ================= IMAGE =================
  function flipRegion(data, w, r, axis) {
    for (let y = 0; y < (axis === 'v' ? r.h >> 1 : r.h); y++)
      for (let x = 0; x < (axis === 'h' ? r.w >> 1 : r.w); x++) {
        const ax = r.x + x, ay = r.y + y;
        const bx = axis === 'h' ? r.x + r.w - 1 - x : ax, by = axis === 'v' ? r.y + r.h - 1 - y : ay;
        const i = (ay * w + ax) * 4, j = (by * w + bx) * 4;
        for (let k = 0; k < 4; k++) { const t = data[i + k]; data[i + k] = data[j + k]; data[j + k] = t; }
      }
  }
  /** Flip the selection / floating pixels / current cel */
  O.flip = function (axis) {
    const l = PN.curLayer();
    if (l.locked) return toast('This layer is locked');
    if (S.floating) {
      const f = S.floating;
      flipRegion(f.data, f.w, { x: 0, y: 0, w: f.w, h: f.h }, axis);
      f.src = null; // stretching starts again from the flipped pixels
      T.refreshFloat();
      R.request();
      return;
    }
    const d = S.doc, cel = PN.curCel();
    H.beginCel();
    flipRegion(cel.data, d.w, S.selection || { x: 0, y: 0, w: d.w, h: d.h }, axis);
    H.endCel();
    cel.dirty = true;
    PN.emit('pixels');
    R.request();
  };
  O.flipSprite = function (axis) {
    const d = S.doc;
    H.pushDoc();
    for (const l of d.layers) for (const c of l.cels) { flipRegion(c.data, d.w, { x: 0, y: 0, w: d.w, h: d.h }, axis); c.dirty = true; }
    done();
  };
  O.rotateSprite = function (cw) {
    const d = S.doc, w = d.w, h = d.h;
    H.pushDoc();
    for (const l of d.layers)
      for (const c of l.cels) {
        const src = c.data, dst = new Uint8ClampedArray(src.length);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const nx = cw ? h - 1 - y : y, ny = cw ? x : w - 1 - x;
            const si = (y * w + x) * 4, di = (ny * h + nx) * 4;
            for (let k = 0; k < 4; k++) dst[di + k] = src[si + k];
          }
        c.data = dst;
        c.dirty = true;
      }
    d.w = h; d.h = w;
    S.selection = null;
    R.ensureSize();
    done();
    R.fit();
  };
  O.resizeCanvas = function (nw, nh, ax, ay) {
    const d = S.doc;
    nw = U.clamp(Math.round(nw), 1, PN.MAX_CANVAS);
    nh = U.clamp(Math.round(nh), 1, PN.MAX_CANVAS);
    if (nw === d.w && nh === d.h) return;
    if (!PN.checkSize(nw, nh, d.layers.length, d.frameCount)) return;
    H.pushDoc();
    const ox = Math.round((nw - d.w) * ax), oy = Math.round((nh - d.h) * ay);
    for (const l of d.layers)
      for (const c of l.cels) {
        const dst = new Uint8ClampedArray(nw * nh * 4);
        for (let y = 0; y < d.h; y++) {
          const ty = y + oy;
          if (ty < 0 || ty >= nh) continue;
          for (let x = 0; x < d.w; x++) {
            const tx = x + ox;
            if (tx < 0 || tx >= nw) continue;
            const si = (y * d.w + x) * 4, di = (ty * nw + tx) * 4;
            for (let k = 0; k < 4; k++) dst[di + k] = c.data[si + k];
          }
        }
        c.data = dst;
        c.dirty = true;
      }
    d.w = nw; d.h = nh;
    S.selection = null;
    R.ensureSize();
    done();
    R.fit();
    toast(`Canvas is now ${nw} × ${nh}`);
  };
  O.scaleSprite = function (f) {
    const d = S.doc;
    const nw = Math.max(1, Math.round(d.w * f)), nh = Math.max(1, Math.round(d.h * f));
    if (nw > PN.MAX_CANVAS || nh > PN.MAX_CANVAS) return toast(`That would be too big (max ${PN.MAX_CANVAS} px)`);
    if (!PN.checkSize(nw, nh, d.layers.length, d.frameCount)) return;
    H.pushDoc();
    for (const l of d.layers)
      for (const c of l.cels) {
        const dst = new Uint8ClampedArray(nw * nh * 4);
        for (let y = 0; y < nh; y++)
          for (let x = 0; x < nw; x++) {
            const sx = Math.min(d.w - 1, Math.floor(x / f)), sy = Math.min(d.h - 1, Math.floor(y / f));
            const si = (sy * d.w + sx) * 4, di = (y * nw + x) * 4;
            for (let k = 0; k < 4; k++) dst[di + k] = c.data[si + k];
          }
        c.data = dst;
        c.dirty = true;
      }
    d.w = nw; d.h = nh;
    S.selection = null;
    R.ensureSize();
    done();
    R.fit();
    toast(`Sprite scaled to ${nw} × ${nh}`);
  };
  /** Draw an outline (in the main color) around everything on the current layer & frame */
  O.outline = function (diagonals) {
    const l = PN.curLayer();
    if (l.locked) return toast('This layer is locked');
    T.commitFloating();
    const d = S.doc, cel = PN.curCel(), src = U.copy(cel.data), c = S.primary, s = S.selection;
    const solid = (x, y) => x >= 0 && y >= 0 && x < d.w && y < d.h && src[(y * d.w + x) * 4 + 3] > 0;
    H.beginCel();
    let n = 0;
    for (let y = 0; y < d.h; y++)
      for (let x = 0; x < d.w; x++) {
        if (solid(x, y)) continue;
        if (s && !(x >= s.x && y >= s.y && x < s.x + s.w && y < s.y + s.h)) continue;
        let touch = solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1);
        if (!touch && diagonals) touch = solid(x - 1, y - 1) || solid(x + 1, y - 1) || solid(x - 1, y + 1) || solid(x + 1, y + 1);
        if (!touch) continue;
        const i = (y * d.w + x) * 4;
        cel.data[i] = c[0]; cel.data[i + 1] = c[1]; cel.data[i + 2] = c[2]; cel.data[i + 3] = 255;
        n++;
      }
    H.endCel();
    cel.dirty = true;
    PN.emit('pixels');
    R.request();
    toast(n ? `Outline added (${n} pixels)` : 'Nothing to outline on this layer yet');
  };
  /** Replace every pixel of the 2nd color with the main color, on this layer in all frames */
  O.replaceColor = function () {
    const d = S.doc, l = PN.curLayer(), a = S.secondary, b = S.primary;
    if (l.locked) return toast('This layer is locked');
    H.pushDoc();
    let n = 0;
    for (const c of l.cels) {
      const x = c.data;
      for (let i = 0; i < x.length; i += 4)
        if (x[i + 3] && x[i] === a[0] && x[i + 1] === a[1] && x[i + 2] === a[2]) { x[i] = b[0]; x[i + 1] = b[1]; x[i + 2] = b[2]; n++; }
      c.dirty = true;
    }
    done();
    toast(n ? `Recolored ${n} pixels` : 'No pixels of your 2nd color were found on this layer');
  };
  /** Snap every pixel of the current layer to the nearest palette color (great for imported images) */
  O.snapToPalette = function () {
    const l = PN.curLayer(), pal = S.palette.map(U.hexToRgba);
    if (!pal.length) return toast('Your palette is empty');
    H.pushDoc();
    const cache = new Map();
    for (const c of l.cels) {
      const x = c.data;
      for (let i = 0; i < x.length; i += 4) {
        if (!x[i + 3]) continue;
        x[i + 3] = x[i + 3] < 128 ? 0 : 255;
        if (!x[i + 3]) continue;
        const key = (x[i] << 16) | (x[i + 1] << 8) | x[i + 2];
        let best = cache.get(key);
        if (!best) {
          let bd = Infinity;
          for (const p of pal) {
            const dr = (p[0] - x[i]) * 0.3, dg = (p[1] - x[i + 1]) * 0.59, db = (p[2] - x[i + 2]) * 0.11;
            const dd = dr * dr + dg * dg + db * db;
            if (dd < bd) { bd = dd; best = p; }
          }
          cache.set(key, best);
        }
        x[i] = best[0]; x[i + 1] = best[1]; x[i + 2] = best[2];
      }
      c.dirty = true;
    }
    done();
    toast('Layer colors snapped to your palette');
  };
  // a sprite made by a puppet is read-only: every change to it goes through the puppet
  for (const k of Object.keys(O)) {
    if (k === 'selectLayer' || k === 'gotoFrame') continue;
    const f = O[k];
    O[k] = function (...a) { if (PN.rigmode && PN.rigmode.readOnly()) return toast('This sprite is made by a puppet: open the puppet to change it'); return f.apply(this, a); };
  }
})();

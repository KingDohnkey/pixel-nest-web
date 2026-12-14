'use strict';
/* Pixel Nest — document model, app state, events and undo history.
   Model:  doc -> layers[] -> cels[frame] -> RGBA pixel data.
   (Kept deliberately simple so other "modes" like 3D or painting can plug in later.) */
(function () {
  const U = PN.util;

  // ---------- events ----------
  const listeners = {};
  PN.on = (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); };
  PN.emit = (ev, data) => { (listeners[ev] || []).forEach((fn) => fn(data)); };

  // ---------- model ----------
  /** The biggest canvas (width or height) and brush the Art editor allows: one place, used everywhere. */
  PN.MAX_CANVAS = 2048; // measured: 4096 stutters (p95 ~50 ms per brush move); 2048 stays under 10 ms
  PN.MAX_BRUSH = 64;
  /** Total pixels in one sprite (width × height × layers × frames): every layer of every frame is kept whole in memory,
      so this keeps big animated sprites from running the app out of memory. 2048² × 32, 1024² × 128, 512² × 512 … */
  PN.MAX_DOC_PIXELS = 2048 * 2048 * 32;
  /** Would a sprite this big fit? If not, say so plainly and answer false. */
  PN.checkSize = function (w, h, layers, frames) {
    if (w * h * layers * frames <= PN.MAX_DOC_PIXELS) return true;
    PN.ui.toast(`That would make this sprite too big to edit smoothly (${w}×${h}, ${layers} layers × ${frames} frames). Try fewer frames or layers, or a smaller canvas.`);
    return false;
  };
  let uid = 1;
  PN.nextLayerId = () => uid++;
  PN.newCel = (w, h, data) => ({ data: data || new Uint8ClampedArray(w * h * 4), canvas: null, dirty: true });
  PN.newDoc = (w, h, frames = 1) => ({
    uid: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    w, h, frameCount: frames, fps: 8, layers: [], name: 'my-sprite',
  });
  /** A layer's key never changes and is saved with it (its id is remade every time a sprite opens): puppets pin parts by key. */
  PN.layerKey = () => 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  PN.addLayer = function (doc, name, opts, index) {
    const l = Object.assign({ id: uid++, name, visible: true, opacity: 1, locked: false, guide: false }, opts || {});
    if (!l.key) l.key = PN.layerKey();
    l.cels = [];
    for (let f = 0; f < doc.frameCount; f++) l.cels.push(PN.newCel(doc.w, doc.h));
    if (index == null || index >= doc.layers.length) doc.layers.push(l);
    else doc.layers.splice(index, 0, l);
    return l;
  };
  /** Mark only part of a cel as changed (x, y, w, h in pixels); grows to cover earlier marks. */
  PN.markCel = function (cel, x, y, w, h) {
    if (cel.dirty) return;
    const r = cel.dirtyRect;
    if (!r) { cel.dirtyRect = { x, y, w, h }; return; }
    const x0 = Math.min(r.x, x), y0 = Math.min(r.y, y);
    cel.dirtyRect = { x: x0, y: y0, w: Math.max(r.x + r.w, x + w) - x0, h: Math.max(r.y + r.h, y + h) - y0 };
  };
  PN.celCanvas = function (cel, w, h) {
    if (!cel.canvas || cel.canvas.width !== w || cel.canvas.height !== h) {
      cel.canvas = document.createElement('canvas');
      cel.canvas.width = w;
      cel.canvas.height = h;
      cel.dirty = true;
    }
    // dirty = the whole cel changed; dirtyRect = only that box changed (brush strokes), so only it gets uploaded
    if (cel.dirty || cel.dirtyRect) {
      const r = cel.dirty ? null : cel.dirtyRect;
      if (r) cel.canvas.getContext('2d').putImageData(new ImageData(cel.data, w, h), 0, 0, r.x, r.y, r.w, r.h);
      else cel.canvas.getContext('2d').putImageData(new ImageData(cel.data, w, h), 0, 0);
      cel.dirty = false;
      cel.dirtyRect = null;
      cel.rev = (cel.rev || 0) + 1; // saving uses this to re-encode only the cels that changed
    }
    return cel.canvas;
  };

  // ---------- app state ----------
  const S = (PN.state = {
    doc: null, layer: 0, frame: 0,
    primary: [58, 44, 78, 255], secondary: [255, 255, 255, 255],
    tool: 'pencil', brush: 1, brushShape: 'square', pixelPerfect: false,
    fillShape: false, mirrorX: false, mirrorY: false, contiguous: true,
    ditherPattern: 'checker', shadeMode: 'darken',
    zoom: 8, panX: 0, panY: 0,
    grid: true, guides: true, snap: true, showTileGrid: false, gridSize: 16, onion: false, tileMode: false,
    selection: null, floating: null, clipboard: null,
    palette: [], paletteName: '', recent: [],
    exportScale: 4, dirty: false,
  });
  PN.curLayer = () => S.doc.layers[S.layer];
  PN.curCel = () => S.doc.layers[S.layer].cels[S.frame];
  PN.layerById = (id) => S.doc.layers.find((l) => l.id === id);

  // ---------- history (undo / redo) ----------
  // Painting steps keep only the rectangle that changed (before + after), so big canvases stay cheap.
  // The whole history also has a memory budget: the oldest steps are dropped first.
  const H = (PN.history = { undo: [], redo: [], pending: null, max: 200, budget: 512 * 1048576 });
  H.reset = () => { H.undo = []; H.redo = []; H.pending = null; PN.emit('history'); };

  const sizeOf = (e) => (e.type === 'rig' ? (e.before.length + e.after.length) * 2 : e.type === 'cel' ? e.before.byteLength + e.after.byteLength : e.snap.layers.reduce((s, l) => s + l.cels.reduce((t, c) => t + (c ? c.byteLength : 0), 0), 0));
  H.bytes = () => H.undo.concat(H.redo).reduce((s, e) => s + sizeOf(e), 0);
  function push(entry) {
    H.undo.push(entry);
    H.redo = [];
    let total = H.bytes();
    while (H.undo.length > 1 && (H.undo.length > H.max || total > H.budget)) total -= sizeOf(H.undo.shift());
    S.dirty = true;
    PN.emit('history');
    PN.emit('edited');
  }
  /** The smallest rectangle where a and b differ (both w×h RGBA), or null if they're the same. */
  function diffRect(a, b, w, h) {
    if (a.length !== b.length) return { x: 0, y: 0, w, h };
    const x = new Uint32Array(a.buffer, a.byteOffset, a.length >> 2);
    const y = new Uint32Array(b.buffer, b.byteOffset, b.length >> 2);
    let x0 = w, x1 = -1, y0 = -1, y1 = -1;
    for (let r = 0; r < h; r++) {
      const o = r * w;
      let i = 0;
      while (i < w && x[o + i] === y[o + i]) i++;
      if (i === w) continue;
      let j = w - 1;
      while (x[o + j] === y[o + j]) j--;
      if (y0 < 0) y0 = r;
      y1 = r;
      if (i < x0) x0 = i;
      if (j > x1) x1 = j;
    }
    return y0 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  function cut(data, docW, r) {
    const out = new Uint8ClampedArray(r.w * r.h * 4);
    for (let row = 0; row < r.h; row++) { const s = ((r.y + row) * docW + r.x) * 4; out.set(data.subarray(s, s + r.w * 4), row * r.w * 4); }
    return out;
  }
  function paste(data, docW, r, patch) {
    for (let row = 0; row < r.h; row++) data.set(patch.subarray(row * r.w * 4, (row + 1) * r.w * 4), ((r.y + row) * docW + r.x) * 4);
  }
  H.snapshot = function () {
    const d = S.doc;
    return {
      w: d.w, h: d.h, frameCount: d.frameCount, fps: d.fps, layer: S.layer, frame: S.frame, rig: d.rig ? JSON.stringify(d.rig) : null,
      layers: d.layers.map((l) => Object.assign({}, l, { cels: l.cels.map((c) => (U.isEmpty(c.data) ? null : U.copy(c.data))) })), // blank cels: null
    };
  };
  H.restore = function (snap) {
    const d = S.doc;
    d.w = snap.w; d.h = snap.h; d.frameCount = snap.frameCount; d.fps = snap.fps;
    if (snap.rig) d.rig = JSON.parse(snap.rig); else delete d.rig;
    d.layers = snap.layers.map((l) => Object.assign({}, l, { cels: l.cels.map((c) => PN.newCel(snap.w, snap.h, c ? U.copy(c) : undefined)) }));
    S.layer = Math.min(snap.layer, d.layers.length - 1);
    S.frame = Math.min(snap.frame, d.frameCount - 1);
    S.selection = null;
  };
  /** Call BEFORE a structural change (layers, frames, canvas size...) */
  H.pushDoc = function () {
    H.flush();
    push({ type: 'doc', snap: H.snapshot() });
  };
  /** Puppet edits (bones, keys, pinning): a small undo step holding the rig before and after, as text.
      Call rigBegin() before changing doc.rig and rigEnd() after; nothing is kept if nothing changed. */
  H.rigBegin = function () {
    H.flush();
    H.rigPending = JSON.stringify(S.doc.rig || null);
  };
  H.rigEnd = function () {
    const before = H.rigPending;
    H.rigPending = null;
    if (before == null) return false;
    const after = JSON.stringify(S.doc.rig || null);
    if (after === before) return false;
    push({ type: 'rig', before, after });
    return true;
  };
  /** Call before / after painting into the current cel */
  H.beginCel = function () {
    if (H.pending) H.endCel();
    const l = PN.curLayer();
    H.pending = { layerId: l.id, frame: S.frame, before: U.copy(l.cels[S.frame].data) };
  };
  H.pendingBefore = () => H.pending && H.pending.before;
  H.endCel = function () {
    const p = H.pending;
    if (!p) return;
    H.pending = null;
    const l = PN.layerById(p.layerId);
    if (!l || !l.cels[p.frame]) return;
    const d = S.doc, after = l.cels[p.frame].data;
    if (p.before.length !== after.length) return; // the canvas changed size mid-stroke: that step is a whole-doc snapshot
    const r = diffRect(p.before, after, d.w, d.h);
    if (!r) return;
    push({ type: 'cel', layerId: p.layerId, frame: p.frame, docW: d.w, docH: d.h, rect: r, before: cut(p.before, d.w, r), after: cut(after, d.w, r) });
  };
  H.flush = function () {
    if (PN.tools) PN.tools.commitFloating();
    if (H.pending) H.endCel();
  };
  function applyCel(e, patch) {
    const d = S.doc;
    const idx = d.layers.findIndex((l) => l.id === e.layerId);
    if (idx < 0 || !d.layers[idx].cels[e.frame] || d.w !== e.docW || d.h !== e.docH) return;
    const cel = d.layers[idx].cels[e.frame];
    paste(cel.data, d.w, e.rect, patch);
    cel.dirty = true;
    S.layer = idx;
    S.frame = e.frame;
  }
  function after() {
    S.dirty = true;
    PN.emit('history');
    PN.emit('doc');
    PN.emit('edited');
    if (PN.render) PN.render.request();
  }
  H.doUndo = function () {
    H.flush();
    const e = H.undo.pop();
    if (!e) return false;
    if (e.type === 'cel') { applyCel(e, e.before); H.redo.push(e); }
    else if (e.type === 'rig') { S.doc.rig = JSON.parse(e.before); if (!S.doc.rig) delete S.doc.rig; H.redo.push(e); }
    else { const cur = H.snapshot(); H.restore(e.snap); H.redo.push({ type: 'doc', snap: cur }); }
    after();
    return true;
  };
  H.doRedo = function () {
    H.flush();
    const e = H.redo.pop();
    if (!e) return false;
    if (e.type === 'cel') { applyCel(e, e.after); H.undo.push(e); }
    else if (e.type === 'rig') { S.doc.rig = JSON.parse(e.after); if (!S.doc.rig) delete S.doc.rig; H.undo.push(e); }
    else { const cur = H.snapshot(); H.restore(e.snap); H.undo.push({ type: 'doc', snap: cur }); }
    after();
    return true;
  };
})();

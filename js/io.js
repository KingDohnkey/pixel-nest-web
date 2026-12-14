'use strict';
/* Pixel Nest — saving, opening, autosave and export */
(function () {
  const U = PN.util, S = PN.state, R = PN.render, T = PN.tools;
  const IO = (PN.io = {});
  const toast = (m) => PN.ui.toast(m);
  const MAX = PN.MAX_CANVAS;

  // ================= project files =================
  // Each cel remembers its last PNG and the revision it was made from (PN.celCanvas bumps cel.rev on every change),
  // so saving only re-encodes the cels that actually changed.
  const fresh = (c) => !c.dirty && !c.dirtyRect && c.png !== undefined && c.pngRev === c.rev;
  /** The cel's up-to-date canvas, or null if the cel is blank (blank cels never get a canvas just for saving). */
  function encodable(c, w, h) {
    if (U.isEmpty(c.data)) {
      if (!c.canvas) { c.dirty = false; c.dirtyRect = null; } // safe: celCanvas marks a new canvas dirty anyway
      c.png = null; c.pngRev = c.rev;
      return null;
    }
    const cv = PN.celCanvas(c, w, h); // brings the canvas up to date (and bumps c.rev if it changed)
    return cv;
  }
  function celPng(c, w, h) {
    if (fresh(c)) return c.png;
    const cv = encodable(c, w, h);
    if (cv) { c.png = cv.toDataURL('image/png'); c.pngRev = c.rev; }
    return c.png;
  }
  /** Encode changed cels in the background (toBlob doesn't block drawing), so the save after it is instant. */
  IO.prepareDoc = async function (d) {
    const jobs = [];
    let t0 = performance.now();
    for (const l of d.layers) for (const c of l.cels) {
      if (fresh(c)) continue;
      if (performance.now() - t0 > 8) { await new Promise((ok) => setTimeout(ok, 0)); t0 = performance.now(); } // many big cels: short breaks, no stutter
      if (fresh(c)) continue;
      const cv = encodable(c, d.w, d.h);
      if (!cv) continue;
      const rev = c.rev;
      jobs.push(new Promise((ok) => cv.toBlob((b) => {
        if (!b) return ok();
        const fr = new FileReader();
        fr.onload = () => { if (c.rev === rev && !c.dirty && !c.dirtyRect) { c.png = fr.result; c.pngRev = rev; } ok(); };
        fr.onerror = () => ok();
        fr.readAsDataURL(b);
      }, 'image/png')));
    }
    await Promise.all(jobs);
  };
  IO.serializeDoc = function (d, st = {}) {
    return {
      app: 'PixelNest', version: 1, uid: d.uid, name: d.name, w: d.w, h: d.h, fps: d.fps, frameCount: d.frameCount,
      palette: st.palette || S.palette, paletteName: st.paletteName || S.paletteName,
      ...(d.font ? { font: JSON.parse(JSON.stringify(d.font)) } : {}),
      settings: { mirrorX: !!st.mirrorX, mirrorY: !!st.mirrorY, tileMode: !!st.tileMode, onion: !!st.onion, gridSize: st.gridSize || 16, showTileGrid: !!st.showTileGrid, ...(Array.isArray(st.slice) ? { slice: st.slice.slice() } : {}) },
      ...(d.rig ? { rig: JSON.parse(JSON.stringify(d.rig)) } : {}),
      layers: d.layers.map((l) => ({
        key: l.key, name: l.name, visible: l.visible, opacity: l.opacity, locked: l.locked, guide: l.guide,
        cels: l.cels.map((c) => celPng(c, d.w, d.h)),
      })),
    };
  };
  IO.serialize = () => IO.serializeDoc(S.doc, S);
  IO.deserialize = async function (o) {
    if (!o || o.app !== 'PixelNest' || !o.w || !o.h || !Array.isArray(o.layers)) throw new Error('This is not a Pixel Nest project file');
    const doc = PN.newDoc(o.w, o.h, o.frameCount || 1);
    if (o.uid) doc.uid = o.uid;
    doc.name = o.name || 'my-sprite';
    doc.fps = o.fps || 8;
    if (o.font && typeof o.font === 'object') doc.font = PN.fonts.meta(o.font); // a font: one frame per letter
    if (o.rig && typeof o.rig === 'object') doc.rig = o.rig; // a puppet: bones, pinned parts and animations
    const c = document.createElement('canvas');
    c.width = o.w; c.height = o.h;
    const x = c.getContext('2d');
    for (const ld of o.layers) {
      const l = PN.addLayer(doc, ld.name || 'Layer', { ...(ld.key ? { key: ld.key } : {}), visible: ld.visible !== false, opacity: ld.opacity == null ? 1 : ld.opacity, locked: !!ld.locked, guide: !!ld.guide });
      for (let f = 0; f < doc.frameCount; f++) {
        const src = ld.cels && ld.cels[f];
        if (!src) continue;
        const img = await U.loadImage(src);
        x.clearRect(0, 0, o.w, o.h);
        x.drawImage(img, 0, 0);
        l.cels[f].data.set(x.getImageData(0, 0, o.w, o.h).data);
      }
    }
    return { doc, settings: o.settings || {}, palette: o.palette, paletteName: o.paletteName };
  };
  IO.saveProject = function () {
    T.commitFloating();
    const json = JSON.stringify(IO.serialize());
    U.download(new Blob([json], { type: 'application/json' }), U.safeName(S.doc.name) + '.pixnest');
    IO.autosaveNow();
    toast('Sprite file downloaded (it is also saved in your project automatically)');
  };

  IO.imageToDoc = function (img, name) {
    let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    if (w > MAX || h > MAX) { const s = Math.min(MAX / w, MAX / h); w = Math.round(w * s); h = Math.round(h * s); toast(`That image was big, so it was shrunk to ${w} × ${h}`); }
    const doc = PN.newDoc(w, h, 1);
    doc.name = (name || 'image').replace(/\.[^.]+$/, '');
    const l = PN.addLayer(doc, 'Layer 1');
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = false;
    x.drawImage(img, 0, 0, w, h);
    l.cels[0].data.set(x.getImageData(0, 0, w, h).data);
    return doc;
  };

  IO.openAny = async function (file) {
    if (!file) return;
    const asset = S.asset;
    const m = await PN.dash.importFile(file, true, asset ? asset.cat : undefined, asset ? asset.section : undefined);
    return m;
  };
  IO.openFile = async function () {
    IO.openAny(await U.pickFile('.pixnest,.json,image/png,image/gif,image/jpeg,image/webp'));
  };

  /** mode: 'layer' (new layer, pixels kept 1:1) or 'ref' (reference layer, scaled to fit) */
  IO.importImage = async function (mode, fileArg) {
    const file = fileArg || (await U.pickFile('image/*'));
    if (!file) return;
    let img;
    try { img = await U.loadImage(await U.readFile(file)); } catch (e) { return toast('' + e.message); }
    const d = S.doc, iw = img.naturalWidth, ih = img.naturalHeight;
    if (!PN.checkSize(d.w, d.h, d.layers.length + 1, d.frameCount)) return;
    const c = document.createElement('canvas');
    c.width = d.w; c.height = d.h;
    const x = c.getContext('2d');
    PN.history.pushDoc();
    let l;
    if (mode === 'ref') {
      const s = Math.min(d.w / iw, d.h / ih);
      x.imageSmoothingEnabled = s < 1;
      x.drawImage(img, Math.round((d.w - iw * s) / 2), Math.round((d.h - ih * s) / 2), iw * s, ih * s);
      l = PN.addLayer(d, 'Reference', { guide: true, opacity: 0.5, locked: true }, 0);
      const data = x.getImageData(0, 0, d.w, d.h).data;
      l.cels.forEach((cel) => cel.data.set(data));
      S.layer = Math.min(S.layer + 1, d.layers.length - 1);
      toast('Reference added at the bottom Trace over it on a layer above — it never gets exported.');
    } else {
      x.imageSmoothingEnabled = false;
      x.drawImage(img, 0, 0);
      l = PN.addLayer(d, file.name.replace(/\.[^.]+$/, '').slice(0, 30) || 'Image', {}, S.layer + 1);
      l.cels[S.frame].data.set(x.getImageData(0, 0, d.w, d.h).data);
      S.layer++;
      toast(iw > d.w || ih > d.h ? 'Image added as a layer (it was bigger than the canvas, so it got cropped)' : 'Image added as a new layer');
    }
    PN.emit('doc');
    R.request();
  };

  // ================= autosave (into the project database) =================
  // Old (v1) localStorage keys — only used to migrate sprites into a project once.
  IO.LEGACY_LIST = 'pixelnest.recent';
  IO.LEGACY_DOC = 'pixelnest.doc.';
  // Saves run one after another (never two at once), so an older save can't land after a newer one.
  let saving = Promise.resolve();
  /** Resolves when every save that has started is written. */
  IO.idle = () => saving;
  /** sync: read the pixels right now and start writing, skipping the queue (for page unload, which can't wait). */
  IO.autosaveNow = function (sync) {
    const meta = S.asset, d = S.doc;
    if (!d || !meta) return saving;
    if (meta.bakedFrom) { S.dirty = false; return saving; } // made by a puppet: only the puppet writes it
    if (sync) { const data = IO.serializeDoc(d, S); S.dirty = false; return PN.db.saveAsset(meta, data); }
    // remember this sprite's settings now: by the time encoding finishes another sprite may be open
    const st = { palette: S.palette.slice(), paletteName: S.paletteName, mirrorX: S.mirrorX, mirrorY: S.mirrorY, tileMode: S.tileMode, onion: S.onion, gridSize: S.gridSize, showTileGrid: S.showTileGrid, slice: S.slice };
    saving = saving.then(async () => {
      try {
        await IO.prepareDoc(d);
        const data = IO.serializeDoc(d, st);
        if (S.doc === d) S.dirty = false;
        const th = document.createElement('canvas');
        th.width = th.height = 96;
        const drawn = R.docThumb(th, d, false);
        meta.name = d.name;
        if (d.rig && d.rig.bones.length) meta.puppet = true; else delete meta.puppet; // puppets are hidden from sprite pickers (their animations show instead)
        meta.thumb = drawn ? th.toDataURL() : '';
        meta.info = `${d.w}×${d.h}${d.frameCount > 1 ? ' · ' + d.frameCount + ' frames' : ''}`;
        await PN.db.saveAsset(meta, data);
        PN.emit('autosave', 'ok');
      } catch (e) {
        console.warn('Autosave failed', e);
        if (S.doc === d) S.dirty = true;
        PN.emit('autosave', 'fail');
      }
    });
    return saving;
  };
  IO.autosave = U.debounce(() => IO.autosaveNow(), 1000);

  // ================= export =================
  const base = () => U.safeName(S.doc.name);
  const blobOf = (c) => new Promise((res) => c.toBlob(res, 'image/png'));

  IO.exportPNG = async function (scale = 1) {
    T.commitFloating();
    U.download(await blobOf(R.frameCanvas(S.frame, scale)), `${base()}${S.doc.frameCount > 1 ? '-frame' + (S.frame + 1) : ''}.png`);
    toast('PNG exported');
  };
  IO.sheetLayout = function (cols) {
    const n = S.doc.frameCount;
    cols = U.clamp(Math.round(cols) || n, 1, n);
    return { cols, rows: Math.ceil(n / cols) };
  };
  IO.exportSheet = async function (scale = 1, cols, withJson = true) {
    T.commitFloating();
    const d = S.doc, { cols: c, rows } = IO.sheetLayout(cols);
    const fw = d.w * scale, fh = d.h * scale;
    const sheet = document.createElement('canvas');
    sheet.width = fw * c; sheet.height = fh * rows;
    const x = sheet.getContext('2d');
    x.imageSmoothingEnabled = false;
    const frames = [];
    for (let f = 0; f < d.frameCount; f++) {
      const fx = (f % c) * fw, fy = Math.floor(f / c) * fh;
      x.drawImage(R.frameCanvas(f, scale), fx, fy);
      frames.push({ frame: f, x: fx, y: fy, w: fw, h: fh, duration: Math.round(1000 / d.fps) });
    }
    U.download(await blobOf(sheet), `${base()}-sheet.png`);
    if (withJson) {
      const meta = { image: `${base()}-sheet.png`, frameWidth: fw, frameHeight: fh, columns: c, rows, frameCount: d.frameCount, fps: d.fps, frames };
      setTimeout(() => U.download(new Blob([JSON.stringify(meta, null, 2)], { type: 'application/json' }), `${base()}-sheet.json`), 400);
    }
    toast('Sprite sheet exported');
  };
  IO.exportGIF = function (scale = 1) {
    T.commitFloating();
    const d = S.doc, frames = [];
    for (let f = 0; f < d.frameCount; f++) {
      const c = R.frameCanvas(f, scale);
      frames.push(c.getContext('2d').getImageData(0, 0, c.width, c.height).data);
    }
    const bytes = PN.encodeGIF(frames, d.w * scale, d.h * scale, 1000 / d.fps);
    U.download(new Blob([bytes], { type: 'image/gif' }), `${base()}.gif`);
    toast('Animated GIF exported');
    return bytes;
  };
})();

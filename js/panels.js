'use strict';
/* Pixel Nest — side panels: colors & palette, preview, layers, timeline */
(function () {
  const U = PN.util, S = PN.state, R = PN.render, T = PN.tools, O = PN.ops, H = PN.history;
  const P = (PN.panels = {});
  const el = U.el, ico = (n, s = 16) => PN.icon(n, s);
  const $ = (id) => document.getElementById(id);
  const iconBtn = (icon, tip, onclick, cls = '') => el('button', { class: 'btn icon ' + cls, 'data-tip': tip, html: ico(icon), onclick });
  const title = (icon, text, ...right) => el('div', { class: 'panel-title' }, el('span', { class: 'pt-ico', html: ico(icon, 14) }), el('span', null, text), el('div', { class: 'spacer' }), ...right);

  // ======================= COLORS =======================
  let hsl = [0, 0, 0], fromSlider = false;
  P.buildColors = function () {
    const root = $('colorPanel');
    root.innerHTML = '';
    const native = el('input', { type: 'color', class: 'hidden-color', tabindex: -1 });
    let nativeSlot = 'primary';
    native.addEventListener('input', () => { S[nativeSlot] = U.hexToRgba(native.value); PN.emit('color'); });
    native.addEventListener('change', () => PN.ui.useColor(S[nativeSlot]));
    const openNative = (slot) => { nativeSlot = slot; native.value = U.hex(S[slot]); native.click(); };

    const sw1 = el('button', { class: 'sw sw1', id: 'sw1', 'data-tip': '<b>Main color</b> — left-click paints with it<br><small>Click to open the full color picker</small>', onclick: () => openNative('primary') });
    const sw2 = el('button', { class: 'sw sw2', id: 'sw2', 'data-tip': '<b>2nd color</b> — right-click paints with it', onclick: () => openNative('secondary') });
    const swap = el('button', { class: 'btn icon tiny swapbtn', 'data-tip': 'Swap colors <kbd>X</kbd>', html: ico('swap', 13), onclick: P.swapColors });
    const hex = el('input', { class: 'field mono hex', id: 'hexIn', maxlength: 7, spellcheck: 'false', 'data-tip': 'Type a color code, like #ff8fab' });
    hex.addEventListener('change', () => { const c = U.hexToRgba(hex.value); if (c) { S.primary = c; PN.emit('color'); PN.ui.useColor(c); } else hex.value = U.hex(S.primary); });
    hex.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') hex.blur(); });

    const mk = (id, max, label, tip) => {
      const r = el('input', { type: 'range', min: 0, max, id, class: 'slider hsl' });
      r.addEventListener('input', onSlider);
      r.addEventListener('change', () => PN.ui.useColor(S.primary));
      return el('label', { class: 'slider-row', 'data-tip': tip }, el('span', null, label), r);
    };
    const sliders = el('div', { class: 'sliders' },
      mk('sH', 359, 'H', 'Hue — which color'), mk('sS', 100, 'S', 'Saturation — how colorful'), mk('sL', 100, 'L', 'Lightness — how bright'));

    root.append(
      title('palette', 'Colors'),
      el('div', { class: 'color-top' }, el('div', { class: 'swatches' }, sw2, sw1, swap), el('div', { class: 'color-side' }, hex, sliders)),
      native,
    );

    // palette
    const sel = el('select', { class: 'field pal-select', id: 'palSel', 'data-tip': 'Pick a palette — a small set of colors makes art look polished!' });
    sel.addEventListener('change', () => {
      if (!PN.palettes[sel.value]) return;
      S.palette = PN.palettes[sel.value].slice();
      S.paletteName = sel.value;
      PN.emit('palette');
      PN.emit('edited');
    });
    root.append(
      el('div', { class: 'pal-head' }, sel,
        iconBtn('plus', 'Add the main color to the palette', () => {
          const h = U.hex(S.primary);
          if (S.palette.includes(h)) return PN.ui.toast('That color is already in your palette');
          S.palette.push(h); markCustom();
        }, 'tiny'),
        iconBtn('minus', 'Remove the main color from the palette', () => {
          const h = U.hex(S.primary), i = S.palette.indexOf(h);
          if (i < 0) return PN.ui.toast('Pick a palette color first, then press this to remove it');
          S.palette.splice(i, 1); markCustom();
        }, 'tiny'),
        iconBtn('sparkle', 'Make a palette from the colors used in your sprite', P.paletteFromSprite, 'tiny'),
      ),
      el('div', { class: 'pal-grid', id: 'palGrid' }),
      el('div', { class: 'mini-title', 'data-tip': 'Shades of your main color, auto-generated with a hue shift (shadows go cooler, lights go warmer) — the pro trick for nicer shading!' }, 'Shade ramp ', el('small', null, '(click to use)'),
        el('button', { class: 'link', onclick: P.addRamp }, '+ add to palette')),
      el('div', { class: 'ramp', id: 'ramp' }),
      el('div', { class: 'mini-title' }, 'Recent'),
      el('div', { class: 'recent', id: 'recent' }),
    );
    P.renderPalette();
    P.updateColors();
    P.renderRecent();
  };
  function markCustom() {
    if (PN.palettes[S.paletteName]) S.paletteName = 'Custom';
    PN.emit('palette');
    PN.emit('edited');
  }
  function onSlider() {
    hsl = [+$('sH').value, $('sS').value / 100, $('sL').value / 100];
    S.primary = [...U.hslToRgb(hsl[0], hsl[1], hsl[2]), 255];
    fromSlider = true;
    PN.emit('color');
    fromSlider = false;
  }
  P.swapColors = function () {
    [S.primary, S.secondary] = [S.secondary, S.primary];
    PN.emit('color');
  };
  P.updateColors = function () {
    $('sw1').style.background = U.hex(S.primary);
    $('sw2').style.background = U.hex(S.secondary);
    const hex = $('hexIn');
    if (document.activeElement !== hex) hex.value = U.hex(S.primary);
    if (!fromSlider) {
      const n = U.rgbToHsl(S.primary[0], S.primary[1], S.primary[2]);
      hsl = [n[1] < 0.01 ? hsl[0] : n[0], n[1], n[2]];
      $('sH').value = Math.round(hsl[0]); $('sS').value = Math.round(hsl[1] * 100); $('sL').value = Math.round(hsl[2] * 100);
    }
    const [h, s, l] = hsl;
    const hs = (hh, ss, ll) => `hsl(${hh},${ss * 100}%,${ll * 100}%)`;
    $('sH').style.background = `linear-gradient(90deg, ${[0, 60, 120, 180, 240, 300, 360].map((x) => hs(x, Math.max(s, 0.5), 0.55)).join(',')})`;
    $('sS').style.background = `linear-gradient(90deg, ${hs(h, 0, l)}, ${hs(h, 1, l)})`;
    $('sL').style.background = `linear-gradient(90deg, #000, ${hs(h, s, 0.5)}, #fff)`;
    const cur = U.hex(S.primary);
    document.querySelectorAll('#palGrid .pal-sw').forEach((b) => b.classList.toggle('active', b.dataset.c === cur));
    P.renderRamp();
  };
  P.renderPalette = function () {
    const sel = $('palSel');
    sel.innerHTML = '';
    for (const n of Object.keys(PN.palettes)) sel.append(el('option', { value: n }, n));
    if (!PN.palettes[S.paletteName]) sel.append(el('option', { value: '__custom' }, S.paletteName || 'Custom'));
    sel.value = PN.palettes[S.paletteName] ? S.paletteName : '__custom';
    const g = $('palGrid');
    g.innerHTML = '';
    S.palette.forEach((c) => {
      const b = el('button', { class: 'pal-sw', 'data-c': c, style: { background: c }, title: c });
      b.addEventListener('mousedown', (e) => {
        const rgba = U.hexToRgba(c);
        if (e.button === 2) S.secondary = rgba; else S.primary = rgba;
        PN.emit('color');
      });
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      g.append(b);
    });
    if (!S.palette.length) g.append(el('div', { class: 'muted small' }, 'Empty palette — press + to add colors'));
    P.updateColors();
  };
  P.rampColors = function () {
    const base = S.primary, out = [];
    for (let i = -3; i <= 3; i++) {
      let c = [base[0], base[1], base[2]];
      for (let k = 0; k < Math.abs(i); k++) c = T.shadeColor(c, Math.sign(i), 0.1);
      out.push([...c, 255]);
    }
    return out;
  };
  P.renderRamp = function () {
    const r = $('ramp');
    if (!r) return;
    r.innerHTML = '';
    P.rampColors().forEach((c, i) => {
      const b = el('button', { class: 'ramp-sw' + (i === 3 ? ' mid' : ''), style: { background: U.hex(c) }, title: U.hex(c) });
      b.addEventListener('mousedown', (e) => { if (e.button === 2) S.secondary = c; else S.primary = c; PN.emit('color'); });
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      r.append(b);
    });
  };
  P.addRamp = function () {
    let n = 0;
    for (const c of P.rampColors()) { const h = U.hex(c); if (!S.palette.includes(h)) { S.palette.push(h); n++; } }
    markCustom();
    PN.ui.toast(n ? `Added ${n} shades to your palette` : 'Those shades are already in your palette');
  };
  P.paletteFromSprite = function () {
    const d = S.doc, set = new Set();
    for (const l of d.layers) {
      if (l.guide) continue;
      for (const c of l.cels) for (let i = 0; i < c.data.length; i += 4) if (c.data[i + 3]) { set.add(U.hex([c.data[i], c.data[i + 1], c.data[i + 2]])); if (set.size > 128) break; }
    }
    if (!set.size) return PN.ui.toast('Your sprite has no colors yet!');
    S.palette = [...set].sort((a, b) => U.rgbToHsl(...U.hexToRgba(a))[2] - U.rgbToHsl(...U.hexToRgba(b))[2]);
    S.paletteName = 'From sprite';
    PN.emit('palette');
    PN.emit('edited');
    PN.ui.toast(`Palette made from ${S.palette.length} colors in your sprite`);
  };
  P.renderRecent = function () {
    const r = $('recent');
    r.innerHTML = '';
    if (!S.recent.length) r.append(el('span', { class: 'muted small' }, 'Colors you paint with show up here'));
    S.recent.forEach((c) => {
      const b = el('button', { class: 'pal-sw small', style: { background: U.hex(c) }, title: U.hex(c) });
      b.addEventListener('mousedown', (e) => { if (e.button === 2) S.secondary = c; else S.primary = c; PN.emit('color'); });
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      r.append(b);
    });
  };

  // ======================= PREVIEW =======================
  let prevAnim = true, prevTile = false, prevFrame = 0, prevLast = 0;
  P.buildPreview = function () {
    const root = $('previewPanel');
    root.innerHTML = '';
    const animBtn = el('button', { class: 'btn icon tiny on', id: 'pvAnim', 'data-tip': 'Play the animation in the preview', html: ico('play', 13) });
    const tileBtn = el('button', { class: 'btn icon tiny', id: 'pvTile', 'data-tip': 'Preview as repeating tiles (3×3)', html: ico('tile', 13) });
    animBtn.onclick = () => { prevAnim = !prevAnim; animBtn.classList.toggle('on', prevAnim); P.drawPreview(); };
    tileBtn.onclick = () => { prevTile = !prevTile; tileBtn.classList.toggle('on', prevTile); P.drawPreview(); };
    const c = el('canvas', { id: 'prevCanvas', width: 260, height: 112 });
    root.append(title('eye', 'Preview', animBtn, tileBtn), el('div', { class: 'prev-wrap checker' }, c));
    requestAnimationFrame(loop);
  };
  function loop(t) {
    requestAnimationFrame(loop);
    const d = S.doc;
    if (!d || !prevAnim || d.frameCount < 2 || PN.app.playing) return;
    if (t - prevLast >= 1000 / d.fps) { prevLast = t; prevFrame = (prevFrame + 1) % d.frameCount; P.drawPreview(); }
  }
  const pvTmp = document.createElement('canvas');
  P.drawPreview = function () {
    const c = $('prevCanvas'), d = S.doc;
    if (!c || !d) return;
    if (PN.rigmode && PN.rigmode.on) { PN.rigmode.pvDirty = true; return; } // it draws the puppet itself
    const f = prevAnim && d.frameCount > 1 && !PN.app.playing ? prevFrame % d.frameCount : S.frame;
    pvTmp.width = d.w; pvTmp.height = d.h;
    R.composite(pvTmp.getContext('2d'), f, { live: f === S.frame });
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = false;
    x.clearRect(0, 0, c.width, c.height);
    const n = prevTile ? 3 : 1;
    let s = Math.min((c.width - 8) / (d.w * n), (c.height - 8) / (d.h * n));
    s = s >= 1 ? Math.floor(s) : s;
    const tw = d.w * s, th = d.h * s, ox = Math.floor((c.width - tw * n) / 2), oy = Math.floor((c.height - th * n) / 2);
    for (let ty = 0; ty < n; ty++) for (let tx = 0; tx < n; tx++) x.drawImage(pvTmp, ox + tx * tw, oy + ty * th, tw, th);
  };

  // ======================= LAYERS =======================
  P.buildLayers = function () {
    const root = $('layersPanel');
    root.innerHTML = '';
    const op = el('input', { type: 'range', min: 0, max: 100, class: 'slider', id: 'layerOpacity' });
    let pushed = false;
    op.addEventListener('pointerdown', () => { if (!pushed) { H.pushDoc(); pushed = true; } });
    op.addEventListener('input', () => { if (!pushed) { H.pushDoc(); pushed = true; } PN.curLayer().opacity = op.value / 100; $('opVal').textContent = op.value + '%'; R.request(); });
    op.addEventListener('change', () => { pushed = false; PN.emit('doc'); });
    root.append(
      title('layers', 'Layers',
        iconBtn('plus', 'New layer <kbd>Shift+N</kbd>', O.addLayer, 'tiny'),
        iconBtn('copy', 'Duplicate layer', O.duplicateLayer, 'tiny'),
        iconBtn('merge', 'Merge down into the layer below', O.mergeDown, 'tiny'),
        iconBtn('trash', 'Delete layer', O.deleteLayer, 'tiny')),
      el('div', { class: 'layer-list', id: 'layerList' }),
      el('div', { class: 'layer-foot' },
        el('span', { class: 'small muted' }, 'Opacity'), op, el('span', { class: 'small mono', id: 'opVal' }, '100%'),
        iconBtn('up', 'Move layer up', () => O.moveLayer(1), 'tiny'),
        iconBtn('down', 'Move layer down', () => O.moveLayer(-1), 'tiny'),
        iconBtn('image', 'Toggle <b>reference layer</b>: visible while you draw, never exported. Perfect for sketches & traced photos.', O.toggleGuide, 'tiny')),
    );
  };
  P.renderLayers = function () {
    const list = $('layerList'), d = S.doc;
    list.innerHTML = '';
    for (let i = d.layers.length - 1; i >= 0; i--) {
      const l = d.layers[i];
      const eye = el('button', { class: 'mini-btn' + (l.visible ? '' : ' off'), 'data-tip': 'Show / hide', html: ico(l.visible ? 'eye' : 'eyeOff', 15) });
      eye.onclick = (e) => { e.stopPropagation(); l.visible = !l.visible; PN.emit('doc'); PN.emit('edited'); R.request(); };
      const lock = el('button', { class: 'mini-btn' + (l.locked ? ' on' : ' off'), 'data-tip': 'Lock / unlock (locked layers can’t be drawn on)', html: ico(l.locked ? 'lock' : 'unlock', 14) });
      lock.onclick = (e) => { e.stopPropagation(); l.locked = !l.locked; PN.emit('doc'); PN.emit('edited'); };
      const th = el('canvas', { class: 'thumb checker', width: 34, height: 34 });
      const name = el('span', { class: 'layer-name', 'data-tip': 'Double-click to rename' }, l.name);
      name.ondblclick = (e) => {
        e.stopPropagation();
        const inp = el('input', { class: 'field rename', value: l.name, maxlength: 40 });
        name.replaceWith(inp);
        inp.focus(); inp.select();
        const finish = (ok) => { if (ok) O.renameLayer(i, inp.value); else P.renderLayers(); };
        inp.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') inp.blur(); if (ev.key === 'Escape') { inp.onblur = null; finish(false); } });
        inp.onblur = () => finish(true);
      };
      const row = el('div', { class: 'layer-row' + (i === S.layer ? ' active' : '') + (l.guide ? ' guide' : '') + (l.visible ? '' : ' hidden') },
        eye, lock, th, name, l.guide ? el('span', { class: 'badge', 'data-tip': 'Reference layer — not exported' }, 'ref') : null);
      row.addEventListener('mousedown', (e) => { if (e.target.closest('.mini-btn') || e.target.tagName === 'INPUT') return; O.selectLayer(i); });
      list.append(row);
      R.thumb(th, S.frame, i);
    }
    const l = PN.curLayer();
    $('layerOpacity').value = Math.round(l.opacity * 100);
    $('opVal').textContent = Math.round(l.opacity * 100) + '%';
  };
  P.refreshLayerThumbs = function () {
    const ths = document.querySelectorAll('#layerList .thumb'), d = S.doc;
    ths.forEach((th, k) => R.thumb(th, S.frame, d.layers.length - 1 - k));
  };

  // ======================= TIMELINE =======================
  P.buildTimeline = function () {
    const root = $('timeline');
    root.innerHTML = '';
    const fps = el('input', { type: 'number', min: 1, max: 60, class: 'field num', id: 'fpsIn', 'data-tip': 'Animation speed (frames per second). 6–12 feels good for pixel art.' });
    fps.addEventListener('change', () => O.setFps(+fps.value));
    fps.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') fps.blur(); });
    root.append(
      el('div', { class: 'tl-controls' },
        el('div', { class: 'tl-label', html: ico('film', 14) + '<span>Frames</span>' }),
        iconBtn('prev', 'Previous frame <kbd>←</kbd>', () => O.gotoFrame(S.frame - 1)),
        el('button', { class: 'btn icon play', id: 'playBtn', 'data-tip': 'Play / pause <kbd>Enter</kbd>', html: ico('play'), onclick: () => PN.app.togglePlay() }),
        iconBtn('next', 'Next frame <kbd>→</kbd>', () => O.gotoFrame(S.frame + 1)),
        el('label', { class: 'fps' }, fps, el('span', null, 'fps')),
        el('button', { class: 'btn icon', id: 'onionBtn', 'data-tip': '<b>Onion skin</b> <kbd>K</kbd><br>Shows the previous frame (pink) and next frame (blue) faintly', html: ico('onion'), onclick: () => PN.ui.toggle('onion') }),
      ),
      el('div', { class: 'frames', id: 'frames' }),
      el('div', { class: 'tl-controls' },
        iconBtn('plus', 'New empty frame <kbd>Alt+N</kbd>', () => O.addFrame(false)),
        iconBtn('copy', 'Duplicate this frame <kbd>Shift+D</kbd> — the easiest way to animate: copy, then change a little', () => O.addFrame(true)),
        iconBtn('left', 'Move frame left', () => O.moveFrame(-1)),
        iconBtn('right', 'Move frame right', () => O.moveFrame(1)),
        iconBtn('trash', 'Delete frame', O.deleteFrame),
      ),
    );
  };
  P.renderFrames = function () {
    const box = $('frames'), d = S.doc;
    if (!box) return; // Puppet mode shows its animation bar instead
    box.innerHTML = '';
    for (let f = 0; f < d.frameCount; f++) {
      const th = el('canvas', { class: 'checker', width: 44, height: 44 });
      const card = el('div', { class: 'frame-card' + (f === S.frame ? ' active' : '') }, th, el('span', null, f + 1));
      card.addEventListener('mousedown', () => O.gotoFrame(f));
      box.append(card);
      R.thumb(th, f);
    }
    const act = box.querySelector('.active');
    if (act) act.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    $('fpsIn').value = d.fps;
    $('onionBtn').classList.toggle('on', S.onion);
  };
  P.highlightFrame = function () {
    document.querySelectorAll('#frames .frame-card').forEach((c, i) => c.classList.toggle('active', i === S.frame));
  };
  P.refreshFrameThumbs = function () {
    document.querySelectorAll('#frames canvas').forEach((c, f) => R.thumb(c, f));
  };
})();

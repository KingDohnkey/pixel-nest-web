'use strict';
/* Pixel Nest — dialogs: welcome / new sprite, export, resize, scale, help */
(function () {
  const U = PN.util, S = PN.state, R = PN.render, IO = PN.io, O = PN.ops;
  const D = (PN.dialogs = {});
  const el = U.el, ico = (n, s = 16) => PN.icon(n, s);

  const TIPS = [
    'Start small! 16×16 is plenty for a first character.',
    'Hold Alt to grab a color from your art with any tool.',
    'Use a limited palette — fewer colors look more professional.',
    'Shadows look nicer when they shift toward blue/purple, not just darker. Try the Shade ramp!',
    'Mirror drawing (N) makes symmetrical characters twice as fast.',
    'Draw the outline first, then fill with the bucket (G).',
    'Duplicate a frame (Shift+D) and change just a little — that’s animation!',
    'Turn on Tile Mode (T) to make tiles that repeat without seams.',
    'Put a sketch or photo on a Reference layer to trace over it.',
    'Zoom out often (or watch the Preview) — pixel art is meant to be seen small.',
    'Pixel-perfect mode keeps your 1px lines clean, without chunky corners.',
    'Your work autosaves into your project. Use Backup on the dashboard to keep a copy safe.',
  ];
  D.tip = () => TIPS[Math.floor(Math.random() * TIPS.length)];

  // New sprites are now made from the project dashboard
  D.showNew = () => PN.app.showDashboard();

  // ==================== EXPORT ====================
  D.showExport = function () {
    PN.tools.commitFloating();
    const d = S.doc;
    let type = d.frameCount > 1 ? 'gif' : 'png', scale = S.exportScale || 4, cols = d.frameCount, json = true;
    const body = el('div', { class: 'exportdlg' });
    const types = [
      ['png', 'image', 'PNG image', 'This frame, crisp and transparent. Use it anywhere.'],
      ['sheet', 'grid', 'Sprite sheet', 'All frames side by side (+ a .json file) — what game engines want.'],
      ['gif', 'film', 'Animated GIF', 'Loops forever — perfect for sharing your animation.'],
    ];
    const typeRow = el('div', { class: 'type-row' });
    const scaleRow = el('div', { class: 'chips' });
    const sheetOpts = el('div', { class: 'sheet-opts' });
    const info = el('div', { class: 'export-info' });
    const prev = el('canvas', { width: 280, height: 160, class: 'checker export-prev' });
    const nameIn = el('input', { class: 'field', value: d.name, spellcheck: 'false' });
    nameIn.addEventListener('keydown', (e) => e.stopPropagation());
    nameIn.addEventListener('input', () => { d.name = nameIn.value; PN.emit('docname'); });
    const colsIn = el('input', { type: 'number', class: 'field num', min: 1, max: d.frameCount, value: cols });
    colsIn.addEventListener('input', () => { cols = +colsIn.value || 1; update(); });
    const jsonCb = el('input', { type: 'checkbox', checked: true });
    jsonCb.addEventListener('change', () => { json = jsonCb.checked; });
    sheetOpts.append(el('label', null, 'Columns ', colsIn), el('label', { class: 'cb' }, jsonCb, ' Also save frame data (.json)'));

    function update() {
      typeRow.querySelectorAll('.type-card').forEach((c) => c.classList.toggle('on', c.dataset.t === type));
      scaleRow.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', +c.dataset.s === scale));
      sheetOpts.style.display = type === 'sheet' ? '' : 'none';
      let w = d.w * scale, h = d.h * scale;
      if (type === 'sheet') { const L = IO.sheetLayout(cols); w *= L.cols; h *= L.rows; }
      info.innerHTML = `Output size: <b>${w} × ${h}</b> px` + (type === 'gif' ? ` · ${d.frameCount} frame${d.frameCount > 1 ? 's' : ''} at ${d.fps} fps` : '') +
        (type === 'gif' && d.frameCount === 1 ? '<br><small>Only 1 frame — add frames in the timeline to animate!</small>' : '');
      const x = prev.getContext('2d');
      x.clearRect(0, 0, prev.width, prev.height);
      x.imageSmoothingEnabled = false;
      const src = type === 'sheet' ? sheetPreview() : R.frameCanvas(S.frame, 1);
      let s = Math.min((prev.width - 10) / src.width, (prev.height - 10) / src.height);
      if (s >= 1) s = Math.floor(s);
      x.drawImage(src, (prev.width - src.width * s) / 2, (prev.height - src.height * s) / 2, src.width * s, src.height * s);
    }
    function sheetPreview() {
      const L = IO.sheetLayout(cols), c = document.createElement('canvas');
      c.width = d.w * L.cols; c.height = d.h * L.rows;
      const x = c.getContext('2d');
      for (let f = 0; f < d.frameCount; f++) x.drawImage(R.frameCanvas(f, 1), (f % L.cols) * d.w, Math.floor(f / L.cols) * d.h);
      return c;
    }
    types.forEach(([t, icon, name, desc]) => typeRow.append(el('div', { class: 'type-card', 'data-t': t, onclick: () => { type = t; update(); } },
      el('div', { class: 'tc-ico', html: ico(icon, 22) }), el('b', null, name), el('small', null, desc))));
    [1, 2, 3, 4, 5, 6, 8, 10].forEach((s) => scaleRow.append(el('button', { class: 'chip', 'data-s': s, onclick: () => { scale = s; S.exportScale = s; update(); } }, `${s}×`)));

    body.append(
      typeRow,
      el('div', { class: 'export-grid' },
        el('div', null,
          el('div', { class: 'mini-title' }, 'Size ', el('small', null, '(scaling up keeps pixels sharp — 1× is the real size)')), scaleRow,
          sheetOpts,
          el('div', { class: 'mini-title' }, 'File name'), nameIn,
          info),
        prev));
    update();
    PN.ui.modal({
      title: 'Export', body, wide: true,
      buttons: [
        { label: 'Cancel' },
        { label: 'Export', primary: true, action: () => {
          if (type === 'png') IO.exportPNG(scale);
          else if (type === 'sheet') IO.exportSheet(scale, cols, json);
          else IO.exportGIF(scale);
        } },
      ],
    });
  };

  // ==================== RESIZE CANVAS ====================
  D.showResize = function () {
    const d = S.doc;
    let ax = 0.5, ay = 0.5;
    const wIn = el('input', { type: 'number', class: 'field num', min: 1, max: PN.MAX_CANVAS, value: d.w });
    const hIn = el('input', { type: 'number', class: 'field num', min: 1, max: PN.MAX_CANVAS, value: d.h });
    const grid = el('div', { class: 'anchor-grid' });
    const draw = () => grid.querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.x === ax && +b.dataset.y === ay));
    for (const y of [0, 0.5, 1]) for (const x of [0, 0.5, 1]) grid.append(el('button', { 'data-x': x, 'data-y': y, onclick: () => { ax = x; ay = y; draw(); } }));
    draw();
    PN.ui.modal({
      title: 'Resize canvas',
      body: el('div', { class: 'resize-dlg' },
        el('p', { class: 'muted' }, 'Changes the canvas size without stretching your pixels. The anchor decides which side grows or gets cut.'),
        el('div', { class: 'row' }, el('label', null, 'Width ', wIn), el('label', null, 'Height ', hIn)),
        el('div', { class: 'row' }, el('span', null, 'Anchor'), grid)),
      buttons: [{ label: 'Cancel' }, { label: 'Resize', primary: true, action: () => O.resizeCanvas(+wIn.value, +hIn.value, ax, ay) }],
    });
  };
  D.showScale = function () {
    const d = S.doc;
    let close;
    const opts = [[0.5, '½×'], [2, '2×'], [3, '3×'], [4, '4×']];
    close = PN.ui.modal({
      title: 'Scale sprite',
      body: el('div', null,
        el('p', { class: 'muted' }, `Makes everything bigger or smaller (currently ${d.w} × ${d.h}). Scaling up makes each pixel a chunky block; scaling down loses detail.`),
        el('div', { class: 'chips big' }, opts.map(([f, label]) => el('button', { class: 'chip', onclick: () => { close(); O.scaleSprite(f); } }, `${label}  →  ${Math.max(1, Math.round(d.w * f))}×${Math.max(1, Math.round(d.h * f))}`)))),
      buttons: [{ label: 'Cancel' }],
    });
  };

  // ==================== HELP ====================
  const SHORTCUTS = [
    ['Tools', [['B', 'Pencil'], ['E', 'Eraser'], ['G', 'Fill bucket'], ['I', 'Color picker'], ['L', 'Line'], ['U', 'Rectangle'], ['O', 'Ellipse'], ['D', 'Dither brush'], ['S', 'Shading brush'], ['M', 'Select'], ['V', 'Move'], ['H', 'Hand']]],
    ['Drawing', [['Right-click', 'Paint with 2nd color'], ['Alt (hold)', 'Quick color picker'], ['Shift', 'Straight lines / squares / circles'], ['[  ]', 'Brush smaller / bigger'], ['X', 'Swap colors'], ['N / Shift+M', 'Mirror left-right / top-bottom'], ['F', 'Filled shapes on/off']]],
    ['View', [['Space (hold)', 'Pan around'], ['Mouse wheel', 'Zoom'], ['+  /  −', 'Zoom in / out'], ['0', 'Fit to screen'], ['#  or  \'', 'Pixel grid'], ['T', 'Tile mode'], ['Tab', 'Hide / show panels']]],
    ['Edit', [['Ctrl+Z / Ctrl+Y', 'Undo / redo'], ['Ctrl+C / X / V', 'Copy / cut / paste'], ['Ctrl+A / Ctrl+D', 'Select all / deselect'], ['Delete', 'Clear selection'], ['Arrows', 'Nudge selection'], ['Enter', 'Drop pasted pixels / play']]],
    ['Animation', [['Alt+N', 'New frame'], ['Shift+D', 'Duplicate frame'], ['←  →', 'Previous / next frame'], ['Enter', 'Play / pause'], ['K', 'Onion skin']]],
    ['Files', [['Home button', 'New sprite / templates'],['Ctrl+O', 'Open'], ['Ctrl+S', 'Save project'], ['Ctrl+E', 'Export'], ['Ctrl+Shift+E', 'Quick export PNG']]],
  ];
  D.showHelp = function () {
    const grid = el('div', { class: 'help-grid' });
    SHORTCUTS.forEach(([h, rows]) => grid.append(el('div', { class: 'help-box' }, el('h4', null, h),
      el('table', null, rows.map(([k, v]) => el('tr', null, el('td', null, el('kbd', null, k)), el('td', null, v)))))));
    PN.ui.modal({ title: 'Shortcuts & controls', body: el('div', null, grid, el('p', { class: 'tipline' }, PN.iconEl('sparkle', 12), D.tip())), wide: true, buttons: [{ label: 'Pixel Art 101 →', action: () => setTimeout(D.showTips, 0) }, { label: 'Got it!', primary: true }] });
  };
  const LESSONS = [
    ['Start tiny', 'Begin with 16×16 or 32×32. Small canvases teach you to say a lot with a few pixels — and you finish faster.'],
    ['Pick a palette first', 'Choose a palette (like Sweetie 16 or PICO-8) and stick to it. Limits make your art look cohesive.'],
    ['Silhouette → outline → colors', 'Block in the shape with one color, clean up the outline, then fill in flat colors before any shading.'],
    ['Pick one light direction', 'Decide where light comes from (usually top-left). Lit sides get lighter colors, the opposite sides get shadows.'],
    ['Hue-shift your shades', 'Instead of just darker, shadows lean cool (blue/purple) and highlights lean warm (yellow). The Shade ramp does this for you!'],
    ['Avoid “pillow shading”', 'Shading every edge darker toward the outside looks puffy. Follow your light direction instead.'],
    ['Clean lines', 'Keep line segments in steady steps (1-1-1, 2-2-2, 1-2-1-2). Pixel-perfect mode removes clumpy corners for you.'],
    ['Use mirror for characters', 'Most characters face forward symmetrically. Draw one half with mirror on, then break the symmetry a little at the end.'],
    ['Use Tile mode for tiles', 'With Tile mode on you see your tile repeated — fix any seams or obvious repeating spots.'],
    ['Animate with few frames', 'A 2–4 frame idle or walk loop at 6–10 fps already looks great. Duplicate a frame and change only what moves.'],
    ['Onion skin is your friend', 'It shows the previous and next frames faintly so your movement stays smooth.'],
    ['Check it small', 'Look at the Preview panel often. If it reads well at 1×, it’s good.'],
  ];
  D.showTips = function () {
    PN.ui.modal({
      title: 'Pixel Art 101', wide: true,
      body: el('div', { class: 'lessons' }, LESSONS.map(([h, t]) => el('div', { class: 'lesson' }, el('b', null, h), el('p', null, t)))),
      buttons: [{ label: 'Thanks!', primary: true }],
    });
  };
  D.showAbout = function () {
    const m = PN.mascot(4);
    m.className = 'bob';
    PN.ui.modal({
      title: 'About Pixel Nest',
      body: el('div', { class: 'about' }, m, el('div', null,
        el('p', null, el('b', null, 'Pixel Nest'), ' is your own little pixel art studio for making game art.'),
        el('p', { class: 'muted' }, 'Everything runs right in your browser — no internet needed. Your work autosaves here, and project files (.pixnest) can be downloaded to keep forever.'),
        el('p', { class: 'muted small' }, 'Planned next: more brushes, tilemap painting, a painting mode and a 3D voxel mode.'))),
      buttons: [{ label: 'Close', primary: true }],
    });
  };
})();

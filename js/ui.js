'use strict';
/* Pixel Nest — UI shell: toolbar, options bar, menus, status bar, keyboard & mouse */
(function () {
  const U = PN.util, S = PN.state, R = PN.render, T = PN.tools, H = PN.history, O = PN.ops;
  const ui = (PN.ui = {});
  const el = U.el, ico = (n, s = 18) => PN.icon(n, s);
  const $ = (id) => document.getElementById(id);

  // ==================== toast / tooltip / modal ====================
  let toastT;
  ui.toast = function (msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('show');
    void t.offsetWidth;
    t.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('show'), 2600);
  };
  ui.initTooltips = function () {
    const tip = $('tip');
    let cur = null, timer;
    document.addEventListener('mouseover', (e) => {
      const t = e.target.closest && e.target.closest('[data-tip]');
      if (t === cur) return;
      cur = t;
      clearTimeout(timer);
      tip.classList.remove('show');
      if (!t) return;
      timer = setTimeout(() => {
        tip.innerHTML = t.dataset.tip;
        const r = t.getBoundingClientRect();
        tip.classList.add('show');
        const tr = tip.getBoundingClientRect();
        let x, y;
        if (t.closest('#toolbar')) { x = r.right + 10; y = r.top + r.height / 2 - tr.height / 2; }
        else { x = r.left + r.width / 2 - tr.width / 2; y = r.bottom + 8; if (y + tr.height > innerHeight - 4) y = r.top - tr.height - 8; }
        tip.style.left = U.clamp(x, 4, innerWidth - tr.width - 4) + 'px';
        tip.style.top = U.clamp(y, 4, innerHeight - tr.height - 4) + 'px';
      }, 380);
    });
    document.addEventListener('mousedown', () => { clearTimeout(timer); tip.classList.remove('show'); });
  };
  ui.modal = function ({ title, body, buttons = [], wide, onClose, closable = true }) {
    const back = el('div', { class: 'modal-back' });
    const box = el('div', { class: 'modal' + (wide ? ' wide' : '') });
    let closed = false;
    const close = (v) => {
      if (closed) return;
      closed = true;
      back.remove();
      document.removeEventListener('keydown', key, true);
      if (onClose) onClose(v);
    };
    function key(e) {
      if (e.key === 'Escape' && closable && back === $('modalRoot').lastElementChild) { e.stopPropagation(); e.preventDefault(); close(); }
    }
    const head = el('div', { class: 'modal-head' }, title ? el('h2', null, title) : el('span'));
    if (closable) head.append(el('button', { class: 'btn icon ghost', html: ico('x'), onclick: () => close() }));
    box.append(head, body);
    if (buttons.length) {
      const row = el('div', { class: 'modal-foot' });
      buttons.forEach((b) => row.append(el('button', { class: 'btn' + (b.primary ? ' primary' : ''), onclick: () => { const r = b.action && b.action(); if (r !== false) close(b.value); } }, b.label)));
      box.append(row);
    }
    back.append(box);
    back.addEventListener('mousedown', (e) => { if (e.target === back && closable) close(); });
    document.addEventListener('keydown', key, true);
    $('modalRoot').append(back);
    const first = box.querySelector('.modal-foot .primary');
    if (first) setTimeout(() => first.focus(), 30);
    return close;
  };
  /** A small popup menu of [label, action, icon] items, under a button (its right edge, or its left with alignLeft) or at a right-click spot ({left, top, bottom}).
      Clicking outside or pressing Escape closes it. Used by the dashboard and the game editor. */
  ui.popMenu = function (btn, items, alignLeft) {
    document.querySelectorAll('.menu.pop').forEach((m) => m.remove());
    const close = () => { box.remove(); document.removeEventListener('mousedown', off, true); document.removeEventListener('keydown', off, true); };
    const off = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !box.contains(e.target)) { if (e.type === 'keydown') { e.preventDefault(); e.stopPropagation(); } close(); } };
    const box = U.el('div', { class: 'menu pop' }, items.map(([label, fn, icon]) => U.el('div', { class: 'menu-item', onclick: () => { close(); fn(); } }, U.el('span', { class: 'mi-check' }, icon ? PN.iconEl(icon, 12) : null), U.el('span', { class: 'mi-label' }, label))));
    document.body.append(box);
    const r = btn.getBoundingClientRect ? btn.getBoundingClientRect() : btn, br = { width: box.offsetWidth, height: box.offsetHeight }; // offset*: its size without the opening animation's shrink
    box.style.left = U.clamp(r.right != null && !alignLeft ? r.right - br.width : r.left, 6, innerWidth - br.width - 6) + 'px'; // a button: line up under it; a spot: open there
    const top = r.top != null ? r.top : r.bottom;
    box.style.top = (r.bottom + br.height + 8 > innerHeight ? top - br.height - 6 : r.bottom + 6) + 'px';
    setTimeout(() => { document.addEventListener('mousedown', off, true); document.addEventListener('keydown', off, true); }, 0);
  };
  ui.isModalOpen = () => $('modalRoot').children.length > 0;
  ui.hideTip = () => $('tip').classList.remove('show');
  ui.confirm = (msg, okLabel = 'Yes', title = 'Are you sure?') =>
    new Promise((res) => {
      let v = false;
      ui.modal({ title, body: el('p', null, msg), buttons: [{ label: 'Cancel' }, { label: okLabel, primary: true, action: () => { v = true; } }], onClose: () => res(v) });
    });

  // ==================== colors used ====================
  ui.useColor = function (c) {
    if (!c || !c[3]) return;
    const h = U.hex(c);
    S.recent = [c.slice(), ...S.recent.filter((r) => U.hex(r) !== h)].slice(0, 14);
    PN.panels.renderRecent();
  };

  // ==================== toggles ====================
  const TOGGLE_MSG = {
    mirrorX: ['Mirror drawing on (left ↔ right)', 'Mirror drawing off'],
    mirrorY: ['Vertical mirror on (top ↕ bottom)', 'Vertical mirror off'],
    tileMode: ['Tile mode on — your sprite repeats so you can see the seams', 'Tile mode off'],
    onion: ['Onion skin on — pink = previous frame, blue = next', 'Onion skin off'],
    grid: ['Pixel grid on', 'Pixel grid off'],
    showTileGrid: ['Tile grid on', 'Tile grid off'],
    fillShape: ['Filled shapes', 'Outline shapes'],
    pixelPerfect: ['Pixel-perfect on', 'Pixel-perfect off'],
    guides: ['Guide lines shown', 'Guide lines hidden (they stay off for every sprite until you turn them back on)'],
    snap: ['Snapping on — moved things stick to the middle and edges', 'Snapping off'],
  };
  const KEEP = ['guides', 'snap']; // remembered between sessions
  ui.remember = function (key) { if (KEEP.includes(key)) try { localStorage.setItem('pixelnest.art.' + key, S[key] ? '1' : '0'); } catch (e) { /* ignore */ } };
  ui.recall = function () { for (const k of KEEP) try { const v = localStorage.getItem('pixelnest.art.' + k); if (v != null) S[k] = v === '1'; } catch (e) { /* ignore */ } };
  ui.toggle = function (key) {
    S[key] = !S[key];
    ui.remember(key);
    if (key === 'guides') A().guideNote();
    if (TOGGLE_MSG[key]) ui.toast(TOGGLE_MSG[key][S[key] ? 0 : 1]);
    PN.emit('options');
    R.request();
  };

  // ==================== theme ====================
  ui.setTheme = function (t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('pixelnest.theme', t); } catch (e) { /* ignore */ }
    R.setTheme();
    const b = $('themeBtn');
    if (b) b.innerHTML = ico(t === 'night' ? 'sun' : 'moon');
  };
  ui.toggleTheme = () => ui.setTheme(document.documentElement.dataset.theme === 'night' ? 'peach' : 'night');

  // ==================== top bar & menus ====================
  const A = () => PN.app;
  ui.menus = () => [
    { name: 'File', items: [
      { label: '← Back to Art', act: () => A().showDashboard() },
      { label: 'New sprite…', act: () => A().showDashboard() },
      { label: 'Import image or .pixnest into project…', key: 'Ctrl+O', act: PN.io.openFile },
      { sep: 1 },
      { label: 'Save now', key: 'Ctrl+S', act: () => A().saveNow() },
      { label: 'Download sprite file (.pixnest)', act: PN.io.saveProject },
      { label: 'Export…', key: 'Ctrl+E', act: PN.dialogs.showExport },
      { label: 'Quick export PNG', key: 'Ctrl+Shift+E', act: () => PN.io.exportPNG(S.exportScale || 4) },
      { sep: 1 },
      { label: 'Import image as a layer…', act: () => PN.io.importImage('layer') },
      { label: 'Add reference image…', act: () => PN.io.importImage('ref') },
    ] },
    { name: 'Edit', items: [
      { label: 'Undo', key: 'Ctrl+Z', act: A().undo },
      { label: 'Redo', key: 'Ctrl+Y', act: A().redo },
      { sep: 1 },
      { label: 'Cut', key: 'Ctrl+X', act: () => T.copy(true) },
      { label: 'Copy', key: 'Ctrl+C', act: () => T.copy(false) },
      { label: 'Paste', key: 'Ctrl+V', act: () => T.paste() },
      { label: 'Clear selection / layer', key: 'Del', act: T.clear },
      { sep: 1 },
      { label: 'Select all', key: 'Ctrl+A', act: T.selectAll },
      { label: 'Deselect', key: 'Ctrl+D', act: T.deselect },
    ] },
    { name: 'Image', items: [
      { label: 'Add text…', act: () => PN.studio.textDialog() },
      { sep: 1 },
      { label: 'Flip horizontal (layer/selection)', key: 'Shift+H', act: () => O.flip('h') },
      { label: 'Flip vertical (layer/selection)', key: 'Shift+V', act: () => O.flip('v') },
      { sep: 1 },
      { label: 'Flip whole sprite horizontally', act: () => O.flipSprite('h') },
      { label: 'Flip whole sprite vertically', act: () => O.flipSprite('v') },
      { label: 'Rotate sprite 90° clockwise', act: () => O.rotateSprite(true) },
      { label: 'Rotate sprite 90° counter-clockwise', act: () => O.rotateSprite(false) },
      { sep: 1 },
      { label: 'Resize canvas…', act: PN.dialogs.showResize },
      { label: 'Scale sprite…', act: PN.dialogs.showScale },
      { sep: 1 },
      { label: 'Add outline (main color)', act: () => O.outline(false) },
      { label: 'Add thick outline (incl. corners)', act: () => O.outline(true) },
      { label: 'Replace 2nd color with main color', act: O.replaceColor },
      { label: 'Snap layer colors to palette', act: O.snapToPalette },
    ] },
    { name: 'Layer', items: [
      { label: 'New layer', key: 'Shift+N', act: O.addLayer },
      { label: 'Duplicate layer', act: O.duplicateLayer },
      { label: 'Delete layer', act: O.deleteLayer },
      { sep: 1 },
      { label: 'Move layer up', act: () => O.moveLayer(1) },
      { label: 'Move layer down', act: () => O.moveLayer(-1) },
      { label: 'Merge down', act: O.mergeDown },
      { label: 'Flatten all layers', act: O.flattenAll },
      { sep: 1 },
      { label: 'Reference layer (not exported)', check: () => PN.curLayer().guide, act: O.toggleGuide },
      { label: 'Clear this layer (this frame)', act: O.clearLayerFrame },
    ] },
    { name: 'Frame', items: [
      { label: 'New frame', key: 'Alt+N', act: () => O.addFrame(false) },
      { label: 'Duplicate frame', key: 'Shift+D', act: () => O.addFrame(true) },
      { label: 'Delete frame', act: O.deleteFrame },
      { sep: 1 },
      { label: 'Play / pause', key: 'Enter', act: () => A().togglePlay() },
      { label: 'Onion skin', key: 'K', check: () => S.onion, act: () => ui.toggle('onion') },
    ] },
    { name: 'View', items: [
      { label: 'Pixel grid', key: '#', check: () => S.grid, act: () => ui.toggle('grid') },
      { label: 'Guide lines', check: () => S.guides, act: () => ui.toggle('guides') },
      { label: 'Snap to middle & edges', check: () => S.snap, act: () => ui.toggle('snap') },
      { label: 'Tile grid', check: () => S.showTileGrid, act: () => ui.toggle('showTileGrid') },
      { label: 'Tile grid size…', act: askGridSize },
      { label: 'Tile mode (repeat preview)', key: 'T', check: () => S.tileMode, act: () => ui.toggle('tileMode') },
      { sep: 1 },
      { label: 'Mirror left ↔ right', key: 'N', check: () => S.mirrorX, act: () => ui.toggle('mirrorX') },
      { label: 'Mirror top ↕ bottom', key: 'Shift+M', check: () => S.mirrorY, act: () => ui.toggle('mirrorY') },
      { sep: 1 },
      { label: 'Zoom in', key: '+', act: () => R.zoomStep(1) },
      { label: 'Zoom out', key: '−', act: () => R.zoomStep(-1) },
      { label: 'Fit to screen', key: '0', act: R.fit },
      { label: 'Hide / show panels', key: 'Tab', act: () => document.body.classList.toggle('zen') },
      { sep: 1 },
      { label: 'Night mode', check: () => document.documentElement.dataset.theme === 'night', act: ui.toggleTheme },
    ] },
    { name: 'Help', items: [
      { label: 'Shortcuts & controls', key: '?', act: PN.dialogs.showHelp },
      { label: 'Pixel Art 101', act: PN.dialogs.showTips },
      { label: 'About Pixel Nest', act: PN.dialogs.showAbout },
    ] },
  ];
  function askGridSize() {
    const inp = el('input', { type: 'number', class: 'field num', min: 2, max: 256, value: S.gridSize });
    inp.addEventListener('keydown', (e) => e.stopPropagation());
    ui.modal({
      title: 'Tile grid size',
      body: el('div', null, el('p', { class: 'muted' }, 'Draws a stronger grid every N pixels — handy for tilesets (16 or 32 are common).'),
        el('div', { class: 'chips' }, [8, 16, 24, 32, 48, 64].map((n) => el('button', { class: 'chip', onclick: () => { inp.value = n; } }, n))), el('label', null, 'Size ', inp)),
      buttons: [{ label: 'Cancel' }, { label: 'OK', primary: true, action: () => { S.gridSize = U.clamp(+inp.value || 16, 2, 256); S.showTileGrid = true; PN.emit('options'); R.request(); } }],
    });
  }

  let openMenu = null;
  function closeMenu() {
    if (!openMenu) return;
    openMenu.box.remove();
    openMenu.btn.classList.remove('open');
    openMenu = null;
  }
  function showMenu(btn, m) {
    closeMenu();
    const box = el('div', { class: 'menu' });
    for (const it of m.items) {
      if (it.sep) { box.append(el('div', { class: 'menu-sep' })); continue; }
      const checked = it.check ? it.check() : null;
      box.append(el('div', { class: 'menu-item', onclick: () => { closeMenu(); it.act(); } },
        el('span', { class: 'mi-check' }, checked ? '✓' : ''), el('span', { class: 'mi-label' }, it.label), it.key ? el('kbd', null, it.key) : null));
    }
    const r = btn.getBoundingClientRect();
    box.style.left = r.left + 'px';
    box.style.top = r.bottom + 6 + 'px';
    document.body.append(box);
    btn.classList.add('open');
    openMenu = { btn, box };
  }
  ui.buildTopbar = function () {
    const logo = PN.mascot(2);
    logo.className = 'logo bob-hover';
    $('logo').replaceWith(logo);
    const bar = $('menubar');
    ui.menus().forEach((m) => {
      const b = el('button', { class: 'menu-btn' }, m.name);
      b.addEventListener('mousedown', (e) => { e.stopPropagation(); if (openMenu && openMenu.btn === b) closeMenu(); else showMenu(b, ui.menus().find((x) => x.name === m.name)); });
      b.addEventListener('mouseenter', () => { if (openMenu && openMenu.btn !== b) showMenu(b, ui.menus().find((x) => x.name === m.name)); });
      bar.append(b);
    });
    document.addEventListener('mousedown', (e) => { if (openMenu && !e.target.closest('.menu')) closeMenu(); });

    const name = $('docName');
    name.addEventListener('input', () => { S.doc.name = name.value; PN.emit('edited'); });
    name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); });

    const q = $('quick');
    const qb = (icon, tip, fn, id) => el('button', { class: 'btn icon', id, 'data-tip': tip, html: ico(icon), onclick: fn });
    q.append(
      qb('undo', 'Undo <kbd>Ctrl+Z</kbd>', () => A().undo(), 'undoBtn'),
      qb('redo', 'Redo <kbd>Ctrl+Y</kbd>', () => A().redo(), 'redoBtn'),
      el('div', { class: 'vsep' }),
      qb('save', 'Save now <kbd>Ctrl+S</kbd> (it also autosaves)', () => A().saveNow()),
      el('button', { class: 'btn primary', 'data-tip': 'Export PNG, sprite sheet or GIF <kbd>Ctrl+E</kbd>', html: ico('export', 16) + '<span>Export</span>', onclick: PN.dialogs.showExport }),
      el('div', { class: 'vsep' }),
      qb('moon', 'Day / night theme', ui.toggleTheme, 'themeBtn'),
      qb('help', 'Shortcuts & tips <kbd>?</kbd>', PN.dialogs.showHelp),
    );
  };
  ui.updateHistoryBtns = function () {
    $('undoBtn').disabled = !H.undo.length;
    $('redoBtn').disabled = !H.redo.length;
  };

  // ==================== toolbar ====================
  ui.buildToolbar = function () {
    if (PN.rigmode && PN.rigmode.on) return PN.rigmode.buildToolbar();
    const tb = $('toolbar');
    tb.innerHTML = '';
    tb.append(el('button', { class: 'tool-btn mode-btn', 'data-tip': '<b>Puppet mode</b><br><small>Animate this drawing with bones: pose it, and every animation becomes a game sprite</small>', html: ico('bone', 20), onclick: () => PN.rigmode.enter() }), el('div', { class: 'tool-sep' }));
    const groups = [['pencil', 'eraser', 'bucket', 'picker'], ['line', 'rect', 'ellipse'], ['dither', 'shade'], ['select', 'move', 'hand']];
    groups.forEach((g, gi) => {
      if (gi) tb.append(el('div', { class: 'tool-sep' }));
      g.forEach((id) => {
        const t = T.byId(id);
        tb.append(el('button', { class: 'tool-btn', 'data-tool': id, 'data-tip': `<b>${t.name}</b> <kbd>${t.key}</kbd><br><small>${t.tip}</small>`, html: ico(t.icon, 20), onclick: () => T.setTool(id) }));
      });
    });
    tb.append(el('div', { class: 'spacer' }));
    tb.append(el('div', { class: 'tb-colors', 'data-tip': 'Main / 2nd color' }, el('div', { class: 'tbc2', id: 'tbc2' }), el('div', { class: 'tbc1', id: 'tbc1' })));
  };
  ui.updateToolbar = function () {
    if (PN.rigmode && PN.rigmode.on) return;
    const eff = T.effective();
    document.querySelectorAll('.tool-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tool === S.tool);
      b.classList.toggle('temp', b.dataset.tool === eff && eff !== S.tool);
    });
    $('tbc1').style.background = U.hex(S.primary);
    $('tbc2').style.background = U.hex(S.secondary);
  };

  // ==================== options bar ====================
  function chip(label, key, tip, iconName) {
    const b = el('button', { class: 'chip' + (S[key] ? ' on' : ''), 'data-tip': tip, onclick: () => { S[key] = !S[key]; ui.remember(key); if (key === 'guides') A().guideNote(); PN.emit('options'); R.request(); } });
    b.innerHTML = (iconName ? ico(iconName, 14) : '') + `<span>${label}</span>`;
    return b;
  }
  function seg(key, opts, tip) {
    const w = el('div', { class: 'seg', 'data-tip': tip });
    opts.forEach(([v, label]) => w.append(el('button', { class: S[key] === v ? 'on' : '', onclick: () => { S[key] = v; PN.emit('options'); R.request(); } }, label)));
    return w;
  }
  ui.buildOptions = function () {
    if (PN.rigmode && PN.rigmode.on) return PN.rigmode.buildOptions();
    const bar = $('optionsbar');
    bar.innerHTML = '';
    const id = S.tool, t = T.byId(id);
    bar.append(el('div', { class: 'opt-tool', html: ico(t.icon, 16) + `<b>${t.name}</b>` }));
    if (T.usesSize(id)) {
      const size = el('input', { type: 'range', min: 1, max: PN.MAX_BRUSH, value: S.brush, class: 'slider size' });
      const val = el('span', { class: 'mono size-val' }, S.brush + 'px');
      size.addEventListener('input', () => { S.brush = +size.value; val.textContent = S.brush + 'px'; R.request(); });
      size.addEventListener('change', () => PN.emit('options'));
      bar.append(el('div', { class: 'opt', 'data-tip': 'Brush size <kbd>[</kbd> <kbd>]</kbd>' }, el('span', { class: 'muted' }, 'Size'), size, val));
      if (S.brush > 2) bar.append(seg('brushShape', [['square', '■'], ['round', '●']], 'Brush shape'));
    }
    if (id === 'pencil') bar.append(chip('Pixel-perfect', 'pixelPerfect', 'For clean 1px outlines: trims the extra corner pixel where a line turns.<br>Leave it off for scribbling and filling in.'));
    if (id === 'rect' || id === 'ellipse') bar.append(chip('Filled', 'fillShape', 'Draw filled shapes instead of outlines <kbd>F</kbd>'));
    if (id === 'bucket') bar.append(chip('Only connected pixels', 'contiguous', 'On: fills the connected area you click.<br>Off: replaces that color <b>everywhere</b> on the layer.'));
    if (id === 'dither') bar.append(el('span', { class: 'muted' }, 'Pattern'), seg('ditherPattern', [['checker', '▚ 50%'], ['sparse', '⠁ 25%'], ['dense', '▦ 75%'], ['lines', '☰ lines'], ['diag', '⟋ diag']], 'Dither pattern'));
    if (id === 'shade') bar.append(seg('shadeMode', [['darken', 'Darken'], ['lighten', 'Lighten']], 'What left-click does (right-click does the opposite)'));
    if (T.usesMirror(id)) {
      bar.append(el('div', { class: 'vsep' }),
        chip('Mirror', 'mirrorX', 'Mirror drawing left ↔ right <kbd>N</kbd><br>Great for symmetrical characters!', 'mirror'),
        chip('', 'mirrorY', 'Mirror top ↕ bottom <kbd>Shift+M</kbd>', 'mirrorY'));
    }
    bar.append(el('div', { class: 'spacer' }));
    bar.append(el('div', { class: 'opt-tip' }, PN.iconEl('help', 12), t.tip));
    bar.append(el('div', { class: 'vsep' }),
      chip('', 'grid', 'Pixel grid <kbd>#</kbd>', 'grid'),
      chip('Guides', 'guides', 'Show the colored guide lines some templates come with'),
      chip('Snap', 'snap', 'Moving a selection sticks to the middle and edges of the canvas.<br>Hold <kbd>Ctrl</kbd> to place freely.'),
      chip('', 'tileMode', 'Tile mode — repeat the sprite around itself <kbd>T</kbd>', 'tile'),
      chip('', 'onion', 'Onion skin <kbd>K</kbd>', 'onion'));
  };

  // ==================== status bar ====================
  let measure = '', hoverTxt = '', saveTxt = '';
  ui.updateStatus = function () {
    const d = S.doc;
    if (!d) return;
    $('statusbar').innerHTML = '';
    const z = S.zoom * 100;
    const add = (...xs) => $('statusbar').append(...xs.filter(Boolean));
    add(
      el('span', { class: 'st-pos' }, hoverTxt || '—'),
      measure ? el('span', { class: 'st-measure' }, measure) : null,
      el('span', { class: 'spacer' }),
      S.selection ? el('span', null, `selection ${S.selection.w}×${S.selection.h}`) : null,
      el('span', null, `${d.w} × ${d.h} px`),
      el('span', null, `frame ${S.frame + 1}/${d.frameCount}`),
      el('span', null, `layer “${PN.curLayer().name}”`),
      el('span', null, `${z}%`),
      saveTxt ? el('span', { class: 'st-save' }, saveTxt) : null,
    );
    $('zoomVal').textContent = z + '%';
  };
  PN.on('measure', (m) => { measure = m || ''; ui.updateStatus(); });
  PN.on('hover', (p) => {
    const d = S.doc;
    const inside = p && p.x >= 0 && p.y >= 0 && p.x < d.w && p.y < d.h;
    const c = inside ? T.sample(p.x, p.y) : null;
    const t = inside ? `${p.x}, ${p.y}` + (c ? `  ${U.hex(c)}` : '') : '';
    if (t !== hoverTxt) { hoverTxt = t; ui.updateStatus(); }
  });
  PN.on('autosave', (r) => { saveTxt = r === 'ok' ? '✓ autosaved' : 'autosave failed — use Backup on the dashboard'; ui.updateStatus(); });

  // ==================== viewport mouse ====================
  ui.updateCursor = function () {
    if (PN.rigmode && PN.rigmode.on && !T.isBusy()) return;
    const v = $('view'), eff = T.effective();
    v.style.cursor = eff === 'hand' ? (T.busyWith('hand') ? 'grabbing' : 'grab') : eff === 'move' ? 'move' : eff === 'picker' ? 'copy' : 'crosshair';
  };
  ui.initViewport = function () {
    const v = $('view');
    v.addEventListener('contextmenu', (e) => e.preventDefault());
    v.addEventListener('pointerdown', (e) => {
      if (e.button > 2) return;
      if (A().playing) A().stop();
      closeMenu();
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      v.setPointerCapture(e.pointerId);
      if (e.button === 1) { T.midPan = true; e.preventDefault(); }
      const RM = PN.rigmode;
      if (RM.on && e.button !== 1 && !T.spacePan) { if (e.button === 0) RM.down(e); return; } // Puppet mode: bones, not paint
      if (RM.readOnly() && e.button !== 1 && !T.spacePan && S.tool !== 'hand') { ui.toast('This sprite is made by a puppet: open the puppet to change it'); return; }
      T.altPick = e.altKey;
      T.down(R.toDoc(e), e);
      ui.updateCursor();
      ui.updateToolbar();
    });
    v.addEventListener('pointermove', (e) => {
      if (PN.rigmode.on && !T.isBusy()) { PN.rigmode.move(e); return; }
      const p = R.toDoc(e), h = T.handleAt(p);
      T.move(p, e);
      if (h) v.style.cursor = h === 'n' || h === 's' ? 'ns-resize' : h === 'e' || h === 'w' ? 'ew-resize' : h === 'nw' || h === 'se' ? 'nwse-resize' : 'nesw-resize';
      else if (!T.isBusy()) ui.updateCursor();
    });
    const up = (e) => {
      if (PN.rigmode.busy()) { PN.rigmode.up(e); return; }
      T.up(R.toDoc(e), e);
      if (T.midPan) { T.midPan = false; ui.updateToolbar(); }
      ui.updateCursor();
    };
    v.addEventListener('pointerup', up);
    v.addEventListener('pointercancel', up);
    v.addEventListener('pointerleave', () => { if (!T.isBusy()) { R.hover = null; PN.emit('hover', null); R.request(); } });
    v.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = R.toDoc(e);
      if (e.shiftKey && !e.ctrlKey) { S.panX -= e.deltaY; R.request(); return; }
      const mag = Math.abs(e.deltaY);
      if (mag < 1) return;
      R.zoomStep(e.deltaY < 0 ? 1 : -1, p.sx, p.sy);
    }, { passive: false });

    // HUD zoom buttons
    $('viewHud').append(
      el('button', { class: 'btn icon tiny', 'data-tip': 'Zoom out <kbd>−</kbd>', html: ico('zoomOut', 15), onclick: () => R.zoomStep(-1) }),
      el('span', { class: 'mono', id: 'zoomVal' }, '100%'),
      el('button', { class: 'btn icon tiny', 'data-tip': 'Zoom in <kbd>+</kbd>', html: ico('zoomIn', 15), onclick: () => R.zoomStep(1) }),
      el('button', { class: 'btn icon tiny', 'data-tip': 'Fit to screen <kbd>0</kbd>', html: ico('fit', 15), onclick: R.fit }));

    // drag & drop files
    // The hint only shows while a real file from your computer is dragged over the sprite editor,
    // and anything that ends a drag hides it again (dragging cards around the Art page never shows it).
    const isFile = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    const hideDrop = () => document.body.classList.remove('dropping');
    window.addEventListener('dragover', (e) => {
      e.preventDefault(); // stops Electron from opening a dropped file as a page
      document.body.classList.toggle('dropping', isFile(e) && A().view === 'editor');
    });
    window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) hideDrop(); });
    ['dragend', 'mousedown', 'blur'].forEach((ev) => window.addEventListener(ev, hideDrop));
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      document.body.classList.remove('dropping');
      if (A().view !== 'editor') return;
      const f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      if (!f.type.startsWith('image/')) return PN.io.openAny(f);
      let close;
      close = ui.modal({
        title: 'What should I do with this image?',
        body: el('div', { class: 'choice-col' },
          el('button', { class: 'btn big', onclick: () => { close(); PN.io.openAny(f); } }, 'Add it to the project as a new sprite'),
          el('button', { class: 'btn big', onclick: () => { close(); PN.io.importImage('layer', f); } }, 'Add it as a new layer'),
          el('button', { class: 'btn big', onclick: () => { close(); PN.io.importImage('ref', f); } }, 'Use it as a reference to trace')),
      });
    });
    // paste images from the system clipboard
    document.addEventListener('paste', async (e) => {
      if (A().view !== 'editor' || ui.isModalOpen() || isTyping()) return;
      const item = [...(e.clipboardData ? e.clipboardData.items : [])].find((i) => i.type.startsWith('image/'));
      e.preventDefault();
      if (!item) return T.paste();
      try {
        const img = await U.loadImage(await U.readFile(item.getAsFile()));
        const c = document.createElement('canvas');
        const w = Math.min(img.naturalWidth, PN.MAX_CANVAS), h = Math.min(img.naturalHeight, PN.MAX_CANVAS);
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0);
        T.paste({ w, h, data: c.getContext('2d').getImageData(0, 0, w, h).data });
      } catch (err) { ui.toast('Could not paste that image'); }
    });
  };

  // ==================== keyboard ====================
  function isTyping() {
    const a = document.activeElement;
    if (!a) return false;
    if (a.tagName === 'TEXTAREA' || a.tagName === 'SELECT') return true;
    return a.tagName === 'INPUT' && !['range', 'checkbox', 'button', 'color'].includes(a.type);
  }
  ui.isTyping = isTyping;
  ui.initKeys = function () {
    document.addEventListener('keydown', (e) => {
      if (ui.isModalOpen() || isTyping()) return;
      if (A().view !== 'editor') return A().viewKey(e);
      const k = e.key, ctrl = e.ctrlKey || e.metaKey, lower = k.length === 1 ? k.toLowerCase() : k;
      const rigOn = PN.rigmode.on;
      if (rigOn && PN.rigmode.key(e)) return;
      if (ctrl) {
        const map = {
          z: () => (e.shiftKey ? A().redo() : A().undo()), y: A().redo,
          s: () => A().saveNow(), o: PN.io.openFile,
          e: () => (e.shiftKey ? PN.io.exportPNG(S.exportScale || 4) : PN.dialogs.showExport()),
          c: () => T.copy(false), x: () => T.copy(true), a: T.selectAll, d: T.deselect,
        };
        if (map[lower]) { e.preventDefault(); map[lower](); }
        return; // Ctrl+V is handled by the paste event
      }
      if (rigOn && ![' ', 'Tab', '+', '=', '-', '_', '0', '?', '/'].includes(k)) return; // drawing keys do nothing in Puppet mode
      if (e.altKey) {
        if (lower === 'n') { e.preventDefault(); O.addFrame(false); return; }
        if (lower === 'd') { e.preventDefault(); O.addFrame(true); return; }
      }
      if (k === ' ') { e.preventDefault(); if (!T.spacePan) { T.spacePan = true; ui.updateCursor(); ui.updateToolbar(); R.request(); } return; }
      if (k === 'Alt') { e.preventDefault(); if (!T.altPick) { T.altPick = true; ui.updateCursor(); ui.updateToolbar(); R.request(); } return; }
      if (k === 'Tab') { e.preventDefault(); document.body.classList.toggle('zen'); return; }
      if (e.repeat && !['[', ']', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-'].includes(k)) return;
      if (e.shiftKey) {
        const sh = { N: O.addLayer, D: () => O.addFrame(true), M: () => ui.toggle('mirrorY'), H: () => O.flip('h'), V: () => O.flip('v') };
        if (sh[k.toUpperCase()]) { e.preventDefault(); sh[k.toUpperCase()](); return; }
      }
      const tool = T.list.find((t) => t.key.toLowerCase() === lower);
      if (tool && !e.shiftKey) { T.setTool(tool.id); return; }
      const nudge = (dx, dy) => { if (T.nudge(dx * (e.shiftKey ? 8 : 1), dy * (e.shiftKey ? 8 : 1))) e.preventDefault(); else return false; return true; };
      switch (k) {
        case 'x': case 'X': PN.panels.swapColors(); break;
        case '[': S.brush = Math.max(1, S.brush - 1); PN.emit('options'); R.request(); break;
        case ']': S.brush = Math.min(PN.MAX_BRUSH, S.brush + 1); PN.emit('options'); R.request(); break;
        case '+': case '=': R.zoomStep(1); break;
        case '-': case '_': R.zoomStep(-1); break;
        case '0': R.fit(); break;
        case '#': case "'": ui.toggle('grid'); break;
        case 't': case 'T': ui.toggle('tileMode'); break;
        case 'n': ui.toggle('mirrorX'); break;
        case 'k': case 'K': ui.toggle('onion'); break;
        case 'f': case 'F': ui.toggle('fillShape'); break;
        case '?': case '/': PN.dialogs.showHelp(); break;
        case 'Delete': case 'Backspace': e.preventDefault(); if (S.selection || S.floating) T.clear(); else ui.toast('Select an area first (M) — or use Layer › Clear this layer'); break;
        case 'Escape': T.deselect(); break;
        case 'Enter':
          e.preventDefault();
          if (S.floating) { T.commitFloating(); ui.toast('Placed'); } else A().togglePlay();
          break;
        case 'ArrowLeft': if (!nudge(-1, 0)) O.gotoFrame(S.frame - 1); break;
        case 'ArrowRight': if (!nudge(1, 0)) O.gotoFrame(S.frame + 1); break;
        case 'ArrowUp': if (!nudge(0, -1)) { e.preventDefault(); O.selectLayer(Math.min(S.doc.layers.length - 1, S.layer + 1)); } break;
        case 'ArrowDown': if (!nudge(0, 1)) { e.preventDefault(); O.selectLayer(Math.max(0, S.layer - 1)); } break;
        default: return;
      }
    });
    document.addEventListener('keyup', (e) => {
      if (e.key === ' ' && T.spacePan) { T.spacePan = false; ui.updateCursor(); ui.updateToolbar(); R.request(); }
      if (e.key === 'Alt') { e.preventDefault(); if (T.altPick) { T.altPick = false; ui.updateCursor(); ui.updateToolbar(); R.request(); } }
    });
    window.addEventListener('blur', () => { T.spacePan = T.altPick = false; T.cancel(); ui.updateCursor(); ui.updateToolbar(); });
  };
})();

'use strict';
/* Pixel Nest — app start-up and glue */
(function () {
  const U = PN.util, S = PN.state, R = PN.render, T = PN.tools, H = PN.history, P = PN.panels, ui = PN.ui, IO = PN.io;

  let playTimer = null;
  const app = (PN.app = {
    playing: false,
    view: 'none',
    loadDoc(doc, opts = {}) {
      if (S.doc && S.dirty && S.asset) IO.autosaveNow();
      S.floating = null;
      H.pending = null;
      S.doc = doc;
      S.frame = 0;
      S.selection = null;
      let top = doc.layers.length - 1;
      while (top > 0 && doc.layers[top].guide) top--;
      S.layer = Math.max(0, top);
      Object.assign(S, { mirrorX: false, mirrorY: false, tileMode: false, onion: false, showTileGrid: false, gridSize: 16, slice: null }, opts.settings || {});
      if (opts.palette && opts.palette.length) { S.palette = opts.palette.slice(); S.paletteName = opts.paletteName || 'Custom'; }
      H.reset();
      R.ensureSize();
      R.fit();
      S.dirty = false;
      app.stop();
      document.getElementById('docName').value = doc.name;
      PN.emit('doc');
      PN.emit('options');
      PN.emit('palette');
      PN.emit('color');
      R.request();
    },
    undo() { if (!H.doUndo()) ui.toast('Nothing to undo'); },
    redo() { if (!H.doRedo()) ui.toast('Nothing to redo'); },
    togglePlay() { app.playing ? app.stop() : app.play(); },
    play() {
      if (S.doc.frameCount < 2) return ui.toast('Add more frames to play an animation (Shift+D duplicates this one)');
      T.commitFloating();
      app.playing = true;
      const tick = () => {
        S.frame = (S.frame + 1) % S.doc.frameCount;
        P.highlightFrame();
        P.refreshLayerThumbs();
        ui.updateStatus();
        R.request();
        playTimer = setTimeout(tick, 1000 / S.doc.fps);
      };
      playTimer = setTimeout(tick, 1000 / S.doc.fps);
      PN.emit('play');
    },
    stop() {
      if (!app.playing) return;
      app.playing = false;
      clearTimeout(playTimer);
      PN.emit('play');
      PN.emit('frame');
    },
  });

  // ---------- event wiring ----------
  const refreshThumbs = U.debounce(() => { if (!S.doc) return; P.refreshLayerThumbs(); P.refreshFrameThumbs(); }, 120);
  PN.on('doc', () => { P.renderLayers(); P.renderFrames(); ui.updateStatus(); ui.updateHistoryBtns(); document.getElementById('docName').value = S.doc.name; });
  PN.on('frame', () => { P.renderLayers(); P.highlightFrame(); ui.updateStatus(); });
  PN.on('layer', () => { P.renderLayers(); ui.updateStatus(); });
  PN.on('pixels', refreshThumbs);
  PN.on('color', () => { P.updateColors(); ui.updateToolbar(); R.request(); });
  PN.on('palette', () => P.renderPalette());
  PN.on('tool', () => { ui.buildOptions(); ui.updateToolbar(); ui.updateCursor(); });
  PN.on('options', () => { ui.buildOptions(); P.renderFrames(); });
  PN.on('view', () => ui.updateStatus());
  PN.on('selection', () => ui.updateStatus());
  PN.on('history', () => ui.updateHistoryBtns());
  PN.on('edited', () => IO.autosave());
  PN.on('docname', () => { document.getElementById('docName').value = S.doc.name; PN.emit('edited'); });
  PN.on('play', () => {
    const b = document.getElementById('playBtn');
    b.innerHTML = PN.icon(app.playing ? 'pause' : 'play');
    b.classList.toggle('on', app.playing);
  });

  // ---------- views: dashboard / pixel editor / sound maker / music maker ----------
  const VIEWS = ['dash', 'editor', 'sfx', 'music', 'engine'];
  app.showView = function (v) {
    VIEWS.forEach((x) => document.body.classList.toggle('view-' + x, x === v));
    app.view = v;
    document.body.classList.remove('dropping');
    ui.hideTip && ui.hideTip();
  };
  /** Save whatever is open right now (editor sprite, sound or song). */
  app.flushCurrent = async function () {
    try {
      if (app.view === 'editor' && S.doc && S.asset) {
        T.commitFloating();
        app.stop();
        if (S.dirty) await IO.autosaveNow();
        else await IO.idle(); // a save that already started must finish too
      } else if (app.view === 'sfx') await PN.sfx.flush();
      else if (app.view === 'music') { PN.music.close(); await PN.music.flush(); }
      await PN.game.flush(); // the game editor saves on its own; make sure nothing is waiting
      if (PN.play && PN.play.flushSave) await PN.play.flushSave(); // a game being played may have just used save_data
    } catch (e) { console.warn('Save before switching failed', e); }
  };
  app.saveNow = async function () {
    if (!S.asset) return ui.toast('Nothing to save');
    T.commitFloating();
    await IO.autosaveNow();
    ui.toast('Saved to your project');
  };
  /** Opening a sprite/sound/song goes through the tab shell: it opens inside the Art or Sound tab. */
  app.openAsset = (meta) => PN.shell.openAsset(meta);
  /** Explain the colored guide lines that some templates come with. */
  /** What the guide lines mean depends on the kind of art. */
  function guideKey() {
    const sw = (c, t) => U.el('span', { class: 'gn-item' }, U.el('i', { style: { background: c } }), t);
    const cat = S.asset && S.asset.cat;
    if (cat === 'ui') return [sw('#5ab4ff', '9-slice edges: corners outside them stay sharp when it stretches')];
    if (cat === 'items') return [sw('#5ab4ff', 'safe area: room for an outline')];
    if (cat === 'tiles') return [sw('#b4a0dc', 'one tile per square')];
    if (cat === 'effects') return [sw('#5ab4ff', 'how far it spreads on each frame')];
    return [sw('#5ab4ff', 'head'), sw('#6ed278', 'body'), sw('#968caa', 'eyes / legs'), sw('#ff6ea0', 'ground')];
  }
  app.guideNote = function () {
    const old = document.getElementById('guideNote');
    if (old) old.remove();
    const g = S.doc.layers.find((l) => l.guide && l.name === 'Guide');
    if (!g || !g.visible || S.guides === false) return;
    let off = false;
    try { off = localStorage.getItem('pixelnest.guideNoteOff') === '1'; } catch (e) { /* ignore */ }
    if (off) return;
    const box = U.el('div', { id: 'guideNote', class: 'panel' },
      U.el('b', null, 'Guide lines'),
      U.el('span', { class: 'muted' }, 'help you draw — they are never exported:'),
      ...guideKey(),
      U.el('button', { class: 'btn tiny', onclick: () => { g.visible = false; PN.emit('layer'); R.request(); box.remove(); } }, 'Hide guides'),
      U.el('button', { class: 'btn tiny ghost', 'data-tip': 'Don’t show this note again', onclick: () => { try { localStorage.setItem('pixelnest.guideNoteOff', '1'); } catch (e) { /* ignore */ } box.remove(); } }, 'Got it'));
    document.getElementById('viewport').append(box);
  };
  /** Close what is open in this tab and go back to the tab's page. */
  app.showDashboard = () => PN.shell.back();
  /** keyboard for non-editor views */
  app.viewKey = function (e) {
    if (e.key === 'Escape' && (app.view === 'sfx' || app.view === 'music')) { e.preventDefault(); return app.showDashboard(); }
    if (app.view === 'engine') PN.editor.keydown(e);
    else if (app.view === 'sfx') PN.sfx.keydown(e);
    else if (app.view === 'music') PN.music.keydown(e);
  };
  window.addEventListener('beforeunload', () => {
    if (app.view === 'editor' && S.dirty && S.asset) IO.autosaveNow(true);
    else if (app.view === 'sfx') PN.sfx.flush();
    else if (app.view === 'music') PN.music.flush();
  });

  /** Move sprites saved by the first version (localStorage) into a project, once. */
  async function migrateLegacy() {
    let list = [];
    try { list = JSON.parse(localStorage.getItem(IO.LEGACY_LIST) || '[]'); } catch (e) { list = []; }
    if (!list.length) return;
    let p = PN.db.projects[0] || (await PN.db.createProject({ name: 'My Game', icon: 'controller', color: '#ff8fab' }));
    let n = 0;
    for (const r of list) {
      try {
        const raw = localStorage.getItem(IO.LEGACY_DOC + r.uid);
        if (!raw) continue;
        const res = await IO.deserialize(JSON.parse(raw));
        await PN.dash.createSprite(p.id, 'characters', null, res.doc, res.settings, res.doc.name);
        n++;
      } catch (e) { console.warn('Could not migrate', r.name, e); }
    }
    list.forEach((r) => localStorage.removeItem(IO.LEGACY_DOC + r.uid));
    localStorage.removeItem(IO.LEGACY_LIST);
    if (n) setTimeout(() => ui.toast(`Moved ${n} older sprite${n > 1 ? 's' : ''} into “${p.name}” › Characters`), 600);
  }

  /** Once: redraw sprite thumbnails without guide lines (older versions baked guides in). */
  async function redrawAssetThumbs() {
    try { if (localStorage.getItem('pixelnest.thumbV') === '2') return; } catch (e) { return; }
    for (const p of PN.db.projects) {
      for (const m of await PN.db.assets(p.id)) {
        if (m.kind !== 'sprite') continue;
        try {
          const r = await IO.deserialize(await PN.db.getData(m.id));
          const c = document.createElement('canvas');
          c.width = c.height = 96;
          m.thumb = R.docThumb(c, r.doc, false) ? c.toDataURL() : '';
          await PN.db.saveMetaOnly(m);
        } catch (e) { console.warn('thumb refresh', m.name, e); }
      }
    }
    try { localStorage.setItem('pixelnest.thumbV', '2'); } catch (e) { /* ignore */ }
  }

  // ---------- start ----------
  async function start() {
    let theme = 'peach';
    try { theme = localStorage.getItem('pixelnest.theme') || 'peach'; } catch (e) { /* ignore */ }
    document.documentElement.dataset.theme = theme;

    S.palette = PN.palettes[PN.defaultPalette].slice();
    S.paletteName = PN.defaultPalette;

    R.init(document.getElementById('view'));
    ui.recall();
    ui.buildTopbar();
    ui.setTheme(theme);
    ui.buildToolbar();
    P.buildColors();
    P.buildPreview();
    P.buildLayers();
    P.buildTimeline();
    ui.initTooltips();
    ui.initViewport();
    ui.initKeys();
    R.afterDraw.push(P.drawPreview);
    const back = document.getElementById('backBtn');
    back.innerHTML = PN.icon('left', 16) + '<span>Art</span>';
    back.dataset.tip = 'Back to your art (it saves automatically)';
    back.onclick = () => app.showDashboard();

    PN.sfx.build();
    PN.music.build();
    PN.dash.build();
    PN.shell.build();
    PN.shell.initDesktop();

    const fav = document.createElement('link');
    fav.rel = 'icon';
    fav.href = PN.mascot(2).toDataURL();
    document.head.append(fav);

    await PN.kv.init();
    await PN.db.load();
    if (window.nest && window.nest.player) return startPlayer(window.nest.player);
    // games linked to GitHub: get the other computer's changes before anything opens
    try { if (PN.sync && (await PN.sync.startup())) await PN.db.load(); } catch (e) { console.warn('startup sync', e); }
    try { await migrateLegacy(); } catch (e) { console.warn(e); }
    await redrawAssetThumbs();
    if (!PN.db.projects.length && !(window.nest && window.nest.web)) { // the web version starts empty: you open your games from GitHub
      const p = await PN.db.createProject({ name: 'My First Game', icon: 'chick', color: '#ff8fab' });
      p.desc = 'A starter project to play with — open anything and start drawing!';
      await PN.db.saveProjects();
      await PN.dash.starterAssets(p.id);
    }
    let last = null;
    try { last = localStorage.getItem('pixelnest.lastProject'); } catch (e) { /* ignore */ }
    PN.dash.pid = last && PN.db.project(last) ? last : PN.db.projects[0] ? PN.db.projects[0].id : null;
    PN.dash.tab = 'overview';
    await PN.shell.restore();
    if (PN.sync) PN.sync.paint(); // the GitHub status chip, wherever the app reopened
  }
  /** An exported game: no editor, just the game, filling the window. */
  async function startPlayer(info) {
    document.body.classList.add('player-mode');
    document.title = info.name || 'Game';
    const p = PN.db.project(info.pid) || PN.db.projects[0];
    const fail = (msg) => { document.body.innerHTML = ''; document.body.append(U.el('div', { class: 'player-fail' }, msg)); };
    if (!p) return fail('The game files are missing.');
    app.showView('engine');
    const G = PN.game;
    await G.load(p.id);
    const start = (G.data.start && G.data.rooms.some((r) => r.id === G.data.start)) ? G.data.start : G.data.rooms[0] && G.data.rooms[0].id;
    if (!start) return fail('This game has no rooms yet.');
    const r = await G.room(start), sc = G.data.screen || (r && r.camera) || { w: 320, h: 180 };
    try { await window.nest.playerFit(sc.w, sc.h); } catch (e) { /* keep the window as it is */ }
    PN.play.player = true;
    if (window.nest.waitStart) await window.nest.waitStart(); // the web version waits for a first click (sound + keyboard)
    const res = await PN.play.start(start);
    const e = res && res.errors && res.errors[0];
    if (e) fail(`${e.name}'s script has a problem on line ${e.line}: ${e.msg}`);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => start().catch((e) => { console.error(e); ui.toast('Start-up problem: ' + e.message); }));
  else start().catch((e) => { console.error(e); ui.toast('Start-up problem: ' + e.message); });
})();

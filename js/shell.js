'use strict';
/* Pixel Nest — the app shell: Chrome-style tabs along the top.
   Home is pinned. Workspace tabs (Editor, Art, Sound) open and close like browser tabs.
   Opening one sprite or sound never adds a tab: it opens inside its workspace, which remembers it. */
(function () {
  const U = PN.util, el = U.el;
  const $ = (id) => document.getElementById(id);
  const WS = {
    editor: { name: 'Editor', icon: 'controller', tip: 'Build your game: rooms, objects and scripts' },
    art: { name: 'Art', icon: 'brush', tip: 'Draw sprites, tiles, backgrounds and UI' },
    sound: { name: 'Sound', icon: 'speaker', tip: 'Make sound effects and music' },
  };
  const ORDER = ['editor', 'art', 'sound'];
  const Sh = (PN.shell = {
    open: ['editor', 'art', 'sound'], // open workspace tabs, in order
    active: 'home',
    W: { art: { asset: null }, sound: { asset: null } }, // what each workspace has open
  });
  const app = () => PN.app;

  // ---------------- persistence (reopen where you left off) ----------------
  function save() {
    try {
      localStorage.setItem('pixelnest.tabs', JSON.stringify({
        open: Sh.open, active: Sh.active, cats: PN.dash.cats, pid: PN.dash.pid,
        art: Sh.W.art.asset && Sh.W.art.asset.id, sound: Sh.W.sound.asset && Sh.W.sound.asset.id,
      }));
    } catch (e) { /* ignore */ }
  }
  Sh.restore = async function () {
    let st = null;
    try { st = JSON.parse(localStorage.getItem('pixelnest.tabs') || 'null'); } catch (e) { st = null; }
    if (st) {
      if (Array.isArray(st.open)) Sh.open = st.open.filter((w) => WS[w]);
      if (st.cats) Object.assign(PN.dash.cats, st.cats);
      if (st.pid && PN.db.project(st.pid)) PN.dash.pid = st.pid;
      for (const w of ['art', 'sound']) {
        if (!st[w]) continue;
        const meta = await findAsset(st[w]);
        if (meta && meta.projectId === PN.dash.pid) await load(meta, w, false);
      }
    }
    await Sh.go(st && (st.active === 'home' || Sh.open.includes(st.active)) ? st.active : 'home', true);
  };
  async function findAsset(id) {
    for (const p of PN.db.projects) {
      const m = (await PN.db.assets(p.id)).find((a) => a.id === id);
      if (m) return m;
    }
    return null;
  }

  // ---------------- tab bar ----------------
  Sh.build = function () {
    const bar = $('tabbar');
    bar.innerHTML = '';
    bar.append(el('div', { class: 'tabs', id: 'tabs' }), el('div', { class: 'tab-drag' }));
    PN.editor.build();
    window.addEventListener('keydown', keys, true);
  };
  Sh.renderTabs = function () {
    const box = $('tabs');
    if (!box) return;
    // Art and Sound only ever hold something from the current game (or nothing, if it was deleted).
    // Work is already saved by now: every tab switch saves first.
    let changed = false;
    for (const w of ['art', 'sound']) {
      const a = Sh.W[w].asset;
      if (a && (a.projectId !== PN.dash.pid || !PN.db.project(a.projectId))) { closeAsset(w); changed = true; }
    }
    if (changed) save();
    box.innerHTML = '';
    const p = PN.db.project(PN.dash.pid);
    const home = el('button', { class: 'tab home' + (Sh.active === 'home' ? ' on' : ''), 'data-tip': 'Home' + (p ? ' — ' + p.name : ''), onclick: () => Sh.go('home') });
    const logo = PN.mascot(1);
    logo.className = 'tab-logo';
    home.append(logo);
    box.append(home);
    Sh.open.forEach((w) => {
      const a = Sh.W[w] && Sh.W[w].asset;
      const close = el('span', { class: 'tab-x', 'data-tip': 'Close tab <kbd>Ctrl+W</kbd>', html: PN.icon('x', 12) });
      close.addEventListener('click', (e) => { e.stopPropagation(); Sh.close(w); });
      const t = el('button', { class: 'tab' + (Sh.active === w ? ' on' : ''), 'data-tip': WS[w].tip, onclick: () => Sh.go(w) },
        PN.iconEl(WS[w].icon, 12), el('span', { class: 'tab-name' }, WS[w].name), a ? el('span', { class: 'tab-sub' }, a.name) : null, close);
      t.addEventListener('auxclick', (e) => { if (e.button === 1) Sh.close(w); }); // middle-click closes, like a browser
      box.append(t);
    });
    const closed = ORDER.filter((w) => !Sh.open.includes(w));
    const plus = el('button', { class: 'tab-new', html: PN.icon('plus', 12), 'data-tip': closed.length ? 'Open a tab' : 'All tabs are open' });
    plus.disabled = !closed.length;
    plus.onclick = () => menu(plus, closed);
    box.append(plus);
    document.title = 'Pixel Nest' + (p ? ' — ' + p.name : '');
  };
  function menu(btn, list) {
    document.querySelectorAll('.menu.pop').forEach((m) => m.remove());
    const box = el('div', { class: 'menu pop' }, list.map((w) => el('div', { class: 'menu-item', onclick: () => { box.remove(); Sh.go(w); } },
      el('span', { class: 'mi-check' }, PN.iconEl(WS[w].icon, 12)), el('span', { class: 'mi-label' }, WS[w].name))));
    document.body.append(box);
    const r = btn.getBoundingClientRect();
    box.style.left = r.left + 'px';
    box.style.top = r.bottom + 4 + 'px';
    setTimeout(() => document.addEventListener('mousedown', function off(e) { if (!box.contains(e.target)) { box.remove(); document.removeEventListener('mousedown', off); } }), 0);
  }
  function keys(e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    const all = ['home', ...Sh.open];
    if (e.key === 'Tab') {
      e.preventDefault(); e.stopPropagation();
      const i = all.indexOf(Sh.active);
      Sh.go(all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length]);
    } else if (e.key.toLowerCase() === 'w' && !e.shiftKey) {
      e.preventDefault(); e.stopPropagation();
      if (Sh.active !== 'home') Sh.close(Sh.active);
    } else if (/^[1-4]$/.test(e.key) && !e.shiftKey && !e.altKey) {
      const w = all[+e.key - 1];
      if (w) { e.preventDefault(); e.stopPropagation(); Sh.go(w); }
    }
  }

  // ---------------- switching ----------------
  let busy = Promise.resolve();
  const serial = (fn) => (busy = busy.then(fn, fn)); // tab switches never overlap
  Sh.go = (w, force) => serial(async () => {
    if (w !== 'home' && !WS[w]) return;
    if (w === Sh.active && !force) return;
    if (PN.play && PN.play.active) PN.play.stop(); // leaving the Editor ends the test play
    await app().flushCurrent();
    if (w !== 'home' && !Sh.open.includes(w)) {
      Sh.open.push(w);
      Sh.open.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
    }
    Sh.active = w;
    await show();
    save();
  });
  async function show() {
    const w = Sh.active, a = Sh.W[w] && Sh.W[w].asset;
    if (w === 'editor') { app().showView('engine'); Sh.renderTabs(); await PN.editor.show(); return; }
    if (a) {
      if (a.kind === 'sprite') { app().showView('editor'); PN.render.resize(); PN.render.request(); }
      else if (a.kind === 'sfx') { app().showView('sfx'); PN.sfx.show(); }
      else { app().showView('music'); PN.music.show(); }
      Sh.renderTabs();
      return;
    }
    PN.dash.mode = w;
    app().showView('dash');
    await PN.dash.render();
  }
  Sh.close = (w) => serial(async () => {
    if (!Sh.open.includes(w)) return;
    if (w === Sh.active) await app().flushCurrent();
    else if (w === 'art' && PN.state.asset && PN.state.dirty) await PN.io.autosaveNow();
    if (Sh.W[w]) { Sh.W[w].asset = null; if (w === 'art') PN.state.asset = null; }
    const all = ['home', ...Sh.open];
    const i = all.indexOf(w);
    Sh.open = Sh.open.filter((x) => x !== w);
    if (Sh.active === w) { Sh.active = all[i - 1] || 'home'; await show(); }
    else Sh.renderTabs();
    save();
  });
  /** Show a category's page in its tab (e.g. from a Home card). */
  Sh.openCategory = (catId) => {
    const c = PN.cat(catId);
    PN.dash.cats[c.ws] = c.id;
    PN.dash.q = '';
    return serial(async () => {
      await app().flushCurrent();
      closeAsset(c.ws);
      if (!Sh.open.includes(c.ws)) { Sh.open.push(c.ws); Sh.open.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)); }
      Sh.active = c.ws;
      await show();
      save();
    });
  };
  /** "Back" inside Art or Sound: close the open sprite/sound and show that tab's page. */
  Sh.back = () => serial(async () => {
    await app().flushCurrent();
    if (PN.audio && PN.audio.stopPreview) PN.audio.stopPreview();
    closeAsset(Sh.active);
    await show();
    save();
  });
  function closeAsset(w) {
    if (!Sh.W[w]) return;
    Sh.W[w].asset = null;
    if (w === 'art') PN.state.asset = null;
  }
  /** Forget an asset that was deleted. */
  Sh.forget = (id) => { for (const w of ['art', 'sound']) if (Sh.W[w].asset && Sh.W[w].asset.id === id) closeAsset(w); save(); };

  // ---------------- opening sprites, sounds and songs ----------------
  let wanted = null; // impatient clicks: only the last thing clicked opens
  Sh.openAsset = (meta) => { wanted = meta; return serial(() => openNow(meta)); };
  async function openNow(meta) {
    if (!meta || meta !== wanted) return;
    wanted = null;
    const w = PN.cat(meta.cat).ws;
    if (Sh.active === w && Sh.W[w].asset && Sh.W[w].asset.id === meta.id) return; // already open
    await app().flushCurrent();
    if (!(await load(meta, w, true))) return;
    if (!Sh.open.includes(w)) { Sh.open.push(w); Sh.open.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)); }
    Sh.active = w;
    await show();
    save();
  }
  /** Load an asset into its workspace (without showing it unless it's the visible tab). */
  async function load(meta, w, loud) {
    let data;
    try { data = await PN.db.getData(meta.id); } catch (e) { data = null; }
    const p = PN.db.project(meta.projectId);
    if (p) PN.dash.pid = p.id;
    if (meta.kind === 'sprite') {
      if (!data) { if (loud) PN.ui.toast('That sprite’s data is missing'); return false; }
      let r;
      try { r = await PN.io.deserialize(data); } catch (e) { console.error(e); if (loud) PN.ui.toast('Could not open that sprite: ' + e.message); return false; }
      if (PN.state.asset && PN.state.dirty) await PN.io.autosaveNow();
      PN.state.asset = null; // so loading never saves the old sprite into the new one
      app().showView('editor'); // the canvas needs its real size before the sprite is fitted
      PN.render.resize();
      r.doc.name = meta.name;
      app().loadDoc(r.doc, r);
      PN.state.asset = meta;
      if (PN.studio) PN.studio.refresh(); // the Preview panel follows the sprite's category
      app().guideNote();
      $('editCrumb').textContent = p ? `${p.name} › ${PN.cat(meta.cat).name}${meta.section ? ' › ' + meta.section : ''}` : '';
      PN.emit('tool');
    } else if (meta.kind === 'sfx') PN.sfx.open(meta, data);
    else PN.music.open(meta, data);
    Sh.W[w].asset = meta;
    return true;
  }

  // ---------------- desktop window hooks ----------------
  Sh.initDesktop = function () {
    if (!PN.desktop) return;
    document.body.classList.add('desktop');
    const setTheme = PN.ui.setTheme;
    PN.ui.setTheme = (t) => { setTheme(t); window.nest.setTheme(t === 'night'); };
    window.nest.setTheme(document.documentElement.dataset.theme === 'night');
    window.nest.onClosing(async () => {
      try { await app().flushCurrent(); save(); } finally { window.nest.closeNow(); }
    });
    window.addEventListener('keydown', (e) => { if (e.key === 'F12') window.nest.devtools(); });
  };
})();

'use strict';
/* Pixel Nest — the master dashboard: game projects › category tabs › sections › assets */
(function () {
  const U = PN.util, el = U.el, DB = PN.db, A = PN.audio;
  const ico = (n, s = 16) => PN.icon(n, s);
  const D = (PN.dash = { pid: null, tab: 'overview', q: '', sort: 'recent', target: {}, collapsed: {} });
  const $ = (id) => document.getElementById(id);
  const toast = (m) => PN.ui.toast(m);
  const ICONS = PN.PROJECT_ICONS;
  const px = (n, s = 24, cls) => PN.iconEl(n, s, cls);
  const PCOLORS = ['#ff8fab', '#7ec8e3', '#9ad77a', '#ffd36e', '#b79cf0', '#ff9f6e', '#6ee0c0', '#8fa8ff'];
  const project = () => DB.project(D.pid);
  /** Make-something buttons ignore extra clicks while they are working (no more 30 copies by accident). */
  let making = false;
  const once = (fn) => async (...a) => {
    if (making) return;
    making = true;
    document.body.classList.add('working');
    try { await fn(...a); } finally { setTimeout(() => { making = false; document.body.classList.remove('working'); }, 300); }
  };
  const OLD = { '🎮': 'controller', '🐣': 'chick', '🐉': 'slime', '🚀': 'rocket', '🏰': 'castle', '🌲': 'tree', '👾': 'ghost', '🧙': 'star', '🐱': 'cat', '🌊': 'planet', '⚔️': 'sword', '🍄': 'mushroom', '🤖': 'controller', '🌙': 'star', '🏝️': 'tree', '🎃': 'fire', '🦊': 'cat', '🐸': 'frog', '💎': 'gem', '🔥': 'fire', '🌸': 'flower' };
  /** The pixel icon of a project (older projects stored an emoji instead). */
  D.projIcon = (p) => (p && p.icon && PN.pixelIcons[p.icon] ? p.icon : (p && OLD[p.emoji]) || 'controller');

  // ===================== creating assets =====================
  D.createSprite = async function (pid, cat, section, doc, settings, name) {
    doc.name = name || doc.name;
    const data = PN.io.serializeDoc(doc, settings || {});
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const drawn = PN.render.docThumb(c, doc, false); // thumbnails never show guide lines
    return DB.newAsset(pid, cat, 'sprite', doc.name, section, data, drawn ? c.toDataURL() : '', spriteInfo(doc));
  };
  const spriteInfo = (d) => `${d.w}×${d.h}${d.frameCount > 1 ? ' · ' + d.frameCount + ' frames' : ''}`;
  D.createSfx = (pid, section, params, name) => DB.newAsset(pid, 'sfx', 'sfx', name, section, { params }, PN.sfx.thumb(params), A.sfxInfo(params));
  D.createSong = (pid, section, song, name) => DB.newAsset(pid, 'music', 'music', name, section, song, PN.music.thumb(song), `${song.bpm} bpm · ${song.playlist.length} bars`);

  async function uniqueName(pid, base) {
    const list = await DB.assets(pid);
    let n = base, i = 2;
    while (list.some((a) => a.name === n)) n = `${base}-${i++}`;
    return n;
  }
  D.starterAssets = async function (pid) {
    const T = (id) => PN.templates.find((t) => t.id === id).make();
    let r = T('hero'); await D.createSprite(pid, 'characters', 'Player', r.doc, r.settings, 'hero');
    r = T('grass'); await D.createSprite(pid, 'tiles', 'Ground', r.doc, r.settings, 'grass');
    r = T('potion'); await D.createSprite(pid, 'items', 'Pickups', r.doc, r.settings, 'health-potion');
    r = T('bg'); await D.createSprite(pid, 'backgrounds', 'Levels', r.doc, r.settings, 'meadow');
    r = T('button'); await D.createSprite(pid, 'ui', 'Buttons', r.doc, r.settings, 'play-button');
    await D.createSfx(pid, 'World', { ...A.sfxDefaults(), wave: 'square', freq: 988, sustain: 0.05, decay: 0.28, punch: 0.45, arpTime: 0.07, arpMult: 1.335, duty: 0.4 }, 'coin');
    await D.createSfx(pid, 'Player', { ...A.sfxDefaults(), wave: 'square', freq: 320, slide: 2.6, sustain: 0.09, decay: 0.18, duty: 0.35 }, 'jump');
    await D.createSong(pid, 'Levels', PN.music.newSong(true), 'level-1-theme');
  };

  // ===================== layout =====================
  // The dashboard has three modes, one per top tab: 'home' (your games + overview), 'art' and 'sound'.
  D.mode = 'home';
  D.cats = { art: 'characters', sound: 'sfx' };
  D.build = function () {
    const root = $('dash');
    root.innerHTML = '';
    root.append(
      el('aside', { class: 'panel dash-side' },
        el('div', { class: 'side-body', id: 'sideBody' }),
        el('div', { class: 'side-foot' },
          el('button', { class: 'btn', id: 'importBtn', html: ico('import', 12) + '<span>Import backup</span>', 'data-tip': 'Open a .pnproj backup file (also how you bring projects over from the browser version)', onclick: D.importBackup }),
          el('div', { class: 'row' },
            el('button', { class: 'btn icon', id: 'dashTheme', html: ico('moon'), 'data-tip': 'Day / night theme', onclick: () => { PN.ui.toggleTheme(); D.render(); } }),
            window.nest && window.nest.web ? null : el('button', { class: 'btn icon', html: ico('folder'), 'data-tip': 'Open the folder where your projects are saved', onclick: D.openFolder }),
            window.nest && window.nest.web ? el('button', { class: 'btn icon', html: ico('cloud'), 'data-tip': '<b>GitHub</b><br>Open a game from GitHub, or change your GitHub key', onclick: (e) => PN.ui.popMenu(e.currentTarget, [['Open a game from GitHub…', () => PN.sync.openDialog(), 'import'], ['GitHub key…', () => PN.sync.keyDialog(), 'save'], ['Hackatime…', () => PN.sync.hackatimeDialog(), 'sparkle']], true) }) : null,
            el('button', { class: 'btn icon', html: ico('help'), 'data-tip': 'Pixel art tips', onclick: PN.dialogs.showTips }),
            el('button', { class: 'btn icon', html: ico('sparkle'), 'data-tip': 'About Pixel Nest', onclick: PN.dialogs.showAbout })))),
      el('main', { class: 'dash-main', id: 'dashMain' }),
    );
    root.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); root.classList.add('dropping'); } });
    root.addEventListener('dragleave', (e) => { if (!e.relatedTarget || !root.contains(e.relatedTarget)) root.classList.remove('dropping'); });
    root.addEventListener('drop', async (e) => {
      root.classList.remove('dropping');
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      for (const f of e.dataTransfer.files) await D.importFile(f, false);
      D.render();
    });
  };
  D.openFolder = async function () {
    if (!PN.desktop) return toast('Your projects are stored inside this browser');
    const p = project();
    await window.nest.openFolder(p && p.folder ? p.folder : '');
  };
  /** The category shown in the Art or Sound tab. */
  D.curCat = () => PN.cat(D.cats[D.mode]);

  D.render = async function () {
    if (!D.pid || !project()) D.pid = DB.projects[0] ? DB.projects[0].id : null;
    if (D.pid) try { localStorage.setItem('pixelnest.lastProject', D.pid); } catch (e) { /* ignore */ }
    $('dashTheme').innerHTML = ico(document.documentElement.dataset.theme === 'night' ? 'sun' : 'moon');
    $('dash').dataset.mode = D.mode;
    await renderSide();
    await renderMain();
    if (PN.sync) PN.sync.paint();
    if (PN.shell) PN.shell.renderTabs();
  };

  async function renderSide() {
    const side = $('sideBody');
    side.innerHTML = '';
    const logo = PN.mascot(2);
    logo.className = 'logo';
    side.append(el('div', { class: 'brand' }, logo, el('span', { class: 'brand-txt' }, el('b', null, 'Pixel'), 'Nest')));
    if (D.mode === 'home') {
      side.append(el('div', { class: 'side-title' }, el('span', { class: 'row' }, px('controller', 24), 'Your games'),
        el('span', { class: 'row', style: { gap: '4px' } },
          el('button', { class: 'btn icon tiny', html: ico('folder', 12), 'data-tip': 'New folder (to keep a big game and its test projects together)', onclick: () => D.newFolderDialog() }),
          el('button', { class: 'btn icon tiny', html: ico('plus', 12), 'data-tip': 'New game project', onclick: () => D.newProjectDialog() }))));
      const list = el('div', { class: 'proj-list' });
      const projRow = async (p, inFolder) => {
        const n = (await DB.assets(p.id)).length;
        const b = el('button', { class: 'proj-item' + (p.id === D.pid ? ' on' : '') + (inFolder ? ' in-folder' : ''), draggable: 'true', style: { '--pc': p.color }, onclick: () => { D.pid = p.id; D.render(); } },
          px(D.projIcon(p), 24, 'pi-emoji'), el('span', { class: 'pi-name' }, p.name), el('span', { class: 'pi-count' }, n));
        b.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/pn-project', p.id); e.dataTransfer.effectAllowed = 'move'; });
        b.oncontextmenu = (e) => { e.preventDefault(); projectMenu({ getBoundingClientRect: () => ({ left: e.clientX, bottom: e.clientY }) }, p); };
        return b;
      };
      // a drop target: a folder row, or the list's empty space (= out of any folder)
      const dropOn = (node, folderId) => {
        node.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/pn-project')) { e.preventDefault(); e.stopPropagation(); node.classList.add('drop'); } });
        node.addEventListener('dragleave', () => node.classList.remove('drop'));
        node.addEventListener('drop', async (e) => {
          const id = e.dataTransfer.getData('text/pn-project');
          node.classList.remove('drop');
          if (!id) return;
          e.preventDefault(); e.stopPropagation();
          await DB.moveProject(id, folderId);
          const f = folderId && DB.folders.find((x) => x.id === folderId);
          if (f && !f.open) { f.open = true; await DB.saveFolders(); }
          D.render();
        });
      };
      for (const f of DB.folders) {
        const inside = DB.projects.filter((p) => p.folderId === f.id);
        const row = el('button', { class: 'proj-folder' + (inside.some((p) => p.id === D.pid) && !f.open ? ' on' : ''), onclick: async () => { f.open = !f.open; await DB.saveFolders(); D.render(); } },
          el('span', { class: 'pf-caret' }, f.open ? '▾' : '▸'), px('folder', 20, 'pi-emoji'), el('span', { class: 'pi-name' }, f.name), el('span', { class: 'pi-count' }, inside.length));
        row.oncontextmenu = (e) => { e.preventDefault(); folderMenu({ getBoundingClientRect: () => ({ left: e.clientX, bottom: e.clientY }) }, f); };
        dropOn(row, f.id);
        list.append(row);
        if (f.open) {
          for (const p of inside) list.append(await projRow(p, true));
          if (!inside.length) list.append(el('div', { class: 'small muted pf-empty' }, 'Empty: drag games here'));
        }
      }
      for (const p of DB.projects.filter((x) => !x.folderId)) list.append(await projRow(p, false));
      if (!DB.projects.length) list.append(el('div', { class: 'small muted pad' }, 'No projects yet.'));
      dropOn(list, null);
      side.append(list);
      if (DB.folders.length) side.append(el('div', { class: 'small muted pf-hint' }, 'Drag a game onto a folder to put it there, or onto empty space to take it out. Right-click for more.'));
      return;
    }
    // Art / Sound: the categories of this tab
    const p = project();
    if (!p) return;
    const assets = await DB.assets(p.id);
    side.append(el('button', { class: 'proj-chip', style: { '--pc': p.color }, 'data-tip': 'Back to Home', onclick: () => PN.shell.go('home') }, px(D.projIcon(p), 24), el('span', { class: 'pc-name' }, p.name)));
    side.append(el('div', { class: 'side-title' }, el('span', null, D.mode === 'art' ? 'Art' : 'Sound')));
    const list = el('div', { class: 'proj-list' });
    PN.CATS.filter((c) => c.ws === D.mode).forEach((c) => {
      list.append(el('button', { class: 'proj-item' + (D.cats[D.mode] === c.id ? ' on' : ''), style: { '--pc': p.color }, onclick: () => { D.cats[D.mode] = c.id; D.q = ''; D.render(); } },
        px(c.icon, 24, 'pi-emoji'), el('span', { class: 'pi-name' }, c.name), el('span', { class: 'pi-count' }, assets.filter((a) => a.cat === c.id).length)));
    });
    side.append(list);
  }

  async function renderMain() {
    const main = $('dashMain');
    const scroll = main.scrollTop;
    main.innerHTML = '';
    const p = project();
    if (!p) {
      const m = PN.mascot(6);
      m.className = 'mascot-big';
      main.append(el('div', { class: 'empty-big' }, m, el('h1', null, 'Let’s make a game!'),
        el('p', { class: 'muted' }, 'A project holds all the art, sounds and music for one game.'),
        window.nest && window.nest.web ? el('button', { class: 'btn primary big-cta', onclick: () => PN.sync.openDialog() }, 'Open my game from GitHub') : null,
        el('button', { class: 'btn big-cta' + (window.nest && window.nest.web ? '' : ' primary'), onclick: D.newProjectDialog }, '+ Create your first project')));
      return;
    }
    const assets = await DB.assets(p.id);
    if (D.mode !== 'home') {
      const body = el('div', { class: 'dash-body single' });
      main.append(body);
      renderCategory(body, p, D.curCat(), assets);
      main.scrollTop = scroll;
      return;
    }
    // ---- Home: project banner + overview ----
    const name = el('input', { class: 'proj-name', value: p.name, maxlength: 40, spellcheck: 'false' });
    name.addEventListener('change', async () => { p.name = name.value.trim() || p.name; await DB.touchProject(p.id); D.render(); });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
    const desc = el('input', { class: 'proj-desc', value: p.desc || '', maxlength: 120, placeholder: 'One line about your game… (e.g. “A cozy frog platformer”)', spellcheck: 'false' });
    desc.addEventListener('change', async () => { p.desc = desc.value; await DB.touchProject(p.id); });
    desc.addEventListener('keydown', (e) => { if (e.key === 'Enter') desc.blur(); });
    const more = el('button', { class: 'btn icon', html: ico('more'), 'data-tip': 'Project options' });
    more.onclick = () => popMenu(more, [
      ['Change icon & color', () => D.styleDialog(p), 'palette'],
      ...(window.nest && window.nest.web ? [] : [['Open project folder', D.openFolder, 'folder']]),
      ...(PN.sync && PN.sync.available() ? [[PN.sync.linked(p) ? 'GitHub sync…' : 'Link to GitHub…', () => (PN.sync.linked(p) ? PN.sync.menu(more, p) : PN.sync.linkDialog(p)), 'cloud']] : []),
      ['Download backup (.pnproj)', () => D.backup(p.id), 'save'],
      ['Duplicate project', () => D.duplicateProject(p), 'copy'],
      ...moveToFolderItems(p),
      ['Delete project', () => D.deleteProject(p), 'trash'],
    ]);
    main.append(el('div', { class: 'proj-banner', style: { '--pc': p.color } },
      el('button', { class: 'proj-emoji', 'data-tip': 'Change icon & color', onclick: () => D.styleDialog(p) }, px(D.projIcon(p), 48)),
      el('div', { class: 'proj-titles' }, name, desc),
      el('div', { class: 'proj-stats' }, el('b', null, assets.length), ' assets', el('br'), el('span', { class: 'muted small' }, 'edited ' + U.timeAgo(p.updated))),
      PN.sync && PN.sync.available() && !PN.sync.linked(p) ? PN.sync.chip(p) : null, // linked games show their status in the tab bar
      el('button', { class: 'btn', html: ico('save', 12) + '<span>Backup</span>', 'data-tip': 'Download everything in this project as one file', onclick: () => D.backup(p.id) }),
      more));
    const body = el('div', { class: 'dash-body single home-body' });
    main.append(body);
    renderOverview(body, p, assets);
    main.scrollTop = scroll;
  }

  // ===================== overview =====================
  function renderOverview(body, p, assets) {
    if (!assets.length) {
      body.append(el('div', { class: 'quick-start' },
        el('h2', null, 'Where do you want to start?'),
        el('div', { class: 'qs-row' },
          qs('characters', 'Draw your hero', 'Start from a ready-made character', () => quickTemplate('characters', 'hero')),
          qs('tiles', 'Make a tile', 'Build the ground of your world', () => quickTemplate('tiles', 'tile16')),
          qs('sfx', 'Make a sound', 'Coins, jumps and lasers in one click', () => PN.shell.openCategory('sfx')),
          qs('music', 'Make a song', 'A beat and a melody in minutes', () => newSong(p, true)))));
    }
    const stats = el('div', { class: 'stat-grid' });
    PN.CATS.forEach((c) => {
      const list = assets.filter((a) => a.cat === c.id).sort((a, b) => b.updated - a.updated);
      stats.append(el('button', { class: 'stat-card', onclick: () => PN.shell.openCategory(c.id) },
        el('div', { class: 'sc-top' }, px(c.icon, 24, 'sc-emoji'), el('span', { class: 'sc-name' }, c.name), el('b', { class: 'sc-count' }, list.length)),
        el('div', { class: 'sc-thumbs' }, list.length ? list.slice(0, 4).map((a) => thumbImg(a, 'checker')) : el('span', { class: 'small muted' }, 'Nothing yet — click to start'))));
    });
    body.append(el('h3', { class: 'dash-h row' }, px('box', 24), 'Everything in this game'), stats);

    const recent = assets.slice().sort((a, b) => b.updated - a.updated).slice(0, 8);
    const notes = el('textarea', { class: 'field notes', placeholder: 'Your game idea, story, characters, level ideas…', spellcheck: 'true' });
    notes.value = p.notes || '';
    const saveNotes = U.debounce(() => { p.notes = notes.value; DB.touchProject(p.id); }, 600);
    notes.addEventListener('input', saveNotes);
    const todoIn = el('input', { class: 'field', placeholder: 'Add a to-do (e.g. “draw enemy slime”) and press Enter' });
    const todoList = el('div', { class: 'todo-list' });
    const renderTodos = () => {
      todoList.innerHTML = '';
      (p.todos || []).forEach((t, i) => {
        const cb = el('input', { type: 'checkbox', checked: !!t.done });
        cb.onchange = () => { t.done = cb.checked; DB.touchProject(p.id); renderTodos(); };
        todoList.append(el('label', { class: 'todo' + (t.done ? ' done' : '') }, cb, el('span', null, t.text),
          el('button', { class: 'mini-btn', html: ico('x', 12), onclick: (e) => { e.preventDefault(); p.todos.splice(i, 1); DB.touchProject(p.id); renderTodos(); } })));
      });
      if (!(p.todos || []).length) todoList.append(el('div', { class: 'small muted' }, 'A short list keeps a game project moving.'));
    };
    todoIn.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !todoIn.value.trim()) return;
      p.todos = p.todos || [];
      p.todos.push({ text: todoIn.value.trim(), done: false });
      todoIn.value = '';
      DB.touchProject(p.id);
      renderTodos();
    });
    renderTodos();
    const recentBox = el('div', { class: 'recent-list' }, recent.length ? recent.map((a) => el('button', { class: 'recent-item', onclick: () => PN.app.openAsset(a) },
      thumbImg(a, 'checker'),
      el('div', null, el('b', null, a.name), el('div', { class: 'small muted' }, `${PN.cat(a.cat).name} · ${U.timeAgo(a.updated)}`)))) : el('div', { class: 'small muted' }, 'Things you edit will show up here.'));
    body.append(el('div', { class: 'ov-cols' },
      el('div', { class: 'ov-card' }, el('h3', { class: 'row' }, px('clock', 24), 'Recently edited'), recentBox),
      el('div', { class: 'ov-card' }, el('h3', { class: 'row' }, px('notes', 24), 'Game notes'), notes),
      el('div', { class: 'ov-card' }, el('h3', { class: 'row' }, px('todo', 24), 'To-do'), todoIn, todoList)));
  }
  const qs = (icon, title, sub, fn) => el('button', { class: 'qs-card', onclick: once(fn) }, px(icon, 36, 'qs-emoji'), el('b', null, title), el('small', null, sub));
  async function quickTemplate(cat, tid) {
    const t = PN.templates.find((x) => x.id === tid), r = t.make();
    const meta = await D.createSprite(D.pid, cat, PN.cat(cat).sections[0], r.doc, r.settings, await uniqueName(D.pid, r.doc.name));
    await PN.app.openAsset(meta);
  }
  async function newSong(p, starter, section) {
    const meta = await D.createSong(p.id, section || 'Levels', PN.music.newSong(starter), await uniqueName(p.id, starter ? 'new-song' : 'empty-song'));
    await PN.app.openAsset(meta);
  }

  // ===================== category tab =====================
  function renderCategory(body, p, cat, assets) {
    const secs = p.sections[cat.id] || (p.sections[cat.id] = cat.sections.slice());
    if (!D.target[cat.id] || !secs.includes(D.target[cat.id])) D.target[cat.id] = secs[0] || '';
    // header
    const search = el('input', { class: 'field search', placeholder: 'Search ' + cat.name.toLowerCase() + '…', value: D.q });
    search.addEventListener('input', U.debounce(() => { D.q = search.value; renderAssetsOnly(); }, 150));
    const sort = el('select', { class: 'field' }, el('option', { value: 'recent' }, 'Recently edited'), el('option', { value: 'name' }, 'Name A–Z'), el('option', { value: 'new' }, 'Newest'));
    sort.value = D.sort;
    sort.onchange = () => { D.sort = sort.value; renderAssetsOnly(); };
    body.append(el('div', { class: 'cat-head' },
      px(cat.icon, 48, 'cat-emoji'),
      el('div', null, el('h2', null, cat.name), el('p', { class: 'muted' }, cat.desc)),
      el('div', { class: 'spacer' }), search, sort));
    // create row
    const into = el('select', { class: 'field small-sel' }, secs.map((s) => el('option', { value: s }, s)), el('option', { value: '' }, 'Unsorted'));
    into.value = D.target[cat.id];
    into.onchange = () => (D.target[cat.id] = into.value);
    const row = el('div', { class: 'create-row', id: 'createRow' });
    const create = el('div', { class: 'create-box' }, el('div', { class: 'create-title' }, el('b', null, 'Create new'), el('span', { class: 'muted small' }, 'into section'), into), row);
    body.append(create);
    const sec = () => into.value || null;
    if (cat.kind === 'sprite') {
      cat.templates.forEach((tid) => {
        const t = PN.templates.find((x) => x.id === tid);
        const c = el('canvas', { width: 64, height: 64, class: 'checker' });
        row.append(el('button', { class: 'mk-card', 'data-tip': t.desc, onclick: once(async () => { const r = t.make(); const m = await D.createSprite(p.id, cat.id, sec(), r.doc, r.settings, await uniqueName(p.id, r.doc.name)); await PN.app.openAsset(m); }) },
          c, el('b', null, t.name), el('small', null, t.size)));
        try { PN.render.docThumb(c, t.make().doc); } catch (e) { /* ignore */ }
      });
      if (cat.id !== 'fonts') row.append( // a font needs its letter frames: the Blank font card above makes one
        el('button', { class: 'mk-card plain', onclick: () => blankDialog(p, cat, sec()) }, px('rect', 48, 'mk-big'), el('b', null, 'Blank'), el('small', null, 'any size')),
        el('button', { class: 'mk-card plain', onclick: async () => { const f = await U.pickFile('image/*,.pixnest'); if (f) { const m = await D.importFile(f, false, cat.id, sec()); if (m) PN.app.openAsset(m); } } }, px('import', 48, 'mk-big'), el('b', null, 'Import'), el('small', null, 'PNG / .pixnest')));
    } else if (cat.kind === 'sfx') {
      A.sfxPresets.forEach((pr) => row.append(el('button', { class: 'mk-card plain', onclick: once(async () => {
        const params = pr.make();
        A.playData(A.renderSfx(params));
        const m = await D.createSfx(p.id, sec(), params, await uniqueName(p.id, pr.id === 'random' ? 'sound' : pr.id));
        await PN.app.openAsset(m);
      }) }, px(pr.icon, 48, 'mk-big'), el('b', null, pr.name), el('small', null, 'random each time'))));
    } else {
      row.append(
        el('button', { class: 'mk-card plain wide', onclick: once(() => newSong(p, true, sec())) }, px('note', 48, 'mk-big'), el('b', null, 'Starter song'), el('small', null, 'comes with a beat & bassline')),
        el('button', { class: 'mk-card plain wide', onclick: once(() => newSong(p, false, sec())) }, px('notes', 48, 'mk-big'), el('b', null, 'Empty song'), el('small', null, 'drums + bass + lead, no notes')));
    }
    const holder = el('div', { id: 'secHolder' });
    body.append(holder);
    function renderAssetsOnly() {
      holder.innerHTML = '';
      let list = assets.filter((a) => a.cat === cat.id);
      if (D.q) list = list.filter((a) => a.name.toLowerCase().includes(D.q.toLowerCase()));
      list.sort(D.sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : D.sort === 'new' ? (a, b) => b.created - a.created : (a, b) => b.updated - a.updated);
      const groups = secs.map((s) => ({ name: s, items: list.filter((a) => a.section === s) }));
      const loose = list.filter((a) => !a.section || !secs.includes(a.section));
      if (loose.length) groups.push({ name: null, items: loose });
      groups.forEach((g) => holder.append(sectionEl(p, cat, g)));
      holder.append(el('button', { class: 'btn add-sec', onclick: () => addSection(p, cat) }, '+ Add section'));
      if (!list.length && D.q) holder.prepend(el('div', { class: 'muted pad' }, `Nothing matches “${D.q}”.`));
    }
    renderAssetsOnly();
  }

  function sectionEl(p, cat, g) {
    const key = p.id + cat.id + g.name;
    const collapsed = D.collapsed[key];
    const secs = p.sections[cat.id];
    const head = el('div', { class: 'sec-head' },
      el('button', { class: 'mini-btn', html: collapsed ? '▸' : '▾', onclick: () => { D.collapsed[key] = !collapsed; D.render(); } }),
      el('span', { class: 'sec-name' }, g.name || 'Unsorted'), el('span', { class: 'tab-count' }, g.items.length),
      el('div', { class: 'spacer' }));
    if (g.name) {
      head.append(
        el('button', { class: 'btn tiny', 'data-tip': 'Create new things into this section', onclick: () => { D.target[cat.id] = g.name; D.render().then(() => { const r = $('createRow'); if (r) { r.scrollIntoView({ behavior: 'smooth', block: 'center' }); r.classList.add('flash'); } }); } }, '+ New here'),
        el('button', { class: 'btn tiny', 'data-tip': 'Rename section', html: ico('pencil', 13), onclick: () => renameSection(p, cat, g.name) }),
        el('button', { class: 'btn tiny', 'data-tip': 'Delete section (its assets move to Unsorted)', html: ico('trash', 13), onclick: () => deleteSection(p, cat, g.name) }));
    }
    const grid = el('div', { class: 'asset-grid' });
    if (!collapsed) {
      g.items.forEach((a) => grid.append(assetCard(a, p)));
      if (!g.items.length) grid.append(el('div', { class: 'drop-hint' }, 'Empty — create something or drag assets here'));
    }
    const s = el('section', { class: 'sec' + (collapsed ? ' collapsed' : '') }, head, grid);
    s.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/asset')) { e.preventDefault(); s.classList.add('drop'); } });
    s.addEventListener('dragleave', (e) => { if (!s.contains(e.relatedTarget)) s.classList.remove('drop'); });
    s.addEventListener('drop', async (e) => {
      const id = e.dataTransfer.getData('text/asset');
      s.classList.remove('drop');
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      const m = (await DB.assets(p.id)).find((x) => x.id === id);
      if (m && m.section !== g.name) { m.section = g.name; await DB.saveMetaOnly(m); D.render(); toast(`Moved “${m.name}” to ${g.name || 'Unsorted'}`); }
    });
    void secs;
    return s;
  }

  /** Small thumbnail; empty sprites get a pencil placeholder instead of a broken image. */
  function thumbImg(a, cls) {
    if (a.thumb) return el('img', { src: a.thumb, class: a.kind === 'sprite' ? cls : '' });
    return el('span', { class: 'thumb-empty ' + cls }, px('pencil', 24));
  }
  function assetCard(a, p) {
    const more = el('button', { class: 'card-more', html: '⋯', 'data-tip': 'More' });
    more.onclick = (e) => { e.stopPropagation(); assetMenu(more, a, p); };
    const card = el('div', { class: 'asset-card', draggable: 'true', onclick: () => PN.app.openAsset(a) },
      el('div', { class: 'ac-thumb' + (a.kind === 'sprite' ? ' checker' : '') }, a.thumb ? el('img', { src: a.thumb, alt: '' }) : el('div', { class: 'ac-empty' }, px('pencil', 36), el('span', null, 'Empty — click to draw')),
        a.kind === 'sfx' ? el('button', { class: 'ac-play', html: ico('play', 14), 'data-tip': 'Play', onclick: async (e) => { e.stopPropagation(); const d = await DB.getData(a.id); if (d) A.playData(A.renderSfx(d.params)); } }) : null),
      el('div', { class: 'ac-name' }, a.name), el('div', { class: 'ac-info' }, a.info), el('div', { class: 'ac-time' }, U.timeAgo(a.updated)), more);
    card.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/asset', a.id); e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging'); });
    card.addEventListener('dragend', () => card.classList.remove('dragging'));
    return card;
  }
  function assetMenu(btn, a, p) {
    const items = [
      ['Open', () => PN.app.openAsset(a), 'pencil'],
      ['Rename', () => renameAsset(a), 'pen'],
      ['Duplicate', () => duplicateAsset(a), 'copy'],
      ['Used by…', () => usedBy(a), 'search'],
      ['Move to section…', () => moveDialog(a, p), 'folder'],
      ['Move to another tab…', () => moveCatDialog(a, p), 'swap'],
    ];
    if (a.kind === 'sprite') items.push(['Download PNG', () => downloadSprite(a, 1), 'export'], ['Download PNG (4× bigger)', () => downloadSprite(a, 4), 'export']);
    if (a.kind === 'sfx') items.push(['Download WAV', async () => { const d = await DB.getData(a.id); U.download(A.wav(A.renderSfx(d.params)), U.safeName(a.name) + '.wav'); }, 'export']);
    items.push(['Delete', () => deleteAsset(a), 'trash']);
    popMenu(btn, items);
  }

  // ===================== asset actions =====================
  async function renameAsset(a) {
    const inp = el('input', { class: 'field', value: a.name, maxlength: 40, style: { width: '100%' } });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok.click(); });
    let ok;
    const close = PN.ui.modal({ title: 'Rename', body: el('div', null, inp), buttons: [{ label: 'Cancel' }, { label: 'Rename', primary: true, action: async () => {
      const n = inp.value.trim();
      if (!n) return false;
      const old = a.name;
      a.name = n;
      if (a.kind === 'sprite') { const d = await DB.getData(a.id); if (d) d.name = n; await DB.saveAsset(a, d); } else await DB.saveMetaOnly(a);
      // scripts that name it (or, for a puppet, its animations) in quotes follow the new name
      const renames = { [old]: n };
      if (a.puppet) for (const m of await renameBaked(a, old, n)) renames[m.old] = m.name;
      const others = new Set((await DB.assets(a.projectId)).filter((x) => x !== a).map((x) => x.name.toLowerCase()));
      for (const k of Object.keys(renames)) if (others.has(k.toLowerCase())) delete renames[k]; // another asset still has that name: its lines stay
      const lines = await PN.game.renameInScripts(a.projectId, renames).catch(() => 0);
      if (lines) toast(`Updated ${lines} script line${lines > 1 ? 's' : ''} to the new name`);
      D.render();
    } }] });
    ok = document.querySelector('.modal-back:last-child .modal-foot .primary');
    setTimeout(() => { inp.focus(); inp.select(); }, 40);
    void close;
  }
  /** A puppet's animations are sprites named <puppet>_<animation>: they follow its new name. */
  async function renameBaked(a, old, n) {
    const p = DB.project(a.projectId), sec = `${n} (puppet)`.slice(0, 30), oldSec = `${old} (puppet)`.slice(0, 30);
    const out = [];
    for (const m of (await DB.assets(a.projectId)).filter((x) => x.bakedFrom === a.id)) {
      const d = await DB.getData(m.id);
      out.push({ old: m.name, name: n + m.name.slice(old.length) });
      m.name = n + m.name.slice(old.length);
      m.section = sec;
      if (d) d.name = m.name;
      m.bakeSig = null; // so opening the puppet rebuilds them cleanly
      await DB.saveAsset(m, d);
    }
    const secs = p && p.sections[a.cat];
    if (secs) { const i = secs.indexOf(oldSec); if (i >= 0) secs[i] = sec; else if (!secs.includes(sec)) secs.push(sec); await DB.saveProjects(); }
    return out;
  }
  async function duplicateAsset(a) {
    const d = await DB.getData(a.id);
    const copy = JSON.parse(JSON.stringify(d));
    const name = await uniqueName(a.projectId, a.name + '-copy');
    if (a.kind === 'sprite') { copy.name = name; copy.uid = null; }
    const m = await DB.newAsset(a.projectId, a.cat, a.kind, name, a.section, copy, a.thumb, a.info);
    if (a.puppet) { m.puppet = true; await DB.saveMetaOnly(m); } // a copy of a baked sprite is an ordinary sprite you can draw on
    toast('Duplicated');
    D.render();
  }
  /** Where an asset is used in its project's game (objects, effects, tiles, scripts). */
  async function usedBy(a) {
    const uses = await PN.game.findAssetUses(a.projectId, a);
    PN.editor.showUses('asset', a, uses, async () => { D.pid = a.projectId; await PN.shell.go('editor'); await PN.editor.show(); });
  }
  async function deleteAsset(a) {
    const uses = await PN.game.findAssetUses(a.projectId, a).catch(() => []);
    const warn = uses.length ? `\n\nCareful: your game uses it in ${uses.length} place${uses.length > 1 ? 's' : ''} (${uses.slice(0, 3).map((u) => (u.line ? `${u.name}’s script, line ${u.line}` : u.text)).join('; ')}${uses.length > 3 ? '…' : ''}). Those will stop working.` : '';
    const baked = a.puppet ? (await DB.assets(a.projectId)).filter((x) => x.bakedFrom === a.id) : [];
    let also = baked.length ? `\n\nIts ${baked.length} animation sprite${baked.length > 1 ? 's' : ''} (${baked.slice(0, 3).map((x) => x.name).join(', ')}${baked.length > 3 ? '…' : ''}) go too.` : '';
    for (const m of baked) { // the game uses the animations, not the puppet itself
      const u = await PN.game.findAssetUses(a.projectId, m).catch(() => []);
      if (u.length) also += ` “${m.name}” is used in ${u.length} place${u.length > 1 ? 's' : ''} (${u.slice(0, 2).map((x) => (x.line ? `${x.name}’s script, line ${x.line}` : x.text)).join('; ')}).`;
    }
    if (!(await PN.ui.confirm((PN.desktop ? `Delete “${a.name}”? It moves to Pixel Nest’s trash folder for 30 days, so you can still get it back.` : `Delete “${a.name}” forever? This can’t be undone.`) + also + warn, 'Delete'))) return;
    if (PN.shell) PN.shell.forget(a.id);
    for (const m of baked) { if (PN.shell) PN.shell.forget(m.id); await DB.deleteAsset(m); }
    await DB.deleteAsset(a);
    toast('Deleted');
    D.render();
  }
  function moveDialog(a, p) {
    let close;
    const secs = p.sections[a.cat] || [];
    close = PN.ui.modal({
      title: `Move “${a.name}” to…`,
      body: el('div', { class: 'choice-col' }, [...secs, null].map((s) => el('button', { class: 'btn big' + (a.section === s ? ' on' : ''), onclick: async () => { a.section = s; await DB.saveMetaOnly(a); close(); D.render(); } }, s || 'Unsorted'))),
    });
  }
  function moveCatDialog(a, p) {
    let close;
    const cats = PN.CATS.filter((c) => c.kind === a.kind);
    close = PN.ui.modal({
      title: `Move “${a.name}” to tab…`,
      body: el('div', { class: 'choice-col' }, cats.map((c) => el('button', { class: 'btn big row' + (a.cat === c.id ? ' on' : ''), onclick: async () => { a.cat = c.id; a.section = (p.sections[c.id] || [])[0] || null; await DB.saveMetaOnly(a); close(); D.render(); toast(`Moved to ${c.name}`); } }, [px(c.icon, 24), c.name]))),
    });
  }
  async function downloadSprite(a, scale) {
    const r = await PN.io.deserialize(await DB.getData(a.id));
    const d = r.doc, c = document.createElement('canvas');
    c.width = d.w; c.height = d.h;
    PN.render.composite(c.getContext('2d'), 0, { doc: d });
    const c2 = document.createElement('canvas');
    c2.width = d.w * scale; c2.height = d.h * scale;
    const x = c2.getContext('2d');
    x.imageSmoothingEnabled = false;
    x.drawImage(c, 0, 0, c2.width, c2.height);
    c2.toBlob((b) => U.download(b, U.safeName(a.name) + (scale > 1 ? `@${scale}x` : '') + '.png'));
  }
  function blankDialog(p, cat, section) {
    const w = el('input', { type: 'number', class: 'field num', min: 1, max: PN.MAX_CANVAS, value: 32 });
    const h = el('input', { type: 'number', class: 'field num', min: 1, max: PN.MAX_CANVAS, value: 32 });
    const f = el('input', { type: 'number', class: 'field num', min: 1, max: 120, value: 1 });
    PN.ui.modal({
      title: 'Blank canvas',
      body: el('div', null,
        el('div', { class: 'chips' }, [8, 16, 24, 32, 48, 64, 128, 256].map((n) => el('button', { class: 'chip', onclick: () => { w.value = n; h.value = n; } }, n))),
        el('div', { class: 'blank-row', style: { marginTop: '12px' } }, el('label', null, 'Width ', w), el('label', null, 'Height ', h), el('label', null, 'Frames ', f))),
      buttons: [{ label: 'Cancel' }, { label: 'Create', primary: true, action: once(async () => {
        const nw = U.clamp(+w.value || 32, 1, PN.MAX_CANVAS), nh = U.clamp(+h.value || 32, 1, PN.MAX_CANVAS), nf = U.clamp(+f.value || 1, 1, 120);
        if (!PN.checkSize(nw, nh, 1, nf)) return;
        const doc = PN.blankDoc(nw, nh, nf);
        const m = await D.createSprite(p.id, cat.id, section, doc, {}, await uniqueName(p.id, cat.id === 'characters' ? 'character' : cat.id.replace(/s$/, '')));
        await PN.app.openAsset(m);
      }) }],
    });
  }

  // ===================== sections =====================
  async function addSection(p, cat) {
    const n = prompt('Name for the new section (e.g. “Bosses”, “Forest level”)');
    if (!n || !n.trim()) return;
    const secs = p.sections[cat.id];
    if (secs.includes(n.trim())) return toast('That section already exists');
    secs.push(n.trim().slice(0, 30));
    await DB.touchProject(p.id);
    D.render();
  }
  async function renameSection(p, cat, old) {
    const n = prompt('Rename section', old);
    if (!n || !n.trim() || n === old) return;
    const secs = p.sections[cat.id];
    secs[secs.indexOf(old)] = n.trim().slice(0, 30);
    for (const a of await DB.assets(p.id)) if (a.cat === cat.id && a.section === old) a.section = n.trim().slice(0, 30);
    await DB.saveIndex(p.id);
    await DB.touchProject(p.id);
    D.render();
  }
  async function deleteSection(p, cat, name) {
    if (!(await PN.ui.confirm(`Delete the section “${name}”? Its assets will move to Unsorted (nothing gets deleted).`, 'Delete section'))) return;
    p.sections[cat.id] = p.sections[cat.id].filter((s) => s !== name);
    for (const a of await DB.assets(p.id)) if (a.cat === cat.id && a.section === name) a.section = null;
    await DB.saveIndex(p.id);
    await DB.touchProject(p.id);
    D.render();
  }

  // ===================== projects =====================
  D.newProjectDialog = function (folderId) {
    if (typeof folderId !== 'string') folderId = null; // called straight from a click

    const first = !DB.projects.length;
    let icon = ICONS[0], color = PCOLORS[0];
    const name = el('input', { class: 'field', value: first ? 'My First Game' : '', placeholder: 'Game name', maxlength: 40, style: { width: '100%', fontSize: '16px' } });
    const eg = el('div', { class: 'icon-grid' });
    const cg = el('div', { class: 'color-grid' });
    const draw = () => {
      eg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.i === icon));
      cg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.c === color));
    };
    ICONS.forEach((i) => eg.append(el('button', { 'data-i': i, onclick: () => { icon = i; draw(); } }, px(i, 24))));
    PCOLORS.forEach((c) => cg.append(el('button', { 'data-c': c, style: { background: c }, onclick: () => { color = c; draw(); } })));
    draw();
    const starter = el('input', { type: 'checkbox', checked: true });
    const folder = folderId && DB.folders.find((f) => f.id === folderId);
    PN.ui.modal({
      title: folder ? `New game project in “${folder.name}”` : 'New game project',
      body: el('div', { class: 'np-body' },
        el('label', { class: 'np-label' }, 'Name'), name,
        el('label', { class: 'np-label' }, 'Icon'), eg,
        el('label', { class: 'np-label' }, 'Color'), cg,
        el('label', { class: 'cb np-starter' }, starter, ' Add starter assets to learn from (a hero, tiles, an item, a background, a button, 2 sounds and a song)')),
      buttons: [{ label: 'Cancel' }, { label: 'Create project', primary: true, action: async () => {
        const p = await DB.createProject({ name: name.value.trim() || 'My Game', icon, color });
        if (folderId) await DB.moveProject(p.id, folderId);
        if (starter.checked) await D.starterAssets(p.id);
        D.pid = p.id; PN.shell.go('home');
        D.render();
        toast(`“${p.name}” created`);
      } }],
    });
    setTimeout(() => name.focus(), 50);
  };
  D.styleDialog = function (p) {
    const eg = el('div', { class: 'icon-grid' }), cg = el('div', { class: 'color-grid' });
    const draw = () => {
      eg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.i === D.projIcon(p)));
      cg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.c === p.color));
    };
    ICONS.forEach((i) => eg.append(el('button', { 'data-i': i, onclick: () => { p.icon = i; draw(); } }, px(i, 24))));
    PCOLORS.forEach((c) => cg.append(el('button', { 'data-c': c, style: { background: c }, onclick: () => { p.color = c; draw(); } })));
    draw();
    PN.ui.modal({ title: 'Icon & color', body: el('div', { class: 'np-body' }, eg, cg), buttons: [{ label: 'Done', primary: true }], onClose: async () => { await DB.touchProject(p.id); D.render(); } });
  };
  D.deleteProject = async function (p) {
    const n = (await DB.assets(p.id)).length;
    if (!(await PN.ui.confirm(PN.desktop ? `Delete the whole project “${p.name}” and its ${n} assets? It moves to Pixel Nest’s trash folder for 30 days, so you can still get it back.` : `Delete the whole project “${p.name}” and its ${n} assets? This can’t be undone — download a backup first if you might want it later.`, 'Delete project'))) return;
    await DB.deleteProject(p.id);
    D.pid = null;
    toast('Project deleted');
    D.render();
  };
  /** A full copy of a project (art, sounds, the game) to experiment on without risking the original. */
  D.duplicateProject = async function (p) {
    const copy = await DB.duplicateProject(p.id);
    D.pid = copy.id;
    toast(`Made “${copy.name}”: the original is untouched`);
    D.render();
  };
  D.backup = async function (pid) {
    const obj = await DB.exportProject(pid);
    U.download(new Blob([JSON.stringify(obj)], { type: 'application/json' }), U.safeName(obj.project.name) + '.pnproj');
    toast('Backup downloaded — keep it somewhere safe');
  };
  D.importBackup = async function () {
    const f = await U.pickFile('.pnproj,.json,.pixnest,image/*');
    if (f) { await D.importFile(f, true); PN.shell.go('home'); }
  };

  /** Import a dropped/picked file into the current project. Returns the new asset meta (if any). */
  D.importFile = async function (file, open, cat, section) {
    try {
      cat = cat || (D.mode === 'art' ? D.cats.art : 'characters');
      if (section === undefined) section = D.target[cat] || (project() && project().sections[cat] ? project().sections[cat][0] : null);
      if (file.name.endsWith('.pnproj') || (file.type === 'application/json' && !file.name.endsWith('.pixnest'))) {
        const obj = JSON.parse(await U.readFile(file, true));
        if (obj.app === 'PixelNestProject') { const p = await DB.importProject(obj); D.pid = p.id; D.mode = 'home'; toast(`Imported project “${p.name}”`); return null; }
      }
      if (!project()) { toast('Create a project first'); return null; }
      let doc, settings = {};
      if (file.type.startsWith('image/')) doc = PN.io.imageToDoc(await U.loadImage(await U.readFile(file)), file.name);
      else { const r = await PN.io.deserialize(JSON.parse(await U.readFile(file, true))); doc = r.doc; settings = r.settings; }
      const m = await D.createSprite(D.pid, cat, section, doc, settings, await uniqueName(D.pid, U.safeName(doc.name)));
      toast(`Imported “${m.name}” into ${PN.cat(cat).name}`);
      if (open) PN.app.openAsset(m);
      return m;
    } catch (e) {
      console.error(e);
      toast('Could not import that file: ' + e.message);
      return null;
    }
  };

  // ===================== project folders =====================
  /** Ask for a folder name. Gives back the name, or null on Cancel. */
  function askName(title, value, okLabel) {
    return new Promise((done) => {
      const inp = el('input', { class: 'field', value: value || '', maxlength: 40, placeholder: 'Folder name', style: { width: '100%' } });
      let answered = false;
      const finish = (v) => { if (!answered) { answered = true; done(v); } };
      PN.ui.modal({ title, body: el('div', null, inp), onClose: () => finish(null), buttons: [{ label: 'Cancel' }, { label: okLabel, primary: true, action: () => { const v = inp.value.trim(); if (!v) return false; finish(v); } }] });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const b = document.querySelector('.modal-back:last-child .modal-foot .primary'); if (b) b.click(); } });
      setTimeout(() => { inp.focus(); inp.select(); }, 40);
    });
  }
  D.newFolderDialog = async function (thenMove) {
    const name = await askName('New folder', DB.folders.length ? '' : 'My RPG', 'Create folder');
    if (!name) return null;
    const f = await DB.createFolder(name);
    if (thenMove) await DB.moveProject(thenMove, f.id);
    toast(thenMove ? `Moved into “${f.name}”` : `Folder “${f.name}” made: drag games onto it`);
    D.render();
    return f;
  };
  function folderMenu(at, f) {
    popMenu(at, [
      ['New game in this folder…', () => D.newProjectDialog(f.id), 'plus'],
      ['Rename folder', async () => { const n = await askName('Rename folder', f.name, 'Rename'); if (n) { f.name = n; await DB.saveFolders(); D.render(); } }, 'pen'],
      ['Delete folder (keeps the games)', async () => {
        const n = DB.projects.filter((p) => p.folderId === f.id).length;
        if (n && !(await PN.ui.confirm(`Delete the folder “${f.name}”? Its ${n} game${n > 1 ? 's' : ''} stay, they just move out of the folder.`, 'Delete folder'))) return;
        await DB.deleteFolder(f.id); D.render();
      }, 'trash'],
    ]);
  }
  /** "Move to folder…" choices for a project. */
  function moveToFolderItems(p) {
    return [
      ...DB.folders.filter((f) => f.id !== p.folderId).map((f) => [`Move to “${f.name}”`, async () => { await DB.moveProject(p.id, f.id); f.open = true; await DB.saveFolders(); D.render(); }, 'folder']),
      ['Move to a new folder…', () => D.newFolderDialog(p.id), 'plus'],
      ...(p.folderId ? [['Take out of the folder', async () => { await DB.moveProject(p.id, null); D.render(); }, 'swap']] : []),
    ];
  }
  function projectMenu(at, p) {
    popMenu(at, [
      ['Open', () => { D.pid = p.id; D.render(); }, 'controller'],
      ...moveToFolderItems(p),
      ['Duplicate project', () => D.duplicateProject(p), 'copy'],
      ['Delete project', () => D.deleteProject(p), 'trash'],
    ]);
  }

  const popMenu = (btn, items) => PN.ui.popMenu(btn, items);

})();

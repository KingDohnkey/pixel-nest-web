'use strict';
/* Pixel Nest — project storage.
   Desktop app: every game is a real folder on disk:
     <Pixel Nest folder>/<Game name>/project.json   the project (name, notes, sections…)
                                    /index.json     list of its assets (names, thumbnails…)
                                    /assets/<id>.json  one file per sprite, sound or song
   In a plain browser (used for quick testing) the same data lives in IndexedDB instead. */
(function () {
  const DESKTOP = !!(window.nest && window.nest.desktop);
  PN.desktop = DESKTOP;

  // ---------------- browser fallback: IndexedDB key/value ----------------
  const DBN = 'pixelnest', ST = 'kv';
  let idb = null;
  function openIDB() {
    return new Promise((res) => {
      const t = setTimeout(() => res(null), 8000);
      const done = (v) => { clearTimeout(t); res(v); };
      try {
        const r = indexedDB.open(DBN, 1);
        r.onupgradeneeded = () => r.result.createObjectStore(ST);
        r.onsuccess = () => done(r.result);
        r.onerror = () => done(null);
        r.onblocked = () => done(null);
      } catch (e) { done(null); }
    });
  }
  function tx(mode, fn) {
    return new Promise((res, rej) => {
      const t = idb.transaction(ST, mode);
      const req = fn(t.objectStore(ST));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  }
  const K = (PN.kv = {
    async init() { if (!DESKTOP) idb = await openIDB(); },
    async get(k) {
      if (idb) return tx('readonly', (s) => s.get(k));
      const v = localStorage.getItem('pn.kv.' + k);
      return v ? JSON.parse(v) : undefined;
    },
    async set(k, v) {
      if (idb) return tx('readwrite', (s) => s.put(v, k));
      localStorage.setItem('pn.kv.' + k, JSON.stringify(v));
    },
    async del(k) {
      if (idb) return tx('readwrite', (s) => s.delete(k));
      localStorage.removeItem('pn.kv.' + k);
    },
  });
  const browserBackend = {
    async loadProjects() { return (await K.get('projects')) || []; },
    async saveProjects(list) { await K.set('projects', list.map(clean)); },
    async loadFolders() { return (await K.get('projectFolders')) || []; },
    async saveFolders(list) { await K.set('projectFolders', list); },
    async deleteProject(p, assets) { for (const a of assets) await K.del('asset:' + a.id); await K.del('index:' + p.id); },
    async loadIndex(p) { return (await K.get('index:' + p.id)) || []; },
    async saveIndex(p, list) { await K.set('index:' + p.id, list); },
    async loadAsset(p, id) { return K.get('asset:' + id); },
    async saveAsset(p, id, data) { await K.set('asset:' + id, data); },
    async deleteAsset(p, id) { await K.del('asset:' + id); },
    async readFile(p, rel) { return K.get(`file:${p.id}:${rel}`); },
    async writeFile(p, rel, data) { await K.set(`file:${p.id}:${rel}`, data); },
    async removeFile(p, rel) { await K.del(`file:${p.id}:${rel}`); },
  };

  // ---------------- desktop: real folders ----------------
  const N = window.nest;
  // Every disk operation goes through one queue, so writes never overlap or arrive out of order.
  let queue = Promise.resolve();
  const LIMIT = 15000;
  const timed = (fn) => () => Promise.race([Promise.resolve().then(fn), new Promise((_, no) => setTimeout(() => no(new Error('The disk took too long to answer')), LIMIT))]);
  const q = (fn) => (queue = queue.catch(() => null).then(timed(fn)));
  const folderName = (name) => (String(name || 'My Game').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/[. ]+$/, '').trim().slice(0, 60) || 'My Game');
  const clean = (p) => { const o = Object.assign({}, p); delete o.folder; return o; };
  // tells GitHub sync (sync-ui.js) a game changed; test saves don't count
  // games whose files GitHub sync just replaced: the copy still in memory is out of date, so it's never saved (the app reloads)
  const frozen = (PN.syncFrozen = new Set());
  const q2 = (p, fn) => (p && frozen.has(p.id) ? Promise.resolve() : q(fn));
  const wrote = (p, rel) => { if (p && !/^saves\//.test(rel || '') && PN.emit) PN.emit('projectWrite', p); };
  const desktopBackend = {
    async loadProjects() {
      const dirs = await N.list('');
      const out = [];
      for (const d of dirs) {
        if (!d.dir || d.name.startsWith('.')) continue;
        const f = await N.readJSON(d.name + '/project.json');
        if (f && f.app === 'PixelNest' && f.project) out.push(Object.assign(f.project, { folder: d.name }));
      }
      return out.sort((a, b) => (b.updated || 0) - (a.updated || 0));
    },
    async saveProject(p) {
      return q2(p, async () => {
        // The folder follows the game's name (renaming the game renames its folder).
        const want = folderName(p.name);
        if (!p.folder) p.folder = await freeFolder(want);
        else if (p.folder !== want && want.toLowerCase() !== p.folder.toLowerCase() && !(await N.exists(want))) {
          try { await N.rename(p.folder, want); p.folder = want; } catch (e) { /* keep the old folder name */ }
        }
        await N.writeJSON(p.folder + '/project.json', { app: 'PixelNest', version: 2, project: clean(p) }, true);
        wrote(p);
      });
    },
    async saveProjects(list) { for (const p of list) await desktopBackend.saveProject(p); },
    // project folders on the Home screen (just for sorting: each project keeps its own folder on disk)
    async loadFolders() { return q(async () => (await N.readJSON('.project-folders.json')) || []); },
    async saveFolders(list) { return q(() => N.writeJSON('.project-folders.json', list, true)); },
    async deleteProject(p) { return q(() => p.folder && N.trash(p.folder)); }, // goes to the trash folder (kept 30 days)
    async loadIndex(p) { return q(async () => (p.folder && (await N.readJSON(p.folder + '/index.json'))) || []); },
    async saveIndex(p, list) { return q2(p, async () => { await N.writeJSON(p.folder + '/index.json', list); wrote(p); }); },
    async loadAsset(p, id) { return q(() => N.readJSON(`${p.folder}/assets/${id}.json`)); },
    async saveAsset(p, id, data) { return q2(p, async () => { await N.writeJSON(`${p.folder}/assets/${id}.json`, data); wrote(p); }); },
    async deleteAsset(p, id) { return q2(p, async () => { await N.trash(`${p.folder}/assets/${id}.json`).catch(() => null); wrote(p); }); },
    async readFile(p, rel) { return q(() => N.readJSON(`${p.folder}/${rel}`)); },
    async writeFile(p, rel, data) { return q2(p, async () => { await N.writeJSON(`${p.folder}/${rel}`, data); wrote(p, rel); }); },
    async removeFile(p, rel) { return q2(p, async () => { await N.trash(`${p.folder}/${rel}`).catch(() => null); wrote(p, rel); }); },
  };
  async function freeFolder(want) {
    let name = want, i = 2;
    while (await N.exists(name)) name = `${want} (${i++})`;
    return name;
  }
  const B = DESKTOP ? desktopBackend : browserBackend;

  // ---------------- categories ----------------
  // ws = which top tab the category lives in (Art or Sound)
  PN.CATS = [
    { id: 'characters', ws: 'art', name: 'Characters', icon: 'characters', kind: 'sprite', desc: 'Heroes, enemies, NPCs and their animations.', sections: ['Player', 'Enemies', 'NPCs'], templates: ['hero', 'puppetHero', 'puppet64', 'puppet128', 'char16', 'char32', 'char48', 'portrait', 'walk', 'idle'] },
    { id: 'items', ws: 'art', name: 'Items & Icons', icon: 'items', kind: 'sprite', desc: 'Weapons, pickups, inventory and skill icons.', sections: ['Weapons', 'Pickups', 'Inventory'], templates: ['item16', 'potion', 'icon32'] },
    { id: 'tiles', ws: 'art', name: 'Tiles', icon: 'tiles', kind: 'sprite', desc: 'Ground, walls and props that repeat to build your levels.', sections: ['Ground', 'Walls', 'Props'], templates: ['tile16', 'grass', 'tile32', 'tileset'] },
    { id: 'backgrounds', ws: 'art', name: 'Backgrounds', icon: 'backgrounds', kind: 'sprite', desc: 'Skies, scenery and parallax layers behind the action.', sections: ['Levels', 'Menus'], templates: ['bg', 'bgsmall'] },
    { id: 'ui', ws: 'art', name: 'UI', icon: 'ui', kind: 'sprite', desc: 'Buttons, panels, health bars and everything on the HUD.', sections: ['Buttons', 'Panels', 'HUD'], templates: ['buttonStates', 'button', 'bar', 'panel', 'icon32', 'item16'] },
    { id: 'effects', ws: 'art', name: 'Effects', icon: 'effects', kind: 'sprite', desc: 'Explosions, sparkles, hits and magic — usually animated.', sections: ['Combat', 'Magic'], templates: ['fx', 'tile16'] },
    { id: 'fonts', ws: 'art', name: 'Fonts', icon: 'fonts', kind: 'sprite', desc: 'Your own letters: draw every character, then use the font in menus, labels and game text.', sections: ['Text', 'Titles'], templates: ['fontPixel', 'fontBold', 'fontWide', 'fontTiny', 'fontBlank'] },
    { id: 'sfx', ws: 'sound', name: 'Sound Effects', icon: 'sfx', kind: 'sfx', desc: 'Jumps, coins, lasers, hits — retro sounds made in one click.', sections: ['Player', 'Enemies', 'UI', 'World'] },
    { id: 'music', ws: 'sound', name: 'Music', icon: 'music', kind: 'music', desc: 'Songs and jingles made with beats and melodies.', sections: ['Levels', 'Menus', 'Jingles'] },
  ];
  PN.cat = (id) => PN.CATS.find((c) => c.id === id) || PN.CATS[0];

  // ---------------- database API (same for both backends) ----------------
  const DB = (PN.db = { projects: [], index: {}, owner: {} });
  DB.newId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  DB.load = async function () {
    DB.projects = await B.loadProjects();
    DB.folders = (await B.loadFolders().catch(() => [])) || [];
    for (const p of DB.projects) if (p.folderId && !DB.folders.some((f) => f.id === p.folderId)) p.folderId = null;
    DB.index = {};
    DB.owner = {};
    for (const p of DB.projects) await DB.assets(p.id); // small: names + thumbnails only
  };
  DB.saveProjects = () => B.saveProjects(DB.projects);
  DB.project = (id) => DB.projects.find((p) => p.id === id);
  const saveOne = (p) => (DESKTOP ? B.saveProject(p) : DB.saveProjects());
  DB.createProject = async function ({ name, icon, color }) {
    const sections = {};
    PN.CATS.forEach((c) => (sections[c.id] = c.sections.slice()));
    const p = { id: DB.newId('p'), name: name || 'My Game', icon: icon || 'controller', color: color || '#ff8fab', desc: '', notes: '', todos: [], sections, created: Date.now(), updated: Date.now() };
    DB.projects.unshift(p);
    DB.index[p.id] = [];
    await saveOne(p);
    await B.saveIndex(p, []);
    return p;
  };
  // ---- folders of projects (Home screen) ----
  DB.folders = [];
  DB.saveFolders = () => B.saveFolders(DB.folders);
  DB.createFolder = async function (name) {
    const f = { id: DB.newId('f'), name: name || 'New folder', open: true, created: Date.now() };
    DB.folders.push(f);
    await DB.saveFolders();
    return f;
  };
  /** Put a project in a folder (null = no folder). Doesn't count as an edit, so the list order stays. */
  DB.moveProject = async function (pid, folderId) {
    const p = DB.project(pid);
    if (!p) return;
    p.folderId = folderId || null;
    await saveOne(p);
  };
  /** Remove a folder: its projects stay, they just leave the folder. */
  DB.deleteFolder = async function (id) {
    for (const p of DB.projects) if (p.folderId === id) await DB.moveProject(p.id, null);
    DB.folders = DB.folders.filter((f) => f.id !== id);
    await DB.saveFolders();
  };
  DB.touchProject = async function (pid) {
    const p = DB.project(pid);
    if (!p) return;
    p.updated = Date.now();
    await saveOne(p);
  };
  DB.deleteProject = async function (id) {
    const p = DB.project(id);
    if (!p) return;
    await B.deleteProject(p, await DB.assets(id));
    delete DB.index[id];
    DB.projects = DB.projects.filter((x) => x.id !== id);
    if (!DESKTOP) await DB.saveProjects();
  };
  DB.assets = async function (pid) {
    if (!DB.index[pid]) {
      const p = DB.project(pid);
      DB.index[pid] = p ? await B.loadIndex(p) : [];
      DB.index[pid].forEach((m) => (DB.owner[m.id] = pid));
    }
    return DB.index[pid];
  };
  const projectOf = (id) => DB.project(DB.owner[id]);
  DB.getData = async (id) => { const p = projectOf(id); return p ? B.loadAsset(p, id) : undefined; };
  DB.saveAsset = async function (meta, data) {
    const p = DB.project(meta.projectId);
    if (!p) return meta;
    const list = await DB.assets(meta.projectId);
    meta.updated = Date.now();
    const i = list.findIndex((a) => a.id === meta.id);
    if (i < 0) list.unshift(meta); else list[i] = meta;
    DB.owner[meta.id] = p.id;
    if (data !== undefined) await B.saveAsset(p, meta.id, data);
    await B.saveIndex(p, list);
    await DB.touchProject(p.id);
    if (data !== undefined && PN.emit) PN.emit('assetSaved', meta); // the game editor refreshes that sprite
    return meta;
  };
  /** Other files inside a project folder (the game: game.json, rooms/<id>.json). */
  DB.readFile = async (pid, rel) => { const p = DB.project(pid); return p ? B.readFile(p, rel) : null; };
  DB.writeFile = async (pid, rel, data) => { const p = DB.project(pid); if (p) await B.writeFile(p, rel, data); };
  DB.removeFile = async (pid, rel) => { const p = DB.project(pid); if (p) await B.removeFile(p, rel); };
  DB.saveMetaOnly = async function (meta) {
    const p = DB.project(meta.projectId);
    if (!p) return;
    const list = await DB.assets(meta.projectId);
    const i = list.findIndex((a) => a.id === meta.id);
    if (i >= 0) list[i] = meta;
    await B.saveIndex(p, list);
  };
  DB.saveIndex = async (pid) => { const p = DB.project(pid); if (p) await B.saveIndex(p, await DB.assets(pid)); };
  DB.deleteAsset = async function (meta) {
    const p = DB.project(meta.projectId);
    if (!p) return;
    const list = await DB.assets(meta.projectId);
    const i = list.findIndex((a) => a.id === meta.id);
    if (i >= 0) list.splice(i, 1);
    delete DB.owner[meta.id];
    await B.deleteAsset(p, meta.id);
    await B.saveIndex(p, list);
  };
  DB.newAsset = async function (projectId, cat, kind, name, section, data, thumb, info) {
    const meta = { id: DB.newId('a'), projectId, cat, kind, name, section: section || null, created: Date.now(), updated: Date.now(), thumb: thumb || '', info: info || '' };
    await DB.saveAsset(meta, data);
    return meta;
  };

  // ---------------- backups (.pnproj = a whole project in one file) ----------------
  DB.exportProject = async function (pid) {
    const p = DB.project(pid), list = await DB.assets(pid), assets = [];
    for (const m of list) assets.push({ meta: m, data: await DB.getData(m.id) });
    const files = {};
    const game = await B.readFile(p, 'game.json');
    if (game) {
      files['game.json'] = game;
      for (const r of game.rooms || []) { const d = await B.readFile(p, `rooms/${r.id}.json`); if (d) files[`rooms/${r.id}.json`] = d; }
    }
    return { app: 'PixelNestProject', version: 2, project: clean(p), assets, files };
  };
  /** Copy a whole project (assets get new ids; the game points at the copies). */
  DB.duplicateProject = async function (pid) {
    if (PN.game && PN.game.pid === pid && PN.game.flush) await PN.game.flush(); // the game on screen may have unsaved edits
    const obj = await DB.exportProject(pid);
    const base = obj.project.name + ' copy';
    let name = base, i = 2;
    while (DB.projects.some((x) => x.name.toLowerCase() === name.toLowerCase())) name = `${base} ${i++}`;
    obj.project.name = name;
    obj.project.created = Date.now();
    return DB.importProject(obj);
  };
  DB.importProject = async function (obj) {
    if (!obj || obj.app !== 'PixelNestProject' || !obj.project) throw new Error('This is not a Pixel Nest project backup');
    const p = Object.assign({}, obj.project, { id: DB.newId('p'), updated: Date.now() });
    delete p.folder;
    if (p.folderId && !DB.folders.some((f) => f.id === p.folderId)) p.folderId = null; // a backup from another computer
    if (!p.icon) p.icon = null; // older backups used an emoji; the dashboard maps it
    if (DB.projects.some((x) => x.name === p.name)) p.name += ' (imported)';
    DB.projects.unshift(p);
    await saveOne(p);
    const list = (DB.index[p.id] = []);
    const remap = {};
    for (const a of obj.assets || []) {
      const meta = Object.assign({}, a.meta, { id: DB.newId('a'), projectId: p.id });
      remap[a.meta.id] = meta.id;
      list.push(meta);
      DB.owner[meta.id] = p.id;
      await B.saveAsset(p, meta.id, a.data);
    }
    await B.saveIndex(p, list);
    // the game refers to sprites by id: point it at the new copies
    for (const [rel, data] of Object.entries(obj.files || {})) {
      if (!/^(game\.json|rooms\/[\w-]+\.json)$/.test(rel)) continue;
      let text = JSON.stringify(data);
      for (const [a, b] of Object.entries(remap)) text = text.split(a).join(b);
      await B.writeFile(p, rel, JSON.parse(text));
    }
    if (!DESKTOP) await DB.saveProjects();
    return p;
  };
})();

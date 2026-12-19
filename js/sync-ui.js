'use strict';
/* Pixel Nest — GitHub sync in the app: linking a game to a repo, syncing it (by itself a little while after
   you change something, when the app starts, and with the Sync button), the status chip, and the question
   asked when the same thing was changed on two computers. The merging itself is in sync.js. */
(function () {
  const U = PN.util, el = U.el, ico = PN.icon;
  const toast = (m) => PN.ui.toast(m);
  const N = () => window.nest;
  const SY = (PN.sync = {});
  const WEB = !!(window.nest && window.nest.web);
  const WAIT = 30000; // sync this long after the last change…
  const MAX_WAIT = 4 * 60000; // …but never later than this after the first unsynced one (non-stop typing still gets saved)
  const since = {}; // pid -> time of the first change not yet synced

  SY.available = () => !!(window.nest && window.nest.listFiles && window.nest.readText && window.nest.secretGet && PN.syncCore);
  const api = () => localStorage.getItem('pixelnest.gh.api') || 'https://api.github.com'; // tests point this at a fake GitHub
  SY.token = async () => (N().secretGet ? N().secretGet('github') : null);
  const stateOf = (pid) => ({
    get: async () => { try { return JSON.parse(localStorage.getItem('pixelnest.sync.' + pid) || 'null'); } catch (e) { return null; } },
    set: async (v) => { localStorage.setItem('pixelnest.sync.' + pid, JSON.stringify(v)); },
  });
  /** File access for one sync. live: the game may be open, so the moment sync changes a file here the app stops saving it
   *  (what's in memory is now older than the disk) and reloads when the sync ends. */
  const fsxFor = (p, live) => {
    const hit = () => { if (live && PN.syncFrozen) PN.syncFrozen.add(p.id); };
    return { listFiles: (f) => N().listFiles(f), readText: (x) => N().readText(x), writeText: (x, t) => (hit(), N().writeText(x, t)), trash: (x) => (hit(), N().trash(x)) };
  };
  const fsx = fsxFor(null, false);
  const status = {}; // pid -> { state: 'synced' | 'waiting' | 'syncing' | 'error' | 'key', at, msg }
  const timers = {};
  SY.status = (pid) => status[pid] || { state: 'synced' };
  const setStatus = (pid, st) => { status[pid] = Object.assign({}, status[pid], st); paint(); };
  SY.linked = (p) => !!(p && p.github && p.github.owner && p.github.repo);
  SY.repoName = (p) => (SY.linked(p) ? `${p.github.owner}/${p.github.repo}` : '');
  /** "KingDohnkey/Crankpot", "https://github.com/KingDohnkey/Crankpot(.git)" → { owner, repo } */
  SY.parseRepo = function (s) {
    const m = String(s || '').trim().replace(/\.git$/i, '').replace(/\/+$/, '').match(/(?:github\.com[/:])?([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)$/);
    return m ? { owner: m[1], repo: m[2] } : null;
  };

  // ---------------- syncing ----------------
  const running = {};
  /** Sync one game. quiet: no pop-ups unless something needs an answer. */
  SY.syncNow = async function (p, { quiet = false, startup = false } = {}) {
    if (!SY.available() || !SY.linked(p) || !p.folder) return null;
    if (running[p.id]) { if (!quiet) toast('Already syncing…'); return running[p.id]; }
    const token = await SY.token();
    if (!token) { setStatus(p.id, { state: 'key', msg: 'Add your GitHub key to sync' }); if (!quiet) SY.keyDialog(); return null; }
    clearTimeout(timers[p.id]);
    const job = (async () => {
      setStatus(p.id, { state: 'syncing' });
      delete since[p.id];
      try {
        if (!startup) { await PN.game.flush(); if (PN.io && PN.io.idle) await PN.io.idle(); } // everything on disk first
        const res = await PN.syncCore.sync({
          api: api(), token, owner: p.github.owner, repo: p.github.repo, branch: p.github.branch, folder: p.folder, fsx: fsxFor(p, !startup), state: stateOf(p.id),
          device: WEB ? 'Pixel Nest Web' : 'Pixel Nest', name: p.name, resolve: (c) => askConflicts(p, c),
        });
        if (res.cancelled) { setStatus(p.id, { state: 'waiting', msg: 'Sync stopped: nothing was changed' }); return res; }
        setStatus(p.id, { state: 'synced', at: Date.now(), msg: '' });
        if (!quiet) toast(res.pushed || res.pulled ? `Synced: ${res.pushed} sent, ${res.pulled} received` : 'Already up to date');
        if (res.changedHere && !startup) await reloadAfterPull(p);
        return res;
      } catch (e) {
        console.warn('sync failed', e);
        setStatus(p.id, { state: 'error', msg: e.message });
        if (PN.syncFrozen && PN.syncFrozen.has(p.id)) { await reloadAfterPull(p); return null; } // some files did change: show them
        if (!quiet) PN.ui.modal({ title: 'Sync didn’t work', body: el('p', null, e.message), buttons: [{ label: 'OK', primary: true }] });
        return null;
      } finally { delete running[p.id]; }
    })();
    running[p.id] = job;
    return job;
  };
  /** Changes arrived for a game that may be open: reload so nothing on screen is out of date (or saved over them). */
  async function reloadAfterPull(p) {
    PN.ui.modal({ title: 'Updated from GitHub', closable: false, body: el('p', null, `“${p.name}” got changes from your other computer. Pixel Nest is reloading to show them…`) });
    setTimeout(() => location.reload(), 50);
  }
  // a game changed: sync it a little later (each new change pushes the time back)
  PN.on('projectWrite', (p) => {
    if (!SY.linked(p) || !SY.available()) return;
    if (SY.status(p.id).state !== 'syncing') setStatus(p.id, { state: 'waiting', msg: '' });
    if (!since[p.id]) since[p.id] = Date.now();
    clearTimeout(timers[p.id]);
    timers[p.id] = setTimeout(() => SY.syncNow(p, { quiet: true }), Math.max(0, Math.min(WAIT, since[p.id] + MAX_WAIT - Date.now())));
  });
  /** When the app starts: bring every linked game up to date before anything opens. Returns true if files changed. */
  SY.startup = async function () {
    if (!SY.available()) return false;
    const linked = PN.db.projects.filter(SY.linked);
    if (!linked.length || !(await SY.token())) { linked.forEach((p) => setStatus(p.id, { state: 'key' })); return false; }
    let changed = false;
    const all = Promise.all(linked.map(async (p) => { const r = await SY.syncNow(p, { quiet: true, startup: true }); if (r && r.changedHere) changed = true; }));
    await Promise.race([all, new Promise((ok) => setTimeout(ok, 25000))]); // a slow network never keeps you out of your games
    return changed;
  };
  // the web version can't send anything while the tab closes, so it warns while changes are waiting
  window.addEventListener('beforeunload', (e) => {
    if (!WEB) return;
    if (Object.values(status).some((s) => s.state === 'waiting' || s.state === 'syncing')) { e.preventDefault(); e.returnValue = ''; }
  });

  // ---------------- "the same thing changed on both computers" ----------------
  function describe(p, c) {
    const idx = PN.db.index[p.id] || [];
    let name = c.path;
    const am = c.path.match(/^assets\/(.+)\.json$/), rm = c.path.match(/^rooms\/(.+)\.json$/);
    if (am) { const a = idx.find((x) => x.id === am[1]); name = a ? `${a.kind === 'sprite' ? 'Sprite' : a.kind === 'sfx' ? 'Sound' : a.kind === 'music' ? 'Song' : 'Asset'} “${a.name}”` : 'An asset'; }
    else if (rm) { const r = PN.game && PN.game.data && PN.game.pid === p.id && (PN.game.data.rooms || []).find((x) => x.id === rm[1]); name = r ? `Room “${r.name}”` : 'A room'; }
    else if (c.path === 'game.json') name = 'Game (objects, scripts, tables, settings)';
    else if (c.path === 'project.json') name = 'Project info';
    else if (c.path === 'index.json') name = 'Asset list';
    let detail = '';
    if (c.path === 'game.json' && c.local) {
      try {
        const g = JSON.parse(c.local), names = [];
        for (const w of c.where) { const m = w.match(/\.(objects|rooms|tables|effects)\[([^\]]+)\](?:\.(\w+))?/); if (!m) continue; const it = (g[m[1]] || []).find((x) => String(x.id) === m[2]); if (it) names.push(`${it.name}${m[3] === 'script' ? '’s script' : ''}`); }
        if (names.length) detail = [...new Set(names)].join(', ');
      } catch (e) { /* plain name is enough */ }
    }
    if (c.local == null) detail = 'deleted on this computer, changed on the other';
    else if (c.remote == null) detail = 'changed on this computer, deleted on the other';
    return { name, detail };
  }
  function askConflicts(p, list) {
    return new Promise((done) => {
      const pick = {};
      const rows = list.map((c) => {
        const d = describe(p, c);
        const mine = el('button', { class: 'btn tiny' }, 'Keep this computer’s'), theirs = el('button', { class: 'btn tiny' }, 'Use the other computer’s');
        const set = (v) => { pick[c.path] = v; mine.classList.toggle('on', v === 'local'); theirs.classList.toggle('on', v === 'remote'); go.disabled = list.some((x) => !pick[x.path]); };
        mine.onclick = () => set('local'); theirs.onclick = () => set('remote');
        return el('div', { class: 'sync-conflict' }, el('div', null, el('b', null, d.name), d.detail ? el('div', { class: 'small muted' }, d.detail) : null), el('div', { class: 'row' }, mine, theirs));
      });
      const go = el('button', { class: 'btn primary', disabled: true, onclick: () => { done(pick); close(); } }, 'Sync with these'); // answer first: closing on its own means “not now”
      const close = PN.ui.modal({
        title: 'Changed on both computers', wide: true, onClose: () => done(null),
        body: el('div', { class: 'sync-conflicts' },
          el('p', null, `These were changed on this computer and on your other computer since the last sync, so Pixel Nest can’t combine them. Pick which version to keep for each. Everything else in “${p.name}” merged by itself.`),
          ...rows,
          el('div', { class: 'modal-foot' }, el('button', { class: 'btn', onclick: () => close() }, 'Not now'), go)),
      });
    });
  }

  // ---------------- dialogs ----------------
  const enterClicks = (input) => input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const b = input.closest('.modal').querySelector('.modal-foot .primary'); if (b) b.click(); } });
  const field = (label, input, help) => el('label', { class: 'sync-field' }, el('span', null, label), input, help ? el('small', { class: 'muted' }, help) : null);
  /** Paste (or change) the GitHub key. Resolves true when a key was saved. */
  SY.keyDialog = function () {
    return new Promise(async (done) => {
      const have = !!(await SY.token());
      const inp = el('input', { class: 'field', type: 'password', placeholder: 'github_pat_…', spellcheck: 'false', autocomplete: 'off' });
      PN.ui.modal({
        title: 'Your GitHub key', onClose: (v) => done(v === true),
        body: el('div', { class: 'sync-dialog' },
          el('p', null, 'Pixel Nest uses a GitHub “fine-grained token” to save your games to their repos. Make one on GitHub (Settings → Developer settings → Personal access tokens → Fine-grained tokens), give it only your game repos, with “Contents: Read and write”.'),
          field('Key', inp, have ? 'A key is already saved. Paste a new one to replace it.' : (WEB ? 'It’s kept in this browser only.' : 'It’s kept on this computer only, encrypted by Windows.')),
          WEB ? el('p', { class: 'small muted' }, 'On a shared or school computer, use “Sign out of GitHub” when you’re done.') : null),
        buttons: [
          ...(have ? [{ label: 'Sign out of GitHub', action: () => { N().secretSet('github', ''); toast('GitHub key removed'); paint(); } }] : []),
          { label: 'Cancel' },
          { label: 'Save key', primary: true, value: true, action: () => { const v = inp.value.trim(); if (!v) { toast('Paste the key first'); return false; } N().secretSet('github', v).then(() => paint()); } },
        ],
      });
      enterClicks(inp);
    setTimeout(() => inp.focus(), 40);
    });
  };
  /** Link a game to a repo (the repo should be new and empty, or already hold this game). */
  SY.linkDialog = async function (p) {
    if (!(await SY.token()) && !(await SY.keyDialog())) return;
    const inp = el('input', { class: 'field', placeholder: 'YourName/your-game', spellcheck: 'false' });
    const msg = el('p', { class: 'small muted' }, 'Make an empty repo for this game on GitHub first (no README), then type its name here, or paste its link.');
    PN.ui.modal({
      title: `Link “${p.name}” to GitHub`,
      body: el('div', { class: 'sync-dialog' }, field('Repo', inp), msg),
      buttons: [{ label: 'Cancel' }, { label: 'Link', primary: true, action: () => { link(p, inp.value, msg); return false; } }],
    });
    enterClicks(inp);
    setTimeout(() => inp.focus(), 40);
  };
  async function link(p, text, msg) {
    const r = SY.parseRepo(text);
    if (!r) { msg.textContent = 'That doesn’t look like a repo name. It looks like YourName/your-game.'; return; }
    msg.textContent = 'Checking the repo…';
    let peek;
    try { peek = await PN.syncCore.peek({ api: api(), token: await SY.token(), owner: r.owner, repo: r.repo }); } catch (e) { msg.textContent = e.message; return; }
    if (!peek.canWrite) { msg.textContent = 'Your key can read this repo but not change it. Give it “Contents: Read and write”.'; return; }
    if (!peek.empty && peek.pid && peek.pid !== p.id) { msg.textContent = `That repo already holds a different game (“${peek.name || 'unnamed'}”). Use a new, empty repo for this one.`; return; }
    if (!peek.empty && !peek.pid && peek.files > 1) { msg.textContent = 'That repo already has other files in it. Use a new, empty repo for this game.'; return; }
    document.querySelectorAll('.modal-back').forEach((m) => m.remove());
    if (!WEB && N().backup) { try { await N().backup(p.folder); } catch (e) { return PN.ui.modal({ title: 'Couldn’t make a backup', body: el('p', null, 'Pixel Nest copies a game before linking it, just in case, and that copy failed: ' + e.message), buttons: [{ label: 'OK', primary: true }] }); } }
    p.github = { owner: r.owner, repo: r.repo, branch: peek.branch };
    await PN.db.touchProject(p.id);
    const res = await SY.syncNow(p);
    if (res && !res.cancelled) {
      PN.ui.modal({ title: 'Linked!', body: el('div', null,
        el('p', null, `“${p.name}” now saves to github.com/${r.owner}/${r.repo}. It syncs by itself about half a minute after you change something, and when Pixel Nest starts.`),
        el('p', { class: 'small muted' }, 'Your code also appears in the repo’s scripts folder as plain text, so anyone looking at the repo can read it.')), buttons: [{ label: 'Done', primary: true }] });
    }
    PN.dash.render();
  }
  SY.unlink = async function (p) {
    if (!(await PN.ui.confirm(`Stop syncing “${p.name}” with ${SY.repoName(p)}? Nothing is deleted, here or on GitHub.`, 'Unlink'))) return;
    delete p.github;
    localStorage.removeItem('pixelnest.sync.' + p.id);
    delete status[p.id];
    await PN.db.touchProject(p.id);
    PN.dash.render();
  };
  /** Web: bring a game from its repo into this browser. */
  SY.openDialog = async function () {
    if (!(await SY.token()) && !(await SY.keyDialog())) return;
    const inp = el('input', { class: 'field', placeholder: 'YourName/your-game', spellcheck: 'false' });
    const msg = el('p', { class: 'small muted' }, 'The repo your game syncs to (link it from the desktop app first).');
    PN.ui.modal({
      title: 'Open a game from GitHub',
      body: el('div', { class: 'sync-dialog' }, field('Repo', inp), msg),
      buttons: [{ label: 'Cancel' }, { label: 'Open', primary: true, action: () => { openRepo(inp.value, msg); return false; } }],
    });
    enterClicks(inp);
    setTimeout(() => inp.focus(), 40);
  };
  async function openRepo(text, msg) {
    const r = SY.parseRepo(text);
    if (!r) { msg.textContent = 'That doesn’t look like a repo name. It looks like YourName/your-game.'; return; }
    msg.textContent = 'Checking the repo…';
    const token = await SY.token();
    let peek;
    try { peek = await PN.syncCore.peek({ api: api(), token, owner: r.owner, repo: r.repo }); } catch (e) { msg.textContent = e.message; return; }
    if (peek.empty || !peek.pid) { msg.textContent = 'There’s no Pixel Nest game in that repo yet. Link the game to it from the desktop app first.'; return; }
    const have = PN.db.projects.find((x) => x.id === peek.pid);
    document.querySelectorAll('.modal-back').forEach((m) => m.remove());
    if (have) { if (!SY.linked(have)) { have.github = { owner: r.owner, repo: r.repo, branch: peek.branch }; await PN.db.touchProject(have.id); } PN.dash.pid = have.id; await SY.syncNow(have); PN.dash.render(); return; }
    // a new folder for it in this browser, then download everything
    const base = (peek.name || r.repo).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/[. ]+$/, '').trim().slice(0, 60) || 'My Game';
    let folder = base, i = 2;
    while (await N().exists(folder)) folder = `${base} (${i++})`;
    const busy = PN.ui.modal({ title: 'Downloading your game…', closable: false, body: el('p', { class: 'phelp' }, `Getting “${peek.name}” from ${r.owner}/${r.repo}.`) });
    try {
      localStorage.removeItem('pixelnest.sync.' + peek.pid);
      await PN.syncCore.sync({ api: api(), token, owner: r.owner, repo: r.repo, branch: peek.branch, folder, fsx, state: stateOf(peek.pid), device: 'Pixel Nest Web', name: peek.name, resolve: async () => null });
      busy();
      await PN.db.load();
      const p = PN.db.project(peek.pid);
      if (p && !SY.linked(p)) { p.github = { owner: r.owner, repo: r.repo, branch: peek.branch }; await PN.db.touchProject(p.id); }
      setStatus(peek.pid, { state: 'synced', at: Date.now() });
      PN.dash.pid = peek.pid;
      PN.dash.render();
      toast(`Opened “${peek.name}”`);
    } catch (e) { busy(); PN.ui.modal({ title: 'Couldn’t open it', body: el('p', null, e.message), buttons: [{ label: 'OK', primary: true }] }); }
  }
  /** Web: the Hackatime key (the desktop app reads it from the WakaTime settings file instead). */
  SY.hackatimeDialog = function () {
    const inp = el('input', { class: 'field', type: 'password', placeholder: 'xxxxxxxx-xxxx-…', spellcheck: 'false', autocomplete: 'off', value: localStorage.getItem('pixelnest.hackatime.key') || '' });
    PN.ui.modal({
      title: 'Hackatime',
      body: el('div', { class: 'sync-dialog' },
        el('p', null, 'Typing in scripts here counts as coding time on Hackatime, like the desktop app. Paste your Hackatime API key (on hackatime.hackclub.com: Settings → API key; it’s the same key the setup script used).'),
        field('API key', inp, 'Kept in this browser only. Leave empty to turn tracking off.')),
      buttons: [{ label: 'Cancel' }, { label: 'Save', primary: true, action: () => { const v = inp.value.trim(); if (v !== (localStorage.getItem('pixelnest.hackatime.key') || '')) localStorage.removeItem('pixelnest.hackatime.waiting'); if (v) localStorage.setItem('pixelnest.hackatime.key', v); else localStorage.removeItem('pixelnest.hackatime.key'); toast(v ? 'Hackatime is on' : 'Hackatime is off'); } }],
    });
  };

  // ---------------- the status chip (dashboard banner and the corner of the screen) ----------------
  SY.chipText = function (p) {
    if (!SY.linked(p)) return { cls: 'off', text: 'Not on GitHub', tip: 'Link this game to a GitHub repo to work on it from another computer (and the web version)' };
    const s = SY.status(p.id);
    if (s.state === 'syncing') return { cls: 'busy', text: 'Syncing…', tip: 'Sending and getting changes' };
    if (s.state === 'waiting') return { cls: 'wait', text: 'Changes not synced yet', tip: s.msg || 'It syncs by itself half a minute after your last change. Click to sync now.' };
    if (s.state === 'error') return { cls: 'err', text: 'Sync problem', tip: s.msg };
    if (s.state === 'key') return { cls: 'err', text: 'Add your GitHub key', tip: 'Click to paste your GitHub key' };
    return { cls: 'ok', text: s.at ? 'Synced ' + U.timeAgo(s.at) : 'Synced', tip: `Up to date with ${SY.repoName(p)}` };
  };
  SY.chip = function (p) {
    const t = SY.chipText(p);
    const b = el('button', { class: 'btn sync-chip ' + t.cls, 'data-sync-pid': p.id, 'data-tip': t.tip, html: ico('cloud', 12), onclick: (e) => SY.menu(e.currentTarget, p) });
    b.append(el('span', null, t.text));
    return b;
  };
  SY.menu = function (btn, p) {
    if (!SY.linked(p)) return SY.linkDialog(p);
    const s = SY.status(p.id);
    if (s.state === 'key') return SY.keyDialog();
    PN.ui.popMenu(btn, [
      ['Sync now', () => SY.syncNow(p), 'cloud'],
      ['Open the repo on GitHub', () => window.open(`https://github.com/${SY.repoName(p)}`, '_blank'), 'export'],
      ['GitHub key…', () => SY.keyDialog(), 'save'],
      ['Unlink from GitHub', () => SY.unlink(p), 'x'],
    ]);
  };
  function paint() {
    for (const b of document.querySelectorAll('[data-sync-pid]')) {
      const p = PN.db.project(b.dataset.syncPid);
      if (!p) continue;
      const t = SY.chipText(p);
      b.className = 'btn sync-chip ' + t.cls + (b.classList.contains('corner') ? ' corner' : '');
      b.dataset.tip = t.tip;
      b.querySelector('span').textContent = t.text;
    }
    // the tab-bar chip shows the game you're working on, wherever you are in the app
    let c = document.getElementById('syncCorner');
    const p = PN.dash && PN.db.project(PN.dash.pid);
    if (!p || !SY.linked(p) || document.body.classList.contains('player-mode')) { if (c) c.remove(); return; }
    if (!c || c.dataset.syncPid !== p.id) { if (c) c.remove(); c = SY.chip(p); c.id = 'syncCorner'; c.classList.add('corner'); }
    const bar = document.getElementById('tabbar');
    if (bar && c.parentNode !== bar) bar.append(c); // in the empty end of the tab bar, so it's always in view
  }
  SY.paint = paint;
  setInterval(paint, 30000); // keeps "synced 2 min ago" fresh
})();

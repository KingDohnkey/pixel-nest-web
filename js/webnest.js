'use strict';
/* Pixel Nest — web version: the desktop app's file bridge, inside the browser.
   The desktop app keeps each game as a folder of JSON files. Here the same folders and files live in the
   browser's storage (IndexedDB), written byte for byte the way the desktop writes them, so a game can move
   between the two through GitHub (see sync.js) with nothing translated. Only loaded by the web build
   (window.PN_WEB_EDITOR); the desktop app and exported games never run this. */
(function () {
  if (!window.PN_WEB_EDITOR || window.nest) return;
  const DBN = 'pixelnest-web', ST = 'files';
  let dbp = null;
  const open = () => (dbp = dbp || new Promise((ok, no) => {
    const r = indexedDB.open(DBN, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error || new Error('This browser won’t let Pixel Nest store files'));
    r.onblocked = () => no(new Error('Close Pixel Nest in your other tabs, then reload'));
  }));
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((ok, no) => {
      const t = db.transaction(ST, mode), s = t.objectStore(ST);
      let out;
      Promise.resolve(fn(s, (v) => { out = v; })).catch(no);
      t.oncomplete = () => ok(out);
      t.onerror = () => no(t.error);
      t.onabort = () => no(t.error || new Error('Storage is full'));
    });
  };
  const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const clean = (rel) => {
    const parts = String(rel || '').replace(/\\/g, '/').split('/').filter((x) => x && x !== '.');
    if (parts.includes('..')) throw new Error('Path outside the game folder: ' + rel);
    return parts.join('/');
  };
  const range = (dir) => (dir ? IDBKeyRange.bound(dir + '/', dir + '/￿') : null);
  const allKeys = (dir) => tx('readonly', async (s, set) => set(await req(s.getAllKeys(range(dir)))));
  const getText = (p) => tx('readonly', async (s, set) => set(await req(s.get(p))));
  const putText = (p, text) => tx('readwrite', (s) => { s.put(String(text), p); });
  const touch = (p) => { for (const f of N.onWrite) try { f(p); } catch (e) { /* ignore */ } };

  // Hackatime / WakaTime: the browser can't read the settings file, so the key is pasted in once (stored here only)
  const WAITING = 'pixelnest.hackatime.waiting';
  const beatOS = () => { const u = navigator.userAgent; return /CrOS/.test(u) ? 'Chrome OS' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'Windows' : /Mac OS/.test(u) ? 'macOS' : /Linux/.test(u) ? 'Linux' : 'web'; };
  // a browser isn't told the computer's name, so each browser gets its own made-up one that stays the same
  const beatMachine = () => { let m = localStorage.getItem('pixelnest.hackatime.machine'); if (!m) { m = 'pixelnest-web-' + Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('pixelnest.hackatime.machine', m); } return m; };
  let beats = null;
  const heartbeats = () => (beats = beats || window.PN_createHeartbeats({
    config: () => { const key = localStorage.getItem('pixelnest.hackatime.key'); return key ? { key, url: (localStorage.getItem('pixelnest.hackatime.url') || 'https://hackatime.hackclub.com/api/hackatime/v1').replace(/\/+$/, ''), gap: 30000 } : null; },
    load: () => JSON.parse(localStorage.getItem(WAITING) || '[]'),
    store: (l) => { if (l.length) localStorage.setItem(WAITING, JSON.stringify(l)); else localStorage.removeItem(WAITING); },
    agent: `wakatime/v1.0.0 (${beatOS()}) pixelnest/${window.PN_WEB_VERSION || '0'} pixelnest-wakatime/1.1.0`, machine: beatMachine(),
    headers: (key) => ({ 'Content-Type': 'application/json', Authorization: 'Basic ' + btoa(key) }),
  }));
  async function heartbeat(info) {
    if (!info || !info.folder) return 'off';
    return heartbeats().beat({ ...info, project: String(info.project || info.folder), entity: `${info.folder}/scripts/${String(info.file || 'script').replace(/[<>:"/\\|?*]/g, '')}.nest` });
  }
  setTimeout(() => { if (localStorage.getItem(WAITING)) heartbeats().flush(); }, 4000); // left over from last time

  const N = (window.nest = {
    desktop: true, // same folder layout as the desktop app
    web: true,
    onWrite: [], // sync.js listens here to know a game has unsynced changes
    root: async () => '',
    async readJSON(rel) {
      const t = await getText(clean(rel));
      if (t == null) return null;
      try { return JSON.parse(t); } catch (e) { return null; }
    },
    async writeJSON(rel, data, pretty) {
      const p = clean(rel);
      await putText(p, JSON.stringify(data, null, pretty ? 2 : 0));
      touch(p);
      return true;
    },
    async list(rel) {
      const dir = clean(rel), pre = dir ? dir + '/' : '', seen = new Map();
      for (const k of await allKeys(dir)) {
        const rest = k.slice(pre.length), i = rest.indexOf('/'), n = i < 0 ? rest : rest.slice(0, i);
        if (n && !seen.has(n)) seen.set(n, i >= 0);
      }
      return [...seen].map(([name, dir2]) => ({ name, dir: dir2 }));
    },
    async exists(rel) { const p = clean(rel); return (await getText(p)) != null || (await allKeys(p)).length > 0; },
    // deleting moves things to .trash/, like the desktop app's trash folder
    async trash(rel) {
      const p = clean(rel);
      if (!p) throw new Error('Refusing to trash everything');
      const d = new Date(), z = (n) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}.${z(d.getMinutes())}.${z(d.getSeconds())}`;
      await N.moveAll(p, `.trash/${stamp}/${p}`);
      touch(p);
      return true;
    },
    async remove(rel) {
      const p = clean(rel);
      await tx('readwrite', async (s) => { s.delete(p); for (const k of await req(s.getAllKeys(range(p)))) s.delete(k); });
      touch(p);
      return true;
    },
    async rename(from, to) { await N.moveAll(clean(from), clean(to)); touch(clean(to)); return true; },
    async moveAll(from, to) {
      await tx('readwrite', async (s) => {
        const keys = [from, ...(await req(s.getAllKeys(range(from))))];
        for (const k of keys) {
          const v = await req(s.get(k));
          if (v == null) continue;
          s.put(v, to + k.slice(from.length));
          s.delete(k);
        }
      });
    },
    // for sync.js: exact file text, and every file of a folder
    async readText(rel) { const t = await getText(clean(rel)); return t == null ? null : t; },
    async writeText(rel, text) { const p = clean(rel); await putText(p, text); return true; },
    async listFiles(rel) { const dir = clean(rel); return (await allKeys(dir)).map((k) => k.slice(dir.length + 1)); },
    openFolder: async () => null, chooseRoot: async () => null, closeNow: async () => null, setTheme: async () => null, devtools: async () => null,
    onClosing() { /* a tab can't wait while it closes: the page warns instead when changes aren't synced (sync.js) */ },
    player: null,
    heartbeat,
    // the GitHub key: a browser can only keep it in its own storage (cleared if you use “Sign out of GitHub” in Pixel Nest)
    secretGet: async (name) => localStorage.getItem('pixelnest.secret.' + name),
    secretSet: async (name, v) => { if (v == null || v === '') localStorage.removeItem('pixelnest.secret.' + name); else localStorage.setItem('pixelnest.secret.' + name, String(v)); return true; },
  });
})();

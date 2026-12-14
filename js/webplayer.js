'use strict';
/* Pixel Nest — web player.
   Only used by a game exported for the web browser (itch.io and similar). The export puts the game's files
   in game-data.js (window.PN_WEB) and loads this file first. It stands in for the desktop app's file bridge:
   the game's files are read from PN_WEB, and anything the game saves goes into this browser's storage.
   In the desktop app PN_WEB doesn't exist, so this file does nothing. */
(function () {
  const W = window.PN_WEB;
  if (!W || window.nest) return;
  const files = W.files || {};
  const KEY = 'pixelnest.web.' + (W.pid || W.name) + ':';
  const clean = (rel) => String(rel || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const copy = (v) => (v == null ? null : JSON.parse(JSON.stringify(v)));
  const saved = (rel) => { try { const s = localStorage.getItem(KEY + rel); return s == null ? undefined : JSON.parse(s); } catch (e) { return undefined; } };
  const has = (rel) => Object.prototype.hasOwnProperty.call(files, rel) || saved(rel) !== undefined;
  const noop = async () => null;

  // Players click once to start: browsers only allow sound after a click, and the click puts the keyboard on the game.
  let go;
  const started = new Promise((ok) => { go = ok; });
  function cover() {
    const box = document.createElement('div');
    box.className = 'web-start';
    const name = document.createElement('div');
    name.className = 'web-start-name';
    name.textContent = W.name || 'Game';
    const hint = document.createElement('div');
    hint.className = 'web-start-hint';
    hint.textContent = 'Click to play';
    box.append(name, hint);
    const begin = () => { box.remove(); window.focus(); go(); };
    box.addEventListener('pointerdown', begin, { once: true });
    window.addEventListener('keydown', function k() { window.removeEventListener('keydown', k); if (box.isConnected) begin(); });
    document.body.append(box);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', cover); else cover();

  // Alt+Enter: full screen (F11 already works in every browser)
  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.key === 'Enter') {
      e.preventDefault();
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else document.documentElement.requestFullscreen().catch(() => {});
    }
  }, true);

  window.nest = {
    desktop: true, // use the same folder layout as the desktop app
    web: true,
    root: async () => '',
    async readJSON(rel) {
      rel = clean(rel);
      const s = saved(rel);
      if (s !== undefined) return s;
      return Object.prototype.hasOwnProperty.call(files, rel) ? copy(files[rel]) : null;
    },
    async writeJSON(rel, data) {
      try { localStorage.setItem(KEY + clean(rel), JSON.stringify(data)); } catch (e) { console.warn('Could not save in this browser', e); }
      return true;
    },
    async list(rel) {
      rel = clean(rel);
      const pre = rel ? rel + '/' : '', seen = new Map();
      for (const f of Object.keys(files)) {
        if (!f.startsWith(pre)) continue;
        const rest = f.slice(pre.length), i = rest.indexOf('/');
        const n = i < 0 ? rest : rest.slice(0, i);
        if (n && !seen.has(n)) seen.set(n, i >= 0);
      }
      return [...seen].map(([name, dir]) => ({ name, dir }));
    },
    async exists(rel) { rel = clean(rel); return has(rel) || Object.keys(files).some((f) => f.startsWith(rel + '/')); },
    async trash(rel) { try { localStorage.removeItem(KEY + clean(rel)); } catch (e) { /* ignore */ } return true; },
    async remove(rel) { try { localStorage.removeItem(KEY + clean(rel)); } catch (e) { /* ignore */ } return true; },
    rename: noop, openFolder: noop, chooseRoot: noop, closeNow: noop, setTheme: noop, devtools: noop,
    onClosing() { /* the game saves as it goes; a browser tab can't wait for it */ },
    player: { name: W.name, folder: W.folder, pid: W.pid },
    playerFit: noop, // the page fills the browser window (or itch's game frame)
    waitStart: () => started,
  };
})();

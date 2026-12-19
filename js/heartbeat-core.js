'use strict';
/* Pixel Nest — coding time for Hackatime / WakaTime, shared by the desktop app (main.cjs) and the web version (webnest.js).
   It reports what an editor plugin reports: which script, the line and column the cursor is really on, whether the
   script was saved, and when. Everything sent is something that happened; nothing is estimated or filled in.
   A heartbeat that can't be sent (no internet) waits in a saved list, with its real time, and goes out later.

   createHeartbeats({
     config(): { key, url, gap } or null when tracking is off,
     load(): the saved list, store(list): save it,
     agent, machine: who is sending,
     headers(key): request headers, fetch, now, wait(fn, ms): for tests })
   → { beat(info), flush(), status() } */
(function (root) {
  const MAX_WAITING = 2000, MAX_AGE = 7 * 86400, BATCH = 25;
  function createHeartbeats(o) {
    const now = o.now || Date.now, send = o.fetch || ((...a) => fetch(...a)), wait = o.wait || ((fn, ms) => setTimeout(fn, ms));
    let last = { entity: '', at: 0 }, savedSince = new Set(), sending = null, retry = false, state = 'ok';
    const list = () => { try { const l = o.load(); return Array.isArray(l) ? l : []; } catch (e) { return []; } };
    const store = (l) => { try { o.store(l.slice(-MAX_WAITING)); } catch (e) { /* storage full: what is already sent stays sent */ } };
    const idOf = (h) => h.time + '|' + h.entity;

    async function push() {
      for (;;) {
        const cfg = o.config();
        if (!cfg) { state = 'off'; return; }
        const oldest = now() / 1000 - MAX_AGE, batch = list().filter((h) => h && h.time > oldest).slice(0, BATCH);
        if (!batch.length) { if (list().length) store([]); state = 'ok'; return; }
        let r;
        try {
          r = await send(cfg.url + '/users/current/heartbeats.bulk', { method: 'POST', headers: o.headers(cfg.key), body: JSON.stringify(batch), signal: AbortSignal.timeout(15000) });
        } catch (e) { state = 'waiting'; return; }
        if (r.status === 401 || r.status === 403) { state = 'key'; return; }
        if (!r.ok && (r.status >= 500 || r.status === 408 || r.status === 429 || r.status === 404)) { state = 'waiting'; return; }
        // delivered (or refused for good): take exactly these off the list; new ones may have been added meanwhile
        const done = new Set(batch.map(idOf));
        store(list().filter((h) => h && !done.has(idOf(h))));
      }
    }
    function flush() {
      if (!sending) {
        sending = push().finally(() => {
          sending = null;
          if (state === 'waiting' && !retry) { retry = true; wait(() => { retry = false; flush(); }, 60000); }
        });
      }
      return sending;
    }
    /* info: { entity, project, line, col, lines, branch, saved, savedNow }
       saved: the script was saved since the last call; savedNow: Ctrl+S, which counts right away like in other editors */
    async function beat(info) {
      const cfg = o.config();
      if (!cfg) { state = 'off'; return state; }
      const at = now();
      if (info.saved || info.savedNow) savedSince.add(info.entity);
      const gap = info.savedNow ? 2000 : cfg.gap;
      if (info.entity === last.entity && at - last.at < gap) return state;
      last = { entity: info.entity, at };
      const h = { entity: info.entity, type: 'file', category: 'coding', time: at / 1000, project: info.project, language: 'NestScript', is_write: savedSince.delete(info.entity), user_agent: o.agent, machine: o.machine };
      if (info.line > 0) h.lineno = info.line;
      if (info.col > 0) h.cursorpos = info.col;
      if (info.lines > 0) h.lines = info.lines;
      if (info.branch) h.branch = info.branch;
      store([...list(), h]);
      await flush();
      return state;
    }
    return { beat, flush, status: () => ({ state, waiting: list().length }) };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { createHeartbeats };
  else root.PN_createHeartbeats = createHeartbeats;
})(typeof window !== 'undefined' ? window : globalThis);

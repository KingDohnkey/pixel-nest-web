'use strict';
/* Pixel Nest — GitHub sync engine (no page code here, so it can be tested on its own).
   One game = one GitHub repo, holding the game's folder exactly as the desktop app writes it.
   A sync is: get GitHub's latest version, merge it with this computer's version, and send the result back
   as one save point (commit). To merge, it remembers what every file looked like at the last sync (the
   "base"): a file only this side changed is sent, a file only GitHub changed is downloaded, and a file both
   sides changed is merged item by item (sprites, objects, rooms… by their id). Only when the very same
   thing was changed on both sides does it ask which to keep.
   Uses GitHub's Git Data API: each sync is one commit, however many files changed. */
(function (root) {
  const S = {};

  // ---------------- small helpers ----------------
  const enc = new TextEncoder(), dec = new TextDecoder();
  const subtle = (root.crypto && root.crypto.subtle) || (typeof require === 'function' ? require('crypto').webcrypto.subtle : null);
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  /** Git's own id for a file: sha1("blob <bytes>\0<content>"), so files can be compared without downloading them. */
  S.gitSha = async function (text) {
    const body = enc.encode(text), head = enc.encode(`blob ${body.length}\0`);
    const all = new Uint8Array(head.length + body.length);
    all.set(head); all.set(body, head.length);
    return hex(await subtle.digest('SHA-1', all));
  };
  const b64ToText = (b64) => {
    const bin = atob(String(b64).replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return dec.decode(bytes);
  };
  const textToB64 = (text) => {
    const bytes = enc.encode(text);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };
  /** Which files belong to the game: its JSON data. Not test saves, not the generated scripts/ copies, not trash. */
  S.synced = (p) => /\.json$/i.test(p) && !/^(saves|scripts|\.trash|\.git|\.github)\//i.test(p) && !/\.tmp$/i.test(p) && !p.split('/').some((x) => x.startsWith('.'));
  const pretty = (text) => /^\{\n /.test(text); // project.json is written with indents, the rest in one line
  const write = (value, like) => JSON.stringify(value, null, like && pretty(like) ? 2 : 0);

  // ---------------- merging two versions of one JSON file against their common base ----------------
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const byId = (arr) => Array.isArray(arr) && arr.length > 0 && arr.every((x) => isObj(x) && (typeof x.id === 'string' || typeof x.id === 'number'));
  const STAMPS = new Set(['updated', 'saved', 'modified', 'edited']);
  /** Merge local and remote changes, both made from base. Returns { value, conflicts: [where…] }. */
  /** prefer: which side wins where both changed the same thing ('local' | 'remote'; default local). Everything else still merges. */
  S.merge3 = function (base, local, remote, where = '', prefer = 'local') {
    const keepL = prefer !== 'remote';
    const conflicts = [];
    const m = (b, l, r, at) => {
      if (same(l, r)) return l;
      if (same(b, l)) return r; // only remote changed it
      if (same(b, r)) return l; // only local changed it
      const key = at.split('.').pop();
      if (STAMPS.has(key) && typeof l === 'number' && typeof r === 'number') return Math.max(l, r);
      if (isObj(l) && isObj(r)) {
        const bo = isObj(b) ? b : {}, out = {};
        const keys = [...new Set([...Object.keys(l), ...Object.keys(r)])];
        for (const k of keys) {
          const inL = k in l, inR = k in r, inB = k in bo;
          if (inL && inR) out[k] = m(bo[k], l[k], r[k], at + '.' + k);
          else if (inL) { if (!inB || same(bo[k], l[k])) { if (!inB) out[k] = l[k]; } else { conflicts.push(at + '.' + k); if (keepL) out[k] = l[k]; } } // remote deleted it: keep the delete unless local changed it
          else if (inR) { if (!inB || same(bo[k], r[k])) { if (!inB) out[k] = r[k]; } else { conflicts.push(at + '.' + k); if (!keepL) out[k] = r[k]; } }
        }
        return out;
      }
      if (Array.isArray(l) && Array.isArray(r) && (byId(l) || !l.length) && (byId(r) || !r.length) && (byId(l) || byId(r))) {
        const bl = byId(b) ? b : [], bm = new Map(bl.map((x) => [x.id, x])), lm = new Map(l.map((x) => [x.id, x])), rm = new Map(r.map((x) => [x.id, x]));
        const out = [];
        const take = (id) => {
          const inL = lm.has(id), inR = rm.has(id), inB = bm.has(id);
          if (inL && inR) return m(bm.get(id), lm.get(id), rm.get(id), `${at}[${id}]`);
          const only = inL ? lm.get(id) : rm.get(id);
          if (!inB) return only; // added on one side
          if (same(bm.get(id), only)) return undefined; // deleted on the other side, unchanged here: gone
          conflicts.push(`${at}[${id}]`); return inL === keepL ? only : undefined; // deleted on one side, changed on the other: the chosen side wins
        };
        const order = l.map((x) => x.id);
        r.forEach((x, i) => { if (!lm.has(x.id)) { const prev = i ? r[i - 1].id : null; const at2 = prev == null ? 0 : order.indexOf(prev) + 1; order.splice(at2 > 0 ? at2 : (prev == null ? 0 : order.length), 0, x.id); } });
        for (const id of [...new Set(order)]) { const v = take(id); if (v !== undefined) out.push(v); }
        return out;
      }
      conflicts.push(at || '(whole file)');
      return keepL ? l : r;
    };
    const value = m(base, local, remote, where);
    return { value, conflicts };
  };

  // ---------------- talking to GitHub ----------------
  function client({ api, token, owner, repo, fetch: f }) {
    const F = f || root.fetch.bind(root);
    const base = (api || 'https://api.github.com').replace(/\/+$/, '');
    const where = `${owner}/${repo}`;
    async function gh(method, path, body) {
      let r;
      try {
        r = await F(base + path, { method, headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
      } catch (e) { throw friendly(0, 'Can’t reach GitHub. Check your internet (or whether this network blocks api.github.com).'); }
      if (r.status === 204) return null;
      const data = await r.json().catch(() => null);
      if (r.ok) return data;
      const msg = data && data.message ? data.message : 'HTTP ' + r.status;
      if (r.status === 401) throw friendly(401, 'GitHub didn’t accept your key. It may have expired or been pasted wrong: make a new one and paste it again.');
      if (r.status === 404 && /^\/repos\/[^/]+\/[^/]+$/.test(path)) throw friendly(404, `Can’t find the repo ${where}. Check the name. If it’s right, your key doesn’t include this repo yet: on GitHub, edit the key and add the repo under “Only select repositories”.`);
      if (r.status === 403 && /rate limit/i.test(msg)) throw friendly(403, 'GitHub says too many requests for now. Try again in a few minutes.');
      if (r.status === 403) throw friendly(403, `Your key isn’t allowed to change ${where}. Give it “Contents: Read and write” for this repo.`);
      const e = friendly(r.status, `GitHub: ${msg}`);
      e.raw = msg;
      throw e;
    }
    const friendly = (status, message) => Object.assign(new Error(message), { status });
    const R = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    return {
      where,
      info: () => gh('GET', R),
      async head(branch) {
        try { const ref = await gh('GET', `${R}/git/ref/heads/${encodeURIComponent(branch)}`); return ref && ref.object ? ref.object.sha : null; }
        catch (e) { if (e.status === 409 || e.status === 404) return null; throw e; } // empty repo
      },
      async tree(commit) {
        const c = await gh('GET', `${R}/git/commits/${commit}`);
        const t = await gh('GET', `${R}/git/trees/${c.tree.sha}?recursive=1`);
        if (t.truncated) throw new Error('This repo has too many files for Pixel Nest to sync.');
        const files = {};
        for (const it of t.tree) if (it.type === 'blob') files[it.path] = it.sha;
        return { tree: c.tree.sha, files };
      },
      async blob(sha) { const b = await gh('GET', `${R}/git/blobs/${sha}`); return b.encoding === 'base64' ? b64ToText(b.content) : String(b.content); },
      async seed(branch, path, text, message) { // the first file of an empty repo (the Git Data API needs one commit to exist)
        const r = await gh('PUT', `${R}/contents/${path.split('/').map(encodeURIComponent).join('/')}`, { message, content: textToB64(text), branch });
        return r.commit.sha;
      },
      async blobFrom(text) { const b = await gh('POST', `${R}/git/blobs`, { content: textToB64(text), encoding: 'base64' }); return b.sha; },
      async newTree(baseTree, entries) { const t = await gh('POST', `${R}/git/trees`, { base_tree: baseTree, tree: entries }); return t.sha; },
      async commit(message, tree, parent) { const c = await gh('POST', `${R}/git/commits`, { message, tree, parents: parent ? [parent] : [] }); return c.sha; },
      async move(branch, sha) { // never forced: if the other computer got there first, this fails and the sync starts over
        try { await gh('PATCH', `${R}/git/refs/heads/${encodeURIComponent(branch)}`, { sha, force: false }); return true; }
        catch (e) { if (e.status === 422 || e.status === 409) return false; throw e; }
      },
    };
  }

  // ---------------- readable copies of the scripts, for people looking at the repo ----------------
  S.scriptFiles = function (gameText) {
    const out = {};
    let g = null;
    try { g = JSON.parse(gameText); } catch (e) { return out; }
    const used = new Set();
    for (const o of (g && g.objects) || []) {
      if (!o || !String(o.script || '').trim()) continue;
      let n = String(o.name || 'object').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim() || 'object', k = n, i = 2;
      while (used.has(k.toLowerCase())) k = `${n} (${i++})`;
      used.add(k.toLowerCase());
      out[`scripts/${k}.txt`] = String(o.script).replace(/\r\n/g, '\n').replace(/\n?$/, '\n');
    }
    return out;
  };

  /** A quick look at a repo before linking: is it empty, and which game is in it? → { branch, empty, pid, name, canWrite } */
  S.peek = async function (opts) {
    const gh = client(opts);
    const info = await gh.info();
    const branch = info.default_branch || 'main';
    const out = { branch, empty: true, pid: null, name: null, canWrite: !info.permissions || !!info.permissions.push, private: !!info.private };
    const head = await gh.head(branch);
    if (!head) return out;
    out.empty = false;
    const t = await gh.tree(head);
    if (t.files['project.json']) {
      try { const pj = JSON.parse(await gh.blob(t.files['project.json'])); out.pid = pj.project && pj.project.id; out.name = pj.project && pj.project.name; } catch (e) { /* not a Pixel Nest game */ }
    }
    out.files = Object.keys(t.files).length;
    return out;
  };

  /**
   * Sync one game folder with one repo.
   * opts: { api, token, owner, repo, branch?, folder, fsx, state, resolve, device, name, fetch }
   *   fsx: { listFiles(folder), readText(path), writeText(path, text), trash(path) }  — paths include the folder
   *   state: { get(), set(v) } — remembers the base between syncs (kept on this computer only)
   *   resolve(conflicts) → { [path]: 'local' | 'remote' } — asked only when the same thing changed on both sides
   * Returns { pulled, pushed, merged, conflicts, changedHere, commit, empty }.
   */
  S.sync = async function (opts) {
    const gh = client(opts);
    const { fsx, folder } = opts;
    const F = (p) => folder + '/' + p;
    let branch = opts.branch;
    if (!branch) branch = (await gh.info()).default_branch || 'main';
    for (let attempt = 0; attempt < 4; attempt++) {
      const result = { pulled: 0, pushed: 0, merged: 0, conflicts: 0, changedHere: false, branch };
      const base = Object.assign({ commit: null, files: {} }, (await opts.state.get()) || {});
      let head = await gh.head(branch);
      // this computer's files and their git ids
      const local = {};
      for (const p of await fsx.listFiles(folder)) {
        if (!S.synced(p)) continue;
        const text = await fsx.readText(F(p));
        if (text != null) local[p] = { text, sha: await S.gitSha(text) };
      }
      // GitHub's files: unchanged since last time, or read the new tree
      let remote = {}, remoteAll = {}, baseTree = null;
      if (head) {
        const t = await gh.tree(head);
        baseTree = t.tree; remoteAll = t.files;
        for (const [p, sha] of Object.entries(t.files)) if (S.synced(p)) remote[p] = sha;
      }
      const cache = {};
      const blob = async (sha) => (cache[sha] = cache[sha] != null ? cache[sha] : await gh.blob(sha));
      const final = {}; // path -> { text } (or null = deleted) after merging
      const conflicts = [];
      const paths = [...new Set([...Object.keys(base.files), ...Object.keys(local), ...Object.keys(remote)])].sort();
      for (const p of paths) {
        const b = base.files[p], l = local[p] && local[p].sha, r = remote[p];
        if (l === r) { if (l) final[p] = { sha: l, text: local[p].text }; continue; }
        if (l === b) { // only GitHub changed it
          final[p] = r ? { sha: r, text: await blob(r), from: 'remote' } : null;
          continue;
        }
        if (r === b) { final[p] = l ? { sha: l, text: local[p].text } : null; continue; } // only this computer changed it
        // both sides changed it: merge JSON item by item
        if (l && r) {
          let bv = null, lv, rv;
          try {
            lv = JSON.parse(local[p].text); rv = JSON.parse(await blob(r));
            bv = b ? JSON.parse(await blob(b)) : null;
          } catch (e) { lv = undefined; }
          if (lv !== undefined) {
            const mg = S.merge3(bv, lv, rv);
            if (!mg.conflicts.length) {
              const text = write(mg.value, local[p].text);
              final[p] = { text, sha: await S.gitSha(text), from: 'merge' };
              result.merged++;
              continue;
            }
            const c = { path: p, where: mg.conflicts, local: local[p].text, remote: await blob(r), mergedText: write(mg.value, local[p].text) };
            Object.defineProperty(c, 'json', { value: { bv, lv, rv } }); // answering keeps everything that merged, only the clashing parts follow the choice
            conflicts.push(c);
            continue;
          }
        }
        conflicts.push({ path: p, where: ['(whole file)'], local: l ? local[p].text : null, remote: r ? await blob(r) : null });
      }
      if (conflicts.length) {
        const pick = (await opts.resolve(conflicts)) || {};
        for (const c of conflicts) {
          if (c.json && (pick[c.path] === 'local' || pick[c.path] === 'remote')) {
            const text = write(S.merge3(c.json.bv, c.json.lv, c.json.rv, '', pick[c.path]).value, c.local);
            final[c.path] = { text, sha: await S.gitSha(text), from: 'merge' };
          } else if (pick[c.path] === 'remote') final[c.path] = c.remote == null ? null : { text: c.remote, sha: await S.gitSha(c.remote), from: 'remote' };
          else if (pick[c.path] === 'local') final[c.path] = c.local == null ? null : { text: c.local, sha: await S.gitSha(c.local) };
          else return Object.assign(result, { cancelled: true, conflicts: conflicts.length });
        }
        result.conflicts = conflicts.length;
      }
      // 1. bring this computer up to date (downloaded and merged files; deleted ones go to the trash)
      for (const p of paths) {
        const f = final[p], had = local[p];
        if (f && (!had || had.sha !== f.sha)) { await fsx.writeText(F(p), f.text); result.pulled++; result.changedHere = true; }
        else if (!f && had) { await fsx.trash(F(p)); result.pulled++; result.changedHere = true; }
      }
      // 2. send what GitHub doesn't have yet (plus fresh readable scripts) as one commit
      const entries = [];
      for (const p of paths) {
        const f = final[p];
        if (f && f.sha !== remote[p]) entries.push(f.text.length > 400000 ? { path: p, mode: '100644', type: 'blob', sha: await gh.blobFrom(f.text) } : { path: p, mode: '100644', type: 'blob', content: f.text });
        else if (!f && remote[p]) entries.push({ path: p, mode: '100644', type: 'blob', sha: null });
      }
      if (entries.length || !head) {
        const game = final['game.json'];
        const scripts = game ? S.scriptFiles(game.text) : {};
        for (const [p, text] of Object.entries(scripts)) if (remoteAll[p] !== await S.gitSha(text)) entries.push({ path: p, mode: '100644', type: 'blob', content: text });
        for (const p of Object.keys(remoteAll)) if (/^scripts\//.test(p) && !scripts[p]) entries.push({ path: p, mode: '100644', type: 'blob', sha: null });
      }
      let commit = head;
      const pushCount = entries.filter((e) => !/^scripts\//.test(e.path)).length;
      if (entries.length) {
        if (!head) { // empty repo: GitHub needs a first commit before trees can be made
          head = await gh.seed(branch, 'README.md', `# ${opts.name || folder}\n\nMade with Pixel Nest. The game's code is also in the scripts folder as plain text.\n`, 'Start the game repo');
          const t = await gh.tree(head);
          baseTree = t.tree;
          result.empty = true;
        }
        const tree = await gh.newTree(baseTree, entries);
        commit = await gh.commit(`${opts.device ? opts.device + ': ' : ''}${pushCount} file${pushCount === 1 ? '' : 's'} changed`, tree, head);
        if (!(await gh.move(branch, commit))) continue; // the other computer synced in between: start over with its version
        result.pushed = pushCount;
      }
      const files = {};
      for (const p of paths) if (final[p]) files[p] = final[p].sha;
      await opts.state.set({ commit, files, at: Date.now(), branch });
      result.commit = commit;
      return result;
    }
    throw new Error('GitHub kept changing while syncing. Try again in a moment.');
  };

  if (typeof module === 'object' && module.exports) module.exports = S;
  else (root.PN = root.PN || {}).syncCore = S;
})(typeof window !== 'undefined' ? window : globalThis);

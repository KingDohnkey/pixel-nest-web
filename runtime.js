'use strict';
/* Pixel Nest — Play mode: runs a room as a real game.
   Playing never changes what you built: it works on a copy of the room's objects, camera and zones
   (tiles are only read). Objects do what their scripts say (the Pixel Nest language, see lang.js);
   the simple switches (Solid, Deadly, Door, Disappears when touched) are handled here. */
(function () {
  const U = PN.util, el = U.el, G = PN.game, V = PN.roomView, L = PN.lang, CH = G.CHUNK, DB = PN.db;
  const P = (PN.play = { active: false, world: null, lastError: null });
  const STEP = 1 / 60, MAX_FALL = 600, LOOP_LIMIT = 3e6;

  // ---------------- input ----------------
  const keys = new Set(), pressed = new Set(), released = new Set();
  const mouse = { x: 0, y: 0, down: false, clicked: false };
  /** The key codes a name stands for: a key ("space"), a controller button ("pad_a"), or one of the game's Controls ("jump"). */
  const codesOf = (name) => {
    const n = String(name).toLowerCase();
    const act = G.data && (G.data.inputs || []).find((a) => String(a.name).toLowerCase() === n);
    if (act) return act.keys.flatMap((k) => L.KEYNAMES[String(k).toLowerCase()] || []);
    const c = L.KEYNAMES[n];
    if (!c) throw rt(`I don't know the key "${name}"`);
    return c;
  };
  // ---------------- controllers: buttons act like keys called Pad_a, Pad_b … (read once per step) ----------------
  const PAD_BUTTONS = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'select', 'start', 'l3', 'r3', 'up', 'down', 'left', 'right'];
  let padWas = new Set();
  function pollPads() {
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    if (!pads.length && !padWas.size) return;
    const now = new Set();
    for (const g of pads) {
      g.buttons.forEach((b, i) => { if (PAD_BUTTONS[i] && (b.pressed || b.value > 0.5)) now.add('Pad_' + PAD_BUTTONS[i]); });
      const [ax = 0, ay = 0] = g.axes;
      if (ax < -0.5) now.add('Pad_left'); if (ax > 0.5) now.add('Pad_right');
      if (ay < -0.5) now.add('Pad_up'); if (ay > 0.5) now.add('Pad_down');
    }
    for (const c of now) if (!padWas.has(c)) P.key(c, true);
    for (const c of padWas) if (!now.has(c)) P.key(c, false);
    padWas = now;
  }
  P.pollPads = pollPads;
  /** Tests (and later touch controls) can press keys directly. */
  P.key = (code, down) => {
    if (down) { if (!keys.has(code)) pressed.add(code); keys.add(code); } else if (keys.has(code)) { keys.delete(code); released.add(code); }
  };
  P.click = (x, y) => { mouse.x = x; mouse.y = y; mouse.clicked = true; };
  const clearKeys = () => { keys.clear(); pressed.clear(); released.clear(); mouse.down = false; mouse.clicked = false; padWas = new Set(); };

  // ---------------- script errors that make sense to a person ----------------
  function rt(msg) { const e = new Error(msg); e.pn = true; return e; }

  // ---------------- the play world ----------------
  let fxCv = null, fxScreen = null, screenFx = {}; // screen effects: a GPU canvas over the game picture, and the effect amounts
  let world = null, root = null, cv = null, ctx = null, hud = null, hctx = null, hintBox = null, titleBox = null, logBox = null, errBox = null;
  let raf = 0, last = 0, acc = 0, loading = false, scale = 1;
  let mods = {}, $g = {}; // compiled scripts by object id, and the game's global values
  const logLines = [];
  // ---------------- fonts ----------------
  let gameFont = 'Smooth'; // the font text uses unless it picks one (set_font changes it)
  const fontNotes = new Set();
  function fontName(v, what) {
    if (typeof v !== 'string') throw rt(`${what} needs a font name in quotes, like "Pixel"`);
    return v;
  }
  /** "bold italic underline strike" in any mix; "" = plain. */
  function styleOf(v, what) {
    const st = PN.fonts.style(String(v == null ? '' : v));
    if (st.bad.length) throw rt(`${what} can be any mix of "bold", "italic", "underline" and "strike" (not “${st.bad[0]}”)`);
    return String(v == null ? '' : v);
  }
  /** The font called that, or the game's font (with a one-time note) when there's no such font. Never fails. */
  function fontOf(name) {
    const F = PN.fonts;
    const f = F.find(name || gameFont, G.pid);
    if (f) return f;
    if (name && !F.exists(name, G.pid) && !fontNotes.has(name)) { fontNotes.add(name); log(`(There’s no font called "${name}", so ${name === gameFont ? 'Smooth' : gameFont} is used. Make fonts in Art › Fonts.)`); }
    return (name !== gameFont && F.find(gameFont, G.pid)) || F.builtin('Smooth');
  }
  P.fontOf = fontOf;

  class ObjRef { constructor(def) { this.def = def; } }
  /** A folder in the explorer, used as a group of objects: all(Enemies), when touching Enemies … */
  class GroupRef { constructor(folder, ids) { this.folder = folder; this.name = folder.name; this.ids = ids; } }
  class RoomRef { constructor(id, name) { this.id = id; this.name = name; } }
  const $ = { dt: STEP, w: null, O: {}, R: {}, Gp: {}, mouse, ln: 0, who: null, loops: 0 };

  function makeThing(o, x, y, w, h, flip) {
    const b = {};
    for (const v of o.behaviors || []) if (G.BEHAVIORS[v.type]) b[v.type] = v;
    // the hitbox: x, y, width and height are the box that collides; the picture is drawn around it
    const hb = o.hitbox && o.hitbox.some((n) => n) ? o.hitbox : null;
    if (hb) { x += flip ? hb[2] : hb[0]; y += hb[1]; w = Math.max(1, w - hb[0] - hb[2]); h = Math.max(1, h - hb[1] - hb[3]); }
    const t = {
      __thing: true, id: G.newId('t'), obj: o.id, def: o, name: o.name, player: o.role === 'player', sprite: o.sprite,
      x, y, w, h, flip: !!flip, vx: 0, vy: 0, angle: 0, depth: +o.depth || 0, visible: true, alive: true, b, v: {},
      onGround: false, coyote: 0, climbing: false, dropping: false, hitWall: false, hitCeil: false,
      touching: new Set(), every: [], s: null, started: false, hb,
      ui: !!b.screen, label: o.label || '', hovered: false, labelColor: o.textColor || '#ffffff', labelSize: o.textSize || 1, labelFont: o.font || '', labelStyle: o.textStyle || '',
      value: 0, maxValue: 100, barColor: '#7bd36b', enabled: true, pressed: false, focused: false, flash: 0, scr: null, // UI pieces; scr: the screen it's on (null = the room)
      animT: 0, animLoop: true, animSpeed: o.anim === 'still' ? 0 : 1, // "still": waits on its first picture until play_animation
      // its look (set in the Editor's Look section, changed by code)
      alpha: o.alpha == null ? 1 : +o.alpha, scale: o.scale == null ? 1 : +o.scale, tint: o.tint || '', tintAmount: o.tintAmount == null ? 0.5 : +o.tintAmount,
      outline: o.outline || '', glow: o.glow || '', glowSize: o.glowSize == null ? 4 : +o.glowSize, fxFlash: 0, fxFlashDur: 0, fxFlashColor: '#ffffff',
      lightRadius: +o.lightRadius || 0, lightColor: o.lightColor || '', lightFlicker: +o.lightFlicker || 0, lightSeed: Math.random() * 100,
    };
    Object.defineProperties(t, ANIM);
    if (b.hidden) t.visible = false;
    const m = mods[o.id];
    if (m) t.s = m.make(t, $, $g);
    return t;
  }
  // ---------------- animation: each thing has its own clock, so play_animation starts from the first picture ----------------
  const animInfo = (t) => { const sp = G.spriteNow(t.sprite); return sp && !sp.missing && sp.frames.length ? { n: sp.frames.length, fps: sp.fps || 8 } : { n: 1, fps: 8 }; };
  const ANIM = {
    frame: {
      get() { const a = animInfo(this), f = Math.floor(this.animT * a.fps + 1e-6); return this.animLoop ? f % a.n : Math.min(f, a.n - 1); },
      set(v) { const a = animInfo(this); this.animT = Math.max(0, Math.floor(num(v, 'frame'))) / a.fps; },
    },
    animDone: { get() { if (this.animLoop) return false; const a = animInfo(this); return this.animT * a.fps >= a.n - 1e-6; } },
  };
  // ---------------- debugger (F4 while playing): pause, step, look inside things ----------------
  const dbg = { on: false, paused: false, boxes: false, pick: null, box: null, body: null, pauseBtn: null, last: 0 };
  function fmt(v) {
    if (v === null || v === undefined) return 'nothing';
    if (typeof v === 'number') return String(Math.round(v * 100) / 100);
    if (typeof v === 'string') return v.length > 22 ? JSON.stringify(v.slice(0, 20)) + '…' : JSON.stringify(v);
    if (Array.isArray(v)) return `list of ${v.length}` + (v.length ? ': ' + v.slice(0, 3).map(fmt).join(', ') + (v.length > 3 ? ' …' : '') : '');
    if (v.__thing) return v.name;
    if (v instanceof ObjRef) return v.def.name;
    if (v instanceof GroupRef || v instanceof RoomRef) return v.name;
    if (typeof v === 'object') return `map of ${Object.keys(v).length}`;
    return String(v);
  }
  function debugBuild() {
    const b = dbg.box;
    b.innerHTML = '';
    dbg.pauseBtn = el('button', { class: 'btn tiny', onclick: (e) => { e.currentTarget.blur(); dbg.paused = !dbg.paused; debugRefresh(); } }, 'Pause');
    const boxes = el('input', { type: 'checkbox' });
    boxes.checked = dbg.boxes;
    boxes.onchange = () => { dbg.boxes = boxes.checked; };
    dbg.body = el('div', { class: 'pd-body' });
    b.append(
      el('div', { class: 'pd-title' }, 'Debug', el('span', null, 'F4')),
      el('div', { class: 'pd-row' }, dbg.pauseBtn, el('button', { class: 'btn tiny', onclick: (e) => { e.currentTarget.blur(); debugStep(); } }, 'Step')),
      el('label', { class: 'pd-check' }, boxes, 'Show every box that collides'),
      dbg.body,
      el('div', { class: 'pd-hint' }, 'Right-click anything in the game to look inside it.'));
  }
  function debugRefresh() {
    if (!dbg.on || !dbg.body || !world) return;
    dbg.pauseBtn.textContent = dbg.paused ? 'Resume' : 'Pause';
    const rows = [];
    const sec = (t) => rows.push(el('div', { class: 'pd-sub' }, t));
    const row = (k, v) => rows.push(el('div', { class: 'pd-line' }, el('span', null, k), el('b', null, v)));
    const t = dbg.pick;
    if (t) {
      sec(t.alive ? t.name : t.name + ' (destroyed)');
      if (t.alive) {
        row('x, y', `${fmt(t.x)}, ${fmt(t.y)}`); row('size', `${fmt(t.w)} × ${fmt(t.h)}`);
        row('speed', `${fmt(t.vx)}, ${fmt(t.vy)}`);
        if (t.angle) row('angle', fmt(t.angle));
        if (t.depth) row('depth', fmt(t.depth));
        row('on ground', fmt(t.onGround)); if (!t.visible) row('visible', 'false');
        if (t.label) row('label', fmt(t.label));
        const vs = Object.keys(t.v);
        if (vs.length) { sec('Its values'); for (const k of vs.slice(0, 30)) row(k, fmt(t.v[k])); }
      }
    }
    const gs = Object.keys($g);
    sec('Game values (global)');
    if (gs.length) for (const k of gs.slice(0, 30)) row(k, fmt($g[k])); else rows.push(el('div', { class: 'pd-line' }, el('span', null, 'none yet')));
    sec('Room');
    row('things', String(world.things.filter((x) => x.alive).length)); row('time', fmt(world.t) + 's');
    dbg.body.replaceChildren(...rows);
  }
  function debugStep() {
    if (!world || loading) return;
    dbg.paused = true;
    tick(STEP); prof.ticks++;
    render();
    debugRefresh();
  }
  function debugPick() {
    const w = world;
    if (!w) return null;
    let hit = null;
    for (const t of byDepth(w.things)) {
      if (!t.alive || t.scr) continue;
      const px = t.ui ? mouse.x - w.cam.x : mouse.x, py = t.ui ? mouse.y - w.cam.y : mouse.y;
      if (px >= t.x && px < t.x + t.w && py >= t.y && py < t.y + t.h) hit = t; // the last one drawn is the one on top
    }
    dbg.pick = hit;
    debugRefresh();
    return hit;
  }
  function setDebug(on) {
    dbg.on = on;
    if (!on) { dbg.paused = false; dbg.pick = null; }
    if (root) {
      root.querySelector('.play-debug-btn').classList.toggle('on', on);
      dbg.box.style.display = on ? '' : 'none';
      if (on) debugBuild();
    }
    debugRefresh();
  }
  /** Outlines on the picture: every box that collides (if ticked) and the picked thing. */
  function debugOutlines(c, ox, oy, z) {
    const frame = (t, col, d) => {
      const X = (t.ui ? 0 : ox) + Math.round(t.x * z), Y = (t.ui ? 0 : oy) + Math.round(t.y * z), W = Math.max(1, Math.round(t.w * z)), H = Math.max(1, Math.round(t.h * z));
      c.fillStyle = col;
      c.fillRect(X - d, Y - d, W + 2 * d, d); c.fillRect(X - d, Y + H, W + 2 * d, d); c.fillRect(X - d, Y, d, H); c.fillRect(X + W, Y, d, H);
    };
    if (dbg.boxes) for (const t of world.things) if (t.alive && !t.scr && t.visible !== undefined) frame(t, 'rgba(76,240,255,.85)', 1);
    if (dbg.pick && dbg.pick.alive && !dbg.pick.scr) { frame(dbg.pick, '#1b1626', 3); frame(dbg.pick, '#ffd36e', 2); }
  }
  P.debug = {
    open: () => setDebug(true), close: () => setDebug(false), step: () => debugStep(), refresh: debugRefresh,
    pause: (on) => { dbg.paused = on !== false; debugRefresh(); }, boxes: (on) => { dbg.boxes = on !== false; },
    pick: (x, y) => { mouse.x = x; mouse.y = y; return debugPick(); }, state: () => dbg, text: () => (dbg.box ? dbg.box.textContent : ''),
  };
  // ---------------- profiler (F3 while playing) ----------------
  const prof = { on: false, checks: 0, scripts: new Map(), tickMs: 0, renderMs: 0, ticks: 0, frames: 0, since: 0, box: null, shown: null };
  try { prof.on = localStorage.getItem('pixelnest.stats') === '1'; } catch (e) { /* ignore */ }
  /** Run a bit of a script; a mistake pauses the game and says where. */
  function run(t, fn, arg) {
    if (!world || world.error) return;
    const prev = $.who;
    $.who = t;
    if (prof.on) {
      const t0 = performance.now();
      try { fn(arg); } catch (e) { scriptError(t, e); }
      prof.scripts.set(t.name, (prof.scripts.get(t.name) || 0) + performance.now() - t0);
    } else { try { fn(arg); } catch (e) { scriptError(t, e); } }
    $.who = prev;
  }
  function start(t) {
    if (!t.s || t.started) return;
    t.started = true;
    run(t, () => t.s.init());
    for (const [secs, fn] of t.s.every) run(t, () => { const s = Math.max(STEP, +secs() || 1); t.every.push({ secs: s, left: s, fn }); });
    for (const fn of t.s.created) run(t, fn);
  }
  function kill(t) {
    if (!t || !t.alive) return;
    t.alive = false;
    world.idxStale = true;
    if (t.s) for (const fn of t.s.destroyed) run(t, fn);
  }
  function build(r) {
    const c = r.camera;
    const w = {
      room: r, t: 0, things: [], dead: 0, autoX: 0, gravity: r.gravity || 0, afters: [], hudItems: [], draws: [], parts: [], error: null,
      screens: [], focus: null, navOn: false,
      dark: +r.dark || 0, darkColor: r.darkColor || '#0b0820', lightBands: r.lightBands == null ? 0 : +r.lightBands,
      cam: { x: c.x, y: c.y, zoom: 1, w: c.w, h: c.h },
      cols: Math.ceil(r.w / r.grid), rows: Math.ceil(r.h / r.grid),
    };
    for (const i of r.inst) {
      const o = G.object(i.obj);
      if (!o) continue;
      const t = makeThing(o, i.x, i.y, i.w, i.h, i.flip);
      if (t.ui) { t.x -= c.x; t.y -= c.y; } // on-screen things: x, y count from the top-left of the screen
      w.things.push(t);
    }
    return w;
  }
  async function enter(roomId) {
    loading = true;
    try {
      const r = await G.room(roomId);
      if (!r) { PN.ui.toast('That room could not be opened'); return; }
      await Promise.all(G.data.objects.map((o) => G.sprite(o.sprite))); // also things that only appear with spawn()
      await Promise.all(r.tilesets.map((id) => G.sprite(id)).concat((r.backs || []).map((b) => G.sprite(b.sprite, b.layer))));
      await Promise.all((G.data.effects || []).filter((e) => e.sprite).map((e) => G.sprite(e.sprite))); // particle sprites ready before the first burst
      await PN.fonts.loadProject(G.pid); // fonts made in Art
      // rooms that open_screen can show: loaded now, so opening one never waits
      const code = G.data.objects.map((o) => o.script || '').join('\n');
      const want = new Set([...code.matchAll(/open_screen\(\s*(\w+)/g)].map((x) => x[1]));
      for (const m of G.data.rooms) if (want.has(m.name.replace(/\s+/g, '_'))) { const sr = await G.room(m.id); if (sr) await Promise.all(sr.tilesets.map((id) => G.sprite(id)).concat((sr.backs || []).map((b) => G.sprite(b.sprite, b.layer)))); }
      if (!P.active) return;
      dropLayers();
      world = P.world = $.w = build(r);
      for (const t of world.things.slice()) start(t);
      camera(0, true);
      if (titleBox) titleBox.textContent = r.name;
      hint();
      showError();
    } finally { loading = false; }
  }
  P.restart = () => world && !loading && enter(world.room.id);

  function hint() {
    if (!hintBox || !world) return;
    const players = world.things.filter((t) => t.player);
    let msg = '';
    if (!players.length) { if (!world.things.some((t) => (t.def.script || '').trim())) msg = 'There is no player in this room. Pick an object, tick “This is the player”, and place it.'; } // no player is fine: menus and clicker games don't need one
    else if (!players.some((t) => /move_and_collide|\bx\s*[+-]?=|\by\s*[+-]?=/.test(t.def.script || ''))) msg = `${players[0].name} can’t move yet: open its script and add a movement template.`;
    hintBox.textContent = msg;
    hintBox.style.display = msg ? '' : 'none';
  }
  function scriptError(t, e) {
    if (!world || world.error) return;
    const msg = e && e.pn ? e.message : friendlyJs(e);
    if (e && e.where) t = e.where; // the mistake was inside another object's command
    world.error = P.lastError = { obj: t ? t.obj : null, name: t ? t.name : 'Script', line: $.ln, msg };
    showError();
  }
  function friendlyJs(e) {
    const m = String(e && e.message || e);
    if (/Maximum call stack/.test(m)) return 'A command keeps calling itself forever';
    if (/Cannot (read|set) properties of (null|undefined)/.test(m)) return 'Something here is nothing (it may have been destroyed or never made)';
    if (/is not iterable/.test(m)) return 'for … in needs a list here';
    return 'Something went wrong: ' + m;
  }
  function showError() {
    if (!errBox) return;
    const e = world && world.error;
    errBox.innerHTML = '';
    errBox.style.display = e ? '' : 'none';
    if (!e) return;
    errBox.append(el('b', null, `${e.name}’s script, line ${e.line}`), el('span', null, e.msg),
      el('div', { class: 'row', style: { gap: '6px' } },
        el('button', { class: 'btn tiny primary', onclick: () => { const x = P.lastError; stop(); if (x && PN.editor.reveal) PN.editor.reveal(x.obj, x.line); } }, 'Show me'),
        el('button', { class: 'btn tiny', onclick: () => P.restart() }, 'Restart')));
  }

  // ---------------- tiles and collision ----------------
  const RANK = { none: 0, water: 1, ladder: 2, hazard: 3, platform: 4, solid: 5 };
  /** The strongest collision type at a tile, across the layers that collide. The room's sides are walls. */
  const KINDS = Object.keys(RANK); // RANK order: KINDS[rank] is the name
  function tileAt(tx, ty) {
    if (tx < 0 || tx >= world.cols) return 'solid';
    if (ty < 0 || ty >= world.rows) return 'none';
    // tiles never change while the game runs: each cell is worked out once, then read from a grid
    const grid = world.coll || (world.coll = new Uint8Array(world.cols * world.rows).fill(255)), i = ty * world.cols + tx;
    if (grid[i] !== 255) return KINDS[grid[i]];
    const r = world.room;
    let best = 'none';
    for (const l of r.layers) {
      if (!l.collide) continue;
      const v = G.getTile(l, tx, ty);
      if (!v) continue;
      const t = G.tileOf(v), c = G.tileColl(r.tilesets[t.ts], t.tile);
      if (RANK[c] > RANK[best]) best = c;
    }
    grid[i] = RANK[best];
    return best;
  }
  P.tileAt = (x, y) => world && tileAt(Math.floor(x / world.room.grid), Math.floor(y / world.room.grid));
  function touchingTile(x, y, w, h, type) {
    const g = world.room.grid;
    for (let ty = Math.floor(y / g); ty <= Math.floor((y + h - 0.01) / g); ty++)
      for (let tx = Math.floor(x / g); tx <= Math.floor((x + w - 0.01) / g); tx++) if (tileAt(tx, ty) === type) return true;
    return false;
  }
  const overlap = (a, b) => ++prof.checks && a.ui === b.ui && a.scr === b.scr && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  /** If moving `t` to (x, y) runs into something, the position to stop at on that axis; otherwise null. */
  function blocked(t, x, y, dx, dy) {
    const g = world.room.grid, bottom = t.y + t.h;
    let edge = null;
    const take = (e) => { edge = edge == null ? e : (dx > 0 || dy > 0 ? Math.min(edge, e) : Math.max(edge, e)); };
    for (let ty = Math.floor(y / g); ty <= Math.floor((y + t.h - 0.01) / g); ty++)
      for (let tx = Math.floor(x / g); tx <= Math.floor((x + t.w - 0.01) / g); tx++) {
        const c = tileAt(tx, ty);
        if (c === 'none' || c === 'water' || c === 'hazard') continue;
        const top = ty * g;
        const fromAbove = dy > 0 && bottom <= top + 0.01 && !t.dropping;
        const stop = c === 'solid' || (c === 'platform' && fromAbove) ||
          (c === 'ladder' && fromAbove && !t.climbing && tileAt(tx, ty - 1) !== 'ladder'); // you can stand on top of a ladder
        if (!stop) continue;
        take(dx > 0 ? tx * g - t.w : dx < 0 ? (tx + 1) * g : dy > 0 ? top - t.h : (ty + 1) * g);
      }
    for (const o of index().solids) {
      if (o === t || !o.alive || o.ui !== t.ui || o.scr !== t.scr) continue;
      const box = { x, y, w: t.w, h: t.h, ui: t.ui, scr: t.scr }; // same screen as t, or overlap() says no
      if (!overlap(box, o) || overlap(t, o)) continue; // already inside it: let it walk out
      take(dx > 0 ? o.x - t.w : dx < 0 ? o.x + o.w : dy > 0 ? o.y - t.h : o.y + o.h);
    }
    return edge;
  }
  /** Move one axis at a time, in small steps so fast things can't skip through thin walls. */
  function move(t, dx, dy) {
    const step = Math.max(1, world.room.grid / 2);
    const res = { x: false, y: false };
    let n = Math.ceil(Math.abs(dx) / step);
    for (let i = 0; i < n; i++) {
      const nx = t.x + dx / n, e = blocked(t, nx, t.y, Math.sign(dx), 0);
      if (e != null) { t.x = e; res.x = true; break; }
      t.x = nx;
    }
    n = Math.ceil(Math.abs(dy) / step);
    for (let i = 0; i < n; i++) {
      const ny = t.y + dy / n, e = blocked(t, t.x, ny, 0, Math.sign(dy));
      if (e != null) { t.y = e; res.y = true; break; }
      t.y = ny;
    }
    return res;
  }
  function moveAndCollide(t) {
    if (!isFinite(t.vx) || !isFinite(t.vy)) throw rt('vx or vy is not a number');
    t.vy = Math.min(t.vy, MAX_FALL);
    const falling = t.vy > 0, rising = t.vy < 0;
    const res = move(t, t.vx * STEP, t.vy * STEP);
    t.hitWall = res.x; t.hitCeil = res.y && rising;
    if (res.x) t.vx = 0;
    if (res.y) t.vy = 0;
    t.onGround = (res.y && falling) || (!res.y && t.vy === 0 && !t.climbing && blocked(t, t.x, t.y + 1, 0, 1) != null);
    t.coyote = rising ? 0 : t.onGround ? 0.1 : Math.max(0, t.coyote - STEP);
  }

  // ---------------- what scripts can use ($) ----------------
  /** Properties any script can read (and some can change) on any object: me.x, other.hp, Player.vx … */
  const TP = {
    x: [(t) => t.x, (t, v) => (t.x = num(v, 'x'))], y: [(t) => t.y, (t, v) => (t.y = num(v, 'y'))],
    vx: [(t) => t.vx, (t, v) => (t.vx = num(v, 'vx'))], vy: [(t) => t.vy, (t, v) => (t.vy = num(v, 'vy'))],
    width: [(t) => t.w, (t, v) => (t.w = Math.max(0, num(v, 'width')))], height: [(t) => t.h, (t, v) => (t.h = Math.max(0, num(v, 'height')))],
    alpha: [(t) => t.alpha, (t, v) => (t.alpha = Math.max(0, Math.min(1, num(v, 'alpha'))))], scale: [(t) => t.scale, (t, v) => (t.scale = Math.max(0, num(v, 'scale')))],
    tint: [(t) => t.tint, (t, v) => (t.tint = v ? String(v) : '')], tint_amount: [(t) => t.tintAmount, (t, v) => (t.tintAmount = Math.max(0, Math.min(1, num(v, 'tint_amount'))))],
    outline: [(t) => t.outline, (t, v) => (t.outline = v ? String(v) : '')], glow: [(t) => t.glow, (t, v) => (t.glow = v ? String(v) : '')], glow_size: [(t) => t.glowSize, (t, v) => (t.glowSize = Math.max(0, num(v, 'glow_size')))],
    light_radius: [(t) => t.lightRadius, (t, v) => (t.lightRadius = Math.max(0, num(v, 'light_radius')))], light_color: [(t) => t.lightColor, (t, v) => (t.lightColor = v ? String(v) : '')], light_flicker: [(t) => t.lightFlicker, (t, v) => (t.lightFlicker = Math.max(0, num(v, 'light_flicker')))],
    flip: [(t) => t.flip, (t, v) => (t.flip = !!v)], angle: [(t) => t.angle, (t, v) => (t.angle = num(v, 'angle'))], depth: [(t) => t.depth, (t, v) => (t.depth = num(v, 'depth'))], visible: [(t) => t.visible, (t, v) => (t.visible = !!v)],
    climbing: [(t) => t.climbing, (t, v) => (t.climbing = !!v)], drop_through: [(t) => t.dropping, (t, v) => (t.dropping = !!v)],
    name: [(t) => t.name], sprite: [(t) => $.spriteName(t)], alive: [(t) => t.alive],
    on_ground: [(t) => t.onGround], can_jump: [(t) => t.coyote > 0], hit_wall: [(t) => t.hitWall], hit_ceiling: [(t) => t.hitCeil],
    on_ladder: [(t) => $.onTile(t, 'ladder')], in_water: [(t) => $.onTile(t, 'water')],
    label: [(t) => t.label, (t, v) => (t.label = v)], hovered: [(t) => t.hovered],
    label_color: [(t) => t.labelColor, (t, v) => (t.labelColor = String(v))], label_size: [(t) => t.labelSize, (t, v) => (t.labelSize = Math.max(0.25, num(v, 'label_size')))],
    label_font: [(t) => t.labelFont || gameFont, (t, v) => (t.labelFont = fontName(v, 'label_font'))],
    label_style: [(t) => t.labelStyle, (t, v) => (t.labelStyle = styleOf(v, 'label_style'))],
    frame: [(t) => t.frame, (t, v) => (t.frame = v)], animation_speed: [(t) => t.animSpeed, (t, v) => (t.animSpeed = num(v, 'animation_speed'))],
    animation_done: [(t) => t.animDone],
    value: [(t) => t.value, (t, v) => (t.value = num(v, 'value'))], max_value: [(t) => t.maxValue, (t, v) => (t.maxValue = num(v, 'max_value'))],
    bar_color: [(t) => t.barColor, (t, v) => (t.barColor = String(v))], enabled: [(t) => t.enabled, (t, v) => (t.enabled = !!v)],
    pressed: [(t) => t.pressed], focused: [(t) => t.focused],
  };
  // every property a script can use on itself must also work on other things (other.x, b.label …)
  for (const k of Object.keys(L.PROPS)) if (!TP[k]) console.error('Pixel Nest: property “' + k + '” works on me but not on other things');
  function num(v, what) { if (typeof v !== 'number' || !isFinite(v)) throw rt(`${what} needs a number, but got ${show(v)}`); return v; }
  function show(v) { return v === null || v === undefined ? 'nothing' : typeof v === 'string' ? `"${v}"` : v.__thing ? v.name : Array.isArray(v) ? 'a list' : v instanceof ObjRef ? v.def.name : v instanceof GroupRef ? v.name : typeof v === 'object' ? 'a map' : String(v); }
  /** Live things by object id, and the solid ones: made again only after something is added or destroyed
      (scripts ask "touching(Coin)" for every object, every frame, so this matters with many things). */
  function index() {
    const w = world;
    if (w.idx && w.idx.things === w.things && w.idx.n === w.things.length && !w.idxStale) return w.idx;
    const by = new Map(), solids = [];
    for (const t of w.things) {
      if (!t.alive) continue;
      let l = by.get(t.obj);
      if (!l) by.set(t.obj, (l = []));
      l.push(t);
      if (t.b.solid) solids.push(t);
    }
    w.idxStale = false;
    return (w.idx = { things: w.things, n: w.things.length, by, solids });
  }
  const NONE = [];
  const aliveOf = (def) => index().by.get(def.id) || NONE;
  /** Every live thing an object name or a folder name stands for (don't change the list: copy it first). */
  const membersOf = (ref) => (ref instanceof GroupRef ? world.things.filter((t) => t.alive && ref.ids.has(t.obj)) : aliveOf(ref.def));
  const isRef = (ref) => ref instanceof ObjRef || ref instanceof GroupRef;
  /** Does this thing match what a "when touching X" names? X is an object id, or "g:" + a folder id. */
  const matches = (o, oid) => (oid.charCodeAt(0) === 103 && oid.charCodeAt(1) === 58 ? !!($.Gp[oid.slice(2)] && $.Gp[oid.slice(2)].ids.has(o.obj)) : o.obj === oid);
  /** An object name in a script stands for its one thing in the room; a folder name (a group) can't be used that way. */
  function deref(a) {
    if (a instanceof GroupRef) throw rt(`${a.name} is a folder (a group): go through its objects with for o in all(${a.name}) { … }`);
    return a instanceof ObjRef ? thingOf(a) : a;
  }
  function thingOf(a, what) {
    if (a instanceof ObjRef) { const t = aliveOf(a.def)[0]; if (!t) throw rt(`There’s no ${a.def.name} in the room right now`); return t; }
    if (a instanceof GroupRef) { const t = membersOf(a)[0]; if (!t) throw rt(`There’s nothing from the folder ${a.name} in the room right now`); return t; }
    if (a && a.__thing) return a;
    throw rt(`${what} needs an object, but got ${show(a)}`);
  }
  const ops = { '': (a, b) => b, '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => a / b, '%': (a, b) => a % b };
  Object.assign($, {
    guard() { if (++$.loops > LOOP_LIMIT) throw rt('A loop ran too many times in one frame: does it ever stop?'); },
    after(t, secs, fn) { world.afters.push({ t, left: Math.max(0, +secs || 0), fn }); },
    spriteName(t) { const m = (DB.index[G.pid] || []).find((a) => a.id === t.sprite); return m ? m.name : null; },
    onTile: (t, type) => touchingTile(t.x, t.y, t.w, t.h, type),
    get(a, k) {
      a = deref(a);
      if (a && a.__thing) {
        if (TP[k]) return TP[k][0](a);
        if (k in a.v) return a.v[k];
        throw rt(`${a.name} has no “${k}”`);
      }
      if (a instanceof RoomRef) { if (k === 'name') return a.name; throw rt(`Rooms only have .name`); }
      if (a === null || a === undefined) throw rt(`Can’t read “${k}” of nothing`);
      if (Array.isArray(a) || typeof a === 'string') { if (k === 'length') return a.length; throw rt(`Lists and text don’t have “${k}”: try len(), add() or contains()`); }
      if (typeof a === 'object') { if (k in a) return a[k]; throw rt(`This map has no “${k}” (check first with contains(map, "${k}"))`); }
      throw rt(`Can’t read “${k}” of ${show(a)}`);
    },
    set(a, k, op, v) {
      a = deref(a);
      if (a && a.__thing) {
        if (TP[k]) { if (!TP[k][1]) throw rt(`${k} can only be read, not changed`); TP[k][1](a, ops[op](TP[k][0](a), v)); return; }
        if (op && !(k in a.v)) throw rt(`${a.name} has no “${k}” yet`);
        a.v[k] = ops[op](a.v[k], v);
        return;
      }
      if (a && typeof a === 'object' && !Array.isArray(a) && !(a instanceof RoomRef)) { if (op && !(k in a)) throw rt(`This map has no “${k}” yet`); a[k] = ops[op](a[k], v); return; }
      throw rt(`Can’t put “${k}” into ${show(a)}`);
    },
    idx(a, i) {
      if (Array.isArray(a) || typeof a === 'string') {
        if (typeof i !== 'number' || i % 1) throw rt(`Use a whole number to pick from a list, not ${show(i)}`);
        if (i < 0 || i >= a.length) throw rt(a.length ? `There’s no item ${i}: the list has ${a.length} (the first one is 0)` : `There’s no item ${i}: the list is empty`);
        return a[i];
      }
      if (a && typeof a === 'object' && !a.__thing) { if (!(i in a)) throw rt(`This map has no “${i}”`); return a[i]; }
      throw rt(`Can’t pick from ${show(a)} with [ ]`);
    },
    setIdx(a, i, op, v) {
      if (Array.isArray(a)) { $.idx(a, i); a[i] = ops[op](a[i], v); return; }
      if (a && typeof a === 'object' && !a.__thing) { if (op && !(i in a)) throw rt(`This map has no “${i}” yet`); a[i] = ops[op](a[i], v); return; }
      throw rt(`Can’t put something into ${show(a)} with [ ]`);
    },
    call(a, name, args) {
      a = deref(a);
      if (a && a.__thing) {
        const f = a.s && a.s.fns[name];
        if (!f) throw rt(`${a.name}’s script has no command called ${name}`);
        const prev = $.who; $.who = a;
        try { return f(...args); } catch (e) { if (e && typeof e === 'object' && !e.where) e.where = a; throw e; } finally { $.who = prev; }
      }
      if ((Array.isArray(a) || typeof a === 'string' || (a && typeof a === 'object')) && L.FNS[name] && !L.FNS[name][2]) return $.f[name](a, ...args);
      throw rt(`Can’t use .${name}() on ${show(a)}`);
    },
    iter(a) {
      if (Array.isArray(a)) return a.slice();
      if (typeof a === 'string') return a.split('');
      if (a && typeof a === 'object' && !a.__thing) return Object.keys(a);
      throw rt(`for … in needs a list (or a map), not ${show(a)}`);
    },
  });
  const rad = (d) => (d * Math.PI) / 180;
  const centerX = (t) => t.x + t.w / 2, centerY = (t) => t.y + t.h / 2;
  // ---------------- save data (save_data / load_data) ----------------
  /* Saved values live in memory while the game runs and are written out shortly after a change, when Play stops,
     and when the app closes. Where they're written is P.saveStore: while testing in Pixel Nest that's
     saves/save.json in the game's folder; an exported game swaps in its own store. */
  P.saveStore = {
    read: (pid) => DB.readFile(pid, 'saves/save.json'),
    write: (pid, data) => DB.writeFile(pid, 'saves/save.json', data),
  };
  const SAVE_VERSION = 1;
  let save = { pid: null, data: {}, dirty: false, timer: 0 }, saveWriting = Promise.resolve();
  async function loadSave(pid) {
    await saveWriting;
    let d = null;
    try { d = await P.saveStore.read(pid); } catch (e) { console.warn('Could not read the save data', e); }
    clearTimeout(save.timer);
    save = { pid, data: d && typeof d.values === 'object' && d.values ? d.values : {}, dirty: false, timer: 0 };
  }
  /** Write the save data now if anything changed. Safe to call any time. */
  P.flushSave = function () {
    clearTimeout(save.timer); save.timer = 0;
    if (!save.dirty || !save.pid) return saveWriting;
    save.dirty = false;
    const pid = save.pid, data = { app: 'PixelNestSave', version: SAVE_VERSION, saved: Date.now(), values: JSON.parse(JSON.stringify(save.data)) };
    saveWriting = saveWriting.then(() => P.saveStore.write(pid, data)).catch((e) => { console.warn('Save data write failed', e); PN.ui.toast('Could not write the save data: ' + e.message); });
    return saveWriting;
  };
  const saveSoon = () => { save.dirty = true; if (!save.timer) save.timer = setTimeout(P.flushSave, 500); }; // at most twice a second, even if a script saves every frame
  /** How many values a game has saved (for the editor), without playing it. */
  P.saveInfo = async function (pid) {
    if (P.active && save.pid === pid) return { count: Object.keys(save.data).length };
    await saveWriting;
    const d = await P.saveStore.read(pid).catch(() => null);
    return { count: d && d.values ? Object.keys(d.values).length : 0 };
  };
  P.clearSave = async function (pid) {
    if (save.pid === pid) { clearTimeout(save.timer); save.data = {}; save.dirty = false; }
    await saveWriting;
    await P.saveStore.write(pid, { app: 'PixelNestSave', version: SAVE_VERSION, saved: Date.now(), values: {} });
  };
  /** A copy of a value that can be saved: numbers, text, true/false, nothing, lists and maps of those. */
  function saveable(v, what, depth = 0) {
    if (depth > 50) throw rt(`${what}: that value is nested too deep to save`);
    if (v === null || v === undefined || typeof v === 'string' || typeof v === 'boolean') return v === undefined ? null : v;
    if (typeof v === 'number') { if (!isFinite(v)) throw rt(`${what} can’t save ${v} (it isn’t a real number)`); return v; }
    if (Array.isArray(v)) return v.map((x) => saveable(x, what, depth + 1));
    if (v && v.__thing) throw rt(`${what} can’t save an object (${v.name}) itself. Save its numbers instead, like save_data("hp", ${v.name}.hp)`);
    if (v instanceof ObjRef || v instanceof GroupRef || v instanceof RoomRef) throw rt(`${what} can’t save ${show(v)}: save text or numbers instead`);
    if (typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = saveable(v[k], what, depth + 1); return o; }
    throw rt(`${what} can’t save ${show(v)}`);
  }
  const saveKey = (k, what) => { if (typeof k !== 'string' || !k) throw rt(`${what} needs a name in quotes first, like ${what}("best", …)`); return k; };

  // ---------------- data tables (read_data / data_row): a copy taken when Play starts ----------------
  let tables = {}; // lower-case name -> { name, rows: [map] }
  function snapshotTables() {
    tables = {};
    for (const t of G.data.tables || []) tables[t.name.toLowerCase()] = { name: t.name, rows: G.tableRows(t) };
  }
  function tableOf(name, what) {
    if (typeof name !== 'string') throw rt(`${what} needs a table’s name in quotes, like ${what}("Weapons")`);
    const t = tables[name.toLowerCase()];
    if (t) return t;
    const guess = L.close(name, Object.values(tables).map((x) => x.name));
    throw rt(`There’s no data table called "${name}".` + (guess ? ` Did you mean "${guess}"?` : ' Make one in the explorer: + then New data table'));
  }

  // ---------------- sounds and music ----------------
  let sounds = {}, music = null; // sounds: asset id -> { buf, start, length } (or a Promise while it loads)
  const audioAsset = (kind, name) => (DB.index[G.pid] || []).find((a) => a.kind === kind && a.name.toLowerCase() === String(name).toLowerCase());
  function loadAudio(m) {
    if (!sounds[m.id]) {
      sounds[m.id] = DB.getData(m.id)
        .then((d) => (m.kind === 'music' ? PN.music.renderSong(d) : { buf: PN.audio.toBuffer(PN.audio.renderSfx((d && d.params) || {})) }))
        .then((r) => (sounds[m.id] = r));
    }
    return Promise.resolve(sounds[m.id]);
  }
  /** Before the game starts: get every sound ready (so the first click isn't silent), and start rendering the songs scripts ask for. */
  async function preloadAudio() {
    sounds = {};
    const code = G.data.objects.map((o) => o.script || '').join('\n');
    const songs = new Set([...code.matchAll(/play_music\(\s*"([^"]*)"/g)].map((x) => x[1].toLowerCase()));
    const all = DB.index[G.pid] || [];
    const load = (m) => loadAudio(m).catch((e) => console.warn('sound', m.name, e));
    // songs can take seconds to render, so they finish in the background (play_music starts its song once it's ready);
    // only the short sound effects are waited for
    for (const m of all) if (m.kind === 'music' && songs.has(m.name.toLowerCase())) load(m);
    await Promise.all(all.filter((a) => a.kind === 'sfx').map(load));
  }
  /** show(...) / hide(...): one thing, every copy of an object, or everything in a folder. */
  function setShown(x, on) {
    let list;
    if (x && x.__thing) list = [x];
    else if (isRef(x)) list = membersOf(x);
    else if (typeof x === 'string') {
      const f = G.data.folders.find((d) => d.name.toLowerCase() === x.toLowerCase());
      if (!f) throw rt(`There’s no folder called "${x}"`);
      const ids = new Set([f.id]);
      for (let grew = true; grew; ) { grew = false; for (const d of G.data.folders) if (d.parent && ids.has(d.parent) && !ids.has(d.id)) { ids.add(d.id); grew = true; } }
      const objs = new Set(G.data.objects.filter((o) => ids.has(o.parent)).map((o) => o.id));
      list = world.things.filter((t) => t.alive && objs.has(t.obj));
    } else throw rt(`${on ? 'show' : 'hide'} needs an object, like ${on ? 'show' : 'hide'}(Shop_Panel), or a folder name in quotes, like ${on ? 'show' : 'hide'}("Shop")`);
    for (const t of list) t.visible = on;
  }
  function stopMusic() {
    if (music && music.src) { try { music.src.stop(); } catch (e) { /* already stopped */ } }
    music = null;
  }
  P.music = () => music;
  P.sounds = () => sounds;
  $.f = {
    key: (k) => codesOf(k).some((c) => keys.has(c)),
    key_pressed: (k) => codesOf(k).some((c) => pressed.has(c)),
    key_released: (k) => codesOf(k).some((c) => released.has(c)),
    move_and_collide: (t) => moveAndCollide(t),
    jump_speed: (tiles) => Math.sqrt(2 * Math.max(world.gravity, 1) * num(tiles, 'jump_speed') * world.room.grid),
    ledge_ahead(t, dir) {
      const d = dir == null ? (t.flip ? -1 : 1) : Math.sign(dir) || 1, g = world.room.grid;
      const fx = d > 0 ? t.x + t.w + 1 : t.x - 1, fy = t.y + t.h + 1;
      const c = tileAt(Math.floor(fx / g), Math.floor(fy / g));
      if (c === 'solid' || c === 'platform') return false;
      return !index().solids.some((o) => o !== t && o.alive && fx >= o.x && fx < o.x + o.w && fy >= o.y && fy < o.y + o.h);
    },
    touching(t, ref) {
      if (isRef(ref)) return membersOf(ref).find((o) => o !== t && overlap(t, o)) || null;
      const o = thingOf(ref, 'touching');
      return o !== t && o.alive && overlap(t, o) ? o : null;
    },
    touching_tile: (t, type) => touchingTile(t.x, t.y, t.w, t.h, type),
    destroy: (t, target) => kill(target === undefined ? t : thingOf(target, 'destroy')),
    spawn(ref, x = 0, y = 0) {
      if (!(ref instanceof ObjRef)) throw rt(`spawn needs an object name, like spawn(Coin, 10, 20)`);
      const sp = G.spriteNow(ref.def.sprite);
      if (!sp && ref.def.sprite) G.sprite(ref.def.sprite);
      const t = makeThing(ref.def, num(x, 'spawn’s x'), num(y, 'spawn’s y'), sp && !sp.missing ? sp.w : 16, sp && !sp.missing ? sp.h : 16, false);
      world.things.push(t);
      start(t);
      return t;
    },
    camera_shake(amount, secs) {
      const a = Math.max(0, num(amount, 'camera_shake’s strength')), d = Math.max(0.01, secs === undefined ? 0.3 : num(secs, 'camera_shake’s seconds'));
      world.shake = { amp: a, left: d, total: d };
    },
    camera_look_at(a, b) {
      if (b === undefined) { const o = thingOf(a, 'camera_look_at'); world.camOver = Object.assign(world.camOver || {}, { follow: o, x: null, y: null }); }
      else world.camOver = Object.assign(world.camOver || {}, { follow: null, x: num(a, 'camera_look_at’s x'), y: num(b, 'camera_look_at’s y') });
    },
    camera_zoom(z) {
      const v = num(z, 'camera_zoom');
      if (v <= 0) throw rt('camera_zoom needs a number above 0: 1 is normal, 2 is twice as close');
      world.camOver = Object.assign(world.camOver || {}, { zoom: v });
    },
    camera_reset() { world.camOver = null; },
    count: (ref) => (isRef(ref) ? membersOf(ref).length : (() => { throw rt('count needs an object name, like count(Enemy)'); })()),
    all: (ref) => (isRef(ref) ? membersOf(ref).slice() : (() => { throw rt('all needs an object name, like all(Enemy)'); })()),
    nearest(t, ref) {
      if (!isRef(ref)) throw rt('nearest needs an object name, like nearest(Enemy)');
      let best = null, bd = Infinity;
      for (const o of membersOf(ref)) { if (o === t) continue; const d = Math.hypot(centerX(o) - centerX(t), centerY(o) - centerY(t)); if (d < bd) { bd = d; best = o; } }
      return best;
    },
    distance_to(t, ref) { const o = thingOf(ref, 'distance_to'); return Math.hypot(centerX(o) - centerX(t), centerY(o) - centerY(t)); },
    angle_to(t, ref) { const o = thingOf(ref, 'angle_to'); return (Math.atan2(centerY(o) - centerY(t), centerX(o) - centerX(t)) * 180) / Math.PI; },
    set_sprite(t, name) {
      const m = (DB.index[G.pid] || []).find((a) => a.kind === 'sprite' && a.name.toLowerCase() === String(name).toLowerCase());
      if (!m) throw rt(`There’s no sprite called "${name}" in your Nest Library`);
      if (t.sprite !== m.id) { t.sprite = m.id; G.sprite(m.id); }
    },
    burst(t, name, x, y) {
      const fx = effectNamed(name);
      if (x === undefined) PN.fx.spawn(layer(t).parts, fx, t.x, t.y, t.w, t.h, null, { ui: t.ui });
      else PN.fx.spawn(layer(t).parts, fx, num(x, 'burst’s x'), num(y === undefined ? 0 : y, 'burst’s y'), 0, 0, null, { ui: t.ui });
    },
    start_particles(t, name) {
      const fx = effectNamed(name);
      t.emit = (t.emit || []).filter((e) => e.fx !== fx);
      t.emit.push({ fx, acc: 1 }); // the first one comes right away
    },
    stop_particles(t, name) {
      if (name === undefined) { t.emit = []; return; }
      const fx = effectNamed(name);
      t.emit = (t.emit || []).filter((e) => e.fx !== fx);
    },
    play_animation(t, name, loop) {
      const m = spriteAsset(name);
      if (loop === undefined) loop = m.loop !== false; // a puppet's jump or attack plays once unless you say otherwise
      if (!t.animSpeed) t.animSpeed = 1; // a still object starts moving
      // a loop that's already playing keeps going (so calling it every frame is fine);
      // playing once always starts over, so every click replays it
      if (loop && t.sprite === m.id && t.animLoop) return;
      t.sprite = m.id; G.sprite(m.id);
      t.animT = 0; t.animLoop = !!loop;
    },
    go_to(room) {
      const id = roomOf(room, 'go_to');
      world.leaving = true;
      setTimeout(() => P.active && enter(id), 0);
    },
    restart_room() { world.leaving = true; setTimeout(() => P.restart(), 0); },
    open_screen(room) { openScreen(roomOf(room, 'open_screen')); },
    close_screen(t, room) {
      if (room === undefined) { const s = t && t.scr ? t.scr : world.screens[world.screens.length - 1]; if (s) closeScreen(s); return; }
      const id = roomOf(room, 'close_screen');
      const s = world.screens.find((x) => x.room.id === id);
      if (s) closeScreen(s);
    },
    screen_open(room) { const id = roomOf(room, 'screen_open'); return world.screens.some((x) => x.room.id === id); },
    random(a, b) { if (a === undefined) return Math.random(); if (b === undefined) return Math.random() * num(a, 'random'); return num(a, 'random') + Math.random() * (num(b, 'random') - a); },
    random_int(a, b) { a = Math.ceil(num(a, 'random_int')); b = Math.floor(num(b, 'random_int')); return a + Math.floor(Math.random() * (b - a + 1)); },
    choose(...a) { const list = a.length === 1 && Array.isArray(a[0]) ? a[0] : a; return list.length ? list[Math.floor(Math.random() * list.length)] : null; },
    abs: Math.abs, sign: Math.sign, min: (...a) => Math.min(...(a.length === 1 && Array.isArray(a[0]) ? a[0] : a)), max: (...a) => Math.max(...(a.length === 1 && Array.isArray(a[0]) ? a[0] : a)),
    round: Math.round, floor: Math.floor, ceil: Math.ceil, sqrt: Math.sqrt,
    clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)), lerp: (a, b, k) => a + (b - a) * k,
    sin: (d) => Math.sin(rad(d)), cos: (d) => Math.cos(rad(d)),
    len(a) { if (Array.isArray(a) || typeof a === 'string') return a.length; if (a && typeof a === 'object' && !a.__thing) return Object.keys(a).length; throw rt(`len needs a list, text or map, not ${show(a)}`); },
    add(list, v) { if (!Array.isArray(list)) throw rt(`add needs a list first, like add(items, "sword")`); list.push(v); return list; },
    remove(list, v) { if (!Array.isArray(list)) throw rt('remove needs a list first'); const i = list.indexOf(v); if (i >= 0) list.splice(i, 1); return i >= 0; },
    remove_at(list, i) { if (!Array.isArray(list)) throw rt('remove_at needs a list first'); $.idx(list, i); return list.splice(i, 1)[0]; },
    contains(a, v) { if (Array.isArray(a)) return a.includes(v); if (typeof a === 'string') return a.includes(String(v)); if (a && typeof a === 'object' && !a.__thing) return v in a; throw rt(`contains needs a list, text or map, not ${show(a)}`); },
    keys(a) { if (a && typeof a === 'object' && !Array.isArray(a) && !a.__thing) return Object.keys(a); throw rt('keys needs a map'); },
    str: (v) => (v && v.__thing ? v.name : Array.isArray(v) ? JSON.stringify(v) : String(v === null || v === undefined ? 'nothing' : v)),
    num(v) { const n = Number(v); if (!isFinite(n)) throw rt(`${show(v)} isn’t a number`); return n; },
    print(...a) { log(a.map((v) => (typeof v === 'string' ? v : $.f.str(v))).join(' ')); },
    text(v, x, y, opt) {
      let color = '#ffffff', size = 1, align = 'left', width = 0, font = '', edge = '', style = '';
      if (typeof opt === 'string') color = opt;
      else if (opt && typeof opt === 'object' && !Array.isArray(opt) && !opt.__thing) {
        for (const k of Object.keys(opt)) if (!['color', 'size', 'align', 'width', 'font', 'edge', 'style'].includes(k)) throw rt(`text doesn’t know “${k}”: use color, size, align, width, font, style or edge`);
        if (opt.style != null) style = styleOf(opt.style, 'text’s style');
        if (opt.font != null) font = fontName(opt.font, 'text’s font');
        if (opt.edge != null) { edge = String(opt.edge); if (!['none', 'shadow', 'outline'].includes(edge)) throw rt('text’s edge can be "none", "shadow" or "outline"'); }
        if (opt.color != null) color = String(opt.color);
        if (opt.size != null) size = Math.max(0.25, num(opt.size, 'text’s size'));
        if (opt.align != null) { align = String(opt.align); if (!['left', 'center', 'right'].includes(align)) throw rt('text’s align can be "left", "center" or "right"'); }
        if (opt.width != null) width = Math.max(0, num(opt.width, 'text’s width'));
      } else if (opt != null) throw rt('text’s last value is a color like "#ffcc00", or a map like {color: "#ffcc00", size: 2, font: "Pixel"}');
      layer($.who).hudItems.push([typeof v === 'string' ? v : $.f.str(v), num(x, 'text’s x'), num(y, 'text’s y'), color, size, align, width, font, edge, style]);
    },
    text_width(v, size = 1, font) {
      const s = typeof v === 'string' ? v : $.f.str(v), z = num(size, 'text_width’s size');
      const f = fontOf(font == null ? '' : fontName(font, 'text_width’s font'));
      return f.smooth ? measure(s, z) : Math.max(...s.split(/\n/).map((l) => PN.fonts.measure(f, l))) * z;
    },
    flash(color = '#ffffff', seconds = 0.12) { const t = $.who; t.fxFlashColor = String(color); t.fxFlashDur = t.fxFlash = Math.max(0.01, num(seconds, 'flash’s seconds')); },
    set_darkness(amount, color) { world.dark = Math.max(0, Math.min(1, num(amount, 'set_darkness'))); if (color != null) world.darkColor = String(color); },
    screen_effect(name, amount) {
      const k = String(name).toLowerCase(), FX = PN.looks.FX;
      if (!FX[k]) throw rt(`There’s no screen effect called "${name}". Try: ${Object.keys(FX).map((x) => '"' + x + '"').join(', ')}`);
      screenFx[k] = Math.max(FX[k][2], Math.min(FX[k][3], num(amount, 'screen_effect’s amount')));
    },
    screen_effects_off() { screenFx = {}; },
    set_font(name) { gameFont = fontName(name, 'set_font'); fontOf(gameFont); },
    draw_rect(x, y, w, h, color) { pic(['rect', num(x, 'x'), num(y, 'y'), num(w, 'width'), num(h, 'height'), col(color)]); },
    draw_border(x, y, w, h, color, thick = 1) { pic(['border', num(x, 'x'), num(y, 'y'), num(w, 'width'), num(h, 'height'), col(color), Math.max(1, Math.round(num(thick, 'thickness')))]); },
    draw_line(x1, y1, x2, y2, color) { pic(['line', num(x1, 'x'), num(y1, 'y'), num(x2, 'x'), num(y2, 'y'), col(color)]); },
    draw_circle(x, y, r, color) { pic(['circle', num(x, 'x'), num(y, 'y'), Math.max(0, num(r, 'radius')), col(color)]); },
    draw_bar(x, y, w, h, value, max, color = '#7bd36b', back = '#1b1626') {
      const k = Math.max(0, Math.min(1, num(value, 'draw_bar’s value') / (num(max, 'draw_bar’s max') || 1)));
      pic(['rect', num(x, 'x'), num(y, 'y'), num(w, 'width'), num(h, 'height'), col(back)]);
      pic(['rect', x, y, w * k, h, col(color)]);
    },
    draw_sprite(name, x, y, frame = 0) { const m = spriteAsset(name); pic(['sprite', m.id, num(x, 'x'), num(y, 'y'), Math.floor(num(frame, 'frame'))]); },
    play_sound(name) {
      const m = audioAsset('sfx', name);
      if (!m) throw rt(`There’s no sound called "${name}" in your Nest Library`);
      const c = PN.audio.ctx();
      const playIt = (r) => { if (!P.active) return; const s = c.createBufferSource(); s.buffer = r.buf; s.connect(c.destination); s.start(); };
      const r = sounds[m.id];
      if (r && !(r instanceof Promise)) playIt(r);
      else loadAudio(m).then(playIt);
    },
    play_music(name) {
      const m = audioAsset('music', name);
      if (!m) throw rt(`There’s no song called "${name}" in your Nest Library`);
      if (music && music.id === m.id) return; // already playing: keep going (so each room can ask for it)
      stopMusic();
      const mine = (music = { id: m.id, name: m.name, src: null });
      loadAudio(m).then((r) => {
        if (music !== mine || !P.active) return;
        const c = PN.audio.ctx(), s = c.createBufferSource();
        s.buffer = r.buf;
        s.loop = true; s.loopStart = r.start; s.loopEnd = r.start + r.length;
        s.connect(c.destination);
        s.start();
        mine.src = s;
      });
    },
    stop_music() { stopMusic(); },
    save_data(k, v) { save.data[saveKey(k, 'save_data')] = saveable(v, 'save_data'); saveSoon(); },
    load_data(k, def = null) { k = saveKey(k, 'load_data'); return k in save.data ? saveable(save.data[k], 'load_data') : def; },
    delete_data(k) {
      if (k === undefined) { if (Object.keys(save.data).length) { save.data = {}; saveSoon(); } return; }
      k = saveKey(k, 'delete_data');
      if (k in save.data) { delete save.data[k]; saveSoon(); }
    },
    read_data(name) { return tableOf(name, 'read_data').rows.map((r) => Object.assign({}, r)); },
    data_row(name, rowName) {
      const t = tableOf(name, 'data_row'), want = String(rowName).toLowerCase(), r = t.rows.find((x) => String(x.name).toLowerCase() === want);
      if (r) return Object.assign({}, r);
      const guess = L.close(String(rowName), t.rows.map((x) => String(x.name)));
      throw rt(`The table "${t.name}" has no row called "${rowName}".` + (guess ? ` Did you mean "${guess}"?` : ''));
    },
    show: (x) => setShown(x, true),
    hide: (x) => setShown(x, false),
  };
  function roomOf(room, what) {
    const id = room instanceof RoomRef ? room.id : (G.data.rooms.find((r) => r.name.toLowerCase() === String(room).toLowerCase()) || {}).id;
    if (!id) throw rt(`${what} needs a room, like ${what}(Pause_Menu), but there’s no room called ${show(room)}`);
    return id;
  }
  // ---------------- screens: other rooms shown on top (pause menus, inventories, dialogue) ----------------
  /** Where a thing's drawings, text and particles go: its screen, or the room. */
  const layer = (t) => (t && t.scr && world.screens.includes(t.scr) ? t.scr : world);
  function openScreen(id) {
    if (world.screens.some((s) => s.room.id === id)) return; // already showing
    if (id === world.room.id) throw rt('open_screen shows a different room on top of this one: use restart_room() to start this one over');
    const r = G.rooms[id];
    if (!r) { G.room(id).then((rr) => { if (rr && world && P.active) openScreen(id); }); return; }
    const c = r.camera, base = world.cam;
    const s = {
      room: r, parts: [], draws: [], hudItems: [], focus: null,
      pause: r.pause !== false, dim: r.dim == null ? 0.5 : r.dim,
      ox: Math.round((base.w - c.w) / 2) - c.x, oy: Math.round((base.h - c.h) / 2) - c.y, // its camera box sits in the middle of the screen
    };
    world.screens.push(s);
    world.navOn = world.navOn || false;
    const made = [];
    for (const i of r.inst) {
      const o = G.object(i.obj);
      if (!o) continue;
      const t = makeThing(o, i.x + s.ox, i.y + s.oy, i.w, i.h, i.flip);
      t.ui = true; t.scr = s; // everything on a screen stays put on the screen
      world.things.push(t); made.push(t);
    }
    for (const t of made) start(t);
  }
  function closeScreen(s) {
    const i = world.screens.indexOf(s);
    if (i < 0) return;
    world.screens.splice(i, 1);
    for (const t of world.things) if (t.scr === s) kill(t);
    world.afters = world.afters.filter((a) => a.t.scr !== s);
    if (world.focus && world.focus.scr === s) world.focus = null;
  }
  /** The lowest layer that still runs: 0 is the room, 1 the first screen … A screen that pauses stops everything under it. */
  function lowestActive() { let m = 0; world.screens.forEach((s, i) => { if (s.pause) m = i + 1; }); return m; }
  function effectNamed(name) {
    const fx = G.effectNamed(name);
    if (!fx) throw rt(`There’s no particle effect called "${name}". Make one in the explorer: + then New particle effect`);
    return PN.fx.fix(fx);
  }
  const spriteFor = (id) => { const s = G.spriteNow(id); return s && !s.missing ? s : null; };
  function spriteAsset(name) {
    const m = (DB.index[G.pid] || []).find((a) => a.kind === 'sprite' && a.name.toLowerCase() === String(name).toLowerCase());
    if (!m) throw rt(`There’s no sprite called "${name}" in your Nest Library`);
    return m;
  }
  const col = (c) => (c == null ? '#ffffff' : String(c));
  function pic(p) { const l = layer($.who); if (l.draws.length < 20000) l.draws.push(p); }
  /** Width of some text in game pixels (the same font the screen text uses). */
  let measureCtx = null;
  function measure(s, size) {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    measureCtx.font = `800 ${80 * size}px ${getComputedStyle(document.body).fontFamily}`;
    return Math.round(Math.max(...String(s).split('\n').map((l) => measureCtx.measureText(l).width)) / 10);
  }
  function log(s) {
    logLines.push(s);
    if (logLines.length > 6) logLines.shift();
    if (logBox) { logBox.textContent = logLines.join('\n'); logBox.style.display = ''; }
  }
  P.log = logLines;

  // ---------------- one step of the game ----------------
  function tick(dt) {
    const w = world;
    if (!w || loading || w.error || w.leaving) { pressed.clear(); released.clear(); mouse.clicked = false; return; }
    $.loops = 0;
    pollPads();
    if (w.dead) { w.dead -= dt; if (w.dead <= 0) P.restart(); pressed.clear(); released.clear(); return; }
    // screens on top can pause what's under them: paused things keep their last drawings and wait
    if (w.screens.length && w.things.some((t) => t.scr && !w.screens.includes(t.scr))) w.things = w.things.filter((t) => !t.scr || w.screens.includes(t.scr));
    const low = lowestActive(), roomOn = low === 0;
    const liveScr = new Set(w.screens.slice(Math.max(0, low - 1)));
    const on = (t) => (t.scr ? liveScr.has(t.scr) : roomOn);
    if (roomOn) { w.t += dt; w.hudItems = []; w.draws = []; }
    for (const sc of liveScr) { sc.hudItems = []; sc.draws = []; }
    const all = w.things.slice(), list = all.filter(on);
    for (const t of list) { if (t.animSpeed) t.animT += dt * t.animSpeed; if (t.flash > 0) t.flash -= dt; if (t.fxFlash > 0) t.fxFlash -= dt; }
    // particles: move the ones flying, and let start_particles keep adding more
    if (roomOn) PN.fx.update(w.parts, dt);
    for (const sc of liveScr) PN.fx.update(sc.parts, dt);
    for (const t of list) {
      if (!t.alive || !t.emit || !t.emit.length) continue;
      for (const e of t.emit) {
        e.acc += (e.fx.rate || 0) * dt;
        const n = Math.floor(e.acc);
        if (n > 0) { e.acc -= n; PN.fx.spawn(layer(t).parts, e.fx, t.x, t.y, t.w, t.h, n, { ui: t.ui }); }
      }
    }
    // keys
    for (const t of list) {
      if (!t.alive || !t.s || !t.s.key.length) continue;
      for (const [how, k, fn] of t.s.key) {
        const codes = codesOf(k);
        const yes = how === 'pressed' ? codes.some((c) => pressed.has(c)) : how === 'released' ? codes.some((c) => released.has(c)) : codes.some((c) => keys.has(c));
        if (yes) run(t, fn);
      }
    }
    // which things the mouse is over (screen things use screen spots); paused things don't notice the mouse
    const under = (t) => { const k = t.scr ? w.cam.zoom : 1, mx = t.ui ? (mouse.x - w.cam.x) * k : mouse.x, my = t.ui ? (mouse.y - w.cam.y) * k : mouse.y; /* screens are drawn at zoom 1 */ return t.alive && t.visible && mx >= t.x && mx < t.x + t.w && my >= t.y && my < t.y + t.h; };
    for (const t of all) { t.hovered = on(t) && under(t); t.pressed = t.hovered && mouse.down && t.enabled; }
    if (mouse.moved) { mouse.moved = false; w.navOn = false; }
    // top-most first: the highest screen, then on-screen things, then the room
    const order = (t) => (t.scr ? 2 + w.screens.indexOf(t.scr) : t.ui ? 1 : 0);
    const topFirst = list.slice().reverse().sort((a, b) => order(b) - order(a));
    navigate(topFirst);
    // clicks: the top-most object under the mouse that listens
    if (mouse.clicked) {
      const hit = topFirst.find((t) => t.hovered && t.enabled && t.s && t.s.clicked.length);
      if (hit) for (const fn of hit.s.clicked) run(hit, fn);
    }
    // every frame
    for (const t of list) if (t.alive && t.s) for (const fn of t.s.frame) run(t, fn);
    // timers
    for (const t of list) {
      if (!t.alive) continue;
      for (const e of t.every) { e.left -= dt; if (e.left <= 0) { e.left += e.secs; run(t, e.fn); } }
    }
    if (w.afters.length) {
      const due = [];
      w.afters = w.afters.filter((a) => { if (!a.t.alive) return false; if (!on(a.t)) return true; a.left -= dt; if (a.left <= 0) { due.push(a); return false; } return true; });
      for (const a of due) run(a.t, a.fn);
    }
    if (w.error || w.leaving) return endTick();
    if (roomOn) {
      for (const t of w.things) if (!t.scr && t.alive && t.y > w.room.h + 64) { if (t.player) return die(); kill(t); } // fell out of the room
      if (w.room.camera.template === 'auto') pushByAutoCamera();
    }
    // touch events: once, when two things start touching (that one is "other")
    for (const t of w.things) {
      if (!t.alive || !t.s || !t.s.touch.length || !on(t)) continue;
      const now = new Set();
      for (const [oid, fn] of t.s.touch) {
        // an object: just its copies (from the index); a folder ("g:…"): everything, in room order
        for (const o of oid.charCodeAt(0) === 103 && oid.charCodeAt(1) === 58 ? w.things : index().by.get(oid) || NONE) {
          if (o === t || !o.alive || !matches(o, oid) || !overlap(t, o)) continue;
          now.add(o);
          if (!t.touching.has(o)) run(t, fn, o);
          if (!t.alive) break;
        }
      }
      t.touching = now;
    }
    // the simple switches: hazards, Deadly, Disappears when touched, Door
    if (roomOn) for (const p of w.things) {
      if (!p.player || !p.alive || p.scr) continue;
      if (touchingTile(p.x + 1, p.y + 1, p.w - 2, p.h - 2, 'hazard')) return die();
      for (const o of w.things) {
        if (o === p || !o.alive || !overlap(p, o)) continue;
        if (o.b.deadly) return die();
        if (o.b.pickup) kill(o);
        if (o.b.door && o.b.door.room && G.data.rooms.some((m) => m.id === o.b.door.room)) { $.f.go_to(new RoomRef(o.b.door.room, '')); return endTick(); }
      }
    }
    if (w.things.some((t) => !t.alive)) w.things = w.things.filter((t) => t.alive);
    if (roomOn) camera(dt, false);
    endTick();
  }
  // ---------------- menus with the keyboard or a controller ----------------
  /** Arrow keys / d-pad / stick pick a button on the top screen; Enter, Space or the A button clicks it. */
  const isButton = (t) => t.alive && t.visible && t.enabled && t.s && t.s.clicked.length;
  function navigate(topFirst) {
    const w = world;
    for (const t of topFirst) t.focused = false;
    // the top layer that's running: the highest screen, or the room when it has UI-kit Buttons and no player (arrows move a player)
    const topScr = w.screens.length ? w.screens[w.screens.length - 1] : null;
    if (topScr ? topScr.room.nav === false : (w.room.nav === false || (w.room.nav !== true && (w.things.some((t) => t.player && t.alive) || !w.things.some((t) => t.alive && !t.scr && t.def && t.def.kit === 'button'))))) return;
    const btns = topFirst.filter((t) => t.scr === topScr && isButton(t));
    if (!btns.length) return;
    const hit = (name) => codesOf(name).some((c) => pressed.has(c));
    const dir = hit('up') ? [0, -1] : hit('down') ? [0, 1] : hit('left') ? [-1, 0] : hit('right') ? [1, 0] : null;
    let f = btns.includes(w.focus) ? w.focus : null;
    const hov = btns.find((t) => t.hovered);
    if (hov && !w.navOn) f = hov; // the mouse picks too, so the keys carry on from there
    if (dir) {
      if (!w.navOn || !f) f = f || btns.slice().sort((a, b) => a.y - b.y || a.x - b.x)[0];
      else {
        let best = null, bs = Infinity;
        const fx = centerX(f), fy = centerY(f);
        for (const c of btns) {
          if (c === f) continue;
          const dx = centerX(c) - fx, dy = centerY(c) - fy, along = dx * dir[0] + dy * dir[1], side = Math.abs(dx * dir[1] + dy * dir[0]);
          if (along <= 1) continue;
          const sc = along + side * 2;
          if (sc < bs) { bs = sc; best = c; }
        }
        if (best) f = best;
      }
      w.navOn = true;
    }
    w.focus = f;
    if (f && w.navOn) {
      f.focused = true;
      if (hit('enter') || hit('space') || hit('pad_a')) { f.flash = 0.12; for (const fn of f.s.clicked) run(f, fn); }
    }
  }
  function endTick() { pressed.clear(); released.clear(); mouse.clicked = false; }
  function die() { world.dead = 0.6; endTick(); }
  function pushByAutoCamera() {
    for (const p of world.things) {
      if (!p.player || !p.alive || p.x >= world.cam.x) continue;
      const before = p.x;
      move(p, world.cam.x - p.x, 0);
      if (p.x < world.cam.x - 1 && p.x === before) return die(); // squashed against a wall
    }
  }

  // ---------------- camera ----------------
  function camera(dt, snap) {
    const w = world, r = w.room, c = r.camera, cam = w.cam;
    const alive = w.things.filter((t) => t.alive);
    const players = alive.filter((t) => t.player);
    const target = (c.follow && alive.find((t) => t.obj === c.follow)) || players[0];
    const cx = target ? target.x + target.w / 2 : c.x + c.w / 2, cy = target ? target.y + target.h / 2 : c.y + c.h / 2;
    const zone = target && r.zones.find((z) => cx >= z.x && cx < z.x + z.w && cy >= z.y && cy < z.y + z.h);
    let zoom = zone && zone.mode === 'zoom' ? zone.zoom || 1 : 1;
    let fx = cx, fy = cy;
    if (c.template === 'fighting' && players.length > 1) {
      const x0 = Math.min(...players.map((p) => p.x)), x1 = Math.max(...players.map((p) => p.x + p.w));
      const y0 = Math.min(...players.map((p) => p.y)), y1 = Math.max(...players.map((p) => p.y + p.h));
      fx = (x0 + x1) / 2; fy = (y0 + y1) / 2;
      zoom = Math.max(0.5, Math.min(zoom, c.w / (x1 - x0 + 96), c.h / (y1 - y0 + 64)));
    }
    const ov = w.camOver; // camera_look_at / camera_zoom from a script (a cutscene), until camera_reset()
    let looking = false;
    if (ov) {
      if (ov.zoom != null) zoom = ov.zoom;
      if (ov.follow && ov.follow.alive) { fx = ov.follow.x + ov.follow.w / 2; fy = ov.follow.y + ov.follow.h / 2; looking = true; }
      else if (ov.x != null) { fx = ov.x; fy = ov.y; looking = true; }
    }
    const vw = c.w / zoom, vh = c.h / zoom;
    let x, y, instant = snap;
    switch (c.template) {
      case 'side': x = fx - vw / 2 + (target ? (target.flip ? -1 : 1) * vw * 0.12 : 0); y = fy - vh / 2; break;
      case 'topdown': case 'fighting': x = fx - vw / 2; y = fy - vh / 2; break;
      case 'screens': x = Math.floor(fx / c.w) * c.w; y = Math.floor(fy / c.h) * c.h; instant = true; break;
      case 'auto': w.autoX += (c.speed || 40) * dt; x = c.x + w.autoX; y = c.y; instant = true; break;
      default: x = c.x + (c.w - vw) / 2; y = c.y + (c.h - vh) / 2; instant = true;
    }
    if (zone && zone.mode === 'fixed') { x = zone.x + (zone.w - vw) / 2; y = zone.y + (zone.h - vh) / 2; }
    if (zone && zone.mode === 'lock') { x = fit(x, zone.x, zone.w, vw); y = fit(y, zone.y, zone.h, vh); }
    if (looking) { x = fx - vw / 2; y = fy - vh / 2; instant = snap; }
    x = fit(x, 0, r.w, vw); y = fit(y, 0, r.h, vh);
    const k = instant ? 1 : Math.min(1, dt * 8);
    cam.zoom += (zoom - cam.zoom) * (snap ? 1 : Math.min(1, dt * 5));
    cam.x += (x - cam.x) * k; cam.y += (y - cam.y) * k;
    if (Math.abs(cam.zoom - zoom) < 0.002) cam.zoom = zoom;
    cam.w = c.w; cam.h = c.h;
    shakeStep(dt);
  }
  /** camera_shake: a little random push each frame, fading out. */
  function shakeStep(dt) {
    const w = world, s = w.shake;
    if (!s || dt <= 0) return;
    s.left -= dt;
    if (s.left <= 0) { w.shake = null; w.shakeX = w.shakeY = 0; return; }
    const a = s.amp * (s.left / s.total);
    w.shakeX = Math.round((Math.random() * 2 - 1) * a); w.shakeY = Math.round((Math.random() * 2 - 1) * a);
  }
  /** Keep a view of size `size` inside [from, from+len]; centre it if the area is smaller than the view. */
  const fit = (v, from, len, size) => (len <= size ? from + (len - size) / 2 : Math.max(from, Math.min(from + len - size, v)));

  // ---------------- drawing ----------------
  /** One canvas pair per open screen, stacked over the room (pixels below, sharp text above). */
  let layers = [];
  function layerCanvas(i) {
    if (!layers[i]) {
      const c = el('canvas', { class: 'play-cv play-layer' }), h = el('canvas', { class: 'play-hud' });
      root.querySelector('.play-stage').insertBefore(c, root.querySelector('.play-hint'));
      root.querySelector('.play-stage').insertBefore(h, root.querySelector('.play-hint'));
      layers[i] = { cv: c, ctx: c.getContext('2d'), hud: h, hctx: h.getContext('2d') };
      layout();
    }
    return layers[i];
  }
  function dropLayers() { for (const l of layers) if (l) { l.cv.remove(); l.hud.remove(); } layers = []; }
  function render() {
    const w = world;
    if (!w || !ctx) return;
    const cam = w.cam, sx = w.shakeX || 0, sy = w.shakeY || 0;
    cam.x += sx; cam.y += sy; // a shake just moves the camera for this one picture
    try { renderWorld(); } finally { cam.x -= sx; cam.y -= sy; }
    // screen effects: the finished picture goes through one GPU pass (words on top stay sharp)
    const on = PN.looks.active(screenFx);
    if (on && !fxScreen && fxCv) fxScreen = PN.looks.screen(fxCv) || false;
    if (on && fxScreen) { fxScreen.draw(cv, screenFx, w.t); fxCv.style.display = ''; cv.style.opacity = '0'; }
    else if (fxCv && fxCv.style.display !== 'none') { fxCv.style.display = 'none'; cv.style.opacity = ''; }
  }
  /** Things in the order they are drawn: by depth (bigger = in front), otherwise the order they were made. */
  function byDepth(list) {
    let any = false;
    for (let i = 0; i < list.length; i++) if (list[i].depth) { any = true; break; }
    if (!any) return list;
    return list.map((t, i) => [t, i]).sort((a, b) => (a[0].depth - b[0].depth) || (a[1] - b[1])).map((a) => a[0]);
  }
  function renderWorld() {
    const w = world;
    const r = w.room, cam = w.cam, z = cam.zoom;
    if (cv.width !== cam.w || cv.height !== cam.h) { cv.width = cam.w; cv.height = cam.h; layout(); }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, cv.width, cv.height);
    const ox = Math.round(-cam.x * z), oy = Math.round(-cam.y * z);
    ctx.fillStyle = r.bg || '#bfe6ff';
    ctx.fillRect(ox, oy, r.w * z, r.h * z);
    const cs = CH * r.grid, vw = cam.w / z, vh = cam.h / z;
    const backs = (place) => V.drawBacks(ctx, r, place, ox, oy, z, cam.x, cam.y, cam.x, cam.y, vw, vh, w.t);
    backs('back');
    drawTiles(ctx, r, ox, oy, z, cam.x, cam.y, vw, vh);
    backs('middle');
    for (const t of byDepth(w.things)) {
      if (t.ui || t.scr || !t.alive || !t.visible || t.x > cam.x + vw || t.y > cam.y + vh || t.x + t.w < cam.x || t.y + t.h < cam.y) continue;
      drawThing(ctx, t, ox, oy, z);
    }
    if (w.parts.length) PN.fx.draw(ctx, w.parts, ox, oy, z, spriteFor, false); // particles in the room, in front of things
    backs('front'); // foreground pictures: in front of the action, still lit (or darkened) with the room
    if (w.dark > 0) { // a dark room: lights shine through (on-screen things are drawn after, so menus stay bright)
      const lights = [];
      for (const t of w.things) if (t.lightRadius > 0 && t.alive && !t.ui && !t.scr) lights.push({ x: ox + (t.x + t.w / 2) * z, y: oy + (t.y + t.h / 2) * z, r: t.lightRadius * z, color: t.lightColor, flicker: t.lightFlicker, seed: t.lightSeed });
      PN.looks.light(ctx, { dark: w.dark, color: w.darkColor, bands: w.lightBands, lights, time: w.t });
    }
    if (dbg.on) debugOutlines(ctx, ox, oy, z);
    drawPictures(ctx, w.draws); // draw_rect & co: on the screen, behind on-screen things (so panels sit under buttons)
    for (const t of byDepth(w.things)) if (t.ui && !t.scr && t.alive && t.visible) drawThing(ctx, t, 0, 0, z); // on-screen things go on top
    if (w.parts.length) PN.fx.draw(ctx, w.parts, 0, 0, z, spriteFor, true); // particles from on-screen things
    if (w.dead) { ctx.fillStyle = `rgba(255,93,115,${Math.min(0.55, w.dead)})`; ctx.fillRect(0, 0, cv.width, cv.height); }
    drawHud(hud, hctx, w.things.filter((t) => !t.scr), w.hudItems, z);
    // screens on top, each on its own layer
    w.screens.forEach((s, i) => {
      const L = layerCanvas(i), c = L.ctx, sr = s.room;
      if (L.cv.width !== cv.width || L.cv.height !== cv.height) { L.cv.width = cv.width; L.cv.height = cv.height; layout(); }
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.imageSmoothingEnabled = false;
      c.clearRect(0, 0, L.cv.width, L.cv.height);
      if (s.dim > 0) { c.fillStyle = `rgba(20,16,30,${Math.min(1, s.dim)})`; c.fillRect(0, 0, L.cv.width, L.cv.height); }
      const sc = sr.camera;
      c.save(); c.beginPath(); c.rect(s.ox + sc.x, s.oy + sc.y, sc.w, sc.h); c.clip();
      const sb = (place) => V.drawBacks(c, sr, place, s.ox, s.oy, 1, sc.x, sc.y, sc.x, sc.y, sc.w, sc.h, w.t);
      sb('back');
      drawTiles(c, sr, s.ox, s.oy, 1, sc.x, sc.y, sc.w, sc.h); // tiles painted in the screen's camera box
      sb('middle');
      c.restore();
      drawPictures(c, s.draws);
      for (const t of byDepth(w.things)) if (t.scr === s && t.alive && t.visible) drawThing(c, t, 0, 0, 1);
      if (s.parts.length) PN.fx.draw(c, s.parts, 0, 0, 1, spriteFor);
      if (sr.backs && sr.backs.length) { c.save(); c.beginPath(); c.rect(s.ox + sc.x, s.oy + sc.y, sc.w, sc.h); c.clip(); sb('front'); c.restore(); }
      drawHud(L.hud, L.hctx, w.things.filter((t) => t.scr === s), s.hudItems, 1);
    });
    for (let i = w.screens.length; i < layers.length; i++) if (layers[i]) { layers[i].cv.remove(); layers[i].hud.remove(); layers[i] = null; }
    layers.length = w.screens.length;
  }
  function drawTiles(c, r, ox, oy, z, vx, vy, vw, vh) {
    const cs = CH * r.grid;
    const cx0 = Math.max(0, Math.floor(vx / cs)), cy0 = Math.max(0, Math.floor(vy / cs));
    const cx1 = Math.floor((vx + vw) / cs), cy1 = Math.floor((vy + vh) / cs);
    for (const l of r.layers.slice().reverse()) { // top of the list draws in front, like the editor
      if (!l.visible) continue;
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
        const ch = l.chunks[cx + ',' + cy];
        if (ch) c.drawImage(V.tileChunk(r, ch).cv, ox + cx * cs * z, oy + cy * cs * z, cs * z, cs * z);
      }
    }
  }
  /** Which picture of its sprite a thing shows: its animation, or its button state. */
  function frameOf(t, sp) {
    if (!sp || sp.frames.length < 2) return 0;
    if (t.def.anim !== 'states') return t.frame;
    const n = sp.frames.length;
    if (!t.enabled) return n >= 4 ? 3 : 0;
    if ((t.pressed || t.flash > 0) && n >= 3) return 2;
    return t.hovered || t.focused || t.pressed || t.flash > 0 ? 1 : 0;
  }
  P.frameOf = (t) => frameOf(t, G.spriteNow(t.sprite)); // for tests
  function drawThing(c, t, X, Y, z) {
    const sp = G.spriteNow(t.sprite);
    const hb = t.hb;
    const inst = hb ? Object.assign(Object.create(t), { x: t.x - (t.flip ? hb[2] : hb[0]), y: t.y - hb[1], w: t.w + hb[0] + hb[2], h: t.h + hb[1] + hb[3] }) : t;
    const look = PN.looks.of(t);
    if (look && (look.alpha < 1 || look.scale !== 1 || look.tint || look.outline || look.glow || look.flashAmount > 0)) { // see-through, tint, flash, outline, glow, size (and turning)
      const f = frameOf(t, sp);
      PN.looks.draw(c, inst, X, Y, z, look, (cx, x, y) => V.drawInst(cx, world.room, inst, x - inst.x * z, y - inst.y * z, z, 0, f, true));
    } else if (t.angle) { // turned pictures spin around their middle (the box that collides stays upright)
      const mx = inst.x + inst.w / 2, my = inst.y + inst.h / 2;
      c.save();
      c.translate(Math.round(X + mx * z), Math.round(Y + my * z));
      c.rotate((t.angle * Math.PI) / 180);
      V.drawInst(c, world.room, inst, -mx * z, -my * z, z, 0, frameOf(t, sp), true);
      c.restore();
    } else V.drawInst(c, world.room, inst, X, Y, z, 0, frameOf(t, sp), true);
    if (t.focused) focusRing(c, X + inst.x * z, Y + inst.y * z, inst.w * z, inst.h * z);
  }
  /** Little pixel corners around the button the keys have picked; they bounce a bit. */
  function focusRing(c, x, y, w, h) {
    const k = Math.floor(world.t * 4) % 2 ? 2 : 1, L = 4;
    x = Math.round(x) - k - 1; y = Math.round(y) - k - 1; w = Math.round(w) + 2 * k + 2; h = Math.round(h) + 2 * k + 2;
    for (const [col, d] of [['#1b1626', 1], ['#ffd36e', 0]]) {
      c.fillStyle = col;
      const X0 = x + d, Y0 = y + d, X1 = x + w - 1 + d, Y1 = y + h - 1 + d;
      c.fillRect(X0, Y0, L, 1); c.fillRect(X0, Y0, 1, L); c.fillRect(X1 - L + 1, Y0, L, 1); c.fillRect(X1, Y0, 1, L);
      c.fillRect(X0, Y1, L, 1); c.fillRect(X0, Y1 - L + 1, 1, L); c.fillRect(X1 - L + 1, Y1, L, 1); c.fillRect(X1, Y1 - L + 1, 1, L);
    }
  }
  /** Shapes from draw_… commands, in whole screen pixels so they match the pixel art. */
  function drawPictures(ctx, list) {
    const R = Math.round;
    for (const p of list) {
      const k = p[0];
      if (k === 'rect') { ctx.fillStyle = p[5]; ctx.fillRect(R(p[1]), R(p[2]), R(p[3]), R(p[4])); }
      else if (k === 'border') {
        const [x, y, w, h, c, b] = [R(p[1]), R(p[2]), R(p[3]), R(p[4]), p[5], p[6]];
        ctx.fillStyle = c;
        ctx.fillRect(x, y, w, b); ctx.fillRect(x, y + h - b, w, b); ctx.fillRect(x, y + b, b, h - 2 * b); ctx.fillRect(x + w - b, y + b, b, h - 2 * b);
      } else if (k === 'line') {
        let x0 = R(p[1]), y0 = R(p[2]);
        const x1 = R(p[3]), y1 = R(p[4]), dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
        let e = dx + dy;
        ctx.fillStyle = p[5];
        for (let n = 0; n < 4000; n++) {
          ctx.fillRect(x0, y0, 1, 1);
          if (x0 === x1 && y0 === y1) break;
          const e2 = 2 * e;
          if (e2 >= dy) { e += dy; x0 += sx; }
          if (e2 <= dx) { e += dx; y0 += sy; }
        }
      } else if (k === 'circle') {
        const cx = p[1], cy = p[2], r = p[3];
        ctx.fillStyle = p[4];
        for (let y = -Math.ceil(r); y <= Math.ceil(r); y++) {
          const half = Math.sqrt(Math.max(0, r * r - (y + 0.5) * (y + 0.5)));
          if (half > 0) ctx.fillRect(R(cx - half), R(cy + y), R(cx + half) - R(cx - half), 1);
        }
      } else if (k === 'sprite') {
        const sp = G.spriteNow(p[1]);
        if (sp && !sp.missing && sp.frames.length) ctx.drawImage(sp.frames[((p[4] % sp.frames.length) + sp.frames.length) % sp.frames.length], R(p[2]), R(p[3]));
      }
    }
  }
  /** Text from scripts, drawn sharp at screen resolution on top of the game. */
  function drawHud(hud, hctx, things, items, zoom) {
    if (!hud) return;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
    if (hud.width !== W || hud.height !== H) { hud.width = W; hud.height = H; }
    hctx.setTransform(1, 0, 0, 1, 0, 0);
    hctx.clearRect(0, 0, W, H);
    const labels = things.filter((t) => t.alive && t.visible && t.label !== '' && t.label != null);
    if (!items.length && !labels.length) return;
    const k = (cv.clientWidth / cv.width) * dpr, cam = world.cam, z = zoom || cam.zoom;
    const px = (size) => Math.max(10 * size, Math.round(8 * k * size)); // Smooth letters: never too small to read
    const lw = Math.max(2, k * 1.5), F = PN.fonts;
    // text on things (labels, buttons, text boxes)
    for (const t of labels) {
      const kit = t.def.kit, al = (kit === 'label' || kit === 'text') ? (t.def.align || 'left') : 'center'; // a Label's words start at its left edge, so changing numbers don't wobble
      const X = ((t.ui ? t.x : t.x - cam.x) + (al === 'left' ? 1 : al === 'right' ? t.w - 1 : t.w / 2)) * z * k, Y = ((t.ui ? t.y : t.y - cam.y) + t.h / 2 + ((t.pressed || t.flash > 0) && kit === 'button' && !t.sprite ? 1 : 0)) * z * k;
      const s = typeof t.label === 'string' ? t.label : $.f.str(t.label);
      const pf = fontOf(t.labelFont), color = t.labelColor || '#ffffff', size = t.labelSize || 1;
      hctx.globalAlpha = t.enabled ? 1 : 0.6;
      if (!pf.smooth) F.draw(hctx, pf, s, X, Y, size * z * k, color, { align: al, valign: 'middle', style: t.labelStyle }); // a pixel font: drawn letter by letter, sharp
      else {
        const ls = s.split('\n'), p = px(size), lh = 10 * k * size;
        hctx.textAlign = al; hctx.textBaseline = 'middle';
        ls.forEach((ln, i) => F.smoothLine(hctx, ln, X, Y + (i - (ls.length - 1) / 2) * lh, p, color, t.labelStyle, lw));
      }
      hctx.globalAlpha = 1;
    }
    hctx.textAlign = 'left';
    hctx.textBaseline = 'top';
    for (const [s, x, y, color, size = 1, align = 'left', width = 0, fname = '', edge = '', style = ''] of items) {
      const pf = fontOf(fname);
      if (!pf.smooth) { F.draw(hctx, pf, s, x * k, y * k, size * k, color, { align, width: width * k, edge: edge || undefined, style }); continue; }
      hctx.font = F.smoothFont(px(size), style);
      hctx.textAlign = align; hctx.textBaseline = 'top';
      let lines = s.split('\n');
      if (width > 0) { // wrap long lines at spaces so they fit in width
        const max = width * k, out = [];
        for (const ln of lines) {
          let cur = '';
          for (const word of ln.split(' ')) {
            const tryIt = cur ? cur + ' ' + word : word;
            if (cur && hctx.measureText(tryIt).width > max) { out.push(cur); cur = word; } else cur = tryIt;
          }
          out.push(cur);
        }
        lines = out;
      }
      lines.forEach((ln, i) => F.smoothLine(hctx, ln, x * k, y * k + i * 10 * k * size, px(size), color, style, lw));
    }
    hctx.textAlign = 'left';
  }
  /** Show the game as big as fits, in whole-pixel steps so the pixel art stays crisp. */
  function layout() {
    if (!root || !cv) return;
    const box = root.querySelector('.play-stage').getBoundingClientRect();
    const fitS = Math.min(box.width / cv.width, box.height / cv.height);
    scale = fitS >= 1 ? Math.floor(fitS) : fitS;
    for (const c of [cv, hud, fxCv, ...layers.filter(Boolean).flatMap((l) => [l.cv, l.hud])]) { c.style.width = Math.floor(cv.width * scale) + 'px'; c.style.height = Math.floor(cv.height * scale) + 'px'; }
  }
  function mouseAt(e) {
    if (!world || !cv) return;
    if (e.type === 'mousemove' && (e.movementX || e.movementY)) mouse.moved = true;
    const r = cv.getBoundingClientRect(), z = world.cam.zoom;
    mouse.x = ((e.clientX - r.left) / (r.width / cv.width)) / z + world.cam.x;
    mouse.y = ((e.clientY - r.top) / (r.height / cv.height)) / z + world.cam.y;
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000); // after a pause, don't try to catch up for ages
    last = now;
    acc += dt;
    let n = 0;
    const t0 = performance.now();
    if (dbg.paused) acc = 0;
    else while (acc >= STEP && n++ < 6) { tick(STEP); acc -= STEP; prof.ticks++; }
    if (acc > STEP) acc = 0;
    const t1 = performance.now();
    render();
    prof.tickMs += t1 - t0; prof.renderMs += performance.now() - t1; prof.frames++;
    if (dbg.on && now - dbg.last > 120) { dbg.last = now; debugRefresh(); }
    if (now - prof.since > 500) showStats(now);
  }
  /** Tests: run the game for n steps without waiting for the screen. */
  P.step = (n = 1) => {
    const t0 = performance.now();
    for (let i = 0; i < n; i++) { tick(STEP); prof.ticks++; }
    const t1 = performance.now();
    render();
    prof.tickMs += t1 - t0; prof.renderMs += performance.now() - t1; prof.frames++;
  };

  // ---------------- the profiler overlay ----------------
  function resetStats(now) { prof.checks = 0; prof.scripts.clear(); prof.tickMs = prof.renderMs = 0; prof.ticks = prof.frames = 0; prof.since = now; }
  /** Numbers about the last half second of play (also used by tests). */
  P.stats = function (now = performance.now()) {
    const secs = Math.max(0.001, (now - prof.since) / 1000), ticks = Math.max(1, prof.ticks), frames = Math.max(1, prof.frames);
    const alive = world ? world.things.filter((t) => t.alive) : [];
    const slow = [...prof.scripts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, ms]) => ({ name, ms: ms / ticks }));
    const mem = performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null;
    return {
      fps: prof.frames / secs, frameMs: (prof.tickMs + prof.renderMs) / frames, tickMs: prof.tickMs / ticks, renderMs: prof.renderMs / frames,
      objects: alive.length, onScreen: alive.filter((t) => t.ui).length, checks: Math.round(prof.checks / ticks),
      drawn: world ? world.draws.length + world.hudItems.length : 0, particles: world ? world.parts.length : 0, slow, memoryMB: mem,
    };
  };
  function showStats(now) {
    prof.last = P.stats(now);
    if (prof.on && prof.box) {
      const s = prof.last, f = (n, d = 1) => (n == null ? '–' : n.toFixed(d));
      const bad = s.frameMs > 16.7, warn = s.frameMs > 10;
      prof.box.innerHTML = '';
      const row = (k, v, cls) => el('div', { class: 'ps-row' + (cls ? ' ' + cls : '') }, el('span', null, k), el('b', null, v));
      const bar = el('div', { class: 'ps-bar' }, el('i', { style: { width: Math.min(100, (s.frameMs / 16.7) * 100) + '%' }, class: bad ? 'bad' : warn ? 'warn' : '' }));
      prof.box.append(
        el('div', { class: 'ps-title' }, 'Stats', el('span', null, 'F3')),
        row('FPS', f(s.fps, 0), s.fps < 55 ? 'bad' : ''),
        row('Frame', f(s.frameMs, 2) + ' ms', bad ? 'bad' : ''), bar,
        row('Scripts + moving', f(s.tickMs, 2) + ' ms'),
        row('Drawing', f(s.renderMs, 2) + ' ms'),
        row('Objects', s.objects + (s.onScreen ? ` (${s.onScreen} UI)` : '')),
        row('Collision checks', String(s.checks)),
        row('Draw commands', String(s.drawn)),
        row('Particles', String(s.particles)),
        s.memoryMB != null ? row('Memory', f(s.memoryMB, 0) + ' MB') : null,
        s.slow.length ? el('div', { class: 'ps-sub' }, 'Slowest scripts (per frame)') : null,
        ...s.slow.map((x) => row(x.name, f(x.ms, 3) + ' ms')));
    }
    resetStats(now);
  }
  function setStats(on) {
    prof.on = on;
    try { localStorage.setItem('pixelnest.stats', on ? '1' : '0'); } catch (e) { /* ignore */ }
    if (prof.box) prof.box.style.display = on ? '' : 'none';
    if (root) { const b = root.querySelector('.play-stats-btn'); if (b) b.classList.toggle('on', on); }
    resetStats(performance.now());
  }
  P.toggleStats = () => setStats(!prof.on);
  P.lastStats = () => prof.last; // the numbers the overlay showed last

  // ---------------- compile every script before playing ----------------
  P.compileAll = function () {
    const cx = L.context(G.data, DB.index[G.pid] || []), errors = [];
    mods = {};
    for (const o of G.data.objects) {
      if (!(o.script || '').trim()) continue;
      const r = L.compile(o.script, cx, o.id);
      if (!r.ok) { errors.push({ obj: o.id, name: o.name, ...r.errors[0] }); continue; }
      try { mods[o.id] = L.load(r.js); } catch (e) { errors.push({ obj: o.id, name: o.name, line: 1, col: 1, msg: 'This script could not be prepared: ' + e.message }); }
    }
    $.O = {}; $.R = {}; $.Gp = {};
    for (const o of G.data.objects) $.O[o.id] = new ObjRef(o);
    for (const f of G.data.folders || []) { // a folder counts everything inside it, folders within folders too
      const fids = new Set([f.id]);
      for (let grew = true; grew; ) { grew = false; for (const d of G.data.folders) if (d.parent && fids.has(d.parent) && !fids.has(d.id)) { fids.add(d.id); grew = true; } }
      $.Gp[f.id] = new GroupRef(f, new Set(G.data.objects.filter((o) => fids.has(o.parent)).map((o) => o.id)));
    }
    for (const r of G.data.rooms) $.R[r.id] = new RoomRef(r.id, r.name);
    return errors;
  };

  // ---------------- start / stop ----------------
  function onKey(e) {
    if (!P.active) return;
    if (e.ctrlKey || e.metaKey || e.altKey) { if (e.type === 'keydown' && e.key === 'Tab' && !P.player) stop(); return; }
    if (e.type === 'keydown' && P.player) P.key(e.code, true); // an exported game: Esc, F3, F4, F5 are the game's keys, not the editor's
    else if (e.type === 'keydown') {
      if (e.key === 'F3') { e.preventDefault(); e.stopImmediatePropagation(); setStats(!prof.on); return; }
      if (e.key === 'F4') { e.preventDefault(); e.stopImmediatePropagation(); setDebug(!dbg.on); return; }
      if (e.key === 'Escape' || e.key === 'F5') { e.preventDefault(); e.stopImmediatePropagation(); if (e.key === 'Escape') stop(); else P.restart(); return; }
      P.key(e.code, true);
    } else P.key(e.code, false);
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  const onDown = (e) => {
    if (e.target.tagName !== 'CANVAS') return;
    if (dbg.on && e.button === 2) { mouseAt(e); debugPick(); return; } // right-click while debugging: look inside
    mouseAt(e); mouse.down = true; mouse.clicked = true;
  };
  const onUp = () => { mouse.down = false; };

  P.start = async function (roomId) {
    if (P.active) stop();
    if (!roomId) { PN.ui.toast('Make a room first'); return { errors: [] }; }
    const errors = P.compileAll();
    if (errors.length) return { errors };
    await loadSave(G.pid); // before any script runs, so load_data works even in a global's first value
    snapshotTables();
    $g = {};
    $.gf = {}; // every global fn, shared by all scripts; a mistake inside one points at the script it's written in
    for (const o of G.data.objects) {
      const m = mods[o.id];
      if (!m || !m.gfns) continue;
      for (const [n, f] of Object.entries(m.gfns($, $g))) {
        const where = { obj: o.id, name: o.name };
        $.gf[n] = (...a) => { try { return f(...a); } catch (e) { if (e && typeof e === 'object' && !e.where) e.where = where; throw e; } };
      }
    }
    for (const o of G.data.objects) {
      const m = mods[o.id];
      if (!m) continue;
      try { m.globals($, $g); } catch (e) { return { errors: [{ obj: o.id, name: o.name, line: $.ln, col: 1, msg: e.pn ? e.message : friendlyJs(e) }] }; }
    }
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (PN.ui.hideTip) PN.ui.hideTip();
    P.active = true;
    P.lastError = null;
    clearKeys();
    logLines.length = 0;
    gameFont = G.data.font || 'Smooth'; fontNotes.clear();
    const host = document.getElementById('engineView');
    root = el('div', { class: 'play-view' },
      el('div', { class: 'play-bar' },
        el('span', { class: 'play-dot', html: PN.icon('play', 14) }),
        el('b', { class: 'play-title' }, ''),
        el('span', { class: 'play-keys' }, 'Esc stop · F5 restart · F3 stats'),
        el('div', { class: 'grow' }),
        el('button', { class: 'btn play-debug-btn' + (dbg.on ? ' on' : ''), html: PN.icon('search', 12) + '<span>Debug</span>', 'data-tip': 'Pause, step, and look inside things <kbd>F4</kbd>', onclick: (e) => { e.currentTarget.blur(); setDebug(!dbg.on); } }),
        el('button', { class: 'btn play-stats-btn' + (prof.on ? ' on' : ''), html: PN.icon('clock', 12) + '<span>Stats</span>', 'data-tip': 'Frame time, objects, collision checks and the slowest scripts <kbd>F3</kbd>', onclick: (e) => { e.currentTarget.blur(); setStats(!prof.on); } }),
        el('button', { class: 'btn', html: PN.icon('redo', 12) + '<span>Restart</span>', 'data-tip': 'Start this room over <kbd>F5</kbd>', onclick: (e) => { e.currentTarget.blur(); P.restart(); } }),
        el('button', { class: 'btn primary', html: PN.icon('stop', 12) + '<span>Stop</span>', 'data-tip': 'Back to editing <kbd>Esc</kbd>', onclick: () => stop() })),
      el('div', { class: 'play-stage' }, el('canvas', { class: 'play-cv' }), el('canvas', { class: 'play-fxcv', style: { display: 'none' } }), el('canvas', { class: 'play-hud' }),
        el('div', { class: 'play-hint' }), el('div', { class: 'play-error', style: { display: 'none' } }), el('pre', { class: 'play-log', style: { display: 'none' } }),
        el('div', { class: 'play-stats', style: { display: prof.on ? '' : 'none' } }),
        el('div', { class: 'play-debug', style: { display: 'none' } })));
    root.style.visibility = 'hidden'; // stays hidden (the editor shows through) until the first frame is drawn: no dark flash while loading
    host.append(root);
    titleBox = root.querySelector('.play-title');
    hintBox = root.querySelector('.play-hint');
    errBox = root.querySelector('.play-error');
    logBox = root.querySelector('.play-log');
    prof.box = root.querySelector('.play-stats');
    dbg.box = root.querySelector('.play-debug');
    dbg.on = false; dbg.paused = false; dbg.pick = null;
    resetStats(performance.now());
    cv = root.querySelector('.play-cv');
    fxCv = root.querySelector('.play-fxcv'); fxScreen = null;
    screenFx = Object.assign({}, G.data.fx || {});
    hud = root.querySelector('.play-hud');
    ctx = cv.getContext('2d');
    hctx = hud.getContext('2d');
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    window.addEventListener('blur', clearKeys);
    window.addEventListener('resize', layout);
    const stage = root.querySelector('.play-stage'); // the top layer changes as screens open: listen on what holds them all
    stage.addEventListener('mousedown', onDown);
    stage.addEventListener('contextmenu', (e) => { if (dbg.on) e.preventDefault(); });
    stage.addEventListener('mousemove', mouseAt);
    window.addEventListener('mouseup', onUp);
    const shown = root;
    try {
      await preloadAudio();
      if (!P.active) return { errors: [] };
      await enter(roomId);
      if (!P.active) return { errors: [] };
      layout();
      if (world && !world.error) { tick(STEP); render(); } // one step first, so text() and draw_*() from every-frame are already on the first picture
    } finally { shown.style.visibility = ''; }
    last = performance.now(); acc = 0;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
    return { errors: [] };
  };
  function stop() {
    if (!P.active) return;
    P.active = false;
    cancelAnimationFrame(raf); raf = 0;
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onKey, true);
    window.removeEventListener('blur', clearKeys);
    window.removeEventListener('resize', layout);
    window.removeEventListener('mouseup', onUp);
    clearKeys();
    stopMusic();
    P.flushSave();
    if (root) root.remove();
    fxCv = null; fxScreen = null;
    layers = [];
    root = cv = ctx = hud = hctx = hintBox = titleBox = logBox = errBox = null;
    prof.box = null; dbg.on = dbg.paused = false; dbg.pick = null; dbg.box = dbg.body = dbg.pauseBtn = null;
    world = P.world = $.w = null;
    V.request();
  }
  P.stop = stop;
})();

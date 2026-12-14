'use strict';
/* Pixel Nest — the game itself: rooms, objects, folders, painted tiles, cameras.
   Saved in the project folder:  game.json (explorer, objects, tile settings)
                                 rooms/<id>.json (one file per room: tiles, placed objects, camera)
   Sprites are never copied: objects and tiles point at art from the Nest Library by id. */
(function () {
  const U = PN.util, DB = PN.db;
  const G = (PN.game = { pid: null, data: null, rooms: {}, ready: false });
  const CH = (G.CHUNK = 32); // tiles are stored in 32×32 chunks, so huge worlds stay fast

  // ---------------- presets ----------------
  G.STYLES = {
    platformer: { name: 'Platformer', icon: 'jump', desc: 'Side view with gravity: run and jump', w: 2560, h: 720, camera: 'side', gravity: 900 },
    topdown: { name: 'Top-down', icon: 'controller', desc: 'Seen from above: walk in any direction', w: 1600, h: 1280, camera: 'topdown', gravity: 0 },
    custom: { name: 'Custom', icon: 'sparkle', desc: 'A blank room: you set everything', w: 1280, h: 720, camera: 'fixed', gravity: 0 },
    menu: { name: 'Menu screen', icon: 'ui', desc: 'A title or start menu: one still screen with a Play button', w: 320, h: 180, camera: 'fixed', gravity: 0 },
    popup: { name: 'Pop-up screen', icon: 'screen', desc: 'Pause menus, inventories, dialogue: shows on top of the game with open_screen', w: 320, h: 180, camera: 'fixed', gravity: 0 },
  };
  G.CAMERAS = {
    side: { name: 'Side-scroller', desc: 'Follows the player left and right, with a little look-ahead' },
    topdown: { name: 'Top-down follow', desc: 'Keeps the player in the middle of the screen' },
    screens: { name: 'Screen by screen', desc: 'Jumps one whole screen at a time, like classic adventure games' },
    auto: { name: 'Auto-scroll', desc: 'Moves on its own at a steady speed (runner and shooter levels)' },
    fighting: { name: 'Fighting', desc: 'Keeps two players on screen and zooms to fit them' },
    fixed: { name: 'Fixed', desc: 'Stays still: good for single-screen games and menus' },
  };
  G.CAM_SIZES = [[160, 144, 'Handheld'], [256, 224, 'Retro console'], [320, 180, 'Small (16:9)'], [480, 270, 'Medium (16:9)'], [640, 360, 'Large (16:9)'],
    [960, 540, 'Detailed (16:9)'], [1280, 720, 'HD (16:9)'], [1920, 1080, 'Full HD (16:9)']];
  /** The game's screen size: every room's camera starts at this (a room can still pick its own in Camera). */
  /** A camera spot on a tile line, so rows of tiles meet the top and left of the view cleanly
      (a 180-pixel-high view isn't a whole number of 16-pixel tiles, so its last row shows in part). */
  const onGrid = (v, g) => Math.max(0, Math.floor(v / g) * g);
  G.screenSize = () => (G.data && G.data.screen) || { w: 320, h: 180 };
  /** Make a room at least w × h (whole tiles). Menus grow right and down. Other rooms grow right and up:
      everything in them moves down by whole tiles, so the ground stays at the bottom of the view. */
  function growRoom(r, w, h) {
    const g = r.grid, nh = Math.max(r.h, Math.ceil(h / g) * g), dy = r.style === 'menu' || r.style === 'popup' ? 0 : nh - r.h;
    r.w = Math.max(r.w, Math.ceil(w / g) * g);
    if (dy > 0) {
      const dt = dy / g;
      for (const l of r.layers) {
        const old = l.chunks;
        l.chunks = {};
        r.h = nh; // so setTile takes the rows that moved down
        for (const [k, c] of Object.entries(old)) {
          const [cx, cy] = k.split(',').map(Number);
          for (let i = 0; i < c.length; i++) if (c[i]) G.setTile(r, l, cx * CH + (i % CH), cy * CH + Math.floor(i / CH) + dt, c[i]);
        }
      }
      for (const list of [r.inst, r.zones || [], r.backs || []]) for (const o of list) o.y += dy;
      r.camera.y += dy;
    }
    r.h = nh;
    return dy;
  }
  /** Change the game's screen size and every room's camera with it (rooms smaller than the screen grow to fit). */
  G.setScreenSize = async function (w, h) {
    G.data.screen = { w, h };
    G.touch();
    for (const m of G.data.rooms) {
      const r = await G.room(m.id);
      if (!r) continue;
      r.camera.w = w; r.camera.h = h;
      if (growRoom(r, w, h) && PN.roomView && PN.roomView.forget) PN.roomView.forget(r.id); // its undo steps no longer fit
      r.camera.x = Math.max(0, Math.min(r.camera.x, r.w - w)); r.camera.y = Math.max(0, Math.min(r.camera.y, r.h - h));
      if (r.camera.snap) { r.camera.x = onGrid(r.camera.x, r.grid); r.camera.y = onGrid(r.camera.y, r.grid); }
      G.touch(r.id);
    }
  };
  G.ZONES = {
    lock: { name: 'Keep camera inside', desc: 'While the player is in this zone, the camera never shows outside it (boss rooms, caves)' },
    fixed: { name: 'Fixed view', desc: 'The camera stops and shows this zone' },
    zoom: { name: 'Zoom', desc: 'The camera zooms in or out while the player is here' },
  };
  G.COLL = {
    none: { name: 'No collision', color: null, desc: 'Decoration: things pass through it' },
    solid: { name: 'Solid', color: '#ff5d73', desc: 'Walls and floors: nothing passes through' },
    platform: { name: 'One-way platform', color: '#7ec8e3', desc: 'You can jump up through it and stand on top' },
    ladder: { name: 'Ladder', color: '#ffd36e', desc: 'Climb up and down' },
    water: { name: 'Water', color: '#4a7fc1', desc: 'Swim: slower movement and lighter gravity' },
    hazard: { name: 'Hazard', color: '#ff8c42', desc: 'Spikes, lava: hurts whoever touches it' },
  };
  G.SIZE_MODES = {
    normal: { name: 'Normal', desc: 'The sprite at its own size' },
    stretch: { name: 'Stretch', desc: 'Scale the sprite to any size' },
    repeat: { name: 'Repeat', desc: 'Tile the sprite to fill the size (long platforms, fences)' },
    nine: { name: '9-slice', desc: 'Corners stay sharp, edges and middle stretch (panels, boxes)' },
  };

  /* Switches: simple on/off reactions, like collision. Anything with logic (movement, health, scores,
     skill trees…) lives in the object's script — movement comes as a ready-made template you can change. */
  G.BEHAVIORS = {
    solid: { name: 'Solid', icon: 'solid', desc: 'Moving things can’t pass through it: stand on it, bump into it.', params: {} },
    deadly: { name: 'Deadly', icon: 'skull', desc: 'The player starts the room over when touching it.', params: {} },
    pickup: { name: 'Disappears when touched', icon: 'sparkle', desc: 'Vanishes when the player touches it. What it gives you is up to your script.', params: {} },
    door: { name: 'Door to a room', icon: 'room', desc: 'Touching it takes the player to another room.', params: { room: { name: 'Goes to', def: null, room: true } } },
    screen: { name: 'Stays on screen (UI)', icon: 'ui', desc: 'For buttons, menus and score panels: it stays in the same spot on the screen while the camera moves, and never bumps into the game world. Place it inside the camera box where it should show.', params: {} },
    hidden: { name: 'Starts hidden', icon: 'eyeOff', desc: 'Not shown (and can’t be clicked) until a script calls show(...). Handy for shop windows and pop-ups.', params: {} },
  };
  /** Put a movement template at the top of an object's script (unless it already moves). */
  G.addTemplate = function (o, type, params) {
    const t = PN.lang.TEMPLATES[type];
    if (!t) return false;
    params = Object.assign({ anims: G.puppetAnims(o.sprite) }, params || {});
    o.script = t.code(params) + (o.script && o.script.trim() ? '\n' + o.script : '');
    G.touch();
    return true;
  };
  /** If a sprite is one of a puppet's animations: that puppet's animation sprite names by animation name ({walk: 'hero_walk', ...}), else null. */
  G.puppetAnims = function (spriteId) {
    const list = (DB.index && DB.index[G.pid]) || [];
    const m = list.find((a) => a.id === spriteId);
    if (!m || !m.bakedFrom) return null;
    const out = {};
    for (const a of list) if (a.bakedFrom === m.bakedFrom) out[a.name.slice(a.name.lastIndexOf('_') + 1).toLowerCase()] = a.name; // hero_walk → walk
    return out;
  };
  /** Projects from before the language had movement switches: turn them into template code, once. */
  function upgrade(d) {
    let changed = false;
    if ((d.version || 1) < 2) {
      // Scripts were free notes before the language existed: keep them, as comments, so they don't stop the game.
      const cx = PN.lang.context(d);
      for (const o of d.objects) {
        if (!(o.script || '').trim() || PN.lang.compile(o.script, cx).ok) continue;
        o.script = '// Notes written before the language existed:\n' + o.script.split('\n').map((l) => '// ' + l).join('\n') + '\n';
      }
      d.version = 2;
      changed = true;
    }
    for (const o of d.objects) {
      const old = (o.behaviors || []).filter((b) => ['platformer', 'topdown', 'falls', 'patrol'].includes(b.type));
      if (!old.length) continue;
      o.behaviors = o.behaviors.filter((b) => !old.includes(b));
      const pick = old.find((b) => b.type === 'platformer') || old.find((b) => b.type === 'topdown') || old.find((b) => b.type === 'patrol') || old[0];
      if (!/move_and_collide/.test(o.script || '')) o.script = PN.lang.TEMPLATES[pick.type].code(pick) + (o.script && o.script.trim() ? '\n' + o.script : '');
      changed = true;
    }
    return changed;
  }
  G.addBehavior = function (o, type) {
    const b = G.BEHAVIORS[type];
    if (!b || (o.behaviors || []).some((x) => x.type === type)) return null;
    const v = { type };
    for (const [k, p] of Object.entries(b.params)) v[k] = p.def;
    (o.behaviors = o.behaviors || []).push(v);
    G.touch();
    return v;
  };
  G.has = (o, type) => !!(o && o.behaviors && o.behaviors.some((b) => b.type === type));

  const newId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  G.newId = newId;

  // ---------------- load / save ----------------
  const blankGame = () => ({ app: 'PixelNestGame', version: 1, folders: [], rooms: [], objects: [], effects: [], tables: [], inputs: [], tiles: {}, start: null });
  G.load = async function (pid) {
    if (G.pid === pid && G.data) return G.data;
    await G.flush();
    G.pid = pid;
    G.rooms = {};
    G.history = {};
    const d = await DB.readFile(pid, 'game.json');
    G.data = d && d.app === 'PixelNestGame' ? Object.assign(blankGame(), d) : blankGame();
    if (upgrade(G.data)) G.touch();
    // games made before the Screen size setting: their screen is whatever the start room's camera shows
    if (!G.data.screen && G.data.start) { const r = await G.room(G.data.start); if (r) { G.data.screen = { w: r.camera.w, h: r.camera.h }; G.touch(); } }
    G.ready = true;
    return G.data;
  };
  G.room = async function (id) {
    if (G.rooms[id]) return G.rooms[id];
    const raw = await DB.readFile(G.pid, `rooms/${id}.json`);
    const meta = G.data.rooms.find((r) => r.id === id);
    if (!raw && !meta) return null;
    const r = decodeRoom(raw || newRoom(meta.name, 'custom', id));
    G.rooms[id] = r;
    return r;
  };
  // Saving is batched: edits mark things dirty and a short timer writes them.
  const dirtyRooms = new Set();
  let gameDirty = false, timer = null, saving = Promise.resolve();
  G.touch = (roomId) => {
    if (roomId) dirtyRooms.add(roomId); else gameDirty = true;
    clearTimeout(timer);
    timer = setTimeout(G.flush, 600);
    PN.emit('gameDirty');
  };
  G.flush = function () {
    clearTimeout(timer);
    if (!G.pid || (!gameDirty && !dirtyRooms.size)) return saving;
    const pid = G.pid, rooms = [...dirtyRooms].map((id) => G.rooms[id]).filter(Boolean), game = gameDirty ? JSON.parse(JSON.stringify(G.data)) : null;
    dirtyRooms.clear();
    gameDirty = false;
    const encoded = rooms.map((r) => [r.id, encodeRoom(r)]);
    saving = saving.then(async () => {
      try {
        if (game) await DB.writeFile(pid, 'game.json', game);
        for (const [id, data] of encoded) await DB.writeFile(pid, `rooms/${id}.json`, data);
        PN.emit('gameSaved');
      } catch (e) {
        console.warn('Game save failed', e);
        PN.ui.toast('Could not save the game: ' + e.message);
      }
    });
    return saving;
  };
  G.pending = () => gameDirty || dirtyRooms.size > 0;

  // ---------------- rooms ----------------
  function newRoom(name, style, id) {
    const st = G.STYLES[style] || G.STYLES.custom, sc = G.screenSize();
    // menus and pop-ups are exactly one screen; other rooms are at least one screen
    const fit = style === 'menu' || style === 'popup';
    const w = fit ? sc.w : Math.max(st.w, Math.ceil(sc.w / 16) * 16), h = fit ? sc.h : Math.max(st.h, Math.ceil(sc.h / 16) * 16);
    return {
      id: id || newId('r'), name, style, w, h, grid: 16, bg: style === 'topdown' ? '#9ad77a' : '#bfe6ff',
      layers: [{ id: newId('l'), name: 'Floor', collide: true, visible: true, chunks: {} }, { id: newId('l'), name: 'Background', collide: false, visible: true, chunks: {} }],
      tilesets: [], inst: [],
      camera: { template: st.camera, w: sc.w, h: sc.h, x: 0, y: onGrid(h - sc.h, 16), follow: null, speed: 40, snap: true },
      zones: [], gravity: st.gravity,
    };
  }
  G.createRoom = async function (name, style, parent) {
    const r = newRoom(name, style);
    G.data.rooms.push({ id: r.id, name: r.name, parent: parent || null });
    if (!G.data.start) G.data.start = r.id;
    r.layers.forEach((l) => (l.chunks = {}));
    G.rooms[r.id] = decodeRoom(encodeRoom(r));
    await starter(G.rooms[r.id], style);
    G.touch();
    G.touch(r.id);
    return G.rooms[r.id];
  };
  /** Starter menus are laid out for a 320×180 screen: on bigger screens they grow by a whole number, so they stay crisp. */
  const uiScale = (r) => Math.max(1, Math.round(r.camera.h / 180));
  /** Place a UI piece at an offset from (cx, cy), with offsets, size and text all grown by k. */
  const putScaled = (r, cx, cy, k) => (o, dx, dy, w, h) => {
    if (k > 1 && o.kit !== 'label') o.textSize = (o.textSize || 1) * k;
    if (k > 1 && o.kit === 'label' && !/label_size/.test(o.script || '')) o.textSize = (o.textSize || 1) * k;
    r.inst.push({ id: newId('i'), obj: o.id, x: Math.round(cx + dx * k), y: Math.round(cy + dy * k), w: w * k, h: h * k, flip: false });
  };
  /** A menu screen: a Play button (plain code you can change) that goes to where the game used to start. This room becomes the start. */
  function menuStarter(r) {
    const first = G.data.rooms.find((m) => m.id === G.data.start && m.id !== r.id) || G.data.rooms.find((m) => m.id !== r.id);
    const cx = r.camera.x + r.camera.w / 2, cy = r.camera.y + r.camera.h / 2, k = uiScale(r);
    const put = putScaled(r, cx, cy, k);
    const title = G.createKit('label', null, 'Title');
    title.label = 'My Game'; title.align = 'center';
    title.script = `when created {
  label_size = ${2 * k}
  label_color = "#3a2c4e"
}
`;
    put(title, -100, -50, 200, 24);
    const b = G.createKit('button', null, 'Play_Button');
    b.label = 'Play';
    b.script = first
      ? `when clicked {
  go_to(${first.name.replace(/\s+/g, '_')})
}
`
      : `when clicked {
  // go_to(Level_1)   <- the room to start the game in
}
`;
    put(b, -40, -4, 80, 22);
    r.bg = '#ffe9c9';
    G.data.start = r.id;
  }
  /** A name for a new object that nothing else has: Button, Button_2 … */
  function freeName(base) {
    const taken = (n) => G.allNamed().some((x) => x.name.toLowerCase() === n.toLowerCase());
    let n = base;
    for (let i = 2; taken(n); i++) n = base + '_' + i;
    return n;
  }
  /** A UI piece (Button, Label, Bar, Panel): a normal object that stays on screen, with its code written into its script. */
  G.createKit = function (kind, parent, name) {
    const k = PN.lang.KIT[kind];
    if (!k) return null;
    const o = G.createObject(freeName(name || k.name), parent, null);
    o.kit = kind;
    o.behaviors = [{ type: 'screen' }];
    o.mode = kind === 'label' || kind === 'bar' || kind === 'text' ? 'stretch' : 'nine';
    if (k.label) o.label = k.label;
    o.script = k.code();
    G.touch();
    return o;
  };
  /** A pop-up screen: a panel with a title and two buttons, in the middle of its camera. Opened from any script with open_screen(…). */
  function popupStarter(r) {
    r.bg = '#3a3050';
    r.camera.x = 0; r.camera.y = 0;
    const cx = r.camera.w / 2, cy = r.camera.h / 2, k = uiScale(r);
    const put = putScaled(r, cx, cy, k);
    const panel = G.createKit('panel', null, 'Popup_Panel');
    put(panel, -70, -52, 140, 104);
    const title = G.createKit('label', null, 'Popup_Title');
    title.label = r.name; title.align = 'center'; title.script = '';
    put(title, -60, -44, 120, 14);
    const resume = G.createKit('button', null, 'Resume_Button');
    resume.label = 'Resume';
    resume.script = `when clicked {
  close_screen()
}

// the same key that opened it closes it again
when key pressed "p" {
  close_screen()
}
`;
    put(resume, -40, -18, 80, 20);
    const restart = G.createKit('button', null, 'Restart_Button');
    restart.label = 'Restart';
    restart.script = `when clicked {
  close_screen()
  restart_room()
}
`;
    put(restart, -40, 10, 80, 20);
    r.pause = true; r.dim = 0.5;
  }
  /** A friendly start: a Player made from your hero, and some ground made from your first tile. */
  async function starter(r, style) {
    if (style === 'custom') return;
    if (style === 'menu') return menuStarter(r);
    if (style === 'popup') return popupStarter(r);
    const assets = await DB.assets(G.pid);
    let player = G.data.objects.find((o) => o.role === 'player');
    if (!player) {
      const chars = assets.filter((a) => a.kind === 'sprite' && a.cat === 'characters' && !a.puppet);
      // a puppet's hero starts standing (its idle), never on a one-shot like attack
      const hero = chars.find((a) => !a.bakedFrom) || chars.find((a) => /_idle$/i.test(a.name)) || chars.find((a) => a.loop !== false) || chars[0];
      player = G.createObject('Player', null, hero ? hero.id : null);
      player.role = 'player';
    }
    if (!/move_and_collide/.test(player.script || '')) G.addTemplate(player, style === 'platformer' ? 'platformer' : 'topdown');
    const ps = await G.sprite(player.sprite);
    const pw = ps.w || 16, ph = ps.h || 16;
    const tile = assets.find((a) => a.kind === 'sprite' && a.cat === 'tiles');
    if (style === 'platformer') {
      const groundY = Math.floor(r.h / r.grid) - 3;
      if (tile) {
        const ts = G.tilesetIndex(r, tile.id);
        for (let x = 0; x < Math.floor(r.w / r.grid); x++) for (let y = groundY; y < Math.floor(r.h / r.grid); y++) G.setTile(r, r.layers[0], x, y, G.tileValue(ts, 0));
      }
      r.inst.push({ id: newId('i'), obj: player.id, x: 4 * r.grid, y: groundY * r.grid - ph, w: pw, h: ph, flip: false });
      r.camera.y = onGrid(r.h - r.camera.h, r.grid);
    } else {
      if (tile) {
        const ts = G.tilesetIndex(r, tile.id), cw = Math.floor(r.w / r.grid), chh = Math.floor(r.h / r.grid);
        for (let x = 0; x < cw; x++) for (let y = 0; y < chh; y++) if (x === 0 || y === 0 || x === cw - 1 || y === chh - 1) G.setTile(r, r.layers[0], x, y, G.tileValue(ts, 0));
      }
      r.inst.push({ id: newId('i'), obj: player.id, x: Math.round(r.w / 2 / r.grid) * r.grid, y: Math.round(r.h / 2 / r.grid) * r.grid, w: pw, h: ph, flip: false });
      r.camera.x = onGrid((r.w - r.camera.w) / 2, r.grid); r.camera.y = onGrid((r.h - r.camera.h) / 2, r.grid);
    }
    r.camera.follow = player.id;
  }
  G.deleteRoom = async function (id) {
    G.data.rooms = G.data.rooms.filter((r) => r.id !== id);
    if (G.data.start === id) G.data.start = G.data.rooms[0] ? G.data.rooms[0].id : null;
    delete G.rooms[id];
    dirtyRooms.delete(id);
    G.touch();
    await DB.removeFile(G.pid, `rooms/${id}.json`);
  };
  G.duplicateRoom = async function (id) {
    const src = await G.room(id);
    const copy = decodeRoom(JSON.parse(JSON.stringify(encodeRoom(src))));
    copy.id = newId('r');
    copy.name = G.uniqueName(src.name + ' copy');
    copy.inst.forEach((i) => (i.id = newId('i')));
    const meta = G.data.rooms.find((r) => r.id === id);
    G.data.rooms.push({ id: copy.id, name: copy.name, parent: meta ? meta.parent : null });
    G.rooms[copy.id] = copy;
    G.touch(); G.touch(copy.id);
    return copy;
  };

  // ---------------- objects ----------------
  G.createObject = function (name, parent, sprite) {
    const o = { id: newId('o'), name: G.uniqueName(name), parent: parent || null, sprite: sprite || null, mode: 'normal', slice: [4, 4, 4, 4], script: '', behaviors: [] };
    G.data.objects.push(o);
    G.touch();
    return o;
  };
  G.object = (id) => G.data && G.data.objects.find((o) => o.id === id);
  G.deleteObject = async function (id) {
    G.data.objects = G.data.objects.filter((o) => o.id !== id);
    for (const m of G.data.rooms) {
      const r = await G.room(m.id);
      if (!r) continue;
      const n = r.inst.length;
      r.inst = r.inst.filter((i) => i.obj !== id);
      if (r.camera.follow === id) r.camera.follow = null;
      if (r.inst.length !== n || r.camera.follow === null) G.touch(r.id);
    }
    G.touch();
  };
  G.uniqueName = function (want) {
    const taken = new Set(G.allNamed().map((x) => x.name.toLowerCase()));
    if (!taken.has(want.toLowerCase())) return want;
    let i = 2;
    while (taken.has(`${want} ${i}`.toLowerCase())) i++;
    return `${want} ${i}`;
  };
  /** Script names must be simple: letters, numbers and _ (they are used in code later). */
  G.cleanName = (s) => String(s || '').replace(/[^\w ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 40);

  // ---------------- particle effects ----------------
  G.createEffect = function (preset, parent) {
    const fx = Object.assign({ id: newId('e'), name: G.uniqueName((PN.fx.PRESETS[preset] || PN.fx.PRESETS.sparkle).name), parent: parent || null }, PN.fx.make(preset));
    G.data.effects.push(fx);
    G.touch();
    return fx;
  };
  G.effect = (id) => G.data && G.data.effects.find((e) => e.id === id);
  G.effectNamed = (name) => G.data && G.data.effects.find((e) => e.name.toLowerCase() === String(name).toLowerCase());
  G.deleteEffect = function (id) { G.data.effects = G.data.effects.filter((e) => e.id !== id); G.touch(); };

  /** Everything in the explorer that has a name (names must be different from each other). */
  G.allNamed = () => [...G.data.objects, ...G.data.rooms, ...G.data.folders, ...(G.data.effects || []), ...(G.data.tables || [])];

  // ---------------- data tables (balancing numbers, item lists…: read by scripts with read_data) ----------------
  /* A table: { id, name, parent, cols: [{ id, name, type, options?, note? }], rows: [{ id, name, cells: { colId: value } }] }
     The first column, "name", is built in: every row has one, and they're all different. */
  G.TABLE_TYPES = {
    number: { name: 'Number', blank: 0, desc: 'Any number: 12, 0.5, -3' },
    text: { name: 'Text', blank: '', desc: 'Words' },
    bool: { name: 'Yes/No', blank: false, desc: 'A tick box: true or false in code' },
    choice: { name: 'Choice', blank: '', desc: 'One word from a short list you make, like common / rare / epic' },
    sprite: { name: 'Sprite', blank: '', desc: 'A sprite from your Nest Library (its name in code)' },
    sound: { name: 'Sound', blank: '', desc: 'A sound effect from your Nest Library (its name in code)' },
  };
  /** The name a column has in code: "Fire Rate" → fire_rate. '' if it has no letters or numbers. */
  G.colKey = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  /** Why a column can't be called that, or '' if it can. */
  G.colNameProblem = function (t, name, col) {
    const k = G.colKey(name);
    if (!k) return 'Give the column a name with letters in it';
    if (/^\d/.test(k)) return 'Column names can’t start with a number (code couldn’t use it)';
    if (k === 'name') return '“name” is already the first column';
    const same = t.cols.find((c) => c !== col && G.colKey(c.name) === k);
    return same ? `“${same.name}” already has the code name ${k}` : '';
  };
  G.blankCell = (col) => (col.type === 'choice' ? (col.options && col.options[0]) || '' : G.TABLE_TYPES[col.type] ? G.TABLE_TYPES[col.type].blank : '');
  /** Make any value fit a column's type (used when typing, pasting and changing a column's type). */
  G.cellValue = function (col, v) {
    switch (col.type) {
      case 'number': { if (typeof v === 'number') return isFinite(v) ? v : 0; const n = parseFloat(String(v == null ? '' : v).replace(/,/g, '').trim()); return isFinite(n) ? n : 0; }
      case 'bool': return typeof v === 'boolean' ? v : /^(true|yes|y|1|x|✓|on)$/i.test(String(v == null ? '' : v).trim());
      case 'choice': { const s = String(v == null ? '' : v).trim(), o = (col.options || []).find((x) => x.toLowerCase() === s.toLowerCase()); return o || G.blankCell(col); }
      case 'sprite': case 'sound': {
        const kind = col.type === 'sound' ? 'sfx' : 'sprite', lib = (DB.index[G.pid] || []).filter((a) => a.kind === kind && !(kind === 'sprite' && a.puppet));
        const s = String(v == null ? '' : v).trim();
        const m = lib.find((a) => a.id === s) || lib.find((a) => a.name.toLowerCase() === s.toLowerCase());
        return m ? m.id : '';
      }
      default: return v == null ? '' : String(v);
    }
  };
  G.createTable = function (name, parent) {
    const t = { id: newId('t'), name: G.uniqueName(name || 'Table'), parent: parent || null, cols: [{ id: newId('c'), name: 'Value', type: 'number' }], rows: [] };
    t.rows.push({ id: newId('w'), name: 'First row', cells: { [t.cols[0].id]: 0 } });
    G.data.tables.push(t);
    G.touch();
    return t;
  };
  G.table = (id) => G.data && (G.data.tables || []).find((t) => t.id === id);
  G.deleteTable = function (id) { G.data.tables = G.data.tables.filter((t) => t.id !== id); G.touch(); };
  /** A row's name that no other row in the table has: Pistol, Pistol 2 … */
  G.freeRowName = function (t, want, except) {
    const taken = new Set(t.rows.filter((r) => r !== except).map((r) => String(r.name).toLowerCase()));
    if (!taken.has(String(want).toLowerCase())) return want;
    let i = 2;
    while (taken.has(`${want} ${i}`.toLowerCase())) i++;
    return `${want} ${i}`;
  };
  /** The rows the way scripts see them: [{ name, damage: 6, rarity: "rare", icon: "sprite name" }].
      Every column is always there (blank cells get a blank value), so row.damage never fails. */
  G.tableRows = function (t) {
    const lib = DB.index[G.pid] || [], nameOf = (id) => { const m = id && lib.find((a) => a.id === id); return m ? m.name : ''; };
    return t.rows.map((r) => {
      const o = { name: r.name };
      for (const c of t.cols) {
        const v = r.cells[c.id];
        o[G.colKey(c.name)] = c.type === 'sprite' || c.type === 'sound' ? nameOf(v) : v === undefined || v === null ? G.blankCell(c) : v;
      }
      return o;
    });
  };

  // ---------------- finding where things are used ----------------
  /** Every line of every script where test(line) is true: [{ obj, name, line, text }]. */
  G.scriptLines = function (data, test) {
    const out = [];
    for (const o of data.objects) (o.script || '').split('\n').forEach((t, i) => { if (!/^\s*\/\//.test(t) && test(t)) out.push({ obj: o.id, name: o.name, line: i + 1, text: t.trim() }); });
    return out;
  };
  const quoted = (name) => { const n = String(name).toLowerCase(); return (t) => [...t.matchAll(/"([^"]*)"/g)].some((m) => m[1].toLowerCase() === n); };
  const word = (name) => { const re = new RegExp('(^|[^\\w"])' + String(name).replace(/[^\w]/g, '') + '(?![\\w"])'); return (t) => re.test(t.replace(/"[^"]*"/g, '""')); };
  /** Where an object, room or effect of the open game is used. */
  G.findUses = async function (kind, it) {
    const d = G.data, uses = [];
    if (kind === 'object') {
      for (const m of d.rooms) { const r = await G.room(m.id); const n = r ? r.inst.filter((i) => i.obj === it.id).length : 0; if (n) uses.push({ room: m.id, text: `Placed ${n} time${n > 1 ? 's' : ''} in ${m.name}` }); if (r && r.camera.follow === it.id) uses.push({ room: m.id, text: `The camera follows it in ${m.name}` }); }
      uses.push(...G.scriptLines(d, word(it.name)));
    } else if (kind === 'room') {
      if (d.start === it.id) uses.push({ room: it.id, text: 'The game starts here' });
      for (const o of d.objects) for (const b of o.behaviors || []) if (b.type === 'door' && b.room === it.id) uses.push({ obj: o.id, name: o.name, text: `${o.name} is a door to it` });
      uses.push(...G.scriptLines(d, word(it.name.replace(/\s+/g, '_'))), ...G.scriptLines(d, quoted(it.name)));
    } else if (kind === 'effect' || kind === 'table') uses.push(...G.scriptLines(d, quoted(it.name)));
    return uses;
  };
  /** Where a Nest Library asset (sprite, sound, song) is used in a project's game. Works for any project, open or not. */
  G.findAssetUses = async function (pid, meta) {
    const open = G.pid === pid && G.data;
    const d = open ? G.data : await DB.readFile(pid, 'game.json');
    if (!d || !d.objects) return [];
    const uses = [];
    for (const o of d.objects) if (o.sprite === meta.id) uses.push({ obj: o.id, name: o.name, text: `${o.name} uses it as its sprite` });
    for (const e of d.effects || []) if (e.sprite === meta.id) uses.push({ effect: e.id, text: `The ${e.name} particle effect uses it` });
    for (const t of d.tables || []) {
      const cols = (t.cols || []).filter((c) => c.type === 'sprite' || c.type === 'sound'), n = (t.rows || []).filter((r) => cols.some((c) => r.cells[c.id] === meta.id)).length;
      if (n) uses.push({ table: t.id, text: `${n} row${n > 1 ? 's' : ''} of the ${t.name} table use${n > 1 ? '' : 's'} it` });
    }
    for (const m of d.rooms || []) {
      const r = open ? await G.room(m.id) : await DB.readFile(pid, `rooms/${m.id}.json`);
      if (r && (r.tilesets || []).includes(meta.id)) uses.push({ room: m.id, text: `Tiles in ${m.name} come from it` });
      if (r && (r.backs || []).some((b) => b.sprite === meta.id)) uses.push({ room: m.id, text: `${m.name} uses it as a background` });
    }
    uses.push(...G.scriptLines(d, quoted(meta.name)));
    return uses;
  };

  /** A sprite (or sound…) was renamed: rewrite "old name" to "new name" in every script of a project's game,
      open or not. renames: { old: new }. Returns how many lines changed. Comments are left alone. */
  G.renameInScripts = async function (pid, renames) {
    const open = G.pid === pid && G.data;
    const d = open ? G.data : await DB.readFile(pid, 'game.json');
    if (!d || !d.objects) return 0;
    const low = {};
    for (const [a, b] of Object.entries(renames)) if (a !== b) low[a.toLowerCase()] = b;
    let n = 0;
    for (const o of d.objects) {
      if (!o.script) continue;
      const lines = o.script.split('\n').map((t) => {
        if (/^\s*\/\//.test(t)) return t;
        const u = t.replace(/"([^"]*)"/g, (m, q) => (low[q.toLowerCase()] != null ? `"${low[q.toLowerCase()]}"` : m));
        if (u !== t) n++;
        return u;
      });
      o.script = lines.join('\n');
    }
    if (!n) return 0;
    if (open) { G.touch(); PN.emit('gameScripts'); } else await DB.writeFile(pid, 'game.json', d);
    return n;
  };

  // ---------------- folders ----------------
  G.createFolder = function (name, parent) {
    const f = { id: newId('f'), name: name || 'New folder', parent: parent || null, open: true };
    G.data.folders.push(f);
    G.touch();
    return f;
  };
  G.deleteFolder = function (id) {
    const f = G.data.folders.find((x) => x.id === id);
    if (!f) return;
    // its contents move up one level; nothing gets deleted
    for (const list of [G.data.folders, G.data.rooms, G.data.objects, G.data.effects, G.data.tables]) list.forEach((x) => { if (x.parent === id) x.parent = f.parent; });
    G.data.folders = G.data.folders.filter((x) => x !== f);
    G.touch();
  };
  G.isInside = function (folderId, maybeParentId) {
    for (let f = G.data.folders.find((x) => x.id === folderId); f; f = G.data.folders.find((x) => x.id === f.parent)) if (f.id === maybeParentId) return true;
    return false;
  };

  // ---------------- tiles ----------------
  G.tilesetIndex = function (r, assetId) {
    let i = r.tilesets.indexOf(assetId);
    if (i < 0) { r.tilesets.push(assetId); i = r.tilesets.length - 1; }
    return i;
  };
  // a placed tile: which tileset and tile, plus how it's turned (rot: quarter turns clockwise) and mirrored (flip: left-right, before turning)
  G.tileValue = (tsIndex, tile, rot = 0, flip = 0) => (tsIndex + 1) * 65536 + tile + ((rot & 3) << 28) + (flip ? 1 << 30 : 0);
  G.tileOf = (v) => { if (!v) return null; const b = v & 0x0fffffff; return { ts: Math.floor(b / 65536) - 1, tile: b % 65536, rot: (v >>> 28) & 3, flip: (v >>> 30) & 1 }; };
  /** Draw one tile turned/mirrored into the g×g cell at X, Y (size s). */
  G.drawTile = function (c, img, sx, sy, g, X, Y, s, rot, flip) {
    if (!rot && !flip) { c.drawImage(img, sx, sy, g, g, X, Y, s, s); return; }
    c.save();
    c.translate(X + s / 2, Y + s / 2);
    if (rot) c.rotate((rot * Math.PI) / 2);
    if (flip) c.scale(-1, 1);
    c.drawImage(img, sx, sy, g, g, -s / 2, -s / 2, s, s);
    c.restore();
  };
  /** Where each tile of a cols×rows stamp lands once the stamp is mirrored and turned: [dx, dy, tileOffsetX, tileOffsetY]; and its new size. */
  G.stampCells = function (cols, rows, rot = 0, flip = 0) {
    const out = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      let px = flip ? cols - 1 - x : x, py = y, w = cols, h = rows;
      for (let k = 0; k < (rot & 3); k++) { const nx = h - 1 - py; py = px; px = nx; const t = w; w = h; h = t; }
      out.push([px, py, x, y]);
    }
    const odd = rot & 1;
    return { cells: out, w: odd ? rows : cols, h: odd ? cols : rows };
  };
  function chunk(layer, cx, cy, make) {
    const k = cx + ',' + cy;
    let c = layer.chunks[k];
    if (!c && make) { c = layer.chunks[k] = new Int32Array(CH * CH); c.dirty = true; }
    return c;
  }
  G.chunk = chunk;
  G.getTile = function (layer, x, y) {
    const c = chunk(layer, Math.floor(x / CH), Math.floor(y / CH), false);
    return c ? c[(y - Math.floor(y / CH) * CH) * CH + (x - Math.floor(x / CH) * CH)] : 0;
  };
  /** Returns the chunk key if something changed. */
  G.setTile = function (r, layer, x, y, v) {
    if (x < 0 || y < 0 || x >= Math.ceil(r.w / r.grid) || y >= Math.ceil(r.h / r.grid)) return null;
    const cx = Math.floor(x / CH), cy = Math.floor(y / CH);
    const c = chunk(layer, cx, cy, !!v);
    if (!c) return null;
    const i = (y - cy * CH) * CH + (x - cx * CH);
    if (c[i] === v) return null;
    c[i] = v;
    c.dirty = true;
    return cx + ',' + cy;
  };
  /** Collision type of one tile of a tileset (tiles are solid unless you say otherwise). */
  G.tileColl = function (assetId, tile) {
    const t = G.data.tiles[assetId];
    return (t && t.coll && t.coll[tile]) || 'solid';
  };
  G.setTileColl = function (assetId, tile, type) {
    const t = (G.data.tiles[assetId] = G.data.tiles[assetId] || { coll: {} });
    t.coll = t.coll || {};
    if (type === 'solid') delete t.coll[tile]; else t.coll[tile] = type;
    G.touch();
  };

  // ---------------- room files (tiles are run-length packed: small files even for huge worlds) ----------------
  function packChunk(c) {
    const out = [];
    for (let i = 0; i < c.length;) {
      let n = 1;
      while (i + n < c.length && c[i + n] === c[i]) n++;
      out.push(c[i], n);
      i += n;
    }
    return out;
  }
  function unpackChunk(a) {
    const c = new Int32Array(CH * CH);
    let p = 0;
    for (let i = 0; i < a.length; i += 2) { c.fill(a[i], p, p + a[i + 1]); p += a[i + 1]; }
    c.dirty = true;
    return c;
  }
  function encodeRoom(r) {
    const o = Object.assign({}, r);
    o.app = 'PixelNestRoom';
    o.layers = r.layers.map((l) => {
      const chunks = {};
      for (const [k, c] of Object.entries(l.chunks)) if (c.some((v) => v)) chunks[k] = packChunk(c);
      return { id: l.id, name: l.name, collide: l.collide, visible: l.visible, chunks };
    });
    return JSON.parse(JSON.stringify(o));
  }
  function decodeRoom(o) {
    const r = Object.assign({}, o);
    delete r.app;
    r.layers = (o.layers || []).map((l) => {
      const chunks = {};
      for (const [k, a] of Object.entries(l.chunks || {})) chunks[k] = Array.isArray(a) ? unpackChunk(a) : a;
      return Object.assign({}, l, { chunks });
    });
    r.inst = r.inst || [];
    r.zones = r.zones || [];
    r.tilesets = r.tilesets || [];
    r.backs = r.backs || []; // background pictures: see V.drawBacks
    r.camera = Object.assign({ template: 'fixed', w: 320, h: 180, x: 0, y: 0, follow: null, speed: 40, snap: true }, r.camera || {});
    return r;
  }
  G.encodeRoom = encodeRoom;
  G.decodeRoom = decodeRoom;

  // ---------------- sprites from the Nest Library (cached, refreshed when you edit them in Art) ----------------
  const sprites = {};
  /** A sprite's pictures, all its layers together; or with layer (a layer's name), just that one layer
      (a background drawn in layers can then scroll each one at its own speed). */
  G.sprite = function (id, layer) {
    if (!id) return Promise.resolve({ missing: true });
    const key = layer ? id + '|' + layer : id;
    const e = sprites[key];
    if (e) return e.promise;
    const entry = { id, layer: layer || null, w: 0, h: 0, frames: [], fps: 8, ready: false, missing: false };
    entry.promise = (async () => {
      const d = await DB.getData(id);
      if (!d || !d.layers || (layer && !d.layers.some((l) => l.name === layer))) { entry.missing = true; entry.ready = true; return entry; }
      entry.w = d.w; entry.h = d.h; entry.fps = d.fps || 8;
      const st = d.settings || {};
      if (Array.isArray(st.slice) && st.slice.length === 4) entry.slice = st.slice.slice(); // 9-slice edges set in Art (UI)
      const n = d.frameCount || 1;
      for (let f = 0; f < n; f++) {
        const c = document.createElement('canvas');
        c.width = d.w; c.height = d.h;
        const x = c.getContext('2d');
        for (const l of d.layers) {
          if (layer ? l.name !== layer : l.visible === false || l.guide) continue;
          if (!l.cels || !l.cels[f]) continue;
          try { const img = await U.loadImage(l.cels[f]); x.globalAlpha = l.opacity == null ? 1 : l.opacity; x.drawImage(img, 0, 0); } catch (err) { /* skip a broken layer */ }
        }
        entry.frames.push(c);
      }
      // frames left empty at the end (a template made 6 but only 1 was drawn) would blink the sprite away: drop them
      const blank = (c) => { const p = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < p.length; i += 4) if (p[i]) return false; return true; };
      while (entry.frames.length > 1 && blank(entry.frames[entry.frames.length - 1])) entry.frames.pop();
      entry.ready = true;
      PN.emit('gameSprite', id);
      return entry;
    })();
    sprites[key] = entry;
    return entry.promise;
  };
  /** The sprite if it is already loaded (drawing never waits); starts loading it otherwise. */
  G.spriteNow = function (id, layer) {
    if (!id) return null;
    const e = sprites[layer ? id + '|' + layer : id];
    if (!e) { G.sprite(id, layer); return null; }
    return e.ready ? e : null;
  };
  PN.on('assetSaved', (meta) => {
    if (meta.kind !== 'sprite') return;
    for (const k of Object.keys(sprites)) {
      if (k !== meta.id && !k.startsWith(meta.id + '|')) continue;
      const layer = sprites[k].layer;
      delete sprites[k];
      G.sprite(meta.id, layer).then(() => PN.emit('gameSprite', meta.id));
    }
  });
  G.forgetSprites = () => { for (const k in sprites) delete sprites[k]; };
})();

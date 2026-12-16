'use strict';
/* Pixel Nest — the Pixel Nest language. A small, friendly, brace-style language that compiles to JavaScript.

     var hp = 100                      // each copy of the object has its own
     global score = 0                  // shared by the whole game
     when created { ... }              // events: created, destroyed, clicked, touching <Object>,
     every frame { ... }               //         key pressed/released/held "space", every 2 seconds
     when touching Coin { score += 1  destroy(other) }
     fn hurt(amount) { hp -= amount }  // your own commands

   Statements: var, if / else if / else, while, repeat N, for i in 1 to 10, for item in list,
   after 2 seconds { }, return, break, continue. Lists [1, 2] and maps {hp: 3}.
   This file has no DOM code so it can be tested on its own. */
(function () {
  const L = {};

  // =====================================================================
  // what the language knows about (also feeds the guide and highlighting)
  // =====================================================================
  const KEYWORDS = ['var', 'global', 'when', 'every', 'after', 'fn', 'if', 'else', 'while', 'repeat', 'for', 'in', 'to', 'return', 'break', 'continue', 'and', 'or', 'not', 'true', 'false', 'nothing'];
  const KW = new Set(KEYWORDS);
  L.KEYWORDS = KEYWORDS;

  /** Properties of the object running the script: name → JS to read it / write it (null = read-only). */
  const PROPS = {
    x: ['self.x', 'self.x', 'Left edge, in pixels'],
    y: ['self.y', 'self.y', 'Top edge, in pixels'],
    vx: ['self.vx', 'self.vx', 'Speed sideways, pixels per second (used by move_and_collide)'],
    vy: ['self.vy', 'self.vy', 'Speed up/down, pixels per second (down is positive)'],
    width: ['self.w', 'self.w', 'Width in pixels'],
    height: ['self.h', 'self.h', 'Height in pixels'],
    flip: ['self.flip', 'self.flip', 'true = drawn facing left'],
    angle: ['self.angle', 'self.angle', 'Turns the picture, in degrees: 90 turns it a quarter clockwise. Pair it with angle_to(...) to aim. The box that collides stays upright'],
    alpha: ['self.alpha', 'self.alpha', 'How see-through it is: 1 = solid, 0.5 = half see-through, 0 = invisible'],
    scale: ['self.scale', 'self.scale', 'How big the picture is drawn: 1 = normal, 2 = twice as big (the box that collides stays the same)'],
    tint: ['self.tint', 'self.tint', 'A color laid over its picture, like tint = "#ff0000" (tint = "" takes it off). How strong: tint_amount'],
    tint_amount: ['self.tintAmount', 'self.tintAmount', 'How strong the tint is: 0 = none, 1 = all that color (0.5 to start)'],
    outline: ['self.outline', 'self.outline', 'A 1-pixel outline around its picture in that color: outline = "#000000" ("" = none)'],
    glow: ['self.glow', 'self.glow', 'A soft glow around its picture in that color: glow = "#ffd36e" ("" = none). How big: glow_size'],
    glow_size: ['self.glowSize', 'self.glowSize', 'How far the glow reaches, in pixels (4 to start)'],
    light_radius: ['self.lightRadius', 'self.lightRadius', 'It gives off light this far, in pixels (0 = no light). Shows in rooms with darkness'],
    light_color: ['self.lightColor', 'self.lightColor', 'The color of its light, like "#ffb347" for a torch ("" = plain white light)'],
    light_flicker: ['self.lightFlicker', 'self.lightFlicker', 'How much its light flickers: 0 = steady, 1 = like a flame'],
    depth: ['self.depth', 'self.depth', 'Draw order: bigger numbers are drawn in front (0 to start). depth = y + height makes things lower on the screen cover the ones above'],
    visible: ['self.visible', 'self.visible', 'false = hidden: not drawn and can’t be clicked (it still touches things)'],
    climbing: ['self.climbing', 'self.climbing', 'true while climbing: ladder tops don’t stop you'],
    drop_through: ['self.dropping', 'self.dropping', 'true = fall through one-way platforms'],
    sprite: ['$.spriteName(self)', null, 'The sprite’s name. Change it with set_sprite("name")'],
    name: ['self.name', null, 'The object’s name'],
    label: ['self.label', 'self.label', 'Text shown on it, like a button’s words: label = "Buy (" + str(cost) + ")"'],
    hovered: ['self.hovered', null, 'true while the mouse is over it'],
    label_color: ['self.labelColor', 'self.labelColor', 'Color of the text on it, like "#ffcc00"'],
    label_size: ['self.labelSize', 'self.labelSize', 'Size of the text on it: 1 is normal, 2 is twice as big'],
    label_style: ['self.labelStyle', 'self.labelStyle', 'Bold, italic, underline or strike, in any mix: label_style = "bold italic" ("" = plain)'],
    label_font: ['self.labelFont', 'self.labelFont', 'Font of the text on it, like "Pixel", or one you made in Art › Fonts (label_font = "My Font")'],
    frame: ['self.frame', 'self.frame', 'Which picture of the animation is showing (the first is 0). Set it to jump to one'],
    animation_speed: ['self.animSpeed', 'self.animSpeed', '1 is normal, 2 is twice as fast, 0 pauses the animation'],
    animation_done: ['self.animDone', null, 'true once an animation played with play_animation("name", false) reaches its end'],
    value: ['self.value', 'self.value', 'How full a Bar is: value = Player.hp (it fills up to max_value)'],
    max_value: ['self.maxValue', 'self.maxValue', 'The value that fills a Bar all the way (100 to start)'],
    bar_color: ['self.barColor', 'self.barColor', 'Color of a Bar’s fill, like "#ff5d73" (when it has no art of its own)'],
    enabled: ['self.enabled', 'self.enabled', 'false = a button that can’t be clicked (it looks greyed out, or shows its 4th picture)'],
    pressed: ['self.pressed', null, 'true while the mouse button is held down on it'],
    focused: ['self.focused', null, 'true when the arrow keys or a controller have picked this button'],
    on_ground: ['self.onGround', null, 'true when standing on something'],
    can_jump: ['(self.coyote > 0)', null, 'true when on the ground, or just ran off a ledge'],
    hit_wall: ['self.hitWall', null, 'true if the last move_and_collide bumped into a wall'],
    hit_ceiling: ['self.hitCeil', null, 'true if the last move_and_collide bumped its head'],
    on_ladder: ['$.onTile(self, "ladder")', null, 'true when touching a ladder tile'],
    in_water: ['$.onTile(self, "water")', null, 'true when touching a water tile'],
  };
  /** Game-wide values. */
  const ENV = {
    dt: ['$.dt', 'Seconds since the last frame (1/60). Multiply speeds by it'],
    time: ['$.w.t', 'Seconds since this room started'],
    gravity: ['$.w.gravity', 'The room’s gravity (pixels per second, per second)', '$.w.gravity'],
    room_width: ['$.w.room.w', 'Room width in pixels'],
    room_height: ['$.w.room.h', 'Room height in pixels'],
    screen_width: ['$.w.cam.w', 'Camera width in pixels'],
    screen_height: ['$.w.cam.h', 'Camera height in pixels'],
    camera_x: ['$.w.cam.x', 'Left edge of the camera in the room'],
    camera_y: ['$.w.cam.y', 'Top edge of the camera in the room'],
    mouse_x: ['$.mouse.x', 'Mouse position in the room'],
    mouse_y: ['$.mouse.y', 'Mouse position in the room'],
    mouse_down: ['$.mouse.down', 'true while the mouse button is held'],
    me: ['self', 'This copy of the object (to hand yourself to other commands)'],
  };
  /** Built-in commands: [min args, max args, needs the calling object, help]. */
  const FNS = {
    key: [1, 1, 0, 'key("left") — true while a key is held. left/right/up/down also mean A/D/W/S'],
    key_pressed: [1, 1, 0, 'key_pressed("space") — true only on the frame it was pressed'],
    key_released: [1, 1, 0, 'key_released("space") — true only on the frame it was let go'],
    move_and_collide: [0, 0, 1, 'move_and_collide() — moves by vx, vy and stops at walls, floors and solid things'],
    jump_speed: [1, 1, 0, 'jump_speed(3) — the upward speed that jumps that many tiles high'],
    ledge_ahead: [0, 1, 1, 'ledge_ahead() — true if there is no floor just ahead (ledge_ahead(-1) checks left)'],
    touching: [1, 1, 1, 'touching(Enemy) — the Enemy you are touching right now, or nothing. A folder name works too: touching(Enemies) is any object in that folder'],
    touching_tile: [1, 1, 1, 'touching_tile("hazard") — true when touching that kind of tile'],
    destroy: [0, 1, 1, 'destroy() removes this object, destroy(other) removes another'],
    spawn: [1, 3, 0, 'spawn(Coin, x, y) — makes a new copy and gives it back'],
    count: [1, 1, 0, 'count(Enemy) — how many are in the room. count(Enemies) counts everything in the folder called Enemies (folders are groups)'],
    all: [1, 1, 0, 'all(Enemy) — a list of every Enemy in the room. all(Enemies) lists everything in that folder'],
    nearest: [1, 1, 1, 'nearest(Enemy) — the closest one, or nothing. nearest(Enemies) picks from a whole folder'],
    distance_to: [1, 1, 1, 'distance_to(Player) — distance in pixels between centers'],
    flash: [0, 2, 0, 'flash() — its picture flashes white for a moment (getting hit!). flash("#ff0000", 0.2) for a color and how many seconds'],
    set_darkness: [1, 2, 0, 'set_darkness(0.8) — how dark this room is: 0 = normal, 1 = pitch black. Things with light_radius shine through. set_darkness(0.6, "#1a1040") for a color'],
    screen_effect: [2, 2, 0, 'screen_effect("bloom", 0.6) — turn on a screen effect (0 turns it off): "crt", "scanlines", "bloom", "vignette", "chromatic", "wave", "pixelate", "grain", and -1 to 1: "brightness", "contrast", "saturation", "warmth"'],
    screen_effects_off: [0, 0, 0, 'screen_effects_off() — turn every screen effect off'],
    camera_shake: [1, 2, 0, 'camera_shake(4, 0.3) — shake the screen: how many pixels, for how many seconds'],
    camera_look_at: [1, 2, 0, 'camera_look_at(Boss) or camera_look_at(x, y) — the camera glides to center on it, like in a cutscene. camera_reset() gives it back'],
    camera_zoom: [1, 1, 0, 'camera_zoom(2) — zoom in (2 = twice as close, 0.5 = farther away). camera_reset() gives it back'],
    camera_reset: [0, 0, 0, 'camera_reset() — the room’s own camera takes over again'],
    angle_to: [1, 1, 1, 'angle_to(Player) — direction in degrees (0 = right, 90 = down)'],
    set_sprite: [1, 1, 1, 'set_sprite("hero_run") — switch to another sprite from your Nest Library'],
    play_animation: [1, 2, 1, 'play_animation("hero_run") — switch to that sprite and loop it (safe to call every frame). play_animation("hero_hit", false) plays it once from the start, every time you call it'],
    go_to: [1, 1, 0, 'go_to(Level_2) — go to another room (spaces in room names become _)'],
    open_screen: [1, 1, 0, 'open_screen(Pause_Menu) — show another room on top of this one, like a pause menu or inventory (it can pause the game under it)'],
    close_screen: [0, 1, 1, 'close_screen() — close the screen this object is on (close_screen(Pause_Menu) closes that one)'],
    screen_open: [1, 1, 0, 'screen_open(Pause_Menu) — true if that screen is showing right now'],
    restart_room: [0, 0, 0, 'restart_room() — start this room over'],
    random: [0, 2, 0, 'random() 0–1, random(10) 0–10, random(5, 10)'],
    random_int: [2, 2, 0, 'random_int(1, 6) — a whole number, both ends included'],
    choose: [1, 99, 0, 'choose("a", "b", "c") — one of them at random (or one item of a list)'],
    abs: [1, 1, 0, 'abs(-3) is 3'], sign: [1, 1, 0, 'sign(-3) is -1'],
    min: [1, 99, 0, 'min(a, b, …)'], max: [1, 99, 0, 'max(a, b, …)'],
    round: [1, 1, 0, 'round(2.6) is 3'], floor: [1, 1, 0, 'floor(2.6) is 2'], ceil: [1, 1, 0, 'ceil(2.1) is 3'],
    sqrt: [1, 1, 0, 'square root'], clamp: [3, 3, 0, 'clamp(value, low, high)'], lerp: [3, 3, 0, 'lerp(a, b, 0.5) — halfway between'],
    sin: [1, 1, 0, 'sin(degrees)'], cos: [1, 1, 0, 'cos(degrees)'],
    len: [1, 1, 0, 'len(list) — how many items (also for text and maps)'],
    add: [2, 2, 0, 'add(list, item) — put an item at the end'],
    remove: [2, 2, 0, 'remove(list, item) — take that item out'],
    remove_at: [2, 2, 0, 'remove_at(list, 0) — take out the item at that spot'],
    contains: [2, 2, 0, 'contains(list, item) — true if it’s in there (works for maps’ keys and text too)'],
    keys: [1, 1, 0, 'keys(map) — a list of a map’s names'],
    str: [1, 1, 0, 'str(5) — turn into text'], num: [1, 1, 0, 'num("5") — turn text into a number'],
    print: [0, 99, 0, 'print(a, b) — shows a message in the play window (for testing)'],
    text: [3, 4, 0, 'text("Score: " + score, 4, 4) — draw text on the screen this frame. Add a color "#ffcc00", or a map: {color: "#ffcc00", size: 2, align: "center", width: 120, font: "Pixel", style: "bold italic", edge: "outline"}. style can mix bold, italic, underline and strike'],
    text_width: [1, 3, 0, 'text_width("Hello") — how wide that text is on screen, in pixels (text_width("Hi", 2) for size 2, text_width("Hi", 1, "Pixel") in a font)'],
    set_font: [1, 1, 0, 'set_font("Pixel") — the font all text uses from now on, unless it picks its own. Built in: "Smooth", "Pixel", "Bold", "Wide", "Tiny", or a font you made in Art › Fonts'],
    draw_rect: [4, 5, 0, 'draw_rect(10, 10, 80, 40, "#2a2238") — a filled box on the screen this frame (x, y, width, height, color)'],
    draw_border: [4, 6, 0, 'draw_border(10, 10, 80, 40, "#ffffff") — the outline of a box (add a thickness at the end)'],
    draw_line: [4, 5, 0, 'draw_line(0, 0, 50, 20, "#ffffff") — a line from one spot to another'],
    draw_circle: [3, 4, 0, 'draw_circle(40, 40, 10, "#ff6f96") — a filled circle (x, y of the middle, radius, color)'],
    draw_bar: [6, 8, 0, 'draw_bar(4, 4, 60, 6, hp, 100) — a bar filled by how much of max you have (add a color and a background color)'],
    draw_sprite: [3, 4, 0, 'draw_sprite("heart", 4, 4) — draw a sprite from your Nest Library on the screen (add a frame number)'],
    play_sound: [1, 1, 0, 'play_sound("Jump") — play a sound from your Nest Library'],
    play_music: [1, 1, 0, 'play_music("Theme") — loop a song from your Nest Library (keeps playing between rooms)'],
    stop_music: [0, 0, 0, 'stop_music() — stop the song'],
    burst: [1, 3, 1, 'burst("Sparkle") — a puff of particles from this object (made in the explorer: + then New particle effect). burst("Sparkle", x, y) puts it at a spot'],
    start_particles: [1, 1, 1, 'start_particles("Smoke") — keep making particles from this object until stop_particles("Smoke")'],
    stop_particles: [0, 1, 1, 'stop_particles("Smoke") — stop making them (stop_particles() stops all of this object’s)'],
    show: [1, 1, 0, 'show(Shop_Panel) — show every copy of it (or show("Shop") for everything in that folder)'],
    hide: [1, 1, 0, 'hide(Shop_Panel) — hide every copy (hidden things can’t be clicked)'],
    save_data: [2, 2, 0, 'save_data("best", score) — remember a value under a name, even after the game closes (numbers, text, true/false, lists and maps)'],
    load_data: [1, 2, 0, 'load_data("best", 0) — get a saved value back. The second value is what you get if nothing was saved yet'],
    delete_data: [0, 1, 0, 'delete_data("best") — forget one saved value. delete_data() forgets everything (a “new game”)'],
    read_data: [1, 1, 0, 'read_data("Weapons") — every row of a data table, as a list of maps like {name: "Pistol", damage: 6} (make tables in the explorer: + then New data table)'],
    data_row: [2, 2, 0, 'data_row("Weapons", "Pistol") — one row of a data table, as a map: data_row("Weapons", "Pistol").damage'],
  };
  L.PROPS = PROPS; L.ENV = ENV; L.FNS = FNS;

  L.EVENTS = [
    ['when created', 'when created {\n  \n}', 'Once, when it appears'],
    ['every frame', 'every frame {\n  \n}', '60 times a second'],
    ['when touching …', 'when touching Enemy {\n  \n}', 'When it starts touching another object, or any object in a folder (that one is called other)'],
    ['when key pressed …', 'when key pressed "space" {\n  \n}', 'When a key goes down (also: released, held)'],
    ['when clicked', 'when clicked {\n  \n}', 'When you click on it'],
    ['every … seconds', 'every 2 seconds {\n  \n}', 'Over and over, on a timer'],
    ['when destroyed', 'when destroyed {\n  \n}', 'Just before it’s removed'],
    ['fn (your own command)', 'fn name(value) {\n  \n}', 'A command you can call from anywhere in this script, or as thing.name()'],
  ];

  const KEYNAMES = { left: ['ArrowLeft', 'KeyA', 'Pad_left'], right: ['ArrowRight', 'KeyD', 'Pad_right'], up: ['ArrowUp', 'KeyW', 'Pad_up'], down: ['ArrowDown', 'KeyS', 'Pad_down'], space: ['Space'], enter: ['Enter'], shift: ['ShiftLeft', 'ShiftRight'], tab: ['Tab'], backspace: ['Backspace'] };
  for (const c of 'abcdefghijklmnopqrstuvwxyz') KEYNAMES[c] = KEYNAMES[c] || ['Key' + c.toUpperCase()];
  for (let i = 0; i < 10; i++) KEYNAMES[String(i)] = ['Digit' + i, 'Numpad' + i];
  // controller buttons (any gamepad: Xbox names, the same spots on others). The stick also counts as pad_left … pad_down
  L.PAD = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'select', 'start', 'l3', 'r3', 'up', 'down', 'left', 'right'];
  for (const b of L.PAD) KEYNAMES['pad_' + b] = ['Pad_' + b];
  L.KEYNAMES = KEYNAMES;
  const TILES = ['solid', 'platform', 'ladder', 'water', 'hazard'];

  // =====================================================================
  // tokens
  // =====================================================================
  const OPS2 = ['==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '%=', '&&', '||'];
  /** Split source into tokens. With keepComments, comments come back too (for colouring). */
  function lex(src, keepComments) {
    const out = [];
    let i = 0, line = 1, ls = 0;
    const n = src.length;
    const tok = (t, v, s) => out.push({ t, v, s, e: i, line, col: s - ls + 1 });
    while (i < n) {
      const c = src[i];
      if (c === '\n') { i++; line++; ls = i; continue; }
      if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
      const s = i;
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; if (keepComments) tok('com', src.slice(s, i), s); continue; }
      if (c === '/' && src[i + 1] === '*') {
        const l0 = line, c0 = s - ls + 1;
        i += 2;
        while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') { line++; ls = i + 1; } i++; }
        if (i >= n) throw err(l0, c0, 'This comment never ends: add */ to close it');
        i += 2;
        if (keepComments) out.push({ t: 'com', v: src.slice(s, i), s, e: i, line: l0, col: c0 });
        continue;
      }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
        while (i < n && /[0-9_]/.test(src[i])) i++;
        if (src[i] === '.' && /[0-9]/.test(src[i + 1] || '')) { i++; while (i < n && /[0-9_]/.test(src[i])) i++; }
        tok('num', Number(src.slice(s, i).replace(/_/g, '')), s);
        continue;
      }
      if (/[A-Za-z_]/.test(c)) {
        while (i < n && /[A-Za-z0-9_]/.test(src[i])) i++;
        const w = src.slice(s, i);
        tok(KW.has(w) ? 'kw' : 'id', w, s);
        continue;
      }
      if (c === '"' || c === "'") {
        const l0 = line, c0 = s - ls + 1;
        i++;
        let v = '';
        while (i < n && src[i] !== c) {
          if (src[i] === '\n') throw err(l0, c0, 'This text never ends: add a closing ' + c);
          if (src[i] === '\\' && i + 1 < n) { const e = src[i + 1]; v += e === 'n' ? '\n' : e === 't' ? '\t' : e; i += 2; continue; }
          v += src[i++];
        }
        if (i >= n) throw err(l0, c0, 'This text never ends: add a closing ' + c);
        i++;
        tok('str', v, s);
        continue;
      }
      const two = src.slice(i, i + 2);
      if (OPS2.includes(two)) { i += 2; tok('op', two === '&&' ? 'and' : two === '||' ? 'or' : two, s); continue; }
      if ('+-*/%<>=(){}[],.:!'.includes(c)) { i++; tok('op', c === '!' ? 'not' : c, s); continue; }
      throw err(line, s - ls + 1, `I don't understand the character “${c}”`);
    }
    out.push({ t: 'eof', v: '', s: n, e: n, line, col: n - ls + 1 });
    return out;
  }
  function err(line, col, msg) { const e = new Error(msg); e.pn = true; e.line = line; e.col = col; return e; }
  /** Tokens for colouring: never throws (a broken bit just stays plain). */
  L.tokens = function (src) {
    try { return lex(src, true); } catch (e) {
      try { return lex(src.slice(0, src.split('\n').slice(0, e.line - 1).join('\n').length), true); } catch (e2) { return []; }
    }
  };

  // =====================================================================
  // parser → tree
  // =====================================================================
  function parse(src) {
    const T = lex(src, false);
    let p = 0;
    const peek = (k = 0) => T[Math.min(p + k, T.length - 1)];
    const next = () => T[p++];
    const is = (v, k = 0) => { const t = peek(k); return (t.t === 'op' || t.t === 'kw') && t.v === v; };
    const show = (t) => (t.t === 'eof' ? 'the end of the script' : t.t === 'str' ? `"${t.v}"` : `“${t.v}”`);
    const expect = (v, why) => { if (!is(v)) { const t = peek(); throw err(t.line, t.col, why || `I expected “${v}” here, but found ${show(t)}`); } return next(); };
    const name = (what) => { const t = peek(); if (t.t !== 'id') throw err(t.line, t.col, t.t === 'kw' ? `“${t.v}” is a special word, so it can’t be used as ${what}` : `I expected ${what} here, but found ${show(t)}`); return next(); };

    function block(what) {
      const open = peek();
      if (!is('{')) throw err(open.line, open.col, `I expected “{” to start ${what}, but found ${show(open)}`);
      next();
      const body = [];
      while (!is('}')) {
        if (peek().t === 'eof') throw err(open.line, open.col, `This “{” is never closed: add a “}” to end ${what}`);
        body.push(statement());
      }
      next();
      return body;
    }
    function fnDecl(t, global) {
      next(); // the word fn
      const kw = global ? 'global fn' : 'fn';
      const nm = name('a name for your command');
      expect('(', `Write the command’s inputs in brackets, like: ${kw} ${nm.v}() { … }`);
      const params = [];
      while (!is(')')) { params.push(name('an input name').v); if (!is(')')) expect(',', 'Separate inputs with commas'); }
      next();
      return { k: 'fn', global, name: nm.v, params, body: block(`the command ${nm.v}`), line: t.line, col: nm.col };
    }
    function top() {
      const t = peek();
      if (is('var') || is('global')) {
        next();
        if (t.v === 'global' && is('fn')) return fnDecl(t, true); // global fn: a command every object can use
        const nm = name('a name');
        let value = null;
        if (is('=')) { next(); value = expr(); } else if (t.v === 'global') throw err(nm.line, nm.col, `Give ${nm.v} a starting value, like: global ${nm.v} = 0`);
        return { k: t.v, name: nm.v, value, line: t.line, col: nm.col };
      }
      if (is('fn')) return fnDecl(t, false);
      if (is('when')) {
        next();
        const w = peek();
        const ev = w.t === 'id' ? w.v : '';
        if (ev === 'created' || ev === 'destroyed' || ev === 'clicked') { next(); return { k: 'event', ev, body: block(`when ${ev}`), line: t.line }; }
        if (ev === 'touching') { next(); const o = name('an object name, like Enemy'); return { k: 'event', ev, obj: o.v, objTok: o, body: block(`when touching ${o.v}`), line: t.line }; }
        if (ev === 'key') {
          next();
          const how = peek();
          if (how.t !== 'id' || !['pressed', 'released', 'held'].includes(how.v)) throw err(how.line, how.col, 'Write when key pressed "space" (or released, or held)');
          next();
          const k = peek();
          if (k.t !== 'str') throw err(k.line, k.col, `Put the key name in quotes, like: when key ${how.v} "space"`);
          next();
          return { k: 'event', ev: 'key', how: how.v, key: k.v.toLowerCase(), keyTok: k, body: block(`when key ${how.v}`), line: t.line };
        }
        throw err(w.line, w.col, 'After “when”, write created, destroyed, clicked, touching Something, or key pressed "space"');
      }
      if (is('every')) {
        next();
        if (peek().t === 'id' && peek().v === 'frame') { next(); return { k: 'event', ev: 'frame', body: block('every frame'), line: t.line }; }
        const secs = expr();
        const u = peek();
        if (u.t !== 'id' || (u.v !== 'seconds' && u.v !== 'second')) throw err(u.line, u.col, 'Write every frame { … } or every 2 seconds { … }');
        next();
        return { k: 'event', ev: 'every', secs, body: block('every … seconds'), line: t.line };
      }
      if (t.t === 'eof') return null;
      throw err(t.line, t.col, `Put this inside an event, like every frame { … } or when created { … }. Only var, global, fn and events go at the top of a script`);
    }
    function statement() {
      const t = peek();
      if (is('var')) {
        next();
        const nm = name('a name');
        let value = null;
        if (is('=')) { next(); value = expr(); }
        return { k: 'var', name: nm.v, value, line: t.line, col: nm.col };
      }
      if (is('global')) throw err(t.line, t.col, 'global goes at the top of a script, outside any event');
      if (is('fn')) throw err(t.line, t.col, 'fn goes at the top of a script, outside any event');
      if (is('when') || is('every')) throw err(t.line, t.col, 'Events can’t go inside other events: close the one above with “}” first');
      if (is('if')) return ifStmt();
      if (is('while')) { next(); const c = expr(); return { k: 'while', cond: c, body: block('the while loop'), line: t.line }; }
      if (is('repeat')) { next(); const c = expr(); return { k: 'repeat', count: c, body: block('the repeat loop'), line: t.line }; }
      if (is('for')) {
        next();
        const v = name('a name for each item, like: for i in 1 to 10');
        expect('in', `Write for ${v.v} in 1 to 10 { … } or for ${v.v} in my_list { … }`);
        const a = expr();
        let b = null;
        if (is('to')) { next(); b = expr(); }
        return { k: 'for', name: v.v, from: a, to: b, body: block('the for loop'), line: t.line, col: v.col };
      }
      if (is('after')) {
        next();
        const secs = expr();
        const u = peek();
        if (u.t !== 'id' || (u.v !== 'seconds' && u.v !== 'second')) throw err(u.line, u.col, 'Write after 2 seconds { … }');
        next();
        return { k: 'after', secs, body: block('after … seconds'), line: t.line };
      }
      if (is('return')) {
        next();
        const nx = peek();
        const value = nx.line === t.line && !(nx.t === 'op' && nx.v === '}') && nx.t !== 'eof' ? expr() : null;
        return { k: 'return', value, line: t.line };
      }
      if (is('break') || is('continue')) { next(); return { k: t.v, line: t.line, col: t.col }; }
      if (is('else')) throw err(t.line, t.col, '“else” needs an “if” right before it');
      if (is('}')) throw err(t.line, t.col, 'There’s an extra “}” here');
      const target = expr();
      const op = peek();
      if (op.t === 'op' && ['=', '+=', '-=', '*=', '/=', '%='].includes(op.v)) {
        next();
        if (!['name', 'get', 'index'].includes(target.k)) throw err(op.line, op.col, `You can only put a value into a name, like hp = 10`);
        return { k: 'set', target, op: op.v, value: expr(), line: t.line };
      }
      if (target.k !== 'call' && target.k !== 'mcall') {
        if (target.k === 'bin' && target.op === '==') throw err(t.line, t.col, 'To change a value use one “=”. Two (==) only compares');
        throw err(t.line, t.col, 'This line doesn’t do anything: did you mean to change a value (hp = 10) or call a command (destroy())?');
      }
      return { k: 'do', value: target, line: t.line };
    }
    function ifStmt() {
      const t = next();
      const cond = expr();
      const body = block('the if');
      let other = null;
      if (is('else')) {
        next();
        other = is('if') ? [ifStmt()] : block('the else');
      }
      return { k: 'if', cond, body, other, line: t.line };
    }
    // expressions, lowest priority first
    function expr() { return or(); }
    function bin(sub, ops) {
      return function () {
        let a = sub();
        while (peek().t === 'op' || peek().t === 'kw') {
          const o = peek();
          if (!ops.includes(o.v)) break;
          next();
          a = { k: 'bin', op: o.v, a, b: sub(), line: o.line, col: o.col };
        }
        return a;
      };
    }
    function not() { if (is('not')) { const t = next(); return { k: 'un', op: '!', a: not(), line: t.line }; } return cmp(); }
    const mul = bin(unary, ['*', '/', '%']);
    const add = bin(mul, ['+', '-']);
    const cmp = bin(add, ['==', '!=', '<', '>', '<=', '>=']);
    const and = bin(not, ['and']);
    const or = bin(and, ['or']);
    function unary() {
      if (is('-')) { const t = next(); return { k: 'un', op: '-', a: unary(), line: t.line }; }
      if (is('+')) { next(); return unary(); }
      return post();
    }
    function args(close) {
      const list = [];
      while (!is(close)) {
        if (peek().t === 'eof') { const t = peek(); throw err(t.line, t.col, `I expected “${close}” to close the brackets`); }
        list.push(expr());
        if (!is(close)) expect(',', `Separate the values with commas (or close with “${close}”)`);
      }
      next();
      return list;
    }
    function post() {
      let a = primary();
      for (;;) {
        if (is('(')) {
          const t = next();
          if (a.k === 'name') a = { k: 'call', name: a.name, args: args(')'), line: a.line, col: a.col };
          else if (a.k === 'get') a = { k: 'mcall', obj: a.obj, name: a.name, args: args(')'), line: t.line, col: t.col };
          else throw err(t.line, t.col, 'Only commands can be called with ( )');
        } else if (is('.')) {
          next();
          const nm = name('a name after the dot');
          a = { k: 'get', obj: a, name: nm.v, line: nm.line, col: nm.col };
        } else if (is('[')) {
          const t = next();
          const i = expr();
          expect(']', 'Close the brackets with “]”');
          a = { k: 'index', obj: a, i, line: t.line, col: t.col };
        } else return a;
      }
    }
    function primary() {
      const t = peek();
      if (t.t === 'num') { next(); return { k: 'lit', v: t.v, line: t.line }; }
      if (t.t === 'str') { next(); return { k: 'lit', v: t.v, line: t.line }; }
      if (is('true') || is('false')) { next(); return { k: 'lit', v: t.v === 'true', line: t.line }; }
      if (is('nothing')) { next(); return { k: 'lit', v: null, line: t.line }; }
      if (t.t === 'id') { next(); return { k: 'name', name: t.v, line: t.line, col: t.col }; }
      if (is('(')) { next(); const e = expr(); expect(')', 'Close the bracket with “)”'); return e; }
      if (is('[')) { next(); return { k: 'list', items: args(']'), line: t.line }; }
      if (is('{')) {
        next();
        const items = [];
        while (!is('}')) {
          const kt = peek();
          if (kt.t !== 'id' && kt.t !== 'str') throw err(kt.line, kt.col, 'In a map, write name: value, like {hp: 10, name: "Bob"}');
          next();
          expect(':', `Put “:” between the name and the value, like ${kt.v}: 10`);
          items.push([kt.v, expr()]);
          if (!is('}')) expect(',', 'Separate the entries with commas');
        }
        next();
        return { k: 'map', items, line: t.line };
      }
      throw err(t.line, t.col, t.t === 'eof' ? 'The script ends in the middle of something: is a value or a “}” missing?' : `I expected a value here, but found ${show(t)}`);
    }
    const items = [];
    for (;;) { const it = top(); if (!it) break; items.push(it); }
    return items;
  }

  // =====================================================================
  // compiler: tree → JavaScript
  // =====================================================================
  const js = JSON.stringify;
  function close(word, list) {
    let best = null, bd = 3;
    for (const w of list) {
      const d = dist(word.toLowerCase(), w.toLowerCase());
      if (d < bd) { bd = d; best = w; }
    }
    return best;
  }
  function dist(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    const m = [];
    for (let i = 0; i <= a.length; i++) { m[i] = [i]; for (let j = 1; j <= b.length; j++) m[i][j] = i ? Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) : j; }
    return m[a.length][b.length];
  }
  /** Names of every object and room, and every global any script declares (scripts can share them). */
  /** What a script can refer to. assets (optional): the Nest Library list, so names in quotes get checked. */
  L.close = close;
  L.context = function (game, assets) {
    const objects = {}, rooms = {}, groups = {}, globals = new Set(), gfns = {}; // gfns: shared commands by name → [{ params, obj, id }]
    const actions = new Set((game.inputs || []).map((a) => String(a.name).toLowerCase()));
    const effects = (game.effects || []).map((e) => e.name);
    const tables = (game.tables || []).map((t) => t.name), tableRows = {};
    for (const t of game.tables || []) tableRows[t.name.toLowerCase()] = (t.rows || []).map((r) => r.name);
    const lib = assets ? { sprite: [], sfx: [], music: [] } : null;
    if (lib) for (const a of assets) if (lib[a.kind]) lib[a.kind].push(a.name);
    for (const o of game.objects) objects[o.name] = o.id;
    for (const r of game.rooms) rooms[r.name.replace(/\s+/g, '_')] = r.id;
    for (const f of game.folders || []) { const n = f.name.replace(/\s+/g, '_'); if (!objects[n] && !rooms[n]) groups[n] = f.id; } // every folder is a group of the objects inside it
    for (const o of game.objects) {
      try {
        for (const it of parse(o.script || '')) {
          if (it.k === 'global') globals.add(it.name);
          if (it.k === 'fn' && it.global) (gfns[it.name] = gfns[it.name] || []).push({ params: it.params, obj: o.name, id: o.id });
        }
      } catch (e) { /* errors show when that script compiles */ }
    }
    return { objects, rooms, groups, globals, gfns, actions, effects, tables, tableRows, lib };
  };
  const KEY_HELP = 'Try a letter, a number, left, right, up, down, space, enter, shift, a controller button like pad_a, or one of your Controls (like "jump")';
  const keyOk = (k, ctx) => !!KEYNAMES[String(k).toLowerCase()] || !!(ctx.actions && ctx.actions.has(String(k).toLowerCase()));
  /** Names in quotes that must exist: sprites, sounds, songs, particle effects. */
  const NAMED = {
    set_sprite: ['sprite', 'sprite'], play_animation: ['sprite', 'sprite'], draw_sprite: ['sprite', 'sprite'],
    play_sound: ['sfx', 'sound'], play_music: ['music', 'song'],
    burst: ['effects', 'particle effect'], start_particles: ['effects', 'particle effect'], stop_particles: ['effects', 'particle effect'],
    read_data: ['tables', 'data table'], data_row: ['tables', 'data table'],
  };
  const WHERE = { effects: 'Make one in the explorer: + then New particle effect', tables: 'Make one in the explorer: + then New data table' };

  /** Compile one object's script. me (optional): that object's id, so its own global fns aren't mistaken for another object's.
      Returns { ok, js, errors: [{line, col, msg}], info }. */
  L.compile = function (src, ctx, me) {
    ctx = ctx || { objects: {}, rooms: {}, groups: {}, globals: new Set() };
    if (!ctx.groups) ctx = Object.assign({}, ctx, { groups: {} });
    let tree;
    try { tree = parse(src || ''); } catch (e) { if (e.pn) return { ok: false, errors: [{ line: e.line, col: e.col, msg: e.message }] }; throw e; }
    const inst = new Set(), fns = {}, gfns = {}; // fns: this script's own commands; gfns: every global fn in the game (params)
    const others = (n) => (me == null ? [] : ((ctx.gfns || {})[n] || []).filter((g) => g.id !== me)); // global fns with this name in other scripts (unknown without me)
    for (const [n, list] of Object.entries(ctx.gfns || {})) { const o = list.filter((g) => g.id !== me); if (o.length) gfns[n] = o[0].params; }
    // this script's own globals always count, even before it's saved (other scripts' come from ctx)
    ctx = Object.assign({}, ctx, { globals: new Set([...ctx.globals, ...tree.filter((t) => t.k === 'global').map((t) => t.name)]) });
    for (const it of tree) {
      if (it.k === 'var') { if (inst.has(it.name)) return fail(it, `There are two “var ${it.name}”: give one a different name`); inst.add(it.name); }
      if (it.k === 'fn') {
        if (fns[it.name] || FNS[it.name]) return fail(it, FNS[it.name] ? `“${it.name}” is already a built-in command: pick another name` : `There are two commands called ${it.name}`);
        const o = others(it.name);
        if (o.length) return fail(it, it.global
          ? `${o[0].obj}’s script already has a global fn called ${it.name}. Keep one of them (every object can use it), or rename this one`
          : `${it.name} is already a shared command (global fn in ${o[0].obj}’s script). Delete this copy and just use ${it.name}(), or give this one another name`);
        if (ctx.globals.has(it.name) && it.global) return fail(it, `“${it.name}” is already a global value: pick another name for the command`);
        fns[it.name] = it;
        if (it.global) gfns[it.name] = it.params;
      }
      if (it.k === 'var' || it.k === 'fn' || it.k === 'global') {
        if (PROPS[it.name] || ENV[it.name]) return fail(it, `“${it.name}” is already a built-in name: pick another one`);
        if (ctx.objects[it.name] || ctx.rooms[it.name] || ctx.groups[it.name]) return fail(it, `“${it.name}” is already the name of an object, room or folder: pick another one`);
      }
    }
    function fail(it, msg) { return { ok: false, errors: [{ line: it.line, col: it.col || 1, msg }] }; }
    let scopes = [], loops = 0, tmp = 0, inTouch = false, inGlobal = ''; // inGlobal: the global fn being compiled
    const ownVar = (e) => { if (inGlobal) throw err(e.line, e.col, `${e.name} belongs to this object, so the global fn ${inGlobal} can’t use it (other objects call it too). Give it to ${inGlobal} as an input, or make it a global`); };
    const declared = () => [...scopes.flatMap((s) => [...s]), ...inst, ...Object.keys(fns), ...Object.keys(gfns), ...Object.keys(PROPS), ...Object.keys(ENV), ...ctx.globals, ...Object.keys(ctx.objects), ...Object.keys(ctx.rooms), ...Object.keys(ctx.groups), ...Object.keys(FNS)];
    const local = (n) => scopes.some((s) => s.has(n));
    function unknown(e) {
      const guess = close(e.name, declared());
      throw err(e.line, e.col, `I don't know “${e.name}”.` + (guess ? ` Did you mean ${guess}?` : ` Make it first, like: var ${e.name} = 0`));
    }
    function read(e) {
      const n = e.name;
      if (local(n)) return 'l_' + n;
      if (inst.has(n)) { ownVar(e); return 'self.v.' + n; }
      if (PROPS[n]) return PROPS[n][0];
      if (n === 'other') { if (!inTouch) throw err(e.line, e.col, '“other” only works inside when touching { … }'); return 'other'; }
      if (ENV[n]) return ENV[n][0];
      if (ctx.globals.has(n)) return '$g.' + n;
      if (ctx.objects[n]) return `$.O[${js(ctx.objects[n])}]`;
      if (ctx.rooms[n]) return `$.R[${js(ctx.rooms[n])}]`;
      if (ctx.groups[n]) return `$.Gp[${js(ctx.groups[n])}]`;
      if (fns[n] || gfns[n] || FNS[n]) throw err(e.line, e.col, `${n} is a command: add brackets to use it, like ${n}()`);
      return unknown(e);
    }
    function write(e) {
      const n = e.name;
      if (local(n)) return 'l_' + n;
      if (inst.has(n)) { ownVar(e); return 'self.v.' + n; }
      if (PROPS[n]) { if (!PROPS[n][1]) throw err(e.line, e.col, `${n} can only be read, not changed` + (n === 'sprite' ? ': use set_sprite("name")' : '')); return PROPS[n][1]; }
      if (ENV[n]) { if (!ENV[n][2]) throw err(e.line, e.col, `${n} can only be read, not changed`); return ENV[n][2]; }
      if (ctx.globals.has(n)) return '$g.' + n;
      if (ctx.objects[n] || ctx.rooms[n] || ctx.groups[n]) throw err(e.line, e.col, `${n} is an object, room or folder name: you can’t put a value into it`);
      const guess = close(n, declared());
      throw err(e.line, e.col, `I don't know “${n}”.` + (guess ? ` Did you mean ${guess}?` : ` Make it first: var ${n} = 0 (or global ${n} = 0 at the top to share it)`));
    }
    const BIN = { and: '&&', or: '||', '==': '===', '!=': '!==' };
    function ex(e) {
      switch (e.k) {
        case 'lit': return e.v === null ? 'null' : js(e.v);
        case 'name': return read(e);
        case 'un': return `(${e.op}${ex(e.a)})`;
        case 'bin': return `(${ex(e.a)} ${BIN[e.op] || e.op} ${ex(e.b)})`;
        case 'list': return `[${e.items.map(ex).join(', ')}]`;
        case 'map': return `{${e.items.map(([k, v]) => `${js(k)}: ${ex(v)}`).join(', ')}}`;
        case 'get': return `$.get(${ex(e.obj)}, ${js(e.name)})`;
        case 'index': return `$.idx(${ex(e.obj)}, ${ex(e.i)})`;
        case 'mcall': return `$.call(${ex(e.obj)}, ${js(e.name)}, [${e.args.map(ex).join(', ')}])`;
        case 'call': {
          const n = e.name;
          if (fns[n] || gfns[n]) {
            const want = (fns[n] ? fns[n].params : gfns[n]).length;
            if (e.args.length !== want) throw err(e.line, e.col, `${n} needs ${want} value${want === 1 ? '' : 's'} in its brackets, but got ${e.args.length}`);
            if (gfns[n]) return `$.gf[${js(n)}](${['self', ...e.args.map(ex)].join(', ')})`; // shared: runs for whichever object called it
            if (inGlobal) throw err(e.line, e.col, `${n} only lives in this object’s script, so the global fn ${inGlobal} can’t use it. Make ${n} a global fn too`);
            return `f_${n}(${e.args.map(ex).join(', ')})`;
          }
          const f = FNS[n];
          if (!f) {
            const guess = close(n, [...Object.keys(fns), ...Object.keys(gfns), ...Object.keys(FNS)]);
            throw err(e.line, e.col, `I don't know a command called “${n}”.` + (guess ? ` Did you mean ${guess}?` : ' Make one with fn ' + n + '() { … }'));
          }
          if (e.args.length < f[0] || e.args.length > f[1]) throw err(e.line, e.col, `${n} needs ${f[0] === f[1] ? f[0] : f[1] > 9 ? `at least ${f[0]}` : `${f[0]} to ${f[1]}`} value${f[1] === 1 ? '' : 's'}. Example: ${f[3].split(' — ')[0]}`);
          if ((n === 'key' || n === 'key_pressed' || n === 'key_released') && e.args[0].k === 'lit' && !keyOk(e.args[0].v, ctx))
            throw err(e.line, e.col, `I don't know the key "${e.args[0].v}". ${KEY_HELP}`);
          if (NAMED[n] && e.args[0] && e.args[0].k === 'lit' && typeof e.args[0].v === 'string') {
            const [kind, what] = NAMED[n];
            const names = kind === 'effects' || kind === 'tables' ? ctx[kind] : ctx.lib && ctx.lib[kind];
            if (names && !names.some((x) => x.toLowerCase() === e.args[0].v.toLowerCase())) {
              const guess = close(e.args[0].v, names);
              const where = WHERE[kind] || 'Check its name in your Nest Library';
              throw err(e.line, e.col, `There’s no ${what} called "${e.args[0].v}".` + (guess ? ` Did you mean "${guess}"?` : ` ${where}`));
            }
            // data_row("Weapons", "Pistol"): the row's name can be checked too
            const rows = n === 'data_row' && ctx.tableRows && ctx.tableRows[e.args[0].v.toLowerCase()], r = e.args[1];
            if (rows && r && r.k === 'lit' && typeof r.v === 'string' && !rows.some((x) => String(x).toLowerCase() === r.v.toLowerCase())) {
              const guess = close(r.v, rows.map(String));
              const tn = ctx.tables.find((x) => x.toLowerCase() === e.args[0].v.toLowerCase());
              throw err(r.line || e.line, r.col || e.col, `The table "${tn}" has no row called "${r.v}".` + (guess ? ` Did you mean "${guess}"?` : ' Check the name column of the table'));
            }
          }
          if (n === 'touching_tile' && e.args[0].k === 'lit' && !TILES.includes(e.args[0].v)) throw err(e.line, e.col, `Tile types are ${TILES.join(', ')}`);
          const a = e.args.map(ex);
          return `$.f.${n}(${f[2] ? ['self', ...a].join(', ') : a.join(', ')})`;
        }
      }
      throw err(e.line, 1, 'Something here doesn’t make sense');
    }
    const ind = (d) => '  '.repeat(d);
    function body(list, d) {
      scopes.push(new Set());
      const out = list.map((s) => stmt(s, d)).join('');
      scopes.pop();
      return out;
    }
    function stmt(s, d) {
      const pre = `${ind(d)}$.ln = ${s.line};\n`;
      switch (s.k) {
        case 'var': {
          const sc = scopes[scopes.length - 1];
          if (sc.has(s.name)) throw err(s.line, s.col, `${s.name} was already made here: just use it, without var`);
          const v = s.value ? ex(s.value) : 'null';
          sc.add(s.name);
          return `${pre}${ind(d)}let l_${s.name} = ${v};\n`;
        }
        case 'set': {
          const op = s.op === '=' ? '' : s.op[0];
          const v = ex(s.value);
          if (s.target.k === 'name') { const w = write(s.target); return `${pre}${ind(d)}${w} ${op}= ${v};\n`; }
          if (s.target.k === 'get') return `${pre}${ind(d)}$.set(${ex(s.target.obj)}, ${js(s.target.name)}, ${js(op)}, ${v});\n`;
          return `${pre}${ind(d)}$.setIdx(${ex(s.target.obj)}, ${ex(s.target.i)}, ${js(op)}, ${v});\n`;
        }
        case 'do': return `${pre}${ind(d)}${ex(s.value)};\n`;
        case 'if': return `${pre}${ind(d)}if (${ex(s.cond)}) {\n${body(s.body, d + 1)}${ind(d)}}${s.other ? ` else {\n${body(s.other, d + 1)}${ind(d)}}` : ''}\n`;
        case 'while': { loops++; const o = `${pre}${ind(d)}while (${ex(s.cond)}) {\n${ind(d + 1)}$.guard();\n${body(s.body, d + 1)}${ind(d)}}\n`; loops--; return o; }
        case 'repeat': { const i = '$i' + tmp++, n = '$n' + tmp++; loops++; const o = `${pre}${ind(d)}for (let ${i} = 0, ${n} = ${ex(s.count)}; ${i} < ${n}; ${i}++) {\n${ind(d + 1)}$.guard();\n${body(s.body, d + 1)}${ind(d)}}\n`; loops--; return o; }
        case 'for': {
          loops++;
          let head;
          if (s.to) {
            const e = '$e' + tmp++, st = '$s' + tmp++;
            head = `for (let l_${s.name} = ${ex(s.from)}, ${e} = ${ex(s.to)}, ${st} = l_${s.name} <= ${e} ? 1 : -1; ${st} > 0 ? l_${s.name} <= ${e} : l_${s.name} >= ${e}; l_${s.name} += ${st})`;
          } else head = `for (const l_${s.name} of $.iter(${ex(s.from)}))`;
          scopes.push(new Set([s.name]));
          const o = `${pre}${ind(d)}${head} {\n${ind(d + 1)}$.guard();\n${body(s.body, d + 1)}${ind(d)}}\n`;
          scopes.pop();
          loops--;
          return o;
        }
        case 'after': {
          const saved = loops; loops = 0;
          const o = `${pre}${ind(d)}$.after(self, ${ex(s.secs)}, () => {\n${body(s.body, d + 1)}${ind(d)}});\n`;
          loops = saved;
          return o;
        }
        case 'return': return `${pre}${ind(d)}return${s.value ? ' ' + ex(s.value) : ''};\n`;
        case 'break': case 'continue':
          if (!loops) throw err(s.line, s.col, `${s.k} only works inside a loop (while, repeat or for)`);
          return `${pre}${ind(d)}${s.k};\n`;
      }
      throw err(s.line, 1, 'Something here doesn’t make sense');
    }
    try {
      const fnsJs = Object.values(fns).filter((f) => !f.global).map((f) => {
        scopes = [new Set(f.params)];
        const o = `  function f_${f.name}(${f.params.map((p) => 'l_' + p).join(', ')}) {\n${body(f.body, 2)}  }\n`;
        scopes = [];
        return o;
      }).join('');
      // global fns: self is whichever object called it, so x, y, set_sprite… act on the caller
      const gfnsJs = Object.values(fns).filter((f) => f.global).map((f) => {
        scopes = [new Set(f.params)]; inGlobal = f.name;
        const o = `   ${js(f.name)}: function (${['self', ...f.params.map((p) => 'l_' + p)].join(', ')}) {\n${body(f.body, 3)}   },\n`;
        scopes = []; inGlobal = '';
        return o;
      }).join('');
      const inits = tree.filter((t) => t.k === 'var').map((t) => { scopes = [new Set()]; const o = `    $.ln = ${t.line};\n    self.v.${t.name} = ${t.value ? ex(t.value) : 'null'};\n`; scopes = []; return o; }).join('');
      const globals = tree.filter((t) => t.k === 'global').map((t) => { scopes = [new Set()]; const o = `  $.ln = ${t.line};\n  if (!(${js(t.name)} in $g)) $g.${t.name} = ${ex(t.value)};\n`; scopes = []; return o; }).join('');
      const ev = { created: [], destroyed: [], clicked: [], frame: [], touch: [], key: [], every: [] };
      for (const t of tree.filter((x) => x.k === 'event')) {
        scopes = [];
        inTouch = t.ev === 'touching';
        if (t.ev === 'key' && !keyOk(t.key, ctx)) throw err(t.keyTok.line, t.keyTok.col, `I don't know the key "${t.key}". ${KEY_HELP}`);
        if (t.ev === 'touching' && !ctx.objects[t.obj] && !ctx.groups[t.obj]) {
          const guess = close(t.obj, [...Object.keys(ctx.objects), ...Object.keys(ctx.groups)]);
          throw err(t.objTok.line, t.objTok.col, `There’s no object or folder called “${t.obj}”.` + (guess ? ` Did you mean ${guess}?` : ''));
        }
        const fn = `function (${inTouch ? 'other' : ''}) {\n${body(t.body, 3)}    }`;
        inTouch = false;
        if (t.ev === 'touching') ev.touch.push(`[${js(ctx.objects[t.obj] || 'g:' + ctx.groups[t.obj])}, ${fn}]`);
        else if (t.ev === 'key') ev.key.push(`[${js(t.how)}, ${js(t.key)}, ${fn}]`);
        else if (t.ev === 'every') ev.every.push(`[() => ${ex(t.secs)}, ${fn}]`);
        else ev[t.ev].push(fn);
      }
      const many = (list) => (list.length ? `[\n    ${list.join(',\n    ')}]` : '[]');
      const code = `{\n make(self, $, $g) {\n${fnsJs}  return {\n    init() {\n${inits}    },\n` +
        ['created', 'destroyed', 'clicked', 'frame', 'touch', 'key', 'every'].map((k) => `    ${k}: ${many(ev[k])},\n`).join('') +
        `    fns: {${Object.keys(fns).filter((n) => !fns[n].global).map((n) => `${n}: f_${n}`).join(', ')}},\n  };\n },\n globals($, $g) {\n  const self = null;\n${globals} },\n` +
        ` gfns($, $g) {\n  return {\n${gfnsJs}  };\n },\n}`;
      return { ok: true, js: code, errors: [], info: { vars: [...inst], fns: Object.keys(fns).filter((n) => !fns[n].global), gfns: Object.keys(fns).filter((n) => fns[n].global), events: tree.filter((x) => x.k === 'event').map((x) => x.ev) } };
    } catch (e) {
      if (e.pn) return { ok: false, errors: [{ line: e.line, col: e.col, msg: e.message }] };
      throw e;
    }
  };
  /** Turn compiled code into a script module ({ make, globals }). */
  L.load = (code) => new Function('return ' + code)(); // eslint-disable-line no-new-func

  /** Rename a name in a script (only real uses of it, never inside text or comments). */
  L.rename = function (src, from, to) {
    let toks;
    try { toks = lex(src, false); } catch (e) { return src; }
    let out = '', at = 0;
    for (const t of toks) if (t.t === 'id' && t.v === from) { out += src.slice(at, t.s) + to; at = t.e; }
    return out + src.slice(at);
  };

  // =====================================================================
  // ready-made templates (written into the script: yours to change)
  // =====================================================================
  L.TEMPLATES = {
    platformer: { name: 'Platformer movement', icon: 'jump', desc: 'Run, jump, climb ladders, swim, drop through platforms',
      code: (p = {}) => `// ---- Platformer movement ----
// A template: it's your code now, change anything you like!
var run_speed = ${p.speed || 90}
var jump_height = ${p.jump || 3.5}   // in tiles

every frame {
  // run left and right
  var dir = key("right") - key("left")
  vx = dir * run_speed
  if dir != 0 {
    flip = dir < 0
  }
${p.anims && (p.anims.walk || p.anims.idle) ? `
  // animations: walk or stand while on the ground (in the air, the jump keeps playing)
  if on_ground or climbing {
    if dir != 0 {
      play_animation("${p.anims.walk || p.anims.idle}")
    } else {
      play_animation("${p.anims.idle || p.anims.walk}")
    }
  }
` : ''}
  // ladders: up or down starts climbing
  if on_ladder and (key("up") or key("down")) {
    climbing = true
  }
  if not on_ladder {
    climbing = false
  }

  if climbing {
    vy = (key("down") - key("up")) * run_speed * 0.7
  } else if in_water {
    vy = min(vy + gravity * 0.3 * dt, 70)
  } else {
    vy += gravity * dt
  }

  // jump (can_jump stays true for a moment after you run off a ledge)
  if key_pressed("space") and (can_jump or in_water or climbing) {
    climbing = false
    vy = -jump_speed(jump_height)${p.anims && p.anims.jump ? `
    play_animation("${p.anims.jump}")` : ''}
  }
  // let go of space early for a small hop
  if vy < 0 and not key("space") and not climbing {
    vy += gravity * dt
  }

  drop_through = key("down")   // fall through one-way platforms
  move_and_collide()
}
` },
    topdown: { name: 'Top-down movement', icon: 'controller', desc: 'Walk in any direction with the arrows or WASD',
      code: (p = {}) => `// ---- Top-down movement ----
// A template: it's your code now, change anything you like!
var walk_speed = ${p.speed || 80}

every frame {
  var dx = key("right") - key("left")
  var dy = key("down") - key("up")
  if dx != 0 and dy != 0 {
    // diagonals would be faster without this
    dx *= 0.7071
    dy *= 0.7071
  }
  vx = dx * walk_speed
  vy = dy * walk_speed
  if dx != 0 {
    flip = dx < 0
  }
  move_and_collide()
}
` },
    patrol: { name: 'Walk back and forth', icon: 'swap', desc: 'Walks, turns around at walls and ledges, falls with gravity',
      code: (p = {}) => `// ---- Walk back and forth ----
// A template: it's your code now, change anything you like!
var walk_speed = ${p.speed || 40}
var walk_dir = 1

every frame {
  vx = walk_dir * walk_speed
  vy += gravity * dt
  move_and_collide()
  if hit_wall${p.ledges === false ? '' : ' or (on_ground and ledge_ahead(walk_dir))'} {
    walk_dir = -walk_dir
  }
  flip = walk_dir < 0
}
` },
    falls: { name: 'Falls', icon: 'down', desc: 'Pulled down by gravity and lands on floors',
      code: () => `// ---- Falls ----
every frame {
  vy += gravity * dt
  move_and_collide()
}
` },
  };

  /** UI pieces: ready-made objects whose code is written into their script (yours to change). */
  L.KIT = {
    button: { name: 'Button', icon: 'ui', desc: 'Click it (or pick it with the arrow keys / a controller) to do something', w: 64, h: 20, label: 'Button',
      code: () => `// ---- Button ----
// A template: it's your code now, change anything you like!
// enabled = false greys it out so it can't be clicked.
when clicked {
  // what it does, like:  open_screen(Pause_Menu)  or  go_to(Level_1)  or  close_screen()
}
` },
    label: { name: 'Label', icon: 'text', desc: 'Words on the screen that can show any value: score, coins, time', w: 80, h: 12, label: 'Label',
      code: () => `// ---- Label ----
// A template: it's your code now, change anything you like!
// Change label to show any value, like:  label = "Coins: " + str(coins)
every frame {
  label = "Time: " + str(floor(time))
}
` },
    bar: { name: 'Bar', icon: 'heart', desc: 'Fills up to show health, energy, loading or progress', w: 64, h: 8,
      code: () => `// ---- Bar ----
// A template: it's your code now, change anything you like!
// value fills it up to max_value. Show anything, like:  value = Player.hp
when created {
  max_value = 100
}

every frame {
  value = 75
}
` },
    text: { name: 'Text', icon: 'text', desc: 'Words you type right in the room: titles, signs, instructions. No code needed (the T tool makes these)', w: 40, h: 10, label: 'Text', code: () => '' },
    panel: { name: 'Panel', icon: 'layers', desc: 'A box behind other pieces: menus, dialogue, shop windows. Stretches without blurring its corners', w: 120, h: 80, code: () => '' },
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = L;
  else PN.lang = L;
})();

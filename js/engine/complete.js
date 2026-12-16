'use strict';
/* Pixel Nest — code completion for scripts.
   suggest() works out what could go where you're typing:
     Player.|          → Player's properties, its own vars and commands
     other.|           → inside "when touching Coin", Coin's things
     e.| (e = nearest(Enemy)) → Enemy's things
     set_sprite("|     → your sprites (sounds for play_sound, songs for play_music …)
     when touching |   → object names
     pla|              → anything that starts that way (only after 2 letters, so it stays out of the way)
   This part has no DOM code; attach() adds the small popup to a script box. */
(function () {
  const L = typeof module !== 'undefined' && module.exports ? require('./lang.js') : PN.lang;
  const C = {};
  const WORD = /[A-Za-z0-9_]/;

  /** What a script defines: its vars (with what they start as), commands and globals. */
  function scan(src) {
    const vars = {}, fns = {}, globals = {}, gfns = {};
    for (const m of (src || '').matchAll(/^var\s+([A-Za-z_]\w*)\s*(?:=\s*(.*))?$/gm)) vars[m[1]] = (m[2] || '').trim();
    for (const m of (src || '').matchAll(/^\s*fn\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/gm)) fns[m[1]] = m[2].split(',').map((s) => s.trim()).filter(Boolean);
    for (const m of (src || '').matchAll(/^global\s+([A-Za-z_]\w*)\s*(?:=\s*(.*))?$/gm)) if (m[1] !== 'fn') globals[m[1]] = (m[2] || '').trim();
    for (const m of (src || '').matchAll(/^global\s+fn\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/gm)) gfns[m[1]] = m[2].split(',').map((s) => s.trim()).filter(Boolean);
    return { vars, fns, globals, gfns };
  }
  C.scan = scan;
  const under = (name) => String(name).replace(/ /g, '_');

  /** Which object a name stands for, if we can tell: an object's own name, me, other, or a value made from one. */
  function objectOf(name, before, info) {
    const byName = (n) => info.objects.find((o) => under(o.name) === n);
    if (byName(name)) return byName(name);
    if (name === 'me') return byName(info.self);
    if (name === 'other') {
      // the event we're inside: the last top-level "when …" / "every …" / "fn …" line above the caret
      const heads = [...before.matchAll(/^(when|every|fn)\b[^\n]*/gm)];
      const last = heads.length && heads[heads.length - 1][0];
      const m = last && /^when\s+touching\s+([A-Za-z_]\w*)/.exec(last);
      return m ? byName(m[1]) : null;
    }
    const esc = name.replace(/[$]/g, '');
    const made = [...before.matchAll(new RegExp(`\\b${esc}\\s*=\\s*(?:spawn|nearest|touching)\\(\\s*([A-Za-z_]\\w*)`, 'g'))];
    if (made.length) return byName(made[made.length - 1][1]);
    const direct = [...before.matchAll(new RegExp(`\\b${esc}\\s*=\\s*([A-Za-z_]\\w*)\\s*$`, 'gm'))];
    if (direct.length && byName(direct[direct.length - 1][1])) return byName(direct[direct.length - 1][1]);
    const loop = [...before.matchAll(new RegExp(`\\bfor\\s+${esc}\\s+in\\s+all\\(\\s*([A-Za-z_]\\w*)`, 'g'))];
    if (loop.length) return byName(loop[loop.length - 1][1]);
    return null;
  }
  /** What a name was first set to in this script ("[" a list, "{" a map …), for list and map helpers. */
  function startValue(name, src) {
    const m = new RegExp(`\\b(?:var|global)\\s+${name}\\s*=\\s*(.*)`).exec(src);
    return m ? m[1].trim() : null;
  }

  const propItems = () => [
    ...Object.entries(L.PROPS).map(([k, v]) => ({ label: k, kind: v[1] ? 'property' : 'read only', help: v[2] })),
    { label: 'alive', kind: 'read only', help: 'false once it has been destroyed' },
  ];
  const fnInsert = (name, takesArgs) => ({ insert: name + '()', caretBack: takesArgs ? 1 : 0 });

  /** The members of one object: its properties, then its own vars and commands. */
  function membersOf(o, info) {
    const s = scan(o.script);
    return [
      ...Object.entries(s.vars).map(([k, v]) => ({ label: k, kind: o.name + '’s var', help: v ? `var ${k} = ${v}` : `var ${k}`, rank: 0 })),
      ...Object.entries(s.fns).map(([k, p]) => ({ label: k, kind: o.name + '’s command', help: `fn ${k}(${p.join(', ')})`, rank: 0, ...fnInsert(k, p.length) })),
      ...propItems().map((x) => ({ ...x, rank: 1 })),
    ];
  }

  /**
   * Suggestions at a caret. info = { objects: [{name, script}], rooms: [names], self: object name,
   *   assets: { sprite: [names], sfx: [names], music: [names] }, folders: [names] }.
   * Returns null, or { from, to, word, items: [{label, kind, help, insert?, caretBack?}] }.
   */
  C.suggest = function (src, caret, info, opts = {}) {
    const lineStart = src.lastIndexOf('\n', caret - 1) + 1;
    const before = src.slice(0, caret), lineBefore = src.slice(lineStart, caret);
    let endOfWord = caret;
    while (endOfWord < src.length && WORD.test(src[endOfWord])) endOfWord++;
    // inside a comment: nothing
    const quotes = (lineBefore.replace(/\\"/g, '').match(/"/g) || []).length;
    if (quotes % 2 === 0 && /\/\//.test(lineBefore.replace(/"[^"]*"/g, ''))) return null;
    // ---- inside "…": names from your Nest Library, key names, tile types
    if (quotes % 2 === 1) {
      const partial = /"([^"]*)$/.exec(lineBefore)[1];
      let end = caret;
      while (end < src.length && src[end] !== '"' && src[end] !== '\n') end++;
      const call = /([A-Za-z_]\w*)\s*\(\s*(?:[^()"]*,\s*)?"[^"]*$/.exec(lineBefore);
      const keyEvent = /\bkey\s+(?:pressed|released|held)\s+"[^"]*$/.test(lineBefore);
      const fn = call && call[1];
      let names = null, kind = '';
      if (['set_sprite', 'play_animation', 'draw_sprite'].includes(fn)) { names = info.assets.sprite || []; kind = 'sprite'; }
      else if (fn === 'play_sound') { names = info.assets.sfx || []; kind = 'sound'; }
      else if (fn === 'play_music') { names = info.assets.music || []; kind = 'song'; }
      else if (fn === 'show' || fn === 'hide') { names = info.folders || []; kind = 'folder'; }
      else if (['go_to', 'open_screen', 'close_screen', 'screen_open'].includes(fn)) { names = info.rooms || []; kind = 'room'; }
      else if (fn === 'touching_tile') { names = ['solid', 'platform', 'ladder', 'water', 'hazard']; kind = 'tile type'; }
      else if (['burst', 'start_particles', 'stop_particles'].includes(fn)) { names = info.effects || []; kind = 'particle effect'; }
      else if (fn === 'read_data' || fn === 'data_row') {
        const second = fn === 'data_row' && /data_row\s*\(\s*"([^"]*)"\s*,\s*"[^"]*$/.exec(lineBefore);
        const t = second && (info.tables || []).find((x) => x.name.toLowerCase() === second[1].toLowerCase());
        if (second) { names = t ? t.rows : []; kind = 'row'; } else { names = (info.tables || []).map((x) => x.name); kind = 'data table'; }
      }
      else if (keyEvent || ['key', 'key_pressed', 'key_released'].includes(fn)) {
        const acts = (info.actions || []).map((n) => ({ label: n, kind: 'your control', rank: 0 }));
        const keys = ['left', 'right', 'up', 'down', 'space', 'enter', 'shift', 'tab', 'backspace', ...'abcdefghijklmnopqrstuvwxyz', ...'0123456789'].map((n) => ({ label: n, kind: 'key', rank: 1 }));
        const pads = L.PAD.map((n) => ({ label: 'pad_' + n, kind: 'controller', rank: 2 }));
        const items = rank([...acts, ...keys, ...pads], partial, true);
        return items.length ? { from: caret - partial.length, to: end, word: partial, items } : null;
      }
      if (!names) return null;
      const items = rank(names.map((n) => ({ label: n, kind })), partial, true);
      return items.length ? { from: caret - partial.length, to: end, word: partial, items } : null;
    }
    const wm = /[A-Za-z_]\w*$/.exec(lineBefore);
    const word = wm ? wm[0] : '';
    const from = caret - word.length;
    if (/[0-9.]$/.test(lineBefore.slice(0, lineBefore.length - word.length)) && /\d\.$/.test(lineBefore.slice(0, lineBefore.length - word.length))) return null; // 2.5
    // ---- after a dot: what that thing has
    const dot = /([A-Za-z_]\w*)\s*\.\s*$/.exec(lineBefore.slice(0, lineBefore.length - word.length));
    if (dot) {
      const target = dot[1];
      let items;
      const o = objectOf(target, before, info);
      if (o) items = membersOf(o, info);
      else {
        const sv = startValue(target, src) || '';
        if (sv.startsWith('[')) items = ['add', 'remove', 'remove_at', 'contains', 'len'].map((k) => ({ label: k, kind: 'list command', help: L.FNS[k][3], insert: k + '()', caretBack: 1 }));
        else if (sv.startsWith('{')) items = [...sv.matchAll(/([A-Za-z_]\w*)\s*:/g)].map((m) => ({ label: m[1], kind: 'in the map', help: `${target}.${m[1]}` }));
        else if (info.rooms.some((r) => under(r) === target)) items = [{ label: 'name', kind: 'read only', help: 'The room’s name' }];
        else items = propItems(); // most likely an object we can't see from here
      }
      items = rank(items, word, true);
      return items.length ? { from, to: endOfWord, word, items, member: true } : null;
    }
    // ---- right after "when touching" / "when" / "every"
    const pre = lineBefore.slice(0, lineBefore.length - word.length);
    if (/^\s*when\s+touching\s+$/.test(pre)) return pack([...info.objects.map((o) => ({ label: under(o.name), kind: 'object' })), ...(info.folders || []).map((f) => ({ label: under(f), kind: 'group', help: 'Every object in this folder' }))], word, from, endOfWord, true);
    if (/^\s*when\s+$/.test(pre)) return pack([['created', 'Once, when it appears'], ['clicked', 'When you click on it'], ['touching', 'When it starts touching another object'], ['key', 'when key pressed "space"'], ['destroyed', 'Just before it’s removed']].map(([k, h]) => ({ label: k, kind: 'event', help: h })), word, from, endOfWord, true);
    if (/^\s*every\s+$/.test(pre)) return pack([{ label: 'frame', kind: 'event', help: '60 times a second' }], word, from, endOfWord, true);
    if (/^\s*when\s+key\s+$/.test(pre)) return pack(['pressed', 'released', 'held'].map((k) => ({ label: k, kind: 'event' })), word, from, endOfWord, true);
    if (/\b(var|global|fn)\s+$/.test(pre)) return null; // naming something new
    // ---- a plain word: only once you've typed 2 letters (or asked with Ctrl+Space)
    if (word.length < (opts.force ? 0 : 2)) return null;
    const own = scan(src), all = [];
    const seen = new Set();
    const addAll = (list) => { for (const x of list) if (!seen.has(x.label)) { seen.add(x.label); all.push(x); } };
    // locals made above the caret
    addAll([...before.matchAll(/\bvar\s+([A-Za-z_]\w*)/g)].reverse().map((m) => ({ label: m[1], kind: own.vars[m[1]] != null ? 'your var' : 'value', help: own.vars[m[1]] ? `var ${m[1]} = ${own.vars[m[1]]}` : '', rank: 0 })));
    addAll([...before.matchAll(/\bfor\s+([A-Za-z_]\w*)\s+in\b/g)].map((m) => ({ label: m[1], kind: 'value', rank: 0 })));
    addAll(Object.entries(own.fns).map(([k, p]) => ({ label: k, kind: 'your command', help: `fn ${k}(${p.join(', ')})`, rank: 0, ...fnInsert(k, p.length) })));
    const shared = {};
    for (const o of info.objects) Object.assign(shared, scan(o.script).gfns);
    Object.assign(shared, own.gfns);
    addAll(Object.entries(shared).map(([k, p]) => ({ label: k, kind: 'shared command', help: `global fn ${k}(${p.join(', ')})`, rank: 0, ...fnInsert(k, p.length) })));
    const globals = {};
    for (const o of info.objects) Object.assign(globals, scan(o.script).globals);
    Object.assign(globals, own.globals);
    addAll(Object.entries(globals).map(([k, v]) => ({ label: k, kind: 'global', help: v ? `global ${k} = ${v}` : '', rank: 0 })));
    addAll(info.objects.map((o) => ({ label: under(o.name), kind: 'object', help: 'An object: ' + under(o.name) + '.x, ' + under(o.name) + '.hp …', rank: 1 })));
    addAll(info.rooms.map((r) => ({ label: under(r), kind: 'room', help: `go_to(${under(r)})`, rank: 2 })));
    addAll((info.folders || []).map((f) => ({ label: under(f), kind: 'group', help: `A folder is a group: all(${under(f)}), count(${under(f)})`, rank: 2 })));
    addAll(Object.entries(L.FNS).map(([k, f]) => ({ label: k, kind: 'command', help: f[3], rank: 1, ...fnInsert(k, f[1] > 0) })));
    addAll(Object.entries(L.PROPS).map(([k, v]) => ({ label: k, kind: v[1] ? 'property' : 'read only', help: v[2], rank: 2 })));
    addAll(Object.entries(L.ENV).map(([k, v]) => ({ label: k, kind: 'game value', help: v[1], rank: 2 })));
    addAll(['other'].map((k) => ({ label: k, kind: 'value', help: 'Inside when touching: the one you touched', rank: 2 })));
    addAll(L.KEYWORDS.map((k) => ({ label: k, kind: 'keyword', rank: 3 })));
    return pack(all, word, from, endOfWord, false);
  };
  function pack(list, word, from, to, keepExact) {
    const items = rank(list, word, keepExact);
    return items.length ? { from, to, word, items } : null;
  }
  /** Starts-with first, then contains; your own names before built-ins; shorter first. Drops an exact match that's all there is. */
  function rank(list, word, keepExact) {
    const w = word.toLowerCase();
    const scored = [];
    for (const x of list) {
      const l = x.label.toLowerCase();
      const at = w ? l.indexOf(w) : 0;
      if (at < 0) continue;
      scored.push({ x, s: (at === 0 ? 0 : 100) + (x.rank || 0) * 10 + Math.min(9, l.length / 4) });
    }
    scored.sort((a, b) => a.s - b.s || a.x.label.localeCompare(b.x.label));
    const out = scored.slice(0, 60).map((s) => s.x);
    if (!keepExact && out.length === 1 && out[0].label === word) return []; // already typed it
    if (keepExact && out.length === 1 && out[0].label === word && word) return [];
    return out;
  }

  // =====================================================================
  // "What is this?" — explain one word of a script in plain language
  // =====================================================================
  // [what it does, an example, a tip (optional)]. Words not here use their one-line help from lang.js.
  const TEACH = {
    // numbers
    min: ['Gives back the smallest of the numbers you give it.', 'min(5, 9, 2)   is 2', 'Use it as a ceiling: hp = min(hp + 10, 100) heals, but never past 100.'],
    max: ['Gives back the biggest of the numbers you give it.', 'max(5, 9, 2)   is 9', 'Use it as a floor: streak = max(0, streak - 1) goes down, but never below 0.'],
    clamp: ['Keeps a number between a lowest and a highest value. Too small becomes the lowest, too big becomes the highest.', 'clamp(150, 0, 100)   is 100\nclamp(-5, 0, 100)   is 0', 'hp = clamp(hp, 0, 100) keeps health in range in one line.'],
    abs: ['Removes the minus sign: how big a number is, whichever way it points.', 'abs(-3)   is 3\nabs(3)   is 3', 'if abs(vx) < 5 { … } means “almost standing still”, moving left or right.'],
    sign: ['Tells you which way a number points: -1 if below zero, 1 if above, 0 if zero.', 'sign(-40)   is -1\nsign(12)   is 1', 'flip = sign(vx) < 0 faces the way you move.'],
    round: ['Rounds to the nearest whole number.', 'round(2.6)   is 3\nround(2.4)   is 2', 'Show money without decimals: text("Coins: " + round(coins), 4, 4)'],
    floor: ['Rounds down to a whole number.', 'floor(2.9)   is 2', 'Which tile am I on? floor(x / 16)'],
    ceil: ['Rounds up to a whole number.', 'ceil(2.1)   is 3', 'How many pages for 25 items, 10 per page? ceil(25 / 10) is 3.'],
    sqrt: ['The square root: the number that, times itself, gives this one.', 'sqrt(16)   is 4', 'For distances, distance_to() already does the maths for you.'],
    lerp: ['Finds a spot part of the way from one number to another. 0 is the start, 1 is the end, 0.5 is halfway.', 'lerp(0, 100, 0.25)   is 25', 'Smooth following: x = lerp(x, Player.x, 0.1) every frame glides toward the player.'],
    sin: ['A smooth wave that goes from -1 to 1 and back as the angle (in degrees) grows.', 'y = start_y + sin(time * 180) * 4', 'Great for floating coins, bobbing and pulsing glows.'],
    cos: ['Like sin, a quarter of a wave later. sin and cos together make circles.', 'x = cx + cos(time * 90) * 30\ny = cy + sin(time * 90) * 30', 'That pair moves something in a circle around cx, cy.'],
    random: ['A random number, with decimals. No numbers: 0 to 1. One number: 0 to it. Two numbers: between them.', 'vx = random(150, 250)', 'For a whole number (like a dice roll) use random_int.'],
    random_int: ['A random whole number between two numbers. Both ends can come up.', 'dice = random_int(1, 6)', ''],
    choose: ['Picks one of the things you give it at random. Give it a list and it picks one item.', 'vx = 200 * choose(-1, 1)\nset_sprite(choose("red", "blue"))', ''],
    str: ['Turns a number into text, so you can put it in a message.', 'text("Level " + str(level), 4, 4)', ''],
    num: ['Turns text into a number, like "5" into 5.', 'num("5") + 1   is 6', ''],
    // lists and maps
    len: ['How many: items in a list, letters in text, or names in a map.', 'len(["a", "b", "c"])   is 3', ''],
    add: ['Puts an item at the end of a list.', 'add(bag, "key")', ''],
    remove: ['Takes an item out of a list (the first one that matches).', 'remove(bag, "key")', ''],
    remove_at: ['Takes out the item at a spot in a list. The first spot is 0.', 'remove_at(bag, 0)   removes the first item', ''],
    contains: ['true if the item is in the list (or the name is in the map, or the words are in the text).', 'if contains(bag, "key") { open() }', ''],
    keys: ['A list of every name in a map.', 'keys({hp: 3, speed: 2})   is ["hp", "speed"]', ''],
    // a few others that are easy to misread
    dt: ['How many seconds passed since the last frame, about 0.016. Multiply by it so things change “per second” instead of “per frame”.', 'timer -= dt\nstreak -= 25 * dt   (25 per second)', 'Without it, an every frame change happens 60 times a second.'],
    time: ['How many seconds since this room started. It keeps counting up.', 'y = 50 + sin(time * 180) * 4', ''],
    me: ['This copy of the object itself, to hand to other commands.', 'Boss.target = me', ''],
    other: ['Inside when touching: the thing you just touched.', 'when touching Coin {\n  destroy(other)\n}', ''],
    print: ['Shows a message in the play window while you test. Players never see it in your finished game.', 'print("hp is", hp)', 'The quickest way to check what a value is.'],
    // keywords
    var: ['Makes a value with a name. At the top of a script, each copy of the object gets its own. Inside an event, it only lasts for that moment.', 'var hp = 100', ''],
    global: ['Makes a value the whole game shares: every script can read and change it, and it stays between rooms. global fn makes a command every object can use.', 'global score = 0\nglobal fn heal_all() { … }', 'Use global for things like score, coins and settings.'],
    when: ['Starts an event: code that runs when something happens.', 'when clicked {\n  cookies += 1\n}', 'Events: when created, when clicked, when touching …, when key pressed …, when destroyed.'],
    every: ['Starts code that runs over and over: every frame (60 times a second) or every few seconds.', 'every 1 second {\n  cookies += per_second\n}', ''],
    after: ['Runs code later, once, after a wait. The rest of the script keeps going meanwhile.', 'after 5 seconds {\n  boost = 1\n}', ''],
    fn: ['Makes your own command, with a name you choose.', 'fn heal(amount) {\n  hp += amount\n}\n…\nheal(20)', 'Other objects can call it too: Player.heal(20). Write global fn to make one every script can use by name, with no copies.'],
    if: ['Runs code only when something is true.', 'if hp <= 0 {\n  destroy()\n}', 'Compare with == != < > <= >= and mix with and, or, not.'],
    else: ['After an if: what to do when it was not true. else if checks another thing.', 'if score > 10 { win() } else { lose() }', ''],
    while: ['Keeps running its code as long as something stays true. Make sure it becomes false, or it never stops!', 'while hp < 100 {\n  hp += 1\n}', ''],
    repeat: ['Runs its code a number of times.', 'repeat 3 {\n  spawn(Coin, x, y)\n}', ''],
    for: ['Counts through numbers, or goes through every item in a list, one at a time.', 'for i in 1 to 5 { … }\nfor e in all(Enemy) { e.hp -= 1 }', ''],
    in: ['Part of for: for item in list.', 'for e in all(Enemy) { … }', ''],
    to: ['Part of for: count from one number to another (both ends included).', 'for i in 1 to 10 { … }', ''],
    return: ['Inside your own fn: stop here and give a value back.', 'fn double(n) {\n  return n * 2\n}', ''],
    break: ['Stops a loop (while, repeat, for) right away.', 'for e in all(Enemy) {\n  if e.boss { break }\n}', ''],
    continue: ['Skips the rest of this turn of a loop and goes on to the next one.', 'for e in all(Enemy) {\n  if e.hp <= 0 { continue }\n  …\n}', ''],
    and: ['Both must be true.', 'if key("left") and on_floor { … }', ''],
    or: ['At least one must be true.', 'if hp <= 0 or y > room_height { restart_room() }', ''],
    not: ['Flips true and false.', 'if not on_floor { … }', ''],
    true: ['Yes / on.', 'var open = true', ''],
    false: ['No / off.', 'var open = false', ''],
    nothing: ['No value at all, like when nearest() finds nothing.', 'var e = nearest(Enemy)\nif e != nothing { … }', ''],
  };
  const EVENT_WORDS = {
    created: ['when created', 'Runs once, the moment this object appears.', 'when created {\n  hp = 100\n}'],
    clicked: ['when clicked', 'Runs when you click on this object.', 'when clicked {\n  cookies += 1\n}'],
    destroyed: ['when destroyed', 'Runs just before this object is removed.', 'when destroyed {\n  burst("Sparkle")\n}'],
    frame: ['every frame', 'Runs 60 times a second, for as long as the object is there.', 'every frame {\n  x += 1\n}'],
    pressed: ['when key pressed', 'Runs once when a key goes down.', 'when key pressed "space" { jump() }'],
    released: ['when key released', 'Runs once when a key is let go.', 'when key released "space" { … }'],
    held: ['when key held', 'Runs every frame while a key is down.', 'when key held "right" { x += 2 }'],
    second: ['every … second', 'Part of a timer: every 1 second { … }', 'every 1 second {\n  cookies += per_second\n}'],
    seconds: ['every … seconds', 'Part of a timer: every 2 seconds { … } or after 2 seconds { … }', 'every 2 seconds {\n  spawn(Enemy, 0, 0)\n}'],
  };
  /** Little typo finder for "Did you mean …?". */
  function near(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  /** The word at a spot in the text (letters, digits, _), or the selection if it's one word. */
  C.wordAt = function (src, pos, selEnd) {
    if (selEnd != null && selEnd > pos) { const s = src.slice(pos, selEnd).trim(); return /^[A-Za-z_]\w*$/.test(s) ? s : null; }
    let a = pos, b = pos;
    while (a > 0 && WORD.test(src[a - 1])) a--;
    while (b < src.length && WORD.test(src[b])) b++;
    const w = src.slice(a, b);
    return /^[A-Za-z_]\w*$/.test(w) ? w : null;
  };
  /**
   * Explain one word. line = the line it is on (some words mean different things in different places).
   * Returns { word, kind, what, example, tip, known }.
   */
  C.explain = function (word, src, info, line = '') {
    const out = (kind, what, example = '', tip = '') => ({ word, kind, what, example, tip, known: true });
    const split = (h) => { const i = String(h || '').indexOf(' — '); return i > 0 ? [h.slice(i + 3), h.slice(0, i)] : [h, '']; };
    const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;
    const own = scan(src);
    // event words, where they're used as one
    if (/^\s*when\s+key\b/.test(line) && word === 'key') return out('event', 'when key pressed / released / held starts code that runs when a key goes down, is let go, or while it’s held.', 'when key pressed "space" {\n  vy = -200\n}');
    if (/^\s*when\s+touching\b/.test(line) && word === 'touching') return out('event', 'Runs once when this object starts touching another object (or anything in a folder). The one you touched is called other.', 'when touching Coin {\n  coins += 1\n  destroy(other)\n}');
    if (EVENT_WORDS[word] && /^\s*(when|every|after)\b/.test(line)) { const [t, w, ex] = EVENT_WORDS[word]; return out('event · ' + t, w, ex); }
    // your own names
    if (own.fns[word]) return out('your command', `A command you made in this script. It takes ${own.fns[word].length ? own.fns[word].join(', ') : 'nothing'}.`, `${word}(${own.fns[word].join(', ')})`, 'Change what it does by editing its fn block.');
    for (const o of [{ name: info.self, script: src }, ...info.objects]) {
      const g = scan(o.script).gfns;
      if (g[word]) return out('shared command', `A command every object can use, made with global fn in ${o.name}’s script. It takes ${g[word].length ? g[word].join(', ') : 'nothing'}. Inside it, x, y and set_sprite act on whichever object used it.`, `${word}(${g[word].join(', ')})`, 'Change what it does in its global fn block. Every object that uses it gets the change.');
    }
    if (own.vars[word] != null) return out('your var', `A value this object keeps (each copy has its own). It starts as ${own.vars[word] || 'nothing'}.`, `var ${word} = ${own.vars[word] || ''}`.trim());
    for (const o of [{ name: info.self, script: src }, ...info.objects]) {
      const g = scan(o.script).globals;
      if (g[word] != null) return out('global', `A value the whole game shares, made in ${o.name}’s script. Every script can read and change it, and it stays when you change rooms.`, `global ${word} = ${g[word] || ''}`.trim());
    }
    const local = new RegExp(`\\b(?:var\\s+${word}\\b|for\\s+${word}\\s+in\\b)`).test(src);
    if (local) return out('value', `A value made inside one event or loop in this script: it only lasts while that code runs.`);
    const obj = info.objects.find((o) => under(o.name) === word);
    if (obj) return out('object', `${obj.name} is one of your objects. ${word}.x, ${word}.hp … read the first one in the room; use all(${word}) for every copy.`, `if distance_to(${word}) < 40 { … }`);
    if (info.rooms.some((r) => under(r) === word)) return out('room', 'One of your rooms.', `go_to(${word})`);
    if ((info.folders || []).some((f) => under(f) === word)) return out('folder (group)', 'A folder of objects. It works as a group: everything in it counts.', `count(${word})\nwhen touching ${word} { … }`);
    // the language
    if (TEACH[word] && !L.FNS[word]) { const [w, ex, tip] = TEACH[word]; return out(L.KEYWORDS.includes(word) ? 'keyword' : L.ENV[word] ? 'game value' : 'value', w, ex, tip); }
    if (L.FNS[word]) {
      const f = L.FNS[word];
      if (TEACH[word]) { const [w, ex, tip] = TEACH[word]; return out('command', w, ex, tip); }
      const [w, ex] = split(f[3]);
      return out('command', cap(w), ex || `${word}(…)`);
    }
    if (L.PROPS[word]) {
      const p = L.PROPS[word];
      return out(p[1] ? 'property of this object' : 'property (read only)', cap(p[2]) + (p[1] ? '' : '. You can read it, but not change it.'), p[1] ? `${word} = …\nPlayer.${word}` : `if ${word} { … }`, p[1] ? 'Another object’s: Player.' + word + ', or other.' + word + ' inside when touching.' : '');
    }
    if (L.ENV[word]) return out('game value', cap(L.ENV[word][1]) + '.', `print(${word})`);
    if (EVENT_WORDS[word]) { const [t, w, ex] = EVENT_WORDS[word]; return out('event · ' + t, w, ex); }
    if (word === 'self') return out('value', 'This object. self.x is the same as x.', 'self.hp -= 1');
    // unknown: a typo?
    const all = [...Object.keys(L.FNS), ...Object.keys(L.PROPS), ...Object.keys(L.ENV), ...L.KEYWORDS, ...Object.keys(own.fns), ...Object.keys(own.gfns), ...info.objects.flatMap((o) => Object.keys(scan(o.script).gfns)), ...Object.keys(own.vars), ...info.objects.map((o) => under(o.name))];
    const best = all.map((n) => [n, near(word.toLowerCase(), n.toLowerCase())]).filter((x) => x[1] <= (word.length > 4 ? 2 : 1)).sort((a, b) => a[1] - b[1])[0];
    return { word, kind: 'unknown', what: best ? `Pixel Nest doesn’t know “${word}”. Did you mean ${best[0]}?` : `Pixel Nest doesn’t know “${word}”. If it’s a value you want, make it first: var ${word} = 0 (or global ${word} = 0).`, example: '', tip: '', known: false, suggest: best ? best[0] : null };
  };

  // =====================================================================
  // the popup (browser only)
  // =====================================================================
  /**
   * Add completion to a script textarea. getInfo() gives the info for suggest().
   * Returns { input(e), key(e) → true when it used the key, close() }.
   */
  C.attach = function (ta, getInfo) {
    const el = PN.util.el;
    let pop = null, list = null, help = null, sug = null, sel = 0, charW = 0, busy = false;
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    function close() { if (pop) pop.remove(); pop = null; sug = null; }
    function measure() {
      if (charW) return charW;
      const probe = el('span', { style: { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre', font: getComputedStyle(ta).font } }, 'M'.repeat(40));
      document.body.append(probe);
      charW = probe.getBoundingClientRect().width / 40 || 7.8;
      probe.remove();
      return charW;
    }
    function open(force) {
      sug = C.suggest(ta.value, ta.selectionStart, getInfo(), { force });
      if (!sug) return close();
      sel = 0;
      if (!pop) {
        pop = el('div', { class: 'ac-pop' });
        list = el('div', { class: 'ac-list' });
        help = el('div', { class: 'ac-help' });
        pop.append(list, help);
        pop.addEventListener('mousedown', (e) => e.preventDefault()); // keep typing focus in the script
        document.body.append(pop);
      }
      draw();
      place();
    }
    function draw() {
      list.innerHTML = '';
      const w = sug.word.toLowerCase();
      sug.items.forEach((x, i) => {
        const at = w ? x.label.toLowerCase().indexOf(w) : -1;
        const name = at >= 0 ? esc(x.label.slice(0, at)) + '<u>' + esc(x.label.slice(at, at + w.length)) + '</u>' + esc(x.label.slice(at + w.length)) : esc(x.label);
        const row = el('div', { class: 'ac-item' + (i === sel ? ' on' : ''), onclick: () => { sel = i; accept(); } }, el('b', { html: name }), el('span', null, x.kind || ''));
        row.addEventListener('mousemove', () => { if (sel !== i) { sel = i; mark(); } });
        list.append(row);
      });
      mark();
    }
    function mark() {
      [...list.children].forEach((r, i) => r.classList.toggle('on', i === sel));
      const x = sug.items[sel], row = list.children[sel];
      if (row) { if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop; else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight; }
      help.innerHTML = (x && x.help ? esc(x.help) + ' · ' : '') + '<kbd>Tab</kbd> to use · <kbd>Esc</kbd> to close';
    }
    function place() {
      const v = ta.value, from = sug.from;
      const ls = v.lastIndexOf('\n', from - 1) + 1, line = v.slice(0, from).split('\n').length - 1, col = from - ls;
      const r = ta.getBoundingClientRect(), cs = getComputedStyle(ta);
      const lh = parseFloat(cs.lineHeight) || 19.5, padT = parseFloat(cs.paddingTop) || 8, padL = parseFloat(cs.paddingLeft) || 12;
      const x = r.left + padL + col * measure() - ta.scrollLeft - 9;
      const yLine = r.top + padT + line * lh - ta.scrollTop;
      pop.style.left = Math.max(4, Math.min(innerWidth - pop.offsetWidth - 4, x)) + 'px';
      const below = yLine + lh + 2;
      pop.style.top = (below + pop.offsetHeight > innerHeight - 4 ? Math.max(4, yLine - pop.offsetHeight - 2) : below) + 'px';
    }
    function accept() {
      const x = sug && sug.items[sel];
      if (!x) return close();
      let text = x.insert || x.label, back = x.caretBack || 0;
      if (x.insert && ta.value[sug.to] === '(') { text = x.label; back = 0; } // brackets already there
      const { from, to } = sug;
      close();
      busy = true; // the insert below fires its own input event: don't reopen on it
      ta.focus();
      ta.setSelectionRange(from, to);
      if (!document.execCommand('insertText', false, text)) { ta.setRangeText(text, from, to, 'end'); ta.dispatchEvent(new Event('input')); }
      busy = false;
      const at = from + text.length - back;
      ta.setSelectionRange(at, at);
    }
    return {
      /** After typing: open or update (deleting only updates an open list). */
      input(e) {
        if (busy || !e || !e.inputType) return;
        if (e.inputType === 'insertText' || e.inputType === 'insertCompositionText') {
          const ch = e.data || '';
          if (/^[A-Za-z0-9_."]$/.test(ch) || (ch === ' ' && /\b(when|touching|every|key)\s$/.test(ta.value.slice(Math.max(0, ta.selectionStart - 10), ta.selectionStart)))) open(false);
          else close();
        } else if (e.inputType === 'deleteContentBackward' && pop) open(false);
        else close();
      },
      /** Keys while the list is open. */
      key(e) {
        if ((e.ctrlKey || e.metaKey) && e.code === 'Space') { open(true); return true; }
        if (!pop || !sug) return false;
        if (e.key === 'ArrowDown') { sel = (sel + 1) % sug.items.length; mark(); return true; }
        if (e.key === 'ArrowUp') { sel = (sel - 1 + sug.items.length) % sug.items.length; mark(); return true; }
        if (e.key === 'Tab' || e.key === 'Enter') { accept(); return true; }
        if (e.key === 'Escape') { close(); return true; }
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) close();
        return false;
      },
      close,
      isOpen: () => !!pop,
      items: () => (sug ? sug.items.map((x) => x.label) : []),
    };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = C;
  else PN.complete = C;
})();

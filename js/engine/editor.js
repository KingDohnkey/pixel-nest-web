'use strict';
/* Pixel Nest — the game editor (Editor tab): explorer on the left, the room in the middle,
   properties on the right, the object's script at the bottom. */
(function () {
  const U = PN.util, el = U.el, G = PN.game, V = PN.roomView, DB = PN.db;
  const $ = (id) => document.getElementById(id);
  const ico = (n, s = 12) => PN.icon(n, s);
  const px = (n, s = 12, cls) => PN.iconEl(n, s, cls);
  const toast = (m) => PN.ui.toast(m);

  // ---------------- a few more pixel icons for the editor (same style as the mascot) ----------------
  Object.assign(PN.pixelIcons, {
    screen: ['kkkkkkkkk...', 'kccccccck...', 'kccgggcck...', 'kcgggkkkkkkk', 'kgggkvvvvvvk', 'kkkkkwwwwwwk', '....kwkkkwwk', '....kwwwwwwk', '....kwkkkkwk', '....kwwwwwwk', '....kkkkkkkk', '............'],
    button: ['............', '............', '.kkkkkkkkkk.', 'kpwwwwwwwwpk', 'kppppppppppk', 'kppkkkkkkppk', 'kppppppppppk', 'kPPPPPPPPPPk', '.kkkkkkkkkk.', '.....kk.....', '.....kwk....', '.....kwwk...'],
    label: ['............', 'kkkkkkkkkk..', 'kwwwwwwwwk..', 'kkkkwwkkkk..', '...kwwk.....', '...kwwk.kkkk', '...kwwk.kssk', '...kwwk.kkkk', '...kwwk.....', '...kkkk.kkkk', '........kssk', '........kkkk'],
    bar: ['............', '............', '............', 'kkkkkkkkkkkk', 'krwwrrrkSSSk', 'krrrrrrkSSSk', 'kRRRRRRkSSSk', 'kkkkkkkkkkkk', '............', '............', '............', '............'],
    panel: ['kkkkkkkkkkkk', 'kvvvvvvvvvvk', 'kkkkkkkkkkkk', 'kssssssssssk', 'kswwwwwwwwsk', 'kswkkkkkkwsk', 'kswwwwwwwwsk', 'kswkkkkwwwsk', 'kswwwwwwwwsk', 'kssssssssssk', 'kkkkkkkkkkkk', '............'],
    cursor: ['.k..........', '.kk.........', '.kwk........', '.kwwk.......', '.kwwwk......', '.kwwwwk.....', '.kwwwwwk....', '.kwwwkkkk...', '.kwkwk......', '.kk.kwk.....', '.k...kwk....', '......kk....'],
    room: ['............', '.kkkkkkkkkk.', '.kccccccyyk.', '.kccccccyyk.', '.kcccccccck.', '.kccgccccck.', '.kcgggccgck.', '.kgggggggGk.', '.kbbbbbbbbk.', '.knnnnnnnnk.', '.kkkkkkkkkk.', '............'],
    object: ['............', '..kkkkkkkk..', '.kvvvvvvvvk.', '.kvvvvvvvvk.', '.kvwkvvwkvk.', '.kvwkvvwkvk.', '.kvvvvvvvvk.', '.kVvvvvvvVk.', '.kVVVVVVVVk.', '..kkkkkkkk..', '............', '............'],
    camera: ['............', '............', '..kkk.......', '.kkkkkkkkkk.', '.ksskkkkssk.', '.kskccccksk.', '.kskcwccksk.', '.kskccccksk.', '.ksskkkkssk.', '.kkkkkkkkkk.', '............', '............'],
    zone: ['............', '.kkk.kk.kkk.', '.k........k.', '.k.vvvvvv.k.', '...vvvvvv...', '.k.vvvvvv.k.', '.k.vvvvvv.k.', '...vvvvvv...', '.k.vvvvvv.k.', '.k........k.', '.kkk.kk.kkk.', '............'],
    solid: ['............', '.kkkkkkkkkk.', '.krrRrrRrrk.', '.krRrrRrrRk.', '.kRrrRrrRrk.', '.krrRrrRrrk.', '.krRrrRrrRk.', '.kRrrRrrRrk.', '.krrRrrRrrk.', '.krRrrRrrRk.', '.kkkkkkkkkk.', '............'],
    flag: ['............', '..kkkkkk....', '..kppppPkk..', '..kppppppPk.', '..kpppppPk..', '..kkkkkkk...', '..k.........', '..k.........', '..k.........', '..k.........', '.kkk........', '............'],
  });

  const E = (PN.editor = { roomId: null, pick: null }); // pick = explorer selection { kind, id }
  const TOOLS = [
    ['select', 'cursor', 'Select and move <kbd>V</kbd>', 'v'],
    ['place', 'object', 'Place the chosen object <kbd>P</kbd>', 'p'],
    ['brush', 'brush', 'Paint tiles <kbd>B</kbd> — Alt+click picks a tile, <kbd>Q</kbd> turns it, <kbd>X</kbd>/<kbd>Y</kbd> mirror it', 'b'],
    ['rect', 'rect', 'Fill a rectangle with tiles <kbd>R</kbd>', 'r'],
    ['erase', 'eraser', 'Erase tiles <kbd>E</kbd> (or right-click while painting)', 'e'],
    ['text', 'text', 'Write text anywhere: click in the room and type <kbd>T</kbd>', 't'],
    ['camera', 'camera', 'Move the camera <kbd>C</kbd>', 'c'],
    ['zone', 'zone', 'Draw a camera zone <kbd>Z</kbd>', 'z'],
    ['hand', 'hand', 'Pan the view <kbd>H</kbd> (or hold Space)', 'h'],
  ];
  let scriptOpen = true, scriptBig = false;
  try { scriptOpen = localStorage.getItem('pixelnest.scriptOpen') !== '0'; } catch (e) { /* ignore */ }

  // =====================================================================
  // layout
  // =====================================================================
  E.build = function () {
    try { V.snap = localStorage.getItem('pixelnest.roomSnap') !== '0'; } catch (e) { /* ignore */ }
    const root = $('engineView');
    root.innerHTML = '';
    root.append(
      el('aside', { class: 'panel eng-left' },
        el('div', { class: 'eng-head' }, el('span', { class: 'eng-title' }, 'Explorer'),
          el('button', { class: 'btn icon tiny', html: ico('plus'), 'data-tip': 'New room, object or folder', id: 'engAdd', onclick: (e) => addMenu(e.currentTarget, null) })),
        el('input', { class: 'field eng-filter', id: 'engFilter', placeholder: 'Find…', spellcheck: 'false', oninput: renderTree }),
        el('div', { class: 'eng-tree', id: 'engTree' })),
      el('section', { class: 'eng-mid' },
        el('div', { class: 'panel eng-bar', id: 'engBar' }),
        el('div', { class: 'panel eng-stage', id: 'engStage' },
          el('canvas', { id: 'roomCanvas' }),
          el('div', { class: 'eng-hud', id: 'engHud' }),
          el('div', { class: 'eng-empty', id: 'engEmpty' })),
        el('div', { class: 'panel eng-script' + (scriptOpen ? '' : ' closed'), id: 'engScript' }),
        el('div', { class: 'panel eng-table', id: 'engTable', style: { display: 'none' } })),
      el('aside', { class: 'panel eng-right', id: 'engProps' }));
    V.init($('roomCanvas'));
    V.onTextTool = textTool;
    V.onChange = (why) => {
      if (why === 'view') return hud();
      if (why === 'history') return renderBar();
      if (why === 'live') return renderProps(true);
      if (why === 'tool' || why === 'brush') { renderBar(); renderProps(); return; }
      if (why === 'select' && V.sel && V.sel.type === 'inst') { const i = V.selected(); if (i) { E.pick = { kind: 'object', id: i.obj }; renderTree(); renderScript(); } }
      else if (why === 'select' && V.sel && E.pick) { E.pick = null; renderTree(); renderScript(); } // the camera or a zone wins over the explorer pick
      renderProps();
      renderBar();
    };
    V.onHover = hoverHud;
    // dropping an object from the explorer into the room places it there
    const stage = $('engStage');
    stage.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/pn-object') && V.room) e.preventDefault(); });
    stage.addEventListener('drop', (e) => {
      const id = e.dataTransfer.getData('text/pn-object');
      if (!id || !V.room) return;
      e.preventDefault();
      const r = stage.querySelector('canvas').getBoundingClientRect();
      V.placeObj = id;
      const o = G.object(id), sp = o && G.spriteNow(o.sprite);
      const w = sp ? sp.w : V.room.grid, h = sp ? sp.h : V.room.grid;
      const wx = (e.clientX - r.left - V.ox) / V.zoom, wy = (e.clientY - r.top - V.oy) / V.zoom;
      const n = { id: G.newId('i'), obj: id, x: Math.round((wx - w / 2) / V.room.grid) * V.room.grid, y: Math.round((wy - h / 2) / V.room.grid) * V.room.grid, w, h, flip: false };
      V.change((rr) => rr.inst.push(n));
      V.select('inst', n.id);
    });
    PN.on('gameSprite', () => { if (PN.app.view === 'engine') { renderTreeSoon(); } });
    PN.on('gameScripts', () => renderScript()); // names inside scripts were rewritten (a sprite was renamed)
    PN.on('gameSaved', () => { const s = $('engSaved'); if (s) { s.textContent = 'saved'; s.classList.add('ok'); } });
    PN.on('gameDirty', () => { const s = $('engSaved'); if (s) { s.textContent = 'saving…'; s.classList.remove('ok'); } });
  };
  const renderTreeSoon = U.debounce(() => renderTree(), 100);

  /** Called when the Editor tab is shown. */
  E.show = async function () {
    const pid = PN.dash.pid;
    if (!pid) { $('engEmpty').innerHTML = ''; return; }
    if (G.pid !== pid) {
      await G.load(pid);
      E.roomId = null;
      E.pick = null;
      V.setRoom(null);
    }
    const want = E.roomId && G.data.rooms.some((r) => r.id === E.roomId) ? E.roomId : (G.data.start || (G.data.rooms[0] && G.data.rooms[0].id));
    if (want && (!V.room || V.room.id !== want)) await E.openRoom(want);
    else if (!want) { V.setRoom(null); E.roomId = null; }
    requestAnimationFrame(() => V.resize());
    renderAll();
  };
  E.flush = () => G.flush();
  E.openRoom = async function (id) {
    const r = await G.room(id);
    if (!r) return toast('That room could not be opened');
    E.roomId = id;
    V.setRoom(r);
    // preload the art this room uses, then redraw
    await Promise.all((r.backs || []).map((b) => G.sprite(b.sprite, b.layer)));
    const ids = new Set([...r.tilesets, ...r.inst.map((i) => (G.object(i.obj) || {}).sprite)].filter(Boolean));
    await Promise.all([...ids].map((s) => G.sprite(s)));
    for (const i of r.inst) { // sprites may have changed size since they were placed
      const o = G.object(i.obj), sp = o && G.spriteNow(o.sprite);
      if (sp && !sp.missing && (!o.mode || o.mode === 'normal')) { i.w = sp.w; i.h = sp.h; }
    }
    requestAnimationFrame(() => { V.resize(); V.fit(true); });
    renderAll();
  };
  function renderAll() { renderTree(); renderBar(); renderProps(); renderScript(); renderEmpty(); hud(); }

  // =====================================================================
  // explorer
  // =====================================================================
  function renderTree() {
    const box = $('engTree');
    if (!box || !G.data) return;
    const q = ($('engFilter').value || '').trim().toLowerCase();
    box.innerHTML = '';
    const d = G.data;
    const kids = (parent) => [
      ...d.folders.filter((f) => f.parent === parent).sort(byName).map((f) => ({ kind: 'folder', it: f })),
      ...d.rooms.filter((r) => r.parent === parent).sort(byName).map((r) => ({ kind: 'room', it: r })),
      ...d.objects.filter((o) => o.parent === parent).sort(byName).map((o) => ({ kind: 'object', it: o })),
      ...(d.effects || []).filter((x) => x.parent === parent).sort(byName).map((x) => ({ kind: 'effect', it: x })),
      ...(d.tables || []).filter((x) => x.parent === parent).sort(byName).map((x) => ({ kind: 'table', it: x })),
    ];
    const matches = (n) => !q || n.it.name.toLowerCase().includes(q) || (n.kind === 'folder' && kids(n.it.id).some(matches));
    const add = (parent, depth) => {
      for (const n of kids(parent)) {
        if (!matches(n)) continue;
        box.append(treeRow(n.kind, n.it, depth));
        if (n.kind === 'folder' && (n.it.open || q)) add(n.it.id, depth + 1);
      }
    };
    add(null, 0);
    if (!d.rooms.length && !d.objects.length && !d.folders.length) {
      box.append(el('div', { class: 'eng-tree-empty' },
        el('p', null, 'Your game is empty — a clean slate.'),
        el('p', { class: 'muted small' }, 'Rooms are your levels and screens. Objects are the things in them: the player, enemies, coins, doors.'),
        el('button', { class: 'btn primary', html: ico('room') + '<span>New room</span>', onclick: newRoomDialog })));
    }
    // dropping on empty space moves things out of folders
    box.ondragover = (e) => { if (e.dataTransfer.types.includes('text/pn-item')) e.preventDefault(); };
    box.ondrop = (e) => { if (e.target === box) { e.preventDefault(); moveInto(e.dataTransfer.getData('text/pn-item'), null); } };
  }
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
  function treeRow(kind, it, depth) {
    const on = (E.pick && E.pick.kind === kind && E.pick.id === it.id) || (kind === 'room' && it.id === E.roomId && !E.pick);
    const row = el('div', { class: 'eng-row' + (on ? ' on' : '') + (kind === 'room' && it.id === E.roomId ? ' open' : ''), draggable: 'true', style: { paddingLeft: 6 + depth * 14 + 'px' } });
    if (kind === 'folder') {
      row.append(el('span', { class: 'caret' + (it.open ? ' open' : ''), html: ico('right', 12) }), px('folder', 12), el('span', { class: 'er-name' }, it.name));
      row.onclick = (e) => { if (e.target.closest('.caret') || E.pick && E.pick.id === it.id) { it.open = !it.open; G.touch(); } E.pick = { kind, id: it.id }; leaveRoomPick(); renderTree(); renderProps(); };
    } else if (kind === 'room') {
      row.append(el('span', { class: 'caret blank' }), px('room', 12), el('span', { class: 'er-name' }, it.name));
      if (G.data.start === it.id) row.append(el('span', { class: 'er-tag', 'data-tip': 'The game starts in this room', html: ico('flag', 12) }));
      row.onclick = async () => { E.pick = null; if (E.roomId !== it.id) await E.openRoom(it.id); else { V.select(null); renderAll(); } };
    } else if (kind === 'effect') {
      row.append(el('span', { class: 'caret blank' }), px('sparkle', 12), el('span', { class: 'er-name' }, it.name), el('span', { class: 'er-tag small muted' }, 'particles'));
      row.onclick = () => { E.pick = { kind, id: it.id }; leaveRoomPick(); renderTree(); renderProps(); renderScript(); };
    } else if (kind === 'table') {
      row.append(el('span', { class: 'caret blank' }), px('table', 12), el('span', { class: 'er-name' }, it.name), el('span', { class: 'er-tag small muted' }, 'table'));
      row.onclick = () => { E.pick = { kind, id: it.id }; leaveRoomPick(); renderTree(); renderProps(); renderScript(); };
    } else {
      row.append(el('span', { class: 'caret blank' }), objIcon(it), el('span', { class: 'er-name' }, it.name));
      if (it.role === 'player') row.append(el('span', { class: 'er-tag small muted' }, 'player'));
      if (spriteMissing(it)) row.append(el('span', { class: 'er-tag warn', 'data-tip': 'Its sprite was deleted from your Nest Library', html: ico('hurt', 12) }));
      row.onclick = () => { E.pick = { kind, id: it.id }; V.placeObj = it.id; leaveRoomPick(); renderTree(); renderProps(); renderScript(); renderBar(); };
      row.ondblclick = () => { E.pick = { kind, id: it.id }; V.placeObj = it.id; V.setTool('place'); };
    }
    row.oncontextmenu = (e) => { e.preventDefault(); rowMenu(e, kind, it); };
    row.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/pn-item', kind + ':' + it.id);
      if (kind === 'object') e.dataTransfer.setData('text/pn-object', it.id);
    });
    if (kind === 'folder') {
      row.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/pn-item')) { e.preventDefault(); row.classList.add('drop'); } });
      row.addEventListener('dragleave', () => row.classList.remove('drop'));
      row.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); row.classList.remove('drop'); moveInto(e.dataTransfer.getData('text/pn-item'), it.id); });
    }
    return row;
  }
  /** An object whose sprite isn't in the Nest Library any more. */
  const spriteMissing = (o) => !!o.sprite && !(DB.index[G.pid] || []).some((a) => a.id === o.sprite);
  function objIcon(o) {
    const meta = o.sprite && (DB.index[G.pid] || []).find((a) => a.id === o.sprite);
    if (meta && meta.thumb) return el('img', { class: 'er-thumb', src: meta.thumb, alt: '' });
    return px(o.kit || 'object', 12);
  }
  function moveInto(tag, folderId) {
    if (!tag) return;
    const [kind, id] = tag.split(':');
    const list = kind === 'folder' ? G.data.folders : kind === 'room' ? G.data.rooms : kind === 'effect' ? G.data.effects : kind === 'table' ? G.data.tables : G.data.objects;
    const it = list.find((x) => x.id === id);
    if (!it) return;
    if (kind === 'folder' && (id === folderId || (folderId && G.isInside(folderId, id)))) return toast('A folder can’t go inside itself');
    it.parent = folderId;
    if (folderId) { const f = G.data.folders.find((x) => x.id === folderId); if (f) f.open = true; }
    G.touch();
    renderTree();
  }
  function addMenu(btn, parent) {
    popMenu(btn, [
      ['New room…', () => newRoomDialog(parent), 'room'],
      ['New object', () => newObject(parent), 'object'],
      ['New UI piece…', () => kitDialog(parent), 'button'],
      ['New particle effect…', () => newEffectDialog(parent), 'sparkle'],
      ['New data table', () => newTable(parent), 'table'],
      ['New folder', () => newFolder(parent), 'folder'],
    ]);
  }
  /** Clicking something in the explorer: it wins over whatever was picked in the room, whatever tool you had. */
  function leaveRoomPick() {
    if (V.sel) { V.sel = null; V.request(); }
    if (['brush', 'rect', 'erase', 'zone', 'camera', 'text'].includes(V.tool)) V.setTool('select');
  }
  function rowMenu(e, kind, it) {
    const items = [['Rename', () => rename(kind, it), 'pen']];
    if (kind === 'folder') items.push(['New room here…', () => newRoomDialog(it.id), 'room'], ['New object here', () => newObject(it.id), 'object'], ['New UI piece here…', () => kitDialog(it.id), 'button'], ['New particle effect here…', () => newEffectDialog(it.id), 'sparkle'], ['New data table here', () => newTable(it.id), 'table'], ['New folder here', () => newFolder(it.id), 'folder']);
    if (kind === 'table') items.push(['Duplicate', () => { const c = JSON.parse(JSON.stringify(it)); c.id = G.newId('t'); c.name = G.uniqueName(it.name + ' copy'); G.data.tables.push(c); G.touch(); E.pick = { kind, id: c.id }; renderAll(); }, 'copy']);
    if (kind === 'effect') items.push(['Duplicate', () => { const c = JSON.parse(JSON.stringify(it)); c.id = G.newId('e'); c.name = G.uniqueName(it.name + ' copy'); G.data.effects.push(c); G.touch(); E.pick = { kind, id: c.id }; renderTree(); renderProps(); }, 'copy']);
    if (kind !== 'folder') items.push(['Find uses', () => showUses(kind, it), 'search']);
    if (kind === 'room') items.push(['Duplicate', async () => { const c = await G.duplicateRoom(it.id); await E.openRoom(c.id); }, 'copy'], ['Start the game here', () => { G.data.start = it.id; G.touch(); renderTree(); }, 'flag']);
    if (kind === 'object') items.push(['Place in room', () => { E.pick = { kind, id: it.id }; V.placeObj = it.id; V.setTool('place'); renderTree(); }, 'object'], ['Duplicate', () => { const c = G.createObject(it.name, it.parent, it.sprite); Object.assign(c, { mode: it.mode, slice: it.slice.slice(), script: it.script, behaviors: JSON.parse(JSON.stringify(it.behaviors || [])), hitbox: it.hitbox ? it.hitbox.slice() : undefined, label: it.label, anim: it.anim, kit: it.kit, align: it.align }); E.pick = { kind, id: c.id }; renderTree(); renderProps(); }, 'copy']);
    items.push(['Delete', () => remove(kind, it), 'trash']);
    popMenu({ getBoundingClientRect: () => ({ left: e.clientX, bottom: e.clientY, top: e.clientY }) }, items);
  }
  function rename(kind, it) {
    const row = [...document.querySelectorAll('.eng-row')].find((r) => r.querySelector('.er-name') && r.querySelector('.er-name').textContent === it.name);
    const name = row && row.querySelector('.er-name');
    if (!name) return;
    const inp = el('input', { class: 'field er-edit', value: it.name, maxlength: 40, spellcheck: 'false' });
    name.replaceWith(inp);
    inp.focus(); inp.select();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      let v = inp.value.trim();
      if (kind === 'object') v = G.cleanName(v);
      if (kind === 'effect' || kind === 'table') v = v.replace(/"/g, '').slice(0, 40);
      if (ok && v && v !== it.name) {
        const clash = G.allNamed().some((x) => x !== it && x.name.toLowerCase() === v.toLowerCase());
        if (clash) toast(`There is already something called “${v}”`);
        else { if (kind === 'object') renameEverywhere(it.name, v); if (kind === 'effect') renameQuoted(it.name, v); if (kind === 'table') renameQuoted(it.name, v, 'read_data|data_row'); if (kind === 'room') renameEverywhere(it.name.replace(/\s+/g, '_'), v.replace(/\s+/g, '_')); it.name = v; if (kind === 'room' && G.rooms[it.id]) { G.rooms[it.id].name = v; G.touch(it.id); } G.touch(); }
      }
      renderAll();
    };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
    inp.addEventListener('blur', () => finish(true));
  }
  async function remove(kind, it) {
    if (kind === 'folder') {
      if (!(await PN.ui.confirm(`Delete the folder “${it.name}”? Everything inside moves out of it (nothing else gets deleted).`, 'Delete folder'))) return;
      G.deleteFolder(it.id);
    } else if (kind === 'effect') {
      const uses = await G.findUses('effect', it);
      if (!(await PN.ui.confirm(`Delete the particle effect “${it.name}”?${uses.length ? ` ${uses.length} script line${uses.length > 1 ? 's use' : ' uses'} it and will need changing.` : ''}`, 'Delete effect'))) return;
      G.deleteEffect(it.id);
    } else if (kind === 'table') {
      const uses = await G.findUses('table', it);
      if (!(await PN.ui.confirm(`Delete the data table “${it.name}” and its ${it.rows.length} row${it.rows.length === 1 ? '' : 's'}?${uses.length ? ` ${uses.length} script line${uses.length > 1 ? 's use' : ' uses'} it and will need changing.` : ''} This can’t be undone.`, 'Delete table'))) return;
      G.deleteTable(it.id);
    } else if (kind === 'room') {
      if (!(await PN.ui.confirm(`Delete the room “${it.name}”? Its file moves to Pixel Nest’s trash folder for 30 days.`, 'Delete room'))) return;
      await G.deleteRoom(it.id);
      if (E.roomId === it.id) { E.roomId = null; V.setRoom(null); const next = G.data.start || (G.data.rooms[0] && G.data.rooms[0].id); if (next) await E.openRoom(next); }
    } else {
      let n = 0;
      for (const m of G.data.rooms) { const r = await G.room(m.id); if (r) n += r.inst.filter((i) => i.obj === it.id).length; }
      if (!(await PN.ui.confirm(`Delete the object “${it.name}”?${n ? ` It is placed ${n} time${n > 1 ? 's' : ''} in your rooms; those go too.` : ''} Its sprite stays in your Art.`, 'Delete object'))) return;
      await G.deleteObject(it.id);
      if (V.placeObj === it.id) V.placeObj = null;
      V.select(null);
    }
    if (E.pick && E.pick.id === it.id) E.pick = null;
    renderAll();
    V.request();
  }
  function newTable(parent) {
    const t = G.createTable('Table', parent);
    if (parent) { const f = G.data.folders.find((x) => x.id === parent); if (f) f.open = true; }
    E.pick = { kind: 'table', id: t.id };
    renderAll();
    setTimeout(() => rename('table', t), 30);
  }
  function newObject(parent) {
    const o = G.createObject('Object', parent);
    E.pick = { kind: 'object', id: o.id };
    V.placeObj = o.id;
    renderAll();
    setTimeout(() => rename('object', o), 30);
  }
  // ---------------- Controls: named actions with keys and controller buttons ----------------
  /** The friendliest name for a key code (the one scripts would write). */
  function keyNameOf(code) {
    const K = PN.lang.KEYNAMES;
    for (const [n, c] of Object.entries(K)) if (c.length === 1 && c[0] === code) return n;
    for (const [n, c] of Object.entries(K)) if (c.includes(code)) return n;
    return null;
  }
  const keyLabel = (k) => (k.startsWith('pad_') ? 'Pad ' + k.slice(4).toUpperCase() : k.length === 1 ? k.toUpperCase() : k.charAt(0).toUpperCase() + k.slice(1));
  function controlsDialog() {
    const list = G.data.inputs || (G.data.inputs = []);
    const body = el('div', { class: 'ctl' });
    let listening = null, padTimer = 0;
    const stopListening = () => { listening = null; clearInterval(padTimer); window.removeEventListener('keydown', onKey, true); };
    const addKey = (a, k) => { if (k && !a.keys.includes(k)) a.keys.push(k); G.touch(); stopListening(); draw(); };
    function onKey(e) {
      if (!listening) return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { stopListening(); draw(); return; }
      const k = keyNameOf(e.code);
      if (!k) { toast('That key can’t be used in games yet'); return; }
      addKey(listening, k);
    }
    function listen(a) {
      stopListening();
      listening = a;
      window.addEventListener('keydown', onKey, true);
      const was = new Set();
      padTimer = setInterval(() => {
        const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
        for (const g of pads) g.buttons.forEach((b, i) => { const n = PN.lang.PAD[i]; if (!n) return; if (b.pressed && !was.has(n)) addKey(a, 'pad_' + n); if (b.pressed) was.add(n); else was.delete(n); });
      }, 50);
      draw();
    }
    function draw() {
      body.innerHTML = '';
      body.append(el('p', { class: 'small muted' }, 'Give each action in your game a name, then the keys and controller buttons that do it. Scripts ask for the action, so you can change the keys here any time without touching code:'),
        el('pre', { class: 'ctl-code' }, 'if key_pressed("jump") {\n  vy = -jump_speed(3)\n}'));
      for (const a of list) {
        const name = el('input', { class: 'field ctl-name', value: a.name, maxlength: 30, spellcheck: 'false' });
        name.addEventListener('keydown', (e) => e.stopPropagation());
        name.onchange = () => {
          const v = name.value.trim().toLowerCase().replace(/[^\w]+/g, '_');
          if (!v) { name.value = a.name; return; }
          if (PN.lang.KEYNAMES[v]) { toast(`“${v}” is already a key's name: pick another`); name.value = a.name; return; }
          if (list.some((x) => x !== a && x.name === v)) { toast(`There is already an action called “${v}”`); name.value = a.name; return; }
          for (const o of G.data.objects) if (o.script) o.script = o.script.replace(new RegExp('"' + a.name + '"', 'g'), '"' + v + '"');
          a.name = v; G.touch(); draw();
        };
        body.append(el('div', { class: 'ctl-row' }, name,
          el('div', { class: 'ctl-keys' },
            ...a.keys.map((k) => el('span', { class: 'ctl-key' + (k.startsWith('pad_') ? ' pad' : '') }, k.startsWith('pad_') ? px('controller', 12) : null, keyLabel(k),
              el('button', { class: 'ctl-x', html: ico('x', 10), 'data-tip': 'Remove', onclick: () => { a.keys = a.keys.filter((x) => x !== k); G.touch(); draw(); } }))),
            listening === a ? el('span', { class: 'ctl-listen' }, 'Press a key or controller button…  (Esc to cancel)') :
              el('button', { class: 'btn tiny', html: ico('plus') + '<span>Add key</span>', onclick: () => listen(a) })),
          el('button', { class: 'btn icon tiny ghost', html: ico('trash'), 'data-tip': 'Delete this action', onclick: () => { list.splice(list.indexOf(a), 1); G.touch(); stopListening(); draw(); } })));
      }
      const add = (n, keys) => { let v = n, i = 2; while (list.some((x) => x.name === v)) v = n + '_' + i++; list.push({ name: v, keys: keys || [] }); G.touch(); draw(); };
      const presets = [['jump', ['space', 'up', 'pad_a']], ['shoot', ['x', 'pad_x']], ['interact', ['e', 'enter', 'pad_b']], ['pause', ['p', 'pad_start']]].filter(([n]) => !list.some((x) => x.name === n));
      body.append(el('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', marginTop: '8px' } },
        el('button', { class: 'btn', html: ico('plus') + '<span>New action</span>', onclick: () => add('action') }),
        ...presets.map(([n, k]) => el('button', { class: 'btn tiny ghost', 'data-tip': 'Add “' + n + '” with ' + k.map(keyLabel).join(', '), onclick: () => add(n, k) }, '+ ' + n))),
        el('p', { class: 'small muted' }, 'Controllers: plug one in and press a button while adding a key. left, right, up and down already include the d-pad and stick.'));
    }
    draw();
    PN.ui.modal({ title: 'Controls', wide: true, body, buttons: [{ label: 'Done', primary: true }], onClose: () => { stopListening(); renderScript(); } });
  }
  /** Pick a starting point for a new particle effect: every setting can be changed after. */
  function newEffectDialog(parent) {
    let pick = 'sparkle', close;
    const cards = el('div', { class: 'style-cards' });
    const draw = () => {
      cards.innerHTML = '';
      for (const [id, p] of Object.entries(PN.fx.PRESETS)) cards.append(el('button', { class: 'style-card' + (pick === id ? ' on' : ''), onclick: () => { pick = id; draw(); }, ondblclick: () => { pick = id; make(); close(); } }, px(p.icon, 36), el('b', null, p.name), el('small', null, p.desc)));
    };
    const make = () => { const fx = G.createEffect(pick, parent); if (parent) { const f = G.data.folders.find((x) => x.id === parent); if (f) f.open = true; } E.pick = { kind: 'effect', id: fx.id }; renderAll(); };
    draw();
    close = PN.ui.modal({ title: 'New particle effect', wide: true,
      body: el('div', { class: 'col' }, el('p', { class: 'small muted' }, 'Pick one to start from. You can change everything after, and watch it in the preview. Use it in a script with burst("Name").'), cards),
      buttons: [{ label: 'Cancel' }, { label: 'Create', primary: true, action: make }] });
  }
  /** Where something is used, as a list you can click to go there. */
  async function showUses(kind, it, uses, before) {
    uses = uses || await G.findUses(kind, it);
    let close;
    const go = async (u) => {
      close();
      if (before) await before(); // e.g. from the dashboard: open the editor first
      if (u.room) { await E.openRoom(u.room); return; }
      if (u.obj && u.line) { E.reveal(u.obj, u.line); return; }
      if (u.obj) { E.pick = { kind: 'object', id: u.obj }; renderAll(); return; }
      if (u.effect) { E.pick = { kind: 'effect', id: u.effect }; renderAll(); }
      if (u.table) { E.pick = { kind: 'table', id: u.table }; renderAll(); }
    };
    const body = el('div', { class: 'uses' }, uses.length ? uses.map((u) => el('button', { class: 'use-row', onclick: () => go(u) },
      px(u.room ? 'room' : u.effect ? 'sparkle' : u.table ? 'table' : u.line ? 'pen' : 'object', 12),
      u.line ? el('span', null, el('b', null, `${u.name}’s script, line ${u.line}`), el('code', null, u.text)) : el('span', null, u.text))) :
      el('p', { class: 'muted' }, `Nothing uses “${it.name}” yet.`));
    close = PN.ui.modal({ title: `Where “${it.name}” is used`, body, buttons: [{ label: 'Close', primary: true }] });
  }
  E.showUses = showUses;
  /** Effects are named in quotes (burst("Sparkle")): renaming one renames those too. */
  function renameQuoted(from, to, fns = 'burst|start_particles|stop_particles') {
    const re = new RegExp('((?:' + fns + ')\\(\\s*)"' + from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"', 'gi');
    for (const o of G.data.objects) if (o.script) { const s = o.script.replace(re, (m, a) => a + JSON.stringify(to)); if (s !== o.script) o.script = s; }
    G.touch();
  }
  // ---------------- UI pieces: buttons, labels, bars and panels that stay on the screen ----------------
  function kitDialog(parent) {
    const K = PN.lang.KIT;
    const preview = (kind) => {
      const k = K[kind], c = el('canvas', { width: 96, height: 40, class: 'kit-prev' }), x = c.getContext('2d');
      x.imageSmoothingEnabled = false;
      const s = Math.min(2, Math.floor(88 / k.w) || 1, Math.floor(34 / k.h) || 1) || 1;
      const w = k.w * s, h = k.h * s, ox = Math.round((96 - w) / 2), oy = Math.round((40 - h) / 2);
      V.drawInst(x, null, { obj: '__kit_' + kind, x: 0, y: 0, w: k.w, h: k.h, label: kind === 'label' ? 'Score: 12' : k.label }, ox / s, oy / s, s);
      return c;
    };
    let close;
    const pick = (kind) => {
      close();
      const o = G.createKit(kind, parent);
      E.pick = { kind: 'object', id: o.id };
      V.placeObj = o.id;
      if (V.room) V.setTool('place');
      renderAll();
      toast(`${o.name} is ready: click in the room inside the camera box to place it`);
    };
    // the previews need these pretend objects for a moment
    const fake = Object.keys(K).map((kind) => ({ id: '__kit_' + kind, name: K[kind].name, kit: kind, mode: 'stretch', label: K[kind].label, behaviors: [] }));
    G.data.objects.push(...fake);
    const cards = el('div', { class: 'kit-cards' }, Object.entries(K).map(([kind, k]) => el('button', { class: 'kit-card', onclick: () => pick(kind) }, preview(kind), el('b', null, k.name), el('small', null, k.desc))));
    G.data.objects = G.data.objects.filter((o) => !fake.includes(o));
    close = PN.ui.modal({
      title: 'New UI piece',
      body: el('div', { class: 'col' }, cards,
        el('p', { class: 'small muted' }, 'UI pieces are normal objects that stay on the screen while the camera moves. Each one comes with its code already written in its script, so you can see and change what it does. They have a plain look to start: give one a sprite from the UI section of Art to make it yours (a button with 2–4 pictures gets hover, pressed and greyed-out looks).')),
      buttons: [{ label: 'Cancel' }],
    });
  }
  function newFolder(parent) {
    const f = G.createFolder(G.uniqueName('New folder'), parent);
    if (parent) { const p = G.data.folders.find((x) => x.id === parent); if (p) p.open = true; }
    E.pick = { kind: 'folder', id: f.id };
    renderTree();
    setTimeout(() => rename('folder', f), 30);
  }
  function newRoomDialog(parent) {
    let style = G.data.rooms.length ? (V.room ? V.room.style : 'platformer') : 'platformer';
    const name = el('input', { class: 'field', value: G.uniqueName(G.data.rooms.length ? 'Level ' + (G.data.rooms.length + 1) : 'Level 1'), maxlength: 40, style: { width: '100%' } });
    const cards = el('div', { class: 'style-cards' });
    const draw = () => {
      cards.innerHTML = '';
      for (const [id, s] of Object.entries(G.STYLES)) cards.append(el('button', { class: 'style-card' + (style === id ? ' on' : ''), onclick: () => { if (id === 'menu' && /^(Level|Pause)/.test(name.value)) name.value = G.uniqueName('Menu'); if (id === 'popup' && /^(Level|Menu)/.test(name.value)) name.value = G.uniqueName('Pause Menu'); style = id; draw(); } }, px(s.icon, 36), el('b', null, s.name), el('small', null, s.desc)));
    };
    draw();
    let close;
    close = PN.ui.modal({
      title: 'New room',
      body: el('div', { class: 'col' }, el('label', { class: 'small muted' }, 'Name'), name, el('label', { class: 'small muted', style: { marginTop: '8px' } }, 'What kind of game?'), cards,
        el('p', { class: 'small muted' }, 'This only sets the starting camera, size and gravity: you can change anything later and mix styles freely. Platformer and Top-down also add a Player made from your first character, and some ground from your first tile. Menu screen adds a Play button and becomes where the game starts. Pop-up screen makes a pause menu that shows on top of your game with open_screen(…).')),
      buttons: [{ label: 'Cancel' }, { label: 'Create room', primary: true, action: () => {
        const v = name.value.trim() || 'Level';
        if (G.data.rooms.some((r) => r.name.toLowerCase() === v.toLowerCase()) || G.data.objects.some((o) => o.name.toLowerCase() === v.toLowerCase())) { toast(`There is already something called “${v}”`); return false; }
        if (style === 'popup' && G.data.rooms.some((r) => r.name.replace(/\s+/g, '_').toLowerCase() === v.replace(/\s+/g, '_').toLowerCase())) { toast(`There is already a room called “${v}”`); return false; }
        G.createRoom(v, style, parent).then((r) => E.openRoom(r.id));
      } }],
    });
    setTimeout(() => { name.focus(); name.select(); }, 40);
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const b = document.querySelector('.modal-foot .primary'); if (b) b.click(); } });
    return close;
  }

  // =====================================================================
  // toolbar + HUD + empty state
  // =====================================================================
  function renderBar() {
    const bar = $('engBar');
    if (!bar) return;
    bar.innerHTML = '';
    const r = V.room;
    bar.append(el('div', { class: 'eng-tools' }, TOOLS.map(([id, icon, tip]) => {
      const b = el('button', { class: 'tool-btn' + (V.tool === id ? ' active' : ''), html: ico(icon, 20), 'data-tip': tip, onclick: () => V.setTool(id) });
      b.disabled = !r;
      return b;
    })));
    if (r) {
      const layer = el('select', { class: 'field small-sel eng-layer', 'data-tip': 'Layer: which tile layer you paint on' }, r.layers.map((l, i) => el('option', { value: i }, l.name + (l.collide ? '' : ' (no collision)'))));
      layer.value = V.layer;
      layer.onchange = () => { V.layer = +layer.value; V.request(); };
      bar.append(el('span', { class: 'vsep' }), layer);
      const tog = (key, icon, tip) => el('button', { class: 'btn icon tiny' + (V[key] ? ' on' : ''), html: ico(icon), 'data-tip': tip, onclick: () => { V[key] = !V[key]; V.request(); renderBar(); } });
      bar.append(tog('showGrid', 'grid', 'Grid <kbd>G</kbd>'), tog('showColl', 'solid', 'Show collision and hitboxes <kbd>L</kbd>'),
        el('button', { class: 'btn tiny' + (V.snap ? ' on' : ''), 'data-tip': 'Snap: things you place or move stick to the grid, the room’s middle and other objects.<br>Hold <kbd>Alt</kbd> to place freely.', onclick: () => { V.snap = !V.snap; try { localStorage.setItem('pixelnest.roomSnap', V.snap ? '1' : '0'); } catch (err) { /* ignore */ } renderBar(); } }, 'Snap'));
      bar.append(el('span', { class: 'vsep' }),
        el('button', { class: 'btn icon tiny', html: ico('undo'), 'data-tip': 'Undo <kbd>Ctrl+Z</kbd>', disabled: !V.canUndo(), onclick: () => V.undo() }),
        el('button', { class: 'btn icon tiny', html: ico('redo'), 'data-tip': 'Redo <kbd>Ctrl+Y</kbd>', disabled: !V.canRedo(), onclick: () => V.redo() }));
    }
    bar.append(el('div', { class: 'spacer' }));
    if (r) {
      bar.append(el('button', { class: 'btn icon tiny', html: ico('zoomOut'), 'data-tip': 'Zoom out', onclick: () => V.zoomBy(-1) }),
        el('span', { class: 'mono small eng-zoom', id: 'engZoom' }, Math.round(V.zoom * 100) + '%'),
        el('button', { class: 'btn icon tiny', html: ico('zoomIn'), 'data-tip': 'Zoom in', onclick: () => V.zoomBy(1) }),
        el('button', { class: 'btn icon tiny', html: ico('fit'), 'data-tip': 'Show the whole room <kbd>F</kbd>', onclick: () => V.fit() }));
    }
    bar.append(el('button', { class: 'btn icon tiny', html: ico('controller'), 'aria-label': 'Controls', 'data-tip': '<b>Controls</b><br>Name your game’s actions (jump, shoot…) and pick their keys and controller buttons. Scripts use key("jump")', onclick: controlsDialog }));
    bar.append(el('span', { class: 'vsep' }),
      window.nest && window.nest.exportGame ? el('button', { class: 'btn tiny eng-export', html: ico('export') + '<span>Export</span>', 'data-tip': '<b>Export game</b><br>Make a version anyone can play, no Pixel Nest needed: a Windows download (<i>YourGame.exe</i>) or a web version people play right in the browser (itch.io, game jams).', onclick: () => E.exportGame() }) : null,
      el('button', { class: 'btn primary eng-play', html: ico('play') + '<span>Play</span>', 'data-tip': 'Play this room <kbd>F5</kbd>', disabled: !r, onclick: () => E.play() }),
      el('span', { class: 'small eng-saved ok', id: 'engSaved' }, 'saved'));
  }
  function hud() {
    const h = $('engHud'), z = $('engZoom');
    if (z) z.textContent = Math.round(V.zoom * 100) + '%';
    if (!h) return;
    const r = V.room;
    h.textContent = r ? `${r.name} · ${r.w} × ${r.h} px` : '';
  }
  function hoverHud(p) {
    const h = $('engHud');
    if (!h || !V.room) return;
    const r = V.room;
    h.textContent = p ? `${r.name} · x ${Math.floor(p.wx)}  y ${Math.floor(p.wy)} · tile ${p.cx}, ${p.cy}` : `${r.name} · ${r.w} × ${r.h} px`;
  }
  function renderEmpty() {
    const box = $('engEmpty');
    if (!box) return;
    box.innerHTML = '';
    const show = !V.room;
    box.style.display = show ? 'flex' : 'none';
    if (!show) return;
    const m = PN.mascot(5);
    box.append(m, el('h2', null, G.data && G.data.rooms.length ? 'Pick a room on the left' : 'Make your first room'),
      el('p', { class: 'muted' }, 'A room is one level or screen of your game. Choose a style to start with:'),
      el('div', { class: 'style-cards' }, Object.entries(G.STYLES).map(([id, s]) => el('button', { class: 'style-card', onclick: async () => { const r = await G.createRoom(G.uniqueName('Level 1'), id, null); await E.openRoom(r.id); } }, px(s.icon, 36), el('b', null, s.name), el('small', null, s.desc)))));
  }

  // =====================================================================
  // properties (right side)
  // =====================================================================
  const row = (label, ...ctl) => el('div', { class: 'prow' }, el('label', null, label), el('div', { class: 'pctl' }, ...ctl));
  const sect = (title, icon, ...kids) => el('div', { class: 'psect' }, el('h4', { class: 'row' }, icon ? px(icon, 12) : null, title), ...kids);
  const help = (t) => el('p', { class: 'phelp' }, t);
  function num(v, onset, opts = {}) {
    const i = el('input', { type: 'number', class: 'field num', value: v, step: opts.step || 1, min: opts.min, max: opts.max });
    i.addEventListener('change', () => { let n = +i.value; if (!isFinite(n)) return; if (opts.min != null) n = Math.max(opts.min, n); if (opts.max != null) n = Math.min(opts.max, n); onset(n); });
    i.addEventListener('keydown', (e) => e.stopPropagation());
    return i;
  }
  function sel(options, v, onset) {
    const s = el('select', { class: 'field' }, options.map(([val, label]) => el('option', { value: val }, label)));
    s.value = v == null ? '' : v;
    s.onchange = () => onset(s.value);
    return s;
  }
  /** Pick a font: the built-in ones, then the ones made in this game's Art › Fonts. */
  function fontSel(v, onset, gameDefault) {
    const names = PN.fonts.names(G.pid);
    const opts = names.map((n) => [n, n + (PN.fonts.builtin(n) && PN.fonts.builtin(n).desc ? '' : ' (yours)')]);
    if (gameDefault) opts.unshift(['', 'Game font (' + (G.data.font || 'Smooth') + ')']);
    if (v && !names.some((n) => n.toLowerCase() === String(v).toLowerCase())) opts.push([v, v + ' (missing)']);
    return sel(opts, v || '', onset);
  }
  function check(v, onset, label) {
    const c = el('input', { type: 'checkbox', checked: !!v });
    c.onchange = () => onset(c.checked);
    return el('label', { class: 'pcheck' }, c, label || '');
  }

  function renderProps(live) {
    const box = $('engProps');
    if (!box) return;
    if (live && document.activeElement && box.contains(document.activeElement)) return;
    syncMid();
    const scroll = box.scrollTop;
    box.innerHTML = '';
    if (!G.data) return;
    const r = V.room;
    if (r && ['brush', 'rect', 'erase'].includes(V.tool)) { tilePanel(box, r); box.scrollTop = scroll; return; }
    if (E.pick && E.pick.kind === 'object' && !(V.sel && V.sel.type === 'inst')) { const o = G.object(E.pick.id); if (o) { objectProps(box, o); box.scrollTop = scroll; return; } }
    if (E.pick && E.pick.kind === 'effect') { const fx = G.effect(E.pick.id); if (fx) { effectProps(box, PN.fx.fix(fx)); box.scrollTop = scroll; return; } }
    if (E.pick && E.pick.kind === 'table') { const t = G.table(E.pick.id); if (t) { tableProps(box, t); box.scrollTop = scroll; return; } }
    if (E.pick && E.pick.kind === 'folder') {
      const f = G.data.folders.find((x) => x.id === E.pick.id);
      if (f) { box.append(sect('Folder', 'folder', help('Put anything in a folder (rooms, objects, other folders): drag things onto it. A folder of objects is also a group your scripts can use by name.'),
        (() => { const nm = f.name.replace(/\s+/g, '_'), code = `all(${nm})`; return el('div', { class: 'fx-code' }, el('code', null, code), el('button', { class: 'btn tiny', html: ico('copy') + '<span>Copy</span>', onclick: () => { navigator.clipboard.writeText(code); toast('Copied: ' + code); } })); })(),
        help('Also count(' + f.name.replace(/\s+/g, '_') + '), nearest(…), touching(…) and when touching ' + f.name.replace(/\s+/g, '_') + ' { … }: every object in the folder counts, folders inside it too.'),
        el('button', { class: 'btn', onclick: () => rename('folder', f) }, 'Rename'))); return; }
    }
    if (!r) { box.append(sect('Properties', null, help('Open or make a room to start building.'))); return; }
    const s = V.sel;
    if (s && s.type === 'inst') { const i = V.selected(); if (i) instProps(box, r, i); }
    else if (s && s.type === 'zone') { const z = V.selected(); if (z) zoneProps(box, r, z); }
    else if (s && s.type === 'camera' || V.tool === 'camera') cameraProps(box, r);
    else if (V.tool === 'zone') { box.append(sect('Camera zones', 'zone', help('Drag in the room to draw a zone. Zones change what the camera does while the player is inside: keep it inside an area (boss rooms), show a fixed view, or zoom.'))); cameraProps(box, r); }
    else roomProps(box, r);
    box.scrollTop = scroll;
  }

  // ---------------- data tables: the spreadsheet takes the middle while one is picked ----------------
  function syncMid() {
    const t = E.pick && E.pick.kind === 'table' ? G.table(E.pick.id) : null, tb = $('engTable');
    if (!tb) return;
    const wasTable = tb.style.display !== 'none';
    for (const id of ['engBar', 'engStage', 'engScript']) $(id).style.display = t ? 'none' : '';
    tb.style.display = t ? '' : 'none';
    if (t) PN.tables.open(tb, t, {
      changed: () => { renderTreeSoon(); renderPropsSoon(); },
      renamedRow: (tt, from, to) => renameRowInScripts(tt.name, from, to),
      play: () => E.play(),
      back: V.room ? () => { E.pick = null; renderAll(); } : null,
    });
    else if (wasTable) { PN.tables.close(); requestAnimationFrame(() => V.resize()); }
  }
  const renderPropsSoon = U.debounce(() => { if (E.pick && E.pick.kind === 'table') renderProps(true); }, 150);
  /** data_row("Weapons", "Old name") follows a row that was renamed. */
  function renameRowInScripts(table, from, to) {
    const q = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('(data_row\\(\\s*"' + q(table) + '"\\s*,\\s*)"' + q(from) + '"', 'gi');
    let n = 0;
    for (const o of G.data.objects) if (o.script) { const s = o.script.replace(re, (m, a) => { n++; return a + JSON.stringify(to); }); if (s !== o.script) o.script = s; }
    if (n) { G.touch(); toast(`Renamed it in ${n} script line${n > 1 ? 's' : ''} too`); }
  }
  function tableProps(box, t) {
    const name = el('input', { class: 'field', value: t.name, maxlength: 40 });
    name.addEventListener('keydown', (e) => e.stopPropagation());
    name.onchange = () => {
      const v = name.value.replace(/"/g, '').trim();
      if (!v || v === t.name) { name.value = t.name; return; }
      if (G.allNamed().some((x) => x !== t && x.name.toLowerCase() === v.toLowerCase())) { toast(`There is already something called “${v}”`); name.value = t.name; return; }
      renameQuoted(t.name, v, 'read_data|data_row'); t.name = v; G.touch(); renderAll();
    };
    const copyRow = (code) => el('div', { class: 'fx-code' }, el('code', null, code), el('button', { class: 'btn tiny', html: ico('copy') + '<span>Copy</span>', onclick: () => { navigator.clipboard.writeText(code); toast('Copied: ' + code); } }));
    const first = t.rows[0] ? t.rows[0].name : 'Row name', c0 = t.cols[0] ? G.colKey(t.cols[0].name) : 'value';
    box.append(sect('Data table', 'table',
      row('Name', name),
      row('Size', el('span', { class: 'pval' }, `${t.rows.length} row${t.rows.length === 1 ? '' : 's'} · ${t.cols.length + 1} column${t.cols.length ? 's' : ''}`)),
      help('Numbers your game reads: weapons, enemies, prices, levels. Change them here and press Play: no code changes needed.'),
      copyRow(`read_data("${t.name}")`),
      help('Every row, as a list. Each row is a map with a value for every column:'),
      el('pre', { class: 'dt-example' }, `for row in read_data("${t.name}") {
  print(row.name, row.${c0})
}`),
      copyRow(`data_row("${t.name}", "${first}")`),
      help('One row, found by its name.'),
      el('button', { class: 'btn', html: ico('search') + '<span>Find uses</span>', onclick: () => showUses('table', t) })));
    box.append(sect('Columns in code', 'pen',
      el('div', { class: 'dt-keys' }, el('div', null, el('code', null, 'row.name'), el('span', { class: 'small muted' }, 'Text')),
        ...t.cols.map((c) => el('div', null, el('code', null, 'row.' + G.colKey(c.name)), el('span', { class: 'small muted' }, (G.TABLE_TYPES[c.type] || {}).name + (c.type === 'choice' ? ': ' + (c.options || []).join(', ') : ''))))),
      help('Empty cells still give a value: 0, "", false or the first choice. Sprite and Sound cells give the name, ready for set_sprite(…) or play_sound(…).')));
    box.append(sect('Good to know', null, help('Play uses the table as it is when you press Play. Scripts get a copy, so changing a row in code never changes the table: use save_data for things that change while playing.')));
  }

  function roomProps(box, r) {
    const meta = G.data.rooms.find((m) => m.id === r.id);
    const name = el('input', { class: 'field', value: r.name, maxlength: 40 });
    name.addEventListener('keydown', (e) => e.stopPropagation());
    name.onchange = () => { const v = name.value.trim(); if (v) { r.name = v; if (meta) meta.name = v; G.touch(); G.touch(r.id); renderTree(); hud(); } };
    const resize = (w, h) => V.change((rr) => { rr.w = Math.max(rr.grid, Math.round(w / rr.grid) * rr.grid); rr.h = Math.max(rr.grid, Math.round(h / rr.grid) * rr.grid); });
    box.append(sect('Room', 'room',
      row('Name', name),
      row('Style', el('span', { class: 'pval' }, (G.STYLES[r.style] || G.STYLES.custom).name)),
      row('Width', num(r.w / r.grid, (v) => resize(v * r.grid, r.h), { min: 1, max: 4096 }), el('span', { class: 'small muted' }, `tiles · ${r.w}px`)),
      row('Height', num(r.h / r.grid, (v) => resize(r.w, v * r.grid), { min: 1, max: 4096 }), el('span', { class: 'small muted' }, `tiles · ${r.h}px`)),
      row('Tile size', sel([[8, '8 px'], [16, '16 px'], [32, '32 px'], [64, '64 px']], r.grid, (v) => { const g = +v; V.change((rr) => { rr.grid = g; rr.w = Math.max(g, Math.round(rr.w / g) * g); rr.h = Math.max(g, Math.round(rr.h / g) * g); }); V.collChanged(); })),
      row('Background', (() => { const c = el('input', { type: 'color', class: 'pcolor', value: r.bg || '#bfe6ff' }); c.oninput = () => { r.bg = c.value; V.request(); }; c.onchange = () => G.touch(r.id); return c; })()),
      row('Gravity', num(r.gravity || 0, (v) => { r.gravity = v; G.touch(r.id); }, { min: 0, max: 5000, step: 50 }), el('span', { class: 'small muted' }, '0 = none')),
      row('', check(G.data.start === r.id, (v) => { if (v) { G.data.start = r.id; G.touch(); renderTree(); } }, 'The game starts here')),
      row('Game font', fontSel(G.data.font || 'Smooth', (v) => { G.data.font = v === 'Smooth' ? undefined : v; G.touch(); V.request(); })),
      help('Game font: what all text in the whole game uses unless it picks its own. Make your own in Art › Fonts.'),
      (() => {
        const sc = G.screenSize(), key = `${sc.w}x${sc.h}`;
        const opts = G.CAM_SIZES.map(([w, h, n]) => [`${w}x${h}`, `${w} × ${h} — ${n}`]);
        if (!opts.some((o) => o[0] === key)) opts.push([key, `${sc.w} × ${sc.h} — Custom`]);
        return row('Screen size', sel(opts, key, async (v) => {
          const [w, h] = v.split('x').map(Number), n = G.data.rooms.length;
          // it changes every room at once and can't be undone, so ask first when there's more than this room
          if (n > 1 && !(await PN.ui.confirm(`Change the screen to ${w} × ${h}? The camera of all ${n} rooms changes to this size, and rooms smaller than that grow to fit (extra space is added on top, so the ground stays at the bottom). Things you placed stay where they are, so you may need to move some. This can’t be undone.`, 'Change screen size'))) { renderProps(); return; }
          await G.setScreenSize(w, h); V.request(); toast(`Every room’s camera is now ${w} × ${h}`); renderProps();
        }));
      })(),
      help('Screen size: how many pixels the game shows. Small sizes suit chunky pixel art; bigger ones suit detailed art. It still fills the window either way.'),
      help('Huge rooms are fine: the world is stored in chunks, so a giant open world stays fast.')));
    box.append(backsSect(r));
    box.append(saveSect());
    roomLookProps(box, r);
    const id = r.name.replace(/\s+/g, '_');
    const opened = r.style === 'popup' || G.data.objects.some((o) => new RegExp('open_screen\\(\\s*' + id + '\\b').test(o.script || ''));
    const hasButtons = r.inst.some((i) => { const o = G.object(i.obj); return o && (o.kit === 'button' || /when\s+clicked/.test(o.script || '')); });
    if (opened) {
      const code = `open_screen(${id})`;
      box.append(sect('Shown on top of the game', 'screen',
        help(`Show it from any script with ${code}, like in when key pressed "p" { … }. close_screen() closes it. Only what’s inside its camera box shows, in the middle of the screen; its background color is left out so the game shows through.`),
        el('div', { class: 'fx-code' }, el('code', null, code), el('button', { class: 'btn tiny', html: ico('copy') + '<span>Copy</span>', onclick: () => { navigator.clipboard.writeText(code); toast('Copied: ' + code); } })),
        row('', check(r.pause !== false, (v) => { r.pause = v; G.touch(r.id); }, 'Pauses the game under it')),
        help('Paused: nothing under it moves, its timers wait, and its text stays where it was. Untick it for things like a dialogue box over a game that keeps going.'),
        row('Darken under', num(Math.round((r.dim == null ? 0.5 : r.dim) * 100), (v) => { r.dim = v / 100; G.touch(r.id); }, { min: 0, max: 100, step: 10 }), el('span', { class: 'small muted' }, '%'))));
    }
    if (opened || hasButtons) {
      const objs = r.inst.map((i) => G.object(i.obj)).filter(Boolean), auto = !objs.some((o) => o.role === 'player') && objs.some((o) => o.kit === 'button');
      box.append(sect('Buttons', 'button',
        row('', check(r.nav == null ? (opened || auto) : r.nav, (v) => { r.nav = v; G.touch(r.id); }, 'Arrow keys and controller pick buttons')),
        help('Enter, Space or the A button clicks the picked one. On by default in pop-up screens and in rooms with UI Buttons but no player.')));
    }
    box.append(layersSect(r));
    box.append(sect('Camera', 'camera', row('Type', el('span', { class: 'pval' }, (G.CAMERAS[r.camera.template] || {}).name)), row('Size', el('span', { class: 'pval' }, `${r.camera.w} × ${r.camera.h}`)),
      el('button', { class: 'btn', html: ico('camera') + '<span>Camera settings</span>', onclick: () => V.select('camera') })));
    box.append(sect('Tips', null, help('Pick an object on the left and press P (or double-click it) to place it. Drag objects from the explorer straight into the room. Ctrl+drag makes a copy. Hold Alt (or turn Snap off) to move freely; pink lines show when something lines up.')));
  }
  /** What save_data has kept while testing this game, and a way to start fresh. */
  function saveSect() {
    const info = el('span', { class: 'pval' }, '…');
    const clear = el('button', { class: 'btn', html: ico('trash') + '<span>Clear save data</span>', disabled: true });
    const pid = G.pid;
    const load = () => PN.play.saveInfo(pid).then((s) => { if (G.pid !== pid) return; info.textContent = s.count ? `${s.count} value${s.count > 1 ? 's' : ''} saved` : 'Nothing saved yet'; clear.disabled = !s.count; });
    clear.onclick = async () => {
      if (!(await PN.ui.confirm('Forget everything this game has saved while you tested it (best scores, unlocks, settings…)? Next time you press Play it starts fresh. This can’t be undone.', 'Clear save data'))) return;
      await PN.play.clearSave(pid); toast('Save data cleared: the next Play starts fresh'); load();
    };
    load();
    return sect('Save data', 'flag', row('While testing', info), clear,
      help('Scripts keep things between plays with save_data("best", score) and load_data("best", 0). While you test, they’re kept in the game’s folder (saves/save.json).'));
  }
  // ---------------- background pictures (Art › Backgrounds), drawn with V.drawBacks ----------------
  let backOpen = null; // the background whose settings are showing
  const PLACES = [['back', 'Behind the tiles'], ['middle', 'In front of the tiles, behind objects'], ['front', 'In front of everything']];
  /** A background's starting settings: lined up with where the camera starts, far away and repeating sideways. */
  const newBack = (r, sprite, layer, scroll) => ({ id: G.newId('b'), sprite, layer: layer || null, place: 'back', x: r.camera.x, y: r.camera.y, scrollX: scroll, scrollY: scroll, repeatX: true, repeatY: false, scale: 1, alpha: 1, visible: true });
  /** Add a background. A picture drawn in several layers (sky, hills, ground) can come in as one background per layer,
      each scrolling at its own speed: the bottom layer is the farthest away. */
  async function addBack(r, a) {
    const d = await DB.getData(a.id);
    const ls = ((d && d.layers) || []).filter((l) => !l.guide && l.visible !== false);
    let split = false;
    if (ls.length > 1) split = await PN.ui.confirm(`“${a.name}” is drawn in ${ls.length} layers (${ls.map((l) => l.name).join(', ')}). Add each one as its own background, so the far ones scroll slower than the near ones? That makes it look deep.`, 'Yes, one per layer', 'Split it into layers?');
    const add = (split ? ls.map((l, i) => newBack(r, a.id, l.name, Math.round((0.2 + (0.8 * i) / (ls.length - 1)) * 100) / 100)) : [newBack(r, a.id, null, 0.5)]).reverse();
    await Promise.all(add.map((b) => G.sprite(b.sprite, b.layer)));
    backOpen = add[0].id;
    V.change((rr) => { rr.backs = [...add, ...(rr.backs || [])]; });
  }
  function backsSect(r) {
    const list = el('div', { class: 'layer-list' }), backs = r.backs || [];
    const meta = (b) => (DB.index[G.pid] || []).find((a) => a.id === b.sprite);
    const ch = (fn) => V.change((rr) => { const b = rr.backs.find((x) => x.id === backOpen); if (b) fn(b, rr); });
    backs.forEach((b, i) => {
      const m = meta(b), name = (m ? m.name : 'Missing picture') + (b.layer ? ' › ' + b.layer : '');
      const move = (d) => V.change((rr) => { rr.backs.splice(i + d, 0, rr.backs.splice(i, 1)[0]); });
      list.append(el('div', { class: 'll-row' + (backOpen === b.id ? ' on' : ''), onclick: (e) => { if (e.target.closest('button')) return; backOpen = backOpen === b.id ? null : b.id; renderProps(); } },
        el('button', { class: 'btn icon tiny ghost', html: ico(b.visible === false ? 'eyeOff' : 'eye'), 'data-tip': 'Show / hide', onclick: () => V.change((rr) => { rr.backs[i].visible = rr.backs[i].visible === false; }) }),
        m && m.thumb ? el('img', { class: 'bk-thumb checker', src: m.thumb }) : el('span', { class: 'bk-thumb' }, px('backgrounds', 12)),
        el('span', { class: 'll-name bk-name', title: name }, name),
        el('button', { class: 'btn icon tiny ghost', html: ico('up'), 'data-tip': 'Draw in front', disabled: i === 0, onclick: () => move(-1) }),
        el('button', { class: 'btn icon tiny ghost', html: ico('down'), 'data-tip': 'Draw behind', disabled: i === backs.length - 1, onclick: () => move(1) }),
        el('button', { class: 'btn icon tiny ghost', html: ico('trash'), 'data-tip': 'Remove from this room (the picture stays in Art)', onclick: () => { if (backOpen === b.id) backOpen = null; V.change((rr) => rr.backs.splice(i, 1)); } })));
    });
    const b = backs.find((x) => x.id === backOpen);
    const pct = (v) => Math.round((v == null ? 1 : v) * 100);
    const opts = b ? el('div', { class: 'bk-opts' },
      row('Picture', el('button', { class: 'btn tiny', html: ico('image') + '<span>Change…</span>', onclick: () => pickSprite({ sprite: b.sprite, cat: 'backgrounds', name: '' }, async (a) => { if (!a) return; await G.sprite(a.id); ch((x) => { x.sprite = a.id; x.layer = null; }); }) })),
      row('Where', sel(PLACES, b.place || 'back', (v) => ch((x) => { x.place = v; }))),
      row('Scroll sideways', num(pct(b.scrollX), (v) => ch((x) => { x.scrollX = v / 100; }), { min: 0, max: 300, step: 10 }), el('span', { class: 'small muted' }, '%')),
      row('Scroll up/down', num(pct(b.scrollY), (v) => ch((x) => { x.scrollY = v / 100; }), { min: 0, max: 300, step: 10 }), el('span', { class: 'small muted' }, '%')),
      help('How it moves when the camera moves. 100% = with the room, like tiles. 0% = stays put on the screen, like a far sky. In between = far away: lower is farther. Over 100% = close to the camera, for things in front.'),
      row('Repeat', check(b.repeatX, (v) => ch((x) => { x.repeatX = v; }), 'sideways'), check(b.repeatY, (v) => ch((x) => { x.repeatY = v; }), 'up/down')),
      row('Size', sel([[0.5, '½×'], [1, '1×'], [2, '2×'], [3, '3×'], [4, '4×'], [6, '6×'], [8, '8×']], b.scale || 1, (v) => ch((x) => { x.scale = +v; }))),
      row('Opacity', num(pct(b.alpha), (v) => ch((x) => { x.alpha = v / 100; }), { min: 0, max: 100, step: 10 }), el('span', { class: 'small muted' }, '%')),
      row('Position', num(b.x || 0, (v) => ch((x) => { x.x = Math.round(v); }), { step: r.grid }), num(b.y || 0, (v) => ch((x) => { x.y = Math.round(v); }), { step: r.grid })),
      el('button', { class: 'btn tiny', html: ico('camera') + '<span>Line it up with the camera</span>', 'data-tip': 'Its top-left corner goes to the top-left of the camera box, where the game starts', onclick: () => ch((x, rr) => { x.x = rr.camera.x; x.y = rr.camera.y; }) })) : null;
    return sect('Backgrounds', 'backgrounds',
      backs.length ? list : help('Pictures from Art › Backgrounds, behind (or in front of) everything. Add a few that scroll at different speeds and the room looks deep.'),
      opts,
      el('button', { class: 'btn', html: ico('plus') + '<span>Add a background</span>', onclick: () => pickSprite({ sprite: null, cat: 'backgrounds', name: '' }, (a) => { if (a) addBack(r, a); }) }));
  }
  function layersSect(r) {
    const list = el('div', { class: 'layer-list' });
    r.layers.forEach((l, i) => {
      const nm = el('input', { class: 'field ll-name', value: l.name, maxlength: 24 });
      nm.addEventListener('keydown', (e) => e.stopPropagation());
      nm.onchange = () => { l.name = nm.value.trim() || l.name; G.touch(r.id); renderBar(); };
      list.append(el('div', { class: 'll-row' + (V.layer === i ? ' on' : ''), onclick: (e) => { if (e.target.tagName === 'INPUT' || e.target.closest('button')) return; V.layer = i; renderProps(); renderBar(); V.request(); } },
        el('button', { class: 'btn icon tiny ghost', html: ico(l.visible ? 'eye' : 'eyeOff'), 'data-tip': 'Show / hide', onclick: () => { l.visible = !l.visible; G.touch(r.id); V.request(); renderProps(); } }),
        nm,
        el('button', { class: 'btn icon tiny' + (l.collide ? ' on' : ' ghost'), html: ico('solid'), 'data-tip': l.collide ? 'This layer has collision (walls and floors)' : 'Decoration only: no collision', onclick: () => { l.collide = !l.collide; G.touch(r.id); V.request(); renderProps(); renderBar(); } }),
        el('button', { class: 'btn icon tiny ghost', html: ico('up'), 'data-tip': 'Draw in front', disabled: i === 0, onclick: () => { r.layers.splice(i - 1, 0, r.layers.splice(i, 1)[0]); if (V.layer === i) V.layer = i - 1; G.touch(r.id); V.request(); renderProps(); renderBar(); } }),
        el('button', { class: 'btn icon tiny ghost', html: ico('trash'), 'data-tip': 'Delete layer', disabled: r.layers.length < 2, onclick: async () => { if (!(await PN.ui.confirm(`Delete the tile layer “${l.name}” and its tiles?`, 'Delete layer'))) return; r.layers.splice(i, 1); V.layer = Math.min(V.layer, r.layers.length - 1); G.touch(r.id); V.request(); renderProps(); renderBar(); } })));
    });
    return sect('Tile layers', 'layers', help('Top of the list draws in front. Paint walls and floors on a layer with collision, decoration on one without.'), list,
      el('button', { class: 'btn tiny', html: ico('plus') + '<span>Add layer</span>', onclick: () => { r.layers.unshift({ id: G.newId('l'), name: 'Layer ' + (r.layers.length + 1), collide: false, visible: true, chunks: {} }); V.layer = 0; G.touch(r.id); renderProps(); renderBar(); } }));
  }

  function instProps(box, r, i) {
    const o = G.object(i.obj);
    if (o && ['text', 'label', 'button'].includes(o.kit)) textProps(box, o);
    const sizeable = o && o.mode && o.mode !== 'normal';
    const set = (k, v) => V.change(() => { i[k] = v; });
    box.append(sect(o ? o.name : 'Object', 'object',
      help('One placed copy of this object. Change the object itself (sprite, size mode, script) and every copy follows.'),
      row('X', num(i.x, (v) => set('x', v))),
      row('Y', num(i.y, (v) => set('y', v))),
      sizeable ? row('Width', num(i.w, (v) => set('w', Math.max(1, v)), { min: 1 })) : null,
      sizeable ? row('Height', num(i.h, (v) => set('h', Math.max(1, v)), { min: 1 })) : null,
      !sizeable ? row('Size', el('span', { class: 'pval' }, `${i.w} × ${i.h}`), el('span', { class: 'small muted' }, 'set the object to Stretch, Repeat or 9-slice to resize')) : null,
      row('', check(i.flip, (v) => set('flip', v), 'Flip left ↔ right')),
      el('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
        el('button', { class: 'btn', html: ico('object') + '<span>Edit object</span>', onclick: () => { E.pick = { kind: 'object', id: i.obj }; V.select(null); renderAll(); } }),
        el('button', { class: 'btn', html: ico('copy') + '<span>Duplicate</span>', 'data-tip': '<kbd>Ctrl+D</kbd>', onclick: () => V.duplicate() }),
        el('button', { class: 'btn', html: ico('trash') + '<span>Remove</span>', 'data-tip': '<kbd>Delete</kbd>', onclick: () => V.deleteSelection() }))));
    if (o) { lookProps(box, o); hitboxProps(box, o, G.spriteNow(o.sprite)); behaviorProps(box, o, true); } // these belong to the object, so they show here too
  }

  function objectProps(box, o) {
    const name = el('input', { class: 'field', value: o.name, maxlength: 40 });
    name.addEventListener('keydown', (e) => e.stopPropagation());
    name.onchange = () => {
      const v = G.cleanName(name.value);
      if (!v || v === o.name) { name.value = o.name; return; }
      if ([...G.data.objects, ...G.data.rooms].some((x) => x !== o && x.name.toLowerCase() === v.toLowerCase())) { toast(`There is already something called “${v}”`); name.value = o.name; return; }
      renameEverywhere(o.name, v); o.name = v; G.touch(); renderTree(); renderScript(); V.request();
    };
    const meta = o.sprite && (DB.index[G.pid] || []).find((a) => a.id === o.sprite);
    const thumb = el('button', { class: 'sprite-pick checker', 'data-tip': 'Choose a sprite from your Nest Library', onclick: () => pickSprite(o) },
      meta && meta.thumb ? el('img', { src: meta.thumb, alt: '' }) : el('span', { class: 'small muted' }, o.sprite ? 'missing' : 'no sprite'));
    const sp = G.spriteNow(o.sprite);
    box.append(sect('Object', 'object',
      row('Name', name),
      help('Names are used in scripts later, so they keep to letters, numbers and _.'),
      spriteMissing(o) ? el('p', { class: 'phelp warn' }, 'Its sprite was deleted from your Nest Library (it’s in Pixel Nest’s trash folder for 30 days). Choose another one, or it plays as an empty box.') : null,
      el('div', { class: 'sprite-row' }, thumb, el('div', { class: 'col', style: { gap: '6px' } },
        el('b', null, meta ? meta.name : 'No sprite yet'),
        sp && !sp.missing ? el('span', { class: 'small muted' }, `${sp.w} × ${sp.h}${sp.frames.length > 1 ? ` · ${sp.frames.length} frames` : ''}`) : null,
        el('div', { class: 'row', style: { gap: '6px' } },
          el('button', { class: 'btn tiny', html: ico('image') + '<span>Choose…</span>', onclick: () => pickSprite(o) }),
          meta ? el('button', { class: 'btn tiny', html: ico('brush') + '<span>Edit in Art</span>', 'data-tip': 'Opens it in the Art tab — changes show up here right away', onclick: () => PN.shell.openAsset(meta) }) : null))),
      sp && !sp.missing && sp.frames.length > 1 ? row('Animation', sel([['loop', 'Loops on its own'], ['still', 'Still until play_animation'], ['states', 'Button states']], o.anim || 'loop', (v) => { o.anim = v === 'loop' ? undefined : v; G.touch(); renderProps(); V.request(); })) : null,
      sp && !sp.missing && sp.frames.length > 1 ? help(o.anim === 'states' ? `Its pictures are its looks: 1 normal, 2 when the mouse is over it (or the arrow keys pick it), 3 while pressed, 4 when enabled = false. Fewer pictures is fine.` : o.anim === 'still' ? `It shows its first picture until a script says play_animation("${meta ? meta.name : 'name'}", false), like when clicked. Each call plays it again from the start.` : `Its ${sp.frames.length} frames loop from the moment the game starts. Pick “Still” for things that only animate when something happens, like a click.`) : null,
      row('Size mode', sel(Object.entries(G.SIZE_MODES).map(([k, m]) => [k, m.name]), o.mode || 'normal', (v) => {
        o.mode = v;
        if (v === 'normal') for (const m of Object.values(G.rooms)) for (const i of m.inst) if (i.obj === o.id && sp) { i.w = sp.w; i.h = sp.h; G.touch(m.id); }
        G.touch(); V.request(); renderProps();
      })),
      help((G.SIZE_MODES[o.mode || 'normal'] || {}).desc + (o.mode && o.mode !== 'normal' ? '. Select a placed copy and drag its handles to resize it.' : '')),
      o.mode === 'nine' && sp && sp.slice ? row('Corners', el('span', { class: 'pval' }, sp.slice.join(' · ')), el('span', { class: 'small muted' }, 'set in Art (UI preview)')) : null,
      o.mode === 'nine' && !(sp && sp.slice) ? row('Corners', ...['Left', 'Top', 'Right', 'Bottom'].map((t, k) => { const n = num(o.slice[k], (v) => { o.slice[k] = v; G.touch(); V.request(); }, { min: 0, max: 256 }); n.title = t; n.classList.add('tiny-num'); return n; })) : null,
      row('Text on it', (() => { const t = el('input', { class: 'field', value: o.label || '', maxlength: 60, placeholder: 'e.g. Play, Shop, Buy' }); t.addEventListener('keydown', (e) => e.stopPropagation()); t.oninput = () => { o.label = t.value || undefined; G.touch(); V.request(); }; return t; })()),
      help('Words drawn in the middle of it, like a button’s label. With no sprite it shows as a plain button. Scripts can change it: label = "Buy (" + str(cost) + ")"'),
      row('', check(o.role === 'player', (v) => { o.role = v ? 'player' : null; G.touch(); renderTree(); }, 'This is the player')),
      row('Draw order', num(o.depth || 0, (v) => { o.depth = v; G.touch(); V.request(); }, { min: -100, max: 100, step: 1 }), el('span', { class: 'small muted' }, 'bigger = in front')),
      el('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
        el('button', { class: 'btn', html: ico('object') + '<span>Place in room</span>', 'data-tip': '<kbd>P</kbd> — or drag it from the explorer into the room', disabled: !V.room, onclick: () => { V.placeObj = o.id; V.setTool('place'); } }),
        el('button', { class: 'btn', html: ico('search') + '<span>Find uses</span>', onclick: () => showUses('object', o) }),
        el('button', { class: 'btn', html: ico('trash') + '<span>Delete</span>', onclick: () => remove('object', o) }))));
    if (o.kit) kitProps(box, o, sp);
    lookProps(box, o);
    hitboxProps(box, o, sp);
    behaviorProps(box, o);
  }
  // ---------------- looks, light and screen effects ----------------
  function range(v, min, max, step, onset, onDone) {
    const r = el('input', { type: 'range', class: 'slider prange', min, max, step, value: v });
    const out = el('span', { class: 'small muted prange-val' }, String(v));
    r.oninput = () => { out.textContent = String(+r.value); onset(+r.value); };
    r.onchange = () => { if (onDone) onDone(); };
    return [r, out];
  }
  function colorIn(v, fallback, onset) {
    const c = el('input', { type: 'color', class: 'pcolor', value: v || fallback });
    c.oninput = () => { onset(c.value); V.request(); };
    c.onchange = () => G.touch();
    return c;
  }
  /** Object look: see-through, size, tint, outline, glow, and the light it gives off. Code can change all of these. */
  function lookProps(box, o) {
    const ch = () => { V.request(); };
    const done = () => G.touch();
    const onOff = (key, fallback, label) => check(!!o[key], (v) => { o[key] = v ? (o[key + 'Was'] || fallback) : undefined; G.touch(); V.request(); renderProps(); }, label);
    box.append(sect('Look', 'eye',
      row('See-through', ...range(Math.round((1 - (o.alpha == null ? 1 : o.alpha)) * 100), 0, 100, 5, (v) => { o.alpha = v ? 1 - v / 100 : undefined; ch(); }, done), el('span', { class: 'small muted' }, '%')),
      row('Size', num(o.scale == null ? 1 : o.scale, (v) => { o.scale = v === 1 ? undefined : v; G.touch(); V.request(); }, { min: 0.1, max: 10, step: 0.25 }), el('span', { class: 'small muted' }, '1 = normal (just the picture)')),
      row('Tint', onOff('tint', '#ff5d73', 'Color over it'), o.tint ? colorIn(o.tint, '#ff5d73', (v) => (o.tint = v)) : null, o.tint ? range(Math.round((o.tintAmount == null ? 0.5 : o.tintAmount) * 100), 5, 100, 5, (v) => { o.tintAmount = v / 100; ch(); }, done)[0] : null),
      row('Outline', onOff('outline', '#1b1626', '1-pixel outline'), o.outline ? colorIn(o.outline, '#1b1626', (v) => (o.outline = v)) : null),
      row('Glow', onOff('glow', '#ffd36e', 'Soft glow'), o.glow ? colorIn(o.glow, '#ffd36e', (v) => (o.glow = v)) : null, o.glow ? num(o.glowSize == null ? 4 : o.glowSize, (v) => { o.glowSize = v; G.touch(); V.request(); }, { min: 1, max: 32 }) : null),
      row('Gives light', num(o.lightRadius || 0, (v) => { o.lightRadius = v || undefined; G.touch(); renderProps(); }, { min: 0, max: 1000, step: 8 }), el('span', { class: 'small muted' }, 'px (0 = none)')),
      o.lightRadius ? row('Light', colorIn(o.lightColor, '#ffd9a0', (v) => (o.lightColor = v)), el('span', { class: 'small muted' }, 'flicker'), range(Math.round((o.lightFlicker || 0) * 100), 0, 100, 10, (v) => { o.lightFlicker = v / 100 || undefined; }, done)[0]) : null,
      help('In code: alpha, scale, tint, outline, glow, light_radius … and flash() for a quick white flash when it gets hit. Light only shows in rooms with some darkness (room settings).')));
  }
  /** Room lighting, and the screen effects of the whole game. */
  function roomLookProps(box, r) {
    const LK = PN.looks;
    box.append(sect('Lighting', 'eye',
      row('Darkness', ...range(Math.round((r.dark || 0) * 100), 0, 100, 5, (v) => { r.dark = v / 100 || undefined; }, () => G.touch(r.id)), el('span', { class: 'small muted' }, '%')),
      row('Dark color', (() => { const c = el('input', { type: 'color', class: 'pcolor', value: r.darkColor || '#0b0820' }); c.onchange = () => { r.darkColor = c.value; G.touch(r.id); }; return c; })(),
        sel([['0', 'Smooth light'], ['3', 'Pixel rings (3)'], ['5', 'Pixel rings (5)']], String(r.lightBands || 0), (v) => { r.lightBands = +v || undefined; G.touch(r.id); })),
      help('Things whose Look has “Gives light” shine through the dark: torches, lanterns, the player. In code: set_darkness(0.8) for day and night.')));
    const fx = G.data.fx || (G.data.fx = {});
    const sliders = el('div', { class: 'col', style: { display: 'flex', flexDirection: 'column', gap: '2px' } });
    const drawSliders = () => {
      sliders.innerHTML = '';
      for (const [k, [label, tip, min, max]] of Object.entries(LK.FX)) {
        const [rg, out] = range(+fx[k] || 0, min, max, 0.05, (v) => { if (v) fx[k] = v; else delete fx[k]; }, () => G.touch());
        rg.dataset.tip = tip;
        sliders.append(row(label, rg, out));
      }
    };
    drawSliders();
    const presets = el('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap' } },
      ...Object.entries(LK.PRESETS).map(([name, p]) => el('button', { class: 'btn tiny', onclick: () => { for (const k in fx) delete fx[k]; Object.assign(fx, p); G.touch(); drawSliders(); toast(name + ': press Play to see it'); } }, name)),
      el('button', { class: 'btn tiny', onclick: () => { for (const k in fx) delete fx[k]; G.touch(); drawSliders(); } }, 'None'));
    box.append(sect('Screen effects (whole game)', 'magic',
      presets,
      el('details', { class: 'pv-more', open: LK.active(fx) }, el('summary', null, 'Adjust each effect'), sliders),
      help('They show when you press Play. In code: screen_effect("bloom", 0.6), screen_effects_off(). Words from text() and labels stay sharp on top.')));
  }
  // ---------------- text: the T tool, and how words look on Text, Labels and Buttons ----------------
  const TEXT_KINDS = [['text', 'Just text'], ['label', 'Label: its code can change the words'], ['button', 'Button: does something when clicked']];
  /** A Text box hugs its words: every copy in this room is resized to fit. */
  function fitText(o) {
    if (o.kit !== 'text' || !V.room) return;
    const b = PN.fonts.box(o.font || G.data.font || 'Smooth', G.pid, o.label || ' ', o.textSize || 1, o.textStyle);
    for (const i of V.room.inst) if (i.obj === o.id) { i.w = Math.max(4, b.w + 2); i.h = Math.max(4, b.h + 1); }
    G.touch(V.room.id);
  }
  /** Turn a text box into a Label or Button (or back): its template code comes along if its script is still the old template. */
  function setTextKind(o, kind) {
    if (o.kit === kind) return;
    const K = PN.lang.KIT, was = (K[o.kit] && K[o.kit].code()) || '';
    if (!(o.script || '').trim() || o.script === was) o.script = K[kind].code();
    else toast('Its script has your own code, so it was kept');
    o.kit = kind;
    o.mode = kind === 'button' ? 'nine' : 'stretch';
    if (V.room) for (const i of V.room.inst) if (i.obj === o.id && kind === 'button') { i.w = Math.max(i.w + 12, 40); i.h = Math.max(i.h + 8, 18); }
    fitText(o);
    G.touch(); renderAll(); V.request();
  }
  function textProps(box, o) {
    const ch = (redo) => { fitText(o); G.touch(); V.request(); if (redo) renderProps(); };
    const words = el('textarea', { class: 'field', rows: 2, style: { width: '100%', resize: 'vertical' } }, o.label || '');
    words.addEventListener('keydown', (e) => e.stopPropagation());
    words.oninput = () => { o.label = words.value; fitText(o); V.request(); };
    words.onchange = () => G.touch();
    const color = el('input', { type: 'color', class: 'pcolor', value: o.textColor || '#ffffff' });
    color.oninput = () => { o.textColor = color.value; V.request(); };
    color.onchange = () => G.touch();
    const st = PN.fonts.style(o.textStyle || '');
    const styleBtn = (k, txt, tip, css) => el('button', { class: 'btn tiny txt-style' + (st[k] ? ' on' : ''), 'data-tip': tip, style: css, onclick: () => {
      st[k] = !st[k];
      o.textStyle = PN.fonts.STYLES.filter((x) => st[x]).join(' ') || undefined;
      ch(true);
    } }, txt);
    box.append(sect('Text', 'text',
      words,
      row('Font', fontSel(o.font || '', (v) => { o.font = v || undefined; ch(); }, true)),
      row('Size', num(o.textSize || 1, (v) => { o.textSize = v === 1 ? undefined : v; ch(); }, { min: 0.5, max: 8, step: 0.5 }), color),
      row('Style', el('div', { class: 'row', style: { gap: '4px' } },
        styleBtn('bold', 'B', 'Bold: thicker letters (or the bold version you made of your font)', { fontWeight: 900 }),
        styleBtn('italic', 'I', 'Italic: leaning letters (or the italic version you made of your font)', { fontStyle: 'italic' }),
        styleBtn('underline', 'U', 'Underline', { textDecoration: 'underline' }),
        styleBtn('strike', 'S', 'Strike through', { textDecoration: 'line-through' }))),
      o.kit !== 'button' ? row('Line up', sel([['left', 'Left'], ['center', 'Middle'], ['right', 'Right']], o.align || 'left', (v) => { o.align = v === 'left' ? undefined : v; ch(); })) : null,
      row('It is', sel(TEXT_KINDS, o.kit, (v) => setTextKind(o, v))),
      help(o.kit === 'text' ? 'Just words: no code needed. Make it a Label to show changing values (score, time), or a Button to make it clickable.' : 'In its script: label = "…" changes the words, label_style = "bold", label_font = "Pixel", label_color = "#ffd36e".')));
  }
  /** The T tool: click a text to edit it, or empty space to write a new one. Words are typed in a little box under it. */
  function textTool(inst, p) {
    const r = V.room;
    if (!r) return;
    let o, fresh = false;
    if (inst) o = G.object(inst.obj);
    else {
      o = G.createKit('text', null, 'Text');
      o.label = '';
      if (r.style !== 'menu' && r.style !== 'popup') o.behaviors = []; // in a level, words stay where you put them (signs, hints)
      const last = E.lastText || {};
      Object.assign(o, { font: last.font, textSize: last.textSize, textColor: last.textColor, textStyle: last.textStyle });
      inst = { id: G.newId('i'), obj: o.id, x: Math.round(p.x), y: Math.round(p.y - 5), w: 10, h: 10, flip: false };
      V.change((rr) => rr.inst.push(inst));
      fresh = true;
      renderTree();
    }
    V.select('inst', inst.id);
    const vp = $('roomCanvas').parentElement;
    document.querySelectorAll('.text-bubble').forEach((b) => b.remove());
    const ta = el('textarea', { class: 'field text-bubble', rows: 1, placeholder: 'Type here… (Enter = done, Shift+Enter = new line)' }, o.label || '');
    const place = () => { ta.style.left = Math.round(V.ox + inst.x * V.zoom) + 'px'; ta.style.top = Math.round(V.oy + (inst.y + inst.h) * V.zoom + 6) + 'px'; };
    place();
    vp.append(ta);
    let done = false;
    const finish = async () => {
      if (done) return; done = true;
      ta.remove();
      E.lastText = { font: o.font, textSize: o.textSize, textColor: o.textColor, textStyle: o.textStyle };
      if (fresh && !(o.label || '').trim()) { V.change((rr) => { rr.inst = rr.inst.filter((x) => x !== inst); }); V.select(null); await G.deleteObject(o.id); renderAll(); return; }
      G.touch(); renderAll();
    };
    ta.oninput = () => { o.label = ta.value; ta.rows = Math.max(1, ta.value.split('\n').length); fitText(o); V.request(); };
    ta.addEventListener('keydown', (e) => { e.stopPropagation(); if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Escape') { e.preventDefault(); finish(); } });
    ta.addEventListener('blur', () => setTimeout(finish, 0));
    setTimeout(() => { ta.focus(); ta.select(); }, 0);
  }
  /** Settings and tips for UI pieces (Button, Label, Bar, Panel). What they do is in their script. */
  function kitProps(box, o, sp) {
    const art = sp && !sp.missing && sp.frames.length;
    const onScreen = G.has(o, 'screen') ? null : el('p', { class: 'phelp warn' }, 'Its “Stays on screen (UI)” switch is off, so it sits in the room and scrolls away with the camera.');
    if (['text', 'label', 'button'].includes(o.kit)) textProps(box, o);
    if (o.kit === 'button') box.append(sect('Button', 'button', onScreen,
      help('Clicking it runs when clicked { … } in its script. Players can also pick it with the arrow keys, WASD or a controller and press Enter, Space or A. In its script, enabled = false greys it out so it can’t be clicked.'),
      !art ? help('It has a plain look until you give it a sprite. In Art, the UI section has a “Button with states”: 4 pictures for normal, hover, pressed and greyed out.') : sp.frames.length > 1 && o.anim !== 'states' ? el('div', { class: 'row', style: { gap: '6px' } }, el('button', { class: 'btn tiny', onclick: () => { o.anim = 'states'; G.touch(); renderProps(); V.request(); } }, 'Use its pictures as button states')) : null));
    if (o.kit === 'label') box.append(sect('Label', 'label', onScreen,
      help('Its script changes label to show any value, every frame: label = "Coins: " + str(coins). Bigger or colored words: label_size = 2, label_color = "#ffd36e". Another font: label_font = "Pixel".')));
    if (o.kit === 'bar') box.append(sect('Bar', 'bar', onScreen,
      help('It fills by value out of max_value: set them in its script, like value = Player.hp. bar_color = "#ff5d73" changes the fill of the plain look.'),
      !art || sp.frames.length < 2 ? help('To draw your own: in Art, the UI section has a ready-made “Bar” with 2 pictures, empty then full. The full one shows up to how full it is.') : help('Picture 1 is the empty bar, picture 2 the full one.')));
    if (o.kit === 'panel') box.append(sect('Panel', 'panel', onScreen,
      help('A box to put behind other pieces: menus, shop windows, dialogue. It stretches with sharp corners (9-slice): drag a placed copy’s handles to resize it.'),
      !art ? help('Give it a sprite from the UI section of Art to change its look. Set its 9-slice edges there and they come along.') : null));
  }
  // ---------------- particle effects: settings + a live preview ----------------
  function effectProps(box, fx) {
    const ch = () => G.touch();
    const sprited = !!fx.sprite;
    const sizePair = () => {
      // with a sprite, size is a scale shown in % (100% = drawn at its own size); squares are in pixels
      const mk = (k) => { const n = num(sprited ? Math.round(fx.size[k] * 100) : fx.size[k], (v) => { fx.size[k] = sprited ? v / 100 : v; ch(); }, sprited ? { min: 0, max: 1000, step: 10 } : { min: 0, max: 64, step: 0.5 }); n.classList.add('fx-num'); return n; };
      return [mk(0), el('span', { class: 'small muted' }, '→'), mk(1), el('span', { class: 'small muted' }, sprited ? '%' : 'px')];
    };
    const pair = (key, opts) => {
      const mk = (k) => { const n = num(fx[key][k], (v) => { fx[key][k] = v; ch(); if (fx[key][0] > fx[key][1] && key !== 'size') { fx[key][1 - k] = v; renderProps(); } }, opts); n.classList.add('fx-num'); return n; };
      return [mk(0), el('span', { class: 'small muted' }, key === 'size' ? '→' : 'to'), mk(1)];
    };
    const one = (key, opts) => num(fx[key], (v) => { fx[key] = v; ch(); }, opts);
    const color = (k) => { const c = el('input', { type: 'color', class: 'fx-color', value: fx.colors[k] || '#ffffff' }); c.oninput = () => { fx.colors[k] = c.value; ch(); }; return c; };
    // preview
    const cv = el('canvas', { class: 'fx-preview', width: 160, height: 100, 'data-tip': 'Click to burst. Particles come from the box in the middle (your object)' });
    let mode = 'burst';
    const parts = [], obj = { x: 72, y: 44, w: 16, h: 16 };
    let last = performance.now(), wait = 0;
    const loop = (now) => {
      if (!cv.isConnected) return;
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (mode === 'burst') { wait -= dt; if (wait <= 0) { PN.fx.spawn(parts, fx, obj.x, obj.y, obj.w, obj.h); wait = (fx.life[1] || 1) + 0.5; } }
      else { obj.acc = (obj.acc || 0) + (fx.rate || 0) * dt; const n = Math.floor(obj.acc); if (n) { obj.acc -= n; PN.fx.spawn(parts, fx, obj.x, obj.y, obj.w, obj.h, n); } }
      PN.fx.update(parts, dt);
      const c = cv.getContext('2d');
      c.imageSmoothingEnabled = false;
      c.clearRect(0, 0, cv.width, cv.height);
      c.strokeStyle = 'rgba(141,125,150,.7)'; c.setLineDash([2, 2]); c.strokeRect(obj.x + 0.5, obj.y + 0.5, obj.w - 1, obj.h - 1); c.setLineDash([]);
      PN.fx.draw(c, parts, 0, 0, 1, (id) => { const s = G.spriteNow(id); return s && !s.missing ? s : null; });
    };
    requestAnimationFrame(loop);
    cv.onclick = () => PN.fx.spawn(parts, fx, obj.x, obj.y, obj.w, obj.h);
    const modeSel = sel([['burst', 'Preview: burst'], ['stream', 'Preview: start_particles']], mode, (v) => { mode = v; });
    const name = el('input', { class: 'field', value: fx.name, maxlength: 40 });
    name.addEventListener('keydown', (e) => e.stopPropagation());
    name.onchange = () => {
      const v = name.value.replace(/"/g, '').trim();
      if (!v || v === fx.name) { name.value = fx.name; return; }
      if (G.allNamed().some((x) => x !== fx && x.name.toLowerCase() === v.toLowerCase())) { toast(`There is already something called “${v}”`); name.value = fx.name; return; }
      renameQuoted(fx.name, v); fx.name = v; ch(); renderTree(); renderScript(); renderProps();
    };
    const meta = fx.sprite && (DB.index[G.pid] || []).find((a) => a.id === fx.sprite);
    const code = `burst("${fx.name}")`;
    const dirs = [[-90, 'Up'], [90, 'Down'], [180, 'Left'], [0, 'Right']];
    box.append(sect('Particle effect', 'sparkle',
      row('Name', name),
      el('div', { class: 'fx-stage' }, cv, el('div', { class: 'row', style: { gap: '6px' } }, modeSel, el('button', { class: 'btn tiny', onclick: () => { parts.length = 0; wait = 0; } }, 'Replay'))),
      el('div', { class: 'fx-code' }, el('code', null, code), el('button', { class: 'btn tiny', html: ico('copy') + '<span>Copy</span>', 'data-tip': 'Paste it into a script, like inside when clicked { }', onclick: () => { navigator.clipboard.writeText(code); toast('Copied: ' + code); } })),
      help('In a script: burst("' + fx.name + '") makes a puff from that object. start_particles("' + fx.name + '") keeps them coming until stop_particles("' + fx.name + '").')));
    box.append(sect('How many and how long', 'clock',
      row('Burst amount', ...pair('count', { min: 0, max: 500 })), help('Each burst picks a random number in this range.'),
      row('Per second', one('rate', { min: 0, max: 500 })), help('Only for start_particles: how many come out each second.'),
      row('Life', ...pair('life', { min: 0.05, max: 20, step: 0.05 }), el('span', { class: 'small muted' }, 's')),
      row('From', sel([['center', 'The middle of the object'], ['object', 'Anywhere on the object']], fx.area, (v) => { fx.area = v; ch(); }))));
    box.append(sect('Movement', 'move',
      row('Speed', ...pair('speed', { min: 0, max: 2000 })),
      row('Direction', sel([...dirs.map(([d, n]) => [String(d), n]), ...(dirs.some(([d]) => d === fx.dir) ? [] : [[String(fx.dir), fx.dir + '°']])], String(fx.dir), (v) => { fx.dir = +v; ch(); renderProps(); }), one('dir', { min: -360, max: 360 })),
      row('Spread', one('spread', { min: 0, max: 360 }), el('span', { class: 'small muted' }, '° (360 = every way)')),
      row('Gravity', one('gravity', { min: -2000, max: 2000 })), help('Positive pulls down, negative floats up.'),
      row('Slow down', one('drag', { min: 0, max: 20, step: 0.1 })),
      row('Spin', one('spin', { min: 0, max: 2000 }), el('span', { class: 'small muted' }, '°/s (sprites)'))));
    box.append(sect('Look', 'palette',
      row('Colors', color(0), color(1)), help('Each particle gets a mix of these two.'),
      row('Size', ...sizePair()),
      el('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap', margin: '-2px 0 4px' } }, ...(sprited ? [[1, 1, 'Normal'], [1, 0, 'Shrink away'], [0.5, 0.5, 'Half'], [2, 2, 'Double'], [0.5, 1.5, 'Grow']] : [[2, 2, 'Small'], [3, 0, 'Shrink away'], [4, 4, 'Big'], [2, 6, 'Grow']]).map(([a, b, t]) => el('button', { class: 'btn tiny ghost', onclick: () => { fx.size = [a, b]; ch(); renderProps(); } }, t))),
      help(sprited ? 'Start → end, as you watch in the preview. 100% is the size you drew it.' : 'In pixels, start → end. 0 at the end shrinks them away.'),
      row('', check(fx.fade, (v) => { fx.fade = v; ch(); }, 'Fade out')),
      row('Sprite', el('button', { class: 'btn tiny', html: ico('image') + `<span>${meta ? meta.name : 'Squares (no sprite)'}</span>`, onclick: () => pickSprite(fx, async (a) => { fx.sprite = a ? a.id : null; fx.size = a ? [1, 1] : [2, 0]; if (a) await G.sprite(a.id); ch(); renderProps(); }) })),
      sprited ? row('Its animation', sel([['life', 'Plays once over its life'], ['loop', 'Loops'], ['still', 'First picture only']], fx.anim || 'life', (v) => { fx.anim = v; ch(); })) : null,
      sprited ? help('A one-picture sprite just shows that picture. Empty frames at the end of a sprite are skipped.') : null,
      el('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
        el('button', { class: 'btn', html: ico('search') + '<span>Find uses</span>', onclick: () => showUses('effect', fx) }),
        el('button', { class: 'btn', html: ico('trash') + '<span>Delete</span>', onclick: () => remove('effect', fx) }))));
  }
  /** The hitbox: how far in from each side of the picture the box that bumps into things starts. */
  function hitboxProps(box, o, sp) {
    const hb = o.hitbox || [0, 0, 0, 0];
    const set = (k, v) => { const n = (o.hitbox || [0, 0, 0, 0]).slice(); n[k] = v; o.hitbox = n.some((x) => x) ? n : undefined; G.touch(); V.request(); };
    const fit = () => {
      if (!sp || sp.missing || !sp.frames[0]) return toast('Give it a sprite first');
      const c = document.createElement('canvas'); c.width = sp.w; c.height = sp.h;
      const x = c.getContext('2d'); x.drawImage(sp.frames[0], 0, 0);
      const d = x.getImageData(0, 0, sp.w, sp.h).data;
      let x0 = sp.w, y0 = sp.h, x1 = -1, y1 = -1;
      for (let yy = 0; yy < sp.h; yy++) for (let xx = 0; xx < sp.w; xx++) if (d[(yy * sp.w + xx) * 4 + 3]) { x0 = Math.min(x0, xx); x1 = Math.max(x1, xx); y0 = Math.min(y0, yy); y1 = Math.max(y1, yy); }
      if (x1 < 0) return toast('The sprite is empty');
      const n = [x0, y0, sp.w - 1 - x1, sp.h - 1 - y1];
      o.hitbox = n.some((v) => v) ? n : undefined; G.touch(); V.request(); renderProps();
      toast('Hitbox fits the drawing now');
    };
    box.append(sect('Hitbox', 'solid',
      el('div', { class: 'hb-grid' }, ['Left', 'Top', 'Right', 'Bottom'].map((t, k) => el('label', null, el('span', { class: 'small muted' }, t), num(hb[k] || 0, (v) => set(k, v), { min: 0, max: 512 })))),
      el('div', { class: 'row', style: { gap: '6px' } },
        el('button', { class: 'btn tiny', 'data-tip': 'Shrink the hitbox to the drawn pixels (ignores see-through edges)', onclick: fit }, 'Fit to drawing'),
        o.hitbox ? el('button', { class: 'btn tiny ghost', onclick: () => { o.hitbox = undefined; G.touch(); V.request(); renderProps(); } }, 'Reset') : null),
      help('The hitbox is the box that bumps into walls and touches things. Numbers are pixels in from each side (left, top, right, bottom). It shows as a dashed red box on selected copies.')));
  }
  function behaviorProps(box, o, fromCopy) {
    const list = o.behaviors || (o.behaviors = []);
    const cards = list.filter((b) => G.BEHAVIORS[b.type]).map((b) => {
      const def = G.BEHAVIORS[b.type];
      const set = (k, v) => { b[k] = v; G.touch(); };
      const params = Object.entries(def.params).map(([k, p]) => {
        if (p.room) return row(p.name, sel([['', 'Choose a room…'], ...G.data.rooms.map((m) => [m.id, m.name])], b[k] || '', (v) => set(k, v || null)));
        return null;
      });
      return el('div', { class: 'beh' },
        el('div', { class: 'beh-head' }, px(def.icon, 12), el('b', null, def.name),
          el('button', { class: 'btn icon tiny ghost', html: ico('x'), 'data-tip': 'Turn this off', onclick: () => { o.behaviors = o.behaviors.filter((x) => x !== b); G.touch(); renderProps(); } })),
        el('p', { class: 'phelp' }, def.desc), ...params);
    });
    const left = Object.entries(G.BEHAVIORS).filter(([k]) => !list.some((b) => b.type === k));
    box.append(sect('Switches', 'sparkle',
      help((fromCopy ? `These apply to every ${o.name}. ` : '') + 'Simple on/off reactions, like collision. Movement and everything else lives in the script below.'),
      ...cards,
      left.length ? el('button', { class: 'btn', html: ico('plus') + '<span>Turn on…</span>', onclick: (e) => popMenu(e.currentTarget, left.map(([k, d]) => [d.name, () => { G.addBehavior(o, k); renderProps(); }, d.icon])) }) : null));
  }
  /** Export the game as something anyone can play: <Game>/<Game>.exe plus <Game>.zip. */
  /** Export: pick Windows (.exe) or Web browser, then make it. */
  E.exportGame = function () {
    const p = PN.db.project(G.pid);
    if (!p || !p.folder) return toast('Open a game first');
    if (!G.data.rooms.length) return toast('Make a room first');
    const pickKind = (kind) => { close(); exportAs(kind); };
    const close = PN.ui.modal({
      title: 'Export game',
      body: el('div', { class: 'choice-list' },
        el('button', { class: 'choice', onclick: () => pickKind('exe') }, el('b', null, 'Windows download (.exe)'), el('small', null, 'A folder with YourGame.exe and a zip of it. Players download, unzip and double-click. About 140 MB.')),
        window.nest.exportWeb ? el('button', { class: 'choice', onclick: () => pickKind('web') }, el('b', null, 'Play in the browser (web)'), el('small', null, 'A small zip with index.html inside. Upload it to itch.io and tick “This file will be played in the browser”: people play right on the page, no download.')) : null),
      buttons: [{ label: 'Cancel' }],
    });
  };
  async function exportAs(kind) {
    const p = PN.db.project(G.pid);
    if (!p || !p.folder) return;
    const web = kind === 'web';
    const errors = PN.play.compileAll ? PN.play.compileAll() : [];
    if (errors.length) { const e = errors[0]; toast(`Fix this first: ${e.name}’s script has a problem on line ${e.line}: ${e.msg}`); E.reveal(e.obj, e.line); return; }
    await PN.app.flushCurrent(); // everything on disk before it's copied
    const busy = PN.ui.modal({ title: 'Exporting…', closable: false, body: el('p', { class: 'phelp' }, web ? 'Packing the game into a web page and making the zip.' : 'Copying the game and making the zip. This takes up to a minute.') });
    let res = null;
    try { res = await (web ? window.nest.exportWeb : window.nest.exportGame)(p.folder, p.name); } catch (e) { busy(); return PN.ui.modal({ title: 'Export didn’t work', body: el('p', null, String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')), buttons: [{ label: 'OK', primary: true }] }); }
    busy();
    if (!res) return; // cancelled
    const start = G.data.rooms.find((r) => r.id === G.data.start) || G.data.rooms[0];
    const startNote = `It starts in the room “${start.name}” (set the start room in a room’s properties).`;
    PN.ui.modal({
      title: web ? 'Your web version is ready!' : 'Your game is exported!',
      body: web
        ? el('div', { class: 'export-done' },
          el('p', null, res.zip ? 'Upload this zip to itch.io as an HTML game and tick “This file will be played in the browser”:' : 'Your web version is in this folder. Zip what’s inside it (index.html at the top) to upload it:'),
          el('p', { class: 'mono small' }, res.zip || res.folder),
          el('p', { class: 'phelp' }, `${startNote} Players click once to start (browsers need that for sound). F11 or Alt+Enter switches full screen. Saves stay in the player’s own browser. To try it yourself, open index.html in the folder next to the zip.`))
        : el('div', { class: 'export-done' },
          el('p', null, res.zip ? 'Upload this zip (itch.io, game jams). Players unzip it and double-click the .exe:' : 'Your game is in this folder. Zip it up to share it; players double-click the .exe:'),
          el('p', { class: 'mono small' }, res.zip || res.folder),
          el('p', { class: 'phelp' }, `${startNote} F11 or Alt+Enter switches full screen. Players’ saves stay on their own computer.`)),
      buttons: [{ label: 'Show in folder', action: () => { window.nest.reveal(res.zip || res.page || res.exe); } }, { label: 'Done', primary: true }],
    });
  }
  /** Play the room you're looking at. */
  E.play = async function () {
    if (!V.room) return toast('Make a room first');
    V.select(null);
    const res = await PN.play.start(V.room.id);
    const e = res && res.errors && res.errors[0];
    if (e) { toast(`${e.name}’s script has a problem on line ${e.line}: ${e.msg}`); E.reveal(e.obj, e.line); }
  };

  function cameraProps(box, r) {
    const c = r.camera;
    const set = (fn) => { V.change(() => fn(c)); };
    const tpl = el('div', { class: 'choice-list' }, Object.entries(G.CAMERAS).map(([id, t]) => el('button', { class: 'choice' + (c.template === id ? ' on' : ''), onclick: () => set((cc) => { cc.template = id; }) }, el('b', null, t.name), el('small', null, t.desc))));
    const sizeKey = `${c.w}x${c.h}`;
    const presets = G.CAM_SIZES.map(([w, h, n]) => [`${w}x${h}`, `${w} × ${h} — ${n}`]);
    if (!presets.some((p) => p[0] === sizeKey)) presets.push([sizeKey, `${c.w} × ${c.h} — Custom`]);
    const players = G.data.objects;
    box.append(sect('Camera', 'camera',
      help('The camera is what the player sees. Its size is your game’s screen size (it gets scaled up to fill the window).'),
      tpl,
      row('Size', sel(presets, sizeKey, (v) => { const [w, h] = v.split('x').map(Number); set((cc) => { cc.w = w; cc.h = h; }); })),
      row('Custom', num(c.w, (v) => set((cc) => { cc.w = Math.max(32, v); }), { min: 32, max: 3840 }), el('span', { class: 'small muted' }, '×'), num(c.h, (v) => set((cc) => { cc.h = Math.max(32, v); }), { min: 32, max: 2160 })),
      ['side', 'topdown', 'fighting'].includes(c.template) ? row('Follows', sel([['', 'Nothing'], ...players.map((o) => [o.id, o.name])], c.follow || '', (v) => set((cc) => { cc.follow = v || null; }))) : null,
      c.template === 'auto' ? row('Speed', num(c.speed || 40, (v) => set((cc) => { cc.speed = v; }), { min: 1, max: 1000 }), el('span', { class: 'small muted' }, 'px / second')) : null,
      ['fixed', 'screens', 'auto'].includes(c.template) ? help('Drag the orange frame in the room (camera tool, C) to set where it starts.') : null,
      row('', check(c.snap, (v) => set((cc) => { cc.snap = v; }), 'Snap the camera and zones to the grid'))));
    if (r.zones.length) box.append(sect('Zones in this room', 'zone', el('div', { class: 'choice-list' }, r.zones.map((z) => el('button', { class: 'choice', onclick: () => { V.select('zone', z.id); V.centerOn(z.x + z.w / 2, z.y + z.h / 2); } }, el('b', null, z.name || 'Zone'), el('small', null, (G.ZONES[z.mode] || G.ZONES.lock).name))))));
  }
  function zoneProps(box, r, z) {
    const set = (fn) => V.change(() => fn(z));
    const name = el('input', { class: 'field', value: z.name || '', maxlength: 30 });
    name.addEventListener('keydown', (e) => e.stopPropagation());
    name.onchange = () => set((zz) => { zz.name = name.value.trim() || zz.name; });
    box.append(sect('Camera zone', 'zone',
      row('Name', name),
      el('div', { class: 'choice-list' }, Object.entries(G.ZONES).map(([id, t]) => el('button', { class: 'choice' + (z.mode === id ? ' on' : ''), onclick: () => set((zz) => { zz.mode = id; }) }, el('b', null, t.name), el('small', null, t.desc)))),
      z.mode === 'zoom' ? row('Zoom', num(z.zoom || 1, (v) => set((zz) => { zz.zoom = v; }), { min: 0.25, max: 4, step: 0.25 }), el('span', { class: 'small muted' }, '2 = twice as close')) : null,
      row('X', num(z.x, (v) => set((zz) => { zz.x = v; }))), row('Y', num(z.y, (v) => set((zz) => { zz.y = v; }))),
      row('Width', num(z.w, (v) => set((zz) => { zz.w = Math.max(8, v); }), { min: 8 })), row('Height', num(z.h, (v) => set((zz) => { zz.h = Math.max(8, v); }), { min: 8 })),
      el('button', { class: 'btn', html: ico('trash') + '<span>Delete zone</span>', onclick: () => V.deleteSelection() })));
  }

  // ---------------- tile palette ----------------
  let palAsset = null;
  function tilePanel(box, r) {
    const tiles = (DB.index[G.pid] || []).filter((a) => a.kind === 'sprite' && a.cat === 'tiles');
    if (!palAsset || !tiles.some((t) => t.id === palAsset)) palAsset = (V.brush && tiles.some((t) => t.id === V.brush.asset)) ? V.brush.asset : (tiles[0] && tiles[0].id);
    const s = sect('Tiles', 'tiles');
    box.append(s);
    if (!tiles.length) {
      s.append(help('You don’t have any tiles yet. Tiles are the blocks you paint your floors and walls with.'),
        el('button', { class: 'btn primary', html: ico('brush') + '<span>Make tiles in Art</span>', onclick: () => PN.shell.openCategory('tiles') }));
      box.append(layersSect(r));
      return;
    }
    s.append(row('Tileset', sel(tiles.map((t) => [t.id, t.name]), palAsset, (v) => { palAsset = v; renderProps(); })));
    const meta = tiles.find((t) => t.id === palAsset);
    const wrap = el('div', { class: 'tile-pal checker' });
    const c = el('canvas', { class: 'tile-pal-cv' });
    wrap.append(c);
    s.append(wrap, help(`Click a tile to paint with it, or drag to pick a block of tiles. Tiles are ${r.grid}×${r.grid} (the room’s tile size).`));
    G.sprite(palAsset).then((sp) => {
      if (!sp || sp.missing || !sp.frames[0]) return;
      const g = r.grid, cols = Math.max(1, Math.floor(sp.w / g)), rows = Math.max(1, Math.floor(sp.h / g));
      const scale = Math.max(1, Math.min(4, Math.floor(232 / (cols * g)) || 1));
      c.width = cols * g * scale; c.height = rows * g * scale;
      const x = c.getContext('2d');
      const paint = () => {
        x.imageSmoothingEnabled = false;
        x.clearRect(0, 0, c.width, c.height);
        x.drawImage(sp.frames[0], 0, 0, cols * g, rows * g, 0, 0, c.width, c.height);
        x.strokeStyle = 'rgba(74,59,82,.25)';
        for (let i = 1; i < cols; i++) { x.beginPath(); x.moveTo(i * g * scale + 0.5, 0); x.lineTo(i * g * scale + 0.5, c.height); x.stroke(); }
        for (let i = 1; i < rows; i++) { x.beginPath(); x.moveTo(0, i * g * scale + 0.5); x.lineTo(c.width, i * g * scale + 0.5); x.stroke(); }
        if (V.showColl) for (let t = 0; t < cols * rows; t++) {
          const col = (G.COLL[G.tileColl(palAsset, t)] || {}).color;
          if (!col) continue;
          x.fillStyle = col; x.globalAlpha = 0.4; x.fillRect((t % cols) * g * scale, Math.floor(t / cols) * g * scale, g * scale, g * scale); x.globalAlpha = 1;
        }
        const b = V.brush;
        if (b && b.asset === palAsset) {
          const bx = (b.tile % cols) * g * scale, by = Math.floor(b.tile / cols) * g * scale;
          x.lineWidth = 3; x.strokeStyle = '#fff'; x.strokeRect(bx + 1.5, by + 1.5, b.cols * g * scale - 3, b.rows * g * scale - 3);
          x.lineWidth = 1.5; x.strokeStyle = '#ff5d73'; x.strokeRect(bx + 1.5, by + 1.5, b.cols * g * scale - 3, b.rows * g * scale - 3);
          x.lineWidth = 1;
        }
      };
      paint();
      let start = null;
      const cell = (e) => { const rc = c.getBoundingClientRect(); return [Math.max(0, Math.min(cols - 1, Math.floor((e.clientX - rc.left) / (g * scale)))), Math.max(0, Math.min(rows - 1, Math.floor((e.clientY - rc.top) / (g * scale))))]; };
      const setB = (a, b2) => { const x0 = Math.min(a[0], b2[0]), y0 = Math.min(a[1], b2[1]); V.brush = { asset: palAsset, tile: y0 * cols + x0, cols: Math.abs(a[0] - b2[0]) + 1, rows: Math.abs(a[1] - b2[1]) + 1 }; paint(); };
      c.onpointerdown = (e) => { try { c.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } start = cell(e); setB(start, start); if (V.tool === 'erase') V.setTool('brush'); };
      c.onpointermove = (e) => { if (start) setB(start, cell(e)); };
      c.onpointerup = () => { if (!start) return; start = null; renderProps(); V.request(); };
      // turning and mirroring the brush: one tile drawn once, placed facing any way
      if (V.brush && V.brush.asset === palAsset) {
        const br = V.brush, rot = br.rot || 0, flip = br.flip || 0;
        const tb = (icon, tip, how) => el('button', { class: 'btn tiny icon', html: ico(icon), 'data-tip': tip, onclick: () => { V.turnBrush(how); renderProps(); } });
        s.append(el('div', { class: 'row tile-turn', style: { gap: '4px', marginTop: '6px', alignItems: 'center' } },
          el('span', { class: 'small muted' }, 'Place it'),
          tb('rotateL', 'Turn left <kbd>Shift+Q</kbd>', -1), tb('rotate', 'Turn right <kbd>Q</kbd>', 1),
          tb('mirror', 'Mirror left ↔ right <kbd>X</kbd>', 'x'), tb('mirrorY', 'Mirror up ↕ down <kbd>Y</kbd>', 'y'),
          (rot || flip) ? el('button', { class: 'btn tiny', 'data-tip': 'Back to how it’s drawn', onclick: () => { V.turnBrush(0); renderProps(); } }, 'Reset') : null,
          el('span', { class: 'small muted' }, (rot ? ` ${rot * 90}°` : '') + (flip ? ' mirrored' : ''))));
      }
      // collision of the picked tile(s)
      const b = V.brush;
      if (b && b.asset === palAsset) {
        const picked = [];
        for (let dy = 0; dy < b.rows; dy++) for (let dx = 0; dx < b.cols; dx++) picked.push(b.tile + dy * cols + dx);
        const cur = new Set(picked.map((t) => G.tileColl(palAsset, t)));
        s.append(el('div', { class: 'psub' }, el('b', null, picked.length > 1 ? `Collision for these ${picked.length} tiles` : 'Collision for this tile'),
          el('div', { class: 'coll-grid' }, Object.entries(G.COLL).map(([id, t]) => el('button', { class: 'coll-btn' + (cur.size === 1 && cur.has(id) ? ' on' : ''), 'data-tip': t.desc, onclick: () => { picked.forEach((tt) => G.setTileColl(palAsset, tt, id)); V.collChanged(); renderProps(); } },
            el('i', { style: { background: t.color || 'transparent' } }), t.name))),
          el('label', { class: 'pcheck' }, (() => { const cb = el('input', { type: 'checkbox', checked: V.showColl }); cb.onchange = () => { V.showColl = cb.checked; V.request(); renderProps(); renderBar(); }; return cb; })(), 'Show collision in the room (L)'),
          help('Collision belongs to the tile, so every room that uses it agrees. Tiles are solid unless you change them.')));
      }
    });
    s.append(el('div', { class: 'row', style: { gap: '6px', marginTop: '6px' } },
      meta ? el('button', { class: 'btn tiny', html: ico('brush') + '<span>Edit tileset in Art</span>', onclick: () => PN.shell.openAsset(meta) }) : null,
      el('button', { class: 'btn tiny', html: ico('plus') + '<span>New tiles</span>', onclick: () => PN.shell.openCategory('tiles') })));
    box.append(layersSect(r));
  }

  // ---------------- Nest Library: choose a sprite for an object ----------------
  function pickSprite(o, picked) {
    const all = (DB.index[G.pid] || []).filter((a) => a.kind === 'sprite' && !a.puppet); // puppets show as their baked animations
    const cats = PN.CATS.filter((c) => c.kind === 'sprite');
    let cat = (all.find((a) => a.id === o.sprite) || {}).cat || o.cat || 'characters';
    const body = el('div', { class: 'lib' });
    let close;
    const draw = () => {
      body.innerHTML = '';
      body.append(el('div', { class: 'lib-cats' }, cats.map((c) => el('button', { class: 'lib-cat' + (cat === c.id ? ' on' : ''), onclick: () => { cat = c.id; draw(); } }, px(c.icon, 24), el('span', null, c.name), el('small', null, all.filter((a) => a.cat === c.id).length)))));
      const list = all.filter((a) => a.cat === cat);
      body.append(el('div', { class: 'lib-grid' },
        list.length ? list.map((a) => el('button', { class: 'lib-item' + (a.id === o.sprite ? ' on' : ''), onclick: () => { choose(a); close(); } }, el('div', { class: 'checker lib-thumb' }, a.thumb ? el('img', { src: a.thumb, alt: '' }) : null), el('b', null, a.name), el('small', null, a.info || ''))) :
          el('div', { class: 'muted small pad' }, 'Nothing here yet — draw something in the Art tab.')));
    };
    const choose = async (a) => {
      if (picked) return picked(a);
      o.sprite = a ? a.id : null;
      if (a && o.name.startsWith('Object')) { const nm = G.cleanName(a.name.replace(/-/g, '_')); if (nm && ![...G.data.objects, ...G.data.rooms].some((x) => x !== o && x.name.toLowerCase() === nm.toLowerCase())) o.name = nm.charAt(0).toUpperCase() + nm.slice(1); }
      G.touch();
      const sp = await G.sprite(o.sprite);
      if (sp && !sp.missing) {
        if (sp.slice && (o.kit || o.mode === 'nine')) { o.mode = 'nine'; o.slice = sp.slice.slice(); } // 9-slice edges set in Art come along
        if (o.kit === 'button' && sp.frames.length > 1) o.anim = 'states';
      }
      for (const r of Object.values(G.rooms)) for (const i of r.inst) if (i.obj === o.id && (!o.mode || o.mode === 'normal') && sp && !sp.missing) { i.w = sp.w; i.h = sp.h; G.touch(r.id); }
      renderAll();
      V.request();
    };
    draw();
    close = PN.ui.modal({ title: 'Nest Library — choose a sprite', wide: true, body, buttons: [{ label: 'No sprite', action: () => choose(null) }, { label: 'Open Art', action: () => PN.shell.go('art') }, { label: 'Cancel' }] });
  }

  // ---------------- script (bottom) ----------------
  // =====================================================================
  // script (bottom): the Pixel Nest language, with colours, live checking and helpers
  // =====================================================================
  const LG = PN.lang;
  let scriptH = 230;
  try { scriptH = +localStorage.getItem('pixelnest.scriptH') || 230; } catch (e) { /* ignore */ }
  const escH = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  /** Colour a script: keywords, numbers, text, comments, commands, object names. */
  function highlight(src, cx) {
    const toks = LG.tokens(src);
    let out = '', at = 0;
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t.t === 'eof') break;
      out += escH(src.slice(at, t.s));
      const text = escH(src.slice(t.s, t.e));
      let cls = '';
      if (t.t === 'kw') cls = 'kw';
      else if (t.t === 'num') cls = 'num';
      else if (t.t === 'str') cls = 'str';
      else if (t.t === 'com') cls = 'com';
      else if (t.t === 'id') {
        const nx = toks[i + 1];
        if (nx && nx.t === 'op' && nx.v === '(') cls = 'fn';
        else if (cx.objects[t.v] || cx.rooms[t.v] || (cx.groups && cx.groups[t.v])) cls = 'obj';
        else if (LG.PROPS[t.v] || LG.ENV[t.v] || t.v === 'other') cls = 'prop';
        else if (['created', 'destroyed', 'clicked', 'touching', 'key', 'pressed', 'released', 'held', 'frame', 'seconds', 'second'].includes(t.v) && i > 0 && (toks[i - 1].v === 'when' || toks[i - 1].v === 'every' || toks[i - 1].v === 'key' || toks[i - 1].t === 'num' || (toks[i - 1].t === 'op' && toks[i - 1].v === ')'))) cls = 'kw';
      }
      out += cls ? `<span class="hl-${cls}">${text}</span>` : text;
      at = t.e;
    }
    return out + escH(src.slice(at)) + '\n';
  }
  /** When a name changes, every script that used the old name follows along. */
  function renameEverywhere(from, to) {
    if (!from || !to || from === to) return;
    for (const o of G.data.objects) if (o.script) { const s = LG.rename(o.script, from, to); if (s !== o.script) { o.script = s; } }
    G.touch();
  }
  E.renameEverywhere = renameEverywhere;
  let caretWanted = null;
  /** Open an object's script at a line (used by errors from play mode). */
  E.reveal = function (objId, line) {
    const o = G.object(objId);
    if (!o) return;
    E.pick = { kind: 'object', id: o.id };
    V.select(null);
    if (!scriptOpen) { scriptOpen = true; $('engScript').classList.remove('closed'); }
    caretWanted = line || 1;
    renderAll();
  };
  let beatWarned = false; // told once that Hackatime refused the key
  let acNow = null; // the completion popup of the script box that's showing
  function renderScript() {
    if (acNow) { acNow.close(); acNow = null; }
    const box = $('engScript');
    if (!box) return;
    box.innerHTML = '';
    box.style.height = scriptOpen && !(scriptBig && E.pick && E.pick.kind === 'object') ? scriptH + 'px' : '';
    const o = E.pick && E.pick.kind === 'object' ? G.object(E.pick.id) : null;
    const status = el('button', { class: 'es-status' });
    const toggle = () => { scriptOpen = !scriptOpen; try { localStorage.setItem('pixelnest.scriptOpen', scriptOpen ? '1' : '0'); } catch (e) { /* ignore */ } box.classList.toggle('closed', !scriptOpen); renderScript(); requestAnimationFrame(V.resize); };
    const grip = el('div', { class: 'es-grip', 'data-tip': 'Drag to resize' });
    grip.addEventListener('pointerdown', (e) => {
      if (!scriptOpen) return;
      e.preventDefault();
      const y0 = e.clientY, h0 = box.offsetHeight;
      const mv = (ev) => { scriptH = Math.max(120, Math.min(innerHeight - 260, h0 - (ev.clientY - y0))); box.style.height = scriptH + 'px'; V.resize(); };
      const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); try { localStorage.setItem('pixelnest.scriptH', scriptH); } catch (er) { /* ignore */ } };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    });
    const head = el('div', { class: 'es-head' },
      el('button', { class: 'btn icon tiny ghost', html: ico(scriptOpen ? 'down' : 'up'), 'data-tip': scriptOpen ? 'Hide the script' : 'Show the script', onclick: toggle }),
      px('pen', 12), el('b', null, o ? `Script — ${o.name}` : 'Script'),
      o ? status : el('span', { class: 'small muted' }, 'Pick an object to see its script.'),
      el('div', { class: 'spacer' }),
      o && scriptOpen ? el('button', { class: 'btn tiny', html: ico('plus') + '<span>Event</span>', 'data-tip': 'Add an event: when created, every frame, when touching…', onclick: (e) => popMenu(e.currentTarget, LG.EVENTS.map(([label, code]) => [label, () => insertEvent(code), null])) }) : null,
      o && scriptOpen ? el('button', { class: 'btn tiny', html: ico('magic') + '<span>Templates</span>', 'data-tip': 'Ready-made code to start from: it goes into the script, yours to change', onclick: (e) => popMenu(e.currentTarget, Object.entries(LG.TEMPLATES).map(([k, t]) => [t.name, () => addTemplate(o, k), t.icon])) }) : null,
      el('button', { class: 'btn tiny', html: ico('help') + '<span>Guide</span>', 'data-tip': 'Everything the Pixel Nest language can do', onclick: guide }),
      o && scriptOpen ? el('button', { class: 'btn icon tiny' + (scriptBig ? ' on' : ''), html: ico('fit'), 'data-tip': scriptBig ? 'Back to the room view' : 'Make the script fill the editor', onclick: () => { scriptBig = !scriptBig; renderScript(); requestAnimationFrame(V.resize); } }) : null);
    $('engineView').classList.toggle('script-big', scriptOpen && scriptBig && !!o);
    box.append(grip, head);
    if (!scriptOpen) return;
    if (!o) { box.append(el('div', { class: 'es-empty muted small' }, 'Every object has one script with all its events in it, like:  when touching Enemy { hp -= 20 }')); return; }
    if (o.role === 'player' && !/move_and_collide/.test(o.script || '')) {
      box.append(el('div', { class: 'es-quick' }, el('span', { class: 'small' }, `${o.name} can’t move yet. Start from a template (it’s just code you can change):`),
        el('button', { class: 'btn tiny primary', html: ico('jump') + '<span>Platformer movement</span>', onclick: () => addTemplate(o, 'platformer') }),
        el('button', { class: 'btn tiny primary', html: ico('controller') + '<span>Top-down movement</span>', onclick: () => addTemplate(o, 'topdown') })));
    }
    const gutter = el('div', { class: 'es-gutter' });
    const hl = el('pre', { class: 'es-hl', 'aria-hidden': 'true' });
    const errLine = el('div', { class: 'es-errline' });
    const ta = el('textarea', { class: 'es-code', spellcheck: 'false', wrap: 'off', autocapitalize: 'off', placeholder: `// ${o.name}'s script — click “+ Event” to add one, or type:\nwhen created {\n  \n}` });
    ta.value = o.script || '';
    box.append(el('div', { class: 'es-body' }, gutter, el('div', { class: 'es-wrap' }, errLine, hl, ta)));
    let lastErr = null, cx = LG.context(G.data, DB.index[G.pid] || []);
    const paint = () => {
      cx = LG.context(G.data, DB.index[G.pid] || []);
      hl.innerHTML = highlight(ta.value, cx);
      const n = ta.value.split('\n').length;
      const r = LG.compile(ta.value, cx, o.id);
      lastErr = r.ok ? null : r.errors[0];
      gutter.innerHTML = '';
      for (let i = 1; i <= n; i++) gutter.append(el('div', { class: lastErr && lastErr.line === i ? 'bad' : '' }, String(i)));
      status.className = 'es-status ' + (lastErr ? 'bad' : 'good');
      status.innerHTML = lastErr ? ico('hurt') + `<span>Line ${lastErr.line}: ${escH(lastErr.msg)}</span>` : ico('check') + '<span>No problems</span>';
      status.dataset.tip = lastErr ? 'Click to go there' : 'This script is ready to play';
      errLine.style.display = lastErr ? '' : 'none';
      sync();
    };
    const sync = () => {
      hl.scrollTop = ta.scrollTop; hl.scrollLeft = ta.scrollLeft; gutter.scrollTop = ta.scrollTop;
      if (lastErr) errLine.style.top = (8 + (lastErr.line - 1) * 19.5 - ta.scrollTop) + 'px';
    };
    status.onclick = () => { if (lastErr) goLine(lastErr.line); };
    function goLine(line) {
      const lines = ta.value.split('\n');
      let pos = 0;
      for (let i = 0; i < Math.min(line - 1, lines.length); i++) pos += lines[i].length + 1;
      ta.focus();
      ta.setSelectionRange(pos, pos + (lines[line - 1] || '').length);
      ta.scrollTop = Math.max(0, (line - 3) * 19.5);
      sync();
    }
    const save = U.debounce(() => { if (o.script !== ta.value) { o.script = ta.value; G.touch(); } }, 300);
    const paintSoon = U.debounce(paint, 120);
    const changed = () => { save(); hl.innerHTML = highlight(ta.value, cx); sync(); paintSoon(); }; // colours now, checking a moment later
    // code completion: Player. lists Player's things, set_sprite(" lists your sprites, 2 letters list matching names
    const ac = (acNow = PN.complete.attach(ta, () => {
      const lib = DB.index[G.pid] || [], names = (k) => lib.filter((a) => a.kind === k).map((a) => a.name);
      return {
        objects: G.data.objects.map((x) => ({ name: x.name, script: x === o ? ta.value : x.script || '' })),
        rooms: G.data.rooms.map((r) => r.name), folders: (G.data.folders || []).map((f) => f.name), self: o.name,
        effects: (G.data.effects || []).map((x) => x.name), actions: (G.data.inputs || []).map((a) => a.name),
        tables: (G.data.tables || []).map((t) => ({ name: t.name, rows: t.rows.map((r) => String(r.name)) })),
        assets: { sprite: names('sprite'), sfx: names('sfx'), music: names('music') },
      };
    }));
    ta.addEventListener('input', changed);
    // coding time for Hackatime / WakaTime (only if set up on this computer): typing, clicking, scrolling or
    // moving around in the script all count, like an editor plugin. The app sends at most one every 30 seconds.
    let beatAt = 0, beatText = ta.value;
    const beat = (ev, savedNow) => {
      const now = Date.now();
      if (!savedNow && (now - beatAt < 5000 || ((ev.ctrlKey || ev.metaKey) && ev.key && ev.key.toLowerCase() === 's'))) return; // Ctrl+S reports itself
      beatAt = now;
      const p = PN.db.project(G.pid);
      if (!p || !p.folder || !window.nest || !window.nest.heartbeat) return;
      // a moment later, when the cursor has moved to where this click or key put it
      setTimeout(() => {
        const v = ta.value, pos = ta.selectionDirection === 'backward' ? ta.selectionStart : ta.selectionEnd, before = v.slice(0, pos);
        const script = o.script || '', saved = script !== beatText; // it saves by itself while you type
        beatText = script;
        window.nest.heartbeat({ project: p.name, folder: p.folder, file: o.name, branch: p.github && p.github.branch, line: before.split('\n').length, col: pos - before.lastIndexOf('\n'), lines: v.split('\n').length, saved, savedNow: !!savedNow })
          .then((r) => { if (r === 'key' && !beatWarned) { beatWarned = true; toast('Hackatime didn’t accept your key, so coding time is waiting. Check the key.'); } }).catch(() => {});
      }, 30);
    };
    for (const ev of ['input', 'keydown', 'pointerdown', 'wheel', 'focus', 'select']) ta.addEventListener(ev, beat, { passive: true });
    ta.addEventListener('input', (e) => ac.input(e));
    ta.addEventListener('scroll', () => { sync(); ac.close(); });
    ta.addEventListener('blur', () => ac.close());
    ta.addEventListener('mousedown', () => ac.close());
    // right-click: Cut / Copy / Paste and "What is …?" for the word under the mouse (or the selected word)
    const infoInfo = () => ({ objects: G.data.objects.filter((x) => x !== o).map((x) => ({ name: x.name, script: x.script || '' })), rooms: G.data.rooms.map((r) => r.name), folders: (G.data.folders || []).map((f) => f.name), self: o.name });
    const lineOf = (pos) => { const v = ta.value, a = v.lastIndexOf('\n', pos - 1) + 1, b = v.indexOf('\n', pos); return v.slice(a, b < 0 ? v.length : b); };
    const offsetAt = (cx, cy) => {
      const r = ta.getBoundingClientRect(), cs = getComputedStyle(ta);
      const lh = parseFloat(cs.lineHeight) || 19.5, padT = parseFloat(cs.paddingTop) || 8, padL = parseFloat(cs.paddingLeft) || 12;
      const probe = el('span', { style: { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre', font: cs.font } }, 'M'.repeat(40));
      document.body.append(probe); const cw = probe.getBoundingClientRect().width / 40 || 7.8; probe.remove();
      const lines = ta.value.split('\n');
      const li = Math.max(0, Math.min(lines.length - 1, Math.floor((cy - r.top - padT + ta.scrollTop) / lh)));
      const col = Math.max(0, Math.min(lines[li].length, Math.floor((cx - r.left - padL + ta.scrollLeft) / cw)));
      let pos = 0; for (let i = 0; i < li; i++) pos += lines[i].length + 1;
      return pos + col;
    };
    const explainAt = (pos, selEnd, x, y) => {
      const w = PN.complete.wordAt(ta.value, pos, selEnd);
      if (!w) return false;
      const start = pos;
      showInfo(PN.complete.explain(w, ta.value, infoInfo(), lineOf(pos)), x, y, (fix) => {
        // swap the unknown word for the suggestion
        let a = start; while (a > 0 && /\w/.test(ta.value[a - 1])) a--;
        if (ta.value.slice(a, a + w.length) !== w) a = ta.value.indexOf(w);
        if (a < 0) return;
        ta.focus(); ta.setSelectionRange(a, a + w.length);
        if (!document.execCommand('insertText', false, fix)) { ta.setRangeText(fix, a, a + w.length, 'end'); ta.dispatchEvent(new Event('input')); }
      });
      return true;
    };
    ta.addEventListener('contextmenu', (e) => {
      e.preventDefault(); ac.close();
      const s = ta.selectionStart, en = ta.selectionEnd;
      const hasSel = en > s;
      const pos = hasSel ? s : offsetAt(e.clientX, e.clientY);
      const w = PN.complete.wordAt(ta.value, pos, hasSel ? en : null);
      const items = [];
      if (w) items.push([`What is “${w}”?`, () => explainAt(pos, hasSel ? en : null, e.clientX, e.clientY), 'help']);
      if (hasSel) items.push(['Cut', () => { ta.focus(); document.execCommand('cut'); }, null], ['Copy', () => { ta.focus(); document.execCommand('copy'); }, 'copy']);
      items.push(['Paste', async () => {
        ta.focus();
        if (!document.execCommand('paste')) { try { const t = await navigator.clipboard.readText(); document.execCommand('insertText', false, t); } catch (_) { /* no clipboard access */ } }
      }, null], ['Select all', () => { ta.focus(); ta.select(); }, null]);
      popMenu({ getBoundingClientRect: () => ({ left: e.clientX, bottom: e.clientY, top: e.clientY }) }, items);
    });
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'F1') {
        e.preventDefault(); ac.close();
        const pos = ta.selectionStart, v = ta.value, ls = v.lastIndexOf('\n', pos - 1) + 1;
        const r = ta.getBoundingClientRect(), line = v.slice(0, pos).split('\n').length - 1;
        const y = r.top + 8 + (line + 1) * 19.5 - ta.scrollTop, x = r.left + 12 + (pos - ls) * 7.8 - ta.scrollLeft;
        if (!explainAt(pos, ta.selectionEnd > pos ? ta.selectionEnd : null, x, y)) toast('Put the cursor on a word first, then press F1');
        return;
      }
      if (ac.key(e)) { e.preventDefault(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); o.script = ta.value; G.flush().then(() => toast('Saved')); beat(e, true); return; }
      if (e.key === 'F5') { e.preventDefault(); o.script = ta.value; G.touch(); E.play(); return; }
      const s = ta.selectionStart, v = ta.value;
      const lineStart = v.lastIndexOf('\n', s - 1) + 1, indent = /^[ \t]*/.exec(v.slice(lineStart))[0];
      // typing helpers go through the browser's own editing, so Ctrl+Z undoes them like normal typing
      const put = (text, from, to, caret) => {
        ta.setSelectionRange(from, to);
        if (!document.execCommand('insertText', false, text)) ta.setRangeText(text, from, to, 'end');
        if (caret != null) ta.setSelectionRange(caret, caret);
      };
      if (e.key === 'Tab') {
        e.preventDefault();
        if (e.shiftKey) { if (v.slice(lineStart, lineStart + 2) === '  ') put('', lineStart, lineStart + 2, Math.max(lineStart, s - 2)); }
        else put('  ', s, ta.selectionEnd);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const before = v.slice(lineStart, s);
        const opens = /\{\s*$/.test(before), closesNext = v[s] === '}';
        const ins = '\n' + indent + (opens ? '  ' : '');
        if (opens && closesNext) put(ins + '\n' + indent, s, ta.selectionEnd, s + ins.length);
        else put(ins, s, ta.selectionEnd);
      } else if (e.key === '}' && /^[ \t]+$/.test(v.slice(lineStart, s)) && indent.length >= 2) {
        e.preventDefault();
        put(indent.slice(2) + '}', lineStart, s);
      } else if (e.key === '{' && ta.selectionStart === ta.selectionEnd && (v[s] === undefined || v[s] === '\n')) {
        e.preventDefault();
        put('{}', s, s, s + 1);
      }
    });
    function insertEvent(code) {
      const v = ta.value, trimmed = v.replace(/\s+$/, '');
      const pre = trimmed ? '\n\n' : '';
      ta.focus();
      ta.setSelectionRange(trimmed.length, v.length);
      const text = pre + code + '\n';
      if (!document.execCommand('insertText', false, text)) ta.setRangeText(text, trimmed.length, v.length, 'end');
      const caret = trimmed.length + pre.length + code.indexOf('\n  ') + 3;
      o.script = ta.value; G.touch();
      paint();
      ta.setSelectionRange(caret, caret);
      ta.scrollTop = ta.scrollHeight;
      sync();
    }
    paint();
    if (caretWanted) { const l = caretWanted; caretWanted = null; requestAnimationFrame(() => goLine(l)); }
  }
  function addTemplate(o, type) {
    G.addTemplate(o, type);
    renderScript();
    toast(`Added ${LG.TEMPLATES[type].name} to ${o.name}’s script — change anything you like`);
  }
  /** The language guide: everything you can write, with small examples. */
  function guide() {
    const code = (s) => el('code', null, s);
    const item = (a, b) => el('div', { class: 'g-item' }, code(a), el('span', null, b));
    const sec = (title, ...kids) => el('section', { class: 'g-sec' }, el('h3', null, title), ...kids);
    const groups = [
      ['Moving and touching', ['key', 'key_pressed', 'key_released', 'move_and_collide', 'jump_speed', 'ledge_ahead', 'touching', 'touching_tile']],
      ['Objects', ['spawn', 'destroy', 'count', 'all', 'nearest', 'distance_to', 'angle_to', 'show', 'hide']],
      ['Sprites and animation', ['set_sprite', 'play_animation']],
      ['The camera', ['camera_shake', 'camera_look_at', 'camera_zoom', 'camera_reset']],
      ['Particles', ['burst', 'start_particles', 'stop_particles']],
      ['Drawing on the screen', ['text', 'text_width', 'draw_rect', 'draw_border', 'draw_line', 'draw_circle', 'draw_bar', 'draw_sprite']],
      ['Rooms, screens and sound', ['go_to', 'restart_room', 'open_screen', 'close_screen', 'screen_open', 'print', 'play_sound', 'play_music', 'stop_music']],
      ['Numbers', ['random', 'random_int', 'choose', 'abs', 'sign', 'min', 'max', 'round', 'floor', 'ceil', 'sqrt', 'clamp', 'lerp', 'sin', 'cos', 'str', 'num']],
      ['Lists and maps', ['len', 'add', 'remove', 'remove_at', 'contains', 'keys']],
      ['Saving and data tables', ['save_data', 'load_data', 'delete_data', 'read_data', 'data_row']],
    ];
    const body = el('div', { class: 'guide' },
      el('p', { class: 'muted' }, 'Each object has one script. It holds its values (var), its own commands (fn) and its events. Everything that makes your game yours — health, scores, shops, skill trees — you build from these pieces.'),
      sec('Events', ...LG.EVENTS.map(([label, c, d]) => item(c.split('\n')[0].replace(' {', ' { … }'), d))),
      sec('Values',
        item('var hp = 100', 'At the top: each copy of the object has its own. Inside an event: only for that moment'),
        item('global score = 0', 'At the top of any script: one value shared by the whole game, kept between rooms'),
        item('hp -= 20   score += 1', 'Change values with = += -= *= /='),
        item('var bag = ["sword", "map"]', 'A list. bag[0] is the first item'),
        item('var stats = {power: 3, speed: 2}', 'A map of named values. stats.power or stats["power"]'),
        item('other.hp   Player.x   me', 'Values of other objects: other (in when touching), an object’s name (the first one in the room), me')),
      sec('Doing things',
        item('if hp <= 0 { … } else if … { … } else { … }', 'Choices. Compare with == != < > <= >=, combine with and, or, not'),
        item('repeat 3 { … }', 'Do something a number of times'),
        item('for i in 1 to 10 { … }', 'Count (both ends included). for item in bag { … } goes through a list'),
        item('while hp < 100 { … }', 'Keep going while something is true (break stops, continue skips ahead)'),
        item('after 2 seconds { … }', 'Do something later'),
        item('fn heal(amount) { hp += amount }', 'Your own command: heal(5), or other.heal(5) on another object. return gives a value back'),
        item('global fn make_creature(kind) { … }', 'A shared command: every object can use make_creature("Wyvern") with no copies. Inside it, x, y and set_sprite act on whichever object used it')),
      sec('This object', ...Object.entries(LG.PROPS).map(([k, v]) => item(k, v[2] + (v[1] ? '' : ' (read only)')))),
      sec('The game', ...Object.entries(LG.ENV).map(([k, v]) => item(k, v[1]))),
      ...groups.map(([title, list]) => sec(title, ...list.map((n) => item(LG.FNS[n][3].split(' — ')[0], LG.FNS[n][3].split(' — ')[1] || '')))),
      sec('Keys', el('p', { class: 'small' }, 'left, right, up, down (arrows, A D W S, or a controller’s d-pad and stick), space, enter, shift, tab, backspace, a to z, 0 to 9. Controller buttons: pad_a, pad_b, pad_x, pad_y, pad_lb, pad_rb, pad_lt, pad_rt, pad_start, pad_select. And your own Controls (the Controls button above the room): key("jump"), when key pressed "jump"')),
      sec('Comments', item('// like this', 'Notes for yourself: the game ignores them')));
    PN.ui.modal({ title: 'The Pixel Nest language', wide: true, body, buttons: [{ label: 'Close', primary: true }] });
  }

  /** The "What is …?" card for one word of a script. */
  function showInfo(res, x, y, onFix) {
    document.querySelectorAll('.info-pop').forEach((m) => m.remove());
    const box = el('div', { class: 'info-pop' + (res.known ? '' : ' unknown') },
      el('div', { class: 'ip-head' }, el('code', null, res.word), el('span', { class: 'ip-kind' }, res.kind)),
      el('p', { class: 'ip-what' }, res.what),
      res.example ? el('div', null, el('div', { class: 'ip-label' }, 'Example'), el('pre', { class: 'ip-ex' }, res.example)) : null,
      res.tip ? el('p', { class: 'ip-tip' }, px('star', 12), el('span', null, res.tip)) : null,
      el('div', { class: 'ip-foot' },
        res.suggest && onFix ? el('button', { class: 'btn tiny primary', onclick: () => { box.remove(); onFix(res.suggest); } }, `Change it to ${res.suggest}`) : null,
        el('button', { class: 'btn tiny', html: ico('help') + '<span>Full guide</span>', onclick: () => { box.remove(); guide(); } }),
        el('span', { class: 'muted small' }, 'Esc to close')));
    document.body.append(box);
    box.style.left = Math.max(6, Math.min(x, innerWidth - box.offsetWidth - 6)) + 'px';
    box.style.top = (y + 8 + box.offsetHeight > innerHeight - 6 ? Math.max(6, y - box.offsetHeight - 8) : y + 8) + 'px';
    const off = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !box.contains(e.target)) { if (e.type === 'keydown') { e.preventDefault(); e.stopPropagation(); } box.remove(); document.removeEventListener('mousedown', off, true); document.removeEventListener('keydown', off, true); } };
    setTimeout(() => { document.addEventListener('mousedown', off, true); document.addEventListener('keydown', off, true); }, 0);
  }
  E.showInfo = showInfo;

  const popMenu = (btn, items) => PN.ui.popMenu(btn, items, true);


  // ---------------- keyboard ----------------
  E.keydown = function (e) {
    if (PN.play && PN.play.active) return; // the game has the keyboard
    if (e.key === 'F5') { e.preventDefault(); E.play(); return; }
    if (PN.tables.active && PN.tables.keydown(e)) return;
    if (PN.ui.isModalOpen() || PN.ui.isTyping()) return;
    if (PN.tables.active) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); G.flush().then(() => toast('Saved')); } return; } // the room isn't showing: its keys wait
    const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (ctrl && k === 'z') { e.preventDefault(); if (e.shiftKey ? !V.redo() : !V.undo()) toast(e.shiftKey ? 'Nothing to redo' : 'Nothing to undo'); return; }
    if (ctrl && k === 'y') { e.preventDefault(); if (!V.redo()) toast('Nothing to redo'); return; }
    if (ctrl && k === 'd') { e.preventDefault(); V.duplicate(); return; }
    if (ctrl && k === 's') { e.preventDefault(); G.flush().then(() => toast('Saved')); return; }
    if (ctrl) return;
    if (!V.room) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { if (V.deleteSelection()) e.preventDefault(); return; }
    if (e.key === 'Escape') { V.select(null); E.pick = null; renderAll(); return; }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[e.key]) { if (V.nudge(...arrows[e.key], e.shiftKey)) e.preventDefault(); return; }
    const t = TOOLS.find((x) => x[3] === k);
    if (t) { if (t[0] === 'place' && !V.placeObj) return toast('Pick an object in the explorer first'); V.setTool(t[0]); return; }
    if (k === 'g') { V.showGrid = !V.showGrid; V.request(); renderBar(); }
    else if (k === 'l') { V.showColl = !V.showColl; V.request(); renderBar(); renderProps(); }
    else if ((k === 'q' || k === 'x' || k === 'y') && ['brush', 'rect'].includes(V.tool)) { if (V.turnBrush(k === 'q' ? (e.shiftKey ? -1 : 1) : k)) renderProps(); else toast('Pick a tile on the right first'); }
    else if (k === 'f') V.fit();
    else if (k === '+' || k === '=') V.zoomBy(1);
    else if (k === '-') V.zoomBy(-1);
  };
})();

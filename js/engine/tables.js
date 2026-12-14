'use strict';
/* Pixel Nest — data tables: a small spreadsheet for a game's numbers (weapons, enemies, prices…).
   It opens in the middle of the Editor tab. Scripts read it with read_data("Name") and data_row("Name", "Row").
   The table itself lives in game.json (see model.js: G.createTable, G.tableRows). */
(function () {
  const U = PN.util, el = U.el, G = PN.game, DB = PN.db;
  const ico = (n, s = 12) => PN.icon(n, s);
  const px = (n, s = 12) => PN.iconEl(n, s);
  const toast = (m) => PN.ui.toast(m);
  const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

  PN.pixelIcons.table = ['............', 'kkkkkkkkkkkk', 'kccckcccckck', 'kccckcccckck', 'kkkkkkkkkkkk', 'kwwwkwwwwkwk', 'kkkkkkkkkkkk', 'kwwwkwwwwkwk', 'kkkkkkkkkkkk', 'kwwwkwwwwkwk', 'kkkkkkkkkkkk', '............'];

  const TB = (PN.tables = { active: false });
  let T = null, host = null, hooks = {}, filter = '';
  let sel = { r: 0, c: 0, ar: 0, ac: 0 }; // the cell you're on (r = row on screen, c = 0 for name, 1… for columns) and where a shift-selection started
  let editing = null; // { r, c, input, commit(), cancel() }
  const undo = new Map(); // table id -> { back: [], fwd: [] }

  // ---------------- what is on screen ----------------
  const shownRows = () => (filter ? T.rows.filter((r) => [r.name, ...T.cols.map((c) => show(c, r.cells[c.id]))].some((v) => String(v).toLowerCase().includes(filter))) : T.rows);
  const nCols = () => T.cols.length + 1;
  const colAt = (c) => (c === 0 ? null : T.cols[c - 1]);
  const libOf = (type) => (DB.index[G.pid] || []).filter((a) => (type === 'sound' ? a.kind === 'sfx' : a.kind === 'sprite' && !a.puppet));
  const asset = (id) => id && (DB.index[G.pid] || []).find((a) => a.id === id);
  /** A cell as words (what you see, what gets copied). */
  function show(col, v) {
    if (!col) return v;
    if (v === undefined || v === null) v = G.blankCell(col);
    if (col.type === 'sprite' || col.type === 'sound') { const a = asset(v); return a ? a.name : ''; }
    if (col.type === 'bool') return v ? 'yes' : 'no';
    return String(v);
  }

  // ---------------- undo ----------------
  const stack = () => { if (!undo.has(T.id)) undo.set(T.id, { back: [], fwd: [] }); return undo.get(T.id); };
  const snap = () => JSON.stringify({ cols: T.cols, rows: T.rows });
  /** Every change goes through here: one undo step, then save and redraw. */
  function change(fn, keepSel) {
    const before = snap();
    const ok = fn();
    if (ok === false || snap() === before) { render(); return; }
    const s = stack();
    s.back.push(before);
    if (s.back.length > 200) s.back.shift();
    s.fwd = [];
    saved(keepSel);
  }
  function saved(keepSel) {
    G.touch();
    if (!keepSel) clampSel();
    render();
    if (hooks.changed) hooks.changed();
  }
  function restore(from, to) {
    const s = stack();
    if (!s[from].length) { toast(from === 'back' ? 'Nothing to undo' : 'Nothing to redo'); return; }
    s[to].push(snap());
    const d = JSON.parse(s[from].pop());
    T.cols = d.cols; T.rows = d.rows;
    saved();
  }
  TB.undo = () => T && restore('back', 'fwd');
  TB.redo = () => T && restore('fwd', 'back');
  TB.canUndo = () => !!T && stack().back.length > 0;
  TB.canRedo = () => !!T && stack().fwd.length > 0;

  // ---------------- open / close ----------------
  TB.open = function (box, table, h) {
    const same = T && T.id === table.id && host === box;
    if (same && editing) { hooks = h || hooks; return; } // a refresh while you type: don't cut your typing off
    if (editing) editing.commit();
    host = box; T = table; hooks = h || {}; TB.active = true;
    if (!same) { sel = { r: 0, c: 0, ar: 0, ac: 0 }; filter = ''; }
    render();
  };
  TB.close = function () { if (editing) editing.commit(); TB.active = false; T = null; if (host) host.innerHTML = ''; };
  TB.table = () => T;

  function clampSel() {
    const n = shownRows().length;
    sel.r = U.clamp(sel.r, 0, Math.max(0, n - 1)); sel.ar = U.clamp(sel.ar, 0, Math.max(0, n - 1));
    sel.c = U.clamp(sel.c, 0, nCols() - 1); sel.ac = U.clamp(sel.ac, 0, nCols() - 1);
  }
  const range = () => ({ r0: Math.min(sel.r, sel.ar), r1: Math.max(sel.r, sel.ar), c0: Math.min(sel.c, sel.ac), c1: Math.max(sel.c, sel.ac) });

  // ---------------- drawing ----------------
  function render() {
    if (!host || !T) return;
    const scroll = host.querySelector('.dt-scroll'), sx = scroll ? scroll.scrollLeft : 0, sy = scroll ? scroll.scrollTop : 0;
    const hadFilterFocus = document.activeElement && document.activeElement.classList.contains('dt-filter');
    host.innerHTML = '';
    const rows = shownRows(), rg = range();
    const find = el('input', { class: 'field dt-filter', placeholder: 'Find rows…', value: filter, spellcheck: 'false' });
    find.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape' || e.key === 'Enter') { find.blur(); host.querySelector('.dt-scroll').focus(); } });
    find.oninput = () => { filter = find.value.trim().toLowerCase(); clampSel(); render(); };
    host.append(el('div', { class: 'dt-bar' },
      px('table', 20), el('b', { class: 'dt-title' }, T.name),
      el('span', { class: 'small muted' }, `${T.rows.length} row${T.rows.length === 1 ? '' : 's'} · ${T.cols.length + 1} column${T.cols.length ? 's' : ''}`),
      el('span', { class: 'vsep' }),
      el('button', { class: 'btn tiny', html: ico('plus') + '<span>Row</span>', 'data-tip': 'Add a row at the end <kbd>Ctrl+Enter</kbd>', onclick: () => addRow(T.rows.length) }),
      el('button', { class: 'btn tiny', html: ico('plus') + '<span>Column</span>', 'data-tip': 'Add a column', onclick: () => columnDialog(null) }),
      el('span', { class: 'vsep' }),
      el('button', { class: 'btn icon tiny', html: ico('undo'), 'data-tip': 'Undo <kbd>Ctrl+Z</kbd>', disabled: !TB.canUndo(), onclick: TB.undo }),
      el('button', { class: 'btn icon tiny', html: ico('redo'), 'data-tip': 'Redo <kbd>Ctrl+Y</kbd>', disabled: !TB.canRedo(), onclick: TB.redo }),
      el('div', { class: 'spacer' }), find,
      hooks.back ? el('button', { class: 'btn tiny', html: ico('room') + '<span>Room</span>', 'data-tip': 'Back to the room', onclick: hooks.back }) : null,
      hooks.play ? el('button', { class: 'btn primary', html: ico('play') + '<span>Play</span>', 'data-tip': 'Play the game <kbd>F5</kbd>', onclick: hooks.play }) : null));

    const head = el('tr', null, el('th', { class: 'dt-num' }, '#'),
      el('th', { class: 'dt-h dt-namecol' + (rg.c0 === 0 ? ' hl' : ''), 'data-tip': 'Each row’s name. Scripts find a row by it: ' + esc(`data_row("${T.name}", "${T.rows[0] ? T.rows[0].name : 'Pistol'}")`) },
        el('div', { class: 'dt-hname' }, 'name'), el('div', { class: 'dt-hkey' }, 'Text · always first')));
    T.cols.forEach((c, i) => {
      const th = el('th', { class: 'dt-h' + (i + 1 >= rg.c0 && i + 1 <= rg.c1 ? ' hl' : ''), 'data-tip': (c.note ? esc(c.note) + '<br>' : '') + `In code: <b>row.${G.colKey(c.name)}</b>. Click for options.` },
        el('div', { class: 'dt-hname' }, c.name), el('div', { class: 'dt-hkey' }, `${(G.TABLE_TYPES[c.type] || {}).name || c.type} · ${G.colKey(c.name)}`));
      th.onclick = (e) => colMenu(e.currentTarget, i);
      head.append(th);
    });
    head.append(el('th', { class: 'dt-addcol' }, el('button', { class: 'btn icon tiny ghost', html: ico('plus'), 'data-tip': 'Add a column', onclick: () => columnDialog(null) })));
    const body = el('tbody');
    rows.forEach((row, r) => {
      const tr = el('tr', { class: r >= rg.r0 && r <= rg.r1 ? 'hlrow' : '' });
      const num = el('td', { class: 'dt-num', draggable: 'true', 'data-tip': 'Drag to move · right-click for more' }, String(T.rows.indexOf(row) + 1));
      num.oncontextmenu = (e) => { e.preventDefault(); rowMenu(e, row); };
      num.onclick = (e) => { sel = { r, c: nCols() - 1, ar: r, ac: 0 }; if (e.shiftKey) sel.ar = range().r0; render(); };
      num.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/pn-row', row.id); e.dataTransfer.effectAllowed = 'move'; });
      tr.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/pn-row')) { e.preventDefault(); tr.classList.add('drop'); } });
      tr.addEventListener('dragleave', () => tr.classList.remove('drop'));
      tr.addEventListener('drop', (e) => { e.preventDefault(); tr.classList.remove('drop'); moveRow(e.dataTransfer.getData('text/pn-row'), row); });
      tr.append(num);
      for (let c = 0; c < nCols(); c++) tr.append(cell(row, r, c, rg));
      tr.append(el('td', { class: 'dt-pad' }));
      body.append(tr);
    });
    const tbl = el('table', { class: 'dt-table' }, el('thead', null, head), body);
    const wrap = el('div', { class: 'dt-scroll', tabindex: '0' }, tbl);
    if (!T.rows.length || (filter && !rows.length)) wrap.append(el('div', { class: 'dt-empty' }, filter ? el('p', { class: 'muted' }, `No rows have “${filter}” in them.`) :
      el('div', null, el('p', null, 'No rows yet.'), el('p', { class: 'small muted' }, 'Each row is one thing: a weapon, an enemy, a level. Columns are what you know about it: damage, price, rarity.'),
        el('button', { class: 'btn primary', html: ico('plus') + '<span>Add a row</span>', onclick: () => addRow(0) }))));
    wrap.addEventListener('mousedown', (e) => { if (!e.target.closest('input, select, button')) setTimeout(() => wrap.focus({ preventScroll: true }), 0); });
    host.append(wrap,
      el('div', { class: 'dt-foot small muted' }, 'Click a cell and type. ', el('kbd', null, 'Enter'), ' edits · ', el('kbd', null, 'Tab'), ' and arrows move · ', el('kbd', null, 'Shift'), '+arrows select · ',
        el('kbd', null, 'Ctrl+C'), ' / ', el('kbd', null, 'Ctrl+V'), ' copy and paste (from Excel or Google Sheets too) · right-click a row number for more'));
    wrap.scrollLeft = sx; wrap.scrollTop = sy;
    if (hadFilterFocus) { find.focus(); find.setSelectionRange(find.value.length, find.value.length); } else if (!editing && document.activeElement === document.body) wrap.focus({ preventScroll: true });
  }
  function cell(row, r, c, rg) {
    const col = colAt(c), v = c === 0 ? row.name : row.cells[col.id];
    const td = el('td', { class: 'dt-c' + (c === 0 ? ' dt-namecell' : '') + (col ? ' t-' + col.type : '') + (r >= rg.r0 && r <= rg.r1 && c >= rg.c0 && c <= rg.c1 ? ' insel' : '') + (r === sel.r && c === sel.c ? ' cur' : '') });
    if (!col) td.append(el('span', null, row.name));
    else if (col.type === 'bool') {
      const b = el('input', { type: 'checkbox', checked: !!v, tabindex: '-1' });
      b.onclick = (e) => { e.stopPropagation(); sel = { r, c, ar: r, ac: c }; change(() => { row.cells[col.id] = b.checked; }, true); };
      td.append(b);
    } else if (col.type === 'sprite' || col.type === 'sound') {
      const a = asset(v);
      if (a && a.thumb && col.type === 'sprite') td.append(el('img', { class: 'dt-thumb', src: a.thumb, alt: '' }));
      if (a) td.append(el('span', null, a.name));
      else if (v) td.append(el('span', { class: 'dt-missing', 'data-tip': 'It was deleted from your Nest Library' }, 'missing'));
    } else td.append(el('span', null, v === undefined || v === null ? show(col, v) : String(v)));
    td.onmousedown = (e) => {
      if (e.button !== 0 || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (editing) editing.commit();
      if (e.shiftKey) { sel.r = r; sel.c = c; } else sel = { r, c, ar: r, ac: c };
      render();
    };
    td.ondblclick = () => startEdit();
    return td;
  }

  // ---------------- editing one cell ----------------
  function startEdit(typed) {
    const rows = shownRows(), row = rows[sel.r];
    if (!row) return;
    const col = colAt(sel.c);
    sel.ar = sel.r; sel.ac = sel.c;
    if (col && col.type === 'bool') { change(() => { row.cells[col.id] = !row.cells[col.id]; }, true); return; }
    if (col && (col.type === 'sprite' || col.type === 'sound' || col.type === 'choice')) { pickFor(row, col); return; }
    render();
    const td = host.querySelectorAll('.dt-table tbody tr')[sel.r].children[sel.c + 1];
    const old = sel.c === 0 ? row.name : row.cells[col.id];
    const inp = el('input', { class: 'dt-edit' + (col && col.type === 'number' ? ' num' : ''), value: typed != null ? typed : old == null ? '' : String(old), spellcheck: 'false' });
    td.innerHTML = '';
    td.append(inp);
    inp.focus();
    if (typed == null) inp.select();
    let done = false;
    const finish = (save, move) => {
      if (done) return;
      done = true;
      editing = null;
      const text = inp.value;
      if (save) {
        if (sel.c === 0) {
          const nm = text.trim().slice(0, 60);
          if (!nm) toast('Every row needs a name');
          else if (T.rows.some((x) => x !== row && String(x.name).toLowerCase() === nm.toLowerCase())) toast(`There is already a row called “${nm}”: names must be different`);
          else if (nm !== row.name) {
            const was = row.name;
            change(() => { row.name = nm; }, true);
            if (hooks.renamedRow) hooks.renamedRow(T, was, nm);
          }
        } else {
          let val = G.cellValue(col, text);
          if (col.type === 'number' && text.trim() && !isFinite(parseFloat(text.replace(/,/g, '')))) { toast(`“${text}” isn’t a number`); val = old; }
          change(() => { row.cells[col.id] = val; }, true);
        }
      }
      if (move) moveSel(move[0], move[1], false);
      render();
    };
    editing = { commit: () => finish(true), cancel: () => finish(false) };
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); finish(true, [e.shiftKey ? -1 : 1, 0]); }
      else if (e.key === 'Tab') { e.preventDefault(); finish(true, [0, e.shiftKey ? -1 : 1]); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && typed != null) { e.preventDefault(); finish(true, [e.key === 'ArrowUp' ? -1 : 1, 0]); }
    });
    inp.addEventListener('blur', () => finish(true));
  }
  /** Choice, sprite and sound cells: pick from a list (type to find). */
  function pickFor(row, col) {
    const td = host.querySelectorAll('.dt-table tbody tr')[sel.r].children[sel.c + 1];
    const items = col.type === 'choice' ? (col.options || []).map((o) => ({ value: o, label: o })) : [{ value: '', label: '(none)' }, ...libOf(col.type).map((a) => ({ value: a.id, label: a.name, thumb: col.type === 'sprite' ? a.thumb : null }))];
    if (!items.length) { toast('This Choice column has no choices yet: click its title, then Edit choices'); return; }
    document.querySelectorAll('.dt-pick').forEach((x) => x.remove());
    const q = el('input', { class: 'field', placeholder: col.type === 'choice' ? 'Find…' : `Find a ${col.type}…`, spellcheck: 'false' });
    const list = el('div', { class: 'dt-pick-list' });
    const box = el('div', { class: 'dt-pick menu' }, q, list);
    let hi = Math.max(0, items.findIndex((it) => it.value === row.cells[col.id]));
    let shown = items;
    const draw = () => {
      const s = q.value.trim().toLowerCase();
      shown = s ? items.filter((it) => it.label.toLowerCase().includes(s)) : items;
      hi = U.clamp(hi, 0, Math.max(0, shown.length - 1));
      list.innerHTML = '';
      shown.forEach((it, i) => list.append(el('div', { class: 'menu-item' + (i === hi ? ' on' : ''), onmousedown: (e) => { e.preventDefault(); choose(it); } },
        it.thumb ? el('img', { class: 'dt-thumb', src: it.thumb, alt: '' }) : null, el('span', null, it.label))));
      if (!shown.length) list.append(el('div', { class: 'muted small pad' }, col.type === 'choice' ? 'No choice like that' : `No ${col.type} like that in your Nest Library`));
      const on = list.querySelector('.on');
      if (on) on.scrollIntoView({ block: 'nearest' });
    };
    const close = () => { box.remove(); document.removeEventListener('mousedown', off, true); editing = null; host.querySelector('.dt-scroll').focus({ preventScroll: true }); };
    const off = (e) => { if (!box.contains(e.target)) close(); };
    const choose = (it) => { close(); change(() => { row.cells[col.id] = it.value; }, true); };
    q.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'ArrowDown') { e.preventDefault(); hi++; draw(); } else if (e.key === 'ArrowUp') { e.preventDefault(); hi--; draw(); }
      else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); if (shown[hi]) choose(shown[hi]); else close(); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    q.oninput = () => { hi = 0; draw(); };
    document.body.append(box);
    const r = td.getBoundingClientRect();
    box.style.left = U.clamp(r.left, 6, innerWidth - box.offsetWidth - 6) + 'px';
    box.style.top = (r.bottom + 260 > innerHeight ? Math.max(6, r.top - box.offsetHeight - 4) : r.bottom + 2) + 'px';
    editing = { commit: close, cancel: close };
    draw();
    q.focus();
    setTimeout(() => document.addEventListener('mousedown', off, true), 0);
  }

  // ---------------- rows ----------------
  function newRow(name) {
    const r = { id: G.newId('w'), name: G.freeRowName(T, name || 'New row'), cells: {} };
    for (const c of T.cols) r.cells[c.id] = G.blankCell(c);
    return r;
  }
  function addRow(at) {
    filter = '';
    change(() => { T.rows.splice(at, 0, newRow()); }, true);
    sel = { r: at, c: 0, ar: at, ac: 0 };
    render();
    startEdit();
  }
  function rowMenu(e, row) {
    const at = T.rows.indexOf(row);
    PN.ui.popMenu({ left: e.clientX, top: e.clientY, bottom: e.clientY }, [
      ['Add a row above', () => addRow(at), 'plus'],
      ['Add a row below', () => addRow(at + 1), 'plus'],
      ['Duplicate', () => duplicateRows([row]), 'copy'],
      ['Delete row', () => deleteRows([row]), 'trash'],
    ]);
  }
  function duplicateRows(list) {
    change(() => {
      for (const row of list) {
        const c = JSON.parse(JSON.stringify(row));
        c.id = G.newId('w'); c.name = G.freeRowName(T, row.name + ' copy');
        T.rows.splice(T.rows.indexOf(row) + 1 + list.indexOf(row), 0, c);
      }
    });
  }
  function deleteRows(list) {
    change(() => { T.rows = T.rows.filter((r) => !list.includes(r)); });
    toast(`Deleted ${list.length} row${list.length > 1 ? 's' : ''} · Ctrl+Z brings ${list.length > 1 ? 'them' : 'it'} back`);
  }
  function moveRow(id, onto) {
    const row = T.rows.find((r) => r.id === id);
    if (!row || row === onto) return;
    const down = T.rows.indexOf(row) < T.rows.indexOf(onto); // dragged down: it goes after the row it's dropped on
    change(() => { T.rows.splice(T.rows.indexOf(row), 1); T.rows.splice(T.rows.indexOf(onto) + (down ? 1 : 0), 0, row); });
  }

  // ---------------- columns ----------------
  function colMenu(btn, i) {
    const c = T.cols[i];
    PN.ui.popMenu(btn, [
      ['Rename or change type…', () => columnDialog(c), 'pen'],
      ...(c.type === 'choice' ? [['Edit choices…', () => columnDialog(c), 'pen']] : []),
      ['Note…', () => noteDialog(c), 'help'],
      ...(i > 0 ? [['Move left', () => change(() => { T.cols.splice(i, 1); T.cols.splice(i - 1, 0, c); }), 'left']] : []),
      ...(i < T.cols.length - 1 ? [['Move right', () => change(() => { T.cols.splice(i, 1); T.cols.splice(i + 1, 0, c); }), 'right']] : []),
      ['Add a column after', () => columnDialog(null, i + 1), 'plus'],
      ['Delete column', () => { change(() => { T.cols.splice(i, 1); for (const r of T.rows) delete r.cells[c.id]; }); toast(`Deleted the ${c.name} column · Ctrl+Z brings it back`); }, 'trash'],
    ], true);
  }
  /** New column, or change an existing one's name, type and choices. */
  function columnDialog(col, at) {
    let type = col ? col.type : 'number';
    const name = el('input', { class: 'field', value: col ? col.name : '', placeholder: 'e.g. Damage, Fire Rate, Rarity', maxlength: 40, style: { width: '100%' } });
    const key = el('div', { class: 'small muted' });
    const opts = el('textarea', { class: 'field dt-opts', rows: 5, placeholder: 'One choice per line, like:\ncommon\nuncommon\nrare\nepic\nlegendary' }, col && col.options ? col.options.join('\n') : '');
    const optBox = el('div', { class: 'col' }, el('label', { class: 'small muted' }, 'Choices (one per line)'), opts);
    const cards = el('div', { class: 'dt-types' });
    const draw = () => {
      cards.innerHTML = '';
      for (const [id, t] of Object.entries(G.TABLE_TYPES)) cards.append(el('button', { class: 'choice' + (type === id ? ' on' : ''), onclick: () => { type = id; draw(); } }, el('b', null, t.name), el('small', null, t.desc)));
      optBox.style.display = type === 'choice' ? '' : 'none';
      const k = G.colKey(name.value), p = name.value.trim() ? G.colNameProblem(T, name.value, col) : '';
      key.textContent = p || (k ? `In code: row.${k}` : ' ');
      key.classList.toggle('warn-text', !!p);
    };
    name.oninput = draw;
    for (const x of [name, opts]) x.addEventListener('keydown', (e) => e.stopPropagation());
    draw();
    PN.ui.modal({ title: col ? `Column “${col.name}”` : 'New column', wide: true,
      body: el('div', { class: 'col' }, el('label', { class: 'small muted' }, 'Name'), name, key, el('label', { class: 'small muted', style: { marginTop: '6px' } }, 'What goes in it?'), cards, optBox,
        col && col.type !== type ? el('p', { class: 'small muted' }, 'Changing the type keeps every value that still fits (Ctrl+Z undoes it).') : null),
      buttons: [{ label: 'Cancel' }, { label: col ? 'Save' : 'Add column', primary: true, action: () => {
        const nm = name.value.trim(), problem = G.colNameProblem(T, nm, col);
        if (problem) { toast(problem); return false; }
        const options = type === 'choice' ? [...new Set(opts.value.split('\n').map((s) => s.trim()).filter(Boolean))] : undefined;
        if (type === 'choice' && !options.length) { toast('Write at least one choice'); return false; }
        if (!col) {
          change(() => {
            const c = { id: G.newId('c'), name: nm, type };
            if (options) c.options = options;
            T.cols.splice(at == null ? T.cols.length : at, 0, c);
            for (const r of T.rows) r.cells[c.id] = G.blankCell(c);
          });
          return;
        }
        const oldKey = G.colKey(col.name), newKey = G.colKey(nm);
        if (oldKey !== newKey) {
          const re = new RegExp('\\.' + oldKey + '\\b'), n = G.scriptLines(G.data, (l) => re.test(l)).length;
          if (n) toast(`Its name in code is now row.${newKey}. ${n} script line${n > 1 ? 's' : ''} use${n > 1 ? '' : 's'} .${oldKey}: change ${n > 1 ? 'them' : 'it'} too (Find in the script, or Ctrl+Z here)`);
        }
        change(() => {
          const was = { type: col.type, options: col.options || [] };
          col.name = nm;
          const words = T.rows.map((r) => show(was.type === col.type ? col : Object.assign({}, col, was), r.cells[col.id]));
          col.type = type;
          if (options) col.options = options; else delete col.options;
          T.rows.forEach((r, i) => {
            let w = words[i];
            // a choice that was renamed in the same place in the list keeps its rows
            if (type === 'choice' && was.type === 'choice' && !options.includes(w)) { const j = was.options.indexOf(w); if (j >= 0 && j < options.length && !was.options.includes(options[j])) w = options[j]; }
            r.cells[col.id] = type === was.type && type !== 'choice' ? r.cells[col.id] : G.cellValue(col, (type === 'sprite' || type === 'sound') && type === was.type ? r.cells[col.id] : w);
          });
        });
      } }] });
    setTimeout(() => { name.focus(); name.select(); }, 40);
  }
  function noteDialog(c) {
    const t = el('textarea', { class: 'field', rows: 3, style: { width: '100%' }, placeholder: 'What this column means, like “seconds between shots”' }, c.note || '');
    t.addEventListener('keydown', (e) => e.stopPropagation());
    PN.ui.modal({ title: `Note for “${c.name}”`, body: el('div', { class: 'col' }, t, el('p', { class: 'small muted' }, 'Shows when you point at the column’s title.')),
      buttons: [{ label: 'Cancel' }, { label: 'Save', primary: true, action: () => change(() => { const v = t.value.trim(); if (v) c.note = v; else delete c.note; }) }] });
    setTimeout(() => t.focus(), 40);
  }

  // ---------------- selection, copy and paste ----------------
  function moveSel(dr, dc, extend) {
    const n = shownRows().length;
    sel.r = U.clamp(sel.r + dr, 0, Math.max(0, n - 1));
    sel.c = U.clamp(sel.c + dc, 0, nCols() - 1);
    if (!extend) { sel.ar = sel.r; sel.ac = sel.c; }
    render();
    const cur = host.querySelector('.dt-c.cur');
    if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function copyText() {
    const rows = shownRows(), rg = range(), out = [];
    for (let r = rg.r0; r <= rg.r1; r++) {
      const line = [];
      for (let c = rg.c0; c <= rg.c1; c++) { const col = colAt(c); line.push(c === 0 ? rows[r].name : show(col, rows[r].cells[col.id])); }
      out.push(line.map((s) => (/[\t\n"]/.test(s) ? '"' + String(s).replace(/"/g, '""') + '"' : s)).join('\t'));
    }
    return out.join('\n');
  }
  /** Tab-separated text (what Excel and Google Sheets copy), with "quoted" cells that may hold tabs or new lines. */
  function parseTsv(text) {
    const out = [];
    let row = [], cur = '', q = false;
    text = text.replace(/\r\n?/g, '\n');
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"' && cur === '') q = true;
      else if (ch === '\t') { row.push(cur); cur = ''; }
      else if (ch === '\n') { row.push(cur); out.push(row); row = []; cur = ''; }
      else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); out.push(row); }
    return out;
  }
  function paste(text) {
    const grid = parseTsv(text);
    if (!grid.length) return;
    // one value pasted over a selection fills all of it
    const rg = range(), fill = grid.length === 1 && grid[0].length === 1 && (rg.r1 > rg.r0 || rg.c1 > rg.c0);
    let dropped = 0, renamed = 0, added = 0;
    filter = filter && fill ? filter : '';
    change(() => {
      const rows = shownRows().slice(), r0 = fill ? rg.r0 : sel.r, c0 = fill ? rg.c0 : sel.c;
      const h = fill ? rg.r1 - rg.r0 + 1 : grid.length;
      for (let i = 0; i < h; i++) {
        let row = rows[r0 + i];
        if (!row) { row = newRow(); T.rows.push(row); rows.push(row); added++; }
        const line = fill ? Array(rg.c1 - rg.c0 + 1).fill(grid[0][0]) : grid[i];
        line.forEach((v, j) => {
          const c = c0 + j;
          if (c >= nCols()) { dropped++; return; }
          if (c === 0) { const nm = String(v).trim().slice(0, 60); if (nm) { const free = G.freeRowName(T, nm, row); if (free !== nm) renamed++; row.name = free; } return; }
          row.cells[colAt(c).id] = G.cellValue(colAt(c), v);
        });
      }
      sel.ar = r0; sel.ac = c0; sel.r = r0 + h - 1; sel.c = Math.min(nCols() - 1, c0 + (fill ? rg.c1 - rg.c0 : Math.max(...grid.map((l) => l.length)) - 1));
    }, true);
    const notes = [];
    if (added) notes.push(`added ${added} row${added > 1 ? 's' : ''}`);
    if (dropped) notes.push(`${dropped} value${dropped > 1 ? 's' : ''} didn’t fit (add columns first)`);
    if (renamed) notes.push(`${renamed} name${renamed > 1 ? 's were' : ' was'} already taken, so a number was added`);
    if (notes.length) toast('Pasted: ' + notes.join(', '));
  }
  function clearSel() {
    const rows = shownRows(), rg = range();
    change(() => {
      for (let r = rg.r0; r <= rg.r1; r++) for (let c = Math.max(1, rg.c0); c <= rg.c1; c++) rows[r].cells[colAt(c).id] = G.blankCell(colAt(c));
    }, true);
    if (rg.c0 === 0 && rg.c1 === 0) toast('Names can’t be empty: right-click the row number to delete the row');
  }
  document.addEventListener('paste', (e) => {
    if (!TB.active || !T || editing || PN.ui.isModalOpen() || PN.ui.isTyping() || PN.app.view !== 'engine' || (PN.play && PN.play.active)) return;
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    paste(text);
  });

  // ---------------- keyboard (the Editor tab hands keys here while a table is open) ----------------
  TB.keydown = function (e) {
    if (!TB.active || !T || editing || PN.ui.isModalOpen() || PN.ui.isTyping()) return false;
    const ctrl = e.ctrlKey || e.metaKey, k = e.key;
    const arrows = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
    if (ctrl && k.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) TB.redo(); else TB.undo(); return true; }
    if (ctrl && k.toLowerCase() === 'y') { e.preventDefault(); TB.redo(); return true; }
    if (ctrl && k.toLowerCase() === 'c') { e.preventDefault(); navigator.clipboard.writeText(copyText()); return true; }
    if (ctrl && k.toLowerCase() === 'x') { e.preventDefault(); navigator.clipboard.writeText(copyText()); clearSel(); return true; }
    if (ctrl && k.toLowerCase() === 'v') return false; // the paste event does it
    if (ctrl && k.toLowerCase() === 'd') { e.preventDefault(); const rows = shownRows(), rg = range(); duplicateRows(rows.slice(rg.r0, rg.r1 + 1)); return true; }
    if (ctrl && k.toLowerCase() === 'a') { e.preventDefault(); sel = { ar: 0, ac: 0, r: shownRows().length - 1, c: nCols() - 1 }; render(); return true; }
    if (ctrl && k === 'Enter') { e.preventDefault(); addRow(T.rows.length); return true; }
    if (ctrl && k === 'f') { e.preventDefault(); const f = host.querySelector('.dt-filter'); if (f) f.focus(); return true; }
    if (ctrl) return false;
    if (arrows[k]) { e.preventDefault(); moveSel(...arrows[k], e.shiftKey); return true; }
    if (k === 'Tab') { e.preventDefault(); moveSel(0, e.shiftKey ? -1 : 1, false); return true; }
    if (k === 'Home' || k === 'End') { e.preventDefault(); moveSel(0, k === 'Home' ? -999 : 999, e.shiftKey); return true; }
    if (k === 'PageUp' || k === 'PageDown') { e.preventDefault(); moveSel(k === 'PageUp' ? -15 : 15, 0, e.shiftKey); return true; }
    if (!shownRows().length) return false;
    if (k === 'Enter' || k === 'F2') { e.preventDefault(); startEdit(); return true; }
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); clearSel(); return true; }
    if (k === ' ' && colAt(sel.c) && colAt(sel.c).type === 'bool') { e.preventDefault(); startEdit(); return true; }
    if (k === 'Escape') { if (sel.r !== sel.ar || sel.c !== sel.ac) { sel.ar = sel.r; sel.ac = sel.c; render(); return true; } return false; }
    if (k.length === 1 && !e.altKey) {
      const col = colAt(sel.c);
      if (col && ['bool', 'choice', 'sprite', 'sound'].includes(col.type)) { e.preventDefault(); startEdit(); return true; }
      e.preventDefault(); startEdit(k); return true;
    }
    return false;
  };
  // for automated checks
  TB._test = { paste, parseTsv, copyText, sel: () => sel, setSel: (s) => { sel = Object.assign({ ar: s.r, ac: s.c }, s); render(); }, startEdit, addRow };
})();

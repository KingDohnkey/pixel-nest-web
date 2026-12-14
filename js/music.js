'use strict';
/* Pixel Nest — Music maker: channel rack (beats), piano roll (melodies), song arranger */
(function () {
  const U = PN.util, A = PN.audio, el = U.el, ico = (n, s = 16) => PN.icon(n, s);
  const M = (PN.music = {});
  const $ = (id) => document.getElementById(id);
  const COLORS = ['#ff8fab', '#7ec8e3', '#9ad77a', '#ffd36e', '#b79cf0', '#ff9f6e', '#6ee0c0', '#f07ad0', '#8fa8ff', '#e0b070'];
  const TOP = 84, BOTTOM = 36, ROWS = TOP - BOTTOM + 1, RH = 15, KEYW = 56;
  const SCALES = {
    'Major (happy)': [0, 2, 4, 5, 7, 9, 11], 'Minor (sad/epic)': [0, 2, 3, 5, 7, 8, 10],
    'Pentatonic (can’t go wrong)': [0, 2, 4, 7, 9], 'Minor pentatonic': [0, 3, 5, 7, 10],
    'Blues': [0, 3, 5, 6, 7, 10], 'Dorian (adventure)': [0, 2, 3, 5, 7, 9, 10], 'All notes': [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  };
  const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const BEATS = {
    'Basic rock': { kick: [0, 8, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14] },
    'Four on the floor': { kick: [0, 4, 8, 12], snare: [4, 12], clap: [4, 12], hat: [2, 6, 10, 14], openhat: [2, 6, 10, 14] },
    'Hip-hop': { kick: [0, 3, 8, 10], snare: [4, 12], clap: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14, 15] },
    'Chiptune march': { kick: [0, 8], chipkick: [0, 6, 8], snare: [4, 12], chipsnare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], chiphat: [0, 2, 4, 6, 8, 10, 12, 14] },
    'Half-time': { kick: [0, 7], snare: [8], chipsnare: [8], hat: [0, 4, 8, 12], shaker: [2, 6, 10, 14] },
    'Clear all drums': {},
  };

  let song = null, meta = null, curPat = 0, selCh = 0, mode = 'pattern', lastLen = 2, lastPitch = 60;
  let undo = [], redo = [], kbOct = 4;
  M.sampleBufs = {};

  // ======================= model =======================
  const newCh = (name, inst, color) => ({ id: PN.db.newId('c'), name, inst, vol: 0.8, mute: false, solo: false, color });
  const synthInst = (preset) => Object.assign({ kind: 'synth', preset }, A.INST_PRESETS[preset]);
  M.newSong = function (starter = true) {
    const chs = [
      newCh('Kick', { kind: 'drum', drum: 'kick', tune: 0 }, COLORS[0]),
      newCh('Snare', { kind: 'drum', drum: 'snare', tune: 0 }, COLORS[1]),
      newCh('Hi-hat', { kind: 'drum', drum: 'hat', tune: 0 }, COLORS[3]),
      newCh('Bass', synthInst('Soft Bass'), COLORS[2]),
      newCh('Lead', synthInst('Chip Lead'), COLORS[4]),
    ];
    const pat = { id: PN.db.newId('pt'), name: 'A', color: COLORS[0], notes: {} };
    chs.forEach((c) => (pat.notes[c.id] = []));
    if (starter) {
      const add = (c, steps, p = 60, l = 1) => steps.forEach((s) => pat.notes[c.id].push({ s, l, p, v: 0.8 }));
      add(chs[0], [0, 8, 10]); add(chs[1], [4, 12]); add(chs[2], [0, 2, 4, 6, 8, 10, 12, 14]);
      [[0, 48], [3, 48], [6, 55], [8, 51], [11, 51], [14, 53]].forEach(([s, p]) => pat.notes[chs[3].id].push({ s, l: 2, p, v: 0.9 }));
    }
    return { bpm: 120, steps: 16, swing: 0, master: 0.8, key: 0, scale: 'Minor (sad/epic)', snap: true, channels: chs, patterns: [pat], playlist: [0, 0, 0, 0] };
  };
  function normalize(s) {
    const d = M.newSong(false);
    s = Object.assign(d, s);
    s.patterns.forEach((p) => s.channels.forEach((c) => { if (!p.notes[c.id]) p.notes[c.id] = []; }));
    return s;
  }
  const pat = () => song.patterns[curPat];
  const ch = () => song.channels[selCh];
  const snapshot = () => { undo.push(JSON.stringify(song)); if (undo.length > 80) undo.shift(); redo = []; };
  function restore(from, to) {
    if (!from.length) return PN.ui.toast('Nothing to ' + (from === undo ? 'undo' : 'redo'));
    to.push(JSON.stringify(song));
    song = JSON.parse(from.pop());
    curPat = Math.min(curPat, song.patterns.length - 1);
    selCh = Math.min(selCh, song.channels.length - 1);
    renderAll();
    save();
  }
  M.undo = () => restore(undo, redo);
  M.redo = () => restore(redo, undo);

  // ======================= engine =======================
  const E = (M.engine = { playing: false, step: 0, queue: [], playStep: -1 });
  const stepDur = () => 60 / song.bpm / 4;
  function patternAt(step, m) {
    if (m === 'pattern') return song.patterns[curPat];
    const bars = song.playlist.length;
    if (!bars) return null;
    const pi = song.playlist[Math.floor(step / song.steps) % bars];
    return pi == null || pi < 0 ? null : song.patterns[pi];
  }
  function playNote(c, dest, chn, midi, t, dur, vel) {
    const i = chn.inst;
    if (i.kind === 'drum') A.bufferNote(c, dest, A.drumBuffer(i.drum), t, Math.pow(2, (i.tune || 0) / 12), vel * chn.vol);
    else if (i.kind === 'sample') { const b = M.sampleBufs[i.assetId]; if (b) A.bufferNote(c, dest, b, t, Math.pow(2, (midi - 60) / 12), vel * chn.vol); }
    else A.synthNote(c, dest, i, midi, t, dur, vel * chn.vol);
  }
  function scheduleStep(c, dest, p, local, t, sd, s = song) {
    const anySolo = s.channels.some((x) => x.solo);
    for (const chn of s.channels) {
      if (chn.mute || (anySolo && !chn.solo)) continue;
      const notes = p.notes[chn.id];
      if (!notes) continue;
      for (const n of notes) if (n.s === local) playNote(c, dest, chn, n.p, t, n.l * sd, n.v == null ? 0.8 : n.v);
    }
  }
  const stepTime = (k, sd) => E.base + k * sd + (k % 2 ? song.swing * sd * 0.5 : 0);
  function tick() {
    const c = A.ctx(), sd = stepDur();
    for (let guard = 0; guard < 64; guard++) {
      const t = stepTime(E.step, sd);
      if (t > c.currentTime + 0.12) break;
      const p = patternAt(E.step, mode);
      if (p) scheduleStep(c, E.master, p, E.step % song.steps, t, sd);
      E.queue.push({ step: E.step, t });
      E.step++;
    }
  }
  M.play = async function () {
    if (E.playing) return M.stop();
    if (mode === 'song' && !song.playlist.some((x) => x >= 0)) { PN.ui.toast('Your song is empty — click bars in the Song row to place patterns'); return; }
    await loadSamples();
    const c = A.ctx();
    E.master = c.createGain();
    E.master.gain.value = song.master;
    E.master.connect(limiter(c));
    E.step = 0; E.queue = []; E.base = c.currentTime + 0.06; E.playing = true;
    E.timer = setInterval(tick, 25);
    tick();
    requestAnimationFrame(head);
    transportUI();
  };
  M.stop = function () {
    if (!E.playing) return;
    E.playing = false;
    clearInterval(E.timer);
    const c = A.ctx(), m = E.master;
    m.gain.setTargetAtTime(0, c.currentTime, 0.02);
    setTimeout(() => m.disconnect(), 200);
    E.playStep = -1;
    transportUI();
    showHead();
  };
  function head() {
    if (!E.playing) return;
    const now = A.ctx().currentTime;
    while (E.queue.length > 1 && E.queue[1].t <= now) E.queue.shift();
    const q = E.queue[0];
    if (q && q.t <= now && q.step !== E.playStep) { E.playStep = q.step; showHead(); }
    requestAnimationFrame(head);
  }
  function showHead() {
    const local = E.playStep < 0 ? -1 : E.playStep % song.steps;
    document.querySelectorAll('#rack .step').forEach((b) => b.classList.toggle('now', +b.dataset.s === local));
    const bar = E.playStep < 0 || mode !== 'song' ? -1 : Math.floor(E.playStep / song.steps) % song.playlist.length;
    document.querySelectorAll('#playlist .bar').forEach((b, i) => b.classList.toggle('now', i === bar));
    drawRoll();
  }
  M.preview = function (chn, midi) {
    const c = A.ctx();
    playNote(c, c.destination, chn, midi, c.currentTime + 0.01, 0.3, 0.8);
  };
  async function loadSamples(s = song) {
    for (const chn of s.channels) {
      const i = chn.inst;
      if (i.kind !== 'sample' || !i.assetId || M.sampleBufs[i.assetId]) continue;
      const d = await PN.db.getData(i.assetId);
      if (d && d.params) M.sampleBufs[i.assetId] = A.toBuffer(A.renderSfx(d.params));
    }
  }
  /** A gentle limiter so loud beats don't distort. */
  function limiter(c) {
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -8; comp.knee.value = 6; comp.ratio.value = 12;
    comp.attack.value = 0.002; comp.release.value = 0.12;
    comp.connect(c.destination);
    return comp;
  }
  /**
   * Render a song to sound, without touching the Music maker (games use this too).
   * Plays the Song row if it has bars, otherwise one pattern. Gives { buf, start, length } for looping.
   */
  M.renderSong = async function (s, pattern = 0, tail = 2) {
    await loadSamples(s);
    const useSong = s.playlist.some((x) => x >= 0);
    const sd = 60 / s.bpm / 4, total = useSong ? s.playlist.length * s.steps : s.steps, start = 0.02;
    const off = new OfflineAudioContext(1, Math.ceil((start + total * sd + tail) * A.SR), A.SR);
    const master = off.createGain();
    master.gain.value = s.master;
    master.connect(limiter(off));
    for (let k = 0; k < total; k++) {
      const pi = useSong ? s.playlist[Math.floor(k / s.steps) % s.playlist.length] : pattern;
      const p = pi == null || pi < 0 ? null : s.patterns[pi];
      if (p) scheduleStep(off, master, p, k % s.steps, start + k * sd + (k % 2 ? s.swing * sd * 0.5 : 0), sd, s);
    }
    return { buf: await off.startRendering(), start, length: total * sd, useSong };
  };
  M.exportWav = async function () {
    M.stop();
    PN.ui.toast('Rendering your song…');
    const { buf, useSong } = await M.renderSong(song, curPat);
    U.download(A.wav(buf.getChannelData(0)), U.safeName(meta ? meta.name : 'song') + '.wav');
    PN.ui.toast(useSong ? 'Song exported as WAV' : 'Pattern exported as WAV (add bars in the Song row to export a full song)');
  };

  // ======================= saving =======================
  const saveNow = async () => {
    if (!meta) return;
    meta.thumb = M.thumb(song);
    const sec = Math.round(song.playlist.length * song.steps * stepDur());
    meta.info = `${song.bpm} bpm · ${song.playlist.length} bars · ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    await PN.db.saveAsset(meta, song);
  };
  const save = U.debounce(() => saveNow().catch((e) => console.warn(e)), 600);
  M.flush = () => saveNow();
  M.thumb = function (s) {
    const c = document.createElement('canvas');
    c.width = 160; c.height = 96;
    const x = c.getContext('2d');
    x.fillStyle = '#2b2440'; x.fillRect(0, 0, 160, 96);
    const bars = Math.min(4, Math.max(1, s.playlist.length));
    const total = bars * s.steps, cw = 160 / total;
    for (let b = 0; b < bars; b++) {
      const p = s.patterns[s.playlist[b] >= 0 ? s.playlist[b] : 0] || s.patterns[0];
      if (!p) continue;
      s.channels.forEach((chn, ci) => {
        x.fillStyle = chn.color;
        for (const n of p.notes[chn.id] || []) {
          const nx = (b * s.steps + n.s) * cw;
          if (chn.inst.kind === 'drum') x.fillRect(nx, 90 - ci * 5, Math.max(2, cw - 1), 3);
          else x.fillRect(nx, 6 + (1 - (n.p - 36) / 48) * 56, Math.max(2, n.l * cw - 1), 3);
        }
      });
    }
    return c.toDataURL();
  };

  // ======================= UI =======================
  M.build = function () {
    const root = $('musicView');
    root.innerHTML = '';
    const name = el('input', { class: 'field view-name', id: 'musName', spellcheck: 'false', maxlength: 40 });
    name.addEventListener('input', () => { if (meta) { meta.name = name.value; save(); } });
    name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); });
    const num = (id, min, max, tip, fn) => {
      const i = el('input', { type: 'number', class: 'field num', id, min, max, 'data-tip': tip });
      i.addEventListener('change', () => fn(+i.value));
      i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') i.blur(); });
      return i;
    };
    const swing = el('input', { type: 'range', class: 'slider', id: 'musSwing', min: 0, max: 60, 'data-tip': 'Swing: makes the beat bouncy and groovy' });
    swing.addEventListener('input', () => { song.swing = swing.value / 100; save(); });
    const vol = el('input', { type: 'range', class: 'slider', id: 'musVol', min: 0, max: 100, 'data-tip': 'Master volume' });
    vol.addEventListener('input', () => { song.master = vol.value / 100; if (E.master) E.master.gain.value = song.master; save(); });
    root.append(
      el('header', { class: 'panel view-top' },
        el('button', { class: 'btn', html: ico('left') + '<span>Sound</span>', 'data-tip': 'Back to your sounds (it saves automatically)', onclick: () => PN.shell.back() }),
        PN.iconEl('music', 24, 'view-emoji'), name, el('span', { class: 'crumb', id: 'musCrumb' }),
        el('div', { class: 'spacer' }),
        el('button', { class: 'btn big-play', id: 'musPlay', 'data-tip': 'Play / stop <kbd>Space</kbd>', onclick: M.play }),
        el('div', { class: 'seg', id: 'musMode', 'data-tip': '<b>Pattern</b>: loop the pattern you are editing<br><b>Song</b>: play the whole arrangement' },
          el('button', { 'data-m': 'pattern', onclick: () => setMode('pattern') }, 'Pattern'),
          el('button', { 'data-m': 'song', onclick: () => setMode('song') }, 'Song')),
        el('label', { class: 'tlabel' }, 'BPM', num('musBpm', 40, 240, 'Tempo — beats per minute. 90 = chill, 120 = normal, 150+ = action!', setBpm)),
        el('label', { class: 'tlabel' }, 'Swing', swing),
        el('label', { class: 'tlabel' }, PN.iconEl('speaker', 12), vol),
        el('div', { class: 'vsep' }),
        el('button', { class: 'btn icon', html: ico('undo'), 'data-tip': 'Undo <kbd>Ctrl+Z</kbd>', onclick: M.undo }),
        el('button', { class: 'btn icon', html: ico('redo'), 'data-tip': 'Redo <kbd>Ctrl+Y</kbd>', onclick: M.redo }),
        el('button', { class: 'btn icon', html: ico('help'), 'data-tip': 'How to make music here', onclick: M.help }),
        el('button', { class: 'btn primary', html: ico('export') + '<span>Export WAV</span>', onclick: M.exportWav }),
      ),
      el('div', { class: 'mus-body' },
        el('div', { class: 'panel rack-panel' },
          el('div', { class: 'panel-title' }, PN.iconEl('grid', 12, 'pt-ico'), 'Channel rack', el('div', { class: 'spacer' }),
            el('select', { class: 'field small-sel', id: 'beatSel', 'data-tip': 'Fill the drums with a ready-made beat' }),
            el('select', { class: 'field small-sel', id: 'addChSel', 'data-tip': 'Add an instrument' })),
          el('div', { class: 'pat-tabs', id: 'patTabs' }),
          el('div', { class: 'rack', id: 'rack' }),
          el('div', { class: 'steps-row' }, el('span', { class: 'small muted' }, 'Steps per pattern'),
            el('div', { class: 'seg', id: 'stepsSeg' }, [16, 32, 64].map((n) => el('button', { 'data-n': n, onclick: () => setSteps(n) }, n))),
            el('span', { class: 'small muted' }, ' · 16 steps = 1 bar')),
        ),
        el('div', { class: 'panel roll-panel' },
          el('div', { class: 'inst-editor', id: 'instEd' }),
          el('div', { class: 'roll-tools', id: 'rollTools' }),
          el('div', { class: 'roll-wrap', id: 'rollWrap' }, el('canvas', { id: 'roll' })),
        ),
        el('div', { class: 'panel song-panel' },
          el('div', { class: 'panel-title' }, PN.iconEl('film', 12, 'pt-ico'), 'Song', el('span', { class: 'small muted norm' }, 'Click a bar to place the selected pattern · right-click to clear'),
            el('div', { class: 'spacer' }), el('span', { class: 'small mono', id: 'songLen' }),
            el('button', { class: 'btn tiny', 'data-tip': 'Remove last bar', onclick: () => { if (song.playlist.length > 1) { snapshot(); song.playlist.pop(); renderPlaylist(); save(); } } }, '− bar'),
            el('button', { class: 'btn tiny', 'data-tip': 'Add a bar', onclick: () => { if (song.playlist.length < 128) { snapshot(); song.playlist.push(-1); renderPlaylist(); save(); } } }, '+ bar'),
          ),
          el('div', { class: 'playlist', id: 'playlist' }),
        ),
      ),
    );
    const beat = $('beatSel');
    beat.append(el('option', { value: '' }, 'Beat presets…'), Object.keys(BEATS).map((b) => el('option', { value: b }, b)));
    beat.addEventListener('change', () => { if (beat.value) applyBeat(beat.value); beat.value = ''; });
    const add = $('addChSel');
    add.addEventListener('change', () => { if (add.value) addChannel(add.value); add.value = ''; });
    initRoll();
  };
  function fillAddSelect() {
    const add = $('addChSel');
    add.innerHTML = '';
    add.append(el('option', { value: '' }, '+ Add instrument…'),
      el('optgroup', { label: 'Drums' }, A.DRUMS.map(([v, n]) => el('option', { value: 'drum:' + v }, n))),
      el('optgroup', { label: 'Synths' }, Object.keys(A.INST_PRESETS).map((n) => el('option', { value: 'synth:' + n }, n))));
    const sfx = (PN.db.index[meta.projectId] || []).filter((a) => a.kind === 'sfx');
    add.append(el('optgroup', { label: 'Your sound effects' }, sfx.length ? sfx.map((a) => el('option', { value: 'sample:' + a.id }, a.name)) : el('option', { value: '', disabled: true }, '(make sounds in the Sound Effects tab)')));
  }
  function addChannel(v) {
    snapshot();
    const [kind, id] = [v.slice(0, v.indexOf(':')), v.slice(v.indexOf(':') + 1)];
    const color = COLORS[song.channels.length % COLORS.length];
    let c;
    if (kind === 'drum') c = newCh(A.DRUMS.find((d) => d[0] === id)[1], { kind: 'drum', drum: id, tune: 0 }, color);
    else if (kind === 'synth') c = newCh(id, synthInst(id), color);
    else { const a = PN.db.index[meta.projectId].find((x) => x.id === id); c = newCh(a ? a.name : 'Sample', { kind: 'sample', assetId: id }, color); }
    song.channels.push(c);
    song.patterns.forEach((p) => (p.notes[c.id] = []));
    selCh = song.channels.length - 1;
    renderAll();
    save();
    loadSamples();
    M.preview(c, 60);
  }
  function applyBeat(name) {
    snapshot();
    const b = BEATS[name];
    song.channels.forEach((c) => {
      if (c.inst.kind !== 'drum') return;
      const steps = b[c.inst.drum] || [];
      const out = [];
      for (let rep = 0; rep < song.steps / 16; rep++) steps.forEach((s) => out.push({ s: s + rep * 16, l: 1, p: 60, v: 0.8 }));
      pat().notes[c.id] = out;
    });
    renderRack();
    save();
    PN.ui.toast(`Beat “${name}” added — press Space to hear it`);
  }
  function setMode(m) {
    mode = m;
    document.querySelectorAll('#musMode button').forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
    if (E.playing) { M.stop(); M.play(); }
  }
  function setBpm(v) {
    v = U.clamp(Math.round(v) || 120, 40, 240);
    if (E.playing) { const c = A.ctx(), sdNew = 60 / v / 4; E.base = c.currentTime + 0.05 - E.step * sdNew; }
    snapshot();
    song.bpm = v;
    $('musBpm').value = v;
    renderPlaylist();
    save();
  }
  function setSteps(n) {
    snapshot();
    song.steps = n;
    song.patterns.forEach((p) => Object.keys(p.notes).forEach((k) => (p.notes[k] = p.notes[k].filter((x) => x.s < n).map((x) => ({ ...x, l: Math.min(x.l, n - x.s) })))));
    renderAll();
    save();
  }
  function transportUI() {
    const b = $('musPlay');
    b.innerHTML = ico(E.playing ? 'pause' : 'play', 18) + `<span>${E.playing ? 'Stop' : 'Play'}</span>`;
    b.classList.toggle('on', E.playing);
  }

  // ---------- patterns ----------
  function renderPatTabs() {
    const t = $('patTabs');
    t.innerHTML = '';
    song.patterns.forEach((p, i) => {
      const b = el('button', { class: 'pat-tab' + (i === curPat ? ' on' : ''), style: { '--pc': p.color }, 'data-tip': 'Pattern ' + p.name + ' — double-click to rename' }, p.name);
      b.onclick = () => { curPat = i; renderAll(); };
      b.ondblclick = async () => {
        const n = prompt('Pattern name', p.name);
        if (n && n.trim()) { snapshot(); p.name = n.trim().slice(0, 12); renderAll(); save(); }
      };
      t.append(b);
    });
    t.append(
      el('button', { class: 'btn tiny', 'data-tip': 'New empty pattern', onclick: () => newPattern(false) }, '+ New'),
      el('button', { class: 'btn tiny', 'data-tip': 'Copy this pattern (great for making a variation)', onclick: () => newPattern(true) }, 'Copy'),
      el('button', { class: 'btn tiny', 'data-tip': 'Delete this pattern', onclick: deletePattern, html: PN.icon('trash', 12) }));
  }
  function newPattern(copy) {
    snapshot();
    const i = song.patterns.length;
    const name = String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : '');
    const p = { id: PN.db.newId('pt'), name, color: COLORS[i % COLORS.length], notes: {} };
    song.channels.forEach((c) => (p.notes[c.id] = copy ? pat().notes[c.id].map((n) => ({ ...n })) : []));
    song.patterns.push(p);
    curPat = i;
    renderAll();
    save();
  }
  async function deletePattern() {
    if (song.patterns.length <= 1) return PN.ui.toast('A song needs at least one pattern');
    if (!(await PN.ui.confirm(`Delete pattern ${pat().name}? (Ctrl+Z can undo)`, 'Delete'))) return;
    snapshot();
    const i = curPat;
    song.patterns.splice(i, 1);
    song.playlist = song.playlist.map((x) => (x === i ? -1 : x > i ? x - 1 : x));
    curPat = Math.max(0, i - 1);
    renderAll();
    save();
  }

  // ---------- channel rack ----------
  function renderRack() {
    const r = $('rack');
    r.innerHTML = '';
    const p = pat();
    song.channels.forEach((c, ci) => {
      const notes = p.notes[c.id] || [];
      const starts = new Set(notes.map((n) => n.s));
      const mute = el('button', { class: 'led' + (c.mute ? '' : ' on'), style: { '--c': c.color }, 'data-tip': 'Mute / unmute' });
      mute.onclick = () => { c.mute = !c.mute; renderRack(); save(); };
      const solo = el('button', { class: 'solo' + (c.solo ? ' on' : ''), 'data-tip': 'Solo — hear only this channel' }, 'S');
      solo.onclick = () => { c.solo = !c.solo; renderRack(); save(); };
      const icon = PN.iconEl(c.inst.kind === 'drum' ? 'grid' : c.inst.kind === 'sample' ? 'speaker' : 'note', 12);
      const nameBtn = el('button', { class: 'ch-name' + (ci === selCh ? ' sel' : ''), style: { '--c': c.color }, 'data-tip': 'Select to edit its sound' + (c.inst.kind !== 'drum' ? ' and its melody in the piano roll' : '') }, icon, c.name);
      nameBtn.onclick = () => { selCh = ci; renderRack(); renderInst(); drawRoll(); M.preview(c, lastPitch); };
      const v = el('input', { type: 'range', class: 'slider chvol', min: 0, max: 100, value: Math.round(c.vol * 100), 'data-tip': 'Channel volume' });
      v.addEventListener('input', () => { c.vol = v.value / 100; save(); });
      const steps = el('div', { class: 'steps' });
      for (let s = 0; s < song.steps; s++) {
        const b = el('button', { class: 'step' + (starts.has(s) ? ' on' : '') + (Math.floor(s / 4) % 2 ? ' alt' : ''), 'data-s': s, style: { '--c': c.color } });
        b.onmousedown = (e) => {
          e.preventDefault();
          snapshot();
          const list = p.notes[c.id];
          if (starts.has(s)) p.notes[c.id] = list.filter((n) => n.s !== s);
          else { const pitch = c.inst.kind === 'drum' ? 60 : lastPitch; list.push({ s, l: c.inst.kind === 'drum' ? 1 : Math.min(lastLen, song.steps - s), p: pitch, v: 0.8 }); M.preview(c, pitch); }
          renderRack(); drawRoll(); save();
        };
        steps.append(b);
      }
      r.append(el('div', { class: 'ch-row' + (c.mute ? ' muted' : '') }, mute, solo, nameBtn, v, steps));
    });
  }

  // ---------- instrument editor ----------
  function slider(label, val, lo, hi, step, onInput, tip, fmt) {
    const out = el('span', { class: 'mono sv' }, fmt ? fmt(val) : val);
    const r = el('input', { type: 'range', class: 'slider', min: lo, max: hi, step, value: val });
    r.addEventListener('pointerdown', snapshot);
    r.addEventListener('input', () => { onInput(+r.value); out.textContent = fmt ? fmt(+r.value) : r.value; save(); });
    r.addEventListener('change', () => M.preview(ch(), lastPitch));
    return el('label', { class: 'inst-slider', 'data-tip': tip }, el('span', null, label), r, out);
  }
  function renderInst() {
    const box = $('instEd'), c = ch();
    box.innerHTML = '';
    if (!c) { box.append(el('div', { class: 'muted pad' }, 'Add an instrument from the Channel rack.')); return; }
    const name = el('input', { class: 'field', value: c.name, maxlength: 24 });
    name.addEventListener('keydown', (e) => e.stopPropagation());
    name.addEventListener('change', () => { snapshot(); c.name = name.value || c.name; renderRack(); save(); });
    const color = el('input', { type: 'color', class: 'color-dot', value: c.color });
    color.addEventListener('input', () => { c.color = color.value; renderRack(); drawRoll(); save(); });
    const head = el('div', { class: 'inst-head' }, color, name,
      el('button', { class: 'btn tiny', html: ico('play', 13) + ' Hear', onclick: () => M.preview(c, lastPitch) }),
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn tiny', 'data-tip': 'Move up', html: ico('up', 13), onclick: () => moveCh(-1) }),
      el('button', { class: 'btn tiny', 'data-tip': 'Move down', html: ico('down', 13), onclick: () => moveCh(1) }),
      el('button', { class: 'btn tiny', 'data-tip': 'Duplicate channel', html: ico('copy', 13), onclick: dupCh }),
      el('button', { class: 'btn tiny', 'data-tip': 'Delete channel', html: ico('trash', 13), onclick: delCh }));
    const body = el('div', { class: 'inst-body' });
    const i = c.inst;
    if (i.kind === 'drum') {
      const sel = el('select', { class: 'field' }, A.DRUMS.map(([v, n]) => el('option', { value: v }, n)));
      sel.value = i.drum;
      sel.onchange = () => { snapshot(); i.drum = sel.value; M.preview(c, 60); save(); };
      body.append(el('label', { class: 'inst-slider' }, el('span', null, 'Drum sound'), sel),
        slider('Tune', i.tune || 0, -12, 12, 1, (v) => (i.tune = v), 'Make the drum higher or lower'));
    } else if (i.kind === 'sample') {
      const sfx = (PN.db.index[meta.projectId] || []).filter((a) => a.kind === 'sfx');
      const sel = el('select', { class: 'field' }, sfx.map((a) => el('option', { value: a.id }, a.name)));
      sel.value = i.assetId;
      sel.onchange = () => { snapshot(); i.assetId = sel.value; loadSamples().then(() => M.preview(c, 60)); save(); };
      body.append(el('label', { class: 'inst-slider' }, el('span', null, 'Sound effect'), sel),
        el('span', { class: 'small muted' }, 'Plays one of your project’s sound effects. Notes higher than C4 play it faster/higher.'));
    } else {
      const pre = el('select', { class: 'field' }, Object.keys(A.INST_PRESETS).map((n) => el('option', { value: n }, n)), el('option', { value: '' }, 'Custom'));
      pre.value = A.INST_PRESETS[i.preset] ? i.preset : '';
      pre.onchange = () => { if (!pre.value) return; snapshot(); Object.assign(i, synthInst(pre.value)); renderInst(); M.preview(c, lastPitch); save(); };
      const wave = el('select', { class: 'field' }, A.WAVES.map(([v, n]) => el('option', { value: v }, n)));
      wave.value = i.wave;
      wave.onchange = () => { snapshot(); i.wave = wave.value; i.preset = ''; M.preview(c, lastPitch); save(); };
      const cust = (fn) => (v) => { fn(v); i.preset = ''; };
      body.append(
        el('label', { class: 'inst-slider' }, el('span', null, 'Preset'), pre),
        el('label', { class: 'inst-slider' }, el('span', null, 'Wave'), wave),
        slider('Attack', i.a, 0.001, 1, 0.001, cust((v) => (i.a = v)), 'Fade-in time. Slow = soft pads', (v) => v.toFixed(2) + 's'),
        slider('Decay', i.d, 0.01, 2, 0.01, cust((v) => (i.d = v)), 'Time to drop to the sustain level', (v) => v.toFixed(2) + 's'),
        slider('Sustain', i.s, 0, 1, 0.01, cust((v) => (i.s = v)), 'Volume while the note is held (0 = plucky)', (v) => Math.round(v * 100) + '%'),
        slider('Release', i.r, 0.01, 2, 0.01, cust((v) => (i.r = v)), 'Fade-out after the note ends', (v) => v.toFixed(2) + 's'),
        slider('Brightness', Math.round(Math.log2(i.cutoff / 60) * 100), 0, 830, 1, cust((v) => (i.cutoff = 60 * Math.pow(2, v / 100))), 'Low-pass filter: lower = darker, softer', (v) => Math.round(60 * Math.pow(2, v / 100)) + 'Hz'),
        slider('Resonance', i.res || 0, 0, 15, 0.1, cust((v) => (i.res = v)), 'Adds a squelchy peak to the filter'),
        slider('Detune', i.detune || 0, 0, 40, 1, cust((v) => (i.detune = v)), 'Two slightly out-of-tune copies = thick, chorus-y sound'),
        slider('Vibrato', i.vib || 0, 0, 60, 1, cust((v) => (i.vib = v)), 'Wobbly pitch, like a singer'),
        slider('Volume', Math.round((i.vol || 0.5) * 100), 0, 100, 1, cust((v) => (i.vol = v / 100)), 'Instrument loudness', (v) => v + '%'),
      );
    }
    box.append(head, body);
  }
  function moveCh(d) {
    const j = selCh + d;
    if (j < 0 || j >= song.channels.length) return;
    snapshot();
    [song.channels[selCh], song.channels[j]] = [song.channels[j], song.channels[selCh]];
    selCh = j;
    renderAll(); save();
  }
  function dupCh() {
    snapshot();
    const c = JSON.parse(JSON.stringify(ch()));
    const old = ch().id;
    c.id = PN.db.newId('c');
    c.name += ' 2';
    song.channels.splice(selCh + 1, 0, c);
    song.patterns.forEach((p) => (p.notes[c.id] = (p.notes[old] || []).map((n) => ({ ...n }))));
    selCh++;
    renderAll(); save();
  }
  async function delCh() {
    if (!(await PN.ui.confirm(`Delete the “${ch().name}” channel and its notes? (Ctrl+Z can undo)`, 'Delete'))) return;
    snapshot();
    const c = song.channels.splice(selCh, 1)[0];
    song.patterns.forEach((p) => delete p.notes[c.id]);
    selCh = Math.max(0, selCh - 1);
    renderAll(); save();
  }

  // ---------- piano roll ----------
  let cw = 24, drag = null;
  const inScale = (m) => SCALES[song.scale].includes((((m - song.key) % 12) + 12) % 12);
  const snapPitch = (m) => {
    if (!song.snap) return m;
    for (let d = 0; d < 12; d++) { if (inScale(m - d)) return m - d; if (inScale(m + d)) return m + d; }
    return m;
  };
  function renderRollTools() {
    const t = $('rollTools');
    t.innerHTML = '';
    const key = el('select', { class: 'field small-sel' }, KEYS.map((k, i) => el('option', { value: i }, k)));
    key.value = song.key;
    key.onchange = () => { song.key = +key.value; drawRoll(); save(); };
    const sc = el('select', { class: 'field small-sel' }, Object.keys(SCALES).map((s) => el('option', { value: s }, s)));
    sc.value = song.scale;
    sc.onchange = () => { song.scale = sc.value; drawRoll(); save(); };
    const snap = el('button', { class: 'chip' + (song.snap ? ' on' : ''), 'data-tip': 'Notes you place snap to the scale, so they always sound good together' }, 'Snap to scale');
    snap.onclick = () => { song.snap = !song.snap; snap.classList.toggle('on', song.snap); save(); };
    t.append(el('span', { class: 'small muted row' }, PN.iconEl('note', 12), 'Piano roll'), el('span', { class: 'small muted' }, 'Key'), key, sc, snap,
      el('div', { class: 'spacer' }),
      el('span', { class: 'small muted hint' }, 'Click = add · drag = move · drag right edge = longer · right-click = delete · keys A–K play notes'));
  }
  function initRoll() {
    const cv = $('roll');
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('pointerdown', rollDown);
    cv.addEventListener('pointermove', rollMove);
    cv.addEventListener('pointerup', rollUp);
    new ResizeObserver(() => { if (song) drawRoll(); }).observe($('rollWrap'));
  }
  function rollPos(e) {
    const r = $('roll').getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    return { x, y, step: Math.floor((x - KEYW) / cw), pitch: TOP - Math.floor(y / RH) };
  }
  function rollDown(e) {
    const c = ch();
    if (!c || c.inst.kind === 'drum') return;
    const p = rollPos(e);
    if (p.pitch < BOTTOM || p.pitch > TOP) return;
    if (p.x < KEYW) { lastPitch = p.pitch; M.preview(c, p.pitch); return; }
    if (p.step < 0 || p.step >= song.steps) return;
    $('roll').setPointerCapture(e.pointerId);
    const notes = pat().notes[c.id];
    const hit = notes.find((n) => n.p === p.pitch && p.step >= n.s && p.step < n.s + n.l);
    if (e.button === 2) {
      if (hit) { snapshot(); notes.splice(notes.indexOf(hit), 1); renderRack(); drawRoll(); save(); }
      return;
    }
    snapshot();
    if (hit) {
      const endX = KEYW + (hit.s + hit.l) * cw;
      drag = p.x > endX - 7 ? { n: hit, mode: 'size' } : { n: hit, mode: 'move', off: p.step - hit.s };
    } else {
      const n = { s: p.step, l: Math.min(lastLen, song.steps - p.step), p: snapPitch(p.pitch), v: 0.8 };
      notes.push(n);
      drag = { n, mode: 'size', created: true, start: p.step };
    }
    lastPitch = drag.n.p;
    M.preview(c, drag.n.p);
    renderRack(); drawRoll();
  }
  function rollMove(e) {
    const p = rollPos(e);
    const cv = $('roll');
    if (!drag) {
      const c = ch();
      if (!c || c.inst.kind === 'drum' || p.x < KEYW) { cv.style.cursor = 'default'; return; }
      const hit = pat().notes[c.id].find((n) => n.p === p.pitch && p.step >= n.s && p.step < n.s + n.l);
      cv.style.cursor = hit ? (p.x > KEYW + (hit.s + hit.l) * cw - 7 ? 'ew-resize' : 'grab') : 'crosshair';
      return;
    }
    const n = drag.n;
    if (drag.mode === 'size') n.l = U.clamp(p.step - n.s + 1, 1, song.steps - n.s);
    else {
      n.s = U.clamp(p.step - drag.off, 0, song.steps - n.l);
      const np = U.clamp(snapPitch(p.pitch), BOTTOM, TOP);
      if (np !== n.p) { n.p = np; lastPitch = np; M.preview(ch(), np); }
    }
    drawRoll();
  }
  function rollUp() {
    if (!drag) return;
    lastLen = drag.n.l;
    drag = null;
    renderRack(); drawRoll(); save();
  }
  function drawRoll() {
    const cv = $('roll'), wrap = $('rollWrap');
    if (!cv || !song) return;
    const c = ch();
    const W = wrap.clientWidth;
    cw = Math.max(18, Math.floor((W - KEYW - 14) / song.steps));
    const w = KEYW + cw * song.steps, h = ROWS * RH;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      cv.style.width = w + 'px'; cv.style.height = h + 'px';
    }
    const x = cv.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cs = getComputedStyle(document.documentElement), v = (k) => cs.getPropertyValue(k).trim();
    const night = document.documentElement.dataset.theme === 'night';
    x.fillStyle = v('--panel'); x.fillRect(0, 0, w, h);
    const drum = !c || c.inst.kind === 'drum';
    for (let m = TOP; m >= BOTTOM; m--) {
      const y = (TOP - m) * RH, black = [1, 3, 6, 8, 10].includes(m % 12);
      const ok = inScale(m);
      x.fillStyle = night ? (ok ? (black ? '#30294a' : '#3a3258') : '#251f38') : ok ? (black ? '#f6ece4' : '#fffaf4') : '#eadfd6';
      x.fillRect(KEYW, y, w - KEYW, RH);
      // keyboard
      x.fillStyle = black ? (night ? '#1a1527' : '#4a3b52') : night ? '#e9e0f5' : '#ffffff';
      x.fillRect(0, y, KEYW - 2, RH - 1);
      if (m % 12 === 0) {
        x.fillStyle = black ? '#fff' : '#8d7d96';
        x.font = '700 10px Nunito, Segoe UI, sans-serif';
        x.fillText(A.noteName(m), 5, y + RH - 4);
      }
      if (m % 12 === 0 || m % 12 === 5) { x.fillStyle = v('--border-strong'); x.fillRect(KEYW, y + RH - 1, w - KEYW, 1); }
    }
    for (let s = 0; s <= song.steps; s++) {
      x.fillStyle = s % 16 === 0 ? v('--ink-soft') : s % 4 === 0 ? v('--border-strong') : v('--border');
      x.fillRect(KEYW + s * cw, 0, 1, h);
    }
    if (!drum) {
      // ghost notes of other melodic channels
      song.channels.forEach((o) => {
        if (o === c || o.inst.kind === 'drum') return;
        x.fillStyle = night ? 'rgba(255,255,255,.12)' : 'rgba(74,59,82,.12)';
        for (const n of pat().notes[o.id] || []) x.fillRect(KEYW + n.s * cw + 1, (TOP - n.p) * RH + 2, n.l * cw - 2, RH - 4);
      });
      for (const n of pat().notes[c.id] || []) {
        const nx = KEYW + n.s * cw + 1, ny = (TOP - n.p) * RH + 1, nw = n.l * cw - 2, nh = RH - 2;
        x.fillStyle = c.color;
        roundRect(x, nx, ny, nw, nh, 4); x.fill();
        x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 1; x.stroke();
        x.fillStyle = 'rgba(255,255,255,.5)'; x.fillRect(nx + nw - 4, ny + 3, 2, nh - 6);
        if (nw > 30) { x.fillStyle = 'rgba(0,0,0,.55)'; x.font = '700 9px Nunito, Segoe UI, sans-serif'; x.fillText(A.noteName(n.p), nx + 4, ny + nh - 3); }
      }
    } else {
      x.fillStyle = night ? 'rgba(31,26,43,.82)' : 'rgba(255,250,244,.85)';
      x.fillRect(KEYW, 0, w - KEYW, h);
      x.fillStyle = v('--ink-soft');
      x.font = '800 15px Nunito, Segoe UI, sans-serif';
      x.fillText(c ? 'Drums use the step buttons in the Channel rack ←' : 'Add an instrument to start', KEYW + 20, 60);
      x.font = '600 12px Nunito, Segoe UI, sans-serif';
      x.fillText('Select a synth channel (like Bass or Lead) to write melodies here.', KEYW + 20, 84);
    }
    const local = E.playStep < 0 ? -1 : E.playStep % song.steps;
    if (local >= 0) { x.fillStyle = 'rgba(255,111,150,.25)'; x.fillRect(KEYW + local * cw, 0, cw, h); }
  }
  function roundRect(x, a, b, w, h, r) {
    x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath();
  }

  // ---------- song playlist ----------
  function renderPlaylist() {
    const box = $('playlist');
    box.innerHTML = '';
    song.playlist.forEach((pi, i) => {
      const p = pi >= 0 ? song.patterns[pi] : null;
      const b = el('div', { class: 'bar' + (p ? ' full' : ''), style: p ? { '--pc': p.color } : {} }, el('small', null, i + 1), p ? p.name : '');
      b.onmousedown = (e) => {
        e.preventDefault();
        snapshot();
        song.playlist[i] = e.button === 2 ? -1 : (song.playlist[i] === curPat && e.button === 0 ? -1 : curPat);
        renderPlaylist(); save();
      };
      b.oncontextmenu = (e) => e.preventDefault();
      box.append(b);
    });
    const sec = Math.round(song.playlist.length * song.steps * stepDur());
    $('songLen').textContent = `${song.playlist.length} bars · ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }

  function renderAll() {
    renderPatTabs(); renderRack(); renderInst(); renderRollTools(); renderPlaylist(); drawRoll();
    $('musBpm').value = song.bpm;
    $('musSwing').value = Math.round(song.swing * 100);
    $('musVol').value = Math.round(song.master * 100);
    document.querySelectorAll('#stepsSeg button').forEach((b) => b.classList.toggle('on', +b.dataset.n === song.steps));
    document.querySelectorAll('#musMode button').forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
    transportUI();
  }

  M.open = function (m, data) {
    meta = m;
    song = normalize(data && data.channels ? data : M.newSong(true));
    curPat = 0; undo = []; redo = [];
    selCh = Math.max(0, song.channels.findIndex((c) => c.inst.kind !== 'drum'));
    $('musName').value = m.name;
    const p = PN.db.project(m.projectId);
    $('musCrumb').textContent = p ? `in ${p.name} › Music` : '';
    fillAddSelect();
    requestAnimationFrame(() => { renderAll(); const wrap = $('rollWrap'); wrap.scrollTop = (TOP - 64) * RH; });
    loadSamples();
  };
  M.close = function () { M.stop(); };
  M.show = () => requestAnimationFrame(renderAll);

  const PIANO = 'awsedftgyhujkolp;';
  M.keydown = function (e) {
    const k = e.key, ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? M.redo() : M.undo(); return; }
    if (ctrl && k.toLowerCase() === 'y') { e.preventDefault(); M.redo(); return; }
    if (ctrl) return;
    if (k === ' ') { e.preventDefault(); M.play(); return; }
    if (e.repeat) return;
    if (k === 'z') { kbOct = Math.max(2, kbOct - 1); PN.ui.toast('Keyboard octave ' + kbOct); return; }
    if (k === 'x') { kbOct = Math.min(6, kbOct + 1); PN.ui.toast('Keyboard octave ' + kbOct); return; }
    const i = PIANO.indexOf(k.toLowerCase());
    if (i >= 0 && ch()) { const m = (kbOct + 1) * 12 + i; lastPitch = m; M.preview(ch(), ch().inst.kind === 'drum' ? 60 : m); }
  };
  M.help = function () {
    PN.ui.modal({
      title: 'Making music in Pixel Nest', wide: true,
      body: el('div', { class: 'lessons' },
        [['1. Make a beat', 'In the Channel rack, click the little squares next to Kick, Snare and Hi-hat. Each square is a 16th note. Or pick a Beat preset!'],
          ['2. Add a melody', 'Click the Bass or Lead channel name, then click in the piano roll to add notes. Drag to move, drag the right edge to make notes longer.'],
          ['3. Stay in key', 'With “Snap to scale” on, every note fits the key — so it always sounds good. Pentatonic is the easiest to start with.'],
          ['4. Patterns', 'A pattern is a short loop (1 bar). Make a few — A for the verse, B for the chorus — using + New or Copy.'],
          ['5. Build the song', 'Switch to Song mode and click bars in the Song row to place your selected pattern. A A B A is a classic layout!'],
          ['6. Use your sounds', 'Add instrument › Your sound effects lets you play your own SFX as an instrument.'],
          ['Keyboard', 'Space = play/stop. Keys A W S E D F T G Y H U J K = play notes. Z / X = octave down / up.'],
          ['Export', 'Export WAV saves the whole song (or the pattern if the song is empty) for your game engine.'],
        ].map(([h, t]) => el('div', { class: 'lesson' }, el('b', null, h), el('p', null, t)))),
      buttons: [{ label: 'Let’s go!', primary: true }],
    });
  };
})();

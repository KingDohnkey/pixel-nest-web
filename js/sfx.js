'use strict';
/* Pixel Nest — Sound Effect maker (one-click retro sounds you can tweak) */
(function () {
  const U = PN.util, A = PN.audio, el = U.el, ico = (n, s = 16) => PN.icon(n, s);
  const X = (PN.sfx = {});
  let meta = null, params = null, data = null, autoPlay = true, history = [];
  const $ = (id) => document.getElementById(id);

  const GROUPS = [
    ['note', 'Pitch', [
      ['freq', 'Start pitch', 40, 2400, 'log', 'Hz', 'How high or low the sound starts'],
      ['slide', 'Pitch slide', -10, 10, 'lin', '', 'Right = sound rises (jumps, power-ups). Left = sound falls (lasers, hits)'],
      ['accel', 'Slide speed-up', -20, 20, 'lin', '', 'Makes the slide speed up or slow down over time'],
      ['vibDepth', 'Wobble amount', 0, 0.5, 'lin', '', 'Vibrato: a wobbly, wavy pitch'],
      ['vibSpeed', 'Wobble speed', 0, 30, 'lin', 'Hz', 'How fast the wobble is'],
    ]],
    ['speaker', 'Volume shape', [
      ['attack', 'Fade in', 0, 1, 'lin', 's', 'Time to reach full volume (0 = instant)'],
      ['sustain', 'Hold', 0, 1.5, 'lin', 's', 'How long the sound stays loud'],
      ['punch', 'Punch', 0, 1, 'lin', '', 'An extra loud “pop” at the start'],
      ['decay', 'Fade out', 0, 2, 'lin', 's', 'Time to fade to silence'],
      ['volume', 'Volume', 0, 1, 'lin', '', 'Overall loudness'],
    ]],
    ['palette', 'Tone', [
      ['duty', 'Square width', 0.05, 0.5, 'lin', '', 'Square wave only: thinner = more nasal and buzzy'],
      ['dutySweep', 'Width sweep', -1, 1, 'lin', '', 'Changes the square width over time'],
      ['arpMult', 'Pitch jump ×', 0.5, 2.5, 'lin', '', 'Suddenly jumps the pitch (the classic coin “ding-ding”)'],
      ['arpTime', 'Jump at', 0, 1, 'lin', 's', 'When the pitch jump happens (0 = never)'],
      ['repeat', 'Repeat every', 0, 1, 'lin', 's', 'Restarts the pitch over and over (0 = off)'],
    ]],
    ['shade', 'Filters', [
      ['lpf', 'Muffle', 100, 22050, 'log', 'Hz', 'Low-pass filter: lower = more muffled and soft'],
      ['hpf', 'Thin out', 0, 4000, 'lin', 'Hz', 'High-pass filter: higher = thinner, less bass'],
      ['crush', 'Crunch', 0, 1, 'lin', '', 'Bitcrush: makes it extra crunchy and lo-fi'],
    ]],
  ];
  const toSlider = (v, lo, hi, scale) => (scale === 'log' ? (Math.log(v / lo) / Math.log(hi / lo)) * 1000 : ((v - lo) / (hi - lo)) * 1000);
  const fromSlider = (s, lo, hi, scale) => (scale === 'log' ? lo * Math.pow(hi / lo, s / 1000) : lo + ((hi - lo) * s) / 1000);
  const fmt = (v, unit) => (Math.abs(v) >= 100 ? Math.round(v) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)) + (unit ? ' ' + unit : '');

  X.build = function () {
    const root = $('sfxView');
    root.innerHTML = '';
    const name = el('input', { class: 'field view-name', id: 'sfxName', spellcheck: 'false', maxlength: 40 });
    name.addEventListener('input', () => { if (meta) { meta.name = name.value; save(); } });
    name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); });
    const auto = el('button', { class: 'chip on', id: 'sfxAuto', 'data-tip': 'Play the sound every time you change something' }, 'Auto-play');
    auto.onclick = () => { autoPlay = !autoPlay; auto.classList.toggle('on', autoPlay); };
    root.append(
      el('header', { class: 'panel view-top' },
        el('button', { class: 'btn', html: ico('left') + '<span>Sound</span>', 'data-tip': 'Back to your sounds (it saves automatically)', onclick: () => PN.shell.back() }),
        PN.iconEl('sfx', 24, 'view-emoji'), name, el('span', { class: 'crumb', id: 'sfxCrumb' }),
        el('div', { class: 'spacer' }),
        auto,
        el('button', { class: 'btn big-play', id: 'sfxPlay', html: ico('play', 18) + '<span>Play</span>', 'data-tip': 'Play <kbd>Space</kbd>', onclick: X.play }),
        el('button', { class: 'btn primary', html: ico('export') + '<span>Export WAV</span>', 'data-tip': 'Download a .wav file for your game engine', onclick: X.exportWav }),
      ),
      el('div', { class: 'sfx-body' },
        el('div', { class: 'panel sfx-side' },
          el('div', { class: 'panel-title' }, PN.iconEl('sparkle', 12, 'pt-ico'), 'Make a sound'),
          el('p', { class: 'small muted pad' }, 'Click a type — every click makes a new random version. Keep clicking until you love it!'),
          el('div', { class: 'preset-grid' }, A.sfxPresets.map((pr) => el('button', { class: 'preset-btn', onclick: () => X.generate(pr) }, PN.iconEl(pr.icon, 24, 'pe'), pr.name))),
          el('div', { class: 'row pad' },
            el('button', { class: 'btn', 'data-tip': 'Make a slightly different version of this sound', onclick: () => X.set(A.mutate(params), true) }, 'Mutate'),
            el('button', { class: 'btn', 'data-tip': 'Reset to a plain beep', onclick: () => X.set(A.sfxDefaults(), true) }, '↺ Reset')),
          el('div', { class: 'panel-title' }, PN.iconEl('clock', 12, 'pt-ico'), 'History'),
          el('div', { class: 'sfx-history', id: 'sfxHistory' }),
        ),
        el('div', { class: 'panel sfx-main' },
          el('div', { class: 'wave-box checker-soft' }, el('canvas', { id: 'sfxWave', width: 900, height: 160 })),
          el('div', { class: 'wave-row' }, el('span', { class: 'muted' }, 'Wave'),
            el('div', { class: 'seg big', id: 'sfxWaveSeg' }, [['square', '⊓ Square'], ['saw', '⟋ Saw'], ['triangle', '△ Triangle'], ['sine', '∿ Sine'], ['noise', '░ Noise']].map(([v, l]) =>
              el('button', { 'data-v': v, onclick: () => { params.wave = v; changed(); } }, l)))),
          el('div', { class: 'sfx-groups', id: 'sfxGroups' }),
        ),
      ),
    );
    const groups = $('sfxGroups');
    GROUPS.forEach(([icon, title, list]) => {
      const g = el('div', { class: 'sfx-group' }, el('h4', { class: 'row' }, PN.iconEl(icon, 12), title));
      list.forEach(([key, label, lo, hi, scale, unit, tip]) => {
        const val = el('span', { class: 'mono sv' });
        const r = el('input', { type: 'range', min: 0, max: 1000, class: 'slider', 'data-k': key });
        r.addEventListener('input', () => { params[key] = fromSlider(+r.value, lo, hi, scale); val.textContent = fmt(params[key], unit); draw(); });
        r.addEventListener('change', () => changed());
        r._sync = () => { r.value = toSlider(params[key], lo, hi, scale); val.textContent = fmt(params[key], unit); };
        g.append(el('label', { class: 'sfx-slider', 'data-tip': tip }, el('span', null, label), r, val));
      });
      groups.append(g);
    });
  };

  function syncUI() {
    document.querySelectorAll('#sfxGroups input[type=range]').forEach((r) => r._sync());
    document.querySelectorAll('#sfxWaveSeg button').forEach((b) => b.classList.toggle('on', b.dataset.v === params.wave));
  }
  function draw() {
    data = A.renderSfx(params);
    const c = $('sfxWave');
    c.width = Math.max(300, c.parentElement.clientWidth - 4);
    A.drawWave(c, data, getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  }
  function changed(noPlay) {
    syncUI();
    draw();
    if (autoPlay && !noPlay) X.play(true);
    save();
  }
  const saveNow = async () => {
    if (!meta) return;
    meta.thumb = X.thumb(params);
    meta.info = A.sfxInfo(params);
    await PN.db.saveAsset(meta, { params });
  };
  const save = U.debounce(() => saveNow().catch((e) => console.warn(e)), 500);
  X.flush = () => saveNow();

  X.thumb = function (p) {
    const c = document.createElement('canvas');
    c.width = 160; c.height = 96;
    A.drawWave(c, A.renderSfx(p), '#ff6f96', '#fff3f6');
    return c.toDataURL();
  };
  X.set = function (p, play) {
    params = Object.assign(A.sfxDefaults(), p);
    changed(!play);
  };
  X.generate = function (pr) {
    const orig = history.find((x) => x.name === 'Original');
    X.set(pr.make(), true);
    history.unshift({ name: pr.name, icon: pr.icon, params: { ...params } });
    history = history.slice(0, 12);
    if (!history.some((x) => x.name === 'Original') && orig) history.push(orig);
    renderHistory();
  };
  function renderHistory() {
    const h = $('sfxHistory');
    h.innerHTML = '';
    if (!history.length) h.append(el('div', { class: 'small muted pad' }, 'Sounds you generate show up here, so you can go back to one you liked.'));
    history.forEach((it, i) => h.append(el('button', { class: 'hist-item', onclick: () => X.set(it.params, true) }, PN.iconEl(it.icon, 12), it.name === 'Original' ? 'Original (as opened)' : `${it.name} #${history.length - i}`)));
  }
  X.play = function () {
    if (!data) draw();
    A.playData(data);
    const b = $('sfxPlay');
    b.classList.add('pulse');
    setTimeout(() => b.classList.remove('pulse'), 250);
  };
  X.exportWav = function () {
    U.download(A.wav(A.renderSfx(params)), U.safeName(meta ? meta.name : 'sound') + '.wav');
    PN.ui.toast('WAV exported');
  };
  X.open = function (m, d) {
    meta = m;
    history = [];
    $('sfxName').value = m.name;
    const p = PN.db.project(m.projectId);
    $('sfxCrumb').textContent = p ? `in ${p.name} › ${PN.cat(m.cat).name}` : '';
    params = Object.assign(A.sfxDefaults(), (d && d.params) || {});
    // keep the sound you opened in History, so trying presets can never lose it
    history = [{ name: 'Original', icon: 'save', params: { ...params } }];
    renderHistory();
    requestAnimationFrame(() => { syncUI(); draw(); });
  };
  X.show = () => requestAnimationFrame(() => { syncUI(); draw(); });
  X.keydown = function (e) {
    if (e.key === ' ') { e.preventDefault(); X.play(); }
  };
})();

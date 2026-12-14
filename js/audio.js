'use strict';
/* Pixel Nest — audio engine: retro sound-effect synth, drum machine, synth instruments, WAV export */
(function () {
  const U = PN.util;
  const A = (PN.audio = {});
  const SR = (A.SR = 44100);
  let ctx = null, current = null;

  A.ctx = function () {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  };
  A.toBuffer = function (data, sr = SR) {
    const b = new AudioBuffer({ length: Math.max(1, data.length), sampleRate: sr, numberOfChannels: 1 });
    b.copyToChannel(data, 0);
    return b;
  };
  A.playData = function (data, sr = SR) {
    const c = A.ctx();
    A.stopPreview();
    const src = c.createBufferSource();
    src.buffer = A.toBuffer(data, sr);
    src.connect(c.destination);
    src.start();
    current = src;
    return src;
  };
  A.stopPreview = function () { if (current) { try { current.stop(); } catch (e) { /* done */ } current = null; } };

  A.wav = function (data, sr = SR) {
    const n = data.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    ws(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); ws(8, 'WAVE'); ws(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    ws(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, data[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return new Blob([buf], { type: 'audio/wav' });
  };

  /** Draw a waveform into a canvas */
  A.drawWave = function (c, data, color, bg) {
    const x = c.getContext('2d'), w = c.width, h = c.height;
    x.clearRect(0, 0, w, h);
    if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); }
    x.strokeStyle = color; x.globalAlpha = 0.25; x.beginPath(); x.moveTo(0, h / 2); x.lineTo(w, h / 2); x.stroke(); x.globalAlpha = 1;
    x.fillStyle = color;
    const step = data.length / w;
    for (let i = 0; i < w; i++) {
      let mn = 1, mx = -1;
      const a = Math.floor(i * step), b = Math.min(data.length, Math.floor((i + 1) * step) + 1);
      for (let k = a; k < b; k++) { if (data[k] < mn) mn = data[k]; if (data[k] > mx) mx = data[k]; }
      if (mx < mn) continue;
      const y1 = (1 - (mx + 1) / 2) * h, y2 = (1 - (mn + 1) / 2) * h;
      x.fillRect(i, y1, 1, Math.max(1, y2 - y1));
    }
  };

  // ======================= SOUND EFFECTS =======================
  A.sfxDefaults = () => ({
    wave: 'square', volume: 0.5, freq: 440, slide: 0, accel: 0, vibDepth: 0, vibSpeed: 6,
    attack: 0, sustain: 0.12, punch: 0, decay: 0.25, duty: 0.5, dutySweep: 0,
    arpMult: 1, arpTime: 0, repeat: 0, lpf: 22050, hpf: 0, crush: 0,
  });
  A.renderSfx = function (p0, sr = SR) {
    const p = Object.assign(A.sfxDefaults(), p0);
    const total = Math.min(5, p.attack + p.sustain + p.decay + 0.01);
    const n = Math.max(1, Math.floor(total * sr));
    const out = new Float32Array(n);
    let phase = 0, lpY = 0, hpY = 0, hpPrev = 0, hold = 0, holdN = 0;
    const lpA = 1 - Math.exp((-2 * Math.PI * Math.min(p.lpf, sr * 0.45)) / sr);
    const hpA = p.hpf > 0 ? Math.exp((-2 * Math.PI * p.hpf) / sr) : 1;
    const noise = new Float32Array(32);
    const fillNoise = () => { for (let i = 0; i < 32; i++) noise[i] = Math.random() * 2 - 1; };
    fillNoise();
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const tl = p.repeat > 0.01 ? t % p.repeat : t;
      let fr = p.freq * Math.pow(2, p.slide * tl + 0.5 * p.accel * tl * tl);
      if (p.arpTime > 0 && tl >= p.arpTime) fr *= p.arpMult;
      if (p.vibDepth > 0) fr *= 1 + p.vibDepth * Math.sin(2 * Math.PI * p.vibSpeed * t);
      if (fr < 15) break;
      fr = Math.min(fr, sr * 0.45);
      phase += fr / sr;
      if (phase >= 1) { phase -= Math.floor(phase); if (p.wave === 'noise') fillNoise(); }
      let v;
      switch (p.wave) {
        case 'square': { const d = U.clamp(p.duty + p.dutySweep * t, 0.05, 0.95); v = phase < d ? 0.8 : -0.8; break; }
        case 'saw': v = 1 - 2 * phase; break;
        case 'sine': v = Math.sin(2 * Math.PI * phase); break;
        case 'triangle': v = phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase; break;
        default: v = noise[Math.floor(phase * 32) & 31];
      }
      let env;
      if (t < p.attack) env = t / p.attack;
      else if (t < p.attack + p.sustain) env = 1 + p.punch * (1 - (t - p.attack) / p.sustain);
      else env = Math.max(0, 1 - (t - p.attack - p.sustain) / Math.max(p.decay, 1e-4));
      v *= env;
      lpY += lpA * (v - lpY);
      v = lpY;
      if (p.hpf > 0) { hpY = hpA * (hpY + v - hpPrev); hpPrev = v; v = hpY; }
      if (p.crush > 0) { if (holdN <= 0) { hold = v; holdN = 1 + Math.floor(p.crush * 24); } holdN--; v = Math.round(hold * 8) / 8; }
      out[i] = Math.tanh(v * p.volume * 1.6);
    }
    const fade = Math.min(200, n);
    for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;
    return out;
  };

  const r = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const chance = (c) => Math.random() < c;
  const D = A.sfxDefaults;
  A.sfxPresets = [
    { id: 'coin', name: 'Coin', icon: 'coin', make: () => ({ ...D(), wave: pick(['square', 'triangle', 'square']), freq: r(700, 1400), sustain: r(0.03, 0.08), decay: r(0.15, 0.35), punch: r(0.3, 0.6), arpTime: r(0.04, 0.09), arpMult: pick([1.335, 1.5, 2]), duty: r(0.25, 0.5) }) },
    { id: 'laser', name: 'Laser', icon: 'laser', make: () => ({ ...D(), wave: pick(['square', 'saw', 'sine']), freq: r(600, 1600), slide: r(-6, -2.5), sustain: r(0.05, 0.15), decay: r(0.05, 0.2), duty: r(0.1, 0.5), dutySweep: r(-0.5, 0.5), vibDepth: chance(0.3) ? r(0.05, 0.2) : 0, vibSpeed: r(10, 25) }) },
    { id: 'explosion', name: 'Explosion', icon: 'explosion', make: () => ({ ...D(), wave: 'noise', freq: r(60, 250), slide: r(-1.5, 0.2), sustain: r(0.1, 0.3), punch: r(0.3, 0.8), decay: r(0.4, 1.0), lpf: r(1500, 8000), vibDepth: chance(0.5) ? r(0.1, 0.4) : 0, vibSpeed: r(5, 20) }) },
    { id: 'powerup', name: 'Power-up', icon: 'powerup', make: () => ({ ...D(), wave: pick(['square', 'saw', 'triangle']), freq: r(250, 500), slide: r(1, 3.5), sustain: r(0.15, 0.3), decay: r(0.15, 0.35), repeat: chance(0.5) ? r(0.08, 0.15) : 0, vibDepth: chance(0.4) ? r(0.02, 0.1) : 0, vibSpeed: r(8, 16), duty: r(0.2, 0.5) }) },
    { id: 'hurt', name: 'Hit / Hurt', icon: 'hurt', make: () => ({ ...D(), wave: pick(['square', 'saw', 'noise']), freq: r(200, 600), slide: r(-5, -1.5), sustain: r(0.02, 0.08), decay: r(0.1, 0.25), punch: r(0, 0.4), hpf: chance(0.5) ? r(100, 600) : 0 }) },
    { id: 'jump', name: 'Jump', icon: 'jump', make: () => ({ ...D(), wave: 'square', freq: r(250, 500), slide: r(1.5, 4), sustain: r(0.05, 0.15), decay: r(0.1, 0.25), duty: r(0.2, 0.5), hpf: chance(0.5) ? r(50, 300) : 0 }) },
    { id: 'blip', name: 'Menu Blip', icon: 'blip', make: () => ({ ...D(), wave: pick(['square', 'triangle', 'sine']), freq: r(500, 1500), sustain: r(0.02, 0.06), decay: r(0.02, 0.1), duty: r(0.25, 0.5) }) },
    { id: 'step', name: 'Footstep', icon: 'step', make: () => ({ ...D(), wave: 'noise', freq: r(80, 220), sustain: r(0.005, 0.02), decay: r(0.05, 0.12), lpf: r(1200, 4000), volume: 0.6 }) },
    { id: 'magic', name: 'Magic', icon: 'magic', make: () => ({ ...D(), wave: pick(['sine', 'triangle']), freq: r(600, 1200), slide: r(0.5, 2), sustain: r(0.2, 0.4), decay: r(0.3, 0.6), vibDepth: r(0.05, 0.15), vibSpeed: r(12, 25), repeat: r(0.06, 0.12), attack: r(0, 0.05) }) },
    { id: 'random', name: 'Surprise me', icon: 'random', make: () => ({ ...D(), wave: pick(['square', 'saw', 'sine', 'triangle', 'noise']), freq: r(80, 1800), slide: chance(0.6) ? r(-5, 5) : 0, accel: chance(0.2) ? r(-8, 8) : 0, sustain: r(0.02, 0.4), decay: r(0.05, 0.6), attack: chance(0.2) ? r(0, 0.2) : 0, punch: r(0, 0.6), vibDepth: chance(0.3) ? r(0, 0.3) : 0, vibSpeed: r(2, 25), arpTime: chance(0.3) ? r(0.03, 0.2) : 0, arpMult: r(0.5, 2), repeat: chance(0.2) ? r(0.05, 0.3) : 0, duty: r(0.1, 0.5), dutySweep: r(-0.5, 0.5), lpf: chance(0.3) ? r(800, 10000) : 22050, hpf: chance(0.2) ? r(50, 800) : 0, crush: chance(0.15) ? r(0, 0.6) : 0 }) },
  ];
  A.mutate = function (p) {
    const q = { ...p };
    const nudge = (k, amt, lo, hi) => { q[k] = U.clamp(q[k] + r(-amt, amt), lo, hi); };
    q.freq = U.clamp(q.freq * r(0.85, 1.18), 30, 3000);
    nudge('slide', 0.6, -10, 10); nudge('sustain', 0.03, 0, 1.5); nudge('decay', 0.05, 0.01, 2);
    nudge('punch', 0.1, 0, 1); nudge('duty', 0.05, 0.05, 0.5);
    if (q.vibDepth) nudge('vibDepth', 0.03, 0, 0.5);
    if (q.arpTime) nudge('arpTime', 0.02, 0, 1);
    if (q.lpf < 22050) q.lpf = U.clamp(q.lpf * r(0.8, 1.25), 200, 22050);
    return q;
  };
  A.sfxInfo = (p) => `${(Math.min(5, p.attack + p.sustain + p.decay)).toFixed(2)}s · ${p.wave}`;

  // ======================= DRUMS =======================
  A.DRUMS = [
    ['kick', 'Kick'], ['snare', 'Snare'], ['hat', 'Hi-hat'], ['openhat', 'Open hat'], ['clap', 'Clap'],
    ['tom', 'Tom'], ['rim', 'Rim'], ['crash', 'Crash'], ['shaker', 'Shaker'], ['cowbell', 'Cowbell'],
    ['chipkick', '8-bit Kick'], ['chipsnare', '8-bit Snare'], ['chiphat', '8-bit Hat'],
  ];
  function renderDrum(type) {
    const len = { kick: 0.5, snare: 0.3, hat: 0.09, openhat: 0.45, clap: 0.35, tom: 0.45, rim: 0.06, crash: 1.6, shaker: 0.14, cowbell: 0.4, chipkick: 0.25, chipsnare: 0.22, chiphat: 0.06 }[type] || 0.3;
    const n = Math.floor(len * SR), out = new Float32Array(n);
    let ph = 0, prev = 0, lp = 0, hold = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, nz = Math.random() * 2 - 1, hp = nz - prev;
      prev = nz;
      let v = 0;
      switch (type) {
        case 'kick': { const f = 45 + 115 * Math.exp(-t * 28); ph += f / SR; v = Math.sin(2 * Math.PI * ph) * Math.exp(-t * 6.5) + (t < 0.004 ? nz * 0.4 * (1 - t / 0.004) : 0); break; }
        case 'snare': ph += 190 / SR; v = hp * 0.45 * Math.exp(-t * 16) + Math.sin(2 * Math.PI * ph) * 0.55 * Math.exp(-t * 28); break;
        case 'hat': v = hp * 0.4 * Math.exp(-t * 55); break;
        case 'openhat': v = hp * 0.32 * Math.exp(-t * 7); break;
        case 'clap': {
          let e = 0.45 * Math.exp(-t * 12);
          for (let k = 0; k < 3; k++) { const tk = t - k * 0.011; if (tk >= 0) e = Math.max(e, Math.exp(-tk * 90)); }
          lp += 0.35 * (hp - lp); v = lp * 1.6 * e; break;
        }
        case 'tom': { const f = 85 + 70 * Math.exp(-t * 14); ph += f / SR; v = Math.sin(2 * Math.PI * ph) * 0.8 * Math.exp(-t * 7); break; }
        case 'rim': ph += 1700 / SR; v = (Math.abs((ph % 1) * 4 - 2) - 1) * 0.5 * Math.exp(-t * 110) + hp * 0.15 * Math.exp(-t * 200); break;
        case 'crash': lp += 0.6 * (hp - lp); v = lp * 0.35 * Math.exp(-t * 2.4); break;
        case 'shaker': v = hp * 0.3 * Math.min(1, t / 0.02) * Math.exp(-t * 30); break;
        case 'cowbell': { ph += 1 / SR; const a = (ph * 545) % 1 < 0.5 ? 1 : -1, b = (ph * 815) % 1 < 0.5 ? 1 : -1; lp += 0.3 * ((a + b) * 0.25 - lp); v = lp * Math.exp(-t * 11); break; }
        case 'chipkick': { const f = 40 + 140 * Math.exp(-t * 25); ph += f / SR; v = (ph % 1 < 0.5 ? 0.6 : -0.6) * Math.exp(-t * 14); break; }
        case 'chipsnare': if (i % 6 === 0) hold = nz; v = hold * 0.45 * Math.exp(-t * 18); break;
        case 'chiphat': if (i % 2 === 0) hold = nz; v = hold * 0.3 * Math.exp(-t * 70); break;
      }
      out[i] = v;
    }
    return out;
  }
  const drumCache = {};
  A.drumBuffer = (type) => drumCache[type] || (drumCache[type] = A.toBuffer(renderDrum(type)));

  // ======================= SYNTH INSTRUMENTS =======================
  A.INST_PRESETS = {
    'Chip Lead': { wave: 'square', a: 0.004, d: 0.12, s: 0.7, r: 0.08, cutoff: 9000, res: 0, detune: 0, vib: 0, vol: 0.45 },
    'Pulse Arp': { wave: 'pulse25', a: 0.002, d: 0.09, s: 0.35, r: 0.05, cutoff: 7000, res: 0, detune: 0, vib: 0, vol: 0.45 },
    'Soft Bass': { wave: 'triangle', a: 0.005, d: 0.2, s: 0.85, r: 0.08, cutoff: 3000, res: 0, detune: 0, vib: 0, vol: 0.8 },
    'Saw Bass': { wave: 'sawtooth', a: 0.003, d: 0.18, s: 0.55, r: 0.08, cutoff: 900, res: 6, detune: 0, vib: 0, vol: 0.55 },
    'Bell': { wave: 'sine', a: 0.002, d: 0.9, s: 0, r: 0.6, cutoff: 12000, res: 0, detune: 7, vib: 0, vol: 0.6 },
    'Warm Pad': { wave: 'sawtooth', a: 0.35, d: 0.5, s: 0.7, r: 0.8, cutoff: 1500, res: 2, detune: 14, vib: 0, vol: 0.35 },
    'Pluck': { wave: 'square', a: 0.001, d: 0.2, s: 0, r: 0.1, cutoff: 2600, res: 4, detune: 0, vib: 0, vol: 0.5 },
    'Flute': { wave: 'sine', a: 0.06, d: 0.1, s: 0.9, r: 0.15, cutoff: 6000, res: 0, detune: 0, vib: 18, vol: 0.6 },
    'Organ': { wave: 'triangle', a: 0.01, d: 0.05, s: 1, r: 0.05, cutoff: 5000, res: 0, detune: 1200, vib: 6, vol: 0.4 },
    'Noise Hit': { wave: 'noise', a: 0.001, d: 0.15, s: 0, r: 0.05, cutoff: 6000, res: 0, detune: 0, vib: 0, vol: 0.4 },
  };
  A.WAVES = [['square', 'Square'], ['pulse25', 'Thin pulse'], ['sawtooth', 'Saw'], ['triangle', 'Triangle'], ['sine', 'Sine'], ['noise', 'Noise']];
  const waveCache = new WeakMap();
  function pulseWave(c, duty) {
    let m = waveCache.get(c);
    if (!m) waveCache.set(c, (m = {}));
    if (m[duty]) return m[duty];
    const N = 64, re = new Float32Array(N), im = new Float32Array(N);
    for (let k = 1; k < N; k++) { re[k] = (2 / (k * Math.PI)) * Math.sin(2 * Math.PI * k * duty); im[k] = (2 / (k * Math.PI)) * (1 - Math.cos(2 * Math.PI * k * duty)); }
    return (m[duty] = c.createPeriodicWave(re, im));
  }
  let noiseBuf = null;
  function noiseBuffer() {
    if (noiseBuf) return noiseBuf;
    const d = new Float32Array(SR);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return (noiseBuf = A.toBuffer(d));
  }
  A.midiFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);
  A.noteName = (m) => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][m % 12] + (Math.floor(m / 12) - 1);

  /** Schedule one synth note into any AudioContext (live or offline) */
  A.synthNote = function (c, dest, inst, midi, t, dur, vel) {
    const peak = Math.max(0.0001, vel * (inst.vol == null ? 0.5 : inst.vol));
    const a = Math.max(0.001, inst.a), d = Math.max(0.001, inst.d), s = U.clamp(inst.s, 0, 1), rel = Math.max(0.01, inst.r);
    const g = c.createGain();
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = U.clamp(inst.cutoff || 8000, 60, 20000);
    f.Q.value = inst.res || 0.0001;
    f.connect(g);
    g.connect(dest);
    // envelope (truncated if the note is shorter than attack+decay)
    const off = t + Math.max(0.02, dur);
    g.gain.setValueAtTime(0, t);
    let level;
    if (off <= t + a) { level = peak * ((off - t) / a); g.gain.linearRampToValueAtTime(level, off); }
    else {
      g.gain.linearRampToValueAtTime(peak, t + a);
      if (off <= t + a + d) { level = peak + (peak * s - peak) * ((off - t - a) / d); g.gain.linearRampToValueAtTime(level, off); }
      else { level = peak * s; g.gain.linearRampToValueAtTime(level, t + a + d); g.gain.setValueAtTime(level, off); }
    }
    g.gain.linearRampToValueAtTime(0, off + rel);
    const end = off + rel + 0.05;
    const freq = A.midiFreq(midi);
    const voices = [];
    if (inst.wave === 'noise') {
      const src = c.createBufferSource();
      src.buffer = noiseBuffer();
      src.loop = true;
      src.playbackRate.value = U.clamp(freq / 440, 0.1, 8);
      voices.push(src);
    } else {
      const det = inst.detune ? [-inst.detune / 2, inst.detune / 2] : [0];
      if (inst.detune >= 1200) det.splice(0, det.length, 0, 1200);
      for (const dc of det) {
        const o = c.createOscillator();
        if (inst.wave === 'pulse25') o.setPeriodicWave(pulseWave(c, 0.25));
        else o.type = inst.wave || 'square';
        o.frequency.value = freq;
        o.detune.value = dc;
        voices.push(o);
      }
    }
    let lfo = null;
    if (inst.vib > 0) {
      lfo = c.createOscillator();
      lfo.frequency.value = 5.5;
      const lg = c.createGain();
      lg.gain.value = inst.vib;
      lfo.connect(lg);
      voices.forEach((v) => v.detune && lg.connect(v.detune));
      lfo.start(t); lfo.stop(end);
    }
    const mix = voices.length > 1 ? 1 / Math.sqrt(voices.length) : 1;
    voices.forEach((v) => {
      const vg = c.createGain();
      vg.gain.value = mix;
      v.connect(vg); vg.connect(f);
      v.start(t); v.stop(end);
    });
  };
  /** Play a pre-rendered buffer (drum or sample) */
  A.bufferNote = function (c, dest, buffer, t, rate, vol) {
    const src = c.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = c.createGain();
    g.gain.value = vol;
    src.connect(g); g.connect(dest);
    src.start(t);
  };
})();

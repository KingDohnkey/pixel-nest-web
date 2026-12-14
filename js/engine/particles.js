'use strict';
/* Pixel Nest — particle effects (sparkles, crumbs, smoke, explosions …).
   An effect is a list of settings saved with the game (made in the editor, shown in the explorer).
   Scripts use it with burst("Sparkle") or start_particles("Smoke"). Particles are plain data, not objects:
   no scripts, no collisions, so hundreds of them stay cheap. The editor preview uses this same code. */
(function () {
  const F = {};
  const MAX = 8000; // particles alive at once (oldest effects just stop adding more past this)

  /** Settings every effect has, with what they mean. Ranges are [lowest, highest]: each particle picks at random. */
  F.defaults = () => ({
    count: [6, 10], life: [0.4, 0.8], speed: [40, 90], dir: -90, spread: 360, gravity: 120, drag: 0,
    size: [2, 0], colors: ['#ffe36e', '#ffffff'], fade: true, sprite: null, spin: 0, area: 'center', rate: 20, anim: 'life',
  });
  F.PRESETS = {
    sparkle: { name: 'Sparkle', icon: 'sparkle', desc: 'Little stars that pop out and fade', fx: {} },
    crumbs: { name: 'Crumbs', icon: 'coin', desc: 'Bits that fly up and fall (great for clicks)', fx: { count: [5, 9], life: [0.5, 0.9], speed: [70, 140], dir: -90, spread: 140, gravity: 420, size: [4, 3], colors: ['#5a3522', '#a86b3f'], fade: false, area: 'object' } },
    smoke: { name: 'Smoke', icon: 'ghost', desc: 'Soft puffs that rise and grow', fx: { count: [3, 5], life: [0.8, 1.6], speed: [8, 24], dir: -90, spread: 50, gravity: -15, drag: 0.6, size: [3, 9], colors: ['#d9d0de', '#9d8fa8'], rate: 10 } },
    explosion: { name: 'Explosion', icon: 'explosion', desc: 'A fast burst in every direction', fx: { count: [24, 36], life: [0.3, 0.7], speed: [60, 190], spread: 360, gravity: 0, drag: 2.5, size: [5, 0], colors: ['#ffd36e', '#ff5d73'] } },
    magic: { name: 'Magic', icon: 'magic', desc: 'Floaty, spinning sparkles', fx: { count: [8, 12], life: [0.7, 1.2], speed: [15, 45], spread: 360, gravity: -40, size: [2, 1], colors: ['#b79cf0', '#7ec8e3'], spin: 180, area: 'object', rate: 14 } },
    confetti: { name: 'Confetti', icon: 'star', desc: 'Colorful bits for wins and level-ups', fx: { count: [20, 30], life: [1, 1.6], speed: [80, 160], dir: -90, spread: 70, gravity: 260, drag: 0.8, size: [3, 3], colors: ['#ff8fab', '#7ec8e3'], fade: false, spin: 360 } },
    dust: { name: 'Dust', icon: 'step', desc: 'A small puff for landing and running', fx: { count: [4, 6], life: [0.25, 0.45], speed: [20, 50], dir: -90, spread: 160, gravity: 30, drag: 3, size: [3, 1], colors: ['#e8dccb', '#c9b9a5'] } },
  };
  F.make = (preset) => Object.assign(F.defaults(), JSON.parse(JSON.stringify((F.PRESETS[preset] || F.PRESETS.sparkle).fx)));
  /** Older or hand-edited effects: fill in anything missing. */
  F.fix = (fx) => { const d = F.defaults(); for (const k in d) if (fx[k] === undefined) fx[k] = d[k]; return fx; };

  const rnd = (r) => (Array.isArray(r) ? r[0] + Math.random() * (r[1] - r[0]) : +r || 0);
  const hex = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '')); const n = m ? parseInt(m[1], 16) : 0xffffff; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

  /** Add n particles of an effect. Box (x, y, w, h): they start in its middle, or anywhere inside it with area "object". */
  F.spawn = function (list, fx, x, y, w, h, n, extra) {
    if (n == null) { const c = fx.count || [1, 1]; n = Math.round(c[0] + Math.random() * (c[1] - c[0])); }
    const cols = (fx.colors && fx.colors.length ? fx.colors : ['#ffffff']).map(hex);
    for (let i = 0; i < n && list.length < MAX; i++) {
      const a = ((fx.dir || 0) + (Math.random() - 0.5) * (fx.spread == null ? 360 : fx.spread)) * Math.PI / 180;
      const sp = rnd(fx.speed), life = Math.max(0.02, rnd(fx.life));
      const k = Math.random(), c0 = cols[0], c1 = cols[cols.length - 1];
      const inside = fx.area === 'object';
      list.push({
        x: inside ? x + Math.random() * w : x + w / 2, y: inside ? y + Math.random() * h : y + h / 2,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, age: 0, life,
        c: `rgb(${Math.round(c0[0] + (c1[0] - c0[0]) * k)},${Math.round(c0[1] + (c1[1] - c0[1]) * k)},${Math.round(c0[2] + (c1[2] - c0[2]) * k)})`,
        rot: Math.random() * 360, spin: (Math.random() * 2 - 1) * (fx.spin || 0), fx, ...(extra || {}),
      });
    }
  };
  /** Move every particle on by dt seconds; take out the finished ones. */
  F.update = function (list, dt) {
    let j = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      const fx = p.fx;
      p.vy += (fx.gravity || 0) * dt;
      if (fx.drag) { const k = Math.max(0, 1 - fx.drag * dt); p.vx *= k; p.vy *= k; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.rot += p.spin * dt;
      list[j++] = p;
    }
    list.length = j;
  };
  /**
   * Draw particles. ox, oy: where (0, 0) of their space is on the canvas; z: zoom.
   * spriteOf(id) gives a loaded sprite ({ frames, fps }) or null. only: draw just the ones with p.ui === only.
   */
  F.draw = function (ctx, list, ox, oy, z, spriteOf, only) {
    const R = Math.round;
    for (const p of list) {
      if (only !== undefined && !!p.ui !== only) continue;
      const fx = p.fx, k = p.age / p.life;
      const size = (fx.size ? fx.size[0] + (fx.size[1] - fx.size[0]) * k : 2);
      if (size <= 0.05) continue;
      ctx.globalAlpha = fx.fade ? Math.max(0, 1 - k) : 1;
      const sp = fx.sprite && spriteOf ? spriteOf(fx.sprite) : null;
      if (sp && sp.frames && sp.frames.length) {
        // a sprite particle: size is how big it's drawn (1 = its own size)
        // its animation: once over the particle's life (ends as it disappears), on a loop, or just the first picture
        const n = sp.frames.length;
        const f = fx.anim === 'still' ? 0 : fx.anim === 'loop' ? Math.floor(p.age * (sp.fps || 8)) % n : Math.min(n - 1, Math.floor(k * n));
        const img = sp.frames[f];
        const w = img.width * size * z, h = img.height * size * z;
        ctx.save();
        ctx.translate(R(ox + p.x * z), R(oy + p.y * z));
        if (p.spin || fx.spin) ctx.rotate(Math.round(p.rot / 15) * 15 * Math.PI / 180); // turn in steps, so pixels stay crisp
        ctx.drawImage(img, R(-w / 2), R(-h / 2), R(w), R(h));
        ctx.restore();
      } else {
        // a square of pixels: size is how many pixels wide
        const s = Math.max(1, R(size * z));
        ctx.fillStyle = p.c;
        ctx.fillRect(R(ox + p.x * z - s / 2), R(oy + p.y * z - s / 2), s, s);
      }
    }
    ctx.globalAlpha = 1;
  };
  F.MAX = MAX;
  PN.fx = F;
})();

'use strict';
/* Pixel Nest — how things look beyond their picture:
   - object looks: see-through, tint, flash, outline, glow, size (drawn on small scratch canvases)
   - lighting: a room can be dark, and objects can give off light (a darkness layer with holes cut out)
   - screen effects: CRT, scanlines, bloom, vignette, color … one GPU pass over the finished game picture. */
(function () {
  const LK = (PN.looks = {});

  // ---------------- object looks ----------------
  const scratch = [0, 1, 2].map(() => document.createElement('canvas'));
  function sized(i, w, h) {
    const c = scratch[i];
    if (c.width < w || c.height < h) { c.width = Math.max(c.width, w); c.height = Math.max(c.height, h); }
    const x = c.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none';
    x.clearRect(0, 0, w, h);
    x.imageSmoothingEnabled = false;
    return c;
  }
  /** The look of an object (from the Editor) or a playing thing. null = nothing special. */
  LK.of = function (t) {
    const L = {
      alpha: t.alpha == null ? 1 : +t.alpha, scale: t.scale == null ? 1 : +t.scale, angle: +t.angle || 0,
      tint: t.tint || '', tintAmount: t.tintAmount == null ? 0.5 : +t.tintAmount,
      outline: t.outline || '', glow: t.glow || '', glowSize: t.glowSize == null ? 4 : +t.glowSize,
      flashColor: t.fxFlashColor || '#ffffff', flashAmount: t.fxFlash > 0 && t.fxFlashDur ? Math.min(1, t.fxFlash / t.fxFlashDur) : 0,
    };
    const any = L.alpha < 1 || L.scale !== 1 || L.angle || (L.tint && L.tintAmount > 0) || L.outline || L.glow || L.flashAmount > 0;
    return any ? L : null;
  };
  /** Draw one thing with its look. drawInst(ctx, x, y) draws its plain picture with its box's top-left at x, y. */
  LK.draw = function (c, inst, X, Y, z, L, drawInst) {
    const alpha = Math.max(0, Math.min(1, L.alpha));
    if (alpha <= 0 || !(L.scale > 0)) return;
    const hw = (inst.w * z) / 2, hh = (inst.h * z) / 2;
    const cx = X + inst.x * z + hw, cy = Y + inst.y * z + hh;
    c.save();
    c.globalAlpha *= alpha;
    c.translate(Math.round(cx), Math.round(cy));
    if (L.angle) c.rotate((L.angle * Math.PI) / 180);
    if (L.scale !== 1) c.scale(L.scale, L.scale);
    const pixels = (L.tint && L.tintAmount > 0) || L.flashAmount > 0 || L.outline || L.glow;
    if (!pixels) { drawInst(c, -hw, -hh); c.restore(); return; }
    const gs = L.glow ? Math.max(1, L.glowSize) * z : 0, os = L.outline ? Math.max(1, Math.round(z)) : 0;
    const pad = Math.ceil(gs * 1.5 + os) + 2;
    const W = Math.ceil(inst.w * z) + pad * 2, H = Math.ceil(inst.h * z) + pad * 2;
    const A = sized(0, W, H), a = A.getContext('2d');
    drawInst(a, pad, pad);
    // tint and flash color the picture itself
    if ((L.tint && L.tintAmount > 0) || L.flashAmount > 0) {
      a.globalCompositeOperation = 'source-atop';
      if (L.tint && L.tintAmount > 0) { a.globalAlpha = Math.min(1, L.tintAmount); a.fillStyle = L.tint; a.fillRect(0, 0, W, H); }
      if (L.flashAmount > 0) { a.globalAlpha = L.flashAmount; a.fillStyle = L.flashColor; a.fillRect(0, 0, W, H); }
      a.globalCompositeOperation = 'source-over'; a.globalAlpha = 1;
    }
    let out = A;
    if (L.outline || L.glow) {
      // outline and glow sit behind the picture, in the shape of it
      const S = sized(1, W, H), s = S.getContext('2d');
      const shape = (color) => { s.globalCompositeOperation = 'source-over'; s.clearRect(0, 0, W, H); s.drawImage(A, 0, 0); s.globalCompositeOperation = 'source-in'; s.fillStyle = color; s.fillRect(0, 0, W, H); s.globalCompositeOperation = 'source-over'; };
      const B = sized(2, W, H), b = B.getContext('2d');
      if (L.glow) {
        shape(L.glow);
        b.filter = `blur(${Math.max(1, gs / 2)}px)`;
        b.drawImage(S, 0, 0); b.drawImage(S, 0, 0);
        b.filter = 'none';
      }
      if (L.outline) {
        shape(L.outline);
        for (const [dx, dy] of [[-os, 0], [os, 0], [0, -os], [0, os]]) b.drawImage(S, dx, dy);
      }
      b.drawImage(A, 0, 0);
      out = B;
    }
    c.drawImage(out, 0, 0, W, H, -hw - pad, -hh - pad, W, H);
    c.restore();
  };

  // ---------------- lighting ----------------
  const lightCv = document.createElement('canvas');
  /** Dark rooms: everything gets darker, and things with a light shine through. bands > 0 = pixel-style rings of light. */
  LK.light = function (ctx, opt) {
    const { dark, color, bands, lights, time } = opt;
    const W = ctx.canvas.width, H = ctx.canvas.height;
    if (lightCv.width !== W || lightCv.height !== H) { lightCv.width = W; lightCv.height = H; }
    const l = lightCv.getContext('2d');
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.globalCompositeOperation = 'source-over';
    l.clearRect(0, 0, W, H);
    l.globalAlpha = Math.max(0, Math.min(1, dark));
    l.fillStyle = color || '#0b0820';
    l.fillRect(0, 0, W, H);
    l.globalAlpha = 1;
    l.globalCompositeOperation = 'destination-out';
    const size = (lt) => lt.r * (1 + (lt.flicker || 0) * 0.12 * (Math.sin(time * 13 + lt.seed) * 0.6 + Math.sin(time * 7.3 + lt.seed * 2) * 0.4));
    const ring = (g, inner, a) => {
      if (bands > 0) for (let i = 0; i < bands; i++) { const k = 1 - i / bands, s0 = i / bands, s1 = (i + 1) / bands - 0.001; g.addColorStop(s0, `rgba(${inner},${a * k})`); g.addColorStop(Math.max(s0, s1), `rgba(${inner},${a * k})`); }
      else { g.addColorStop(0, `rgba(${inner},${a})`); g.addColorStop(0.45, `rgba(${inner},${a * 0.8})`); }
      g.addColorStop(1, `rgba(${inner},0)`);
    };
    for (const lt of lights) {
      const R = size(lt);
      if (R <= 0 || lt.x + R < 0 || lt.y + R < 0 || lt.x - R > W || lt.y - R > H) continue;
      const g = l.createRadialGradient(lt.x, lt.y, 0, lt.x, lt.y, R);
      ring(g, '0,0,0', Math.min(1, lt.power == null ? 1 : lt.power));
      l.fillStyle = g; l.fillRect(lt.x - R, lt.y - R, R * 2, R * 2);
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(lightCv, 0, 0);
    // a little of each light's color on top
    ctx.globalCompositeOperation = 'lighter';
    for (const lt of lights) {
      if (!lt.color) continue;
      const R = size(lt), [r, gg, b] = hexRgb(lt.color);
      if (R <= 0) continue;
      const g = ctx.createRadialGradient(lt.x, lt.y, 0, lt.x, lt.y, R);
      ring(g, `${r},${gg},${b}`, 0.28 * Math.min(1, dark + 0.2));
      ctx.fillStyle = g; ctx.fillRect(lt.x - R, lt.y - R, R * 2, R * 2);
    }
    ctx.restore();
  };
  function hexRgb(h) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(h).trim());
    if (!m) return [255, 220, 160];
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  // ---------------- screen effects ----------------
  // name: [label, tip, min, max, neutral]
  LK.FX = {
    crt: ['Retro TV', 'Curved glass, scanlines and dark corners, like an old TV', 0, 1, 0],
    scanlines: ['Scanlines', 'Thin dark lines between the rows of pixels', 0, 1, 0],
    bloom: ['Bloom', 'Bright things glow softly', 0, 1, 0],
    vignette: ['Dark corners', 'The edges of the screen get darker', 0, 1, 0],
    chromatic: ['Color split', 'Red and blue shift apart a little, like a cheap lens', 0, 1, 0],
    wave: ['Wobble', 'The picture waves like heat haze or underwater', 0, 1, 0],
    pixelate: ['Pixelate', 'Bigger, chunkier pixels', 0, 1, 0],
    grain: ['Film grain', 'Flickering noise, like old film', 0, 1, 0],
    brightness: ['Brightness', 'Lighter or darker', -1, 1, 0],
    contrast: ['Contrast', 'Stronger or softer differences between light and dark', -1, 1, 0],
    saturation: ['Colorfulness', 'More vivid colors, or all the way down to black and white', -1, 1, 0],
    warmth: ['Warmth', 'Warmer (orange) or colder (blue)', -1, 1, 0],
  };
  LK.PRESETS = {
    'Retro TV': { crt: 0.8, chromatic: 0.3, bloom: 0.25 },
    Dreamy: { bloom: 0.7, vignette: 0.4, saturation: 0.2, brightness: 0.1 },
    'Old film': { grain: 0.6, saturation: -0.8, vignette: 0.6, warmth: 0.4, contrast: 0.15 },
    Spooky: { vignette: 0.8, saturation: -0.5, warmth: -0.5, contrast: 0.2, grain: 0.2 },
    Underwater: { wave: 0.6, warmth: -0.6, bloom: 0.3 },
  };
  LK.active = (fx) => !!fx && Object.keys(LK.FX).some((k) => +fx[k]);
  const VS = 'attribute vec2 p; varying vec2 uv; void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }';
  const FS = `precision mediump float;
varying vec2 uv;
uniform sampler2D tex; uniform vec2 res; uniform float time;
uniform float crt, scan, bloom, vig, chroma, wave, pix, grain, bright, contrast, sat, warm;
void main() {
  vec2 p = uv;
  if (crt > 0.0) { vec2 c = p * 2.0 - 1.0; c += c * dot(c, c) * 0.07 * crt; p = c * 0.5 + 0.5; if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; } }
  if (wave > 0.0) p.x += sin(p.y * res.y * 0.12 + time * 3.0) * wave * 1.6 / res.x;
  if (pix > 0.0) { float s = 1.0 + floor(pix * 6.0); p = (floor(p * res / s) + 0.5) * s / res; }
  vec3 col;
  if (chroma > 0.0) { float o = chroma * 1.5 / res.x; col = vec3(texture2D(tex, p + vec2(o, 0.0)).r, texture2D(tex, p).g, texture2D(tex, p - vec2(o, 0.0)).b); }
  else col = texture2D(tex, p).rgb;
  if (bloom > 0.0) {
    vec3 b = vec3(0.0);
    for (int i = 0; i < 12; i++) {
      float a = float(i) * 0.5236; float r = (i < 6) ? 1.6 : 3.4;
      vec3 s = texture2D(tex, p + vec2(cos(a), sin(a)) * r / res).rgb;
      b += max(s - 0.55, 0.0);
    }
    col += b / 12.0 * bloom * 3.0;
  }
  col += bright * 0.25;
  col = (col - 0.5) * (1.0 + contrast) + 0.5;
  float g = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(g), col, 1.0 + sat);
  col += vec3(warm * 0.08, warm * 0.015, -warm * 0.08);
  float sl = max(scan, crt * 0.6);
  if (sl > 0.0) { float line = sin(p.y * res.y * 6.28318) * 0.5 + 0.5; col *= 1.0 - sl * 0.4 * (1.0 - line); }
  float vg = max(vig, crt * 0.5);
  if (vg > 0.0) { vec2 d = uv - 0.5; col *= 1.0 - vg * dot(d, d) * 1.8; }
  if (grain > 0.0) col += (fract(sin(dot(uv * (time + 1.0), vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * grain * 0.18;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;
  /** A GPU canvas that shows another canvas through the screen effects. null if this computer can't. */
  LK.screen = function (out) {
    const gl = out.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true }) || out.getContext('experimental-webgl');
    if (!gl) return null;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    let prog;
    try {
      prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    } catch (e) { console.warn('Screen effects are off:', e); return null; }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    const U = {};
    for (const n of ['res', 'time', 'crt', 'scan', 'bloom', 'vig', 'chroma', 'wave', 'pix', 'grain', 'bright', 'contrast', 'sat', 'warm']) U[n] = gl.getUniformLocation(prog, n);
    const NAMES = { crt: 'crt', scanlines: 'scan', bloom: 'bloom', vignette: 'vig', chromatic: 'chroma', wave: 'wave', pixelate: 'pix', grain: 'grain', brightness: 'bright', contrast: 'contrast', saturation: 'sat', warmth: 'warm' };
    return {
      draw(src, fx, time) {
        const dpr = window.devicePixelRatio || 1;
        const W = Math.max(1, Math.min(2560, Math.round(out.clientWidth * dpr))), H = Math.max(1, Math.min(1600, Math.round(out.clientHeight * dpr)));
        if (out.width !== W || out.height !== H) { out.width = W; out.height = H; }
        gl.viewport(0, 0, W, H);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
        gl.uniform2f(U.res, src.width, src.height);
        gl.uniform1f(U.time, time);
        for (const k in NAMES) gl.uniform1f(U[NAMES[k]], Math.max(LK.FX[k][2], Math.min(LK.FX[k][3], +fx[k] || 0)));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      },
    };
  };
})();

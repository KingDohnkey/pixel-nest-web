'use strict';
/* Pixel Nest — shared helpers. Everything hangs off one global: window.PN */
window.PN = {};
(function () {
  const U = (PN.util = {});

  U.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  U.hexToRgba = function (hex) {
    hex = String(hex || '').trim().replace('#', '');
    if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
    if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(hex)) return null;
    const n = parseInt(hex.slice(0, 6), 16);
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) : 255;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
  };
  U.hex = (c) => '#' + [c[0], c[1], c[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
  U.eq = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
  U.css = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a == null ? c[3] / 255 : a})`;

  U.rgbToHsl = function (r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return [h, s, l];
  };
  U.hslToRgb = function (h, s, l) {
    h = ((h % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r, g, b;
    if (h < 60) [r, g, b] = [c, x, 0];
    else if (h < 120) [r, g, b] = [x, c, 0];
    else if (h < 180) [r, g, b] = [0, c, x];
    else if (h < 240) [r, g, b] = [0, x, c];
    else if (h < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  };

  // ---- pixel geometry ----
  U.linePts = function (x0, y0, x1, y1) {
    const pts = [];
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (let guard = 0; guard < 100000; guard++) {
      pts.push([x0, y0]);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    return pts;
  };
  U.rectPts = function (x0, y0, x1, y1, filled) {
    const ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1);
    const pts = [];
    for (let y = ay; y <= by; y++)
      for (let x = ax; x <= bx; x++)
        if (filled || y === ay || y === by || x === ax || x === bx) pts.push([x, y]);
    return pts;
  };
  U.ellipsePts = function (x0, y0, x1, y1, filled) {
    const ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1);
    const w = bx - ax + 1, h = by - ay + 1;
    if (w <= 2 || h <= 2) return U.rectPts(ax, ay, bx, by, true);
    const cx = ax + w / 2, cy = ay + h / 2, rx = w / 2, ry = h / 2;
    const inside = (x, y) => {
      if (x < ax || x > bx || y < ay || y > by) return false;
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
      return dx * dx + dy * dy <= 1.0001;
    };
    const pts = [];
    for (let y = ay; y <= by; y++)
      for (let x = ax; x <= bx; x++) {
        if (!inside(x, y)) continue;
        if (filled || !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) pts.push([x, y]);
      }
    return pts;
  };

  U.copy = (a) => new Uint8ClampedArray(a);
  U.isEmpty = function (data) {
    for (let i = 3; i < data.length; i += 4) if (data[i]) return false;
    return true;
  };

  // tiny DOM builder
  U.el = function (tag, props, ...kids) {
    const e = document.createElement(tag);
    if (props)
      for (const k in props) {
        const v = props[k];
        if (v == null || v === false) continue;
        if (k === 'class') e.className = v;
        else if (k === 'style' && typeof v === 'object') for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) e.style.setProperty(sk, sv); else e.style[sk] = sv; }
        else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
        else if (k === 'html') e.innerHTML = v;
        else if (k === 'value') e.value = v;
        else if (v === true) e.setAttribute(k, '');
        else e.setAttribute(k, v);
      }
    for (const kid of kids.flat(3)) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return e;
  };

  U.download = function (data, filename) {
    const url = data instanceof Blob ? URL.createObjectURL(data) : data;
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    if (data instanceof Blob) setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  U.debounce = (fn, ms) => {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  };
  U.pixelMap = function (rows, colors, scale = 1) {
    const h = rows.length, w = rows[0].length;
    const c = document.createElement('canvas');
    c.width = w * scale; c.height = h * scale;
    const x = c.getContext('2d');
    for (let y = 0; y < h; y++)
      for (let i = 0; i < w; i++) {
        const col = colors[rows[y][i]];
        if (col) { x.fillStyle = col; x.fillRect(i * scale, y * scale, scale, scale); }
      }
    return c;
  };
  U.loadImage = (src) =>
    new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error('Could not read that image'));
      im.src = src;
    });
  U.readFile = (file, asText) =>
    new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = () => rej(r.error);
      asText ? r.readAsText(file) : r.readAsDataURL(file);
    });
  U.pickFile = (accept) =>
    new Promise((res) => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = accept;
      inp.onchange = () => res(inp.files && inp.files[0]);
      inp.click();
    });
  U.safeName = (s) => (String(s || '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'sprite');
  U.timeAgo = function (t) {
    const s = (Date.now() - t) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    return Math.floor(s / 86400) + ' d ago';
  };
  // small seeded random (for starter templates)
  U.rng = function (seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
})();

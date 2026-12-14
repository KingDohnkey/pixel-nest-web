'use strict';
/* Pixel Nest — tiny animated GIF encoder (no libraries needed).
   frames: array of RGBA Uint8ClampedArray (w*h*4). Pixels with alpha < 128 become transparent. */
(function () {
  function lzw(ix, minCode, out) {
    const clear = 1 << minCode, eoi = clear + 1;
    let codeSize = minCode + 1, next = eoi + 1;
    const dict = new Map();
    const bytes = [];
    let cur = 0, bits = 0;
    const emit = (c) => {
      cur |= c << bits;
      bits += codeSize;
      while (bits >= 8) { bytes.push(cur & 255); cur >>>= 8; bits -= 8; }
    };
    emit(clear);
    let prefix = ix[0];
    for (let i = 1; i < ix.length; i++) {
      const k = ix[i], key = (prefix << 8) | k;
      const f = dict.get(key);
      if (f !== undefined) { prefix = f; continue; }
      emit(prefix);
      if (next === 4096) {
        emit(clear);
        next = eoi + 1;
        codeSize = minCode + 1;
        dict.clear();
      } else {
        if (next >= 1 << codeSize) codeSize++;
        dict.set(key, next++);
      }
      prefix = k;
    }
    emit(prefix);
    emit(eoi);
    if (bits > 0) bytes.push(cur & 255);
    for (let i = 0; i < bytes.length; i += 255) {
      const n = Math.min(255, bytes.length - i);
      out.push(n);
      for (let j = 0; j < n; j++) out.push(bytes[i + j]);
    }
    out.push(0);
  }

  PN.encodeGIF = function (frames, w, h, delayMs) {
    // 1) build a palette (reduce precision if there are too many colors)
    let shift = 0, map, colors, hasTrans;
    for (;;) {
      map = new Map(); colors = []; hasTrans = false;
      const mask = (0xff << shift) & 0xff;
      let over = false;
      for (const f of frames) {
        for (let i = 0; i < f.length; i += 4) {
          if (f[i + 3] < 128) { hasTrans = true; continue; }
          const key = ((f[i] & mask) << 16) | ((f[i + 1] & mask) << 8) | (f[i + 2] & mask);
          if (!map.has(key)) { map.set(key, 0); colors.push(key); if (colors.length > 256) { over = true; break; } }
        }
        if (over) break;
      }
      if (!over && colors.length + (hasTrans ? 1 : 0) <= 256) break;
      shift++;
    }
    const mask = (0xff << shift) & 0xff;
    let idx = hasTrans ? 1 : 0;
    for (const k of colors) map.set(k, idx++);
    const total = Math.max(2, idx);
    let tableBits = 1;
    while (1 << tableBits < total) tableBits++;
    const size = 1 << tableBits;

    const out = [];
    const w16 = (v) => out.push(v & 255, (v >> 8) & 255);
    const str = (s) => { for (const ch of s) out.push(ch.charCodeAt(0)); };
    str('GIF89a');
    w16(w); w16(h);
    out.push(0x80 | ((tableBits - 1) << 4) | (tableBits - 1), 0, 0);
    const table = new Array(size).fill(0);
    for (const k of colors) table[map.get(k)] = k;
    for (let i = 0; i < size; i++) out.push((table[i] >> 16) & 255, (table[i] >> 8) & 255, table[i] & 255);
    // loop forever
    out.push(0x21, 0xff, 0x0b); str('NETSCAPE2.0'); out.push(3, 1, 0, 0, 0);

    const delay = Math.max(2, Math.round(delayMs / 10));
    const minCode = Math.max(2, tableBits);
    const ix = new Uint8Array(w * h);
    for (const f of frames) {
      out.push(0x21, 0xf9, 4, hasTrans ? (2 << 2) | 1 : 1 << 2);
      w16(delay);
      out.push(0, 0);
      out.push(0x2c); w16(0); w16(0); w16(w); w16(h); out.push(0);
      for (let p = 0, i = 0; p < ix.length; p++, i += 4) {
        ix[p] = f[i + 3] < 128 ? 0 : map.get(((f[i] & mask) << 16) | ((f[i + 1] & mask) << 8) | (f[i + 2] & mask));
      }
      out.push(minCode);
      lzw(ix, minCode, out);
    }
    out.push(0x3b);
    return new Uint8Array(out);
  };
})();

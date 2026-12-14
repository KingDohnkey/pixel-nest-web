'use strict';
/* Pixel Nest — puppets (bone animation): the rig data, posing math and the renderer.
   No screens here: this file only knows about docs and numbers, so it can be tested on its own (see design/bone-animation.md).

   A puppet is a normal sprite with a `rig`:
     bones: [{ id, name, parent, x, y, len, roll, turn, tilt }]  rest pose. x, y: where the bone starts, in its parent's space
                                                                  (the canvas for a root bone); roll in degrees. turn/tilt are for later (depth).
     parts: [{ layer, bone, pictures }]   a layer (by its saved key) that follows a bone. pictures: other layers it can swap to.
     iks:   [{ id, upper, lower, target, bend }]   two-bone IK: the end of `lower` reaches for the target bone.
     anims: [{ id, name, fps, frames, loop, keys }]
            keys[boneId] = { roll|x|y|sx|sy: [{ f, v, ease }] }   values are changes from the rest pose (sx/sy multiply)
            keys['part:' + layerKey] = { picture|show|depth: [{ f, v }] }   (always snap from key to key)
   Parts are drawn exactly where they were painted when the puppet is in its rest pose, so moving bones never moves the art. */
(function (root) {
  const RIG = {};

  // ---------------- small matrix kit: [a, b, c, d, e, f] means x' = a·x + c·y + e, y' = b·x + d·y + f ----------------
  const I = () => [1, 0, 0, 1, 0, 0];
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const inv = (m) => { const det = m[0] * m[3] - m[1] * m[2] || 1e-9; return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det]; };
  const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const local = (x, y, deg, sx = 1, sy = 1) => { const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return [c * sx, s * sx, -s * sy, c * sy, x, y]; };
  const angleOf = (m) => (Math.atan2(m[1], m[0]) * 180) / Math.PI;
  RIG.m = { I, mul, inv, apply, local, angleOf };

  // ---------------- 3D bones, flat pictures ----------------
  // A bone's world transform is 3D: [ax, ay, az, bx, by, bz, cx, cy, cz, tx, ty, tz] (its x, y, z axes, then its origin).
  // Pictures are flat cards on a bone's x/y plane, drawn without perspective, so on screen each one is still just a
  // 2D affine transform: the x and y rows of its 3D transform. z only decides what's in front.
  // Turn spins a bone around its own length (a head turning to face you), tilt leans it towards you or away.
  // Sums are written in the same order as the 2D kit, so with nothing turned the result is bit-for-bit the same.
  const mul3 = (M, N) => [
    M[0] * N[0] + M[3] * N[1] + M[6] * N[2], M[1] * N[0] + M[4] * N[1] + M[7] * N[2], M[2] * N[0] + M[5] * N[1] + M[8] * N[2],
    M[0] * N[3] + M[3] * N[4] + M[6] * N[5], M[1] * N[3] + M[4] * N[4] + M[7] * N[5], M[2] * N[3] + M[5] * N[4] + M[8] * N[5],
    M[0] * N[6] + M[3] * N[7] + M[6] * N[8], M[1] * N[6] + M[4] * N[7] + M[7] * N[8], M[2] * N[6] + M[5] * N[7] + M[8] * N[8],
    M[0] * N[9] + M[3] * N[10] + M[6] * N[11] + M[9], M[1] * N[9] + M[4] * N[10] + M[7] * N[11] + M[10], M[2] * N[9] + M[5] * N[10] + M[8] * N[11] + M[11],
  ];
  const I3 = () => [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  const rad = (d) => (d * Math.PI) / 180;
  /** A bone's own transform: move to (x, y, z), spin (roll), turn (around its length), tilt (towards you), then stretch. */
  function local3(x, y, z, roll, turn, tilt, sx = 1, sy = 1) {
    const c = Math.cos(rad(roll)), s = Math.sin(rad(roll));
    if (!turn && !tilt) return [c * sx, s * sx, 0, -s * sy, c * sy, 0, 0, 0, 1, x, y, z || 0];
    const ct = Math.cos(rad(turn || 0)), st = Math.sin(rad(turn || 0)), cl = Math.cos(rad(tilt || 0)), sl = Math.sin(rad(tilt || 0));
    // Rz(roll) · Rx(turn) · Ry(tilt) · scale
    const X = [cl, 0, -sl], Y = [0, 1, 0], Z = [sl, 0, cl]; // Ry(tilt) columns
    const rx = (v) => [v[0], ct * v[1] - st * v[2], st * v[1] + ct * v[2]]; // then Rx(turn)
    const rz = (v) => [c * v[0] - s * v[1], s * v[0] + c * v[1], v[2]]; // then Rz(roll)
    const a = rz(rx(X)), b = rz(rx(Y)), k = rz(rx(Z));
    return [a[0] * sx, a[1] * sx, a[2] * sx, b[0] * sy, b[1] * sy, b[2] * sy, k[0], k[1], k[2], x, y, z || 0];
  }
  /** The flat (screen) part of a 3D transform. */
  const flat = (M) => [M[0], M[1], M[3], M[4], M[9], M[10]];
  /** How far a bone is turned (degrees, -180..180): its y axis against the screen-flat side of its x axis. */
  function turnOf(M) {
    const L = Math.hypot(M[0], M[1]) || 1, px = -M[1] / L, py = M[0] / L;
    return (Math.atan2(M[5], M[3] * px + M[4] * py) * 180) / Math.PI;
  }
  RIG.m3 = { mul3, local3, flat, turnOf, I3 };

  // ---------------- making and finding things ----------------
  let seq = 0;
  RIG.id = (p) => p + Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 5);
  RIG.empty = () => ({ v: 1, bones: [], parts: [], iks: [], anims: [], style: 'crisp' });
  RIG.ensure = (doc) => doc.rig || (doc.rig = RIG.empty());
  RIG.has = (doc) => !!(doc && doc.rig && doc.rig.bones.length);
  RIG.bone = (rig, id) => rig.bones.find((b) => b.id === id);
  RIG.children = (rig, id) => rig.bones.filter((b) => b.parent === id);
  RIG.partOf = (rig, key) => rig.parts.find((p) => p.layer === key || (p.pictures || []).includes(key) || (p.views || []).some((v) => v.layer === key));
  /** Layers that are a part's extra picture or turn view (drawn instead of the part's own layer, never on their own). */
  RIG.altLayers = (rig) => { const s = new Set(); for (const p of rig.parts) { for (const k of p.pictures || []) s.add(k); for (const v of p.views || []) s.add(v.layer); } return s; };
  /** Bones in an order where every parent comes before its children. */
  RIG.order = function (rig) {
    const out = [], seen = new Set();
    const visit = (b) => { if (seen.has(b.id)) return; seen.add(b.id); if (b.parent) { const p = RIG.bone(rig, b.parent); if (p) visit(p); } out.push(b); };
    rig.bones.forEach(visit);
    return out;
  };

  // ---------------- keys ----------------
  const EASE = {
    smooth: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    linear: (t) => t,
    step: () => 0,
  };
  RIG.EASES = [['smooth', 'Smooth'], ['linear', 'Even'], ['step', 'Snap']];
  /** The value of one channel at frame f (keys sorted by f). Looping animations blend from the last key back to the first. */
  RIG.sample = function (keys, f, frames, loop, def, stepOnly) {
    if (!keys || !keys.length) return def;
    if (keys.length === 1) return keys[0].v;
    let i = keys.length - 1;
    while (i >= 0 && keys[i].f > f) i--;
    let a, b, span, t;
    if (i < 0) {
      if (!loop) return keys[0].v;
      a = keys[keys.length - 1]; b = keys[0]; span = frames - a.f + b.f; t = (f + frames - a.f) / span;
    } else if (i === keys.length - 1) {
      if (!loop) return keys[i].v;
      a = keys[i]; b = keys[0]; span = frames - a.f + b.f; t = (f - a.f) / span;
    } else { a = keys[i]; b = keys[i + 1]; span = b.f - a.f; t = (f - a.f) / span; }
    if (stepOnly || typeof a.v !== 'number' || span <= 0) return a.v;
    const e = EASE[a.ease || 'smooth'] || EASE.smooth;
    return a.v + (b.v - a.v) * e(Math.max(0, Math.min(1, t)));
  };
  /** Set (or replace) a key. Returns the key. */
  RIG.setKey = function (anim, target, ch, f, v, ease) {
    const k = (anim.keys[target] = anim.keys[target] || {});
    const list = (k[ch] = k[ch] || []);
    let key = list.find((x) => x.f === f);
    if (key) { key.v = v; if (ease) key.ease = ease; } else { key = { f, v }; if (ease) key.ease = ease; list.push(key); list.sort((p, q) => p.f - q.f); }
    return key;
  };
  RIG.delKeysAt = function (anim, target, f) {
    const k = anim.keys[target];
    if (!k) return 0;
    let n = 0;
    for (const ch of Object.keys(k)) { const before = k[ch].length; k[ch] = k[ch].filter((x) => x.f !== f); n += before - k[ch].length; if (!k[ch].length) delete k[ch]; }
    if (!Object.keys(k).length) delete anim.keys[target];
    return n;
  };
  /** Every frame that has a key (for one target, or all). */
  RIG.keyFrames = function (anim, target) {
    const s = new Set();
    for (const [t, chs] of Object.entries(anim.keys)) { if (target && t !== target) continue; for (const list of Object.values(chs)) for (const k of list) s.add(k.f); }
    return [...s].sort((a, b) => a - b);
  };

  // ---------------- posing ----------------
  /** Rest-pose world matrix of every bone. */
  RIG.rest = function (rig) {
    const W = {};
    for (const b of RIG.order(rig)) W[b.id] = mul(b.parent && W[b.parent] ? W[b.parent] : I(), local(b.x, b.y, b.roll));
    return W;
  };
  /** Rest pose in 3D (bones can sit in front of or behind their parent: b.z). */
  RIG.rest3 = function (rig) {
    const W = {};
    for (const b of RIG.order(rig)) W[b.id] = mul3(b.parent && W[b.parent] ? W[b.parent] : I3(), local3(b.x, b.y, b.z || 0, b.roll, b.turn || 0, b.tilt || 0));
    return W;
  };
  /** The pose at frame f of an animation (or the rest pose with no animation): world matrix per bone, plus what each part shows. */
  RIG.pose = function (rig, anim, f, extra) {
    const ord = RIG.order(rig), loop = anim ? anim.loop !== false : false, N = anim ? anim.frames : 1;
    const ch = (id, name, def) => (anim && anim.keys[id] ? RIG.sample(anim.keys[id][name], f, N, loop, def) : def);
    const lv = {}; // local values per bone
    for (const b of ord) {
      const o = (extra && extra[b.id]) || {};
      const v = (n, d) => (o[n] != null ? o[n] : ch(b.id, n, d));
      lv[b.id] = {
        x: b.x + v('x', 0), y: b.y + v('y', 0), z: b.z || 0,
        roll: b.roll + v('roll', 0), turn: (b.turn || 0) + v('turn', 0), tilt: (b.tilt || 0) + v('tilt', 0),
        sx: v('sx', 1), sy: v('sy', 1),
      };
    }
    let W3;
    const fk = () => {
      W3 = {};
      const W = {};
      for (const b of ord) { const v = lv[b.id]; W3[b.id] = mul3(b.parent && W3[b.parent] ? W3[b.parent] : I3(), local3(v.x, v.y, v.z, v.roll, v.turn, v.tilt, v.sx, v.sy)); W[b.id] = flat(W3[b.id]); }
      return W;
    };
    let W = fk();
    // two-bone IK: point the upper and lower bone so the lower bone's end lands on the target
    for (const k of rig.iks || []) {
      const up = RIG.bone(rig, k.upper), lo = RIG.bone(rig, k.lower), tg = RIG.bone(rig, k.target);
      if (!up || !lo || !tg || lo.parent !== up.id) continue;
      const F = up.parent && W3[up.parent];
      if (F && (F[2] || F[5])) { // the parent is turned: solve in its own (tilted) plane instead
        const loc = RIG.solveIKIn(F, lv[up.id], lo, lv[lo.id], W[tg.id], k.bend || 1);
        if (!loc) continue;
        lv[up.id].roll = loc.upper; lv[lo.id].roll = loc.lower;
        W = fk();
        continue;
      }
      const solved = RIG.solveIK(W, up, lo, W[tg.id], k.bend || 1);
      if (!solved) continue;
      const pw = up.parent && W[up.parent] ? angleOf(W[up.parent]) : 0;
      lv[up.id].roll = solved.upper - pw;
      lv[lo.id].roll = solved.lower - solved.upper;
      W = fk();
    }
    const parts = {};
    for (const p of rig.parts) {
      const t = 'part:' + p.layer;
      const keys = anim && anim.keys[t];
      parts[p.layer] = {
        picture: keys ? RIG.sample(keys.picture, f, N, loop, 0, true) : 0,
        show: keys ? RIG.sample(keys.show, f, N, loop, 1, true) : 1,
        depth: keys ? RIG.sample(keys.depth, f, N, loop, null, true) : null,
      };
    }
    return { W, W3, parts };
  };
  /** IK inside a turned parent's plane: the target is brought into the parent's own x/y plane first.
      Returns local rolls for the upper and lower bone, or null when the plane is seen almost edge-on. */
  RIG.solveIKIn = function (F, vu, lo, vl, T, bend) {
    const a = F[0], b = F[1], c = F[3], d = F[4], det = a * d - b * c;
    if (Math.abs(det) < 0.25 * Math.hypot(a, b, F[2]) * Math.hypot(c, d, F[5])) return null; // compared with the true (3D) axis lengths
    const dx = T[4] - F[9], dy = T[5] - F[10];
    const tx = (d * dx - c * dy) / det - vu.x, ty = (-b * dx + a * dy) / det - vu.y; // target, from the upper bone's start
    const jx = lo.x * vu.sx, jy = lo.y * vu.sy, l1 = Math.hypot(jx, jy), l2 = lo.len * vl.sx;
    if (l1 < 1e-6 || l2 < 1e-6) return null;
    const D = Math.max(Math.abs(l1 - l2) + 1e-6, Math.min(l1 + l2 - 1e-6, Math.hypot(tx, ty) || 1e-6));
    const a1 = Math.atan2(ty, tx) - bend * Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + D * D - l2 * l2) / (2 * l1 * D))));
    const upper = a1 - Math.atan2(jy, jx);
    const kx = Math.cos(a1) * l1, ky = Math.sin(a1) * l1;
    const lower = Math.atan2(ty - ky, tx - kx) - upper;
    return { upper: (upper * 180) / Math.PI, lower: (lower * 180) / Math.PI };
  };
  /** Angles (world, degrees) for an upper and lower bone so the lower bone's end reaches target matrix T's origin. */
  RIG.solveIK = function (W, up, lo, T, bend) {
    const Wu = W[up.id], Wl = W[lo.id];
    const O = [Wu[4], Wu[5]], L = [Wl[4], Wl[5]], P = [T[4], T[5]];
    const l1 = Math.hypot(L[0] - O[0], L[1] - O[1]), l2 = lo.len * Math.hypot(Wl[0], Wl[1]);
    if (l1 < 1e-6 || l2 < 1e-6) return null;
    let dx = P[0] - O[0], dy = P[1] - O[1], d = Math.hypot(dx, dy);
    if (d < 1e-6) { dx = 1e-6; d = 1e-6; }
    const dc = Math.max(Math.abs(l1 - l2) + 1e-6, Math.min(l1 + l2 - 1e-6, d));
    const base = Math.atan2(dy, dx);
    const cosA = (l1 * l1 + dc * dc - l2 * l2) / (2 * l1 * dc);
    const a1 = base - bend * Math.acos(Math.max(-1, Math.min(1, cosA)));
    // the lower bone may not start exactly on the upper bone's x-axis: correct for that offset
    const phi = Math.atan2(lo.y, lo.x);
    const upper = ((a1 - phi) * 180) / Math.PI;
    const Lx = O[0] + Math.cos(a1) * l1, Ly = O[1] + Math.sin(a1) * l1;
    const lower = (Math.atan2(P[1] - Ly, P[0] - Lx) * 180) / Math.PI;
    return { upper, lower };
  };

  // ---------------- editing bones in canvas space ----------------
  /** A new bone from canvas point (x0,y0) to (x1,y1), under `parent` (or a root bone). */
  RIG.addBone = function (rig, parent, x0, y0, x1, y1, name, z) {
    const R = RIG.rest(rig);
    const P = parent && R[parent] ? R[parent] : I();
    const [lx, ly] = apply(inv(P), x0, y0);
    const worldAng = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
    const b = { id: RIG.id('b'), name: name || 'bone' + (rig.bones.length + 1), parent: parent || null, x: round2(lx), y: round2(ly), len: Math.max(1, round2(Math.hypot(x1 - x0, y1 - y0))), roll: round2(worldAng - (parent ? angleOf(P) : 0)), turn: 0, tilt: 0 };
    if (z) b.z = round2(z);
    rig.bones.push(b);
    return b;
  };
  /** Move a bone's start and end to new canvas points, keeping its children where they are on the canvas. */
  RIG.placeBone = function (rig, id, x0, y0, x1, y1) {
    const b = RIG.bone(rig, id);
    if (!b) return;
    const before = RIG.rest(rig);
    const P = b.parent && before[b.parent] ? before[b.parent] : I();
    const [lx, ly] = apply(inv(P), x0, y0);
    b.x = round2(lx); b.y = round2(ly);
    b.len = Math.max(1, round2(Math.hypot(x1 - x0, y1 - y0)));
    b.roll = round2((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI - (b.parent ? angleOf(P) : 0));
    // children keep their canvas position: re-express them in the bone's new space
    const after = RIG.rest(rig);
    for (const c of RIG.children(rig, id)) {
      const cw = before[c.id];
      const loc = mul(inv(after[id]), cw);
      c.x = round2(loc[4]); c.y = round2(loc[5]); c.roll = round2(angleOf(loc));
    }
  };
  /** Remove a bone: its children move up to its parent (staying where they are), its parts and keys go. */
  RIG.removeBone = function (rig, id) {
    const b = RIG.bone(rig, id);
    if (!b) return;
    const before = RIG.rest(rig);
    for (const c of RIG.children(rig, id)) {
      c.parent = b.parent;
      const P = b.parent && before[b.parent] ? before[b.parent] : I();
      const loc = mul(inv(P), before[c.id]);
      c.x = round2(loc[4]); c.y = round2(loc[5]); c.roll = round2(angleOf(loc));
    }
    rig.bones = rig.bones.filter((x) => x.id !== id);
    rig.parts = rig.parts.filter((p) => p.bone !== id);
    rig.iks = (rig.iks || []).filter((k) => k.upper !== id && k.lower !== id && k.target !== id);
    for (const a of rig.anims) delete a.keys[id];
  };
  /** Bone ends in canvas space for a pose: { id: [x0, y0, x1, y1] }. */
  RIG.ends = function (rig, W) {
    const out = {};
    for (const b of rig.bones) { const m = W[b.id]; if (!m) continue; const [x1, y1] = apply(m, b.len, 0); out[b.id] = [m[4], m[5], x1, y1]; }
    return out;
  };
  const round2 = (v) => Math.round(v * 100) / 100;

  // ---------------- the renderer ----------------
  // Every output pixel is worked out backwards: which pixel of which part lands here? That gives exact control:
  // "crisp" never makes a colour that isn't in the art, and rotated parts are sampled from a 4× pixel-art
  // upscale (the RotSprite idea), so thin lines stay joined instead of breaking up.
  const cache = new WeakMap(); // cel -> { rev, box, up }
  function boxOf(cel, w, h) {
    const c = cache.get(cel);
    if (c && cel.rev != null && c.rev === cel.rev && !cel.dirty && !cel.dirtyRect) return c;
    const d = cel.data, u = new Uint32Array(d.buffer, d.byteOffset, d.length >> 2);
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      const o = y * w;
      for (let x = 0; x < w; x++) if (u[o + x] >>> 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
    }
    const e = { rev: cel.rev, box: x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, up: null };
    if (cel.rev != null && !cel.dirty && !cel.dirtyRect) cache.set(cel, e);
    return e;
  }
  /** The box around a cel's drawn pixels ({x, y, w, h}, or null when empty). Remembered until the layer changes. */
  RIG.bounds = (cel, w, h) => boxOf(cel, w, h).box;
  /** Scale2x (EPX) on 32-bit pixels: doubles the size and only ever copies existing colours. */
  function scale2x(src, w, h) {
    const out = new Uint32Array(w * 2 * h * 2), W2 = w * 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const P = src[y * w + x];
      const A = y > 0 ? src[(y - 1) * w + x] : P, D = y < h - 1 ? src[(y + 1) * w + x] : P;
      const C = x > 0 ? src[y * w + x - 1] : P, B = x < w - 1 ? src[y * w + x + 1] : P;
      const o = y * 2 * W2 + x * 2;
      out[o] = C === A && C !== D && A !== B ? A : P;
      out[o + 1] = A === B && A !== C && B !== D ? B : P;
      out[o + W2] = D === C && D !== B && C !== A ? C : P;
      out[o + W2 + 1] = B === D && B !== A && D !== C ? D : P;
    }
    return out;
  }
  /** The part's pixels (inside its box) at 4×, made once and kept until the layer changes. */
  function upscaled(e, cel, w) {
    if (e.up) return e.up;
    const b = e.box, d = cel.data, u = new Uint32Array(d.buffer, d.byteOffset, d.length >> 2);
    const src = new Uint32Array(b.w * b.h);
    for (let y = 0; y < b.h; y++) src.set(u.subarray((b.y + y) * w + b.x, (b.y + y) * w + b.x + b.w), y * b.w);
    const s2 = scale2x(src, b.w, b.h);
    e.up = scale2x(s2, b.w * 2, b.h * 2);
    return e.up;
  }
  /** Straight-alpha "over": put colour (r,g,b,a 0..255) onto out at i, with an extra opacity 0..1. */
  function over(out, i, r, g, b, a, op) {
    a = a * op;
    if (a <= 0) return;
    if (a >= 255) { out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = 255; return; }
    const da = out[i + 3];
    if (!da) { out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = a; return; }
    const A = a / 255, B = (da / 255) * (1 - A), oa = A + B;
    out[i] = (r * A + out[i] * B) / oa; out[i + 1] = (g * A + out[i + 1] * B) / oa; out[i + 2] = (b * A + out[i + 2] * B) / oa; out[i + 3] = oa * 255;
  }
  /** Draw one layer's pixels through matrix M (layer canvas space -> output space) into out (w×h RGBA). */
  /** cr: only draw inside this box of the output ({x0, y0, x1, y1}, x1/y1 not included); used by joint fills. */
  function drawPart(out, w, h, cel, docW, docH, M, op, style, cr) {
    const e = boxOf(cel, docW, docH);
    if (!e.box) return;
    if (Math.abs(M[0] * M[3] - M[1] * M[2]) < 0.02) return; // seen edge-on: a flat picture is too thin to show
    const bx = e.box, src = cel.data;
    // nearly unturned and unscaled: snap to whole pixels and copy exactly (a still puppet never shimmers)
    const ang = angleOf(M), sxs = Math.hypot(M[0], M[1]), sys = (M[0] * M[3] - M[1] * M[2]) / (sxs || 1);
    const still = Math.abs(((ang + 540) % 360) - 180) > 179.5 && Math.abs(sxs - 1) < 1e-3 && Math.abs(sys - 1) < 1e-3;
    if (still) {
      const dx = Math.round(M[4]), dy = Math.round(M[5]);
      for (let y = 0; y < bx.h; y++) {
        const oy = bx.y + y + dy;
        if (oy < 0 || oy >= h || (cr && (oy < cr.y0 || oy >= cr.y1))) continue;
        for (let x = 0; x < bx.w; x++) {
          const ox = bx.x + x + dx;
          if (ox < 0 || ox >= w || (cr && (ox < cr.x0 || ox >= cr.x1))) continue;
          const si = ((bx.y + y) * docW + bx.x + x) * 4;
          if (src[si + 3]) over(out, (oy * w + ox) * 4, src[si], src[si + 1], src[si + 2], src[si + 3], op);
        }
      }
      return;
    }
    // bounds of the moved box, clipped to the output
    const cs = [apply(M, bx.x, bx.y), apply(M, bx.x + bx.w, bx.y), apply(M, bx.x, bx.y + bx.h), apply(M, bx.x + bx.w, bx.y + bx.h)];
    const X0 = Math.max(cr ? cr.x0 : 0, Math.floor(Math.min(...cs.map((p) => p[0])))), X1 = Math.min(cr ? cr.x1 : w, Math.ceil(Math.max(...cs.map((p) => p[0]))));
    const Y0 = Math.max(cr ? cr.y0 : 0, Math.floor(Math.min(...cs.map((p) => p[1])))), Y1 = Math.min(cr ? cr.y1 : h, Math.ceil(Math.max(...cs.map((p) => p[1]))));
    const Mi = inv(M);
    if (style === 'smooth') {
      for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
        const u = Mi[0] * (x + 0.5) + Mi[2] * (y + 0.5) + Mi[4] - 0.5, v = Mi[1] * (x + 0.5) + Mi[3] * (y + 0.5) + Mi[5] - 0.5;
        const ux = Math.floor(u), vy = Math.floor(v), fx = u - ux, fy = v - vy;
        let r = 0, g = 0, b = 0, a = 0;
        for (let k = 0; k < 4; k++) {
          const sx = ux + (k & 1), sy = vy + (k >> 1);
          if (sx < bx.x || sy < bx.y || sx >= bx.x + bx.w || sy >= bx.y + bx.h) continue;
          const wgt = ((k & 1) ? fx : 1 - fx) * ((k >> 1) ? fy : 1 - fy), si = (sy * docW + sx) * 4, al = src[si + 3] * wgt;
          r += src[si] * al; g += src[si + 1] * al; b += src[si + 2] * al; a += al;
        }
        if (a > 0.5) over(out, (y * w + x) * 4, r / a, g / a, b / a, a, op);
      }
      return;
    }
    // crisp: sample the 4× upscale at the exact spot (falls back to plain pixels for very big parts)
    const big = bx.w * bx.h > 600 * 600;
    const up = big ? null : upscaled(e, cel, docW), UW = bx.w * 4, UH = bx.h * 4;
    const up8 = up ? new Uint8Array(up.buffer) : null;
    const out32 = new Uint32Array(out.buffer, out.byteOffset, out.length >> 2), solid = op >= 1;
    for (let y = Y0; y < Y1; y++) {
      // walk along the row: u and v change by a fixed step per pixel
      let u = Mi[0] * (X0 + 0.5) + Mi[2] * (y + 0.5) + Mi[4], v = Mi[1] * (X0 + 0.5) + Mi[3] * (y + 0.5) + Mi[5];
      for (let x = X0; x < X1; x++, u += Mi[0], v += Mi[1]) {
      if (up) {
        const ux = ((u - bx.x) * 4) | 0, vy = ((v - bx.y) * 4) | 0;
        if (u < bx.x || v < bx.y || ux >= UW || vy >= UH) continue;
        const px = up[vy * UW + ux], a = px >>> 24;
        if (!a) continue;
        if (a === 255 && solid) out32[y * w + x] = px;
        else { const si = (vy * UW + ux) * 4; over(out, (y * w + x) * 4, up8[si], up8[si + 1], up8[si + 2], a, op); }
      } else {
        const ux = Math.floor(u), vy = Math.floor(v);
        if (ux < bx.x || vy < bx.y || ux >= bx.x + bx.w || vy >= bx.y + bx.h) continue;
        const si = (vy * docW + ux) * 4;
        if (src[si + 3]) over(out, (y * w + x) * 4, src[si], src[si + 1], src[si + 2], src[si + 3], op);
      }
      }
    }
  }
  /** Draw the puppet in a pose. Returns RGBA pixels the size of the doc (times opts.scale, for small previews).
      opts: { out, frame, scale } */
  RIG.render = function (doc, pose, opts = {}) {
    const rig = doc.rig, k = opts.scale || 1, w = Math.max(1, Math.round(doc.w * k)), h = Math.max(1, Math.round(doc.h * k)), frame = opts.frame || 0;
    const out = opts.out || new Uint8ClampedArray(w * h * 4);
    if (opts.out) out.fill(0);
    const R = RIG.rest(rig), byKey = {};
    doc.layers.forEach((l, i) => { if (l.key) byKey[l.key] = { l, i }; });
    const alt = RIG.altLayers(rig), W3 = pose.W3, R3 = W3 && RIG.rest3(rig), zu = 96 / doc.h, Sk = [k, 0, 0, k, 0, 0]; // depth: moving 1/64 of the height towards you lifts a part 1.5 layers
    const list = [], fills = [];
    doc.layers.forEach((l, i) => {
      if (l.guide || !l.visible || alt.has(l.key)) return;
      const p = rig.parts.find((q) => q.layer === l.key);
      if (!p || !pose.W[p.bone] || !R[p.bone]) { list.push({ l, i, M: Sk, depth: i }); return; } // not pinned: stays where it is
      const ps = pose.parts[l.key] || { picture: 0, show: 1, depth: null };
      if (!ps.show) return;
      const pics = [l.key, ...(p.pictures || [])], pi = Math.max(0, Math.min(pics.length - 1, Math.round(ps.picture || 0)));
      let pick = byKey[pics[pi]] || { l }, Wf = pose.W[p.bone], depth = i;
      if (W3 && W3[p.bone]) {
        const B = W3[p.bone], B0 = R3[p.bone];
        // in front or behind: how far the part's middle has moved towards you since the rest pose (none: layer order as drawn)
        const e = boxOf(l.cels[0], doc.w, doc.h), c = e.box ? apply(inv(R[p.bone]), e.box.x + e.box.w / 2, e.box.y + e.box.h / 2) : [0, 0];
        depth = i + (B[2] * c[0] + B[5] * c[1] + B[11] - (B0[2] * c[0] + B0[5] * c[1] + B0[11])) * zu;
        // turn views: a turned part shows the picture drawn for the nearest angle
        if (B[2] || B[5]) {
          const v = pi === 0 && p.views && p.views.length ? viewFor(p.views, turnOf(B)) : null;
          if (v && byKey[v.layer]) { pick = byKey[v.layer]; Wf = flat(mul3(B, local3(0, 0, 0, 0, -v.from, 0, 1, v.flip ? -1 : 1))); }
          else if (p.round) Wf = flat(mul3(B, local3(0, 0, 0, 0, -turnOf(B), 0))); // round parts (arms, legs) look the same from every side
        }
      }
      list.push({ l: pick.l, i, M: mul(Sk, mul(Wf, inv(R[p.bone]))), depth: ps.depth != null ? ps.depth : depth, op: l.opacity });
      if (rig.jointFill !== false && pick.l === l && Wf === pose.W[p.bone]) { const f = jointFill(rig, p.bone, l, pose.W, R, doc, k); if (f) fills.push(f); }
    });
    list.sort((a, b) => a.depth - b.depth || a.i - b.i);
    // joint fill: where a bent limb leaves a wedge of empty pixels at the elbow or knee, the lower part is also drawn
    // as if it hadn't bent, inside a small circle round the joint, under everything (so it only fills empty pixels)
    if (fills.length) {
      // drawn on a spare sheet, then only the circles are copied (the picture is still empty here)
      if (!scratch || scratch.length !== out.length) scratch = new Uint8ClampedArray(out.length);
      const s32 = new Uint32Array(scratch.buffer), o32 = new Uint32Array(out.buffer, out.byteOffset, out.length >> 2);
      for (const f of fills) {
        const cel = f.l.cels[frame] || f.l.cels[0];
        if (!cel) continue;
        const x0 = Math.max(0, Math.floor(f.cx - f.r)), x1 = Math.min(w - 1, Math.ceil(f.cx + f.r)), y0 = Math.max(0, Math.floor(f.cy - f.r)), y1 = Math.min(h - 1, Math.ceil(f.cy + f.r));
        if (x1 < x0 || y1 < y0) continue;
        for (let y = y0; y <= y1; y++) s32.fill(0, y * w + x0, y * w + x1 + 1); // a clean patch to draw into
        drawPart(scratch, w, h, cel, doc.w, doc.h, f.M, f.l.opacity, rig.style || 'crisp', { x0, y0, x1: x1 + 1, y1: y1 + 1 });
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const j = y * w + x, dx = x + 0.5 - f.cx, dy = y + 0.5 - f.cy;
          if (s32[j] && !o32[j] && dx * dx + dy * dy <= f.r * f.r) o32[j] = s32[j];
        }
      }
    }
    for (const it of list) {
      const cel = it.l.cels[frame] || it.l.cels[0];
      if (cel) drawPart(out, w, h, cel, doc.w, doc.h, it.M, it.op != null ? it.op : it.l.opacity, rig.style || 'crisp');
    }
    return out;
  };
  /** A joint fill for a part whose bone is bent away from its parent (more than a few degrees): the part carried
      along with its parent as if it hadn't bent, and the circle round the joint it may fill. null = nothing to fill. */
  function jointFill(rig, id, l, W, R, doc, k) {
    const b = RIG.bone(rig, id);
    if (!b || !b.parent || !W[b.parent] || !R[b.parent]) return null;
    const rel = mul(inv(W[b.parent]), W[id]), rel0 = mul(inv(R[b.parent]), R[id]);
    const bend = Math.abs(((angleOf(rel) - angleOf(rel0) + 540) % 360) - 180);
    if (bend < 4) return null;
    const Ri = inv(R[id]), half = thickAtJoint(l.cels[0], doc.w, doc.h, Ri);
    if (!half) return null;
    const r = Math.min(half, Math.max(1, b.len * 0.6)); // the circle is as wide as the limb right at the joint
    const straight = mul(W[b.parent], rel0), [cx, cy] = apply(W[id], 0, 0);
    return { l, M: mul([k, 0, 0, k, 0, 0], mul(straight, Ri)), cx: cx * k, cy: cy * k, r: r * k };
  }
  /** Half of how thick a part is across its bone, just past the joint (its first few pixels), at rest. Kept until the
      drawing or the bone changes. 0 = nothing drawn there. */
  const thick = new WeakMap();
  let scratch = null; // spare sheet for joint fills
  function thickAtJoint(cel, docW, docH, Ri) {
    const e = boxOf(cel, docW, docH), key = (cel.rev || 0) + ':' + Ri.map((v) => v.toFixed(3)).join(',');
    const c = thick.get(cel);
    if (c && c.key === key) return c.v;
    let lo = Infinity, hi = -Infinity;
    if (e.box) {
      const bx = e.box, d = cel.data;
      for (let y = bx.y; y < bx.y + bx.h; y++) for (let x = bx.x; x < bx.x + bx.w; x++) {
        if (!d[(y * docW + x) * 4 + 3]) continue;
        const [u, v] = apply(Ri, x + 0.5, y + 0.5);
        if (u < -1 || u > 4) continue; // only near the joint
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    const v = hi > lo ? (hi - lo) / 2 : 0;
    thick.set(cel, { key, v });
    return v;
  }
  /** The turn view to show at turn t (degrees): the base picture counts as 0°. Views also work mirrored from the
      other side (a three-quarter view drawn for 45° shows, flipped, at 135°). null = the part's own picture. */
  function viewFor(views, t) {
    const at = Math.abs(t), sign = t < 0 ? -1 : 1;
    let best = { d: Math.min(at, 180 - at), v: null };
    for (const v of views) {
      const a = Math.max(1, Math.min(179, v.at || 90));
      for (const [ang, flip] of [[a, false], [180 - a, true]]) { const d = Math.abs(at - ang); if (d < best.d) best = { d, v: { layer: v.layer, from: sign * ang, flip } }; }
    }
    return best.v;
  }
  RIG.viewFor = viewFor;
  /** Every frame of an animation, as RGBA pixels. */
  RIG.bake = function (doc, anim) {
    const frames = [];
    for (let f = 0; f < anim.frames; f++) frames.push(RIG.render(doc, RIG.pose(doc.rig, anim, f)));
    return frames;
  };

  // ---------------- starter skeletons and animations (plain keys you can change) ----------------
  /** Bones for a standing figure that fills the canvas (feet at the bottom). Names match common layer names, so parts pin themselves. */
  RIG.SKELETONS = {
    humanoid: {
      name: 'Person (two legs)',
      make(w, h) {
        const cx = w / 2, s = h / 64; // laid out on a 64-tall figure, then scaled
        const P = (x, y) => [cx + x * s, h * 0.02 + y * s];
        return [
          ['hips', null, P(0, 34), P(0, 30)],
          ['body', 'hips', P(0, 30), P(0, 18)],
          ['head', 'body', P(0, 18), P(0, 4)],
          // back limbs sit a little behind the front ones, so each can be clicked
          // z: how far in front of (+) or behind (-) the body each limb sits, so turning the body swaps them round
          ['arm_back', 'body', P(-2, 20), P(-2, 28), -8 * s], ['hand_back', 'arm_back', P(-2, 28), P(-2, 35)],
          ['arm_front', 'body', P(1, 20), P(1, 28), 8 * s], ['hand_front', 'arm_front', P(1, 28), P(1, 35)],
          ['leg_back', 'hips', P(-2, 34), P(-2, 46), -3.5 * s], ['foot_back', 'leg_back', P(-2, 46), P(-2, 58)],
          ['leg_front', 'hips', P(1, 34), P(1, 46), 3.5 * s], ['foot_front', 'leg_front', P(1, 46), P(1, 58)],
          ['target_back', null, P(-2, 58), P(1, 58)], ['target_front', null, P(1, 58), P(4, 58)],
        ];
      },
      iks: [['leg_back', 'foot_back', 'target_back', 1], ['leg_front', 'foot_front', 'target_front', 1]], // 1: knees bend forward (facing right)
    },
    quadruped: {
      name: 'Animal (four legs)',
      make(w, h) {
        const s = h / 48, P = (x, y) => [w / 2 + x * s, h * 0.02 + y * s];
        return [
          ['body', null, P(-12, 22), P(12, 22)],
          ['neck', 'body', P(12, 22), P(16, 14)], ['head', 'neck', P(16, 14), P(24, 12)],
          ['tail', 'body', P(-12, 22), P(-20, 16)],
          ['leg_front_a', 'body', P(9, 24), P(9, 34), 3 * s], ['paw_front_a', 'leg_front_a', P(9, 34), P(9, 44)],
          ['leg_front_b', 'body', P(9, 24), P(9, 34), -3 * s], ['paw_front_b', 'leg_front_b', P(9, 34), P(9, 44)],
          ['leg_back_a', 'body', P(-9, 24), P(-9, 34), 3 * s], ['paw_back_a', 'leg_back_a', P(-9, 34), P(-9, 44)],
          ['leg_back_b', 'body', P(-9, 24), P(-9, 34), -3 * s], ['paw_back_b', 'leg_back_b', P(-9, 34), P(-9, 44)],
        ];
      },
      iks: [],
    },
  };
  /** Put a starter skeleton into a rig (replacing its bones). Returns the bones made, by name. */
  RIG.applySkeleton = function (rig, kind, w, h) {
    const sk = RIG.SKELETONS[kind];
    rig.bones = []; rig.parts = rig.parts.filter(() => false); rig.iks = [];
    const byName = {};
    for (const [name, parent, a, b, z] of sk.make(w, h)) byName[name] = RIG.addBone(rig, parent ? byName[parent].id : null, a[0], a[1], b[0], b[1], name, z);
    for (const [u, l, t, bend] of sk.iks) rig.iks.push({ id: RIG.id('k'), upper: byName[u].id, lower: byName[l].id, target: byName[t].id, bend });
    return byName;
  };
  /** Starter animations for a skeleton: idle, walk, jump and attack, written as ordinary keys. */
  RIG.starterAnims = function (rig, kind, h) {
    const id = (n) => (rig.bones.find((b) => b.name === n) || {}).id;
    const s = h / 64;
    const A = (name, frames, fps, loop, keys) => {
      const a = { id: RIG.id('a'), name, fps, frames, loop, keys: {} };
      for (const [bone, chn, list] of keys) { const b = id(bone); if (!b) continue; for (const [f, v, ease] of list) RIG.setKey(a, b, chn, f, chn === 'x' || chn === 'y' ? Math.round(v * s * 100) / 100 : v, ease); }
      return a;
    };
    if (kind === 'humanoid') {
      return [
        A('idle', 16, 8, true, [['hips', 'y', [[0, 0], [8, 1]]], ['body', 'roll', [[0, 0], [8, -2]]], ['head', 'roll', [[0, 0], [8, 3]]],
          ['arm_back', 'roll', [[0, 4], [8, -2]]], ['arm_front', 'roll', [[0, -4], [8, 2]]]]),
        A('walk', 16, 12, true, [
          // hips dip when the feet are apart (frames 0 and 8) and rise as the legs pass: legs never over-stretch
          ['hips', 'y', [[0, 2.5], [4, 0], [8, 2.5], [12, 0]]], ['body', 'roll', [[0, 3]]],
          ['target_front', 'x', [[0, -7], [8, 7]]], ['target_front', 'y', [[0, 0], [4, -4], [8, 0], [12, 0]]],
          ['target_back', 'x', [[0, 7], [8, -7]]], ['target_back', 'y', [[0, 0], [8, 0], [12, -4]]],
          ['arm_front', 'roll', [[0, 25], [8, -25]]], ['arm_back', 'roll', [[0, -25], [8, 25]]],
          ['hand_front', 'roll', [[0, -10], [8, -20]]], ['hand_back', 'roll', [[0, -20], [8, -10]]],
          ['head', 'roll', [[0, -2], [4, 0], [8, -2], [12, 0]]]]),
        // stays in its box (the game's physics does the rising): crouch, stretch up, tuck the legs, land
        A('jump', 12, 12, false, [
          ['hips', 'y', [[0, 0, 'smooth'], [2, 4, 'linear'], [4, -3, 'smooth'], [9, -2, 'linear'], [10, 3], [11, 0]]],
          ['body', 'sy', [[0, 1], [2, 0.9], [4, 1.08], [6, 1], [10, 0.92], [11, 1]]],
          ['target_front', 'y', [[0, 0], [2, 0], [4, -4], [6, -9], [9, -7], [10, 0]]], ['target_back', 'y', [[0, 0], [2, 0], [4, -3], [6, -8], [9, -6], [10, 0]]],
          ['target_front', 'x', [[0, 0], [5, 4], [11, 0]]], ['target_back', 'x', [[0, 0], [5, -3], [11, 0]]],
          ['arm_front', 'roll', [[0, 0], [2, 30], [5, -150], [9, -120], [11, 0]]], ['arm_back', 'roll', [[0, 0], [2, 30], [5, -140], [9, -110], [11, 0]]]]),
        A('attack', 10, 14, false, [
          ['body', 'roll', [[0, 0], [3, -12, 'linear'], [5, 14], [9, 0]]],
          ['arm_front', 'roll', [[0, 0], [3, -160, 'linear'], [5, -30], [9, 0]]], ['hand_front', 'roll', [[0, 0], [3, -20], [5, 0]]],
          ['hips', 'x', [[0, 0], [3, -2], [5, 3], [9, 0]]], ['target_front', 'x', [[0, 0], [5, 5], [9, 0]]]]),
      ];
    }
    if (kind === 'quadruped') {
      const legs = (a, b, ph) => [[a, 'roll', [[ph, 22], [(ph + 8) % 16, -22]]], [b, 'roll', [[ph, -10], [(ph + 8) % 16, 10]]]];
      return [
        A('idle', 16, 8, true, [['body', 'y', [[0, 0], [8, 0.8]]], ['tail', 'roll', [[0, -8], [8, 8]]], ['head', 'roll', [[0, 0], [8, 4]]]]),
        A('walk', 16, 12, true, [['body', 'y', [[0, 0], [4, -1], [8, 0], [12, -1]]], ['tail', 'roll', [[0, 10], [8, -10]]],
          ...legs('leg_front_a', 'paw_front_a', 0), ...legs('leg_front_b', 'paw_front_b', 8), ...legs('leg_back_a', 'paw_back_a', 8), ...legs('leg_back_b', 'paw_back_b', 0)]),
        A('jump', 12, 12, false, [['body', 'y', [[0, 0], [2, 3], [5, -5], [9, -3], [11, 0]]], ['body', 'roll', [[0, 0], [3, -15], [8, 10], [11, 0]]],
          ['leg_front_a', 'roll', [[0, 0], [5, -40], [11, 0]]], ['leg_front_b', 'roll', [[0, 0], [5, -35], [11, 0]]], ['leg_back_a', 'roll', [[0, 0], [5, 40], [11, 0]]], ['leg_back_b', 'roll', [[0, 0], [5, 35], [11, 0]]]]),
        A('attack', 10, 14, false, [['body', 'x', [[0, 0], [3, -3], [5, 6], [9, 0]]], ['neck', 'roll', [[0, 0], [3, -20], [5, 25], [9, 0]]], ['head', 'roll', [[0, 0], [5, 15], [9, 0]]]]),
      ];
    }
    return [];
  };
  /** Scale and move a whole skeleton so it stands in box {x, y, w, h}: centred, feet on the box's bottom edge.
      Reach targets don't count towards its size. Returns the scale used. */
  RIG.fitSkeleton = function (rig, box) {
    const E = RIG.ends(rig, RIG.rest(rig)), tg = new Set((rig.iks || []).map((k) => k.target));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of rig.bones) {
      if (tg.has(b.id) || !E[b.id]) continue;
      const [a, c, e, f] = E[b.id];
      x0 = Math.min(x0, a, e); x1 = Math.max(x1, a, e); y0 = Math.min(y0, c, f); y1 = Math.max(y1, c, f);
    }
    if (!isFinite(x0)) return 1;
    const ew = x1 - x0, eh = y1 - y0;
    const k = Math.min(box.h / Math.max(1, eh), ew > 1 ? box.w / ew : Infinity);
    const dx = box.x + box.w / 2 - (k * (x0 + x1)) / 2, dy = box.y + box.h - k * y1;
    for (const b of rig.bones) {
      b.x = round2(b.x * k + (b.parent ? 0 : dx)); b.y = round2(b.y * k + (b.parent ? 0 : dy)); b.len = Math.max(1, round2(b.len * k));
      if (b.z) b.z = round2(b.z * k);
    }
    return k;
  };
  /** Line every bone up with the part pinned to it: along the part's long direction (or the bone's own direction for
      roundish parts like a head), from one end to the other. Joints that were joined stay joined, and reach targets
      move to the new ends of their limbs. The drawing never moves. Returns how many bones moved. */
  RIG.fitToParts = function (doc) {
    const rig = doc.rig, w = doc.w, h = doc.h, R0 = RIG.rest(rig), E0 = RIG.ends(rig, R0), tg = new Set((rig.iks || []).map((k) => k.target));
    const seg = {};
    for (const b of rig.bones) {
      const part = rig.parts.find((p) => p.bone === b.id), l = part && doc.layers.find((x) => x.key === part.layer);
      if (!l || tg.has(b.id)) continue;
      const a = l.cels[0].data;
      let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[(y * w + x) * 4 + 3] > 127) { n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; }
      if (n < 3) continue;
      const cx = sx / n, cy = sy / n, vxx = sxx / n - cx * cx, vyy = syy / n - cy * cy, vxy = sxy / n - cx * cy;
      const tr = vxx + vyy, dt = Math.sqrt(Math.max(0, (vxx - vyy) ** 2 / 4 + vxy * vxy)), l1 = tr / 2 + dt, l2 = Math.max(1e-6, tr / 2 - dt);
      const [x0, y0, x1, y1] = E0[b.id], bl = Math.hypot(x1 - x0, y1 - y0) || 1;
      let ux = (x1 - x0) / bl, uy = (y1 - y0) / bl;
      if (l1 / l2 > 2.2) { // clearly long: use its long direction, pointing the way the bone already points
        let ex = vxy, ey = l1 - vxx;
        if (Math.hypot(ex, ey) < 1e-9) { ex = l1 - vyy; ey = vxy; }
        const el = Math.hypot(ex, ey) || 1; ex /= el; ey /= el;
        if (ex * ux + ey * uy < 0) { ex = -ex; ey = -ey; }
        if (ex * ux + ey * uy > 0.5) { ux = ex; uy = ey; } // within 60° of the bone: follow the drawing (wide hips keep an upright bone)
      }
      let t0 = Infinity, t1 = -Infinity;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[(y * w + x) * 4 + 3] > 127) { const t = (x + 0.5 - cx) * ux + (y + 0.5 - cy) * uy; if (t < t0) t0 = t; if (t > t1) t1 = t; }
      // joints sit inside the ends, about half the part's thickness in (where a rounded end turns)
      const inset = Math.min(Math.sqrt(l2) * 1.7, (t1 - t0) * 0.3);
      seg[b.id] = [cx + 0.5 + ux * (t0 + inset), cy + 0.5 + uy * (t0 + inset), cx + 0.5 + ux * (t1 - inset), cy + 0.5 + uy * (t1 - inset)];
    }
    // joined joints (a child starting where its parent ended) stay joined: meet halfway
    for (const b of rig.bones) {
      const p = b.parent && RIG.bone(rig, b.parent);
      if (!p || !seg[b.id] || !seg[p.id] || Math.hypot(E0[b.id][0] - E0[p.id][2], E0[b.id][1] - E0[p.id][3]) > 1.5) continue;
      const mx = (seg[b.id][0] + seg[p.id][2]) / 2, my = (seg[b.id][1] + seg[p.id][3]) / 2;
      seg[b.id][0] = seg[p.id][2] = mx; seg[b.id][1] = seg[p.id][3] = my;
    }
    let moved = 0;
    for (const b of RIG.order(rig)) if (seg[b.id]) { RIG.placeBone(rig, b.id, ...seg[b.id].map(round2)); moved++; }
    // reach targets go to the new ends of their limbs
    const E = RIG.ends(rig, RIG.rest(rig));
    for (const k of rig.iks || []) {
      const t = RIG.bone(rig, k.target), lo = E[k.lower];
      if (t && lo && !t.parent) { t.x = round2(lo[2]); t.y = round2(lo[3]); }
    }
    return moved;
  };
  /** A layer is going away: forget its part, its use as another part's picture, and its keys. */
  RIG.dropLayer = function (rig, key) {
    if (!rig) return;
    rig.parts = rig.parts.filter((p) => p.layer !== key);
    for (const p of rig.parts) { if (p.pictures) p.pictures = p.pictures.filter((k) => k !== key); if (p.views) p.views = p.views.filter((v) => v.layer !== key); }
    for (const a of rig.anims) delete a.keys['part:' + key];
  };
  /** Bones whose parts are round (they look the same when turned, so they never go paper-thin). */
  const ROUND = /arm|hand|leg|foot|paw|tail|neck/i;
  RIG.ROUND = ROUND;
  /** Pin every layer whose name matches a bone name (head → head, "arm front" → arm_front). Returns how many were pinned. */
  RIG.autoPin = function (doc) {
    const rig = doc.rig, norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    let n = 0;
    for (const l of doc.layers) {
      if (l.guide || !l.key || RIG.partOf(rig, l.key)) continue;
      const b = rig.bones.find((x) => norm(x.name) === norm(l.name));
      if (b) { rig.parts.push(Object.assign({ layer: l.key, bone: b.id, pictures: [] }, ROUND.test(b.name) ? { round: true } : {})); n++; }
    }
    return n;
  };

  if (root.PN) root.PN.rig = RIG;
  if (typeof module !== 'undefined' && module.exports) module.exports = RIG;
})(typeof window !== 'undefined' ? window : globalThis);

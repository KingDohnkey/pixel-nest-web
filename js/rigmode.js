'use strict';
/* Pixel Nest — Puppet mode: bones, pinning layers to bones, posing, animation keys, and turning
   each animation into an ordinary game sprite ("baking"). The maths and drawing live in rig.js;
   this file is the editor around them.

   Draw mode and Puppet mode are kept apart on purpose: the layers always hold the drawing in its
   rest pose, so painting only happens in Draw mode, and Puppet mode never changes a pixel. */
(function () {
  const U = PN.util, S = PN.state, R = PN.render, H = PN.history, RIG = PN.rig, DB = PN.db;
  const el = U.el, ico = (n, s = 16) => PN.icon(n, s), $ = (id) => document.getElementById(id);
  const toast = (m) => PN.ui.toast(m);
  const { apply, inv, angleOf } = RIG.m;
  const RM = (PN.rigmode = { on: false, tool: 'pose', anim: null, frame: 0, sel: null, hover: null, playing: false, showBones: true });

  const rig = () => S.doc && S.doc.rig;
  const curAnim = () => { const r = rig(); return (r && r.anims.find((a) => a.id === RM.anim)) || null; };
  const wrap = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
  const r1 = (v) => Math.round(v * 10) / 10;
  const targetsOf = (r) => new Set((r.iks || []).map((k) => k.target));
  const layerByKey = (key) => S.doc.layers.find((l) => l.key === key);
  const iconBtn = (icon, tip, onclick, cls = '') => el('button', { class: 'btn icon ' + cls, 'data-tip': tip, html: ico(icon), onclick });
  /** Inputs in panels: typing never reaches the canvas shortcuts, and Enter finishes. */
  const field = (inp) => { inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') inp.blur(); }); return inp; };
  const title = (icon, text, ...right) => el('div', { class: 'panel-title' }, el('span', { class: 'pt-ico', html: ico(icon, 14) }), el('span', null, text), el('div', { class: 'spacer' }), ...right);
  const TOOLS = [
    { id: 'pose', name: 'Pose', key: 'V', icon: 'pose', tip: 'Drag a bone (or its part) to rotate it. Drag its round joint to move it. Shift-drag the end of an arm or leg to reach. Drag the little turn handle, or press [ and ], to turn a part towards you. Every change makes a key on this frame.' },
    { id: 'bone', name: 'Bone', key: 'B', icon: 'bone', tip: 'Drag to draw a bone (it joins the selected bone). Drag a bone’s end, joint or middle to adjust just that bone: joined bones stay joined (hold Alt to pull one apart, Ctrl while moving the middle to bring everything attached along). Click a part to find its bone. Delete removes it.' },
    { id: 'pin', name: 'Pin', key: 'P', icon: 'pin', tip: 'Click a bone to pin the selected layer to it, so that part moves with the bone. Click again to unpin.' },
  ];

  // ---------------- undo steps ----------------
  function begin() { H.rigBegin(); }
  function end() {
    if (H.rigEnd()) { S.dirty = true; PN.emit('history'); PN.emit('edited'); }
    refresh();
  }
  function edit(fn) { begin(); const out = fn(); end(); return out; }

  // ---------------- what the canvas shows ----------------
  /** Pose mode shows the animation frame; Bone and Pin show the rest pose (the drawing as painted). */
  function shownPose() {
    const r = rig(), a = curAnim();
    if (a && (RM.tool === 'pose' || RM.playing)) return RIG.pose(r, a, RM.frame);
    return { W: RIG.rest(r), parts: RIG.pose(r, null, 0).parts };
  }
  /** Make sure every layer's pixels are current (Ctrl+Z on a brush stroke marks a cel changed: this picks it up). */
  function fresh(d) { for (const l of d.layers) if (l.cels[0]) PN.celCanvas(l.cels[0], d.w, d.h); }
  let buf = null;
  const bufFor = (d) => (buf && buf.length === d.w * d.h * 4 ? buf : (buf = new Uint8ClampedArray(d.w * d.h * 4)));
  /** Called by the canvas drawing: put the posed puppet into the canvas-sized context. False = draw normally. */
  RM.composite = function (c2) {
    const d = S.doc;
    if (!RM.on || !RIG.has(d)) return false;
    fresh(d);
    const img = RIG.render(d, shownPose(), { out: bufFor(d) });
    c2.putImageData(new ImageData(img, d.w, d.h), 0, 0);
    return true;
  };

  // ---------------- bones on top of the canvas ----------------
  RM.overlay = function (ctx, ox, oy, z) {
    const r = rig();
    if (!RM.on || !r || !r.bones.length || !RM.showBones || RM.playing) return;
    const P = shownPose(), E = RIG.ends(r, P.W), tg = targetsOf(r);
    const cur = PN.curLayer(), part = cur && r.parts.find((p) => p.layer === cur.key);
    const accent = R.colors.accent || '#ff6f9f';
    ctx.save();
    ctx.lineJoin = 'round';
    for (const b of RIG.order(r)) {
      const e = E[b.id];
      if (!e) continue;
      const X0 = ox + e[0] * z, Y0 = oy + e[1] * z, X1 = ox + e[2] * z, Y1 = oy + e[3] * z;
      const on = b.id === RM.sel, hov = b.id === RM.hover;
      const pinHere = RM.tool === 'pin' && part && part.bone === b.id;
      const fill = on ? accent : pinHere ? '#9ad77a' : hov ? 'rgba(255,255,255,.92)' : 'rgba(255,255,255,.6)';
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#2e2240';
      if (tg.has(b.id)) { // a reach target: a ring with a cross
        ctx.beginPath(); ctx.arc(X0, Y0, 7, 0, Math.PI * 2); ctx.fillStyle = on ? accent : 'rgba(255,170,70,.85)'; ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(X0 - 4, Y0); ctx.lineTo(X0 + 4, Y0); ctx.moveTo(X0, Y0 - 4); ctx.lineTo(X0, Y0 + 4); ctx.stroke();
        continue;
      }
      const len = Math.hypot(X1 - X0, Y1 - Y0);
      if (len > 2) {
        const ux = (X1 - X0) / len, uy = (Y1 - Y0) / len, w = Math.max(3, Math.min(9, len * 0.12)), m = len * 0.2;
        ctx.beginPath();
        ctx.moveTo(X0, Y0);
        ctx.lineTo(X0 + ux * m - uy * w, Y0 + uy * m + ux * w);
        ctx.lineTo(X1, Y1);
        ctx.lineTo(X0 + ux * m + uy * w, Y0 + uy * m - ux * w);
        ctx.closePath();
        ctx.fillStyle = fill; ctx.fill(); ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(X0, Y0, 3.5, 0, Math.PI * 2); ctx.fillStyle = on ? '#fff' : fill; ctx.fill(); ctx.stroke();
      if (on && RM.tool === 'pose' && curAnim()) drawTurnHandle(ctx, X0, Y0, X1, Y1, accent);
      if (on || hov) { // name tag
        ctx.font = '700 11px system-ui'; ctx.textBaseline = 'bottom';
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.strokeText(b.name, (X0 + X1) / 2 + 8, (Y0 + Y1) / 2 - 4);
        ctx.fillStyle = '#2e2240'; ctx.fillText(b.name, (X0 + X1) / 2 + 8, (Y0 + Y1) / 2 - 4);
      }
    }
    ctx.restore();
  };

  /** The turn handle of the selected bone: a little pill beside its middle (screen coordinates). */
  function turnHandleAt(X0, Y0, X1, Y1) {
    const L = Math.hypot(X1 - X0, Y1 - Y0) || 1;
    return [(X0 + X1) / 2 + ((Y1 - Y0) / L) * 18, (Y0 + Y1) / 2 - ((X1 - X0) / L) * 18]; // the side away from the name tag
  }
  function drawTurnHandle(ctx, X0, Y0, X1, Y1, accent) {
    const [hx, hy] = turnHandleAt(X0, Y0, X1, Y1);
    ctx.beginPath(); ctx.roundRect(hx - 11, hy - 7, 22, 14, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = accent; ctx.stroke();
    ctx.beginPath(); ctx.ellipse(hx, hy, 6, 3, 0, 0, Math.PI * 2); ctx.strokeStyle = '#2e2240'; ctx.lineWidth = 1.2; ctx.stroke(); // a turning ring
    ctx.beginPath(); ctx.moveTo(hx + 6, hy); ctx.lineTo(hx + 3.5, hy - 2.5); ctx.moveTo(hx + 6, hy); ctx.lineTo(hx + 7.5, hy - 3); ctx.stroke();
  }
  const screenEnds = (e, z, ox, oy) => [ox + e[0] * z, oy + e[1] * z, ox + e[2] * z, oy + e[3] * z];
  /** The pinned part under a canvas point (topmost first), as its bone. */
  function partAt(x, y) {
    const r = rig(), d = S.doc, P = shownPose(), R0 = RIG.rest(r), alt = RIG.altLayers(r);
    for (let i = d.layers.length - 1; i >= 0; i--) {
      const l = d.layers[i], p = !l.guide && l.visible && !alt.has(l.key) && r.parts.find((q) => q.layer === l.key);
      if (!p || !P.W[p.bone] || !R0[p.bone]) continue;
      const [u, v] = apply(inv(RIG.m.mul(P.W[p.bone], inv(R0[p.bone]))), x, y), ux = Math.floor(u), vy = Math.floor(v);
      if (ux >= 0 && vy >= 0 && ux < d.w && vy < d.h && l.cels[0].data[(vy * d.w + ux) * 4 + 3]) return p.bone;
    }
    return null;
  }
  /** Which bone (and which bit of it) is under a screen point. */
  function hit(sx, sy) {
    const r = rig();
    if (!r || !r.bones.length || !RM.showBones) return null;
    const E = RIG.ends(r, shownPose().W), tg = targetsOf(r), z = S.zoom, ox = Math.round(S.panX), oy = Math.round(S.panY);
    if (RM.tool === 'pose' && RM.sel && E[RM.sel] && !tg.has(RM.sel) && curAnim()) {
      const [hx, hy] = turnHandleAt(...screenEnds(E[RM.sel], z, ox, oy));
      if (Math.abs(sx - hx) < 12 && Math.abs(sy - hy) < 9) return { id: RM.sel, part: 'turn', d: 0 };
    }
    let best = null;
    const take = (id, part, d) => { if (id === RM.sel) d -= 0.5; if (!best || d < best.d) best = { id, part, d }; };
    for (const b of r.bones) {
      const e = E[b.id];
      if (!e) continue;
      const [X0, Y0, X1, Y1] = screenEnds(e, z, ox, oy);
      const ds = Math.hypot(sx - X0, sy - Y0);
      if (tg.has(b.id)) { if (ds < 10) take(b.id, 'start', ds - 3); continue; }
      const dt = Math.hypot(sx - X1, sy - Y1);
      if (dt < 8) take(b.id, 'tip', dt - 1);
      if (ds < 7) take(b.id, 'start', ds);
      const L2 = (X1 - X0) ** 2 + (Y1 - Y0) ** 2, t = L2 ? Math.max(0, Math.min(1, ((sx - X0) * (X1 - X0) + (sy - Y0) * (Y1 - Y0)) / L2)) : 0;
      const db = Math.hypot(sx - (X0 + t * (X1 - X0)), sy - (Y0 + t * (Y1 - Y0)));
      if (db < 7) take(b.id, 'body', db + 1);
    }
    if (!best && RM.tool !== 'pin') { // no bone there: the part drawn there stands for its bone
      const id = partAt((sx - ox) / z, (sy - oy) / z);
      if (id) best = { id, part: RM.tool === 'bone' ? 'select' : 'body', d: 99 };
    }
    return best;
  }
  /** A pointer event as screen and (unrounded) canvas coordinates. */
  function pt(e) {
    const rc = $('view').getBoundingClientRect(), sx = e.clientX - rc.left, sy = e.clientY - rc.top;
    return { sx, sy, x: (sx - Math.round(S.panX)) / S.zoom, y: (sy - Math.round(S.panY)) / S.zoom };
  }

  // ---------------- pointer ----------------
  let drag = null;
  RM.busy = () => !!drag;
  RM.down = function (e) {
    const p = pt(e);
    if (RM.playing) RM.togglePlay(false);
    const h = hit(p.sx, p.sy);
    if (RM.tool === 'bone') boneDown(h, p, e);
    else if (RM.tool === 'pin') pinDown(h);
    else poseDown(h, p, e);
    R.request();
  };
  RM.move = function (e) {
    const p = pt(e);
    if (!drag) {
      const h = hit(p.sx, p.sy), id = h ? h.id : null;
      if (id !== RM.hover) { RM.hover = id; R.request(); }
      $('view').style.cursor = h ? (RM.tool === 'pin' || h.part === 'select' ? 'pointer' : h.part === 'turn' ? 'ew-resize' : h.part === 'start' && RM.tool === 'pose' ? 'move' : 'grab') : RM.tool === 'bone' ? 'crosshair' : 'default';
      return;
    }
    $('view').style.cursor = 'grabbing';
    drag.move(p, e);
    RM.ver++; RM.pvDirty = true;
    R.request();
  };
  RM.up = function (e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.up) d.up(pt(e), e);
    end();
  };

  // --- Bone tool: draw and adjust bones (the rest pose) ---
  function boneDown(h, p, e) {
    const d = S.doc, r = RIG.ensure(d), rest = RIG.rest(r), E = RIG.ends(r, rest);
    begin();
    if (h) {
      RM.sel = h.id;
      if (h.part === 'select') { refresh(); return; } // a click on a part picks its bone
      const b = RIG.bone(r, h.id), e0 = E[h.id].slice(), kind = targetsOf(r).has(h.id) ? 'body' : h.part;
      const Pi = inv(b.parent ? rest[b.parent] : RIG.m.I());
      const bx = b.x, by = b.y, near = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1]) < 0.6, isTarget = targetsOf(r).has(h.id);
      // moving a whole bone: the bones joined to either of its ends stretch to stay joined (Alt: don't), the rest stay put
      const ends = (c) => [[E[c.id][0], E[c.id][1]], [e0[0], e0[1]], [e0[2], e0[3]]];
      const joinedKids = kind === 'body' && !isTarget ? RIG.children(r, b.id).filter((c) => { const [k, s0, t0] = ends(c); return near(k, s0) || near(k, t0); }).map((c) => [c.id, E[c.id].slice()]) : [];
      const joinedPar = kind === 'body' && !isTarget && b.parent && E[b.parent] && near([E[b.parent][2], E[b.parent][3]], [e0[0], e0[1]]) ? [b.parent, E[b.parent].slice()] : null;
      // bones joined at the end you drag (an elbow, a knee) stay joined, unless Alt pulls them apart
      const kids = kind === 'tip' ? RIG.children(r, b.id).filter((c) => near([E[c.id][0], E[c.id][1]], [e0[2], e0[3]])).map((c) => [c.id, E[c.id].slice()]) : [];
      const par = kind === 'start' && b.parent && E[b.parent] && near([E[b.parent][2], E[b.parent][3]], [e0[0], e0[1]]) ? [b.parent, E[b.parent].slice()] : null;
      drag = {
        move(q, ev) {
          let x = q.x, y = q.y;
          if (kind === 'tip' && ev.shiftKey) [x, y] = snapAngle(e0[0], e0[1], x, y);
          if (kind === 'tip') {
            RIG.placeBone(r, b.id, e0[0], e0[1], x, y);
            if (!ev.altKey) for (const [id, ce] of kids) RIG.placeBone(r, id, x, y, ce[2], ce[3]);
          } else if (kind === 'start') {
            if (par && !ev.altKey) RIG.placeBone(r, par[0], par[1][0], par[1][1], x, y);
            RIG.placeBone(r, b.id, x, y, e0[2], e0[3]);
          } else {
            const dx = q.x - p.x, dy = q.y - p.y;
            if (isTarget || ev.ctrlKey) { b.x = r1(bx + Pi[0] * dx + Pi[2] * dy); b.y = r1(by + Pi[1] * dx + Pi[3] * dy); return; } // Ctrl: everything attached comes along
            if (joinedPar && !ev.altKey) RIG.placeBone(r, joinedPar[0], joinedPar[1][0], joinedPar[1][1], e0[0] + dx, e0[1] + dy);
            else if (joinedPar) RIG.placeBone(r, joinedPar[0], ...joinedPar[1]);
            RIG.placeBone(r, b.id, e0[0] + dx, e0[1] + dy, e0[2] + dx, e0[3] + dy);
            for (const [id, ce] of joinedKids) RIG.placeBone(r, id, ...(ev.altKey ? ce : [ce[0] + dx, ce[1] + dy, ce[2], ce[3]])); // its far end stays put
          }
        },
      };
      return;
    }
    // a new bone: it joins the selected bone, starting from its end when you start close to it
    const parent = RM.sel && RIG.bone(r, RM.sel) && !targetsOf(r).has(RM.sel) ? RM.sel : null;
    let x0 = p.x, y0 = p.y;
    if (parent) {
      const pe = E[parent], z = S.zoom;
      if (Math.hypot((pe[2] - p.x) * z, (pe[3] - p.y) * z) < 14) { x0 = pe[2]; y0 = pe[3]; }
    }
    let made = null;
    drag = {
      move(q, ev) {
        if (!made && Math.hypot(q.sx - p.sx, q.sy - p.sy) < 4) return;
        let [x, y] = [q.x, q.y];
        if (ev.shiftKey) [x, y] = snapAngle(x0, y0, x, y);
        if (!made) { made = RIG.addBone(r, parent, x0, y0, x, y, uniqueBoneName(r, 'bone')); RM.sel = made.id; }
        else RIG.placeBone(r, made.id, x0, y0, x, y);
      },
      up() { if (!made) RM.sel = null; }, // a click on empty space just deselects
    };
  }
  function snapAngle(x0, y0, x, y) {
    const L = Math.hypot(x - x0, y - y0), a = Math.round(Math.atan2(y - y0, x - x0) / (Math.PI / 12)) * (Math.PI / 12);
    return [x0 + Math.cos(a) * L, y0 + Math.sin(a) * L];
  }
  function uniqueBoneName(r, base, skip) {
    let n = base, i = 2;
    if (base === 'bone') n = 'bone' + (r.bones.length + 1);
    while (r.bones.some((b) => b.name === n && b.id !== skip)) n = `${base}${i++}`;
    return n;
  }

  // --- Pin tool ---
  function pinDown(h) {
    const l = PN.curLayer(), r = rig();
    if (!h) { RM.sel = null; refresh(); return toast(`Click a bone to pin the selected layer (“${l.name}”) to it`); }
    if (targetsOf(r).has(h.id)) return toast('That ring is a reach target: pin parts to the bones themselves');
    RM.sel = h.id;
    edit(() => pinLayer(l, h.id));
  }
  function pinLayer(l, boneId) {
    const r = RIG.ensure(S.doc), b = RIG.bone(r, boneId);
    if (l.guide) return toast('Reference layers can’t be pinned (they’re never part of the art)');
    const ex = r.parts.find((p) => p.layer === l.key);
    if (ex && ex.bone === boneId) { r.parts = r.parts.filter((p) => p !== ex); toast(`“${l.name}” is no longer pinned`); return; }
    for (const p of r.parts) if (p.pictures) p.pictures = p.pictures.filter((k) => k !== l.key); // it stops being another part's extra picture
    if (ex) ex.bone = boneId; else r.parts.push({ layer: l.key, bone: boneId, pictures: [] });
    toast(`“${l.name}” now moves with ${b.name}`);
  }

  // --- Pose tool: every change writes keys on the current frame ---
  /** Set a key. The first key of a channel on a later frame also keeps the old value on frame 1,
      so a change happens from where you made it (one lone key would otherwise hold for the whole animation). */
  const DEF = { x: 0, y: 0, roll: 0, turn: 0, tilt: 0, sx: 1, sy: 1, picture: 0, show: 1 };
  function setK(a, id, ch, f, v) {
    const list = a.keys[id] && a.keys[id][ch];
    if ((!list || !list.length) && f !== 0) RIG.setKey(a, id, ch, 0, DEF[ch]);
    return RIG.setKey(a, id, ch, f, v);
  }
  const sampleCh = (a, id, ch, def) => RIG.sample(a.keys[id] && a.keys[id][ch], RM.frame, a.frames, a.loop !== false, def);
  function poseDown(h, p, e) {
    const a = curAnim(), r = rig();
    if (!h) { RM.sel = null; refresh(); return; }
    RM.sel = h.id;
    if (!a) { refresh(); return toast('Pick or make an animation (bottom bar) to pose in. Bone and Pin set the puppet up.'); }
    let b = RIG.bone(r, h.id);
    const P = RIG.pose(r, a, RM.frame), f = RM.frame;
    begin();
    if (h.part === 'turn') { drag = turnAroundDrag(a, b, p, RM.frame); return; }
    const ik = (r.iks || []).find((k) => k.target === b.id || k.upper === b.id || k.lower === b.id);
    if (ik && !(e.shiftKey && ik.target !== b.id) && (ik.target === b.id || h.part !== 'start')) {
      // a limb with a reach target: dragging any of it drags the target
      b = RIG.bone(r, ik.target);
      drag = moveDrag(a, b, P, p, f);
    } else if (h.part === 'start' || e.altKey) drag = moveDrag(a, b, P, p, f);
    else if (e.shiftKey && b.parent && !(ik && ik.target === b.id)) drag = reachDrag(a, b, P, f);
    else drag = turnDrag(a, b, P, p, f);
  }
  function moveDrag(a, b, P, p, f) {
    const Pi = inv(b.parent && P.W[b.parent] ? P.W[b.parent] : RIG.m.I());
    const [lx, ly] = apply(Pi, p.x, p.y), kx = sampleCh(a, b.id, 'x', 0), ky = sampleCh(a, b.id, 'y', 0);
    return {
      move(q) {
        const [nx, ny] = apply(Pi, q.x, q.y);
        setK(a, b.id, 'x', f, r1(kx + nx - lx));
        setK(a, b.id, 'y', f, r1(ky + ny - ly));
      },
    };
  }
  function turnDrag(a, b, P, p, f) {
    const W = P.W[b.id], ang = (q) => (Math.atan2(q.y - W[5], q.x - W[4]) * 180) / Math.PI;
    let last = ang(p), v = sampleCh(a, b.id, 'roll', 0);
    return {
      move(q, ev) {
        const now = ang(q);
        v += wrap(now - last); last = now;
        setK(a, b.id, 'roll', f, ev.ctrlKey ? Math.round(v / 15) * 15 : r1(v));
      },
    };
  }
  /** The turn handle: left/right turns the bone around its own length (towards you), up/down tilts it. */
  function turnAroundDrag(a, b, p, f) {
    const t0 = sampleCh(a, b.id, 'turn', 0), l0 = sampleCh(a, b.id, 'tilt', 0);
    let axis = null; // decided by the first few pixels of the drag
    return {
      move(q, ev) {
        const snap = (v) => (ev.ctrlKey ? Math.round(v / 15) * 15 : r1(v));
        const dx = q.sx - p.sx, dy = q.sy - p.sy;
        if (!axis) { if (Math.max(Math.abs(dx), Math.abs(dy)) < 4) return; axis = Math.abs(dx) >= Math.abs(dy) ? 'turn' : 'tilt'; }
        if (axis === 'turn') setK(a, b.id, 'turn', f, snap(t0 + dx));
        else setK(a, b.id, 'tilt', f, snap(l0 - dy));
      },
    };
  }
  /** [ and ]: turn the selected bone 15° on this frame (with Shift: tilt). */
  function nudgeTurn(dir, tilt) {
    const a = curAnim(), b = RM.sel && RIG.bone(rig(), RM.sel);
    if (!a || !b || RM.tool !== 'pose' || targetsOf(rig()).has(b.id)) return toast('Pick a bone in Pose mode to turn it');
    const ch = tilt ? 'tilt' : 'turn';
    edit(() => setK(a, b.id, ch, RM.frame, r1(sampleCh(a, b.id, ch, 0) + dir * 15)));
  }
  /** Shift-drag the end of a bone: it and its parent bend together so the end reaches the pointer. */
  function reachDrag(a, b, P, f) {
    const r = rig(), up = RIG.bone(r, b.parent);
    const nowUp = angleOf(P.W[up.id]), tip = apply(P.W[b.id], b.len, 0);
    const T = (x, y) => [1, 0, 0, 1, x, y];
    // keep the joint bending the way it bends now
    const pick = (W, x, y) => [1, -1].map((bend) => ({ bend, s: RIG.solveIK(W, up, b, T(x, y), bend) })).filter((o) => o.s);
    const opts = pick(P.W, tip[0], tip[1]);
    const bend = opts.length ? opts.sort((m, n) => Math.abs(wrap(m.s.upper - nowUp)) - Math.abs(wrap(n.s.upper - nowUp)))[0].bend : 1;
    const ku = sampleCh(a, up.id, 'roll', 0), kl = sampleCh(a, b.id, 'roll', 0);
    return {
      move(q) {
        const W = RIG.pose(r, a, f).W, s = RIG.solveIK(W, up, b, T(q.x, q.y), bend);
        if (!s) return;
        const pw = up.parent && W[up.parent] ? angleOf(W[up.parent]) : 0;
        setK(a, up.id, 'roll', f, r1(ku + wrap(s.upper - pw - up.roll - ku)));
        setK(a, b.id, 'roll', f, r1(kl + wrap(s.lower - s.upper - b.roll - kl)));
      },
    };
  }

  // ---------------- keyboard ----------------
  let clip = null;
  /** Keys in Puppet mode. Returns true when handled (anything else that would draw is ignored by the caller). */
  RM.key = function (e) {
    const k = e.key, ctrl = e.ctrlKey || e.metaKey, lower = k.length === 1 ? k.toLowerCase() : k;
    if (ctrl) {
      if (lower === 'c') { e.preventDefault(); copyPose(); return true; }
      if (lower === 'v') { e.preventDefault(); pastePose(); return true; }
      if (['a', 'x', 'd'].includes(lower)) { e.preventDefault(); return true; } // selections are a Draw-mode thing
      return false;
    }
    if (e.repeat && !['ArrowLeft', 'ArrowRight'].includes(k)) return true;
    const tool = TOOLS.find((t) => t.key.toLowerCase() === lower);
    if (tool) { RM.setTool(tool.id); return true; }
    switch (k) {
      case 'Enter': RM.togglePlay(); return true;
      case 'ArrowLeft': goto(RM.frame - 1); return true;
      case 'ArrowRight': goto(RM.frame + 1); return true;
      case 'Home': goto(0); return true;
      case 'Escape': RM.sel = null; refresh(); return true;
      case 'h': case 'H': RM.showBones = !RM.showBones; RM.buildOptions(); R.request(); return true;
      case 'Delete': case 'Backspace': deleteSomething(); return true;
      case '[': case '{': nudgeTurn(-1, e.shiftKey); return true;
      case ']': case '}': nudgeTurn(1, e.shiftKey); return true;
    }
    return false;
  };
  function deleteSomething() {
    const r = rig();
    if (!r) return;
    if (RM.tool === 'pose') return deleteKeys();
    if (!RM.sel) return;
    const b = RIG.bone(r, RM.sel);
    edit(() => RIG.removeBone(r, RM.sel));
    RM.sel = null;
    toast(`Removed the bone “${b.name}” (Ctrl+Z brings it back)`);
    refresh();
  }

  // ---------------- tools, options bar ----------------
  RM.setTool = function (id) {
    RM.tool = id;
    if (id === 'pose' && !curAnim() && rig() && rig().anims.length) RM.anim = rig().anims[0].id;
    RM.buildToolbar(); RM.buildOptions(); refresh();
  };
  RM.buildToolbar = function () {
    const tb = $('toolbar');
    tb.innerHTML = '';
    tb.append(el('button', { class: 'tool-btn mode-btn', 'data-tip': '<b>Back to drawing</b><br><small>Paint the puppet’s parts (each on its own layer)</small>', html: ico('pencil', 20), onclick: () => RM.exit() }));
    tb.append(el('div', { class: 'tool-sep' }));
    for (const t of TOOLS) tb.append(el('button', { class: 'tool-btn' + (RM.tool === t.id ? ' active' : ''), 'data-tip': `<b>${t.name}</b> <kbd>${t.key}</kbd><br><small>${t.tip}</small>`, html: ico(t.icon, 20), onclick: () => RM.setTool(t.id) }));
    tb.append(el('div', { class: 'spacer' }));
  };
  RM.buildOptions = function () {
    const bar = $('optionsbar'), t = TOOLS.find((x) => x.id === RM.tool), a = curAnim();
    bar.innerHTML = '';
    bar.append(el('div', { class: 'opt-tool', html: ico(t.icon, 16) + `<b>${t.name}</b>` }));
    let state;
    if (RM.tool === 'pose') state = a ? el('span', { class: 'rig-state on' }, `Posing “${a.name}”, frame ${RM.frame + 1}: changes make keys here`) : el('span', { class: 'rig-state' }, 'No animation picked: make one in the bottom bar');
    else state = el('span', { class: 'rig-state' }, 'Setting up: this changes the puppet in every animation');
    bar.append(state, el('div', { class: 'spacer' }), el('div', { class: 'opt-tip' }, PN.iconEl('help', 12), t.tip), el('div', { class: 'vsep' }));
    const chip = el('button', { class: 'chip' + (RM.showBones ? ' on' : ''), 'data-tip': 'Show the bones <kbd>H</kbd>', onclick: () => { RM.showBones = !RM.showBones; RM.buildOptions(); R.request(); } }, el('span', { html: ico('bone', 14) }), el('span', null, 'Bones'));
    bar.append(chip);
  };

  // ---------------- the Puppet panel (sidebar) ----------------
  function buildPanel() {
    let root = $('rigPanel');
    if (!root) { root = el('div', { id: 'rigPanel', class: 'panel rig-panel' }); $('sidebar').insertBefore(root, $('layersPanel')); }
    const keepScroll = root.querySelector('.rig-bones') ? root.querySelector('.rig-bones').scrollTop : 0;
    root.innerHTML = '';
    const d = S.doc, r = rig();
    root.append(title('bone', 'Puppet'));
    if (!RIG.has(d)) {
      root.append(
        el('p', { class: 'rig-help' }, 'Draw each body part on its own layer. Name the layers like the bones (head, body, arm_front, leg_back…) and they pin themselves. Then pick a skeleton:'),
        el('div', { class: 'rig-starters' }, Object.entries(RIG.SKELETONS).map(([k, s]) => el('button', { class: 'btn', onclick: () => startSkeleton(k) }, s.name))),
        el('p', { class: 'rig-help muted' }, 'Or draw your own bones with the Bone tool (B).'));
      return;
    }
    const tg = targetsOf(r), list = el('div', { class: 'rig-bones' });
    const count = (id) => r.parts.filter((p) => p.bone === id).length;
    const walk = (parent, depth) => {
      for (const b of r.bones.filter((x) => (x.parent || null) === parent)) {
        const n = count(b.id);
        list.append(el('div', { class: 'rig-bone' + (b.id === RM.sel ? ' on' : ''), style: { paddingLeft: 6 + depth * 11 + 'px' }, onclick: () => { RM.sel = b.id === RM.sel ? null : b.id; refresh(); } },
          el('span', { class: 'rb-ico', html: ico(tg.has(b.id) ? 'pose' : 'bone', 12) }), el('span', { class: 'rb-name' }, b.name),
          tg.has(b.id) ? el('span', { class: 'badge' }, 'target') : n ? el('span', { class: 'badge', 'data-tip': `${n} part${n > 1 ? 's' : ''} pinned` }, n) : null));
        walk(b.id, depth + 1);
      }
    };
    walk(null, 0);
    root.append(list);
    requestAnimationFrame(() => { list.scrollTop = keepScroll; });
    const b = RM.sel && RIG.bone(r, RM.sel);
    if (b) root.append(boneSection(r, b, tg.has(b.id)));
    // footer: unpinned parts, style
    const unpinned = d.layers.filter((l) => !l.guide && !RIG.partOf(r, l.key));
    const style = el('div', { class: 'seg', 'data-tip': '<b>Crisp</b>: turned parts stay pure pixel art (no new colours).<br><b>Smooth</b>: soft edges, for big painted art.' },
      ...[['crisp', 'Crisp'], ['smooth', 'Smooth']].map(([v, n]) => el('button', { class: (r.style || 'crisp') === v ? 'on' : '', onclick: () => edit(() => { r.style = v; }) }, n)));
    root.append(el('div', { class: 'rig-foot' },
      unpinned.length ? el('button', { class: 'btn tiny', 'data-tip': 'Pin layers whose names match a bone name', onclick: () => { const n = edit(() => RIG.autoPin(d)); toast(n ? `Pinned ${n} layer${n > 1 ? 's' : ''} by name` : 'No layer names match a bone name: use the Pin tool (P)'); } }, `${unpinned.length} not pinned · Auto-pin`) : el('span', { class: 'small muted' }, 'All parts pinned'),
      el('div', { class: 'spacer' }),
      el('button', { class: 'chip mini' + (r.jointFill !== false ? ' on' : ''), 'data-tip': '<b>Fill joints</b>: when an elbow or knee bends, the gap that opens on the outside is filled with the limb’s own pixels.', onclick: () => edit(() => { r.jointFill = r.jointFill === false; }) }, 'Fill joints'),
      style));
    if (RM.tool === 'bone' && r.parts.length) root.append(el('button', { class: 'btn tiny wide', 'data-tip': 'Moves every bone to run along the part pinned to it, with joints where the parts meet. Your drawing doesn’t move.', onclick: lineUp }, 'Line the bones up with the parts'));
  }
  function lineUp() {
    const n = edit(() => RIG.fitToParts(S.doc));
    toast(n ? `Lined up ${n} bone${n > 1 ? 's' : ''} with their parts. Check the joints (elbows, knees) and drag any that look off.` : 'Pin some layers to bones first');
  }
  function boneSection(r, b, isTarget) {
    const box = el('div', { class: 'rig-sel' }), a = curAnim(), d = S.doc;
    const name = el('input', { class: 'field', value: b.name, maxlength: 30, 'data-tip': 'Bone name (layers with the same name pin themselves)' });
    field(name);
    name.addEventListener('change', () => { const v = name.value.trim().replace(/\s+/g, '_').slice(0, 30); if (v && v !== b.name) edit(() => { b.name = uniqueBoneName(r, v, b.id); }); });
    box.append(el('div', { class: 'rig-row' }, name, iconBtn('trash', 'Remove this bone <kbd>Delete</kbd> (in Bone tool)', () => { RM.sel = b.id; const t = RM.tool; RM.tool = 'bone'; deleteSomething(); RM.tool = t; }, 'tiny')));
    // pose numbers for this frame
    if (a && RM.tool === 'pose') {
      const num = (label, ch, def, step, tip) => {
        const inp = field(el('input', { type: 'number', class: 'field num', step, value: r1(sampleCh(a, b.id, ch, def)) }));
        inp.addEventListener('change', () => { const v = parseFloat(inp.value); if (isFinite(v)) edit(() => setK(a, b.id, ch, RM.frame, ch === 'sx' || ch === 'sy' ? Math.max(-4, Math.min(4, v)) : v)); });
        return el('label', { class: 'rig-num', 'data-tip': tip }, el('span', null, label), inp);
      };
      box.append(el('div', { class: 'rig-nums' },
        isTarget ? null : num('Rotate', 'roll', 0, 1, 'Rotate (degrees) on this frame, like a clock hand'),
        isTarget ? null : num('Turn', 'turn', 0, 5, 'Turn around its own length (degrees), like a head turning to face you. 90 faces you, 180 faces the other way. <kbd>[</kbd> <kbd>]</kbd>'),
        isTarget ? null : num('Tilt', 'tilt', 0, 5, 'Lean towards you (degrees), like an arm reaching out of the screen. <kbd>Shift</kbd>+<kbd>[</kbd> <kbd>]</kbd>'),
        num('Move x', 'x', 0, 1, 'Move sideways (pixels) on this frame'), num('Move y', 'y', 0, 1, 'Move up/down (pixels) on this frame'),
        isTarget ? null : num('Stretch', 'sx', 1, 0.05, 'Stretch along the bone: 1 is normal, 1.2 is longer. Squash and stretch make motion feel alive.'),
        isTarget ? null : num('Squash', 'sy', 1, 0.05, 'Thickness across the bone: 1 is normal, 0.8 is thinner')));
    }
    if (isTarget) {
      box.append(el('p', { class: 'small muted' }, 'A reach target: drag it and the arm or leg follows.'));
      return box;
    }
    // parts pinned to this bone
    const parts = r.parts.filter((p) => p.bone === b.id);
    for (const p of parts) {
      const l = layerByKey(p.layer);
      if (!l) continue;
      const row = el('div', { class: 'rig-part' }, el('span', { class: 'rp-name', 'data-tip': 'A layer pinned to this bone' }, l.name));
      const pics = [p.layer, ...(p.pictures || [])];
      const st = a ? RIG.pose(r, a, RM.frame).parts[p.layer] || {} : {};
      if (pics.length > 1) {
        const seg = el('div', { class: 'seg', 'data-tip': 'Which picture this part shows. In an animation, picking one makes a key (swap hands, blink, mouth shapes…)' });
        pics.forEach((k, i) => seg.append(el('button', { class: (st.picture || 0) === i ? 'on' : '', 'data-tip': (layerByKey(k) || {}).name || '?', onclick: () => { if (!a) return toast('Pick an animation to swap pictures in'); edit(() => setK(a, 'part:' + p.layer, 'picture', RM.frame, i)); } }, String(i + 1))));
        row.append(seg);
      }
      if (a) row.append(el('button', { class: 'mini-btn' + (st.show === 0 ? ' off' : ''), 'data-tip': 'Show or hide this part from this frame on', html: ico(st.show === 0 ? 'eyeOff' : 'eye', 14), onclick: () => edit(() => setK(a, 'part:' + p.layer, 'show', RM.frame, st.show === 0 ? 1 : 0)) }));
      const cur = PN.curLayer();
      if (cur && cur.key !== p.layer && !cur.guide && !RIG.partOf(r, cur.key)) row.append(iconBtn('plus', `Add the selected layer (“${cur.name}”) as another picture for this part`, () => edit(() => { (p.pictures = p.pictures || []).push(cur.key); }), 'tiny'));
      row.append(el('button', { class: 'chip mini' + (p.round ? ' on' : ''), 'data-tip': '<b>Round</b>: looks the same from every side when turned (arms, legs, tails).<br>Off: a flat picture that gets thinner as it turns: give faces and bodies <b>turn views</b>.', onclick: () => edit(() => { if (p.round) delete p.round; else p.round = true; }) }, 'Round'));
      row.append(iconBtn('x', 'Unpin', () => edit(() => { r.parts = r.parts.filter((q) => q !== p); }), 'tiny'));
      box.append(row);
      for (const k of p.pictures || []) {
        const al = layerByKey(k);
        if (al) box.append(el('div', { class: 'rig-part alt' }, el('span', { class: 'rp-name' }, '↳ ' + al.name), iconBtn('x', 'Stop using this layer as a picture', () => edit(() => { p.pictures = p.pictures.filter((x) => x !== k); }), 'tiny')));
      }
      for (const v of p.views || []) {
        const vl = layerByKey(v.layer);
        if (!vl) continue;
        const ang = field(el('input', { type: 'number', class: 'field num', min: 1, max: 179, step: 5, value: v.at, 'data-tip': 'Shown when the part is turned about this far (degrees). 90 = facing you. It also shows mirrored from the other side.' }));
        ang.addEventListener('change', () => { const n = Math.round(+ang.value); if (n >= 1 && n <= 179) edit(() => { v.at = n; }); else ang.value = v.at; });
        box.append(el('div', { class: 'rig-part alt' }, el('span', { class: 'rp-name', 'data-tip': 'A turn view: the picture shown when this part turns' }, '↻ ' + vl.name), ang, el('span', { class: 'small muted' }, '°'),
          iconBtn('pencil', 'Draw this view (opens it in Draw mode)', () => drawLayer(vl), 'tiny'),
          iconBtn('x', 'Stop using this layer as a turn view', () => edit(() => { p.views = p.views.filter((x) => x !== v); }), 'tiny')));
      }
      if (!p.round) box.append(el('button', { class: 'btn tiny wide', 'data-tip': 'A flat picture gets thinner as it turns. A turn view is a second drawing (say, the face from the front) shown instead when the part turns that far.', onclick: () => addView(p, l) }, `Add a turn view for ${l.name}`));
    }
    const cur = PN.curLayer();
    if (cur && !cur.guide && !parts.some((p) => p.layer === cur.key)) box.append(el('button', { class: 'btn tiny wide', onclick: () => edit(() => pinLayer(cur, b.id)) }, `Pin layer “${cur.name}” here`));
    if (!parts.length) box.append(el('p', { class: 'small muted' }, 'Nothing pinned yet: pick a layer, then click this bone with the Pin tool.'));
    // reach target (two-bone IK)
    const ik = (r.iks || []).find((k) => k.lower === b.id || k.upper === b.id);
    if (ik) {
      box.append(el('div', { class: 'rig-row' }, el('span', { class: 'small' }, 'Reach target on'), el('div', { class: 'spacer' }),
        el('button', { class: 'btn tiny', 'data-tip': 'Bend the joint the other way (knees forward or back)', onclick: () => edit(() => { ik.bend = -(ik.bend || 1); }) }, 'Flip bend'),
        el('button', { class: 'btn tiny', onclick: () => edit(() => { r.iks = r.iks.filter((k) => k !== ik); RIG.removeBone(r, ik.target); }) }, 'Remove')));
    } else if (b.parent && !(r.iks || []).some((k) => k.upper === b.parent || k.lower === b.parent)) {
      box.append(el('button', { class: 'btn tiny wide', 'data-tip': 'Adds a ring at the end of this bone. Drag the ring and this bone and its parent bend to reach it, like a foot staying on the ground (IK).', onclick: () => addReach(r, b) }, 'Add a reach target (for arms and legs)'));
    }
    return box;
  }
  /** A turn view starts as a copy of the part (so it lines up), on its own layer just above it. */
  function addView(p, l) {
    const d = S.doc, used = new Set((p.views || []).map((v) => v.at));
    const at = [90, 45, 135].find((x) => !used.has(x)) || 60;
    if (!PN.checkSize(d.w, d.h, d.layers.length + 1, d.frameCount)) return;
    H.pushDoc();
    const i = d.layers.indexOf(l), nl = PN.addLayer(d, `${l.name}_${at === 90 ? 'front' : at + '°'}`, {}, i + 1);
    nl.cels.forEach((c, f) => c.data.set(l.cels[f] ? l.cels[f].data : l.cels[0].data));
    (p.views = p.views || []).push({ layer: nl.key, at });
    PN.emit('doc');
    toast(`Made “${nl.name}”: a copy to redraw as the part looks turned ${at}°. Press the pencil to draw it.`);
  }
  /** Go and draw on a layer (a turn view or picture): Draw mode, that layer picked, the others dimmed by showing it alone. */
  function drawLayer(l) {
    const i = S.doc.layers.indexOf(l);
    RM.exit();
    PN.ops.selectLayer(i);
    toast(`Drawing on “${l.name}”. Hide the layer under it (eye button) to see it alone. Click the bone button to go back.`);
  }
  function addReach(r, b) {
    edit(() => {
      const W = RIG.rest(r), [x, y] = apply(W[b.id], b.len, 0);
      const t = RIG.addBone(r, null, x, y, x + 3, y, uniqueBoneName(r, b.name + '_target'));
      (r.iks = r.iks || []).push({ id: RIG.id('k'), upper: b.parent, lower: b.id, target: t.id, bend: 1 });
    });
    toast('Drag the orange ring in Pose mode to bend the limb');
  }
  /** The box around everything drawn (so a starter skeleton can stand in it). */
  function artBox(d) {
    let x0 = d.w, y0 = d.h, x1 = -1, y1 = -1;
    for (const l of d.layers) {
      const b = !l.guide && l.visible && RIG.bounds(l.cels[0], d.w, d.h);
      if (b) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w - 1); y1 = Math.max(y1, b.y + b.h - 1); }
    }
    return x1 < 0 ? { x: d.w * 0.1, y: d.h * 0.05, w: d.w * 0.8, h: d.h * 0.9 } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  function startSkeleton(kind) {
    const d = S.doc;
    let n = 0;
    edit(() => {
      const r = RIG.ensure(d);
      RIG.applySkeleton(r, kind, 64, 64);
      const k = RIG.fitSkeleton(r, artBox(d));
      r.anims = RIG.starterAnims(r, kind, 64 * k);
      n = RIG.autoPin(d);
      if (n >= 2) RIG.fitToParts(d); // bones go where the drawn parts are
    });
    RM.anim = rig().anims[0] ? rig().anims[0].id : null;
    RM.frame = 0;
    RM.setTool('bone');
    toast(n >= 2 ? `Skeleton added: ${n} layers pinned by name and the bones lined up with them. Check the joints, then pick Pose (V).` : 'Skeleton added. Line the bones up with your drawing, then pin each layer with the Pin tool (P).');
  }

  // ---------------- animation bar (replaces the frames strip) ----------------
  function goto(f) {
    const a = curAnim();
    if (!a) return;
    RM.frame = ((f % a.frames) + a.frames) % a.frames;
    refresh();
  }
  const cleanName = (s) => String(s || '').trim().replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);
  function ask(titleTxt, value, okLabel) {
    return new Promise((res) => {
      const inp = el('input', { class: 'field', value, maxlength: 24, style: { width: '100%' } });
      let done = false;
      const finish = (v) => { if (!done) { done = true; res(v); } };
      inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { finish(inp.value); close(); } }); // Enter here also closes the box
      const close = PN.ui.modal({ title: titleTxt, body: el('div', null, inp, el('p', { class: 'small muted' }, 'Letters, numbers, _ and -. In your game it’s called puppet-name_animation-name.')), buttons: [{ label: 'Cancel', action: () => finish(null) }, { label: okLabel, primary: true, action: () => finish(inp.value) }], onClose: () => finish(null) });
      setTimeout(() => { inp.focus(); inp.select(); }, 40);
    });
  }
  async function newAnim() {
    const r = RIG.ensure(S.doc);
    let n = cleanName(await ask('New animation', 'anim' + (r.anims.length + 1), 'Make it'));
    if (!n) return;
    while (r.anims.some((a) => a.name === n)) n += '2';
    let a;
    edit(() => { a = { id: RIG.id('a'), name: n, fps: 12, frames: 12, loop: true, keys: {} }; r.anims.push(a); });
    RM.anim = a.id; RM.frame = 0;
    RM.setTool('pose');
  }
  /** Game scripts that name this animation's sprite in quotes (they stop working if it's renamed or deleted). */
  async function scriptUses(a, all) {
    const m = S.asset && (DB.index[S.asset.projectId] || []).find((x) => x.bakedFrom === S.asset.id && x.bakedAnim === a.id);
    if (!m || !PN.game || !PN.game.findAssetUses) return '';
    const uses = (await PN.game.findAssetUses(m.projectId, m).catch(() => [])).filter((u) => all || u.line);
    if (!uses.length) return '';
    return `\n\nCareful: your game uses “${m.name}” in ${uses.length} place${uses.length > 1 ? 's' : ''} (${uses.slice(0, 3).map((u) => (u.line ? `${u.name}’s script, line ${u.line}` : u.text)).join('; ')}${uses.length > 3 ? '…' : ''}).`;
  }
  async function renameAnim() {
    const a = curAnim(), r = rig();
    if (!a) return;
    const n = cleanName(await ask('Rename animation', a.name, 'Rename'));
    if (!n || n === a.name) return;
    if (r.anims.some((x) => x.name === n)) return toast('Another animation already has that name');
    const old = `${S.doc.name}_${a.name}`;
    edit(() => { a.name = n; });
    // the game sprite is renamed at the next bake: scripts that play it follow now
    const lines = S.asset ? await PN.game.renameInScripts(S.asset.projectId, { [old]: `${S.doc.name}_${n}` }).catch(() => 0) : 0;
    if (lines) toast(`Renamed. ${lines} script line${lines > 1 ? 's' : ''} now play “${S.doc.name}_${n}”`);
  }
  async function deleteAnim() {
    const a = curAnim(), r = rig();
    if (!a || !(await PN.ui.confirm(`Delete the animation “${a.name}”? (You can undo this with Ctrl+Z.)${await scriptUses(a, true)}`, 'Delete'))) return;
    edit(() => { r.anims = r.anims.filter((x) => x !== a); });
    RM.anim = r.anims[0] ? r.anims[0].id : null;
    RM.frame = 0;
    refresh();
  }
  /** Keys the key buttons act on: the selected bone (and its parts), or everything. */
  function keyTargets(a) {
    const r = rig();
    if (!RM.sel) return Object.keys(a.keys);
    return [RM.sel, ...r.parts.filter((p) => p.bone === RM.sel).map((p) => 'part:' + p.layer)];
  }
  function deleteKeys() {
    const a = curAnim();
    if (!a) return;
    let n = 0;
    edit(() => { for (const t of keyTargets(a)) n += RIG.delKeysAt(a, t, RM.frame); });
    toast(n ? `Removed the key${RM.sel ? '' : 's'} on frame ${RM.frame + 1}` : 'No key on this frame');
  }
  function shiftKeys(dir) {
    const a = curAnim(), f = RM.frame, to = f + dir;
    if (!a || to < 0 || to >= a.frames) return;
    let moved = 0;
    edit(() => {
      for (const t of keyTargets(a)) for (const list of Object.values(a.keys[t] || {})) {
        const k = list.find((x) => x.f === f);
        if (!k || list.some((x) => x.f === to)) continue;
        k.f = to; list.sort((p, q) => p.f - q.f); moved++;
      }
    });
    if (moved) RM.frame = to;
    refresh();
  }
  function easeAt(a) {
    for (const t of keyTargets(a)) for (const list of Object.values(a.keys[t] || {})) { const k = list.find((x) => x.f === RM.frame); if (k) return k.ease || 'smooth'; }
    return null;
  }
  function setEase(v) {
    const a = curAnim();
    if (!a) return;
    edit(() => { for (const t of keyTargets(a)) for (const list of Object.values(a.keys[t] || {})) for (const k of list) if (k.f === RM.frame) k.ease = v; });
  }
  const CH = ['x', 'y', 'roll', 'turn', 'tilt', 'sx', 'sy'].map((c) => [c, DEF[c]]);
  function copyPose() {
    const a = curAnim(), r = rig();
    if (!a) return;
    clip = { bones: {}, parts: {} };
    for (const b of r.bones) { clip.bones[b.id] = {}; for (const [ch, def] of CH) clip.bones[b.id][ch] = sampleCh(a, b.id, ch, def); }
    const ps = RIG.pose(r, a, RM.frame).parts;
    for (const k of Object.keys(ps)) clip.parts[k] = { picture: ps[k].picture, show: ps[k].show };
    toast(`Copied the pose on frame ${RM.frame + 1}`);
  }
  function pastePose() {
    const a = curAnim(), r = rig();
    if (!a || !clip) return toast(a ? 'Copy a pose first (Ctrl+C)' : 'Pick an animation first');
    edit(() => {
      for (const b of r.bones) {
        const c = clip.bones[b.id];
        if (!c) continue;
        for (const [ch, def] of CH) if (c[ch] !== def || (a.keys[b.id] && a.keys[b.id][ch])) setK(a, b.id, ch, RM.frame, c[ch]);
      }
      for (const [k, v] of Object.entries(clip.parts)) {
        const t = 'part:' + k, has = (ch) => a.keys[t] && a.keys[t][ch];
        if (v.picture || has('picture')) setK(a, t, 'picture', RM.frame, v.picture);
        if (v.show === 0 || has('show')) setK(a, t, 'show', RM.frame, v.show);
      }
    });
    toast(`Pasted the pose on frame ${RM.frame + 1}`);
  }
  function renderTimeline() {
    const root = $('timeline'), r = rig(), a = curAnim();
    root.innerHTML = '';
    if (!RIG.has(S.doc)) { root.append(el('div', { class: 'tl-label', html: ico('film', 14) + '<span>Animations</span>' }), el('span', { class: 'muted small' }, 'Add bones first (pick a skeleton in the Puppet panel, or use the Bone tool).')); return; }
    const pick = el('select', { class: 'field', 'data-tip': 'Animation to pose and play' }, r.anims.map((x) => el('option', { value: x.id }, x.name)));
    if (!r.anims.length) pick.append(el('option', { value: '' }, 'none yet'));
    pick.value = RM.anim || '';
    pick.onchange = () => { RM.anim = pick.value || null; RM.frame = 0; if (RM.anim) RM.tool = 'pose'; RM.buildToolbar(); refresh(); };
    root.append(el('div', { class: 'tl-controls' },
      el('div', { class: 'tl-label', html: ico('film', 14) + '<span>Animation</span>' }), pick,
      iconBtn('plus', 'New animation', newAnim, 'tiny'),
      a ? iconBtn('pencil', 'Rename animation', renameAnim, 'tiny') : null,
      a ? iconBtn('trash', 'Delete animation', deleteAnim, 'tiny') : null));
    if (!a) { root.append(el('span', { class: 'muted small' }, 'Make an animation to start posing. Each one becomes a game sprite you can play with play_animation.')); return; }
    const numIn = (v, min, max, tip, set) => {
      const i = field(el('input', { type: 'number', class: 'field num', min, max, value: v, 'data-tip': tip }));
      i.addEventListener('change', () => { const n = Math.round(+i.value); if (n >= min && n <= max) set(n); else i.value = v; });
      return i;
    };
    root.append(el('div', { class: 'tl-controls' },
      iconBtn('prev', 'Previous frame <kbd>←</kbd>', () => goto(RM.frame - 1)),
      el('button', { class: 'btn icon play' + (RM.playing ? ' on' : ''), 'data-tip': 'Play / pause <kbd>Enter</kbd>', html: ico(RM.playing ? 'pause' : 'play'), onclick: () => RM.togglePlay() }),
      iconBtn('next', 'Next frame <kbd>→</kbd>', () => goto(RM.frame + 1)),
      el('label', { class: 'fps' }, numIn(a.fps, 1, 60, 'Speed (frames per second)', (n) => edit(() => { a.fps = n; })), el('span', null, 'fps')),
      el('label', { class: 'fps' }, numIn(a.frames, 2, 240, 'How many frames long', (n) => edit(() => {
        a.frames = n;
        for (const chs of Object.values(a.keys)) for (const ch of Object.keys(chs)) { chs[ch] = chs[ch].filter((k) => k.f < n); if (!chs[ch].length) delete chs[ch]; }
        RM.frame = Math.min(RM.frame, n - 1);
      })), el('span', null, 'frames')),
      el('button', { class: 'chip' + (a.loop !== false ? ' on' : ''), 'data-tip': 'Loop: the end blends back into the start (walks, idles). Off for one-shots like jumps and attacks.', onclick: () => edit(() => { a.loop = a.loop === false; }) }, el('span', null, 'Loop'))));
    // the ruler: every frame, with a mark where there are keys
    const all = new Set(RIG.keyFrames(a)), mine = new Set();
    if (RM.sel) for (const t of keyTargets(a)) for (const f of RIG.keyFrames(a, t)) mine.add(f);
    const ruler = el('div', { class: 'rig-ruler', id: 'rigRuler' });
    for (let f = 0; f < a.frames; f++) {
      ruler.append(el('div', { class: 'rr-cell' + (f === RM.frame ? ' on' : ''), 'data-f': f },
        el('span', { class: 'rr-num' }, (f + 1) % (a.frames > 30 ? 5 : 1) === 0 || f === 0 ? String(f + 1) : ''),
        el('span', { class: 'rr-key' + (all.has(f) ? ' k' : '') }),
        el('span', { class: 'rr-key sel' + (mine.has(f) ? ' k' : '') })));
    }
    let scrub = false;
    const at = (e) => { const c = e.target.closest('.rr-cell'); if (c) goto(+c.dataset.f); };
    ruler.addEventListener('pointerdown', (e) => { scrub = true; ruler.setPointerCapture(e.pointerId); if (RM.playing) RM.togglePlay(false); at(e); });
    ruler.addEventListener('pointermove', (e) => { if (!scrub) return; const c = document.elementFromPoint(e.clientX, e.clientY); if (c && c.closest('.rr-cell')) goto(+c.closest('.rr-cell').dataset.f); });
    ruler.addEventListener('pointerup', () => { scrub = false; });
    root.append(ruler);
    const ease = easeAt(a);
    root.append(el('div', { class: 'tl-controls' },
      el('div', { class: 'seg' + (ease ? '' : ' off'), 'data-tip': 'How the movement leaves this key:<br><b>Smooth</b> eases in and out · <b>Even</b> constant speed · <b>Snap</b> jumps at the next key' },
        ...RIG.EASES.map(([v, n]) => el('button', { class: ease === v ? 'on' : '', disabled: !ease, onclick: () => setEase(v) }, n))),
      iconBtn('left', 'Move this key one frame earlier', () => shiftKeys(-1), 'tiny'),
      iconBtn('right', 'Move this key one frame later', () => shiftKeys(1), 'tiny'),
      iconBtn('copy', 'Copy the whole pose <kbd>Ctrl+C</kbd>', copyPose, 'tiny'),
      iconBtn('check', 'Paste the pose here <kbd>Ctrl+V</kbd>', pastePose, 'tiny'),
      iconBtn('trash', `Delete the key${RM.sel ? ' of the selected bone' : 's'} on this frame <kbd>Delete</kbd>`, deleteKeys, 'tiny')));
    const on = ruler.querySelector('.on');
    if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // ---------------- playing, and the preview panel ----------------
  RM.togglePlay = function (v) {
    const a = curAnim();
    RM.playing = v != null ? v : !RM.playing && !!a;
    RM.playT0 = performance.now() - (a ? (RM.frame / a.fps) * 1000 : 0);
    renderTimeline();
    R.request();
  };
  // The preview: the puppet drawn at most 256 pixels across (a big puppet costs no more than a small one), then
  // stretched back to the sprite's size, so the preview panel and the studio can treat it like any sprite frame.
  const pvSmall = document.createElement('canvas'), pvCv = document.createElement('canvas');
  let pvBuf = null, lastPv = -1, pvKey = '';
  RM.pvDirty = true;
  RM.ver = 0; // goes up on every change, so the preview knows when to redraw
  function previewCanvas(f) {
    const d = S.doc, r = rig(), a = curAnim();
    const key = [d.uid, a ? a.id : '-', f, RM.ver, d.w, d.h].join('|');
    if (key === pvKey) return pvCv;
    pvKey = key;
    pvCv.width = d.w; pvCv.height = d.h;
    if (!RIG.has(d)) { PN.render.composite(pvCv.getContext('2d'), 0, {}); return pvCv; }
    const k = Math.min(1, 256 / Math.max(d.w, d.h)), w = Math.max(1, Math.round(d.w * k)), h = Math.max(1, Math.round(d.h * k));
    if (!pvBuf || pvBuf.length !== w * h * 4) pvBuf = new Uint8ClampedArray(w * h * 4);
    fresh(d);
    RIG.render(d, a ? RIG.pose(r, a, f) : RIG.pose(r, null, 0), { out: pvBuf, scale: k });
    pvSmall.width = w; pvSmall.height = h;
    pvSmall.getContext('2d').putImageData(new ImageData(pvBuf, w, h), 0, 0);
    const c = pvCv.getContext('2d');
    c.imageSmoothingEnabled = false;
    c.drawImage(pvSmall, 0, 0, d.w, d.h);
    return pvCv;
  }
  const playingFrame = (a, t) => (a ? Math.floor((t / 1000) * a.fps) % a.frames : 0);
  function drawPreview(f) {
    const c = $('prevCanvas'), d = S.doc;
    if (!c || !d) return;
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = false;
    x.clearRect(0, 0, c.width, c.height);
    if (!RIG.has(d)) return;
    const img = previewCanvas(f);
    let s = Math.min((c.width - 8) / d.w, (c.height - 8) / d.h);
    s = s >= 1 ? Math.floor(s) : s;
    x.drawImage(img, Math.floor((c.width - d.w * s) / 2), Math.floor((c.height - d.h * s) / 2), d.w * s, d.h * s);
  }
  /** The puppet as a canvas for the studio preview: the picked animation, always playing (or the rest pose). */
  RM.frameCanvas = () => previewCanvas(playingFrame(curAnim(), performance.now()));
  function tick(t) {
    if (!RM.on) return;
    requestAnimationFrame(tick);
    const a = curAnim();
    if (RM.playing && a) {
      const n = Math.floor(((t - RM.playT0) / 1000) * a.fps) % a.frames;
      if (n !== RM.frame) { RM.frame = n; R.request(); markFrame(); }
    }
    if (PN.studio) { if (RM.pvDirty) { RM.pvDirty = false; PN.studio.draw(); } return; } // the studio preview plays it
    const pf = playingFrame(a, t);
    if (pf !== lastPv || RM.pvDirty) { lastPv = pf; RM.pvDirty = false; drawPreview(pf); }
  }
  function markFrame() {
    document.querySelectorAll('#rigRuler .rr-cell').forEach((c, i) => c.classList.toggle('on', i === RM.frame));
  }

  // ---------------- entering and leaving ----------------
  function refresh() {
    RM.ver++;
    if (!RM.on) return;
    buildPanel();
    renderTimeline();
    RM.buildOptions();
    RM.pvDirty = true;
    R.request();
  }
  RM.refresh = refresh;
  RM.enter = async function () {
    const d = S.doc;
    if (RM.on || !d) return;
    if (S.asset && S.asset.bakedFrom) return toast('This animation is made by a puppet: open the puppet to change it');
    if (d.font) return toast('Fonts can’t be puppets');
    if (d.frameCount > 1 && !(await PN.ui.confirm(`A puppet is one drawing with its parts on separate layers. This sprite has ${d.frameCount} frames: Puppet mode uses frame 1 only (the other frames stay as they are).`, 'Use frame 1'))) return;
    PN.tools.commitFloating();
    PN.tools.deselect();
    if (PN.app.playing) PN.app.stop();
    RM.on = true;
    RM.uid = d.uid;
    S.frame = 0;
    if (!curAnim()) RM.anim = d.rig && d.rig.anims[0] ? d.rig.anims[0].id : null;
    RM.frame = 0;
    RM.sel = null;
    RM.tool = RIG.has(d) && curAnim() ? 'pose' : 'bone';
    document.body.classList.add('rig-on');
    RM.buildToolbar();
    refresh();
    requestAnimationFrame(tick);
  };
  RM.exit = function () {
    if (!RM.on) return;
    if (drag) { drag = null; end(); }
    RM.on = false;
    RM.playing = false;
    document.body.classList.remove('rig-on');
    const p = $('rigPanel');
    if (p) p.remove();
    PN.ui.buildToolbar(); PN.ui.updateToolbar(); PN.ui.buildOptions(); PN.ui.updateCursor();
    PN.panels.buildTimeline(); PN.panels.renderFrames(); PN.panels.drawPreview();
    R.request();
    if (S.doc && S.doc.rig) RM.bakeSoon();
  };
  RM.toggle = () => (RM.on ? RM.exit() : RM.enter());
  PN.on('doc', () => {
    if (RM.on && (!S.doc || S.doc.uid !== RM.uid)) RM.exit(); // another sprite opened
    else if (RM.on) { if (RM.sel && !RIG.bone(rig() || { bones: [] }, RM.sel)) RM.sel = null; if (RM.anim && !curAnim()) RM.anim = rig() && rig().anims[0] ? rig().anims[0].id : null; refresh(); }
    bakedNote();
  });
  PN.on('layer', () => { if (RM.on) { buildPanel(); R.request(); } });
  PN.on('tool', bakedNote); // opening a sprite records which asset it is after the 'doc' event

  // ---------------- baking: every animation becomes an ordinary game sprite ----------------
  // <puppet>_<animation>, in the section "<puppet> (puppet)". They're rebuilt whenever the puppet changes
  // and are read-only in the editor (edit the puppet instead).
  const hashes = new WeakMap();
  function celHash(c) {
    const h0 = hashes.get(c);
    if (h0 && h0.rev === c.rev && c.rev != null) return h0.h;
    const u = new Uint32Array(c.data.buffer, c.data.byteOffset, c.data.length >> 2);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 16777619);
    hashes.set(c, { rev: c.rev, h: h >>> 0 });
    return h >>> 0;
  }
  let chain = Promise.resolve(), pend = null;
  const asked = new Set();
  const fire = U.debounce(() => { const p = pend; pend = null; if (p) RM.bake(p.d, p.m); }, 800);
  RM.bakeSoon = function () {
    if (!S.doc || !S.asset || !S.doc.rig) return;
    if (pend && pend.d !== S.doc) RM.bake(pend.d, pend.m);
    pend = { d: S.doc, m: S.asset };
    fire();
  };
  RM.bakeNow = () => { const p = pend; pend = null; if (p) RM.bake(p.d, p.m); return chain; };
  RM.bake = function (d, meta) {
    chain = chain.then(() => bake(d, meta)).catch((e) => console.warn('Puppet bake failed', e));
    return chain;
  };
  async function bake(d, meta) {
    const p = DB.project(meta.projectId);
    if (!p || !d.rig) return;
    const list = await DB.assets(p.id);
    if (!list.includes(meta)) return; // the puppet was deleted meanwhile
    if (RIG.has(d) && !meta.puppet) { meta.puppet = true; await DB.saveMetaOnly(meta); } // hidden from sprite pickers from the start
    fresh(d);
    const anims = RIG.has(d) ? d.rig.anims : [];
    const base = JSON.stringify({ n: d.name, w: d.w, h: d.h, r: Object.assign({}, d.rig, { anims: null }), l: d.layers.map((l) => [l.key, l.visible, l.opacity, l.guide, celHash(l.cels[0])]) });
    const mine = list.filter((a) => a.bakedFrom === meta.id);
    const section = `${d.name} (puppet)`.slice(0, 30);
    let made = 0;
    for (const a of anims) {
      const name = `${d.name}_${a.name}`, sig = base + JSON.stringify(a);
      let m = mine.find((x) => x.bakedAnim === a.id);
      if (m && m.bakeSig === sig) continue;
      const clash = list.find((x) => x !== m && x.kind === 'sprite' && x.name.toLowerCase() === name.toLowerCase());
      if (clash) {
        if (clash.bakedFrom || asked.has(clash.id)) continue;
        asked.add(clash.id);
        const ok = await PN.ui.confirm(`Your puppet’s animation “${a.name}” becomes a game sprite called “${name}”, but you already have a drawn sprite with that name. Replace it? (The old one goes to Pixel Nest’s trash, so you can get it back.) Or say no and rename the animation.`, 'Replace it');
        if (!ok) continue;
        if (PN.shell) PN.shell.forget(clash.id);
        await DB.deleteAsset(clash);
      }
      const bd = PN.newDoc(d.w, d.h, a.frames);
      bd.name = name; bd.fps = a.fps;
      const L = PN.addLayer(bd, a.name);
      let t0 = performance.now();
      for (let f = 0; f < a.frames; f++) { // big puppets: take short breaks so drawing never stutters
        L.cels[f].data = RIG.render(d, RIG.pose(d.rig, a, f));
        if (performance.now() - t0 > 8) { await new Promise((ok) => setTimeout(ok, 0)); t0 = performance.now(); }
      }
      await PN.io.prepareDoc(bd); // PNG-encodes off the main thread, so the save below is instant
      const data = PN.io.serializeDoc(bd, {});
      const th = document.createElement('canvas');
      th.width = th.height = 96;
      const drawn = R.docThumb(th, bd, false);
      if (!m) m = { id: DB.newId('a'), projectId: p.id, cat: meta.cat, kind: 'sprite', created: Date.now() };
      Object.assign(m, { name, section, bakedFrom: meta.id, bakedAnim: a.id, bakeSig: sig, loop: a.loop !== false, thumb: drawn ? th.toDataURL() : '', info: `${d.w}×${d.h} · ${a.frames} frames · from a puppet` });
      await DB.saveAsset(m, data);
      made++;
    }
    for (const m of mine) if (!anims.some((a) => a.id === m.bakedAnim)) { if (PN.shell) PN.shell.forget(m.id); await DB.deleteAsset(m); made++; }
    // keep the "(puppet)" section listed, and tidy away an old one after a rename
    const secs = p.sections[meta.cat] || (p.sections[meta.cat] = (PN.cat(meta.cat) || { sections: [] }).sections.slice());
    let changed = false;
    if (anims.length && !secs.includes(section)) { secs.push(section); changed = true; }
    for (const s of secs.slice()) if (/ \(puppet\)$/.test(s) && s !== section && !(await DB.assets(p.id)).some((a) => a.section === s)) { secs.splice(secs.indexOf(s), 1); changed = true; }
    if (changed) await DB.saveProjects();
    if (made && PN.app.view !== 'editor' && PN.dash && PN.dash.render) PN.dash.render();
  }
  PN.on('edited', () => { if (S.doc && S.doc.rig && S.asset && !S.asset.bakedFrom) RM.bakeSoon(); });

  // ---------------- baked sprites are read-only in the editor ----------------
  function bakedNote() {
    let n = $('bakedNote');
    const m = S.asset;
    if (m && !m.bakedFrom && S.doc && RIG.has(S.doc)) RM.bakeSoon(); // a puppet just opened (say, from a template): make sure its game sprites exist
    if (!m || !m.bakedFrom) { if (n) n.remove(); return; }
    if (!n) { n = el('div', { id: 'bakedNote', class: 'baked-note' }); $('viewport').append(n); }
    n.innerHTML = '';
    const src = (DB.index[m.projectId] || []).find((a) => a.id === m.bakedFrom);
    n.append(el('span', { html: ico('bone', 16) }), el('span', null, src ? `Made by the puppet “${src.name}”. Change it there and this updates itself.` : 'Made by a puppet that no longer exists.'),
      src ? el('button', { class: 'btn tiny primary', onclick: () => PN.app.openAsset(src) }, 'Open the puppet') : null);
  }
  RM.readOnly = () => !!(S.asset && S.asset.bakedFrom);
})();

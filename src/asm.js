/* Plant Builder 2D - "Machine from parts" (element type asm).
   A body (frame, box, column, table, tank or the user's own picture) with parts mounted on it or on each other:
   cylinders, linear axes, motors, pop-ups, stoppers, tools (saw blade, drill, mixer, press plate, label pad,
   suction cup, gripper) and photo-eyes. A part carries everything mounted on it. Every part brings its own
   PLC signals, named <machine>_<part>_<signal>, e.g. MP1_CYL1_Ext.
   Drawn in side view and upright, like the stations: y grows downwards, the product on the belt is at 0,0.
   This file has the model, the drawing, the motion, the work on products and a demo cycle for the built-in logic. */
(function (root) {
'use strict';
const PB = root.PB, ART = root.ART;
const D2R = Math.PI / 180, OL = '#263238';
const f = (n) => Math.round(n * 10) / 10;
const esc = ART.esc;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const S = (w) => `stroke="${OL}" stroke-width="${w || 2}" stroke-linejoin="round"`;
const R = (x, y, w, h, fill, rx, ex) => `<rect x="${f(x)}" y="${f(y)}" width="${f(Math.max(0, w))}" height="${f(Math.max(0, h))}"${rx ? ` rx="${rx}"` : ''} fill="${fill}" ${ex || ''}/>`;
const HEX = /^#[0-9a-f]{6}$/i, ID = /^[A-Za-z][A-Za-z0-9]{0,7}$/;

/* ---------- catalog ---------- */
/* field: [key, label, type, a, b, c] like the property editor: num (min, max, step), sel (options, labels), bool */
const DIRL = { down: 'Down', up: 'Up', left: 'Left', right: 'Right', h: 'Horizontal (carriage below)', v: 'Vertical (carriage in front)',
  single: 'Single-acting (spring return, Ext)', double: 'Double-acting (Ext and Ret)', side: 'At the belt (looks across)', look: 'From above (looks down)',
  s7: 'S7: 0..27648', tc: 'Beckhoff: 0..32767', eng: 'Engineering, INT (mm)', real: 'Engineering, REAL (mm)' };
const PARTS = {
  cyl: { name: 'Cylinder', pre: 'CYL', grp: 'Motion', carry: true, lin: true, def: { dir: 'down', stroke: 50, time: 0.6, drive: 'single' },
    fields: [['dir', 'Moves', 'sel', ['down', 'up', 'left', 'right']], ['stroke', 'Stroke', 'num', 5, 600, 1], ['time', 'Stroke time (s)', 'num', 0.05, 30, 0.05], ['drive', 'Valve', 'sel', ['single', 'double']]],
    tip: 'Pneumatic cylinder. Carries what is mounted on its rod end.' },
  ax: { name: 'Linear axis', pre: 'AX', grp: 'Motion', carry: true, lin: true, def: { dir: 'h', len: 200, time: 2, apos: false, fmt: 's7' },
    fields: [['dir', 'Rail', 'sel', ['h', 'v']], ['len', 'Travel', 'num', 10, 1500, 5], ['time', 'Travel time (s)', 'num', 0.1, 120, 0.1], ['apos', 'Analog position (Pos)', 'bool'], ['fmt', 'Analog value', 'sel', ['s7', 'tc', 'eng', 'real']]],
    tip: 'Electric slide with motor. Carries what is mounted on its carriage.' },
  mot: { name: 'Motor', pre: 'MOT', grp: 'Motion', carry: true, def: { rev: false, up: 0.4 },
    fields: [['rev', 'Can reverse (Rev)', 'bool'], ['up', 'Run-up time (s)', 'num', 0, 20, 0.1]],
    tip: 'Turns the tool mounted on it: saw blade, drill or mixer.' },
  pop: { name: 'Pop-up', pre: 'POP', grp: 'Motion', def: { w: 40, lift: 10, time: 0.3 },
    fields: [['w', 'Plate width', 'num', 8, 400, 1], ['lift', 'Lift', 'num', 2, 60, 1], ['time', 'Stroke time (s)', 'num', 0.05, 10, 0.05]],
    tip: 'Lifts the product off the belt from below and holds it there.' },
  stp: { name: 'Stopper', pre: 'STP', grp: 'Motion', def: { time: 0.15 },
    fields: [['time', 'Stroke time (s)', 'num', 0.02, 5, 0.01]],
    tip: 'Pin at the belt: holds the next product with its front at this point.' },
  saw: { name: 'Saw blade', pre: 'SAW', grp: 'Tools', spin: true, def: { d: 48 }, fields: [['d', 'Diameter', 'num', 10, 300, 1]],
    tip: 'Mount it on a motor. Cuts a pipe in two where it goes through (other products get a cut).' },
  drl: { name: 'Drill', pre: 'DRL', grp: 'Tools', spin: true, def: { len: 26 }, fields: [['len', 'Length', 'num', 6, 200, 1]],
    tip: 'Mount it on a motor. Drills a hole where its tip goes in.' },
  mix: { name: 'Mixer', pre: 'MIX', grp: 'Tools', spin: true, def: { len: 40, size: 40 }, fields: [['len', 'Shaft length', 'num', 4, 400, 1], ['size', 'Paddle width', 'num', 8, 300, 1]],
    tip: 'Mount it on a motor. Mixes in a tank.' },
  prs: { name: 'Press plate', pre: 'PRS', grp: 'Tools', def: { w: 36 }, fields: [['w', 'Width', 'num', 6, 400, 1]],
    tip: 'Presses the product: closes (cap, lid) or stamps it. Stops on the product.' },
  lbl: { name: 'Label pad', pre: 'LBL', grp: 'Tools', def: { w: 26 }, fields: [['w', 'Width', 'num', 6, 300, 1]],
    tip: 'Puts a label on the product it touches.' },
  vac: { name: 'Suction cup', pre: 'VAC', grp: 'Tools', def: { w: 20 }, fields: [['w', 'Cup size', 'num', 6, 120, 1]],
    tip: 'Holds the product it touches while vacuum is on (On), OK = holding.' },
  grp: { name: 'Gripper', pre: 'GRP', grp: 'Tools', def: { open: 40, time: 0.3 }, fields: [['open', 'Opening', 'num', 10, 300, 1], ['time', 'Close time (s)', 'num', 0.05, 10, 0.05]],
    tip: 'Closes on the product under it and holds it.' },
  sen: { name: 'Photo-eye', pre: 'SEN', grp: 'Sensors', def: { look: 'side', range: 120 },
    fields: [['look', 'Mounted', 'sel', ['side', 'look']], ['range', 'Range (from above)', 'num', 10, 800, 5]],
    tip: 'Out = 1 while a product is in its light beam.' },
};
const KINDS = Object.keys(PARTS);
const BODIES = { frame: 'Frame over the belt', box: 'Box / housing', column: 'Column (C-frame)', table: 'Work table', tank: 'Tank / vessel', none: 'Nothing', pic: 'Your picture' };
const DIRS = { down: 0, up: 180, left: 90, right: -90 };
const DEFBODY = { k: 'frame', x: -100, y: -200, w: 200, h: 226, color: '#546e7a' };

/* ---------- cleaning (plant files come from anywhere) ---------- */
const num = (v, a, b, d) => { v = +v; return isFinite(v) ? clamp(v, a, b) : d; };
const PIC_D = /^[MLQZ0-9 .-]*$/;
function cleanPic(p) {
  if (!p || typeof p !== 'object' || !(+p.vw > 0 && +p.vh > 0) || !Array.isArray(p.layers)) return null;
  const out = { vw: num(p.vw, 1, 1e5, 100), vh: num(p.vh, 1, 1e5, 100), layers: [] };
  for (const l of p.layers.slice(0, 64)) if (l && HEX.test(l.c) && HEX.test(l.s) && typeof l.d === 'string' && PIC_D.test(l.d) && l.d.length < 400000) out.layers.push({ c: l.c, s: l.s, w: num(l.w, 0, 20, 0), d: l.d });
  const o = p.outline;
  if (o && HEX.test(o.c) && typeof o.d === 'string' && PIC_D.test(o.d) && o.d.length < 400000) out.outline = { c: o.c, w: num(o.w, 0, 20, 2), d: o.d };
  return out;
}
function cleanPart(p, kind) {
  const K = PARTS[kind], out = { id: p.id, k: kind, on: typeof p.on === 'string' ? p.on : 'body', x: num(p.x, -3000, 3000, 0), y: num(p.y, -3000, 3000, 0) };
  for (const [k, , type, a, b] of K.fields) {
    const d = K.def[k], v = p[k];
    if (type === 'num') out[k] = num(v, a, b, d);
    else if (type === 'sel') out[k] = a.indexOf(v) >= 0 ? v : d;
    else if (type === 'bool') out[k] = v == null ? !!d : !!v;
  }
  return out;
}
function clean(el) {
  const b = el.body && typeof el.body === 'object' ? el.body : {};
  const body = { k: BODIES[b.k] ? b.k : 'frame', x: num(b.x, -3000, 3000, DEFBODY.x), y: num(b.y, -3000, 3000, DEFBODY.y), w: num(b.w, 8, 3000, DEFBODY.w), h: num(b.h, 8, 3000, DEFBODY.h), color: HEX.test(b.color) ? b.color : DEFBODY.color };
  if (body.k === 'pic') { const pic = cleanPic(b.pic); if (pic) { body.pic = pic; body.h = Math.round(body.w * pic.vh / pic.vw); } else body.k = 'box'; }
  const parts = [], seen = new Set();
  for (const p of Array.isArray(el.parts) ? el.parts.slice(0, 80) : []) {
    if (!p || !PARTS[p.k] || !ID.test(p.id) || seen.has(String(p.id).toUpperCase())) continue;
    seen.add(String(p.id).toUpperCase()); parts.push(cleanPart(p, p.k));
  }
  const byId = {}; for (const p of parts) byId[p.id] = p;
  for (const p of parts) if (p.on !== 'body' && !(byId[p.on] && PARTS[byId[p.on].k].carry && byId[p.on] !== p)) p.on = 'body';
  /* no loops: every chain must end at the body */
  for (const p of parts) { let q = p, n = 0; while (q && q.on !== 'body' && n < 90) { q = byId[q.on]; n++; } if (n >= 90 || !q) p.on = 'body'; }
  el.body = body; el.parts = parts; el.label = String(el.label == null ? 'Machine' : el.label).slice(0, 24);
  return el;
}

/* ---------- tree ---------- */
function kidsOf(el) {
  const K = { body: [] }, by = {};
  for (const p of el.parts || []) by[p.id] = p;
  for (const p of el.parts || []) { const par = p.on !== 'body' && by[p.on] ? p.on : 'body'; (K[par] = K[par] || []).push(p); }
  return K;
}
function order(el) { const K = kidsOf(el), out = []; const v = (p) => { out.push(p); for (const c of K[p.id] || []) v(c); }; for (const p of K.body) v(p); return out; }
function partOf(el, pid) { return (el.parts || []).find((p) => p.id === pid) || null; }
function parentOf(el, p) { return p && p.on !== 'body' ? partOf(el, p.on) : null; }
function newPartId(el, kind) { const pre = PARTS[kind].pre, used = new Set((el.parts || []).map((p) => p.id.toUpperCase())); let n = 1; while (used.has((pre + n).toUpperCase())) n++; return pre + n; }
function newPart(el, kind, on, x, y) { return Object.assign({ id: newPartId(el, kind), k: kind, on: on || 'body', x: x || 0, y: y || 0 }, JSON.parse(JSON.stringify(PARTS[kind].def))); }

/* ---------- signals ---------- */
const FMTD = { s7: (mm) => `0..27648 = 0..${mm} mm (S7)`, tc: (mm) => `0..32767 = 0..${mm} mm (Beckhoff)`, eng: () => 'in mm', real: () => 'REAL in mm' };
function signals(el, q, i) {
  for (const p of el.parts || []) {
    const n = (x) => p.id + '_' + x, w = `${PARTS[p.k].name} ${p.id}`;
    if (p.k === 'cyl') {
      q(n('Ext'), `${w}: extend${p.drive === 'double' ? '' : ' (spring returns at 0)'}`); if (p.drive === 'double') q(n('Ret'), `${w}: retract`);
      i(n('IsExt'), `${w} extended (or pressing on a product)`); i(n('IsRet'), `${w} retracted`);
    } else if (p.k === 'ax') {
      const d = p.dir === 'v' ? ['down', 'up'] : ['right', 'left'];
      q(n('Plus'), `${w} moves ${d[0]} (+)`); q(n('Minus'), `${w} moves ${d[1]} (-)`);
      i(n('AtMin'), `${w} at its - end (${d[1]})`); i(n('AtMax'), `${w} at its + end (${d[0]}, or pressing on a product)`);
      if (p.apos) { const mm = Math.round((+p.len || 200) * PB.MM); i(n('Pos'), `${w} position, ${(FMTD[p.fmt] || FMTD.s7)(mm)}`, PB.anaT(p.fmt)); }
    } else if (p.k === 'mot') { q(n('Run'), `${w}: run`); if (p.rev) q(n('Rev'), `${w}: reverse`); i(n('FB'), `${w} running (feedback)`); }
    else if (p.k === 'pop') { q(n('Up'), `${w}: lift the product`); i(n('IsUp'), `${w} up`); i(n('IsDn'), `${w} down`); }
    else if (p.k === 'stp') q(n('Stop'), `${w}: pin up, holds the next product`);
    else if (p.k === 'vac') { q(n('On'), `${w}: vacuum on`); i(n('OK'), `${w} holds a product (vacuum switch)`); }
    else if (p.k === 'grp') { q(n('Close'), `${w}: close`); i(n('Closed'), `${w} closed`); i(n('Open'), `${w} open`); }
    else if (p.k === 'sen') i(n('Out'), `${w}: product in the light beam`);
  }
}

/* ---------- geometry ----------
   For each part: rotation (direction), the move of its moving piece, the mount point for parts on it (in the moving
   frame) and, for tools, the working point (tip) and its half width. Parts on a part keep their own direction. */
const barrel = (p) => 22 + (+p.stroke || 50) * 0.55;
const frontTool = (el, p) => (el.parts || []).some((c) => c.on === p.id && c.k === 'saw');
const GEO = {
  cyl: (p, s) => ({ rot: DIRS[p.dir] || 0, mv: [0, (+p.stroke || 50) * (s ? s.pos || 0 : 0)], mt: [0, barrel(p) + 8] }),
  ax: (p, s) => { const L = +p.len || 200, u = s ? s.pos || 0 : 0; return p.dir === 'v' ? { rot: 0, mv: [0, L * u], mt: [0, 34] } : { rot: 0, mv: [L * u, 0], mt: [17, 26] }; },
  mot: (p, s, el) => ({ rot: 0, mv: [0, 0], mt: el && frontTool(el, p) ? [0, 12] : [0, 38] }),
  pop: (p, s) => ({ rot: 0, mv: [0, -(+p.lift || 10) * (s ? s.pos || 0 : 0)], mt: [0, 0] }),
  stp: (p, s) => ({ rot: 0, mv: [0, -10 * (s ? s.pos || 0 : 0)], mt: [0, 0] }),
  saw: (p) => ({ rot: 0, mv: [0, 0], mt: [0, 0], tip: [0, (+p.d || 48) / 2], hw: 1 }),
  drl: (p) => ({ rot: 0, mv: [0, 0], mt: [0, 0], tip: [0, +p.len || 26], hw: 2 }),
  mix: (p) => ({ rot: 0, mv: [0, 0], mt: [0, 0], tip: [0, (+p.len || 40) + 4], hw: (+p.size || 40) / 2 }),
  prs: (p) => ({ rot: 0, mv: [0, 0], mt: [0, 0], tip: [0, 15], hw: (+p.w || 36) / 2, block: true }),
  lbl: (p) => ({ rot: 0, mv: [0, 0], mt: [0, 0], tip: [0, 17], hw: (+p.w || 26) / 2, block: true }),
  vac: (p) => ({ rot: 0, mv: [0, 0], mt: [0, 0], tip: [0, 18], hw: (+p.w || 20) / 2, block: true }),
  grp: (p) => ({ rot: 0, mv: [0, 0], mt: [0, 0], tip: [0, 11], hw: Math.max(4, (+p.open || 40) / 2 - 6), block: true }),
  sen: () => ({ rot: 0, mv: [0, 0], mt: [0, 0] }),
};
/* world positions of every part: origin, mount point, tip; o = where the machine stands (product on the belt) */
function layout(el, P, o) {
  const out = {}, K = kidsOf(el), ox0 = o ? o.x : 0, oy0 = o ? o.y : 0;
  const visit = (p, ox, oy, depth) => {
    if (depth > 90) return;
    const g = GEO[p.k](p, P && P[p.id], el), r = (g.rot || 0) * D2R, c = Math.cos(r), sn = Math.sin(r);
    const tr = (x, y) => [ox + c * x - sn * y, oy + sn * x + c * y];
    const m = tr(g.mv[0] + g.mt[0], g.mv[1] + g.mt[1]), L = out[p.id] = { ox, oy, mx: m[0], my: m[1], rot: g.rot || 0, g };
    if (g.tip) { const t = tr(g.mv[0] + g.tip[0], g.mv[1] + g.tip[1]); L.tx = t[0]; L.ty = t[1]; L.hw = g.hw || 1; }
    const pl = tr(g.mv[0], g.mv[1]); L.px = pl[0]; L.py = pl[1];
    for (const k of K[p.id] || []) visit(k, m[0] + (+k.x || 0), m[1] + (+k.y || 0), depth + 1);
  };
  for (const p of K.body) visit(p, ox0 + (+p.x || 0), oy0 + (+p.y || 0), 0);
  return out;
}

/* ---------- drawing ---------- */
const st = (s, pid) => (s && s.P && s.P[pid]) || {};
const DYF = {
  mv: (pid) => (s) => { const q = st(s, pid).mv; return { transform: `translate(${f(q ? q[0] : 0)},${f(q ? q[1] : 0)})` }; },
  rot: (mid) => (s) => ({ transform: `rotate(${f(st(s, mid).ang || 0)})` }),
  pad: (mid) => (s) => ({ transform: `scale(${f(Math.cos((st(s, mid).ang || 0) * D2R) * 100) / 100 || 0.05},1)` }),
  spn: (mid) => (s) => ({ opacity: (st(s, mid).spin || 0) > 0.5 ? 0.9 : 0 }),
  mot: (pid) => (s) => { const q = st(s, pid); return { fill: q.fb ? '#43a047' : q.run ? '#ffca28' : '#78909c' }; },
  lx: (pid) => (s) => ({ fill: st(s, pid).ext ? '#00e676' : '#455a64' }),
  lr: (pid) => (s) => ({ fill: st(s, pid).ret ? '#00e676' : '#455a64' }),
  vac: (pid) => (s) => { const q = st(s, pid); return { fill: q.ok ? '#00c853' : q.on ? '#40c4ff' : '#37474f' }; },
  gl: (pid) => (s) => ({ transform: `translate(${f(st(s, pid).fx || 0)},0)` }),
  gr: (pid) => (s) => ({ transform: `translate(${f(-(st(s, pid).fx || 0))},0)` }),
  sen: (pid) => (s) => ({ fill: st(s, pid).out ? '#ff9100' : '#546e7a' }),
  beam: (pid) => (s) => ({ opacity: st(s, pid).out ? 0.95 : 0.3 }),
};
/* a class whose attributes follow the state (registered on first use) */
function dk(kind, pid) {
  const k = 'a' + kind + '_' + pid;
  if (!ART.DY[k]) ART.DY[k] = DYF[kind](pid);
  return k;
}
const live = (kind, pid, s) => `class="${dk(kind, pid)}"${ART.at(dk(kind, pid), s || {})}`;
function sawSVG(p, mid, s) {
  const r = (+p.d || 48) / 2; let teeth = '';
  const n = Math.max(8, Math.round(r / 2.2));
  for (let k = 0; k < n; k++) teeth += `<path d="M0,${f(-r - 3)} L3,${f(-r + 1)} H-3 Z" fill="#cfd8dc" ${S(0.6)} transform="rotate(${f(k * 360 / n)})"/>`;
  const disc = `<circle r="${f(r)}" fill="#cfd8dc" ${S(1.4)}/>${teeth}<circle r="${f(r * 0.55)}" fill="none" stroke="#90a4ae" stroke-width="1.2" stroke-dasharray="4 5"/><circle r="${f(Math.max(3, r * 0.18))}" fill="#78909c" ${S(1)}/>`;
  const g = r + 5;
  return (mid ? `<g ${live('rot', mid, s)}>${disc}</g>` : disc) + `<path d="M${f(-g)},0 A${f(g)},${f(g)} 0 0 1 ${f(g)},0 L${f(r - 4)},0 A${f(r - 4)},${f(r - 4)} 0 0 0 ${f(-r + 4)},0 Z" fill="#ff7043" ${S(1.2)}/>`;
}
const VIEW = {
  cyl: (p, el, s) => {
    const bl = barrel(p), sk = +p.stroke || 50, id = p.id;
    return {
      mv: R(-2.5, bl - sk - 2, 5, sk + 10, '#eceff1', 0, S(1.2)) + R(-6, bl + 5, 12, 4, '#78909c', 1, S(1.2)),
      front: R(-12, -4, 24, 6, '#607d8b', 2, S(1.4)) + R(-9, 1, 18, bl, '#b0bec5', 3, S(1.8)) + R(-9, 1, 18, 6, '#90a4ae', 2, S(1.1)) + R(-9, bl - 5, 18, 6, '#90a4ae', 2, S(1.1)) +
        `<circle cx="13" cy="8" r="2.6" ${S(0.8)} ${live('lr', id, s)}/><circle cx="13" cy="${f(bl - 3)}" r="2.6" ${S(0.8)} ${live('lx', id, s)}/>`,
    };
  },
  ax: (p, el, s) => {
    const L = +p.len || 200, id = p.id;
    if (p.dir === 'v') return {
      back: R(-9, -20, 18, 20, '#455a64', 3, S(1.5)) + R(-6, 0, 12, L + 36, '#cfd8dc', 3, S(1.6)) + `<line x1="0" y1="6" x2="0" y2="${f(L + 30)}" stroke="#90a4ae" stroke-width="2"/>` +
        `<circle cx="10" cy="6" r="2.6" ${S(0.8)} ${live('lr', id, s)}/><circle cx="10" cy="${f(L + 30)}" r="2.6" ${S(0.8)} ${live('lx', id, s)}/>`,
      mv: R(-15, 2, 30, 32, '#eceff1', 3, S(1.6)) + R(-11, 8, 22, 4, '#b0bec5', 1),
    };
    return {
      back: R(-20, -3, 20, 18, '#455a64', 3, S(1.5)) + R(0, 0, L + 34, 12, '#cfd8dc', 3, S(1.6)) + `<line x1="6" y1="6" x2="${f(L + 28)}" y2="6" stroke="#90a4ae" stroke-width="2"/>` +
        `<circle cx="7" cy="-5" r="2.6" ${S(0.8)} ${live('lr', id, s)}/><circle cx="${f(L + 27)}" cy="-5" r="2.6" ${S(0.8)} ${live('lx', id, s)}/>`,
      mv: R(2, 10, 30, 16, '#eceff1', 3, S(1.6)) + R(8, 14, 18, 3, '#b0bec5', 1),
    };
  },
  mot: (p, el, s) => {
    const id = p.id, front = frontTool(el, p);
    return {
      back: `<rect x="-15" y="0" width="30" height="24" rx="4" ${S(1.8)} ${live('mot', id, s)}/>` + `<path d="M-10,5 V19 M-5,5 V19 M0,5 V19 M5,5 V19" stroke="#263238" stroke-width="1" opacity=".35"/>` +
        (front ? '' : R(-2.5, 24, 5, 14, '#cfd8dc', 0, S(1.2))),
      front: front ? `<circle cx="0" cy="12" r="4.5" fill="#455a64" ${S(1)}/>` : '',
    };
  },
  pop: (p, el, s) => { const w = +p.w || 40; return { back: R(-7, 3, 14, 22, '#b0bec5', 3, S(1.4)) + R(-11, 24, 22, 5, '#607d8b', 2, S(1.2)), mv: R(-2.5, -1, 5, 8, '#eceff1', 0, S(1)) + R(-w / 2, -4, w, 5, '#ffb300', 2, S(1.4)) }; },
  stp: () => ({ back: R(-7, 4, 14, 8, '#78909c', 2, S(1.2)), mv: R(-2.5, -5, 5, 12, '#e53935', 1, S(1.2)) }),
  saw: (p, el, s) => { const par = parentOf(el, p); return { front: sawSVG(p, par && par.k === 'mot' ? par.id : null, s) }; },
  drl: (p, el, s) => {
    const L = +p.len || 26, par = parentOf(el, p), mid = par && par.k === 'mot' ? par.id : null;
    let fl = ''; for (let y = 8; y < L - 8; y += 5) fl += `M-3,${y} L3,${y + 3} `;
    return { front: R(-2.5, 0, 5, 7, '#90a4ae', 0, S(1)) + R(-3, 6, 6, L - 12, '#b0bec5', 1, S(1)) + `<path d="${fl}" stroke="#607d8b" stroke-width="1"/>` + `<path d="M-3,${f(L - 6)} L0,${f(L)} L3,${f(L - 6)} Z" fill="#b0bec5" ${S(1)}/>` +
      (mid ? `<path d="M-8,${f(L * 0.35)} q-3,4 0,8 M8,${f(L * 0.35)} q3,4 0,8" fill="none" stroke="#ff9100" stroke-width="1.5" ${live('spn', mid, s)}/>` : '') };
  },
  mix: (p, el, s) => {
    const L = +p.len || 40, w = +p.size || 40, par = parentOf(el, p), mid = par && par.k === 'mot' ? par.id : null;
    const pad = (y, ww) => `<g transform="translate(0,${f(y)})">${mid ? `<g ${live('pad', mid, s)}>` : '<g>'}${R(-ww / 2, -3, ww, 6, '#90a4ae', 2, S(1.2))}</g></g>`;
    return { front: R(-2, 0, 4, L + 4, '#cfd8dc', 0, S(1)) + pad(L, w) + pad(Math.max(6, L - 16), w * 0.65) };
  },
  prs: (p) => { const w = +p.w || 36; return { front: R(-4, 0, 8, 9, '#90a4ae', 0, S(1.2)) + R(-w / 2, 8, w, 7, '#607d8b', 2, S(1.6)) }; },
  lbl: (p) => { const w = +p.w || 26; return { front: R(-3, 0, 6, 9, '#90a4ae', 0, S(1.1)) + R(-w / 2, 8, w, 6, '#eceff1', 2, S(1.4)) + R(-w / 2 + 2, 14, w - 4, 3, '#fff176', 1, S(0.8)) }; },
  vac: (p, el, s) => { const w = +p.w || 20; return { front: R(-3, 0, 6, 10, '#90a4ae', 0, S(1.1)) + `<path d="M-5,9 H5 L${f(w / 2)},18 H${f(-w / 2)} Z" ${S(1.3)} ${live('vac', p.id, s)}/>` }; },
  grp: (p, el, s) => {
    const hw = (+p.open || 40) / 2;
    return { front: R(-hw - 4, 0, 2 * hw + 8, 11, '#607d8b', 2, S(1.5)) + `<g ${live('gl', p.id, s)}>${R(-hw - 4, 9, 6, 24, '#90a4ae', 1.5, S(1.2))}</g><g ${live('gr', p.id, s)}>${R(hw - 2, 9, 6, 24, '#90a4ae', 1.5, S(1.2))}</g>` };
  },
  sen: (p, el, s) => {
    const id = p.id;
    if (p.look === 'look') return { front: `<line x1="0" y1="7" x2="0" y2="${f(+p.range || 120)}" stroke="#ff6d00" stroke-width="1.6" stroke-dasharray="4 3" ${live('beam', id, s)}/>` +
      R(-9, -8, 18, 14, '#37474f', 3, S(1.3)) + `<circle cx="0" cy="5" r="3" fill="#90caf9" ${S(0.8)}/><circle cx="5" cy="-3" r="2" ${S(0.6)} ${live('sen', id, s)}/>` };
    return { front: `<line x1="0" y1="-7" x2="0" y2="-26" stroke="#ff6d00" stroke-width="1.6" stroke-dasharray="3 3" ${live('beam', id, s)}/>` +
      R(-7, -7, 14, 13, '#37474f', 3, S(1.3)) + `<circle cx="0" cy="-1" r="2.6" fill="#90caf9" ${S(0.8)}/><circle cx="4" cy="3.5" r="1.8" ${S(0.6)} ${live('sen', id, s)}/>` };
  },
};
function bodySVG(el) {
  const b = el.body || DEFBODY, x = +b.x, y = +b.y, w = +b.w, h = +b.h, c = HEX.test(b.color) ? b.color : DEFBODY.color;
  const name = esc(String(el.label || '').slice(0, 24));
  const txt = (tx, ty, col) => name ? `<text x="${f(tx)}" y="${f(ty)}" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="${col}">${name}</text>` : '';
  if (b.k === 'frame') return R(x, y, 12, h, c, 3, S(2)) + R(x + w - 12, y, 12, h, c, 3, S(2)) + R(x - 4, y, w + 8, 16, c, 4, S(2)) +
    R(x - 8, y + h - 5, 22, 6, '#455a64', 2) + R(x + w - 14, y + h - 5, 22, 6, '#455a64', 2) + txt(x + w / 2, y + 11, '#fff');
  if (b.k === 'box') return R(x, y, w, h, c, 8, S(2)) + R(x + 6, y + 6, w - 12, h - 12, '#000', 6, 'opacity=".07"') +
    `<path d="M${f(x + w - 26)},${f(y + 10)} h16 M${f(x + w - 26)},${f(y + 15)} h16 M${f(x + w - 26)},${f(y + 20)} h16" stroke="#fff" stroke-width="1.5" opacity=".5"/>` + txt(x + w / 2, y + 12, '#fff');
  if (b.k === 'column') return R(x + w - 18, y, 18, h, c, 3, S(2)) + R(x, y, w, 18, c, 4, S(2)) + R(x + w - 32, y + h - 6, 46, 8, '#455a64', 2) + txt(x + w / 2 - 8, y + 12, '#fff');
  if (b.k === 'table') return R(x, y, w, 10, '#8d6e63', 2, S(1.8)) + R(x + 6, y + 10, 8, Math.max(0, h - 10), '#5d4037') + R(x + w - 14, y + 10, 8, Math.max(0, h - 10), '#5d4037') + txt(x + w / 2, y - 4, OL);
  if (b.k === 'tank') return R(x - 8, y - 14, w + 16, 10, c, 3, S(1.8)) + R(x, y, w, h, '#cfd8dc', 12, S(2)) + R(x + 4, y + h * 0.35, w - 8, h * 0.65 - 4, '#4fc3f7', 9, 'opacity=".55"') + txt(x + w / 2, y + h + 11, OL);
  if (b.k === 'pic' && b.pic) return `<g transform="translate(${f(x + w / 2)},${f(y + h / 2)})">${ART.DRAW.pic({ pic: b.pic, w })}</g>` + txt(x + w / 2, y - 4, OL);
  return '';
}
/* the machine in local coordinates; data-part on every part for the editor */
function draw(el, s) {
  const K = kidsOf(el);
  const part = (p, depth) => {
    if (depth > 90) return '';
    const g = GEO[p.k](p, null, el), v = VIEW[p.k](p, el, s);
    const kids = (K[p.id] || []).map((c) => `<g transform="translate(${f(+c.x || 0)},${f(+c.y || 0)})">${part(c, depth + 1)}</g>`).join('');
    const mount = kids ? `<g transform="translate(${f(g.mt[0])},${f(g.mt[1])})${g.rot ? ` rotate(${-g.rot})` : ''}">${kids}</g>` : '';
    const moves = p.k === 'cyl' || p.k === 'ax' || p.k === 'pop' || p.k === 'stp';
    const mv = moves ? `<g ${live('mv', p.id, s)}>${v.mv || ''}${mount}</g>` : (v.mv || '') + mount;
    return `<g data-part="${esc(p.id)}"${g.rot ? ` transform="rotate(${g.rot})"` : ''}>${v.back || ''}${mv}${v.front || ''}</g>`;
  };
  let out = bodySVG(el);
  for (const p of K.body) out += `<g transform="translate(${f(+p.x || 0)},${f(+p.y || 0)})">${part(p, 0)}</g>`;
  return out;
}

/* ---------- products in screen space ---------- */
function box(p) {
  const d = PB.PRODUCTS[p.t] || PB.PRODUCTS.bottle;
  if (d.long) {
    const h = (p.hd || 0) * D2R, L = p.len || d.w, c = Math.abs(Math.cos(h)), sn = Math.abs(Math.sin(h)), r = d.h / 2;
    return { x0: p.x - c * L / 2 - sn * r, x1: p.x + c * L / 2 + sn * r, y0: p.y - sn * L / 2 - c * r, y1: p.y + sn * L / 2 + c * r };
  }
  return { x0: p.x - d.w / 2, x1: p.x + d.w / 2, y0: p.y - d.h / 2, y1: p.y + d.h / 2 };
}
/* along the product: for a pipe the distance from its middle along its axis, else across the product */
function along(p, x) { const d = PB.PRODUCTS[p.t]; return d && d.long ? (x - p.x) * Math.cos((p.hd || 0) * D2R) : clamp(x - p.x, -d.w / 2, d.w / 2); }
function mark(p, k, u) { p.mk = (p.mk || []).concat([{ k, u: f(u) }]).slice(-24); }

/* ---------- simulation ---------- */
function origin(sim, el) { const a = sim.att && sim.att[el.id]; return a && !a.robot && a.lane ? { x: a.x, y: a.y } : { x: el.x, y: el.y }; }
function init(sim, el, e) {
  const P = e.P = e.P || {};
  for (const p of el.parts || []) P[p.id] = Object.assign({ pos: 0, spin: 0, ang: 0, grip: 0, on: false, out: false, blk: false, cmd: false, latch: false, hold: null, lifted: null, fb: false }, P[p.id] || {});
  for (const k of Object.keys(P)) if (!(el.parts || []).some((p) => p.id === k)) delete P[k];
  e.seq = e.seq || 0; e.tw = e.tw || 0;
}
const onLane = (p) => p.mode === 'lane';
/* the nearest linear part (cylinder or axis) that carries part p */
function carrier(el, p) { let q = parentOf(el, p), n = 0; while (q && !PARTS[q.k].lin && n < 90) { q = parentOf(el, q); n++; } return q && PARTS[q.k].lin ? q : null; }
/* how far down part a may still move: tools that stop on a product (or a carried product that sits down on a belt) */
function room(sim, el, a, Lay, boxes) {
  let best = Infinity;
  for (const t of el.parts) {
    const T = Lay[t.id]; if (!T || !GEO[t.k](t).block || carrier(el, t) !== a) continue;
    const ts = sim.es[el.id].P[t.id];
    if (ts && ts.hold) {
      const h = ts.hold, hb = box(h);
      for (const L of sim.lanes) {
        const pr = L.p.proj({ x: h.x, y: h.y }), pt = L.p.at(pr.s);
        if (pr.s <= 0 || pr.s >= L.p.len || Math.abs(pt.x - h.x) > 3 || Math.abs(Math.sin(pt.h * D2R)) > 0.6 || pt.y < h.y - 1) continue;
        best = Math.min(best, pt.y - h.y);
      }
      for (const [q, b] of boxes) if (q !== h && b.x0 < hb.x1 && b.x1 > hb.x0 && b.y0 >= hb.y1 - 1) best = Math.min(best, b.y0 - hb.y1);
      continue;
    }
    for (const [, b] of boxes) if (b.x0 < T.tx + T.hw && b.x1 > T.tx - T.hw && b.y1 > T.ty - 1) best = Math.min(best, b.y0 - T.ty);
  }
  return best;
}
function move(sim, el, e, dt) {
  const Q = sim.Q, P = e.P, o = origin(sim, el), q = (p, n) => !!Q[el.id + '_' + p.id + '_' + n];
  const boxes = sim.prods.filter(onLane).map((p) => [p, box(p)]);
  let Lay = layout(el, P, o);
  for (const p of order(el)) {
    const s = P[p.id]; if (!s) continue;
    const T = Math.max(0.02, +p.time || 0.6);
    if (p.k === 'cyl' || p.k === 'ax') {
      let dir;
      if (p.k === 'cyl') { const ex = q(p, 'Ext'); dir = ex ? 1 : -1; if (p.drive === 'double') { const rt = q(p, 'Ret'); dir = ex && !rt ? 1 : rt && !ex ? -1 : 0; } s.cmd = ex; }
      else { const pl = q(p, 'Plus'), mi = q(p, 'Minus'); dir = pl && !mi ? 1 : mi && !pl ? -1 : 0; s.cmd = pl; }
      let np = clamp(s.pos + dir * dt / T, 0, 1);
      const down = p.k === 'cyl' ? Math.cos((DIRS[p.dir] || 0) * D2R) : p.dir === 'v' ? 1 : 0, len = p.k === 'cyl' ? (+p.stroke || 50) : (+p.len || 200);
      s.blk = false;
      if (np > s.pos && down > 0.5) {
        const r = room(sim, el, p, Lay, boxes);
        if (r < Infinity) { const lim = s.pos + Math.max(0, r) / (len * down); if (np > lim) { np = Math.max(s.pos, Math.min(np, lim)); s.blk = true; } }
      }
      if (np !== s.pos) { s.pos = np; Lay = layout(el, P, o); }
    } else if (p.k === 'mot') {
      const run = q(p, 'Run'), up = +p.up >= 0 ? +p.up : 0.4;
      s.spin = up > 0 ? clamp(s.spin + (run ? 1 : -1) * dt / up, 0, 1) : run ? 1 : 0;
      s.ang = (s.ang + s.spin * (q(p, 'Rev') ? -1 : 1) * 720 * dt) % 360; s.fb = run && s.spin >= 0.999; s.run = run;
    } else if (p.k === 'pop') s.pos = clamp(s.pos + (q(p, 'Up') ? 1 : -1) * dt / T, 0, 1);
    else if (p.k === 'stp') s.pos = clamp(s.pos + (q(p, 'Stop') ? 1 : -1) * dt / T, 0, 1);
    else if (p.k === 'grp') s.grip = clamp(s.grip + (q(p, 'Close') ? 1 : -1) * dt / T, 0, 1);
    else if (p.k === 'vac') s.on = q(p, 'On');
  }
  e.L = Lay;
  /* a stopper pin that is up stops products on the conveyor under it */
  for (const p of el.parts) {
    if (p.k !== 'stp' && p.k !== 'pop') continue;
    const s = P[p.id], g = Lay[p.id]; s.line = null; if (!g) continue;
    let best = null;
    for (const L of sim.lanes) { const pr = L.p.proj({ x: g.ox, y: g.oy }); if (pr.d <= L.el.bw / 2 + 16 && pr.s > 0 && pr.s < L.p.len && (!best || pr.d < best.d)) best = { L, s: pr.s, d: pr.d }; }
    if (!best) continue;
    s.line = { L: best.L, s: best.s };
    if (p.k === 'stp' && s.pos > 0.5) best.L.xstops.push({ s: best.s });
  }
}
/* split a pipe at screen x: the front piece keeps the product, the rest behind it is a new product */
function cut(sim, p, x) {
  const u = along(p, x), L0 = p.len || PB.PRODUCTS[p.t].w, lf = L0 / 2 - u, lr = L0 / 2 + u;
  if (lf < 4 || lr < 4 || !p.lane) return false;
  const Ln = p.lane, s0 = p.s, mk = p.mk || [];
  const q = { id: sim.nid++, t: p.t, st: p.st, fill: 0, prog: 0, bad: p.bad, lane: Ln, s: s0 + (u - L0 / 2) / 2, mode: 'lane', x: 0, y: 0, len: lr, cut: true,
    mk: mk.filter((m) => m.u < u).map((m) => ({ k: m.k, u: f(m.u - (u - L0 / 2) / 2) })) };
  p.mk = mk.filter((m) => m.u > u).map((m) => ({ k: m.k, u: f(m.u - (u + L0 / 2) / 2) }));
  p.len = lf; p.s = s0 + (u + L0 / 2) / 2; p.cut = true;
  sim.place(p); sim.place(q); Ln.prods.push(q); sim.prods.push(q); sim.stats.cuts = (sim.stats.cuts || 0) + 1;
  return true;
}
function land(sim, p) {
  let best = null;
  for (const L of sim.lanes) { const pr = L.p.proj({ x: p.x, y: p.y }); if (pr.d <= L.el.bw / 2 + 4 && pr.s > 1 && pr.s < L.p.len - 1 && (!best || pr.d < best.d)) best = { L, s: pr.s, d: pr.d }; }
  if (!best || !sim.canEnter(best.L, best.s, p)) return false;
  Object.assign(p, { mode: 'lane', lane: best.L, s: best.s, lift: 0, by: null, vy: 0 });
  best.L.prods.push(p); sim.place(p); return true;
}
function release(sim, el, s) {
  const p = s.hold; s.hold = null; if (!p) return;
  if (!land(sim, p)) Object.assign(p, { mode: 'fall', vy: 0, by: el.id, fy0: p.y });
}
function grab(sim, el, s, p, g) {
  const L = p.lane; if (L) { const k = L.prods.indexOf(p); if (k >= 0) L.prods.splice(k, 1); }
  Object.assign(p, { mode: 'held', by: el.id, lane: null, lift: 0, hdx: p.x - g.tx, hdy: p.y - g.ty }); s.hold = p;
}
function work(sim, el, e, dt, gone) {
  const P = e.P, Lay = e.L || {}, Q = sim.Q;
  const all = sim.prods.filter((p) => !gone.has(p) && (p.mode === 'lane' || p.mode === 'held'));
  const boxes = all.filter(onLane).map((p) => [p, box(p)]);
  for (const p of el.parts) {
    const s = P[p.id], g = Lay[p.id]; if (!s || !g) continue;
    const par = parentOf(el, p), spin = par && par.k === 'mot' ? (P[par.id].spin || 0) : 0;
    if (p.k === 'saw' || p.k === 'drl') {
      const need = p.k === 'saw' ? 2 : 3; let hit = null, over = false;
      for (const [q, b] of boxes) {
        if (!(g.tx > b.x0 + 0.5 && g.tx < b.x1 - 0.5) || g.ty < b.y0) continue;
        over = true; if (g.ty >= b.y0 + need && g.ty <= b.y1 + 24) { hit = q; break; }
      }
      /* the latch opens only when the tool is above the product again (a long stroke may pass through it) */
      if (!over) s.latch = false;
      if (!hit) continue;
      if (s.latch || spin < 0.9) continue;
      s.latch = true;
      if (p.k === 'saw') { if (!(PB.PRODUCTS[hit.t].long && cut(sim, hit, g.tx))) { if (!PB.PRODUCTS[hit.t].long) { mark(hit, 'cut', along(hit, g.tx)); hit.bad = true; } } }
      else mark(hit, 'hole', along(hit, g.tx));
    } else if (p.k === 'prs' || p.k === 'lbl') {
      let hit = null;
      for (const [q, b] of boxes) if (b.x0 < g.tx + g.hw && b.x1 > g.tx - g.hw && g.ty >= b.y0 - 1.5 && g.ty <= b.y1) { hit = q; break; }
      if (!hit) { s.latch = false; continue; }
      if (s.latch) continue;
      s.latch = true;
      if (p.k === 'prs') { if (PB.needs(hit, 'close')) hit.st = 4; else mark(hit, 'press', along(hit, g.tx)); }
      else if (PB.needs(hit, 'label')) hit.st = 5; else mark(hit, 'label', along(hit, g.tx));
    } else if (p.k === 'vac' || p.k === 'grp') {
      const want = p.k === 'vac' ? !!s.on : s.grip > 0.97;
      if (s.hold && (gone.has(s.hold) || s.hold.mode !== 'held' || s.hold.by !== el.id)) s.hold = null;
      if (s.hold) {
        if (!want || (p.k === 'grp' && s.grip < 0.6)) release(sim, el, s);
        else { s.hold.x = g.tx + s.hold.hdx; s.hold.y = g.ty + s.hold.hdy; }
      } else if (want) {
        for (const [q, b] of boxes) {
          if (!(b.x0 < g.tx + g.hw && b.x1 > g.tx - g.hw)) continue;
          if (p.k === 'vac' ? Math.abs(g.ty - b.y0) <= 3 : g.ty >= b.y0 - 3 && g.ty <= b.y0 + 8) { grab(sim, el, s, q, g); break; }
        }
      }
    } else if (p.k === 'sen') {
      let out = false, pid = 0;
      for (const q of all) {
        const b = box(q);
        if (b.x0 > g.ox || b.x1 < g.ox) continue;
        if (p.look === 'look' ? b.y0 >= g.oy - 2 && b.y0 <= g.oy + (+p.range || 120) : q.mode === 'lane' && Math.abs(q.y + (q.lift || 0) - g.oy) <= 30) { out = true; pid = q.id; break; }
      }
      s.out = out; s.pid = pid;
    } else if (p.k === 'pop') {
      const lift = (+p.lift || 10) * s.pos;
      let h = s.lifted && !gone.has(s.lifted) && s.lifted.mode === 'lane' ? s.lifted : null;
      if (!h && s.pos > 0.2 && s.line) for (const q of s.line.L.prods) { const b = box(q); if (b.x0 <= g.ox && b.x1 >= g.ox) { h = q; break; } }
      if (h) { if (s.pos > 0.02) { h.lift = lift; s.lifted = h; } else { h.lift = 0; s.lifted = null; } sim.place(h); }
      else s.lifted = null;
    } else if (p.k === 'stp') {
      s.held = false; s.heldId = 0;
      if (s.line && s.pos > 0.5) for (const q of s.line.L.prods) { const half = sim.fp(q, s.line.L.p.at(q.s).h) / 2; if (Math.abs(q.s + half - s.line.s) < 1.5) { s.held = true; s.heldId = q.id; break; } }
    }
  }
  /* dropped products fall until they land on a conveyor */
  for (const p of sim.prods) {
    if (p.mode !== 'fall' || p.by !== el.id || gone.has(p)) continue;
    p.vy = (p.vy || 0) + 1400 * dt; p.y += p.vy * dt;
    if (land(sim, p)) continue;
    if (p.y > (p.fy0 || 0) + 420 || p.y > (sim.scene.h || 800) + 60) { gone.add(p); sim.stats.rej++; }
  }
}
function readI(sim, el, e, sg) {
  const k = sg.n.indexOf('_'), pid = sg.n.slice(0, k), n = sg.n.slice(k + 1), s = e.P && e.P[pid];
  if (!s) return false;
  const p = partOf(el, pid);
  switch (n) {
    case 'IsExt': return s.pos > 0.97 || (s.blk && s.cmd && s.pos > 0.02);
    case 'IsRet': return s.pos < 0.03;
    case 'AtMin': return s.pos < 0.01;
    case 'AtMax': return s.pos > 0.99 || (s.blk && s.cmd && s.pos > 0.02);
    case 'Pos': { const mm = (+(p && p.len) || 200) * PB.MM; return PB.anaRaw(s.pos * mm, mm, p ? p.fmt : 's7'); }
    case 'FB': return !!s.fb;
    case 'IsUp': return s.pos > 0.97;
    case 'IsDn': return s.pos < 0.03;
    case 'OK': return !!s.hold;
    case 'Closed': return s.grip > 0.97;
    case 'Open': return s.grip < 0.03;
    case 'Out': return !!s.out;
  }
  return false;
}
function rs(sim, el, e) {
  const P = {}, Q = sim.Q;
  for (const p of el.parts || []) {
    const s = (e.P && e.P[p.id]) || {}, g = GEO[p.k](p, s, el), o = { mv: g.mv, ang: s.ang || 0, spin: s.spin || 0 };
    if (p.k === 'cyl' || p.k === 'ax') { o.ext = readI(sim, el, e, { n: p.id + (p.k === 'cyl' ? '_IsExt' : '_AtMax') }); o.ret = (s.pos || 0) < 0.03; }
    else if (p.k === 'mot') { o.run = !!Q[el.id + '_' + p.id + '_Run']; o.fb = !!s.fb; }
    else if (p.k === 'vac') { o.on = !!s.on; o.ok = !!s.hold; }
    else if (p.k === 'grp') o.fx = (s.grip || 0) * Math.max(0, (+p.open || 40) / 2 - 8);
    else if (p.k === 'sen') o.out = !!s.out;
    P[p.id] = o;
  }
  return { P };
}

/* pictures of the machine for an HMI graphic list. Each bit is a group of parts at its end (tools down, carried over,
   motors running, pop-ups up); its inputs all TRUE add 1, 2, 4 or 8 to the frame number. */
function hmiFrames(el) {
  const G = plan(el).G, bits = [];
  const end = (p) => p.id + '_' + (p.k === 'cyl' ? 'IsExt' : 'AtMax');
  if (G.V.length) bits.push({ name: 'down', tags: G.V.map(end), parts: G.V });
  if (G.H.length) bits.push({ name: 'over', tags: G.H.map(end), parts: G.H });
  if (G.mots.length) bits.push({ name: 'motors', tags: G.mots.map((p) => p.id + '_FB'), parts: G.mots });
  if (G.pops.length) bits.push({ name: 'pop-ups', tags: G.pops.map((p) => p.id + '_IsUp'), parts: G.pops });
  if (G.vacs.length + G.grps.length && bits.length < 4) bits.push({ name: 'grip', tags: [...G.vacs.map((p) => p.id + '_On'), ...G.grps.map((p) => p.id + '_Close')], parts: [...G.vacs, ...G.grps] });
  const states = [];
  for (let k = 0; k < 1 << bits.length; k++) {
    const S = {};
    for (const p of el.parts || []) S[p.id] = { pos: p.k === 'stp' ? 1 : 0, spin: 0, ang: 0, grip: 0, on: false, fb: false };
    bits.forEach((b, i) => { if (k & (1 << i)) for (const p of b.parts) Object.assign(S[p.id], p.k === 'mot' ? { fb: true, spin: 1, ang: 30 } : p.k === 'vac' ? { on: true } : p.k === 'grp' ? { grip: 1 } : { pos: 1 }); });
    const P = {};
    for (const p of el.parts || []) {
      const s = S[p.id], g = GEO[p.k](p, s, el), o = { mv: g.mv, ang: s.ang, spin: s.spin };
      if (p.k === 'cyl' || p.k === 'ax') { o.ext = s.pos > 0.97; o.ret = s.pos < 0.03; }
      else if (p.k === 'mot') { o.run = s.fb; o.fb = s.fb; }
      else if (p.k === 'vac') { o.on = s.on; o.ok = false; }
      else if (p.k === 'grp') o.fx = s.grip * Math.max(0, (+p.open || 40) / 2 - 8);
      else if (p.k === 'sen') o.out = false;
      P[p.id] = o;
    }
    states.push({ P });
  }
  return { bits, states };
}

/* ---------- demo cycle for the built-in logic ----------
   Works for most machines: wait for a product (held by a stopper, seen by a photo-eye, or under the tools),
   lift it, start the motors, tools down (and grip), up, carry it over (if something holds it), put it down,
   release, stopper down: the product goes on. Every wait has a time limit, so it never hangs. */
/* ---------- the machine's cycle: the built-in logic runs it, the PLC starter program is written from it ---------- */
const vertical = (p) => (p.k === 'cyl' ? p.dir === 'down' || p.dir === 'up' : p.dir === 'v');
function plan(el) {
  const parts = el.parts || [], of = (k) => parts.filter((p) => p.k === k);
  const lin = parts.filter((p) => p.k === 'cyl' || p.k === 'ax');
  const G = { mots: of('mot'), pops: of('pop'), stps: of('stp'), vacs: of('vac'), grps: of('grp'), sens: of('sen'), lin, V: lin.filter(vertical), H: lin.filter((p) => !vertical(p)) };
  const tools = G.vacs.length + G.grps.length > 0;
  /* only motors (a mixer): they run with the line */
  if (!lin.length && !G.pops.length && !G.stps.length && !G.sens.length) return { G, tools, kind: G.mots.length ? 'motors' : 'none', steps: [] };
  /* where the tools work (an axis without a gripper moves them over the product first), which photo-eye starts the
     cycle (the one at the stopper) and which ones check that the product reaches the tools */
  const L0 = layout(el, null, null), P1 = {};
  if (!tools) for (const p of G.H) P1[p.id] = { pos: 1 };
  const L1 = layout(el, P1, null);
  const work = parts.filter((p) => GEO[p.k](p).tip && p.k !== 'mix' && L1[p.id]).map((p) => L1[p.id].tx);
  const stopX = G.stps.length && L0[G.stps[0].id] ? L0[G.stps[0].id].ox : null;
  const near = (x) => G.sens.slice().sort((a, b) => Math.abs((L0[a.id] ? L0[a.id].ox : 0) - x) - Math.abs((L0[b.id] ? L0[b.id].ox : 0) - x))[0];
  const trig = stopX != null ? near(stopX) : G.sens[0];
  const checks = G.sens.filter((p) => p !== trig && L0[p.id] && work.some((x) => Math.abs(L0[p.id].ox - x) <= 20));
  const reach = stopX != null && work.length ? Math.max(...work.map((x) => Math.abs(stopX - x))) : 0;
  /* each step: what is on (st), what it waits for (w), the longest wait or the time to stay (t) */
  const S = []; let cur = { pops: false, mots: false, V: false, H: false, tools: false };
  const step = (name, ch, w, t) => { cur = Object.assign({}, cur, ch); S.push({ name, st: cur, w, t }); return S[S.length - 1]; };
  if (G.pops.length) step('pop-ups lift the product', { pops: true }, 'pops', 2);
  if (G.mots.length) step('motors on', { mots: true }, 'mots', 5);
  if (tools) {
    if (G.V.length) step('down to the product', { V: true }, 'Vout', 8);
    let b = step('grip', { tools: true }, 'grip', 1.5);
    if (G.V.length) b = step('up with the product', { V: false }, 'Vhome', 8);
    if (G.H.length) {
      b.branch = true;   /* nothing held: straight to the release */
      step('carry', { H: true }, 'Hout', 12);
      if (G.V.length) step('down to place', { V: true }, 'Vout', 8);
      step('let go', { tools: false }, 'time', 0.4);
      if (G.V.length) step('up', { V: false }, 'Vhome', 8);
      step('back', { H: false }, 'Hhome', 12);
    }
  } else {
    if (G.H.length) step('move over the product', { H: true }, 'Hout', 12);
    if (G.V.length) { step('work (down)', { V: true }, 'Vout', 8); step('up', { V: false }, 'Vhome', 8); }
    if (G.H.length) step('back', { H: false }, 'Hhome', 12);
  }
  step('release the product', { pops: false, mots: false, tools: false, V: false, H: false }, 'release', 0.8);
  S.forEach((x, i) => { x.n = (i + 1) * 10; });
  return { G, tools, kind: 'cycle', steps: S, work, trig, checks, reach };
}
const PULSE = 0.6;   /* the stopper goes down this long to let the product go */
function demo(sim, el, e, dt, run, laneId) {
  const Q = sim.Q, P = e.P, parts = el.parts || [];
  if (!e.plan || e.planOf !== el.parts) { e.plan = plan(el); e.planOf = el.parts; }
  const pl = e.plan, G = pl.G;
  const set = (p, n, v) => { const t = el.id + '_' + p.id + '_' + n; if (t in Q) Q[t] = v; };
  const rd = (p, n) => readI(sim, el, e, { n: p.id + '_' + n });
  const drive = (p, on) => { if (p.k === 'cyl') { set(p, 'Ext', on); set(p, 'Ret', !on); } else { set(p, 'Plus', on); set(p, 'Minus', !on); } };
  const atEnd = (p) => rd(p, p.k === 'cyl' ? 'IsExt' : 'AtMax'), atHome = (p) => rd(p, p.k === 'cyl' ? 'IsRet' : 'AtMin');
  const holding = () => G.vacs.some((p) => rd(p, 'OK')) || G.grps.some((p) => rd(p, 'Closed'));
  const out = (st, T, rel) => {
    for (const p of G.pops) set(p, 'Up', st.pops); for (const p of G.mots) set(p, 'Run', st.mots);
    for (const p of G.V) drive(p, st.V); for (const p of G.H) drive(p, st.H);
    for (const p of G.vacs) set(p, 'On', st.tools); for (const p of G.grps) set(p, 'Close', st.tools);
    for (const p of G.stps) set(p, 'Stop', !(rel && T < PULSE));
  };
  const HOME = { pops: false, mots: false, V: false, H: false, tools: false };
  e.tw = (e.tw || 0) + dt;
  if (!run) { out(HOME, 1, false); e.seq = 0; return { busy: false }; }
  if (pl.kind === 'motors') { for (const p of G.mots) set(p, 'Run', true); return { busy: true }; }
  if (pl.kind === 'none') return { busy: false };
  const go = (n) => { e.seq = n; e.tw = 0; };
  const S = pl.steps, T = e.tw, k = S.findIndex((x) => x.n === e.seq);
  if (k < 0) {
    e.seq = 0; out(HOME, 1, false);
    let pid = 0;
    const toolX = () => { const t = parts.find((p) => GEO[p.k](p).tip && e.L && e.L[p.id]); return t ? e.L[t.id].tx : null; };
    if (G.stps.length) { const s = G.stps.map((p) => P[p.id]).find((s) => s && s.held); pid = s ? s.heldId : 0; }
    else if (pl.trig) { const s = P[pl.trig.id]; pid = s && s.out ? s.pid : 0; }
    else { const x = toolX(); if (x != null) for (const p of sim.prods) { if (p.mode !== 'lane') continue; const b = box(p); if (b.x0 <= x && b.x1 >= x && Math.abs(p.y - origin(sim, el).y) < 40) { pid = p.id; break; } } }
    if (pid && (pid !== e.last || T > 4) && G.lin.every(atHome) && T > 0.25) {
      e.last = pid;
      /* a short rest that does not reach the tools is only let through: a photo-eye at the tools tells, else where the tools work */
      const pr = sim.prods.find((p) => p.id === pid), o = origin(sim, el), xs = pl.work.map((x) => x + o.x);
      const under = pl.checks.length ? pl.checks.some((p) => P[p.id] && P[p.id].out) : !pr || !xs.length || xs.some((x) => { const b = box(pr); return b.x0 <= x && b.x1 >= x; });
      go(under ? S[0].n : S[S.length - 1].n);
    }
  } else {
    const x = S[k], rel = k === S.length - 1;
    out(x.st, T, rel);
    let done;
    if (x.w === 'pops') done = G.pops.every((p) => rd(p, 'IsUp'));
    else if (x.w === 'mots') done = G.mots.every((p) => rd(p, 'FB'));
    else if (x.w === 'Vout') done = G.V.every(atEnd);
    else if (x.w === 'Vhome') done = G.V.every(atHome);
    else if (x.w === 'Hout') done = G.H.every(atEnd);
    else if (x.w === 'Hhome') done = G.H.every(atHome);
    else if (x.w === 'grip') done = holding();
    else if (x.w === 'time') done = T >= x.t;
    else done = G.pops.every((p) => rd(p, 'IsDn')) && T >= x.t;
    if (done || (x.w !== 'time' && x.w !== 'release' && T > x.t)) {
      if (rel) go(0);
      else if (x.branch && !holding()) go(S[S.length - 1].n);
      else go(S[k + 1].n);
    }
  }
  const sq = e.seq || 0;
  return { busy: sq !== 0, hold: !G.stps.length && sq !== 0 && sq !== S[S.length - 1].n ? laneId : null };
}

/* ---------- ready-made machines (the user starts from one and changes it) ---------- */
const P0 = (k, id, on, x, y, o) => Object.assign({ id, k, on, x, y }, JSON.parse(JSON.stringify(PARTS[k].def)), o || {});
const TPL = {
  saw: { name: 'Pipe saw (cut to length)', prod: 'pipe', plen: 330, make: () => ({ label: 'Pipe saw', body: { k: 'frame', x: -70, y: -200, w: 210, h: 226, color: '#546e7a' }, parts: [
    P0('cyl', 'CYL1', 'body', 0, -184, { stroke: 70, time: 0.8 }), P0('mot', 'MOT1', 'CYL1', 0, 0), P0('saw', 'SAW1', 'MOT1', 0, 0, { d: 64 }),
    P0('stp', 'STP1', 'body', 110, 10), P0('sen', 'SEN1', 'body', 104, 12), P0('sen', 'SEN2', 'body', -14, 12)] }) },
  drill: { name: 'Drill', prod: 'carton', make: () => ({ label: 'Drill', body: { k: 'frame', x: -60, y: -200, w: 130, h: 226, color: '#5d4037' }, parts: [
    P0('cyl', 'CYL1', 'body', 0, -184, { stroke: 60, time: 0.9 }), P0('mot', 'MOT1', 'CYL1', 0, 0), P0('drl', 'DRL1', 'MOT1', 0, 0, { len: 30 }),
    P0('stp', 'STP1', 'body', 22, 10), P0('sen', 'SEN1', 'body', 16, 12)] }) },
  press: { name: 'Press', prod: 'jar', make: () => ({ label: 'Press', body: { k: 'frame', x: -60, y: -200, w: 120, h: 226, color: '#00897b' }, parts: [
    P0('cyl', 'CYL1', 'body', 0, -184, { stroke: 90, time: 0.6 }), P0('prs', 'PRS1', 'CYL1', 0, 0, { w: 32 }),
    P0('stp', 'STP1', 'body', 14, 10), P0('sen', 'SEN1', 'body', 8, 12)] }) },
  label: { name: 'Labeler (tamp)', prod: 'carton', make: () => ({ label: 'Labeler', body: { k: 'column', x: -50, y: -190, w: 110, h: 216, color: '#6a1b9a' }, parts: [
    P0('cyl', 'CYL1', 'body', 0, -172, { stroke: 90, time: 0.4 }), P0('lbl', 'LBL1', 'CYL1', 0, 0, { w: 30 }),
    P0('stp', 'STP1', 'body', 22, 10), P0('sen', 'SEN1', 'body', 16, 12)] }) },
  pick: { name: 'Pick and place', prod: 'bottle', make: () => ({ label: 'Pick and place', body: { k: 'frame', x: -60, y: -230, w: 400, h: 256, color: '#1565c0' }, parts: [
    P0('ax', 'AX1', 'body', -17, -214, { len: 280, time: 2 }), P0('cyl', 'CYL1', 'AX1', 0, 0, { stroke: 110, time: 0.7 }), P0('vac', 'VAC1', 'CYL1', 0, 0),
    P0('stp', 'STP1', 'body', 12, 10), P0('sen', 'SEN1', 'body', 6, 12)] }) },
  lift: { name: 'Lift and stamp (pop-up)', prod: 'carton', make: () => ({ label: 'Stamp', body: { k: 'frame', x: -60, y: -200, w: 120, h: 226, color: '#ef6c00' }, parts: [
    P0('pop', 'POP1', 'body', 0, 14, { w: 40, lift: 12 }), P0('cyl', 'CYL1', 'body', 0, -184, { stroke: 80, time: 0.5 }), P0('prs', 'PRS1', 'CYL1', 0, 0, { w: 30 }),
    P0('sen', 'SEN1', 'body', 14, 12)] }) },
  mixer: { name: 'Mixer (tank)', prod: '', make: () => ({ label: 'Mixer', body: { k: 'tank', x: -60, y: -40, w: 120, h: 110, color: '#455a64' }, parts: [
    P0('mot', 'MOT1', 'body', 0, -78), P0('mix', 'MIX1', 'MOT1', 0, 0, { len: 70, size: 64 })] }) },
  empty: { name: 'Empty frame', prod: 'bottle', make: () => ({ label: 'Machine', body: Object.assign({}, DEFBODY), parts: [] }) },
};

/* register with the drawing */
ART.DRAW.asm = (el, s) => draw(el, s);
ART.LAYER.asm = 'top';
root.PBASM = { PARTS, KINDS, BODIES, DIRL, DEFBODY, TPL, clean, kidsOf, order, partOf, parentOf, newPartId, newPart, signals, GEO, layout, draw, bodySVG, box, along,
  origin, init, move, work, readI, rs, demo, plan, PULSE, hmiFrames, cut, land };
})(typeof window !== 'undefined' ? window : globalThis);

/* Plant Builder 2D - export to WinCC Unified, WinCC Comfort/Advanced/Professional and S7 PLC.
   The HMI animation logic is written once as a small statement list (IR) and emitted as
   JavaScript (Unified) and VBScript (Comfort/Advanced/Professional). The preview runs the
   emitted JavaScript against the live simulation, so what you see is what the script does. */
(function (root) {
'use strict';
const PB_VER = '0.6.0';   // shown in the exported files
const PB = root.PB, ART = root.ART, NS = 'http://www.w3.org/2000/svg';
const f = ART.f, esc = ART.esc, $ = (id) => document.getElementById(id);
const num = (x) => { const s = (+x).toFixed(4).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };
const RAW = PB.RAW;
const SC = '<' + '/script>';

/* ---------- measuring ---------- */
let meas = null;
function measure(markup) {
  if (!meas) { meas = document.createElementNS(NS, 'svg'); meas.setAttribute('style', 'position:absolute;left:-10000px;top:0;width:10px;height:10px;visibility:hidden'); document.body.appendChild(meas); }
  meas.innerHTML = `<g>${markup}</g>`;
  try { const b = meas.firstChild.getBBox(); return { x: b.x, y: b.y, w: b.width, h: b.height }; } catch (e) { return { x: 0, y: 0, w: 0, h: 0 }; }
}
const uni = (a, b) => { if (!a) return b; if (!b) return a; const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };
const pad = (b, p) => ({ x: b.x - p, y: b.y - p, w: b.w + 2 * p, h: b.h + 2 * p });

/* ---------- plan: everything the kits need ---------- */
const OVERLAY = { src: 1, sink: 1 };
const BG = { panel: 1, text: 1, button: 1, selector: 1, estop: 1, pot: 1, pic: 1 };
/* elements shown as a fixed picture plus an I/O field with their value */
const VALUE_OF = (el) => el.type === 'display' ? (el.src || el.id + '_Val') : el.type === 'tx' ? el.id + '_Val' : el.type === 'textdisp' ? el.id + '_Msg' : '';
const LAYER_OF = (t) => (ART.LAYER[t] === 'top' ? 3 : 1);
function framesFor(el, A, ptype) {
  if (el.type === 'asm' && root.PBASM) return root.PBASM.hmiFrames(el).states;
  if (el.type === 'robot') {
    const a = A && A.att[el.id]; if (!a) return [ART.idle(el)];
    const ct = (a.from && ptype && ptype[a.from.id]) || 'carton', out = [];
    for (let k = 0; k < 8; k++) {
      const u = (k + 0.5) / 8, carrying = u >= 0.4 && u < 0.85, p = PB.robotPose(el, a, u, true);
      out.push(Object.assign(p, { grip: carrying, part: carrying && el.mode === 'assemble', carry: carrying && el.mode !== 'assemble' ? ct : null, cst: el.mode === 'palletize' ? 4 : 3 }));
    }
    return out;
  }
  const fr = ART.frames(el); if (DIRECT(el) && el.inv && el.type !== 'scale') fr.reverse(); return fr.length ? fr : [ART.idle(el)];
}
/* sensors whose picture follows their own Out bit (on/off), and their analog value for an I/O field */
const DIRECT = (el) => el.type === 'pe' || el.type === 'prox' || el.type === 'scale' || el.type === 'metal' || (el.type === 'dist' && el.out !== 'analog');
/* the Bool tag a lamp-like picture follows */
const LAMP_TAG = (el) => el.type === 'lamp' ? el.id + '_On' : el.type === 'alarm' ? (el.src || el.id + '_On') : '';
const ANALOG = (el) => (el.type === 'dist' && el.out !== 'digital' ? el.id + '_Val' : el.type === 'scale' ? el.id + '_W' : el.type === 'vision' ? el.id + '_Code' : '');

function plan(scene, opt) {
  const A = PB.analyze(scene), W = opt.W, H = opt.H;
  const P = { scene, A, W, H, opt, objs: [], tags: [], lists: [], graphics: [], segs: [], stations: [], anim: [], pes: [], plcRead: new Set() };
  /* signals that exist in the PLC; unused ones are read as their fixed value (outputs) or 0 (inputs) */
  P.on = new Set(PB.allSignals(scene).map((x) => x.tag)); P.fix = {};
  for (const e of scene.els) for (const x of PB.sigsAll(e)) if (x.off && x.d === 'Q') P.fix[e.id + '_' + x.n] = e.off[x.n];
  /* product type per lane, for photo-eye sync and robot frames */
  const ptype = {}, q0 = [];
  for (const L of A.lanes) if (L.src && PB.PRODUCTS[L.src.prod]) { ptype[L.id] = L.src.prod; q0.push(L); }
  const moves = scene.els.filter((e) => e.type === 'robot' && e.mode === 'move' && A.att[e.id] && A.att[e.id].from);
  for (let pass = 0; pass < 4; pass++) {
    while (q0.length) { const L = q0.shift(); if (L.next && !ptype[L.next.lane.id]) { ptype[L.next.lane.id] = ptype[L.id]; q0.push(L.next.lane); } }
    for (const r of moves) { const a = A.att[r.id]; if (ptype[a.from.id] && !ptype[a.lane.id]) { ptype[a.lane.id] = ptype[a.from.id]; q0.push(a.lane); } }
  }
  P.ptype = ptype;
  /* element boxes in world units: the union over all frames and the resting picture (the Unified screen shows that one),
     with room for the widest stroke, since a measured box ends at the middle of a line */
  const box = {};
  for (const el of scene.els) {
    if (!ART.DRAW[el.type]) continue;
    const a = A.att[el.id]; let b = null, sw = 0;
    for (const st of [ART.idle(el)].concat(framesFor(el, A, ptype))) {
      const mk = ART.element(el, a, ART.dyn(el, st, a));
      b = uni(b, measure(mk));
      for (const x of mk.matchAll(/stroke-width="([\d.]+)"/g)) sw = Math.max(sw, +x[1]);
    }
    if (b && b.w > 0) box[el.id] = pad(b, Math.max(3, sw / 2 + 1.5));
  }
  /* products used and the product cell */
  const used = [];
  for (const L of A.lanes) if (L.src && PB.PRODUCTS[L.src.prod] && used.indexOf(L.src.prod) < 0) used.push(L.src.prod);
  if (!used.length) used.push('bottle');
  let cw = 0, ch = 0;
  for (const t of used) { cw = Math.max(cw, PB.PRODUCTS[t].w + 14); ch = Math.max(ch, PB.PRODUCTS[t].h + 12); }
  /* products whose picture is wider than the product (the open flaps of a carton) get a cell that fits the picture */
  for (const t of used) if (!PB.PRODUCTS[t].long) for (let st = 0; st < 6; st++) {
    const b = measure(ART.prod(t, st, false, 'm' + st));
    if (b.w > 0) { cw = Math.max(cw, 2 * Math.max(-b.x, b.x + b.w) + 6); ch = Math.max(ch, 2 * Math.max(-b.y, b.y + b.h) + 6); }
  }
  P.used = used; P.cell = { w: cw, h: ch };
  /* world bounds -> screen */
  let wb = null;
  for (const id in box) wb = uni(wb, box[id]);
  for (const L of A.lanes) for (const s of [0, L.p.len]) { const q = L.p.at(s); wb = uni(wb, { x: q.x - cw / 2, y: q.y - ch / 2, w: cw, h: ch }); }
  if (!wb) wb = { x: 0, y: 0, w: scene.w, h: scene.h };
  wb = pad(wb, 6);
  const m = 6, k = Math.min((W - 2 * m) / wb.w, (H - 2 * m) / wb.h);
  const ox = (W - k * wb.w) / 2, oy = (H - k * wb.h) / 2;
  const S = (x, y) => [ox + k * (x - wb.x), oy + k * (y - wb.y)];
  P.k = k; P.wb = wb; P.S = S; P.box = box;
  const pitchW = opt.pitch || defaultPitch(scene), pitch = pitchW * k;
  P.pitchW = pitchW;
  /* segments: straight pieces of conveyor, curves split into chords */
  const segOf = {};
  for (const L of A.lanes) {
    const n = L.el.type === 'curve' ? Math.max(2, Math.round(L.el.deg / 30)) : 1, list = [];
    for (let j = 0; j < n; j++) {
      const s0 = L.p.len * j / n, s1 = L.p.len * (j + 1) / n, a = L.p.at(s0), b = L.p.at(s1);
      const [sx, sy] = S(a.x, a.y), [ex, ey] = S(b.x, b.y), len = Math.hypot(ex - sx, ey - sy) || 1;
      const K = Math.max(1, Math.round(len / pitch)), p = len / K;
      const g = { i: P.segs.length, name: n === 1 ? L.id : L.id + 'abcdefgh'[j], lane: L, j, n, s0, s1, sx, sy, ex, ey, len, K, p, ux: (ex - sx) / len, uy: (ey - sy) / len,
        q: (L.el.speed || 0) * 0.1 / pitchW, code: ptype[L.id] ? PB.PRODUCTS[ptype[L.id]].code * 10 : PB.PRODUCTS[used[0]].code * 10, dn: null, src: null };
      P.segs.push(g); list.push(g);
    }
    segOf[L.id] = list;
  }
  const locate = (L, s) => { const list = segOf[L.id]; const n = list.length, j = Math.min(n - 1, Math.max(0, Math.floor(s / (L.p.len / n)))); const g = list[j]; return { g, sl: (s - g.s0) / (g.s1 - g.s0) * g.len }; };
  for (const L of A.lanes) {
    const list = segOf[L.id];
    for (let j = 0; j < list.length - 1; j++) list[j].dn = { g: list[j + 1], side: false };
    if (L.next) {
      const t = locate(L.next.lane, L.next.s);
      list[list.length - 1].dn = t.g.j === 0 && t.sl < 2 ? { g: t.g, side: false } : { g: t.g, side: true, sl: t.sl };
    }
    if (L.src && PB.PRODUCTS[L.src.prod]) list[0].src = { code: PB.PRODUCTS[L.src.prod].code * 10, feed: L.src.ctl === 'plc' ? L.src.id + '_Feed' : null, every: L.src.every || 2 };
  }
  P.robots = [];
  for (const el of scene.els) {
    const a = A.att[el.id];
    if (el.type === 'robot' && a) P.robots.push({ el, to: locate(a.lane, a.s), from: a.from ? locate(a.from, a.from.p.len) : null });
    if (PB.stDef(el) && a && a.lane) P.stations.push(Object.assign({ el, d: PB.stDef(el) }, locate(a.lane, a.s)));
    if (DIRECT(el) && a && a.lane) P.pes.push(Object.assign({ el }, locate(a.lane, a.s)));
  }
  /* graphics and screen objects */
  const toScreen = (b) => { const [x, y] = S(b.x, b.y); return { x: Math.round(x), y: Math.round(y), w: Math.max(1, Math.round(b.w * k)), h: Math.max(1, Math.round(b.h * k)) }; };
  const doc = (inner, vb, w, h) => `<svg xmlns="${NS}" width="${w}" height="${h}" viewBox="${f(vb.x)} ${f(vb.y)} ${f(vb.w)} ${f(vb.h)}">${inner}</svg>`;
  for (const el of scene.els) {
    if (!box[el.id] || BG[el.type] || ((el.type === 'conv' || el.type === 'curve') && !opt.belt)) continue;
    const a = A.att[el.id], b = box[el.id], r = toScreen(b);
    if (OVERLAY[el.type]) {
      const name = el.id;
      P.graphics.push({ name, w: r.w, h: r.h, svg: doc(ART.element(el, a, ART.dyn(el, ART.idle(el), a)), b, r.w, r.h) });
      P.objs.push(Object.assign({ name: el.id, kind: 'view', layer: 3, graphic: name, el }, r));
      continue;
    }
    const vt = VALUE_OF(el);
    if (vt) {
      const name = el.id;
      P.graphics.push({ name, w: r.w, h: r.h, svg: doc(ART.element(el, a, ART.dyn(el, ART.idle(el), a)), b, r.w, r.h) });
      P.objs.push(Object.assign({ name: el.id, kind: 'view', layer: 3, graphic: name, el }, r));
      const iw = el.type === 'tx' ? 60 : Math.max(56, r.w);
      P.objs.push({ name: el.id + '_V', kind: 'io', layer: 3, tag: vt, el, x: el.type === 'tx' ? r.x + r.w - iw : r.x, y: r.y + r.h + 1, w: iw, h: 16 });
      continue;
    }
    const fr = framesFor(el, A, ptype), list = 'GL_' + el.id, ent = [];
    const ana = PB.SENS[el.type] ? ANALOG(el) : el.type === 'machine' && el.apos ? el.id + '_Pos'
      : el.type === 'drive' && el.drive !== 'dol' ? el.id + '_SpdAct' : el.type === 'axis' ? el.id + '_PosAct' : '';
    if (ana) P.objs.push({ name: el.id + '_V', kind: 'io', layer: 3, tag: ana, el, x: r.x, y: r.y + r.h + 1, w: Math.max(52, r.w), h: 16 });
    if (PB.SENS[el.type] && fr.length === 1) {
      const name = el.id;
      P.graphics.push({ name, w: r.w, h: r.h, svg: doc(ART.element(el, a, ART.dyn(el, fr[0], a)), b, r.w, r.h) });
      P.objs.push(Object.assign({ name: el.id, kind: 'view', layer: 3, graphic: name, el }, r));
      continue;
    }
    fr.forEach((st, i) => {
      const name = el.id + '_' + i;
      P.graphics.push({ name, w: r.w, h: r.h, svg: doc(ART.element(el, a, ART.dyn(el, st, a)), b, r.w, r.h) });
      ent.push({ v: i, g: name });
    });
    P.lists.push({ name: list, ent });
    const sd = PB.stDef(el), fillType = !!(sd && sd.kind === 'prog' && PB.OPS[sd.op] && PB.OPS[sd.op][1] === 3);
    const lt = LAMP_TAG(el);
    const tag = DIRECT(el) ? el.id + '_Out' : lt ? lt : fillType ? el.id + '_' + sd.cmd : el.id + '_F';
    P.objs.push(Object.assign({ name: el.id, kind: 'gio', layer: LAYER_OF(el.type), list, tag, el, frames: fr.length }, r));
    if (!DIRECT(el) && !lt && !fillType) P.tags.push({ name: tag, int: true, type: 'Int', start: 0, desc: 'Frame of ' + el.id });
    /* a tank shows its level as a live number in % (an internal tag the tick script writes), not in the picture */
    if (el.type === 'tank' && !el.rot) {
      const [cx, cy] = S(el.x, el.y), pw = Math.max(30, Math.round(40 * k)), ph = Math.max(14, Math.round(18 * k));
      P.objs.push({ name: el.id + '_Pct', kind: 'io', internal: true, pct: true, layer: 3, tag: el.id + '_Pct', el, x: Math.round(cx - pw / 2), y: Math.round(cy - ph / 2), w: pw, h: ph });
      P.tags.push({ name: el.id + '_Pct', int: true, type: 'Int', start: 0, desc: 'Level of ' + el.id + ' in % (for the I/O field on the tank)' });
    }
  }
  /* product graphics */
  const pc = { x: -cw / 2, y: -ch / 2, w: cw, h: ch }, pw = Math.max(1, Math.round(cw * k)), ph = Math.max(1, Math.round(ch * k));
  const prodEnt = [{ v: 0, g: 'PROD_0' }];
  P.graphics.push({ name: 'PROD_0', w: pw, h: ph, svg: doc('', pc, pw, ph), blank: true });
  for (const t of used) for (let st = 0; st < 6; st++) {
    const code = PB.PRODUCTS[t].code * 10 + st, name = 'PROD_' + code;
    P.graphics.push({ name, w: pw, h: ph, svg: doc(ART.prod(t, st, false, 'pp' + code), pc, pw, ph) });
    prodEnt.push({ v: code, g: name });
  }
  P.lists.unshift({ name: 'GL_Product', ent: prodEnt });
  P.prod = { w: pw, h: ph };
  for (const g of P.segs) {
    const Pi = Math.max(1, Math.round(g.p));
    for (let i = 0; i < g.K; i++) {
      const x0 = g.sx + i * g.p * g.ux - pw / 2, y0 = g.sy + i * g.p * g.uy - ph / 2;
      P.objs.push({ name: `${g.name}_P${i}`, kind: 'gio', layer: 2, list: 'GL_Product', tag: `${g.name}_S${i}`, x: Math.round(x0), y: Math.round(y0), w: pw, h: ph, seg: g, i,
        diag: { tag: g.name + '_X', from: 0, to: Pi, x0: Math.round(x0), y0: Math.round(y0), x1: Math.round(x0 + g.p * g.ux), y1: Math.round(y0 + g.p * g.uy) } });
    }
    P.tags.push({ name: g.name + '_Ph', int: true, type: 'Real', start: 0, desc: `Phase of the products on ${g.name}, 0..1` });
    P.tags.push({ name: g.name + '_X', int: true, type: 'Int', start: 0, desc: `Position step on ${g.name}, 0..${Pi} px (Comfort/Advanced/Professional only)`, classic: true });
    P.tags.push({ name: g.name + '_In', int: true, type: 'Int', start: 0, desc: `Product handed over to ${g.name}` });
    for (let i = 0; i < g.K; i++) P.tags.push({ name: `${g.name}_S${i}`, int: true, type: 'Int', start: 0, desc: `Product in pocket ${i} of ${g.name} (0 = none, type*10+stage)` });
    if (g.src) P.tags.push({ name: g.name + '_C', int: true, type: 'Int', start: 0, desc: `Feeder counter of ${g.name}` });
  }
  P.tags.push({ name: 'HmiCy', int: true, type: 'Int', start: 0, desc: 'Frame counter 0..2 for belts, pumps and pipes' });
  for (const s of P.stations) P.tags.push({ name: s.el.id + '_A', int: true, type: 'Real', start: 0, desc: 'Station timer/stroke of ' + s.el.id });
  for (const r of P.robots) {
    P.tags.push({ name: r.el.id + '_A', int: true, type: 'Real', start: 0, desc: 'Robot cycle position 0..8 of ' + r.el.id });
    P.tags.push({ name: r.el.id + '_C', int: true, type: 'Int', start: 0, desc: 'Product carried by ' + r.el.id });
  }
  P.objs = P.objs.filter((o) => o.kind !== 'io' || o.internal || P.on.has(o.tag));
  /* background */
  let bg = `<rect x="${f(wb.x - 1e4)}" y="${f(wb.y - 1e4)}" width="${2e4}" height="${2e4}" fill="#eef1f4"/>`;
  for (const el of scene.els) {
    if (BG[el.type] || ((el.type === 'conv' || el.type === 'curve') && !opt.belt)) bg += ART.element(el, A.att[el.id], ART.dyn(el, ART.idle(el), A.att[el.id]));
  }
  const hasSig = new Set(PB.allSignals(scene).map((x) => x.el.id));
  if (opt.labels) for (const el of scene.els) {
    if (!hasSig.has(el.id) || !box[el.id]) continue;
    const b = box[el.id];
    bg += `<text x="${f(b.x + 2)}" y="${f(b.y - 3)}" font-family="Arial, sans-serif" font-size="${f(11 / Math.max(k, 0.4))}" font-weight="700" fill="#546e7a">${esc(el.id)}</text>`;
  }
  P.bgName = 'BG_' + baseName(scene);
  const vb = { x: wb.x - ox / k, y: wb.y - oy / k, w: W / k, h: H / k };
  P.graphics.unshift({ name: P.bgName, w: W, h: H, svg: doc(bg, vb, W, H), bg: true });
  P.objs.unshift({ name: 'BG', kind: 'view', layer: 0, graphic: P.bgName, x: 0, y: 0, w: W, h: H });
  P.lists.forEach((l) => l.ent.sort((x, y) => x.v - y.v));
  /* PLC signals the animation reads */
  P.anim = scene.els.filter((el) => ['conv', 'curve', 'fan', 'drive', 'axis', 'pump', 'pipe', 'light', 'tank', 'valve', 'vision', 'asm'].indexOf(el.type) >= 0 && P.objs.some((o) => o.el === el && o.kind === 'gio'));
  P.objs.sort((a, b) => a.layer - b.layer);
  return P;
}
function defaultPitch(scene) {
  let w = 0; for (const e of scene.els) if (e.type === 'src' && PB.PRODUCTS[e.prod]) w = Math.max(w, PB.PRODUCTS[e.prod].w + 14);
  return w || 34;
}
const baseName = (scene) => (scene.name || 'plant').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'plant';

/* ---------- animation logic as a statement list ---------- */
/* expressions: locals, numbers, + - * / ( ) < <= > >= == != && || ! true false floor(),
   @n{Tag} = numeric tag read, @b{Tag} = boolean tag read */
function tickIR(P, flav) {
  /* flav: 'u' = WinCC Unified JavaScript, 'c' = Comfort/Advanced/Professional VBScript, 'p' = PLC SCL */
  const loc = new Map();
  const L = (v, e, ty) => { if (ty) loc.set(v, ty); else if (!loc.has(v)) throw new Error('untyped local ' + v); return { t: 'let', v, e: String(e) }; };
  const SET = (tag, e) => ({ t: 'set', tag, e: String(e) });
  const IF = (c, a, b) => ({ t: 'if', c, a, b: b || [] });
  const C = (s) => ({ t: 'cmt', s });
  const plc = (tag, bool) => {
    if (tag !== 'HmiTick' && !P.on.has(tag)) { const v = +(P.fix[tag] || 0); return bool ? (v ? 'true' : 'false') : String(v); }
    P.plcRead.add(tag); return bool ? `@b{${tag}}` : `@n{${tag}}`;
  };
  for (const v of ['ix', 'c', 'sg', 'k']) loc.set(v, 'I');
  loc.set('blk', 'B'); loc.set('cy', 'I');
  const out = [], body = [], stores = [], runOf = {};
  if (flav === 'c') {
    loc.set('tk', 'I'); loc.set('d', 'I');
    out.push(C('Elapsed 100 ms steps since the last call (HmiTick counts up in the PLC)'));
    out.push(L('tk', plc('HmiTick')), L('d', 'tk - @n{HmiLast}'), IF('d < 0', [L('d', 'd + 30001')]), IF('d > 5', [L('d', '5')]), SET('HmiLast', 'tk'));
  } else if (flav === 'u') {
    out.push(C(`Called every ${P.opt.cyc} ms; d = elapsed 100 ms steps`), L('d', num(P.opt.cyc / 100), 'R'), L('ini', '!(@b{HmiInit})', 'B'));
  } else {
    out.push(C('Runs every 100 ms (see the tick timer at the top of the block)'), L('d', '1.0', 'R'));
  }
  body.push(C('Frame counter for running belts, pumps and pipes'), L('cy', '@n{HmiCy} + 1'), IF('cy > 2', [L('cy', '0')]), SET('HmiCy', 'cy'));
  body.push(C('PLC bits and the phase of every conveyor piece'));
  for (const Ln of P.A.lanes) { const v = 'r_' + Ln.id; runOf[Ln.id] = v; body.push(L(v, plc(Ln.id + '_Run', true), 'B')); }
  const need = (g) => {
    const ld = [L('lp' + g.i, 'true'), L('on' + g.i, `@n{${g.name}_In}`, 'I'), L('n' + g.i, 'on' + g.i, 'I')];
    for (let i = 0; i < g.K; i++) ld.push(L(`os${g.i}_${i}`, `@n{${g.name}_S${i}}`, 'I'), L(`s${g.i}_${i}`, `os${g.i}_${i}`, 'I'));
    return IF('!(lp' + g.i + ')', ld);
  };
  /* read one pocket (index in ix) into c, from the locals if loaded, else straight from the tag */
  const peek = (g) => {
    const a1 = [L('c', '-1')], b1 = [L('c', '-1')];
    for (let i = 0; i < g.K; i++) { a1.push(IF(`ix == ${i}`, [L('c', `s${g.i}_${i}`)])); b1.push(IF(`ix == ${i}`, [L('c', `@n{${g.name}_S${i}}`)])); }
    return IF('lp' + g.i, a1, b1);
  };
  for (const g of P.segs) {
    body.push(L('oa' + g.i, `@n{${g.name}_Ph}`, 'R'), L('a' + g.i, 'oa' + g.i, 'R'), L('w' + g.i, 'false', 'B'), L('lp' + g.i, 'false', 'B'));
    for (let i = 0; i < g.K; i++) { loc.set(`os${g.i}_${i}`, 'I'); loc.set(`s${g.i}_${i}`, 'I'); }
    loc.set('on' + g.i, 'I'); loc.set('n' + g.i, 'I');
    if (g.src && g.src.feed) body.push(L('fd' + g.i, plc(g.src.feed, true), 'B'));
    const st = [];
    for (let i = 0; i < g.K; i++) st.push(IF(`s${g.i}_${i} != os${g.i}_${i}`, [SET(`${g.name}_S${i}`, `s${g.i}_${i}`)]));
    st.push(IF(`n${g.i} != on${g.i}`, [SET(`${g.name}_In`, 'n' + g.i)]));
    stores.push(IF('lp' + g.i, st));
  }
  /* phase 1: advance, hand over the product that leaves the end */
  body.push(C('Move products while the conveyor runs; hand over at the end'));
  for (const g of P.segs) {
    const last = `s${g.i}_${g.K - 1}`, ex = [];
    if (g.dn && !g.dn.side) ex.push(need(g.dn.g), IF(`n${g.dn.g.i} != 0`, [L('blk', 'true')], [L('n' + g.dn.g.i, last)]));
    else if (g.dn && g.dn.side) {
      const h = g.dn.g; ex.push(need(h), L('ix', `floor(${num(g.dn.sl / h.p)} - a${h.i} + 0.5)`));
      for (let i = 0; i < h.K; i++) ex.push(IF(`ix == ${i}`, [IF(`s${h.i}_${i} == 0`, [L(`s${h.i}_${i}`, last)], [L('blk', 'true')])]));
    }
    const hold = [];
    const holders = P.stations.filter((st) => st.d.kind !== 'push' && PB.stopOn(st.el)).concat(P.robots.filter((r) => r.el.mode !== 'move' && !PB.isOff(r.el, 'Stop')).map((r) => ({ el: r.el, g: r.to.g, sl: r.to.sl })));
    for (const st of holders) {
      if (st.g !== g) continue;
      const sp = st.sl / g.p;
      hold.push(IF(plc(st.el.id + '_Stop', true), [L('ix', `floor(${num(sp)} - oa${g.i})`), peek(g),
        IF(`c > 0 && a${g.i} > ${num(sp)} - ix`, [L('a' + g.i, `${num(sp)} - ix`)])]));
    }
    body.push(IF(runOf[g.lane.id], [
      L('a' + g.i, `a${g.i} + ${num(g.q)} * d`), ...hold,
      IF(`a${g.i} >= 1`, [need(g), L('blk', 'false'), ...(ex.length ? [IF(`${last} != 0`, ex)] : []),
        IF('blk', [L('a' + g.i, '0.999')], [L('a' + g.i, `a${g.i} - 1`), L('w' + g.i, 'true')])]),
    ]));
  }
  /* phase 2: shift pockets of segments that wrapped */
  for (const g of P.segs) {
    const sh = [];
    for (let i = g.K - 1; i >= 1; i--) sh.push(L(`s${g.i}_${i}`, `s${g.i}_${i - 1}`));
    let fill = [L(`s${g.i}_0`, '0')];
    if (g.src) {
      const n = Math.max(1, Math.round((g.src.every || 2) / (P.pitchW / Math.max(1, g.lane.el.speed || 1))));
      const emit = n > 1 ? [L('c', `@n{${g.name}_C} + 1`), IF(`c >= ${n}`, [L('c', '0'), L(`s${g.i}_0`, g.src.code)], [L(`s${g.i}_0`, '0')]), SET(g.name + '_C', 'c')] : [L(`s${g.i}_0`, g.src.code)];
      fill = g.src.feed ? [IF('fd' + g.i, emit, [L(`s${g.i}_0`, '0')])] : emit;
    }
    sh.push(IF(`n${g.i} != 0`, [L(`s${g.i}_0`, 'n' + g.i), L('n' + g.i, '0')], fill));
    body.push(IF('w' + g.i, sh));
  }
  /* stations */
  body.push(C('Stations change the product in front of them'));
  P.stations.forEach((s, j) => {
    const g = s.g, d = s.d, el = s.el, dur = el.dur || d.dur;
    const get = [need(g), L('ix', `floor(${num(s.sl / g.p)} - a${g.i} + 0.5)`), L('c', '-1')], put = [];
    for (let i = 0; i < g.K; i++) { get.push(IF(`ix == ${i}`, [L('c', `s${g.i}_${i}`)])); put.push(IF(`ix == ${i}`, [L(`s${g.i}_${i}`, 'c')])); }
    get.push(L('sg', 'md(c, 10)'));
    body.push(C(`${el.id} (${el.type})`), L('tc' + j, plc(el.id + '_' + d.cmd, true), 'B'));
    if (d.kind !== 'push') {
      /* the real product is at the station: make sure the HMI shows one there */
      const from = PB.OPS[d.op] ? PB.OPS[d.op][0] : 0, add = [need(g)];
      for (let i = 0; i < g.K; i++) add.push(IF(`ix == ${i}`, [L(`s${g.i}_${i}`, `${g.code + from}`)]));
      body.push(IF(plc(el.id + '_Present', true), [L('ix', `floor(${num(s.sl / g.p)} - a${g.i} + 0.5)`), peek(g), IF('c == 0', add)]));
    }
    if (d.kind === 'prog' && PB.OPS[d.op] && PB.OPS[d.op][1] === 3) {
      body.push(IF('tc' + j, [...get, IF('c > 0 && sg < 3', [
        L('ta' + j, `@n{${el.id}_A} + d * 0.1`, 'R'),
        IF(`ta${j} >= ${num(dur / 3)}`, [L('ta' + j, '0'), L('c', 'c + 1'), ...put]), SET(el.id + '_A', 'ta' + j)])]));
    } else if (d.kind === 'prog') {
      const to = PB.OPS[d.op] ? PB.OPS[d.op][1] : 0;
      body.push(L('otf' + j, `@n{${el.id}_F}`, 'I'), L('tf' + j, 'otf' + j, 'I'));
      body.push(IF('tc' + j, [L('tf' + j, `tf${j} + 1`), IF(`tf${j} > 3`, [L('tf' + j, '1')]), ...(to ? [...get, IF(`c > 0 && sg < ${to}`, [
        L('ta' + j, `@n{${el.id}_A} + d * 0.1`, 'R'),
        IF(`ta${j} >= ${num(dur)}`, [L('ta' + j, '0'), L('c', `c - sg + ${to}`), ...put]), SET(el.id + '_A', 'ta' + j)])] : [])], [L('tf' + j, '0')]));
      body.push(IF(`tf${j} != otf${j}`, [SET(el.id + '_F', 'tf' + j)]));
    } else {
      const stp = num(0.4 / Math.max(0.05, dur));
      body.push(L('ota' + j, `@n{${el.id}_A}`, 'R'), L('ta' + j, 'ota' + j, 'R'));
      body.push(IF('tc' + j, [L('ta' + j, `ta${j} + ${stp} * d`), IF(`ta${j} > 4`, [L('ta' + j, '4')])], [L('ta' + j, `ta${j} - ${stp} * d`), IF(`ta${j} < 0`, [L('ta' + j, '0')])]));
      const pto = d.kind === 'press' && PB.OPS[d.op] ? PB.OPS[d.op][1] : 0, pfrom = pto ? PB.OPS[d.op][0] : 0;
      if (d.kind === 'press') { if (pto) body.push(IF(`ta${j} >= 4`, [...get, IF(`c > 0 && sg >= ${pfrom} && sg < ${pto}`, [L('c', `c - sg + ${pto}`), ...put])])); }
      else body.push(IF(`ta${j} >= 2`, [...get, IF('c > 0', [L('c', '0'), ...put])]));
      body.push(IF(`ta${j} != ota${j}`, [SET(el.id + '_A', 'ta' + j), SET(el.id + '_F', `floor(ta${j} + 0.5)`)]));
    }
  });
  /* robot arms: the frame follows the cycle; pick and place move the product between pockets */
  P.robots.forEach((r, j) => {
    const el = r.el, id = el.id, stp = num(0.8 / Math.max(0.4, el.dur || 2.4)), pick = [];
    body.push(C(`${id} robot (${el.mode})`), L('rc' + j, plc(id + '_Start', true), 'B'), L('ora' + j, `@n{${id}_A}`, 'R'), L('rta' + j, 'ora' + j, 'R'));
    body.push(IF('rc' + j, [L('rta' + j, `rta${j} + ${stp} * d`), IF(`rta${j} > 7.99`, [L('rta' + j, '7.99')])], [L('rta' + j, '0')]));
    if (el.mode !== 'assemble' && r.from) {
      const g = r.from.g;
      pick.push(need(g), L('ix', `floor(${num(r.from.sl / g.p)} - a${g.i} + 0.5)`), L('c', '-1'));
      for (let i = 0; i < g.K; i++) pick.push(IF(`ix == ${i}`, [L('c', `s${g.i}_${i}`), L(`s${g.i}_${i}`, '0')]));
      pick.push(IF('c > 0', [SET(id + '_C', 'c')]));
    } else pick.push(SET(id + '_C', '1'));
    body.push(IF(`ora${j} < 3.2 && rta${j} >= 3.2`, pick));
    const g = r.to.g, place = [need(g), L('ix', `floor(${num(r.to.sl / g.p)} - a${g.i} + 0.5)`), L('c', '-1')], put = [];
    for (let i = 0; i < g.K; i++) { place.push(IF(`ix == ${i}`, [L('c', `s${g.i}_${i}`)])); put.push(IF(`ix == ${i}`, [L(`s${g.i}_${i}`, 'c')])); }
    place.push(L('sg', 'md(c, 10)'), L('k', `@n{${id}_C}`));
    if (el.mode === 'move') place.push(IF('c == 0 && k > 0', [L('c', 'k'), ...put]));
    else if (el.mode === 'palletize') place.push(IF('c > 0 && sg < 3', [L('c', 'c + 1'), ...put]));
    else place.push(IF('c > 0 && sg < 4', [L('c', 'c - sg + 4'), ...put]));
    place.push(SET(id + '_C', '0'));
    body.push(IF(`ora${j} < 6.8 && rta${j} >= 6.8`, place));
    body.push(IF(`rta${j} != ora${j}`, [SET(id + '_A', 'rta' + j), SET(id + '_F', `floor(rta${j})`)]));
  });
  /* photo-eyes put a product where the real sensor sees one */
  if (P.pes.length) body.push(C('Sensors: show a product where the real sensor sees one'));
  P.pes.forEach((s) => {
    const g = s.g, add = [need(g)];
    for (let i = 0; i < g.K; i++) add.push(IF(`ix == ${i}`, [L(`s${g.i}_${i}`, g.code)]));
    const set = [L('ix', `floor(${num(s.sl / g.p)} - a${g.i} + 0.5)`), peek(g), IF('c == 0', add)];
    body.push(IF(s.el.inv && s.el.type !== 'scale' ? `!(${plc(s.el.id + '_Out', true)})` : plc(s.el.id + '_Out', true), set));
  });
  /* frames of conveyors and process objects */
  body.push(C('Frames of conveyors, fans, pumps, pipes, valves, lamps, tanks, cameras and machines from parts'));
  P.anim.forEach((el, j) => {
    const t = el.type, fa = 'fa' + j, cycOn = (cond) => IF(cond, [L(fa, '1 + cy')], [L(fa, '0')]);
    body.push(L('of' + j, `@n{${el.id}_F}`, 'I'), L(fa, 'of' + j, 'I'));
    if (t === 'conv' || t === 'curve') body.push(cycOn(runOf[el.id]));
    else if (t === 'fan') body.push(IF(plc(el.id + '_Run', true), [L(fa, `${fa} + 1`), IF(`${fa} > 3`, [L(fa, '0')])]));
    else if (t === 'pump') body.push(cycOn(plc(el.id + '_FB', true)));
    else if (t === 'drive') {
      const dol = el.drive === 'dol';
      body.push(IF(plc(el.id + (dol ? '_Trip' : '_Fault'), true), [L(fa, '4')], [cycOn(plc(el.id + (dol ? '_FB' : '_Running'), true))]));
    }
    else if (t === 'axis') body.push(L(fa, `floor(${plc(el.id + '_PosAct')} * 10 / ${Math.max(1, (el.len || 400) * 100)} + 0.5)`), IF(`${fa} < 0`, [L(fa, '0')]), IF(`${fa} > 10`, [L(fa, '10')]));
    else if (t === 'valve') body.push(IF(el.ctl === 'analog' ? `${plc(el.id + '_Pos')} > 1382` : plc(el.id + '_ZSO', true), [L(fa, '1')], [L(fa, '0')]));
    else if (t === 'light') body.push(L(fa, '0'), IF(plc(el.id + '_R', true), [L(fa, `${fa} + 4`)]), IF(plc(el.id + '_Y', true), [L(fa, `${fa} + 2`)]), IF(plc(el.id + '_G', true), [L(fa, `${fa} + 1`)]));
    else if (t === 'tank') {
      body.push(L(fa, `floor(${plc(el.id + '_Lvl')} * 10 / ${RAW} + 0.5)`), IF(`${fa} < 0`, [L(fa, '0')]), IF(`${fa} > 10`, [L(fa, '10')]));
      if (!el.rot) body.push(L('pc' + j, `floor(${plc(el.id + '_Lvl')} * 100 / ${RAW} + 0.5)`, 'I'), IF(`pc${j} != @n{${el.id}_Pct}`, [SET(el.id + '_Pct', 'pc' + j)]));
    }
    else if (t === 'vision') body.push(IF(plc(el.id + '_OK', true), [L(fa, '1')], [IF(plc(el.id + '_NOK', true), [L(fa, '2')], [L(fa, '0')])]));
    else if (t === 'asm') {
      /* machine from parts: tools down, carried over, motors running, pop-ups up (all inputs of a group TRUE) */
      body.push(L(fa, '0'));
      root.PBASM.hmiFrames(el).bits.forEach((b, i) => body.push(IF(b.tags.map((g) => plc(el.id + '_' + g, true)).join(' && '), [L(fa, `${fa} + ${1 << i}`)])));
    }
    else if (t === 'pipe') {
      const src = el.by && P.scene.els.find((e) => e.id === el.by); let cond = null;
      if (src) cond = src.type === 'valve' ? (src.ctl === 'analog' ? `${plc(src.id + '_Pos')} > 1382` : plc(src.id + '_ZSO', true)) : src.type === 'pump' ? plc(src.id + '_FB', true) : PB.stDef(src) ? plc(src.id + '_' + PB.stDef(src).cmd, true) : PB.CAT[src.type].kind === 'lane' ? plc(src.id + '_Run', true) : null;
      body.push(cond ? cycOn(cond) : L(fa, '0'));
    }
    body.push(IF(`${fa} != of${j}`, [SET(el.id + '_F', fa)]));
  });
  /* positions and store */
  body.push(C('Write back what changed'));
  for (const g of P.segs) {
    const pos = [SET(g.name + '_Ph', 'a' + g.i)];
    if (flav !== 'u') pos.push(SET(g.name + '_X', `floor(a${g.i} * ${num(g.p)} + 0.5)`));
    body.push(IF(`a${g.i} != oa${g.i}`, pos));
    if (flav === 'u') {
      const mv = [];
      for (let i = 0; i < g.K; i++) mv.push({ t: 'pos', obj: `${g.name}_P${i}`, x: `${num(g.sx - P.prod.w / 2)} + (a${g.i} + ${i}) * ${num(g.p * g.ux)}`, y: `${num(g.sy - P.prod.h / 2)} + (a${g.i} + ${i}) * ${num(g.p * g.uy)}` });
      body.push(IF(`a${g.i} != oa${g.i} || ini`, mv));
    }
  }
  body.push(...stores);
  if (flav === 'u') body.push(IF('ini', [SET('HmiInit', 'true')]));
  if (flav === 'c') out.push(IF('d > 0', body)); else out.push(...body);
  if (flav === 'u') out.push({ t: 'ret', e: '"Plant mimic " + d' });
  return { ir: out, loc: Array.from(loc.keys()), types: loc };
}
/* emitters */
const mdRe = /\bmd\(([^(),]+),\s*([^(),]+)\)/g;
const exJS = (e) => e.replace(/\bfloor\(/g, 'Math.floor(').replace(mdRe, '(($1) - ($2) * Math.floor(($1) / ($2)))').replace(/@b\{(\w+)\}/g, '!!Tags("$1").Read()').replace(/@n\{(\w+)\}/g, 'Number(Tags("$1").Read())');
const exVB = (e) => e.replace(mdRe, '(($1) - ($2) * Int(($1) / ($2)))').replace(/@b\{(\w+)\}/g, 'CBool(SmartTags("$1"))').replace(/@n\{(\w+)\}/g, 'SmartTags("$1")')
  .replace(/!=/g, '<>').replace(/==/g, '=').replace(/&&/g, 'And').replace(/\|\|/g, 'Or').replace(/!/g, 'Not ')
  .replace(/\bfloor\(/g, 'Int(').replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False');
function exSCL(e, prog, io) {
  return e.replace(/\b[a-z][A-Za-z0-9_]*\b/g, (w) => (prog.types.has(w) ? '#' + w : w))
    .replace(mdRe, '($1 MOD $2)')
    .replace(/@b\{(\w+)\}/g, '"PlantIO".$1')
    .replace(/@n\{(\w+)\}/g, (m, t) => (io.has(t) ? toReal(io.get(t), `"PlantIO".${t}`) : `"PlantHMI".${t}`))
    .replace(/!=/g, '<>').replace(/==/g, '=').replace(/&&/g, 'AND').replace(/\|\|/g, 'OR').replace(/!/g, 'NOT ')
    .replace(/\bfloor\(/g, 'FLOOR(').replace(/\btrue\b/g, 'TRUE').replace(/\bfalse\b/g, 'FALSE');
}
function emitJS(prog) {
  const lines = [];
  const walk = (list, ind) => {
    for (const s of list) {
      if (s.t === 'let') lines.push(`${ind}${s.v} = ${exJS(s.e)};`);
      else if (s.t === 'set') lines.push(`${ind}Tags("${s.tag}").Write(${exJS(s.e)});`);
      else if (s.t === 'cmt') lines.push(`${ind}// ${s.s}`);
      else if (s.t === 'ret') lines.push(`${ind}return ${exJS(s.e)};`);
      else if (s.t === 'pos') lines.push(`${ind}{ const it = Screen.Items("${s.obj}"); it.Left = Math.round(${exJS(s.x)}); it.Top = Math.round(${exJS(s.y)}); }`);
      else if (s.t === 'if') {
        lines.push(`${ind}if (${exJS(s.c)}) {`); walk(s.a, ind + '  ');
        if (s.b.length) { lines.push(`${ind}} else {`); walk(s.b, ind + '  '); }
        lines.push(`${ind}}`);
      }
    }
  };
  walk(prog.ir, '');
  const decl = [];
  for (let i = 0; i < prog.loc.length; i += 16) decl.push('let ' + prog.loc.slice(i, i + 16).join(', ') + ';');
  return decl.join('\n') + '\n' + lines.join('\n') + '\n';
}
function emitVB(prog) {
  const lines = [];
  const walk = (list, ind) => {
    for (const s of list) {
      if (s.t === 'let') lines.push(`${ind}${s.v} = ${exVB(s.e)}`);
      else if (s.t === 'set') lines.push(`${ind}SmartTags("${s.tag}") = ${exVB(s.e)}`);
      else if (s.t === 'cmt') lines.push(`${ind}' ${s.s}`);
      else if (s.t === 'if') {
        lines.push(`${ind}If ${exVB(s.c)} Then`); walk(s.a, ind + '    ');
        if (s.b.length) { lines.push(`${ind}Else`); walk(s.b, ind + '    '); }
        lines.push(`${ind}End If`);
      }
    }
  };
  walk(prog.ir, '    ');
  const decl = [];
  for (let i = 0; i < prog.loc.length; i += 16) decl.push('    Dim ' + prog.loc.slice(i, i + 16).join(', '));
  return decl.join('\r\n') + '\r\n' + lines.join('\r\n') + '\r\n';
}
/* SCL: a numeric PLC value as REAL */
const toReal = (t, x) => ({ Real: x, DInt: `DINT_TO_REAL(${x})`, Word: `DINT_TO_REAL(WORD_TO_DINT(${x}))`, DWord: `UDINT_TO_REAL(DWORD_TO_UDINT(${x}))` }[t] || `INT_TO_REAL(${x})`);
function emitSCL(prog, P) {
  const io = new Map(PB.allSignals(P.scene).filter((s) => s.t !== 'Bool').map((s) => [s.tag, s.t]));
  const lines = [];
  const walk = (list, ind) => {
    for (const s of list) {
      if (s.t === 'let') lines.push(`${ind}#${s.v} := ${exSCL(s.e, prog, io)};`);
      else if (s.t === 'set') lines.push(`${ind}"PlantHMI".${s.tag} := ${exSCL(s.e, prog, io)};`);
      else if (s.t === 'cmt') lines.push(`${ind}// ${s.s}`);
      else if (s.t === 'if') {
        lines.push(`${ind}IF ${exSCL(s.c, prog, io)} THEN`); walk(s.a, ind + '    ');
        if (s.b.length) { lines.push(`${ind}ELSE`); walk(s.b, ind + '    '); }
        lines.push(`${ind}END_IF;`);
      }
    }
  };
  walk(prog.ir, '\t');
  const ty = { R: 'Real', I: 'DInt', B: 'Bool' };
  const temps = prog.loc.map((v) => `      ${v} : ${ty[prog.types.get(v)]};`).join('\r\n');
  const fb = `FUNCTION_BLOCK "PlantAnim"\r\nTITLE = HMI animation for ${P.scene.name.replace(/[\r\n]/g, ' ')}\r\n{ S7_Optimized_Access := 'TRUE' }\r\nVERSION : 0.1\r\n   VAR \r\n      TickTmr : TON_TIME;   // 100 ms tick\r\n      TickPulse : Bool;   // 100 ms pulse\r\n   END_VAR\r\n   VAR_TEMP \r\n${temps}\r\n   END_VAR\r\n\r\n\r\nBEGIN\r\n` +
    `\t// Moves products and machine frames in "PlantHMI" while the conveyors run. Generated by Plant Builder 2D.\r\n\t#TickTmr(IN := NOT #TickPulse, PT := T#100MS);\r\n\t#TickPulse := #TickTmr.Q;\r\n\tIF NOT #TickPulse THEN\r\n\t    RETURN;\r\n\tEND_IF;\r\n` +
    lines.join('\r\n') + `\r\nEND_FUNCTION_BLOCK\r\n\r\nDATA_BLOCK "PlantAnim_DB"\r\n{ S7_Optimized_Access := 'TRUE' }\r\nVERSION : 0.1\r\nNON_RETAIN\r\n"PlantAnim"\r\n\r\nBEGIN\r\n\r\nEND_DATA_BLOCK\r\n`;
  let db = `DATA_BLOCK "PlantHMI"\r\n{ S7_Optimized_Access := 'TRUE' }\r\nVERSION : 0.1\r\nNON_RETAIN\r\n   STRUCT \r\n`;
  for (const t of P.tags) db += `      ${t.name} : ${t.type === 'Real' ? 'Real' : 'DInt'};   // ${t.desc.replace(/[\r\n]/g, ' ')}\r\n`;
  db += '   END_STRUCT;\r\n\r\n\r\nBEGIN\r\n\r\nEND_DATA_BLOCK\r\n';
  return { fb, db };
}

/* ---------- kits ---------- */
const csv = (rows) => rows.map((r) => r.map((c) => { const s = c == null ? '' : String(c); return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(';')).join('\r\n') + '\r\n';
function tagRows(P, flav) {
  /* flav: 'u' Unified script, 'c' Comfort VBScript (internal tags), 'p' animation in the PLC ("PlantHMI" DB) */
  const rows = [['Name', 'Kind', 'Data type', 'PLC tag (connection)', 'Acquisition', 'Start value', 'Comment']];
  const sigs = PB.allSignals(P.scene), byTag = {}; for (const x of sigs) byTag[x.tag] = x;
  const done = new Set();
  const plcRow = (t, acq) => { if (done.has(t)) return; done.add(t); const x = byTag[t]; rows.push([t, 'PLC', x ? x.t : 'Int', `"PlantIO".${t}`, acq, '', x ? `${x.d} ${x.desc}` : 'Counts up every 100 ms in the PLC (animation tick)']); };
  if (flav !== 'p') for (const t of P.plcRead) plcRow(t, flav === 'c' ? 'Cyclic continuous, 100 ms' : 'Default (read by the script)');
  for (const o of P.objs) if (o.tag && byTag[o.tag]) plcRow(o.tag, 'Cyclic in operation');
  for (const t of P.tags) {
    if (t.classic && flav === 'u') continue;
    if (flav === 'p') rows.push([t.name, 'PLC', t.type === 'Real' ? 'Real' : 'DInt', `"PlantHMI".${t.name}`, 'Cyclic in operation', '', t.desc]);
    else rows.push([t.name, 'Internal', t.type, '', '', t.start, t.desc]);
  }
  if (flav === 'c') rows.push(['HmiLast', 'Internal', 'Int', '', '', 0, 'Last HmiTick seen by the script']);
  if (flav === 'u') rows.push(['HmiInit', 'Internal', 'Bool', '', '', 'FALSE', 'Script sets it after placing the products once']);
  return rows;
}
function objRows(P, flav) {
  const rows = [['Layer', 'Object', 'Type', 'X', 'Y', 'Width', 'Height', 'Graphic / graphic list', 'Tag', 'Animation', 'Animation tag', 'Range from', 'Range to', 'Start X', 'Start Y', 'End X', 'End Y']];
  for (const o of P.objs) {
    const type = o.kind === 'view' ? 'Graphic view' : o.kind === 'io' ? (o.pct ? 'I/O field (Output, decimal, internal tag: level in %)' : 'I/O field (Output, decimal, raw PLC value)') : flav === 'c' ? 'Graphic I/O field (Output)' : 'Graphic view, Graphic dynamized by graphic list';
    const r = [o.layer, o.name, type, o.x, o.y, o.w, o.h, o.kind === 'view' ? o.graphic : o.kind === 'io' ? '' : o.list, o.tag || ''];
    if (o.diag && flav === 'c') r.push('Diagonal movement', o.diag.tag, o.diag.from, o.diag.to, o.diag.x0, o.diag.y0, o.diag.x1, o.diag.y1);
    else if (o.diag) r.push('Left/Top set by PlantTick script');
    rows.push(r);
  }
  return rows;
}
function listRows(P, ext) {
  const rows = [['Graphic list', 'Value', 'Graphic', 'Note']];
  for (const l of P.lists) for (const e of l.ent) rows.push([l.name, e.v, e.g, l.name === 'GL_Product' ? prodNote(e.v) : '']);
  return rows;
}
function prodNote(v) {
  if (!v) return 'no product (blank)';
  const t = PB.PTYPES.find((k) => PB.PRODUCTS[k].code === Math.floor(v / 10));
  return (t ? PB.PRODUCTS[t].name : '?') + ', ' + PB.STAGES[v % 10];
}
function layoutSvg(P) {
  let h = `<svg xmlns="${NS}" width="${P.W}" height="${P.H}" viewBox="0 0 ${P.W} ${P.H}"><rect width="${P.W}" height="${P.H}" fill="#fff"/>`;
  const col = ['#90a4ae', '#1565c0', '#2e7d32', '#c62828'];
  for (const o of P.objs) {
    if (o.name === 'BG') continue;
    h += `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" fill="none" stroke="${col[o.layer]}" stroke-width="1"/>`;
    h += `<text x="${o.x + 2}" y="${o.y + 10}" font-family="Arial" font-size="9" fill="${col[o.layer]}">${esc(o.name)}</text>`;
  }
  return h + `<text x="8" y="${P.H - 8}" font-family="Arial" font-size="11" fill="#455a64">Layer colours: 1 grey, 2 blue (products), 3 red (machines over products)</text></svg>`;
}
function readmeClassic(P, opt) {
  const n = P.objs.length, gfx = P.graphics.length;
  return `WinCC Comfort / Advanced / Professional kit (TIA Portal) for "${P.scene.name}"
Made with Plant Builder 2D v${PB_VER}. EXPERIMENTAL: built from the Siemens documentation, not yet imported into TIA Portal.

Screen ${P.W} x ${P.H}. ${n} screen objects, ${gfx} graphics, ${P.lists.length} graphic lists.
The PLC only sets its normal bits (conveyor run, fill, press down...). The products and machine frames
move in animation tags. Two ways to run that animation, same screen objects for both:

  A) VBScript in the HMI with internal tags (this folder: PlantTick.vbs, hmi_tags.csv).
     Your PLC program stays untouched. Good on PC runtimes (Advanced, Professional).
     A script call reads and writes many tags; on Comfort panels start with ${opt.tick} ms and watch the load.
  B) In the PLC (folder Animation_in_PLC): one function block writes a "PlantHMI" data block,
     the HMI needs no script at all. Recommended for Comfort panels, and the only way for Basic panels.

1. Graphics
   Open the HMI device > "Graphics" (project graphics). Drag all files from the graphics folder in.
   Keep the names (CV1_0, PROD_13, ...).

2. Graphic lists (Text and graphic lists > Graphic lists)
   Create every list in graphic_lists.csv, selection "Value/Range". One row = one entry: value -> graphic.
   GL_Product is the same for every plant with these products: keep it in your global library.

3. Tags (way A; for way B see Animation_in_PLC/README.txt)
   New HMI tag table "Plant". Create the tags in hmi_tags.csv:
   - Internal tags: connection <Internal tag>, data type as listed, start value 0.
   - PLC tags: connection to your PLC, PLC tag "PlantIO".<name> (PLC kit), or map them to your own PLC tags.
     Tags the script reads need acquisition mode "Cyclic continuous" (no screen object uses them).

4. Animation tick (way A)
   PLC tag HmiTick (Int), counted up every 100 ms in your PLC program, for example:
      #Tick(IN := NOT #TickP, PT := T#100MS); #TickP := #Tick.Q; IF #TickP THEN "HmiTick" := "HmiTick" + 1; END_IF;
   HmiTick > Properties > Events > "Value change": call the VB function PlantTick.
   The script measures the elapsed steps itself, so a slower acquisition cycle only makes it less smooth.

5. Script (way A)
   Scripts > VB scripts > Add new VB function: name PlantTick, type Sub, no parameters.
   Paste the content of PlantTick.vbs between "Sub PlantTick()" and "End Sub".
   RT Professional: if SmartTags("x") is not available in your version, replace it with
   HMIRuntime.Tags("x").Read and HMIRuntime.Tags("x").Write v.

6. Screen (${P.W} x ${P.H}), objects from screen_objects.csv (screen_layout.svg shows where they go)
   - BG: Graphic view, graphic ${P.bgName}, layer 0, at 0,0.
   - Graphic I/O fields: mode Output, graphic list and process tag as listed, background/fill pattern transparent.
   - I/O fields (*_V, analog sensors and camera codes): mode Output, decimal, process tag as listed.
     They show the raw PLC value (S7 0..27648, Beckhoff 0..32767, or mm/g); add linear scaling to the tag if you want units.
   - Tank level fields (*_Pct): mode Output, decimal, the internal tag *_Pct. PlantTick writes the level in % into it.
   - Product objects (*_P0, *_P1, ...): Graphic I/O field with GL_Product and the pocket tag,
     plus Animations > Movements > Diagonal movement: tag *_X, range and start/end positions as listed.
     Configure one, then copy, paste and change tag and positions.
   - Layers: 1 conveyors and process, 2 products, 3 machines (they stand in front of the products).

7. Download and test with PLCSIM Advanced and your PLC program.
`;
}
function readmePlcAnim(P) {
  return `Animation in the PLC for "${P.scene.name}" (no HMI script; Comfort and Basic panels)

PlantHMI.db       data block with the animation tags (phases, pockets, frames).
PlantAnim.scl     function block PlantAnim and its instance DB PlantAnim_DB. It reads the plant bits
                  from "PlantIO" and moves the products every 100 ms, the same logic as PlantTick.vbs.
hmi_tags_plc.csv  HMI tags for this way: the animation tags are PLC tags in "PlantHMI".

1. PLC: add PlantHMI.db, then PlantAnim.scl as external source files and generate blocks
   (PlantIO.db from the PLC kit must exist first). Call it in Main (OB1):   "PlantAnim_DB"();
2. HMI: create the tags from hmi_tags_plc.csv (not hmi_tags.csv). Screen objects use them directly,
   acquisition "Cyclic in operation", 100 ms (or 200 ms on small panels).
3. Skip the VB script PlantTick and the HmiTick event.
4. Graphics, graphic lists and screen objects: as in the main README.

The screen geometry (product positions) is built into PlantAnim: export again if you change the screen size.
Experimental: generated from the plant, not yet compiled in TIA Portal. Check before use.
`;
}
function readmeUnified(P, guid) {
  return `WinCC Unified kit for "${P.scene.name}" (PC runtime and Unified Comfort Panels)
Made with Plant Builder 2D v${PB_VER}. EXPERIMENTAL: built from the Siemens documentation, not yet imported into TIA Portal.

OPTION A, recommended: one Custom Web Control that draws and animates the whole plant
  1. Get webcc.min.js from Siemens (Custom Web Control example, Siemens Industry Online Support
     entry 109779176). Copy it into CustomWebControl\\{${guid}}\\control\\ . Do not change it.
  2. Run CustomWebControl\\make_cwc.bat. It zips the folder to {${guid}}.zip
     (or zip the CONTENT of the folder yourself, the zip name must be the GUID in braces).
  3. Copy the zip to <your TIA project folder>\\UserFiles\\CustomControls\\ .
     In TIA Portal: Toolbox > My controls (refresh), drag "PlantMimic" onto the screen and size it.
  4. Properties > Interface: bind each property to the PLC tag with the same name, for example
     CV1_Run -> "PlantIO".CV1_Run. Set Demo = TRUE to see it move without a PLC.
  The control runs the same motion as Plant Builder. Test it on the PC runtime first,
  Unified Comfort Panels have less power.

OPTION B: native screen objects (same idea as the Comfort/Advanced kit)
  1. Add the SVG files from graphics to the project graphics.
  2. Create the graphic lists in graphic_lists.csv.
  3. Create the tags in hmi_tags.csv (internal tags and PLC tags).
  4. Place the objects from screen_objects.csv (positions in pixels, screen ${P.W} x ${P.H}).
     Graphic views: dynamize "Graphic" with the graphic list and the tag.
     I/O fields (*_V): output, decimal, process value = the listed tag (raw analog value).
     Tank level fields (*_Pct): output, decimal, the internal tag *_Pct (PlantTick writes the level in %).
  5. Add a small text box "PlantTick" anywhere. Dynamize its property "Text" with a script,
     trigger Cyclic T${P.opt.cyc}ms, and paste PlantTick_Unified.js as the script body.
     It moves the product objects (Left/Top) and writes the frame tags.
`;
}
function readmeTop(P, parts) {
  return `Plant Builder 2D v${PB_VER} export: "${P.scene.name}"

${parts.join('\n')}
scene.plant.json      the plant, open it again in Plant Builder (Open)

Signals: every element has tags PREFIX_Signal, for example CV1_Run (Q, PLC output) or PE1_Out (I, sensor).
The PLC kit has the data block PlantIO with all of them.
The HMI files are experimental. If something does not import or move as expected, send a screenshot.
`;
}
const LINM = (el) => el.move === 'down' || el.move === 'across';
/* ---------- I/O addresses ---------- */
/* Plant Builder gives no addresses by itself: the user types the ones his PLC program uses (like in Factory I/O),
   or asks for free ones (assignFree). A signal without an address is not connected to the PLC's I/O. */
/* what an address covers: area letter, first and last byte, bit (or -1 for a whole word / double word) */
function adrSpan(a) {
  let m = /^%([IQM])(\d+)\.([0-7])$/.exec(a); if (m) return { ar: m[1], b0: +m[2], b1: +m[2], bit: +m[3] };
  m = /^%([IQM])([WD])(\d+)$/.exec(a); if (m) return { ar: m[1], b0: +m[3], b1: +m[3] + (m[2] === 'D' ? 3 : 1), bit: -1, k: m[2] };
  return null;
}
function overlaps(a, b) {
  const x = adrSpan(a), y = adrSpan(b);
  if (!x || !y || x.ar !== y.ar || x.b1 < y.b0 || y.b1 < x.b0) return false;
  return x.bit < 0 || y.bit < 0 || x.bit === y.bit;
}
/* the address form a type needs: bit, word (2 bytes) or double word (4 bytes) */
const adrKind = (t) => (t === 'Bool' ? 'X' : (PB.TYPES[t] || PB.TYPES.Int).b === 4 ? 'D' : 'W');
const fitsType = (a, t) => { const x = adrSpan(a); return !!x && (adrKind(t) === 'X' ? x.bit >= 0 : x.k === adrKind(t)); };
/* the next free address for a signal: bits from byte b0, words and double words from byte 64 (or b0 when higher),
   double words on 4-byte boundaries (CODESYS numbers them byte / 4) */
function nextFree(s, used, b0) {
  const free = (a) => { for (const u of used) if (overlaps(a, u)) return false; return true; };
  const k = adrKind(s.t), st = Math.max(0, Math.floor(+b0 || 0));
  if (k === 'X') { for (let b = st * 8; ; b++) { const a = `%${s.d}${b >> 3}.${b & 7}`; if (free(a)) return a; } }
  const w0 = Math.max(64, st), step = k === 'D' ? 4 : 2;
  for (let w = Math.ceil(w0 / step) * step; ; w += step) { const a = `%${s.d}${k}${w}`; if (free(a)) return a; }
}
/* the addresses the user gave (only the ones that fit the signal's type) */
function ioAddresses(scene) {
  const io = scene.io || {}, out = {};
  for (const s of PB.allSignals(scene)) if (io[s.tag] && fitsType(io[s.tag], s.t)) out[s.tag] = io[s.tag];
  return out;
}
/* free addresses for the signals that have none (only those of the elements in `only`, when given); the given ones stay. Returns how many were added. */
function assignFree(scene, b0, only) {
  const sigs = PB.allSignals(scene), have = ioAddresses(scene), used = Object.values(have);
  scene.io = Object.assign({}, scene.io || {});
  let n = 0;
  for (const s of sigs) if (!have[s.tag] && (!only || only.has(s.el.id))) { const a = nextFree(s, used, b0); scene.io[s.tag] = a; used.push(a); n++; }
  return n;
}
/* keep scene.io and scene.names in step with the plant: nothing for removed signals; no new addresses */
function settleIo(scene) {
  const sigs = PB.allSignals(scene), tags = new Set(sigs.map((s) => s.tag));
  if (scene.names) for (const k of Object.keys(scene.names)) if (!tags.has(k)) delete scene.names[k];
  if (scene.io) for (const k of Object.keys(scene.io)) if (!tags.has(k)) delete scene.io[k];
}
const xmlEsc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/* minimal .xlsx with one sheet of text cells */
async function xlsx(sheetName, rows) {
  const Zip = await ensureZip(), z = new Zip();
  const col = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const data = rows.map((r, ri) => `<row r="${ri + 1}">` + r.map((v, ci) => `<c r="${col(ci)}${ri + 1}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v == null ? '' : v)}</t></is></c>`).join('') + '</row>').join('');
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  z.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlEsc(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  z.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  z.file('xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${data}</sheetData></worksheet>`);
  return z.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
/* PLC tag tables need an address: only the signals that have one (the others are not connected) */
function tagTable(scene) {
  const adr = ioAddresses(scene), rows = [['Name', 'Path', 'Data Type', 'Logical Address', 'Comment', 'Hmi Visible', 'Hmi Accessible', 'Hmi Writeable', 'Typeobject ID', 'Version ID']];
  for (const s of PB.allSignals(scene)) if (adr[s.tag]) rows.push([s.plc, 'Plant', s.t, adr[s.tag], `${s.d} ${s.desc}`, 'True', 'True', 'True', '', '']);
  return rows;
}
function tiaPaste(scene) {
  const adr = ioAddresses(scene);
  return PB.allSignals(scene).filter((s) => adr[s.tag]).map((s) => [s.plc, s.t, adr[s.tag]].join('\t')).join('\r\n') + '\r\n';
}
function gvl(scene, flavour) {
  const adr = ioAddresses(scene), sigs = PB.allSignals(scene);
  const cds = (a) => a.replace(/^%([IQ])(\d+)\.(\d+)$/, '%$1X$2.$3').replace(/^%([IQ])W(\d+)$/, (m, k, n) => `%${k}W${n / 2}`).replace(/^%([IQ])D(\d+)$/, (m, k, n) => `%${k}D${n / 4}`);
  let t = flavour === 'twincat' ? `{attribute 'qualified_only'}\r\nVAR_GLOBAL\r\n` : `VAR_GLOBAL\r\n`;
  for (const s of sigs) t += `\t${s.plc} : ${String(s.t).toUpperCase()};\t// ${s.d} ${!adr[s.tag] ? '(no address)' : flavour === 'codesys' ? cds(adr[s.tag]) : adr[s.tag]}  ${s.desc}\r\n`;
  t += `\tHmiTick : INT;\t// counts up every 100 ms (HMI animation)\r\nEND_VAR\r\n`;
  return t;
}

/* PLC kit */
/* a machine from parts in the PLC starter program: the same steps as the built-in logic (machine editor > Test) */
function asmCode(m, A, io, vars) {
  const AS = root.PBASM, pl = AS.plan(m), G = pl.G, id = m.id, code = [];
  const x = (p, n) => io(id + '_' + p.id + '_' + n), name = String(m.label || '').replace(/[\r\n"]/g, ' ');
  if (pl.kind === 'none') return [`// ${id} "${name}": machine from parts without moving parts`];
  if (pl.kind === 'motors') return [`// ${id} "${name}" (machine from parts): its motors run with the line`, ...G.mots.map((p) => `${x(p, 'Run')} := #LineRun;`)];
  const S = pl.steps, last = S[S.length - 1].n, sq = `#${id}_Seq`, et = `#${id}_Tmr.ET`;
  const T = (s) => 'T#' + (Math.abs(s - Math.round(s)) < 1e-9 ? Math.round(s) + 'S' : Math.round(s * 1000) + 'MS');
  const home = (p) => x(p, p.k === 'cyl' ? 'IsRet' : 'AtMin'), end = (p) => x(p, p.k === 'cyl' ? 'IsExt' : 'AtMax');
  const all = (L) => (L.length ? L.join(' AND ') : 'TRUE'), any = (L) => (L.length ? (L.length > 1 ? '(' + L.join(' OR ') + ')' : L[0]) : 'FALSE');
  const holding = any([...G.vacs.map((p) => x(p, 'OK')), ...G.grps.map((p) => x(p, 'Closed'))]);
  const a = A.att[id], lane = a && a.lane, sen = pl.trig;
  vars.push(`      ${id}_Seq : Int;   // step of machine ${id}`, `      ${id}_Last : Int;   // step in the last cycle`, `      ${id}_Tmr : TON_TIME;   // time in the step of ${id}`);
  code.push(`// ${id} "${name}" (machine from parts): ${S.map((s) => s.name).join(', ')}`);
  let trig, first = '';
  if (sen && G.stps.length) {
    /* after the stopper let a product go, the next one needs this long to come from the tools to the stopper */
    const v = lane && lane.el.speed > 0 ? lane.el.speed : 80, settle = Math.min(20, Math.max(0.5, Math.round((pl.reach / v + 0.5) * 10) / 10));
    vars.push(`      ${id}_At : TON_TIME;   // a product stands at photo-eye ${sen.id} of ${id}`);
    code.push(`#${id}_At(IN := ${x(sen, 'Out')}, PT := T#300MS);`);
    trig = `#${id}_At.Q AND ${et} >= ${T(settle)}`;
  } else if (sen) {
    vars.push(`      ${id}_Done : Bool;   // the product at photo-eye ${sen.id} is done`);
    code.push(`IF NOT ${x(sen, 'Out')} THEN`, `    #${id}_Done := FALSE;`, 'END_IF;');
    trig = `${x(sen, 'Out')} AND NOT #${id}_Done`; first = `            #${id}_Done := TRUE;`;
  } else {
    vars.push(`      ${id}_Start : Bool;   // ${id} has no photo-eye: set this from your own logic to start a cycle`);
    trig = `#${id}_Start`; first = `            #${id}_Start := FALSE;`;
  }
  code.push(`#${id}_Tmr(IN := ${sq} = #${id}_Last, PT := T#1H);`, `#${id}_Last := ${sq};`, 'IF NOT #LineRun THEN', `    ${sq} := 0;`, 'END_IF;');
  code.push(`CASE ${sq} OF`, `    0:  // wait for a product${G.stps.length ? ' at the stopper' : ''}`, `        IF #LineRun AND ${trig}${G.lin.length ? ' AND ' + all(G.lin.map(home)) : ''} THEN`);
  if (first) code.push(first);
  if (pl.checks.length) code.push(`            IF ${any(pl.checks.map((p) => x(p, 'Out')))} THEN   // the product reaches the tools`, `                ${sq} := ${S[0].n};`, '            ELSE   // a short rest: only let it go', `                ${sq} := ${last};`, '            END_IF;');
  else code.push(`            ${sq} := ${S[0].n};`);
  code.push('        END_IF;');
  S.forEach((s, k) => {
    const next = k === S.length - 1 ? 0 : S[k + 1].n;
    let c;
    if (s.w === 'pops') c = all(G.pops.map((p) => x(p, 'IsUp')));
    else if (s.w === 'mots') c = all(G.mots.map((p) => x(p, 'FB')));
    else if (s.w === 'Vout') c = all(G.V.map(end)); else if (s.w === 'Vhome') c = all(G.V.map(home));
    else if (s.w === 'Hout') c = all(G.H.map(end)); else if (s.w === 'Hhome') c = all(G.H.map(home));
    else if (s.w === 'grip') c = holding;
    if (s.w === 'time') c = `${et} >= ${T(s.t)}`;
    else if (s.w === 'release') c = (G.pops.length ? all(G.pops.map((p) => x(p, 'IsDn'))) + ' AND ' : '') + `${et} >= ${T(s.t)}`;
    else c = `${c} OR ${et} >= ${T(s.t)}`;
    code.push(`    ${s.n}: // ${s.name}`, `        IF ${c} THEN`);
    if (s.branch) code.push(`            IF ${holding} THEN`, `                ${sq} := ${next};`, '            ELSE', `                ${sq} := ${last};`, '            END_IF;');
    else code.push(`            ${sq} := ${next};`);
    code.push('        END_IF;');
  });
  code.push('END_CASE;');
  /* the outputs follow from the step */
  const inS = (f) => {
    const ns = S.filter(f).map((s) => s.n); if (!ns.length) return 'FALSE';
    if (ns.length === 1) return `${sq} = ${ns[0]}`;
    const ix = ns.map((n) => S.findIndex((s) => s.n === n)), run = ix.every((v, i) => !i || v === ix[i - 1] + 1);
    return run ? `(${sq} >= ${ns[0]} AND ${sq} <= ${ns[ns.length - 1]})` : '(' + ns.map((n) => `${sq} = ${n}`).join(' OR ') + ')';
  };
  code.push(`// ${id}: outputs from the step`);
  for (const p of G.pops) code.push(`${x(p, 'Up')} := ${inS((s) => s.st.pops)};`);
  for (const p of G.mots) code.push(`${x(p, 'Run')} := ${inS((s) => s.st.mots)};`);
  for (const p of G.lin) {
    const o = inS((s) => (G.V.includes(p) ? s.st.V : s.st.H));
    if (p.k === 'cyl') { code.push(`${x(p, 'Ext')} := ${o};`); if (p.drive === 'double') code.push(`${x(p, 'Ret')} := NOT ${o.startsWith('(') ? o : '(' + o + ')'};`); }
    else code.push(`${x(p, 'Plus')} := ${o} AND NOT ${x(p, 'AtMax')};`, `${x(p, 'Minus')} := NOT ${o.startsWith('(') ? o : '(' + o + ')'} AND NOT ${x(p, 'AtMin')};`);
  }
  for (const p of G.vacs) code.push(`${x(p, 'On')} := ${inS((s) => s.st.tools)};`);
  for (const p of G.grps) code.push(`${x(p, 'Close')} := ${inS((s) => s.st.tools)};`);
  for (const p of G.stps) code.push(`${x(p, 'Stop')} := NOT (${sq} = ${last} AND ${et} < ${T(AS.PULSE)});   // down for a moment to let the product go`);
  code.push(`IF ${sq} <> 0 THEN`, '    #Busy := TRUE;', 'END_IF;');
  if (!G.stps.length && lane) code.push(`IF ${sq} <> 0 AND ${sq} <> ${last} THEN   // no stopper: ${lane.id} stops while ${id} works`, `    #Hold_${lane.id} := TRUE;`, 'END_IF;');
  return code;
}
const EXAMPLE_README = `Example program (optional)

PlantLogic.scl runs this plant on its own: line start/stop, stations, conveyors, machines, lamps, HMI tick.
PlantLogic_for_PLC_tags.scl is the same logic for the PLC tags with real addresses (IO_tags).

It writes the plant's outputs (Q). Use it alone, to look at or to start from.
Do not call it next to your own program: both would write the same outputs.

TIA Portal: External source files > add PLC/PlantIO.db, then PlantLogic.scl > Generate blocks from source,
then call "PlantLogic_DB"(); in OB1. Generated from the plant; check it before use.
`;
function plcKit(scene) {
  const sigs = PB.allSignals(scene), A = PB.analyze(scene);
  let db = `DATA_BLOCK "PlantIO"\r\n{ S7_Optimized_Access := 'TRUE' }\r\nVERSION : 0.1\r\nNON_RETAIN\r\n   STRUCT \r\n      HmiTick : Int;   // counts up every 100 ms, drives the HMI animation\r\n`;
  for (const s of sigs) db += `      ${s.tag} : ${s.t};   // ${s.d} ${s.desc.replace(/[\r\n]/g, ' ')}\r\n`;
  db += `   END_STRUCT;\r\n\r\n\r\nBEGIN\r\n\r\nEND_DATA_BLOCK\r\n`;
  /* a signal the user did not wire becomes a static variable of the block: inputs read 0
     (NC contacts read 1 = not pressed), outputs are written there and go nowhere */
  const unwired = new Map(), all = {};
  for (const e of scene.els) for (const x of PB.sigsAll(e)) all[e.id + '_' + x.n] = x;
  const has = (t) => sigs.some((s) => s.tag === t);
  const io = (t) => { if (t === 'HmiTick' || has(t) || !all[t]) return `"PlantIO".${t}`; unwired.set(t, all[t]); return `#${t}`; };
  const vars = ['      LineRun : Bool;   // line running', '      Busy : Bool;   // a station is working', '      TickTmr : TON_TIME;   // 100 ms tick for the HMI', '      TickPulse : Bool;   // 100 ms pulse'];
  const code = [];
  const panel = scene.els.find((e) => e.type === 'panel');
  /* start, stop and emergency stop: the operator panel and any separate push buttons or E-stops */
  const estops = [], stops = [], starts = [];
  if (panel) { const p = panel.id; estops.push(`NOT ${io(p + '_EStop')}`); stops.push(`NOT ${io(p + '_Stop')}`); starts.push(io(p + '_Start')); }
  for (const b of scene.els) {
    if (b.type === 'estop') estops.push(`NOT ${io(b.id + '_OK')}`);
    else if (b.type === 'button' && /stop/i.test(b.label || '')) stops.push(b.nc ? `NOT ${io(b.id + '_In')}` : io(b.id + '_In'));
    else if (b.type === 'button' && /start/i.test(b.label || '')) starts.push(b.nc ? `NOT ${io(b.id + '_In')}` : io(b.id + '_In'));
  }
  const offCond = [...estops, ...stops], esExpr = estops.length > 1 ? '(' + estops.join(' OR ') + ')' : (estops[0] || '');
  code.push('// HMI animation tick: +1 every 100 ms');
  code.push('#TickTmr(IN := NOT #TickPulse, PT := T#100MS);', '#TickPulse := #TickTmr.Q;', 'IF #TickPulse THEN', `    IF ${io('HmiTick')} >= 30000 THEN`, `        ${io('HmiTick')} := 0;`, '    ELSE', `        ${io('HmiTick')} := ${io('HmiTick')} + 1;`, '    END_IF;', 'END_IF;', '');
  if (offCond.length && starts.length) {
    code.push('// Line start and stop: start buttons are NO, stop buttons and emergency stops as wired (NC: FALSE = pressed)');
    code.push(`IF ${offCond.join(' OR ')} THEN`, '    #LineRun := FALSE;', `ELSIF ${starts.join(' OR ')} THEN`, '    #LineRun := TRUE;', 'END_IF;', '');
  } else if (offCond.length) {
    code.push('// no start button: the line runs while no stop or emergency stop is pressed');
    code.push(`#LineRun := NOT (${offCond.join(' OR ')});`, '');
  } else code.push('#LineRun := TRUE;   // no operator panel in the plant', '');
  /* AI agents: what they report goes into the program like any sensor */
  const ags = scene.els.filter((e) => e.type === 'ai' && e.target && all[e.id + '_Warn']);
  if (ags.length) {
    vars.push('      AiWarn : Bool;   // an AI agent warns: plan maintenance', '      AiAlarm : Bool;   // an AI agent alarms: the line stops');
    code.push(`// AI agents (${ags.map((e) => e.id + ' watches ' + e.target).join(', ')}): Warn -> yellow tower lamp, Alarm -> red lamp and the line stops.`,
      '// AIx_Msg tells why (0 OK, 1 learning, 2 slower than normal, 3 stuck, ...). The HMI button "Maintenance done" writes AIx_Relearn itself.',
      `#AiWarn := ${ags.map((e) => io(e.id + '_Warn')).join(' OR ')};`, `#AiAlarm := ${ags.map((e) => io(e.id + '_Alarm')).join(' OR ')};`,
      'IF #AiAlarm THEN', '    #LineRun := FALSE;', 'END_IF;', '');
  }
  code.push('#Busy := FALSE;');
  const holdLanes = new Set();
  const onLane = (e) => PB.stDef(e) && A.att[e.id] && A.att[e.id].lane;
  for (const st of scene.els.filter(onLane)) if (!PB.stopOn(st) || PB.stDef(st).kind === 'push') holdLanes.add(A.att[st.id].lane.id);
  /* machines from parts without a stopper stop their conveyor while they work */
  const AS = root.PBASM, asms = AS ? scene.els.filter((e) => e.type === 'asm') : [];
  for (const m of asms) { const pl = AS.plan(m), a = A.att[m.id]; if (pl.kind === 'cycle' && !pl.G.stps.length && a && a.lane) holdLanes.add(a.lane.id); }
  for (const l of holdLanes) { vars.push(`      Hold_${l} : Bool;   // ${l} stopped for a station`); code.push(`#Hold_${l} := FALSE;`); }
  code.push('');
  /* analog sensors: scale the raw value into mm or g, as you would in a real program */
  for (const el of scene.els.filter((e) => (e.type === 'dist' && e.out !== 'digital') || e.type === 'scale')) {
    const tag = el.id + (el.type === 'scale' ? '_W' : '_Val'), unit = el.type === 'scale' ? 'g' : 'mm', max = el.type === 'scale' ? (el.cap || 2000) : (el.range || 600);
    const fmt = el.fmt || 's7', v = `${el.id}_${unit}`;
    vars.push(`      ${v} : Real;   // ${el.id} in ${unit}`);
    code.push(`// ${el.id}: analog ${fmt === 'real' || fmt === 'eng' ? 'value already in ' + unit : `${fmt === 'tc' ? '0..32767' : '0..27648'} = 0..${max} ${unit}`}`);
    if (fmt === 'real') code.push(`#${v} := ${io(tag)};`);
    else if (fmt === 'eng') code.push(`#${v} := INT_TO_REAL(${io(tag)});`);
    else code.push(`#${v} := SCALE_X(MIN := 0.0, VALUE := NORM_X(MIN := 0, VALUE := ${io(tag)}, MAX := ${fmt === 'tc' ? 32767 : 27648}), MAX := ${/\./.test(num(max)) ? num(max) : num(max) + '.0'});`);
  }
  for (const el of scene.els.filter((e) => e.type === 'vision' && e.trig === 'ext')) code.push(`// ${el.id}: the camera waits for ${io(el.id + '_Trig')}; set it from a photo-eye in front of the camera, then read ${el.id}_OK / ${el.id}_NOK.`);
  code.push('');
  for (const st of scene.els.filter(onLane)) {
    const d = PB.stDef(st), id = st.id, lane = A.att[id].lane.id, stopper = d.kind !== 'push' && PB.stopOn(st);
    const dbl = st.type === 'machine' && st.drive === 'double' && st.move !== 'turn' && st.move !== 'work';
    vars.push(`      ${id}_Seq : Int;   // step of ${id}`, `      ${id}_Tmr : TON_TIME;   // timeout of ${id}`);
    const cmd = io(id + '_' + d.cmd), pres = io(id + '_Present');
    if (d.kind === 'push') {
      vars.push(`      ${id}_Done : Bool;   // this product is handled`);
      code.push(`// ${id} pusher: stop ${lane}, push products the vision check marks bad, go on`);
      code.push(`IF NOT ${pres} THEN`, `    #${id}_Done := FALSE;`, 'END_IF;');
      code.push(`CASE #${id}_Seq OF`, `    0:  ${cmd} := FALSE;`, `        IF #LineRun AND ${pres} AND ${io(id + '_Bad')} AND NOT #${id}_Done THEN`, `            #${id}_Seq := 1;`, '        END_IF;',
        `    1:  ${cmd} := TRUE;`, `        #Hold_${lane} := TRUE;`, `        IF ${io(id + '_' + (d.ext || 'Ext'))} OR #${id}_Tmr.Q THEN`, `            #${id}_Seq := 2;`, '        END_IF;',
        `    2:  ${cmd} := FALSE;`, `        #Hold_${lane} := TRUE;`, `        IF ${io(id + '_' + (d.ret || 'Ret'))} THEN`, `            #${id}_Done := TRUE;`, `            #${id}_Seq := 0;`, '        END_IF;', 'END_CASE;',
        `#${id}_Tmr(IN := #${id}_Seq = 1, PT := T#3S);`);
      if (dbl) code.push(`${io(id + '_Ret')} := NOT ${cmd};   // double-acting: retract whenever not extending`);
      code.push('');
      continue;
    }
    const done = d.kind === 'press' ? io(id + '_' + (d.dn || 'Dn')) : io(id + '_' + d.done);
    code.push(`// ${id} ${st.type === 'machine' ? 'machine "' + (st.label || '') + '"' : st.type}: ${stopper ? 'stopper holds the product' : `stop ${lane} while working`}, ${d.kind === 'press' ? 'extend and retract' : (PB.OPS[d.op] ? d.op : 'work') + ' until done'}, release`);
    code.push(`CASE #${id}_Seq OF`);
    code.push(`    0:  ${cmd} := FALSE;`); if (stopper) code.push(`        ${io(id + '_Stop')} := TRUE;`);
    code.push(`        IF #LineRun AND ${pres} THEN`, `            #${id}_Seq := 1;`, '        END_IF;');
    code.push(`    1:  ${cmd} := #LineRun;`, '        #Busy := TRUE;'); if (!stopper) code.push(`        #Hold_${lane} := TRUE;`);
    code.push(`        IF ${done} OR #${id}_Tmr.Q THEN`, `            ${cmd} := FALSE;`, `            #${id}_Seq := ${d.kind === 'press' ? 2 : 3};`, '        END_IF;');
    if (d.kind === 'press') { code.push(`    2:  ${cmd} := FALSE;`, '        #Busy := TRUE;'); if (!stopper) code.push(`        #Hold_${lane} := TRUE;`); code.push(`        IF ${io(id + '_' + (d.up || 'Up'))} THEN`, `            #${id}_Seq := 3;`, '        END_IF;'); }
    code.push(`    3:  ${cmd} := FALSE;`); if (stopper) code.push(`        ${io(id + '_Stop')} := FALSE;`);
    code.push(`        IF NOT ${pres} THEN`, `            #${id}_Seq := 0;`, '        END_IF;', 'END_CASE;');
    code.push(`#${id}_Tmr(IN := #${id}_Seq = 1, PT := T#10S);`);
    if (dbl) code.push(`${io(id + '_Ret')} := NOT ${cmd};   // double-acting: retract whenever not extending`);
    code.push('');
  }
  for (const m of asms) code.push(...asmCode(m, A, io, vars), '');
  /* operator devices, displays and process extras */
  for (const el of scene.els) {
    const x = (n) => io(el.id + '_' + n);
    if (el.type === 'lamp') code.push(`${x('On')} := #LineRun;   // pilot lamp ${el.label || ''}`);
    else if (el.type === 'textdisp') code.push(`IF #LineRun THEN ${x('Msg')} := 1; ELSE ${x('Msg')} := 0; END_IF;   // text display: message number`);
    else if (el.type === 'display' && !el.src) code.push(`// ${el.id}: write the number to show into ${x('Val')}, e.g. a product counter`);
    else if (el.type === 'alarm' && !el.src) code.push(`// ${el.id}: set ${x('On')} for "${el.text || ''}"; ${x('Ack')} is the acknowledge button`);
    else if (el.type === 'tank' && el.heat && el.hpwr) code.push(`// ${el.id}: write the heater power 0..27648 into ${x('HeatPwr')} from your temperature PID (PID_Compact, input: temperature transmitter)`, `${x('HeatPwr')} := 0;`);
    else if (el.type === 'tank' && el.heat) {
      const sp = el.tsp == null ? 60 : el.tsp;
      const tt = scene.els.find((t) => t.type === 'tx' && t.meas === 'temp' && A.att[t.id] && A.att[t.id].tgt === el);
      if (tt) {
        const fmt = tt.fmt || 's7', max = tt.range > 0 ? tt.range : 150, full = fmt === 'tc' ? 32767 : fmt === 'eng' ? max : 27648;
        const lim = (c) => (fmt === 'real' ? (/\./.test(num(c)) ? num(c) : num(c) + '.0') : Math.round((c / max) * full));
        code.push(`// ${el.id} heater: two-point control around ${sp} °C with ${tt.id}`, `IF ${io(tt.id + '_Val')} < ${lim(sp - 2)} THEN ${x('Heat')} := TRUE; ELSIF ${io(tt.id + '_Val')} > ${lim(sp + 2)} THEN ${x('Heat')} := FALSE; END_IF;`);
      } else code.push(`// ${el.id}: switch ${x('Heat')} from your temperature control (add a temperature transmitter on the tank)`);
    }
    else if (el.type === 'machine' && !(A.att[el.id] && A.att[el.id].lane)) code.push(`// ${el.id}: machine "${el.label || ''}" is not on a conveyor; drive ${x(LINM(el) ? 'Ext' : 'Run')} from your own sequence`);
  }
  code.push('');
  for (const rb of scene.els.filter((e) => e.type === 'robot' && A.att[e.id])) {
    const id = rb.id, x = (n) => io(id + '_' + n), hold = rb.mode !== 'move', need = rb.mode === 'palletize' ? 3 : 1;
    vars.push(`      ${id}_Seq : Int;   // cycle step of robot ${id}`);
    code.push(`// ${id} robot (${rb.mode}): start a cycle when a part and the target are ready`);
    code.push(`CASE #${id}_Seq OF`, `    0:  ${x('Start')} := FALSE;`, `        IF #LineRun AND ${x('Ready')} AND ${x('Part')} AND ${x('Target')} THEN`, `            #${id}_Seq := 1;`, '        END_IF;',
      `    1:  ${x('Start')} := TRUE;`, '        #Busy := TRUE;', `        IF ${x('Done')} THEN`);
    if (hold) code.push(`            #${id}_Cnt := #${id}_Cnt + 1;`);
    code.push(`            #${id}_Seq := 2;`, '        END_IF;', `    2:  ${x('Start')} := FALSE;`, `        IF NOT ${x('Done')} THEN`, `            #${id}_Seq := 0;`, '        END_IF;', 'END_CASE;');
    if (hold) {
      vars.push(`      ${id}_Cnt : Int;   // cycles done on the current target`, `      ${id}_Rel : Bool;   // target released`);
      code.push(`// ${id}: hold the target with the stopper until ${need} cycle(s) are done`, `IF NOT #${id}_Rel AND #${id}_Cnt >= ${need} THEN`, `    #${id}_Rel := TRUE;`, 'END_IF;',
        `IF #${id}_Rel AND NOT ${x('Present')} THEN`, `    #${id}_Rel := FALSE;`, `    #${id}_Cnt := 0;`, 'END_IF;', `${x('Stop')} := NOT #${id}_Rel;`);
    }
    code.push('');
  }
  code.push('// Conveyors and feeders');
  for (const L of A.lanes) {
    code.push(`${io(L.id + '_Run')} := #LineRun${holdLanes.has(L.id) ? ` AND NOT #Hold_${L.id}` : ''};`);
    if (L.el.drv === 'vfd') code.push(`${io(L.id + '_Speed')} := ${Math.round((L.el.dsp == null ? 100 : L.el.dsp) / 100 * 27648)};   // belt speed ${L.el.dsp == null ? 100 : L.el.dsp} %`);
  }
  for (const s of scene.els.filter((e) => e.type === 'src' && e.ctl === 'plc')) code.push(`${io(s.id + '_Feed')} := #LineRun;`);
  code.push('');
  for (const el of scene.els) {
    const x = (n) => io(el.id + '_' + n);
    if (el.type === 'drive') {
      const vfd = el.drive !== 'dol', flt = x(vfd ? 'Fault' : 'Trip');
      code.push(`// ${el.id} ${vfd ? 'drive' : 'motor'} "${el.label || ''}": run with the line, stop on a fault; reset the fault while the line is stopped`);
      code.push(`${x('Run')} := #LineRun AND NOT ${flt};`);
      if (vfd) code.push(`${x('Speed')} := ${Math.round(Math.max(0, Math.min(100, el.dsp == null ? 75 : el.dsp)) / 100 * 27648)};   // ${el.dsp == null ? 75 : el.dsp} % of ${el.rpm || 1450} rpm${el.ctl === 'trq' || el.ctl === 'plc' ? ' (speed limit in torque control)' : ''}`);
      if (vfd && el.ctl === 'plc') code.push(`${x('Mode')} := 1;   // control mode: 0 V/f, 1 sensorless vector, 2 vector with encoder, 3 torque`);
      if (vfd && (el.ctl === 'trq' || el.ctl === 'plc')) code.push(`${x('TrqSet')} := ${Math.round(Math.max(0, Math.min(200, el.trq0 == null ? 50 : +el.trq0)) * 10)};   // torque ${el.trq0 == null ? 50 : el.trq0} % of rated (0.1 % units)`);
      code.push(`${x('Reset')} := ${flt} AND NOT #LineRun;`);
      if (el.mon !== false) {
        vars.push(`      ${el.id}_Warn : Bool;   // ${el.id}: maintenance warning (vibration or temperature high)`);
        code.push(`// ${el.id} condition monitoring: warn before it fails (vibration > 4.5 mm/s or winding > 110 °C)`,
          `#${el.id}_Warn := ${x('Vib')} > 45 OR ${x('Temp')} > 110;`);
      }
      code.push('');
    }
    else if (el.type === 'axis') {
      const L = el.len || 400, p1 = Math.round(L * 20), p2 = Math.round(L * 80), id = el.id;
      vars.push(`      ${id}_Seq : Int;   // step of axis ${id}`, `      ${id}_Dwell : TON_TIME;   // pause of ${id} at each end`);
      code.push(`// ${id} servo axis "${el.label || ''}": home once, then move between ${p1 / 100} mm and ${p2 / 100} mm.`,
        `// Commands are held until the axis answers (Busy), so a fast PLC cycle does not miss them.`,
        `${x('Enable')} := TRUE;`, `${x('VelSet')} := 0;   // 0 = maximum speed`,
        `IF ${x('Fault')} THEN`, `    #${id}_Seq := 0;`, 'END_IF;',
        `CASE #${id}_Seq OF`,
        `    0:  ${x('Start')} := FALSE;`, `        ${x('Home')} := FALSE;`, `        ${x('Reset')} := ${x('Fault')};`,
        `        IF NOT ${x('Fault')} AND ${x('Ready')} AND #LineRun THEN`, `            IF ${x('Homed')} THEN`, `                #${id}_Seq := 2;`, '            ELSE', `                #${id}_Seq := 1;`, '            END_IF;', '        END_IF;',
        `    1:  ${x('Home')} := TRUE;`, `        IF ${x('Busy')} THEN`, `            #${id}_Seq := 10;`, '        END_IF;',
        `    10: ${x('Home')} := FALSE;`, `        IF ${x('Homed')} AND NOT ${x('Busy')} THEN`, `            #${id}_Seq := 2;`, '        END_IF;',
        `    2:  ${x('PosSet')} := ${p1};`, `        ${x('Start')} := TRUE;`, `        IF ${x('Busy')} THEN`, `            #${id}_Seq := 3;`, '        END_IF;',
        `    3:  ${x('Start')} := FALSE;`, `        IF ${x('InPos')} THEN`, `            #${id}_Seq := 4;`, '        END_IF;',
        `    4:  IF #${id}_Dwell.Q AND #LineRun THEN`, `            #${id}_Seq := 5;`, '        END_IF;',
        `    5:  ${x('PosSet')} := ${p2};`, `        ${x('Start')} := TRUE;`, `        IF ${x('Busy')} THEN`, `            #${id}_Seq := 6;`, '        END_IF;',
        `    6:  ${x('Start')} := FALSE;`, `        IF ${x('InPos')} THEN`, `            #${id}_Seq := 7;`, '        END_IF;',
        `    7:  IF #${id}_Dwell.Q AND #LineRun THEN`, `            #${id}_Seq := 2;`, '        END_IF;',
        'END_CASE;', `#${id}_Dwell(IN := #${id}_Seq = 4 OR #${id}_Seq = 7, PT := T#500MS);`, '');
    }
    else if (el.type === 'fan') code.push(`${io(el.id + '_Run')} := #LineRun;`);
    else if (el.type === 'light') code.push(`${io(el.id + '_G')} := #LineRun${ags.length ? ' AND NOT #AiWarn' : ''};`, `${io(el.id + '_Y')} := #Busy${esExpr ? ` OR (NOT #LineRun AND NOT ${esExpr})` : ''}${ags.length ? ' OR #AiWarn' : ''};`, `${io(el.id + '_R')} := ${[esExpr, ags.length ? '#AiAlarm' : ''].filter(Boolean).join(' OR ') || 'FALSE'};`);
    else if ((el.type === 'valve' && el.ctl === 'analog') || (el.type === 'pump' && el.vfd)) {
      /* analog actuator: a simple P controller on the tank level; replace it with your PID (PID_Compact in TIA Portal) */
      const tk = el.auto === 'fill' ? el.to : el.auto === 'drain' ? el.from : '', tank = scene.els.find((e) => e.id === tk && e.type === 'tank');
      const out = io(el.id + (el.type === 'valve' ? '_Set' : '_Speed')), sp = Math.round(((el.lsp == null ? 60 : el.lsp) / 100) * 27648);
      if (tank) {
        const lv = `INT_TO_DINT(${io(tk + '_Lvl')})`, err = el.auto === 'fill' ? `${sp} - ${lv}` : `${lv} - ${sp}`;
        code.push(`// ${el.id}: hold ${tk} at ${el.lsp == null ? 60 : el.lsp} % (P controller, gain 4). For a real loop use PID_Compact: input ${tk}_Lvl, output ${el.id}_${el.type === 'valve' ? 'Set' : 'Speed'}`,
          `${out} := DINT_TO_INT(LIMIT(MN := 0, IN := 4 * (${err}), MX := 27648));`);
      } else code.push(`${out} := ${el.auto === 'off' ? '0' : el.auto === 'on' ? '27648' : 'SEL(G := #LineRun, IN0 := 0, IN1 := 27648)'};`);
      if (el.type === 'pump') code.push(`${io(el.id + '_Run')} := ${out} > 276;`);
    }
    else if (el.type === 'valve' || el.type === 'pump') {
      const q = io(el.id + (el.type === 'valve' ? '_Open' : '_Run')), tk = (id) => scene.els.find((e) => e.id === id && e.type === 'tank');
      if ((el.auto === 'fill' && tk(el.to)) || (el.auto === 'drain' && tk(el.from))) {
        vars.push(`      ${el.id}_Latch : Bool;   // ${el.id} ${el.auto} cycle`);
        const lv = io((el.auto === 'fill' ? el.to : el.from) + '_Lvl');
        if (el.auto === 'fill') code.push(`// ${el.id}: fill ${el.to} from 25 % to 85 %`, `IF ${lv} < 6912 THEN`, `    #${el.id}_Latch := TRUE;`, 'END_IF;', `IF ${lv} > 23500 THEN`, `    #${el.id}_Latch := FALSE;`, 'END_IF;');
        else code.push(`// ${el.id}: drain ${el.from} from 75 % to 15 %`, `IF ${lv} > 20736 THEN`, `    #${el.id}_Latch := TRUE;`, 'END_IF;', `IF ${lv} < 4147 THEN`, `    #${el.id}_Latch := FALSE;`, 'END_IF;');
        code.push(`${q} := #${el.id}_Latch;`);
      } else code.push(`${q} := ${el.auto === 'on' ? 'TRUE' : el.auto === 'off' ? 'FALSE' : '#LineRun'};`);
    }
  }
  for (const [t, x] of unwired) {
    const owner = scene.els.find((e) => t === e.id + '_' + x.n) || {}, nc = x.d === 'I' && x.t === 'Bool' && /NC/.test(x.desc);
    const on = x.d === 'Q' ? +((owner.off || {})[x.n] || 0) : nc ? 1 : 0;
    vars.push(`      ${t} : ${x.t}${on ? (x.t === 'Bool' ? ' := TRUE' : ' := ' + on) : ''};   // not wired in Plant Builder (${x.d} ${x.n} turned off)`);
  }
  const fbSrc = (body) => `FUNCTION_BLOCK "PlantLogic"\r\nTITLE = Starter program for ${scene.name.replace(/[\r\n]/g, ' ')}\r\n{ S7_Optimized_Access := 'TRUE' }\r\nVERSION : 0.1\r\n   VAR \r\n${vars.join('\r\n')}\r\n   END_VAR\r\n\r\n\r\nBEGIN\r\n` +
    body.map((l) => (l ? '\t' + l : '')).join('\r\n') + `\r\nEND_FUNCTION_BLOCK\r\n\r\nDATA_BLOCK "PlantLogic_DB"\r\n{ S7_Optimized_Access := 'TRUE' }\r\nVERSION : 0.1\r\nNON_RETAIN\r\n"PlantLogic"\r\n\r\nBEGIN\r\n\r\nEND_DATA_BLOCK\r\n`;
  const fb = fbSrc(code);
  const fbTags = fbSrc(code.map((l) => l.replace(/"PlantIO"\.(\w+)/g, '"$1"')));
  const map = { endpoint: 'opc.tcp://127.0.0.1:4840', username: '', password: '', cycle_ms: 100,
    signals: sigs.map((s) => ({ name: s.tag, dir: s.d === 'I' ? 'to' : 'from', type: s.t, node: `ns=3;s="PlantIO"."${s.tag}"` })),
    plant: scene.els.filter((e) => e.type !== 'text' && e.type !== 'pipe').map((e) => {
      const o = { id: e.id, type: e.type };
      if (A.att[e.id] && A.att[e.id].lane) o.lane = A.att[e.id].lane.id;
      if (A.att[e.id] && A.att[e.id].tank) o.tank = A.att[e.id].tank.id;
      if (PB.stDef(e)) o.stopper = PB.stDef(e).kind !== 'push' && PB.stopOn(e);
      if (e.type === 'valve' || e.type === 'pump') Object.assign(o, { auto: e.auto, from: e.from || '', to: e.to || '' });
      if (e.type === 'src') o.ctl = e.ctl;
      if (e.type === 'robot') o.mode = e.mode;
      return o;
    }) };
  const sl = csv([['Tag', 'I/Q', 'Type', 'Element', 'Meaning', 'OPC UA node'], ...sigs.map((s) => [s.tag, s.d, s.t, s.el.id, s.desc, `ns=3;s="PlantIO"."${s.tag}"`])]);
  const readme = `PLC kit for "${scene.name}" (S7-1200 / S7-1500, TIA Portal)

PlantIO.db       data block with every plant signal (I = sensor to PLC, Q = PLC output) and HmiTick.
signals.csv      the signal list.
mapping.json     OPC UA mapping for the Plant Builder bridge (put it in the bridge folder).

Your own PLC program does the logic. Plant Builder only gives the sensors (I) and reads the outputs (Q).

1. TIA Portal > PLC > External source files > Add new external file: PlantIO.db.
   Right click > Generate blocks from source.
2. Write your program against PlantIO (or against the PLC tags in IO_tags, if you use real addresses).
3. PLC properties > OPC UA > Server: activate it. PlantIO must be accessible from OPC UA (default).
4. Simulation: PLCSIM Advanced, then start the bridge with this mapping.json:
      python bridge.py --mapping mapping.json --endpoint opc.tcp://<PLC IP>:4840
   Open http://localhost:8765, Logic = PLC, Connect. The bridge writes the sensors (I) into PlantIO
   and reads the outputs (Q). Use it only with PLCSIM or a test PLC, never with a running plant.
5. Real plant: map PlantIO to your real I/O with a simulation switch, as in your normal projects.

Experimental: generated from the plant, not yet compiled in TIA Portal. Check before use.
`;
  return { db, fb, fbTags, map: JSON.stringify(map, null, 2), sl, readme };
}

function readmeIo(scene) {
  return `Plant I/O as real PLC addresses for "${scene.name}"

Use these when the plant talks to the PLC through its inputs and outputs, like a real machine
(Plant Builder for Windows, driver "S7-PLCSIM Advanced", or any driver with a symbol prefix).

TIA Portal (S7-1200/1500)
  Fastest: open PLC tags > a new tag table "Plant", click the first empty Name cell and paste
  TIA_paste_into_PLC_tags.txt (Ctrl+V): name, data type and address of every signal that has one.
  Or import TIA_PLC_tags.xlsx (PLC tags > Import). If TIA says the format does not match, export one
  tag table from your TIA version and copy our rows into it.
  Addresses: Plant Builder gives none by itself. Type the ones your program uses in the I/O tab
  (or press "Assign free addresses"). Signals without an address are not in these files.
  If your project already has tags at these addresses, you do not need these files at all.

CODESYS
  Add a GVL named PlantIO and paste CODESYS_GVL_PlantIO.txt. The addresses are in the comments;
  for OPC UA keep the variables without AT. Add PlantIO to the Symbol Configuration (OPC UA features on).

TwinCAT 3
  Add a GVL named PlantIO and paste TwinCAT_GVL_PlantIO.txt. Plant Builder reaches the variables over ADS
  as PlantIO.<name>, so no I/O mapping is needed for simulation.
`;
}
/* ---------- custom web control (Unified) ---------- */
function cwcFiles(P, guid, ver) {
  const sc = P.scene, sigs = PB.allSignals(sc).filter((s) => s.d === 'Q');
  const props = { Demo: { type: 'boolean', default: false } };
  for (const s of sigs) props[s.tag] = { type: s.t === 'Bool' ? 'boolean' : 'number', default: s.t === 'Bool' ? false : 0 };
  const manifest = { mver: '1.2.0', control: {
    identity: { name: 'PlantMimic', version: ver, displayname: 'PlantMimic', icon: './assets/icon.png', type: 'guid://' + guid, start: './control/index.html' },
    metadata: { author: 'Plant Builder 2D', keywords: ['Plant', 'Mimic', 'Conveyor'], description: 'Animated 2D plant: ' + sc.name },
    contracts: { api: { methods: {}, events: {}, properties: props } }, types: {} } };
  const defs = {}; for (const k in props) defs[k] = props[k].default;
  const b = P.wb, vb = `${f(b.x)} ${f(b.y)} ${f(b.w)} ${f(b.h)}`;
  const mod = (id) => { const n = document.getElementById(id); return n ? n.textContent : ''; };
  const sceneJson = JSON.stringify(PB.AGENTS ? PB.AGENTS.without(sc) : sc).replace(/</g, '\\u003c');
  const main = `
(function () {
  'use strict';
  var SCENE = ${sceneJson};
  var DEF = ${JSON.stringify(defs)};
  var svg = document.getElementById('v');
  var sim = new PB.Sim(SCENE, 7); sim.mode = 'local';
  var R = new PBRender(svg, { grid: false, floor: false, viewBox: '${vb}' });
  R.build(SCENE, sim); R.update(sim);
  function apply(k, v) {
    if (k === 'Demo') { sim.mode = v ? 'local' : 'manual'; return; }
    if (Object.prototype.hasOwnProperty.call(sim.Q, k)) sim.Q[k] = typeof sim.Q[k] === 'boolean' ? !!v : +v;
  }
  if (window.WebCC) {
    WebCC.start(function (ok) {
      if (!ok) return;
      sim.mode = 'manual';
      for (var k in DEF) apply(k, WebCC.Properties[k]);
      WebCC.onPropertyChanged.subscribe(function (d) { apply(d.key, d.value); });
    }, { methods: {}, events: [], properties: DEF }, [], 10000);
  }
  var last = performance.now();
  function frame(now) {
    var dt = Math.min(0.1, (now - last) / 1000); last = now;
    while (dt > 1e-6) { var h = Math.min(1 / 30, dt); sim.step(h); dt -= h; }
    R.update(sim);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
`;
  const js = `/* PlantMimic, generated by Plant Builder 2D v${PB_VER} for "${sc.name.replace(/\*\//g, '')}". */\n` + mod('mod-core') + '\n' + mod('mod-art') + '\n' + mod('mod-asm') + '\n' + mod('mod-render') + '\n' + main;
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>PlantMimic</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}svg{display:block;width:100%;height:100%}</style>
<!-- webcc.min.js comes from Siemens (Custom Web Control example). Copy it next to this file. -->
<script src="./webcc.min.js">${SC}
</head>
<body>
<svg id="v" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet"></svg>
<script src="./plant.js">${SC}
</body>
</html>
`;
  const bat = `@echo off\r\ncd /d "%~dp0"\r\nif not exist "{${guid}}\\control\\webcc.min.js" (\r\n  echo Copy webcc.min.js from the Siemens Custom Web Control example into {${guid}}\\control first.\r\n  pause\r\n  exit /b 1\r\n)\r\npowershell -NoProfile -Command "Compress-Archive -Path '{${guid}}\\*' -DestinationPath '{${guid}}.zip' -Force"\r\necho Created {${guid}}.zip. Copy it to your TIA project folder\\UserFiles\\CustomControls\r\npause\r\n`;
  return { manifest: JSON.stringify(manifest, null, 2), html, js, bat };
}
function iconSvg() {
  const el = { id: 'I', type: 'conv', x: -58, y: 26, a: 0, len: 116, bw: 30 };
  return `<svg xmlns="${NS}" width="128" height="128" viewBox="-70 -70 140 140"><rect x="-70" y="-70" width="140" height="140" rx="22" fill="#e3f2fd"/>` +
    ART.element(el, null, { run: true, off: 0 }) + `<g transform="translate(-18,-2) scale(1.25)">${ART.prod('bottle', 5, false, 'ic1')}</g><g transform="translate(22,-2) scale(1.25)">${ART.prod('bottle', 3, false, 'ic2')}</g></svg>`;
}

/* ---------- raster and zip ---------- */
function svgUrl(s) { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s); }
function toPng(svgStr, w, h) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
      c.toBlob((b) => (b ? res(b) : rej(new Error('PNG failed'))), 'image/png');
    };
    img.onerror = () => rej(new Error('Image failed'));
    img.src = svgUrl(svgStr);
  });
}
function ensureZip() {
  if (window.JSZip) return Promise.resolve(window.JSZip);
  return new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'jszip.min.js';
    s.onload = () => (window.JSZip ? res(window.JSZip) : rej(new Error('JSZip missing')));
    s.onerror = () => rej(new Error('Could not load JSZip: jszip.min.js must be next to index.html'));
    document.head.appendChild(s);
  });
}
async function buildZip(app, opt, progress) {
  const scene = app.scene(), base = baseName(scene);
  const P = plan(scene, opt);
  const Zip = await ensureZip(), z = new Zip(), top = z.folder('PlantBuilder_' + base);
  const parts = [];
  if (opt.u) {
    const progU = tickIR(P, 'u'), d = top.folder('WinCC_Unified');
    if (!scene.cwc || !/^[0-9A-F-]{36}$/.test(scene.cwc.guid)) { scene.cwc = { guid: newGuid(), n: 0 }; }
    scene.cwc.n = (scene.cwc.n || 0) + 1; app.changed();
    const guid = scene.cwc.guid, ver = '1.' + scene.cwc.n, c = cwcFiles(P, guid, ver), cw = d.folder('CustomWebControl'), g = cw.folder('{' + guid + '}');
    g.file('manifest.json', c.manifest); g.folder('control').file('index.html', c.html); g.folder('control').file('plant.js', c.js);
    g.folder('assets').file('icon.png', await toPng(iconSvg(), 128, 128));
    cw.file('make_cwc.bat', c.bat);
    { const rn = PB.allSignals(scene).filter((s) => s.plc !== s.tag);
      if (rn.length) cw.file('property_to_hmi_tag.txt', 'The control\'s properties keep the plain signal names. With your own PLC names, bind them like this:\r\n\r\n' +
        rn.map((s) => s.tag.padEnd(24) + ' -> ' + s.plc).join('\r\n') + '\r\n\r\nAll other properties: the HMI tag of the same name.\r\n'); }
    const gf = d.folder('graphics');
    for (const gr of P.graphics) gf.file(gr.name + '.svg', gr.svg);
    d.file('graphic_lists.csv', csv(listRows(P)));
    d.file('hmi_tags.csv', csv(tagRows(P, 'u')));
    d.file('screen_objects.csv', csv(objRows(P, 'u')));
    d.file('screen_layout.svg', layoutSvg(P));
    d.file('PlantTick_Unified.js', `// Plant Builder 2D v${PB_VER} - "${scene.name}" - WinCC Unified\n// Script body for: text box "PlantTick", property Text, dynamization Script, trigger Cyclic T${opt.cyc}ms.\n// Moves the product objects and writes the frame tags. Experimental.\n` + emitJS(progU));
    d.file('README.txt', readmeUnified(P, guid));
    parts.push('WinCC_Unified/        Custom Web Control (whole plant, animated) and native kit (SVG, tags, JavaScript)');
  }
  if (opt.c) {
    P.plcRead = new Set();
    const progC = tickIR(P, 'c'), d = top.folder('WinCC_Classic'), gf = d.folder('graphics');
    let i = 0;
    for (const gr of P.graphics) { gf.file(gr.name + '.png', await toPng(gr.svg, gr.w, gr.h)); if (progress && ++i % 8 === 0) progress(`PNG ${i} / ${P.graphics.length}`); }
    d.file('graphic_lists.csv', csv(listRows(P)));
    d.file('hmi_tags.csv', csv(tagRows(P, 'c')));
    d.file('screen_objects.csv', csv(objRows(P, 'c')));
    d.file('screen_layout.svg', layoutSvg(P));
    d.file('PlantTick.vbs', `' Plant Builder 2D v${PB_VER} - "${scene.name.replace(/[\r\n]/g, ' ')}" - WinCC Comfort / Advanced / Professional\r\n' VB function PlantTick (Sub, no parameters). Called on value change of HmiTick. Experimental.\r\nSub PlantTick()\r\n` + emitVB(progC) + 'End Sub\r\n');
    d.file('README.txt', readmeClassic(P, opt));
    const progP = tickIR(P, 'p'), sc = emitSCL(progP, P), pv = d.folder('Animation_in_PLC');
    pv.file('PlantAnim.scl', sc.fb); pv.file('PlantHMI.db', sc.db); pv.file('hmi_tags_plc.csv', csv(tagRows(P, 'p'))); pv.file('README.txt', readmePlcAnim(P));
    parts.push('WinCC_Classic/        Comfort, Advanced, Professional kit (PNG, graphic lists, tags, VBScript, object table)');
  }
  if (opt.p) {
    const k = plcKit(scene), d = top.folder('PLC');
    d.file('PlantIO.db', k.db); d.file('mapping.json', k.map); d.file('signals.csv', k.sl); d.file('README.txt', k.readme);
    const t = d.folder('IO_tags');
    /* the example program only when asked: it writes the outputs, so it must not run next to the user's own program */
    if (opt.ex) { const x = d.folder('Example_program'); x.file('PlantLogic.scl', k.fb); x.file('PlantLogic_for_PLC_tags.scl', k.fbTags); x.file('README.txt', EXAMPLE_README); }
    t.file('TIA_PLC_tags.xlsx', await xlsx('PLC Tags', tagTable(scene)));
    t.file('TIA_paste_into_PLC_tags.txt', tiaPaste(scene));
    t.file('CODESYS_GVL_PlantIO.txt', gvl(scene, 'codesys'));
    t.file('TwinCAT_GVL_PlantIO.txt', gvl(scene, 'twincat'));
    t.file('README.txt', readmeIo(scene));
    parts.push('PLC/                  PlantIO data block, tag tables, OPC UA mapping for the bridge, signal list' + (opt.ex ? ', example program' : ''));
  }
  top.file('scene.plant.json', JSON.stringify(PB.AGENTS ? PB.AGENTS.without(scene) : scene, null, 1));
  top.file('README.txt', readmeTop(P, parts));
  await renameInZip(z, scene);
  const blob = await z.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  return { blob, name: 'PlantBuilder_' + base + '_export.zip', P };
}
/* own PLC names (I/O tab): every text file of the export uses them, so PLC program, tag tables and HMI tags agree.
   The Custom Web Control keeps the plain signal names (its properties are bound to the HMI tags one by one). */
async function renameInZip(z, scene) {
  const map = {}; let n = 0;
  for (const s of PB.allSignals(scene)) if (s.plc !== s.tag) { map[s.tag] = s.plc; n++; }
  if (!n) return;
  const re = new RegExp('\\b(' + Object.keys(map).sort((a, b) => b.length - a.length).join('|') + ')\\b', 'g');
  for (const name of Object.keys(z.files)) {
    const f = z.files[name];
    if (f.dir || /CustomWebControl|\/IO_tags\/|scene\.plant\.json$|\.(png|xlsx|zip|ico)$/i.test(name)) continue;
    const t = await f.async('string'), u = t.replace(re, (m) => map[m]);
    if (u !== t) z.file(name, u);
  }
}
function newGuid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID().toUpperCase();
  const h = () => Math.floor(Math.random() * 65536).toString(16).padStart(4, '0').toUpperCase();
  return `${h()}${h()}-${h()}-4${h().slice(1)}-${(8 + Math.floor(Math.random() * 4)).toString(16).toUpperCase()}${h().slice(1)}-${h()}${h()}${h()}`;
}

/* ---------- live HMI preview: runs the generated script against the simulation ---------- */
let PV = null;
function openPreview(app, opt, flav) {
  closePreview();
  const scene = app.scene(), P = plan(scene, opt);
  const prog = tickIR(P, flav === 'classic' ? 'c' : 'u');
  const fn = new Function('Tags', 'Screen', emitJS(prog));
  const url = {}; for (const g of P.graphics) url[g.name] = svgUrl(g.svg);
  const tags = {}, items = {};
  for (const t of P.tags) tags[t.name] = t.type === 'Real' ? 0 : 0;
  tags.HmiInit = false; tags.HmiLast = 0; tags.HmiTick = 0;
  const sim = app.sim();
  const Tags = (n) => ({ Read: () => (n in sim.Q ? sim.Q[n] : n in sim.I ? sim.I[n] : (n in tags ? tags[n] : 0)), Write: (v) => { tags[n] = v; } });
  const Screen = { Items: (n) => items[n] || (items[n] = { Left: 0, Top: 0 }) };
  const svg = $('hmiSvg');
  svg.setAttribute('viewBox', `0 0 ${P.W} ${P.H}`);
  const box = $('hmi'), maxW = Math.min(window.innerWidth - 60, 1500), maxH = window.innerHeight - 130, z = Math.min(1, maxW / P.W, maxH / P.H);
  svg.setAttribute('width', Math.round(P.W * z)); svg.setAttribute('height', Math.round(P.H * z));
  let h = '';
  for (const o of P.objs) {
    if (o.kind === 'io') { h += `<g><rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" fill="#fff" stroke="#90a4ae"/><text data-o="${esc(o.name)}" x="${o.x + o.w - 3}" y="${o.y + o.h - 4}" text-anchor="end" font-family="Arial" font-size="11" fill="#263238">0</text></g>`; continue; }
    const href = o.kind === 'view' ? url[o.graphic] : '';
    h += `<image data-o="${esc(o.name)}" x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" href="${href}" preserveAspectRatio="none"/>`;
  }
  svg.innerHTML = h;
  const nodes = P.objs.map((o) => ({ o, n: svg.querySelector(`[data-o="${CSS.escape(o.name)}"]`), last: '' }));
  const listUrl = {}; for (const l of P.lists) { listUrl[l.name] = {}; for (const e of l.ent) listUrl[l.name][e.v] = url[e.g]; }
  const valueOf = (t) => (t in sim.Q ? +sim.Q[t] : t in sim.I ? +sim.I[t] : +(tags[t] || 0));
  const draw = () => {
    for (const it of nodes) {
      const o = it.o; if (o.kind === 'view') continue;
      if (o.kind === 'io') { const t = String(Math.round(valueOf(o.tag))); if (it.last !== t) { it.n.textContent = t; it.last = t; } continue; }
      const v = Math.round(valueOf(o.tag)), href = (listUrl[o.list] && listUrl[o.list][v]) || listUrl[o.list][0] || '';
      if (it.last !== href) { it.n.setAttribute('href', href); it.last = href; }
      if (o.diag) {
        let x, y;
        if (flav === 'classic') { const X = +(tags[o.diag.tag] || 0), r = (X - o.diag.from) / ((o.diag.to - o.diag.from) || 1); x = o.diag.x0 + (o.diag.x1 - o.diag.x0) * r; y = o.diag.y0 + (o.diag.y1 - o.diag.y0) * r; }
        else { const s = items[o.name]; x = s ? s.Left : o.x; y = s ? s.Top : o.y; }
        it.n.setAttribute('x', f(x)); it.n.setAttribute('y', f(y));
      }
    }
  };
  let acc = 0;
  const period = flav === 'classic' ? opt.tick : opt.cyc;
  PV = { P, prog, flav, live(s, dt) {
    acc += dt * 1000;
    if (flav === 'classic') { while (acc >= 100) { acc -= 100; tags.HmiTick = (tags.HmiTick + 1) % 30001; } }
    if (!this.t0) this.t0 = 0; this.t0 += dt * 1000;
    if (this.t0 >= period) {
      this.t0 = 0;
      if (this.err) return;
      try { fn(Tags, Screen); $('hmiInfo').textContent = `${P.objs.length} objects, ${P.tags.length} animation tags, ${flav === 'classic' ? 'VBScript logic (run here as JS)' : 'Unified script'} every ${period} ms`; }
      catch (e) { this.err = e; $('hmiInfo').textContent = 'Script error: ' + e.message; }
      draw();
    }
  } };
  root.PBHMI.live = (s, dt) => PV && PV.live(s, dt);
  draw();
  box.hidden = false;
  for (const b of $('hmiFlav').children) b.classList.toggle('on', b.dataset.f === flav);
}
function closePreview() { PV = null; if (root.PBHMI) root.PBHMI.live = null; $('hmi').hidden = true; }

/* ---------- dialog ---------- */
let APP = null;
function readOpt() {
  const [W, H] = $('xRes').value.split('x').map(Number);
  return { W, H, pitch: Math.max(16, +$('xPitch').value || 34), tick: +$('xTick').value, cyc: +$('xCyc').value, belt: $('xBelt').checked, labels: $('xLbl').checked, u: $('xU').checked, c: $('xC').checked, p: $('xP').checked, ex: !!($('xEx') && $('xEx').checked) };
}
function open(app) {
  APP = app;
  $('xPitch').value = defaultPitch(app.scene());
  $('xMsg').textContent = '';
  const d = $('dlgExport'); if (d.showModal) d.showModal(); else d.setAttribute('open', '');
}
$('xClose').onclick = () => $('dlgExport').close();
$('xPrev').onclick = () => { if (!APP) return; $('dlgExport').close(); openPreview(APP, readOpt(), 'unified'); };
for (const b of $('hmiFlav').children) b.onclick = () => openPreview(APP, readOpt(), b.dataset.f);
$('hmiClose').onclick = closePreview;
$('xGo').onclick = async () => {
  if (!APP) return;
  const opt = readOpt();
  if (!opt.u && !opt.c && !opt.p) { $('xMsg').textContent = 'Choose at least one kit.'; return; }
  const btn = $('xGo'); btn.disabled = true; $('xMsg').textContent = 'Building…';
  try {
    const r = await buildZip(APP, opt, (s) => { $('xMsg').textContent = 'Building… ' + s; });
    $('xMsg').textContent = `Ready: ${r.name} (${Math.round(r.blob.size / 1024)} KB, ${r.P.objs.length} screen objects, ${r.P.graphics.length} graphics).`;
    await APP.saveFile(r.name, r.blob);
  } catch (e) { $('xMsg').textContent = 'Export failed: ' + (e && e.message ? e.message : e); }
  btn.disabled = false;
};

/* ---------- TIA Portal (WinCC Unified) screen through Openness ----------
   A plain description that drivers/tia.ps1 carries out: PLC tags (only missing ones are added), HMI tags,
   the picture of every element as an SVG project graphic, and one screen with a graphic view per element,
   a small indicator per signal (lamp for Bool, value field for Int) and real buttons for operator inputs.
   Nothing moves on the screen: the indicators show what the machine is doing. */
function tiaSpec(scene, W, H) {
  /* AI agents get their faceplates in a column on the right (like an alarm bar); the plant fits into the rest */
  const sigs0 = PB.allSignals(scene), FW = 200, FR = 14;
  const agents = PB.AI ? scene.els.filter((el) => el.type === 'ai' && sigs0.some((q) => q.el === el)) : [];
  const faceH = (el) => {
    const has = (n) => sigs0.some((q) => q.el === el && q.n === n), kind = PB.AI.watchKind(scene.els.find((e) => e.id === el.target));
    return 6 + 16 + FR * (2 + (has('RUL') ? 1 : 0) + (has('Msg') ? (PB.AI.MSGS[kind] || []).length : 0)) + (has('Relearn') ? 27 : 0);
  };
  const fcol = [];
  for (const el of agents) { const fh = faceH(el); let c = fcol.find((q) => q.h + fh + 4 <= H - 4); if (!c) { c = { h: 4, list: [] }; fcol.push(c); } c.list.push({ el, y: c.h, fh }); c.h += fh + 4; }
  const faceAt = {}; fcol.forEach((c, i) => { for (const f of c.list) faceAt[f.el.id] = { x: W - (fcol.length - i) * (FW + 4), y: f.y, w: FW, h: f.fh }; });
  const PW = W - fcol.length * (FW + 4);
  const P = plan(scene, { W: PW, H, belt: true, labels: false, cyc: 250, tick: 200 });
  const k = P.k, S = P.S, box = P.box, A = P.A, sigs = PB.allSignals(scene), adr = ioAddresses(scene);
  const plant = String(scene.name || 'Plant').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 30);
  const items = [], hmiTags = {}, plcTags = [], graphics = [], used = new Set();
  const uniq = (n) => { n = String(n).replace(/[^A-Za-z0-9_]/g, '_'); let m = n, i = 2; while (used.has(m)) m = n + '_' + i++; used.add(m); return m; };
  const R = Math.round;
  /* PLC tags only for signals with an address; the TIA helper uses a tag the project already has at that address or
     with that name, and makes an internal HMI tag for a signal it cannot connect */
  for (const s of sigs) if (adr[s.tag]) plcTags.push({ name: s.plc, type: s.t, addr: adr[s.tag] });
  const hmiTag = (s) => { hmiTags[s.plc] = { name: s.plc, type: s.t, plc: s.plc, addr: adr[s.tag] || '' }; return s.plc; };
  const bool = (tag, on, off) => `return Tags(${JSON.stringify(tag)}).Read() ? ${on} : ${off};`;
  const text = (name, x, y, w, h, str, color, size) => items.push({ t: 'Text', name: uniq(name), p: { Left: R(x), Top: R(y), Width: Math.max(8, R(w)), Height: Math.max(8, R(h)), ForeColor: color || '#37474f', 'Font.Size': size || 11 }, text: str });
  const doc = (inner, vb, w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${R(w)}" height="${R(h)}" viewBox="${f(vb.x)} ${f(vb.y)} ${f(vb.w)} ${f(vb.h)}">${inner}</svg>`;
  /* the background: in TIA Portal the screen's own BackColor (a full-screen rectangle can end up in front of the plant
     when the screen is updated); the TwinCAT / CODESYS visualization draws it as a rectangle */
  items.push({ t: 'Rectangle', name: uniq('PB_Back'), back: true, p: { Left: 0, Top: 0, Width: W, Height: H, BackColor: '#eef1f4', BorderWidth: 0 } });
  /* every element's area on the screen, so indicator blocks do not land on other machines */
  const area = {};
  for (const el of scene.els) { const b = box[el.id]; if (!b) continue; const [x, y] = S(b.x, b.y); area[el.id] = { x, y, w: b.w * k, h: b.h * k }; }
  const placed = Object.values(faceAt).map((r) => ({ x: r.x - 2, y: 0, w: r.w + 4, h: H }));
  const hit = (r, own) => Object.keys(area).some((id) => (id !== own || r.self !== false) && inter(r, area[id])) || placed.some((q) => inter(r, q));
  const inter = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  /* how a numeric signal is shown: decimals and unit */
  const numFmt = (el, s) => {
    const real = s.t === 'Real', eng = el.fmt === 'real' || el.fmt === 'eng';
    let unit = '', dec = real ? 2 : 0;
    if (el.type === 'display') { unit = el.unit || ''; dec = +el.dec > 0 ? Math.min(6, +el.dec) : real ? 2 : 0; }
    else if (el.type === 'tx' && eng) unit = PB.txUnit ? PB.txUnit(el, A.att[el.id] && A.att[el.id].tgt) : '';
    else if (el.type === 'scale' && s.n === 'W' && eng) unit = 'g';
    else if (el.type === 'pot' && eng) unit = el.unit || '%';
    else if (el.type === 'tank' && eng) unit = '%';
    if (real && el.type !== 'display') dec = 1;
    /* WinCC Unified formats: {I} whole number, {F2} two decimals; the unit follows as plain text */
    return (real || dec > 0 ? '{F' + dec + '}' : '{I}') + (unit ? ' ' + unit.replace(/[{}]/g, '') : '');
  };
  /* where the machine shows its own number (the dark readout), in plant coordinates */
  const face = (el) => {
    if (el.rot) return null;
    if (el.type === 'display' && (!el.style || el.style === 'digits')) return { x: el.x - 38, y: el.y - 12, w: 76, h: 22 };
    if (el.type === 'tx') return { x: el.x + 16, y: el.y - 9, w: 56, h: 18 };
    return null;
  };
  /* a Bool lamp: Tag dynamization of the color (value 0 / 1 -> color), with a script as fallback */
  const lampItem = (name, cx, cy, r, tag, on, off, tip) => items.push({ t: 'Circle', name: uniq(name), p: { CenterX: R(cx), CenterY: R(cy), Radius: Math.max(3, R(r)), BackColor: off, BorderColor: '#263238', BorderWidth: 1 },
    maps: [{ prop: 'BackColor', tag, entries: [{ from: 0, to: 0, v: off }, { from: 1, to: 1, v: on }] }],
    fallback: [{ prop: 'BackColor', code: bool(tag, '0xFF' + on.slice(1).toUpperCase(), '0xFF' + off.slice(1).toUpperCase()), cycle: 'T250ms' }], tip, lamp: { tag, on } });
  const occupied = [];
  for (const el of scene.els) {
    if (el.type === 'text') { const [x, y] = S(el.x, el.y - (el.size || 18)); text('PB_' + el.id, x, y, Math.max(40, String(el.text || '').length * (el.size || 18) * 0.6 * k), Math.max(14, (el.size || 18) * 1.4 * k), el.text || '', '#37474f', Math.max(9, R((el.size || 18) * k))); continue; }
    const b = box[el.id]; if (!b) continue;
    const [x, y] = S(b.x, b.y), w = b.w * k, h = b.h * k, id = el.id, a = A.att[id];
    /* the element's picture, as in Plant Builder (idle state) */
    const gname = 'PB_' + plant + '_' + id, liveTank = el.type === 'tank' && !el.rot;
    /* a tank is drawn empty: the liquid (10 steps) and the level in % are live objects on top of it */
    const st0 = liveTank ? Object.assign(ART.idle(el), { l: 0, nopct: true }) : ART.idle(el);
    graphics.push({ name: gname, svg: doc(ART.element(el, a, ART.dyn(el, st0, a)), b, Math.max(4, w), Math.max(4, h)) });
    items.push({ t: 'GraphicView', name: uniq('PB_' + id), p: { Left: R(x), Top: R(y), Width: Math.max(4, R(w)), Height: Math.max(4, R(h)), Graphic: gname, GraphicStretchMode: 'Uniform', BackFillPattern: 'Transparent' } });
    occupied.push({ x, y, w, h });
    const es = sigs.filter((s) => s.el === el);
    const lvS = liveTank && es.find((s) => s.n === 'Lvl');
    if (lvS) {
      const tag = hmiTag(lvS), tw = el.w || 80, th = el.h || 120, rx = Math.min(tw * 0.22, 20), liq = el.liq || '#4fc3f7', empty = '#eceff1';
      const segH = (th - 6) / 10;
      for (let i = 0; i < 10; i++) {
        /* segment i (0 = bottom) is liquid when the level is at least (i + 0.5) x 10 % */
        const thr = Math.round((i + 0.5) * RAW / 10), ins = i === 0 || i === 9 ? 3 + rx * 0.45 : 3;
        const [sx, sy] = S(el.x - tw / 2 + ins, el.y - th / 2 + 3 + (9 - i) * segH);
        items.push({ t: 'Rectangle', name: uniq('PB_' + id + '_Liq' + i), p: { Left: R(sx), Top: R(sy), Width: Math.max(2, R((tw - 2 * ins) * k)), Height: Math.max(1, Math.ceil(segH * k)), BackColor: empty, BorderWidth: 0 },
          maps: [{ prop: 'BackColor', tag, entries: [{ from: -32768, to: thr - 1, v: empty }, { from: thr, to: 32767, v: liq }] }],
          fallback: [{ prop: 'BackColor', code: `return Tags(${JSON.stringify(tag)}).Read() >= ${thr} ? 0xFF${liq.slice(1).toUpperCase()} : 0xFF${empty.slice(1).toUpperCase()};`, cycle: 'T250ms' }],
          level: { tag, thr, on: liq, off: empty } });
      }
      const pw = 40, ph = 18, [px, py] = S(el.x - pw / 2, el.y - ph / 2);
      items.push({ t: 'IOField', name: uniq('PB_' + id + '_Pct'), p: { Left: R(px), Top: R(py), Width: Math.max(26, R(pw * k)), Height: Math.max(13, R(ph * k)), IOFieldType: 'Output', 'Font.Size': Math.max(9, Math.min(16, R(13 * k))), BackColor: '#ffffff', ForeColor: '#263238', BorderWidth: 0, OutputFormat: '{I} %' },
        scripts: [{ prop: 'ProcessValue', code: `// level of ${id} in %\nreturn Math.round(Tags(${JSON.stringify(tag)}).Read() * 100 / ${RAW});`, cycle: 'T250ms' }],
        value: tag, vt: 'Int', div: 276, keepUnit: true, tip: 'Level of ' + id + ' in %' });
    }
    if (es.length) text('PB_' + id + '_Name', x, Math.max(0, y - 13), Math.max(30, w), 13, id, '#546e7a', 10);
    /* an AI agent gets a faceplate: health bar, its state, the time left, what it says (one line per reason, the
       one that applies lights up) and a Maintenance done button that writes its Relearn signal */
    if (el.type === 'ai' && PB.AI) {
      const sg = (n) => es.find((q) => q.n === n), kind = PB.AI.watchKind(scene.els.find((e) => e.id === el.target));
      const reasons = (PB.AI.MSGS[kind] || []).filter((c) => sg('Msg')), rl = sg('Relearn');
      const fp = faceAt[id], fw = fp.w, fh = fp.h, rowH = FR;
      items.push({ t: 'Rectangle', name: uniq('PB_' + id + '_Face'), p: { Left: R(fp.x), Top: R(fp.y), Width: fw, Height: fh, BackColor: '#ede7f6', BorderWidth: 0 } });
      text('PB_' + id + '_Title', fp.x + 4, fp.y + 3, fw - 8, 15, `${id} watches ${el.target || '-'}${el.label && el.label !== 'AI agent' ? ' (' + el.label + ')' : ''}`, '#311b92', 10);
      let ry = fp.y + 20;
      const hs = sg('Health');
      if (hs) {
        const tag = hmiTag(hs), bx = fp.x + 46, sw = 8;
        text('PB_' + id + '_HealthT', fp.x + 4, ry, 42, rowH, 'Health', '#37474f', 10);
        for (let i = 0; i < 10; i++) {
          const thr = i * 10 + 5;
          items.push({ t: 'Rectangle', name: uniq('PB_' + id + '_Hb' + i), p: { Left: R(bx + i * (sw + 1)), Top: R(ry + 3), Width: sw, Height: 8, BackColor: '#cfd8dc', BorderWidth: 0 },
            maps: [{ prop: 'BackColor', tag, entries: [{ from: -32768, to: thr - 1, v: '#cfd8dc' }, { from: thr, to: 32767, v: '#43a047' }] }],
            fallback: [{ prop: 'BackColor', code: `return Tags(${JSON.stringify(tag)}).Read() >= ${thr} ? 0xFF43A047 : 0xFFCFD8DC;`, cycle: 'T250ms' }],
            level: { tag, thr, on: '#43a047', off: '#cfd8dc' } });
        }
        items.push({ t: 'IOField', name: uniq('PB_' + id + '_Health_V'), p: { Left: R(bx + 96), Top: R(ry), Width: 44, Height: rowH, IOFieldType: 'Output', 'Font.Size': 10, OutputFormat: '{I} %' }, tags: [{ prop: 'ProcessValue', tag }], value: tag, vt: 'Int', tip: hs.desc });
        ry += rowH;
      }
      [['Learned', 'Learned', '#7e57c2'], ['Warn', 'Warning', '#fb8c00'], ['Alarm', 'Alarm', '#e53935']].forEach(([n, lb, c], j) => {
        const q = sg(n); if (!q) return;
        /* room for the wider text of TwinCAT and CODESYS */
        const cx = fp.x + 4 + j * 64;
        lampItem('PB_' + id + '_' + n + '_L', cx + 6, ry + 7, 5, hmiTag(q), c, '#90a4ae', q.desc);
        text('PB_' + id + '_' + n + '_T', cx + 13, ry, 50, rowH, lb, '#37474f', 10);
      });
      ry += rowH;
      const rs = sg('RUL');
      if (rs) {
        const tag = hmiTag(rs);
        text('PB_' + id + '_RUL_T', fp.x + 4, ry, 110, rowH, 'Time left (min)', '#37474f', 10);
        items.push({ t: 'IOField', name: uniq('PB_' + id + '_RUL_V'), p: { Left: R(fp.x + 120), Top: R(ry), Width: 52, Height: rowH, IOFieldType: 'Output', 'Font.Size': 10, OutputFormat: '{I}' }, tags: [{ prop: 'ProcessValue', tag }], value: tag, vt: 'Int', tip: rs.desc + ' (32767 = no trend)' });
        ry += rowH;
      }
      const ms = sg('Msg');
      if (ms) {
        const tag = hmiTag(ms);
        for (const c of reasons) {
          const r = Math.max(3, 5);
          items.push({ t: 'Circle', name: uniq('PB_' + id + '_Msg' + c + '_L'), p: { CenterX: R(fp.x + 10), CenterY: R(ry + 7), Radius: r, BackColor: '#90a4ae', BorderColor: '#263238', BorderWidth: 1 },
            maps: [{ prop: 'BackColor', tag, entries: [{ from: -32768, to: c - 1, v: '#90a4ae' }, { from: c, to: c, v: '#fb8c00' }, { from: c + 1, to: 32767, v: '#90a4ae' }] }],
            fallback: [{ prop: 'BackColor', code: `return Tags(${JSON.stringify(tag)}).Read() == ${c} ? 0xFFFB8C00 : 0xFF90A4AE;`, cycle: 'T250ms' }],
            tip: `${ms.tag} = ${c}: ${PB.AI.MSG[c]}`, lamp: { tag, on: '#fb8c00', eq: c } });
          text('PB_' + id + '_Msg' + c + '_T', fp.x + 19, ry, fw - 23, rowH, PB.AI.MSG[c], '#37474f', 10);
          ry += rowH;
        }
      }
      if (rl) {
        const tag = hmiTag(rl);
        items.push({ t: 'Button', name: uniq('PB_' + id + '_Relearn'), text: 'Maintenance done', tap: tag, p: { Left: R(fp.x + 4), Top: R(ry + 2), Width: fw - 8, Height: 22, BackColor: '#5e35b1', ForeColor: '#ffffff' },
          events: [{ ev: 'Down', code: `Tags(${JSON.stringify(tag)}).Write(true);` }, { ev: 'Up', code: `Tags(${JSON.stringify(tag)}).Write(false);` }] });
      }
      continue;
    }
    /* a pilot lamp lights in its own color */
    const lt = LAMP_TAG(el), ls = lt && sigs.find((s) => s.tag === lt);
    if (el.type === 'lamp' && ls && !el.rot) { const [cx, cy] = S(el.x, el.y); lampItem('PB_' + id + '_Lens', cx, cy, 9.5 * k, hmiTag(ls), PB.LAMPC[el.color] || '#00e676', '#cfd8dc', ls.desc); }
    /* the number on the machine's own readout */
    const fc = face(el), fs = fc && es.find((s) => s.t !== 'Bool' && (el.type !== 'display' || s.n === 'Val'));
    let src = null;
    if (el.type === 'display' && el.src) src = sigs.find((s) => s.tag === el.src);
    const onFace = fc && (fs || src) ? (fs || src) : null;
    if (onFace) {
      const [fx, fy] = S(fc.x, fc.y), tag = hmiTag(onFace);
      const lin = el.type === 'display' && !(+el.x0 === +el.y0 && +el.x1 === +el.y1);
      const it = { t: 'IOField', name: uniq('PB_' + id + '_' + (fs ? fs.n : 'Src') + '_V'), p: { Left: R(fx + 2), Top: R(fy + 2), Width: Math.max(20, R(fc.w * k - 4)), Height: Math.max(12, R(fc.h * k - 4)), IOFieldType: 'Output', 'Font.Size': Math.max(9, Math.min(20, R(fc.h * k * 0.6))), BackColor: '#0b1d14', ForeColor: '#69f0ae', BorderWidth: 0, OutputFormat: numFmt(el, onFace) }, value: tag, vt: onFace.t };
      if (lin) {
        const sc = (+el.y1 - +el.y0) / ((+el.x1 - +el.x0) || 1), of = +el.y0 - sc * +el.x0;
        it.scripts = [{ prop: 'ProcessValue', code: `// ${tag} scaled ${el.x0}..${el.x1} -> ${el.y0}..${el.y1}\nreturn Tags(${JSON.stringify(tag)}).Read() * ${sc} + ${of};`, cycle: 'T250ms' }];
      } else it.tags = [{ prop: 'ProcessValue', tag }];
      items.push(it);
    }
    /* operator inputs: real buttons with set / reset bits HMI_<name> */
    const btn = es.filter((s) => s.d === 'I' && s.t === 'Bool' && (el.type === 'panel' || el.type === 'button' || el.type === 'estop'));
    let by = y + h + 2;
    if (btn.length) {
      const bw = Math.max(48, Math.min(70, w / btn.length)), bh = 30;
      /* near the bottom of the screen the buttons go above the panel, so they stay on the screen */
      if (by + bh > H - 2) by = Math.max(0, R(y - bh - 4));
      btn.forEach((s, j) => {
        const nc = /NC/.test(s.desc), hb = 'HMI_' + s.plc;
        hmiTags[hb] = { name: hb, type: 'Bool', plc: hb, addr: '', button: true };
        const label = { Start: 'START', Stop: 'STOP', EStop: 'E-STOP', OK: 'E-STOP' }[s.n] || (el.label || s.n);
        const c = /Stop|EStop|OK/.test(s.n) ? (s.n === 'Stop' ? '#e53935' : '#b71c1c') : '#43a047';
        items.push({ t: 'Button', name: uniq('PB_' + id + '_' + s.n), text: label, tap: hb, nc, p: { Left: R(x + j * (bw + 4)), Top: R(by), Width: R(bw), Height: bh, BackColor: c, ForeColor: '#ffffff' },
          events: [{ ev: 'Down', code: `Tags(${JSON.stringify(hb)}).Write(${nc ? 'false' : 'true'});` }, { ev: 'Up', code: `Tags(${JSON.stringify(hb)}).Write(${nc ? 'true' : 'false'});` }] });
      });
      placed.push({ x, y: by, w: btn.length * (bw + 4), h: bh });
      by += 34;
    }
    /* one indicator per signal: Q = command (green), I = feedback / sensor (yellow), a stack light in its own colours; numbers = value field with its name */
    const LIGHTC = { R: '#e53935', Y: '#fdd835', G: '#43a047' };
    const ind = es.filter((s) => btn.indexOf(s) < 0 && s !== onFace && !(ls && s === ls));
    if (!ind.length) continue;
    const colW = 86, rowH = 15;
    const rows0 = Math.max(1, Math.floor((H - 4) / rowH));
    const base = Math.max(Math.floor(Math.max(w, colW) / colW), Math.ceil(ind.length / rows0), 1);
    const above = el.type === 'pe' || el.type === 'prox';
    const cand = (c) => {
      const bw = c * colW, bh = Math.ceil(ind.length / c) * rowH, out = [];
      /* a block moved back onto the screen may cover its own machine: that counts as a hit too */
      const at = (bx, byy) => { const r = { x: Math.max(0, Math.min(PW - bw, bx)), y: Math.max(0, Math.min(H - bh, byy)), w: bw, h: bh, c }; r.self = r.x !== bx || r.y !== byy; out.push(r); };
      if (above) at(x, y - 13 - bh);
      at(x, by); at(x, y - 13 - bh); at(x + w + 4, y); at(x - bw - 4, y); at(x + w + 4, y + h - bh); at(x - bw - 4, y + h - bh);
      return out;
    };
    let pos = null;
    for (let c = base; c <= Math.max(base, 3) && !pos; c++) pos = cand(c).find((r) => !hit(r, id)) || null;
    /* no room right next to it: the nearest free place on the screen */
    if (!pos) {
      let best = null;
      for (let c = base; c <= Math.max(base, 3); c++) {
        const bw = c * colW, bh = Math.ceil(ind.length / c) * rowH;
        for (let yy = 0; yy + bh <= H; yy += 10) for (let xx = 0; xx + bw <= PW; xx += 10) {
          const r = { x: xx, y: yy, w: bw, h: bh, c, self: true };
          const d = Math.hypot(xx + bw / 2 - (x + w / 2), yy + bh / 2 - (y + h / 2));
          if (best && d >= best.d) continue;
          if (!hit(r, id)) best = Object.assign(r, { d });
        }
      }
      pos = best || cand(base)[0];
    }
    const cols = pos.c;
    placed.push({ x: pos.x, y: pos.y, w: pos.w, h: pos.h });
    ind.forEach((s, j) => {
      const cx = pos.x + (j % cols) * colW, cy = pos.y + Math.floor(j / cols) * rowH, tag = hmiTag(s);
      if (s.t === 'Bool') {
        lampItem('PB_' + id + '_' + s.n + '_L', cx + 6, cy + 7, 5, tag, (el.type === 'light' && LIGHTC[s.n]) || (s.d === 'Q' ? '#43a047' : '#fdd835'), '#90a4ae', s.desc);
        text('PB_' + id + '_' + s.n + '_T', cx + 13, cy, colW - 14, rowH, s.n, '#37474f', 10);
      } else {
        /* the name gets room for the longer ones (Current, SpdAct, TrqAct); TwinCAT and CODESYS draw text a bit wider */
        const lw = Math.min(46, Math.max(30, Math.round(s.n.length * 6.2)));
        text('PB_' + id + '_' + s.n + '_T', cx, cy, lw, rowH, s.n, '#37474f', 10);
        items.push({ t: 'IOField', name: uniq('PB_' + id + '_' + s.n + '_V'), p: { Left: R(cx + lw), Top: R(cy), Width: colW - lw - 4, Height: rowH, IOFieldType: 'Output', 'Font.Size': 10, OutputFormat: numFmt(el, s) }, tags: [{ prop: 'ProcessValue', tag }], value: tag, vt: s.t, tip: s.desc });
      }
    });
  }
  return { screen: { name: 'PB_' + plant, w: W, h: H }, plcTags, hmiTags: Object.values(hmiTags), graphics, items };
}
/* pictures of a screen spec as PNG (base64), twice the size for sharp scaling */
async function specPngs(spec) {
  const out = {};
  for (const g of spec.graphics || []) {
    const m = /width="([\d.]+)" height="([\d.]+)"/.exec(g.svg), w = m ? +m[1] : 100, h = m ? +m[2] : 100;
    const b = await toPng(g.svg, Math.max(4, Math.round(w * 2)), Math.max(4, Math.round(h * 2)));
    const u8 = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    out[g.name] = btoa(s);
  }
  return out;
}
root.PBHMI = { adrSpan, overlaps, fitsType, assignFree, open, plan, tiaSpec, specPngs, tickIR, emitJS, emitVB, plcKit, cwcFiles, buildZip, openPreview, closePreview, ioAddresses, settleIo, xlsx, tagTable, tiaPaste, gvl, live: null };
})(typeof window !== 'undefined' ? window : globalThis);

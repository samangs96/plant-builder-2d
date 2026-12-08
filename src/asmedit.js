/* Plant Builder 2D - the machine editor: put a machine together from parts, test it on a short conveyor,
   then put it into the plant or keep it under "My machines". */
(function () {
'use strict';
const PB = window.PB, ART = window.ART, A = window.PBASM, $ = (id) => document.getElementById(id);
const APP = () => window.PBAPP;
const esc = ART.esc, f = ART.f, NS = 'http://www.w3.org/2000/svg';
const ED = { el: null, target: null, at: null, sel: null, undo: [], ren: {}, mode: 'build', drag: null, test: null, prod: 'bottle', vb: null };
const ID = /^[A-Za-z][A-Za-z0-9]{0,7}$/;
const clone = (o) => JSON.parse(JSON.stringify(o));
const round = (v) => Math.round(v);
const msg = (s, bad) => { $('amMsg').innerHTML = s ? `<span style="color:${bad ? '#c62828' : '#2e7d32'}">${esc(s)}</span>` : ''; };

/* ---------- open ---------- */
function guessProd(el) {
  const k = new Set((el.parts || []).map((p) => p.k));
  if (k.has('saw')) return 'pipe';
  if (k.has('vac') || k.has('grp')) return 'bottle';
  return 'carton';
}
function open(el, at, data) {
  ED.target = el ? el.id : null; ED.at = at || null; ED.undo = []; ED.ren = {}; ED.sel = null; ED.drag = null;
  const src = el || data || A.TPL.empty.make();
  const id = el ? el.id : PB.newId(APP().scene(), 'asm');
  ED.el = A.clean({ id, type: 'asm', x: 0, y: 0, label: src.label, body: clone(src.body || A.DEFBODY), parts: clone(src.parts || []) });
  ED.prod = (data && data.prod) || guessProd(ED.el);
  ED.name = (data && data.name) || '';
  $('amName').value = ED.el.label;
  $('amApply').textContent = ED.target ? 'Update machine' : 'Add to plant';
  for (const p of ED.el.parts) ED.ren[p.id] = p.id;
  msg('');
  renderBin(); setMode('build');
  if (!$('dlgAsm').open) $('dlgAsm').showModal();
  refresh();
}
function snapshot() { ED.undo.push(JSON.stringify({ el: ED.el, ren: ED.ren })); if (ED.undo.length > 80) ED.undo.shift(); }
function undo() {
  if (!ED.undo.length) return;
  const o = JSON.parse(ED.undo.pop()); ED.el = o.el; ED.ren = o.ren;
  if (ED.sel && ED.sel !== 'body' && !A.partOf(ED.el, ED.sel)) ED.sel = null;
  $('amName').value = ED.el.label; refresh();
}

/* ---------- parts bin ---------- */
let meas = null;
function icon(kind) {
  if (!meas) { meas = document.createElementNS(NS, 'svg'); meas.setAttribute('style', 'position:absolute;left:-9999px;top:0;width:200px;height:200px'); document.body.appendChild(meas); }
  const el = { id: 'IC', type: 'asm', label: '', body: { k: 'none', x: 0, y: 0, w: 10, h: 10 }, parts: [A.newPart({ parts: [] }, kind, 'body', 0, 0)] };
  if (kind === 'ax') Object.assign(el.parts[0], { len: 40 });
  if (kind === 'cyl') Object.assign(el.parts[0], { stroke: 30 });
  if (kind === 'sen') el.parts[0].look = 'look', el.parts[0].range = 20;
  meas.innerHTML = `<g>${A.draw(el, {})}</g>`;
  let b; try { b = meas.firstChild.getBBox(); } catch (e) { b = { x: -20, y: -20, width: 40, height: 40 }; }
  const s = Math.max(b.width, b.height) + 4;
  return `<svg viewBox="${f(b.x + b.width / 2 - s / 2)} ${f(b.y + b.height / 2 - s / 2)} ${f(s)} ${f(s)}">${meas.firstChild.innerHTML}</svg>`;
}
let binDone = false;
function renderBin() {
  const mine = APP().myMachines();
  let h = '<h4>Start from</h4><select id="amTpl"><option value="">Ready machines…</option>' +
    Object.keys(A.TPL).map((k) => `<option value="t:${k}">${esc(A.TPL[k].name)}</option>`).join('') +
    (mine.length ? `<optgroup label="My machines">${mine.map((m, i) => `<option value="m:${i}">${esc(m.name)}</option>`).join('')}</optgroup>` : '') + '</select>';
  for (const g of ['Motion', 'Tools', 'Sensors']) {
    h += `<h4>${g}</h4>`;
    for (const k of A.KINDS) if (A.PARTS[k].grp === g) h += `<button class="ab" draggable="true" data-kind="${k}" title="${esc(A.PARTS[k].tip)}">${binDone ? '' : icon(k)}<span>${esc(A.PARTS[k].name)}</span></button>`;
  }
  $('amBin').innerHTML = h;
  for (const b of $('amBin').querySelectorAll('[data-kind]')) {
    b.onclick = () => addPart(b.dataset.kind);
    b.ondragstart = (ev) => { ev.dataTransfer.setData('text/x-part', b.dataset.kind); ev.dataTransfer.setData('text/plain', 'part:' + b.dataset.kind); };
  }
  $('amTpl').onchange = (ev) => {
    const v = ev.target.value; ev.target.value = ''; if (!v) return;
    let d = null, nm = '';
    if (v.startsWith('t:') && A.TPL[v.slice(2)]) { const T = A.TPL[v.slice(2)]; d = T.make(); nm = T.name; if (T.prod) ED.prod = T.prod; if (T.plen) $('amPlen').value = T.plen; }
    else if (v.startsWith('m:')) { const m = mine[+v.slice(2)]; if (m) { d = m; nm = m.name; if (m.prod) ED.prod = m.prod; } }
    if (!d) return;
    if (ED.el.parts.length && !window.confirm(`Replace this machine with "${nm}"?`)) return;
    snapshot();
    ED.el = A.clean({ id: ED.el.id, type: 'asm', x: 0, y: 0, label: d.label, body: clone(d.body), parts: clone(d.parts) });
    ED.ren = {}; ED.sel = null; $('amName').value = ED.el.label;
    if (!d.prod && !A.TPL[v.slice(2)]) ED.prod = guessProd(ED.el);
    refresh(); if (ED.mode === 'test') startTest();
  };
}

/* ---------- adding, moving, removing parts ---------- */
const carriers = (el, not) => {
  const bad = new Set(); if (not) { const sub = (id) => { bad.add(id); for (const c of el.parts) if (c.on === id) sub(c.id); }; sub(not); }
  return el.parts.filter((p) => A.PARTS[p.k].carry && !bad.has(p.id));
};
function freeSpot(el, x, y) {
  const L = A.layout(el, null, { x: 0, y: 0 });
  let k = 0; while (k < 20 && Object.values(L).some((q) => Math.hypot(q.ox - (x + k * 44), q.oy - y) < 30)) k++;
  return x + k * 44;
}
function addPart(kind, at) {
  const el = ED.el; snapshot();
  const sel = ED.sel && ED.sel !== 'body' ? A.partOf(el, ED.sel) : null;
  let on = 'body', x = 0, y = 0;
  const b = el.body, top = (b.k === 'none' || b.k === 'pic' ? b.y : b.y + 16) + (b.k === 'tank' ? -38 : 0);
  if (at) {
    const t = nearMount(at, null);
    if (t) on = t; else { x = round(at.x); y = round(at.y); }
  } else if (sel && A.PARTS[sel.k].carry && !['pop', 'stp'].includes(kind)) on = sel.id;
  else if (['saw', 'drl', 'mix'].includes(kind)) {
    const m = el.parts.find((p) => p.k === 'mot' && !el.parts.some((c) => c.on === p.id));
    if (m) on = m.id; else { x = freeSpot(el, 0, top); y = top; }
  } else if (['prs', 'lbl', 'vac', 'grp', 'mot'].includes(kind)) {
    const c = el.parts.find((p) => (p.k === 'cyl' || p.k === 'ax') && !el.parts.some((q) => q.on === p.id));
    if (c) on = c.id; else { x = freeSpot(el, 0, top); y = top; }
  } else if (kind === 'pop') { y = 14; x = freeSpot(el, 0, 14); }
  else if (kind === 'stp' || kind === 'sen') { y = kind === 'sen' ? 12 : 10; x = freeSpot(el, 20, y); }
  else { y = top; x = freeSpot(el, 0, top); }
  const p = A.newPart(el, kind, on, x, y);
  if (kind === 'ax' && on === 'body') p.x = x - 17;
  el.parts.push(p); A.clean(el); ED.sel = p.id;
  msg(`${A.PARTS[kind].name} ${p.id} added${on !== 'body' ? ' on ' + on : ''}.`);
  refresh(); if (ED.mode === 'test') startTest();
}
function removePart(pid) {
  const el = ED.el, i = el.parts.findIndex((p) => p.id === pid); if (i < 0) return;
  snapshot();
  const p = el.parts[i], L = A.layout(el, null, { x: 0, y: 0 });
  const pm = p.on === 'body' || !L[p.on] ? { x: 0, y: 0 } : { x: L[p.on].mx, y: L[p.on].my };
  for (const c of el.parts) if (c.on === pid) { c.on = p.on; c.x = round(L[c.id].ox - pm.x); c.y = round(L[c.id].oy - pm.y); }
  el.parts.splice(i, 1); ED.sel = null; msg(`${pid} removed.`);
  refresh(); if (ED.mode === 'test') startTest();
}
function renamePart(pid, nid) {
  const el = ED.el;
  if (!ID.test(nid)) { msg('A name has letters and digits, starts with a letter, 8 characters at most.', true); return false; }
  if (el.parts.some((p) => p.id !== pid && p.id.toUpperCase() === nid.toUpperCase())) { msg(`${nid} is already used.`, true); return false; }
  snapshot();
  for (const p of el.parts) { if (p.id === pid) p.id = nid; if (p.on === pid) p.on = nid; }
  for (const k of Object.keys(ED.ren)) if (ED.ren[k] === pid) ED.ren[k] = nid;
  ED.sel = nid; return true;
}
/* the carrier mount point nearest to a point (within 18 px), not the part itself or a part on it */
function nearMount(pt, not) {
  const el = ED.el, L = A.layout(el, null, { x: 0, y: 0 });
  let best = null, bd = 18;
  for (const c of carriers(el, not)) { const q = L[c.id]; if (!q) continue; const d = Math.hypot(q.mx - pt.x, q.my - pt.y); if (d < bd) { bd = d; best = c.id; } }
  return best;
}

/* ---------- build view ---------- */
function bounds(el) {
  const L = A.layout(el, null, { x: 0, y: 0 }), b = el.body;
  let x0 = Math.min(-170, b.x - 40), x1 = Math.max(170, b.x + b.w + 40), y0 = Math.min(-60, b.y - 50), y1 = Math.max(60, b.y + b.h + 24);
  for (const q of Object.values(L)) { x0 = Math.min(x0, q.ox - 60, q.mx - 60); x1 = Math.max(x1, q.ox + 60, q.mx + 60); y0 = Math.min(y0, q.oy - 40); y1 = Math.max(y1, q.oy + 40, q.my + 40); }
  for (const p of el.parts) { const g = L[p.id]; if (!g) continue; if (p.k === 'ax') { const len = (+p.len || 200) + 60; if (p.dir === 'v') y1 = Math.max(y1, g.oy + len); else x1 = Math.max(x1, g.ox + len); } if (p.k === 'cyl') { const r = (+p.stroke || 50) * 2 + 40; x0 = Math.min(x0, g.ox - r); x1 = Math.max(x1, g.ox + r); y1 = Math.max(y1, g.oy + r); } }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
function sampleProd() {
  const d = PB.PRODUCTS[ED.prod];
  if (!d) return '';
  if (d.long) return `<g opacity=".55">${ART.pipeBody(Math.min(+$('amPlen').value || 240, 260), null)}</g>`;
  return `<g opacity=".55">${ART.prod(ED.prod, 0, false, 'amp')}</g>`;
}
function drawBuild() {
  const el = ED.el, svg = $('amSvg'), v = ED.vb || bounds(el);
  svg.setAttribute('viewBox', `${f(v.x)} ${f(v.y)} ${f(v.w)} ${f(v.h)}`);
  const L = A.layout(el, null, { x: 0, y: 0 });
  let h = `<rect x="${f(v.x - 2000)}" y="-20" width="${f(v.w + 4000)}" height="40" fill="#b0bec5" opacity=".6"/><line x1="${f(v.x - 2000)}" y1="-20" x2="${f(v.x + v.w + 2000)}" y2="-20" stroke="#78909c"/><line x1="${f(v.x - 2000)}" y1="20" x2="${f(v.x + v.w + 2000)}" y2="20" stroke="#78909c"/>`;
  h += `<line x1="0" y1="${f(v.y)}" x2="0" y2="${f(v.y + v.h)}" stroke="#1565c0" stroke-width="0.8" stroke-dasharray="3 5" opacity=".5"/>`;
  h += sampleProd();
  h += `<g id="amMach">${ART.DRAW.asm(el, {})}</g><g id="amUi" pointer-events="none">`;
  const b = el.body, fs = Math.max(6, v.w / 110);
  h += `<text x="${f(v.x + 6)}" y="${f(v.y + v.h - fs * 0.6)}" font-family="Arial, sans-serif" font-size="${f(fs)}" fill="#62707c" paint-order="stroke" stroke="#eceff1" stroke-width="3">Conveyor seen from the side: the product stands on the dashed line, tools work where they touch it.</text>`;
  if (ED.sel === 'body') h += `<rect x="${f(b.x - 4)}" y="${f(b.y - 4)}" width="${f(b.w + 8)}" height="${f(b.h + 8)}" fill="none" stroke="#1565c0" stroke-width="1.5" stroke-dasharray="5 4"/>`;
  /* part names beside their origin, moved down when they would cover another name or the machine's name on the beam */
  const nm = String(el.label || ''), cx = b.x + b.w / 2 - (b.k === 'column' ? 8 : 0), half = nm.length * 2.6 + 4;
  const ny = { frame: b.y + 11, box: b.y + 12, column: b.y + 12, tank: b.y + b.h + 11 }[b.k] || b.y - 4;
  const used = nm && b.k !== 'none' ? [[cx - half, ny - 9, cx + half, ny + 2]] : [];
  for (const p of el.parts) {
    const q = L[p.id]; if (!q) continue;
    const w = 6.2 * p.id.length + 4; let x = q.ox + 10, y = q.oy - 6;
    for (let k = 0; k < 6 && used.some((u) => x < u[2] && x + w > u[0] && y > u[1] && y - 9 < u[3]); k++) y += 11;
    used.push([x, y - 9, x + w, y]);
    h += `<text x="${f(x)}" y="${f(y)}" font-family="Arial, sans-serif" font-size="9" font-weight="700" fill="#1565c0" paint-order="stroke" stroke="#fff" stroke-width="3">${esc(p.id)}</text>`;
  }
  const hot = ED.drag && ED.drag.snap;
  for (const c of carriers(el, ED.drag && ED.drag.kind === 'part' ? ED.drag.id : null)) {
    const q = L[c.id]; if (!q) continue;
    h += `<circle cx="${f(q.mx)}" cy="${f(q.my)}" r="${hot === c.id ? 8 : 5}" fill="${hot === c.id ? '#00e676' : '#66bb6a'}" stroke="#1b5e20" stroke-width="1.5" opacity="${ED.drag && ED.drag.kind === 'part' ? 1 : 0.75}"/>`;
  }
  h += '</g>';
  if (ED.sel === 'body' && b.k !== 'none') h += `<rect data-h="size" x="${f(b.x + b.w - 5)}" y="${f(b.y + b.h - 5)}" width="10" height="10" fill="#fff" stroke="#1565c0" stroke-width="2" style="cursor:nwse-resize"><title>Drag to change the size</title></rect>`;
  svg.innerHTML = h;
  if (ED.sel && ED.sel !== 'body') {
    const g = svg.querySelector(`[data-part="${CSS.escape(ED.sel)}"]`);
    if (g) { try { const bb = g.getBBox(), m = g.getScreenCTM(), r = svg.getScreenCTM(); const box = bboxIn(bb, m, r); const ui = svg.querySelector('#amUi'); ui.insertAdjacentHTML('afterbegin', `<rect x="${f(box.x - 4)}" y="${f(box.y - 4)}" width="${f(box.w + 8)}" height="${f(box.h + 8)}" rx="4" fill="none" stroke="#1565c0" stroke-width="1.5" stroke-dasharray="5 4"/>`); } catch (e) { /* not shown */ } }
  }
  $('amHint').textContent = el.parts.length ? '' : 'Start from a ready machine (top left) or add parts.';
}
/* a bounding box in user space of the svg */
function bboxIn(bb, m, r) {
  const k = r.inverse().multiply(m), pts = [[bb.x, bb.y], [bb.x + bb.width, bb.y], [bb.x, bb.y + bb.height], [bb.x + bb.width, bb.y + bb.height]].map(([x, y]) => ({ x: k.a * x + k.c * y + k.e, y: k.b * x + k.d * y + k.f }));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}
function refresh() { ED.vb = null; if (ED.mode === 'build') drawBuild(); renderProps(); }
function local(ev, svg) { const p = svg.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY; const m = svg.getScreenCTM(); return m ? p.matrixTransform(m.inverse()) : { x: 0, y: 0 }; }
function wireCanvas() {
  const svg = $('amSvg');
  svg.addEventListener('pointerdown', (ev) => {
    if (ED.mode !== 'build') return;
    const pt = local(ev, svg), el = ED.el, b = el.body, hd = ev.target.closest('[data-h]'), pg = ev.target.closest('[data-part]');
    ED.vb = ED.vb || bounds(el);
    if (hd) ED.drag = { kind: 'size', p0: pt, w: b.w, h: b.h, moved: false };
    else if (pg) {
      const id = pg.getAttribute('data-part'), p = A.partOf(el, id); if (!p) return;
      ED.sel = id; ED.drag = { kind: 'part', id, p0: pt, x: p.x, y: p.y, moved: false };
    } else if (b.k !== 'none' && pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) { ED.sel = 'body'; ED.drag = { kind: 'body', p0: pt, x: b.x, y: b.y, roots: el.parts.filter((p) => p.on === 'body').map((p) => [p, p.x, p.y]), moved: false }; }
    else { ED.sel = 'body'; ED.drag = null; }
    try { svg.setPointerCapture(ev.pointerId); } catch (e) { /* ok */ }
    drawBuild(); renderProps();
  });
  svg.addEventListener('pointermove', (ev) => {
    const d = ED.drag; if (!d || ED.mode !== 'build') return;
    const pt = local(ev, svg), dx = pt.x - d.p0.x, dy = pt.y - d.p0.y, el = ED.el;
    if (!d.moved) { if (Math.hypot(dx, dy) < 2) return; snapshot(); d.moved = true; }
    const g = ev.altKey ? (v) => Math.round(v * 2) / 2 : (v) => Math.round(v / 2) * 2;
    if (d.kind === 'size') { el.body.w = Math.max(20, g(d.w + dx)); if (el.body.k !== 'pic') el.body.h = Math.max(20, g(d.h + dy)); else A.clean(el); }
    else if (d.kind === 'body') { el.body.x = g(d.x + dx); el.body.y = g(d.y + dy); for (const [p, x, y] of d.roots) { p.x = g(x + dx); p.y = g(y + dy); } }
    else { const p = A.partOf(el, d.id); if (!p) return; p.x = g(d.x + dx); p.y = g(d.y + dy); const L = A.layout(el, null, { x: 0, y: 0 }); d.snap = nearMount({ x: L[p.id].ox, y: L[p.id].oy }, p.id); if (d.snap === p.on) d.snap = null; }
    drawBuild();
  });
  const up = () => {
    const d = ED.drag; ED.drag = null; if (!d) return;
    const el = ED.el;
    if (d.kind === 'part' && d.moved) {
      const p = A.partOf(el, d.id), L = A.layout(el, null, { x: 0, y: 0 }), q = L[d.id];
      if (p && q) {
        if (d.snap) { p.on = d.snap; p.x = 0; p.y = 0; msg(`${p.id} mounted on ${d.snap}: it moves with it.`); }
        else if (p.on !== 'body') {
          const pm = L[p.on]; const far = !pm || Math.hypot(q.ox - pm.mx, q.oy - pm.my) > 30;
          if (far) { p.on = 'body'; p.x = round(q.ox); p.y = round(q.oy); msg(`${p.id} is now on the machine body.`); }
        }
      }
    }
    if (d.moved) refresh(); else drawBuild();
  };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  svg.addEventListener('dragover', (ev) => ev.preventDefault());
  svg.addEventListener('drop', (ev) => {
    ev.preventDefault(); const k = ev.dataTransfer.getData('text/x-part') || String(ev.dataTransfer.getData('text/plain')).replace(/^part:/, '');
    if (!A.PARTS[k] || ED.mode !== 'build') return;
    ED.vb = ED.vb || bounds(ED.el);
    addPart(k, local(ev, svg));
  });
  $('dlgAsm').addEventListener('keydown', (ev) => {
    if (ev.target.closest('input, select, textarea')) return;
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); undo(); return; }
    if (ED.mode !== 'build' || !ED.sel || ED.sel === 'body') return;
    if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); removePart(ED.sel); }
    else if (ev.key.startsWith('Arrow')) {
      ev.preventDefault(); const p = A.partOf(ED.el, ED.sel); if (!p) return; snapshot(); const s = ev.shiftKey ? 10 : 1;
      if (ev.key === 'ArrowLeft') p.x -= s; if (ev.key === 'ArrowRight') p.x += s; if (ev.key === 'ArrowUp') p.y -= s; if (ev.key === 'ArrowDown') p.y += s;
      refresh();
    }
  });
}

/* ---------- properties ---------- */
const OPT = (k, o) => esc(A.DIRL[o] || o);
function fieldHtml(p, fd) {
  const [k, label, type, a, b, c] = fd, v = p[k];
  let inp;
  if (type === 'num') inp = `<input type="number" data-f="${k}" min="${a}" max="${b}" step="${c}" value="${v}">`;
  else if (type === 'bool') inp = `<input type="checkbox" data-f="${k}" ${v ? 'checked' : ''}>`;
  else inp = `<select data-f="${k}">${a.map((o) => `<option value="${o}" ${o === v ? 'selected' : ''}>${OPT(k, o)}</option>`).join('')}</select>`;
  if (k === 'fmt' && !p.apos) return '';
  return `<label class="row"><span>${esc(label)}</span>${inp}</label>`;
}
function sigTable(el, only) {
  const L = []; A.signals(el, (n, d) => L.push({ n, d: 'Q', t: 'Bool', desc: d }), (n, d, t) => L.push({ n, d: 'I', t: t || 'Bool', desc: d }));
  const rows = L.filter((s) => !only || s.n.indexOf(only + '_') === 0);
  if (!rows.length) return '<div class="small mut">No PLC signals.</div>';
  return `<table>${rows.map((s) => `<tr title="${esc(s.desc)}"><td><b class="dir ${s.d}">${s.d}</b></td><td style="font-family:monospace">${esc(el.id + '_' + s.n)}</td><td class="mut">${s.t}</td></tr>`).join('')}</table>`;
}
function renderProps() {
  const el = ED.el, P = $('amProps'), p = ED.sel && ED.sel !== 'body' ? A.partOf(el, ED.sel) : null;
  let h = '';
  if (p) {
    const K = A.PARTS[p.k], par = A.parentOf(el, p);
    h += `<h3>${esc(K.name)} <span class="mut" style="font-weight:400">${esc(p.id)}</span></h3><div class="small mut">${esc(K.tip)}</div>`;
    h += `<label class="row"><span>Name</span><input type="text" id="amPid" value="${esc(p.id)}" maxlength="8"></label>`;
    h += `<label class="row"><span>Mounted on</span><select id="amOn"><option value="body">Machine body</option>${carriers(el, p.id).map((c) => `<option value="${esc(c.id)}" ${c.id === p.on ? 'selected' : ''}>${esc(c.id)} (${esc(A.PARTS[c.k].name)})</option>`).join('')}</select></label>`;
    h += `<div class="row"><span>${p.on === 'body' ? 'Position' : 'Offset'} X / Y</span><span><input type="number" id="amX" step="1" value="${p.x}" style="width:62px"> <input type="number" id="amY" step="1" value="${p.y}" style="width:62px"></span></div>`;
    for (const fd of K.fields) h += fieldHtml(p, fd);
    if (K.spin && !(par && par.k === 'mot')) h += '<div class="amwarn">Mount it on a motor, so it turns.</div>';
    if (A.GEO[p.k](p).block && !(function () { let q = par; while (q) { if (A.PARTS[q.k].lin) return true; q = A.parentOf(el, q); } return false; })()) h += '<div class="amwarn">Mount it on a cylinder or an axis, so it can reach the product.</div>';
    h += '<div class="small mut" style="margin-top:8px">PLC signals</div>' + sigTable(el, p.id);
    h += '<div style="margin-top:8px"><button id="amDel" style="color:#c62828">Remove part</button></div>';
  } else {
    const b = el.body;
    h += `<h3>Machine <span class="mut" style="font-weight:400">${esc(el.id)}</span></h3><div class="small mut">${el.parts.length} parts. Click a part to change it.</div>`;
    h += `<label class="row"><span>Body</span><select id="amBody">${Object.keys(A.BODIES).map((k) => `<option value="${k}" ${k === b.k ? 'selected' : ''}>${esc(A.BODIES[k])}</option>`).join('')}</select></label>`;
    h += `<div class="row"><span>Picture</span><span><button id="amPic">From a photo…</button></span></div>`;
    const pics = APP().scene().els.filter((e) => e.type === 'pic' && e.pic);
    if (pics.length) h += `<label class="row"><span>or from the plant</span><select id="amPicEl"><option value="">…</option>${pics.map((e) => `<option>${esc(e.id)}</option>`).join('')}</select></label>`;
    if (b.k !== 'none' && b.k !== 'pic' && b.k !== 'table') h += `<label class="row"><span>Color</span><input type="color" id="amColor" value="${esc(b.color)}"></label>`;
    h += `<div class="row"><span>X / Y</span><span><input type="number" id="amBX" value="${b.x}" style="width:62px"> <input type="number" id="amBY" value="${b.y}" style="width:62px"></span></div>`;
    h += `<div class="row"><span>Width / height</span><span><input type="number" id="amBW" value="${b.w}" min="8" style="width:62px"> <input type="number" id="amBH" value="${b.h}" min="8" style="width:62px" ${b.k === 'pic' ? 'disabled' : ''}></span></div>`;
    h += '<div class="small mut" style="margin-top:6px">The product stands on the dashed line at 0 (middle of the belt). Tools work where they touch it.</div>';
    h += '<div class="small mut" style="margin-top:8px">All PLC signals</div>' + sigTable(el, null);
  }
  P.innerHTML = h;
  const ch = (id, fn) => { const x = $(id); if (x) x.onchange = fn; };
  if (p) {
    ch('amPid', (ev) => { if (renamePart(p.id, ev.target.value.trim())) refresh(); else ev.target.value = p.id; });
    ch('amOn', (ev) => {
      snapshot(); const L = A.layout(el, null, { x: 0, y: 0 }), q = L[p.id], to = ev.target.value;
      p.on = to; if (to === 'body') { p.x = round(q.ox); p.y = round(q.oy); } else { p.x = 0; p.y = 0; }
      refresh(); if (ED.mode === 'test') startTest();
    });
    ch('amX', (ev) => { snapshot(); p.x = +ev.target.value || 0; refresh(); });
    ch('amY', (ev) => { snapshot(); p.y = +ev.target.value || 0; refresh(); });
    for (const x of P.querySelectorAll('[data-f]')) x.onchange = () => {
      snapshot(); const k = x.dataset.f; p[k] = x.type === 'checkbox' ? x.checked : x.type === 'number' ? +x.value : x.value;
      A.clean(el); refresh(); if (ED.mode === 'test') startTest();
    };
    const dl = $('amDel'); if (dl) dl.onclick = () => removePart(p.id);
  } else {
    ch('amBody', (ev) => { snapshot(); const k = ev.target.value; if (k === 'pic' && !el.body.pic) { pickPhoto(); return; } el.body.k = k; A.clean(el); refresh(); });
    const pb = $('amPic'); if (pb) pb.onclick = pickPhoto;
    ch('amPicEl', (ev) => { const e = APP().byId(ev.target.value); if (!e || !e.pic) return; snapshot(); el.body.pic = clone(e.pic); el.body.k = 'pic'; A.clean(el); refresh(); });
    ch('amColor', (ev) => { snapshot(); el.body.color = ev.target.value; refresh(); });
    for (const [id, k] of [['amBX', 'x'], ['amBY', 'y'], ['amBW', 'w'], ['amBH', 'h']]) ch(id, (ev) => { snapshot(); el.body[k] = +ev.target.value || 0; A.clean(el); refresh(); });
  }
}
function pickPhoto() {
  APP().picFor((pic) => {
    if (!pic) return;
    snapshot(); const b = ED.el.body; b.pic = pic; b.k = 'pic'; if (!(b.w > 20)) b.w = 200;
    A.clean(ED.el); refresh(); msg('Picture set as the machine body. Parts go in front of it.');
  });
}

/* ---------- test on a short conveyor ---------- */
function testScene() {
  const el = clone(ED.el); el.x = 640; el.y = 440;
  const sc = { name: 'Machine test', w: 1400, h: 760, els: [] };
  const add = (t, x, y, ex) => { const e = PB.make(sc, t, x, y, ex); sc.els.push(e); return e; };
  const prod = PB.PRODUCTS[ED.prod] ? ED.prod : 'bottle', len = 1180;
  const cv = add('conv', 640 - 560, 440, { len, a: 0, speed: 60, bw: 40 });
  if (ED.prod) add('src', 640 - 560, 440, { prod, bad: 0, every: Math.max(0.5, +$('amEvery').value || 4), plen: Math.max(20, +$('amPlen').value || 400) });
  add('sink', 640 - 560 + len, 440, {});
  el.id = ED.el.id; sc.els.push(el);
  return { sc, cv };
}
function startTest() {
  stopTest();
  const { sc, cv } = testScene(), svg = $('amTestSvg');
  const sim = new PB.Sim(sc, 7); sim.mode = $('amAuto').checked ? 'local' : 'manual';
  if (sim.mode === 'manual') sim.Q[cv.id + '_Run'] = true;
  const el = sc.els.find((e) => e.type === 'asm'), b = bounds(ED.el);
  /* the machine large, with some conveyor on both sides */
  const vb = { x: 640 + b.x - 150, y: 440 + b.y - 10, w: b.w + 300, h: Math.max(b.h, 80) + 30 };
  if (vb.w < 700) { vb.x -= (700 - vb.w) / 2; vb.w = 700; }
  const R = new window.PBRender(svg, { grid: false, viewBox: `${f(vb.x)} ${f(vb.y)} ${f(vb.w)} ${f(vb.h)}` });
  R.build(sc, sim); R.update(sim);
  ED.test = { sim, R, sc, el, cv, last: performance.now(), t: 0, raf: 0 };
  renderIO();
  const loop = (now) => {
    const T = ED.test; if (!T || T.sim !== sim) return;
    let dt = Math.min(0.1, (now - T.last) / 1000); T.last = now;
    while (dt > 1e-6) { const h = Math.min(1 / 60, dt); sim.step(h); dt -= h; }
    R.update(sim); T.t += 1;
    if (T.t % 8 === 0) ioValues();
    T.raf = requestAnimationFrame(loop);
  };
  ED.test.raf = requestAnimationFrame(loop);
}
function stopTest() { if (ED.test) { cancelAnimationFrame(ED.test.raf); ED.test = null; } }
function renderIO() {
  const T = ED.test; if (!T) { $('amIO').innerHTML = ''; return; }
  const sig = T.sim.sig.filter((s) => s.el === T.el), man = T.sim.mode === 'manual';
  let h = man ? `<button data-q="${esc(T.cv.id + '_Run')}">Conveyor run</button>` : '';
  for (const s of sig) {
    const nm = esc(s.n.replace('_', ' '));
    if (s.d === 'Q') h += man ? `<button data-q="${esc(s.tag)}" title="${esc(s.desc)}">${nm}</button>` : `<span class="in" title="${esc(s.desc)}"><span class="led" data-v="${esc(s.tag)}"></span>Q ${nm}</span>`;
    else h += `<span class="in" title="${esc(s.desc)}"><span class="led" data-v="${esc(s.tag)}"></span>I ${nm} <b data-n="${esc(s.tag)}"></b></span>`;
  }
  $('amIO').innerHTML = h;
  for (const b of $('amIO').querySelectorAll('[data-q]')) b.onclick = () => { const t = b.dataset.q; T.sim.Q[t] = !T.sim.Q[t]; ioValues(); };
  ioValues();
}
function ioValues() {
  const T = ED.test; if (!T) return;
  for (const b of $('amIO').querySelectorAll('[data-q]')) b.classList.toggle('on', !!T.sim.Q[b.dataset.q]);
  for (const l of $('amIO').querySelectorAll('[data-v]')) { const t = l.dataset.v, v = t in T.sim.Q ? T.sim.Q[t] : T.sim.I[t]; l.classList.toggle('on', !!v); }
  for (const n of $('amIO').querySelectorAll('[data-n]')) { const v = T.sim.I[n.dataset.n]; n.textContent = typeof v === 'number' ? String(v) : ''; }
  const st = T.sim.stats; $('amHint').textContent = `made ${st.made}, out ${st.out}${st.cuts ? `, cuts ${st.cuts}` : ''}${st.rej ? `, dropped ${st.rej}` : ''}`;
}
function setMode(m) {
  ED.mode = m;
  $('amBuild').classList.toggle('on', m === 'build'); $('amTestB').classList.toggle('on', m === 'test');
  $('amSvg').style.display = m === 'build' ? '' : 'none'; $('amTestSvg').style.display = m === 'test' ? '' : 'none'; $('amIO').hidden = m !== 'test'; $('amTestOpt').hidden = m !== 'test';
  if (m === 'test') {
    const sel = $('amProd');
    sel.innerHTML = `<option value="">(none)</option>` + PB.PTYPES.map((t) => `<option value="${t}" ${t === ED.prod ? 'selected' : ''}>${esc(PB.PRODUCTS[t].name)}</option>`).join('');
    $('amPlenL').hidden = !(PB.PRODUCTS[ED.prod] && PB.PRODUCTS[ED.prod].long);
    startTest();
  } else { stopTest(); $('amHint').textContent = ''; drawBuild(); }
}

/* ---------- save ---------- */
function data() { const el = ED.el; el.label = ($('amName').value || '').trim().slice(0, 24) || 'Machine'; A.clean(el); return { label: el.label, body: clone(el.body), parts: clone(el.parts) }; }
function apply() {
  const d = data(), app = APP();
  if (ED.target && app.byId(ED.target)) {
    const t = app.byId(ED.target);
    app.pushUndo();
    for (const [o, n] of Object.entries(ED.ren)) {
      if (o === n) continue;
      app.renameRefs(t.id + '_' + o, t.id + '_' + n);
      if (t.off) for (const k of Object.keys(t.off)) if (k.indexOf(o + '_') === 0) { t.off[n + k.slice(o.length)] = t.off[k]; delete t.off[k]; }
    }
    if (t.off) for (const k of Object.keys(t.off)) if (!d.parts.some((p) => k.indexOf(p.id + '_') === 0)) delete t.off[k];
    Object.assign(t, d); A.clean(t);
    app.rebuild(); app.changed(); app.select(t.id);
    app.note(`${t.id} updated: ${t.parts.length} parts.`);
  } else {
    app.edit();
    const t = app.addAsm(d, ED.at);
    app.note(`${t.id} added. Its PLC signals are in the I/O tab.`);
  }
  stopTest(); $('dlgAsm').close();
}
async function toLib() {
  const d = data(), name = await APP().askText('Name in My machines', ED.name || d.label);
  if (!name) return;
  if (APP().myMachines().some((m) => m.name.toLowerCase() === name.trim().toLowerCase()) && !window.confirm(`Replace "${name}" in My machines?`)) return;
  if (APP().saveMine(Object.assign({ name: name.trim().slice(0, 40), prod: ED.prod }, d))) { ED.name = name.trim(); msg(`Kept as "${ED.name}" in My machines (palette, left).`); renderBin(); }
}
async function exportFile() {
  const d = data(), name = (ED.name || d.label).replace(/[^A-Za-z0-9_ -]/g, '').trim().replace(/\s+/g, '_') || 'Machine';
  const txt = JSON.stringify(Object.assign({ type: 'plant-builder-machine', version: 1, name: ED.name || d.label, prod: ED.prod }, d), null, 1);
  await APP().saveFile(name + '.machine.json', new Blob([txt], { type: 'application/json' }));
}
function importFile(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    let o; try { o = JSON.parse(String(r.result)); } catch (e) { msg('Not a machine file.', true); return; }
    if (!o || !Array.isArray(o.parts) || !o.body) { msg('Not a machine file.', true); return; }
    snapshot();
    ED.el = A.clean({ id: ED.el.id, type: 'asm', x: 0, y: 0, label: o.label, body: o.body, parts: o.parts });
    ED.name = String(o.name || '').slice(0, 40); ED.prod = PB.PRODUCTS[o.prod] ? o.prod : guessProd(ED.el); ED.ren = {}; ED.sel = null;
    $('amName').value = ED.el.label; msg(`Loaded ${file.name}: ${ED.el.parts.length} parts.`); refresh();
    if (ED.mode === 'test') startTest();
  };
  r.readAsText(file);
}

/* ---------- wiring ---------- */
(function wire() {
  wireCanvas();
  $('amClose').onclick = () => { stopTest(); $('dlgAsm').close(); };
  $('dlgAsm').addEventListener('close', stopTest);
  $('amBuild').onclick = () => setMode('build');
  $('amTestB').onclick = () => setMode('test');
  $('amUndo').onclick = undo;
  $('amApply').onclick = apply;
  $('amLib').onclick = toLib;
  $('amExport').onclick = exportFile;
  $('amImport').onclick = () => $('amFile').click();
  $('amFile').onchange = (ev) => { importFile(ev.target.files[0]); ev.target.value = ''; };
  $('amName').onchange = () => { ED.el.label = $('amName').value.trim().slice(0, 24) || 'Machine'; refresh(); };
  $('amProd').onchange = (ev) => { ED.prod = ev.target.value; $('amPlenL').hidden = !(PB.PRODUCTS[ED.prod] && PB.PRODUCTS[ED.prod].long); startTest(); };
  for (const id of ['amPlen', 'amEvery', 'amAuto']) $(id).onchange = () => startTest();
  $('amRestart').onclick = () => startTest();
  window.addEventListener('resize', () => { if ($('dlgAsm').open && ED.mode === 'build') drawBuild(); });
})();

window.PBASMEDIT = { open, state: ED, startTest, stopTest, addPart, removePart, refresh };
})();

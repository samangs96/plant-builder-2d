/* Plant Builder 2D - SVG renderer. Used by the builder page and by the exported HMI control. */
(function (root) {
'use strict';
const PB = root.PB, ART = root.ART, NS = 'http://www.w3.org/2000/svg';

class Renderer {
  constructor(svg, opt) { this.svg = svg; this.opt = opt || {}; this.nodes = {}; this.pnodes = new Map(); }
  build(scene, A) {
    this.scene = scene; this.A = A; this.nodes = {}; this.pnodes = new Map();
    let defs = '<pattern id="pb-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20,0 H0 V20" fill="none" stroke="#d5dde6" stroke-width="1"/></pattern>';
    for (const t of PB.PTYPES) {
      for (let st = 0; st < 6; st++) defs += `<g id="P-${t}-${st}">${ART.prod(t, st, false, 'pc-' + t + st)}</g>`;
      defs += `<g id="B-${t}">${ART.badMark(t)}</g>`;
    }
    const w = scene.w || 1400, h = scene.h || 800;
    this.svg.setAttribute('viewBox', this.opt.viewBox || `0 0 ${w} ${h}`);
    this.svg.innerHTML = `<defs>${defs}</defs>` +
      (this.opt.floor === false ? '' : `<rect class="pb-floor" x="0" y="0" width="${w}" height="${h}" fill="#eef1f4"/>`) +
      `<rect class="pb-gridr" x="0" y="0" width="${w}" height="${h}" fill="url(#pb-grid)" ${this.opt.grid ? '' : 'display="none"'}/>` +
      '<g class="L-base"></g><g class="L-gate"></g><g class="L-prod" pointer-events="none"></g><g class="L-top"></g><g class="L-ui"></g>';
    const layer = (n) => this.svg.querySelector('.L-' + n);
    this.prodLayer = layer('prod');
    const firstProd = {};
    for (const L of A.lanes) if (L.src) firstProd[L.id] = L.src.prod;
    for (const el of scene.els) {
      if (!ART.DRAW[el.type]) continue;
      const a = A.att[el.id];
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('data-id', el.id);
      g.innerHTML = ART.element(el, a);
      layer(ART.LAYER[el.type] || 'base').appendChild(g);
      if (this.opt.hit && el.type !== 'conv' && el.type !== 'curve' && el.type !== 'pipe') {
        /* transparent hit area, so a click between the parts of a machine still selects it */
        try {
          const b = g.getBBox(), r = document.createElementNS(NS, 'rect');
          r.setAttribute('x', b.x); r.setAttribute('y', b.y); r.setAttribute('width', b.width); r.setAttribute('height', b.height); r.setAttribute('fill', 'transparent');
          g.insertBefore(r, g.firstChild);
        } catch (e) { /* not rendered yet */ }
      }
      const list = [];
      const grab = (root2) => { for (const n of root2.querySelectorAll('[class]')) { const c = n.getAttribute('class'); if (ART.DY[c]) list.push({ c, n, last: {} }); } };
      grab(g);
      if (PB.stDef(el) && a && a.lane) {
        const gg = document.createElementNS(NS, 'g');
        gg.setAttribute('data-gate', el.id);
        gg.innerHTML = ART.gateFor(el, a, {}, (a.lane.src && a.lane.src.prod) || 'bottle');
        layer('gate').appendChild(gg); grab(gg);
      }
      this.nodes[el.id] = list;
    }
  }
  setGrid(on) { const g = this.svg.querySelector('.pb-gridr'); if (g) g.setAttribute('display', on ? 'inline' : 'none'); }
  update(sim) {
    for (const el of this.scene.els) {
      const list = this.nodes[el.id]; if (!list || !list.length) continue;
      const s = ART.dyn(el, sim.rs(el), this.A.att[el.id]);
      for (const it of list) {
        const o = ART.DY[it.c](s);
        for (const k in o) {
          if (it.last[k] === o[k]) continue;
          it.last[k] = o[k];
          if (k === '_text') it.n.textContent = o[k]; else it.n.setAttribute(k, o[k]);
        }
      }
    }
    const seen = new Set();
    for (const p of sim.prods) {
      let n = this.pnodes.get(p.id);
      const long = PB.PRODUCTS[p.t] && PB.PRODUCTS[p.t].long;
      if (!n) {
        const g = document.createElementNS(NS, 'g'), u = document.createElementNS(NS, long ? 'g' : 'use'), mk = document.createElementNS(NS, 'g');
        g.appendChild(u); g.appendChild(mk);
        if (p.bad) { const b = document.createElementNS(NS, 'use'); b.setAttribute('href', '#B-' + p.t); g.appendChild(b); }
        this.prodLayer.appendChild(g);
        n = { g, u, mk, key: '', mkey: '', tr: '' }; this.pnodes.set(p.id, n);
      }
      if (long) {
        /* a pipe: its own length and marks, turned along its conveyor */
        const key = Math.round((p.len || 0) * 10) + '|' + JSON.stringify(p.mk || []);
        if (n.key !== key) { n.u.innerHTML = ART.pipeBody(p.len || PB.PRODUCTS[p.t].w, p.mk); n.key = key; }
        const tr = `translate(${Math.round(p.x * 10) / 10},${Math.round(p.y * 10) / 10})${p.hd ? ` rotate(${Math.round(p.hd * 10) / 10})` : ''}`;
        if (n.tr !== tr) { n.g.setAttribute('transform', tr); n.tr = tr; }
        seen.add(p.id); continue;
      }
      const key = p.t + '-' + p.st;
      if (n.key !== key) { n.u.setAttribute('href', '#P-' + key); n.key = key; }
      const mkey = p.mk ? JSON.stringify(p.mk) : '';
      if (n.mkey !== mkey) { n.mk.innerHTML = mkey ? ART.marks(p) : ''; n.mkey = mkey; }
      const tr = `translate(${Math.round(p.x * 10) / 10},${Math.round(p.y * 10) / 10})`;
      if (n.tr !== tr) { n.g.setAttribute('transform', tr); n.tr = tr; }
      seen.add(p.id);
    }
    for (const [id, n] of this.pnodes) if (!seen.has(id)) { n.g.remove(); this.pnodes.delete(id); }
  }
  /* World bounding box of one element (needs the element in the DOM). */
  bbox(id) {
    const g = this.svg.querySelector(`[data-id="${id}"]`);
    if (!g) return null;
    try { const b = g.getBBox(); return { x: b.x, y: b.y, w: b.width, h: b.height }; } catch (e) { return null; }
  }
}
root.PBRender = Renderer;
})(typeof window !== 'undefined' ? window : globalThis);

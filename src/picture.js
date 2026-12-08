/* Plant Builder 2D - photo to HMI graphic. Offline: background removal, flat colors, outlines, vector tracing
   (ImageTracer, public domain). Works on ImageData-like objects { width, height, data: RGBA }, so it also runs in Node. */
(function (root) {
'use strict';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hex2 = (v) => ('0' + clamp(Math.round(v), 0, 255).toString(16)).slice(-2);
const toHex = (c) => '#' + hex2(c[0]) + hex2(c[1]) + hex2(c[2]);
const fromHex = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '')); const n = m ? parseInt(m[1], 16) : 0; return [n >> 16, (n >> 8) & 255, n & 255]; };
const isHex = (h) => /^#[0-9a-f]{6}$/i.test(String(h || ''));
/* weighted RGB distance (roughly perceptual), squared */
const d2 = (r1, g1, b1, r2, g2, b2) => { const r = r1 - r2, g = g1 - g2, b = b1 - b2; return 2 * r * r + 4 * g * g + 3 * b * b; };

function rgb2hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hsl2rgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return 255 * (t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p); };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
const shade = (h, k) => { const c = fromHex(h); return toHex(c.map((v) => v * (1 - k))); };

/* 1. smaller copy (box filter), longest side <= max */
function scaleTo(img, max) {
  const w = img.width, h = img.height, k = Math.min(1, max / Math.max(w, h));
  const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k)), out = new Uint8ClampedArray(W * H * 4), s = img.data;
  for (let y = 0; y < H; y++) {
    const y0 = Math.floor(y / k), y1 = Math.max(y0 + 1, Math.min(h, Math.floor((y + 1) / k)));
    for (let x = 0; x < W; x++) {
      const x0 = Math.floor(x / k), x1 = Math.max(x0 + 1, Math.min(w, Math.floor((x + 1) / k)));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = (yy * w + xx) * 4, al = s[i + 3]; r += s[i] * al; g += s[i + 1] * al; b += s[i + 2] * al; a += al; n++; }
      const o = (y * W + x) * 4;
      if (a) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; }
      out[o + 3] = a / n;
    }
  }
  return { width: W, height: H, data: out };
}

/* deterministic k-means on a list of colors (flat array r,g,b,...) */
function kmeansColors(cols, n, k, iters) {
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const C = [], i0 = Math.floor(rnd() * n);
  C.push([cols[i0 * 3], cols[i0 * 3 + 1], cols[i0 * 3 + 2]]);
  const dd = new Float64Array(n);
  while (C.length < k) {
    let sum = 0;
    for (let i = 0; i < n; i++) { let m = Infinity; for (const c of C) m = Math.min(m, d2(cols[i * 3], cols[i * 3 + 1], cols[i * 3 + 2], c[0], c[1], c[2])); dd[i] = m; sum += m; }
    if (!sum) break;
    let t = rnd() * sum, j = 0; while (j < n - 1 && (t -= dd[j]) > 0) j++;
    C.push([cols[j * 3], cols[j * 3 + 1], cols[j * 3 + 2]]);
  }
  const lab = new Int32Array(n);
  for (let it = 0; it < (iters || 12); it++) {
    const acc = C.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let best = 0, bd = Infinity; const r = cols[i * 3], g = cols[i * 3 + 1], b = cols[i * 3 + 2];
      for (let c = 0; c < C.length; c++) { const v = d2(r, g, b, C[c][0], C[c][1], C[c][2]); if (v < bd) { bd = v; best = c; } }
      lab[i] = best; const a = acc[best]; a[0] += r; a[1] += g; a[2] += b; a[3]++;
    }
    let moved = false;
    for (let c = 0; c < C.length; c++) if (acc[c][3]) { const nc = [acc[c][0] / acc[c][3], acc[c][1] / acc[c][3], acc[c][2] / acc[c][3]]; if (d2(nc[0], nc[1], nc[2], C[c][0], C[c][1], C[c][2]) > 0.5) moved = true; C[c] = nc; }
    if (!moved) break;
  }
  const cnt = C.map(() => 0); for (let i = 0; i < n; i++) cnt[lab[i]]++;
  return { centers: C, counts: cnt, lab };
}

/* 2. background: flood fill from the border with colors close to the border colors. Returns keep mask (1 = object). */
function bgMask(img, tol, mode) {
  const w = img.width, h = img.height, s = img.data, N = w * h, keep = new Uint8Array(N).fill(1);
  for (let i = 0; i < N; i++) if (s[i * 4 + 3] < 128) keep[i] = 0;
  if (mode === 'none') return keep;
  const border = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1);
  const bc = [], bi = [];
  for (const i of border) if (s[i * 4 + 3] >= 128) { bc.push(s[i * 4], s[i * 4 + 1], s[i * 4 + 2]); bi.push(i); }
  if (bi.length < 4) return keep;
  const km = kmeansColors(bc, bi.length, Math.min(3, bi.length), 10);
  const refs = km.centers.filter((c, j) => km.counts[j] >= bi.length * 0.08);
  const T = (tol || 30) * (tol || 30) * 9;
  const near = (i) => { const r = s[i * 4], g = s[i * 4 + 1], b = s[i * 4 + 2]; for (const c of refs) if (d2(r, g, b, c[0], c[1], c[2]) <= T) return true; return false; };
  const q = new Int32Array(N); let qh = 0, qt = 0; const seen = new Uint8Array(N);
  const T2 = T * 0.5, seedOk = (i) => { const r = s[i * 4], g = s[i * 4 + 1], b = s[i * 4 + 2]; for (const c of refs) if (d2(r, g, b, c[0], c[1], c[2]) <= T2) return true; return false; };
  for (const i of border) if (!seen[i] && (!keep[i] || seedOk(i))) { seen[i] = 1; q[qt++] = i; }
  while (qh < qt) {
    const i = q[qh++]; keep[i] = 0; const x = i % w, y = (i - x) / w;
    const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
    /* stop at edges: the next pixel must look like the background and like this pixel */
    for (const j of nb) if (j >= 0 && !seen[j] && (s[j * 4 + 3] < 128 || (near(j) && d2(s[i * 4], s[i * 4 + 1], s[i * 4 + 2], s[j * 4], s[j * 4 + 1], s[j * 4 + 2]) <= T * 0.3))) { seen[j] = 1; q[qt++] = j; }
  }
  return keep;
}
/* drops object islands smaller than frac of the object; erodes the edge by r px (removes the halo of the old background) */
function cleanMask(keep, w, h, frac, r) {
  const N = w * h, comp = new Int32Array(N).fill(-1), sizes = []; let total = 0;
  const st = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    if (!keep[i] || comp[i] >= 0) continue;
    const id = sizes.length; let sp = 0, n = 0; st[sp++] = i; comp[i] = id;
    while (sp) { const p = st[--sp]; n++; const x = p % w; for (const j of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (j >= 0 && j < N && keep[j] && comp[j] < 0) { comp[j] = id; st[sp++] = j; } }
    sizes.push(n); total += n;
  }
  const min = total * (frac == null ? 0.004 : frac);
  for (let i = 0; i < N; i++) if (keep[i] && sizes[comp[i]] < min) keep[i] = 0;
  for (let k = 0; k < (r || 0); k++) {
    const old = keep.slice();
    for (let i = 0; i < N; i++) if (old[i]) { const x = i % w; if ((x > 0 && !old[i - 1]) || (x < w - 1 && !old[i + 1]) || (i >= w && !old[i - w]) || (i + w < N && !old[i + w])) keep[i] = 0; }
  }
  return keep;
}

/* 3. edge-keeping smoothing: per-channel median over the object pixels of a 3x3 window */
function median(img, keep, passes) {
  const w = img.width, h = img.height; let s = img.data;
  for (let p = 0; p < (passes || 0); p++) {
    const o = new Uint8ClampedArray(s), v = [[], [], []];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!keep[i]) continue;
      v[0].length = v[1].length = v[2].length = 0;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
        const j = yy * w + xx; if (!keep[j]) continue; v[0].push(s[j * 4]); v[1].push(s[j * 4 + 1]); v[2].push(s[j * 4 + 2]);
      }
      for (let c = 0; c < 3; c++) { v[c].sort((a, b) => a - b); o[i * 4 + c] = v[c][v[c].length >> 1]; }
    }
    s = o;
  }
  return { width: w, height: h, data: s };
}

/* 4. flat colors: k-means over the object pixels -> label map (-1 = background) */
function quantize(img, keep, k) {
  const w = img.width, h = img.height, s = img.data, N = w * h, idx = [];
  for (let i = 0; i < N; i++) if (keep[i]) idx.push(i);
  const lab = new Int16Array(N).fill(-1);
  if (!idx.length) return { lab, centers: [], counts: [] };
  const step = Math.max(1, Math.floor(idx.length / 24000)), sm = [];
  for (let j = 0; j < idx.length; j += step) { const i = idx[j]; sm.push(s[i * 4], s[i * 4 + 1], s[i * 4 + 2]); }
  const km = kmeansColors(sm, sm.length / 3, Math.max(1, Math.min(k, sm.length / 3)), 14), C = km.centers, cnt = C.map(() => 0);
  for (const i of idx) {
    let best = 0, bd = Infinity; const r = s[i * 4], g = s[i * 4 + 1], b = s[i * 4 + 2];
    for (let c = 0; c < C.length; c++) { const v = d2(r, g, b, C[c][0], C[c][1], C[c][2]); if (v < bd) { bd = v; best = c; } }
    lab[i] = best; cnt[best]++;
  }
  return { lab, centers: C, counts: cnt };
}
/* 5. less detail: majority filter, then small spots join their neighbour color */
function simplify(lab, w, h, minArea, passes) {
  const N = w * h;
  for (let p = 0; p < (passes == null ? 1 : passes); p++) {
    const o = lab.slice(), c = new Int32Array(64);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x; if (o[i] < 0) continue;
      c.fill(0); let bl = o[i], bn = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const v = o[i + dy * w + dx]; if (v >= 0 && ++c[v] > bn) { bn = c[v]; bl = v; } }
      if (bn >= 5) lab[i] = bl;
    }
  }
  if (!(minArea > 1)) return lab;
  for (let round = 0; round < 3; round++) {
    const comp = new Int32Array(N).fill(-1), st = new Int32Array(N); let changed = false, id = 0;
    for (let i = 0; i < N; i++) {
      if (lab[i] < 0 || comp[i] >= 0) continue;
      const L = lab[i], mem = []; let sp = 0; st[sp++] = i; comp[i] = id;
      const nbc = new Map();
      while (sp) {
        const p = st[--sp]; mem.push(p); const x = p % w;
        for (const j of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
          if (j < 0 || j >= N) continue;
          if (lab[j] === L) { if (comp[j] < 0) { comp[j] = id; st[sp++] = j; } } else nbc.set(lab[j], (nbc.get(lab[j]) || 0) + 1);
        }
      }
      id++;
      if (mem.length >= minArea) continue;
      let best = -1, bn = -1; for (const [l, n] of nbc) if (l >= 0 && n > bn) { bn = n; best = l; }
      if (best < 0 && nbc.size) best = -1;
      for (const p of mem) lab[p] = best;
      changed = true;
    }
    if (!changed) break;
  }
  return lab;
}

/* 6. colors in an HMI style */
const STYLES = ['hmi', 'flat', 'mono', 'line'];
function styleColors(centers, counts, style, accent) {
  const tot = counts.reduce((a, b) => a + b, 0) || 1, acc = isHex(accent) ? rgb2hsl(...fromHex(accent)) : null;
  return centers.map((c, j) => {
    const [h, s, l] = rgb2hsl(c[0], c[1], c[2]), lum = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
    if (style === 'flat') return toHex(hsl2rgb(h, clamp(s * 1.25, 0, 1), clamp(0.08 + l * 0.88, 0, 1)));
    if (style === 'mono') { const A = acc || [210, 0.6, 0.45]; return toHex(hsl2rgb(A[0], clamp(A[1] * 0.75, 0.15, 0.7), clamp(0.2 + lum * 0.7, 0, 0.95))); }
    if (style === 'line') return lum < 0.22 ? '#455a64' : lum < 0.5 ? '#cfd8dc' : '#f5f7f9';
    /* hmi: steel greys by brightness, the painted parts keep their hue (or take the accent color) */
    const painted = s > 0.32 && l > 0.08 && l < 0.88 && counts[j] / tot > 0.01;
    if (painted) { const H = acc ? acc[0] : h, S = acc ? clamp(acc[1], 0.35, 0.75) : clamp(s, 0.35, 0.7); return toHex(hsl2rgb(H, S, clamp(0.25 + lum * 0.45, 0.3, 0.62))); }
    return toHex(hsl2rgb(208, 0.1, clamp(0.2 + lum * 0.74, 0.18, 0.95)));
  });
}

/* 7. vector paths. Each label is traced with ImageTracer (one layer per color). */
function tracer() { const IT = root.ImageTracer || (typeof require === 'function' ? require('./tracer.js') : null); if (!IT) throw new Error('ImageTracer missing'); return IT; }
const R1 = (v) => Math.round(v * 10) / 10;
function segD(segs, rev) {
  let d = '';
  if (!rev) {
    d += 'M' + R1(segs[0].x1) + ' ' + R1(segs[0].y1);
    for (const g of segs) d += g.type === 'Q' ? 'Q' + R1(g.x2) + ' ' + R1(g.y2) + ' ' + R1(g.x3) + ' ' + R1(g.y3) : 'L' + R1(g.x2) + ' ' + R1(g.y2);
  } else {
    const last = segs[segs.length - 1];
    d += 'M' + (last.type === 'Q' ? R1(last.x3) + ' ' + R1(last.y3) : R1(last.x2) + ' ' + R1(last.y2));
    for (let k = segs.length - 1; k >= 0; k--) { const g = segs[k]; d += g.type === 'Q' ? 'Q' + R1(g.x2) + ' ' + R1(g.y2) + ' ' + R1(g.x1) + ' ' + R1(g.y1) : 'L' + R1(g.x1) + ' ' + R1(g.y1); }
  }
  return d + 'Z';
}
function layerD(layer, minSeg) {
  let d = '';
  for (const p of layer) {
    if (p.isholepath || !p.segments.length || p.segments.length < (minSeg || 0)) continue;
    d += segD(p.segments, false);
    for (const hc of p.holechildren) { const hp = layer[hc]; if (hp && hp.segments.length) d += segD(hp.segments, true); }
  }
  return d;
}
function traceLabels(lab, w, h, n, opt) {
  const IT = tracer(), data = new Uint8ClampedArray(w * h * 4), pal = [];
  for (let c = 0; c < n; c++) pal.push({ r: (c * 37) % 256, g: Math.floor(c / 7) * 40, b: 255 - c, a: 255 });
  pal.push({ r: 0, g: 0, b: 0, a: 0 });
  for (let i = 0; i < w * h; i++) { const c = lab[i] < 0 ? pal[n] : pal[lab[i]]; data[i * 4] = c.r; data[i * 4 + 1] = c.g; data[i * 4 + 2] = c.b; data[i * 4 + 3] = c.a; }
  const td = IT.imagedataToTracedata({ width: w, height: h, data }, {
    pal: pal.map((c) => Object.assign({}, c)), colorquantcycles: 1, blurradius: 0, ltres: opt.ltres || 1, qtres: opt.qtres || 1,
    pathomit: opt.pathomit == null ? 8 : opt.pathomit, rightangleenhance: true, linefilter: false, scale: 1, roundcoords: 1, viewbox: true });
  return td.layers.slice(0, n).map((L) => layerD(L));
}

/* the whole job: image -> { pic, preview data }. pic is plain data (safe to store in a plant file). */
const DEF = { size: 320, bg: 'auto', tol: 30, edge: 1, smooth: 1, colors: 6, detail: 2, style: 'hmi', accent: '', outline: 2, lines: 0.8 };
function convert(src, o) {
  o = Object.assign({}, DEF, o || {});
  let s0 = src;
  if (o.crop && o.crop.w > 4 && o.crop.h > 4) {
    const c = { x: clamp(Math.round(o.crop.x), 0, src.width - 1), y: clamp(Math.round(o.crop.y), 0, src.height - 1) };
    c.w = clamp(Math.round(o.crop.w), 1, src.width - c.x); c.h = clamp(Math.round(o.crop.h), 1, src.height - c.y);
    const d = new Uint8ClampedArray(c.w * c.h * 4);
    for (let y = 0; y < c.h; y++) d.set(src.data.subarray(((c.y + y) * src.width + c.x) * 4, ((c.y + y) * src.width + c.x + c.w) * 4), y * c.w * 4);
    s0 = { width: c.w, height: c.h, data: d };
  }
  const img = scaleTo(s0, clamp(+o.size || 320, 64, 800)), w = img.width, h = img.height;
  const keep = cleanMask(bgMask(img, +o.tol, o.bg), w, h, 0.004, o.bg === 'none' ? 0 : +o.edge);
  if (o.erase) for (const i of o.erase) if (i >= 0 && i < keep.length) keep[i] = 0;
  const sm = median(img, keep, +o.smooth);
  const q = quantize(sm, keep, clamp(+o.colors || 6, 1, 16));
  const area = [0, 4, 12, 30, 70][clamp(+o.detail, 0, 4) | 0] * (w * h) / (320 * 320);
  const lab = simplify(q.lab, w, h, Math.max(2, area), +o.detail ? 1 : 0);
  /* parts the user clicked away (points 0..1 of the picture): the whole patch of that color goes */
  for (const pt of o.eraseAt || []) {
    const x0 = clamp(Math.floor(pt.x * w), 0, w - 1), y0 = clamp(Math.floor(pt.y * h), 0, h - 1), L = lab[y0 * w + x0];
    if (L < 0) continue;
    const st = [y0 * w + x0]; lab[st[0]] = -1;
    while (st.length) { const p = st.pop(), x = p % w; for (const j of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (j >= 0 && j < w * h && lab[j] === L) { lab[j] = -1; st.push(j); } }
  }
  /* labels that vanished keep their slot but get no path */
  const n = q.centers.length, cnt = new Array(n).fill(0); for (let i = 0; i < lab.length; i++) if (lab[i] >= 0) cnt[lab[i]]++;
  let colors = styleColors(q.centers, cnt, o.style, o.accent);
  if (Array.isArray(o.colorsOverride)) colors = colors.map((c, j) => (isHex(o.colorsOverride[j]) ? o.colorsOverride[j] : c));
  const dl = clamp(+o.detail, 0, 4) | 0, tr = [0.5, 1, 1.5, 2, 2.5][dl];
  const ds = traceLabels(lab, w, h, n, { pathomit: [0, 4, 8, 12, 16][dl], ltres: tr, qtres: tr });
  const objLab = new Int16Array(w * h); for (let i = 0; i < w * h; i++) objLab[i] = lab[i] >= 0 ? 0 : -1;
  const outlineD = +o.outline > 0 ? traceLabels(objLab, w, h, 1, { pathomit: 8, ltres: tr, qtres: tr })[0] : '';
  /* bigger areas first, so thin parts are drawn on top */
  const order = colors.map((c, j) => j).filter((j) => cnt[j] && ds[j]).sort((a, b) => cnt[b] - cnt[a]);
  const lw = +o.lines || 0, oc = o.style === 'line' ? '#263238' : '#263238';
  const pic = {
    vw: w, vh: h,
    outline: outlineD ? { c: oc, w: R1(+o.outline), d: outlineD } : null,
    layers: order.map((j) => ({ c: colors[j], s: lw ? shade(colors[j], o.style === 'line' ? 0.75 : 0.45) : colors[j], w: lw ? R1(lw) : 0.6, d: ds[j] })),
  };
  return { pic, w, h, colors, counts: cnt, keep, lab, img };
}

/* safe copy of a stored picture (plant files can come from anywhere) */
const DRE = /^[MLQZ0-9 .-]*$/;
function clean(p) {
  if (!p || typeof p !== 'object') return null;
  const vw = +p.vw, vh = +p.vh; if (!(vw > 0 && vh > 0 && vw <= 4000 && vh <= 4000)) return null;
  const L = (Array.isArray(p.layers) ? p.layers : []).filter((l) => l && isHex(l.c) && isHex(l.s) && typeof l.d === 'string' && DRE.test(l.d))
    .map((l) => ({ c: l.c, s: l.s, w: clamp(+l.w || 0, 0, 20), d: l.d }));
  const o = p.outline && isHex(p.outline.c) && typeof p.outline.d === 'string' && DRE.test(p.outline.d) ? { c: p.outline.c, w: clamp(+p.outline.w || 0, 0, 20), d: p.outline.d } : null;
  return { vw, vh, layers: L, outline: o };
}
/* SVG body (no root): outline under the colors, then one path per color. SVG 1.2 Tiny features only. */
function body(p) {
  p = clean(p); if (!p) return '';
  let s = '';
  if (p.outline && p.outline.w > 0) s += `<path fill="${p.outline.c}" stroke="${p.outline.c}" stroke-width="${R1(p.outline.w * 2)}" stroke-linejoin="round" d="${p.outline.d}"/>`;
  for (const l of p.layers) s += `<path fill="${l.c}" stroke="${l.s}" stroke-width="${l.w}" stroke-linejoin="round" fill-rule="evenodd" d="${l.d}"/>`;
  return s;
}
/* stand-alone SVG file, width = output pixels, aspect kept; margin for the outline */
function svgFile(p, outW, title) {
  p = clean(p); if (!p) return '';
  const m = p.outline ? Math.ceil(p.outline.w) + 1 : 1, vw = p.vw + 2 * m, vh = p.vh + 2 * m, W = Math.round(outW || vw), H = Math.round(W * vh / vw);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${W}" height="${H}" viewBox="${-m} ${-m} ${vw} ${vh}">` +
    (title ? `<title>${String(title).replace(/[<>&"]/g, '')}</title>` : '') + body(p) + '</svg>\n';
}
/* 24-bit BMP (white background) for Windows CE / Basic panels that want BMP */
function bmp24(rgba, w, h, bg) {
  const row = (w * 3 + 3) & ~3, size = 54 + row * h, b = new Uint8Array(size), v = new DataView(b.buffer), B = bg || [255, 255, 255];
  b[0] = 66; b[1] = 77; v.setUint32(2, size, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true);
  v.setInt32(18, w, true); v.setInt32(22, h, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true); v.setUint32(34, row * h, true);
  v.setInt32(38, 2835, true); v.setInt32(42, 2835, true);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((h - 1 - y) * w + x) * 4, a = rgba[i + 3] / 255, o = 54 + y * row + x * 3;
    b[o] = rgba[i + 2] * a + B[2] * (1 - a); b[o + 1] = rgba[i + 1] * a + B[1] * (1 - a); b[o + 2] = rgba[i] * a + B[0] * (1 - a);
  }
  return b;
}
const README = (name) => `${name} - HMI graphic made with Plant Builder 2D

Files
  ${name}.svg        vector, any size (SVG 1.1, only paths and flat colors, inside the SVG 1.2 Tiny subset)
  ${name}.png        transparent PNG, normal size
  ${name}@2x.png     transparent PNG, double size (sharp on large screens)
  ${name}.bmp        24-bit BMP on white (for systems without PNG/SVG)

Where it goes
  WinCC Unified (TIA Portal): Project graphics > add the SVG (or PNG). Use it in a Graphic view.
  WinCC Comfort / Advanced / Professional (TIA Portal V16 and newer): Project graphics > add the SVG or the PNG.
     Basic panels: use the PNG.
  WinCC V7.5 / V8 (Graphics Designer): Graphic object > picture: the SVG or the PNG.
  CODESYS: Image pool > Add > the PNG or the SVG (SVG on Windows targets; Windows CE: PNG or BMP).
  TwinCAT 3 PLC HMI: Image pool > Add > the PNG or the SVG (PLC HMI CE: BMP or PNG).
  Plant Builder: the picture is also in the plant, and goes with "Build screen in TIA / TwinCAT / CODESYS".
`;

root.PBPIC = { DEF, STYLES, convert, clean, body, svgFile, bmp24, README, scaleTo, bgMask, styleColors, isHex };
if (typeof module === 'object' && module.exports) module.exports = root.PBPIC;
})(typeof window !== 'undefined' ? window : globalThis);

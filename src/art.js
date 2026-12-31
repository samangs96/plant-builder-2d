/* Plant Builder 2D - cartoon artwork. Every function returns SVG markup in local coordinates.
   Parts that move carry a class; DY gives the attributes for a state, so the same rules draw
   the live page, the exported HMI frames and the custom web control. */
(function (root) {
'use strict';
const PB = root.PB;
const OL = '#263238';
const f = (n) => Math.round(n * 10) / 10;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const S = (w) => `stroke="${OL}" stroke-width="${w || 2}" stroke-linejoin="round"`;
const R = (x, y, w, h, fill, rx, ex) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"${rx ? ` rx="${rx}"` : ''} fill="${fill}" ${ex || ''}/>`;

/* dynamic attributes per class */
const DY = {
  slats: (s) => ({ 'stroke-dashoffset': f(-((s.off || 0) % 14)) }),
  motor: (s) => ({ fill: s.run ? '#43a047' : '#90a4ae' }),
  beam: (s) => ({ opacity: s.on ? 0.95 : 0.22 }),
  led: (s) => ({ fill: s.on ? '#ff9100' : '#546e7a' }),
  stream: (s) => ({ opacity: s.cmd ? 1 : 0 }),
  ind: (s) => ({ fill: s.cmd ? '#00e676' : '#546e7a' }),
  ram: (s) => ({ transform: `translate(0,${f(17 * (s.pos || 0))})` }),
  grip: (s) => ({ transform: `translate(0,${f(26 * (s.cmd ? 1 : 0))})` }),
  paddle: (s) => ({ transform: `translate(0,${f(-(s.pos || 0) * (s.stroke || 54))})` }),
  roll: (s) => ({ transform: `rotate(${f(s.ang || 0)})` }),
  film: (s) => ({ transform: `translate(${f(s.fx || 0)},0)` }),
  blades: (s) => ({ transform: `rotate(${f(s.ang || 0)})` }),
  imp: (s) => ({ transform: `rotate(${f(s.ang || 0)})` }),
  gate: (s) => ({ opacity: s.stop ? 1 : 0 }),
  lr: (s) => ({ fill: s.R ? '#ff1744' : '#6d2b2b' }),
  ly: (s) => ({ fill: s.Y ? '#ffd600' : '#6b5d1f' }),
  lg: (s) => ({ fill: s.G ? '#00e676' : '#1f5a35' }),
  glow: (s) => ({ opacity: s.R || s.Y || s.G ? 0.35 : 0 }),
  bS: (s) => ({ fill: s.start ? '#1b5e20' : '#43a047' }),
  bP: (s) => ({ fill: s.stopP ? '#7f0000' : '#e53935' }),
  bE: (s) => ({ fill: s.estop ? '#5d0000' : '#d50000' }),
  liq: (s) => ({ y: f(s.y0 + s.h * (1 - (s.l || 0))), height: f(s.h * (s.l || 0)) }),
  lt: (s) => ({ _text: Math.round((s.l || 0) * 100) + '%' }),
  lsh: (s) => ({ fill: s.lsh ? '#ff9100' : '#b0bec5' }),
  lsl: (s) => ({ fill: s.lsl ? '#ff9100' : '#b0bec5' }),
  vb: (s) => ({ fill: s.pos > 0.98 ? '#43a047' : s.pos < 0.02 ? '#eceff1' : '#ffca28' }),
  pb: (s) => ({ fill: s.fb ? '#43a047' : s.spin > 0 ? '#ffca28' : '#cfd8dc' }),
  flow: (s) => ({ 'stroke-dashoffset': f(-((s.off || 0) % 16)), opacity: s.on ? 0.95 : 0 }),
  cnt: (s) => ({ _text: String(s.n || 0) }),
  rb1: (s) => ({ x2: f(s.ex), y2: f(s.ey) }),
  rb1c: (s) => ({ x2: f(s.ex), y2: f(s.ey) }),
  rb2: (s) => ({ x1: f(s.ex), y1: f(s.ey), x2: f(s.tx), y2: f(s.ty) }),
  rb2c: (s) => ({ x1: f(s.ex), y1: f(s.ey), x2: f(s.tx), y2: f(s.ty) }),
  rbj: (s) => ({ cx: f(s.ex), cy: f(s.ey) }),
  rbw: (s) => ({ transform: `translate(${f(s.tx)},${f(s.ty)}) rotate(${f(s.ra)})` }),
  rbfa: (s) => ({ transform: `translate(0,${s.grip ? 0 : -4})` }),
  rbfb: (s) => ({ transform: `translate(0,${s.grip ? 0 : 4})` }),
  rpart: (s) => ({ opacity: s.part ? 1 : 0 }),
  fov: (s) => ({ opacity: s.busy ? 0.5 : 0.12 }),
  vres: (s) => ({ fill: s.ok ? '#00e676' : s.nok ? '#ff1744' : '#546e7a' }),
  dval: (s) => ({ _text: s.v == null ? '' : Math.round(s.v) + ' mm' }),
  wt: (s) => ({ _text: s.g == null ? '' : s.g >= 10000 ? (s.g / 1000).toFixed(1) + ' kg' : Math.round(s.g) + ' g' }),
  dbeam: (s) => ({ y2: f(s.bl || 0) }),
  mtool: (s) => ({ transform: `translate(0,${f((s.pos || 0) * (s.mstroke || 17))})` }),
  mpush: (s) => ({ transform: `translate(0,${f(-(s.pos || 0) * (s.mstroke || 26))})` }),
  mrot: (s) => ({ transform: `rotate(${f(s.ang || 0)})` }),
  rgcar: (s) => ({ transform: `translate(${f(((s.px || 0) - 0.5) * (s.xL || 0) + (s.py || 0) * (s.yL || 0) * 0.6)},${f(-(s.py || 0) * (s.yL || 0) * 0.35)})` }),
  rgz: (s) => ({ transform: `translate(0,${f((s.pz || 0) * (s.zL || 0))})` }),
  rgrot: (s) => ({ transform: `rotate(${f(s.ang || 0)})` }),
  rgpad: (s) => ({ transform: `scale(${f(Math.cos((s.ang || 0) * Math.PI / 180) * 100) / 100 || 0.05},1)` }),
  rgmot: (s) => ({ fill: s.fb ? '#43a047' : s.run ? '#ffca28' : '#78909c' }),
  rgmx: (s) => ({ fill: s.mX ? '#00e676' : '#546e7a' }),
  rgmy: (s) => ({ fill: s.mY ? '#00e676' : '#546e7a' }),
  rgmz: (s) => ({ fill: s.mZ ? '#00e676' : '#546e7a' }),
  mglow: (s) => ({ opacity: s.cmd ? 0.5 : 0 }),
  pbtn: (s) => ({ transform: s.on ? 'scale(0.84)' : 'scale(1)' }),
  plamp: (s) => ({ stroke: s.lamp ? '#fff59d' : '#78909c' }),
  sknob: (s) => ({ transform: `rotate(${f(s.sang || 0)})` }),
  plens: (s) => ({ fill: s.on ? s.col || '#00e676' : '#46535a' }),
  pglow: (s) => ({ opacity: s.on ? 0.45 : 0 }),
  pknob: (s) => ({ transform: `rotate(${f(-135 + 270 * (s.pv || 0))})` }),
  pval: (s) => ({ _text: s.pv == null ? '' : fnum((s.pv || 0) * (s.pmax || 100), 0) + ' ' + (s.punit || '') }),
  dnum: (s) => ({ _text: s.v == null ? '' : fnum(s.v, s.dec) + (s.unit ? ' ' + s.unit : ''), fill: dAlarm(s) === 2 ? '#ff5252' : dAlarm(s) === 1 ? '#ffd740' : '#69f0ae' }),
  dnum2: (s) => ({ _text: s.v == null ? '' : fnum(s.v, s.dec) + (s.unit ? ' ' + s.unit : ''), fill: dAlarm(s) ? '#d50000' : OL }),
  dneedle: (s) => ({ transform: `rotate(${f(-120 + 240 * dFrac(s))})` }),
  dbar: (s) => ({ y: f(26 - 56 * dFrac(s)), height: f(56 * dFrac(s)), fill: dAlarm(s) ? '#e53935' : '#26a69a' }),
  tmsg: (s) => ({ _text: s.msg == null ? '' : String(s.msg).slice(0, 20) }),
  abeacon: (s) => ({ fill: s.act ? (s.unack && !s.blink ? '#ff8a80' : '#ff1744') : '#6d2b2b' }),
  abanner: (s) => ({ fill: s.act ? (s.unack && s.blink ? '#ff8a80' : '#ffcdd2') : '#eceff1' }),
  txv: (s) => ({ _text: s.v == null ? '' : fnum(s.v, Math.abs(s.v) < 10 ? 1 : 0) + ' ' + (s.unit || '') }),
  theat: (s) => ({ stroke: s.heat ? '#ff3d00' : '#90a4ae' }),
  ttemp: (s) => ({ _text: s.temp == null ? '' : Math.round(s.temp) + ' °C' }),
  tccnt: (s) => ({ _text: s.cnt == null ? '' : String(s.cnt) }),
  sjaw: (s) => ({ transform: `translate(0,${s.cmd ? 26 : 0})` }),
  sltemp: (s) => ({ _text: s.temp == null ? '' : Math.round(s.temp) + ' °C' }),
  pser: (s) => ({ _text: s.ser == null ? '------' : String(s.ser) }),
  mdlamp: (s) => ({ fill: s.on ? '#ff1744' : '#00e676' }),
  dled: (s) => ({ fill: s.flt ? '#ff1744' : s.run ? '#00e676' : '#546e7a' }),
  dscr: (s) => ({ _text: s.flt ? 'F' + (s.code || '') : String(Math.round(s.rpm || 0)) }),
  dmon: (s) => ({ _text: s.cur == null ? '' : `${fnum(s.cur, 1)} A  ${Math.round(s.temp || 0)} °C  ${fnum(s.vib, 1)} mm/s` }),
  dhot: (s) => ({ fill: (s.temp || 0) > 110 || (s.vib || 0) > 7.1 ? '#ff8a65' : '#90a4ae' }),
  axcar: (s) => ({ transform: `translate(${f(Math.max(0, Math.min(1, s.p || 0)) * (s.axL || 100))},0)` }),
  axled: (s) => ({ fill: s.flt ? '#ff1744' : s.busy ? '#00e676' : s.homed ? '#ffd600' : '#546e7a' }),
  axpos: (s) => ({ _text: s.mm == null ? '' : fnum(s.mm, 1) + ' mm' }),
  aihb: (s) => ({ fill: s.alarm ? '#ff1744' : s.warn ? '#ff9100' : s.learned ? '#00e676' : '#9575cd' }),
  aiht: (s) => ({ _text: s.health == null ? '' : s.learned ? `health ${s.health} %` : 'learning' }),
  aimsg: (s) => ({ _text: s.health == null || !(s.warn || s.alarm) ? '' : s.msg || '', fill: s.alarm ? '#d50000' : '#e65100' }),
};
function fnum(v, dec) { const d = Math.max(0, Math.min(4, +dec || 0)); return (+v || 0).toFixed(d); }
/* 0 = normal, 1 = below the low limit, 2 = above the high limit */
function dAlarm(s) { if (s.v == null) return 0; if (s.hi !== '' && s.hi != null && s.v > +s.hi) return 2; if (s.lo !== '' && s.lo != null && s.v < +s.lo) return 1; return 0; }
function dFrac(s) { const a = +s.y0 || 0, b = s.y1 == null ? 1000 : +s.y1; return b === a || s.v == null ? 0 : Math.max(0, Math.min(1, (s.v - a) / (b - a))); }
function at(cls, s) {
  const o = DY[cls](s); let out = '';
  for (const k in o) if (k !== '_text') out += ` ${k}="${o[k]}"`;
  return out;
}
const txt = (cls, s) => esc(DY[cls](s)._text);

/* ---------- products, centred at 0,0 ---------- */
let uidN = 0;
function prod(type, st, bad, uid) {
  uid = uid || 'c' + (++uidN);
  const d = PB.PRODUCTS[type]; let m = '';
  if (type === 'bottle') {
    const P = 'M-4,-21 H4 V-14 C4,-10 10,-9 10,-3 V18 Q10,22 6,22 H-6 Q-10,22 -10,18 V-3 C-10,-9 -4,-10 -4,-14 Z';
    const lv = [null, 9, -1, -10, -10, -10][st];
    m += `<ellipse cx="0" cy="22" rx="12" ry="2.6" fill="rgba(0,0,0,.16)"/><clipPath id="${uid}"><path d="${P}"/></clipPath>`;
    m += `<path d="${P}" fill="#e1f5fe" fill-opacity=".8"/>`;
    if (lv != null) m += R(-11, lv, 22, 23 - lv, d.liq, 0, `clip-path="url(#${uid})"`) + R(-11, lv, 22, 2, '#b3e5fc', 0, `clip-path="url(#${uid})"`);
    m += `<path d="${P}" fill="none" ${S(2)}/>` + R(-7.5, -1, 2.6, 16, '#fff', 1.2, 'opacity=".75"');
    m += R(-5, -23, 10, 3, '#b3e5fc', 1, S(1.5));
    if (st >= 4) m += R(-5.5, -26.5, 11, 7, '#e53935', 1.5, S(2)) + `<path d="M-3,-25 V-21 M0,-25 V-21 M3,-25 V-21" stroke="#b71c1c" stroke-width="1"/>`;
    if (st >= 5) m += R(-10, 1, 20, 12, '#fff', 0, S(1.5)) + R(-10, 4, 20, 4, '#43a047');
  } else if (type === 'can') {
    m += `<ellipse cx="0" cy="14" rx="12.5" ry="2.6" fill="rgba(0,0,0,.16)"/>`;
    m += R(-11, -13, 22, 27, '#cfd8dc', 3, S(2)) + R(4, -11, 5, 23, '#90a4ae', 0, 'opacity=".6"') + R(-8, -10, 3, 21, '#fff', 1.5, 'opacity=".75"');
    if (st >= 5) m += R(-11, -6, 22, 13, '#e53935', 0, S(1.5)) + `<path d="M-11,1 Q-5,-4 0,1 T11,1" fill="none" stroke="#fff" stroke-width="2"/>`;
    if (st >= 4) m += `<ellipse cx="0" cy="-13" rx="11" ry="4" fill="#eceff1" ${S(2)}/>` + R(1, -15, 6, 2.6, '#90a4ae', 1);
    else {
      m += `<ellipse cx="0" cy="-13" rx="11" ry="4" fill="#455a64" ${S(2)}/>`;
      if (st >= 1) m += `<ellipse cx="0" cy="-12.6" rx="${[0, 5, 8, 10][st]}" ry="${[0, 1.6, 2.7, 3.4][st]}" fill="${d.liq}"/>`;
      if (st === 3) m += `<ellipse cx="-3" cy="-13.4" rx="3" ry="1" fill="#fff" opacity=".8"/>`;
    }
  } else if (type === 'jar') {
    const P = 'M-10,-14 H10 Q13,-14 13,-10 V12 Q13,17 8,17 H-8 Q-13,17 -13,12 V-10 Q-13,-14 -10,-14 Z';
    const lv = [null, 8, -1, -11, -11, -11][st];
    m += `<ellipse cx="0" cy="17" rx="14" ry="2.6" fill="rgba(0,0,0,.16)"/><clipPath id="${uid}"><path d="${P}"/></clipPath><path d="${P}" fill="#e1f5fe" fill-opacity=".8"/>`;
    if (lv != null) m += R(-14, lv, 28, 18 - lv, d.liq, 0, `clip-path="url(#${uid})"`);
    m += `<path d="${P}" fill="none" ${S(2)}/>` + R(-9.5, -9, 2.6, 20, '#fff', 1.2, 'opacity=".7"') + R(-10, -17, 20, 4, '#e3f2fd', 1, S(1.5));
    if (st >= 4) m += R(-11.5, -20.5, 23, 7, '#fbc02d', 2, S(2)) + `<path d="M-6,-19 V-15 M-2,-19 V-15 M2,-19 V-15 M6,-19 V-15" stroke="#f57f17" stroke-width="1"/>`;
    if (st >= 5) m += R(-13, -3, 26, 11, '#fff8e1', 0, S(1.5)) + R(-13, 0, 26, 3, '#e53935');
  } else if (type === 'vial') {
    const P = 'M-5,-13 H5 V-10 Q8,-9 8,-5 V14 Q8,16 6,16 H-6 Q-8,16 -8,14 V-5 Q-8,-9 -5,-10 Z';
    const lv = [null, 8, 1, -5, -5, -5][st];
    m += `<ellipse cx="0" cy="16" rx="9" ry="2" fill="rgba(0,0,0,.16)"/><clipPath id="${uid}"><path d="${P}"/></clipPath><path d="${P}" fill="#e1f5fe" fill-opacity=".85"/>`;
    if (lv != null) m += R(-9, lv, 18, 17 - lv, d.liq, 0, `clip-path="url(#${uid})"`);
    m += `<path d="${P}" fill="none" ${S(1.8)}/>` + R(-6, -6, 2, 16, '#fff', 1, 'opacity=".7"');
    if (st >= 4) m += R(-6, -17, 12, 6, '#b0bec5', 1, S(1.5)) + R(-5, -19.5, 10, 3, '#1e88e5', 1, S(1.2));
    else m += R(-5, -15, 10, 3, '#cfd8dc', 1, S(1.2));
    if (st >= 5) m += R(-8, 0, 16, 10, '#fff', 0, S(1.2)) + R(-8, 2, 16, 2.5, '#8e24aa') + R(-5, 6, 10, 1.4, OL);
  } else if (type === 'pillbottle') {
    m += `<ellipse cx="0" cy="19" rx="13" ry="2.4" fill="rgba(0,0,0,.16)"/>`;
    m += R(-12, -12, 24, 31, '#fafafa', 4, S(2)) + R(-8, -16, 16, 5, '#eeeeee', 1, S(1.5)) + R(6, -10, 4, 27, '#e0e0e0', 0, 'opacity=".8"');
    const n = [0, 3, 6, 9, 9, 9][st];
    for (let i = 0; i < n && st < 4; i++) m += `<ellipse cx="${-6 + (i % 3) * 6}" cy="${-14 - Math.floor(i / 3) * 3}" rx="2.6" ry="1.6" fill="#ffffff" ${S(0.8)}/>`;
    if (st >= 4) m += R(-10, -22, 20, 8, '#ef6c00', 2, S(1.8)) + `<path d="M-7,-21 V-15 M-3,-21 V-15 M1,-21 V-15 M5,-21 V-15" stroke="#bf360c" stroke-width="0.9"/>`;
    if (st >= 5) m += R(-12, -4, 24, 14, '#e3f2fd', 0, S(1.3)) + R(-12, -4, 24, 3, '#1565c0') + R(-9, 2, 9, 1.4, OL) + R(-9, 5, 14, 1.4, OL);
    if (st >= 1 && st < 4) m += `<text x="0" y="8" text-anchor="middle" font-family="Arial, sans-serif" font-size="7" font-weight="700" fill="#90a4ae">${[0, 10, 20, 30][st]}</text>`;
  } else if (type === 'blister') {
    m += `<ellipse cx="0" cy="11" rx="22" ry="2" fill="rgba(0,0,0,.16)"/>`;
    m += R(-23, -9, 46, 18, st >= 4 ? '#cfd8dc' : '#eceff1', 2, S(1.8));
    const full = [0, 3, 6, 10, 10, 10][st];
    for (let i = 0; i < 10; i++) {
      const x = -18 + (i % 5) * 9, y = -4 + Math.floor(i / 5) * 8;
      m += `<ellipse cx="${x}" cy="${y}" rx="3.6" ry="2.8" fill="${st >= 4 ? '#b0bec5' : '#fff'}" stroke="#90a4ae" stroke-width="1"/>`;
      if (i < full && st < 4) m += `<ellipse cx="${x}" cy="${y}" rx="2.6" ry="1.9" fill="#ffd54f" ${S(0.8)}/>`;
    }
    if (st >= 4) m += R(-23, -9, 46, 18, '#b0bec5', 2, 'opacity=".55"') + `<path d="M-21,-7 H21" stroke="#fff" stroke-width="1.2" opacity=".8"/>`;
    if (st >= 5) m += R(-20, 3, 22, 4, '#fff', 0, S(0.8)) + R(-18, 4.2, 18, 1.4, OL);
  } else if (type === 'carton') {
    m += `<ellipse cx="0" cy="17" rx="22" ry="2.6" fill="rgba(0,0,0,.16)"/>`;
    if (st < 4) {
      m += `<path d="M-21,-10 L-29,-21 L-21,-24 L-13,-12 Z" fill="#c48a4a" ${S(1.5)}/><path d="M21,-10 L29,-21 L21,-24 L13,-12 Z" fill="#c48a4a" ${S(1.5)}/>`;
      m += R(-20, -15, 40, 7, '#6d4c41', 2);
      const it = [[-12, '#e53935'], [-4, '#43a047'], [5, '#1e88e5'], [13, '#fdd835'], [-8, '#fb8c00'], [9, '#8e24aa']];
      const n = [0, 2, 4, 6][st];
      for (let i = 0; i < n; i++) m += `<circle cx="${it[i][0]}" cy="${i < 4 ? -12 : -16}" r="4" fill="${it[i][1]}" ${S(1.2)}/>`;
    }
    m += R(-21, -10, 42, 27, '#d9a066', 2, S(2)) + R(9, -10, 12, 27, '#c48a4a', 0, 'opacity=".55"');
    if (st >= 4) m += R(-21, -15, 42, 6, '#c48a4a', 2, S(1.5)) + R(-4, -15, 8, 12, '#a1887f', 0, 'opacity=".9"');
    if (st >= 5) { m += R(-17, -3, 15, 11, '#fff', 0, S(1)); for (let i = 0; i < 6; i++) m += R(-15 + i * 2, -1, i % 2 ? 0.8 : 1.4, 7, OL); }
  } else if (type === 'tray') {
    m += `<ellipse cx="0" cy="11" rx="21" ry="2.4" fill="rgba(0,0,0,.16)"/>`;
    if (st >= 1) m += `<circle cx="-12" cy="-8" r="5.5" fill="#7cb342" ${S(1.5)}/><circle cx="-6" cy="-9" r="4.5" fill="#9ccc65" ${S(1.2)}/>`;
    if (st >= 2) m += `<circle cx="2" cy="-8" r="4.5" fill="#e53935" ${S(1.5)}/><circle cx="8" cy="-9" r="3.8" fill="#ef5350" ${S(1.2)}/>`;
    if (st >= 3) m += `<circle cx="14" cy="-8" r="4.5" fill="#fdd835" ${S(1.5)}/>`;
    m += `<path d="M-22,-4 H22 L18,10 H-18 Z" fill="#37474f" ${S(2)}/>` + R(-23, -6, 46, 3.5, '#607d8b', 1.5, S(1.5));
    if (st >= 4) m += `<path d="M-22,-5 Q0,-19 22,-5 Z" fill="#e3f2fd" fill-opacity=".55" stroke="#90caf9" stroke-width="1.5"/><path d="M-12,-10 Q-6,-13 0,-13" fill="none" stroke="#fff" stroke-width="2" opacity=".9"/>`;
    if (st >= 5) m += R(-8, 0, 16, 7, '#fff', 0, S(1)) + R(-6, 2.5, 12, 2, '#43a047');
  } else if (type === 'bag') {
    const b = [0, 0.35, 0.7, 1, 1, 1][st];
    m += `<ellipse cx="0" cy="21" rx="${f(12 + 4 * b)}" ry="2.6" fill="rgba(0,0,0,.16)"/>`;
    m += `<path d="M-11,-19 H11 C${f(11 + 5 * b)},-6 ${f(11 + 7 * b)},10 ${f(9 + 3 * b)},19 Q0,${f(22 + 2 * b)} ${f(-9 - 3 * b)},19 C${f(-11 - 7 * b)},10 ${f(-11 - 5 * b)},-6 -11,-19 Z" fill="${st ? '#e0c48c' : '#efe3c2'}" ${S(2)}/>`;
    if (!st) m += `<path d="M-6,-14 L-3,14 M5,-12 L3,15" stroke="#c8b48a" stroke-width="1.5" fill="none"/>`;
    if (st < 4) m += `<ellipse cx="0" cy="-19" rx="11" ry="3" fill="#6d4c41" ${S(1.5)}/>`;
    else m += R(-12, -22, 24, 5, '#bcaaa4', 1, S(1.5)) + `<path d="M-10,-19.5 l2,-2 l2,2 l2,-2 l2,2 l2,-2 l2,2 l2,-2 l2,2 l2,-2" fill="none" stroke="${OL}" stroke-width="1"/>`;
    if (st >= 5) m += R(-7, -4, 14, 12, '#fff', 0, S(1)) + `<circle cx="0" cy="2" r="3" fill="#43a047"/>`;
  } else if (type === 'pallet') {
    m += `<ellipse cx="0" cy="26" rx="34" ry="2.6" fill="rgba(0,0,0,.16)"/>`;
    const n = st >= 3 ? 3 : st;
    for (let l = 0; l < n; l++) for (let i = 0; i < 3; i++) {
      const y = 14 - 12 * (l + 1), x = -32 + i * 21.5;
      m += R(x, y, 21, 12, '#d9a066', 1, S(1.5)) + R(x + 8, y, 5, 5, '#a1887f', 0, 'opacity=".8"');
    }
    m += R(-33, 14, 66, 4, '#d7a56b', 1, S(1.5));
    for (const x of [-31, -4, 23]) m += R(x, 18, 8, 5, '#a1763f', 0, S(1.2));
    m += R(-33, 23, 66, 3, '#d7a56b', 1, S(1.2));
    if (st >= 4) m += R(-34, -23, 68, 38, '#e3f2fd', 3, 'fill-opacity=".45" stroke="#90caf9" stroke-width="1.5"') + `<path d="M-30,-10 L-10,-22 M-30,6 L4,-20 M-14,12 L20,-14 M8,12 L30,-4" stroke="#fff" stroke-width="2" opacity=".75"/>`;
    if (st >= 5) m += R(12, -9, 16, 12, '#fff', 0, S(1)) + R(14, -6, 12, 2, OL) + R(14, -2, 9, 1.5, OL);
  } else if (type === 'pipe') m += pipeBody(d.w, null);
  if (bad) m += badMark(type);
  return m;
}
/* a pipe lying along +x, centred, with its marks (holes, labels, presses, cuts) */
function pipeBody(len, mk) {
  const L = Math.max(4, len), r = 7;
  let m = `<ellipse cx="0" cy="${r + 2}" rx="${f(L / 2 + 2)}" ry="2.4" fill="rgba(0,0,0,.16)"/>` + R(-L / 2, -r, L, 2 * r, '#b0bec5', 0, S(1.6)) + R(-L / 2, -r + 2.5, L, 3, '#eceff1', 0, 'opacity=".8"') +
    `<ellipse cx="${f(-L / 2)}" cy="0" rx="2.6" ry="${r}" fill="#78909c" ${S(1.3)}/><ellipse cx="${f(L / 2)}" cy="0" rx="2.6" ry="${r}" fill="#546e7a" ${S(1.3)}/><ellipse cx="${f(L / 2)}" cy="0" rx="1.2" ry="${r - 3}" fill="#263238"/>`;
  for (const k of mk || []) m += markSVG(k, true);
  return m;
}
/* marks a machine from parts left on a product; u = place along the product */
function markSVG(k, long) {
  const u = +k.u || 0, y = long ? 0 : -6;
  if (k.k === 'hole') return `<circle cx="${f(u)}" cy="${f(y)}" r="2.6" fill="#263238" stroke="#eceff1" stroke-width="1"/>`;
  if (k.k === 'label') return R(u - 7, y - 5, 14, 10, '#fff176', 1, S(0.8)) + R(u - 5, y - 2, 10, 1.6, OL) + R(u - 5, y + 1, 7, 1.4, OL);
  if (k.k === 'press') return `<path d="M${f(u - 6)},${f(y - 6)} q6,5 12,0" fill="none" stroke="#263238" stroke-width="1.6"/>`;
  if (k.k === 'cut') return `<path d="M${f(u - 2)},${f(y - 9)} L${f(u + 2)},${f(y + 9)}" stroke="#d50000" stroke-width="2"/>`;
  return '';
}
/* overlay of the marks on an upright product */
function marks(p) { let m = ''; for (const k of p.mk || []) m += markSVG(k, false); return m; }

/* ---------- elements ---------- */
function arcPt(cx, cy, r, a) { return [f(cx + r * Math.cos(a)), f(cy + r * Math.sin(a))]; }
function annulus(cx, cy, r1, r2, t0, t1, ds) {
  const big = Math.abs(t1 - t0) > Math.PI ? 1 : 0, sw1 = ds > 0 ? 1 : 0, sw2 = 1 - sw1;
  const a = arcPt(cx, cy, r2, t0), b = arcPt(cx, cy, r2, t1), c = arcPt(cx, cy, r1, t1), d = arcPt(cx, cy, r1, t0);
  return `M${a} A${f(r2)},${f(r2)} 0 ${big} ${sw1} ${b} L${c} A${f(r1)},${f(r1)} 0 ${big} ${sw2} ${d} Z`;
}
function conv(el, s) {
  const L = el.len, w = el.bw, h = w / 2, roller = w >= 60;
  return R(-7, -h - 6, L + 14, w + 12, '#90a4ae', 8, S(2)) + R(0, -h, L, w, roller ? '#78909c' : '#37474f') +
    `<line class="slats" x1="0" y1="0" x2="${f(L)}" y2="0" stroke="${roller ? '#cfd8dc' : '#546e7a'}" stroke-width="${w - 2}" stroke-dasharray="${roller ? '5 9' : '3 11'}"${at('slats', s)}/>` +
    R(-8, -h - 2, 9, w + 4, '#eceff1', 4, S(1.5)) + R(L - 1, -h - 2, 9, w + 4, '#eceff1', 4, S(1.5)) +
    `<path d="M${f(L / 2 - 5)},-6 L${f(L / 2 + 3)},0 L${f(L / 2 - 5)},6" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="3" stroke-linecap="round"/>` +
    `<rect class="motor" x="${f(Math.max(0, L - 30))}" y="${f(h + 6)}" width="22" height="11" rx="3" ${S(1.5)}${at('motor', s)}/>`;
}
function curve(el, s) {
  const r = el.r, w = el.bw, ds = el.turn === 'L' ? -1 : 1, D = Math.PI / 180;
  const cy = ds * r, t0 = -ds * Math.PI / 2, t1 = t0 + ds * el.deg * D, h = w / 2;
  const big = el.deg > 180 ? 1 : 0, a = arcPt(0, cy, r, t0), b = arcPt(0, cy, r, t1);
  const m = arcPt(0, cy, r + h + 13, t1 - ds * 14 * D);
  return `<path d="${annulus(0, cy, Math.max(2, r - h - 6), r + h + 6, t0, t1, ds)}" fill="#90a4ae" ${S(2)}/>` +
    `<path d="${annulus(0, cy, Math.max(1, r - h), r + h, t0, t1, ds)}" fill="${w >= 60 ? '#78909c' : '#37474f'}"/>` +
    `<path class="slats" d="M${a} A${f(r)},${f(r)} 0 ${big} ${ds > 0 ? 1 : 0} ${b}" fill="none" stroke="${w >= 60 ? '#cfd8dc' : '#546e7a'}" stroke-width="${w - 2}" stroke-dasharray="${w >= 60 ? '5 9' : '3 11'}"${at('slats', s)}/>` +
    `<circle class="motor" cx="${m[0]}" cy="${m[1]}" r="6" ${S(1.5)}${at('motor', s)}/>`;
}
/* text that stays upright whatever the conveyor angle */
const upright = (x, y, a, inner) => `<g transform="translate(${f(x)},${f(y)}) rotate(${f(-(a ? a.h : 0))})">${inner}</g>`;
function pe(el, s, a) {
  const h = (a ? a.bw : 40) / 2, k = el.kind || 'diffuse', laser = !!el.laser;
  const head = (y, led) => R(-5, y, 10, 12, '#ffca28', 2, S(1.5)) +
    (led ? `<circle class="led" cx="0" cy="${f(y + 6)}" r="2.3"${at('led', s)}/>` : `<circle cx="0" cy="${f(y + 6)}" r="2.3" fill="#e65100"/>`);
  const beamAt = (y1, y2) => laser
    ? `<line class="beam" x1="0" y1="${f(y1)}" x2="0" y2="${f(y2)}" stroke="#ff1744" stroke-width="1.3"${at('beam', s)}/>`
    : `<line class="beam" x1="0" y1="${f(y1)}" x2="0" y2="${f(y2)}" stroke="#ff1744" stroke-width="2.2" stroke-dasharray="4 3"${at('beam', s)}/>`;
  if (k === 'through') return head(-h - 19, false) + head(h + 7, true) + beamAt(-h - 7, h + 7);
  if (k === 'retro') return head(-h - 19, true) + R(-5, h + 7, 10, 7, '#e53935', 1.5, S(1.5)) +
    `<path d="M-5,${f(h + 7)} L5,${f(h + 14)} M5,${f(h + 7)} L-5,${f(h + 14)}" stroke="#fff" stroke-width="1" opacity=".8"/>` + beamAt(-h - 7, h + 7);
  /* diffuse: the light comes back from the product itself */
  return head(-h - 19, true) + (laser ? beamAt(-h - 7, h * 0.4) + `<circle class="beam" cx="0" cy="${f(h * 0.4)}" r="2" fill="#ff1744"${at('beam', s)}/>`
    : `<path class="beam" d="M-1.5,${f(-h - 7)} L-6,${f(h * 0.4)} L6,${f(h * 0.4)} L1.5,${f(-h - 7)} Z" fill="#ff1744"${at('beam', s)}/>`);
}
function prox(el, s, a) {
  const h = (a ? a.bw : 40) / 2, cap = el.sense === 'capacitive';
  const body = cap ? '#64b5f6' : '#b0bec5', face = cap ? '#0d47a1' : '#ff8f00';
  let th = '';
  for (let y = -h - 27; y < -h - 11; y += 3) th += `M-6,${f(y)} H6 `;
  return `<path class="beam" d="M-8,${f(-h - 6)} Q0,${f(-h + 5)} 8,${f(-h - 6)} M-12,${f(-h - 6)} Q0,${f(-h + 10)} 12,${f(-h - 6)}" fill="none" stroke="${face}" stroke-width="1.8"${at('beam', s)}/>` +
    R(-6, -h - 30, 12, 22, body, 2, S(1.5)) + `<path d="${th}" stroke="${OL}" stroke-width=".6" opacity=".35"/>` +
    R(-7, -h - 10, 14, 4, face, 1.5, S(1.2)) + R(-4, -h - 37, 8, 8, '#37474f', 1.5, S(1.2)) +
    `<circle class="led" cx="0" cy="${f(-h - 33)}" r="2"${at('led', s)}/>` +
    upright(13, -h - 22, a, `<text x="0" y="3" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="${face}">${cap ? 'C' : 'I'}</text>`);
}
function dist(el, s, a) {
  const laser = el.sense === 'laser', dig = el.out !== 'analog';
  const val = (x, y) => el.out === 'digital' || s.v == null ? '' : upright(x, y, a, R(-24, -8, 48, 15, '#fff', 3, 'opacity=".9" ' + S(1)) +
    `<text class="dval" x="0" y="3" text-anchor="middle" font-family="Arial, sans-serif" font-size="9" font-weight="700" fill="${OL}">${esc(DY.dval(s)._text)}</text>`);
  const headUS = `<circle r="9" fill="#eceff1" ${S(1.5)}/><circle r="5.5" fill="#455a64"/><circle r="2.4" fill="#90a4ae"/>`;
  const headLZ = R(-7, -7, 14, 14, '#37474f', 2, S(1.5)) + `<circle r="2.6" fill="#ff1744"/>`;
  if (a && a.tank) {
    /* on top of a tank, looking down at the liquid */
    return `<line class="dbeam" x1="0" y1="8" x2="0"${at('dbeam', s)} stroke="${laser ? '#ff1744' : '#00897b'}" stroke-width="${laser ? 1.3 : 2}" stroke-dasharray="${laser ? '0' : '3 3'}"/>` +
      `<g transform="translate(0,-2)">${laser ? headLZ : headUS}</g>` + (dig ? `<circle class="led" cx="12" cy="-8" r="2.2"${at('led', s)}/>` : '') + val(-38, -4);
  }
  const h = (a ? a.bw : 40) / 2;
  return R(-3, -h - 24, 6, h + 20, '#90a4ae', 1.5, S(1.2)) + R(-11, -h - 31, 22, 10, '#607d8b', 2, S(1.5)) +
    (laser ? `<circle class="beam" r="6" fill="#ff1744"${at('beam', s)}/>` + headLZ
      : `<circle class="beam" r="13" fill="none" stroke="#00897b" stroke-width="1.6" stroke-dasharray="3 3"${at('beam', s)}/>` + headUS) +
    (dig ? `<circle class="led" cx="7" cy="${f(-h - 26)}" r="2.2"${at('led', s)}/>` : '') + val(0, -h - 44);
}
function vision(el, s, a) {
  const h = (a ? a.bw : 40) / 2;
  return `<rect class="fov" x="-15" y="${f(-h)}" width="30" height="${f(2 * h)}" fill="#00e5ff"${at('fov', s)}/>` +
    `<path d="M-15,${f(-h)} L-6,${f(-h - 16)} M15,${f(-h)} L6,${f(-h - 16)}" stroke="#00acc1" stroke-width="1" stroke-dasharray="2 2"/>` +
    R(-15, -h - 36, 30, 20, '#37474f', 4, S(1.5)) + `<circle cx="0" cy="${f(-h - 16)}" r="6.5" fill="#263238" stroke="#90a4ae" stroke-width="2"/>` +
    `<circle cx="0" cy="${f(-h - 16)}" r="2.8" fill="#4fc3f7"/>` +
    `<circle class="vres" cx="10" cy="${f(-h - 30)}" r="3.6" ${S(1.2)}${at('vres', s)}/>` + R(-11, -h - 33, 12, 5, '#90a4ae', 1);
}
/* a machine the user builds: body, tool and motion from the properties */
function mtool(el, y0) {
  switch (el.tool) {
    case 'nozzle': return `<path d="M-6,${f(y0 - 12)} H6 L2,${f(y0)} H-2 Z" fill="#78909c" ${S(1.5)}/>` + `<rect class="stream" x="-1.6" y="${f(y0)}" width="3.2" height="14" rx="1.6" fill="#4fc3f7"${at('stream', {})}/>`;
    case 'pin': return R(-2.5, y0 - 14, 5, 14, '#455a64', 1, S(1.2));
    case 'stamp': return R(-12, y0 - 10, 24, 8, '#5d4037', 2, S(1.5)) + R(-10, y0 - 3, 20, 3, '#e53935', 1);
    case 'gripper': return R(-12, y0 - 10, 24, 5, '#37474f', 1.5, S(1.2)) + R(-12, y0 - 6, 4, 8, '#607d8b', 1, S(1)) + R(8, y0 - 6, 4, 8, '#607d8b', 1, S(1));
    default: return R(-10, y0 - 8, 20, 8, '#37474f', 2, S(2)) + R(-7, y0 - 1, 14, 2, '#ffca28');
  }
}
function machine(el, s, a) {
  const col = el.color || '#00897b', st = Object.assign({ mstroke: el.stroke || 17 }, s);
  const name = esc(String(el.label || '').slice(0, 12));
  const ind = (x, y) => `<circle class="ind" cx="${f(x)}" cy="${f(y)}" r="3" ${S(1)}${at('ind', st)}/>`;
  if (el.move === 'across') {
    const h = (a ? a.bw : 40) / 2, m = el.side === 'L' ? -1 : 1, tw = el.tool === 'pin' ? 8 : 30;
    return `<g transform="scale(1,${m})">` + R(-17, h + 16, 34, 30, col, 4, S(2)) + R(-17, h + 40, 34, 6, '#37474f', 0, 'opacity=".35"') + ind(11, h + 23) +
      `<g class="mpush"${at('mpush', st)}>${R(-2.5, h + 4, 5, 16, '#eceff1', 0, S(1.5))}${R(-tw / 2, h + 1, tw, el.tool === 'ram' ? 9 : 6, el.tool === 'stamp' ? '#5d4037' : '#ff6f00', 2, S(2))}</g></g>` +
      upright(0, m * (h + 33), a, `<text x="0" y="3" text-anchor="middle" font-family="Arial, sans-serif" font-size="7.5" font-weight="700" fill="#fff">${name}</text>`);
  }
  if (el.move === 'work') {
    return R(-32, -64, 64, 86, col, 7, S(2)) + R(-26, -50, 52, 60, '#0d1b2a', 4, 'opacity=".28"') +
      `<rect class="mglow" x="-26" y="-50" width="52" height="60" rx="4" fill="#ff9100"${at('mglow', st)}/>` +
      `<path d="M-14,-40 q4,-6 0,-12 M0,-40 q4,-6 0,-12 M14,-40 q4,-6 0,-12" fill="none" stroke="#ffe0b2" stroke-width="2" opacity=".8"/>` +
      ind(24, -57) + `<text x="-2" y="-54" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="#fff">${name}</text>`;
  }
  const stk = el.move === 'turn' ? 0 : (el.stroke || 17), yEnd = -24, y0 = yEnd - stk, top = y0 - 62;
  let m = '';
  if (el.body === 'portal') m += R(-38, top, 10, 22 - top, col, 3, S(2)) + R(28, top, 10, 22 - top, col, 3, S(2)) + R(-42, top - 4, 84, 13, col, 4, S(2)) + ind(33, top + 14);
  else if (el.body === 'box') m += R(20, top + 20, 12, 2 - top, col, 3, S(2)) + R(14, 18, 24, 8, '#78909c', 2, S(1.5)) + R(-22, top - 4, 54, 34, col, 6, S(2)) + ind(24, top + 4);
  else m += R(20, top, 12, 22 - top, col, 3, S(2)) + R(14, 18, 24, 8, '#78909c', 2, S(1.5)) + R(-14, top + 4, 52, 12, col, 4, S(2)) + ind(26, top + 26);
  m += `<text x="${el.body === 'box' ? 5 : el.body === 'portal' ? 0 : 12}" y="${f(top + (el.body === 'box' ? 16 : el.body === 'portal' ? 6 : 13))}" text-anchor="middle" font-family="Arial, sans-serif" font-size="7.5" font-weight="700" fill="#fff">${name}</text>`;
  if (el.move === 'turn') {
    m += R(-12, top + 16, 24, 20, '#455a64', 3, S(1.5)) +
      `<g transform="translate(0,${f(top + 26)})"><g class="mrot"${at('mrot', st)}><circle r="6.5" fill="#ffca28" ${S(1.2)}/>${R(-1.5, -9, 3, 18, '#ffca28', 1, S(1))}${R(-9, -1.5, 18, 3, '#ffca28', 1, S(1))}<circle r="2" fill="#5d4037"/></g></g>` +
      R(-2.5, top + 36, 5, yEnd - 8 - (top + 36), '#cfd8dc', 0, S(1.2)) + R(-8, yEnd - 8, 16, 7, '#37474f', 2, S(1.5));
    return m;
  }
  m += R(-11, top + 16, 22, 24, '#b0bec5', 4, S(2));
  m += `<g class="mtool"${at('mtool', st)}>${R(-3, top + 40, 6, y0 - 8 - (top + 40), '#eceff1', 0, S(1.5))}${mtool(el, y0)}</g>`;
  return m;
}
/* machine kit: a frame with up to three axes (X along the beam, Y drawn slanted into the depth, Z up/down)
   and a motor with a tool at the end of Z. Lamps X / Y / Z / M on the carriage light while that part moves. */
function rtool(el, ty) {
  const t = el.tool || 'mixer';
  if (t === 'mixer') return `<g transform="translate(0,${f(ty)})"><g class="rgpad"${at('rgpad', {})}>${R(-17, -3, 34, 6, '#90a4ae', 2, S(1.2))}</g></g>` +
    `<g transform="translate(0,${f(ty - 14)})"><g class="rgpad"${at('rgpad', {})}>${R(-12, -2.5, 24, 5, '#90a4ae', 2, S(1.2))}</g></g>`;
  if (t === 'cutter') { let teeth = ''; for (let k = 0; k < 8; k++) teeth += `<path d="M0,-15 L3,-11 H-3 Z" fill="#b0bec5" transform="rotate(${k * 45})"/>`; return `<g transform="translate(0,${f(ty)})"><g class="rgrot"${at('rgrot', {})}><circle r="12" fill="#cfd8dc" ${S(1.3)}/>${teeth}<circle r="3" fill="#455a64"/></g></g>`; }
  if (t === 'drill') return `<path d="M-4,${f(ty - 14)} H4 V${f(ty)} L0,${f(ty + 8)} L-4,${f(ty)} Z" fill="#b0bec5" ${S(1.2)}/>` + `<g transform="translate(0,${f(ty - 5)})"><g class="rgpad"${at('rgpad', {})}>${R(-4, -1, 8, 2, '#455a64')}</g></g>`;
  if (t === 'fan') return `<g transform="translate(0,${f(ty)})"><g class="rgpad"${at('rgpad', {})}><ellipse rx="18" ry="3.5" fill="#64b5f6" ${S(1.2)}/></g><circle r="3" fill="#37474f"/></g>`;
  if (t === 'gripper') return R(-12, ty - 6, 24, 5, '#37474f', 1.5, S(1.2)) + R(-12, ty - 2, 4, 10, '#607d8b', 1, S(1)) + R(8, ty - 2, 4, 10, '#607d8b', 1, S(1));
  return '';
}
function rig(el, s) {
  const col = el.color || '#3949ab', xL = el.x_on ? (el.xLen || 120) : 0, yL = el.y_on ? (el.yLen || 40) : 0, zL = el.z_on ? (el.zLen || 50) : 0;
  const top = -(zL + 74), half = xL / 2 + 46, st = Object.assign({ xL, yL, zL }, s), name = esc(String(el.label || '').slice(0, 14));
  let m = '';
  /* what stands under the tool */
  if (el.body === 'tank') m += R(xL / 2 - 38, 6, 76, 64, '#cfd8dc', 12, S(2)) + R(xL / 2 - 34, 26, 68, 40, '#4fc3f7', 9, 'opacity=".55"');
  else if (el.body === 'table') m += R(-xL / 2 - 40, 50, xL + 80, 10, '#8d6e63', 2, S(1.8)) + R(-xL / 2 - 36, 60, 6, 12, '#5d4037') + R(xL / 2 + 30, 60, 6, 12, '#5d4037');
  /* frame: two posts and a beam; the carriage runs on the beam */
  m += R(-half - 4, top - 2, 10, 74 - top, col, 3, S(2)) + R(half - 6, top - 2, 10, 74 - top, col, 3, S(2)) + R(-half - 8, top - 10, 2 * half + 8, 12, col, 4, S(2));
  m += R(-half - 12, 70, 18, 6, '#455a64', 2) + R(half - 10, 70, 18, 6, '#455a64', 2);
  m += `<text x="0" y="${f(top - 1)}" text-anchor="middle" font-family="Arial, sans-serif" font-size="7.5" font-weight="700" fill="#fff">${name}</text>`;
  if (yL) m += `<line x1="0" y1="${f(top + 4)}" x2="${f(yL * 0.6)}" y2="${f(top + 4 - yL * 0.35)}" stroke="#90a4ae" stroke-width="3" stroke-dasharray="3 2"/>`;
  let car = R(-17, top - 12, 34, 20, '#eceff1', 3, S(1.8));
  car += `<circle class="rgmx" cx="-10" cy="${f(top - 2)}" r="2.6" ${S(0.8)}${at('rgmx', st)}/>` + `<circle class="rgmy" cx="0" cy="${f(top - 2)}" r="2.6" ${S(0.8)}${at('rgmy', st)}/>` + `<circle class="rgmz" cx="10" cy="${f(top - 2)}" r="2.6" ${S(0.8)}${at('rgmz', st)}/>`;
  car += R(-3.5, top + 8, 7, zL + 12, '#b0bec5', 1, S(1));
  let head = '';
  if (el.m_on !== false) {
    head += `<rect class="rgmot" x="-13" y="${f(top + 14)}" width="26" height="22" rx="3" ${S(1.8)}${at('rgmot', st)}/>` + R(-9, top + 18, 18, 3, '#263238', 0, 'opacity=".35"');
    head += R(-2.5, top + 36, 5, 26, '#cfd8dc', 0, S(1.2)) + rtool(el, top + 66);
  } else head += R(-10, top + 14, 20, 12, '#78909c', 3, S(1.5)) + rtool(el, top + 32);
  car += `<g class="rgz"${at('rgz', st)}>${head}</g>`;
  m += `<g class="rgcar"${at('rgcar', st)}>${car}</g>`;
  return m;
}
/* operator devices: build your own control panel */
function button(el, s) {
  const c = PB.LAMPC[el.color] || PB.LAMPC.green;
  return R(-18, -18, 36, 36, '#cfd8dc', 6, S(1.5)) + `<circle r="13.5" fill="#78909c" ${S(1.5)}/>` +
    (el.lamp ? `<circle class="plamp" r="12" fill="none" stroke-width="3"${at('plamp', s)}/>` : '') +
    `<circle data-btn="B" class="pbtn" r="9.5" fill="${c}" ${S(2)}${at('pbtn', s)}/>` +
    `<text x="0" y="29" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="${OL}">${esc(String(el.label || '').slice(0, 10))}</text>` +
    (el.act === 'latch' ? `<text x="0" y="-21" text-anchor="middle" font-family="Arial, sans-serif" font-size="6.5" fill="#546e7a">LATCH</text>` : '');
}
function selector(el, s) {
  const L = String(el.labels || 'MAN|AUTO').split('|').map((x) => x.trim()).slice(0, 4), n = Math.max(2, L.length);
  let m = R(-30, -30, 60, 58, '#cfd8dc', 6, S(1.5)) + `<circle cy="4" r="14" fill="#263238" ${S(1.5)}/>`;
  L.forEach((t, k) => {
    const r = (-45 + k * 90 / (n - 1) - 90) * Math.PI / 180;
    m += `<text x="${f(Math.cos(r) * 22)}" y="${f(4 + Math.sin(r) * 22 + 2)}" text-anchor="middle" font-family="Arial, sans-serif" font-size="6.5" font-weight="700" fill="${OL}">${esc(t.slice(0, 6))}</text>`;
  });
  return m + `<g transform="translate(0,4)"><g data-btn="S" class="sknob"${at('sknob', s)}>` + (el.key
    ? `<circle r="9" fill="#b0bec5" ${S(1.5)}/>${R(-1.5, -12, 3, 13, '#ffd54f', 1, S(1))}${R(-4.5, -16, 9, 6, '#ffd54f', 2, S(1))}`
    : `${R(-4.5, -13, 9, 26, '#eceff1', 3, S(1.5))}${R(-1.3, -12, 2.6, 7, '#e53935')}`) + '</g></g>';
}
function estop(el, s) {
  return R(-22, -22, 44, 44, '#fdd835', 6, S(1.5)) + `<circle r="16" fill="#ffeb3b" ${S(1.5)}/>` +
    `<circle data-btn="EStop" class="bE" r="11.5" ${S(2)}${at('bE', s)}/>` +
    `<text x="0" y="32" text-anchor="middle" font-family="Arial, sans-serif" font-size="7.5" font-weight="700" fill="${OL}">E-STOP</text>`;
}
function lamp(el, s) {
  return `<circle class="pglow" r="17" fill="${PB.LAMPC[el.color] || '#00e676'}"${at('pglow', s)}/>` + `<circle r="13" fill="#78909c" ${S(1.5)}/>` +
    `<circle class="plens" r="9.5" ${S(2)}${at('plens', s)}/>` + `<circle cx="-3" cy="-3" r="2.5" fill="#fff" opacity=".5"/>` +
    `<text x="0" y="27" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="${OL}">${esc(String(el.label || '').slice(0, 10))}</text>`;
}
function pot(el, s) {
  let ticks = '';
  for (let k = 0; k <= 10; k++) { const r = (-135 + 27 * k - 90) * Math.PI / 180; ticks += `M${f(Math.cos(r) * 14)},${f(Math.sin(r) * 14)} L${f(Math.cos(r) * 17)},${f(Math.sin(r) * 17)} `; }
  return R(-30, -32, 60, 64, '#cfd8dc', 6, S(1.5)) +
    `<text x="0" y="-22" text-anchor="middle" font-family="Arial, sans-serif" font-size="7.5" font-weight="700" fill="${OL}">${esc(String(el.label || '').slice(0, 10))}</text>` +
    `<path d="${ticks}" stroke="${OL}" stroke-width="1.2"/>` +
    `<g class="pknob"${at('pknob', s)}><circle r="11" fill="#37474f" ${S(2)}/>${R(-1.5, -11, 3, 7, '#fff', 1)}</g>` +
    `<g data-btn="P-">${R(-28, 14, 15, 15, '#eceff1', 3, S(1.2))}<text x="-20.5" y="25.5" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" font-weight="700" fill="${OL}">−</text></g>` +
    `<g data-btn="P+">${R(13, 14, 15, 15, '#eceff1', 3, S(1.2))}<text x="20.5" y="25.5" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" font-weight="700" fill="${OL}">+</text></g>` +
    `<text class="pval" x="0" y="26" text-anchor="middle" font-family="Arial, sans-serif" font-size="7.5" font-weight="700" fill="${OL}">${txt('pval', s)}</text>`;
}
/* displays: a number (counter, temperature, pressure, flow ...), a text, an alarm */
function display(el, s) {
  const lab = `<text x="0" y="-30" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="${OL}">${esc(String(el.label || '').slice(0, 16))}</text>`;
  if (el.style === 'gauge') {
    let ticks = '';
    for (let k = 0; k <= 8; k++) { const r = (-120 + 30 * k - 90) * Math.PI / 180; ticks += `M${f(Math.cos(r) * 18)},${f(Math.sin(r) * 18)} L${f(Math.cos(r) * 23)},${f(Math.sin(r) * 23)} `; }
    return lab + `<circle r="26" fill="#fff" ${S(2)}/>` + `<path d="${ticks}" stroke="${OL}" stroke-width="1.3"/>` +
      `<path d="M${f(Math.cos(30 * Math.PI / 180) * 21)},${f(-Math.sin(30 * Math.PI / 180) * 21)} A21,21 0 0 1 ${f(Math.cos(-30 * Math.PI / 180) * 21)},${f(-Math.sin(-30 * Math.PI / 180) * 21)}" fill="none" stroke="#e53935" stroke-width="3" opacity=".7"/>` +
      `<g class="dneedle"${at('dneedle', s)}><path d="M-2,0 L0,-21 L2,0 Z" fill="#e53935"/></g><circle r="3" fill="${OL}"/>` +
      `<text class="dnum2" x="0" y="15" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700"${at('dnum2', s)}>${esc(DY.dnum2(s)._text)}</text>`;
  }
  if (el.style === 'bar') {
    return lab.replace('y="-30"', 'y="-36"') + R(-12, -30, 24, 60, '#fff', 3, S(2)) + `<rect class="dbar" x="-9" width="18" rx="2"${at('dbar', s)}/>` +
      `<text class="dnum2" x="16" y="4" font-family="Arial, sans-serif" font-size="8" font-weight="700"${at('dnum2', s)}>${esc(DY.dnum2(s)._text)}</text>`;
  }
  return lab.replace('y="-30"', 'y="-21"') + R(-42, -16, 84, 30, '#263238', 4, S(2)) + R(-38, -12, 76, 22, '#0b1d14', 2) +
    `<text class="dnum" x="34" y="4" text-anchor="end" font-family="Consolas, monospace" font-size="13" font-weight="700"${at('dnum', s)}>${esc(DY.dnum(s)._text)}</text>`;
}
function textdisp(el, s) {
  return `<text x="0" y="-19" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="${OL}">${esc(String(el.label || '').slice(0, 16))}</text>` +
    R(-62, -14, 124, 28, '#263238', 4, S(2)) + R(-58, -10, 116, 20, '#1a1300', 2) +
    `<text class="tmsg" x="0" y="4" text-anchor="middle" font-family="Consolas, monospace" font-size="10" font-weight="700" fill="#ffca28">${txt('tmsg', s)}</text>`;
}
function alarm(el, s) {
  return `<path d="M-52,-14 l-6,-6 M-40,-14 l6,-6 M-46,-18 v-7" stroke="#ff1744" stroke-width="2" opacity=".6"/>` +
    R(-56, 4, 20, 8, '#37474f', 2, S(1.2)) + `<path class="abeacon" d="M-55,5 V-6 A9,9 0 0 1 -37,-6 V5 Z" ${S(1.8)}${at('abeacon', s)}/>` +
    `<rect class="abanner" x="-30" y="-12" width="96" height="24" rx="4" ${S(1.8)}${at('abanner', s)}/>` +
    `<text x="18" y="4" text-anchor="middle" font-family="Arial, sans-serif" font-size="8.5" font-weight="700" fill="${OL}">${esc(String(el.text || '').slice(0, 20))}</text>` +
    `<g data-btn="Ack"><circle cx="80" cy="0" r="10" fill="#1e88e5" ${S(1.8)}/><text x="80" y="3" text-anchor="middle" font-family="Arial, sans-serif" font-size="6.5" font-weight="700" fill="#fff">ACK</text></g>`;
}
const TXL = { temp: 'TT', press: 'PT', flow: 'FT', level: 'LT' };
function tx(el, s, a) {
  const num = (String(el.id).match(/\d+$/) || [''])[0];
  let line = '';
  if (a && a.tgt) line = `<line x1="0" y1="0" x2="${f(a.tgt.x - el.x)}" y2="${f(a.tgt.y - el.y)}" stroke="#546e7a" stroke-width="1.2" stroke-dasharray="4 3"/>`;
  return line + `<circle r="14" fill="#fff" ${S(1.8)}/>` +
    `<text x="0" y="-1" text-anchor="middle" font-family="Arial, sans-serif" font-size="9" font-weight="700" fill="${OL}">${TXL[el.meas] || 'TT'}</text>` +
    `<text x="0" y="9" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" fill="${OL}">${esc(num)}</text>` +
    R(16, -9, 56, 18, '#263238', 3, S(1.2)) +
    `<text class="txv" x="68" y="4" text-anchor="end" font-family="Consolas, monospace" font-size="9" font-weight="700" fill="#69f0ae">${txt('txv', s)}</text>`;
}
function scale(el, s, a) {
  const h = (a ? a.bw : 40) / 2, L = el.len || 50;
  return R(-L / 2, -h - 5, L, 2 * h + 10, 'none', 4, `stroke="#6a1b9a" stroke-width="2" stroke-dasharray="5 3"`) +
    R(-L / 2 + 3, h + 5, L - 6, 6, '#ce93d8', 2, S(1.2)) +
    `<circle class="led" cx="${f(L / 2 - 4)}" cy="${f(-h - 10)}" r="2.2"${at('led', s)}/>` +
    upright(0, -h - 22, a, R(-27, -9, 54, 18, '#263238', 3, S(1.5)) +
      `<text class="wt" x="0" y="4" text-anchor="middle" font-family="Consolas, monospace" font-size="10" font-weight="700" fill="#69f0ae">${esc(DY.wt(s)._text)}</text>`);
}
function gate(el, s, a, off) {
  const h = (a ? a.bw : 40) / 2;
  return `<g class="gate"${at('gate', s)}>${R(off - 2.5, -h - 4, 5, a ? a.bw + 8 : 48, '#ff3d00', 2, S(1.5))}</g>`;
}
function src() {
  return R(-26, -46, 52, 58, '#1e88e5', 6, S(2)) + R(-20, -40, 40, 14, '#bbdefb', 3, S(1.5)) + R(-16, -8, 32, 20, '#0d1b2a', 3) +
    `<path d="M-7,-36 L0,-29 L7,-36" fill="none" stroke="${OL}" stroke-width="2.5" stroke-linecap="round"/>`;
}
function sink(el, s) {
  return R(-24, -30, 48, 44, '#455a64', 6, S(2)) + R(-17, -22, 34, 26, '#0d1b2a', 3) +
    `<path d="M-6,-14 L0,-7 L6,-14" fill="none" stroke="#69f0ae" stroke-width="2.5" stroke-linecap="round"/>` +
    `<text class="cnt" x="0" y="10" text-anchor="middle" font-family="Arial, sans-serif" font-size="9" font-weight="700" fill="#cfd8dc">${txt('cnt', s)}</text>`;
}
const column = (x, c1, c2, top) => R(x, top, 12, 22 - top, c1, 3, S(2)) + R(x - 6, 18, 24, 8, '#78909c', 2, S(1.5)) + `<circle class="ind" cx="${x + 6}" cy="${top + 10}" r="3" ${S(1)}/>`;
function filler(el, s) {
  const liq = (el.tankColor) || '#4fc3f7';
  return column(26, '#1565c0', '', -96).replace('class="ind"', `class="ind"${at('ind', s)}`) +
    R(-14, -72, 56, 12, '#1e88e5', 4, S(2)) + R(-16, -104, 36, 30, '#e1f5fe', 8, S(2)) + R(-14, -92, 32, 16, liq, 5, 'opacity=".9"') +
    R(-4, -60, 8, 20, '#b0bec5', 0, S(1.5)) + `<path d="M-4,-40 L0,-33 L4,-40 Z" fill="#78909c" ${S(1.5)}/>` +
    `<rect class="stream" x="-1.6" y="-33" width="3.2" height="20" rx="1.6" fill="${liq}"${at('stream', s)}/>`;
}
function doser(el, s) {
  return column(26, '#ef6c00', '', -96).replace('class="ind"', `class="ind"${at('ind', s)}`) +
    R(-14, -76, 56, 10, '#fb8c00', 4, S(2)) + `<path d="M-22,-106 H22 L7,-78 H-7 Z" fill="#ffca28" ${S(2)}/>` +
    `<circle cx="-8" cy="-98" r="3" fill="#8d6e63"/><circle cx="2" cy="-100" r="3" fill="#a1887f"/><circle cx="10" cy="-97" r="3" fill="#8d6e63"/>` +
    R(-5, -66, 10, 26, '#b0bec5', 2, S(1.5)) +
    `<g class="stream"${at('stream', s)}><circle cx="0" cy="-34" r="2.4" fill="#8d6e63"/><circle cx="-2" cy="-27" r="2.2" fill="#a1887f"/><circle cx="1.5" cy="-20" r="2.2" fill="#8d6e63"/><circle cx="-1" cy="-14" r="2" fill="#a1887f"/></g>`;
}
function capper(el, s) {
  return column(26, '#c62828', '', -104).replace('class="ind"', `class="ind"${at('ind', s)}`) +
    R(-14, -98, 52, 12, '#e53935', 4, S(2)) + R(-12, -88, 24, 22, '#b0bec5', 4, S(2)) +
    `<g class="ram"${at('ram', s)}>${R(-3, -68, 6, 22, '#eceff1', 0, S(1.5))}${R(-10, -49, 20, 8, '#37474f', 2, S(2))}${R(-7, -42, 14, 2, '#ffca28')}</g>`;
}
function labeler(el, s) {
  return R(-50, -82, 12, 104, '#2e7d32', 3, S(2)) + R(-56, 18, 24, 8, '#78909c', 2, S(1.5)) +
    `<circle class="ind" cx="-44" cy="-72" r="3" ${S(1)}${at('ind', s)}/>` + R(-40, -58, 22, 8, '#43a047', 3, S(1.5)) +
    `<path d="M-30,-38 Q-24,-20 -14,-6" fill="none" stroke="#fff" stroke-width="3.5"/><path d="M-30,-38 Q-24,-20 -14,-6" fill="none" stroke="${OL}" stroke-width="1" opacity=".4"/>` +
    R(-17, -10, 5, 18, '#66bb6a', 1.5, S(1.5)) +
    `<g transform="translate(-30,-50)"><g class="roll"${at('roll', s)}><circle r="12" fill="#fff" ${S(2)}/><circle r="4" fill="#a5d6a7" ${S(1.2)}/><path d="M0,-11 V-5 M9.5,5.5 L4.3,2.5 M-9.5,5.5 L-4.3,2.5" stroke="#2e7d32" stroke-width="2"/></g></g>`;
}
function palletizer(el, s) {
  return R(-56, -126, 10, 150, '#fbc02d', 2, S(2)) + R(46, -126, 10, 150, '#fbc02d', 2, S(2)) + R(-58, -132, 116, 12, '#f9a825', 3, S(2)) +
    `<circle class="ind" cx="51" cy="-110" r="3" ${S(1)}${at('ind', s)}/>` + R(-12, -128, 24, 10, '#37474f', 2) +
    `<g class="grip"${at('grip', s)}>${R(-3, -118, 6, 46, '#90a4ae', 0, S(1.5))}${R(-16, -74, 32, 6, '#37474f', 2, S(1.5))}` +
    `<g class="stream"${at('stream', s)}>${R(-11, -68, 22, 12, '#d9a066', 1, S(1.5))}</g></g>`;
}
function wrapper(el, s) {
  return R(44, -104, 12, 128, '#6a1b9a', 3, S(2)) + R(38, 22, 26, 8, '#78909c', 2, S(1.5)) + R(-42, -100, 98, 10, '#8e24aa', 4, S(2)) +
    `<circle class="ind" cx="50" cy="-80" r="3" ${S(1)}${at('ind', s)}/>` +
    `<g class="film"${at('film', s)}>${R(-4, -90, 8, 58, '#e1f5fe', 3, S(1.5))}<path d="M0,-32 L-8,-6" stroke="#90caf9" stroke-width="2" class="stream"${at('stream', s)}/></g>`;
}
/* pharma and food stations */
function tabcount(el, s) {
  /* vibrating feeder bowl with a counting channel over the product */
  return column(26, '#00838f', '', -96).replace('class="ind"', `class="ind"${at('ind', s)}`) +
    R(-14, -74, 56, 10, '#0097a7', 4, S(2)) + `<path d="M-24,-104 H24 L16,-80 H-16 Z" fill="#e0f7fa" ${S(2)}/>` +
    `<ellipse cx="-9" cy="-96" rx="3.4" ry="2.2" fill="#fff" ${S(1)}/><ellipse cx="0" cy="-99" rx="3.4" ry="2.2" fill="#fff" ${S(1)}/><ellipse cx="9" cy="-95" rx="3.4" ry="2.2" fill="#fff" ${S(1)}/><ellipse cx="-3" cy="-90" rx="3.4" ry="2.2" fill="#fff" ${S(1)}/>` +
    R(-5, -64, 10, 24, '#b2ebf2', 2, S(1.5)) + R(-14, -60, 6, 6, '#263238', 1) + `<circle cx="-11" cy="-57" r="1.6" fill="#ff5252"/>` +
    `<text class="tccnt" x="16" y="-68" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="#fff">${txt('tccnt', s)}</text>` +
    `<g class="stream"${at('stream', s)}><ellipse cx="0" cy="-34" rx="2.6" ry="1.6" fill="#fff" ${S(0.8)}/><ellipse cx="-1" cy="-26" rx="2.6" ry="1.6" fill="#fff" ${S(0.8)}/><ellipse cx="1" cy="-18" rx="2.6" ry="1.6" fill="#fff" ${S(0.8)}/></g>`;
}
function sealer(el, s) {
  /* heated jaws come down on the product: blister foil, tray lid, induction seal */
  return column(28, '#ad1457', '', -100).replace('class="ind"', `class="ind"${at('ind', s)}`) +
    R(-18, -92, 60, 12, '#c2185b', 4, S(2)) + R(-6, -80, 12, 16, '#b0bec5', 0, S(1.5)) +
    `<g class="sjaw"${at('sjaw', s)}>${R(-22, -64, 44, 10, '#ff7043', 2, S(2))}<path d="M-18,-54 H18" stroke="#ffab91" stroke-width="2"/></g>` +
    `<text class="sltemp" x="34" y="-60" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="#ad1457">${txt('sltemp', s)}</text>`;
}
function printer(el, s) {
  /* print head at the side of the belt and the last serial number */
  return R(-48, -70, 12, 92, '#455a64', 3, S(2)) + R(-54, 18, 24, 8, '#78909c', 2, S(1.5)) +
    `<circle class="ind" cx="-42" cy="-60" r="3" ${S(1)}${at('ind', s)}/>` + R(-40, -46, 30, 14, '#37474f', 2, S(1.5)) + R(-14, -42, 6, 6, '#263238', 1) +
    `<path d="M-8,-39 L-2,-36 L-8,-33 Z" fill="#00e5ff" class="stream"${at('stream', s)}/>` +
    R(-38, -84, 56, 13, '#102027', 2, S(1.2)) + `<text class="pser" x="-10" y="-74.5" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="#69f0ae">${txt('pser', s)}</text>`;
}
function metal(el, s, a) {
  /* tunnel over the belt with the aperture; red when it finds a contaminated product */
  const bw = a ? a.bw : 40, h = bw / 2 + 8;
  return R(-16, -h - 10, 32, 2 * h + 20, '#eceff1', 4, S(2)) + R(-12, -h, 24, 2 * h, '#90a4ae', 2, 'opacity=".35"') +
    `<rect class="mdlamp" x="-10" y="${f(-h - 7)}" width="20" height="5" rx="2" ${S(1)}${at('mdlamp', s)}/>` +
    `<text x="0" y="${f(h + 7)}" text-anchor="middle" font-family="Arial, sans-serif" font-size="6" font-weight="700" fill="#37474f">${el.kind === 'xray' ? 'X-RAY' : 'METAL'}</text>`;
}
function pusher(el, s, a) {
  const bw = a ? a.bw : 40, h = bw / 2, m = el.side === 'L' ? -1 : 1, st = Object.assign({ stroke: bw + 14 }, s);
  return `<g transform="scale(1,${m})">` +
    (el.bin !== false ? R(-24, -h - 50, 48, 38, '#455a64', 5, S(2)) + R(-18, -h - 44, 36, 26, '#0d1b2a', 3) : '') +
    R(-12, h + 16, 24, 30, '#fdd835', 4, S(2)) + R(-12, h + 40, 24, 6, '#37474f', 0, 'opacity=".35"') +
    `<g class="paddle"${at('paddle', st)}>${R(-2.5, h + 4, 5, 16, '#eceff1', 0, S(1.5))}${R(-15, h + 1, 30, 6, '#ff6f00', 2, S(2))}</g></g>`;
}
function robot(el, s, a) {
  const r = el.reach || 160, st = Object.assign({ tx: r * 0.45, ty: 0, ex: r * 0.2, ey: -r * 0.42, ra: 0 }, s);
  let m = '';
  if (el.mode === 'assemble') {
    const g = PB.robotGeo(el, a);
    m += `<g transform="translate(${f(g.P.x - el.x)},${f(g.P.y - el.y)})">${R(-20, -12, 40, 24, '#cfd8dc', 4, S(1.5))}`;
    for (const x of [-11, 0, 11]) m += `<circle cx="${x}" cy="0" r="4.5" fill="#fbc02d" ${S(1.2)}/>`;
    m += '</g>';
  }
  m += R(-22, -22, 44, 44, '#607d8b', 7, S(2)) + `<circle r="16" fill="#37474f" ${S(2)}/>`;
  if (st.carry) m += `<g transform="translate(${f(st.tx)},${f(st.ty)})">${st.carry === 'part' ? `<circle r="6" fill="#fbc02d" ${S(1.5)}/>` : prod(st.carry, st.cst == null ? 3 : st.cst, false, 'rbc' + (++uidN))}</g>`;
  m += `<line class="rb1" x1="0" y1="0"${at('rb1', st)} stroke="${OL}" stroke-width="17" stroke-linecap="round"/>`;
  m += `<line class="rb1c" x1="0" y1="0"${at('rb1c', st)} stroke="#ff8f00" stroke-width="12" stroke-linecap="round"/>`;
  m += `<line class="rb2"${at('rb2', st)} stroke="${OL}" stroke-width="14" stroke-linecap="round"/>`;
  m += `<line class="rb2c"${at('rb2c', st)} stroke="#ffb300" stroke-width="9" stroke-linecap="round"/>`;
  m += `<circle class="rbj" r="7" fill="#37474f" ${S(1.5)}${at('rbj', st)}/>`;
  m += `<g class="rbw"${at('rbw', st)}>${R(-5, -11, 11, 22, '#455a64', 3, S(1.5))}` +
    `<g class="rbfa"${at('rbfa', st)}>${R(5, -10, 11, 4, '#90a4ae', 1, S(1.2))}</g><g class="rbfb"${at('rbfb', st)}>${R(5, 6, 11, 4, '#90a4ae', 1, S(1.2))}</g>` +
    `<circle class="rpart" cx="12" cy="0" r="6" fill="#fbc02d" ${S(1.5)}${at('rpart', st)}/></g>`;
  return m + `<circle r="7" fill="#eceff1" ${S(1.5)}/>`;
}
function fan(el, s) {
  const z = el.size || 1;
  let bl = '';
  for (let i = 0; i < 4; i++) bl += `<ellipse cx="0" cy="-9.5" rx="6" ry="10" transform="rotate(${i * 90})" fill="#42a5f5" ${S(1.5)}/>`;
  return `<g transform="scale(${z})">` + R(-4, 18, 8, 16, '#78909c', 0, S(1.5)) + R(-16, 32, 32, 6, '#546e7a', 3, S(1.5)) +
    `<circle r="24" fill="#eceff1" ${S(2.5)}/><circle r="20.5" fill="#cfd8dc"/><g class="blades"${at('blades', s)}>${bl}</g><circle r="5" fill="${OL}"/>` +
    `<circle r="24" fill="none" stroke="${OL}" stroke-width="1" stroke-dasharray="2 3" opacity=".35"/></g>`;
}
/* motor with drive: drive cabinet on the left (display, status LED), cable, motor with fins, shaft and a tool */
function dtool(el, s) {
  const t = el.tool || 'fan';
  if (t === 'none') return '';
  let g = '';
  if (t === 'fan') for (let i = 0; i < 4; i++) g += `<ellipse cx="0" cy="-8" rx="5" ry="9" transform="rotate(${i * 90})" fill="#42a5f5" ${S(1.2)}/>`;
  else if (t === 'mixer') g = `<path d="M0,-18 L10,-4 L0,0 L-10,4 L0,18 L4,4 L0,0 L-4,-4 Z" fill="#78909c" ${S(1.2)}/>`;
  else if (t === 'disc') { g = `<circle r="17" fill="#cfd8dc" ${S(1.5)}/>`; for (let i = 0; i < 12; i++) g += `<path d="M0,-17 L3,-21 L-1,-17 Z" transform="rotate(${i * 30})" fill="#78909c"/>`; }
  else if (t === 'pulley') g = `<circle r="15" fill="#90a4ae" ${S(1.5)}/><circle r="10" fill="#cfd8dc" ${S(1)}/>` + R(-1.5, -15, 3, 8, OL);
  return `<g transform="translate(54,0)"><g class="mrot"${at('mrot', s)}>${g}</g><circle r="3" fill="${OL}"/></g>`;
}
function drive(el, s) {
  const vfd = el.drive !== 'dol';
  const box = R(-74, -26, 30, 50, vfd ? '#37474f' : '#546e7a', 3, S(1.5)) +
    (vfd ? R(-70, -21, 22, 11, '#102027', 1) + `<text class="dscr" x="-49.5" y="-12.5" text-anchor="end" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="#69f0ae">${txt('dscr', s)}</text>`
      : R(-68, -20, 18, 8, '#263238', 1) + `<text x="-59" y="-13.5" text-anchor="middle" font-family="Arial, sans-serif" font-size="5.5" font-weight="700" fill="#fff">DOL</text>`) +
    `<circle class="dled" cx="-59" cy="2" r="4" ${S(1)}${at('dled', s)}/>` + R(-68, 10, 18, 3, '#90a4ae', 1) + R(-68, 15, 18, 3, '#90a4ae', 1);
  const cable = `<path d="M-44,12 C-36,12 -36,8 -30,8" fill="none" stroke="#212121" stroke-width="2.5"/>`;
  let fins = ''; for (let k = 0; k < 6; k++) fins += R(-20 + k * 6, -17, 2.5, 34, '#78909c');
  const motor = R(-30, -15, 10, 30, '#90a4ae', 2, S(1.5)) + `<rect class="dhot" x="-20" y="-15" width="34" height="30" rx="2" ${S(1.8)}${at('dhot', s)}/>` + fins +
    R(-8, -22, 14, 7, '#78909c', 1, S(1.2)) + R(14, -11, 6, 22, '#90a4ae', 1, S(1.5)) + R(20, -2.5, 34, 5, '#b0bec5', 1, S(1.2));
  const lbl = `<text x="-12" y="34" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="#37474f">${esc(el.label || '')}</text>`;
  const mon = el.mon !== false ? `<text class="dmon" x="-12" y="-28" text-anchor="middle" font-family="Arial, sans-serif" font-size="6.5" fill="#455a64">${txt('dmon', s)}</text>` : '';
  return `<g transform="scale(${f(el.size || 1.5)})">${box + cable + motor + dtool(el, s) + lbl + mon}</g>`;
}
/* AI maintenance agent: a small box with the health of the motor it watches */
function ai(el, s) {
  return R(-34, -22, 68, 44, '#311b92', 6, S(1.8)) + `<circle cx="-20" cy="-6" r="7" fill="none" stroke="#b388ff" stroke-width="2"/><path d="M-24,-6 h3 l2,-4 l3,8 l2,-4 h3" fill="none" stroke="#b388ff" stroke-width="1.6"/>` +
    `<text x="6" y="-7" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="#fff">AI</text>` +
    `<rect class="aihb" x="-26" y="6" width="52" height="6" rx="3" ${at('aihb', s)}/>` +
    `<text class="aiht" x="0" y="19" text-anchor="middle" font-family="Arial, sans-serif" font-size="7" fill="#d1c4e9">${txt('aiht', s)}</text>` +
    `<text x="0" y="34" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="#37474f">${esc(el.label || '')}${el.target ? ' → ' + esc(el.target) : ''}</text>` +
    `<text class="aimsg" x="0" y="45" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700"${at('aimsg', s)}>${txt('aimsg', s)}</text>`;
}
/* servo axis: servo motor on the left, rail of the axis length, carriage at the actual position */
function axis(el, s) {
  const L = (el.len || 400) / PB.MM, st = Object.assign({ axL: L }, s);
  return R(-44, -16, 36, 32, '#37474f', 3, S(1.8)) + `<circle class="axled" cx="-26" cy="-6" r="4.5" ${S(1.2)}${at('axled', st)}/>` +
    `<text x="-26" y="10" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="#fff">SERVO</text>` +
    R(-8, -10, 10, 20, '#90a4ae', 1, S(1.5)) + R(0, -9, L, 18, '#b0bec5', 3, S(1.8)) + R(0, -2, L, 4, '#78909c', 1) +
    R(L, -13, 8, 26, '#78909c', 2, S(1.5)) +
    `<g class="axcar"${at('axcar', st)}>${R(-18, -20, 36, 40, '#1e88e5', 4, S(2))}${R(-12, -15, 24, 8, '#90caf9', 2)}</g>` +
    `<text class="axpos" x="${f(L / 2)}" y="36" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" font-weight="700" fill="#37474f">${txt('axpos', st)}</text>` +
    `<text x="${f(L / 2)}" y="-26" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" font-weight="700" fill="#37474f">${esc(el.label || '')}</text>`;
}
function light(el, s) {
  return R(-10, 40, 20, 6, '#546e7a', 2, S(1.5)) + R(-2.5, 16, 5, 24, '#90a4ae', 0, S(1.2)) + R(-10, 4, 20, 12, '#37474f', 2, S(1.5)) +
    `<rect class="lr" x="-9" y="-38" width="18" height="14" rx="3" ${S(1.5)}${at('lr', s)}/>` +
    `<rect class="ly" x="-9" y="-24" width="18" height="14" rx="3" ${S(1.5)}${at('ly', s)}/>` +
    `<rect class="lg" x="-9" y="-10" width="18" height="14" rx="3" ${S(1.5)}${at('lg', s)}/>` + R(-10, -43, 20, 6, '#37474f', 2, S(1.5)) +
    R(-6, -36, 3, 9, '#fff', 1.5, 'opacity=".35"') + R(-6, -22, 3, 9, '#fff', 1.5, 'opacity=".35"') + R(-6, -8, 3, 9, '#fff', 1.5, 'opacity=".35"');
}
function panel(el, s) {
  /* small labels with room between them: other renderers (TIA Portal, TwinCAT) draw Arial a little wider */
  const t = (x, l) => `<text x="${x}" y="25" text-anchor="middle" font-family="Arial, sans-serif" font-size="5.6" font-weight="700" fill="${OL}">${l}</text>`;
  return R(-40, -30, 80, 62, '#cfd8dc', 6, S(2)) + R(-40, -30, 80, 13, '#546e7a', 6) + R(-40, -22, 80, 5, '#546e7a') +
    `<text x="0" y="-21" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="#fff">${esc(el.id)}</text>` +
    `<circle data-btn="Start" class="bS" cx="-22" cy="4" r="9" ${S(2)}${at('bS', s)}/>` + t(-23, 'START') +
    `<circle data-btn="Stop" class="bP" cx="0" cy="4" r="9" ${S(2)}${at('bP', s)}/>` + t(0, 'STOP') +
    `<circle cx="22" cy="4" r="12" fill="#fdd835" ${S(1.5)}/><circle data-btn="EStop" class="bE" cx="22" cy="4" r="8" ${S(2)}${at('bE', s)}/>` + t(24, 'E-STOP');
}
function tank(el, s) {
  const w = el.w || 80, h = el.h || 120, x0 = -w / 2, y0 = -h / 2, rx = Math.min(w * 0.22, 20);
  const st = Object.assign({ y0, h }, s), cid = 'tk-' + el.id + (s.uid || '');
  let coil = '';
  if (el.heat) {
    let d = `M${f(x0 + 10)},${f(y0 + h - 10)}`;
    for (let k = 1; x0 + 10 + 6 * k <= x0 + w - 10; k++) d += ` L${f(x0 + 10 + 6 * k)},${f(y0 + h - 10 - (k % 2) * 7)}`;
    coil = `<path class="theat" d="${d}" fill="none" stroke-width="2.5" stroke-linejoin="round"${at('theat', st)}/>` +
      `<text class="ttemp" x="${f(x0 + w - 6)}" y="${f(y0 + 13)}" text-anchor="end" font-family="Arial, sans-serif" font-size="9" font-weight="700" fill="#bf360c">${txt('ttemp', st)}</text>`;
  }
  return R(x0 + 6, y0 + h - 6, 7, 16, '#78909c', 0, S(1.5)) + R(x0 + w - 13, y0 + h - 6, 7, 16, '#78909c', 0, S(1.5)) +
    R(-7, y0 - 9, 14, 10, '#90a4ae', 0, S(1.5)) + R(-7, y0 + h - 1, 14, 9, '#90a4ae', 0, S(1.5)) +
    `<clipPath id="${cid}"><rect x="${f(x0)}" y="${f(y0)}" width="${f(w)}" height="${f(h)}" rx="${f(rx)}"/></clipPath>` +
    R(x0, y0, w, h, '#eceff1', f(rx)) +
    `<rect class="liq" x="${f(x0)}" width="${f(w)}" fill="${el.liq || '#4fc3f7'}" clip-path="url(#${cid})"${at('liq', st)}/>` +
    R(x0, y0, w, h, 'none', f(rx), S(2.5)) + R(x0 + 7, y0 + 12, 5, h - 24, '#fff', 2.5, 'opacity=".55"') +
    `<circle class="lsh" cx="${f(x0 + w + 7)}" cy="${f(y0 + h * 0.1)}" r="4" ${S(1.5)}${at('lsh', s)}/>` +
    `<circle class="lsl" cx="${f(x0 + w + 7)}" cy="${f(y0 + h * 0.9)}" r="4" ${S(1.5)}${at('lsl', s)}/>` +
    (s.nopct ? '' : R(-19, -9, 38, 18, '#fff', 9, 'opacity=".85"') +
    `<text class="lt" x="0" y="5" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" font-weight="700" fill="${OL}">${txt('lt', s)}</text>`) + coil;
}
function valve(el, s) {
  return R(-24, -5, 11, 10, '#90a4ae', 0, S(1.5)) + R(13, -5, 11, 10, '#90a4ae', 0, S(1.5)) +
    `<path class="vb" d="M-13,-10 L0,0 L-13,10 Z M13,-10 L0,0 L13,10 Z" ${S(2)}${at('vb', s)}/>` +
    `<line x1="0" y1="0" x2="0" y2="-15" stroke="${OL}" stroke-width="2.5"/><path d="M-10,-15 A10,10 0 0 1 10,-15 Z" fill="#b0bec5" ${S(2)}/>`;
}
function pump(el, s) {
  return R(-20, 14, 40, 7, '#546e7a', 2, S(1.5)) + R(7, -24, 10, 14, '#90a4ae', 0, S(1.5)) + R(-27, -5, 11, 10, '#90a4ae', 0, S(1.5)) +
    `<circle class="pb" r="16" ${S(2.5)}${at('pb', s)}/>` +
    `<g class="imp"${at('imp', s)}><path d="M0,0 Q6,-4 4,-11 M0,0 Q-6,-2 -9,5 M0,0 Q1,7 7,9" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/></g><circle r="3.5" fill="${OL}"/>`;
}
function pipe(el, s) {
  const L = el.len || 100;
  return R(0, -7, L, 14, '#90a4ae', 4, S(2)) + R(2, -4, L - 4, 8, '#cfd8dc', 3) +
    `<line class="flow" x1="4" y1="0" x2="${f(L - 4)}" y2="0" stroke="${el.liq || '#4fc3f7'}" stroke-width="4" stroke-dasharray="8 8" stroke-linecap="round"${at('flow', s)}/>`;
}
function text(el) {
  return `<text x="0" y="0" font-family="Arial, sans-serif" font-size="${el.size || 18}" font-weight="700" fill="#37474f">${esc(el.text || '')}</text>`;
}
/* a picture made from a photo (Tools > Photo to HMI graphic). Stored as plain data and checked here, because plant files can come from anywhere. */
const PIC_HEX = /^#[0-9a-f]{6}$/i, PIC_D = /^[MLQZ0-9 .-]*$/;
function pic(el) {
  const p = el.pic, w = Math.max(10, +el.w || 160);
  if (!p || !(+p.vw > 0 && +p.vh > 0) || !Array.isArray(p.layers)) {
    const h = w * 0.6;
    return R(-w / 2, -h / 2, w, h, '#eceff1', 8, S(1.5) + ' stroke-dasharray="6 4"') + `<text x="0" y="5" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" fill="#62707c">Picture</text>`;
  }
  const k = w / +p.vw, h = +p.vh * k, o = p.outline;
  let s = '';
  if (o && PIC_HEX.test(o.c) && typeof o.d === 'string' && PIC_D.test(o.d) && +o.w > 0) s += `<path fill="${o.c}" stroke="${o.c}" stroke-width="${f(Math.min(20, +o.w) * 2)}" stroke-linejoin="round" d="${o.d}"/>`;
  for (const l of p.layers) if (l && PIC_HEX.test(l.c) && PIC_HEX.test(l.s) && typeof l.d === 'string' && PIC_D.test(l.d)) s += `<path fill="${l.c}" stroke="${l.s}" stroke-width="${f(Math.min(20, +l.w || 0))}" stroke-linejoin="round" fill-rule="evenodd" d="${l.d}"/>`;
  return `<g transform="translate(${f(-w / 2)},${f(-h / 2)}) scale(${Math.round(k * 10000) / 10000})">${s}</g>`;
}
const DRAW = { conv, curve, pe, prox, dist, vision, scale, machine, rig, button, selector, estop, lamp, pot, display, textdisp, alarm, tx, src, sink, filler, doser, capper, labeler, palletizer, wrapper, pusher, tabcount, sealer, printer, metal, robot, fan, drive, axis, ai, light, panel, tank, valve, pump, pipe, text, pic };
/* which drawing layer: base (under products) or top (over products) */
const LAYER = { machine: 'top', rig: 'top', src: 'top', sink: 'top', pe: 'top', prox: 'top', dist: 'top', vision: 'top', scale: 'top', filler: 'top', doser: 'top', capper: 'top', labeler: 'top', palletizer: 'top', wrapper: 'top', pusher: 'top', robot: 'top', tabcount: 'top', sealer: 'top', printer: 'top', metal: 'top' };

/* Placement of an element: position and rotation in the world. att = attachment from PB.analyze. */
function place(el, a) {
  const k = PB.CAT[el.type].kind;
  if (k === 'lane' || PB.CAT[el.type].rot) return { x: el.x, y: el.y, r: el.a || 0 };
  if (a && (k === 'on' || k === 'start' || k === 'end')) return { x: a.x, y: a.y, r: PB.SENS[el.type] || el.type === 'pusher' || (el.type === 'machine' && el.move === 'across') ? a.h : 0 };
  return { x: el.x, y: el.y, r: 0 };
}
/* Default (idle) drawing state for an element. */
function idle(el) {
  if (el.type === 'robot') return {};
  if (el.type === 'tank') return { l: el.lvl == null ? 0.5 : el.lvl };
  if (el.type === 'panel') return {};
  if (el.type === 'dist') return { v: 0 };
  if (el.type === 'drive') return { rpm: 0 };
  if (el.type === 'axis') return { p: 0 };
  if (el.type === 'scale') return { g: 0 };
  return { pos: 0 };
}
/* Full element group markup in world coordinates. */
function element(el, a, s) {
  const p = place(el, a), body = DRAW[el.type](el, s || idle(el), a);
  return `<g transform="translate(${f(p.x)},${f(p.y)})${p.r ? ` rotate(${f(p.r)})` : ''}">${body}</g>`;
}
/* Stopper gate for a station, drawn under the products. */
function gateFor(el, a, s, prodType) {
  const d = PB.stDef(el);
  if (!a || !a.lane || !d || d.kind === 'push' || el.stopper === false) return '';
  const pt = PB.PRODUCTS[prodType || 'bottle'];
  const off = (Math.abs(Math.cos(a.h * Math.PI / 180)) * pt.w + Math.abs(Math.sin(a.h * Math.PI / 180)) * pt.h * 0.8) / 2 + 4;
  return `<g transform="translate(${f(a.x)},${f(a.y)}) rotate(${f(a.h)})">${gate(el, s || {}, a, off)}</g>`;
}

/* HMI frames: list of states, one image per state. */
function frames(el) {
  const t = el.type, L = [];
  if (t === 'conv' || t === 'curve') { L.push({ run: false, off: 0 }); for (let i = 0; i < 3; i++) L.push({ run: true, off: i * 14 / 3 }); }
  else if (t === 'pe' || t === 'prox' || t === 'scale' || (t === 'dist' && el.out !== 'analog')) { L.push({ on: false }, { on: true }); }
  else if (t === 'dist') L.push({});
  else if (t === 'machine') {
    const d = PB.stDef(el);
    if (d.kind === 'press' || d.kind === 'push') for (let i = 0; i <= 4; i++) L.push({ pos: i / 4, cmd: i > 0 });
    else if (PB.OPS[d.op] && PB.OPS[d.op][1] === 3) L.push({ pos: 0, cmd: false }, { pos: 1, cmd: true });
    else { L.push({ cmd: false, ang: 0, pos: 0 }); for (let i = 0; i < 3; i++) L.push({ cmd: true, ang: i * 30, pos: 1 }); }
  }
  else if (t === 'lamp' || t === 'alarm') L.push({ on: false, act: false }, { on: true, act: true, col: PB.LAMPC[el.color] || '#00e676' });
  else if (t === 'vision') L.push({ busy: false, ok: false, nok: false }, { ok: true }, { nok: true });
  else if (t === 'filler' || t === 'doser' || t === 'palletizer' || t === 'tabcount' || t === 'sealer' || t === 'printer') L.push({ cmd: false }, { cmd: true });
  else if (t === 'metal') L.push({ on: false }, { on: true });
  else if (t === 'capper' || t === 'pusher') for (let i = 0; i <= 4; i++) L.push({ pos: i / 4, cmd: i > 0 });
  else if (t === 'labeler') { L.push({ cmd: false, ang: 0 }); for (let i = 0; i < 3; i++) L.push({ cmd: true, ang: i * 40 }); }
  else if (t === 'wrapper') { L.push({ cmd: false, fx: 0 }); for (const x of [-30, 0, 30]) L.push({ cmd: true, fx: x }); }
  else if (t === 'fan') for (let i = 0; i < 4; i++) L.push({ ang: i * 22.5 });
  else if (t === 'drive') { L.push({ run: false, ang: 0, rpm: 0 }); for (let i = 0; i < 3; i++) L.push({ run: true, ang: i * 30, rpm: el.rpm || 1450 }); L.push({ flt: true, ang: 0, code: '' }); }
  else if (t === 'axis') for (let i = 0; i <= 10; i++) L.push({ p: i / 10, homed: true });
  else if (t === 'rig') L.push({ run: false, fb: false }, { run: true, fb: true, ang: 60 });
  else if (t === 'light') for (let i = 0; i < 8; i++) L.push({ R: !!(i & 4), Y: !!(i & 2), G: !!(i & 1) });
  else if (t === 'tank') for (let i = 0; i <= 10; i++) L.push({ l: i / 10, lsh: i >= 9, lsl: i <= 1, uid: '-' + i, nopct: !el.rot });
  else if (t === 'valve') L.push({ pos: 0 }, { pos: 1 });
  else if (t === 'pump') { L.push({ fb: false, ang: 0, spin: 0 }); for (let i = 0; i < 3; i++) L.push({ fb: true, ang: i * 40, spin: 1 }); }
  else if (t === 'pipe') { L.push({ on: false, off: 0 }); for (let i = 0; i < 3; i++) L.push({ on: true, off: i * 16 / 3 }); }
  return L;
}

/* Adds the geometry some dynamic parts need (tank height, pusher stroke). */
function dyn(el, s, a) {
  if (el.type === 'tank') { const h = el.h || 120; return Object.assign({ y0: -h / 2, h }, s); }
  if (el.type === 'pusher') return Object.assign({ stroke: (a ? a.bw : 40) + 14 }, s);
  if (el.type === 'axis') return Object.assign({ axL: (el.len || 400) / PB.MM }, s);
  if (el.type === 'machine') return Object.assign({ mstroke: el.stroke || (el.move === 'across' ? 26 : 17) }, s);
  if (el.type === 'rig') return Object.assign({ xL: el.x_on ? (el.xLen || 120) : 0, yL: el.y_on ? (el.yLen || 40) : 0, zL: el.z_on ? (el.zLen || 50) : 0 }, s);
  if (el.type === 'selector') { const n = Math.max(2, String(el.labels || 'MAN|AUTO').split('|').length); return Object.assign({ sang: -45 + (s.sel || 0) * 90 / (n - 1) }, s); }
  if (el.type === 'lamp') return Object.assign({ col: PB.LAMPC[el.color] || '#00e676' }, s);
  if (el.type === 'pot') return Object.assign({ pmax: el.max || 100, punit: el.unit || '' }, s);
  if (el.type === 'display') return Object.assign({ dec: el.dec, unit: el.unit, hi: el.hi, lo: el.lo, y0: el.y0, y1: el.y1 }, s);
  return s;
}
function badMark(type) {
  const d = PB.PRODUCTS[type];
  return `<g transform="translate(${f(d.w / 2 - 2)},${f(-d.h / 2 + 4)})"><circle r="5.5" fill="#ff1744" ${S(1.5)}/>${R(-1, -3.6, 2, 4.4, '#fff')}<circle cy="2.7" r="1.1" fill="#fff"/></g>`;
}

root.ART = { OL, f, esc, DY, at, prod, badMark, pipeBody, marks, DRAW, LAYER, place, idle, element, gateFor, frames, dyn };
})(typeof window !== 'undefined' ? window : globalThis);

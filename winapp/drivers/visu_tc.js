'use strict';
/* text format of a value field: REAL with 2 decimals, WORD / DWORD unsigned */
const numFmt = (t) => (t === 'Real' ? '%.2f' : t === 'Word' || t === 'DWord' ? '%u' : '%d');
/* the WinCC output format of the item ("{F2} kg") as a printf format ("%.2f kg") */
const itemFmt = (it) => {
  const m = /^\{(?:F(\d)|I)\}\s*(.*)$/.exec((it.p && it.p.OutputFormat) || '');
  if (!m) return numFmt(it.vt);
  const base = it.vt === 'Real' ? '%.' + (m[1] || '0') + 'f' : numFmt(it.vt), unit = it.scripts && !it.keepUnit ? '' : m[2].replace(/%/g, '%%');
  return base + (unit ? ' ' + unit : '');
};
/* Builds the element list of a TwinCAT 3 PLC visualization (.TcVIS) from Plant Builder's screen spec
   (PBHMI.tiaSpec). The element templates are default elements as TwinCAT XAE saves them (VisuElems 4.8,
   taken from the MIT-licensed TwinCAT.OpenFramework samples, see visu/NOTICE.txt). Properties are keyed by
   member ids (CRC-32 of the member path in the element's function block):
     1649127785 X, 357335551 Y, 2422045748 width, 2134141914 height, 550940142 centre X, 1473355128 centre Y,
     564465120 shape, 390574330 text, 823443203 text-list id, 2477733581 text variable, 2812299069 fill colour,
     494569607 frame colour, 493260384 / 135947015 alarm fill / frame colour, 1999528970 toggle colour variable,
     663104332 font colour, 4253639993 font size, 2340015797 horizontal alignment, 3332245745 image id,
     3549563837 image scaling, 1186196937 variable of a tap input.
   tc.ps1 fills in the owner (the visualization's object id) and the text-list ids, and imports the file. */
const crypto = require('crypto');
const T = require('./visu/tc_templates.json');

const xesc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const str = (s) => '"' + xesc(String(s).replace(/"/g, "'")) + '"';
function argb(c, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(c || '').trim()); const rgb = m ? parseInt(m[1], 16) : 0;
  return (((a == null ? 255 : a) * 0x1000000) + rgb) >>> 0;
}
const col = (c, a) => argb(c, a) + 'U';

/* value element of member <id>: [start, end) in xml, or null */
function valueAt(xml, id) {
  const key = `<v n="Id">${id}L</v>`; const i = xml.indexOf(key); if (i < 0) return null;
  const s = xml.indexOf('<', i + key.length);
  if (xml.startsWith('<v ', s)) { const e = xml.indexOf('</v>', s); return [s, e + 4]; }
  if (xml.startsWith('<l ', s)) {
    if (/^<l [^>]*\/>/.test(xml.slice(s, s + 300))) return [s, xml.indexOf('/>', s) + 2];
    let d = 0, p = s;
    for (;;) {
      const o = xml.indexOf('<l ', p + 1), c = xml.indexOf('</l>', p + 1);
      if (o >= 0 && o < c) { if (!/^<l [^>]*\/>/.test(xml.slice(o, o + 300))) d++; p = o; continue; }
      if (d === 0) return [s, c + 4]; d--; p = c;
    }
  }
  return null;
}
/* a style colour member (NamedStyleColor list) set to a fixed colour */
function styleCol(xml, id, c) {
  const r = valueAt(xml, id); if (!r) return xml;
  const cur = xml.slice(r[0], r[1]), v0 = argb(c) | 0, v = v0 === -1 ? -65794 : v0;   /* -1 would read as "the style colour": white as #FEFEFE */
  return xml.slice(0, r[0]) + cur.replace(/<v n="Color">-?\d+<\/v>/, `<v n="Color">${v}</v>`).replace(/<v n="CanonicalName">"[^"]*"<\/v>/, '<v n="CanonicalName">""</v>') + xml.slice(r[1]);
}
/* set member <id> to a scalar; keeps the type attribute of an existing scalar (e.g. t="Int16") */
function set(xml, id, raw) {
  const r = valueAt(xml, id);
  if (!r) {
    const end = xml.lastIndexOf('</l>\n</o>\n<v n="VisualElementName">');
    return xml.slice(0, end) + `<o>\n<v n="Id">${id}L</v>\n<v n="Value">${raw}</v>\n</o>\n` + xml.slice(end);
  }
  const cur = xml.slice(r[0], r[1]);
  const m = /^<v n="Value"( t="[^"]*")?>/.exec(cur);
  return xml.slice(0, r[0]) + `<v n="Value"${m && m[1] ? m[1] : ''}>${raw}</v>` + xml.slice(r[1]);
}

class Builder {
  constructor() { this.els = []; this.n = 0; this.texts = []; }
  tid(text) { let i = this.texts.indexOf(text); if (i < 0) { i = this.texts.length; this.texts.push(text); } return `"@@TID:${i}@@"`; }
  base(tpl, x, y, w, h) {
    x = Math.round(x); y = Math.round(y); w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
    const id = this.n++;
    let s = T[tpl].replace('@@IDENT@@', 'GenElemInst_' + (id + 1)).replace('@@GUID@@', crypto.randomUUID()).replace('@@ELEMID@@', String(id));
    s = set(s, 1649127785, x); s = set(s, 357335551, y); s = set(s, 2422045748, w); s = set(s, 2134141914, h);
    s = set(s, 550940142, Math.round(x + w / 2)); s = set(s, 1473355128, Math.round(y + h / 2));
    return s;
  }
  rect(x, y, w, h, o) {
    let s = this.base('VisuFbElemSimple', x, y, w, h);
    s = set(s, 564465120, str(o.shape || 'VISU_ST_RECTANGLE'));
    s = set(s, 2812299069, col(o.fill || '#ffffff')); s = set(s, 494569607, col(o.frame || o.fill || '#000000'));
    s = set(s, 493260384, col(o.onFill || o.fill || '#ffffff')); s = set(s, 135947015, col(o.onFrame || o.frame || o.fill || '#000000'));
    s = set(s, 1999528970, str(o.toggle || ''));
    if (o.text != null && o.text !== '') { s = set(s, 390574330, str(o.text)); s = set(s, 823443203, this.tid(o.text)); }
    if (o.textVar) s = set(s, 2477733581, str(o.textVar));
    s = set(s, 663104332, col(o.color || '#37474f')); s = set(s, 4253639993, Math.round(o.size || 11));
    s = set(s, 2340015797, str(o.align || 'HCENTER'));
    this.els.push(s);
  }
  button(x, y, w, h, text, tap, o) {
    let s = this.base('VisuFbElemButton', x, y, w, h).replace('"@@TAP@@"', str(tap));
    s = set(s, 390574330, str(text)); s = set(s, 823443203, this.tid(text)); s = set(s, 4253639993, 12);
    /* the button's colours are style colours (fill "Darkblue", font from the style): give them fixed values */
    if (o && o.fill) s = styleCol(s, 2341735680, o.fill);
    if (o && o.color) s = styleCol(s, 663104332, o.color);
    this.els.push(s);
  }
  image(x, y, w, h, ref) {
    let s = this.base('VisuFbElemImage', x, y, w, h);
    s = set(s, 3332245745, str(ref)); s = set(s, 3549563837, '"ISOTROPIC"');
    this.els.push(s);
  }
}

/* spec: PBHMI.tiaSpec(...) ; opt: { io: 'PlantIO', hmi: 'PlantHMI', pool: 'PB_Images' } */
function build(spec, opt) {
  opt = Object.assign({ io: 'PlantIO', hmi: 'PlantHMI', pool: 'PB_Images' }, opt || {});
  const b = new Builder(), images = [], hmiVars = [];
  const v = (tag) => (/^HMI_/.test(tag) ? opt.hmi : opt.io) + '.' + tag;
  for (const it of spec.items) {
    const p = it.p || {};
    if (it.t === 'Rectangle' && it.level) b.rect(p.Left, p.Top, p.Width, p.Height, { fill: it.level.off, onFill: it.level.on, frame: it.level.off, onFrame: it.level.on, toggle: v(it.level.tag) + ' >= ' + it.level.thr });
    else if (it.t === 'Rectangle') b.rect(p.Left, p.Top, p.Width, p.Height, { fill: p.BackColor || '#eef1f4', frame: p.BackColor || '#eef1f4' });
    else if (it.t === 'Text') b.rect(p.Left, p.Top, p.Width, p.Height, { fill: '#eef1f4', frame: '#eef1f4', text: it.text, color: p.ForeColor, size: p['Font.Size'], align: 'LEFT' });
    else if (it.t === 'GraphicView') { const img = (spec.graphics || []).find((g) => g.name === p.Graphic); if (img) { if (images.indexOf(img.name) < 0) images.push(img.name); b.image(p.Left, p.Top, p.Width, p.Height, opt.pool + '.' + img.name); } }
    else if (it.t === 'Button' && it.tap) { b.button(p.Left, p.Top, p.Width, p.Height, it.text, v(it.tap), { fill: p.BackColor, color: p.ForeColor }); if (/^HMI_/.test(it.tap) && hmiVars.indexOf(it.tap) < 0) hmiVars.push(it.tap); }
    else if (it.t === 'Circle' && it.lamp) b.rect(p.CenterX - p.Radius, p.CenterY - p.Radius, 2 * p.Radius, 2 * p.Radius, { shape: 'VISU_ST_CIRCLE', fill: p.BackColor || '#90a4ae', onFill: it.lamp.on, frame: '#263238', toggle: v(it.lamp.tag) + (it.lamp.eq != null ? ' = ' + it.lamp.eq : '') });
    else if (it.t === 'IOField' && it.value) b.rect(p.Left, p.Top, p.Width, p.Height, { fill: p.BackColor || '#ffffff', frame: p.BackColor || '#90a4ae', color: p.ForeColor, text: itemFmt(it), textVar: v(it.value) + (it.div ? ' / ' + it.div : ''), size: p['Font.Size'] || 10 });
  }
  return { fragment: b.els.join('\n'), count: b.n, texts: b.texts, images, hmiVars };
}

/* the same screen as a plain list for the CODESYS script (drivers/codesys_screen.py) */
function plain(spec, opt) {
  opt = Object.assign({ io: 'PlantIO', hmi: 'PlantHMI' }, opt || {});
  const out = [], images = [], hmiVars = [], R = Math.round;
  const v = (tag) => (/^HMI_/.test(tag) ? opt.hmi : opt.io) + '.' + tag;
  for (const it of spec.items) {
    const p = it.p || {};
    const box = { x: R(p.Left || 0), y: R(p.Top || 0), w: Math.max(2, R(p.Width || 2)), h: Math.max(2, R(p.Height || 2)) };
    if (it.t === 'Rectangle' && it.level) out.push(Object.assign({ kind: 'rect', fill: it.level.off, frame: it.level.off, onFill: it.level.on, onFrame: it.level.on, toggle: v(it.level.tag) + ' >= ' + it.level.thr }, box));
    else if (it.t === 'Rectangle') out.push(Object.assign({ kind: 'rect', fill: p.BackColor || '#eef1f4' }, box));
    else if (it.t === 'Text') out.push(Object.assign({ kind: 'rect', transparent: true, fill: '#eef1f4', text: it.text, color: p.ForeColor || '#37474f', size: p['Font.Size'], align: 'LEFT' }, box));
    else if (it.t === 'GraphicView') { const g = (spec.graphics || []).find((x) => x.name === p.Graphic); if (g) { if (images.indexOf(g.name) < 0) images.push(g.name); out.push(Object.assign({ kind: 'image', image: g.name }, box)); } }
    else if (it.t === 'Button' && it.tap) { out.push(Object.assign({ kind: 'button', text: it.text, tap: v(it.tap), fill: p.BackColor, color: p.ForeColor }, box)); if (/^HMI_/.test(it.tap) && hmiVars.indexOf(it.tap) < 0) hmiVars.push(it.tap); }
    else if (it.t === 'Circle' && it.lamp) out.push({ kind: 'circle', x: R(p.CenterX - p.Radius), y: R(p.CenterY - p.Radius), w: 2 * p.Radius, h: 2 * p.Radius, fill: p.BackColor || '#90a4ae', frame: '#263238', onFill: it.lamp.on, toggle: v(it.lamp.tag) + (it.lamp.eq != null ? ' = ' + it.lamp.eq : '') });
    else if (it.t === 'IOField' && it.value) out.push(Object.assign({ kind: 'rect', fill: p.BackColor || '#ffffff', frame: p.BackColor || '#90a4ae', color: p.ForeColor, text: itemFmt(it), textVar: v(it.value) + (it.div ? ' / ' + it.div : ''), size: p['Font.Size'] || 10 }, box));
  }
  return { elements: out, images, hmiVars };
}

/* type names the element templates use, as XAE lists them in a .TcVIS TypeList */
const TYPES = {
  ArrayList: 'System.Collections.ArrayList', Boolean: 'System.Boolean', Byte: 'System.Byte', ComplexInput: '{1de566f6-72a7-494c-9353-9a418172c96e}',
  Double: 'System.Double', GenericVisualElem: '{f86c2928-8614-4cca-824b-e819ac4d58c4}', Guid: 'System.Guid', Hashtable: 'System.Collections.Hashtable',
  Int16: 'System.Int16', Int32: 'System.Int32', Int64: 'System.Int64', NamedStyleColor: '{fa491db2-51ff-4bc1-9cd0-ce8c94ff6216}',
  NamedStyleFont: '{9e842eb2-1463-4af2-b605-4fbb17044f94}', String: 'System.String', UInt16: 'System.UInt16', UInt32: 'System.UInt32',
  VisualElemCollection: '{ef9d0b20-c96e-48db-b361-2ded4063150e}', VisualElemMember: '{c694e3a2-5c0b-4177-ab35-cb06bd5a6a02}',
  VisualElemMemberCollection: '{a4b83bea-3742-489c-9fe8-d96d68dba7ab}', VisualElemMemberList: '{17e26cd1-bb9b-47fe-a3d5-18fcd63b9c96}',
};

/* image pool with the pictures as files next to the PLC project (Images\<name>.png) */
function imagePool(name, list) {
  const g = () => '{' + crypto.randomUUID() + '}';
  const items = list.map((n, i) => `<o>\n<v n="BitmapID">"${n}"</v>\n<v n="FileID">"${crypto.randomUUID()}|Images\\${n}.png"</v>\n<v n="ItemID">${i + 1}</v>\n</o>`).join('\n');
  return `﻿<?xml version="1.0" encoding="utf-8"?>
<TcPlcObject Version="1.1.0.1">
<ImagePool Name="${name}" Id="${g()}">
<XmlArchive>
<Data>
<o xml:space="preserve" t="ImagePoolObject">
<v n="UniqueIdGenerator">"${list.length + 1}"</v>
<l n="BitmapPool" t="ArrayList" cet="ImagePoolItem">
${items}
</l>
<v n="GuidInit">${g()}</v>
<v n="GuidReInit">${g()}</v>
<v n="GuidExitX">${g()}</v>
<v n="ValidIds">false</v>
</o>
</Data>
<TypeList>
<Type n="ArrayList">System.Collections.ArrayList</Type>
<Type n="Boolean">System.Boolean</Type>
<Type n="Guid">System.Guid</Type>
<Type n="ImagePoolItem">{215b2719-0347-4e4d-ba85-8bcd66946f66}</Type>
<Type n="ImagePoolObject">{bb0b9044-714e-4614-ad3e-33cbdf34d16b}</Type>
<Type n="Int32">System.Int32</Type>
<Type n="String">System.String</Type>
</TypeList>
</XmlArchive>
</ImagePool>
</TcPlcObject>
`;
}

function gvl(name, vars, note) {
  const decl = `// ${note}\r\n{attribute 'qualified_only'}\r\nVAR_GLOBAL\r\n` + vars.map((x) => `\t${x} : BOOL;`).join('\r\n') + '\r\nEND_VAR\r\n';
  return { decl, file: `﻿<?xml version="1.0" encoding="utf-8"?>\r\n<TcPlcObject Version="1.1.0.1">\r\n  <GVL Name="${name}" Id="{${crypto.randomUUID()}}">\r\n    <Declaration><![CDATA[${decl}]]></Declaration>\r\n  </GVL>\r\n</TcPlcObject>` };
}

module.exports = { build, plain, TYPES, imagePool, gvl, valueAt, set };

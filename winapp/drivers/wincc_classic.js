/* Plant Builder 2D - WinCC Comfort / Advanced (classic HMI, TIA Portal) screen as SimaticML XML.
   Takes the same screen description as the WinCC Unified builder (PBHMI.tiaSpec) and writes:
     tags   one HMI tag table "PlantBuilder": absolute addresses of the I/O table on the PLC connection
            (tia_classic.ps1 puts the name of the panel's PLC connection in place of @@CONN@@)
     screen one screen, number @@NUM@@ (tia_classic.ps1 picks a free one), objects with range animations,
            process values and button events (SetBit / ResetBit), no scripts
     graphics the PNG pictures as project graphics (name + "_png")
   tia_classic.ps1 imports them with TIA Portal Openness and compiles the panel. */
'use strict';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rgb = (h, d) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(h || ''));
  if (!m) return d || '0, 0, 0';
  const n = parseInt(m[1], 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
};
const R = (x) => Math.round(+x || 0);
const LEN = { Bool: 1, Byte: 1, Int: 2, UInt: 2, Word: 2, DInt: 4, UDInt: 4, DWord: 4, Real: 4 };
/* the panel has no HMI data types Word and DWord (an import that names them closes TIA Portal) */
const HMITYPE = { Word: 'UInt', DWord: 'UDInt', Byte: 'USInt' };
/* our own colors, borders and fonts: without this the project's style (for example WinCC Dark) is drawn over them, and
   its thick border hides the number in a small field. Only for texts, value fields and buttons: a graphic view refuses
   it in the import, and with it on circles and rectangles the panel's runtime cannot load the configuration. */
const OWN = '<UseDesignColorSchema>false</UseDesignColorSchema>';
const CULT = 'en-US';

function mlText(comp, text, body) {
  const t = text ? (body ? `<Text><body><p>${esc(text)}</p></body></Text>` : `<Text>${esc(text)}</Text>`) : '<Text />';
  return `<MultilingualText ID="0" CompositionName="${comp}"><ObjectList><MultilingualTextItem ID="0" CompositionName="Items"><AttributeList><Culture>${CULT}</Culture>${t}</AttributeList></MultilingualTextItem></ObjectList></MultilingualText>`;
}
/* font size in the panel's pixels (own look, see OWN) */
const fpx = (size) => Math.max(8, Math.round(+size || 13));
/* how many characters fit in a field of this width (Arial digits are about 0.56 of the font height) */
const fits = (w, size) => Math.floor((Math.max(8, +w || 0) - 4) / (fpx(size) * 0.56));
function font(size, bold) {
  return `<Hmi.Globalization.MultiLingualFont ID="0" CompositionName="Font"><ObjectList><Hmi.Globalization.FontItem ID="0" CompositionName="Items"><AttributeList><Culture>${CULT}</Culture><FontFamily>Arial</FontFamily><FontSize>${fpx(size)}</FontSize><FontStyle>${bold ? 'Bold' : 'Regular'}</FontStyle></AttributeList></Hmi.Globalization.FontItem></ObjectList></Hmi.Globalization.MultiLingualFont>`;
}
/* color by tag value: one range per mapping entry (the panel has no scripts here) */
function rangeAnim(mp) {
  if (!mp || !mp.tag || !(mp.entries || []).length) return '';
  const ranges = mp.entries.map((e) => `<Hmi.Dynamic.Range ID="0" CompositionName="RangeValues"><AttributeList><BackColor>${rgb(e.v)}</BackColor><FlashingType>No</FlashingType><ForeColor>${rgb(e.v)}</ForeColor><LowerLimit>${R(e.from)}</LowerLimit><UpperLimit>${R(e.to)}</UpperLimit></AttributeList></Hmi.Dynamic.Range>`).join('');
  return `<Hmi.Dynamic.RangeAppearanceAnimation ID="0" CompositionName="Animations"><AttributeList><Name>RangeAppearanceAnimation</Name></AttributeList><ObjectList><Hmi.Dynamic.TagElementTrigger ID="0" CompositionName="RangeTag"><LinkList><Tag TargetID="@OpenLink"><Name>${esc(mp.tag)}</Name></Tag></LinkList></Hmi.Dynamic.TagElementTrigger>${ranges}</ObjectList></Hmi.Dynamic.RangeAppearanceAnimation>`;
}
const colorMap = (it) => (it.maps || []).find((m) => m.prop === 'BackColor');
const box = (p) => `<Height>${Math.max(1, R(p.Height))}</Height><Left>${R(p.Left)}</Left><Top>${R(p.Top)}</Top><Width>${Math.max(1, R(p.Width))}</Width>`;

/* the scale of a value: Unified script "Read() * k + b" or "Read() * a / b" */
function scaleOf(code) {
  const N = '([-+]?\\d*\\.?\\d+(?:[eE][-+]?\\d+)?)';
  let m = new RegExp('Read\\(\\)\\s*\\*\\s*' + N + '\\s*([+-])\\s*' + N).exec(code || '');
  if (m) return { k: +m[1], b: (m[2] === '-' ? -1 : 1) * +m[3] };
  m = new RegExp('Read\\(\\)\\s*\\*\\s*' + N + '\\s*\\/\\s*' + N).exec(code || '');
  if (m && +m[2]) return { k: +m[1] / +m[2], b: 0 };
  return null;
}
/* how many places a factor 0.1, 0.01 or 0.001 moves the decimal point; 0 = the factor is another number */
const shiftOf = (k) => [1, 2, 3].find((n) => Math.abs(k * Math.pow(10, n) - 1) < 1e-9) || 0;
/* linear scaling of an HMI tag: two raw values whose scaled value is a whole number (or very near one), so that an
   integer tag scales exactly; null when the result does not fit in an Int */
function linear(k, b, real) {
  if (!k || !isFinite(k) || !isFinite(b)) return null;
  if (real) return { plcLow: 0, plcHigh: 1000, hmiLow: +b.toPrecision(7), hmiHigh: +(1000 * k + b).toPrecision(7) };
  const near = (from, to) => { let best = null; for (let x = from; x <= to; x++) { const v = k * x + b, d = Math.abs(v - Math.round(v)); if (!best || d < best.d - 1e-9) best = { x, v: Math.round(v), d }; } return best; };
  /* the largest raw value whose result still fits in an Int */
  const top = Math.min(32000, Math.floor((32000 - Math.abs(b)) / Math.abs(k)));
  if (top < 20) return null;
  const lo = near(0, Math.floor(top / 8)), hi = near(Math.floor(top * 0.6), top);
  return lo.v === hi.v ? null : { plcLow: lo.x, plcHigh: hi.x, hmiLow: lo.v, hmiHigh: hi.v };
}
/* "{I} %", "{F1} mm" -> decimals and unit; the digits a type needs (with the minus sign of a signed number) */
const DIGITS = { Int: 6, UInt: 5, Word: 5, DInt: 10, UDInt: 10, DWord: 10, Real: 7 };
function formatOf(fmt) {
  const m = /\{([IF])(\d?)\}\s*(.*)/.exec(fmt || '{I}') || [];
  return { dec: m[1] === 'F' ? +(m[2] || 1) : 0, unit: (m[3] || '').trim() };
}
/* the pattern for a field with room for that many characters: digits first, decimals only when they fit */
function pattern(type, dec, room, shift) {
  let d = dec;
  /* a moved decimal point takes one place */
  const all = (DIGITS[type] || 6) + (shift ? 1 : 0), n = Math.max(shift ? shift + 2 : 2, Math.min(room, all));
  if (type !== 'Real') return '9'.repeat(n);
  /* a decimal pattern longer than 6 places is refused by the compiler (9999.9 works) */
  const w = Math.min(n, 6); d = Math.min(d, Math.max(0, w - 4));
  return d ? '9'.repeat(w - d - 1) + '.' + '9'.repeat(d) : '9'.repeat(n);
}

function build(spec, opt) {
  opt = opt || {};
  const items = [], tagMap = new Map(), names = new Set();
  const gname = (n) => n + '_png';
  let back = '#eef1f4';
  const uname = (n) => { let s = String(n).replace(/[^\w]/g, '_').slice(0, 120) || 'PB_obj', k = 1, u = s; while (names.has(u.toLowerCase())) u = s + '_' + (++k); names.add(u.toLowerCase()); return u; };
  for (const t of spec.hmiTags || []) tagMap.set(t.name, { name: t.name, type: t.type || 'Bool', addr: t.addr || '', desc: t.desc || '' });
  const need = (n, type) => { if (n && !tagMap.has(n)) tagMap.set(n, { name: n, type: type || 'Bool', addr: '' }); };
  for (const it of spec.items || []) {
    const p = it.p || {};
    if (it.back) { back = p.BackColor || back; continue; }
    const name = uname(it.name);
    if (it.t === 'GraphicView') {
      if (!p.Graphic) continue;
      items.push(`<Hmi.Screen.GraphicView ID="0" CompositionName="ScreenItems"><AttributeList><BackFillStyle>Transparent</BackFillStyle><BorderWidth>0</BorderWidth>${box(p)}<ObjectName>${esc(name)}</ObjectName></AttributeList><LinkList><Picture TargetID="@OpenLink"><Name>${esc(gname(p.Graphic))}</Name></Picture></LinkList></Hmi.Screen.GraphicView>`);
    } else if (it.t === 'Rectangle') {
      const mp = colorMap(it); if (mp) need(mp.tag, 'Int');
      const bw = R(p.BorderWidth);
      items.push(`<Hmi.Screen.Rectangle ID="0" CompositionName="ScreenItems"><AttributeList><BackColor>${rgb(p.BackColor, '255, 255, 255')}</BackColor><BackFillStyle>Solid</BackFillStyle><BorderColor>${rgb(p.BorderColor, '38, 50, 56')}</BorderColor><BorderWidth>${bw}</BorderWidth><EdgeStyle>Solid</EdgeStyle>${box(p)}<ObjectName>${esc(name)}</ObjectName></AttributeList>${mp ? `<ObjectList>${rangeAnim(mp)}</ObjectList>` : ''}</Hmi.Screen.Rectangle>`);
    } else if (it.t === 'Circle') {
      const mp = colorMap(it); if (mp) need(mp.tag, 'Bool');
      const r = Math.max(2, R(p.Radius));
      items.push(`<Hmi.Screen.Circle ID="0" CompositionName="ScreenItems"><AttributeList><BackColor>${rgb(p.BackColor, '144, 164, 174')}</BackColor><BackFillStyle>Solid</BackFillStyle><BorderColor>${rgb(p.BorderColor, '38, 50, 56')}</BorderColor><BorderWidth>${R(p.BorderWidth == null ? 1 : p.BorderWidth)}</BorderWidth><Height>${2 * r}</Height><Left>${R(p.CenterX) - r}</Left><ObjectName>${esc(name)}</ObjectName><Radius>${r}</Radius><Top>${R(p.CenterY) - r}</Top><Width>${2 * r}</Width></AttributeList>${mp ? `<ObjectList>${rangeAnim(mp)}</ObjectList>` : ''}</Hmi.Screen.Circle>`);
    } else if (it.t === 'Text') {
      /* the panel's style draws text bold and a little wider: a transparent label gets 30 % more room so it is not cut */
      items.push(`<Hmi.Screen.TextField ID="0" CompositionName="ScreenItems"><AttributeList><BackFillStyle>Transparent</BackFillStyle><BorderWidth>0</BorderWidth><FitToLargest>true</FitToLargest><ForeColor>${rgb(p.ForeColor, '55, 71, 79')}</ForeColor>${box(Object.assign({}, p, { Width: Math.max(8, Math.min(Math.round(R(p.Width) * 1.3) + 4, R(spec.screen.w) - R(p.Left))) }))}<HorizontalAlignment>Left</HorizontalAlignment><LeftMargin>0</LeftMargin><ObjectName>${esc(name)}</ObjectName>${OWN}<RightMargin>0</RightMargin><TopMargin>0</TopMargin><BottomMargin>0</BottomMargin><VerticalAlignment>Middle</VerticalAlignment></AttributeList><ObjectList>${font(p['Font.Size'] || 10)}${mlText('Text', it.text, true)}</ObjectList></Hmi.Screen.TextField>`);
    } else if (it.t === 'IOField') {
      let tag = it.value || ((it.tags || []).find((x) => x.prop === 'ProcessValue') || {}).tag;
      if (!tag) continue;
      const sc = (it.scripts || []).map((s) => scaleOf(s.code)).find(Boolean), scaled = sc && (sc.k !== 1 || sc.b !== 0);
      const f = formatOf(p.OutputFormat), size = p['Font.Size'] || 10;
      need(tag, it.vt || 'Int');
      const src = tagMap.get(tag), type = src.type;
      let shift = 0, unit = f.unit;
      if (scaled) {
        /* an integer tag shows no decimal point here, but the field can move it: factor 0.1, 0.01, 0.001 */
        shift = type !== 'Real' && !sc.b ? shiftOf(sc.k) : 0;
        if (!shift) {
          /* any other scale: a second HMI tag at the same address with linear scaling (whole numbers for an integer) */
          let ln = src.addr ? linear(sc.k, sc.b, type === 'Real') : null;
          /* an unsigned tag cannot show a negative result */
          if (ln && /^(U|D?Word|Byte)/.test(type) && (ln.hmiLow < 0 || ln.hmiHigh < 0)) ln = null;
          if (ln) { const key = JSON.stringify(ln); let nm = tag + '_Scaled', j = 2; const same = (n) => [...tagMap.keys()].find((x) => x.toLowerCase() === n.toLowerCase()); while (same(nm) && (same(nm) !== nm || JSON.stringify(tagMap.get(nm).scale) !== key)) nm = tag + '_Scaled' + j++; tagMap.set(nm, Object.assign({}, src, { name: nm, scale: ln, desc: (src.desc ? src.desc + ', ' : '') + 'scaled for the screen' })); tag = nm; }
          else unit = (sc.b ? 'raw' : 'x' + (+sc.k.toPrecision(3)) + ' ' + unit).trim();
        }
      }
      /* the digits matter more than the unit: in a small field the unit goes */
      const want = (DIGITS[type] >= 10 ? 8 : 5) + (shift ? 1 : 0);
      if (unit && fits(p.Width, size) - unit.length - 1 < want) unit = /^x/.test(unit) ? unit.split(' ')[0] : unit === 'raw' ? unit : unit.length > 2 ? '' : unit;
      if (shift && fits(p.Width, size) - (unit ? unit.length + 1 : 0) < shift + 2) unit = '';
      const pat = pattern(type, f.dec, fits(p.Width, size) - (unit ? unit.length + 1 : 0), shift);
      /* tall enough for the digits, but inside the screen */
      const fh = Math.max(R(p.Height), fpx(size) + 4), top = R(p.Top) - Math.floor((fh - R(p.Height)) / 2);
      const pb = Object.assign({}, p, { Height: fh, Top: Math.max(0, Math.min(top, R(spec.screen.h) - fh)) });
      items.push(`<Hmi.Screen.IOField ID="0" CompositionName="ScreenItems"><AttributeList><BackColor>${rgb(p.BackColor, '255, 255, 255')}</BackColor><BorderWidth>${R(p.BorderWidth) ? 1 : 0}</BorderWidth><BottomMargin>0</BottomMargin><ForeColor>${rgb(p.ForeColor, '38, 50, 56')}</ForeColor><FormatPattern>${pat}</FormatPattern>${box(pb)}<HorizontalAlignment>Right</HorizontalAlignment><LeftMargin>1</LeftMargin><Mode>Output</Mode><ObjectName>${esc(name)}</ObjectName>${OWN}<RightMargin>1</RightMargin>${shift ? `<ShiftDecimalPoint>${shift}</ShiftDecimalPoint>` : ''}<TopMargin>0</TopMargin><Unit>${esc(unit)}</Unit><VerticalAlignment>Middle</VerticalAlignment></AttributeList><ObjectList>${font(p['Font.Size'] || 10)}<Hmi.Screen.Property ID="0" CompositionName="Properties"><AttributeList><Name>ProcessValue</Name></AttributeList><ObjectList><Hmi.Dynamic.TagConnectionDynamic ID="0" CompositionName="Dynamic"><AttributeList><Indirect>false</Indirect></AttributeList><LinkList><Tag TargetID="@OpenLink"><Name>${esc(tag)}</Name></Tag></LinkList></Hmi.Dynamic.TagConnectionDynamic></ObjectList></Hmi.Screen.Property></ObjectList></Hmi.Screen.IOField>`);
    } else if (it.t === 'Button') {
      const tag = it.tap; if (!tag) continue;
      need(tag, 'Bool');
      /* a normally closed button (stop, emergency stop) is 1 when not pressed */
      const down = (it.events || []).find((e) => e.ev === 'Down'), nc = down ? /Write\(false\)/.test(down.code) : !!it.nc;
      const ev = (evName, fn) => `<Hmi.Event.Event ID="0" CompositionName="Events"><AttributeList><Name>${evName}</Name></AttributeList><ObjectList><Hmi.Event.FunctionListEventHandler ID="0" CompositionName="EventHandler"><ObjectList><Hmi.Event.FunctionListEntry ID="0" CompositionName="FunctionListEntries"><AttributeList><Name>${fn}</Name><Type>SystemFunction</Type></AttributeList><ObjectList><Hmi.Event.FunctionListEntryParameter ID="0" CompositionName="Parameters"><AttributeList><Name>Tag</Name></AttributeList><LinkList><Value TargetID="@OpenLink"><Name>${esc(tag)}</Name></Value></LinkList></Hmi.Event.FunctionListEntryParameter></ObjectList></Hmi.Event.FunctionListEntry></ObjectList></Hmi.Event.FunctionListEventHandler></ObjectList></Hmi.Event.Event>`;
      items.push(`<Hmi.Screen.Button ID="0" CompositionName="ScreenItems"><AttributeList><BackColor>${rgb(p.BackColor, '94, 53, 177')}</BackColor><BackFillStyle>Solid</BackFillStyle><BorderWidth>1</BorderWidth><ForeColor>${rgb(p.ForeColor, '255, 255, 255')}</ForeColor>${box(p)}<ObjectName>${esc(name)}</ObjectName>${OWN}</AttributeList><ObjectList>${ev('Press', nc ? 'ResetBit' : 'SetBit')}${ev('Release', nc ? 'SetBit' : 'ResetBit')}${font(13, true)}${mlText('TextOff', it.text || '', true)}${mlText('TextOn', it.text || '', true)}</ObjectList></Hmi.Screen.Button>`);
    }
  }
  const head = `<?xml version="1.0" encoding="utf-8"?>\n<Document>\n  <Engineering version="${esc(opt.version || 'V21')}" />\n`;
  const screen = renumber(head + `<Hmi.Screen.Screen ID="0"><AttributeList><ActiveLayer>0</ActiveLayer><BackColor>${rgb(back)}</BackColor><Height>${R(spec.screen.h)}</Height><Name>${esc(spec.screen.name)}</Name><Number>@@NUM@@</Number><Visible>true</Visible><Width>${R(spec.screen.w)}</Width></AttributeList><ObjectList>${mlText('HelpText', '')}<Hmi.Screen.ScreenLayer ID="0" CompositionName="Layers"><AttributeList><Index>0</Index><Name /><VisibleES>true</VisibleES></AttributeList><ObjectList>${items.join('')}</ObjectList></Hmi.Screen.ScreenLayer></ObjectList></Hmi.Screen.Screen>\n</Document>\n`);
  const tagXml = [];
  for (const t of tagMap.values()) {
    const ty = t.plcType || t.type, len = LEN[ty] || 2, ext = !!t.addr;
    const sc = t.scale;
    const attrs = `<AcquisitionTriggerMode>Visible</AcquisitionTriggerMode><AddressAccessMode>${ext ? 'Absolute' : 'Symbolic'}</AddressAccessMode><Coding>${ty === 'Real' ? 'IEEE754Float' : 'Binary'}</Coding><Length>${len}</Length><LinearScaling>${sc ? 'true' : 'false'}</LinearScaling><LogicalAddress>${esc(t.addr)}</LogicalAddress><Name>${esc(t.name)}</Name>` +
      (sc ? `<ScalingHmiHigh>${sc.hmiHigh}</ScalingHmiHigh><ScalingHmiLow>${sc.hmiLow}</ScalingHmiLow><ScalingPlcHigh>${sc.plcHigh}</ScalingPlcHigh><ScalingPlcLow>${sc.plcLow}</ScalingPlcLow>` : '');
    const links = (ext ? `<AcquisitionCycle TargetID="@OpenLink"><Name>100 ms</Name></AcquisitionCycle><Connection TargetID="@OpenLink"><Name>@@CONN@@</Name></Connection>` : '') +
      `<DataType TargetID="@OpenLink"><Name>${esc(ty)}</Name></DataType><HmiDataType TargetID="@OpenLink"><Name>${esc(HMITYPE[t.type] || t.type)}</Name></HmiDataType>`;
    tagXml.push(`<Hmi.Tag.Tag ID="0" CompositionName="Tags"><AttributeList>${attrs}</AttributeList><LinkList>${links}</LinkList><ObjectList>${mlText('Comment', t.desc || '')}${mlText('DisplayName', '')}${mlText('TagValue', '')}</ObjectList></Hmi.Tag.Tag>`);
  }
  const tags = renumber(head + `<Hmi.Tag.TagTable ID="0"><AttributeList><Name>${esc(opt.table || 'PlantBuilder')}</Name></AttributeList><ObjectList>${tagXml.join('')}</ObjectList></Hmi.Tag.TagTable>\n</Document>\n`);
  const graphics = [...new Set((spec.items || []).filter((i) => i.t === 'GraphicView' && i.p && i.p.Graphic).map((i) => i.p.Graphic))].map((n) => ({ src: n, name: gname(n) }));
  return { screen, tags, graphics, count: items.length, tagCount: tagMap.size };
}
/* every ID unique in the document: 0, 1, 2 ... in hex */
function renumber(xml) { let n = -1; return xml.replace(/\bID="[^"]*"/g, () => `ID="${(++n).toString(16).toUpperCase()}"`); }
/* the project graphic for one PNG (a graphic view links it as Picture) */
function graphicXml(name, file, version) {
  return `<?xml version="1.0" encoding="utf-8"?><Document><Engineering version="${esc(version || 'V21')}" /><Hmi.Globalization.MultiLingualGraphic ID="0"><AttributeList><DefaultDithering>false</DefaultDithering><DefaultImageStream external="path">${esc(file)}</DefaultImageStream><DefaultSmoothness>true</DefaultSmoothness><Name>${esc(name)}</Name></AttributeList></Hmi.Globalization.MultiLingualGraphic></Document>`;
}

module.exports = { build, graphicXml, rgb, scaleOf, formatOf, linear, shiftOf, pattern };

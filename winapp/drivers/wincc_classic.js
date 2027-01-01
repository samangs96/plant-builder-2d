/* Plant Builder 2D - WinCC Comfort / Advanced (classic HMI, TIA Portal) screen as SimaticML XML.
   Takes the same screen description as the WinCC Unified builder (PBHMI.tiaSpec) and writes:
     tags   one HMI tag table "PlantBuilder": absolute addresses of the I/O table on the PLC connection
            (the name @@CONN@@ is replaced by tia.ps1 with the panel's first connection)
     screen one screen, number @@NUM@@ (tia.ps1 picks a free one), objects with range animations,
            process values and button events (SetBit / ResetBit), no scripts
     graphics the PNG pictures as project graphics (name + "_png")
   tia.ps1 imports them with TIA Portal Openness and compiles the panel. */
'use strict';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rgb = (h, d) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(h || ''));
  if (!m) return d || '0, 0, 0';
  const n = parseInt(m[1], 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
};
const R = (x) => Math.round(+x || 0);
const LEN = { Bool: 1, Int: 2, UInt: 2, Word: 2, DInt: 4, UDInt: 4, DWord: 4, Real: 4 };
const CULT = 'en-US';

function mlText(comp, text, body) {
  const t = text ? (body ? `<Text><body><p>${esc(text)}</p></body></Text>` : `<Text>${esc(text)}</Text>`) : '<Text />';
  return `<MultilingualText ID="0" CompositionName="${comp}"><ObjectList><MultilingualTextItem ID="0" CompositionName="Items"><AttributeList><Culture>${CULT}</Culture>${t}</AttributeList></MultilingualTextItem></ObjectList></MultilingualText>`;
}
/* the plant's pixel font size as panel points (the panel draws points larger than the plant's pixels) */
const fpt = (size) => Math.max(6, Math.round((+size || 13) * 0.7));
/* how many characters fit in a field of this width (Arial digits are about 0.56 of the font height) */
const fits = (w, size) => Math.floor((Math.max(8, +w || 0) - 6) / (fpt(size) * 1.333 * 0.56));
function font(size, bold) {
  return `<Hmi.Globalization.MultiLingualFont ID="0" CompositionName="Font"><ObjectList><Hmi.Globalization.FontItem ID="0" CompositionName="Items"><AttributeList><Culture>${CULT}</Culture><FontFamily>Arial</FontFamily><FontSize>${fpt(size)}</FontSize><FontStyle>${bold ? 'Bold' : 'Regular'}</FontStyle></AttributeList></Hmi.Globalization.FontItem></ObjectList></Hmi.Globalization.MultiLingualFont>`;
}
/* color by tag value: one range per mapping entry (the panel has no scripts here) */
function rangeAnim(mp) {
  if (!mp || !mp.tag || !(mp.entries || []).length) return '';
  const ranges = mp.entries.map((e) => `<Hmi.Dynamic.Range ID="0" CompositionName="RangeValues"><AttributeList><BackColor>${rgb(e.v)}</BackColor><FlashingType>No</FlashingType><ForeColor>${rgb(e.v)}</ForeColor><LowerLimit>${R(e.from)}</LowerLimit><UpperLimit>${R(e.to)}</UpperLimit></AttributeList></Hmi.Dynamic.Range>`).join('');
  return `<Hmi.Dynamic.RangeAppearanceAnimation ID="0" CompositionName="Animations"><AttributeList><Name>RangeAppearanceAnimation</Name></AttributeList><ObjectList><Hmi.Dynamic.TagElementTrigger ID="0" CompositionName="RangeTag"><LinkList><Tag TargetID="@OpenLink"><Name>${esc(mp.tag)}</Name></Tag></LinkList></Hmi.Dynamic.TagElementTrigger>${ranges}</ObjectList></Hmi.Dynamic.RangeAppearanceAnimation>`;
}
const colorMap = (it) => (it.maps || []).find((m) => m.prop === 'BackColor');
const box = (p) => `<Height>${Math.max(1, R(p.Height))}</Height><Left>${R(p.Left)}</Left><Top>${R(p.Top)}</Top><Width>${Math.max(1, R(p.Width))}</Width>`;

/* a scaled value (Unified script "Read() * k + b" or "Read()*a/b") becomes an HMI tag with linear scaling */
function scaleOf(code) {
  let m = /Read\(\)\s*\*\s*([-\d.e]+)\s*\+\s*([-\d.e]+)/.exec(code || '');
  if (m) return { k: +m[1], b: +m[2] };
  m = /Read\(\)\s*\*\s*([-\d.e]+)\s*\/\s*([-\d.e]+)/.exec(code || '');
  if (m) return { k: +m[1] / +m[2], b: 0 };
  return null;
}
/* "{I} %", "{F1} mm" -> pattern and unit */
function formatOf(fmt, vt) {
  const m = /\{([IF])(\d?)\}\s*(.*)/.exec(fmt || '{I}') || [];
  const dec = m[1] === 'F' ? +(m[2] || 1) : 0;
  /* a decimal pattern longer than 6 places is refused by the compiler (9999.9 works) */
  const ints = dec ? Math.max(1, 5 - dec) : (vt === 'DInt' ? 7 : 5);
  return { pattern: (dec ? '9'.repeat(ints) + '.' + '9'.repeat(dec) : '9'.repeat(ints)), unit: (m[3] || '').trim(), dec };
}

function build(spec, opt) {
  opt = opt || {};
  const items = [], tagMap = new Map(), names = new Set();
  const gname = (n) => n + '_png';
  let back = '#eef1f4';
  const uname = (n) => { let s = String(n).replace(/[^\w]/g, '_').slice(0, 120) || 'PB_obj', k = 1, u = s; while (names.has(u)) u = s + '_' + (++k); names.add(u); return u; };
  for (const t of spec.hmiTags || []) tagMap.set(t.name, { name: t.name, type: t.type || 'Bool', addr: t.addr || '', desc: t.desc || '' });
  const need = (n, type) => { if (n && !tagMap.has(n)) tagMap.set(n, { name: n, type: type || 'Bool', addr: '' }); };
  for (const it of spec.items || []) {
    const p = it.p || {};
    if (it.back) { back = p.BackColor || back; continue; }
    const name = uname(it.name);
    if (it.t === 'GraphicView') {
      if (!p.Graphic) continue;
      items.push(`<Hmi.Screen.GraphicView ID="0" CompositionName="ScreenItems"><AttributeList><BackFillStyle>Transparent</BackFillStyle>${box(p)}<ObjectName>${esc(name)}</ObjectName></AttributeList><LinkList><Picture TargetID="@OpenLink"><Name>${esc(gname(p.Graphic))}</Name></Picture></LinkList></Hmi.Screen.GraphicView>`);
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
      items.push(`<Hmi.Screen.TextField ID="0" CompositionName="ScreenItems"><AttributeList><BackFillStyle>Transparent</BackFillStyle><BorderWidth>0</BorderWidth><FitToLargest>true</FitToLargest><ForeColor>${rgb(p.ForeColor, '55, 71, 79')}</ForeColor>${box(Object.assign({}, p, { Width: Math.max(R(p.Width), Math.min(Math.round(R(p.Width) * 1.3) + 4, R(spec.screen.w) - R(p.Left))) }))}<HorizontalAlignment>Left</HorizontalAlignment><LeftMargin>0</LeftMargin><ObjectName>${esc(name)}</ObjectName><RightMargin>0</RightMargin><TopMargin>0</TopMargin><BottomMargin>0</BottomMargin><VerticalAlignment>Middle</VerticalAlignment></AttributeList><ObjectList>${font(p['Font.Size'] || 10)}${mlText('Text', it.text, true)}</ObjectList></Hmi.Screen.TextField>`);
    } else if (it.t === 'IOField') {
      let tag = it.value || ((it.tags || []).find((x) => x.prop === 'ProcessValue') || {}).tag;
      if (!tag) continue;
      const sc = (it.scripts || []).map((s) => scaleOf(s.code)).find(Boolean);
      let f = formatOf(p.OutputFormat, it.vt);
      if (sc && (sc.k !== 1 || sc.b !== 0)) {
        /* a Comfort/Advanced panel shows no decimal point for an integer tag: the raw value with its factor in the unit */
        need(tag, it.vt || 'Int');
        const k = +sc.k.toPrecision(6);
        f = formatOf(`{I} ${sc.b ? '' : 'x' + k + ' '}${f.unit}`.trim(), it.vt);
      } else {
        need(tag, it.vt || 'Int');
        if (f.dec && (tagMap.get(tag) || {}).type !== 'Real') f = formatOf(`{I} ${f.unit}`, it.vt);
      }
      {
        /* a long unit ("x0.1 mm/s") in a small field: keep the factor only, the digits matter more */
        if (f.unit.indexOf(' ') > 0 && fits(p.Width, p['Font.Size'] || 10) - f.unit.length - 1 < 5) f.unit = f.unit.split(' ')[0];
        const room = fits(p.Width, p['Font.Size'] || 10) - (f.unit ? f.unit.length + 1 : 0);
        const intDigits = f.pattern.split('.')[0].length, want = Math.max(2, Math.min(intDigits, room - (f.dec ? f.dec + 1 : 0)));
        if (want < intDigits) f.pattern = '9'.repeat(want) + (f.dec ? '.' + '9'.repeat(f.dec) : '');
      }
      const fh = Math.round(fpt(p['Font.Size'] || 10) * 1.333) + 7, grow = Math.max(0, fh - R(p.Height));
      const pb = Object.assign({}, p, { Height: R(p.Height) + grow, Top: R(p.Top) - Math.floor(grow / 2) });
      items.push(`<Hmi.Screen.IOField ID="0" CompositionName="ScreenItems"><AttributeList><BackColor>${rgb(p.BackColor, '255, 255, 255')}</BackColor><BorderWidth>${R(p.BorderWidth) ? 1 : 0}</BorderWidth><BottomMargin>0</BottomMargin><ForeColor>${rgb(p.ForeColor, '38, 50, 56')}</ForeColor><FormatPattern>${esc(f.pattern)}</FormatPattern>${box(pb)}<HorizontalAlignment>Right</HorizontalAlignment><LeftMargin>1</LeftMargin><Mode>Output</Mode><ObjectName>${esc(name)}</ObjectName><RightMargin>1</RightMargin><TopMargin>0</TopMargin><Unit>${esc(f.unit)}</Unit></AttributeList><ObjectList>${font(p['Font.Size'] || 10)}<Hmi.Screen.Property ID="0" CompositionName="Properties"><AttributeList><Name>ProcessValue</Name></AttributeList><ObjectList><Hmi.Dynamic.TagConnectionDynamic ID="0" CompositionName="Dynamic"><AttributeList><Indirect>false</Indirect></AttributeList><LinkList><Tag TargetID="@OpenLink"><Name>${esc(tag)}</Name></Tag></LinkList></Hmi.Dynamic.TagConnectionDynamic></ObjectList></Hmi.Screen.Property></ObjectList></Hmi.Screen.IOField>`);
    } else if (it.t === 'Button') {
      const tag = it.tap; if (!tag) continue;
      need(tag, 'Bool');
      /* a normally closed button (stop, emergency stop) is 1 when not pressed */
      const down = (it.events || []).find((e) => e.ev === 'Down'), nc = down ? /Write\(false\)/.test(down.code) : !!it.nc;
      const ev = (evName, fn) => `<Hmi.Event.Event ID="0" CompositionName="Events"><AttributeList><Name>${evName}</Name></AttributeList><ObjectList><Hmi.Event.FunctionListEventHandler ID="0" CompositionName="EventHandler"><ObjectList><Hmi.Event.FunctionListEntry ID="0" CompositionName="FunctionListEntries"><AttributeList><Name>${fn}</Name><Type>SystemFunction</Type></AttributeList><ObjectList><Hmi.Event.FunctionListEntryParameter ID="0" CompositionName="Parameters"><AttributeList><Name>Tag</Name></AttributeList><LinkList><Value TargetID="@OpenLink"><Name>${esc(tag)}</Name></Value></LinkList></Hmi.Event.FunctionListEntryParameter></ObjectList></Hmi.Event.FunctionListEntry></ObjectList></Hmi.Event.FunctionListEventHandler></ObjectList></Hmi.Event.Event>`;
      items.push(`<Hmi.Screen.Button ID="0" CompositionName="ScreenItems"><AttributeList><BackColor>${rgb(p.BackColor, '94, 53, 177')}</BackColor><BackFillStyle>Solid</BackFillStyle><BorderWidth>1</BorderWidth><ForeColor>${rgb(p.ForeColor, '255, 255, 255')}</ForeColor>${box(p)}<ObjectName>${esc(name)}</ObjectName></AttributeList><ObjectList>${ev('Press', nc ? 'ResetBit' : 'SetBit')}${ev('Release', nc ? 'SetBit' : 'ResetBit')}${font(13, true)}${mlText('TextOff', it.text || '', true)}${mlText('TextOn', it.text || '', true)}</ObjectList></Hmi.Screen.Button>`);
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
      `<DataType TargetID="@OpenLink"><Name>${esc(ty)}</Name></DataType><HmiDataType TargetID="@OpenLink"><Name>${esc(t.type)}</Name></HmiDataType>`;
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

module.exports = { build, graphicXml, rgb, scaleOf, formatOf };

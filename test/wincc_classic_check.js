/* WinCC Comfort/Advanced (classic) screen: offline checks of the SimaticML that tia.ps1 imports.
   A wrong import can close TIA Portal V21, so everything TIA would refuse is caught here first.
   Needs the screen description of a plant: node test/wincc_classic_check.js [spec.json]
   (made by test/spec_dump.py; without it a small built-in plant is used). */
'use strict';
const fs = require('fs'), path = require('path');
const C = require('../winapp/drivers/wincc_classic.js');
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
const file = process.argv[2] || '/tmp/pv/spec.json';
const spec = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {
  screen: { name: 'PB_test', w: 1280, h: 800 },
  hmiTags: [{ name: 'M_Run', type: 'Bool', addr: '%Q0.0' }, { name: 'M_Vib', type: 'Int', addr: '%IW64' }, { name: 'AI1_Msg', type: 'Int', addr: '%IW66' }, { name: 'AI1_Relearn', type: 'Bool', addr: '%Q0.1' }],
  items: [
    { t: 'Rectangle', name: 'back', back: true, p: { BackColor: '#eef1f4' } },
    { t: 'Text', name: 'T1', text: 'Mixer <1> & "2"', p: { Left: 10, Top: 10, Width: 80, Height: 14, 'Font.Size': 10 } },
    { t: 'Circle', name: 'L1', p: { CenterX: 20, CenterY: 40, Radius: 6 }, maps: [{ prop: 'BackColor', tag: 'M_Run', entries: [{ from: 0, to: 0, v: '#90a4ae' }, { from: 1, to: 1, v: '#43a047' }] }] },
    { t: 'IOField', name: 'V1', value: 'M_Vib', vt: 'Int', p: { Left: 40, Top: 30, Width: 60, Height: 18, OutputFormat: '{F1} mm/s' }, scripts: [{ code: 'return Tags("M_Vib").Read() * 0.1 + 0;' }] },
    { t: 'Circle', name: 'R1', p: { CenterX: 20, CenterY: 60, Radius: 5 }, maps: [{ prop: 'BackColor', tag: 'AI1_Msg', entries: [{ from: 4, to: 4, v: '#e53935' }] }] },
    { t: 'Button', name: 'B1', text: 'Maintenance done', tap: 'AI1_Relearn', p: { Left: 10, Top: 80, Width: 120, Height: 24 }, events: [{ ev: 'Down', code: 'Tags("AI1_Relearn").Write(true);' }] },
    { t: 'GraphicView', name: 'G1', p: { Left: 200, Top: 10, Width: 50, Height: 50, Graphic: 'PB_test_MOT1' } },
  ],
};
const r = C.build(spec, {});
for (const [n, x] of [['screen', r.screen], ['tags', r.tags]]) {
  ok(/^<\?xml/.test(x) && /<\/Document>\s*$/.test(x), n + ': a whole document');
  const ids = [...x.matchAll(/\bID="([0-9A-F]+)"/g)].map((m) => m[1]);
  ok(ids.length && new Set(ids).size === ids.length, n + ': IDs unique');
  ok(!/&(?!(amp|lt|gt|quot|apos);)/.test(x), n + ': & escaped');
  ok(!/<p>[^<]*[<>][^<]*<\/p>/.test(x) && !/<p>[^<]*<(?!\/p>)/.test(x), n + ': text escaped');
}
ok(/<Number>@@NUM@@<\/Number>/.test(r.screen), 'screen number left to tia.ps1');
ok(/@@CONN@@/.test(r.tags), 'connection left to tia.ps1');
/* things TIA Portal refused while this was built */
ok(!/<Graphic TargetID/.test(r.screen), 'a graphic view links its picture as Picture');
const reals = new Set([...r.tags.matchAll(/<Name>([^<]+)<\/Name>(?:(?!<\/Hmi\.Tag\.Tag>).)*?<HmiDataType [^>]*><Name>Real</g)].map((m) => m[1]));
for (const x of r.screen.split('<Hmi.Screen.IOField ').slice(1)) if (/<FormatPattern>[^<]*\./.test(x)) ok(reals.has((/<Tag TargetID="@OpenLink"><Name>([^<]+)/.exec(x) || [])[1]), 'no decimal point on integer tags');
for (const x of r.screen.split('<Hmi.Screen.').slice(1)) { const t = x.split(' ')[0]; if (/^(Circle|Rectangle|GraphicView|TextField|IOField|Button)$/.test(t)) ok(/^(TextField|IOField|Button)$/.test(t) === x.split('</AttributeList>')[0].includes('<UseDesignColorSchema>false<'), 'own look only where the panel takes it: ' + t); }
ok(!/<EdgeStyle>None/.test(r.screen), 'EdgeStyle has a valid value');
for (const m of r.tags.matchAll(/<HmiDataType [^>]*><Name>([^<]+)</g)) ok(/^(Bool|S?Int|US?Int|U?DInt|Real|LReal|WString)$/.test(m[1]), 'HMI data type the panel has: ' + m[1]);
/* every object inside the screen (TIA warns "position or size of the object is invalid") */
for (const m of r.screen.matchAll(/<Height>(\d+)<\/Height><Left>(-?\d+)<\/Left>(?:<[^>]+>[^<]*<\/[^>]+>)*?<Top>(-?\d+)<\/Top>(?:<[^>]+>[^<]*<\/[^>]+>)*?<Width>(\d+)<\/Width>/g)) {
  const [h, l, t, w] = [+m[1], +m[2], +m[3], +m[4]];
  if (l < 0 || t < 0 || l + w > spec.screen.w || t + h > spec.screen.h) { ok(false, `object outside the screen: left ${l} top ${t} width ${w} height ${h}`); break; }
}
/* every tag a screen object uses is in the table */
const tags = new Set([...r.tags.matchAll(/<Hmi\.Tag\.Tag [^>]*><AttributeList>.*?<Name>([^<]+)<\/Name>/g)].map((m) => m[1]));
const used = new Set([...r.screen.matchAll(/<(?:Tag|Value) TargetID="@OpenLink"><Name>([^<]+)<\/Name>/g)].map((m) => m[1].replace(/&amp;/g, '&')));
for (const t of used) ok(tags.has(t), 'tag in the table: ' + t);
ok(r.count > 0 && r.tagCount === tags.size, 'counts');
/* a stop / emergency stop button is 1 when not pressed */
const nc = (spec.items || []).find((i) => i.t === 'Button' && (i.events || []).some((e) => e.ev === 'Down' && /Write\(false\)/.test(e.code)));
if (nc) ok(new RegExp('<ObjectName>' + nc.name + '</ObjectName>').test(r.screen), 'nc button present');
const pressSet = [...r.screen.matchAll(/<Name>Press<\/Name>.*?<Name>(SetBit|ResetBit)<\/Name>/g)].map((m) => m[1]);
ok(pressSet.includes('SetBit'), 'buttons set their bit on press');
/* value fields: decimal point, scales, types, and fields at the edge of a small screen */
{
  const fld = (name, tag, vt, fmt, code, more) => ({ t: 'IOField', name, value: tag, vt, p: Object.assign({ Left: 10, Top: 20, Width: 90, Height: 14, 'Font.Size': 10, OutputFormat: fmt }, more), scripts: code ? [{ code: 'return Tags("x").Read() ' + code + ';' }] : [] });
  const t = (name, type, addr) => ({ name, type, addr });
  const q = C.build({ screen: { name: 'PB_v', w: 800, h: 480 }, hmiTags: [t('A', 'Int', '%IW64'), t('B', 'Int', '%IW66'), t('D', 'DInt', '%ID68'), t('E', 'Real', '%ID72'), t('F', 'DWord', '%ID76'), t('G', 'Int', '')], items: [
    fld('f1', 'A', 'Int', '{F1} mm', '* 0.1 + 0'), fld('f2', 'B', 'Int', '{I} %', '* 100 / 27648'), fld('f3', 'B', 'Int', '{F1} C', '* 0.25 - 10'), fld('f4', 'D', 'DInt', '{F2} mm', '* 0.01 + 0'),
    fld('f5', 'E', 'Real', '{F2}', '* 1.8 + 32'), fld('f6', 'F', 'DWord', '{I}', ''), fld('f7', 'E', 'Real', '{F3}', '', { Width: 30 }), fld('f8', 'A', 'Int', '{I}', '', { Top: 0, Height: 8 }), fld('f9', 'A', 'Int', '{I}', '', { Top: 470, Height: 9 }),
    fld('g1', 'G', 'Int', '{I} %', '* 100 / 27648'), fld('ex', 'A', 'Int', '{F2} V', '* 1e-3 + 0'), { t: 'Rectangle', name: 'F1', p: { Left: 0, Top: 0, Width: 9, Height: 9 } }] }, {});
  const f = (n) => { const m = q.screen.split('<Hmi.Screen.IOField ').find((x) => x.includes('<ObjectName>' + n + '</ObjectName>')) || '', g = (k) => (new RegExp('<' + k + '>([^<]*)</' + k + '>').exec(m) || [])[1]; return { pat: g('FormatPattern'), shift: g('ShiftDecimalPoint'), unit: g('Unit'), top: +g('Top'), h: +g('Height'), tag: (/TargetID="@OpenLink"><Name>([^<]+)/.exec(m) || [])[1] }; };
  const sc = (n) => { const m = q.tags.split('<Hmi.Tag.Tag ').find((x) => x.includes('<Name>' + n + '</Name>')) || '', g = (k) => +(new RegExp('<' + k + '>([^<]*)</').exec(m) || [])[1]; return (v) => g('ScalingHmiLow') + (v - g('ScalingPlcLow')) * (g('ScalingHmiHigh') - g('ScalingHmiLow')) / (g('ScalingPlcHigh') - g('ScalingPlcLow')); };
  ok(f('f1').shift === '1' && f('f1').tag === 'A' && f('f1').unit === 'mm', 'factor 0.1: the field moves the decimal point');
  ok(f('f1').pat.length >= 6, 'room for 1382.4');
  ok(f('f4').shift === '2' && f('ex').shift === '3', 'factors 0.01 and 1e-3');
  ok(f('f2').tag === 'B_Scaled' && Math.abs(sc('B_Scaled')(13824) - 50) < 0.01 && !f('f2').shift, 'level in %: a scaled tag');
  ok(f('f3').tag === 'B_Scaled2' && Math.abs(sc('B_Scaled2')(200) - 40) < 0.01, 'scale with a minus offset, a second scale of one tag');
  ok(f('f5').tag === 'E_Scaled' && Math.abs(sc('E_Scaled')(100) - 212) < 0.01 && /\./.test(f('f5').pat), 'Real: scaled, with decimals');
  for (const [k, b] of [[2, 0], [1.8, 32], [0.25, -10], [100 / 27648, 0], [0.0005, 3]]) { const l = C.linear(k, b), v = (x) => l.hmiLow + (x - l.plcLow) * (l.hmiHigh - l.hmiLow) / (l.plcHigh - l.plcLow); ok(l && Math.abs(v(1000) - (1000 * k + b)) < 0.6 && Math.abs(l.hmiHigh) <= 32000, 'linear ' + k + ' ' + b); }
  ok(C.linear(0, 25, true) === null && C.pattern('Int', 0, 2, 3).length === 5, 'factor 0; places for a moved decimal point');
  ok(f('f6').pat.length === 10, 'DWord: 10 digits');
  ok(f('f7').pat.length <= 5, 'small Real field: the pattern fits');
  ok(f('f8').top >= 0 && f('f9').top + f('f9').h <= 480, 'fields stay inside the screen');
  ok(f('g1').tag === 'G' && /^x/.test(f('g1').unit), 'no address, no scaled tag');
  ok(/<ObjectName>F1_2</.test(q.screen), 'object names differ in more than upper and lower case');
  ok(!q.tags.includes('NaN') && !q.screen.includes('NaN'), 'no NaN');
}
console.log(fails ? fails + ' failed' : `wincc classic: ${r.count} objects, ${r.tagCount} tags, ${r.graphics.length} pictures, all checks passed`);
process.exit(fails ? 1 : 0);

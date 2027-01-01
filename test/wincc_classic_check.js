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
ok(!/<FormatPattern>[^<]*\.[^<]*<\/FormatPattern>/.test(r.screen), 'no decimal point on integer tags');
ok(!/<EdgeStyle>None/.test(r.screen), 'EdgeStyle has a valid value');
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
console.log(fails ? fails + ' failed' : `wincc classic: ${r.count} objects, ${r.tagCount} tags, ${r.graphics.length} pictures, all checks passed`);
process.exit(fails ? 1 : 0);

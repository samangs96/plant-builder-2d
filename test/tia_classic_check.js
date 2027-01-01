/* Offline check of the classic HMI import (tia_classic.ps1) with an imitation of TIA Portal Openness.
   Needs PowerShell 7 (pwsh, or its path in PWSH); skipped without it. Two plants: the built-in one of
   wincc_classic_check.js and a small second one that shares one tag name with it. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const C = require('../winapp/drivers/wincc_classic.js');
const pwsh = process.env.PWSH || 'pwsh';
if (spawnSync(pwsh, ['-v']).error) { console.log('tia classic: skipped (no PowerShell 7)'); process.exit(0); }
const plant = (name, tags, byte = 0) => ({ screen: { name, w: 1280, h: 800 }, hmiTags: tags.map((n, i) => ({ name: n, type: 'Bool', addr: '%I' + (byte + i) + '.0' })),
  items: [{ t: 'GraphicView', name: 'G1', p: { Left: 1, Top: 1, Width: 50, Height: 50, Graphic: name + '_M1' } }, { t: 'Text', name: 'T', text: 'A & B', p: { Left: 9, Top: 9, Width: 40, Height: 12 } },
    ...tags.map((n, i) => ({ t: 'Circle', name: 'L' + i, p: { CenterX: 90 + 20 * i, CenterY: 40, Radius: 6 }, maps: [{ prop: 'BackColor', tag: n, entries: [{ from: 1, to: 1, v: '#43a047' }] }] }))] });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pbc_'));
for (const [d, spec] of [['one', plant('PB_one', ['CV1_Run', 'M1_Run'])], ['two', plant('PB_two', ['CV1_Run', 'TK1_Full', 'TK1_Empty'])], ['three', plant('PB_three', ['CV1_Run', 'X1'], 50)]]) {
  const r = C.build(spec, {}), p = path.join(dir, d); fs.mkdirSync(p);
  fs.writeFileSync(path.join(p, 'screen.xml'), r.screen); fs.writeFileSync(path.join(p, 'tags.xml'), r.tags);
  for (const g of r.graphics) fs.writeFileSync(path.join(p, g.name + '.xml'), C.graphicXml(g.name, 'x.png'));
  fs.writeFileSync(path.join(p, 'job.json'), JSON.stringify({ cmd: 'build_classic', dir: p, name: spec.screen.name, count: r.count, tagCount: r.tagCount, graphics: r.graphics, hmi: '' }));
}
const q = spawnSync(pwsh, ['-NoProfile', '-File', path.join(__dirname, 'tia_classic_mock.ps1'), dir], { encoding: 'utf8', env: Object.assign({ DOTNET_SYSTEM_GLOBALIZATION_INVARIANT: '1' }, process.env) });
process.stdout.write(q.stdout || ''); if (q.stderr) process.stdout.write(q.stderr); process.exit(q.status ? 1 : 0);

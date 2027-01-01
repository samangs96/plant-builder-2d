// Node checks for the agents that belong to one project.
require('../src/core.js'); require('../src/ai.js'); require('../src/agents.js'); require('../src/presets.js');
const PB = globalThis.PB, P = globalThis.PB_PRESETS, G = PB.AGENTS, assert = require('assert'); let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const big = 'x'.repeat(G.MAX.file);
ok(G.clean(undefined).length === 0 && G.clean('x').length === 0 && G.clean([null, 5, 'a']).length === 0, 'bad input');
const c = G.clean([{ id: 'ag2', name: 'A' }, { id: 'ag2', name: 'B' }, { id: '<x>', name: '' }, { files: [{ name: 'a', text: big }, { name: 'b', text: big }, { name: 'c', text: big }, { name: 'a', text: 'again' }, { name: 'd', text: 5 }] }]);
ok(new Set(c.map((x) => x.id)).size === 4 && c.every((x) => /^ag\d+$/.test(x.id)) && c[0].id === 'ag2' && c[2].name === 'My agent', 'own ids');
ok(c[3].files.length === 2, 'size limit for all files');
ok(G.clean(Array.from({ length: 30 }, () => ({}))).length === G.MAX.agents, 'number of agents');
ok(G.fileText('a.pdf', '%PDF-1.7').error && G.fileText('a.docx', 'PK\u0003\u0004').error && G.fileText('e', ' ').error && G.fileText('b', big + 'x').error && G.fileText('ok.scl', 'A := 1;').text, 'file check');
const ag = G.clean([{ name: 'X', job: 'J', know: 'K', files: [{ name: 'a.scl', text: Array.from({ length: 3000 }, (_, i) => 'line ' + (i + 1)).join('\r\n') }, { name: 'b.txt', text: 'Motor M7\nnext' }] }])[0];
let r = G.readFile(ag, { find: 'm7' }); ok(r.found === 1 && r.hits[0].file === 'b.txt' && r.hits[0].line === 1, 'find');
let from = 1, all = 0, k = 0; do { r = G.readFile(ag, { file: 'A.SCL', from }); all += r.to - r.from + 1; from = r.next; k++; } while (from && k < 50); ok(all === 3000 && k > 1, 'reads a long file in parts');
ok(G.readFile(ag, { file: 'c' }).error && G.readFile(ag, {}).files.length === 2 && G.readFile(null, { find: 'x' }).error, 'wrong names');
G.teach(ag, 'Q?', 'one'); G.teach(ag, 'q?', 'two'); ok(ag.taught.length === 1 && ag.taught[0].a === 'two' && !G.teach(ag, 'z', ' '), 'a new correction replaces the old one');
const s = G.system(ag, 'Plant 1'); ok(['J', 'K', 'two', 'a.scl', 'Plant 1'].every((t) => s.includes(t)) && !s.includes('line 17') && G.tools(ag).some((t) => t.name === 'project_file') && !G.tools(null).some((t) => t.name === 'project_file'), 'what goes with a question');
const sc = JSON.parse(JSON.stringify(P.drives)); sc.agents = [ag]; ok(!JSON.stringify(G.without(sc)).includes('Motor M7') && sc.agents, 'not in the exports');
const sim = new PB.Sim(sc, 5); for (let i = 0; i < 400; i++) sim.step(0.05); const sn = PB.AI.snapshot(sim); ok(sn.device_agents.length && sn.device_agents[0].watches && sn.device_agents[0].state, 'device agents in the plant state');
console.log('agents_check: ' + n + ' checks OK');

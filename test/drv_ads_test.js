// TwinCAT ADS driver logic with the ads-client calls replaced by an in-memory PLC (no TwinCAT here).
const path = require('path');
const ads = require(path.join(__dirname, '..', 'winapp', 'node_modules', 'ads-client'));
const mem = {}; const syms = {}; let off = 0;
const add = (n, type, size) => { syms['PlantIO.' + n] = { indexGroup: 0x4040, indexOffset: off, size, type }; mem[off] = Buffer.alloc(size); off += 8; };
add('OP1_Start', 'BOOL', 1); add('OP1_Stop', 'BOOL', 1); add('TK1_Lvl', 'INT', 2); add('CV1_Run', 'BOOL', 1); add('LT1_G', 'BIT', 1); add('SPD', 'REAL', 4);
Object.assign(ads.Client.prototype, {
  connect: async function () { return { targetAmsNetId: '127.0.0.1.1.1' }; },
  disconnect: async function () {},
  on: function () { return this; },
  getSymbol: async function (p) { if (!syms[p]) { const e = new Error('ADS 1808 symbol not found'); throw e; } return syms[p]; },
  writeRawMulti: async function (cmds) { return cmds.map((c) => { c.value.copy(mem[c.indexOffset]); return { success: true }; }); },
  readRawMulti: async function (cmds) {
    // tiny PLC: CV1_Run = Start latched and Stop; LT1_G = Lvl > 100; SPD = 1.5
    if (mem[syms['PlantIO.OP1_Start'].indexOffset][0]) this._l = true;
    if (!mem[syms['PlantIO.OP1_Stop'].indexOffset][0]) this._l = false;
    mem[syms['PlantIO.CV1_Run'].indexOffset][0] = this._l ? 1 : 0;
    mem[syms['PlantIO.LT1_G'].indexOffset][0] = mem[syms['PlantIO.TK1_Lvl'].indexOffset].readInt16LE(0) > 100 ? 1 : 0;
    mem[syms['PlantIO.SPD'].indexOffset].writeFloatLE(1.5, 0);
    return cmds.map((c) => ({ success: true, value: mem[c.indexOffset].subarray(0, c.size) }));
  },
});
const A = require(path.join(__dirname, '..', 'winapp', 'drivers', 'ads.js'));
(async () => {
  const fails = [];
  const sig = [['OP1_Start', 'I', 'Bool'], ['OP1_Stop', 'I', 'Bool'], ['TK1_Lvl', 'I', 'Int'], ['CV1_Run', 'Q', 'Bool'], ['LT1_G', 'Q', 'Bool'], ['SPD', 'Q', 'Int'], ['NOPE', 'Q', 'Bool']].map(([tag, d, t]) => ({ tag, d, t }));
  const d = new A();
  const r = await d.connect({ ams: '127.0.0.1.1.1', port: 851, adsPrefix: 'PlantIO.', signals: sig }); console.log(r);
  if (r.missing.join() !== 'NOPE') fails.push('missing');
  let x = await d.exchange({ OP1_Start: true, OP1_Stop: true, TK1_Lvl: 4000 }); console.log(x);
  if (x.values.CV1_Run !== true || x.values.LT1_G !== true || Math.abs(x.values.SPD - 1.5) > 1e-6) fails.push('values ' + JSON.stringify(x.values));
  x = await d.exchange({ OP1_Start: false, OP1_Stop: false, TK1_Lvl: 50 }); console.log(x.values);
  if (x.values.CV1_Run !== false || x.values.LT1_G !== false) fails.push('after stop');
  try { await new A().connect({ ams: 'bad id', signals: sig }); fails.push('bad ams accepted'); } catch (e) { console.log('bad ams ->', e.message); }
  console.log(fails.length ? 'FAILED: ' + fails.join('; ') : 'ads driver logic passed');
  process.exit(fails.length ? 1 : 0);
})();

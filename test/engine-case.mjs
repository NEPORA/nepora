// One situation for the real engine, with a stand-in chain, wallet and trader. Started by engine.test.mjs.
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';

const [, , name] = process.argv, dir = process.env.NEPORA_DATA;
const token = '0x1111111111111111111111111111111111111111', E = 10n ** 18n;
const F = globalThis.F = { buys: [], sells: 0, held: 1000n, asked: [], receipts: 'none', clock: 0 };
const realNow = Date.now;
Date.now = () => realNow() + F.clock;
const open = { token, symbol: 'X', key: {}, tokens: '1000', cost: String(E / 400n), value: String(E / 400n), at: Date.now() };
const book = (x) => fs.writeFileSync(path.join(dir, 'real.json'), JSON.stringify({ cash: '0', positions: [], history: [], today: { day: new Date().toISOString().slice(0, 10), result: '0' }, ...x }));
if (['gone', 'late', 'failing'].includes(name)) book({ positions: [name === 'late' ? { ...open, sale: { hash: '0xabc', out: String(E / 500n), at: Date.now() } } : open] });
if (name === 'dust') book({ trying: { token, symbol: 'X', key: {}, cost: String(E / 400n), at: Date.now(), had: '0', expect: '1000000' } });
if (name === 'fraction') fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ dailyLoss: 7.5 }));
const fakes = {
  './chain.js': `const F = globalThis.F, E = 10n ** 18n; let launched = false;
    export const tokenAbi = [], isRefusal = () => false, safeHead = async () => F.head ?? 100000n;
    export const node = { getGasPrice: async () => 1n, getBalance: async () => E, readContract: async () => F.held };
    export const voices = [1, 2, 3].map(() => ({ getTransactionReceipt: async () => { if (F.receipts === 'none') throw new Error('unknown'); return { status: F.receipts }; } }));
    export const newLaunches = async (from, to) => { if (to - from > 108000n) throw new Error('No provider could read that many blocks.'); return F.after && to > 100000n ? [{ token: '${token}', deployer: '${token}', block: to }] : (launched || !F.launch ? [] : (launched = true, [{ token: '${token}', deployer: '${token}', block: 99999n }])); };
    export const describe = async (l) => ({ ...l, key: {}, symbol: 'X', at: Date.now() - 200000 });
    export const measure = async (t, size) => ({ quoted: 1000n, size });
    export const quoteBuy = async () => 1000n, quoteSell = async () => E / 1000n;`,
  './trade.js': `const F = globalThis.F; export const trader = () => ({
    buy: async (...a) => { F.buys.push(a); return { tokens: 1000n, spent: a[1], hash: '0x1' }; },
    sell: async () => { F.sells++; throw Object.assign(new Error('reverted'), { gas: 1000n }); } });`,
  './wallet.js': `export const address = () => '0x2222222222222222222222222222222222222222', unlocked = () => true, client = () => ({}), create = () => {}, unlock = () => {}, lock = () => {};`,
  './agents.js': `const F = globalThis.F; export const runChecks = () => [{ name: 'a', value: '', ok: true }];
    export const opinion = async () => { if (F.slow) await new Promise((r) => F.asked.push(r)); return { sure: 99, say: 'ok' }; };`,
};
registerHooks({
  resolve: (s, c, next) => (s in fakes && c.parentURL?.endsWith('/app/src/engine.js') ? { url: 'fake:' + s, shortCircuit: true } : next(s, c)),
  load: (u, c, next) => (u.startsWith('fake:') ? { format: 'module', source: fakes[u.slice(5)], shortCircuit: true } : next(u, c)),
});
const later = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...a) => later(f, ms === 6000 ? 10 : ms, ...a);
const wait = (ms) => new Promise((r) => later(r, ms));
F.launch = ['pause', 'buy', 'fraction'].includes(name);
F.slow = name === 'pause';
if (['gone', 'late', 'dust'].includes(name)) F.held = name === 'dust' ? 5n : 0n;
if (name === 'late') F.receipts = 'success';
const { actions, start, state } = await import('../app/src/engine.js');
const out = {};
if (name === 'pause' || name === 'buy') { await actions.mode({ to: 'real', understood: true }); actions.pause({ on: false }); }
start();
if (name === 'pause') {
  while (F.asked.length < 2) await wait(5);
  actions.pause({ on: true });
  F.asked.forEach((r) => r());
}
await wait(250);
if (name === 'gone') { out.before = { open: state().positions.length, history: state().history.length }; F.clock = 11 * 60_000; await wait(250); F.clock = 22 * 60_000; await wait(250); }
if (name === 'slept') { out.before = state().problem; F.after = true; F.head = 500_000n; await wait(250); }
if (name === 'dust') { F.clock = 200_000; await wait(150); }
const s = state(), file = path.join(dir, s.mode + '.json');
const kept = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { today: { result: '0' } }; // no file means no trade
fs.writeFileSync(path.join(dir, 'out.json'), JSON.stringify({ ...out, open: s.positions.length, history: s.history, problem: s.problem, today: s.money.today, result: kept.today.result, trying: !!kept.trying, buys: F.buys, sells: F.sells, verdicts: s.tokens.map((t) => t.verdict) }, (_, x) => (typeof x === 'bigint' ? String(x) : x)));
process.exit(0);

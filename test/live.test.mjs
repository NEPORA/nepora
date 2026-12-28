// The website's live agents, with a stand-in chain so that every path is reached.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEther } from 'viem';
import { makeRoom } from '../src/live/room.js';

const good = { minutes: 20, buys: 90, sells: 45, buyers: 70, sellers: 30, holders: 85, change: 22, pool: 6, fee: 1, roundTrip: 3, creator: 0, largest: 4, ten: 18, launches: 1 };
const rules = { budget: 1, tradeShare: 5, maxOpen: 3, stop: 25, profit: 60, minutes: 60, sure: 60 };
function setup({ numbers = good, sure = 80, checks } = {}) {
  let clock = 1e12, sale = 1;
  const chain = {
    safeHead: async () => 100_000n,
    node: { getGasPrice: async () => 0n },
    newLaunches: async (from) => (from < 60_000n ? [{ token: '0xA', deployer: '0xD', block: 50_000n }] : []),
    countBuys: async () => new Map([['0xA', 9]]),
    describe: async (l) => ({ ...l, symbol: 'TEST', key: {} }),
    catchUp: async () => {},
    measure: async () => numbers,
    quoteBuy: async () => 1000n,
    quoteSell: async () => BigInt(Math.round(Number(parseEther('0.05')) * sale)),
    isRefusal: () => false,
  };
  const agents = { runChecks: () => checks ?? [{ name: 'Fee', value: '1%', ok: true, why: '' }], opinion: async () => ({ sure, say: 'Fine.' }) };
  const live = makeRoom({ chain, agents, settings: { ...rules }, now: () => clock });
  return { ...live, chain, price: (x) => { sale = x; }, wait: (ms) => { clock += ms; } };
}

test('a token that fails a check is refused and nothing is spent', async () => {
  const x = setup({ checks: [{ name: 'Fee', value: '9%', ok: false, why: 'the fee is too high' }] });
  await x.round();
  assert.equal(x.room.tokens[0].state, 'Refused');
  assert.equal(x.room.refused, 1);
  assert.equal(x.room.cash, parseEther('1'));
  assert.deepEqual([x.room.launched, x.room.bought], [1, 1]);
});
test('no trade when the agents are not sure enough', async () => {
  const x = setup({ sure: 59 });
  await x.round();
  assert.equal(x.room.tokens[0].state, 'No deal');
  assert.equal(x.room.trades.length, 0);
});
test('buys once with pretend money, then sells on a fall', async () => {
  const x = setup();
  await x.round();
  await x.round();
  assert.equal(x.room.tokens[0].state, 'Bought');
  assert.equal(x.room.trades.length, 1);
  assert.equal(x.room.cash, parseEther('0.95'));
  x.price(0.5);
  await x.round();
  assert.equal(x.room.tokens[0].state, 'Sold');
  assert.equal(x.room.cash, parseEther('0.975'));
  await x.round(x.room.tokens[0]);
  assert.equal(x.room.trades.length, 1);
});
test('sells when the time is up, and an unsellable token is kept', async () => {
  const x = setup();
  await x.round();
  x.price(0);
  x.wait(61 * 60_000);
  await x.round();
  assert.equal(x.room.tokens[0].state, 'Bought');
  x.price(1.1);
  await x.round();
  assert.match(x.room.trades[0].why, /time/);
});
test('a failed shared count does not stop the tokens from being checked', async () => {
  const x = setup({ sure: 59 });
  x.chain.catchUp = async () => { throw new Error('busy'); };
  await x.round();
  assert.equal(x.room.tokens[0].state, 'No deal');
  assert.equal(x.room.problem, '');
});
test('a server that is down is reported and tried again', async () => {
  const x = setup(), real = x.chain.newLaunches;
  x.chain.newLaunches = async () => { throw new Error('busy'); };
  await x.round();
  assert.equal(x.room.problem, 'busy');
  assert.equal(x.room.ready, false);
  x.chain.newLaunches = real;
  await x.round();
  assert.equal(x.room.problem, '');
  assert.equal(x.room.tokens.length, 1);
});
test('a tab that slept for many hours continues with new launches', async () => {
  const x = setup({ sure: 59 });
  await x.round();
  const [old] = x.room.tokens;
  old.seen = 100_000n;
  const limit = (from, to) => { if (to - from > 108_000n) throw new Error('No provider could read that many blocks.'); };
  x.chain.safeHead = async () => 500_000n;
  x.chain.newLaunches = async (from, to) => { limit(from, to); return from < 499_000n ? [{ token: '0xB', deployer: '0xD', block: 499_000n }] : []; };
  x.chain.measure = async (t) => { limit(t.seen ?? 499_000n, 500_000n); return good; };
  await x.round(old);
  assert.equal(x.room.problem, '');
  assert.equal(x.room.launched, 2);
  x.wait(200_000);
  await x.round(old);
  assert.equal(x.room.problem, '');
  assert.equal(x.room.tokens[0].token, '0xB');
});

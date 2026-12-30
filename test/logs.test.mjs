// Reading a long range of blocks when the free servers are busy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logs } from '../app/src/chain.js';

const HEAD = 200_000n, FROM = 100_000n, TO = 155_000n;
/** Stand-in servers. `busy` are the hosts that refuse to read logs. */
function servers(...busy) {
  const asked = [];
  globalThis.fetch = async (url, init) => {
    const { id, method, params } = JSON.parse(init.body), host = new URL(url).host;
    if (method === 'eth_getLogs') {
      asked.push({ host, from: BigInt(params[0].fromBlock), to: BigInt(params[0].toBlock) });
      if (busy.some((b) => host.includes(b))) return new Response('rate limit exceeded', { status: 429 });
    }
    return Response.json({ jsonrpc: '2.0', id, result: method === 'eth_blockNumber' ? `0x${HEAD.toString(16)}` : [] });
  };
  return asked;
}

test('two hours take one request, and a busy server is replaced without a gap', async () => {
  let asked = servers();
  await logs({}, FROM, TO);
  assert.equal(asked.length, 1);

  asked = servers('tenderly');
  await logs({}, FROM, TO);
  const second = asked.filter((x) => x.host.includes('daybreak')).sort((a, b) => Number(a.from - b.from));
  assert.equal(second[0].from, FROM);
  assert.equal(second.at(-1).to, TO);
  for (let i = 1; i < second.length; i++) assert.equal(second[i].from, second[i - 1].to + 1n);
  assert.ok(second.every((x) => x.to - x.from <= 1900n));

  // The busy server gets a rest: the next question goes straight to the other one
  asked = servers();
  await logs({}, FROM, TO);
  assert.ok(asked.every((x) => x.host.includes('daybreak')));
});
test('no answer from any server is an error, not an empty list', async () => {
  servers('tenderly', 'daybreak', 'thirdweb');
  await assert.rejects(logs({}, FROM, FROM + 500n));
  await assert.rejects(logs({}, 0n, 108_001n), /No provider/);
});

// Buys and sells a real, live token on a private copy of Robinhood Chain. Nothing reaches the real network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEther } from 'viem';
import { describe as about, newLaunches, node, quoteBuy, tokenAbi } from '../app/src/chain.js';
import { trader } from '../app/src/trade.js';
import { localChain, relay } from './chain.mjs';

const SERVERS = ['https://robinhood.drpc.org', 'https://robinhood-rpc.publicnode.com', 'https://robinhood-chain.gateway.tenderly.co'];

test('buy, sell and withdraw on a copy of the real network', { timeout: 100_000 }, async (t) => {
  const head = await node.getBlock();
  const all = await newLaunches(head.number - 60_000n, head.number);
  let pick;
  for (const l of all.reverse()) { const d = await about(l); if (await quoteBuy(d.key, 10n ** 16n).catch(() => 0n)) { pick = d; break; } }
  if (!pick) return t.skip('no launch to test with');
  const c = await localChain({ chainId: 4663, fork: { url: await relay(process.env.NEPORA_FORK ? process.env.NEPORA_FORK.split(',') : SERVERS), block: head.number, time: head.timestamp } });
  const me = c.accounts[0], desk = trader({ node: c.pub, wallet: c.wallet(me) }), until = head.timestamp + 600n;
  const bought = await desk.buy(pick.key, parseEther('0.05'), 10, until);
  const held = () => c.pub.readContract({ address: pick.token, abi: tokenAbi, functionName: 'balanceOf', args: [me] });
  assert.ok(bought.tokens > 0n);
  assert.equal(await held(), bought.tokens);
  const sold = await desk.sell(pick.key, bought.tokens, 10, until);
  assert.equal(await held(), 0n);
  console.log(`${pick.symbol}: 0.05 ETH in, ${Number(sold.got) / 1e18} ETH back`);
  assert.ok(sold.got > parseEther('0.04') && sold.got < parseEther('0.05'));
  const to = '0x000000000000000000000000000000000000a11c';
  const before = await c.pub.getBalance({ address: to });
  await desk.withdraw(to);
  assert.ok(await c.pub.getBalance({ address: to }) - before > parseEther('999'));
});

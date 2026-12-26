// Rehearses a mainnet deployment without sending anything. Any failure throws.
import { createPublicClient, getAddress, http } from 'viem';
import { factoryAbi, factoryBytecode, factoryRuntime } from '../src/vault/artifact.js';
import { newSecret, publicKey } from '../src/vault/ots.js';
import { localChain } from '../test/chain.mjs';
import { deployFactory, trial } from './deploy.mjs';

const NODES = ['https://robinhood-chain.gateway.tenderly.co', 'https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org'];
class Failed extends Error {} // the contract itself is wrong, so another server will not help
const EMPTY = '0x00000000000000000000000000000000DeaDBeef';

/** Public servers sometimes refuse for being busy, so try each one. */
export async function rehearse({ from, urls = process.env.NEPORA_FORK ? [process.env.NEPORA_FORK] : NODES, say = () => {} }) {
  let last;
  for (const url of urls) {
    try { return await once(from, url, say); } catch (e) {
      if (e instanceof Failed) throw e;
      last = e; say(`${new URL(url).host} could not finish the rehearsal.`);
    }
  }
  throw new Error('Every server failed: ' + String(last?.shortMessage ?? last?.message ?? last).split('\n')[0], { cause: last });
}

async function once(from, url, say) {
  const real = createPublicClient({ transport: http(url, { timeout: 20_000 }) });
  const [id, head] = await Promise.all([real.getChainId(), real.getBlock()]);
  if (id !== 4663) throw new Error('The server answered from the wrong network.');

  // The real network runs the code, but nothing is signed or sent
  const keys = [publicKey(newSecret(), 0), publicKey(newSecret(), 0)];
  const [made] = await Promise.all([
    real.call({ account: from, data: factoryBytecode }),
    real.simulateContract({ account: from, address: EMPTY, abi: factoryAbi, functionName: 'create', args: keys, stateOverride: [{ address: EMPTY, code: factoryRuntime }] }),
  ]);
  if (made.data?.toLowerCase() !== factoryRuntime) throw new Failed('Robinhood Chain produced different code.');
  say('Simulation on Robinhood Chain: passed.');

  // Then the whole life of a vault on a private copy of the network
  const c = await localChain({ chainId: 4663, fork: { url, block: head.number, time: head.timestamp } });
  const wallet = c.wallet(getAddress(c.accounts[0]));
  await trial({ pub: c.pub, wallet, factory: await deployFactory({ pub: c.pub, wallet }) });
  say('Deploy, fill and empty a vault on a copy of the network: passed.');
}

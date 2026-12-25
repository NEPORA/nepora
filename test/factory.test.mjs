import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { getAddress, parseEventLogs } from 'viem';
import { deployFactory, factoryCost, trial, vaultAddress } from '../contracts/deploy.mjs';
import { abi, bytecode, factoryAbi, runtime } from '../src/vault/artifact.js';
import { newSecret, publicKey } from '../src/vault/ots.js';
import { localChain } from './chain.mjs';

let c, owner, thief, factory;
const keys = () => [publicKey(newSecret(), 0), publicKey(newSecret(), 0)];
const create = async (from, args) => c.pub.waitForTransactionReceipt({ hash: await c.wallet(from).writeContract({ address: factory, abi: factoryAbi, functionName: 'create', args, gas: 5_000_000n }) });
const isVault = (a) => c.pub.readContract({ address: factory, abi: factoryAbi, functionName: 'isVault', args: [a] });
before(async () => {
  c = await localChain(); [owner, thief] = c.accounts.map((a) => getAddress(a));
  assert.ok((await factoryCost(c.pub, owner)).cost > 0n);
  factory = await deployFactory({ pub: c.pub, wallet: c.wallet(owner) });
});

test('the factory makes the same vault, at the address known in advance', async () => {
  const k = keys(), expected = vaultAddress(factory, owner, ...k);
  const r = await create(owner, k);
  console.log('gas for a vault from the factory:', r.gasUsed);
  const [made] = parseEventLogs({ abi: factoryAbi, logs: r.logs, eventName: 'VaultCreated' });
  assert.deepEqual({ ...made.args }, { owner, vault: expected });
  assert.equal(await c.pub.getCode({ address: expected }), runtime);
  const read = (functionName) => c.pub.readContract({ address: expected, abi, functionName });
  assert.deepEqual([await read('owner'), await read('oneTimeKey'), await read('paperKey')], [owner, ...k]);
  assert.equal(await isVault(expected), true);
});

test('nobody can take a vault address by copying its keys', async () => {
  const k = keys(), mine = vaultAddress(factory, owner, ...k);
  await create(thief, k); // sees the keys first and copies them
  assert.equal(await c.pub.getCode({ address: mine }), undefined);
  assert.equal((await create(owner, k)).status, 'success');
  assert.equal(await c.pub.readContract({ address: mine, abi, functionName: 'owner' }), owner);
  assert.equal((await create(owner, k)).status, 'reverted'); // the same vault is never made twice
});

test('a vault made elsewhere is not called official, and empty keys are refused', async () => {
  const hash = await c.wallet(owner).deployContract({ abi, bytecode, args: [owner, ...keys()] });
  assert.equal(await isVault((await c.pub.waitForTransactionReceipt({ hash })).contractAddress), false);
  assert.equal((await create(owner, [keys()[0], `0x${'0'.repeat(64)}`])).status, 'reverted');
});

test('the factory has no power and takes no money', async () => {
  assert.deepEqual(factoryAbi.filter((x) => x.type === 'function').map((x) => x.name).sort(), ['create', 'isVault']);
  const r = await c.pub.waitForTransactionReceipt({ hash: await c.wallet(owner).sendTransaction({ to: factory, value: 1n, gas: 100_000n }) });
  assert.equal(r.status, 'reverted');
});

test('the trial after a testnet deployment passes', async () => {
  await trial({ pub: c.pub, wallet: c.wallet(owner), factory });
});

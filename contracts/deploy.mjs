// Puts the vault factory on a network. `trial` also makes a vault, fills it and empties it again.
import { encodeDeployData, getAddress, getContractAddress, parseEther, zeroAddress } from 'viem';
import { abi, bytecode, factoryAbi, factoryBytecode, factoryRuntime } from '../src/vault/artifact.js';
import { messages, newSecret, publicKey, sign } from '../src/vault/ots.js';

export const vaultAddress = (factory, owner, oneTimeKey, paperKey) => getContractAddress({
  opcode: 'CREATE2', from: factory, salt: `0x${'0'.repeat(64)}`, bytecode: encodeDeployData({ abi, bytecode, args: [owner, oneTimeKey, paperKey] }),
});
const done = async (pub, hash) => {
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 180_000 });
  if (r.status !== 'success') throw new Error(`The network rejected the transaction: ${hash}`);
  return r;
};

export const factoryCost = async (pub, account) => {
  const [gas, price, balance] = await Promise.all([pub.estimateGas({ account, data: factoryBytecode }), pub.getGasPrice(), pub.getBalance({ address: account })]);
  return { cost: gas * price, balance };
};

export async function deployFactory({ pub, wallet, say = () => {} }) {
  const hash = await wallet.deployContract({ abi: factoryAbi, bytecode: factoryBytecode });
  say(`Sent: ${hash}`);
  const factory = getAddress((await done(pub, hash)).contractAddress);
  if ((await pub.getCode({ address: factory }))?.toLowerCase() !== factoryRuntime) throw new Error(`The code at ${factory} is not what was sent. Do not use it.`);
  return factory;
}

export async function trial({ pub, wallet, factory, amount = parseEther('0.00001'), say = () => {} }) {
  const me = wallet.account.address, secret = newSecret(), keys = [publicKey(secret, 0), publicKey(newSecret(), 0)];
  const vault = vaultAddress(factory, me, ...keys);
  await done(pub, await wallet.writeContract({ address: factory, abi: factoryAbi, functionName: 'create', args: keys }));
  if (!(await pub.readContract({ address: factory, abi: factoryAbi, functionName: 'isVault', args: [vault] }))) throw new Error('The factory does not recognise the vault it made.');
  say(`Test vault made: ${vault}`);
  await done(pub, await wallet.sendTransaction({ to: vault, value: amount }));
  if (await pub.getBalance({ address: vault }) !== amount) throw new Error('The test money did not reach the vault.');
  say('Added a little test ETH.');
  const next = publicKey(secret, 1), v = { address: vault, chainId: await pub.getChainId(), nonce: 0n, paperNonce: 0n };
  const sig = sign(secret, 0, messages.move(v, zeroAddress, me, amount, next));
  await done(pub, await wallet.writeContract({ address: vault, abi, functionName: 'move', args: [zeroAddress, me, amount, next, sig] }));
  if (await pub.getBalance({ address: vault }) !== 0n) throw new Error('The test money did not leave the vault.');
  say('Moved the test ETH out again with both keys.');
  return vault;
}

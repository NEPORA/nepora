import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { getAddress, keccak256, parseEther, zeroAddress } from 'viem';
import { abi, bytecode } from '../src/vault/artifact.js';
import { findIndex, messages, newSecret, paperToText, publicKey, sign, textToPaper } from '../src/vault/ots.js';
import { localChain } from './chain.mjs';

let c, owner, thief, safe;
before(async () => { c = await localChain(); [owner, thief, safe] = c.accounts.map((a) => getAddress(a)); });

async function newVault() {
  const secret = newSecret(), paper = newSecret();
  const hash = await c.wallet(owner).deployContract({ abi, bytecode, args: [owner, publicKey(secret, 0), publicKey(paper, 0)] });
  const address = getAddress((await c.pub.waitForTransactionReceipt({ hash })).contractAddress);
  await c.pub.waitForTransactionReceipt({ hash: await c.wallet(owner).sendTransaction({ to: address, value: parseEther('10') }) });
  const v = { address, secret, paper, chainId: 31337 };
  v.read = (functionName) => c.pub.readContract({ address, abi, functionName });
  v.send = async (from, functionName, args) => {
    const { request } = await c.pub.simulateContract({ account: from, address, abi, functionName, args });
    return c.pub.waitForTransactionReceipt({ hash: await (({ account, ...r }) => c.wallet(from).writeContract(r))(request) });
  };
  v.info = async () => ({ ...v, nonce: await v.read('nonce'), paperNonce: await v.read('paperNonce') });
  v.move = async (from, to, amount, { index, token = zeroAddress, change } = {}) => {
    const i = await v.info();
    const k = index ?? Number(i.nonce);
    const next = publicKey(secret, k + 1);
    const sig = sign(secret, k, messages.move(i, token, to, amount, next));
    const args = [token, to, amount, next, sig];
    return v.send(from, 'move', change ? change(args) : args);
  };
  return v;
}
const fails = (p, name) => assert.rejects(p, (e) => { assert.match(String(e.message), new RegExp(name)); return true; });

test('two keys move money, and each one-time key works once', async () => {
  const v = await newVault();
  const before = await c.pub.getBalance({ address: safe });
  const r = await v.move(owner, safe, parseEther('0.8'));
  console.log('gas for a move:', r.gasUsed);
  await v.move(owner, safe, parseEther('0.2'));
  assert.equal(await c.pub.getBalance({ address: safe }) - before, parseEther('1'));
  assert.equal(await c.pub.getBalance({ address: v.address }), parseEther('9'));
  await fails(v.move(owner, safe, 1n, { index: 0 }), 'BadSignature');
});

test('one key alone opens nothing', async () => {
  const v = await newVault();
  await fails(v.move(thief, thief, 1n), 'NotOwner'); // has the one-time key, not the wallet
  const fake = newSecret();
  const i = await v.info();
  const next = publicKey(fake, 1);
  await fails(v.send(owner, 'move', [zeroAddress, thief, 1n, next, sign(fake, 0, messages.move(i, zeroAddress, thief, 1n, next))]), 'BadSignature');
});

test('a signature cannot be changed or replayed', async () => {
  const v = await newVault(), other = await newVault();
  await fails(v.move(owner, safe, 1n, { change: (a) => [a[0], thief, ...a.slice(2)] }), 'BadSignature');
  await fails(v.move(owner, safe, 1n, { change: (a) => [a[0], a[1], 2n, ...a.slice(3)] }), 'BadSignature');
  await fails(v.move(owner, safe, 1n, { change: (a) => [...a.slice(0, 3), publicKey(newSecret(), 0), a[4]] }), 'BadSignature');
  for (const part of [0, 40, 63, 64, 66]) {
    await fails(v.move(owner, safe, 1n, { change: (a) => { const s = structuredClone(a[4]); s.chains[part] = keccak256(s.chains[part]); return [...a.slice(0, 4), s]; } }), 'BadSignature');
  }
  // Signed for one vault, sent to another that shares its secret
  const i = await v.info();
  const next = publicKey(v.secret, 1);
  await fails(other.send(owner, 'move', [zeroAddress, safe, 1n, next, sign(v.secret, 0, messages.move(i, zeroAddress, safe, 1n, next))]), 'BadSignature');
});

test('a failed transfer still retires its key', async () => {
  const v = await newVault();
  await v.move(owner, safe, parseEther('99'));
  assert.equal(await c.pub.getBalance({ address: v.address }), parseEther('10'));
  assert.equal(await v.read('nonce'), 1n);
  await v.move(owner, safe, parseEther('10'));
  assert.equal(await c.pub.getBalance({ address: v.address }), 0n);
});

test('recovery waits 30 days, then replaces every key', async () => {
  const v = await newVault();
  const i = await v.info();
  const secret = newSecret(), paper = newSecret();
  const args = [thief, publicKey(secret, 0), publicKey(paper, 0)];
  await fails(v.send(safe, 'startRecovery', [...args, sign(newSecret(), 0, messages.recover(i, ...args))]), 'BadSignature');
  await v.send(safe, 'startRecovery', [...args, sign(v.paper, 0, messages.recover(i, ...args))]);
  await fails(v.send(safe, 'finishRecovery', []), 'TooEarly');
  await c.skip(30 * 86400 - 60);
  await fails(v.send(safe, 'finishRecovery', []), 'TooEarly');
  await c.skip(120);
  await v.move(owner, safe, 1n); // the old keys still work until it is finished
  await v.send(safe, 'finishRecovery', []);
  assert.equal(await v.read('owner'), thief);
  await fails(v.move(owner, safe, 1n), 'NotOwner');
  const n = await v.info();
  const next = publicKey(secret, 1);
  await v.send(thief, 'move', [zeroAddress, safe, 5n, next, sign(secret, 0, messages.move(n, zeroAddress, safe, 5n, next))]);
});

test('the owner can stop a recovery, a thief with one key cannot', async () => {
  const v = await newVault();
  let i = await v.info();
  const args = [thief, publicKey(newSecret(), 0), publicKey(newSecret(), 0)];
  const sig = sign(v.paper, 0, messages.recover(i, ...args));
  await v.send(thief, 'startRecovery', [...args, sig]);
  i = await v.info();
  const paper = publicKey(newSecret(), 0), next = publicKey(v.secret, 1);
  const cancel = [paper, next, sign(v.secret, 0, messages.cancel(i, paper, next))];
  await fails(v.send(thief, 'cancelRecovery', cancel), 'NotOwner');
  await fails(v.send(owner, 'cancelRecovery', [paper, next, sign(newSecret(), 0, messages.cancel(i, paper, next))]), 'BadSignature');
  await v.send(owner, 'cancelRecovery', cancel);
  await fails(v.send(thief, 'startRecovery', [...args, sig]), 'BadSignature');
  await c.skip(31 * 86400);
  await fails(v.send(thief, 'finishRecovery', []), 'NoRecovery');
  assert.equal(await v.read('owner'), owner);
});

test('keys can be changed with both keys', async () => {
  const v = await newVault();
  const i = await v.info();
  const paper = publicKey(newSecret(), 0), next = publicKey(v.secret, 1);
  await v.send(owner, 'changeKeys', [safe, paper, next, sign(v.secret, 0, messages.change(i, safe, paper, next))]);
  assert.equal(await v.read('owner'), safe);
  await fails(v.move(owner, safe, 1n), 'NotOwner');
  await v.move(safe, safe, 1n);
});

test('paper keys survive copying and catch mistakes', () => {
  for (let n = 0; n < 50; n++) {
    const s = newSecret(), text = paperToText(s);
    assert.equal(textToPaper(text.toLowerCase().replaceAll('-', ' ')), s);
    const at = text.search(/[2-9]/);
    assert.throws(() => textToPaper(text.slice(0, at) + (text[at] === '2' ? '3' : '2') + text.slice(at + 1)));
  }
  const s = newSecret();
  assert.equal(findIndex(s, publicKey(s, 4), 5), 4);
  assert.equal(findIndex(s, publicKey(newSecret(), 0), 0), -1);
});

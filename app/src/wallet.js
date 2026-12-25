// The agents' own wallet, made on this computer and locked with a passphrase. It never touches the vault's keys.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { createWalletClient } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { chain, transport } from './chain.js';
import { readJson, writeJson } from './settings.js';

const FILE = 'wallet.json';
const stretch = (pass, salt) => scryptSync(pass.normalize('NFKC'), salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28 });
let open; // the unlocked account, in memory only

export const address = () => readJson(FILE, null)?.address ?? null;
export const unlocked = () => !!open;
export const account = () => { if (!open) throw new Error('Unlock the agents’ wallet first.'); return open; };
export const client = () => createWalletClient({ account: account(), chain, transport });

export function create(pass) {
  if (readJson(FILE, null)) throw new Error('The agents already have a wallet.');
  if (typeof pass !== 'string' || pass.length < 12) throw new Error('Use a passphrase of at least 12 characters.');
  const raw = generatePrivateKey();
  const salt = randomBytes(16), iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', stretch(pass, salt), iv);
  const data = Buffer.concat([c.update(raw, 'utf8'), c.final()]);
  open = privateKeyToAccount(raw);
  writeJson(FILE, { address: open.address, salt: salt.toString('hex'), iv: iv.toString('hex'), tag: c.getAuthTag().toString('hex'), data: data.toString('hex') });
}
export function unlock(pass) {
  const w = readJson(FILE, null);
  if (!w) throw new Error('Make the agents’ wallet first.');
  const d = createDecipheriv('aes-256-gcm', stretch(String(pass), Buffer.from(w.salt, 'hex')), Buffer.from(w.iv, 'hex'));
  d.setAuthTag(Buffer.from(w.tag, 'hex'));
  try { open = privateKeyToAccount(d.update(Buffer.from(w.data, 'hex'), undefined, 'utf8') + d.final('utf8')); } catch { throw new Error('That passphrase is not right.'); }
}
export const lock = () => { open = undefined; };

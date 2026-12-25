// Keeps the one-time key's secret on this device, encrypted with the passphrase.
import { bytesToHex, hexToBytes } from 'viem';

const ROUNDS = 600_000;
const STORE = 'nepora-vaults';

async function cipher(pass, salt, rounds) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function lock(secret, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cipher(pass, salt, ROUNDS), hexToBytes(secret));
  return { rounds: ROUNDS, salt: bytesToHex(salt), iv: bytesToHex(iv), data: bytesToHex(new Uint8Array(data)) };
}
export async function unlock(box, pass) {
  try {
    const key = await cipher(pass, hexToBytes(box.salt), box.rounds);
    return bytesToHex(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: hexToBytes(box.iv) }, key, hexToBytes(box.data))));
  } catch {
    throw new Error('That passphrase is not right.');
  }
}

export const load = () => { try { return JSON.parse(localStorage.getItem(STORE)) ?? []; } catch { return []; } };
export function save(ring) {
  const all = load().filter((r) => r.id !== ring.id);
  localStorage.setItem(STORE, JSON.stringify([...all, ring]));
}
export const forget = (id) => localStorage.setItem(STORE, JSON.stringify(load().filter((r) => r.id !== id)));

const hex = (v, bytes) => typeof v === 'string' && new RegExp(`^0x[0-9a-fA-F]{${bytes ? bytes * 2 : '2,400'}}$`).test(v);
export function readBackup(text) {
  let r;
  try { r = JSON.parse(text); } catch { throw new Error('This is not a NEPORA backup file.'); }
  const b = r?.box;
  if (r?.type !== 'nepora-vault' || !hex(r.address, 20) || !Number.isInteger(r.chainId) || !b || !hex(b.salt) || !hex(b.iv) || !hex(b.data) || !(b.rounds >= 100_000 && b.rounds <= 10_000_000)) {
    throw new Error('This is not a NEPORA backup file.');
  }
  return { type: r.type, id: String(r.id).slice(0, 80), chainId: r.chainId, address: r.address, box: { rounds: b.rounds, salt: b.salt, iv: b.iv, data: b.data } };
}
export const backupOf = ({ type, id, chainId, address, box }) => JSON.stringify({ type, id, chainId, address, box }, null, 2);

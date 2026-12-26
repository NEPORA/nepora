// The one-time hash key: a Winternitz signature (w = 16) over keccak256. Must match contracts/NeporaVault.sol.
import { bytesToHex, concat, encodeAbiParameters, hexToBytes, keccak256, numberToHex, pad, stringToHex } from 'viem';

const CHAINS = 67;
const word = (n) => numberToHex(n, { size: 32 });

function digits(message) {
  const out = [];
  for (const b of hexToBytes(message)) out.push(b >> 4, b & 15);
  const sum = out.reduce((a, d) => a + 15 - d, 0);
  return [...out, (sum >> 8) & 15, (sum >> 4) & 15, sum & 15];
}

const seedOf = (secret, index) => keccak256(concat([stringToHex('NEPORA one-time seed', { size: 32 }), secret, word(index)]));
const startOf = (secret, index, i) => keccak256(concat([stringToHex('NEPORA one-time key', { size: 32 }), secret, word(index), word(i)]));

function climb(seed, i, value, from, to) {
  for (let step = from; step < to; step++) value = keccak256(concat([seed, word((i << 8) | step), value]));
  return value;
}

/** The public commitment of one-time key number `index`. */
export function publicKey(secret, index) {
  const seed = seedOf(secret, index);
  const ends = Array.from({ length: CHAINS }, (_, i) => climb(seed, i, startOf(secret, index, i), 0, 15));
  return keccak256(concat([seed, ...ends]));
}

/** Sign once. Signing two different messages with one index breaks the key. */
export function sign(secret, index, message) {
  const seed = seedOf(secret, index);
  return { seed, chains: digits(message).map((d, i) => climb(seed, i, startOf(secret, index, i), 0, d)) };
}

/** The commitment that a signature belongs to, worked out the way the contract does it. */
export function signer(message, { seed, chains }) {
  return keccak256(concat([seed, ...digits(message).map((d, i) => climb(seed, i, chains[i], d, 15))]));
}

/** Which key number does this commitment belong to? Tries the likely ones first. */
export function findIndex(secret, commitment, hint = 0) {
  const tried = new Set();
  for (let d = 0; d <= Math.max(hint, 64); d++) {
    for (const i of [hint - d, hint + d]) {
      if (i < 0 || tried.has(i) || (i > hint && d > 3)) continue;
      tried.add(i);
      if (publicKey(secret, i) === commitment) return i;
    }
  }
  return -1;
}

const tag = (t) => keccak256(stringToHex('NEPORA vault: ' + t));
const digest = (t, types, values) => keccak256(encodeAbiParameters(
  [{ type: 'bytes32' }, { type: 'uint256' }, { type: 'address' }, { type: 'uint256' }, ...types.map((type) => ({ type }))],
  [tag(t), ...values],
));
export const messages = {
  move: (v, token, to, amount, next) => digest('move', ['address', 'address', 'uint256', 'bytes32'], [BigInt(v.chainId), v.address, BigInt(v.nonce), token, to, amount, next]),
  change: (v, owner, paper, next) => digest('change keys', ['address', 'bytes32', 'bytes32'], [BigInt(v.chainId), v.address, BigInt(v.nonce), owner, paper, next]),
  cancel: (v, paper, next) => digest('cancel recovery', ['bytes32', 'bytes32'], [BigInt(v.chainId), v.address, BigInt(v.nonce), paper, next]),
  recover: (v, owner, key, paper) => digest('recover', ['address', 'bytes32', 'bytes32'], [BigInt(v.chainId), v.address, BigInt(v.paperNonce), owner, key, paper]),
};

export const newSecret = () => bytesToHex(crypto.getRandomValues(new Uint8Array(32)));

// The paper key as text: 13 groups of 4 letters, then 1 group that catches copying mistakes.
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const check = (hex) => { const n = Number(BigInt(keccak256(hex)) >> 236n); return [15, 10, 5, 0].map((s) => ABC[(n >> s) & 31]).join(''); };
export function paperToText(secret) {
  let n = BigInt(secret);
  let s = '';
  for (let i = 0; i < 52; i++) { s = ABC[Number(n & 31n)] + s; n >>= 5n; }
  return (s + check(secret)).match(/.{4}/g).join('-');
}
export function textToPaper(text) {
  const s = text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (s.length !== 56 || [...s].some((c) => !ABC.includes(c))) throw new Error('A paper key has 14 groups of 4 letters and numbers.');
  let n = 0n;
  for (const c of s.slice(0, 52)) n = (n << 5n) | BigInt(ABC.indexOf(c));
  if (n >> 256n) throw new Error('This paper key has a typing mistake.');
  const secret = pad(numberToHex(n), { size: 32 });
  if (check(secret) !== s.slice(52)) throw new Error('This paper key has a typing mistake.');
  return secret;
}

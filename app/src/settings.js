import fs from 'node:fs';
import path from 'node:path';

export const DATA = process.env.NEPORA_DATA ?? path.join(import.meta.dirname, '..', 'data');
fs.mkdirSync(DATA, { recursive: true });

export function readJson(name, otherwise) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') return otherwise;
    throw new Error(`${path.join(DATA, name)} is damaged. Move it away to start fresh.`);
  }
}
export function writeJson(name, value) {
  const file = path.join(DATA, name);
  fs.writeFileSync(file + '.tmp', JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}

// name: [default, lowest, highest, label]
export const RULES = {
  budget: [1, 0.01, 1000, 'Pretend money, in ETH'],
  tradeShare: [5, 1, 25, 'Size of one trade, % of the budget'],
  maxOpen: [3, 1, 10, 'Open trades at once'],
  stop: [25, 5, 80, 'Sell when down, %'],
  profit: [60, 5, 1000, 'Sell when up, %'],
  minutes: [60, 5, 1440, 'Sell after, minutes'],
  dailyLoss: [20, 1, 100, 'Stop buying for the day after losing, % of the budget'],
  sure: [60, 50, 95, 'Sounder and Warden must be this sure, %'],
  slippage: [10, 1, 30, 'Worst price accepted in a real trade, % below the quote'],
  realCap: [0.05, 0.001, 100, 'Most ETH the agents may use for real'],
  fee: [5, 1, 20, 'Check: fee on each trade, % at most'],
  roundTrip: [15, 3, 50, 'Check: loss if sold right back, % at most'],
  creator: [5, 0, 100, 'Check: creator holds, % at most'],
  largest: [10, 1, 100, 'Check: largest holder, % at most'],
  ten: [35, 5, 100, 'Check: top ten hold, % at most'],
  pool: [1, 0.1, 100, 'Check: ETH in the pool, at least'],
  launches: [2, 1, 50, 'Check: launches by the creator in two hours, at most'],
};
const stored = readJson('settings.json', {});
export const settings = Object.fromEntries(Object.entries(RULES).map(([k, [d]]) => [k, stored[k] ?? d]));
export const model = { url: '', name: '', ...stored.model };

export function change(input) {
  const next = {};
  for (const [k, [, low, high, label]] of Object.entries(RULES)) {
    if (input[k] === undefined) continue;
    const n = Number(input[k]);
    if (!Number.isFinite(n) || n < low || n > high) throw new Error(`${label}: choose a number from ${low} to ${high}.`);
    next[k] = n;
  }
  if (input.model) {
    const url = String(input.model.url ?? '').trim().replace(/\/+$/, '');
    if (url && !/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(url)) throw new Error('The model address must use https, or run on this computer.');
    Object.assign(model, { url, name: String(input.model.name ?? '').trim().slice(0, 100) });
  }
  Object.assign(settings, next);
  writeJson('settings.json', { ...settings, model });
}

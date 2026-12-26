import fs from 'node:fs';
import path from 'node:path';
import { RULES } from './rules.js';

export { RULES };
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

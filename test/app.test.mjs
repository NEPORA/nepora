// Runs the app against the live network with pretend money, in a folder of its own.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const PORT = 4699, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nepora-test-')), url = `http://localhost:${PORT}`;
let app;
const boot = async () => {
  app = spawn(process.execPath, [path.join(import.meta.dirname, '../app/start.js')], { env: { ...process.env, PORT, NEPORA_DATA: dir }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { return await get(); } catch { await sleep(100); } }
  throw new Error('The app did not start.');
};
const stop = () => new Promise((r) => { app.once('exit', r); app.kill(); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async () => (await fetch(url + '/api/state')).json();
const post = async (name, body = {}, headers = {}) => { const r = await fetch(`${url}/api/${name}`, { method: 'POST', headers: { origin: url, 'x-nepora': '1', ...headers }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
before(boot);
after(async () => { await stop(); fs.rmSync(dir, { recursive: true, force: true }); });

test('other websites cannot command the agents', async () => {
  assert.equal((await post('pause', { on: true }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post('pause', { on: true }, { 'x-nepora': '' })).status, 403);
  const rebound = await new Promise((r) => http.get({ port: PORT, host: '127.0.0.1', path: '/api/state', headers: { host: 'evil.example' } }, (x) => r(x.statusCode)));
  assert.equal(rebound, 403);
  for (const p of ['//', '//evil.example:99999', '/%']) assert.ok([400, 404].includes((await fetch(url + p)).status)); // odd addresses must not stop the app
  for (const p of ['/data/wallet.json', '/../package.json', '/%2e%2e/app/start.js', '/src/wallet.js']) assert.equal((await fetch(url + p)).status, 404);
});
test('real money needs a wallet, a passphrase and a yes', async () => {
  assert.equal((await post('mode', { to: 'real' })).status, 400);
  assert.match((await post('mode', { to: 'real', understood: true })).body.error, /Unlock/);
  assert.match((await post('makeWallet', { pass: 'short' })).body.error, /12/);
  assert.equal((await post('makeWallet', { pass: 'a long test phrase' })).status, 200);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'wallet.json'), 'utf8'), /"0x[0-9a-f]{64}"/);
  await post('lock');
  assert.match((await post('unlock', { pass: 'not the phrase' })).body.error, /not right/);
  assert.equal((await post('unlock', { pass: 'a long test phrase' })).body.wallet.unlocked, true);
  const { body } = await post('mode', { to: 'real', understood: true });
  assert.equal(body.mode, 'real');
  assert.equal(body.paused, true);
  assert.equal((await post('mode', { to: 'paper' })).body.mode, 'paper');
});
test('rules reject nonsense', async () => {
  assert.equal((await post('settings', { stop: 'abc' })).status, 400);
  assert.equal((await post('settings', { tradeShare: 90 })).status, 400);
  assert.equal((await post('settings', { model: { url: 'http://example.com/v1' } })).status, 400);
});
test('a pretend trade is bought, kept after a restart, and sold', { timeout: 58_000 }, async (t) => {
  await post('settings', { sure: 50, fee: 20, roundTrip: 50, creator: 100, largest: 100, ten: 100, pool: 0.1, launches: 50 });
  let s;
  const until = async (f, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) { s = await get(); if (f(s)) return true; } return false; };
  if (!await until((x) => x.positions.length, 32_000)) { console.log(s.problem || s.tokens.map((x) => `${x.symbol}: ${x.verdict} ${JSON.stringify(x.opinions ?? '')}`).join(' | ')); return t.skip('no launch right now that anyone would buy'); }
  console.log(s.positions[0], s.money);
  await stop();
  s = await boot();
  assert.equal(s.positions.length >= 1, true);
  await post('sellAll');
  assert.ok(await until((x) => !x.positions.length, 15_000));
  console.log(s.history[0], s.money);
  assert.equal(s.paused, true);
});

// Situations that could cost real money. Each one runs the real engine in a process of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const run = (name) => new Promise((resolve, reject) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nepora-engine-'));
  execFile(process.execPath, [path.join(import.meta.dirname, 'engine-case.mjs'), name], { env: { ...process.env, NEPORA_DATA: dir }, timeout: 20_000 }, (e, _, err) => {
    try { if (e) throw new Error(err || e.message); resolve(JSON.parse(fs.readFileSync(path.join(dir, 'out.json'), 'utf8'))); } catch (x) { reject(x); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
const go = (title, name, check) => test(title, { concurrency: true }, async () => check(await run(name)));

go('pausing also stops a purchase that is being discussed', 'pause', (r) => assert.equal(r.buys.length, 0));
go('a real purchase carries the price that was checked', 'buy', (r) => { assert.equal(r.buys.length, 1); assert.equal(r.buys[0][4], '1000'); });
go('one wrong balance does not make a trade disappear', 'gone', (r) => {
  assert.deepEqual(r.before, { open: 1, history: 0 });
  assert.equal(r.open, 0); // after ten minutes without the tokens
  assert.equal(r.result, String(-(10n ** 18n) / 400n)); // all of it counts as lost
});
go('a sale that was confirmed late is recognised by its receipt', 'late', (r) => { assert.equal(r.open, 0); assert.match(r.history[0].why, /confirmed late/); assert.equal(r.sells, 0); });
go('a failing sale is not repeated every round, and its gas counts as a loss', 'failing', (r) => { assert.equal(r.open, 1); assert.equal(r.sells, 1); assert.equal(r.result, '-1000'); });
go('a few units from a stranger are not taken for a purchase', 'dust', (r) => { assert.equal(r.open, 0); assert.equal(r.trying, false); });
go('a daily loss limit with decimals still allows buying', 'fraction', (r) => assert.deepEqual(r.verdicts, ['Bought']));
go('after a computer slept for many hours the agents find new tokens again', 'slept', (r) => { assert.equal(r.before, ''); assert.equal(r.problem, ''); assert.equal(r.verdicts.length, 1); });

// What a person reads when a step of the setup was skipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const check = path.join(import.meta.dirname, '../app/check.cjs');
const run = (dir, args = []) => spawnSync(process.execPath, [...args, path.join(dir, 'check.cjs')], { encoding: 'utf8' });

test('a skipped npm install and an old Node.js each get a clear answer', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nepora-start-'));
  try {
    fs.copyFileSync(check, path.join(dir, 'check.cjs'));
    const missing = run(dir);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /npm install/);
    assert.doesNotMatch(missing.stderr, /\bat .*:\d+/);
    fs.mkdirSync(path.join(dir, 'node_modules/viem'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'node_modules/viem/package.json'), '{}');
    assert.equal(run(dir).status, 0);
    fs.writeFileSync(path.join(dir, 'old.cjs'), "Object.defineProperty(process.versions, 'node', { value: '18.19.0' });");
    const old = run(dir, ['--require', path.join(dir, 'old.cjs')]);
    assert.equal(old.status, 1);
    assert.match(old.stderr, /20\.11 or newer, and this is 18\.19\.0/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

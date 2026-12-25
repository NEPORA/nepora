// How the agents ask a model and read its answer, against a stand-in server.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const dir = process.env.NEPORA_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'nepora-model-'));
const { opinion, readAnswer } = await import('../app/src/agents.js');
const { model } = await import('../app/src/settings.js');
const m = { minutes: 20, buys: 90, sells: 45, buyers: 70, sellers: 30, holders: 85, change: 22, pool: 6, fee: 1, roundTrip: 3, creator: 0, largest: 4, ten: 18 };
let replies = [], asked = 0;
const server = http.createServer((req, res) => { req.resume(); asked++; const r = replies.shift(); if (typeof r === 'number') return res.writeHead(r).end(); res.end(JSON.stringify({ choices: [{ message: { content: r } }] })); });
before(() => new Promise((r) => server.listen(0, '127.0.0.1', () => { model.url = `http://127.0.0.1:${server.address().port}`; r(); })));
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
const go = async (...list) => { replies = list; asked = 0; return { ...await opinion('warden', m), asked }; };

test('answers are read in the forms models really use', () => {
  assert.deepEqual(readAnswer('```json\n{\n "sure": 70,\n "say": "Many \\"real\\" buyers."\n}\n```'), { sure: 70, say: 'Many "real" buyers.' });
  assert.deepEqual(readAnswer('"sure": 12, "say": "Too thin."'), { sure: 12, say: 'Too thin.' });
  assert.equal(readAnswer('{"sure": "85", "say": "Fine."}').sure, 85);
  assert.equal(readAnswer('{"say": "Fine.", "sure": 64.6}').sure, 65);
});
test('vague answers never count as a yes', () => {
  for (const x of ['', '80', 'Sure, my confidence is **70** out of 100.', '{"sure": 0 to 100}', '{"sure": 900, "say": "x"}', '{"sure": -5}', '{"sure": null}', '{"sure": true}']) assert.equal(readAnswer(x), null, x);
});
test('an unclear reply is asked again once, then it is a no', async () => {
  assert.deepEqual(await go('Sure, buy it!', '{"sure": 75, "say": "Ok."}'), { sure: 75, say: 'Ok.', asked: 2 });
  const no = await go('Sure!', 'Sure!', '{"sure": 99, "say": "late"}');
  assert.equal(no.sure, 0); assert.equal(no.asked, 2);
  assert.equal((await go(500)).sure, 0);
});

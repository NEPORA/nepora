// Draws the live agents and the one-time key test on the main page.
import { numberToHex } from 'viem';
import { opinion, runChecks } from '../../app/src/agents.js';
import * as chain from '../../app/src/chain.js';
import { RULES } from '../../app/src/rules.js';
import { messages, newSecret, publicKey, sign, signer } from '../vault/ots.js';
import { makeRoom } from './room.js';
import { settings } from './settings.js';

const $ = (id) => document.getElementById(id);
const make = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text !== undefined) n.textContent = text; return n; };
let picked, chosen = false, drawn = '';

const live = makeRoom({ chain, agents: { opinion, runChecks }, settings, changed: draw });
const { room } = live;

function draw() {
  $('liveText').textContent = room.problem && !room.ready ? 'Robinhood Chain did not answer. Trying again soon.'
    : !room.ready ? 'Reading Robinhood Chain…'
    : room.problem ? 'Robinhood Chain did not answer just now. These are the last numbers. Trying again soon.'
    : `Real launches, read by your browser. Pretend money: ${(Number(room.cash) / 1e18).toFixed(3)} ETH.`;
  if (room.ready) {
    $('nLaunched').textContent = room.launched;
    $('nBought').textContent = room.bought;
    $('nRefused').textContent = room.looked ? `${room.refused} of ${room.looked}` : '…';
  }
  // Until a visitor picks one, show a trade if there is one, or else the token with the most buyers
  if (!room.tokens.includes(picked)) chosen = false;
  if (!chosen) picked = room.trades[0]?.t ?? room.tokens.filter((t) => t.checks).sort((a, b) => b.m.buyers - a.m.buyers)[0];

  // Names come from strangers, so they are only ever set as text
  $('picks').replaceChildren(...room.tokens.map((t) => {
    const b = make('button', '', t.symbol);
    b.type = 'button';
    b.append(make('small', '', t.state));
    b.setAttribute('aria-pressed', String(t === picked));
    b.addEventListener('click', () => { picked = t; chosen = true; draw(); });
    return b;
  }));
  $('roomBody').hidden = !picked?.checks;
  if (!picked?.checks) return;

  $('checks').replaceChildren(...picked.checks.map((c) => {
    const li = make('li', c.ok ? '' : 'fail', c.name);
    li.append(make('span', '', c.value), make('b', '', c.ok ? 'Pass' : 'Fail'));
    return li;
  }));
  // Redraw the talk only when it changed, so a screen reader does not hear it twice
  const said = picked.token + JSON.stringify(picked.lines);
  if (said !== drawn) {
    drawn = said;
    $('talk').replaceChildren(...picked.lines.map(([who, text]) => {
      const li = make('li');
      const mark = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      mark.setAttribute('class', 'mark');
      mark.setAttribute('aria-hidden', 'true');
      use.setAttribute('href', '#m-' + who);
      mark.append(use);
      const say = make('div');
      say.append(make('b', '', live.CREW[who]), text);
      li.append(mark, say);
      return li;
    }));
  }
  const yes = picked.state === 'Bought' || picked.state === 'Sold';
  $('verdict').className = 'verdict ' + (yes ? 'yes' : 'no');
  $('verdict').textContent = yes ? 'A pretend trade at the real price.' : picked.lines.length ? 'No trade. Nothing was spent.' : '';
  $('onChain').href = `${chain.chain.blockExplorers.default.url}/token/${picked.token}`;
}

$('sure').disabled = false;
$('sure').min = RULES.sure[1];
$('sure').max = RULES.sure[2];
settings.sure = Number($('sure').value);
$('sure').addEventListener('input', () => { settings.sure = Number($('sure').value); $('sureOut').textContent = settings.sure + '%'; });
$('sure').addEventListener('change', async () => { for (const t of room.tokens) await live.decide(t).catch(() => {}); });

// Work only while someone is looking, to be fair to the public servers
let near = true;
new IntersectionObserver(([x]) => { near = x.isIntersecting; }, { rootMargin: '900px 0px' }).observe($('agents'));
draw();
// The first numbers matter most: if no server answered, ask again soon instead of after a full wait
const start = async (wait) => { await live.round(); if (!room.ready && wait < 30_000) setTimeout(start, wait, wait * 2); };
start(4_000);
setInterval(() => { if (near && !document.hidden) live.round(picked); }, 30_000);

/* The vault's real one-time key code */
$('tryKey').disabled = false;
$('tryKey').addEventListener('click', async () => {
  const out = $('tryOut');
  $('tryKey').disabled = true;
  out.textContent = 'Making a key and signing…';
  await new Promise((r) => setTimeout(r, 30));
  const secret = newSecret(), key = publicKey(secret, 0), next = publicKey(secret, 1);
  const vault = { chainId: 4663, address: '0x000000000000000000000000000000000000dEaD', nonce: 0 }, zero = '0x0000000000000000000000000000000000000000';
  const order = (amount) => messages.move(vault, zero, vault.address, amount, next);
  const signature = sign(secret, 0, order(10n ** 17n));
  const good = signer(order(10n ** 17n), signature) === key;
  let opened = 0;
  const TRIES = 200;
  for (let i = 1; i <= TRIES; i++) {
    // Half reuse the signature for another amount. Half also change one of its 67 parts.
    const chains = [...signature.chains];
    if (i % 2) chains[i % 67] = numberToHex(BigInt(newSecret()), { size: 32 });
    if (signer(order(10n ** 17n + BigInt(i)), { seed: signature.seed, chains }) === key) opened++;
    if (i % 20 === 0) await new Promise((r) => setTimeout(r));
  }
  out.textContent = good && !opened
    ? `The real signature was accepted. All ${TRIES} forged ones were refused.`
    : 'Something is wrong: this test did not give the expected result. Please do not use the vault, and tell us on GitHub.';
  $('tryKey').textContent = 'Test another key';
  $('tryKey').disabled = false;
});

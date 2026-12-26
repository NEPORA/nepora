'use strict';

const TOTAL = 10;          // pretend ETH
const TRADE_SHARE = 0.05;  // one trade uses 5% of the agents' money
const $ = (id) => document.getElementById(id);
const eth = (n) => n.toFixed(n > 0 && n < 0.1 ? 3 : 2) + ' ETH';
const state = { share: 8, risk: 0 };
const working = () => TOTAL * state.share / 100;
const tradeSize = () => working() * TRADE_SHARE;

/* Menu */
const menuBtn = document.querySelector('.menu-btn');
const nav = $('nav');
const setMenu = (open) => {
  nav.classList.toggle('open', open);
  menuBtn.setAttribute('aria-expanded', String(open));
};
menuBtn.addEventListener('click', () => setMenu(!nav.classList.contains('open')));
nav.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });

/* The gate */
$('share').addEventListener('input', (e) => {
  state.share = Number(e.target.value);
  showShare();
});

function showShare() {
  const rest = eth(TOTAL - working());
  $('shareOut').textContent = state.share + '%';
  $('vaultAmt').textContent = rest;
  $('workAmt').textContent = eth(working());
  $('worst').innerHTML = `If every trade failed, you would keep <b>${rest}</b>. Example amounts, not results.`;
  setGate(state.share);
  showRisk();
  showTanks();
}

/* The room: js/live.js runs the agents' own code. It is large, so it loads only when someone comes near. */
const loadLive = () => {
  if (loadLive.done) return;
  loadLive.done = true;
  const s = document.createElement('script');
  s.src = 'js/live.js';
  s.onerror = () => { $('liveText').textContent = 'The live agents could not load. Reload the page to try again.'; };
  document.body.append(s);
};
if ('IntersectionObserver' in window) {
  const near = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) { near.disconnect(); loadLive(); } }, { rootMargin: '900px 0px' });
  near.observe($('agents'));
  near.observe($('quantum'));
} else loadLive();

/* What can go wrong */
const RISKS = [
  { name: 'A token drops to zero', loss: tradeSize, title: 'You lose one trade.', why: 'Each trade uses 5% of the money you let through. A stop is meant to sell earlier, but a token can fall faster than anyone can sell.', act: 'Nothing. The other trades and the vault are separate.' },
  { name: 'An AI model gives terrible advice', loss: working, title: 'At worst, you lose what you let through.', why: 'The seven checks and the trade size do not listen to the model. Bad advice can still pick losing trades again and again until the money is gone.', act: 'Pause the agents. They cannot refill themselves from the vault.' },
  { name: 'Someone steals the agents’ wallet key', loss: working, title: 'You lose what you let through.', why: 'The agents trade from an ordinary wallet. Whoever has its key can take what is in it, and nothing more.', act: 'Make a new trading wallet before you let more through.' },
  { name: 'Someone steals your everyday key', loss: () => 0, title: 'The vault stays shut.', why: 'A move out needs the one-time key as well. The thief has one key of two.', act: 'Move everything to your safe address, then start a new vault.' },
  { name: 'You lose your phone and your backup', loss: () => 0, title: 'You wait 30 days.', why: 'The key you kept on paper starts a recovery. The wait gives you time to cancel one that you did not start.', act: 'Find the paper key. Without it, nobody can open the vault.' },
  { name: 'A quantum computer breaks ordinary keys', loss: working, title: 'You lose what you let through.', why: 'It could work out your everyday key and the agents’ wallet key. The vault also needs a one-time hash key, which no known quantum attack can forge.', act: 'Let less through, and stop trading from ordinary wallets once such a machine is near.' },
  { name: 'NEPORA disappears', loss: () => 0, title: 'You leave without us.', why: 'The agents run on your computer, and the way out of the vault does not go through our website.', act: 'Use your two keys to move everything to your safe address.' },
  { name: 'Someone gets both of your keys', loss: () => TOTAL, title: 'You can lose everything.', why: 'Two keys together open the gate. That is how you get in, so it is also how a thief would.', act: 'Keep your device clean, and never store both keys’ backups in one place.' },
];
$('riskList').innerHTML = RISKS.map((r, i) => `<button type="button" data-i="${i}">${r.name}</button>`).join('');
$('riskList').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) { state.risk = Number(b.dataset.i); showRisk(); }
});
function showRisk() {
  const r = RISKS[state.risk];
  const loss = r.loss();
  document.querySelectorAll('#riskList button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === state.risk)));
  $('lossAmt').textContent = eth(loss);
  $('lossBar').style.transform = `scaleX(${loss / TOTAL})`;
  $('riskTitle').textContent = r.title;
  $('riskWhy').textContent = r.why;
  $('riskDo').innerHTML = `<b>What you do:</b> ${r.act}`;
}

/* Quantum attack */
let attacked = false;
$('attack').addEventListener('click', () => { attacked = !attacked; showTanks(); });
function showTanks() {
  const rest = TOTAL - working();
  $('tanks').classList.toggle('hit', attacked);
  $('tankWork').style.height = working() / TOTAL * 92 + '%';
  $('tankVault').style.height = rest / TOTAL * 92 + '%';
  document.querySelector('.tank-amt[data-full]').textContent = eth(attacked ? 0 : TOTAL);
  $('tankWorkAmt').textContent = eth(attacked ? 0 : working());
  $('tankVaultAmt').textContent = eth(rest);
  $('attack').textContent = attacked ? 'Start again' : 'Simulate the attack';
  $('attackOut').textContent = attacked
    ? `The ordinary wallet lost all 10 ETH. With NEPORA, ${eth(working())} is gone and ${eth(rest)} is still in the vault.`
    : '';
}

/* Key check: reads the send count and code from a public Ethereum endpoint */
const RPC = 'https://ethereum-rpc.publicnode.com';
$('keyForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const addr = $('addr').value.trim();
  const out = $('keyResult');
  const btn = e.target.querySelector('button');
  if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) {
    out.textContent = 'That is not an Ethereum address. It should start with 0x and have 40 more characters.';
    $('addr').focus();
    return;
  }
  btn.disabled = true;
  out.textContent = 'Checking…';
  try {
    const ask = (id, method) => ({ jsonrpc: '2.0', id, method, params: [addr, 'latest'] });
    const res = await fetch(RPC, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([ask(1, 'eth_getTransactionCount'), ask(2, 'eth_getCode')]),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const get = (id) => {
      const r = data.find((d) => d.id === id);
      if (!r || typeof r.result !== 'string') throw new Error('Bad answer');
      return r.result;
    };
    const sent = parseInt(get(1), 16);
    const code = get(2).toLowerCase();
    if (code !== '0x' && !code.startsWith('0xef0100')) {
      out.textContent = 'This is a contract, not a personal wallet. It has no key of its own to show.';
    } else if (sent > 0 || code !== '0x') {
      out.textContent = `Yes, its key is public. This wallet has signed on Ethereum${sent > 0 ? ` (count: ${sent.toLocaleString('en')})` : ''}, so its public key is on chain.`;
    } else {
      out.textContent = 'Not on Ethereum. This address has never sent anything here. Sending on another chain, or signing a message for an app, could still have shown its key.';
    }
  } catch {
    out.textContent = 'The Ethereum endpoint did not answer. Wait a moment, then check again.';
  } finally {
    btn.disabled = false;
  }
});

/* Copy buttons */
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy]');
  if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch { b.textContent = 'Select it and copy'; }
  setTimeout(() => { b.textContent = 'Copy address'; }, 2000);
});

showShare();

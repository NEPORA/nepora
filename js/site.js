'use strict';

const TOTAL = 10;          // pretend ETH
const MAX_SHARE = 25;      // most the gate lets through, in percent
const TRADE_SHARE = 0.05;  // one trade uses 5% of the agents' money
const $ = (id) => document.getElementById(id);
const eth = (n) => n.toFixed(n > 0 && n < 0.1 ? 3 : 2) + ' ETH';
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const state = { share: 8, pick: 0, risk: 0 };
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

/* The lock */
const canvas = $('water');
const ctx = canvas.getContext('2d');
const lock = { w: 0, h: 0, shown: 1, gate: 0, visible: true, raf: 0, last: 0 };

function sizeLock() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  lock.w = canvas.clientWidth;
  lock.h = canvas.clientHeight;
  canvas.width = Math.round(lock.w * dpr);
  canvas.height = Math.round(lock.h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawLock(0);
}

const swell = (x, t) => Math.sin(x / 70 + t * 1.1) * 3 + Math.sin(x / 31 - t * 0.8) * 1.4;

function water(x0, x1, y, t, colour) {
  ctx.beginPath();
  ctx.moveTo(x0, lock.h);
  for (let x = x0; x < x1; x += 6) ctx.lineTo(x, y + swell(x, t));
  ctx.lineTo(x1, y + swell(x1, t));
  ctx.lineTo(x1, lock.h);
  ctx.fillStyle = colour;
  ctx.fill();
}

const FLAGS = [
  (w, h) => { box('#f6be2c', 0, 0, w, h); ctx.beginPath(); ctx.arc(w / 2, h / 2, h * 0.27, 0, 7); ctx.fillStyle = '#0a2831'; ctx.fill(); },
  (w, h) => { box('#fff', 0, 0, w, h); box('#0f6d86', 0, 0, w / 4, h); box('#0f6d86', w / 2, 0, w / 4, h); },
  (w, h) => { box('#e8441f', 0, 0, w, h); box('#fff', 0, h * 0.34, w, h * 0.32); },
  (w, h) => { box('#fff', 0, 0, w, h); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.fillStyle = '#0a2831'; ctx.fill(); },
];
function box(c, x, y, w, h) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); }

function boat(x, y, s, tilt, flag) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.beginPath();
  ctx.moveTo(-s * 0.5, -s * 0.2);
  ctx.lineTo(s * 0.5, -s * 0.2);
  ctx.lineTo(s * 0.34, s * 0.14);
  ctx.lineTo(-s * 0.36, s * 0.14);
  ctx.closePath();
  ctx.fillStyle = '#0a2831';
  ctx.fill();
  box('#0a2831', -s * 0.3, -s * 1.25, Math.max(2, s * 0.045), s * 1.1);
  ctx.translate(-s * 0.26, -s * 1.25);
  FLAGS[flag](s * 0.62, s * 0.48);
  ctx.strokeStyle = '#0a2831';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(0, 0, s * 0.62, s * 0.48);
  ctx.restore();
}

function drawLock(t) {
  const { w, h, shown, gate } = lock;
  const small = w <= 560;
  const gx = w * (small ? 0.5 : 0.58);
  const gw = small ? 14 : 22;
  const boatSize = small ? 30 : Math.min(76, w * 0.056);
  const top = 34;
  const vaultY = top + 22 + (shown / 100) * h * 0.5;
  const lowest = h - (small ? 76 : 104);
  const highest = Math.max(vaultY + 20, boatSize * 1.35);
  const workY = lowest - (shown / MAX_SHARE) * (lowest - highest);

  ctx.clearRect(0, 0, w, h);
  water(0, gx, vaultY, t, '#0b5366');
  water(gx, w, workY, t + 9, '#0f6d86');

  // Water pouring under the raised gate
  if (gate > 0.02) {
    const g = 46 * gate;
    ctx.fillStyle = '#cfe3ea';
    for (let i = 0; i < 6; i++) {
      const run = ((t * 1.7 + i / 6) % 1) * (small ? 70 : 170);
      ctx.globalAlpha = gate * (1 - run / (small ? 70 : 170));
      ctx.fillRect(gx + gw / 2 + run, h - 6 - (i % 3 + 1) * g / 4, small ? 16 : 34, 3);
    }
    ctx.globalAlpha = 1;
  }

  const room = w - gx - gw;
  for (let i = 0; i < 4; i++) {
    const x = gx + gw + room * (i + 0.5) / 4;
    boat(x, workY + swell(x, t + 9), boatSize, Math.sin(t * 0.9 + i * 1.7) * 0.045, i);
  }

  // The gate: a post on each side of a red leaf that lifts
  const lift = 46 * gate;
  box('#e8441f', gx - gw / 2, top - lift * 0.6, gw, h - top - lift * 0.4);
  box('#b32f10', gx - gw / 2, top - lift * 0.6, 4, h - top - lift * 0.4);
  box('#0a2831', gx - gw / 2 - 12, top - 14 - lift * 0.35, gw + 24, 10);
}

function tick(now) {
  const dt = Math.min((now - lock.last) / 1000, 0.05);
  lock.last = now;
  const gap = state.share - lock.shown;
  lock.shown += gap * Math.min(1, dt * 2.4);
  const want = Math.min(1, Math.abs(gap) / 1.5);
  lock.gate += (want - lock.gate) * Math.min(1, dt * 7);
  drawLock(now / 1000);
  lock.raf = requestAnimationFrame(tick);
}

function runLock() {
  cancelAnimationFrame(lock.raf);
  if (calm.matches) {
    lock.shown = state.share;
    lock.gate = 0;
    drawLock(0);
  } else if (lock.visible) {
    lock.last = performance.now();
    lock.raf = requestAnimationFrame(tick);
  }
}
new ResizeObserver(sizeLock).observe(canvas);
new IntersectionObserver(([e]) => { lock.visible = e.isIntersecting; runLock(); }).observe(canvas);
calm.addEventListener('change', runLock);

$('share').addEventListener('input', (e) => {
  state.share = Number(e.target.value);
  showShare();
  if (calm.matches) runLock();
});

function showShare() {
  const rest = eth(TOTAL - working());
  $('shareOut').textContent = state.share + '%';
  $('vaultAmt').textContent = rest;
  $('workAmt').textContent = eth(working());
  $('worst').innerHTML = `If every trade went to zero, you would still have <b>${rest}</b>.`;
  showRisk();
  showVerdict();
  showTanks();
}

/* The room */
const CHECKS = [
  { key: 'sell', name: 'Can be sold right back', ok: (v) => v, show: (v) => (v ? 'Yes' : 'No'), why: 'nobody can sell it back' },
  { key: 'fee', name: 'Fee on each trade, 5% at most', ok: (v) => v <= 5, show: (v) => v + '%', why: 'the fee is too high' },
  { key: 'creator', name: 'Creator holds, 5% at most', ok: (v) => v <= 5, show: (v) => v + '%', why: 'the creator holds too much' },
  { key: 'largest', name: 'Largest holder, 10% at most', ok: (v) => v <= 10, show: (v) => v + '%', why: 'one holder owns too much' },
  { key: 'ten', name: 'Top ten hold, 35% at most', ok: (v) => v <= 35, show: (v) => v + '%', why: 'ten wallets own too much' },
  { key: 'pool', name: 'ETH in the pool, 1 at least', ok: (v) => v >= 1, show: (v) => v + ' ETH', why: 'the pool is too shallow' },
  { key: 'dead', name: 'Creator’s launches in 2 hours, 2 at most', ok: (v) => v <= 2, show: String, why: 'the creator keeps launching tokens' },
];
const LAUNCHES = [
  { name: 'PELICAN', sell: true, fee: 2, creator: 3, largest: 6, ten: 24, pool: 14, dead: 1, s: 78, w: 70,
    find: 'PELICAN has 112 holders after 9 minutes.', sound: 'Buyers and sellers are both active, and the pool is deep enough to leave.', ward: 'I looked for a reason to refuse and did not find one.' },
  { name: 'FOGHORN', sell: false, fee: 4, creator: 2, largest: 5, ten: 21, pool: 9, dead: 1,
    find: 'FOGHORN doubled in 4 minutes. All buys so far.' },
  { name: 'BARNACLE', sell: true, fee: 3, creator: 4, largest: 9, ten: 33, pool: 1.2, dead: 2, s: 72, w: 48,
    find: 'BARNACLE has 41 holders and is climbing slowly.', sound: 'It is thin, but the holders are spread out. I lean towards buying.', ward: 'Every number is close to its limit. I do not like that.' },
  { name: 'KEELHAUL', sell: true, fee: 5, creator: 18, largest: 18, ten: 57, pool: 11, dead: 6,
    find: 'KEELHAUL is trending, with 300 buys in 6 minutes.' },
];
let timers = [];

$('picks').innerHTML = LAUNCHES.map((l, i) => `<button type="button" data-i="${i}">${l.name}</button>`).join('');
$('picks').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) { state.pick = Number(b.dataset.i); showRoom(true); }
});
$('sure').addEventListener('input', () => showRoom(false));

function decide(launch) {
  const failed = CHECKS.filter((c) => !c.ok(launch[c.key]));
  const need = Number($('sure').value);
  if (failed.length) return { failed, buy: false };
  return { failed, need, buy: launch.s >= need && launch.w >= need };
}

function script(launch, d) {
  const lines = [['lookout', 'Lookout', launch.find]];
  if (d.failed.length) {
    const others = d.failed.length - 1;
    const more = others ? ` ${others} other check${others > 1 ? 's' : ''} failed too.` : '';
    lines.push(['warden', 'Warden', `Refused: ${d.failed[0].why}.${more} No need to ask a model.`]);
    lines.push(['pilot', 'Pilot', 'Standing down.']);
    return lines;
  }
  lines.push(['sounder', 'Sounder', `${launch.sound} ${launch.s}% sure.`]);
  lines.push(['warden', 'Warden', `${launch.ward} ${launch.w}% sure it is safe to try.`]);
  lines.push(['pilot', 'Pilot', d.buy ? 'Both agree. Buying a small amount with a stop at 25% down.' : `They are not both ${d.need}% sure. Standing down.`]);
  return lines;
}

function showRoom(animate) {
  timers.forEach(clearTimeout);
  timers = [];
  const launch = LAUNCHES[state.pick];
  $('sureOut').textContent = $('sure').value + '%';
  document.querySelectorAll('#picks button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === state.pick)));
  $('checks').innerHTML = CHECKS.map((c) => {
    const ok = c.ok(launch[c.key]);
    return `<li class="${ok ? '' : 'fail'}">${c.name}<span>${c.show(launch[c.key])}</span><b>${ok ? 'Pass' : 'Fail'}</b></li>`;
  }).join('');

  const lines = script(launch, decide(launch));
  const say = ([flag, who, text]) => {
    const li = document.createElement('li');
    li.innerHTML = `<svg class="flag" aria-hidden="true"><use href="#f-${flag}"/></svg><div><b>${who}</b>${text}</div>`;
    $('talk').append(li);
  };
  $('talk').textContent = '';
  $('verdict').textContent = '';
  if (!animate || calm.matches) {
    lines.forEach(say);
    showVerdict();
    return;
  }
  lines.forEach((line, i) => timers.push(setTimeout(() => {
    say(line);
    if (i === lines.length - 1) { timers = []; showVerdict(); }
  }, i * 700)));
}

function showVerdict() {
  if (timers.length) return; // still talking
  const { buy } = decide(LAUNCHES[state.pick]);
  $('verdict').className = 'verdict ' + (buy ? 'yes' : 'no');
  $('verdict').textContent = buy
    ? `Bought with ${eth(tradeSize())}, 5% of what you let through.`
    : 'No trade. Nothing was spent.';
}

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
  $('attack').textContent = attacked ? 'Start again' : 'Run the quantum attack';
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

showRoom(false);
showShare();

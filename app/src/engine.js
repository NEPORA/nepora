// The loop: find launches, check them, let the agents talk, and look after open trades.
import { getAddress, isAddress, formatEther, parseEther } from 'viem';
import * as wallet from './wallet.js';
import { opinion, runChecks } from './agents.js';
import { describe, isRefusal, measure, newLaunches, node, quoteBuy, quoteSell, safeHead, tokenAbi, voices } from './chain.js';
import { DATA, model, readJson, settings, writeJson } from './settings.js';
import { trader } from './trade.js';

const eth = (wei) => { const n = Number(formatEther(BigInt(wei))); return n.toFixed(Math.abs(n) < 0.1 ? 4 : 3) + ' ETH'; };
const wei = (n) => parseEther(Number(n).toFixed(18));
const BLOCKS_2H = 55_000n;
const WATCH_MS = 45 * 60_000; // stop looking at a token after this
const day = () => new Date().toISOString().slice(0, 10);
const reason = (e) => String(e?.shortMessage ?? e?.message ?? e).split('\n')[0].slice(0, 160);

const fresh = () => ({ cash: wei(settings.budget).toString(), positions: [], history: [], today: { day: day(), result: '0' } });
// Pretend and real trades are kept apart
const books = { paper: readJson('paper.json', null) ?? fresh(), real: readJson('real.json', null) ?? { ...fresh(), cash: '0' } };
let mode = books.real.positions.length || books.real.trying ? 'real' : 'paper';
let paused = mode === 'real'; // real buying never restarts by itself
let room = [], problem = '', gasPrice = 0n, realBalance = 0n, busy = false, head = 0n;
const tokens = new Map(), launches = [];
const book = () => books[mode];
const keep = () => writeJson(mode + '.json', book());
let line = 0;
function say(who, text, token) { room.push({ id: ++line, at: Date.now(), who, text, token }); room = room.slice(-150); }

const budget = () => (mode === 'paper' ? wei(settings.budget) : wei(settings.realCap));
const size = () => budget() * BigInt(Math.round(settings.tradeShare * 100)) / 10_000n;
const inUse = () => book().positions.reduce((a, p) => a + BigInt(p.cost), 0n);
const desk = () => trader({ node, wallet: wallet.client(), voices });

/* Launches */
async function look() {
  const now = await safeHead();
  // After a long gap, such as a computer that slept, start again from the last two hours. No server reads a gap of many hours.
  const oldest = now - BLOCKS_2H, from = head >= oldest ? head + 1n : oldest;
  if (from > now) return;
  const found = await newLaunches(from, now);
  const again = from === oldest;
  head = now;
  launches.push(...found);
  while (launches.length && launches[0].block < oldest) launches.shift();
  for (const l of again ? found.slice(-6) : found) {
    const t = await describe(l);
    if (Date.now() - t.at > WATCH_MS) continue;
    tokens.set(t.token, { ...t, next: Math.max(Date.now(), t.at + 180_000) });
    say('lookout', `${t.symbol} launched ${Math.max(0, Math.round((Date.now() - t.at) / 60_000))} minutes ago. Watching it.`, t.token);
  }
  if (again) say('lookout', `${launches.length} tokens launched in the last two hours. ${tokens.size ? `${tokens.size} are new enough to follow.` : 'None is new enough to follow, so I am waiting for the next one.'}`);
}

async function judge(t) {
  t.next = Date.now() + 90_000;
  const m = await measure(t, size(), launches.filter((l) => l.deployer === t.deployer).length);
  t.numbers = m;
  t.checks = runChecks(m);
  const failed = t.checks.filter((c) => !c.ok);
  if (failed.length) {
    const text = `Refused ${t.symbol}: ${failed[0].why} (${failed[0].value}).${failed.length > 1 ? ` ${failed.length - 1} more failed.` : ''}`;
    if (t.last !== failed[0].name) say('warden', text, t.token);
    t.last = failed[0].name;
    t.verdict = `Refused: ${failed[0].why}`;
    return;
  }
  t.last = 'passed';
  if (paused) { t.verdict = 'Passed the checks. Buying is paused.'; return; }
  if (book().positions.some((p) => p.token === t.token) || t.bought) return;
  const [s, w] = await Promise.all([opinion('sounder', m), opinion('warden', m)]);
  t.opinions = { sounder: s.sure, warden: w.sure };
  say('sounder', `${t.symbol}: ${s.say} ${s.sure}% sure.`, t.token);
  say('warden', `${t.symbol} passes all seven checks. ${w.say} ${w.sure}% sure it is safe to try.`, t.token);
  if (s.sure < settings.sure || w.sure < settings.sure) {
    t.verdict = 'Passed the checks, but the agents do not agree';
    say('pilot', `Not both ${settings.sure}% sure about ${t.symbol}. No trade.`, t.token);
    return;
  }
  await buy(t, m);
}

/* Trades */
function whyNot() {
  if (paused) return 'buying is paused'; // it may have been paused while the agents were thinking
  const b = book();
  if (b.today.day !== day()) b.today = { day: day(), result: '0' };
  if (-BigInt(b.today.result) >= budget() * BigInt(Math.round(settings.dailyLoss * 100)) / 10_000n) return `today’s loss limit of ${settings.dailyLoss}% is reached`;
  if (b.trying) return 'an earlier purchase is still being confirmed';
  if (b.positions.length >= settings.maxOpen) return `${settings.maxOpen} trades are already open`;
  if (mode === 'paper' && BigInt(b.cash) < size() + gasPrice * 400_000n) return 'there is not enough pretend money left';
  if (mode === 'real') {
    if (!wallet.unlocked()) return 'the agents’ wallet is locked';
    if (inUse() + size() > budget()) return `your limit of ${settings.realCap} ETH is in use`;
    if (realBalance < size() + gasPrice * 2_000_000n) return 'the agents’ wallet does not hold enough ETH';
  }
  return '';
}
async function buy(t, m) {
  const no = whyNot();
  if (no) { t.verdict = 'Agreed, but not bought'; return say('pilot', `I would buy ${t.symbol}, but ${no}.`, t.token); }
  const cost = size(), b = book();
  let got, spent, hash;
  if (mode === 'paper') {
    got = await quoteBuy(t.key, cost);
    spent = cost + gasPrice * 250_000n;
    b.cash = (BigInt(b.cash) - spent).toString();
  } else {
    // Written down first: if the connection drops, the next round finds the tokens anyway
    const had = await held(t.token), checked = m.quoted * cost / m.size;
    b.trying = { token: t.token, symbol: t.symbol, key: t.key, cost: cost.toString(), at: Date.now(), had: had.toString(), expect: checked.toString() };
    t.bought = true;
    keep();
    ({ tokens: got, spent, hash } = await desk().buy(t.key, cost, settings.slippage, undefined, checked));
    delete b.trying;
  }
  t.bought = true;
  t.verdict = 'Bought';
  b.positions.push({ token: t.token, symbol: t.symbol, key: t.key, tokens: got.toString(), cost: spent.toString(), value: cost.toString(), at: Date.now(), hash });
  keep();
  say('pilot', `Bought ${t.symbol} with ${eth(cost)}${mode === 'paper' ? ' of pretend money' : ''}. I sell at ${settings.stop}% down, ${settings.profit}% up, or after ${settings.minutes} minutes.`, t.token);
}
const held = (token) => node.readContract({ address: token, abi: tokenAbi, functionName: 'balanceOf', args: [wallet.address()] });
async function settle() {
  const b = book(), x = b.trying;
  if (!x) return;
  // Only what arrived since the order counts, and a few units that a stranger sent are not a purchase
  const tokens = await held(x.token) - BigInt(x.had ?? 0);
  if (tokens > BigInt(x.expect ?? 0) / 2n) {
    b.positions.push({ token: x.token, symbol: x.symbol, key: x.key, tokens: tokens.toString(), cost: x.cost, value: x.cost, at: x.at });
    say('pilot', `The purchase of ${x.symbol} did go through. I look after it from here.`, x.token);
  } else if (Date.now() - x.at < 180_000) return;
  delete b.trying;
  keep();
}
/** Whether two servers agree that this transaction went through. */
async function landed(hash) {
  let yes = 0;
  for (const v of voices) { if (await v.getTransactionReceipt({ hash }).then((r) => r.status === 'success', () => false)) yes++; if (yes === 2) return true; }
  return false;
}
async function sell(p, why) {
  const b = book();
  let got, hash;
  if (mode === 'paper') {
    const cost = gasPrice * 350_000n;
    const out = await quoteSell(p.key, BigInt(p.tokens));
    got = out > cost ? out - cost : 0n;
    b.cash = (BigInt(b.cash) + got).toString();
  } else {
    if (p.sale && await landed(p.sale.hash)) { got = BigInt(p.sale.out); hash = p.sale.hash; why += ', in a sale that was confirmed late'; } // the amount is the quote
    else {
      if (p.sale && Date.now() - p.sale.at < 180_000) return; // still on its way. After this it can no longer go through
      const left = await held(p.token);
      if (left === 0n) {
        // One server may be wrong. Give up only when the tokens stay away, and then count all of it as lost.
        p.gone ??= Date.now();
        if (Date.now() - p.gone < 600_000) { keep(); throw new Error('I cannot see the tokens in the wallet right now.'); }
        got = 0n; why = 'the tokens are no longer in the wallet';
      } else {
        delete p.gone;
        ({ got, hash } = await desk().sell(p.key, left < BigInt(p.tokens) ? left : BigInt(p.tokens), settings.slippage, undefined, (h, out) => { p.sale = { hash: h, out: out.toString(), at: Date.now() }; keep(); }));
      }
    }
  }
  const result = got - BigInt(p.cost);
  b.positions = b.positions.filter((x) => x !== p);
  count(result);
  b.history.unshift({ symbol: p.symbol, token: p.token, cost: p.cost, got: got.toString(), at: Date.now(), why, hash });
  b.history = b.history.slice(0, 200);
  keep();
  say('pilot', `Sold ${p.symbol} because ${why}. ${result >= 0n ? 'Gained' : 'Lost'} ${eth(result < 0n ? -result : result)}.`, p.token);
}
function count(result) {
  const b = book();
  if (b.today.day !== day()) b.today = { day: day(), result: '0' };
  b.today.result = (BigInt(b.today.result) + result).toString();
}
async function mind(p) {
  let value = 0n;
  try { value = await quoteSell(p.key, BigInt(p.tokens)); } catch (e) { if (!isRefusal(e)) throw e; }
  p.value = value.toString();
  const now = Number(value) / Number(p.cost);
  const why = now <= 1 - settings.stop / 100 ? `it fell ${Math.round((1 - now) * 100)}%` : now >= 1 + settings.profit / 100 ? `it rose ${Math.round((now - 1) * 100)}%` : Date.now() - p.at > settings.minutes * 60_000 ? 'its time was up' : p.exit;
  if (!why) return;
  if (value === 0n) { if (!p.stuck) say('pilot', `I cannot sell ${p.symbol}: nobody is left to buy it. I keep trying.`, p.token); p.stuck = true; return; }
  if (p.wait > Date.now()) return;
  try { await sell(p, why); p.fails = 0; } catch (e) {
    // Wait longer after each failure, and count the gas it cost as a loss
    p.fails = (p.fails ?? 0) + 1;
    p.wait = Date.now() + Math.min(300_000, 6_000 * 2 ** p.fails);
    if (e.gas) count(-e.gas);
    if (e.rejected) delete p.sale;
    keep();
    throw e;
  }
}

/* One thing at a time, so two trades never race */
async function round() {
  if (busy) return;
  busy = true;
  try {
    gasPrice = await node.getGasPrice();
    if (wallet.address()) realBalance = await node.getBalance({ address: wallet.address() });
    if (mode === 'real') await settle();
    if (mode === 'paper' || wallet.unlocked()) {
      for (const p of [...book().positions]) {
        try { await mind(p); } catch (e) { if (p.told !== reason(e)) say('pilot', `Selling ${p.symbol} did not work, I try again: ${reason(e)}`, p.token); p.told = reason(e); }
      }
    }
    await look();
    for (const [k, t] of tokens) {
      if (Date.now() - t.at > WATCH_MS) { tokens.delete(k); continue; }
      if (t.next > Date.now()) continue;
      try { await judge(t); } catch (e) { t.verdict = 'Could not read it this time. Trying again soon.'; t.error = reason(e); }
      break; // one per round keeps the public providers happy
    }
    problem = '';
  } catch (e) { problem = `Cannot reach Robinhood Chain right now. Trying again. (${reason(e)})`; } finally { busy = false; }
}
export function start() {
  say('pilot', mode === 'real' ? 'Real trades were left open. Unlock the wallet so I can look after them.' : 'Trading with pretend money at real prices.');
  const loop = async () => { await round(); setTimeout(loop, 6000); };
  loop();
}
async function alone(fn) {
  for (let i = 0; busy; i++) { if (i > 600) throw new Error('The agents are busy. Try again.'); await new Promise((r) => setTimeout(r, 100)); }
  busy = true;
  try { return await fn(); } finally { busy = false; }
}

export const actions = {
  pause({ on }) { paused = !!on; say('pilot', paused ? 'Buying is paused. I still look after open trades.' : 'Buying is on again.'); },
  sellAll() { for (const p of book().positions) { p.exit = 'you asked me to'; delete p.wait; } if (!paused) actions.pause({ on: true }); },
  reset() { return alone(() => { if (mode !== 'paper') throw new Error('Only pretend money can be reset.'); books.paper = fresh(); keep(); say('pilot', `Starting again with ${settings.budget} ETH of pretend money.`); }); },
  makeWallet({ pass }) { wallet.create(pass); },
  unlock({ pass }) { wallet.unlock(pass); },
  lock() { if (mode === 'real' && (book().positions.length || book().trying)) throw new Error('Sell the open trades first, or nobody looks after them.'); wallet.lock(); },
  mode({ to, understood }) {
    return alone(() => {
      if (to !== 'paper' && to !== 'real') throw new Error('Unknown mode.');
      if (book().positions.length || book().trying) throw new Error('Sell the open trades before you switch.');
      if (to === 'real') {
        if (understood !== true) throw new Error('Tick the box to confirm that you understand the risk.');
        if (!wallet.unlocked()) throw new Error('Unlock the agents’ wallet first.');
      }
      mode = to; paused = to === 'real';
      for (const t of tokens.values()) t.bought = false;
      say('pilot', to === 'real' ? 'Real money now. Buying stays paused until you turn it on.' : 'Back to pretend money.');
    });
  },
  withdraw({ to }) {
    return alone(async () => {
      if (!isAddress(String(to))) throw new Error('That is not a valid address.');
      const r = await desk().withdraw(getAddress(to));
      say('pilot', `Sent ${eth(r.value)} out of the agents’ wallet.`);
    });
  },
};
export function state() {
  const b = book();
  const open = b.positions.reduce((a, p) => a + BigInt(p.value), 0n);
  const cash = mode === 'paper' ? BigInt(b.cash) : realBalance;
  return {
    mode, paused, problem, room, folder: DATA, settings, model: { ...model, hasKey: !!process.env.NEPORA_MODEL_KEY },
    money: { cash: eth(cash), open: eth(open), total: eth(cash + open), today: eth(b.today.day === day() ? b.today.result : 0), trade: eth(size()) },
    wallet: { address: wallet.address(), unlocked: wallet.unlocked(), balance: eth(realBalance) },
    positions: b.positions.map((p) => ({ symbol: p.symbol, token: p.token, cost: eth(p.cost), value: eth(p.value), change: Math.round((Number(p.value) / Number(p.cost) - 1) * 100), at: p.at })),
    history: b.history.slice(0, 30).map((h) => ({ symbol: h.symbol, token: h.token, result: eth(BigInt(h.got) - BigInt(h.cost)), good: BigInt(h.got) >= BigInt(h.cost), why: h.why, at: h.at, hash: h.hash })),
    tokens: [...tokens.values()].reverse().map((t) => ({ token: t.token, symbol: t.symbol, at: t.at, verdict: t.verdict ?? (Date.now() < t.at + 180_000 ? 'Too new. First look after 3 minutes.' : 'In line for its first look.'), checks: t.checks?.map(({ name, value, ok }) => ({ name, value, ok })), opinions: t.opinions })),
  };
}

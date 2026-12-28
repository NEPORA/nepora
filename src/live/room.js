// The four agents in a browser tab: real launches, real prices, pretend money. It holds no key and can send nothing.
import { formatEther, parseEther } from 'viem';

const BLOCKS_2H = 55_000n, WAIT_MS = 180_000, KEEP = 8;
const CREW = { lookout: 'Lookout', sounder: 'Sounder', warden: 'Warden', pilot: 'Pilot' };
const eth = (wei) => `${Number(formatEther(wei)).toFixed(4)} ETH`;

/** `chain`, `agents` and `settings` come from the app's own files. `changed` runs after every change. */
export function makeRoom({ chain, agents, settings, changed = () => {}, now = Date.now }) {
  const room = { tokens: [], launched: 0, bought: 0, looked: 0, refused: 0, cash: parseEther(String(settings.budget)), trades: [], problem: '', ready: false };
  const size = () => parseEther(String(settings.budget)) * BigInt(settings.tradeShare) / 100n;
  let head = 0n, launches = [], waiting = [], gas = 0n, busy = false;

  async function add(l) {
    if (room.tokens.some((t) => t.token === l.token)) return;
    await show(await chain.describe(l));
  }

  async function show(described) {
    const t = Object.assign(described, { lines: [], checks: null, state: 'Looking' });
    room.tokens.unshift(t);
    // Drop the oldest ones, but never a token that the agents hold
    for (let i = room.tokens.length - 1; room.tokens.length > KEEP && i > 0; i--) if (!room.trades.some((x) => x.t === room.tokens[i] && !x.why)) room.tokens.splice(i, 1);
    changed(t);
    await look(t);
  }

  async function look(t) {
    const first = !t.checks;
    t.m = await chain.measure(t, size(), launches.filter((l) => l.deployer === t.deployer).length, head);
    t.checks = agents.runChecks(t.m);
    if (first) { room.looked++; if (t.checks.some((c) => !c.ok)) room.refused++; }
    await decide(t);
  }

  /** The same steps as the app: checks first, then both opinions, then Pilot. */
  async function decide(t) {
    if (!t.checks) return;
    const age = Math.max(1, Math.round(t.m.minutes));
    const lines = [['lookout', `${t.symbol} launched ${age} minute${age === 1 ? '' : 's'} ago. ${t.m.buys} buy${t.m.buys === 1 ? '' : 's'} and ${t.m.sells} sell${t.m.sells === 1 ? '' : 's'} so far.`]];
    const failed = t.checks.filter((c) => !c.ok), others = failed.length - 1;
    t.agreed = false;
    if (failed.length) {
      lines.push(['warden', `Refused: ${failed[0].why} (${failed[0].value}).${others ? ` ${others} other check${others > 1 ? 's' : ''} failed too.` : ''}`], ['pilot', 'Standing down.']);
      t.state = 'Refused';
    } else {
      const [s, w] = await Promise.all([agents.opinion('sounder', t.m), agents.opinion('warden', t.m)]);
      t.agreed = s.sure >= settings.sure && w.sure >= settings.sure;
      lines.push(['sounder', `${s.say} ${s.sure}% sure.`], ['warden', `It passes all seven checks. ${w.say} ${w.sure}% sure it is safe to try.`]);
      t.state = t.agreed ? 'Agreed' : 'No deal';
      if (!t.agreed) lines.push(['pilot', `They are not both ${settings.sure}% sure. Standing down.`]);
    }
    if (t.agreed && !t.tried) await buy(t);
    const mine = room.trades.find((x) => x.t === t);
    if (mine) { t.state = mine.why ? 'Sold' : 'Bought'; lines.push(['pilot', story(mine)]); }
    else if (t.agreed) lines.push(['pilot', t.tried]);
    t.lines = lines;
    changed(t);
  }

  async function buy(t) {
    const cost = size() + gas * 250_000n;
    if (room.trades.filter((x) => !x.why).length >= settings.maxOpen) { t.tried = `Both agree, but ${settings.maxOpen} trades are already open.`; return; }
    if (room.cash < cost) { t.tried = 'Both agree, but the pretend money is used up.'; return; }
    t.tried = 'yes';
    let tokens;
    try { tokens = await chain.quoteBuy(t.key, size()); } catch (e) { t.tried = ''; throw e; }
    room.cash -= cost;
    room.trades.unshift({ t, tokens, cost, value: size(), at: now() });
  }

  const story = (x) => (x.why
    ? `Sold because ${x.why}. ${x.got >= x.cost ? 'Gained' : 'Lost'} ${eth(x.got >= x.cost ? x.got - x.cost : x.cost - x.got)} of pretend money.`
    : `Both agree. Bought with ${eth(x.cost)} of pretend money, worth ${eth(x.value)} now. I sell at ${settings.stop}% down, ${settings.profit}% up, or after ${settings.minutes} minutes.`);

  async function mind(x) {
    x.value = await chain.quoteSell(x.t.key, x.tokens).catch((e) => { if (chain.isRefusal(e)) return 0n; throw e; });
    const part = Number(x.value) / Number(x.cost);
    const why = part <= 1 - settings.stop / 100 ? `it fell ${Math.round((1 - part) * 100)}%` : part >= 1 + settings.profit / 100 ? `it rose ${Math.round((part - 1) * 100)}%` : now() - x.at > settings.minutes * 60_000 ? 'its time was up' : '';
    if (!why || x.value === 0n) return; // nobody to sell to: try again next time
    x.got = x.value > gas * 350_000n ? x.value - gas * 350_000n : 0n;
    x.why = why;
    room.cash += x.got;
  }

  async function round(selected) {
    if (busy) return;
    busy = true;
    try {
      const top = await chain.safeHead();
      gas = await chain.node.getGasPrice();
      if (!room.ready) {
        launches = await chain.newLaunches(top - BLOCKS_2H, top);
        head = top;
        const buys = await chain.countBuys(launches.map((l) => l.token), top - BLOCKS_2H, top);
        room.launched = launches.length;
        room.bought = buys.size;
        room.ready = true;
        changed();
        const old = (l) => Number(top - l.block) * 0.13 > WAIT_MS / 1000;
        const busiest = launches.filter((l) => old(l) && buys.has(l.token)).sort((a, b) => buys.get(b.token) - buys.get(a.token)).slice(0, 3);
        const newest = launches.filter((l) => old(l) && !busiest.includes(l)).slice(-3);
        waiting = launches.filter((l) => !old(l)).map((l) => ({ l, from: now() }));
        const list = [];
        let failed;
        const keep = (results, use = () => {}) => { for (const r of results) if (r.status === 'rejected') failed = r.reason; else use(r.value); };
        keep(await Promise.allSettled([...newest, ...busiest.reverse()].map((l) => chain.describe(l))), (t) => list.push(t));
        // One question about all of them. If it fails, each token is still counted by itself.
        await chain.catchUp(list, top).catch(() => {});
        for (let i = 0; i < list.length; i += 3) keep(await Promise.allSettled(list.slice(i, i + 3).map(show)));
        if (failed && !room.looked) { room.ready = false; throw failed; }
      } else {
        // A tab that slept for hours continues from the last two hours, because no server reads a longer gap
        const oldest = top - BLOCKS_2H, from = head >= oldest ? head + 1n : oldest;
        const found = top >= from ? await chain.newLaunches(from, top) : [];
        head = top;
        launches.push(...found);
        room.launched += found.length;
        waiting.push(...found.map((l) => ({ l, from: now() })));
        const ripe = waiting.filter((w) => now() - w.from >= WAIT_MS);
        waiting = waiting.filter((w) => !ripe.includes(w));
        for (const { l } of ripe.slice(-2)) await add(l);
        for (const x of room.trades.filter((y) => !y.why)) { await mind(x); await decide(x.t); }
        if (selected && !(selected.seen < oldest) && !room.trades.some((x) => x.t === selected)) await look(selected);
      }
      room.waiting = waiting.length;
      room.problem = '';
    } catch (e) {
      room.problem = String(e.shortMessage ?? e.message ?? e).split('\n')[0];
    } finally { busy = false; changed(); }
  }

  return { room, round, decide, CREW };
}

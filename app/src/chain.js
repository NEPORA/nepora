// Everything the agents read from Robinhood Chain. No API key and no server of ours.
import { createPublicClient, defineChain, encodeAbiParameters, fallback, getAddress, http, keccak256, parseAbi, parseAbiItem, zeroAddress } from 'viem';

export const A = {
  factory: '0x134216dE473810945cD63d6c874e7a5c42E64ced', // Pons V3 launches
  poolManager: '0x8366a39cc670b4001a1121b8f6a443a643e40951', // Uniswap v4
  stateView: '0xf3334192d15450cdd385c8b70e03f9a6bd9e673b',
  quoter: '0x8dc178efb8111bb0973dd9d722ebeff267c98f94',
  router: '0x8876789976decbfcbbbe364623c63652db8c0904',
  permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
};
const READ = ['https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org', 'https://robinhood-chain.gateway.tenderly.co', 'https://4663.rpc.thirdweb.com', 'https://rpc.mainnet.chain.robinhood.com'];
// The most blocks that each server reads in one request, and how many requests it takes at the same time
const LOGS = [['https://robinhood-chain.gateway.tenderly.co', 55_000n, 1], ['https://robinhood.daybreak-rpc.network', 1900n, 6], ['https://4663.rpc.thirdweb.com', 990n, 2]];
const extra = process.env.NEPORA_RPC;

export const chain = defineChain({ id: 4663, name: 'Robinhood Chain', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: READ } }, blockExplorers: { default: { name: 'Blockscout', url: 'https://robinhoodchain.blockscout.com' } }, contracts: { multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' } } });
export const transport = fallback((extra ? [extra, ...READ] : READ).map((u) => http(u, { timeout: 10_000, retryCount: 1 })));
// The website joins its reads into one request, because every visitor uses the free servers. The app asks one by one.
export const node = createPublicClient({ chain, transport, batch: { multicall: process.env.NEPORA_WEBSITE ? { wait: 20 } : false } });
/** Each server by itself, for real trades: one server alone must not decide the price. */
export const voices = (extra ? [extra, ...READ] : READ).slice(0, 4).map((u) => createPublicClient({ chain, transport: http(u, { timeout: 6_000, retryCount: 0 }) }));
/** A block that every server should know by now. */
export const safeHead = async () => await node.getBlockNumber({ cacheTime: 0 }) - 20n;
const logNodes = LOGS.map(([u, span, together]) => ({ span, together, tired: 0, client: createPublicClient({ chain, transport: http(u, { timeout: 12_000, retryCount: 0 }) }) }));

/** Logs from any provider that answers, split into ranges it accepts. */
export async function logs(filter, from, to) {
  if (to - from > 108_000n) throw new Error('No provider could read that many blocks.');
  let last;
  // A server that failed a moment ago is asked last, so a busy one gets time to recover
  for (const server of [...logNodes].sort((a, b) => (a.tired > Date.now() ? a.tired : 0) - (b.tired > Date.now() ? b.tired : 0))) {
    const { span, together, client } = server;
    if ((to - from) / span > 32n) continue;
    try {
      // A server that is behind would leave out the newest logs without saying so
      if (await client.getBlockNumber({ cacheTime: 0 }) < to) throw new Error('This provider is behind.');
      const starts = [];
      for (let a = from; a <= to; a += span + 1n) starts.push(a);
      const out = [];
      for (let i = 0; i < starts.length; i += together) {
        out.push(...await Promise.all(starts.slice(i, i + together).map((a) => client.getLogs({ ...filter, fromBlock: a, toBlock: a + span < to ? a + span : to }))));
      }
      return out.flat();
    } catch (e) { last = e; server.tired = Date.now() + 20_000; }
  }
  throw last ?? new Error('No provider could read that many blocks.');
}

const LAUNCH = parseAbiItem('event TokenLaunchedInstant(address indexed token, address indexed deployer, address indexed pairToken, uint256 launchConfigId, uint256 positionId, int24 startTick)');
const SWAP = parseAbiItem('event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)');
const TRANSFER = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');
const factoryAbi = parseAbi(['function hookOf(address) view returns (address)']);
const hookAbi = parseAbi(['function launches(bytes32) view returns (bool registered, bool memecoinIsCurrency0, address memecoin, address quoteToken, address creator, address buybackCreatorRecipient, uint16 creatorTaxBps, uint16 protocolFeeShareBps, uint16 buybackBurnBps, uint16 hookFeeBps, uint16 maxInternalPriceImpactBps, bool buybackEnabled, uint64 buybackVestingSeconds)']);
const stateAbi = parseAbi(['function getSlot0(bytes32) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)', 'function getLiquidity(bytes32) view returns (uint128)']);
export const tokenAbi = parseAbi(['function symbol() view returns (string)', 'function totalSupply() view returns (uint256)', 'function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)', 'event Transfer(address indexed from, address indexed to, uint256 value)']);
const quoterAbi = parseAbi(['struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }', 'struct Params { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }', 'function quoteExactInputSingle(Params params) returns (uint256 amountOut, uint256 gasEstimate)']);

/** New tokens that trade against ETH. */
export async function newLaunches(from, to) {
  const found = await logs({ address: A.factory, event: LAUNCH }, from, to);
  return found.filter((l) => l.args.pairToken === zeroAddress).map((l) => ({ token: l.args.token, deployer: l.args.deployer, startTick: l.args.startTick, block: l.blockNumber }));
}

/** How often each of these tokens was bought from its pool. Tokens that nobody bought are missing. */
export async function countBuys(tokens, from, to) {
  const count = new Map();
  if (!tokens.length) return count;
  for (const l of await logs({ address: tokens, event: TRANSFER, args: { from: A.poolManager } }, from, to)) {
    const token = getAddress(l.address);
    count.set(token, (count.get(token) ?? 0) + 1);
  }
  return count;
}

/** The parts of a launch that never change. */
export async function describe(launch) {
  const { token, block } = launch;
  const [hook, symbol, supply, { timestamp }] = await Promise.all([
    node.readContract({ address: A.factory, abi: factoryAbi, functionName: 'hookOf', args: [token] }),
    node.readContract({ address: token, abi: tokenAbi, functionName: 'symbol' }).catch(() => '?'),
    node.readContract({ address: token, abi: tokenAbi, functionName: 'totalSupply' }),
    logNodes[0].client.getBlock({ blockNumber: block }).catch(() => node.getBlock({ blockNumber: block })),
  ]);
  const key = { currency0: zeroAddress, currency1: token, fee: 0, tickSpacing: 200, hooks: hook };
  const id = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'uint24' }, { type: 'int24' }, { type: 'address' }], [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks]));
  return { ...launch, key, id, supply, at: Number(timestamp) * 1000, symbol: cleanName(symbol), seen: block - 1n, balances: new Map(), buyers: new Set(), sellers: new Set(), buys: 0, sells: 0, prices: [] };
}
// Names are written by strangers: show letters and numbers only
export const cleanName = (s) => String(s).normalize('NFKC').replace(/[^\p{L}\p{N}$_. -]/gu, '').trim().slice(0, 16) || 'unnamed';

const quote = (key, buy, amount, client = node) => client.simulateContract({ address: A.quoter, abi: quoterAbi, functionName: 'quoteExactInputSingle', args: [{ poolKey: key, zeroForOne: buy, exactAmount: amount, hookData: '0x' }] }).then((r) => r.result[0]);
export const quoteBuy = (key, eth, client) => quote(key, true, eth, client);
export const quoteSell = (key, tokens, client) => quote(key, false, tokens, client);
/** A sale the pool refuses is an answer. A provider that is down is not. */
export const isRefusal = (e) => { for (let x = e; x; x = x.cause) if (x.name === 'ContractFunctionRevertedError' || x.name === 'ExecutionRevertedError') return true; return false; };

const NOT_HOLDERS = new Set([A.poolManager, zeroAddress, '0x000000000000000000000000000000000000dead', '0xa147624fd91da5586ed01506ddf598888e7a4631', '0x18cdff81e5ae2a3ea6833f4b67450c6fdce6e980', A.factory].map((a) => a.toLowerCase()));

function tally(t, moves, swaps, head) {
  for (const { args: { from, to, value } } of moves) {
    t.balances.set(from, (t.balances.get(from) ?? 0n) - value);
    t.balances.set(to, (t.balances.get(to) ?? 0n) + value);
    if (from.toLowerCase() === A.poolManager) t.buyers.add(to);
    if (to.toLowerCase() === A.poolManager) t.sellers.add(from);
  }
  for (const { args } of swaps) args.amount0 < 0n ? t.buys++ : t.sells++;
  t.seen = head;
}

/** Count the past of several tokens that were not counted yet, with the requests of one. */
export async function catchUp(tokens, head) {
  if (!tokens.length) return;
  const from = tokens.reduce((a, t) => (t.seen < a ? t.seen : a), tokens[0].seen) + 1n;
  if (from > head) return;
  const [moves, swaps] = await Promise.all([logs({ address: tokens.map((t) => t.token), event: TRANSFER }, from, head), logs({ address: A.poolManager, event: SWAP, args: { id: tokens.map((t) => t.id) } }, from, head)]);
  for (const t of tokens) tally(t, moves.filter((l) => l.blockNumber > t.seen && getAddress(l.address) === getAddress(t.token)), swaps.filter((l) => l.blockNumber > t.seen && l.args.id === t.id), head);
}

/** Fresh numbers for one token. `t` keeps what was already counted. `head` saves asking for the newest block again. */
export async function measure(t, size, launches, head) {
  head ??= await safeHead();
  if (head > t.seen) {
    const [moves, swaps] = await Promise.all([logs({ address: t.token, event: TRANSFER }, t.seen + 1n, head), logs({ address: A.poolManager, event: SWAP, args: { id: t.id } }, t.seen + 1n, head)]);
    tally(t, moves, swaps, head);
  }
  const [hook, slot, liquidity, tokens] = await Promise.all([
    node.readContract({ address: t.key.hooks, abi: hookAbi, functionName: 'launches', args: [t.id] }),
    node.readContract({ address: A.stateView, abi: stateAbi, functionName: 'getSlot0', args: [t.id] }),
    node.readContract({ address: A.stateView, abi: stateAbi, functionName: 'getLiquidity', args: [t.id] }),
    quoteBuy(t.key, size),
  ]);
  if (!hook[0]) throw new Error('This pool is not a registered Pons launch.');
  const back = await quoteSell(t.key, tokens).catch((e) => { if (isRefusal(e)) return 0n; throw e; });
  const root = Number(slot[0]) / 2 ** 96;
  const pool = Number(liquidity) * (1 / root - 1.0001 ** (-t.startTick / 2)) / 1e18;
  const share = (n) => Number(n * 1_000_000n / t.supply) / 10_000;
  const holders = [...t.balances].filter(([a, n]) => n > 0n && !NOT_HOLDERS.has(a.toLowerCase())).sort((a, b) => (b[1] > a[1] ? 1 : -1));
  const price = 1 / root ** 2;
  t.prices.push([Date.now(), price]);
  if (t.prices.length > 60) t.prices.shift();
  return {
    quoted: tokens, size,
    fee: (hook[6] + hook[9]) / 100,
    roundTrip: Math.round((1 - Number(back) / Number(size)) * 1000) / 10,
    creator: share(t.balances.get(getAddress(t.deployer)) ?? 0n),
    largest: share(holders[0]?.[1] ?? 0n),
    ten: share(holders.slice(0, 10).reduce((a, [, n]) => a + n, 0n)),
    pool: Math.max(0, pool),
    launches,
    holders: holders.length, buyers: t.buyers.size, sellers: t.sellers.size, buys: t.buys, sells: t.sells,
    change: Math.round((price / t.prices[0][1] - 1) * 1000) / 10,
    minutes: Math.round((Date.now() - t.at) / 6000) / 10,
  };
}

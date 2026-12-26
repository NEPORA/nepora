// Real swaps through Uniswap's Universal Router, signed by the agents' own wallet.
import { concatHex, encodeAbiParameters, maxUint48, parseAbi, parseEventLogs, zeroAddress } from 'viem';
import { A, quoteBuy, quoteSell, tokenAbi } from './chain.js';

const routerAbi = parseAbi(['function execute(bytes commands, bytes[] inputs, uint256 deadline) payable']);
const permitAbi = parseAbi(['function approve(address token, address spender, uint160 amount, uint48 expiration)', 'function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)']);
const allowanceAbi = parseAbi(['function allowance(address owner, address spender) view returns (uint256)']);
const KEY = { type: 'tuple', components: [{ name: 'currency0', type: 'address' }, { name: 'currency1', type: 'address' }, { name: 'fee', type: 'uint24' }, { name: 'tickSpacing', type: 'int24' }, { name: 'hooks', type: 'address' }] };
const EXACT_IN = [{ type: 'tuple', components: [{ ...KEY, name: 'poolKey' }, { name: 'zeroForOne', type: 'bool' }, { name: 'amountIn', type: 'uint128' }, { name: 'amountOutMinimum', type: 'uint128' }, { name: 'hookData', type: 'bytes' }] }];
const PAIR = [{ type: 'address' }, { type: 'uint256' }];

export function swapInput(key, buy, amountIn, least) {
  const from = buy ? key.currency0 : key.currency1, to = buy ? key.currency1 : key.currency0;
  const actions = concatHex(['0x06', '0x0c', '0x0f']); // swap exact input, pay all, take all
  return encodeAbiParameters([{ type: 'bytes' }, { type: 'bytes[]' }], [actions, [
    encodeAbiParameters(EXACT_IN, [{ poolKey: key, zeroForOne: buy, amountIn, amountOutMinimum: least, hookData: '0x' }]),
    encodeAbiParameters(PAIR, [from, amountIn]),
    encodeAbiParameters(PAIR, [to, least]),
  ]]);
}

/** `voices` are single servers. A real trade takes the best price that any two of them report, so a false low one cannot lower the limit. */
export function trader({ node, wallet, voices = [] }) {
  const me = wallet.account.address;
  async function send(request, sent = () => {}) {
    const { request: ready } = await node.simulateContract({ account: wallet.account, ...request }); // a trade that would fail is never sent
    const hash = await wallet.writeContract(ready);
    sent(hash);
    const r = await node.waitForTransactionReceipt({ hash, timeout: 90_000 });
    if (r.status !== 'success') throw Object.assign(new Error('The network rejected the transaction.'), { gas: gasOf(r), rejected: true });
    return r;
  }
  const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 120);
  const floor = (out, slippage) => out * BigInt(Math.round((100 - slippage) * 100)) / 10_000n;
  async function price(key, buy, amount) {
    const ask = (client) => (buy ? quoteBuy : quoteSell)(key, amount, client);
    if (!voices.length) return ask(node);
    const heard = [];
    for (let i = 0; i < voices.length && heard.length < 2; i += 2) for (const r of await Promise.allSettled(voices.slice(i, i + 2).map(ask))) if (r.status === 'fulfilled') heard.push(r.value);
    if (!heard.length) return ask(node); // gives the real reason
    if (buy && heard.length < 2) throw new Error('Only one server knows the price, so I do not buy.');
    return heard.reduce((a, b) => (a > b ? a : b));
  }
  /** `least` is the lowest amount to accept, whatever the price is now. */
  const swap = async (key, buy, amount, slippage, until, least = 0n, sent) => {
    const out = await price(key, buy, amount), low = floor(out, slippage);
    if (out < least) throw new Error('The price moved too far since the checks.');
    const r = await send({ address: A.router, abi: routerAbi, functionName: 'execute', args: ['0x10', [swapInput(key, buy, amount, low > least ? low : least)], until ?? deadline()], value: buy ? amount : 0n }, (hash) => sent?.(hash, out));
    return { r, out };
  };
  const gasOf = (r) => r.gasUsed * r.effectiveGasPrice;

  return {
    /** `checked` is the number of tokens this amount bought when the checks ran. */
    async buy(key, eth, slippage, until, checked = 0n) {
      const { r } = await swap(key, true, eth, slippage, until, floor(checked, slippage));
      const tokens = parseEventLogs({ abi: tokenAbi, eventName: 'Transfer', logs: r.logs }).filter((l) => l.address.toLowerCase() === key.currency1.toLowerCase() && l.args.to === me).reduce((a, l) => a + l.args.value, 0n);
      return { tokens, spent: eth + gasOf(r), hash: r.transactionHash };
    },
    /** `sent` gets the hash and the quote as soon as the sale is on its way. An error carries the gas it used up. */
    async sell(key, tokens, slippage, until, sent) {
      const token = key.currency1;
      let gas = 0n;
      try {
        // Allow exactly this sale, nothing more, and only when an earlier try has not done so already
        const [first, second] = await Promise.all([
          node.readContract({ address: token, abi: allowanceAbi, functionName: 'allowance', args: [me, A.permit2] }),
          node.readContract({ address: A.permit2, abi: permitAbi, functionName: 'allowance', args: [me, token, A.router] }),
        ]);
        if (first < tokens) gas += gasOf(await send({ address: token, abi: tokenAbi, functionName: 'approve', args: [A.permit2, tokens] }));
        if (second[0] < tokens) gas += gasOf(await send({ address: A.permit2, abi: permitAbi, functionName: 'approve', args: [token, A.router, tokens, Number(maxUint48)] }));
        const before = await node.getBalance({ address: me });
        const { r, out } = await swap(key, false, tokens, slippage, until, 0n, sent);
        // Money that somebody sends in the meantime is not profit
        const gain = await node.getBalance({ address: me }) - before + gasOf(r);
        return { got: (gain < out ? gain : out) - gasOf(r) - gas, hash: r.transactionHash };
      } catch (e) { e.gas = (e.gas ?? 0n) + gas; throw e; }
    },
    async withdraw(to) {
      const [balance, gasPrice] = await Promise.all([node.getBalance({ address: me }), node.getGasPrice()]);
      const gas = await node.estimateGas({ account: me, to, value: balance / 2n });
      const value = balance - gas * gasPrice * 3n;
      if (value <= 0n) throw new Error('There is not enough ETH to send.');
      const hash = await wallet.sendTransaction({ to, value, gas, maxFeePerGas: gasPrice * 2n, maxPriorityFeePerGas: 0n });
      const r = await node.waitForTransactionReceipt({ hash, timeout: 90_000 });
      if (r.status !== 'success') throw new Error('The other address refused the money.');
      return { hash, value };
    },
  };
}
export const NATIVE = zeroAddress;

// Real swaps through Uniswap's Universal Router, signed by the agents' own wallet.
import { concatHex, encodeAbiParameters, maxUint48, parseAbi, parseEventLogs, zeroAddress } from 'viem';
import { A, quoteBuy, quoteSell, tokenAbi } from './chain.js';

const routerAbi = parseAbi(['function execute(bytes commands, bytes[] inputs, uint256 deadline) payable']);
const permitAbi = parseAbi(['function approve(address token, address spender, uint160 amount, uint48 expiration)', 'function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)']);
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

export function trader({ node, wallet }) {
  const me = wallet.account.address;
  async function send(request) {
    const { request: ready } = await node.simulateContract({ account: wallet.account, ...request }); // a trade that would fail is never sent
    const hash = await wallet.writeContract(ready);
    const r = await node.waitForTransactionReceipt({ hash, timeout: 90_000 });
    if (r.status !== 'success') throw new Error('The network rejected the transaction.');
    return r;
  }
  const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 120);
  const floor = (out, slippage) => out * BigInt(Math.round((100 - slippage) * 100)) / 10_000n;
  const swap = async (key, buy, amount, slippage, until) => {
    const out = await (buy ? quoteBuy : quoteSell)(key, amount, node);
    return send({ address: A.router, abi: routerAbi, functionName: 'execute', args: ['0x10', [swapInput(key, buy, amount, floor(out, slippage))], until ?? deadline()], value: buy ? amount : 0n });
  };
  const gasOf = (r) => r.gasUsed * r.effectiveGasPrice;

  return {
    async buy(key, eth, slippage, until) {
      const r = await swap(key, true, eth, slippage, until);
      const tokens = parseEventLogs({ abi: tokenAbi, eventName: 'Transfer', logs: r.logs }).filter((l) => l.address.toLowerCase() === key.currency1.toLowerCase() && l.args.to === me).reduce((a, l) => a + l.args.value, 0n);
      return { tokens, spent: eth + gasOf(r), hash: r.transactionHash };
    },
    async sell(key, tokens, slippage, until) {
      const token = key.currency1;
      const before = await node.getBalance({ address: me });
      // Allow exactly this sale, nothing more
      await send({ address: token, abi: tokenAbi, functionName: 'approve', args: [A.permit2, tokens] });
      await send({ address: A.permit2, abi: permitAbi, functionName: 'approve', args: [token, A.router, tokens, Number(maxUint48)] });
      const r = await swap(key, false, tokens, slippage, until);
      return { got: await node.getBalance({ address: me }) - before, hash: r.transactionHash };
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

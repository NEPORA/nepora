// A small local chain for tests, in plain JavaScript. It speaks the wallet and node calls that viem uses.
// With `fork` it reads the state of a real network and keeps every change to itself.
import nodeHttp from 'node:http';
import { createBlock } from '@ethereumjs/block';
import { createCustomCommon, Hardfork, Mainnet } from '@ethereumjs/common';
import { createEVM } from '@ethereumjs/evm';
import { MerkleStateManager, RPCStateManager } from '@ethereumjs/statemanager';
import { createTxFromRLP } from '@ethereumjs/tx';
import { Account, createAccount, createAddressFromString, fetchFromProvider } from '@ethereumjs/util';
import { createVM, runTx } from '@ethereumjs/vm';
import { bytesToHex, createPublicClient, createWalletClient, custom, defineChain, fallback, http, hexToBytes, keccak256, numberToHex, parseEther, stringToHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const GAS = 30_000_000n;

// Free providers have no eth_getProof, so read an account from its plain parts
class ForkState extends RPCStateManager {
  async getAccountFromProvider(address) {
    const get = (method) => fetchFromProvider(this._provider, { method, params: [address.toString(), this._blockTag] });
    const [balance, nonce, code] = await Promise.all([get('eth_getBalance'), get('eth_getTransactionCount'), get('eth_getCode')]);
    return createAccount({ balance: BigInt(balance), nonce: BigInt(nonce), codeHash: hexToBytes(keccak256(code)) });
  }
}

/** One local address that passes reads on to several free servers, so that a busy one does not stop a test. */
export async function relay(urls) {
  const { request } = fallback(urls.map((u) => http(u, { timeout: 8_000, retryCount: 0 })), { retryCount: 3, retryDelay: 400 })({});
  const server = nodeHttp.createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    const { id, method, params } = JSON.parse(body);
    let answer;
    try { answer = { result: await request({ method, params }) }; } catch (e) { answer = { error: { code: -32000, message: e.details ?? e.message } }; }
    res.setHeader('content-type', 'application/json').end(JSON.stringify({ jsonrpc: '2.0', id, ...answer }));
  });
  server.on('connection', (s) => s.unref()).unref();
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${server.address().port}`;
}

export async function localChain({ fork, chainId = 31337 } = {}) {
  const common = createCustomCommon({ chainId }, Mainnet, { hardfork: Hardfork.Prague });
  const stateManager = fork
    ? new ForkState({ provider: fork.url, blockTag: fork.block, common })
    : new MerkleStateManager({ common });
  const evm = await createEVM({ common, stateManager });
  const vm = await createVM({ common, stateManager, evm });
  let number = fork ? fork.block : 1n;
  let time = fork ? fork.time : BigInt(Math.floor(Date.now() / 1000));
  const receipts = new Map();
  const block = () => createBlock({ header: { number, timestamp: time, gasLimit: GAS * 2n, baseFeePerGas: 7n } }, { common, skipConsensusFormatValidation: true });
  const addr = createAddressFromString;
  const account = async (a) => (await stateManager.getAccount(addr(a))) ?? new Account();
  const revert = (data) => Object.assign(new Error('execution reverted'), { code: 3, data });

  async function call(tx) {
    await stateManager.checkpoint();
    try {
      const r = await evm.runCall({
        caller: addr(tx.from ?? '0x0000000000000000000000000000000000000001'), origin: addr(tx.from ?? '0x0000000000000000000000000000000000000001'),
        to: tx.to ? addr(tx.to) : undefined, data: hexToBytes(tx.data ?? tx.input ?? '0x'), value: BigInt(tx.value ?? 0), gasLimit: GAS, gasPrice: 7n, block: block(), skipBalance: !tx.from,
      });
      evm.journal.cleanup && await evm.journal.cleanup();
      const out = bytesToHex(r.execResult.returnValue);
      if (r.execResult.exceptionError) throw revert(out);
      return { out, gas: r.execResult.executionGasUsed };
    } finally {
      await stateManager.revert();
      evm.transientStorage.clear();
    }
  }

  const methods = {
    eth_chainId: () => numberToHex(chainId),
    eth_blockNumber: () => numberToHex(number),
    eth_gasPrice: () => '0x7',
    eth_maxPriorityFeePerGas: () => '0x0',
    eth_getBlockByNumber: () => ({ number: numberToHex(number), timestamp: numberToHex(time), baseFeePerGas: '0x7', gasLimit: numberToHex(GAS), gasUsed: '0x0', transactions: [] }),
    eth_getBalance: async ([a]) => numberToHex((await account(a)).balance),
    eth_getTransactionCount: async ([a]) => numberToHex((await account(a)).nonce),
    eth_getCode: async ([a]) => bytesToHex(await stateManager.getCode(addr(a))),
    eth_call: async ([tx]) => (await call(tx)).out,
    eth_estimateGas: async ([tx]) => numberToHex((await call(tx)).gas * 13n / 10n + 150000n),
    eth_getTransactionReceipt: ([h]) => receipts.get(h) ?? null,
    eth_sendRawTransaction: async ([raw]) => {
      const tx = createTxFromRLP(hexToBytes(raw), { common });
      const r = await runTx(vm, { tx, block: block(), skipBlockGasLimitValidation: true });
      evm.transientStorage.clear();
      const hash = keccak256(raw);
      receipts.set(hash, {
        transactionHash: hash, status: r.execResult.exceptionError ? '0x0' : '0x1', gasUsed: numberToHex(r.totalGasSpent), effectiveGasPrice: '0x7', cumulativeGasUsed: numberToHex(r.totalGasSpent),
        contractAddress: r.createdAddress?.toString() ?? null, blockNumber: numberToHex(number), blockHash: hash, transactionIndex: '0x0', from: tx.getSenderAddress().toString(), to: tx.to?.toString() ?? null, type: '0x2', logsBloom: '0x',
        logs: (r.receipt.logs ?? []).map((l, i) => ({ address: bytesToHex(l[0]), topics: l[1].map((t) => bytesToHex(t)), data: bytesToHex(l[2]), logIndex: numberToHex(i), blockNumber: numberToHex(number), blockHash: hash, transactionHash: hash, transactionIndex: '0x0', removed: false })),
      });
      number++; time++;
      return hash;
    },
  };
  let queue = Promise.resolve(); // one at a time, because they share one state
  const request = ({ method, params }) => {
    if (!methods[method]) return Promise.reject(new Error('Test chain has no ' + method));
    const p = queue.then(() => methods[method](params ?? []));
    queue = p.catch(() => {});
    return p;
  };

  const chain = defineChain({ id: chainId, name: 'test', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [] } } });
  const transport = custom({ request }, { retryCount: 0 });
  const signers = [0, 1, 2].map((i) => privateKeyToAccount(keccak256(stringToHex('NEPORA test account ' + i))));
  const fund = async (a, amount) => { const x = await account(a); x.balance = amount; await stateManager.putAccount(addr(a), x); };
  for (const s of signers) await fund(s.address, parseEther('1000'));
  return {
    request, chain, transport, fund,
    pub: createPublicClient({ chain, transport, pollingInterval: 5, cacheTime: 0 }),
    accounts: signers.map((s) => s.address),
    wallet: (a) => createWalletClient({ account: signers.find((s) => s.address === a), chain, transport }),
    skip: async (seconds) => { time += BigInt(seconds); number++; },
  };
}

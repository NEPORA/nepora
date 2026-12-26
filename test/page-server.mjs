// Opens the real vault page against a local test chain with a test wallet: node test/page-server.mjs
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { deployFactory } from '../contracts/deploy.mjs';
import { localChain } from './chain.mjs';

const root = path.join(import.meta.dirname, '..');
// Add --fork to start from Robinhood Chain's current state. Nothing is sent to the real network.
let fork;
if (process.argv.includes('--fork')) {
  const url = 'https://robinhood-chain.gateway.tenderly.co';
  const { result: b } = await (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBlockByNumber', params: ['latest', false] }) })).json();
  fork = { url, block: BigInt(b.number), time: BigInt(b.timestamp) };
  console.log('Copy of Robinhood Chain at block', fork.block);
}
const c = await localChain({ chainId: 4663, fork });
// A copy of the real network already has the official factory. An empty local chain needs its own.
const factory = !fork && await deployFactory({ pub: c.pub, wallet: c.wallet(c.accounts[0]) });
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const inject = `<script>
const real = window.fetch; window.fetch = (u, o) => real(String(u.url ?? u).includes('rpc') || String(u.url ?? u).includes('drpc') ? '/rpc' : u, o);
window.who = 0; window.declineNext = false;
const fake = (name) => ({ on() {}, removeListener() {}, request: async (r) => {
  if (r.method === 'eth_sendTransaction' && window.declineNext) { window.declineNext = false; throw Object.assign(new Error('User rejected'), { code: 4001 }); }
  const j = await (await real('/wallet?who=' + window.who, { method: 'POST', body: JSON.stringify(r) })).json();
  if (j.error) throw Object.assign(new Error(j.error.message), j.error); return j.result; } });
// OKX announces itself, Phantom does not, and Bitget knows neither network
const okx = fake('OKX'); window.phantom = { ethereum: fake('Phantom') };
const bitget = fake('Bitget'), ask = bitget.request;
bitget.request = (r) => (r.method === 'eth_chainId' ? Promise.resolve('0x1') : r.method.startsWith('wallet_') ? Promise.reject(Object.assign(new Error('Unsupported'), { code: 4902 })) : ask(r));
window.bitkeep = { ethereum: bitget };
addEventListener('eip6963:requestProvider', () => dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: '1', name: 'OKX Wallet', rdns: 'com.okex.wallet', icon: '' }, provider: okx }) })));
</script>`;
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST') {
    let body = ''; for await (const x of req) body += x;
    const r = JSON.parse(body);
    const one = async (q) => {
      try {
        if (url.pathname === '/skip') { await c.skip(q.seconds); return { result: true }; }
        if (url.pathname === '/wallet') {
          const me = c.accounts[Number(url.searchParams.get('who'))];
          if (q.method === 'eth_requestAccounts' || q.method === 'eth_accounts') return { result: [me] };
          if (q.method === 'eth_sendTransaction') { const t = q.params[0]; return { result: await c.wallet(me).sendTransaction({ to: t.to, data: t.data, value: BigInt(t.value ?? 0) }) }; }
        }
        return { jsonrpc: '2.0', id: q.id, result: await c.request(q) };
      } catch (e) { return { jsonrpc: '2.0', id: q.id, error: { code: e.code ?? -32000, message: e.shortMessage ?? e.message, data: e.data } }; }
    };
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(Array.isArray(r) ? await Promise.all(r.map(one)) : await one(r)));
  }
  const file = path.join(root, url.pathname === '/' ? 'vault.html' : url.pathname);
  const type = types[path.extname(file)];
  if (!file.startsWith(root + path.sep) || !type || !fs.existsSync(file)) return res.writeHead(404).end();
  let data = fs.readFileSync(file);
  if (file.endsWith('vault.html')) data = data.toString().replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, inject).replace(/ integrity="[^"]*"/, '');
  if (factory && file.endsWith('vault.js')) data = data.toString().replace(/4663: "[^"]*"/, `4663: "${factory}"`);
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(data);
}).listen(process.env.PORT ?? 4811, '127.0.0.1', () => console.log('http://localhost:' + (process.env.PORT ?? 4811)));

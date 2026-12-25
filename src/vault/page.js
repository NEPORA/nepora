import { createPublicClient, createWalletClient, custom, defineChain, fallback, formatEther, formatUnits, getAddress, getContractAddress, http, isAddress, parseAbi, parseEther, parseUnits, zeroAddress } from 'viem';
import { abi, bytecode, runtime } from './artifact.js';
import { backupOf, forget, load, lock, readBackup, save, unlock } from './keyring.js';
import { findIndex, messages, newSecret, paperToText, publicKey, sign, textToPaper } from './ots.js';

const net = (id, name, rpcs, explorer, testnet) => defineChain({ id, name, testnet, nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: rpcs } }, blockExplorers: { default: { name: 'Blockscout', url: explorer } } });
const CHAINS = {
  46630: net(46630, 'Robinhood Chain Testnet', ['https://robinhood-sepolia-rpc.publicnode.com', 'https://robinhood-testnet.drpc.org'], 'https://explorer.testnet.chain.robinhood.com', true),
  4663: net(4663, 'Robinhood Chain', ['https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org'], 'https://robinhoodchain.blockscout.com', false),
};
const erc20 = parseAbi(['function balanceOf(address) view returns (uint256)', 'function decimals() view returns (uint8)', 'function symbol() view returns (string)']);
const $ = (id) => document.getElementById(id);
const short = (a) => a.slice(0, 6) + '…' + a.slice(-4);
const amount = (wei) => { const s = formatEther(wei); return (s.includes('.') ? s.replace(/(\.\d{6})\d+$/, '$1').replace(/\.?0+$/, '') : s) + ' ETH'; };

let chainId = 46630;
let provider, account, ring, vault, timer;
const chain = () => CHAINS[chainId];
const node = () => createPublicClient({ chain: chain(), transport: fallback(chain().rpcUrls.default.http.map((u) => http(u, { timeout: 12_000 }))) });
const wallet = () => createWalletClient({ account, chain: chain(), transport: custom(provider) });

/* Messages and busy buttons */
function tell(text, bad = false) { const s = $('status'); s.textContent = text; s.className = 'status' + (bad ? ' bad' : ''); s.hidden = !text; }
function plain(e) {
  for (let x = e; x; x = x.cause) if (x.code === 4001) return 'You declined it in your wallet. Nothing was sent.';
  const t = String(e?.shortMessage ?? e?.message ?? e);
  if (/insufficient funds/i.test(t)) return `Your wallet does not have enough ETH for this and its gas on ${chain().name}.`;
  return t.split('\n')[0].slice(0, 220);
}
const declined = (e) => { for (let x = e; x; x = x.cause) if (x.code === 4001) return true; return false; };
function on(id, event, fn) {
  $(id).addEventListener(event, async (e) => {
    e.preventDefault();
    const button = e.submitter ?? (e.currentTarget.tagName === 'BUTTON' ? e.currentTarget : null);
    if (button) button.disabled = true;
    try { await fn(e); } catch (err) { tell(plain(err), true); } finally { if (button) button.disabled = false; }
  });
}
const VIEWS = ['start', 'make', 'paper', 'home', 'recover'];
function view(name) { for (const v of VIEWS) $('v-' + v).hidden = v !== name; tell(''); }

/* Wallet */
const wallets = new Map();
addEventListener('eip6963:announceProvider', (e) => { wallets.set(e.detail.info.uuid, e.detail); });
dispatchEvent(new Event('eip6963:requestProvider'));

async function connect() {
  const found = [...wallets.values()];
  if (found.length > 1 && !provider) {
    const box = $('walletList');
    box.replaceChildren(...found.map((w) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn quiet'; b.textContent = w.info.name; b.onclick = () => { provider = w.provider; box.hidden = true; connect().catch((e) => tell(plain(e), true)); }; return b; }));
    box.hidden = false;
    return;
  }
  provider ??= found[0]?.provider ?? window.ethereum;
  if (!provider) throw new Error('No wallet found. Install a browser wallet such as MetaMask, or open this page inside your wallet’s own browser on a phone.');
  const [a] = await provider.request({ method: 'eth_requestAccounts' });
  account = getAddress(a);
  provider.on?.('accountsChanged', ([x]) => { account = x ? getAddress(x) : undefined; showWallet(); refresh(); });
  await useChain();
  showWallet();
  refresh();
}
function showWallet() { $('connect').textContent = account ? short(account) : 'Connect wallet'; }
async function useChain() {
  const hex = '0x' + chainId.toString(16);
  if ((await provider.request({ method: 'eth_chainId' })).toLowerCase() === hex) return;
  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] });
  } catch (e) {
    if (e.code === 4001) throw e;
    const c = chain();
    await provider.request({ method: 'wallet_addEthereumChain', params: [{ chainId: hex, chainName: c.name, nativeCurrency: c.nativeCurrency, rpcUrls: c.rpcUrls.default.http, blockExplorerUrls: [c.blockExplorers.default.url] }] });
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] });
  }
}
async function ready() {
  if (!account) await connect();
  if (!account) throw new Error('Choose a wallet first.');
  await useChain();
}
async function wait(hash, text) {
  tell(text ?? 'Sent. Waiting for the network…');
  const r = await node().waitForTransactionReceipt({ hash, timeout: 120_000 });
  if (r.status !== 'success') throw new Error('The network rejected the transaction. Nothing moved.');
  return r;
}

/* Reading the vault */
async function readVault(address) {
  const c = node();
  const get = (functionName) => c.readContract({ address, abi, functionName });
  const code = await c.getCode({ address });
  if (!code) return null;
  if (code.toLowerCase() !== runtime) throw new Error('The contract at this address is not a NEPORA vault. Do not send money to it.');
  const [owner, oneTimeKey, nonce, paperNonce, paperKey, rec, balance] = await Promise.all([get('owner'), get('oneTimeKey'), get('nonce'), get('paperNonce'), get('paperKey'), get('recovery'), c.getBalance({ address })]);
  return { address, chainId, owner, oneTimeKey, nonce, paperNonce, paperKey, balance, recovery: { owner: rec[0], readyAt: Number(rec[1]), oneTimeKey: rec[2] } };
}
async function refresh() {
  clearTimeout(timer);
  if (!ring || $('v-home').hidden) return;
  const id = ring.id;
  try {
    const v = await readVault(ring.address);
    if (ring?.id !== id) return;
    vault = v;
    show();
  } catch (e) { tell(plain(e), true); }
  timer = setTimeout(refresh, 20_000);
}
function show() {
  const v = vault;
  $('vAddr').textContent = ring.address;
  $('vLink').href = `${chain().blockExplorers.default.url}/address/${ring.address}`;
  $('vNet').textContent = chain().name;
  $('vBal').textContent = v ? amount(v.balance) : '…';
  if (!v) { tell('The vault is not on the network yet. This page keeps looking.'); return; }
  const wrong = account && v.owner !== account;
  $('ownerNote').textContent = wrong ? `Your wallet is on ${short(account)}. This vault belongs to ${short(v.owner)}. Switch wallets to move money out.` : `Everyday key: ${short(v.owner)}. Moves made so far: ${v.nonce}.`;
  $('ownerNote').classList.toggle('bad', !!wrong);
  const r = v.recovery;
  $('recBox').hidden = !r.readyAt;
  if (r.readyAt) {
    const open = Date.now() / 1000 >= r.readyAt;
    $('recText').textContent = `A recovery to the wallet ${short(r.owner)} ${open ? 'can be finished now' : 'can be finished after ' + new Date(r.readyAt * 1000).toLocaleString()}. If you did not start it, stop it now.`;
    $('recFinish').hidden = !open;
  }
  const p = ring.pending;
  if (p && BigInt(p.nonce) !== v.nonce) { delete ring.pending; save(ring); }
  $('pendBox').hidden = !ring.pending;
  $('moveForm').hidden = !!ring.pending;
  if (ring.pending) $('pendText').textContent = `You signed this but it has not gone through: ${ring.pending.text}`;
}

/* Two-key actions. The signature is saved before it leaves, so the same key never signs something else by accident. */
async function act(fn, text, pass, build) {
  await ready();
  vault = await readVault(ring.address);
  if (!vault) throw new Error('The vault is not on the network yet.');
  if (vault.owner !== account) throw new Error(`Switch your wallet to ${short(vault.owner)}, the vault’s everyday key.`);
  if (ring.pending && BigInt(ring.pending.nonce) === vault.nonce) throw new Error('Finish the move you already signed first.');
  tell('Unlocking your one-time key…');
  const secret = await unlock(ring.box, pass);
  const index = findIndex(secret, vault.oneTimeKey, Number(vault.nonce));
  if (index < 0) throw new Error('This device’s one-time key does not match the vault. Use your newest backup file.');
  const next = publicKey(secret, index + 1);
  const { message, args } = build(next);
  ring.pending = { nonce: String(vault.nonce), fn, text, args: JSON.parse(JSON.stringify([...args, next, sign(secret, index, message)], (_, x) => (typeof x === 'bigint' ? x.toString() : x))) };
  save(ring);
  return sendPending();
}
async function sendPending() {
  await ready();
  const p = ring.pending;
  tell('Confirm in your wallet…');
  try {
    const hash = await wallet().writeContract({ address: ring.address, abi, functionName: p.fn, args: p.args });
    const r = await wait(hash);
    delete ring.pending;
    save(ring);
    await refresh();
    return r;
  } catch (e) { show(); if (declined(e)) throw new Error('You declined it in your wallet. Send it again, or throw it away if it was a mistake.'); throw e; }
}

/* Making a vault */
let draft;
const pass = (a, b) => {
  const p = $(a).value;
  if (p.length < 12) throw new Error('Use a passphrase of at least 12 characters.');
  if (p !== $(b).value) throw new Error('The two passphrases are not the same.');
  return p;
};
function showPaper(then) {
  const text = paperToText(draft.paper);
  $('paperText').textContent = text;
  $('paperVault').textContent = draft.address ?? 'You get it in the next step. Write it on the same sheet.';
  $('paperCheck').value = '';
  draft.then = then;
  view('paper');
}
on('toMake', 'click', () => { if (!accepted()) return; view('make'); });
function accepted() {
  if (chainId === 4663 && !$('accept').checked) { tell('Read the note about real money and tick the box first.', true); return false; }
  return true;
}
on('makeForm', 'submit', async () => {
  const p = pass('pass1', 'pass2');
  await ready();
  tell('Making your keys on this device…');
  const secret = newSecret();
  draft = { secret, paper: newSecret(), box: await lock(secret, p) };
  $('pass1').value = $('pass2').value = '';
  showPaper(deploy);
});
on('paperForm', 'submit', async () => {
  if ($('paperCheck').value.toUpperCase().replace(/[\s-]/g, '') !== paperToText(draft.paper).slice(-9).replace('-', '')) throw new Error('Those are not the last two groups. Check what you wrote down.');
  await draft.then();
});
async function deploy() {
  await ready();
  const from = account;
  const nonce = await node().getTransactionCount({ address: from, blockTag: 'pending' });
  const address = getContractAddress({ from, nonce: BigInt(nonce) });
  const next = { type: 'nepora-vault', id: crypto.randomUUID(), chainId, address, box: draft.box };
  save(next);
  tell('Confirm in your wallet to put the vault on the network…');
  let hash;
  try { hash = await wallet().deployContract({ abi, bytecode, args: [from, publicKey(draft.secret, 0), publicKey(draft.paper, 0)] }); } catch (e) { if (declined(e)) forget(next.id); throw e; }
  const r = await wait(hash, 'Building your vault…');
  next.address = getAddress(r.contractAddress);
  save(next);
  draft = undefined;
  open(next);
  tell('Your vault is ready. Download the backup file and write the vault’s address next to your paper key before you add money.');
}

/* Vault home */
function open(r) {
  ring = r; vault = undefined;
  if (chainId !== r.chainId) { chainId = r.chainId; $('net').value = String(chainId); showNet(); }
  view('home'); show(); refresh();
}
on('backup', 'click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([backupOf(ring)], { type: 'application/json' }));
  a.download = `nepora-vault-${ring.address.slice(2, 8)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  tell('Keep this file somewhere other than this device. It is useless without your passphrase.');
});
on('copy', 'click', async () => { await navigator.clipboard.writeText(ring.address); tell('Address copied.'); });
on('addForm', 'submit', async () => {
  const value = parseEther($('addAmt').value.trim().replace(',', '.'));
  if (value <= 0n) throw new Error('Enter an amount above zero.');
  await ready();
  if (!(await readVault(ring.address))) throw new Error('The vault is not on the network yet. Wait before adding money.');
  tell('Confirm in your wallet…');
  await wait(await wallet().sendTransaction({ to: ring.address, value }));
  $('addAmt').value = '';
  await refresh();
  tell('Money added.');
});
on('moveForm', 'submit', async () => {
  const to = $('moveTo').value.trim(), token = $('moveToken').value.trim() || zeroAddress;
  if (!isAddress(to)) throw new Error('That is not a valid address to send to.');
  if (!isAddress(token)) throw new Error('That is not a valid token address.');
  if (getAddress(to) === getAddress(ring.address) || to === zeroAddress) throw new Error('Choose an address outside the vault.');
  const typed = $('moveAmt').value.trim().replace(',', '.');
  let units, label;
  if (token === zeroAddress) {
    units = parseEther(typed); label = `${typed} ETH`;
    if (units > (await node().getBalance({ address: ring.address }))) throw new Error('The vault does not hold that much.');
  } else {
    const get = (functionName, args) => node().readContract({ address: token, abi: erc20, functionName, args });
    const [d, s, b] = await Promise.all([get('decimals'), get('symbol'), get('balanceOf', [ring.address])]);
    units = parseUnits(typed, d); label = `${typed} ${s.slice(0, 20)} (${short(token)})`;
    if (units > b) throw new Error(`The vault holds ${formatUnits(b, d)} of that token.`);
  }
  if (units <= 0n) throw new Error('Enter an amount above zero.');
  const r = await act('move', `${label} to ${getAddress(to)}`, $('movePass').value, (next) => ({ message: messages.move(vault, token, to, units, next), args: [token, to, units] }));
  finishedMove(r);
});
function finishedMove(r) {
  $('moveForm').reset();
  const topic = r.logs.find((l) => l.address.toLowerCase() === ring.address.toLowerCase());
  const ok = !topic || BigInt('0x' + topic.data.slice(-64)) === 1n;
  tell(ok ? 'Done. The gate is shut again.' : 'The other address refused the money, so it stayed in the vault. The one-time key was still replaced.', !ok);
}
on('pendSend', 'click', async () => { const fn = ring.pending.fn; const r = await sendPending(); if (fn === 'move') finishedMove(r); else tell('Done.'); });
on('pendDrop', 'click', () => {
  if (!confirm('Only throw this away if you declined it in your wallet. Signing twice with one key makes that key weaker. Throw it away?')) return;
  delete ring.pending; save(ring); show(); tell('Thrown away.');
});
on('recStop', 'click', async () => {
  const p = prompt('Passphrase for your one-time key:');
  if (!p) return;
  draft = { paper: newSecret(), address: ring.address };
  showPaper(async () => {
    const paper = publicKey(draft.paper, 0);
    view('home');
    await act('cancelRecovery', 'stop the recovery', p, (next) => ({ message: messages.cancel(vault, paper, next), args: [paper] }));
    draft = undefined;
    tell('The recovery is stopped. Your new paper key replaces the old one.');
  });
});
on('recFinish', 'click', async () => { await ready(); tell('Confirm in your wallet…'); await wait(await wallet().writeContract({ address: ring.address, abi, functionName: 'finishRecovery' })); await refresh(); tell('Recovery finished. The new keys are in charge.'); });
on('forget', 'click', () => {
  if (!confirm('Remove this vault from this device? You need the backup file and its passphrase to use it again here.')) return;
  forget(ring.id); ring = undefined; start();
});
on('back', 'click', start);

/* Opening a backup, and recovering with the paper key */
on('openFile', 'change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 20_000) throw new Error('This is not a NEPORA backup file.');
  const r = readBackup(await file.text());
  if (!CHAINS[r.chainId]) throw new Error('This backup is for another network.');
  const known = load().find((x) => x.id === r.id);
  if (!known) save(r);
  open(known ?? r);
});
on('toRecover', 'click', () => view('recover'));
on('recoverForm', 'submit', async () => {
  const address = $('recAddr').value.trim();
  if (!isAddress(address)) throw new Error('That is not a valid vault address.');
  const paper = textToPaper($('recPaper').value);
  const p = pass('recPass1', 'recPass2');
  await ready();
  const v = await readVault(getAddress(address));
  if (!v) throw new Error(`There is no vault at this address on ${chain().name}.`);
  if (v.recovery.readyAt) throw new Error('A recovery is already waiting for this vault.');
  const index = findIndex(paper, v.paperKey, 0);
  if (index < 0) throw new Error('This paper key does not belong to that vault.');
  const secret = newSecret();
  draft = { secret, paper: newSecret(), box: await lock(secret, p), address: v.address };
  $('recPass1').value = $('recPass2').value = '';
  showPaper(async () => {
    await ready();
    const now = await readVault(v.address);
    const args = [account, publicKey(draft.secret, 0), publicKey(draft.paper, 0)];
    const next = { type: 'nepora-vault', id: crypto.randomUUID(), chainId, address: v.address, box: draft.box };
    save(next);
    tell('Confirm in your wallet to start the 30-day wait…');
    try { await wait(await wallet().writeContract({ address: v.address, abi, functionName: 'startRecovery', args: [...args, sign(paper, index, messages.recover(now, ...args))] })); } catch (e) { if (declined(e)) forget(next.id); throw e; }
    $('recoverForm').reset();
    draft = undefined;
    open(next);
    tell('The recovery has started. Come back after 30 days with this wallet to finish it. Download the new backup file now.');
  });
});

/* Start */
function showNet() {
  $('realNote').hidden = chainId !== 4663;
  $('faucet').hidden = chainId === 4663;
  const list = load().filter((r) => r.chainId === chainId);
  $('mine').hidden = !list.length;
  $('mineList').replaceChildren(...list.map((r) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'row'; b.textContent = r.address; b.onclick = () => open(r); return b; }));
}
function start() { clearTimeout(timer); ring = vault = draft = undefined; view('start'); showNet(); }
$('net').addEventListener('change', (e) => { chainId = Number(e.target.value); start(); if (account) useChain().catch((x) => tell(plain(x), true)); });
on('connect', 'click', connect);
$('net').value = String(chainId);
start();

import { createPublicClient, createWalletClient, custom, defineChain, encodeDeployData, fallback, formatEther, formatUnits, getAddress, getContractAddress, http, isAddress, parseAbi, parseEther, parseUnits, zeroAddress } from 'viem';
import { abi, bytecode, factoryAbi, runtime } from './artifact.js';
import { factories } from './factories.js';
import { backupOf, forget, load, lock, readBackup, save, unlock } from './keyring.js';
import { onPhone, wallets } from './wallets.js';
import { findIndex, messages, newSecret, paperToText, publicKey, sign, textToPaper } from './ots.js';

const CHAIN = defineChain({ id: 4663, name: 'Robinhood Chain', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: ['https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org'] } }, blockExplorers: { default: { name: 'Blockscout', url: 'https://robinhoodchain.blockscout.com' } } });
const chainId = CHAIN.id;
const erc20 = parseAbi(['function balanceOf(address) view returns (uint256)', 'function decimals() view returns (uint8)', 'function symbol() view returns (string)']);
const $ = (id) => document.getElementById(id);
const short = (a) => a.slice(0, 6) + '…' + a.slice(-4);
const amount = (wei) => { const s = formatEther(wei); return (s.includes('.') ? s.replace(/(\.\d{6})\d+$/, '$1').replace(/\.?0+$/, '') : s) + ' ETH'; };

let provider, account, ring, vault, timer, stale = false, reads = 0;
const chain = () => CHAIN;
const node = () => createPublicClient({ chain: chain(), transport: fallback(chain().rpcUrls.default.http.map((u) => http(u, { timeout: 12_000 }))) });
const wallet = () => createWalletClient({ account, chain: chain(), transport: custom(provider) });

/* Messages and busy buttons */
function tell(text, bad = false) {
  const s = $('status');
  s.textContent = text; s.className = 'status' + (bad ? ' bad' : ''); s.hidden = !text;
  // Its place is above what the reader sees now, as on a phone, so it comes along
  if (text && s.getBoundingClientRect().top < 76) s.classList.add('follow');
}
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
let using, picking; // the wallet in use, and whoever is waiting for a choice
const USED = 'nepora-wallet';
function image(src, size) { const i = new Image(size, size); i.src = src; i.alt = ''; return i; }
function menu() {
  const url = location.href.split('#')[0];
  $('walletRows').replaceChildren(...wallets().map((x) => {
    const link = !x.provider && (onPhone() ? x.phone?.(url) ?? x.site : x.get);
    const row = document.createElement(x.provider ? 'button' : 'a');
    row.className = 'wallet';
    const name = document.createElement('b'), note = document.createElement('span');
    name.textContent = x.name;
    note.textContent = x === using || x.id === using?.id ? 'Connected' : x.provider ? 'Installed' : !onPhone() ? 'Get it' : x.phone ? 'Open app' : 'Open NEPORA in its browser';
    row.append(image(x.logo, 40), name, note);
    if (x.provider) { row.type = 'button'; row.onclick = () => use(x).catch((e) => { $('walletSay').textContent = plain(e); }); } else { row.href = link; row.target = '_blank'; row.rel = 'noopener noreferrer'; }
    return row;
  }));
  $('disconnect').hidden = !account;
}
function openMenu() { menu(); $('walletSay').textContent = ''; if (!$('wallets').open) $('wallets').showModal(); }
/** Resolves once a wallet is connected. */
function connect() {
  openMenu();
  return new Promise((resolve, reject) => { picking = { resolve, reject }; });
}
$('wallets').addEventListener('close', () => { picking?.reject(new Error('Choose a wallet first.')); picking = undefined; });
async function use(x, quiet = false) {
  if (!quiet) $('walletSay').textContent = `Confirm in ${x.name}…`;
  const [a] = (await x.provider.request({ method: quiet ? 'eth_accounts' : 'eth_requestAccounts' })) ?? [];
  if (!a) { if (quiet) return; throw new Error(`${x.name} did not share an address.`); }
  provider?.removeListener?.('accountsChanged', moved);
  using = x; provider = x.provider; account = getAddress(a);
  provider.on?.('accountsChanged', moved);
  localStorage.setItem(USED, x.id);
  showWallet(); refresh();
  picking?.resolve(); picking = undefined;
  if (!quiet) { $('wallets').close(); await useChain().catch((e) => tell(plain(e), true)); }
}
const moved = (list) => { if (list?.[0]) { account = getAddress(list[0]); showWallet(); if (ring && vault) show(); refresh(); } else leave(); };
function leave() {
  provider?.removeListener?.('accountsChanged', moved);
  using = provider = account = undefined;
  localStorage.removeItem(USED);
  showWallet(); if (ring && vault) show();
}
function showWallet() { $('connect').replaceChildren(...(account ? [image(using.logo, 22), short(account)] : ['Connect wallet'])); }
async function useChain() {
  const hex = '0x' + chainId.toString(16), c = chain();
  const now = async () => BigInt(await provider.request({ method: 'eth_chainId' })) === BigInt(chainId);
  if (await now()) return;
  const go = () => provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] });
  try {
    try { await go(); } catch (e) {
      if (declined(e)) throw e;
      await provider.request({ method: 'wallet_addEthereumChain', params: [{ chainId: hex, chainName: c.name, nativeCurrency: c.nativeCurrency, rpcUrls: c.rpcUrls.default.http, blockExplorerUrls: [c.blockExplorers.default.url] }] });
      if (!await now()) await go();
    }
  } catch (e) {
    if (declined(e)) throw e;
    throw new Error(`${using.name} could not switch to ${c.name}. Add that network inside the wallet, or connect another wallet.`);
  }
  if (!await now()) throw new Error(`${using.name} is still on another network. Switch it to ${c.name}, then try again.`);
}
async function ready() {
  if (!account) await connect();
  await useChain();
}
async function wait(hash, text, say = tell) {
  say(text ?? 'Sent. Waiting for the network…');
  let swapped;
  const r = await node().waitForTransactionReceipt({ hash, timeout: 120_000, onReplaced: (x) => { swapped = x.reason; } });
  if (swapped && swapped !== 'repriced') throw new Error('Your wallet cancelled or replaced that transaction, so it did not happen.');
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
/** Before signing, every server that answers must agree on where the vault's keys are. */
async function agreed(address) {
  const v = await readVault(address);
  if (!v) return v;
  const answers = await Promise.allSettled(chain().rpcUrls.default.http.map((u) => {
    const c = createPublicClient({ chain: chain(), transport: http(u, { timeout: 12_000 }) });
    return Promise.all(['nonce', 'paperNonce', 'oneTimeKey', 'paperKey'].map((functionName) => c.readContract({ address, abi, functionName })));
  }));
  const mine = [v.nonce, v.paperNonce, v.oneTimeKey, v.paperKey].join();
  if (answers.some((a) => a.status === 'fulfilled' && a.value.join() !== mine)) throw new Error('Two servers do not agree about this vault yet. Nothing was signed. Wait a minute, then try again.');
  return v;
}
/** A signed message is spent once both its number and its key have changed on chain. */
const forRecovery = (p) => p.fn === 'startRecovery';
const spent = (p, v) => BigInt(p.nonce) !== (forRecovery(p) ? v.paperNonce : v.nonce) && (!p.key || p.key !== (forRecovery(p) ? v.paperKey : v.oneTimeKey));
const saved = (list) => JSON.parse(JSON.stringify(list, (_, x) => (typeof x === 'bigint' ? x.toString() : x)));
async function refresh(changed = false) {
  clearTimeout(timer);
  if (!ring || $('v-home').hidden) return;
  const id = ring.id, turn = ++reads;
  if (changed) { stale = true; $('vBal').textContent = 'Updating…'; } // never show the old balance as if it were new
  let next = changed ? 4000 : 20_000;
  try {
    const v = await readVault(ring.address);
    if (ring?.id !== id || turn !== reads) return; // a newer read is on its way
    vault = v;
    stale = false;
    show();
  } catch (e) { next = 4000; if (!stale) tell('Could not read the vault just now. Trying again.', true); }
  if (ring?.id === id && turn === reads) timer = setTimeout(refresh, next);
}
const NOT_YET = 'The vault is not on the network yet. This page keeps looking.';
function show() {
  const v = vault;
  $('vAddr').textContent = ring.address;
  $('vLink').href = `${chain().blockExplorers.default.url}/address/${ring.address}`;
  $('vNet').textContent = chain().name;
  $('vBal').textContent = stale ? 'Updating…' : v ? amount(v.balance) : '…';
  if (!v) { if (v === null) tell(NOT_YET); return; } // undefined means that the first read has not finished
  if ($('status').textContent === NOT_YET) tell('');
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
  if (p && spent(p, v)) { delete ring.pending; save(ring); }
  $('pendBox').hidden = !ring.pending;
  $('moveForm').hidden = !!ring.pending;
  $('pendDrop').hidden = !!ring.pending && forRecovery(ring.pending); // the paper key must never sign a second message
  if (ring.pending) $('pendText').textContent = `You signed this but it has not gone through: ${ring.pending.text}`;
}

/* A step can take minutes, and people open other vaults meanwhile. So every step holds on to the vault `r` it began with. */
const onScreen = (r) => ring?.id === r.id && !$('v-home').hidden;
const about = (r) => (text, bad) => tell(onScreen(r) ? text : `Vault ${short(r.address)}: ${text}`, bad);
const latest = (r) => load().find((x) => x.id === r.id);
function keep(r) { save(r); if (ring?.id === r.id) ring = r; }
/** Runs one step for the vault on screen, and names that vault in any error if the person has moved on. */
async function forVault(fn) {
  const r = ring;
  try { return await fn(r, about(r)); } catch (e) { throw onScreen(r) ? e : new Error(`Vault ${short(r.address)}: ${plain(e)}`); }
}

/* Two-key actions. The signature is saved before it leaves, so the same key never signs something else by accident. */
async function act(r, fn, text, pass, build) {
  await ready();
  const v = await agreed(r.address);
  if (!v) throw new Error('The vault is not on the network yet.');
  if (v.owner !== account) throw new Error(`Switch your wallet to ${short(v.owner)}, the vault’s everyday key.`);
  const current = () => {
    const now = latest(r); // another tab may have signed something
    if (!now) throw new Error('This vault was removed from this device. Nothing was sent.');
    if (now.pending && !spent(now.pending, v)) {
      if (onScreen(r)) { ring = now; vault = v; show(); }
      throw new Error('Finish the move you already signed first.');
    }
    return now;
  };
  const { box } = current();
  about(r)('Unlocking your one-time key…');
  const secret = await unlock(box, pass);
  const index = findIndex(secret, v.oneTimeKey, Number(v.nonce));
  if (index < 0) throw new Error('This device’s one-time key does not match the vault. Use your newest backup file.');
  const next = publicKey(secret, index + 1);
  const { message, args } = build(next, v);
  const now = current(); // unlocking takes a moment, so look again right before signing
  now.pending = { nonce: String(v.nonce), key: v.oneTimeKey, fn, text, args: saved([...args, next, sign(secret, index, message)]) };
  keep(now);
  return sendPending(now);
}
async function sendPending(r) {
  const p = r.pending, say = about(r);
  await ready();
  say('Confirm in your wallet…');
  try {
    const hash = await wallet().writeContract({ address: r.address, abi, functionName: p.fn, args: p.args });
    const receipt = await wait(hash, undefined, say);
    if (!receipt.logs.some((l) => l.address.toLowerCase() === r.address.toLowerCase())) throw new Error('The vault did not take part in that transaction. Send it again.');
    const now = latest(r);
    if (now && JSON.stringify(now.pending) === JSON.stringify(p)) { delete now.pending; keep(now); } // never a newer one
    if (onScreen(r)) await refresh(true);
    return receipt;
  } catch (e) { if (onScreen(r)) show(); if (declined(e)) throw new Error(forRecovery(p) ? 'You declined it in your wallet. Press Send it again when you are ready.' : 'You declined it in your wallet. Send it again, or throw it away if it was a mistake.'); throw e; }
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
  if (!$('accept').checked) { tell('Read the note about real money and tick the box first.', true); return false; }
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
  const made = draft;
  await ready();
  const from = account;
  const factory = factories[chainId], keys = [publicKey(made.secret, 0), publicKey(made.paper, 0)];
  // The official factory gives an address that depends only on the wallet and the keys
  const address = factory
    ? getContractAddress({ opcode: 'CREATE2', from: factory, salt: `0x${'0'.repeat(64)}`, bytecode: encodeDeployData({ abi, bytecode, args: [from, ...keys] }) })
    : getContractAddress({ from, nonce: BigInt(await node().getTransactionCount({ address: from, blockTag: 'pending' })) });
  const next = { type: 'nepora-vault', id: crypto.randomUUID(), chainId, address, box: made.box };
  save(next);
  tell('Confirm in your wallet to put the vault on the network…');
  let hash;
  try { hash = factory ? await wallet().writeContract({ address: factory, abi: factoryAbi, functionName: 'create', args: keys }) : await wallet().deployContract({ abi, bytecode, args: [from, ...keys] }); } catch (e) { if (declined(e)) forget(next.id); throw e; }
  const r = await wait(hash, 'Building your vault…');
  if (!factory) next.address = getAddress(r.contractAddress);
  save(next);
  if (draft === made) { draft = undefined; open(next); } else if (!ring) showNet();
  about(next)('Your vault is ready. Download the backup file and write the vault’s address next to your paper key before you add money.');
}

/* Vault home */
function open(r) {
  ring = r; vault = undefined; stale = false;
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
on('addForm', 'submit', () => forVault(async (r, say) => {
  const value = parseEther($('addAmt').value.trim().replace(',', '.'));
  if (value <= 0n) throw new Error('Enter an amount above zero.');
  await ready();
  if (!(await readVault(r.address))) throw new Error('The vault is not on the network yet. Wait before adding money.');
  say('Confirm in your wallet…');
  await wait(await wallet().sendTransaction({ to: r.address, value }), undefined, say);
  if (onScreen(r)) { $('addAmt').value = ''; await refresh(true); }
  say('Money added.');
}));
on('moveForm', 'submit', () => forVault(async (r) => {
  const phrase = $('movePass').value;
  const to = $('moveTo').value.trim(), token = $('moveToken').value.trim() || zeroAddress;
  if (!isAddress(to)) throw new Error('That is not a valid address to send to.');
  if (!isAddress(token)) throw new Error('That is not a valid token address.');
  if (getAddress(to) === getAddress(r.address) || to === zeroAddress) throw new Error('Choose an address outside the vault.');
  const typed = $('moveAmt').value.trim().replace(',', '.');
  let units, label;
  if (token === zeroAddress) {
    units = parseEther(typed); label = `${typed} ETH`;
    if (units > (await node().getBalance({ address: r.address }))) throw new Error('The vault does not hold that much.');
  } else {
    const get = (functionName, args) => node().readContract({ address: token, abi: erc20, functionName, args });
    const [d, s, b] = await Promise.all([get('decimals'), get('symbol'), get('balanceOf', [r.address])]);
    units = parseUnits(typed, d); label = `${typed} ${s.slice(0, 20)} (${short(token)})`;
    if (units > b) throw new Error(`The vault holds ${formatUnits(b, d)} of that token.`);
  }
  if (units <= 0n) throw new Error('Enter an amount above zero.');
  finishedMove(r, await act(r, 'move', `${label} to ${getAddress(to)}`, phrase, (next, v) => ({ message: messages.move(v, token, to, units, next), args: [token, to, units] })));
}));
function finishedMove(r, receipt) {
  if (onScreen(r)) $('moveForm').reset();
  const topic = receipt.logs.find((l) => l.address.toLowerCase() === r.address.toLowerCase());
  const ok = !topic || BigInt('0x' + topic.data.slice(-64)) === 1n;
  about(r)(ok ? 'Done. The gate is shut again.' : 'The other address refused the money, so it stayed in the vault. The one-time key was still replaced.', !ok);
}
on('pendSend', 'click', () => forVault(async (r, say) => { const { fn } = r.pending; const receipt = await sendPending(r); if (fn === 'move') finishedMove(r, receipt); else say(fn === 'startRecovery' ? STARTED : 'Done.'); }));
on('pendDrop', 'click', () => {
  if (!confirm('Throw this away only if it was a mistake, such as a wrong address. It is already signed, and your wallet’s server may have seen it. Signing something else with the same key makes that key weaker. Throw it away?')) return;
  delete ring.pending; save(ring); show(); tell('Thrown away.');
});
on('recStop', 'click', async () => {
  if (ring.pending) throw new Error('Finish the move you already signed first.');
  const p = prompt('Passphrase for your one-time key:');
  if (!p) return;
  const made = draft = { paper: newSecret(), address: ring.address };
  showPaper(() => forVault(async (r, say) => {
    const paper = publicKey(made.paper, 0);
    view('home');
    await act(r, 'cancelRecovery', 'stop the recovery', p, (next, v) => ({ message: messages.cancel(v, paper, next), args: [paper] }));
    if (draft === made) draft = undefined;
    say('The recovery is stopped. Your new paper key replaces the old one.');
  }));
});
on('recFinish', 'click', () => forVault(async (r, say) => {
  await ready();
  say('Confirm in your wallet…');
  await wait(await wallet().writeContract({ address: r.address, abi, functionName: 'finishRecovery' }), undefined, say);
  if (onScreen(r)) await refresh(true);
  say('Recovery finished. The new keys are in charge.');
}));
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
  if (r.chainId !== chainId) throw new Error('This backup is for another network.');
  const known = load().find((x) => x.id === r.id);
  if (!known) save(r);
  open(known ?? r);
});
on('toRecover', 'click', () => view('recover'));
const STARTED = 'The recovery has started. Come back after 30 days with this wallet to finish it. Download the new backup file now.';
/** A recovery that this device signed before and that can still be sent. */
const signedRecovery = (v) => load().find((r) => r.address === v.address && r.pending && forRecovery(r.pending) && !spent(r.pending, v));
function resume(r) { open(r); tell('This device already signed a recovery for this vault. Press Send it again. Do not make a new one.'); }
on('recoverForm', 'submit', async () => {
  const address = $('recAddr').value.trim();
  if (!isAddress(address)) throw new Error('That is not a valid vault address.');
  const paper = textToPaper($('recPaper').value);
  const p = pass('recPass1', 'recPass2');
  await ready();
  const v = await agreed(getAddress(address));
  if (!v) throw new Error(`There is no vault at this address on ${chain().name}.`);
  if (v.recovery.readyAt) throw new Error('A recovery is already waiting for this vault.');
  const earlier = signedRecovery(v);
  if (earlier) return resume(earlier);
  const index = findIndex(paper, v.paperKey, 0);
  if (index < 0) throw new Error('This paper key does not belong to that vault.');
  const secret = newSecret();
  const made = { secret, paper: newSecret(), box: await lock(secret, p), address: v.address };
  draft = made;
  $('recPass1').value = $('recPass2').value = '';
  showPaper(async () => {
    await ready();
    const now = await agreed(v.address);
    if (signedRecovery(now)) return resume(signedRecovery(now));
    const args = [account, publicKey(made.secret, 0), publicKey(made.paper, 0)];
    const next = { type: 'nepora-vault', id: crypto.randomUUID(), chainId, address: v.address, box: made.box };
    // Saved before it leaves this page, so the paper key signs one message only
    next.pending = { nonce: String(now.paperNonce), key: now.paperKey, fn: 'startRecovery', text: `start a recovery to the wallet ${short(account)}`, args: saved([...args, sign(paper, index, messages.recover(now, ...args))]) };
    save(next);
    $('recoverForm').reset();
    draft = undefined;
    open(next);
    vault = now; show();
    await sendPending(next);
    about(next)(STARTED);
  });
});

/* Start */
function showNet() {
  const factory = factories[chainId];
  $('official').hidden = !factory;
  if (factory) { $('officialLink').textContent = factory; $('officialLink').href = `${chain().blockExplorers.default.url}/address/${factory}`; }
  const list = load().filter((r) => r.chainId === chainId);
  $('mine').hidden = !list.length;
  $('mineList').replaceChildren(...list.map((r) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'row'; b.textContent = r.address; b.onclick = () => open(r); return b; }));
}
function start() { clearTimeout(timer); ring = vault = draft = undefined; view('start'); showNet(); }
on('connect', 'click', openMenu);
on('walletClose', 'click', () => $('wallets').close());
on('disconnect', 'click', () => { leave(); $('wallets').close(); });
start();
if (location.hash === '#connect') { history.replaceState(null, '', location.pathname); openMenu(); }
// Come back connected, without asking again
setTimeout(() => { const x = !account && wallets().find((y) => y.provider && y.id === localStorage.getItem(USED)); if (x) use(x, true).catch(() => {}); }, 400);

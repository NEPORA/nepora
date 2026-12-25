// The wallet menu. Installed wallets announce themselves (EIP-6963); older ones are found where they usually live.
const chrome = (path) => 'https://chromewebstore.google.com/detail/' + path;
const enc = encodeURIComponent;
const w = window;
export const WALLETS = [
  { id: 'okx', name: 'OKX Wallet', rdns: 'com.okex.wallet', find: () => w.okxwallet, get: chrome('okx-wallet/mcohilncbfahbmgdjkbpemcciiolgcge'), phone: (u) => 'okx://wallet/dapp/url?dappUrl=' + enc(u) },
  { id: 'binance', name: 'Binance Wallet', rdns: 'com.binance.wallet', find: () => w.binancew3w?.ethereum, get: chrome('cadiboklkpojfamcoggejbbdjcoiljjk'), phone: null, site: /iPhone|iPad/.test(navigator.userAgent) ? 'https://apps.apple.com/app/id1436799971' : 'https://play.google.com/store/apps/details?id=com.binance.dev' },
  { id: 'bitget', name: 'Bitget Wallet', rdns: 'com.bitget.web3', find: () => w.bitkeep?.ethereum, get: chrome('bitkeep-crypto-nft-wallet/jiidiaalihmmhddjgbnbgdfflelocpak'), phone: (u) => 'https://bkcode.vip?action=dapp&url=' + enc(u) },
  { id: 'phantom', name: 'Phantom', rdns: 'app.phantom', find: () => w.phantom?.ethereum, get: chrome('phantom/bfnaelmomeimhlpmgjnjophhpkkoljpa'), phone: (u) => `https://phantom.app/ul/browse/${enc(u)}?ref=${enc(new URL(u).origin)}` },
  { id: 'metamask', name: 'MetaMask', rdns: 'io.metamask', find: () => [w.ethereum, ...(w.ethereum?.providers ?? [])].find((p) => p?.isMetaMask && !p.isOkxWallet && !p.isBitKeep && !p.isPhantom && !p.isRabby && !p.isTrust && !p.isBinance && !p.isBraveWallet), get: chrome('metamask/nkbihfbeogaeaoehlefnkodbefgpgknn'), phone: (u) => 'https://metamask.app.link/dapp/' + u.replace(/^https?:\/\//, '') },
  { id: 'trust', name: 'Trust Wallet', rdns: 'com.trustwallet.app', find: () => w.trustwallet?.ethereum ?? (w.trustwallet?.request ? w.trustwallet : undefined), get: chrome('trust-wallet/egjidjbpglichdcondbcbdnbeeppgdph'), phone: (u) => 'https://link.trustwallet.com/open_url?coin_id=60&url=' + enc(u) },
  { id: 'coinbase', name: 'Coinbase Wallet', rdns: 'com.coinbase.wallet', find: () => w.coinbaseWalletExtension, get: chrome('coinbase-wallet-extension/hnfanknocfeofbddgcijnmhnfnkdnaad'), phone: (u) => 'https://go.cb-w.com/dapp?cb_url=' + enc(u) },
  { id: 'rabby', name: 'Rabby', rdns: 'io.rabby', find: () => (w.ethereum?.isRabby ? w.ethereum : undefined), get: 'https://rabby.io', phone: null, site: 'https://rabby.io' },
];
const announced = new Map();
addEventListener('eip6963:announceProvider', (e) => { const { info, provider } = e.detail ?? {}; if (info?.uuid && provider) announced.set(info.rdns || info.uuid, { info, provider }); });
dispatchEvent(new Event('eip6963:requestProvider'));

/** Known wallets first, then any other wallet that is installed. */
export function wallets() {
  const known = WALLETS.map((x) => ({ ...x, logo: `assets/wallets/${x.id}.svg`, provider: announced.get(x.rdns)?.provider ?? x.find() }));
  const others = [...announced].filter(([rdns]) => !WALLETS.some((x) => x.rdns === rdns)).map(([rdns, { info, provider }]) => ({ id: rdns, name: String(info.name).slice(0, 40), logo: /^data:image\//.test(info.icon) ? info.icon : 'assets/icon.svg', provider }));
  const used = new Set([...known, ...others].map((x) => x.provider));
  if (w.ethereum && !used.has(w.ethereum) && ![...used].some(Boolean)) others.push({ id: 'browser', name: 'Browser wallet', logo: 'assets/icon.svg', provider: w.ethereum });
  return [...known, ...others].sort((a, b) => !!b.provider - !!a.provider);
}
export const onPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

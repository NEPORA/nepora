# NEPORA

[![Tests](https://github.com/NEPORA/nepora/actions/workflows/test.yml/badge.svg)](https://github.com/NEPORA/nepora/actions/workflows/test.yml)
[![Release](https://img.shields.io/github/v/release/NEPORA/nepora?color=ff5c38)](https://github.com/NEPORA/nepora/releases/latest)
[![MIT license](https://img.shields.io/badge/license-MIT-ff5c38)](LICENSE)

**Let your agents trade. Keep the rest behind the gate.**

Personal AI trading agents for Robinhood Chain, and a vault that needs two keys.

[Website](https://nepora-app.netlify.app) · [Step-by-step guide](https://nepora-app.netlify.app/guide.html) · [Docs](https://nepora-app.netlify.app/docs.html) · [Changelog](CHANGELOG.md) · [Report a security problem](SECURITY.md)

![The agents app: Lookout finds launches and Warden refuses them, with pretend money](assets/shots/agents.gif)

*The real app with real launches and pretend money, sped up.*

- **The agents** (`app/`) run on your own computer. They follow new tokens from the Pons launchpad, run seven checks, and trade within your limits. They start with pretend money at real prices.
- **The vault** (`contracts/NeporaVault.sol`, `vault.html`) holds the money the agents must not reach. Every move out needs your wallet and a one-time hash key made in your browser.

> [!WARNING]
> Try it with a small amount first. A bug could lose your funds. New tokens usually lose most of their value. Use only what you can afford to lose. Nothing here is financial advice, and NEPORA is not affiliated with Robinhood or Pons.

## Run the agents

The [website](https://nepora-app.netlify.app/#agents) runs the same agents in your browser with real launches and pretend money, so you can watch them first.

On Windows, [download the zip](https://github.com/NEPORA/nepora/releases/latest/download/nepora.zip), unzip it and double-click `app/start.cmd`. If you have no recent Node.js, it offers to download the official one into that folder. Anywhere else, install [Node.js](https://nodejs.org) 20.11 or newer and run:

```
git clone https://github.com/NEPORA/nepora.git
cd nepora/app
npm install
npm start
```

Open http://localhost:4680. The agents stop when you close the terminal.

### How they decide

1. **Lookout** finds a launch and waits three minutes.
2. **Seven checks** run in code: loss if sold right back, fee, creator's share, largest holder, top ten holders, ETH in the pool, and launches by the same creator. One failure is a refusal.
3. **Sounder** and **Warden** each say how sure they are. They use built-in rules, or an AI model you choose.
4. **Pilot** buys only when both are sure enough, then sells on a fall, a rise or a time limit.

All limits are under **Rules** in the app.

Almost every new token is refused, and hours can pass without a trade. That is normal: most pools hold too little ETH to sell back into.

### Use an AI model

Under **Rules**, enter the address of any OpenAI-style endpoint and a model name. For [Ollama](https://ollama.com) on your own computer, use `http://localhost:11434/v1`. If the endpoint needs a key, set `NEPORA_MODEL_KEY` before you start the app. The key is never saved. The model sees numbers about the token and nothing about you.

Pick a capable model. In our test, a very small one (Qwen2.5 1.5B) answered in the right form but judged badly: it called a token that nobody had sold yet 87% safe. The built-in rules are a better choice than a model that small. An answer the app cannot read counts as a no.

### Trade with real money

1. Open **Wallet** and make the agents' wallet. Its key is encrypted with your passphrase and stays in `app/data`. Back that folder up.
2. Send it only what you can afford to lose.
3. Switch to real money and press **Start buying**.

**Most ETH the agents may use for real** is 0.05 until you change it. The agents can only sell while the app is running and online. Nobody can sell a token when its pool is empty.

| Setting | Purpose |
|---|---|
| `NEPORA_MODEL_KEY` | Key for your AI model |
| `NEPORA_RPC` | Your own Robinhood Chain node, tried first |
| `NEPORA_DATA` | Another folder for the app's data |
| `PORT` | Another port |

## The vault

![The vault page after 0.08 ETH went out, with the gate shut again](assets/shots/vault.webp)

*The real page with test money that never left our own computer.*

You make your own vault from your own wallet, so nobody else has any power over it. It has no admin, pause, upgrade or fee.

The page makes vaults through the official factory (`contracts/NeporaFactory.sol`) on Robinhood Chain: [`0xd16e34d515Dd57fBd83284d29bF42C745d0899C5`](https://robinhoodchain.blockscout.com/address/0xd16e34d515Dd57fBd83284d29bF42C745d0899C5). It is not a token, so do not send money to it. The factory has no owner and no power over the vaults, and `isVault(address)` tells whether it made one.

- **Everyday key:** your wallet. The page connects to OKX, Binance, Bitget, Phantom, MetaMask, Trust, Coinbase, Rabby or any other Ethereum wallet in your browser. The wallet must be able to use Robinhood Chain.
- **One-time key:** a Winternitz signature (w = 16) over keccak256. No known quantum attack can forge it. The vault moves to a new key with every use, even when a transfer fails.
- **Paper key:** starts a recovery to new keys after 30 days. The owner can stop it with both keys.

**What it does not protect:** someone with both keys can take everything, including through malware on your device. Signing two different messages with the same one-time key weakens that key, so the page saves each signature before it is sent. The agents' trading wallet is an ordinary wallet.

The app also serves the vault page at http://localhost:4680/vault.html, so you do not depend on the website.

## Work on it

```
npm install
npm install --prefix app
npm run lint
npm run build
npm test
```

`src/live` is the website's version of the agents. It uses the app's own files from `app/src`, and `npm run build` bundles it into `js/live.js`.

`npm test` reads the live network. The swap test buys and sells on a private copy of it and sends nothing.

Read [CONTRIBUTING.md](CONTRIBUTING.md) before you send a change.

MIT license.

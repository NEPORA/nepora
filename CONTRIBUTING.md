# Contributing

Bug reports, ideas and pull requests are welcome. For a security problem, read [SECURITY.md](SECURITY.md) first.

## Set up

You need [Node.js](https://nodejs.org) 20.11 or newer.

```
git clone https://github.com/NEPORA/nepora.git
cd nepora
npm install
npm install --prefix app
npm run lint
npm test
```

`npm test` reads the live network. No test sends a real transaction or needs a wallet.

## Rules

- Keep pull requests small, and say what changes for the user.
- After you change `contracts/` or `src/`, run `npm run build` and include the files it makes. Do not edit `js/vault.js`, `js/live.js` or `src/vault/artifact.js` by hand.
- Add a test for anything that touches money or keys.
- Write in plain English. Do not promise profit or safety.
- Never put a real key, passphrase or token in an issue, a test or a commit.

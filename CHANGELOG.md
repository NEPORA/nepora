# Changelog

## 0.1.1 - 2026-12-28

### Fixed

- The agents stopped finding new tokens after the computer slept or was offline for several hours. They now continue by themselves with the launches of the last two hours. The live agents on the website had the same problem.

## 0.1.0 - 2026-12-26

The first numbered version.

### Agents

- Four agents that find, check, judge and trade new tokens from the Pons launchpad on Robinhood Chain.
- Seven checks in code before any opinion. One failure is a refusal.
- Pretend money at real prices by default. Real money only after you switch it on.
- Built-in rules, or an AI model that you choose.
- `app/start.cmd` starts the agents on Windows with a double-click.

### Vault

- A contract of your own that needs your wallet and a one-time hash key for every move.
- Recovery with a paper key after 30 days, which the owner can stop.
- The official factory on Robinhood Chain: `0xd16e34d515Dd57fBd83284d29bF42C745d0899C5`.

### Website

- Live agents and a one-time key test on the main page.
- Docs, roadmap and contact.

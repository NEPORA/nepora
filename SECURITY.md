# Security

Last updated: 26 December 2026

## Report a problem

Please [report it privately](https://github.com/NEPORA/nepora/security/advisories/new). Do not open a public issue, because others could use the problem before it is fixed.

Tell us what you found, how to repeat it, and what an attacker could gain. Never send a real private key, passphrase, recovery phrase or paper key.

NEPORA is a small project. There is no bug bounty and no promised reply time.

## What matters most

- Anything that moves money out of a vault without both keys, or ends a recovery early.
- Anything that leaks a key from the vault page or the agents app.
- Anything that lets a website or another program control the agents app.
- Anything that makes the agents spend more than their limits.

## Versions

Only the newest [release](https://github.com/NEPORA/nepora/releases) gets fixes. A vault contract cannot be changed after it is made, so a bug in it can only be fixed for new vaults.

## What to know before you use it

Nobody outside NEPORA has reviewed the code. The [docs](https://nepora-app.netlify.app/docs.html#tested) list what was tested and what was not.

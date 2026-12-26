// Bundles the vault page into js/vault.js. The result is not minified, so anyone can read it.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
await build({ entryPoints: [at('./vault/page.js')], outfile: at('../js/vault.js'), bundle: true, format: 'iife', target: 'es2022', legalComments: 'inline', logLevel: 'info' });

// The live agents on the main page: the app's own code with browser settings. Minified, because visitors load it. Its source is src/live and app/src.
const browserSettings = { name: 'browser-settings', setup(b) { b.onResolve({ filter: /^\.\/settings\.js$/ }, () => ({ path: at('./live/settings.js') })); } };
await build({ entryPoints: [at('./live/page.js')], outfile: at('../js/live.js'), bundle: true, minify: true, format: 'iife', target: 'es2022', legalComments: 'none', logLevel: 'info', define: { 'process.env.NEPORA_WEBSITE': '"yes"', 'process.env.NEPORA_RPC': 'undefined', 'process.env.NEPORA_MODEL_KEY': 'undefined' }, plugins: [browserSettings] });

// Pin that exact file in vault.html, so no other script can run on the page that makes keys
const hash = 'sha256-' + createHash('sha256').update(fs.readFileSync(at('../js/vault.js'))).digest('base64');
const page = at('../vault.html');
fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace(/sha256-[A-Za-z0-9+/=]+/g, hash));

// Bundles the vault page into js/vault.js. The result is not minified, so anyone can read it.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
await build({ entryPoints: [at('./vault/page.js')], outfile: at('../js/vault.js'), bundle: true, format: 'iife', target: 'es2022', legalComments: 'inline', logLevel: 'info' });

// Pin that exact file in vault.html, so no other script can run on the page that makes keys
const hash = 'sha256-' + createHash('sha256').update(fs.readFileSync(at('../js/vault.js'))).digest('base64');
const page = at('../vault.html');
fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace(/sha256-[A-Za-z0-9+/=]+/g, hash));

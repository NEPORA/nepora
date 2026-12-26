// NEPORA agents: npm start, then open http://localhost:4680
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { actions, start, state } from './src/engine.js';
import { RULES, change } from './src/settings.js';

const PORT = Number(process.env.PORT ?? 4680);
const here = import.meta.dirname, site = path.join(here, '..');
const FILES = {
  '/': [here, 'public/index.html'], '/app.js': [here, 'public/app.js'], '/app.css': [here, 'public/app.css'],
  '/vault.html': [site, 'vault.html'], '/js/vault.js': [site, 'js/vault.js'], '/css/site.css': [site, 'css/site.css'], '/css/vault.css': [site, 'css/vault.css'], '/assets/icon.svg': [site, 'assets/icon.svg'], '/assets/logo.svg': [site, 'assets/logo.svg'],
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const json = (res, code, body) => res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));

const server = http.createServer((req, res) => {
  // One bad request must never stop the agents while trades are open
  answer(req, res).catch(() => { if (!res.headersSent) res.writeHead(400); res.end(); });
});
async function answer(req, res) {
  // Only this computer's own page may talk to the agents, not another website open in the same browser
  if (!HOSTS.has(req.headers.host)) return res.writeHead(403).end();
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  const { pathname } = new URL(req.url, 'http://localhost');
  if (req.method === 'GET') {
    if (pathname === '/api/state') return json(res, 200, state());
    if (pathname === '/api/rules') return json(res, 200, RULES);
    const f = FILES[pathname] ?? (/^\/assets\/wallets\/[a-z]+\.svg$/.test(pathname) ? [site, pathname.slice(1)] : undefined);
    if (!f) return res.writeHead(404).end('Not found');
    if (pathname === '/') res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'");
    return fs.readFile(path.join(...f), (e, data) => (e ? res.writeHead(404).end('Not found') : res.writeHead(200, { 'content-type': TYPES[path.extname(f[1])], 'cache-control': 'no-cache' }).end(data)));
  }
  if (req.method !== 'POST' || req.headers['x-nepora'] !== '1' || !HOSTS.has((req.headers.origin ?? '').replace('http://', ''))) return res.writeHead(403).end();
  try {
    let body = '';
    for await (const part of req) { body += part; if (body.length > 20_000) throw new Error('Too long.'); }
    const input = JSON.parse(body || '{}');
    const name = pathname.replace('/api/', '');
    if (name === 'settings') change(input);
    else if (Object.hasOwn(actions, name)) await actions[name](input);
    else return res.writeHead(404).end();
    json(res, 200, state());
  } catch (e) { json(res, 400, { error: String(e.shortMessage ?? e.message).split('\n')[0] }); }
}
/** start.cmd sets NEPORA_OPEN, so a double-click ends with the page on screen. */
const show = () => { if (process.env.NEPORA_OPEN && process.platform === 'win32') spawn('cmd', ['/c', 'start', '', `http://localhost:${PORT}`], { stdio: 'ignore', windowsHide: true }).unref(); };
server.on('error', (e) => { if (e.code === 'EADDRINUSE') show(); console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is in use. Are the agents already running? Open http://localhost:${PORT}` : e.message); process.exit(1); });
server.listen(PORT, '127.0.0.1', () => { console.log(`\n  NEPORA agents are awake.\n  Open http://localhost:${PORT}\n\n  They stop when you close this window.\n`); show(); start(); });

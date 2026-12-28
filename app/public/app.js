'use strict';
const $ = (id) => document.getElementById(id);
const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const EXPLORER = 'https://robinhoodchain.blockscout.com';
const link = (path, text) => make('a', { href: `${EXPLORER}/${path}`, target: '_blank', rel: 'noopener noreferrer', textContent: text });
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const ago = (t) => { const m = Math.round((Date.now() - t) / 60_000); return m < 1 ? 'just now' : `${m} min`; };
let s, lastLine = 0, opened = new Set();

async function send(name, body = {}) {
  const r = await fetch('/api/' + name, { method: 'POST', headers: { 'content-type': 'application/json', 'x-nepora': '1' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  s = j; show();
}
const mark = (who) => { const n = 'http://www.w3.org/2000/svg', v = document.createElementNS(n, 'svg'), u = document.createElementNS(n, 'use'); v.setAttribute('class', 'mark'); v.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '#m-' + who); v.append(u); return v; };
const fill = (id, items, empty) => $(id).replaceChildren(...(items.length ? items : [make('li', { className: 'empty', textContent: empty })]));

function show() {
  $('problem').hidden = !s.problem; $('problem').textContent = s.problem;
  $('modeText').textContent = s.mode === 'real' ? 'Real money' : 'Pretend money at real prices';
  for (const k of ['total', 'cash', 'open', 'today', 'trade']) $(k).textContent = s.money[k];
  $('pause').textContent = s.paused ? 'Start buying' : 'Pause buying';
  $('sellAll').hidden = !s.positions.length;

  const news = s.room.filter((m) => m.id > lastLine);
  if (s.room.length && s.room.at(-1).id < lastLine) { $('room').replaceChildren(); lastLine = 0; return show(); } // the app was restarted
  for (const m of news) $('room').prepend(make('li', {}, mark(m.who), make('p', {}, make('b', { textContent: m.who[0].toUpperCase() + m.who.slice(1) }), make('time', { textContent: clock(m.at) }), make('br'), m.text)));
  if (news.length) lastLine = news.at(-1).id;
  while ($('room').children.length > 150) $('room').lastChild.remove();

  fill('positions', s.positions.map((p) => make('li', {}, make('div', { className: 'line' }, link('token/' + p.token, p.symbol), make('span', { className: p.change >= 0 ? 'good' : 'down', textContent: `${p.change >= 0 ? '+' : ''}${p.change}%` })), make('small', { textContent: `${p.cost} in, worth ${p.value}, open ${ago(p.at)}` }))), 'No open trades.');
  fill('tokens', s.tokens.map((t) => {
    const li = make('li', {}, make('div', { className: 'line' }, link('token/' + t.token, t.symbol), make('small', { textContent: ago(t.at) })), make('div', { textContent: t.verdict }));
    if (t.checks) {
      const d = make('details', { open: opened.has(t.token) }, make('summary', { textContent: `${t.checks.filter((c) => c.ok).length} of 7 checks passed` }), make('table', {}, make('tbody', {}, ...t.checks.map((c) => make('tr', {}, make('td', { textContent: c.name }), make('td', { textContent: c.value }), make('td', { className: c.ok ? 'good' : 'down', textContent: c.ok ? 'Pass' : 'Fail' }))))));
      d.ontoggle = () => (d.open ? opened.add(t.token) : opened.delete(t.token));
      li.append(d);
    }
    return li;
  }), 'Waiting for the next launch. There are about five an hour.');
  fill('history', s.history.map((h) => make('li', {}, make('div', { className: 'line' }, h.hash ? link('tx/' + h.hash, h.symbol) : link('token/' + h.token, h.symbol), make('span', { className: h.good ? 'good' : 'down', textContent: (h.good ? '+' : '') + h.result })), make('small', { textContent: `${clock(h.at)}, because ${h.why}` }))), 'None yet.');

  const w = s.wallet;
  $('wAddr').textContent = w.address ?? ''; $('wBal').textContent = w.address ? `Holds ${w.balance}` : '';
  $('wForm').hidden = w.unlocked; $('wGo').textContent = w.address ? 'Unlock' : 'Make the wallet';
  $('wOpen').hidden = !w.unlocked; $('realForm').hidden = s.mode === 'real'; $('paperGo').hidden = s.mode !== 'real';
}
async function poll() {
  try { const r = await fetch('/api/state'); s = await r.json(); show(); } catch { $('problem').hidden = false; $('problem').textContent = 'The agents are not running. Start them again with start.cmd or npm start.'; }
  setTimeout(poll, 2000);
}
function on(id, event, fn) {
  $(id).addEventListener(event, async (e) => {
    e.preventDefault();
    const box = $(id).closest('dialog')?.querySelector('.say');
    try { const text = await fn(); if (box) { box.className = 'say'; box.textContent = text ?? ''; } } catch (err) { if (box) { box.className = 'say bad'; box.textContent = err.message; } else alert(err.message); }
  });
}
on('pause', 'click', () => send('pause', { on: !s.paused }));
on('sellAll', 'click', async () => { if (confirm('Sell every open trade at the current price?')) await send('sellAll'); });
on('openWallet', 'click', () => $('walletBox').showModal());
on('openRules', 'click', async () => {
  const rules = await (await fetch('/api/rules')).json();
  $('ruleFields').replaceChildren(...Object.entries(rules).map(([k, [, low, high, label]]) => make('label', {}, label, make('input', { name: k, type: 'number', step: 'any', min: low, max: high, value: s.settings[k] }))));
  $('mUrl').value = s.model.url; $('mName').value = s.model.name;
  $('mKey').textContent = s.model.hasKey ? 'A key was found in NEPORA_MODEL_KEY.' : 'If the model needs a key, set NEPORA_MODEL_KEY before you start the app. It is never saved.';
  $('rules').showModal();
});
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });
on('rulesForm', 'submit', async () => { await send('settings', { ...Object.fromEntries([...$('ruleFields').querySelectorAll('input')].map((i) => [i.name, i.value])), model: { url: $('mUrl').value, name: $('mName').value } }); return 'Saved.'; });
on('reset', 'click', async () => { if (!confirm('Forget all pretend trades and start again?')) return; await send('reset'); return 'Started again.'; });
on('wForm', 'submit', async () => { const pass = $('wPass').value; await send(s.wallet.address ? 'unlock' : 'makeWallet', { pass }); $('wPass').value = ''; return `Unlocked. The locked key is in ${s.folder}. Back up that folder.`; });
on('realForm', 'submit', async () => { await send('mode', { to: 'real', understood: $('wYes').checked }); $('wYes').checked = false; return 'Real money is on. Press Start buying when you are ready.'; });
on('paperGo', 'click', async () => { await send('mode', { to: 'paper' }); return 'Back to pretend money.'; });
on('outForm', 'submit', async () => { if (!confirm(`Send all ETH in the agents’ wallet to ${$('wTo').value}?`)) return; await send('withdraw', { to: $('wTo').value.trim() }); return 'Sent.'; });
on('wLock', 'click', async () => { await send('lock'); return 'Locked.'; });
poll();

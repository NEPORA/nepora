// How the four agents decide. The seven checks are plain code and no model can overrule them.
import { model, settings } from './settings.js';

const pct = (n) => `${Math.round(n * 10) / 10}%`;
export const CHECKS = [
  { key: 'roundTrip', name: 'Loss if sold right back', ok: (m) => m.roundTrip <= settings.roundTrip, show: (m) => (m.roundTrip >= 100 ? '100% lost' : pct(m.roundTrip)), why: 'the pool cannot buy it back at a fair price right now' },
  { key: 'fee', name: 'Fee on each trade', ok: (m) => m.fee <= settings.fee, show: (m) => pct(m.fee), why: 'the fee is too high' },
  { key: 'creator', name: 'Creator holds', ok: (m) => m.creator <= settings.creator, show: (m) => pct(m.creator), why: 'the creator holds too much' },
  { key: 'largest', name: 'Largest holder', ok: (m) => m.largest <= settings.largest, show: (m) => pct(m.largest), why: 'one holder owns too much' },
  { key: 'ten', name: 'Top ten hold', ok: (m) => m.ten <= settings.ten, show: (m) => pct(m.ten), why: 'ten wallets own too much' },
  { key: 'pool', name: 'ETH in the pool', ok: (m) => m.pool >= settings.pool, show: (m) => `${m.pool.toFixed(2)} ETH`, why: 'the pool is too shallow' },
  { key: 'launches', name: 'Creator’s launches in two hours', ok: (m) => m.launches <= settings.launches, show: (m) => String(m.launches), why: 'the creator keeps launching tokens' },
];
export const runChecks = (m) => CHECKS.map((c) => ({ name: c.name, value: c.show(m), ok: c.ok(m), why: c.why }));

const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));

export function sounderRules(m) {
  const ratio = m.buys / Math.max(1, m.sells);
  const sure = clamp(30 + Math.min(25, m.buyers / 2) + Math.min(15, m.holders / 5) + (m.sells >= 5 && ratio >= 1.1 && ratio <= 5 ? 20 : 0) + (m.change > 0 ? 10 : m.change < -15 ? -20 : 0));
  return { sure, say: `${m.buys} buys and ${m.sells} sells from ${m.buyers} buyers. ${m.change >= 0 ? 'The price is holding.' : `The price is down ${pct(-m.change)} since I started watching.`}` };
}
export function wardenRules(m) {
  const near = [['its holders', m.ten / settings.ten], ['its largest holder', m.largest / settings.largest], ['the creator’s share', settings.creator ? m.creator / settings.creator : 0], ['its fee', m.fee / settings.fee], ['its shallow pool', settings.pool / Math.max(m.pool, 0.001)], ['the cost of selling', m.roundTrip / settings.roundTrip]];
  near.sort((a, b) => b[1] - a[1]);
  const sure = clamp(100 - near.reduce((a, [, x]) => a + 11 * Math.min(1, Math.max(0, x)) ** 2, 0) - (m.sellers < 3 ? 25 : 0) - (m.minutes < 5 ? 15 : 0));
  return { sure, say: m.sellers < 3 ? 'Hardly anyone has sold yet, so I cannot tell if people get out.' : `My biggest worry is ${near[0][0]}.` };
}

const ROLE = {
  sounder: 'You are Sounder. Judge whether real demand for this token is likely to last for the next hour. "sure" is how sure you are that buying now is worth it.',
  warden: 'You are Warden. Look for reasons to refuse. "sure" is how sure you are that a small trade is safe enough to try.',
};
const FORM = 'Reply with one JSON object and nothing else. It has two keys: "sure", a whole number from 0 (not at all) to 100 (completely), and "say", one short sentence with your reason. Judge the numbers you are given.';
/** Reads {"sure": 70, "say": "…"}, also without braces. Anything vaguer counts as no answer: never guess a number out of prose. */
export function readAnswer(text) {
  const sure = String(text).match(/["']sure["']\s*:\s*["']?(\d{1,3}(?:\.\d+)?)\s*%?["']?\s*(?=[,}\n]|$)/);
  if (!sure || Number(sure[1]) > 100) return null;
  const say = String(text).match(/["']say["']\s*:\s*"((?:[^"\\]|\\.)*)"/)?.[1] ?? '';
  return { sure: Math.round(Number(sure[1])), say: say.replace(/\\(["\\/])/g, '$1').replace(/\\[a-z]/g, ' ').replace(/\s+/g, ' ').slice(0, 240) };
}
/** Asks any OpenAI-style endpoint, including one on this computer such as Ollama. Only numbers are sent, never the token's own words. */
async function ask(role, m) {
  const key = process.env.NEPORA_MODEL_KEY;
  const numbers = JSON.stringify({ minutesOld: m.minutes, buys: m.buys, sells: m.sells, buyers: m.buyers, sellers: m.sellers, holders: m.holders, priceChangePercent: m.change, ethInPool: Number(m.pool.toFixed(3)), feePercent: m.fee, roundTripLossPercent: m.roundTrip, creatorHoldsPercent: m.creator, largestHolderPercent: m.largest, topTenPercent: m.ten });
  for (let i = 0; i < 2; i++) { // small models sometimes need a second go
    const res = await fetch(model.url + '/chat/completions', {
      method: 'POST', signal: AbortSignal.timeout(45_000), redirect: 'error',
      headers: { 'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}) },
      body: JSON.stringify({
        model: model.name,
        messages: [
          { role: 'system', content: `${ROLE[role]} Most new tokens lose almost everything. ${FORM}` },
          { role: 'user', content: `${numbers}\n\n${i ? 'Your last reply was not a JSON object. ' : ''}Reply only with the JSON object holding "sure" and "say".` },
        ],
      }),
    });
    if (!res.ok) throw new Error(`the model answered with error ${res.status}`);
    const answer = readAnswer((await res.json()).choices?.[0]?.message?.content ?? '');
    if (answer) return answer;
  }
  throw new Error('the model gave no clear answer');
}
export async function opinion(role, m) {
  if (!model.url) return role === 'sounder' ? sounderRules(m) : wardenRules(m);
  try { return await ask(role, m); } catch (e) { return { sure: 0, say: `I could not get an opinion, so I say no (${e.name === 'TimeoutError' ? 'the model took too long' : String(e.message).slice(0, 80)}).` }; }
}

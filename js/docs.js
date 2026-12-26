'use strict';
const button = document.querySelector('.menu-btn'), nav = document.getElementById('nav'), toc = document.querySelector('.toc');
const setMenu = (open) => { nav.classList.toggle('open', open); button.setAttribute('aria-expanded', String(open)); };
button.addEventListener('click', () => setMenu(!nav.classList.contains('open')));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });

// The contents stay open beside the text, and fold away on small screens
const small = matchMedia('(max-width: 900px)');
const fold = () => { toc.open = !small.matches; };
small.addEventListener('change', fold);
fold();

const links = [...toc.querySelectorAll('a')];
toc.addEventListener('click', (e) => { if (small.matches && e.target.closest('a')) toc.open = false; });
function mark() {
  const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
  const now = end ? links.at(-1) : links.findLast((a) => document.querySelector(a.hash).getBoundingClientRect().top < 160) ?? links[0];
  if (now.hasAttribute('aria-current')) return;
  for (const a of links) a.toggleAttribute('aria-current', a === now);
  // Keep the current line in view when the list itself scrolls
  if (!small.matches) toc.scrollTop += now.getBoundingClientRect().top - toc.getBoundingClientRect().top - toc.clientHeight / 2;
}
addEventListener('scroll', mark, { passive: true });
mark();

/* Copy buttons */
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy]');
  if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch { b.textContent = 'Select it and copy'; }
  setTimeout(() => { b.textContent = 'Copy address'; }, 2000);
});

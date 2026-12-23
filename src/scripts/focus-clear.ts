/**
 * Keeps keyboard focus clear of whatever is pinned to the top of the viewport (WCAG 2.4.11): the
 * site header, and the group headings that stick under it on /work/ on phones. Browsers scroll a
 * newly focused control into view, but know only the header (html's `scroll-padding-top`), and
 * WebKit doesn't scroll at all when any of the control is already in the viewport, pinned bar
 * over it or not. So once the browser is done, a control whose top edge is under a pinned bar is
 * scrolled to the middle of the viewport, where Chromium puts one it scrolls to: nudged only just
 * clear of the bar, the phone home page would snap back to its panel and cover it again.
 * Keyboard focus only: a click or a tap never moves the page.
 *
 * Import-free, so Astro inlines it.
 */
export {}; // a module (its own scope), though it imports nothing

/** Whether a pinned bar (never one that `el` itself is in) is over the top edge of `el`. */
function underBar(el: Element): boolean {
  const box = el.getBoundingClientRect();
  const x = Math.min(Math.max(box.left + box.width / 2, 0), innerWidth - 1);
  const y = Math.max(box.top + 1, 0);
  let hit = y < innerHeight ? document.elementFromPoint(x, y) : null;
  for (; hit && !hit.contains(el); hit = hit.parentElement) {
    if (/sticky|fixed/.test(getComputedStyle(hit).position)) return true;
  }
  return false;
}

document.addEventListener('focusin', ({ target }) => {
  if (!(target instanceof HTMLElement) || !target.matches(':focus-visible')) return;
  requestAnimationFrame(() => {
    if (document.activeElement !== target) return;
    // A radio is drawn by its label (the capability tabs).
    const shown = (target instanceof HTMLInputElement && target.labels?.[0]) || target;
    if (underBar(shown)) shown.scrollIntoView({ block: 'center', behavior: 'instant' });
  });
});

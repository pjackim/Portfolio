/**
 * The /work/ capability chips in a narrow window: one row that scrolls sideways with no scrollbar
 * drawn under it on any pointer, still reachable by wheel and keyboard. The filter itself is
 * covered in instruments.spec.ts.
 */
import { expect, test } from '@playwright/test';
import { gotoRel } from './helpers/routes.ts';

test.use({ reducedMotion: 'reduce' });

for (const width of [360, 700]) {
  test(`the chip row scrolls at ${width}px, without a scrollbar`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await gotoRel(page, 'work/');
    await expect(page.locator('[data-work-filter]')).toHaveAttribute('data-ready', '');
    const row = page.locator('.work-filter__chips');
    await expect(row).toHaveCSS('scrollbar-width', 'none');
    const { scrolls, bar } = await row.evaluate((el: HTMLElement) => ({
      scrolls: el.scrollWidth > el.clientWidth,
      bar: el.offsetHeight - el.clientHeight,
    }));
    expect(scrolls, 'more chips than fit').toBe(true);
    expect(bar, 'space taken by a scrollbar').toBe(0);

    // Keyboard, there and back: each chip focused is wholly in the row, clear of the edge fade,
    // also when part of it was already showing (a browser leaves that one cut off).
    const chips = await row.locator('.work-filter__chip').all();
    for (const chip of [...chips, ...chips.slice(0, -1).reverse()]) {
      await chip.focus();
      await expect
        .poll(() =>
          chip.evaluate((el) => {
            const rail = el.parentElement!;
            const fade = parseFloat(getComputedStyle(rail).paddingInlineEnd);
            const [box, view] = [el.getBoundingClientRect(), rail.getBoundingClientRect()];
            return box.left >= view.left + fade - 1 && box.right <= view.right - fade + 1;
          }),
        )
        .toBe(true);
    }
  });
}

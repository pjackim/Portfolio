/**
 * The About signal trace (AboutTimeline.astro, src/scripts/about-timeline.ts) below its desktop
 * width, and touch at every width:
 * - Phones: the home page's About panel and /about/ draw the trace in a band beside the text, which
 *   no node or stop leaves; scrolling runs it down to the last stop. Tablets get the two-sided one.
 * - A tap sends a signal down the trace, and it ends by itself. A swipe over the trace scrolls the
 *   page as anywhere else: no touch is ever cancelled. With reduced motion a tap plays nothing.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { gotoRel } from './helpers/routes.ts';

const PHONE = '[data-timeline-phone]';

async function live(page: Page, path: string, selector: string): Promise<Locator> {
  await gotoRel(page, path);
  const timeline = page.locator(selector);
  await expect(timeline).toHaveAttribute('data-live', '', { timeout: 10_000 });
  return timeline;
}

/** The canvas has the accent trace on it: some pixel is far redder than it is blue. */
const traced = (timeline: Locator) =>
  timeline.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! > 120 && data[i]! - data[i + 2]! > 80) return true;
    }
    return false;
  });

const instantTo = (timeline: Locator, share: number) =>
  timeline.evaluate((el, at) => {
    const box = el.getBoundingClientRect();
    const top = scrollY + box.top + box.height * at - innerHeight / 2;
    scrollTo({ top, behavior: 'instant' });
  }, share);

test.describe('phones', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the home panel runs the trace down to the last stop as it scrolls', async ({ page }) => {
    const timeline = await live(page, '', PHONE);
    await expect(page.locator('[data-timeline]')).toBeHidden();
    // Not reached yet: the last stop waits.
    await expect(timeline.locator('.timeline__stop').last()).toHaveAttribute('data-tl', 'off');
    await instantTo(timeline, 0.9);
    await expect(timeline.locator('.timeline__stop[data-tl]')).toHaveCount(0, { timeout: 8000 });
    await expect.poll(() => traced(timeline)).toBe(true);
  });

  for (const width of [320, 390, 600]) {
    test(`at ${width}px every node sits in the band, clear of the text`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const timeline = await live(page, 'about/', '[data-timeline]');
      const gaps = await timeline.locator('.timeline__stop').evaluateAll((stops) =>
        stops.map((stop) => {
          const node = stop.querySelector('.timeline__mark')!.getBoundingClientRect().left;
          return {
            left: node,
            right: stop.querySelector('.timeline__when')!.getBoundingClientRect().left - node,
          };
        }),
      );
      for (const gap of gaps) {
        expect(gap.left).toBeGreaterThanOrEqual(12);
        expect(gap.right).toBeGreaterThanOrEqual(16);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    });
  }
});

test.describe('tablets', () => {
  for (const width of [640, 768, 959]) {
    test(`at ${width}px the stops take both sides, and none overlap`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      const timeline = await live(page, 'about/', '[data-timeline]');
      const overlaps = await timeline.evaluate((root) => {
        const boxes = [...root.querySelectorAll('.timeline__stop')].map((el) =>
          el.getBoundingClientRect(),
        );
        const foot = root.getBoundingClientRect().bottom;
        return boxes.flatMap((a, i) => {
          const next = boxes[i + 2];
          return (next && a.bottom > next.top) || a.bottom > foot ? [i] : [];
        });
      });
      expect(overlaps).toEqual([]);
      const sides = await timeline
        .locator('.timeline__title')
        .evaluateAll((els) =>
          els.map((el) => el.getBoundingClientRect().left > document.body.clientWidth / 2),
        );
      expect(sides).toEqual(sides.map((_, i) => i % 2 === 1));
    });
  }
});

test.describe('touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  /** Records whether any touch or pointer event on the page was cancelled by a script. */
  const watchCancels = (page: Page) =>
    page.evaluate(() => {
      for (const type of ['pointerdown', 'touchstart', 'touchmove', 'touchend']) {
        addEventListener(type, (event) => {
          if (event.defaultPrevented) document.documentElement.dataset.cancelled = type;
        });
      }
    });

  test('a tap on a stop sends a signal down the trace, and it ends', async ({ page }) => {
    const timeline = await live(page, '', PHONE);
    await watchCancels(page);
    await instantTo(timeline, 0.6);
    const stop = timeline.locator('.timeline__stop').nth(3);
    await expect(stop).not.toHaveAttribute('data-tl');
    // Noted as it happens: the signal lasts about a second, less than a slow poll.
    await timeline.evaluate((el) => {
      new MutationObserver(() => {
        if (el.hasAttribute('data-signal')) el.setAttribute('data-seen-signal', '');
        if (el.hasAttribute('data-locked')) el.setAttribute('data-seen-lock', '');
      }).observe(el, { attributes: true, attributeFilter: ['data-signal', 'data-locked'] });
    });
    await stop.locator('.timeline__title').tap();
    await expect(timeline).toHaveAttribute('data-seen-signal', '');
    await expect(timeline).toHaveAttribute('data-seen-lock', '');
    await expect(timeline).not.toHaveAttribute('data-signal', { timeout: 5000 });
    await expect(timeline).not.toHaveAttribute('data-locked', { timeout: 5000 });
    await expect(page.locator('html')).not.toHaveAttribute('data-cancelled');
  });

  test('a swipe over the trace scrolls the page', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'real touch gestures need the DevTools protocol');
    const timeline = await live(page, '', PHONE);
    await watchCancels(page);
    await expect(timeline).toHaveCSS('touch-action', 'auto');
    await instantTo(timeline, 0.3);
    const before = await page.evaluate(() => scrollY);
    const cdp = await page.context().newCDPSession(page);
    // Raw touch events, as in hero-graph.spec.ts: a synthesized gesture didn't scroll on CI's Linux.
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: at === undefined ? [] : [{ x: 60, y: at }],
      });
    await touch('touchStart', 600);
    for (let step = 1; step <= 15; step++) await touch('touchMove', 600 - step * 20);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before + 200);
    await touch('touchEnd');
    await expect(timeline).not.toHaveAttribute('data-locked', { timeout: 5000 });
    await expect(page.locator('html')).not.toHaveAttribute('data-cancelled');
  });

  test('reduced motion: the trace is complete, and a tap plays nothing', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const timeline = await live(page, '', PHONE);
    await expect(timeline.locator('.timeline__stop[data-tl]')).toHaveCount(0);
    await instantTo(timeline, 0.6);
    await expect.poll(() => traced(timeline)).toBe(true);
    await timeline.locator('.timeline__title').nth(3).tap();
    await page.waitForTimeout(300);
    await expect(timeline).not.toHaveAttribute('data-signal');
    await expect(timeline).not.toHaveAttribute('data-locked');
  });
});

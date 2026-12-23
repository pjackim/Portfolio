/**
 * The hero's attack-path graph by layout and by touch (src/components/Hero.astro,
 * src/scripts/hero-graph.ts); its loop, colours and Motion toggle are in motion.spec.ts.
 *
 * - Phones and tall tablets: the graph has a stage of its own, clear of the text and the actions,
 *   and the first screen is full. Wide and short screens: no stage, the graph sits beside the text.
 * - A phone on its side reaches the actions without scrolling.
 * - A tap answers in the accent colour, and a swipe that starts on the graph scrolls the page.
 * - The still frame (reduced motion) carries one finished trace.
 */
import { expect, test, type Page } from '@playwright/test';
import { gotoRel } from './helpers/routes.ts';

const GRAPH = 'canvas[data-hero-graph]';

async function graphIs(page: Page, state: 'running' | 'static'): Promise<void> {
  await expect(page.locator(GRAPH)).toHaveAttribute('data-state', state, { timeout: 10_000 });
}

interface Box {
  top: number;
  bottom: number;
  width: number;
}

const box = (page: Page, selector: string): Promise<Box> =>
  page.locator(selector).evaluate((el) => {
    const { top, bottom, width } = el.getBoundingClientRect();
    return { top, bottom, width };
  });

/**
 * Canvas pixels that are clearly the accent's orange (every other colour drawn is a grey), over
 * the whole canvas or within 40 px of a point in the viewport.
 */
const accentInk = (page: Page, near?: { x: number; y: number }): Promise<number> =>
  page.locator(GRAPH).evaluate((canvas: HTMLCanvasElement, near) => {
    const box = canvas.getBoundingClientRect();
    const scale = canvas.width / box.width;
    const area: [number, number, number, number] = near
      ? [(near.x - box.left - 40) * scale, (near.y - box.top - 40) * scale, 80 * scale, 80 * scale]
      : [0, 0, canvas.width, canvas.height];
    const { data } = canvas.getContext('2d')!.getImageData(...area);
    let ink = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! > 60 && data[i]! - data[i + 2]! > 80) ink++;
    }
    return ink;
  }, near);

test.describe('stage', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [640, 900],
    [768, 1024],
  ] as const) {
    test(`${width}×${height}: the graph fills the space the text leaves`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoRel(page, '');
      await graphIs(page, 'static');
      const stage = await box(page, '[data-hero-stage]');
      const graph = await box(page, GRAPH);
      const hero = await box(page, '.hero');
      const actions = await box(page, '.hero__actions');
      // Full bleed (the page less its scrollbar gutter), and no sideways scroll.
      const { client, scroll } = await page.evaluate(() => ({
        client: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
      }));
      expect(Math.abs(stage.width - (await box(page, 'body')).width)).toBeLessThan(1);
      expect(scroll).toBeLessThanOrEqual(client);
      expect(stage.bottom - stage.top).toBeGreaterThanOrEqual(width < 640 ? 128 : 256);
      expect(hero.bottom).toBeGreaterThanOrEqual(height - 1);
      // The canvas covers the stage (its script measured it) and stops before what follows.
      expect(graph.top).toBeLessThanOrEqual(stage.top);
      expect(Math.abs(graph.bottom - stage.bottom)).toBeLessThanOrEqual(17);
      if (width < 640) {
        expect(stage.top).toBeGreaterThanOrEqual((await box(page, '.hero__focus')).bottom - 1);
        expect(actions.top).toBeGreaterThanOrEqual(stage.bottom - 1);
      } else {
        expect(stage.top).toBeGreaterThanOrEqual(actions.bottom - 1);
      }
    });
  }

  test('wide screens have no stage', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoRel(page, '');
    await graphIs(page, 'static');
    await expect(page.locator('[data-hero-stage]')).toBeHidden();
  });

  test('a phone on its side reaches the actions without scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await gotoRel(page, '');
    await expect(page.locator('.hero__buttons')).toBeInViewport({ ratio: 1 });
  });

  test('the still frame shows one finished trace', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoRel(page, '');
    await graphIs(page, 'static');
    expect(await accentInk(page)).toBeGreaterThan(50);
  });
});

test.describe('touch', () => {
  test.use({
    reducedMotion: 'no-preference',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });

  test('a tap links the spot to the hosts around it', async ({ page }) => {
    await gotoRel(page, '');
    await graphIs(page, 'running');
    const stage = await box(page, '[data-hero-stage]');
    const spot = { x: 195, y: (stage.top + stage.bottom) / 2 };
    await page.touchscreen.tap(spot.x, spot.y);
    // Links and the reticle: far more than an ambient trace that happens to cross the spot.
    await expect
      .poll(() => accentInk(page, spot), { timeout: 3000, intervals: [50] })
      .toBeGreaterThan(200);
  });

  test('a swipe that starts on the graph scrolls the page', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'real touch gestures need the DevTools protocol');
    await gotoRel(page, '');
    await graphIs(page, 'running');
    const stage = await box(page, '[data-hero-stage]');
    const cdp = await page.context().newCDPSession(page);
    const y = Math.round(stage.bottom - 60);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: at === undefined ? [] : [{ x: 195, y: at }],
      });
    await touch('touchStart', y);
    for (let step = 1; step <= 12; step++) await touch('touchMove', y - step * 20);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(120);
    await touch('touchEnd');
  });
});

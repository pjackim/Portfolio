/**
 * The Experience git log's controls (GitLog.astro). From 80rem the command, family chips, note and
 * legend stand in a rail beside the log, which keeps its 56rem cap (a toggle stays near its title);
 * the rail stays in view as the log scrolls. Below that they sit above the log.
 */
import { expect, test } from '@playwright/test';
import { gotoRel } from './helpers/routes.ts';

test.describe('experience, wide', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const width of [1280, 1920]) {
    test(`at ${width}px the controls stand beside the log and stay in view`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await gotoRel(page, 'experience/');
      const log = page.locator('[data-git-log]');
      const [root, frame, panel] = await Promise.all(
        [log, log.locator('.git-log__frame'), log.locator('.git-log__panel')].map(
          async (part) => (await part.boundingBox())!,
        ),
      );
      const container = (await page.locator('.standalone').boundingBox())!;
      // The log keeps its cap (a toggle stays near its title); the rail takes the rest.
      expect(frame!.width).toBeLessThanOrEqual(56 * 16);
      expect(panel!.x).toBeGreaterThan(frame!.x + frame!.width);
      expect(Math.abs(root!.x + root!.width - (container.x + container.width))).toBeLessThan(1);
      expect(Math.abs(panel!.x + panel!.width - (root!.x + root!.width))).toBeLessThan(1);
      await log.locator('li[data-commit]').last().scrollIntoViewIfNeeded();
      await expect(log.locator('button[data-grep="design"]')).toBeInViewport();
      // Picking a family moves nothing in the rail above the note.
      const chip = log.locator('button[data-grep="software"]');
      const y = (await chip.boundingBox())!.y;
      await chip.click();
      expect(Math.abs((await chip.boundingBox())!.y - y)).toBeLessThan(1);
    });
  }

  test('below that the controls are above the log', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await gotoRel(page, 'experience/');
    const panel = (await page.locator('.git-log__panel').boundingBox())!;
    const frame = (await page.locator('.git-log__frame').boundingBox())!;
    expect(panel.y + panel.height).toBeLessThanOrEqual(frame.y);
    await expect(page.locator('.git-log__chip-count').first()).toBeHidden();
  });
});

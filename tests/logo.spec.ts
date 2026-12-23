/**
 * The logo reads whole in both colour schemes (audit 2026-12-09, F14): its "P" is white paper on
 * the dark scheme and graphite on the light one (Logo.astro, scripts/og), following the system's
 * scheme and the theme toggle's pin alike. Measured from the pixels of the mark on show against
 * the header's ground; the orange "J" is left out by its saturation.
 */
import { expect, test, type Page } from '@playwright/test';
import { headerLogo } from './helpers/header.ts';
import { gotoRel } from './helpers/routes.ts';

/** Contrast ratio of the mark's paper (mean colour) against the page ground. */
async function paperContrast(page: Page): Promise<number> {
  const mark = headerLogo(page).locator('img').locator('visible=true');
  await expect(mark).toHaveCount(1);
  return mark.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const draw = (paint: (g: CanvasRenderingContext2D) => void, w: number, h: number) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const g = canvas.getContext('2d')!;
      paint(g);
      return g.getImageData(0, 0, w, h).data;
    };
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const { naturalWidth: w, naturalHeight: h } = img;
    const pixels = draw((g) => g.drawImage(img, 0, 0), w, h);
    const sum = [0, 0, 0];
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const rgb = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
      const max = Math.max(...rgb);
      if (pixels[i + 3]! < 250 || (max - Math.min(...rgb)) / max > 0.35) continue;
      rgb.forEach((v, c) => (sum[c]! += v));
      count++;
    }
    if (count === 0) throw new Error('the mark on show has no paper');
    const paper = luminance(sum.map((v) => v / count));
    const bg = getComputedStyle(document.body).backgroundColor;
    const ground = draw(
      (g) => {
        g.fillStyle = bg;
        g.fillRect(0, 0, 1, 1);
      },
      1,
      1,
    );
    const page = luminance([ground[0]!, ground[1]!, ground[2]!]);
    return (Math.max(paper, page) + 0.05) / (Math.min(paper, page) + 0.05);
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} system scheme`, () => {
    test.use({ colorScheme, reducedMotion: 'reduce' });

    test('the "P" stands out from the page, before and after the theme toggle', async ({
      page,
    }) => {
      await gotoRel(page, '');
      expect(await paperContrast(page)).toBeGreaterThan(7);
      await page.locator('[data-theme-toggle]').locator('visible=true').first().click();
      const pinned = colorScheme === 'light' ? 'dark' : 'light';
      await expect(page.locator('html')).toHaveAttribute('data-scheme', pinned);
      // Polled: the ground's computed colour can lag the attribute on a busy machine.
      await expect
        .poll(() => paperContrast(page), { message: `pinned ${pinned}` })
        .toBeGreaterThan(7);
    });
  });
}

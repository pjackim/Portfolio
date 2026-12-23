/**
 * How the inner pages behave on phones and tablets.
 * - Contact sheet (ContactSheet.astro): the page behind stays put while it is open, the whole
 *   email address shows at 320px, and a swipe down on its head closes it (a short one doesn't).
 * - Figure lightbox (src/scripts/lightbox.ts): on a phone a picture is never smaller than on the
 *   page, and a tap (or the Zoom chip) grows it around that point, panned by scrolling.
 * - Capabilities (CapabilityGroups.astro): group names always show whole, and on phones the
 *   chosen group's panel starts on the first screen, the accent bar on its key.
 * - Project pages (ProjectMeta.astro): Year and Links share a row on phones, and no line of the
 *   stack starts with a separator.
 * Runs on every project (desktop Chromium at phone size, Pixel 7, iPhone 15 / WebKit).
 */
import { expect, type Locator, type Page, test } from '@playwright/test';
import { gotoRel } from './helpers/routes.ts';

test.use({ viewport: { width: 375, height: 667 }, reducedMotion: 'reduce' });

const width = async (locator: Locator) => (await locator.boundingBox())!.width;

test.describe('contact sheet', () => {
  const sheetOf = (page: Page) => page.locator('#contact-sheet');
  const open = async (page: Page) => {
    // From the element itself: Playwright's own click scrolls the page to the sticky header.
    await page.getByRole('button', { name: 'Contact' }).evaluate((el: HTMLElement) => el.click());
    await expect(sheetOf(page)).toBeVisible();
  };

  test('the page behind it cannot scroll, and can again once it closes', async ({ page }) => {
    await gotoRel(page, 'work/');
    await page.evaluate(() => scrollTo({ top: 200, behavior: 'instant' }));
    await open(page);
    await expect(page.locator('html')).toHaveCSS('overflow-y', 'hidden');
    expect(await page.evaluate(() => scrollY)).toBe(200);
    await page.keyboard.press('Escape');
    await expect(sheetOf(page)).toBeHidden();
    await expect(page.locator('html')).not.toHaveCSS('overflow-y', 'hidden');
    expect(await page.evaluate(() => scrollY)).toBe(200);
  });

  test('the email address shows whole at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await gotoRel(page, 'work/');
    await open(page);
    const email = sheetOf(page).locator('.sheet__value').first();
    expect(await email.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  });

  test('a swipe down on its head closes it; a short one does not', async ({ page }) => {
    await gotoRel(page, 'work/');
    await open(page);
    const swipe = (distance: number) =>
      sheetOf(page)
        .locator('.sheet__head')
        .evaluate(async (head, by) => {
          // The browser only captures real pointers; the synthetic one stays on the head anyway.
          head.setPointerCapture = () => {};
          const send = (type: string, clientY: number) =>
            head.dispatchEvent(
              new PointerEvent(type, {
                pointerId: 7,
                pointerType: 'touch',
                clientY,
                bubbles: true,
              }),
            );
          send('pointerdown', 300);
          send('pointermove', 300 + by);
          const moved = getComputedStyle(head.closest('dialog')!).translate;
          await new Promise((done) => setTimeout(done, 200));
          send('pointerup', 300 + by);
          return moved;
        }, distance);
    expect(await swipe(20)).toBe('0px 20px');
    await expect(sheetOf(page)).toBeVisible();
    await expect(sheetOf(page)).toHaveCSS('translate', 'none');
    await swipe(260);
    await expect(sheetOf(page)).toBeHidden();
  });
});

test('lightbox: a tap zooms a wide picture around that point; the chip fits it again', async ({
  page,
}) => {
  await gotoRel(page, 'work/bodycam-external/');
  const figure = page.locator('.figure[data-kind="image"][data-zoomable]').first();
  await expect(figure).toBeAttached();
  const thumb = figure.locator('.figure__frame img');
  await thumb.scrollIntoViewIfNeeded();
  const onPage = await width(thumb);
  await thumb.click();

  const dialog = page.locator('dialog[data-lightbox]');
  const picture = dialog.locator('img');
  const stage = dialog.locator('[data-lightbox-stage]');
  const chip = dialog.getByRole('button', { name: 'Zoom in' });
  await expect(dialog).toBeVisible();
  await expect(chip).toBeVisible();
  const fitted = await width(picture);
  expect(fitted).toBeGreaterThanOrEqual(onPage);

  // Three quarters along: that point of the picture stays under the finger.
  const box = (await picture.boundingBox())!;
  const x = box.x + box.width * 0.75;
  await picture.click({ position: { x: box.width * 0.75, y: box.height / 2 } });
  await expect(dialog).toHaveAttribute('data-zoomed', '');
  const zoomed = (await picture.boundingBox())!;
  expect(zoomed.width).toBeGreaterThan(fitted * 2);
  expect(Math.abs(zoomed.x + zoomed.width * 0.75 - x)).toBeLessThan(4);
  // Panned by scrolling, from the keyboard too.
  await expect(stage).toHaveAttribute('tabindex', '0');
  expect(await stage.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);

  await dialog.getByRole('button', { name: 'Zoom out' }).click();
  await expect(dialog).not.toHaveAttribute('data-zoomed');
  await expect(stage).not.toHaveAttribute('tabindex');
  expect(Math.abs((await width(picture)) - fitted)).toBeLessThan(1);

  // Closed while zoomed, it opens fitted the next time.
  await chip.click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await thumb.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toHaveAttribute('data-zoomed');
});

test('capabilities: every group name shows whole, from 320px to 1024px', async ({ page }) => {
  await gotoRel(page, 'capabilities/');
  await page.evaluate(() => document.fonts.ready);
  for (const viewport of [320, 375, 430, 640, 768, 844, 1024]) {
    await page.setViewportSize({ width: viewport, height: 800 });
    const cut = await page
      .locator('.caps__tab-name')
      .evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).length);
    expect(cut, `cut names at ${viewport}px`).toBe(0);
  }
});

test('capabilities: on a phone the chosen panel starts on the first screen', async ({ page }) => {
  await gotoRel(page, 'capabilities/');
  const tab = page.locator('.caps__tab').nth(3);
  await tab.click();
  await expect(page.locator('.caps__group').nth(3)).toBeVisible();
  const panel = (await page.locator('.caps__panel').boundingBox())!;
  expect(panel.y).toBeLessThan(667 * 0.75);
  // The accent bar slides there, so wait for it to land on the chosen key.
  await expect(async () => {
    const key = (await tab.boundingBox())!;
    const bar = (await page.locator('.caps__bar').boundingBox())!;
    expect(Math.abs(bar.x - key.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(bar.y - key.y)).toBeLessThanOrEqual(1);
  }).toPass({ timeout: 5000 });
});

test('project facts: Year and Links share a row, and no line starts with a separator', async ({
  page,
}) => {
  await gotoRel(page, 'work/arch-linux/');
  const year = (await page.locator('.project-meta__cell--year').boundingBox())!;
  const links = (await page.locator('.project-meta__cell--links').boundingBox())!;
  const stack = (await page.locator('.project-meta__cell--stack').boundingBox())!;
  expect(links.y).toBeCloseTo(year.y, 0);
  expect(links.x).toBeGreaterThan(year.x);
  expect(stack.y).toBeGreaterThan(year.y);
  const link = (await page.locator('.project-meta__links a').boundingBox())!;
  expect(link.height).toBeGreaterThanOrEqual(44);

  await gotoRel(page, 'work/arcexploit/');
  for (const viewport of [320, 375, 430]) {
    await page.setViewportSize({ width: viewport, height: 800 });
    const strays = await page.locator('.project-meta__item').evaluateAll(
      (items) =>
        items.filter((item) => {
          const dot = item.querySelector('.project-meta__sep');
          return dot && dot.getClientRects()[0]!.left <= item.getClientRects()[0]!.left;
        }).length,
    );
    expect(strays, `stray separators at ${viewport}px`).toBe(0);
  }
});

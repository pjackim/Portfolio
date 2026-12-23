/**
 * Keyboard-only use of what opens over the page, and of the page under its sticky header:
 * - the contact sheet: Enter opens it with focus inside, Tab never reaches the page behind it,
 *   the copy button announces its result, Escape closes it and focus returns to the button that
 *   opened it; axe finds nothing with it open, in either scheme;
 * - a video's "Full size" link opens the lightbox (where its seek controls are), as a click on
 *   the picture does, and gets focus back; without JS it is a plain link to the file;
 * - going back up a page with Shift+Tab never leaves the focused control wholly under the sticky
 *   header, or under the group headings that stick below it on `/work/` (WCAG 2.4.11).
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { isWindowsWebKit, WINDOWS_WEBKIT } from './helpers/platform.ts';
import { gotoRel, routeName } from './helpers/routes.ts';

const PHONE = { width: 390, height: 664 };
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
/** Safari tabs to links with Option+Tab (plain Tab visits form controls only). */
const tabKey = (browserName: string) => (browserName === 'webkit' ? 'Alt+Tab' : 'Tab');

test.describe('contact sheet', () => {
  test.use({ viewport: PHONE, reducedMotion: 'reduce' });

  const opener = (page: Page) => page.locator('.phone-nav button', { hasText: 'Contact' });
  const sheet = (page: Page) => page.getByRole('dialog', { name: 'Parker Jackim' });

  test('opens on Enter, keeps Tab inside, and Escape gives focus back', async ({
    page,
    browserName,
  }) => {
    test.skip(isWindowsWebKit(browserName), WINDOWS_WEBKIT.links);
    await gotoRel(page, 'work/');
    await opener(page).focus();
    await page.keyboard.press('Enter');
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page).getByRole('button', { name: 'Close' })).toBeFocused();

    const reached = new Set<string>();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press(tabKey(browserName));
      const stop = await page.evaluate(() => {
        const el = document.activeElement!;
        // Between laps the browser parks focus on the document (its own toolbar's turn).
        if (el === document.body || el === document.documentElement) return 'document';
        return el.closest('#contact-sheet')
          ? (el.textContent ?? '').trim().replace(/\s+/g, ' ')
          : `OUTSIDE: ${el.outerHTML.slice(0, 80)}`;
      });
      expect(stop).not.toMatch(/^OUTSIDE/);
      reached.add(stop);
    }
    for (const name of [/^Email/, /^copy/, /^GitHub/, /^LinkedIn/, /^Résumé/, /^Write an email/]) {
      expect(
        [...reached].some((stop) => name.test(stop)),
        `${name} is reachable`,
      ).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(sheet(page)).toBeHidden();
    await expect(opener(page)).toBeFocused();
  });

  test('the copy button announces that the address was copied', async ({ page }) => {
    // The clipboard itself needs a permission that WebKit has no switch for.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: (text: string) => Promise.resolve(void (window.name = text)) },
      });
    });
    await gotoRel(page, 'work/');
    await opener(page).click();
    await sheet(page).getByRole('button', { name: 'copy email address' }).press('Enter');
    await expect(sheet(page).getByRole('status')).toHaveText('Email address copied');
    const href = await sheet(page).locator('a[href^="mailto:"]').first().getAttribute('href');
    expect(`mailto:${await page.evaluate(() => window.name)}`).toBe(href);
  });

  for (const colorScheme of ['dark', 'light'] as const) {
    test(`axe finds nothing with it open (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await gotoRel(page, 'work/');
      await opener(page).click();
      await expect(sheet(page)).toBeVisible();
      const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual(
        [],
      );
    });
  }
});

test.describe('video "Full size" link', () => {
  test.skip(({ browserName }) => isWindowsWebKit(browserName), WINDOWS_WEBKIT.media);
  test.use({ reducedMotion: 'reduce' });

  const PAGE = 'work/trip-planner/';

  test('every video figure has one, and Enter opens the video with its controls', async ({
    page,
  }) => {
    await gotoRel(page, PAGE);
    const figures = page.locator('.figure[data-kind="video"]');
    await expect(figures.locator('a[data-lightbox-video]')).toHaveCount(await figures.count());
    const figure = figures.first();
    const link = figure.locator('a[data-lightbox-video]');
    const n = await figure.getAttribute('data-figure');
    await expect(link).toHaveAccessibleName(`Full size of figure ${n}`);
    // Set once the lightbox has wired it.
    await expect(link).toHaveAttribute('aria-haspopup', 'dialog', { timeout: 10_000 });

    await link.press('Enter');
    const dialog = page.getByRole('dialog', { name: `Figure ${n}` });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('video')).toHaveJSProperty('controls', true);
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(link).toBeFocused();
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });

    test('it links to the file', async ({ page }) => {
      await gotoRel(page, PAGE);
      await expect(page.locator('a[data-lightbox-video]').first()).toHaveAttribute(
        'href',
        /^\/Portfolio\/_astro\/.+\.mp4$/,
      );
    });
  });
});

test.describe('focus is never hidden on the way back up', () => {
  test.use({ viewport: PHONE, reducedMotion: 'reduce' });

  for (const path of ['', 'work/', 'experience/', 'capabilities/', 'work/trip-planner/']) {
    test(`${routeName(path)}`, async ({ page, browserName }) => {
      test.skip(isWindowsWebKit(browserName), WINDOWS_WEBKIT.links);
      test.slow();
      await gotoRel(page, path);
      await page.waitForLoadState('load');
      await page.locator('.site-footer__top').focus();
      let stops = 0;
      for (; stops < 80; stops++) {
        await page.keyboard.press(`Shift+${tabKey(browserName)}`);
        const stop = await page.evaluate(async () => {
          // The scroll into view and its paint.
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const el = document.activeElement as HTMLElement;
          if (el === document.body || el.closest('.site-header')) return null;
          // A chip in a sideways-scrolling row can be off to the side; that isn't tested here.
          if (el.matches('.work-filter__chip, .git-log__chip')) return { visible: true, name: '' };
          // A radio is drawn by its label (the capability tabs).
          const shown = (el instanceof HTMLInputElement && el.labels?.[0]) || el;
          const box = shown.getBoundingClientRect();
          let visible = false;
          for (let i = 1; i < 10 && !visible; i++) {
            for (let j = 1; j < 10 && !visible; j++) {
              const x = box.left + (box.width * i) / 10;
              const y = box.top + (box.height * j) / 10;
              const hit = document.elementFromPoint(x, y);
              visible = hit !== null && (shown.contains(hit) || hit.contains(shown));
            }
          }
          return { visible, name: (el.textContent ?? el.id).trim().slice(0, 40) };
        });
        if (!stop) break;
        expect.soft(stop.visible, `"${stop.name}" can be seen when focused`).toBe(true);
      }
      expect(stops, 'controls passed on the way up').toBeGreaterThan(5);
    });
  }
});

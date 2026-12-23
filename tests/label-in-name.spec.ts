/**
 * Label in name (WCAG 2.5.3): a control's accessible name contains the words drawn on it, so
 * someone using speech input can ask for what they see. axe's `label-content-name-mismatch` is
 * still experimental, so the tag set in a11y.spec.ts leaves it out: it is turned on by id here.
 * /work/ covers the capability chips (label and count); every page has the Motion chip, whose
 * words change with its state.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { gotoRel, routeName } from './helpers/routes.ts';

const CHIP = '[data-motion-toggle]';

async function mismatches(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page })
    .withRules(['label-content-name-mismatch'])
    .analyze();
  return violations.flatMap((v) => v.nodes.map((n) => n.html));
}

/** The motion layer has shown the Motion chip and wired the filter, so axe can see them. */
async function wired(page: Page, path: string): Promise<void> {
  await expect(page.locator('footer').locator(CHIP)).toBeVisible({ timeout: 10_000 });
  if (path === 'work/') {
    await expect(page.locator('[data-work-filter]')).toHaveAttribute('data-ready', '');
  }
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test.describe(`motion: ${reducedMotion}`, () => {
    test.use({ reducedMotion });

    for (const path of ['', 'work/', 'work/trip-planner/']) {
      test(`${routeName(path)}: every control is named by its words`, async ({ page }) => {
        await gotoRel(page, path);
        await wired(page, path);
        expect(await mismatches(page)).toEqual([]);
        if (reducedMotion === 'reduce') return;
        const chip = page.locator('footer').locator(CHIP);
        await chip.click();
        await expect(chip).toHaveAccessibleName('Motion Off');
        expect(await mismatches(page), 'with motion switched off').toEqual([]);
      });
    }
  });
}

test('the Work chips say the drawn count, then what it counts', async ({ page }) => {
  await gotoRel(page, 'work/');
  await wired(page, 'work/');
  for (const chip of await page.locator('.work-filter__chip').all()) {
    const label = (await chip.locator('.work-filter__label').textContent())!.trim();
    const drawn = (await chip.locator('.work-filter__count').textContent())!.trim();
    const n = Number(drawn);
    const projects = `${n} ${n === 1 ? 'project' : 'projects'}`;
    await expect(chip).toHaveAccessibleName(
      n < 10 ? `${label} ${drawn}, ${projects}` : `${label}, ${projects}`,
    );
  }
});

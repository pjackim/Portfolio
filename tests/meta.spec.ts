/**
 * What search engines and link previews read, from the built files: every page has its own title
 * and description, a share image that exists at the size it declares and stays under the 300 KB
 * some unfurlers stop at, and the site map lists exactly the indexable pages. The legacy stubs
 * point their refresh, canonical and visible link at the same page.
 *
 * Files, not rendering, so this runs in the `chromium` project only.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { builtHtml, LEGACY_REDIRECTS, ROUTES } from './helpers/routes.ts';

const SITE = 'https://pjackim.github.io/Portfolio/';
const dist = (path: string) => fileURLToPath(new URL(`../dist/${path}`, import.meta.url));

test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'files, not rendering: Chromium only');
  test.skip(!!process.env.BASE_URL, 'reads dist/, which a deployed site lacks');
});

const content = (html: string, name: string): string =>
  new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`).exec(html)?.[1] ?? '';

test('every page has its own title and description', () => {
  const titles = new Map<string, string>();
  const descriptions = new Map<string, string>();
  for (const route of ROUTES) {
    const html = builtHtml(route);
    const title = /<title>([^<]+)<\/title>/.exec(html)?.[1] ?? '';
    const description = content(html, 'description');
    expect.soft(title, `title of ${route || 'home'}`).toContain('Parker Jackim');
    expect.soft(titles.get(title), `"${title}" is also the title of ${route}`).toBeUndefined();
    expect.soft(descriptions.get(description), `description of ${route}`).toBeUndefined();
    titles.set(title, route || 'home');
    descriptions.set(description, route || 'home');
  }
});

test('every share image exists, at its declared size, under 300 KB', async () => {
  for (const route of ROUTES) {
    const html = builtHtml(route);
    const src = content(html, 'og:image');
    expect(src, `og:image of ${route || 'home'}`).toMatch(new RegExp(`^${SITE}`));
    const file = dist(src.slice(SITE.length));
    expect(existsSync(file), `${src} is in dist/`).toBe(true);
    const bytes = readFileSync(file);
    const { width, height } = await sharp(bytes).metadata();
    expect.soft(bytes.length, `${src} weight`).toBeLessThan(300_000);
    expect
      .soft([width, height].map(String), `${src} size`)
      .toEqual([content(html, 'og:image:width'), content(html, 'og:image:height')]);
    expect.soft(content(html, 'og:image:alt'), `og:image:alt of ${route || 'home'}`).toMatch(/\S/);
  }
});

test('the site map lists exactly the indexable pages', () => {
  const locs = [...readFileSync(dist('sitemap-0.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)];
  expect(locs.map((match) => match[1]).sort()).toEqual(ROUTES.map((r) => SITE + r).sort());
});

test('each legacy stub refreshes, links and canonicalises to the same page', () => {
  for (const [name, target] of Object.entries(LEGACY_REDIRECTS)) {
    const html = readFileSync(dist(`html/Work/${name}.html`), 'utf8');
    expect.soft(html, name).toContain(`content="0; url=/Portfolio/${target}"`);
    expect.soft(html, name).toContain(`<a href="/Portfolio/${target}">`);
    expect.soft(html, name).toContain(`<link rel="canonical" href="${SITE}${target}">`);
  }
});

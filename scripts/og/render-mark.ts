/**
 * Writes the logo assets the site's pages serve, both the master (src/assets/brand/logo.png)
 * cropped to its visible shape, with its transparency:
 *
 *  - src/assets/brand/logo-mark.webp — as supplied, for the dark scheme.
 *  - src/assets/brand/logo-mark-light.webp — its white paper in graphite, for the light scheme,
 *    where white paper would vanish into the page (`graphitePaper`, lib.ts).
 *
 * The header and footer import them through astro:assets, which resizes them per use.
 *
 *   npm run og
 *
 * 288 px tall covers the header's 24 px mark at 3× density. Lossy WebP with a lossless alpha
 * channel keeps the soft paper shading free of banding at a fraction of the PNG's size.
 */
import { writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import sharp from 'sharp';
import { LOGO_MARK, LOGO_MARK_LIGHT, graphitePaper, trimmedLogo } from './lib.ts';

const HEIGHT = 288;

const trimmed = await trimmedLogo();
for (const [file, mark] of [
  [LOGO_MARK, trimmed],
  [LOGO_MARK_LIGHT, await graphitePaper(trimmed)],
] as const) {
  const { data, info } = await sharp(mark)
    .resize({ height: HEIGHT, kernel: 'lanczos3' })
    .webp({ quality: 92, alphaQuality: 100, effort: 6 })
    .toBuffer({ resolveWithObject: true });
  await writeFile(file, data);
  console.log(
    `${basename(file)} ${info.width}×${info.height}, ${(data.length / 1000).toFixed(1)} KB`,
  );
}

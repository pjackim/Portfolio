import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import sharp from 'sharp';
import { BUDGETS, formatBytes, kebab, mediaYaml, webpIsLossless } from '../../scripts/media/lib.ts';

describe('kebab', () => {
  it('turns camelCase, spaces and underscores into kebab-case', () => {
    assert.equal(kebab('exileLogo'), 'exile-logo');
    assert.equal(kebab('Hero_Trivia 1'), 'hero-trivia-1');
  });

  it('trims stray separators', () => {
    assert.equal(kebab('--Already--kebab--'), 'already-kebab');
    assert.equal(kebab('  spaced  out '), 'spaced-out');
  });
});

describe('formatBytes', () => {
  it('uses decimal units', () => {
    assert.equal(formatBytes(999), '999 B');
    assert.equal(formatBytes(1000), '1.0 KB');
    assert.equal(formatBytes(1_500_000), '1.50 MB');
  });
});

describe('BUDGETS', () => {
  it('keeps the single-file cap under GitHub’s 50 MB warning and each tier inside the next', () => {
    assert.ok(BUDGETS.loop.mp4 <= BUDGETS.click.mp4);
    assert.ok(BUDGETS.click.mp4 <= BUDGETS.file);
    assert.ok(BUDGETS.file <= BUDGETS.project);
    assert.ok(BUDGETS.project <= BUDGETS.total);
    assert.ok(BUDGETS.file <= 50_000_000);
  });
});

describe('webpIsLossless', () => {
  const pixel = () =>
    sharp({ create: { width: 4, height: 4, channels: 3, background: '#336699' } });

  it('reads a lossless WebP as lossless', async () => {
    assert.equal(webpIsLossless(await pixel().webp({ lossless: true }).toBuffer()), true);
  });

  it('reads a lossy WebP as lossy', async () => {
    assert.equal(webpIsLossless(await pixel().webp({ quality: 80 }).toBuffer()), false);
  });

  it('reads an extended (VP8X) lossy file with alpha as lossy', async () => {
    const withAlpha = await sharp({
      create: { width: 4, height: 4, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.5 } },
    })
      .webp({ quality: 80 })
      .toBuffer();
    assert.equal(withAlpha.toString('latin1', 12, 16), 'VP8X');
    assert.equal(webpIsLossless(withAlpha), false);
  });

  it('rejects a file that is not a WebP', async () => {
    assert.throws(() => webpIsLossless(Buffer.from('not an image at all')), /not a WebP/);
  });
});

describe('mediaYaml', () => {
  it('writes an empty list when there is nothing', () => {
    assert.equal(mediaYaml([]), 'media: []\n');
  });

  it('writes a ready-to-paste block for each kind', () => {
    assert.equal(
      mediaYaml([
        { kind: 'image', file: 'cover.webp' },
        { kind: 'video', file: 'loop.mp4', autoplay: true, note: 'trimmed' },
        { kind: 'youtube', id: 'abc123' },
      ]),
      [
        'media:',
        '  - kind: image',
        '    src: ./cover.webp',
        '    alt: "TODO"',
        '  - kind: video',
        '    src: ./loop.mp4 # trimmed',
        '    alt: "TODO"',
        '    autoplay: true',
        '  - kind: youtube',
        '    id: "abc123"',
        '    title: "TODO"',
        '',
      ].join('\n'),
    );
  });
});

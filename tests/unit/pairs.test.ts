import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pairMedia, splitPairs } from '../../src/lib/pairs.ts';
import type { MediaItem } from '../../src/lib/media.ts';

const block = (key: string, inner: string, side?: string) =>
  `<div data-pair="${key}"${side ? ` data-side="${side}"` : ''}>${inner}</div>`;

/** Only `pair` matters to `pairMedia`; the rest of a MediaItem is never read. */
const media = (...pairs: (string | undefined)[]): MediaItem[] =>
  pairs.map((pair) => ({ pair }) as unknown as MediaItem);

describe('splitPairs', () => {
  it('returns one html segment when the body has no paired blocks', () => {
    assert.deepEqual(splitPairs('<p>Hello</p>'), [{ kind: 'html', html: '<p>Hello</p>' }]);
  });

  it('returns nothing for an empty or blank body', () => {
    assert.deepEqual(splitPairs(''), []);
    assert.deepEqual(splitPairs('  \n '), []);
  });

  it('keeps document order and trims each block', () => {
    const html = `<p>a</p>${block('one', '\n<p>x</p>\n')}<p>b</p>`;
    assert.deepEqual(splitPairs(html), [
      { kind: 'html', html: '<p>a</p>' },
      { kind: 'pair', key: 'one', side: 'right', html: '<p>x</p>' },
      { kind: 'html', html: '<p>b</p>' },
    ]);
  });

  it('alternates sides, first on the right, when data-side is left out', () => {
    const sides = splitPairs(block('a', 'x') + block('b', 'y') + block('c', 'z')).map((s) =>
      s.kind === 'pair' ? s.side : null,
    );
    assert.deepEqual(sides, ['right', 'left', 'right']);
  });

  it('honours a declared side, and it still counts toward the alternation', () => {
    const segments = splitPairs(block('a', 'x', 'left') + block('b', 'y'));
    assert.deepEqual(
      segments.map((s) => (s.kind === 'pair' ? s.side : null)),
      ['left', 'left'],
    );
  });

  it('drops whitespace-only runs between blocks', () => {
    const segments = splitPairs(`${block('a', 'x')}\n\n${block('b', 'y')}`);
    assert.equal(segments.length, 2);
    assert.ok(segments.every((s) => s.kind === 'pair'));
  });

  it('rejects a data-side other than left or right', () => {
    assert.throws(() => splitPairs(block('a', 'x', 'top')), /data-side="top" on "a"/);
  });
});

describe('pairMedia', () => {
  it('maps each paired block to its media', () => {
    const items = media('a', undefined, 'b');
    const map = pairMedia(splitPairs(block('a', 'x') + block('b', 'y')), items, 'demo');
    assert.equal(map.size, 2);
    assert.equal(map.get('a'), items[0]);
    assert.equal(map.get('b'), items[2]);
  });

  it('returns an empty map when nothing is paired', () => {
    assert.equal(pairMedia(splitPairs('<p>x</p>'), media(undefined), 'demo').size, 0);
  });

  it('throws when a block names no media', () => {
    assert.throws(
      () => pairMedia(splitPairs(block('ghost', 'x')), media(), 'demo'),
      /demo has a data-pair="ghost" block with no media/,
    );
  });

  it('throws when two media share a pair key', () => {
    assert.throws(
      () => pairMedia(splitPairs(block('a', 'x')), media('a', 'a'), 'demo'),
      /two media with pair "a"/,
    );
  });

  it('throws when two blocks use the same key', () => {
    assert.throws(
      () => pairMedia(splitPairs(block('a', 'x') + block('a', 'y')), media('a'), 'demo'),
      /uses data-pair="a" twice/,
    );
  });

  it('throws when a media pair has no body block', () => {
    assert.throws(
      () => pairMedia(splitPairs('<p>x</p>'), media('orphan'), 'demo'),
      /media pair "orphan" has no body block/,
    );
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pageStyle, takePageStyle } from '../../src/lib/page-style.ts';

describe('pageStyle', () => {
  it('returns a stable 10-character token for the same declarations', () => {
    const a = pageStyle({}, { '--cover-max': '1920px' });
    const b = pageStyle({}, { '--cover-max': '1920px' });
    assert.match(a, /^[0-9a-f]{10}$/);
    assert.equal(a, b);
  });

  it('shares one rule between identical blocks on a page', () => {
    const locals = {};
    pageStyle(locals, { 'aspect-ratio': '16 / 9' });
    pageStyle(locals, { 'aspect-ratio': '16 / 9' });
    assert.equal(takePageStyle(locals).match(/\{/g)?.length, 1);
  });

  it('emits the declarations under their data-style selector', () => {
    const locals = {};
    const token = pageStyle(locals, { 'view-transition-name': 'cover-a', '--x': '1px' });
    assert.equal(
      takePageStyle(locals),
      `[data-style="${token}"]{view-transition-name:cover-a;--x:1px}`,
    );
  });

  it('sorts rules by token so the output does not depend on call order', () => {
    const first = {};
    const second = {};
    pageStyle(first, { '--a': '1' });
    pageStyle(first, { '--b': '2' });
    pageStyle(second, { '--b': '2' });
    pageStyle(second, { '--a': '1' });
    assert.equal(takePageStyle(first), takePageStyle(second));
  });

  it('keeps each page render separate', () => {
    const one = {};
    const two = {};
    pageStyle(one, { '--a': '1' });
    assert.equal(takePageStyle(two), '');
  });

  it('refuses to register after the sheet is taken', () => {
    const locals = {};
    takePageStyle(locals);
    assert.throws(() => pageStyle(locals, { '--a': '1' }), /called after the page style/);
  });

  for (const value of ['red;color:blue', '}body{', '</style>', 'a\\b', 'x /* y', '']) {
    it(`rejects the unsafe value ${JSON.stringify(value)}`, () => {
      assert.throws(() => pageStyle({}, { color: value }), /unsafe value/);
    });
  }

  for (const property of ['Color', 'col or', '1x', 'a:b', '']) {
    it(`rejects the invalid property ${JSON.stringify(property)}`, () => {
      assert.throws(() => pageStyle({}, { [property]: 'red' }), /invalid property/);
    });
  }
});

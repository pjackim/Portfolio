import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { cspHash } from '../../src/lib/csp.ts';

describe('cspHash', () => {
  it('is the base64 SHA-256 of the exact text, as CSP expects', () => {
    const text = "document.documentElement.dataset.theme='dark';";
    const expected = createHash('sha256').update(text, 'utf8').digest('base64');
    assert.equal(cspHash(text), `sha256-${expected}`);
  });

  it('matches the known hash of the empty string', () => {
    assert.equal(cspHash(''), 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=');
  });

  it('changes with any byte, whitespace included', () => {
    assert.notEqual(cspHash('a'), cspHash('a '));
  });

  it('hashes UTF-8, not UTF-16', () => {
    const expected = createHash('sha256').update(Buffer.from('é', 'utf8')).digest('base64');
    assert.equal(cspHash('é'), `sha256-${expected}`);
  });
});

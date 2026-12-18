import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dateParts, pad2, projectDate } from '../../src/lib/format.ts';
import type { Project } from '../../src/lib/projects.ts';

const project = (data: { year: number; period?: string }) => ({ data }) as unknown as Project;

describe('pad2', () => {
  it('zero-pads single digits and leaves longer numbers alone', () => {
    assert.equal(pad2(1), '01');
    assert.equal(pad2(9), '09');
    assert.equal(pad2(10), '10');
    assert.equal(pad2(123), '123');
  });
});

describe('projectDate', () => {
  it('prefers the period over the year', () => {
    assert.equal(projectDate(project({ year: 2021, period: 'Fall 2021' })), 'Fall 2021');
  });

  it('falls back to the year', () => {
    assert.equal(projectDate(project({ year: 2019 })), '2019');
  });
});

describe('dateParts', () => {
  it('marks a bare year as a <time>', () => {
    assert.deepEqual(dateParts('2021'), [{ text: '2021', datetime: '2021' }]);
  });

  it('keeps a season as text before the dated year', () => {
    assert.deepEqual(dateParts('Fall 2021'), [
      { text: 'Fall ' },
      { text: '2021', datetime: '2021' },
    ]);
  });

  it('gives a month and year a YYYY-MM datetime', () => {
    assert.deepEqual(dateParts('May–Aug 2021'), [
      { text: 'May–' },
      { text: 'Aug 2021', datetime: '2021-08' },
    ]);
  });

  it('reads full and abbreviated month names', () => {
    assert.deepEqual(dateParts('September 2024'), [
      { text: 'September 2024', datetime: '2024-09' },
    ]);
    assert.deepEqual(dateParts('Dec. 2020'), [{ text: 'Dec. 2020', datetime: '2020-12' }]);
  });

  it('dates both ends of a range', () => {
    assert.deepEqual(dateParts('2019–2021'), [
      { text: '2019', datetime: '2019' },
      { text: '–' },
      { text: '2021', datetime: '2021' },
    ]);
  });

  it('leaves approximate dates as plain text', () => {
    assert.deepEqual(dateParts('c. 2016'), [{ text: 'c. 2016' }]);
  });

  it('leaves undated text as plain text', () => {
    assert.deepEqual(dateParts('High school'), [{ text: 'High school' }]);
  });

  it('keeps trailing text after the last date', () => {
    assert.deepEqual(dateParts('2023 onward'), [
      { text: '2023', datetime: '2023' },
      { text: ' onward' },
    ]);
  });
});

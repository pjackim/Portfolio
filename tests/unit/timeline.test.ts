import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  TIMELINE_FOOT,
  TIMELINE_STEP,
  TIMELINE_TOP,
  timelineBandX,
  timelineHeight,
  timelineX,
  timelineY,
} from '../../src/lib/timeline.ts';

describe('timeline geometry', () => {
  it('zig-zags: even stops left of centre, odd stops right of it', () => {
    for (let i = 0; i < 40; i += 1) {
      const x = timelineX(i);
      if (i % 2) assert.ok(x > 50 && x < 70, `stop ${i} at ${x}%`);
      else assert.ok(x < 50 && x > 30, `stop ${i} at ${x}%`);
    }
  });

  it('is deterministic, so the build and the canvas agree', () => {
    assert.equal(timelineX(0), 38);
    assert.equal(timelineX(1), 64);
    assert.equal(timelineX(7), timelineX(7));
  });

  it('steps each stop down by a fixed amount', () => {
    assert.equal(timelineY(0), TIMELINE_TOP);
    assert.equal(timelineY(3) - timelineY(2), TIMELINE_STEP);
  });

  it('keeps the phone band to the same zig-zag, inside the band', () => {
    for (let i = 0; i < 40; i += 1) {
      const x = timelineBandX(i);
      if (i % 2) assert.ok(x > 0.8 && x <= 1, `stop ${i} at ${x}`);
      else assert.ok(x >= 0 && x < 0.2, `stop ${i} at ${x}`);
    }
  });

  it('takes a longer step and foot for narrower columns', () => {
    assert.equal(timelineY(3, 124) - timelineY(2, 124), 124);
    assert.equal(timelineHeight(3, 124, 190), timelineY(2, 124) + 190);
  });

  it('leaves the foot below the last stop', () => {
    assert.equal(timelineHeight(1), TIMELINE_TOP + TIMELINE_FOOT);
    assert.equal(timelineHeight(5), timelineY(4) + TIMELINE_FOOT);
  });
});

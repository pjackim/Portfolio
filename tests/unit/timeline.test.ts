import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  TIMELINE_FOOT,
  TIMELINE_STEP,
  TIMELINE_TOP,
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

  it('leaves the foot below the last stop', () => {
    assert.equal(timelineHeight(1), TIMELINE_TOP + TIMELINE_FOOT);
    assert.equal(timelineHeight(5), timelineY(4) + TIMELINE_FOOT);
  });
});

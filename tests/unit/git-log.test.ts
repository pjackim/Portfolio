import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  graphWidth,
  layoutLog,
  logCommand,
  mergedSkills,
  tipSkills,
  type GraphCommit,
} from '../../src/lib/git-log.ts';

const FAMILIES = ['lang', 'sec'];
const COMMITS: GraphCommit[] = [
  { skills: [{ family: 'lang' }, { family: 'sec', learning: true }] },
  { skills: [{ family: 'sec' }] },
  { skills: [{ family: 'lang' }] },
];

describe('git-log helpers', () => {
  it('splits merged skills from those still being learned', () => {
    const head = COMMITS[0]!;
    assert.deepEqual(mergedSkills(head), [{ family: 'lang' }]);
    assert.deepEqual(tipSkills(COMMITS), [{ family: 'sec', learning: true }]);
  });

  it('has no tips for an empty log', () => {
    assert.deepEqual(tipSkills([]), []);
  });

  it('widens by one lane pitch per family', () => {
    assert.equal(graphWidth(1) - graphWidth(0), graphWidth(2) - graphWidth(1));
  });

  it('shows a --grep only when one is picked', () => {
    assert.equal(logCommand(null), 'git log --graph --all');
    assert.equal(logCommand('sec'), 'git log --graph --all --grep=sec');
  });
});

describe('layoutLog', () => {
  const layout = layoutLog(COMMITS, FAMILIES);

  it('gives one row per milestone and one per merged skill', () => {
    assert.equal(layout.commits.length, COMMITS.length);
    layout.commits.forEach((c, i) => {
      assert.equal(c.skills.length, mergedSkills(COMMITS[i]!).length);
      assert.equal(c.row.lane, 0);
    });
  });

  it('puts one tip above HEAD per skill still being learned', () => {
    assert.equal(layout.tips.length, 1);
    assert.equal(layout.tips[0]!.lane, FAMILIES.indexOf('sec') + 1);
  });

  it('sizes the graph for every family', () => {
    assert.equal(layout.width, graphWidth(FAMILIES.length));
  });

  it('draws accessible-hidden SVG slices with no inline styles (CSP)', () => {
    const rows = [
      ...layout.tips,
      layout.init,
      ...layout.commits.flatMap((c) => [c.row, ...c.skills]),
    ];
    for (const row of rows) {
      assert.match(row.svg, /^<svg class="gl-svg"[^>]* aria-hidden="true"/);
      assert.doesNotMatch(row.svg, /style=/);
    }
  });

  it('lists the families each milestone merged', () => {
    assert.equal(layout.commits[1]!.row.fams, 'sec');
  });

  it('refuses learning skills anywhere but HEAD', () => {
    assert.throws(
      () => layoutLog([{ skills: [] }, { skills: [{ family: 'lang', learning: true }] }], FAMILIES),
      /only HEAD/,
    );
  });
});

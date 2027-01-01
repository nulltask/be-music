import { describe, expect, test } from 'vite-plus/test';
import { playConditional } from './characterization/conditional.ts';
import { tap } from './characterization/harness.ts';

/*
 * A `#CONDITIONAL` block nested in a branch of another. Once the outer block takes another branch, the inner one is
 * closed: its `#DEFAULT` notes, tempo and measure lengths leave with the branch it is in, not at its own measure.
 */

const RULESETS = ['lr2', 'beatoraja'] as const;
const NONE = { pgreat: 0, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 };

/** At measure 2 the outer block takes `outer` or its default, which holds the inner block at measure 4. */
const nested = (condition: string, outer: string, inner: readonly string[]) => [
  '#RANK 3',
  '#CONDITIONAL 2',
  `#WHEN ${condition}`,
  outer,
  '#DEFAULT',
  '#CONDITIONAL 4',
  '#WHEN COMBO>=99',
  '#DEFAULT',
  ...inner,
  '#ENDCONDITIONAL',
  '#ENDCONDITIONAL',
  '#00614:01',
];

describe.each(RULESETS)('a nested block under %s', (judgeRuleset) => {
  const last = tap(6000, '14');

  test('keeps the notes of its default off the lanes once its parent took another branch', async () => {
    const lines = nested('COMBO>=0', '#00412:01', ['#00313:01', '#00413:01']);
    // The default's notes at 3 s and 4 s are gone: a press there hits nothing.
    const script = [...tap(3000, '13'), ...tap(3980, '13', 60), ...tap(4000, '12'), ...last];
    const { counts, replay } = await playConditional({ lines, script, judgeRuleset });
    expect(counts).toEqual({ ...NONE, pgreat: 2 });
    expect(replay.chart.conditionalBlocks).toEqual([
      { timeUs: 2_000_000, defaultBranch: 1, branch: 0 },
      {
        timeUs: 2_000_000,
        defaultBranch: 1,
        branch: 2,
        parent: { block: 0, branch: 1 },
        // The choice of its parent closed it.
        earlierTimes: [{ timeUs: 4_000_000, until: 0 }],
      },
    ]);
  });

  test('plays its default while its parent keeps the branch it is in', async () => {
    const lines = nested('COMBO>=99', '#00412:01', ['#00313:01', '#00413:01']);
    const script = [...tap(3000, '13'), ...tap(4000, '13'), ...last];
    const { counts, replay } = await playConditional({ lines, script, judgeRuleset });
    expect(counts).toEqual({ ...NONE, pgreat: 3 });
    expect(replay.chart.conditionalBlocks).toEqual([
      { timeUs: 2_000_000, defaultBranch: 1, branch: 1 },
      { timeUs: 4_000_000, defaultBranch: 1, branch: 1, parent: { block: 0, branch: 1 } },
    ]);
  });

  test('leaves no tempo of its default behind', async () => {
    // The default halves the tempo at 4 s, which would put the last note at 8 s.
    const lines = ['#BPM01 120', ...nested('COMBO>=0', '#00412:01', ['#00408:01'])];
    const { counts } = await playConditional({ lines, script: [...tap(4000, '12'), ...last], judgeRuleset });
    expect(counts).toEqual({ ...NONE, pgreat: 2 });
  });

  test('leaves the FREE ZONE of the branch taken on the clock of that branch', async () => {
    // The inner block is at measure 4, and its default changes the tempo before that.
    const lines = ['#BPM01 120', ...nested('COMBO>=0', '#00227:01010001', ['#00208:00000100'])];
    const { counts, replay } = await playConditional({ lines, script: last, judgeRuleset });
    expect(counts.pgreat).toBe(1);
    expect(replay.chart.notes.filter((note) => note.channel === '27').map((note) => note.timeUs)).toEqual([
      2_000_000, 2_250_000, 2_750_000,
    ]);
  });
});

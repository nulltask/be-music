import { describe, expect, test } from 'vite-plus/test';
import { playConditional, type ConditionalRuleset } from './characterization/conditional.ts';
import { tap } from './characterization/harness.ts';

/**
 * The tempo of a `#CONDITIONAL` branch. `playConditional` judges the replay again, writes and reads it, and fails when
 * it gives other counts or another gauge than the play.
 */

const RULESETS: readonly ConditionalRuleset[] = ['lr2', 'beatoraja'];

describe.each(RULESETS)('a tempo change a branch places ahead of its block (%s)', (judgeRuleset) => {
  test('a STOP of the branch taken does not move the notes already passed', async () => {
    const lines = [
      '#STOP01 96',
      '#00156:00000001',
      '#CONDITIONAL 2.75',
      '#WHEN MISS>0',
      '#00209:0001',
      '#CONDITIONAL 3.75',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#DEFAULT',
      '#00212:00000001',
      '#ENDCONDITIONAL',
    ];
    await playConditional({ lines, script: [], judgeRuleset });
  });

  test('nor does a BPM, however deep the block', async () => {
    const lines = [
      '#BPM02 180',
      '#CONDITIONAL 2.75',
      '#WHEN COMBO>2',
      '#CONDITIONAL 3.5',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#WHEN MAXCOMBO<4',
      '#00208:0002',
      '#DEFAULT',
      '#00252:00010001',
      '#ENDCONDITIONAL',
    ];
    await playConditional({ lines, script: [], judgeRuleset });
  });

  test('a press ahead of the block keeps its judgment', async () => {
    const lines = [
      '#BPM01 480',
      '#00112:01',
      '#00212:0001',
      '#00312:01',
      '#00412:01',
      '#CONDITIONAL 2.5',
      '#WHEN COMBO>=0',
      '#00208:01',
      '#00313:01',
      '#CONDITIONAL 4',
      '#WHEN COMBO>=99',
      '#00408:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#DEFAULT',
      '#ENDCONDITIONAL',
    ];
    const script = [1000, 2500, 3000, 4000].flatMap((at) => tap(at, '12', 40));
    const { counts } = await playConditional({ lines, script, judgeRuleset });
    expect(counts.pgreat).toBe(4);
  });

  test('one of #DEFAULT holds in every branch', async () => {
    // From measure 2 on a measure lasts half a second, whichever branch is taken at measure 3 (2.5 s).
    const branch = (condition: string) => [
      '#BPM01 480',
      '#00511:01',
      '#CONDITIONAL 3',
      `#WHEN ${condition}`,
      '#00312:01',
      '#DEFAULT',
      '#00208:01',
      '#00313:01',
      '#ENDCONDITIONAL',
    ];
    for (const [condition, lane] of [
      ['COMBO>=0', '12'],
      ['COMBO>=99', '13'],
    ] as const) {
      const script = [...tap(2500, lane, 40), ...tap(3500, '11', 40)];
      const { counts } = await playConditional({ lines: branch(condition), script, judgeRuleset });
      expect(counts).toMatchObject({ pgreat: 2, poor: 0 });
    }
  });
});

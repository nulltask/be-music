import { describe, expect, test } from 'vite-plus/test';
import { playAsWritten, playConditional, type ConditionalRuleset } from './characterization/conditional.ts';
import { tap } from './characterization/harness.ts';

/**
 * Judged FREE ZONEs in the branches of `#CONDITIONAL` blocks. A measure lasts one second. `playAsWritten` compares each
 * play with the chart its branches make, judges its replay again and verifies the replay's chart.
 */
const RULESETS: readonly ConditionalRuleset[] = ['lr2', 'beatoraja', 'dx', 'plugout'];

describe.each(RULESETS)('%s: the replay of a FREE ZONE in a branch', (judgeRuleset) => {
  test('leaves out the zone of the branch not taken', async () => {
    const lines = [
      '#00111:01',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=0',
      '#00303:78',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#CONDITIONAL 4',
      '#WHEN COMBO>=0',
      '#00411:01',
      '#DEFAULT',
      '#004SG:0001',
      '#ENDCONDITIONAL',
    ];
    await playAsWritten({ lines, picks: [0, 0], script: [], judgeRuleset });
  });

  test('leaves out a zone that starts where a press ahead of the block took a tap', async () => {
    const lines = [
      '#RANK 3',
      '#00116:0001',
      '#00216:01',
      '#CONDITIONAL 2',
      '#WHEN BAD>0',
      '#002SG:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
    ];
    const script = [...tap(1650, '16', 50), ...tap(1930, '16', 30)];
    // The chart written out has the zone from the start, and the press would hit the tap inside it.
    const { counts, replay } = await playConditional({ lines, script, judgeRuleset });
    if (judgeRuleset !== 'lr2') return;
    expect(counts).toMatchObject({ bad: 1, good: 1, poor: 0 });
    expect(replay.chart.notes.filter(({ type }) => type === 'freezone')).toEqual([]);
  });
});

describe.each(RULESETS)('%s: a FREE ZONE of the branch taken', (judgeRuleset) => {
  test('sounds under a press that judges nothing', async () => {
    const lines = [
      '#00111:01',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=0',
      '#003SG:00010001',
      '#DEFAULT',
      '#003SG:0202',
      '#ENDCONDITIONAL',
    ];
    const { audio } = await playAsWritten({ lines, picks: [0], script: tap(3100, '16', 60), judgeRuleset });
    expect(audio.some((entry) => entry.includes('SG:02'))).toBe(false);
  });
});

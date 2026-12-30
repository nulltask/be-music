import { describe, expect, test } from 'vite-plus/test';
import { simulateReplay } from '../replay/index.ts';
import { at, playAsWritten, playConditional, type ConditionalRuleset } from './characterization/conditional.ts';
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

describe.each(RULESETS)('%s: a FREE ZONE that several blocks decide', (judgeRuleset) => {
  const inDefault = (measure: number, ...lines: string[]) => [
    `#CONDITIONAL ${measure}`,
    '#WHEN COMBO>=0',
    '#DEFAULT',
    ...lines,
    '#ENDCONDITIONAL',
  ];

  test('is out of play with the branch that has its start', async () => {
    const lines = ['#00111:01', ...inDefault(2, '#002SG:0001'), ...inDefault(3, '#003SG:0001')];
    for (const driver of ['manual', 'auto'] as const)
      await playAsWritten({ lines, picks: [0, 0], script: [], judgeRuleset, driver });
  });

  test('takes the tap that another zone had before the blocks', async () => {
    // The first block has a zone from 2.8 s with it, the second one a zone from 2.85 s. The play misses the first tap.
    const lines = [
      '#RANK 1',
      at(1, '16', 400),
      at(2, '16', 850),
      at(4, '18', 850),
      '#CONDITIONAL 2.4',
      '#WHEN MISS<1',
      '#DEFAULT',
      at(2, 'SG', 800),
      '#ENDCONDITIONAL',
      '#CONDITIONAL 2.8',
      '#WHEN MISS>0',
      at(2, 'SG', 850),
      '#DEFAULT',
      '#ENDCONDITIONAL',
    ];
    await playConditional({ lines, script: tap(2968, '16', 42), judgeRuleset });
  });
});

describe.each(RULESETS)('%s: a FREE ZONE of the branch taken', (judgeRuleset) => {
  const block = (measure: number, when: readonly string[], otherwise: readonly string[] = []) => [
    `#CONDITIONAL ${measure}`,
    '#WHEN COMBO>=0',
    ...when,
    '#DEFAULT',
    ...otherwise,
    '#ENDCONDITIONAL',
  ];

  test.each([
    ['in both branches', ['#003SG:0101'], 3500],
    ['in the default branch only', ['#003SG:0101'], 3100],
    ['in neither zone', [], 3500],
  ])('has the tap outside the blocks: pressed %s', async (_, otherwise, pressMs) => {
    const lines = ['#00111:01', '#00316:0001', ...block(2, ['#003SG:00010001'], otherwise)];
    await playAsWritten({ lines, picks: [0], script: tap(pressMs, '16', 60), judgeRuleset });
  });

  test('ends where the branch puts the end of a zone that began before the block', async () => {
    const lines = ['#00111:01', '#003SG:01', ...block(3.1, ['#004SG:0001'])];
    for (const pressMs of [3100, 4300])
      await playAsWritten({ lines, picks: [0], script: tap(pressMs, '16', 60), judgeRuleset });
  });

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

test('a replay that does not tell of the zones the blocks took out is judged as it was', async () => {
  const lines = ['#RANK 1', at(1, '16', 400), at(2, '16', 850), at(4, '18', 850)];
  const blocks = [
    '#CONDITIONAL 2.4',
    '#WHEN MISS<1',
    '#DEFAULT',
    at(2, 'SG', 800),
    '#ENDCONDITIONAL',
    '#CONDITIONAL 2.8',
    '#WHEN MISS>0',
    at(2, 'SG', 850),
    '#DEFAULT',
    '#ENDCONDITIONAL',
  ];
  const script = tap(2968, '16', 42);
  const { replay } = await playConditional({ lines: [...lines, ...blocks], script, judgeRuleset: 'beatoraja' });
  const zones = replay.chart.arrangedNotes!.added.filter((note) => note.zone === true && note.changes !== undefined);
  expect(zones.map(({ changes }) => changes)).toEqual([[{ block: 1, inPlay: false }]]);

  // As recorded by a version that left the zone in play: the tap stays with it.
  for (const zone of zones) delete zone.changes;
  expect(simulateReplay(replay, { ruleset: 'beatoraja' }).judge).toMatchObject({ great: 1, poor: 3 });
});

import { parseBMS } from '@be-music/chart-parser/core';
import { describe, expect, test } from 'vite-plus/test';
import { simulateReplay } from '../replay/index.ts';
import {
  at,
  playAsWritten,
  playConditional,
  writeOutBranches,
  type ConditionalRuleset,
} from './characterization/conditional.ts';
import { command, observePlay, tap } from './characterization/harness.ts';
import { resolvePlayChart } from './play-chart.ts';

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

  test.each([
    ['as a pair', 'SG', 700, 3200, '16'],
    ['as a pair on the second side', 'SI', 700, 3200, '26'],
    ['as two objects less than a beat apart', 'SF', 900, 3100, '16'],
  ])('is one zone with its start and its end in two branches taken: %s', async (_, channel, startMs, endMs, lane) => {
    const inWhen = (measure: number, line: string) => [
      `#CONDITIONAL ${measure}`,
      '#WHEN COMBO>=0',
      line,
      '#DEFAULT',
      '#ENDCONDITIONAL',
    ];
    // The second block comes before the zone, or inside it.
    for (const second of [2.6, 2.95]) {
      const lines = [
        ...(lane === '26' ? ['#PLAYER 3', '#00121:01'] : []),
        '#00111:01',
        ...inWhen(2.25, at(2, channel, startMs)),
        ...inWhen(second, at(3, channel, endMs - 3000)),
      ];
      const picks = [0, 0];
      const { counts } = await playAsWritten({ lines, picks, script: tap(3050, lane, 40), judgeRuleset });
      expect(counts.pgreat).toBe(1);
      for (const driver of ['manual', 'auto'] as const)
        await playAsWritten({ lines, picks, script: [], judgeRuleset, driver });
    }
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
    await playAsWritten({ lines, picks: [1, 0], script: tap(2968, '16', 42), judgeRuleset });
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

  test.each([
    ['one object', ['#003SF:01'], '16'],
    ['a pair of objects', ['#003SG:0101'], '16'],
    ['one object of the second side', ['#003SH:01'], '26'],
    ['a pair of objects of the second side', ['#003SI:0101'], '26'],
  ])('takes a press without a tap in it: %s', async (_, when, lane) => {
    const lines = [...(lane === '26' ? ['#PLAYER 3', '#00121:01'] : []), '#00111:01', ...block(2, when)];
    const { counts } = await playAsWritten({ lines, picks: [0], script: tap(3100, lane, 60), judgeRuleset });
    expect(counts).toMatchObject({ pgreat: 1, emptyPoor: 0 });
  });

  test('takes a press after a seek back past the block', async () => {
    const lines = ['#00111:01', ...block(2, ['#003SG:0101']), '#00511:01'];
    // Pressed at 3.1 s, sought back at 3.8 s to 1.5 s, and pressed at 3.1 s again.
    const again = 3800 + (3100 - 1500);
    const script = [...tap(3100, '16', 60), command(3800, { kind: 'seek', seconds: 1.5 }), ...tap(again, '16', 60)];
    const play = async (source: readonly string[]) => {
      const text = ['#RANK 3', '#BPM 240', '#WAV01 a.wav', ...source].join('\n');
      const { chart, conditionalChart } = resolvePlayChart(parseBMS(text), { conditionalBranches: true });
      const options = { judgeRuleset, conditionalChart };
      return (await observePlay({ driver: 'manual', chart, script, options })).summary!;
    };
    // The seek starts the judge afresh: the zone is pressed, and only the note at 5 s is missed.
    for (const source of [lines, writeOutBranches(lines, [0])])
      expect(await play(source)).toMatchObject({ perfect: 1, great: 0, good: 0, bad: 0, poor: 1, emptyPoor: 0 });
  });

  test('leaves a tap after it to the next press', async () => {
    // The zone goes from 2.5 to 2.75 s. The first press would be a BAD on the tap at 2.85 s.
    const lines = ['#00111:01', at(2, '16', 850), ...block(2, [at(2, 'SG', 500), at(2, 'SG', 750)])];
    const script = [...tap(2690, '16', 30), ...tap(2885, '16', 30)];
    const { counts } = await playAsWritten({ lines, picks: [0], script, judgeRuleset });
    expect(counts).toMatchObject({ bad: 0, poor: 1 });
  });

  test('leaves a row of taps after it to the presses that follow, one each', async () => {
    // The first press falls in the zone from 2.85 to 2.9 s, and there is no press left for the last tap.
    const taps = [50, 100, 150].map((atMs) => at(3, '16', atMs));
    const lines = ['#00111:01', ...taps, ...block(2, [at(2, 'SG', 850), at(2, 'SG', 900)])];
    const script = [2851, 3018, 3133].flatMap((atMs) => tap(atMs, '16', 30));
    const { counts } = await playAsWritten({ lines, picks: [0], script, judgeRuleset });
    expect(counts).toMatchObject({ bad: 0, poor: 2 });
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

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

  test('leaves out such a zone too where another block has the tap or a zone', async () => {
    const second = ['#CONDITIONAL 2.9', '#WHEN COMBO>=0', at(2, 'SG', 900), '#DEFAULT', '#ENDCONDITIONAL'];
    const play = async (common: readonly string[], first: readonly string[]) => {
      const block = ['#CONDITIONAL 2', '#WHEN COMBO>=0', ...first, '#DEFAULT', '#ENDCONDITIONAL'];
      const script = tap(2849, '16', 30);
      const lines = ['#RANK 3', '#00111:01', ...common, ...block, ...second];
      return (await playConditional({ lines, script, judgeRuleset })).counts;
    };
    const expected = await play([at(2, '16', 900)], []);
    // The note at 1 s is missed, and the press judges the tap: there is no zone to miss after it.
    expect(expected).toMatchObject({ poor: 1 });
    expect(await play([], [at(2, '16', 900)])).toEqual(expected);
    expect(await play([at(2, '16', 900)], [at(2, 'SF', 500)])).toMatchObject({ poor: expected.poor + 1 });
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

describe.each(RULESETS)('%s: a tap that several blocks put in a FREE ZONE', (judgeRuleset) => {
  type Branch = ReadonlyArray<readonly [channel: string, atMs: number]>;
  const write = (branch: Branch) => branch.map(([channel, atMs]) => at(Math.floor(atMs / 1000), channel, atMs % 1000));
  const block = (measure: number, taken: 0 | 1, when: Branch, otherwise: Branch) => [
    `#CONDITIONAL ${measure}`,
    // No play has a combo below nothing.
    `#WHEN COMBO${taken === 0 ? '>=' : '<'}0`,
    ...write(when),
    '#DEFAULT',
    ...write(otherwise),
    '#ENDCONDITIONAL',
  ];

  test.each<[string, Branch, picks: readonly [0 | 1, 0 | 1], first: readonly Branch[], second: readonly Branch[]]>([
    // Neither block alone puts the tap in a zone.
    ['is in the zone they make together', [['16', 3100]], [0, 0], [[], [['SG', 2500]]], [[['SG', 2900]], []]],
    [
      'is in the zone that ends later with the second block',
      [
        ['16', 2700],
        ['16', 3100],
      ],
      [1, 0],
      [[], [['SG', 2500]]],
      [[['SG', 3300]], []],
    ],
    [
      'leaves the zone that the second block takes away with it',
      [['16', 3950]],
      [1, 0],
      [[['SG', 3700]], [['SG', 3350]]],
      [
        [
          ['16', 2750],
          ['SF', 3950],
        ],
        [],
      ],
    ],
    [
      'is in no zone where each block takes one away',
      [['16', 3100]],
      [0, 0],
      [[], [['SF', 3000]]],
      [
        [],
        [
          ['SG', 2900],
          ['SG', 3200],
        ],
      ],
    ],
    ['comes with one block and its zone with the other', [], [0, 0], [[['SF', 3000]], []], [[['16', 3100]], []]],
    [
      'is in the one zone of two that start together',
      [['SG', 3900]],
      [0, 0],
      [[['SG', 3000]], [['SG', 3950]]],
      [
        [
          ['SF', 3800],
          ['SF', 3000],
        ],
        [
          ['SF', 3400],
          ['SF', 3800],
        ],
      ],
    ],
  ])('%s', async (_, common, picks, [firstWhen, firstDefault], [secondWhen, secondDefault]) => {
    const lines = [
      '#00111:01',
      ...write(common),
      ...block(2, picks[0], firstWhen!, firstDefault!),
      ...block(2.6, picks[1], secondWhen!, secondDefault!),
    ];
    await playAsWritten({ lines, picks, script: [], judgeRuleset, driver: 'auto' });
    for (const pressMs of [3080, 3320, 3900]) {
      const script = tap(pressMs, '16', 40);
      await playAsWritten({ lines, picks, script, judgeRuleset, driver: 'manual' });
    }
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

describe.each(RULESETS)('%s: a FREE ZONE that began before the block', (judgeRuleset) => {
  const block = (taken: readonly string[], byDefault: readonly string[]) => [
    '#CONDITIONAL 2.5',
    '#WHEN COMBO>=0',
    ...taken,
    '#DEFAULT',
    ...byDefault,
    '#ENDCONDITIONAL',
  ];
  const taps = (...times: number[]) => times.map((ms) => at(Math.floor(ms / 1000), '16', ms % 1000));
  const press = (...times: number[]) => times.flatMap((ms) => tap(ms, '16', 30));

  test.each(['manual', 'auto'] as const)(
    'keeps its end when it was over by then, and the taps after it: %s',
    async (driver) => {
      // Alone, the zone lasts a beat, a quarter of a second. The branch has an end for it, past two taps.
      const lines = ['#RANK 3', '#00111:01', '#002SG:01', ...taps(2100, 3000, 3200), ...block([at(3, 'SG', 500)], [])];
      const script = [...tap(1000, '11', 30), ...press(2100, 3000, 3200)];
      const { counts } = await playConditional({ lines, script, judgeRuleset, driver });
      const over = ['#RANK 3', '#00111:01', '#002SG:01', at(2, 'SG', 250), ...taps(2100, 3000, 3200)];
      expect(counts).toEqual((await playConditional({ lines: over, script, judgeRuleset, driver })).counts);
      expect(counts).toMatchObject({ pgreat: 4, poor: 0 });
    },
  );

  test('ends at the block when the branch has no end for it, and leaves out the tap there', async () => {
    const lines = ['#RANK 3', '#00111:01', '#002SG:01', ...taps(2400, 2500, 3000), ...block([], [at(3, 'SG', 500)])];
    const { counts } = await playConditional({ lines, script: [], judgeRuleset, driver: 'auto' });
    expect(counts).toMatchObject({ pgreat: 4, poor: 0 });
  });
});

test('a tap that went to the zone of the branch taken is judged again there, or as an older play had it', async () => {
  // The first block has the tap in a zone from 2.75 s on, whose end each branch of the second block puts elsewhere.
  const lines = [
    '#RANK 3',
    '#00111:01',
    at(2, 'SG', 750),
    '#CONDITIONAL 2',
    '#WHEN COMBO>=0',
    at(2, '16', 800),
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#CONDITIONAL 2.6',
    '#WHEN COMBO>=0',
    at(3, 'SG', 650),
    '#DEFAULT',
    at(3, 'SG', 150),
    '#ENDCONDITIONAL',
  ];
  // Pressed in the zone but past the tap: a GREAT, where a zone without a tap gives a PGREAT.
  const { counts, replay } = await playConditional({ lines, script: tap(3200, '16', 40), judgeRuleset: 'lr2' });
  expect(counts).toMatchObject({ pgreat: 0, great: 1 });
  expect(simulateReplay(replay, { ruleset: 'lr2' }).judge).toMatchObject({ pgreat: 0, great: 1 });
  // The tags tell the rest of what the blocks did.
  expect(replay.chart.arrangedNotes).toEqual({ removed: [], added: [], changesRecorded: true });

  // An older play left the tap with the zone it was in at the start, and its replay does not tell of the blocks.
  delete replay.chart.arrangedNotes;
  expect(simulateReplay(replay, { ruleset: 'lr2' }).judge).toMatchObject({ pgreat: 1, great: 0 });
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

import { describe, expect, test } from 'vite-plus/test';
import { resolveChart } from '@be-music/chart-model';
import { parseBMS, parseBmson } from '@be-music/chart-parser/core';
import { playAsWritten, playConditional, readAudioCalls, writeOutBranches } from './characterization/conditional.ts';
import { command, observePlay, tap, type ScriptStep } from './characterization/harness.ts';
import { arrangeChartLanes } from '../lane-arrangement.ts';
import type { TimedPlayableNote } from '../playable-notes.ts';
import { isReplayNotePlayed } from '../replay/conditional-blocks.ts';
import { simulateReplay } from '../replay/index.ts';
import { preparePlaybackChart } from './bootstrap.ts';
import { endBehindHead } from './conditional-play.ts';
import { resolvePlayChart } from './play-chart.ts';

/*
 * Notes outside a `#CONDITIONAL` block that its branches change: at BPM 240 a measure lasts one second, and the block is
 * at measure 2. The play has to be that of the chart written without blocks, with the lines of the branch taken: a lane
 * holds one note at a position, and a long note ends at the next end object of its lane.
 */

const RULESETS = ['lr2', 'beatoraja'] as const;
const NONE = { pgreat: 0, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 };
/** Holds under the first condition, and not under the second. */
const TAKEN = 'COMBO>=0';
const NOT_TAKEN = 'COMBO>=99';

const block = (condition: string, when: readonly string[], fallback: readonly string[], measure = 2) => [
  `#CONDITIONAL ${measure}`,
  `#WHEN ${condition}`,
  ...when,
  '#DEFAULT',
  ...fallback,
  '#ENDCONDITIONAL',
];

describe.each(RULESETS)('a long note begun before a block under %s', (judgeRuleset) => {
  const last = tap(5000, '12');
  const forms = [
    ['5x objects', '#LNTYPE 1', '#00151:01', '#00251:0001', '#00351:0001'],
    ['#LNOBJ', '#LNOBJ 02', '#00111:01', '#00211:0002', '#00311:0002'],
  ] as const;

  describe.each(forms)('written as %s', (_name, header, head, near, far) => {
    test.each([
      ['a nearer end', TAKEN, near, far, 0, 2500],
      ['a farther end', TAKEN, far, near, 0, 3500],
      ['the end of #DEFAULT', NOT_TAKEN, near, far, 1, 3500],
    ] as const)('ends where the branch taken has %s', async (_case, condition, when, fallback, pick, endMs) => {
      const lines = [header, head, ...block(condition, [when], [fallback]), '#00512:01'];
      for (const mode of [1, 2, 3]) {
        const script = [...tap(1000, '11', endMs - 1000 + (mode === 1 ? 20 : 0)), ...last];
        const request = { lines: [`#LNMODE ${mode}`, ...lines], picks: [pick], judgeRuleset };
        const { counts, replay } = await playAsWritten({ ...request, script });
        expect(counts).toEqual({ ...NONE, pgreat: mode === 1 ? 2 : 3 });
        // The replay keeps the tail of the default branch, which its fingerprint holds, beside the one played.
        const long = replay.chart.notes.filter((note) => note.type === 'long');
        const defaultEndMs = condition === TAKEN ? 6000 - endMs : endMs;
        expect(long).toEqual([expect.objectContaining({ timeUs: 1_000_000, endTimeUs: defaultEndMs * 1000 })]);
        expect(long[0]!.playedEndTimeUs).toBe(condition === TAKEN ? endMs * 1000 : undefined);
        const { summary } = await playAsWritten({ ...request, script: [], driver: 'auto' });
        expect(summary.poor).toBe(0);
      }
    });

    test('is let go too early where the branch taken ends it later', async () => {
      const lines = [header, head, ...block(TAKEN, [far], [near]), '#00512:01'];
      const { counts } = await playAsWritten({
        lines,
        picks: [0],
        judgeRuleset,
        script: [...tap(1000, '11', 1500), ...last],
      });
      expect(counts.pgreat).toBe(1);
      expect(counts.bad + counts.poor).toBe(1);
    });
  });

  test('ends at the block where the branch taken has no end for it', async () => {
    const lines = ['#LNTYPE 1', '#00151:01', ...block(TAKEN, ['#00213:0001'], ['#00351:01']), '#00512:01'];
    const script = [...tap(1000, '11', 1100), ...tap(2500, '13'), ...last];
    const { counts, replay } = await playConditional({ lines: ['#RANK 3', ...lines], script, judgeRuleset });
    expect(counts).toEqual({ ...NONE, pgreat: 3 });
    expect(replay.chart.notes.find((note) => note.type === 'long')?.playedEndTimeUs).toBe(2_000_000);
  });

  test('ends where the branch taken has it, on the clock of that branch', async () => {
    // The branch halves the tempo: its end, half a measure behind the block, is a second behind it.
    const lines = [
      '#LNTYPE 1',
      '#BPM01 120',
      '#00151:01',
      ...block(TAKEN, ['#00208:01', '#00251:0001'], ['#00351:01']),
      '#00512:01',
    ];
    const script = [...tap(1000, '11', 2020), ...tap(8000, '12')];
    const { counts } = await playAsWritten({ lines, picks: [0], judgeRuleset, script });
    expect(counts).toEqual({ ...NONE, pgreat: 2 });
  });

  test('ends where the branch taken has it after a press ahead of the block it begins at', async () => {
    for (const mode of [1, 2, 3]) {
      const lines = [
        `#LNMODE ${mode}`,
        '#LNTYPE 1',
        '#00251:01',
        ...block(TAKEN, ['#00251:0001'], ['#00351:01']),
        '#00512:01',
      ];
      const script = [...tap(1985, '11', mode === 1 ? 535 : 515), ...last];
      const { counts } = await playConditional({ lines: ['#RANK 3', ...lines], judgeRuleset, script });
      expect(counts).toEqual({ ...NONE, pgreat: mode === 1 ? 2 : 3 });
    }
  });

  test('ends for each player of a two-player play where their own branch has it', async () => {
    // The 1P player hits the first note and takes the branch; the 2P player misses it and stays on #DEFAULT.
    for (const [condition, own, other] of [
      ['COMBO>=1', 2500, 3500],
      ['COMBO==0', 3500, 2500],
    ] as const) {
      const lines = [
        '#LNTYPE 1',
        '#00112:01',
        '#00151:0001',
        ...block(condition, ['#00251:0001'], ['#00351:0001']),
        '#00512:01',
      ];
      const script = [
        ...tap(1000, '12'),
        ...tap(1500, '11', own - 1480),
        ...tap(1500, '21', other - 1480),
        ...tap(5000, ['12', '22']),
      ].sort((left, right) => left.atMs - right.atMs);
      const { summary, replay } = await playConditional({
        lines: ['#RANK 3', ...lines],
        script,
        judgeRuleset,
        options: { battleMode: 'TWO-PLAYER' },
      });
      expect(summary).toMatchObject({ perfect: 3, poor: 0, bad: 0 });
      expect(summary.secondPlayer).toMatchObject({ perfect: 2, poor: 1, bad: 0 });
      const second = simulateReplay(replay, { ruleset: judgeRuleset, player: 2 });
      expect(second.judge).toMatchObject({ pgreat: 2, poor: 1, bad: 0 });
    }
  });

  test('ends where a later block has it when its own block was taken before', async () => {
    const lines = [
      '#LNTYPE 1',
      ...block(TAKEN, ['#00251:01'], ['#00253:01']),
      ...block(TAKEN, ['#00351:0001'], ['#00451:01', '#00453:01'], 3),
      '#00512:01',
    ];
    const script = [...tap(2000, '11', 1520), ...last];
    const { counts } = await playAsWritten({ lines, picks: [0, 0], judgeRuleset, script });
    expect(counts).toEqual({ ...NONE, pgreat: 2 });
  });

  test('goes back to the end of #DEFAULT when a seek takes the block again', async () => {
    const lines = ['#LNTYPE 1', '#00151:01', ...block('COMBO==0', ['#00251:0001'], ['#00351:01']), '#00512:01'];
    const { chart, conditionalChart } = resolvePlayChart(
      parseBMS(['#BPM 240', '#RANK 3', '#WAV01 a.wav', ...lines].join('\n')),
      { conditionalBranches: true },
    );
    const script: ScriptStep[] = [...tap(1000, '11', 1520), command(4000, { kind: 'seek', seconds: 0.5 })];
    const { summary } = await observePlay({
      driver: 'auto',
      chart,
      options: { conditionalChart, judgeRuleset },
      script,
    });
    expect(summary).toMatchObject({ poor: 0, bad: 0 });
  });
});

describe.each(RULESETS)('a note at the place of a note of a branch under %s', (judgeRuleset) => {
  const last = tap(5000, '12');
  const picks = [
    ['the branch taken', TAKEN, 0],
    ['#DEFAULT', NOT_TAKEN, 1],
  ] as const;

  describe.each(picks)('with %s in play', (_name, condition, pick) => {
    test.each([
      ['a #WHEN note', ['#00211:02'], ['#00213:02']],
      ['a #DEFAULT note', ['#00213:02'], ['#00211:02']],
      ['a note of both', ['#00211:02'], ['#00211:0202']],
      ['nothing of the other branch', [], ['#00211:02']],
    ] as const)('is one note with %s there', async (_case, when, fallback) => {
      const notes = [...(pick === 0 ? when : fallback)];
      const script = [...tap(2000, '11'), ...(notes.includes('#00213:02') ? tap(2000, '13') : [])];
      if (notes.includes('#00211:0202')) script.push(...tap(2500, '11'));
      const count = script.length / 2 + 1;
      // The line of the shared note comes before the block, or after it, and then replaces that of the branch.
      for (const lines of [
        ['#00211:01', ...block(condition, when, fallback), '#00512:01'],
        [...block(condition, when, fallback), '#00211:01', '#00512:01'],
      ]) {
        const request = { lines, picks: [pick], judgeRuleset };
        const { counts } = await playAsWritten({ ...request, script: [...script, ...last] });
        expect(counts).toEqual({ ...NONE, pgreat: count });
        await playAsWritten({ ...request, script: [], driver: 'auto' });
      }
    });

    test('gives way to a long note of a branch', async () => {
      const lines = ['#LNTYPE 1', '#00211:01', ...block(condition, ['#00251:0202'], ['#00213:01']), '#00512:01'];
      const script = [...tap(2000, '11', pick === 0 ? 520 : 50), ...(pick === 1 ? tap(2000, '13') : []), ...last];
      const { counts } = await playAsWritten({ lines, picks: [pick], judgeRuleset, script });
      expect(counts).toEqual({ ...NONE, pgreat: pick === 0 ? 2 : 3 });
      await playAsWritten({ lines, picks: [pick], judgeRuleset, script: [], driver: 'auto' });
    });

    test('is a tap or a long note as the branch has an end for it', async () => {
      const lines = ['#LNOBJ 02', '#00211:01', ...block(condition, ['#00211:0002'], ['#00213:01']), '#00512:01'];
      const script = [...tap(2000, '11', pick === 0 ? 520 : 50), ...(pick === 1 ? tap(2000, '13') : []), ...last];
      const { counts } = await playAsWritten({ lines, picks: [pick], judgeRuleset, script });
      expect(counts).toEqual({ ...NONE, pgreat: pick === 0 ? 2 : 3 });
    });

    test('ends a long note of a branch', async () => {
      // The shared object ends the branch's long note, and is a note of its own without it.
      const lines = ['#LNTYPE 1', ...block(condition, ['#00251:02'], ['#00213:01']), '#00351:01', '#00512:01'];
      const script = [...(pick === 0 ? tap(2000, '11', 1020) : [...tap(2000, '13'), ...tap(3000, '11')]), ...last];
      const { counts } = await playAsWritten({ lines, picks: [pick], judgeRuleset, script });
      expect(counts).toEqual({ ...NONE, pgreat: pick === 0 ? 2 : 3 });
      await playAsWritten({ lines, picks: [pick], judgeRuleset, script: [], driver: 'auto' });
    });
  });

  test('is hit once by a press before the block, and sounds once', async () => {
    // The press sounds the note in play then, so the background does not sound it again.
    const lines = ['#RANK 3', '#00211:01', ...block(TAKEN, ['#00211:02'], ['#00213:02']), '#00512:01'];
    const script = [...tap(1985, '11', 40), ...last];
    const { counts, audio } = await playConditional({ lines, judgeRuleset, script });
    expect(counts).toEqual({ ...NONE, pgreat: 2 });
    expect(readAudioCalls(audio, /11:/u)).toHaveLength(1);
  });

  test('is one note where two blocks have a note', async () => {
    const at = (value: string, key: string) => block(TAKEN, [`#0021${key}:${value}`], []);
    for (const lines of [
      [...at('01', '1'), ...at('02', '1'), '#00512:01'],
      [...at('02', '1'), ...at('01', '1'), '#00512:01'],
      ['#00211:01', ...at('02', '1'), ...at('02', '1'), '#00512:01'],
    ]) {
      const { counts } = await playAsWritten({
        lines,
        picks: [0, 0],
        judgeRuleset,
        script: [...tap(2000, '11'), ...last],
      });
      expect(counts).toEqual({ ...NONE, pgreat: 2 });
    }
  });

  test('ends a long note, or stands alone, as two blocks at a distance leave it', async () => {
    // The end object at measure 4 ties to the last object ahead of it: that of the second block, or the first one's.
    const lines = [
      '#LNOBJ 02',
      ...block(TAKEN, ['#00211:0002'], ['#00213:01']),
      ...block(TAKEN, ['#00313:01'], ['#00311:01'], 3),
      '#00211:01',
      '#00411:02',
      '#00512:01',
    ];
    const script = [...tap(2000, '11', 520), ...tap(3000, '13'), ...tap(4000, '11'), ...last];
    const { counts } = await playAsWritten({ lines, picks: [0, 0], judgeRuleset, script });
    expect(counts).toEqual({ ...NONE, pgreat: 4 });
  });

  const LONG = '#00351:01000100';
  const INSIDE = '#00311:00010000';
  test.each([
    ['a note of the branch taken inside a long note outside', [LONG, ...block(TAKEN, [INSIDE], [], 3)], 0, true],
    ['a note outside inside a long note of the branch taken', [INSIDE, ...block(TAKEN, [LONG], [], 3)], 0, true],
    ['a note outside inside a long note of #DEFAULT', [INSIDE, ...block(NOT_TAKEN, [], [LONG], 3)], 1, true],
    ['no note outside where only the other branch has a long note', [INSIDE, ...block(TAKEN, [], [LONG], 3)], 0, false],
  ] as const)('leaves out %s', async (_case, lines, pick, isCovered) => {
    const press = isCovered ? tap(3000, '11', 520) : tap(3250, '11');
    const { counts } = await playAsWritten({
      lines: ['#LNTYPE 1', ...lines, '#00512:01'],
      picks: [pick],
      judgeRuleset,
      script: [...press, ...last],
    });
    expect(counts).toEqual({ ...NONE, pgreat: 2 });
  });

  test('brings a long note back with the one before it, and leaves out what that covers', async () => {
    // Under #DEFAULT a long note ends where the one outside the blocks starts, so the lane is free for the first note of
    // the second block. The branch taken has no such note.
    const lines = [
      '#LNTYPE 1',
      '#00251:0000020000000000',
      '#00351:0201000000000000',
      ...block(TAKEN, [], ['#00251:0001010000000000']),
      ...block(TAKEN, ['#00311:0200000100000100'], [], 3),
      '#00512:01',
    ];
    const taps = [3125, 3375, 3750].flatMap((atMs) => tap(atMs, '11'));
    const script = [...tap(2250, '11', 755), ...taps, ...last];
    const { counts } = await playAsWritten({ lines, picks: [0, 0], judgeRuleset, script });
    expect(counts).toEqual({ ...NONE, pgreat: 5 });
  });

  test('stays a note under the end object of a block on a later line, which ends no note of another', async () => {
    const lines = [
      '#LNMODE 2',
      '#LNOBJ 02',
      '#00411:01',
      ...block(TAKEN, ['#00411:02'], []),
      ...block(TAKEN, ['#00311:01'], [], 3),
      '#00512:01',
    ];
    const script = [...tap(3000, '11'), ...tap(4000, '11'), ...last];
    const { counts } = await playAsWritten({ lines, picks: [0, 0], judgeRuleset, script });
    expect(counts).toEqual({ ...NONE, pgreat: 3 });
  });

  test('is under the long note that the end object of a block on an earlier line ends', async () => {
    const lines = [
      '#LNMODE 2',
      '#LNOBJ 02',
      ...block(TAKEN, ['#00411:02'], []),
      ...block(TAKEN, ['#00311:01'], [], 3),
      '#00411:01',
      '#00512:01',
    ];
    const script = [...tap(3000, '11', 1000), ...last];
    const { counts } = await playAsWritten({ lines, picks: [0, 0], judgeRuleset, script });
    expect(counts).toEqual({ ...NONE, pgreat: 3 });
  });

  test('leaves the objects of a later block to pair as they do without the blocks', async () => {
    // Alone, the object of the second block ends the long note begun outside the blocks. The first block ends it before.
    const lines = (first: readonly string[], shared: readonly string[]) => [
      '#LNTYPE 1',
      ...block(TAKEN, first, []),
      ...block(TAKEN, ['#00451:00000100'], [], 4),
      ...shared,
      '#00512:01',
    ];
    const replaced = await playAsWritten({
      lines: lines(['#00351:01'], ['#00251:01']),
      picks: [0, 0],
      judgeRuleset,
      script: [...tap(2000, '11', 1020), ...tap(4500, '11'), ...last],
    });
    expect(replaced.counts).toEqual({ ...NONE, pgreat: 3 });
    // An object where a long note just ended begins the next one, which ends at the third object outside the blocks. The
    // lane is still held where it starts, so it is not played, and the object of the second block stands alone.
    const begun = await playAsWritten({
      lines: lines(['#00351:02'], ['#00251:01', '#00351:0101']),
      picks: [0, 0],
      judgeRuleset,
      script: [...tap(2000, '11', 980), ...tap(3010, '11', 510), ...tap(4500, '11'), ...last],
    });
    expect(begun.counts).toEqual({ ...NONE, pgreat: 3 });
  });

  test('is a short note of its own beside a 5x object of a block, whose later objects then change their part', async () => {
    const { counts } = await playAsWritten({
      lines: [
        '#LNTYPE 1',
        '#00251:01',
        '#00351:0001',
        ...block(TAKEN, ['#00251:0202'], []),
        ...block(TAKEN, ['#00351:01'], [], 3),
        '#00512:01',
      ],
      picks: [0, 0],
      judgeRuleset,
      script: [...tap(2000, '11'), ...tap(2500, '11', 520), ...tap(3500, '11'), ...last],
    });
    expect(counts).toEqual({ ...NONE, pgreat: 4 });
  });

  test('is one mine with a mine of the branch at its place, as written out', async () => {
    const lines = ['#LNTYPE 1', '#00151:01', '#002D2:0Z', ...block(TAKEN, ['#002D2:0Z', '#00251:01'], ['#00351:01'])];
    const script = [...tap(1000, '11', 1020), ...tap(1900, '12', 200), ...last];
    const { summary, replay } = await playConditional({
      lines: ['#RANK 3', ...lines, '#00512:01'],
      judgeRuleset,
      script,
    });
    const written = await playConditional({
      lines: writeOutBranches(['#RANK 3', ...lines, '#00512:01'], [0]),
      judgeRuleset,
      script,
    });
    expect(summary).toMatchObject({ gauge: written.summary.gauge });
    const mines = replay.chart.notes.filter(({ type }) => type === 'mine');
    expect(mines.filter((mine) => isReplayNotePlayed(mine, replay.chart.conditionalBlocks))).toHaveLength(1);
  });

  test.each([
    ['note', '#00212:01', '#002D2:0Z'],
    ['long note', '#00252:0101', '#002D2:000Z0000'],
  ] as const)('is a mine only where the branch taken has no %s at its place', async (_name, taken, mine) => {
    for (const [condition, mines] of [
      [TAKEN, 0],
      [NOT_TAKEN, 1],
    ] as const) {
      const lines = [
        '#RANK 3',
        '#LNTYPE 1',
        '#00111:01',
        mine,
        ...block(condition, [taken], ['#00313:01']),
        '#00512:01',
      ];
      const { replay } = await playConditional({ lines, judgeRuleset, script: [...tap(1000, '11'), ...last] });
      const written = replay.chart.notes.filter(({ type }) => type === 'mine');
      const played = written.filter((note) => isReplayNotePlayed(note, replay.chart.conditionalBlocks));
      expect(played, condition).toHaveLength(mines);
    }
  });

  test('is one note where a nested block has a note', async () => {
    const inner = (condition: string) => block(condition, ['#00311:02'], ['#00313:02'], 3);
    for (const [outer, nested, script] of [
      [TAKEN, TAKEN, tap(3000, '11')],
      [TAKEN, NOT_TAKEN, [...tap(3000, '11'), ...tap(3000, '13')]],
      [NOT_TAKEN, TAKEN, tap(3000, '11')],
    ] as const) {
      const lines = ['#00311:01', '#CONDITIONAL 2', `#WHEN ${outer}`, ...inner(nested), '#DEFAULT', '#ENDCONDITIONAL'];
      const request = { lines: ['#RANK 3', ...lines, '#00512:01'], judgeRuleset };
      const { counts } = await playConditional({ ...request, script: [...script, ...last] });
      expect(counts).toEqual({ ...NONE, pgreat: script.length / 2 + 1 });
    }
  });

  test('is one note for each player of a two-player play', async () => {
    const lines = ['#00111:01', '#00211:01', ...block('COMBO>=1', ['#00211:02'], ['#00213:02']), '#00512:01'];
    // The 1P player hits the first note and takes the branch; the 2P player misses it.
    const script = [...tap(1000, '11'), ...tap(2000, ['11', '21', '23']), ...tap(5000, ['12', '22'])];
    const { summary } = await playConditional({
      lines: ['#RANK 3', ...lines],
      script,
      judgeRuleset,
      options: { battleMode: 'TWO-PLAYER' },
    });
    expect(summary).toMatchObject({ perfect: 3, poor: 0, emptyPoor: 0 });
    expect(summary.secondPlayer).toMatchObject({ perfect: 3, poor: 1, emptyPoor: 0 });
  });

  test('is one note whatever lane an arrangement gives it', async () => {
    const lines = ['#00211:01', ...block(TAKEN, ['#00211:02'], ['#00213:02']), '#00512:01'];
    const source = parseBMS(['#BPM 240', '#RANK 3', '#WAV01 a.wav', '#WAV02 b.wav', ...lines].join('\n'));
    const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
    for (const random1P of ['MIRROR', 'RANDOM', 'S-RANDOM'] as const) {
      const preparedChart = preparePlaybackChart(resolveChart(chart), { conditionalChart, judgeRuleset });
      arrangeChartLanes(preparedChart, { selection: { random1P }, randomSeed1P: '1234', random: () => 0.5 });
      const { summary } = await observePlay({
        driver: 'auto',
        chart,
        options: { conditionalChart, judgeRuleset, preparedChart },
        script: [],
      });
      expect(summary).toMatchObject({ perfect: 2, poor: 0 });
      expect(summary?.playedNoteCount).toBe(2);
    }
  });
});

test('a bmson note of a branch sounds with the note it is layered on', async () => {
  const measure = 960;
  const channel = (name: string, x: number, y: number) => ({ name, notes: [{ x, y, l: 0, c: false }] });
  const document = {
    version: '1.0.0',
    info: { title: 't', init_bpm: 240, resolution: 240, mode_hint: 'beat-7k', judge_rank: 100, total: 100 },
    lines: [0, 1, 2, 3, 4, 5].map((index) => ({ y: index * measure })),
    sound_channels: [channel('a.wav', 1, 2 * measure), channel('b.wav', 2, 4 * measure)],
    conditional_blocks: [
      {
        y: 2 * measure,
        branches: [
          { when: 'COMBO>=0', sound_channels: [channel('c.wav', 1, 2 * measure)] },
          { default: true, sound_channels: [channel('d.wav', 3, 2 * measure)] },
        ],
      },
    ],
  };
  const { chart, conditionalChart } = resolvePlayChart(parseBmson(JSON.stringify(document)), {
    conditionalBranches: true,
  });
  const { summary, audio } = await observePlay({
    driver: 'manual',
    chart,
    options: { conditionalChart, judgeRuleset: 'lr2' },
    script: [...tap(2000, '11'), ...tap(4000, '12')],
  });
  expect(summary).toMatchObject({ perfect: 2, poor: 0, emptyPoor: 0 });
  expect(readAudioCalls(audio, /11:/u)).toHaveLength(2);
});

test('a long note whose tail a block brings to its head is a tap, or a long note still once its head was judged', () => {
  const note = { seconds: 2.0000004 } as TimedPlayableNote;
  expect(endBehindHead(note, 2.5, false)).toBe(2.5);
  expect(endBehindHead(note, 2.5, true)).toBe(2.5);
  // In the microsecond of the head, and before it.
  for (const end of [2.00000049, 1.5]) {
    expect(endBehindHead(note, end, false)).toBe(note.seconds);
    expect(endBehindHead(note, end, true)).toBeCloseTo(note.seconds + 1e-6, 9);
  }
});

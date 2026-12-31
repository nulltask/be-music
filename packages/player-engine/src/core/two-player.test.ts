import { recordPlayFromSummary } from '../records/best-record.ts';
import { resolveRulesetResultLamp } from '../replay/result-lamp.ts';
import { isReplayNotePlayed, parseReplay, serializeReplay } from '../replay/format.ts';
import { simulateReplay } from '../replay/simulate.ts';
import { describe, expect, test } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser';
import type { TimedPlayableNote } from '../playable-notes.ts';
import type { PreparedPlaybackChartData } from './bootstrap.ts';
import { command, observePlay, tap, type PlayObservation, type ScriptStep } from './characterization/harness.ts';
import type { PlayerOptions } from './engine-types.ts';
import { resolvePlayChart } from './play-chart.ts';
import { selectPlaybackChartSide } from './two-player.ts';

// 120 BPM: the notes on key 1 are at 0.5 s and 1.0 s.
const chart = (): ReturnType<typeof parseBMS> =>
  parseBMS('#PLAYER 1\n#BPM 120\n#TOTAL 200\n#WAV01 a.wav\n#00011:00010100');

test.each(['lr2', 'beatoraja', 'dx', 'plugout'] as const)(
  '%s: two players judge their own side with their own score, combo and gauge',
  async (ruleset) => {
    const play = await observePlay({
      driver: 'manual',
      chart: chart(),
      script: [
        { atMs: 500, down: ['11'] },
        { atMs: 550, up: ['11'] },
        { atMs: 1000, down: ['21'] },
        { atMs: 1050, up: ['21'] },
      ],
      options: { judgeRuleset: ruleset, battleMode: 'TWO-PLAYER', gauge: 'HARD', gauge2P: 'EASY' },
    });
    expect(play.outcome).toBe('completed');
    const first = play.summary!;
    const second = first.secondPlayer!;
    expect([first.total, first.perfect, first.poor, first.maxCombo]).toEqual([2, 1, 1, 1]);
    expect([second.total, second.perfect, second.poor, second.maxCombo]).toEqual([2, 1, 1, 1]);
    expect(first.gauge?.type).not.toBe(second.gauge?.type);
    const replay = play.replay!;
    expect(play.simulated?.[ruleset]?.noteCount).toBe(first.total);
    expect(simulateReplay(replay, { ruleset, player: 2 }).noteCount).toBe(second.total);
    expect(replay.play).toMatchObject({ battle: { mode: 'TWO-PLAYER' }, gauge: { p2: 'EASY' } });
    expect(replay.results?.secondPlayer).toMatchObject({ judge: { pgreat: 1, poor: 1 } });
    expect(replay.inputs.map((input) => input.channels.join(','))).toEqual(['11', '11', '21', '21']);

    // The replay plays both players again.
    const replayed = await observePlay({
      driver: 'manual',
      chart: chart(),
      options: {
        judgeRuleset: ruleset,
        battleMode: 'TWO-PLAYER',
        gauge: 'HARD',
        gauge2P: 'EASY',
        replayInputs: replay.inputs,
        replayInputSources: replay.play.inputSources,
      },
    });
    expect(replayed.summary?.perfect).toBe(1);
    expect(replayed.summary?.secondPlayer?.perfect).toBe(1);
  },
);

// Eight notes 500 ms apart, both players hitting every one. An extra press 150 ms after the second note is past BAD but
// inside empty POOR, which breaks the combo in beatoraja's 5-key mode and not under LR2.
test.each([
  ['beatoraja', '2P', ['MAX', undefined], ['NORMAL', false]],
  ['beatoraja', '1P', ['NORMAL', false], ['MAX', undefined]],
  ['lr2', '2P', ['FULL_COMBO', undefined], ['FULL_COMBO', undefined]],
] as const)(
  '%s: an empty POOR of the %s player decides that player alone out of a full combo',
  async (judgeRuleset, extraSide, first, second) => {
    const notesAtMs = Array.from({ length: 8 }, (_, index) => 500 + index * 500);
    const extraAtMs = notesAtMs[1]! + 150;
    const extraLane = extraSide === '2P' ? '21' : '11';
    const play = await observePlay({
      driver: 'manual',
      chart: parseBMS('#PLAYER 1\n#BPM 120\n#TOTAL 300\n#WAV01 a.wav\n#00011:00010101\n#00111:01010101\n#00211:01'),
      script: [
        ...notesAtMs.flatMap((atMs) => [
          { atMs, down: ['11', '21'] },
          { atMs: atMs + 60, up: ['11', '21'] },
        ]),
        { atMs: extraAtMs, down: [extraLane] },
        { atMs: extraAtMs + 60, up: [extraLane] },
      ].sort((left, right) => left.atMs - right.atMs),
      options: { judgeRuleset, battleMode: 'TWO-PLAYER' },
    });
    expect(play.outcome).toBe('completed');
    const replay = play.replay!;
    const players = [
      { player: 1, summary: play.summary!, native: replay.results!.native!, expected: first },
      { player: 2, summary: play.summary!.secondPlayer!, native: replay.results!.secondPlayer!, expected: second },
    ] as const;
    for (const { player, summary, native, expected } of players) {
      const [lamp, fullCombo] = expected;
      const emptyPoor = extraSide === `${player}P` ? 1 : 0;
      expect(summary).toMatchObject({ total: 8, perfect: 8, bad: 0, poor: 0, emptyPoor });
      expect(summary.fullCombo).toBe(fullCombo);
      expect(recordPlayFromSummary(summary, native.maxCombo, judgeRuleset).lamp).toBe(lamp);
      // The recorded result and the replay judged again give the live play's verdict.
      const simulated = simulateReplay(replay, { ruleset: judgeRuleset, player });
      for (const result of [native, simulated]) {
        expect(result.fullCombo).toBe(fullCombo);
        expect(resolveRulesetResultLamp(result, judgeRuleset)).toBe(lamp);
      }
    }
  },
);

test.each([
  // Two notes 125 ms apart with one press between them: the algorithm picks which one it hits.
  ['the judge algorithm', { judgeRuleset: 'beatoraja', judgeAlgorithm: 'lowest' }, '0101' + '00'.repeat(14), 2090],
  ['LR2 GAMBOL', { judgeRuleset: 'lr2', lr2Gambol: 2 }, '01000000', 2012],
  [
    'CUSTOM JUDGE',
    {
      judgeRuleset: 'beatoraja',
      customJudge: {
        keyPerfectGreat: 25,
        keyGreat: 25,
        keyGood: 25,
        scratchPerfectGreat: 25,
        scratchGreat: 25,
        scratchGood: 25,
        longNoteMargin: 100,
      },
    },
    '01000000',
    2015,
  ],
] as const satisfies readonly (readonly [string, PlayerOptions, string, number])[])(
  '%s judges both players alike, live and in the replay',
  async (_name, options, cells, pressMs) => {
    // Both players get the same notes and the same presses.
    const json = parseBMS(['#BPM 120', '#WAV01 a.wav', `#00111:${cells}`, `#00121:${cells}`].join('\n'));
    const play = (extra: PlayerOptions) =>
      observePlay({ driver: 'manual', chart: json, script: tap(pressMs, ['11', '21'], 40), options: extra });
    const { summary, replay } = await play({ ...options, battleMode: 'TWO-PLAYER' });
    const { secondPlayer, ...first } = summary!;
    const read = ({ perfect, great, good, bad }: Pick<typeof first, 'perfect' | 'great' | 'good' | 'bad'>) => ({
      pgreat: perfect,
      great,
      good,
      bad,
    });
    expect(read(secondPlayer!)).toEqual(read(first));
    const parsed = parseReplay(serializeReplay(replay!));
    for (const player of [1, 2] as const) {
      expect(simulateReplay(parsed, { ruleset: options.judgeRuleset, player }).judge).toMatchObject(read(first));
    }
    // The option tells on this press: without it both players get another judgment.
    const plain = await play({ judgeRuleset: options.judgeRuleset, battleMode: 'TWO-PLAYER' });
    expect(read(plain.summary!)).not.toEqual(read(first));
  },
);

test('beatoraja two-player play builds LR2 BATTLE and judges each player with beatoraja windows and gauges', async () => {
  const play = await observePlay({
    driver: 'auto',
    chart: chart(),
    options: { judgeRuleset: 'beatoraja', battleMode: 'TWO-PLAYER', gauge: 'HARD', gauge2P: 'ASSIST-EASY' },
  });
  expect(play.outcome).toBe('completed');
  expect(play.summary?.secondPlayer?.total).toBe(2);
  expect(play.summary?.secondPlayer?.gauge?.type).toBe('ASSIST-EASY');
  expect(play.replay?.play).toMatchObject({ rules: { ruleset: 'beatoraja' }, battle: { mode: 'TWO-PLAYER' } });
});

test('LR2 BATTLE on a double-play chart gives each player one side (COUPLE)', async () => {
  const play = await observePlay({
    driver: 'auto',
    chart: parseBMS('#PLAYER 3\n#BPM 120\n#00111:0101\n#00121:01'),
    options: { judgeRuleset: 'lr2', battleMode: 'TWO-PLAYER' },
  });
  expect(play.outcome).toBe('completed');
  expect(play.summary?.total).toBe(2);
  expect(play.summary?.secondPlayer?.total).toBe(1);
});

describe('a #CONDITIONAL block in a two-player play', () => {
  type Replay = NonNullable<PlayObservation['replay']>;
  // 240 BPM: one measure a second. The block at 2 s swaps the note on key 2 for one on key 3.
  const source = (branch: readonly string[] = [], when = 'COMBO>=1') =>
    parseBMS(
      [
        '#PLAYER 1',
        '#BPM 240',
        '#TOTAL 200',
        '#BPM01 480',
        '#00111:01',
        '#CONDITIONAL 2',
        `#WHEN ${when}`,
        ...branch,
        '#00313:01',
        '#DEFAULT',
        '#00312:01',
        '#ENDCONDITIONAL',
        '#00414:01',
      ].join('\n'),
    );
  const play = (
    script: ScriptStep[],
    options: PlayerOptions = {},
    driver: 'manual' | 'auto' = 'manual',
    lines = source(),
  ) => {
    const { chart, conditionalChart } = resolvePlayChart(lines, { conditionalBranches: true });
    return observePlay({
      driver,
      chart,
      script,
      options: {
        judgeRuleset: 'lr2',
        battleMode: 'TWO-PLAYER',
        ...(conditionalChart ? { conditionalChart } : {}),
        ...options,
      },
    });
  };
  const results = ({ summary }: PlayObservation) =>
    [summary!, summary!.secondPlayer!].map(({ total, perfect, poor, emptyPoor }) => ({
      total,
      perfect,
      poor,
      emptyPoor,
    }));
  const rejudged = (replay: Replay) =>
    ([1, 2] as const).map((player) => {
      const { noteCount, judge } = simulateReplay(replay, { ruleset: 'lr2', player });
      return { total: noteCount, perfect: judge.pgreat, poor: judge.poor, emptyPoor: judge.emptyPoor };
    });
  const viewOptions = (replay: Replay): PlayerOptions => ({
    replayInputs: replay.inputs,
    replayInputSources: replay.play.inputSources,
    conditionalSelections: replay.chart.conditionalBlocks!.map(({ branch }) => branch),
    conditionalSelections2P: replay.chart.conditionalBlocks!.map(({ secondPlayer }) => secondPlayer?.branch),
  });
  const clean = { total: 3, perfect: 3, poor: 0, emptyPoor: 0 };
  /** Both players' `expected` results in the play, judged again, played back, and sought past the block and back. */
  const expectEverywhere = async (played: PlayObservation, expected: object[], lines = source()) => {
    expect(results(played)).toEqual(expected);
    expect(rejudged(played.replay!)).toEqual(expected);
    const options = viewOptions(played.replay!);
    expect(results(await play([], options, 'manual', lines))).toEqual(expected);
    for (const [atMs, seconds] of [
      [300, 3.5],
      [2700, 1.5],
    ] as const)
      expect(results(await play([command(atMs, { kind: 'seek', seconds })], options, 'manual', lines))).toEqual(
        expected,
      );
  };

  test('switches the notes of both players', async () => {
    const both = [...tap(1000, ['11', '21']), ...tap(3000, ['13', '23']), ...tap(4000, ['14', '24'])];
    const played = await play(both);
    expect(results(played)).toEqual([clean, clean]);
    expect(rejudged(played.replay!)).toEqual([clean, clean]);

    const viewed = await play([], viewOptions(played.replay!));
    expect(results(viewed)).toEqual([clean, clean]);
    for (const [atMs, seconds] of [
      [300, 3.5],
      [3500, 1.5],
    ] as const) {
      const sought = await play([command(atMs, { kind: 'seek', seconds })], viewOptions(played.replay!));
      expect(results(sought)).toEqual([clean, clean]);
    }
    expect(results(await play([], {}, 'auto'))).toEqual([clean, clean]);
    expect(results(await play([command(300, { kind: 'seek', seconds: 3.5 })], {}, 'auto'))).toEqual([clean, clean]);
  });

  test('gives each player the branch of their own values, whichever player reaches the block first', async () => {
    // Only the 2P player has a combo; their press is the first input past the block.
    const second = await play([...tap(1000, '21'), ...tap(3000, '23'), ...tap(4000, '24')]);
    expect(second.replay!.chart.conditionalBlocks).toMatchObject([{ branch: 1, secondPlayer: { branch: 0 } }]);
    await expectEverywhere(second, [{ total: 3, perfect: 0, poor: 3, emptyPoor: 0 }, clean]);

    const first = await play([...tap(1000, '11'), ...tap(3000, ['13', '22']), ...tap(4000, ['14', '24'])]);
    expect(first.replay!.chart.conditionalBlocks).toMatchObject([{ branch: 0, secondPlayer: { branch: 1 } }]);
    await expectEverywhere(first, [clean, { total: 3, perfect: 2, poor: 1, emptyPoor: 0 }]);
  });

  test("moves both players' notes to the clock of the branch", async () => {
    // From the block on, a measure takes half a second.
    const played = await play(
      [...tap(1000, ['11', '21']), ...tap(2500, ['13', '23']), ...tap(3000, ['14', '24'])],
      {},
      'manual',
      source(['#00208:01']),
    );
    expect(results(played)).toEqual([clean, clean]);
    expect(rejudged(played.replay!)).toEqual([clean, clean]);
  });

  test("the 1P player's branch moves the clock of a 2P player who keeps #DEFAULT", async () => {
    const lines = source(['#00208:01']);
    const played = await play(
      [...tap(1000, '11'), ...tap(2500, ['13', '22']), ...tap(3000, ['14', '24'])],
      {},
      'manual',
      lines,
    );
    expect(played.replay!.chart.conditionalBlocks).toMatchObject([{ branch: 0, secondPlayer: { branch: 1 } }]);
    await expectEverywhere(played, [clean, { total: 3, perfect: 2, poor: 1, emptyPoor: 0 }], lines);
  });

  test("the 2P player's branch leaves the clock alone", async () => {
    const lines = source(['#00208:01']);
    const played = await play(
      [...tap(1000, '21'), ...tap(3000, ['12', '23']), ...tap(4000, ['14', '24'])],
      {},
      'manual',
      lines,
    );
    expect(played.replay!.chart.conditionalBlocks).toMatchObject([{ branch: 1, secondPlayer: { branch: 0 } }]);
    await expectEverywhere(played, [{ total: 3, perfect: 2, poor: 1, emptyPoor: 0 }, clean], lines);
  });

  test('still picks the branch by the values the 1P player failed with, for the clock of both', async () => {
    // One miss empties the DEATH gauge at 1 s. The 2P player has none and keeps #DEFAULT.
    const lines = source(['#00208:01'], 'MISS>=1');
    const played = await play(
      [...tap(1000, '21'), ...tap(2500, '22'), ...tap(3000, '24')],
      { gauge: 'DEATH', gauge2P: 'EASY', endOnFailure: true },
      'manual',
      lines,
    );
    expect(played.summary?.gauge?.failedMidPlay).toBe(true);
    expect(played.replay!.chart.conditionalBlocks).toMatchObject([{ branch: 0, secondPlayer: { branch: 1 } }]);
    expect(results(played)[1]).toEqual(clean);
    expect(rejudged(played.replay!)).toEqual(results(played));
  });

  test("the 1P player's tempo leaves a 2P note judged before the block where it was judged", async () => {
    // Key 2 at 2.0625 s, which the branch moves to 2.03125 s. The 2P player hits it before the block and keeps #DEFAULT.
    const lines = parseBMS(
      [
        '#PLAYER 1',
        '#BPM 240',
        '#RANK 3',
        '#TOTAL 200',
        '#BPM01 480',
        '#00111:01',
        '#00212:' + '0001' + '00'.repeat(14),
        '#CONDITIONAL 2',
        '#WHEN PGREAT>=1',
        '#00208:01',
        '#DEFAULT',
        '#ENDCONDITIONAL',
        '#00414:01',
      ].join('\n'),
    );
    const script = [...tap(1000, '11'), ...tap(1995, '22'), ...tap(2031, '12'), ...tap(3000, ['14', '24'])];
    const played = await play(script, {}, 'manual', lines);
    expect(played.replay!.chart.conditionalBlocks).toMatchObject([{ branch: 0, secondPlayer: { branch: 1 } }]);
    expect(results(played)).toMatchObject([clean, { total: 3, poor: 1, emptyPoor: 0 }]);
    await expectEverywhere(played, results(played), lines);
    const { chart } = parseReplay(serializeReplay(played.replay!));
    const times = (channel: string) =>
      chart.notes
        .filter((entry) => entry.channel === channel && isReplayNotePlayed(entry, chart.conditionalBlocks))
        .map((entry) => entry.timeUs);
    expect(times('12')).toEqual([2_031_250]);
    expect(times('22')).toEqual([2_062_500]);
  });

  test('a nested block closes for the player who took another branch of its parent', async () => {
    const lines = parseBMS(
      [
        '#PLAYER 1',
        '#BPM 240',
        '#TOTAL 200',
        '#00111:01',
        '#CONDITIONAL 2',
        '#WHEN COMBO>=1',
        '#CONDITIONAL 3',
        '#WHEN COMBO>=1',
        '#00313:01',
        '#DEFAULT',
        '#00312:01',
        '#ENDCONDITIONAL',
        '#DEFAULT',
        '#ENDCONDITIONAL',
        '#00414:01',
      ].join('\n'),
    );
    const played = await play(
      [...tap(1000, '11'), ...tap(3000, '13'), ...tap(4000, ['14', '24'])],
      {},
      'manual',
      lines,
    );
    expect(played.replay!.chart.conditionalBlocks).toMatchObject([
      { timeUs: 2_000_000, branch: 0, secondPlayer: { branch: 1 } },
      { timeUs: 3_000_000, branch: 0, secondPlayer: { branch: 2, timeUs: 2_000_000 } },
    ]);
    // Both sides count the default chart's two notes; the 1P player's branches add one.
    expect(results(played)).toMatchObject([
      { perfect: 3, poor: 0, emptyPoor: 0 },
      { perfect: 1, poor: 1, emptyPoor: 0 },
    ]);
    await expectEverywhere(played, results(played), lines);
  });

  test('reads RATE against the notes of each player', async () => {
    const played = await play(tap(1000, ['11', '21']), {}, 'manual', source([], 'RATE>=33'));
    expect(played.replay!.chart.conditionalBlocks).toMatchObject([{ branch: 0, secondPlayer: { branch: 0 } }]);
  });
});

test("a side's view of the chart holds its own notes, dummy notes included", () => {
  const notes = ['11', '21', '16', '26'].map((channel) => ({ channel }) as TimedPlayableNote);
  const lists = { notes, scorableNotes: notes, landmineNotes: [], invisibleNotes: notes, laneSoundNotes: notes };
  const prepared = {
    ...lists,
    freeZoneNotes: notes,
    laneBindings: [],
    inputTokenToChannels: new Map(),
  } as Partial<PreparedPlaybackChartData>;
  const side = selectPlaybackChartSide({ ...prepared, dummyNotes: notes } as PreparedPlaybackChartData, 2);
  for (const list of [side.scorableNotes, side.invisibleNotes, side.dummyNotes!, side.freeZoneNotes]) {
    expect(list.map((note) => note.channel)).toEqual(['21', '26']);
  }
  expect(selectPlaybackChartSide(prepared as PreparedPlaybackChartData, 1)).not.toHaveProperty('dummyNotes');
});

// 1P's notes are at 0.5, 1.0, 1.5 and 3.5 s, 2P's one at 1.0 s.
const seekChart = (): ReturnType<typeof parseBMS> =>
  parseBMS('#PLAYER 3\n#BPM 120\n#TOTAL 300\n#WAV01 a.wav\n#00011:00010101\n#00111:00000001\n#00021:0001');

const seekLine = (ui: readonly string[]): string => {
  const lines = ui.filter((line) => line.includes(' seek '));
  expect(lines).toHaveLength(1);
  return lines[0]!;
};

test('a seek of a two-player play hands over a snapshot of each player, from their own judgments', async () => {
  const play = await observePlay({
    driver: 'auto',
    chart: seekChart(),
    script: [command(200, { kind: 'seek', seconds: 2 })],
    options: { battleMode: 'TWO-PLAYER', gauge: 'GROOVE', gauge2P: 'HARD' },
  });
  expect(play.outcome).toBe('completed');
  const [first, second] = seekLine(play.ui).split(' 2P: ');
  expect(first).toContain('combo=3 maxCombo=3 exScore=6');
  expect(first).toContain('judgments=3 last=PERFECT@1.5#3');
  expect(second).toContain('combo=1 maxCombo=1 exScore=2 gauge=100 judgments=1 last=PERFECT@1#1');
});

test('a seek of a one-player double play hands over one snapshot, with the judgments of both sides', async () => {
  const play = await observePlay({
    driver: 'auto',
    chart: seekChart(),
    script: [command(200, { kind: 'seek', seconds: 2 })],
  });
  const line = seekLine(play.ui);
  expect(line).not.toContain('2P:');
  expect(line).toContain('combo=4 maxCombo=4 exScore=8');
  expect(line).toContain('judgments=4 last=PERFECT@1.5#4');
});

import { simulateReplay } from '../replay/simulate.ts';
import { describe, expect, test } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser';
import { command, observePlay, tap, type PlayObservation, type ScriptStep } from './characterization/harness.ts';
import type { PlayerOptions } from './engine-types.ts';
import { resolvePlayChart } from './play-chart.ts';

// 120 BPM: the notes on key 1 are at 0.5 s and 1.0 s.
const chart = (): ReturnType<typeof parseBMS> =>
  parseBMS('#PLAYER 1\n#BPM 120\n#TOTAL 200\n#WAV01 a.wav\n#00011:00010100');

test.each(['lr2', 'beatoraja', '____', 'plugout'] as const)(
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
    expect(replay.play).toMatchObject({ battleMode: 'TWO-PLAYER', gauge2P: 'EASY' });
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

test('beatoraja two-player play builds LR2 BATTLE and judges each player with beatoraja windows and gauges', async () => {
  const play = await observePlay({
    driver: 'auto',
    chart: chart(),
    options: { judgeRuleset: 'beatoraja', battleMode: 'TWO-PLAYER', gauge: 'HARD', gauge2P: 'ASSIST-EASY' },
  });
  expect(play.outcome).toBe('completed');
  expect(play.summary?.secondPlayer?.total).toBe(2);
  expect(play.summary?.secondPlayer?.gauge?.type).toBe('ASSIST-EASY');
  expect(play.replay?.play).toMatchObject({ judgeRuleset: 'beatoraja', battleMode: 'TWO-PLAYER' });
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
  });
  const clean = { total: 3, perfect: 3, poor: 0, emptyPoor: 0 };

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

  test("follows the 1P player's values, whichever player reaches the block first", async () => {
    // Only the 2P player has a combo, so the default stays; the 2P player's press is the first input past the block.
    const second = [...tap(1000, '21'), ...tap(3000, '22'), ...tap(4000, '24')];
    const withoutCombo = await play(second);
    expect(withoutCombo.replay!.chart.conditionalBlocks).toMatchObject([{ branch: 1 }]);
    expect(results(withoutCombo)).toEqual([{ total: 3, perfect: 0, poor: 3, emptyPoor: 0 }, clean]);

    // Only the 1P player has one, so the branch comes in for the 2P player too.
    const withCombo = await play([...tap(1000, '11'), ...tap(3000, '23'), ...tap(4000, '24')]);
    expect(withCombo.replay!.chart.conditionalBlocks).toMatchObject([{ branch: 0 }]);
    expect(results(withCombo)).toEqual([
      { total: 3, perfect: 1, poor: 2, emptyPoor: 0 },
      { total: 3, perfect: 2, poor: 1, emptyPoor: 0 },
    ]);
    expect(rejudged(withCombo.replay!)).toEqual(results(withCombo));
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

  test('still picks the branch by the values the 1P player failed with', async () => {
    const played = await play(
      [...tap(1000, '21'), ...tap(3000, '23'), ...tap(4000, '24')],
      { gauge: 'DEATH', gauge2P: 'EASY', endOnFailure: true },
      'manual',
      source([], 'MISS>=1'),
    );
    expect(played.summary?.gauge?.failedMidPlay).toBe(true);
    expect(played.replay!.chart.conditionalBlocks).toMatchObject([{ branch: 0 }]);
    expect(results(played)[1]).toEqual(clean);
    expect(rejudged(played.replay!)).toEqual(results(played));
  });

  test('reads RATE against the notes of the 1P player', async () => {
    const played = await play([...tap(1000, '11')], {}, 'manual', source([], 'RATE>=33'));
    expect(played.replay!.chart.conditionalBlocks).toMatchObject([{ branch: 0 }]);
  });
});

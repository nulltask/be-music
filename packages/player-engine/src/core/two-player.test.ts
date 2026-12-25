import { recordPlayFromSummary } from '../records/best-record.ts';
import { resolveRulesetResultLamp } from '../replay/result-lamp.ts';
import { simulateReplay } from '../replay/simulate.ts';
import { expect, test } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser';
import type { TimedPlayableNote } from '../playable-notes.ts';
import type { PreparedPlaybackChartData } from './bootstrap.ts';
import { observePlay } from './characterization/harness.ts';
import { selectPlaybackChartSide } from './two-player.ts';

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

test("a side's view of the chart holds its own notes, dummy notes included", () => {
  const notes = ['11', '21', '16', '26'].map((channel) => ({ channel }) as TimedPlayableNote);
  const lists = { notes, scorableNotes: notes, landmineNotes: [], invisibleNotes: notes, laneSoundNotes: notes };
  const prepared = {
    ...lists,
    laneBindings: [],
    inputTokenToChannels: new Map(),
  } as Partial<PreparedPlaybackChartData>;
  const side = selectPlaybackChartSide({ ...prepared, dummyNotes: notes } as PreparedPlaybackChartData, 2);
  for (const list of [side.scorableNotes, side.invisibleNotes, side.dummyNotes!]) {
    expect(list.map((note) => note.channel)).toEqual(['21', '26']);
  }
  expect(selectPlaybackChartSide(prepared as PreparedPlaybackChartData, 1)).not.toHaveProperty('dummyNotes');
});

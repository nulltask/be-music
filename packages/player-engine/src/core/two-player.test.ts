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

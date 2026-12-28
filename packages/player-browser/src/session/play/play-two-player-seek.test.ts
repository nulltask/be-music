import { parseBMS, parseChart } from '@be-music/chart-parser';
import { autoPlay, manualPlay, resolvePlayChart, type PlayerOptions } from '@be-music/player-engine';
import type { PlayerInputSignalBus } from '@be-music/player-engine/signals';
import { createPlayState, type PlayState } from '@be-music/player-scene-model';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { createEmptyDisplayedScore } from './play-state.ts';
import { drainSharedEngineSignals } from './play-engine.ts';
import type { PlayMoment } from './play-session-theme.ts';
import { PlaySession } from './play-session.ts';
import type { PlayViewTiming } from '../../view/types.ts';

/**
 * What a seek leaves of the two play states of a two-player play, on a real engine: each player's graphs, timings and
 * early / late counts are the ones of that player's own judgments before the second sought.
 */

/** The chart's length the graphs are taken over, in seconds. */
const CHART_SECONDS = 8;

/** 120 BPM: key 1 of the left side at 1.0, 1.5, 3.0 and 3.5 s, key 1 of the right side at 1.0 and 3.0 s. */
const chart = (player: 2 | 3): ReturnType<typeof parseBMS> =>
  parseBMS(
    [
      `#PLAYER ${player}`,
      '#BPM 120',
      '#TOTAL 200',
      '#WAV01 a.wav',
      '#00011:00000101',
      '#00021:00000100',
      '#00111:00000101',
      '#00121:00000100',
    ].join('\n'),
  );

const TIMING: PlayViewTiming = { loadEndOffsetMs: 0, playStartOffsetMs: 0, fadeOutMs: 0, closeMs: 0 };

const TWO_PLAYERS: PlayerOptions = { battleMode: 'TWO-PLAYER', gauge: 'GROOVE', gauge2P: 'HARD' };

/** Runs the chart on the engine under a play session, which drains the engine's signals every 10 ms. */
function startPlay(input: {
  driver: 'auto' | 'manual';
  player?: 2 | 3;
  chart?: ReturnType<typeof parseBMS>;
  options?: PlayerOptions;
}) {
  const moments: PlayMoment[] = [];
  const play = new PlaySession(
    { autoPlay: input.driver === 'auto' },
    { timing: () => TIMING, moment: (moment) => moments.push(moment), keyOnFadeMs: () => 100 },
  );
  play.chartDurationSeconds = CHART_SECONDS;
  play.playState = createPlayState({ totalSeconds: CHART_SECONDS });
  if (input.options?.battleMode === 'TWO-PLAYER') {
    play.secondPlayer = {
      score: createEmptyDisplayedScore(2),
      playState: createPlayState({ totalSeconds: CHART_SECONDS }),
    };
  }
  let engineInput: PlayerInputSignalBus | undefined;
  // The play stays open after its last note, as the browser holds it for the outro.
  const hold = new AbortController();
  const run = (input.driver === 'auto' ? autoPlay : manualPlay)(input.chart ?? chart(input.player ?? 2), {
    judgeRuleset: 'lr2',
    leadInMs: 0,
    tui: false,
    audio: false,
    writeOutput: () => {},
    holdAfterChart: { signal: hold.signal },
    createInputRuntime: ({ inputSignals }) => {
      engineInput = inputSignals;
      return { reportsKeyReleases: true, start: () => {}, stop: () => {} };
    },
    createUIRuntime: async ({ uiSignals, stateSignals }) => {
      play.sharedEngineSignals = { uiSignals, stateSignals };
      return {
        tuiEnabled: true,
        start: () => {},
        stop: () => {},
        dispose: () => {},
        triggerPoor: () => {},
        clearPoor: () => {},
      };
    },
    ...input.options,
  });
  return {
    play,
    moments,
    async advance(ms: number): Promise<void> {
      for (let elapsed = 0; elapsed < ms; elapsed += 10) {
        await vi.advanceTimersByTimeAsync(10);
        drainSharedEngineSignals(play);
      }
    },
    seek: (seconds: number): void => engineInput!.pushCommand({ kind: 'seek', seconds }),
    async end(): Promise<void> {
      hold.abort();
      await vi.advanceTimersByTimeAsync(20_000);
      await run;
      play.dispose();
    },
  };
}

/** The recorded input stream of `presses`, each held for 30 ms. */
const replayPresses = (
  presses: readonly { atMs: number; channel: string }[],
): NonNullable<PlayerOptions['replayInputs']> =>
  presses
    .flatMap(({ atMs, channel }) => [
      { timeUs: atMs * 1000, action: 'down' as const, channels: [channel], source: 0 },
      { timeUs: (atMs + 30) * 1000, action: 'up' as const, channels: [channel], source: 0 },
    ])
    .sort((left, right) => left.timeUs - right.timeUs)
    .map((event, seq) => ({ ...event, seq }));

const exScores = (state: PlayState): number[] => [...state.scoreHistory].map((sample) => sample.exScore);
const timings = (state: PlayState) =>
  [...state.judgeTimings].map(({ judge, channel, deltaMs }) => ({ judge, channel, deltaMs: Math.round(deltaMs) }));
const gauges = (state: PlayState): number[] => [...state.gaugeHistory].map((sample) => sample.value);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('a two-player play that seeks', () => {
  test("rebuilds each player's graphs from that player's own judgments, and goes on from them", async () => {
    const straight = startPlay({ driver: 'auto', options: TWO_PLAYERS });
    await straight.advance(2200);
    const reached = { first: straight.play.playState, second: straight.play.secondPlayer!.playState };
    await straight.advance(1600);
    const ended = { first: straight.play.playState, second: straight.play.secondPlayer!.playState };
    await straight.end();
    expect(exScores(ended.first)).toEqual([0, 2, 4, 6, 8]);
    expect(exScores(ended.second)).toEqual([0, 2, 4]);

    const { play, advance, seek, end } = startPlay({ driver: 'auto', options: TWO_PLAYERS });
    const second = play.secondPlayer!;
    await advance(3800);
    seek(2.2);
    await advance(50);
    expect(exScores(play.playState)).toEqual([0, 2, 4]);
    expect(exScores(second.playState)).toEqual([0, 2]);
    expect(gauges(play.playState)).toEqual(gauges(reached.first));
    expect(gauges(second.playState)).toEqual(gauges(reached.second));
    expect([...play.playState.scoreHistory].map((sample) => sample.progress)).toEqual([0, 0.125, 0.1875]);
    expect([...second.playState.scoreHistory].map((sample) => sample.progress)).toEqual([0, 0.125]);
    expect(play.playState).toMatchObject({ exScore: 4, combo: 2, maxCombo: 2, gaugeType: 'GROOVE' });
    expect(second.playState).toMatchObject({ exScore: 2, combo: 1, maxCombo: 1, gaugeType: 'HARD' });
    expect(second.score).toMatchObject({ perfect: 1, exScore: 2 });

    await advance(1600);
    expect(exScores(play.playState)).toEqual([0, 2, 4, 6, 8]);
    expect(exScores(second.playState)).toEqual([0, 2, 4]);
    expect(gauges(play.playState)).toEqual(gauges(ended.first));
    expect(gauges(second.playState)).toEqual(gauges(ended.second));
    await end();
  });

  test("rebuilds each player's timings and early / late counts in a replay", async () => {
    // 1P: 10 ms early, 30 ms late, then 5 ms late. 2P: 35 ms late, then 5 ms early.
    const presses = [
      { atMs: 990, channel: '11' },
      { atMs: 1035, channel: '21' },
      { atMs: 1530, channel: '11' },
      { atMs: 2995, channel: '21' },
      { atMs: 3005, channel: '11' },
    ];
    const { play, advance, seek, end } = startPlay({
      driver: 'manual',
      options: { ...TWO_PLAYERS, replayInputs: replayPresses(presses) },
    });
    const second = play.secondPlayer!;
    await advance(3300);
    expect(timings(second.playState).map((timing) => timing.deltaMs)).toEqual([35, -5]);
    seek(2.2);
    await advance(50);

    expect(timings(play.playState)).toEqual([
      { judge: 'PERFECT', channel: '11', deltaMs: -10 },
      { judge: 'GREAT', channel: '11', deltaMs: 30 },
    ]);
    expect(timings(second.playState)).toEqual([{ judge: 'GREAT', channel: '21', deltaMs: 35 }]);
    expect(play.playState.lastJudgeDeltaMs).toBeCloseTo(30);
    expect(second.playState.lastJudgeDeltaMs).toBeCloseTo(35);
    expect(play.playState.earlyLate).toMatchObject({ PERFECT: { early: 1, late: 0 }, GREAT: { early: 0, late: 1 } });
    expect(second.playState.earlyLate).toMatchObject({
      PERFECT: { early: 0, late: 0 },
      GREAT: { early: 0, late: 1 },
    });
    expect(exScores(play.playState)).toEqual([0, 2, 3]);
    expect(exScores(second.playState)).toEqual([0, 1]);
    // Both players' timings sit on the one play clock: 1P's 990 ms and 2P's 1035 ms are 45 ms apart.
    expect(second.playState.judgeTimings.at(0)!.atMs - play.playState.judgeTimings.at(0)!.atMs).toBeCloseTo(45);
    await end();
  });

  test("follows each player's own branch of a #CONDITIONAL block", async () => {
    // A block at 3 s: its #WHEN branch has four notes on key 3, its #DEFAULT branch one on key 1.
    const { chart: branching, conditionalChart } = resolvePlayChart(
      parseChart(
        [
          '#PLAYER 1',
          '#BPM 240',
          '#TOTAL 300',
          '#WAV01 a.wav',
          '#00111:01',
          '#00211:01',
          '#CONDITIONAL 3',
          '#WHEN MISS>0',
          '#00313:01010101',
          '#DEFAULT',
          '#00311:01',
          '#ENDCONDITIONAL',
          '#00511:01',
        ].join('\n'),
        'bms',
      ),
      { conditionalBranches: true },
    );
    // 1P misses the note at 1 s and so plays the #WHEN branch, 2P plays #DEFAULT.
    const replayInputs = replayPresses([
      { atMs: 1010, channel: '21' },
      { atMs: 2005, channel: '11' },
      { atMs: 2010, channel: '21' },
      { atMs: 3005, channel: '13' },
      { atMs: 3010, channel: '21' },
      { atMs: 3255, channel: '13' },
      { atMs: 3505, channel: '13' },
      { atMs: 3755, channel: '13' },
    ]);
    const input = {
      driver: 'manual',
      chart: branching,
      options: { ...TWO_PLAYERS, conditionalChart, replayInputs },
    } as const;
    const straight = startPlay(input);
    await straight.advance(3600);
    const reached = [straight.play.playState, straight.play.secondPlayer!.playState] as const;
    await straight.end();
    // A miss made live samples the graphs twice, for its judgment and for the POOR image; a rebuilt one once.
    const once = (values: number[]): number[] => values.filter((_value, index) => index !== 2);
    const samples = [
      { exScores: once(exScores(reached[0])), gauges: once(gauges(reached[0])) },
      { exScores: exScores(reached[1]), gauges: gauges(reached[1]) },
    ] as const;
    expect(samples.map((side) => side.exScores)).toEqual([
      [0, 0, 2, 4, 6, 8],
      [0, 2, 4, 6],
    ]);

    const { play, advance, seek, end } = startPlay(input);
    await advance(4500);
    seek(3.6);
    await advance(20);
    const sought = [play.playState, play.secondPlayer!.playState] as const;
    for (const side of [0, 1] as const) {
      expect({ exScores: exScores(sought[side]), gauges: gauges(sought[side]) }).toEqual(samples[side]);
      expect(timings(sought[side])).toEqual(timings(reached[side]));
      expect(sought[side].earlyLate).toEqual(reached[side].earlyLate);
      expect(sought[side].combo).toBe(reached[side].combo);
      expect(sought[side].maxCombo).toBe(reached[side].maxCombo);
    }
    await end();
  });

  test("tells the view both players' judgments in the order they were made", async () => {
    const { moments, advance, seek, end } = startPlay({ driver: 'auto', options: TWO_PLAYERS });
    await advance(3800);
    seek(2.2);
    await advance(50);
    const sought = moments.find((moment) => moment.kind === 'seek');
    expect(sought?.judgments.map(({ channel, seconds }) => `${channel}@${seconds}`)).toEqual([
      '11@1',
      '21@1',
      '11@1.5',
    ]);
    await end();
  });
});

test('a one-player double play that seeks keeps the judgments of both sides on its one state', async () => {
  const { play, advance, seek, end } = startPlay({ driver: 'auto', player: 3 });
  await advance(3800);
  seek(2.2);
  await advance(50);
  expect(exScores(play.playState)).toEqual([0, 2, 4, 6]);
  expect(play.playState).toMatchObject({ exScore: 6, combo: 3, maxCombo: 3 });
  expect(play.secondPlayer).toBeUndefined();
  await end();
});

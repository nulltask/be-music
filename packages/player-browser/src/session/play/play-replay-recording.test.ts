import { computeChartFingerprint, computePlayFingerprint, drawRandomOutcomes } from '@be-music/chart-model';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { parseChart, resolveBMSControlFlowWithDraws } from '@be-music/chart-parser';
import { autoPlay, resolvePlayChart, type PlayerOptions } from '@be-music/player-engine';
import type { BeMusicReplay, ReplayViewState } from '@be-music/player-engine/replay';
import { describe, expect, test } from 'vite-plus/test';
import { resolveReplayRecording } from './play-engine.ts';

// Ported from the removed beatoraja gameplay scene's `engine-options.test.ts`: the play session now composes the
// replay fields for every family, the beatoraja play included.

const VIEW: ReplayViewState = { hiSpeed: 2, hiSpeedScale: 'beatoraja', hsFix: 'OFF', visibleMs: 1000 };

describe('resolveReplayRecording', () => {
  test('records the DP-flip intent next to the host fields, and hands the path over for the fingerprints alone', () => {
    const chart = createEmptyJSON('bms');
    expect(
      resolveReplayRecording(
        { gauge: 'HARD', chartSHA256: 'abc', dpFlip: true },
        { chart, chartPath: 'song/chart.bms' },
        VIEW,
      ),
    ).toEqual({
      gauge: 'HARD',
      chartSHA256: 'abc',
      sourceChart: chart,
      chartPath: 'song/chart.bms',
      dpFlip: true,
      options: {},
      view: VIEW,
    });
  });

  test('asks the recorder for device names only when the player opted in', () => {
    expect(resolveReplayRecording({}, undefined, VIEW)).not.toHaveProperty('includeDeviceNames');
    expect(resolveReplayRecording({ replayDeviceNames: false }, undefined, VIEW)).not.toHaveProperty(
      'includeDeviceNames',
    );
    expect(resolveReplayRecording({ replayDeviceNames: true }, undefined, VIEW).includeDeviceNames).toBe(true);
  });

  test("passes the song's chart through as the fingerprints' source", () => {
    const chart = createEmptyJSON('bms');
    expect(resolveReplayRecording({}, { chart, chartPath: 'chart.bms' }, VIEW).sourceChart).toBe(chart);
    expect(resolveReplayRecording({}, undefined, VIEW)).toEqual({ gauge: undefined, options: {}, view: VIEW });
  });

  test.each(['random1P', 'random2P'] as const)(
    'records the selected SCATTER descriptor on %s alongside effective resolved lanes',
    (side) => {
      expect(resolveReplayRecording({ [side]: 'SCATTER' }, undefined, VIEW).randomLane).toEqual({
        [side === 'random1P' ? 'p1' : 'p2']: 'SCATTER',
      });
    },
  );

  test('records LR2 scratch inclusion for each side alongside the selected arrangement', () => {
    const recording = resolveReplayRecording(
      {
        random1P: 'MIRROR',
        random2P: 'RANDOM',
        lr2RandomScratch1P: true,
        lr2RandomScratch2P: false,
      },
      undefined,
      VIEW,
    );
    expect(recording.randomLane).toEqual({ p1: 'MIRROR', p2: 'RANDOM' });
    expect(recording.options).toMatchObject({ lr2RandomScratch1P: true, lr2RandomScratch2P: false });
  });

  test('records the lane options a play runs with, the beatoraja play included', () => {
    const recording = resolveReplayRecording({ random1P: 'OFF', random2P: 'OFF' }, undefined, VIEW);
    expect(recording.randomLane).toEqual({ p1: 'OFF', p2: 'OFF' });
    expect(resolveReplayRecording({ random1P: 'MIRROR' }, undefined, VIEW).randomLane).toEqual({ p1: 'MIRROR' });
    expect(resolveReplayRecording({ random1P: 'S-RANDOM', random2P: 'RANDOM' }, undefined, VIEW).randomLane).toEqual({
      p1: 'S-RANDOM',
      p2: 'RANDOM',
    });
  });
});

async function recordReplay(
  chart: BeMusicJSON,
  engineOptions: Omit<PlayerOptions, 'onReplayRecorded'>,
): Promise<BeMusicReplay> {
  let replay: BeMusicReplay | undefined;
  await autoPlay(chart, {
    writeOutput: () => undefined,
    speed: 64,
    leadInMs: 0,
    audio: false,
    tui: false,
    ...engineOptions,
    onReplayRecorded: (recorded) => {
      replay = recorded;
    },
  });
  return replay!;
}

describe('replay #RANDOM draws on the web paths', () => {
  // `#RANDOM 1` resolves without a draw; `#RANDOM 2` draws and picks lane 11 or 12; `#SWITCH 3` draws and picks
  // lane 13, 14 or 15.
  const SOURCE = parseChart(
    [
      '#BPM 120',
      '#RANDOM 1',
      '#IF 1',
      '#WAV01 one.wav',
      '#ENDIF',
      '#ENDRANDOM',
      '#RANDOM 2',
      '#IF 1',
      '#00111:01',
      '#ENDIF',
      '#IF 2',
      '#00112:01',
      '#ENDIF',
      '#ENDRANDOM',
      '#SWITCH 3',
      '#CASE 1',
      '#00213:01',
      '#SKIP',
      '#CASE 2',
      '#00214:01',
      '#SKIP',
      '#DEF',
      '#00215:01',
      '#ENDSW',
    ].join('\n'),
    'bms',
  );
  const CHART_PATH = 'song/chart.pms';

  function sequence(...values: number[]): () => number {
    let index = 0;
    return () => values[index++] ?? 0;
  }

  function expectReproducible(replay: BeMusicReplay, played: typeof SOURCE): void {
    // A verifier with the chart file rebuilds the played chart from the recorded draws ...
    const rebuilt = resolveBMSControlFlowWithDraws(SOURCE, replay.play.randomDraws ?? []);
    expect(rebuilt).toEqual(played);
    // ... and recomputes both fingerprints the log carries.
    expect(replay.chart.playFingerprint).toBe(computePlayFingerprint(played, { chartPath: CHART_PATH }));
    expect(replay.chart.chartFingerprint).toBe(computeChartFingerprint(SOURCE, { chartPath: CHART_PATH }));
  }

  for (const [values, drawn, lanes] of [
    [
      [0, 0],
      [1, 1, 1],
      ['11', '13'],
    ],
    [
      [0.9, 0.5],
      [1, 2, 2],
      ['12', '14'],
    ],
    [
      [0.9, 0.9],
      [1, 2, 3],
      ['12', '15'],
    ],
  ] as const) {
    test(`play session: records the draws ${drawn.join(', ')} of the chart it played`, async () => {
      // `prepareChart` resolves once; `launchSharedEngine` hands the engine that chart, its draws and the song's
      // chart as the fingerprint source.
      const resolved = resolvePlayChart(SOURCE, { random: sequence(...values) });
      const replay = await recordReplay(resolved.chart, {
        laneModeExtension: '.pms',
        randomDraws: resolved.randomDraws,
        recordReplay: { sourceChart: SOURCE, chartPath: CHART_PATH },
      });
      expect(replay.play.randomDraws?.map((draw) => draw.value)).toEqual(drawn);
      expect(replay.chart.notes.map((note) => note.channel)).toEqual(lanes);
      expectReproducible(replay, resolved.chart);
    });

    test(`beatoraja play: records the draws ${drawn.join(', ')} of the chart it played`, async () => {
      // The decide screen resolves once and the play takes its draws (`preResolved`); the session composes the
      // replay fields of a beatoraja play as of any other (here with the lane options off).
      const resolved = resolvePlayChart(SOURCE, { random: sequence(...values) });
      const replay = await recordReplay(resolved.chart, {
        laneModeExtension: '.pms',
        playVariant: '9',
        randomDraws: resolved.randomDraws,
        recordReplay: resolveReplayRecording(
          { gauge: 'GROOVE', random1P: 'OFF', random2P: 'OFF' },
          { chart: SOURCE, chartPath: CHART_PATH },
          VIEW,
        ),
      });
      expect(replay.play.randomDraws?.map((draw) => draw.value)).toEqual(drawn);
      expect(replay.chart.notes.map((note) => note.channel)).toEqual(lanes);
      expectReproducible(replay, resolved.chart);
    });
  }

  test('a replay resolved with the recorded draws plays the recorded chart', async () => {
    const recorded = resolvePlayChart(SOURCE, { random: sequence(0.9, 0.9) });
    const replay = await recordReplay(recorded.chart, {
      laneModeExtension: '.pms',
      randomDraws: recorded.randomDraws,
      recordReplay: { sourceChart: SOURCE },
    });
    // The session resolves a replay with the log's draws, whatever the random source would draw.
    const replayed = resolvePlayChart(SOURCE, { randomDraws: replay.play.randomDraws, random: () => 0 });
    expect(replayed.chart).toEqual(recorded.chart);
    expect(replayed.randomDraws).toEqual(recorded.randomDraws);
  });

  test('a chart without control flow records no draws', async () => {
    const chart = parseChart(['#BPM 120', '#00111:01'].join('\n'), 'bms');
    const resolved = resolvePlayChart(chart);
    expect(resolved.randomDraws).toEqual(drawRandomOutcomes(chart, () => 0));
    const replay = await recordReplay(resolved.chart, {
      laneModeExtension: '.pms',
      randomDraws: resolved.randomDraws,
      recordReplay: resolveReplayRecording({}, { chart, chartPath: CHART_PATH }, VIEW),
    });
    expect(replay.play.randomDraws).toBeUndefined();
    expect(replay.chart.chartFingerprint).toBe(replay.chart.playFingerprint);
  });

  test('fingerprints the chart by its whole path, which names a foot pedal', async () => {
    const chart = parseChart(['#BPM 120', '#00111:01', '#00217:01'].join('\n'), 'bms');
    const fingerprintAt = async (chartPath: string) =>
      (await recordReplay(chart, { recordReplay: resolveReplayRecording({}, { chart, chartPath }, VIEW) })).chart
        .chartFingerprint;
    expect(await fingerprintAt('FP/song.bms')).toBe(computeChartFingerprint(chart, { chartPath: 'FP/song.bms' }));
    expect(await fingerprintAt('song.bms')).toBe(computeChartFingerprint(chart, { chartPath: 'song.bms' }));
    expect(await fingerprintAt('FP/song.bms')).not.toBe(await fingerprintAt('song.bms'));
  });
});

test('records the options the player picked, each in one place, and takes no later change of them', async () => {
  const recordingOptionState = { displayAreaInfo: 'SUDDEN_ONLY', skin: 'plain', random1P: 'RANDOM', hsFix: 'STARTBPM' };
  const recording = resolveReplayRecording({ recordingOptionState, random1P: 'MIRROR' }, undefined, VIEW);
  recordingOptionState.skin = 'native';
  const chart = parseChart(['#BPM 120', '#00111:01'].join('\n'), 'bms');
  const { play } = await recordReplay(chart, { recordReplay: recording });
  // The lane option and HS-FIX have fields of their own, which hold what the play ran with.
  expect(play.options).toEqual({ displayAreaInfo: 'SUDDEN_ONLY', skin: 'plain' });
  expect(play.randomLane).toEqual({ p1: 'MIRROR' });
  expect(play.view).toEqual(VIEW);
});

test('the recorded snapshot reflects what the play ran with instead of stale menu picks', () => {
  const recordingOptionState = { randomSeed1P: '-1', lift1P: 0, judgeTimingMs: 5 };
  expect(
    resolveReplayRecording({ recordingOptionState, randomSeed1P: '7', lift1P: 20 }, undefined, VIEW).options,
  ).toMatchObject({ randomSeed1P: '7', lift1P: 20, judgeTimingMs: 5 });
});

test('records the effective H-RANDOM threshold alongside the arrangement selection', () => {
  const recording = resolveReplayRecording({ random1P: 'H-RANDOM', hRandomThresholdBPM: 1200 }, undefined, VIEW);
  expect(recording.randomLane).toEqual({ p1: 'H-RANDOM' });
  expect(recording.options).toMatchObject({ hRandomThresholdBPM: 1000 });
});

test('records LR2 CONVERGE with independent fixed-lane targets', () => {
  const recording = resolveReplayRecording(
    { random1P: 'CONVERGE', random2P: 'CONVERGE', randomFixedLane1P: 4, randomFixedLane2P: 0 },
    undefined,
    VIEW,
  );
  expect(recording.randomLane).toEqual({ p1: 'CONVERGE', p2: 'CONVERGE' });
  expect(recording.options).toMatchObject({ randomFixedLane1P: 4, randomFixedLane2P: 0 });
});

test('records resolved source seeds instead of the request for a fresh draw', () => {
  const recording = resolveReplayRecording({ randomSeed1P: '-1', randomSeed2P: '-1' }, undefined, VIEW, {
    p1: '9223372036854775807',
    p2: '42',
  });
  expect(recording.options).toMatchObject({ randomSeed1P: '9223372036854775807', randomSeed2P: '42' });
});

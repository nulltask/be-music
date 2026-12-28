import { createEmptyJSON } from '@be-music/chart-source';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { runEngineDriver } from '../../runtime/engine-driver.ts';
import { createNonstopStageMixer } from '../../runtime/nonstop-audio.ts';
import { launchSharedEngine } from './play-engine.ts';
import { disposePlayAudio, type PlayMediaTeardownContext } from './play-media.ts';
import type { PlaySessionOptions } from './play-options.ts';
import { PlaySession } from './play-session.ts';

vi.mock(import('../../runtime/engine-driver.ts'), async (importOriginal) => ({
  ...(await importOriginal()),
  runEngineDriver: vi.fn(() => new Promise<never>(() => {})),
}));

beforeEach(() => {
  vi.mocked(runEngineDriver).mockClear();
});

/** A play whose last note is at 2 s and whose BGM, started at 1 s, rings until 6 s. */
function launch(options: PlaySessionOptions, sourceFormat: 'bms' | 'lrx' = 'bms', extra: object = {}) {
  const chart = { ...createEmptyJSON('bms'), sourceFormat };
  chart.resources.wav = { '01': 'tail.wav' };
  const play = new PlaySession(options);
  Object.assign(play, {
    chart: { title: 'Tail', chart },
    audioContext: { currentTime: 0 },
    audioBus: {},
    decodedSamples: new Map([['tail.wav', { duration: 5 } as AudioBuffer]]),
    autoSampleTriggers: [{ event: { measure: 0, position: [0, 1], channel: '01', value: '01' }, seconds: 1 }],
    chartDurationSeconds: 2,
    ...extra,
  });
  launchSharedEngine(play);
  return { play, duration: play.resolveChartDurationSeconds(), engineEnd: engineEnd() };
}

/** Where the engine is asked to keep the play going until, as it stands now. */
function engineEnd(): number | undefined {
  const end = vi.mocked(runEngineDriver).mock.calls[0]![0].ui.playbackEndSeconds;
  return typeof end === 'function' ? end() : end;
}

test('a play ends with its chart unless it is asked to wait for its sounds', () => {
  expect(launch({ autoPlay: true })).toMatchObject({ duration: 2, engineEnd: undefined });
});

test('playAudioTail keeps the play time and the engine going until the last sound ends', () => {
  expect(launch({ autoPlay: true, playAudioTail: true })).toMatchObject({ duration: 6, engineEnd: 6 });
});

test('the tail keeps its place in the chart at another tempo, and grows with a stretched sample', () => {
  expect(launch({ playAudioTail: true, tempo: 1.5 }).duration).toBe(6);
  expect(launch({ playAudioTail: true, tempo: 1.5, tempoPitchMode: 'keep-pitch' }).duration).toBe(8.5);
});

test('the tail lasts as long as the sound takes in the NONSTOP stage it belongs to', () => {
  // FIT plays the stage at half its speed, so the 5 s of BGM from 1 s on take 10 s.
  const nonstopMixer = { stageOf: () => 0, rate: () => 0.5 };
  expect(launch({ playAudioTail: true, tempoPitchMode: 'pitch' }, 'bms', { nonstopMixer }).engineEnd).toBe(11);
});

test('an LRX chart and a PRACTICE range keep their own end', () => {
  expect(launch({ playAudioTail: true }, 'lrx')).toMatchObject({ duration: 2, engineEnd: undefined });
  expect(
    launch({
      playAudioTail: true,
      practice: true,
      practiceRange: { startMs: 0, endMs: 2000, gauge: 'NORMAL', startGauge: 20 },
    }).engineEnd,
  ).toBeUndefined();
});

test('the tail follows the sounds of the #CONDITIONAL branch taken', () => {
  const { play, engineEnd: started } = launch({ playAudioTail: true });
  expect(started).toBe(6);
  play.autoSampleTriggers = [{ ...play.autoSampleTriggers[0]!, seconds: 3 }];
  expect(engineEnd()).toBe(8);
  play.autoSampleTriggers = [];
  expect(engineEnd()).toBe(0);
});

describe('disposePlayAudio after the chart ended', () => {
  type CloseOptions = { readonly delayMs?: number; readonly beforeClose?: () => void | Promise<void> };

  /** A play that ended at chart second 10, as its last BGM, a buffer of `bufferSeconds`, starts. */
  function ended(options: PlaySessionOptions, bufferSeconds: number, extra: object = {}) {
    const chart = createEmptyJSON('bms');
    chart.resources.wav = { '01': 'tail.wav' };
    const close = vi.fn<(options: CloseOptions) => void>();
    const session = { dispose: vi.fn(async () => undefined) };
    const ctx = {
      options,
      chart: { chart },
      resolvedChart: chart,
      tempo: options.tempo ?? 1,
      playbackTempo: options.tempo ?? 1,
      chartEnded: true,
      notes: [],
      autoSampleTriggers: [{ event: { measure: 0, position: [0, 1], channel: '01', value: '01' }, seconds: 10 }],
      decodedSamples: new Map([['tail.wav', { duration: bufferSeconds } as AudioBuffer]]),
      currentSeconds: () => 10,
      playAudio: { close },
      webAudioSession: session,
      ...extra,
    } as unknown as PlayMediaTeardownContext;
    disposePlayAudio(ctx, { preserveAudioTail: true });
    return { closed: () => close.mock.calls[0]![0], session };
  }

  /** The stage gains of a NONSTOP play whose one stage FIT plays at `rate`, on a context that only makes gains. */
  function stageGains(rate = 1, keepPitch = false) {
    const gain = { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() };
    const mixer = createNonstopStageMixer(
      { currentTime: 0, createGain: () => gain } as unknown as BaseAudioContext,
      {} as AudioNode,
      { stages: [{ wavKeys: ['01'], placement: { rate } }] } as unknown as Parameters<
        typeof createNonstopStageMixer
      >[2],
      { keepPitch },
    );
    return { mixer, disconnect: gain.disconnect };
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test('keeps the graph for the 6 s a 9 s sample takes at 1.5x, whether it was stretched or plays faster', () => {
    // Stretched to the tempo, the sample's buffer lasts 6 s and plays at rate 1.
    expect(ended({ tempo: 1.5, tempoPitchMode: 'keep-pitch' }, 6).closed().delayMs).toBeGreaterThanOrEqual(6000);
    expect(ended({ tempo: 1.5, tempoPitchMode: 'pitch' }, 9).closed().delayMs).toBeGreaterThanOrEqual(6000);
  });

  test('keeps the graph for the 12.5 s a 10 s sample takes in a NONSTOP stage FIT slows to 0.8x', () => {
    const slowed = { nonstopMixer: stageGains(0.8).mixer };
    expect(ended({ tempoPitchMode: 'pitch' }, 10, slowed).closed().delayMs).toBeGreaterThanOrEqual(12_500);
    // Stretched to the stage, the sample's buffer lasts 12.5 s and plays at rate 1.
    const stretched = { nonstopMixer: stageGains(0.8, true).mixer };
    expect(ended({ tempoPitchMode: 'keep-pitch' }, 12.5, stretched).closed().delayMs).toBeLessThanOrEqual(13_000);
  });

  test('keeps a NONSTOP play’s stage gains connected until the graph closes, after its sources', async () => {
    const { mixer, disconnect } = stageGains();
    const { closed, session } = ended({}, 10, { nonstopMixer: mixer });
    expect(closed().delayMs).toBeGreaterThanOrEqual(10_000);
    expect(disconnect).not.toHaveBeenCalled();
    await closed().beforeClose?.();
    expect(session.dispose).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  test('keeps the stage gains as long in a graph the play opened itself', () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    const { mixer, disconnect } = stageGains();
    const audioBus = { dispose: vi.fn() };
    ended({}, 10, { nonstopMixer: mixer, playAudio: undefined, audioBus });
    vi.advanceTimersByTime(10_000);
    expect(disconnect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(disconnect).toHaveBeenCalledOnce();
    expect(audioBus.dispose).toHaveBeenCalledOnce();
  });
});

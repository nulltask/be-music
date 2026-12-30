import { resolveChart } from '@be-music/chart-model';
import { createEmptyJSON } from '@be-music/chart-source';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { DEFAULT_COMPRESSOR_PARAMS } from '../../runtime/audio-bus.ts';
import {
  createLoudnessCacheRecord,
  createMemoryLoudnessMeasurementStore,
  type LoudnessCacheIdentity,
} from '../../runtime/loudness-cache.ts';
import type { LoudnessMixInput } from '../../runtime/loudness-render.ts';
import type { LoudnessMeasurement } from '../../runtime/loudness.ts';
import { decodedSampleKey } from '../../runtime/web-audio-session.ts';
import {
  analyzePlayLoudness,
  applyPlayLoudnessGain,
  LOUDNESS_FAILURE_BACKOFF_MS,
  resetPlayLoudnessState,
  startPlayLoudnessAnalysis,
  type PlayLoudnessDeps,
  type PlayLoudnessStatus,
} from './play-loudness.ts';

afterEach(() => resetPlayLoudnessState());

/** A chart sounding `bgm.wav` from its start, and `key.wav` on a note when `withKeysound`. */
function inputOf(samples: Record<string, number> = { 'bgm.wav': 2 }, withKeysound = false): LoudnessMixInput {
  const chart = createEmptyJSON('bms');
  chart.metadata.bpm = 120;
  chart.measures = [{ index: 0, length: 1 }];
  chart.events = [{ measure: 0, channel: '01', position: [0, 1], value: 'AA' }];
  chart.resources.wav = { AA: 'bgm.wav' };
  if (withKeysound) {
    chart.events.push({ measure: 0, channel: '11', position: [1, 2], value: 'BB' });
    chart.resources.wav.BB = 'key.wav';
  }
  return {
    resolved: resolveChart(chart, { inferBmsLNTypeWhenMissing: false }),
    decodedSamples: new Map(
      Object.entries(samples).map(([path, duration]) => [decodedSampleKey(path), { duration } as AudioBuffer]),
    ),
    wavCmdVolumeMultipliers: new Map(),
    playbackRate: 1,
    tempo: 1,
    bus: {
      mode: 'split',
      engine: 'native',
      stages: { key: true, bgm: true, master: true },
      volumes: { key: 1, bgm: 1 },
      compressorParams: DEFAULT_COMPRESSOR_PARAMS,
    },
  };
}

const IDENTITY: LoudnessCacheIdentity = {
  key: 'mix',
  analyzerVersion: 'a',
  chartHash: 'c',
  audioAssetsHash: 's',
  sampleRate: 48_000,
};

/** Deps whose measurement resolves when the test says, with a timer it fires by hand. */
function harness(measurement: LoudnessMeasurement = { integratedLufs: -12, truePeakDbtp: -1 }) {
  const store = createMemoryLoudnessMeasurementStore();
  const calls: string[] = [];
  const timers: Array<() => void> = [];
  let now = 1_000;
  let measureResult: () => Promise<LoudnessMeasurement> = async () => measurement;
  let measureProgress: (fraction: number) => void = () => {};
  const deps: Partial<PlayLoudnessDeps> = {
    measure: async (_input, _plan, onProgress) => {
      calls.push('measure');
      measureProgress = onProgress;
      return measureResult();
    },
    identity: async () => IDENTITY,
    store: () => store,
    now: () => now,
    setTimer: (callback) => {
      timers.push(callback);
      return () => {
        const index = timers.indexOf(callback);
        if (index >= 0) timers.splice(index, 1);
      };
    },
  };
  return {
    deps,
    store,
    calls,
    fireTimers: () => [...timers].forEach((timer) => timer()),
    timers,
    advance: (ms: number) => {
      now += ms;
    },
    setMeasure: (result: () => Promise<LoudnessMeasurement>) => {
      measureResult = result;
    },
    /** Reports the measurement in progress at `fraction`. */
    progress: (fraction: number) => measureProgress(fraction),
  };
}

function statuses() {
  const seen: PlayLoudnessStatus[] = [];
  return { seen, onStatus: (status: PlayLoudnessStatus) => seen.push(status) };
}

describe('analyzePlayLoudness', () => {
  it('uses a kept measurement without rendering or measuring', async () => {
    const h = harness();
    await h.store.set('mix', createLoudnessCacheRecord(IDENTITY, { integratedLufs: -24, truePeakDbtp: -12 }, 60, 0));
    const status = statuses();
    const analysis = analyzePlayLoudness(inputOf(), { deps: h.deps, onStatus: status.onStatus });
    expect(await analysis.settled).toBeCloseTo(10 ** (6 / 20));
    expect(analysis.gain()).toBeCloseTo(10 ** (6 / 20));
    expect(h.calls).toEqual([]);
    expect(status.seen).toEqual(['ready']);
    expect(h.timers).toEqual([]);
  });

  it('measures a mix it has not seen and keeps the measurement', async () => {
    const h = harness({ integratedLufs: -10, truePeakDbtp: -0.5 });
    const status = statuses();
    const analysis = analyzePlayLoudness(inputOf(), { deps: h.deps, onStatus: status.onStatus });
    expect(analysis.gain()).toBe(1);
    expect(await analysis.settled).toBeCloseTo(10 ** (-8 / 20));
    expect(h.calls).toEqual(['measure']);
    expect(status.seen).toEqual(['analyzing', 'ready']);
    await Promise.resolve();
    expect(await h.store.get('mix')).toMatchObject({ integratedLufs: -10, truePeakDbtp: -0.5, durationSeconds: 2 });
  });

  it("works the gain out for the play's #VOLWAV from one measurement taken before it", async () => {
    const h = harness({ integratedLufs: -24, truePeakDbtp: -12 });
    // Measured once at #VOLWAV 100, then kept: at #VOLWAV 50 the same record needs 6 dB more.
    expect(await analyzePlayLoudness(inputOf(), { deps: h.deps }).settled).toBeCloseTo(10 ** (6 / 20));
    const half = await analyzePlayLoudness(inputOf(), { deps: h.deps, chartGain: 0.5 }).settled;
    expect(half).toBeCloseTo(10 ** (12 / 20));
    expect(h.calls).toEqual(['measure']);
  });

  it('moves the target by the offset without measuring again', async () => {
    const h = harness({ integratedLufs: -10, truePeakDbtp: -0.5 });
    expect(await analyzePlayLoudness(inputOf(), { deps: h.deps }).settled).toBeCloseTo(10 ** (-8 / 20));
    expect(await analyzePlayLoudness(inputOf(), { deps: h.deps, offsetDb: 5 }).settled).toBeCloseTo(10 ** (-3 / 20));
    expect(h.calls).toEqual(['measure']);
  });

  it('logs each step and the settled gain with how it came out', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    try {
      const h = harness({ integratedLufs: -10, truePeakDbtp: -0.5 });
      await analyzePlayLoudness(inputOf(), { deps: h.deps }).settled;
      await Promise.resolve();
      const lines = info.mock.calls.map((call) => [call[3], call[4]] as const);
      // The write to the store lands on its own, so its line comes in no fixed place.
      const steps = lines.map(([message]) => message).filter((message) => message !== 'measurement kept');
      expect(steps).toEqual(['analysis started', 'cache miss: measuring', 'mix measured', 'gain settled']);
      expect(lines.map(([message]) => message)).toContain('measurement kept');
      expect(lines.find(([message]) => message === 'gain settled')![1]).toMatchObject({
        source: 'measurement',
        measuredLufs: -10,
        measuredTruePeakDbtp: -0.5,
        offsetDb: 0,
        requestedDb: -8,
        peakLimitedDb: -2.5,
        limitedBy: 'target',
        gainDb: -8,
      });
    } finally {
      info.mockRestore();
    }
  });

  it('logs why it settled at unity', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    try {
      const h = harness();
      const analysis = analyzePlayLoudness(inputOf(), { deps: h.deps });
      analysis.skip();
      await analysis.settled;
      const settledLine = info.mock.calls.find((call) => call[3] === 'gain settled at unity');
      expect(settledLine?.[4]).toMatchObject({ reason: 'skipped', gain: 1 });
    } finally {
      info.mockRestore();
    }
  });

  it('measures again when the kept record is stale or broken', async () => {
    const h = harness();
    await h.store.set('mix', {
      ...createLoudnessCacheRecord(IDENTITY, { integratedLufs: -24, truePeakDbtp: -12 }, 60, 0),
      mixVersion: 'old',
    });
    await analyzePlayLoudness(inputOf(), { deps: h.deps }).settled;
    expect(h.calls).toEqual(['measure']);
  });

  it('shares one measurement between plays of the same mix', async () => {
    const h = harness();
    let release: () => void = () => {};
    h.setMeasure(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ integratedLufs: -18, truePeakDbtp: -6 });
        }),
    );
    const first = analyzePlayLoudness(inputOf(), { deps: h.deps });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const second = analyzePlayLoudness(inputOf(), { deps: h.deps });
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    expect(await Promise.all([first.settled, second.settled])).toEqual([1, 1]);
    expect(h.calls).toEqual(['measure']);
  });

  it('reports its progress as the mix is measured, and 1 once the gain is settled', async () => {
    const h = harness();
    let release: () => void = () => {};
    h.setMeasure(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ integratedLufs: -18, truePeakDbtp: -6 });
        }),
    );
    const progress: number[] = [];
    const analysis = analyzePlayLoudness(inputOf(), {
      deps: h.deps,
      onProgress: (fraction) => progress.push(fraction),
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    h.progress(0.25);
    h.progress(0.2);
    h.progress(0.6);
    release();
    await analysis.settled;
    h.progress(0.9);
    expect(progress).toEqual([0.25, 0.6, 1]);
  });

  it('reports 1 at once from a kept measurement, and when it stops waiting', async () => {
    const h = harness();
    await h.store.set('mix', createLoudnessCacheRecord(IDENTITY, { integratedLufs: -18, truePeakDbtp: -6 }, 60, 0));
    const kept: number[] = [];
    await analyzePlayLoudness(inputOf(), { deps: h.deps, onProgress: (fraction) => kept.push(fraction) }).settled;
    expect(kept).toEqual([1]);
    const skipped: number[] = [];
    const analysis = analyzePlayLoudness(inputOf({ 'other.wav': 2 }), {
      deps: { ...h.deps, identity: async () => ({ ...IDENTITY, key: 'other' }) },
      onProgress: (fraction) => skipped.push(fraction),
    });
    analysis.skip();
    await analysis.settled;
    expect(skipped).toEqual([1]);
  });

  it('follows a shared measurement from where it has come', async () => {
    const h = harness();
    let release: () => void = () => {};
    h.setMeasure(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ integratedLufs: -18, truePeakDbtp: -6 });
        }),
    );
    const first = analyzePlayLoudness(inputOf(), { deps: h.deps });
    await new Promise((resolve) => setTimeout(resolve, 0));
    h.progress(0.4);
    const progress: number[] = [];
    const second = analyzePlayLoudness(inputOf(), { deps: h.deps, onProgress: (fraction) => progress.push(fraction) });
    await new Promise((resolve) => setTimeout(resolve, 0));
    h.progress(0.7);
    release();
    await Promise.all([first.settled, second.settled]);
    expect(progress).toEqual([0.4, 0.7, 1]);
    expect(h.calls).toEqual(['measure']);
  });

  it('plays at unity when the measurement fails, and leaves the mix alone for a while', async () => {
    const h = harness();
    h.setMeasure(async () => {
      throw new Error('Silent mix');
    });
    const status = statuses();
    expect(await analyzePlayLoudness(inputOf(), { deps: h.deps, onStatus: status.onStatus }).settled).toBe(1);
    expect(status.seen).toEqual(['analyzing', 'fallback']);
    expect(await h.store.get('mix')).toBeUndefined();
    // Again at once: nothing runs.
    h.calls.length = 0;
    expect(await analyzePlayLoudness(inputOf(), { deps: h.deps }).settled).toBe(1);
    expect(h.calls).toEqual([]);
    // After the backoff it is tried again.
    h.advance(LOUDNESS_FAILURE_BACKOFF_MS);
    h.setMeasure(async () => ({ integratedLufs: -18, truePeakDbtp: -6 }));
    expect(await analyzePlayLoudness(inputOf(), { deps: h.deps }).settled).toBe(1);
    expect(h.calls).toEqual(['measure']);
  });

  it('plays at unity when the wait runs out, and keeps the measurement for the next play', async () => {
    const h = harness();
    let release: () => void = () => {};
    h.setMeasure(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ integratedLufs: -12, truePeakDbtp: -1 });
        }),
    );
    const status = statuses();
    const analysis = analyzePlayLoudness(inputOf(), { deps: h.deps, onStatus: status.onStatus });
    await new Promise((resolve) => setTimeout(resolve, 0));
    h.fireTimers();
    expect(await analysis.settled).toBe(1);
    expect(status.seen).toEqual(['analyzing', 'fallback']);
    // The measurement finishes after the play moved on, and the next play uses it.
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await h.store.get('mix')).toMatchObject({ integratedLufs: -12 });
    expect(await analyzePlayLoudness(inputOf(), { deps: h.deps }).settled).toBeCloseTo(10 ** (-6 / 20));
    expect(h.calls).toEqual(['measure']);
  });

  it('plays at unity once skipped, and the gain no longer moves', async () => {
    const h = harness();
    const analysis = analyzePlayLoudness(inputOf(), { deps: h.deps });
    analysis.skip();
    expect(await analysis.settled).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(analysis.gain()).toBe(1);
  });

  it('measures a mix without the samples that did not decode, as the play sounds it', async () => {
    const h = harness({ integratedLufs: -12, truePeakDbtp: -1 });
    const settled = await analyzePlayLoudness(inputOf({ 'bgm.wav': 2 }, true), { deps: h.deps }).settled;
    expect(settled).toBeCloseTo(10 ** (-6 / 20));
    expect(h.calls).toEqual(['measure']);
  });

  it('plays at unity without analysing when no sample decoded or the mix is too short', async () => {
    const h = harness();
    expect(await analyzePlayLoudness(inputOf({}), { deps: h.deps }).settled).toBe(1);
    expect(await analyzePlayLoudness(inputOf({ 'bgm.wav': 0.1 }), { deps: h.deps }).settled).toBe(1);
    expect(h.calls).toEqual([]);
  });

  it('measures without keeping when there is no cache key', async () => {
    const h = harness();
    h.deps.identity = async () => {
      throw new Error('Web Crypto is unavailable');
    };
    expect(await analyzePlayLoudness(inputOf(), { deps: h.deps }).settled).toBeCloseTo(10 ** (-6 / 20));
    expect(h.calls).toEqual(['measure']);
    expect(await h.store.get('mix')).toBeUndefined();
  });
});

describe('startPlayLoudnessAnalysis', () => {
  function playContext(options: Record<string, unknown>) {
    const input = inputOf();
    return {
      options: { loudnessNormalization: true, ...options },
      preparedChart: {
        resolvedChart: input.resolved,
        defaultChart: input.resolved,
        everyBranch: input.resolved,
        totalSeconds: 2,
      },
      disposed: false,
      audioBus: {
        getMode: () => 'split',
        getEngine: () => 'low-latency',
        getStageEnabled: () => true,
        getBusVolume: () => 1,
        getCompressorParams: (compressor: 'key') => DEFAULT_COMPRESSOR_PARAMS[compressor],
        getMasterGain: () => 1,
      },
      decodedSamples: input.decodedSamples,
      wavCmdVolumeMultipliers: input.wavCmdVolumeMultipliers,
      bmsonSlicePlayback: undefined,
      tempo: 1,
      playbackTempo: 1,
    } as unknown as Parameters<typeof startPlayLoudnessAnalysis>[0];
  }

  it('runs only with normalization on, for a mix it reproduces', async () => {
    expect(startPlayLoudnessAnalysis(playContext({ loudnessNormalization: false }))).toBeUndefined();
    expect(startPlayLoudnessAnalysis(playContext({ judgeTimingAutoAdjust: 'LR2-SILENT' }))).toBeUndefined();
    expect(startPlayLoudnessAnalysis(playContext({ nonstop: {} }))).toBeUndefined();
    const practice = playContext({ practiceRange: { startMs: 0, endMs: 1000 } });
    (practice.preparedChart as { practicePlayStartSeconds?: number }).practicePlayStartSeconds = 0;
    expect(startPlayLoudnessAnalysis(practice)).toBeUndefined();
    expect(startPlayLoudnessAnalysis({ ...playContext({}), disposed: true })).toBeUndefined();
    const analysis = startPlayLoudnessAnalysis(playContext({ loudnessAnalysisWaitMs: 1 }));
    expect(analysis).toBeDefined();
    analysis!.skip();
    expect(await analysis!.settled).toBe(1);
  });
});

describe('applyPlayLoudnessGain', () => {
  function bus() {
    let gain = 3;
    return {
      setNormalizationGain: (value: number) => {
        gain = value;
      },
      getNormalizationGain: () => gain,
    };
  }

  it('sets the settled gain, or unity without an analysis', async () => {
    const h = harness({ integratedLufs: -24, truePeakDbtp: -12 });
    const analysis = analyzePlayLoudness(inputOf(), { deps: h.deps });
    await analysis.settled;
    const withAnalysis = bus();
    applyPlayLoudnessGain(withAnalysis, analysis);
    expect(withAnalysis.getNormalizationGain()).toBeCloseTo(10 ** (6 / 20));
    const without = bus();
    applyPlayLoudnessGain(without, undefined);
    expect(without.getNormalizationGain()).toBe(1);
  });

  it('stops a wait still running, so the chart starts at unity', async () => {
    const h = harness();
    h.deps.measure = () => new Promise(() => {});
    const analysis = analyzePlayLoudness(inputOf(), { deps: h.deps });
    const target = bus();
    applyPlayLoudnessGain(target, analysis);
    expect(target.getNormalizationGain()).toBe(1);
    expect(await analysis.settled).toBe(1);
  });
});

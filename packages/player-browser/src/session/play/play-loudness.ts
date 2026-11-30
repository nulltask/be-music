/**
 * A play's loudness normalization (`PlaySessionOptions.loudnessNormalization`): while the play loads, finds the gain
 * that brings its AUTO play mix to the target — from a kept measurement, or by rendering the mix offline and measuring
 * it with ffmpeg.wasm — within a time limit, and settles on unity whenever it cannot. The chart starts once the gain is
 * settled, and the gain stays for the whole play.
 *
 * Several plays of the same mix share one measurement (single flight); a mix whose measurement failed is not measured
 * again for a while in this page. A measurement that has started in ffmpeg finishes and is kept even when its play
 * stopped waiting; one still queued behind another ffmpeg job is dropped.
 */
import { logger } from '../../logger.ts';
import type { AudioBusHandle } from '../../runtime/audio-bus.ts';
import {
  LoudnessMeasurementCancelledError,
  LOUDNESS_ANALYZER_VERSION,
  measureLoudness,
  prepareLoudnessMeasurement,
} from '../../media/loudness-measure.ts';
import {
  calculateNormalizationGain,
  clampLoudnessOffsetDb,
  encodeStereoF32LE,
  explainNormalizationGain,
  offsetLoudnessMeasurement,
  LOUDNESS_ANALYSIS_SAMPLE_RATE,
  type LoudnessMeasurement,
  type StereoPCMSource,
} from '../../runtime/loudness.ts';
import {
  createLoudnessCacheRecord,
  isValidLoudnessCacheRecord,
  loudnessMeasurementStore,
  resolveLoudnessCacheIdentity,
  type LoudnessCacheIdentity,
  type LoudnessMeasurementStore,
} from '../../runtime/loudness-cache.ts';
import {
  planLoudnessMix,
  renderLoudnessMix,
  resolveLoudnessMixFrames,
  snapshotAudioBusSettings,
  type LoudnessMixInput,
  type LoudnessMixPlan,
} from '../../runtime/loudness-render.ts';
import {
  isSilentJudgeTimingPlay,
  practiceSampleWindow,
  samplePlaybackRate,
  type PlayMediaContext,
} from './play-media.ts';

const log = logger('loudness');

/** `analyzing` while the mix is rendered and measured; then `ready` (a measured gain) or `fallback` (unity). */
export type PlayLoudnessStatus = 'analyzing' | 'ready' | 'fallback';

/** How long the chart waits for the analysis by default. */
export const DEFAULT_LOUDNESS_ANALYSIS_WAIT_MS = 15_000;
/** How long ffmpeg may run one measurement. */
export const LOUDNESS_MEASURE_TIMEOUT_MS = 30_000;
/** How long a mix whose measurement failed is left alone before it is tried again. */
export const LOUDNESS_FAILURE_BACKOFF_MS: number = 5 * 60_000;

/** What the analysis runs on; tests replace parts of it. */
export interface PlayLoudnessDeps {
  render(input: LoudnessMixInput, plan: LoudnessMixPlan): Promise<StereoPCMSource>;
  measure(pcm: Uint8Array, options: { timeoutMs: number; isCancelled: () => boolean }): Promise<LoudnessMeasurement>;
  /** Gets {@link measure} ready (loads ffmpeg) while the mix renders. */
  prepareMeasure(): void;
  identity(input: LoudnessMixInput, plan: LoudnessMixPlan, analyzerVersion: string): Promise<LoudnessCacheIdentity>;
  store(): LoudnessMeasurementStore;
  now(): number;
  /** Calls `callback` after `ms`; returns what cancels it. */
  setTimer(callback: () => void, ms: number): () => void;
}

const DEFAULT_DEPS: PlayLoudnessDeps = {
  render: renderLoudnessMix,
  measure: measureLoudness,
  prepareMeasure: () => prepareLoudnessMeasurement(),
  identity: resolveLoudnessCacheIdentity,
  store: loudnessMeasurementStore,
  now: () => Date.now(),
  setTimer: (callback, ms) => {
    const handle = setTimeout(callback, ms);
    return () => clearTimeout(handle);
  },
};

export interface PlayLoudnessOptions {
  /** How long to wait before settling on unity ({@link DEFAULT_LOUDNESS_ANALYSIS_WAIT_MS}). */
  waitLimitMs?: number;
  onStatus?: (status: PlayLoudnessStatus) => void;
  /**
   * The play's master gain (`#VOLWAV`, with a Bemuse ReplayGain folded in), linear; 1 by default. The mix is measured
   * before it, and the gain is worked out for the mix at it, so a measurement holds whatever `#VOLWAV` is.
   */
  chartGain?: number;
  /** The user's offset to the target, in dB (`clampLoudnessOffsetDb`); 0 by default. Not part of the measurement. */
  offsetDb?: number;
  deps?: Partial<PlayLoudnessDeps>;
}

/** One play's analysis. */
export interface PlayLoudnessAnalysis {
  /** Resolves with the gain once it is settled; never rejects. */
  readonly settled: Promise<number>;
  /** The settled gain; 1 until then. */
  gain(): number;
  /** Stops waiting: the play plays at unity. A measurement ffmpeg has started still finishes and is kept. */
  skip(): void;
}

/** Measurements in progress, by cache key. */
const inFlight = new Map<string, Promise<LoudnessMeasurement>>();
/** When each mix's measurement last failed, by cache key. */
const failedAt = new Map<string, number>();

/** Forgets the measurements in progress and the failures (tests). */
export function resetPlayLoudnessState(): void {
  inFlight.clear();
  failedAt.clear();
}

/** A number for the log: two decimals, `-inf` / `nan` spelled out. */
const logNumber = (value: number): number | string =>
  Number.isFinite(value) ? Math.round(value * 100) / 100 : String(value);
/** A linear gain in dB, for the log. */
const logDb = (gain: number): number | string => logNumber(20 * Math.log10(gain));

/** Why a play settled on unity, as the log names it. */
type LoudnessFallbackReason = 'wait limit' | 'skipped' | 'failed' | 'failed recently';

/**
 * Starts the analysis of the play `input` describes (see the module comment). Each step is logged under the
 * `loudness` scope at info level (the browser's console shows it by default): the plan, the cache lookup, the render
 * and the measurement with their times, and the settled gain with how it came out of the measurement.
 */
export function analyzePlayLoudness(input: LoudnessMixInput, options: PlayLoudnessOptions = {}): PlayLoudnessAnalysis {
  const deps: PlayLoudnessDeps = { ...DEFAULT_DEPS, ...options.deps };
  const chartGain = options.chartGain ?? 1;
  const offsetDb = clampLoudnessOffsetDb(options.offsetDb);
  const startedAt = deps.now();
  let gain = 1;
  let finished = false;
  let resolveSettled: (gain: number) => void = () => {};
  const settled = new Promise<number>((resolve) => {
    resolveSettled = resolve;
  });
  let stopTimer: () => void = () => {};
  const settle = (status: 'ready' | 'fallback', value: number, details: Record<string, unknown>): void => {
    if (finished) return;
    finished = true;
    stopTimer();
    gain = value;
    log.info(status === 'ready' ? 'gain settled' : 'gain settled at unity', {
      ...details,
      gainDb: logDb(value),
      gain: logNumber(value),
      waitedMs: deps.now() - startedAt,
    });
    options.onStatus?.(status);
    resolveSettled(value);
  };
  /** Settles on the gain for `measurement` (taken before `#VOLWAV`) heard at the play's `#VOLWAV`. */
  const settleMeasured = (source: 'cache' | 'measurement', measurement: LoudnessMeasurement): void => {
    const heard = offsetLoudnessMeasurement(measurement, chartGain);
    const breakdown = heard === undefined ? undefined : explainNormalizationGain(heard, offsetDb);
    settle('ready', calculateNormalizationGain(true, heard, offsetDb), {
      source,
      measuredLufs: logNumber(measurement.integratedLufs),
      measuredTruePeakDbtp: logNumber(measurement.truePeakDbtp),
      chartGainDb: logDb(chartGain),
      offsetDb,
      ...(breakdown !== undefined
        ? {
            requestedDb: logNumber(breakdown.requestedDb),
            peakLimitedDb: logNumber(breakdown.peakLimitedDb),
            limitedBy: breakdown.limitedBy,
          }
        : { limitedBy: 'silent at #VOLWAV' }),
    });
  };
  const fallback = (reason: LoudnessFallbackReason, error?: unknown): void => {
    settle('fallback', 1, { reason, ...(error !== undefined ? { error } : {}) });
  };
  stopTimer = deps.setTimer(() => fallback('wait limit'), options.waitLimitMs ?? DEFAULT_LOUDNESS_ANALYSIS_WAIT_MS);

  const measure = (
    plan: LoudnessMixPlan,
    identity: LoudnessCacheIdentity | undefined,
  ): Promise<LoudnessMeasurement> => {
    const job = (async () => {
      const renderStartedAt = deps.now();
      // ffmpeg loads beside the render, so the measurement starts as soon as the mix is ready.
      deps.prepareMeasure();
      let rendered: StereoPCMSource | undefined = await deps.render(input, plan);
      const pcm = encodeStereoF32LE(rendered);
      const durationSeconds = rendered.length / LOUDNESS_ANALYSIS_SAMPLE_RATE;
      rendered = undefined;
      const measureStartedAt = deps.now();
      log.info('mix rendered', {
        seconds: logNumber(durationSeconds),
        pcmMiB: logNumber(pcm.byteLength / (1024 * 1024)),
        renderMs: measureStartedAt - renderStartedAt,
      });
      // Past the wait the play has moved on: a job still queued behind another ffmpeg job does not run.
      const measurement = await deps.measure(pcm, {
        timeoutMs: LOUDNESS_MEASURE_TIMEOUT_MS,
        isCancelled: () => finished,
      });
      log.info('mix measured', {
        integratedLufs: logNumber(measurement.integratedLufs),
        truePeakDbtp: logNumber(measurement.truePeakDbtp),
        measureMs: deps.now() - measureStartedAt,
        analyzer: LOUDNESS_ANALYZER_VERSION,
      });
      if (identity !== undefined) {
        const record = createLoudnessCacheRecord(identity, measurement, durationSeconds, deps.now());
        void deps
          .store()
          .set(identity.key, record)
          .then(
            () => log.info('measurement kept', { key: identity.key.slice(0, 12) }),
            (error: unknown) => log.warn('measurement not kept', error),
          );
      }
      return measurement;
    })();
    if (identity !== undefined) {
      const key = identity.key;
      inFlight.set(key, job);
      job.then(
        () => {
          inFlight.delete(key);
          failedAt.delete(key);
        },
        (error: unknown) => {
          inFlight.delete(key);
          if (error instanceof LoudnessMeasurementCancelledError) {
            log.info('measurement dropped: the play stopped waiting before ffmpeg ran it');
          } else {
            failedAt.set(key, deps.now());
          }
        },
      );
    }
    return job;
  };

  void (async () => {
    try {
      const plan = planLoudnessMix(input);
      // A sample that did not decode is silent in the play too: the mix is measured without it, as the play sounds.
      log.info('analysis started', {
        sounds: plan.sounds.length,
        mixSeconds: logNumber(plan.endSeconds),
        missingSamples: plan.missingSampleKeys.length,
        chartGainDb: logDb(chartGain),
        compressor: input.bus.mode,
        tempo: input.tempo,
      });
      resolveLoudnessMixFrames(plan);
      // Without Web Crypto the mix still measures, it is just not kept.
      const identity = await deps.identity(input, plan, LOUDNESS_ANALYZER_VERSION).catch((error: unknown) => {
        log.info('no cache key: measuring without keeping the result', error);
        return undefined;
      });
      if (finished) return;
      if (identity !== undefined) {
        const record = await deps
          .store()
          .get(identity.key)
          .catch(() => undefined);
        if (finished) return;
        if (isValidLoudnessCacheRecord(record, identity)) {
          log.info('cache hit', {
            key: identity.key.slice(0, 12),
            analyzedAt: new Date(record.analyzedAt).toISOString(),
          });
          settleMeasured('cache', record);
          return;
        }
        const failed = failedAt.get(identity.key);
        if (failed !== undefined && deps.now() - failed < LOUDNESS_FAILURE_BACKOFF_MS && !inFlight.has(identity.key)) {
          log.info('this mix failed to measure recently; not trying again yet', {
            retryInMs: LOUDNESS_FAILURE_BACKOFF_MS - (deps.now() - failed),
          });
          fallback('failed recently');
          return;
        }
      }
      const pending = identity !== undefined ? inFlight.get(identity.key) : undefined;
      log.info(
        pending !== undefined ? 'cache miss: joining the measurement in progress' : 'cache miss: measuring',
        identity !== undefined ? { key: identity.key.slice(0, 12) } : {},
      );
      options.onStatus?.('analyzing');
      settleMeasured('measurement', await (pending ?? measure(plan, identity)));
    } catch (error) {
      if (!finished) log.warn('loudness analysis failed', error);
      fallback('failed', error);
    }
  })();

  return {
    settled,
    gain: () => gain,
    skip: () => fallback('skipped'),
  };
}

/**
 * Starts the loudness analysis of a play whose samples have decoded (`PlaySession.load`), when the play has
 * normalization on. A play that sounds a mix the analysis does not reproduce runs none and plays at unity: LR2's SILENT
 * (no samples), a NONSTOP course (its stage fades and FIT rates) and a PRACTICE play of picked bars (it decodes only
 * their samples).
 */
export function startPlayLoudnessAnalysis(
  ctx: Pick<
    PlayMediaContext,
    | 'options'
    | 'chart'
    | 'resolvedChart'
    | 'preparedChart'
    | 'disposed'
    | 'audioBus'
    | 'decodedSamples'
    | 'wavCmdVolumeMultipliers'
    | 'bmsonSlicePlayback'
    | 'tempo'
    | 'playbackTempo'
  >,
): PlayLoudnessAnalysis | undefined {
  const { options } = ctx;
  if (options.loudnessNormalization !== true || ctx.disposed) return undefined;
  const chart = ctx.resolvedChart ?? ctx.chart?.chart;
  if (chart === undefined || ctx.audioBus === undefined || ctx.preparedChart === undefined) return undefined;
  const unsupported = isSilentJudgeTimingPlay(options)
    ? 'LR2 SILENT'
    : options.nonstop !== undefined
      ? 'NONSTOP course'
      : practiceSampleWindow(ctx) !== undefined
        ? 'PRACTICE play of picked bars'
        : undefined;
  if (unsupported !== undefined) {
    log.info("not analyzed: the analysis does not reproduce this play's mix; playing at unity", { play: unsupported });
    return undefined;
  }
  return analyzePlayLoudness(
    {
      chart,
      resolved: ctx.preparedChart.resolvedChart,
      decodedSamples: ctx.decodedSamples,
      wavCmdVolumeMultipliers: ctx.wavCmdVolumeMultipliers,
      ...(ctx.bmsonSlicePlayback !== undefined ? { bmsonSlicePlayback: ctx.bmsonSlicePlayback } : {}),
      playbackRate: samplePlaybackRate(ctx),
      tempo: ctx.playbackTempo ?? ctx.tempo,
      bus: snapshotAudioBusSettings(ctx.audioBus),
    },
    {
      ...(options.loudnessAnalysisWaitMs !== undefined ? { waitLimitMs: options.loudnessAnalysisWaitMs } : {}),
      ...(options.onLoudnessAnalysis !== undefined ? { onStatus: options.onLoudnessAnalysis } : {}),
      chartGain: ctx.audioBus.getMasterGain(),
      ...(options.loudnessOffsetDb !== undefined ? { offsetDb: options.loudnessOffsetDb } : {}),
    },
  );
}

/**
 * Sets the play's normalization gain as its chart starts (`PlaySession.start`): the settled gain of `analysis`, or unity
 * without one. Any wait still running stops first, so the gain cannot move once the chart plays.
 */
export function applyPlayLoudnessGain(
  bus: Pick<AudioBusHandle, 'setNormalizationGain' | 'getNormalizationGain'> | undefined,
  analysis: PlayLoudnessAnalysis | undefined,
): void {
  analysis?.skip();
  if (bus === undefined) return;
  bus.setNormalizationGain(analysis?.gain() ?? 1);
  if (analysis !== undefined) {
    const applied = bus.getNormalizationGain();
    log.info('normalization gain applied as the chart starts', { gainDb: logDb(applied), gain: logNumber(applied) });
  }
}

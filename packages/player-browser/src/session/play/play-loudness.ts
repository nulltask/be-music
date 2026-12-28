/**
 * A play's loudness normalization (`PlaySessionOptions.loudnessNormalization`): while the play loads, finds the gain
 * that brings its AUTO play mix to the target — from a kept measurement, or by rendering the mix offline and measuring
 * it (`runtime/loudness-meter.ts`) — within a time limit, and settles on unity whenever it cannot. The chart starts once
 * the gain is settled, and the gain stays for the whole play.
 *
 * Several plays of the same mix share one measurement (single flight); a mix whose measurement failed is not measured
 * again for a while in this page. A measurement finishes and is kept even when its play stopped waiting.
 */
import { logger } from '../../logger.ts';
import type { AudioBusHandle } from '../../runtime/audio-bus.ts';
import { LOUDNESS_ANALYZER_VERSION } from '../../runtime/loudness-meter.ts';
import {
  calculateNormalizationGain,
  clampLoudnessOffsetDb,
  explainNormalizationGain,
  offsetLoudnessMeasurement,
  type LoudnessMeasurement,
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
  measureLoudnessMix,
  planLoudnessMix,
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
/** How long a mix whose measurement failed is left alone before it is tried again. */
export const LOUDNESS_FAILURE_BACKOFF_MS: number = 5 * 60_000;

/** What the analysis runs on; tests replace parts of it. */
export interface PlayLoudnessDeps {
  /** Renders the mix and measures it, reporting how much is done (0 to 1) through `onProgress`. */
  measure(
    input: LoudnessMixInput,
    plan: LoudnessMixPlan,
    onProgress: (fraction: number) => void,
  ): Promise<LoudnessMeasurement>;
  identity(input: LoudnessMixInput, plan: LoudnessMixPlan, analyzerVersion: string): Promise<LoudnessCacheIdentity>;
  store(): LoudnessMeasurementStore;
  now(): number;
  /** Calls `callback` after `ms`; returns what cancels it. */
  setTimer(callback: () => void, ms: number): () => void;
}

const DEFAULT_DEPS: PlayLoudnessDeps = {
  measure: (input, plan, onProgress) => measureLoudnessMix(input, plan, { onProgress }),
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
   * How far the analysis has come, 0 to 1, for the play's loading progress: it grows as the mix renders and is measured,
   * and is 1 once the gain is settled (a kept measurement settles it at once).
   */
  onProgress?: (fraction: number) => void;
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
  /** Stops waiting: the play plays at unity. A measurement under way still finishes and is kept. */
  skip(): void;
}

/** A measurement in progress: plays that join it follow its progress. */
interface MeasurementInFlight {
  readonly job: Promise<LoudnessMeasurement>;
  /** How far it has come, 0 to 1. */
  progress(): number;
  readonly listeners: Set<(fraction: number) => void>;
}

/** Measurements in progress, by cache key. */
const inFlight = new Map<string, MeasurementInFlight>();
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
 * `loudness` scope at info level (the browser's console shows it by default): the plan, the cache lookup, the
 * measurement with its time, and the settled gain with how it came out of the measurement.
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
  let progress = 0;
  const reportProgress = (fraction: number): void => {
    if (finished || !(fraction > progress)) return;
    progress = Math.min(1, fraction);
    options.onProgress?.(progress);
  };
  const settle = (status: 'ready' | 'fallback', value: number, details: Record<string, unknown>): void => {
    if (finished) return;
    stopTimer();
    if (progress < 1) {
      progress = 1;
      options.onProgress?.(1);
    }
    finished = true;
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

  const measure = (plan: LoudnessMixPlan, identity: LoudnessCacheIdentity | undefined): MeasurementInFlight => {
    const listeners = new Set([reportProgress]);
    let done = 0;
    const onProgress = (fraction: number): void => {
      done = Math.max(done, fraction);
      for (const listener of listeners) listener(done);
    };
    const job = (async () => {
      const startedAt = deps.now();
      const measurement = await deps.measure(input, plan, onProgress);
      const durationSeconds = resolveLoudnessMixFrames(plan) / plan.sampleRate;
      log.info('mix measured', {
        seconds: logNumber(durationSeconds),
        integratedLufs: logNumber(measurement.integratedLufs),
        truePeakDbtp: logNumber(measurement.truePeakDbtp),
        measureMs: deps.now() - startedAt,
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
    const entry: MeasurementInFlight = { job, progress: () => done, listeners };
    if (identity !== undefined) {
      const key = identity.key;
      inFlight.set(key, entry);
      job.then(
        () => {
          inFlight.delete(key);
          failedAt.delete(key);
        },
        () => {
          inFlight.delete(key);
          failedAt.set(key, deps.now());
        },
      );
    }
    return entry;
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
      const running = pending ?? measure(plan, identity);
      if (pending !== undefined) {
        // Joining a measurement under way: follow it from where it has come.
        running.listeners.add(reportProgress);
        reportProgress(running.progress());
      }
      settleMeasured('measurement', await running.job);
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
 * their samples). `onProgress` follows the analysis for the play's loading progress
 * ({@link PlayLoudnessOptions.onProgress}).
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
    | 'synthesizedSamples'
    | 'synthesizedVoices'
    | 'midiFiles'
    | 'tempo'
    | 'playbackTempo'
  >,
  onProgress?: (fraction: number) => void,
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
      ...(ctx.synthesizedSamples !== undefined ? { synthesizedSamples: ctx.synthesizedSamples } : {}),
      ...(ctx.synthesizedVoices !== undefined ? { synthesizedVoices: ctx.synthesizedVoices } : {}),
      midiFiles: ctx.midiFiles,
      playbackRate: samplePlaybackRate(ctx),
      tempo: ctx.playbackTempo,
      bus: snapshotAudioBusSettings(ctx.audioBus),
    },
    {
      ...(options.loudnessAnalysisWaitMs !== undefined ? { waitLimitMs: options.loudnessAnalysisWaitMs } : {}),
      ...(options.onLoudnessAnalysis !== undefined ? { onStatus: options.onLoudnessAnalysis } : {}),
      ...(onProgress !== undefined ? { onProgress } : {}),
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

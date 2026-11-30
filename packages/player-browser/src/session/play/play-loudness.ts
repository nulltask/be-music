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
import {
  LoudnessMeasurementCancelledError,
  LOUDNESS_ANALYZER_VERSION,
  measureLoudness,
} from '../../media/loudness-measure.ts';
import {
  calculateNormalizationGain,
  encodeStereoF32LE,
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
  identity(input: LoudnessMixInput, plan: LoudnessMixPlan, analyzerVersion: string): Promise<LoudnessCacheIdentity>;
  store(): LoudnessMeasurementStore;
  now(): number;
  /** Calls `callback` after `ms`; returns what cancels it. */
  setTimer(callback: () => void, ms: number): () => void;
}

const DEFAULT_DEPS: PlayLoudnessDeps = {
  render: renderLoudnessMix,
  measure: measureLoudness,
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

/** Starts the analysis of the play `input` describes (see the module comment). */
export function analyzePlayLoudness(input: LoudnessMixInput, options: PlayLoudnessOptions = {}): PlayLoudnessAnalysis {
  const deps: PlayLoudnessDeps = { ...DEFAULT_DEPS, ...options.deps };
  let gain = 1;
  let finished = false;
  let resolveSettled: (gain: number) => void = () => {};
  const settled = new Promise<number>((resolve) => {
    resolveSettled = resolve;
  });
  let stopTimer: () => void = () => {};
  /** The gain for `measurement` (taken before `#VOLWAV`) heard at the play's `#VOLWAV`. */
  const gainFor = (measurement: LoudnessMeasurement): number =>
    calculateNormalizationGain(true, offsetLoudnessMeasurement(measurement, options.chartGain ?? 1));
  const finish = (status: 'ready' | 'fallback', value = 1): void => {
    if (finished) return;
    finished = true;
    stopTimer();
    gain = value;
    options.onStatus?.(status);
    resolveSettled(value);
  };
  stopTimer = deps.setTimer(() => {
    log.info('loudness analysis took too long; playing at unity');
    finish('fallback');
  }, options.waitLimitMs ?? DEFAULT_LOUDNESS_ANALYSIS_WAIT_MS);

  const measure = (
    plan: LoudnessMixPlan,
    identity: LoudnessCacheIdentity | undefined,
  ): Promise<LoudnessMeasurement> => {
    const job = (async () => {
      let rendered: StereoPCMSource | undefined = await deps.render(input, plan);
      const pcm = encodeStereoF32LE(rendered);
      const durationSeconds = rendered.length / LOUDNESS_ANALYSIS_SAMPLE_RATE;
      rendered = undefined;
      // Past the wait the play has moved on: a job still queued behind another ffmpeg job does not run.
      const measurement = await deps.measure(pcm, {
        timeoutMs: LOUDNESS_MEASURE_TIMEOUT_MS,
        isCancelled: () => finished,
      });
      if (identity !== undefined) {
        const record = createLoudnessCacheRecord(identity, measurement, durationSeconds, deps.now());
        void deps
          .store()
          .set(identity.key, record)
          .catch((error: unknown) => log.debug('loudness measurement not kept', error));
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
          if (!(error instanceof LoudnessMeasurementCancelledError)) failedAt.set(key, deps.now());
        },
      );
    }
    return job;
  };

  void (async () => {
    try {
      const plan = planLoudnessMix(input);
      // A sample that did not decode is silent in the play too: the mix is measured without it, as the play sounds.
      if (plan.missingSampleKeys.length > 0)
        log.debug('measuring without missing samples', { missing: plan.missingSampleKeys.length });
      resolveLoudnessMixFrames(plan);
      // Without Web Crypto the mix still measures, it is just not kept.
      const identity = await deps.identity(input, plan, LOUDNESS_ANALYZER_VERSION).catch((error: unknown) => {
        log.debug('loudness cache key unavailable', error);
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
          finish('ready', gainFor(record));
          return;
        }
        const failed = failedAt.get(identity.key);
        if (failed !== undefined && deps.now() - failed < LOUDNESS_FAILURE_BACKOFF_MS && !inFlight.has(identity.key)) {
          finish('fallback');
          return;
        }
      }
      options.onStatus?.('analyzing');
      const measurement = await ((identity !== undefined ? inFlight.get(identity.key) : undefined) ??
        measure(plan, identity));
      finish('ready', gainFor(measurement));
    } catch (error) {
      if (!finished) log.info('loudness analysis failed; playing at unity', error);
      finish('fallback');
    }
  })();

  return {
    settled,
    gain: () => gain,
    skip: () => finish('fallback'),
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
  if (isSilentJudgeTimingPlay(options) || options.nonstop !== undefined || practiceSampleWindow(ctx) !== undefined) {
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
    },
  );
}

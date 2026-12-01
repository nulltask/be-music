/**
 * Loudness normalization (ReplayGain 2.0 style): one fixed gain per chart, from the integrated loudness and true peak
 * of its AUTO play mix. The mix is rendered offline (`loudness-render.ts`) and measured after ITU-R BS.1770
 * (`loudness-meter.ts`); this module holds the policy and the gain.
 */

/**
 * The rate the analysis mix renders at when it plays no decoded sample. Otherwise it renders at the rate its samples
 * decoded at (the play's `AudioContext`'s), which needs no resampling (`planLoudnessMix`).
 */
export const LOUDNESS_DEFAULT_ANALYSIS_SAMPLE_RATE = 48_000;
/** The analysis mix is stereo, as the play's bus is. */
export const LOUDNESS_ANALYSIS_CHANNELS = 2;
/** Shortest mix measured: one 400 ms gating block. A shorter mix has no integrated loudness. */
export const LOUDNESS_MIN_ANALYSIS_SECONDS = 0.4;
/**
 * Largest mix rendered, as stereo 32-bit PCM (96 MiB: about 4 min 22 s at 48 kHz, 4 min 45 s at 44.1 kHz). Its
 * segments are in memory at once, so a longer chart plays at unity.
 */
export const LOUDNESS_MAX_ANALYSIS_PCM_BYTES: number = 96 * 1024 * 1024;

/**
 * Be-Music's normalization policy. The target is ReplayGain 2.0's reference level; the peak ceiling and the boost cap
 * are Be-Music's own: a sample's timing in play can differ from the analysis, so the ceiling leaves 3 dB, and a very
 * quiet chart is not lifted by more than 12 dB.
 */
export const LOUDNESS_POLICY = {
  targetLufs: -18,
  peakCeilingDbtp: -3,
  maxBoostDb: 12,
} as const;

/** The most the user's offset moves the target, either way, in dB ({@link clampLoudnessOffsetDb}). */
export const LOUDNESS_OFFSET_MAX_DB: number = 12;

/**
 * The user's offset to the target (`PlaySessionOptions.loudnessOffsetDb`), within ±{@link LOUDNESS_OFFSET_MAX_DB};
 * 0 for anything not a finite number.
 */
export function clampLoudnessOffsetDb(offsetDb: number | undefined): number {
  if (offsetDb === undefined || !Number.isFinite(offsetDb)) return 0;
  return Math.min(LOUDNESS_OFFSET_MAX_DB, Math.max(-LOUDNESS_OFFSET_MAX_DB, offsetDb));
}

/** What the analysis measures of a mix: its integrated loudness (LUFS) and true peak (dBTP). */
export interface LoudnessMeasurement {
  readonly integratedLufs: number;
  readonly truePeakDbtp: number;
}

/** How the normalization gain comes out of a measurement ({@link explainNormalizationGain}), in dB. */
export interface NormalizationGainBreakdown {
  /** What brings the integrated loudness to the target moved by the offset. */
  readonly requestedDb: number;
  /** The most that keeps the true peak at the ceiling. */
  readonly peakLimitedDb: number;
  /** The smallest of the three, and so the gain applied. */
  readonly appliedDb: number;
  /** Which bound set {@link appliedDb}: the target, the peak ceiling or the boost cap. */
  readonly limitedBy: 'target' | 'peak' | 'boost';
}

/**
 * The gain that brings `measurement` to the target moved by `offsetDb` (the user's, {@link clampLoudnessOffsetDb}),
 * and why: the target plus the offset minus the integrated loudness, but no more than keeps the true peak at the
 * ceiling and no more than the boost cap, whatever the offset. `undefined` for a non-finite measurement.
 */
export function explainNormalizationGain(
  measurement: LoudnessMeasurement,
  offsetDb = 0,
): NormalizationGainBreakdown | undefined {
  const { integratedLufs, truePeakDbtp } = measurement;
  if (!Number.isFinite(integratedLufs) || !Number.isFinite(truePeakDbtp)) return undefined;
  const requestedDb = LOUDNESS_POLICY.targetLufs + clampLoudnessOffsetDb(offsetDb) - integratedLufs;
  const peakLimitedDb = LOUDNESS_POLICY.peakCeilingDbtp - truePeakDbtp;
  const appliedDb = Math.min(requestedDb, peakLimitedDb, LOUDNESS_POLICY.maxBoostDb);
  const limitedBy = appliedDb === requestedDb ? 'target' : appliedDb === peakLimitedDb ? 'peak' : 'boost';
  return { requestedDb, peakLimitedDb, appliedDb, limitedBy };
}

/** The gain (in dB) {@link explainNormalizationGain} applies; `undefined` for a non-finite measurement. */
export function resolveNormalizationGainDb(measurement: LoudnessMeasurement, offsetDb = 0): number | undefined {
  return explainNormalizationGain(measurement, offsetDb)?.appliedDb;
}

/**
 * `measurement` of a mix played `gain` (linear) louder or quieter: its loudness and true peak both move by the gain in
 * dB, since a fixed gain after the mix's compressors scales it and nothing else. `undefined` for a gain that silences
 * the mix (0 or less, or not finite): a silent mix has no loudness.
 */
export function offsetLoudnessMeasurement(
  measurement: LoudnessMeasurement,
  gain: number,
): LoudnessMeasurement | undefined {
  if (!Number.isFinite(gain) || gain <= 0) return undefined;
  const db = 20 * Math.log10(gain);
  return { integratedLufs: measurement.integratedLufs + db, truePeakDbtp: measurement.truePeakDbtp + db };
}

/**
 * The linear gain a play applies: 1 when normalization is off, without a measurement or with a non-finite one, else
 * {@link resolveNormalizationGainDb} (with the user's `offsetDb`) as a linear factor.
 */
export function calculateNormalizationGain(
  enabled: boolean,
  measurement: LoudnessMeasurement | undefined,
  offsetDb = 0,
): number {
  if (!enabled || measurement === undefined) return 1;
  const db = resolveNormalizationGainDb(measurement, offsetDb);
  if (db === undefined) return 1;
  const gain = 10 ** (db / 20);
  return Number.isFinite(gain) && gain > 0 ? gain : 1;
}

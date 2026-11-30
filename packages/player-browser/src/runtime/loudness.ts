/**
 * Loudness normalization (ReplayGain 2.0 style): one fixed gain per chart, from the integrated loudness and true peak
 * of its AUTO play mix. The mix is rendered offline (`loudness-render.ts`) and measured by ffmpeg.wasm's `loudnorm`
 * filter (`media/loudness-measure.ts`); this module holds the pure parts — the policy, the gain, the PCM the
 * measurement reads and the parse of what `loudnorm` prints.
 *
 * The measurement follows ITU-R BS.1770 through the `loudnorm` of the ffmpeg.wasm core in use, which nobody has checked
 * against every requirement of BS.1770-5, so Be-Music does not claim full compliance.
 */

/** The sample rate the analysis mix is rendered and measured at. */
export const LOUDNESS_ANALYSIS_SAMPLE_RATE = 48_000;
/** The analysis mix is stereo, as the play's bus is. */
export const LOUDNESS_ANALYSIS_CHANNELS = 2;
/** Shortest mix measured: one 400 ms gating block. A shorter mix has no integrated loudness. */
export const LOUDNESS_MIN_ANALYSIS_FRAMES = 19_200;
/**
 * Largest interleaved PCM the analysis writes (96 MiB, about 4 min 22 s at 48 kHz stereo). The mix also lives in the
 * rendered `AudioBuffer`, ffmpeg's virtual file system and its own buffers at once, so a longer chart plays at unity.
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

/** What the analysis measures of a mix: its integrated loudness (LUFS) and true peak (dBTP). */
export interface LoudnessMeasurement {
  readonly integratedLufs: number;
  readonly truePeakDbtp: number;
}

/** How the normalization gain comes out of a measurement ({@link explainNormalizationGain}), in dB. */
export interface NormalizationGainBreakdown {
  /** What brings the integrated loudness to the target. */
  readonly requestedDb: number;
  /** The most that keeps the true peak at the ceiling. */
  readonly peakLimitedDb: number;
  /** The smallest of the three, and so the gain applied. */
  readonly appliedDb: number;
  /** Which bound set {@link appliedDb}: the target, the peak ceiling or the boost cap. */
  readonly limitedBy: 'target' | 'peak' | 'boost';
}

/**
 * The gain that brings `measurement` to the target, and why: the target minus the integrated loudness, but no more
 * than keeps the true peak at the ceiling and no more than the boost cap. `undefined` for a non-finite measurement.
 */
export function explainNormalizationGain(measurement: LoudnessMeasurement): NormalizationGainBreakdown | undefined {
  const { integratedLufs, truePeakDbtp } = measurement;
  if (!Number.isFinite(integratedLufs) || !Number.isFinite(truePeakDbtp)) return undefined;
  const requestedDb = LOUDNESS_POLICY.targetLufs - integratedLufs;
  const peakLimitedDb = LOUDNESS_POLICY.peakCeilingDbtp - truePeakDbtp;
  const appliedDb = Math.min(requestedDb, peakLimitedDb, LOUDNESS_POLICY.maxBoostDb);
  const limitedBy = appliedDb === requestedDb ? 'target' : appliedDb === peakLimitedDb ? 'peak' : 'boost';
  return { requestedDb, peakLimitedDb, appliedDb, limitedBy };
}

/** The gain (in dB) {@link explainNormalizationGain} applies; `undefined` for a non-finite measurement. */
export function resolveNormalizationGainDb(measurement: LoudnessMeasurement): number | undefined {
  return explainNormalizationGain(measurement)?.appliedDb;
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
 * {@link resolveNormalizationGainDb} as a linear factor.
 */
export function calculateNormalizationGain(enabled: boolean, measurement: LoudnessMeasurement | undefined): number {
  if (!enabled || measurement === undefined) return 1;
  const db = resolveNormalizationGainDb(measurement);
  if (db === undefined) return 1;
  const gain = 10 ** (db / 20);
  return Number.isFinite(gain) && gain > 0 ? gain : 1;
}

/** The slice of an `AudioBuffer` {@link encodeStereoF32LE} reads. */
export interface StereoPCMSource {
  readonly numberOfChannels: number;
  readonly sampleRate: number;
  readonly length: number;
  getChannelData(channel: number): Float32Array;
}

const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/**
 * Interleaves a stereo 48 kHz buffer as raw little-endian 32-bit float PCM (`-f f32le`), left then right. Samples
 * beyond ±1 are kept as they are: the measurement needs them, and neither a clamp nor integer PCM may cut them.
 * Throws on any other layout or rate, and on a non-finite sample.
 */
export function encodeStereoF32LE(buffer: StereoPCMSource): Uint8Array<ArrayBuffer> {
  if (buffer.numberOfChannels !== LOUDNESS_ANALYSIS_CHANNELS || buffer.sampleRate !== LOUDNESS_ANALYSIS_SAMPLE_RATE) {
    throw new Error('Expected stereo 48 kHz PCM');
  }
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const bytes = new Uint8Array(buffer.length * 8);
  if (LITTLE_ENDIAN) {
    const samples = new Float32Array(bytes.buffer);
    for (let index = 0; index < buffer.length; index += 1) {
      const l = left[index]!;
      const r = right[index]!;
      if (!Number.isFinite(l) || !Number.isFinite(r)) throw new Error('Non-finite PCM sample');
      samples[index * 2] = l;
      samples[index * 2 + 1] = r;
    }
    return bytes;
  }
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < buffer.length; index += 1) {
    const l = left[index]!;
    const r = right[index]!;
    if (!Number.isFinite(l) || !Number.isFinite(r)) throw new Error('Non-finite PCM sample');
    view.setFloat32(index * 8, l, true);
    view.setFloat32(index * 8 + 4, r, true);
  }
  return bytes;
}

/**
 * The ffmpeg arguments that measure `inputPath` (raw stereo 48 kHz `f32le`) with `loudnorm`. The filter also
 * normalizes, but its output goes to the null muxer: only the input statistics it prints are read. `I` and `TP` are
 * fixed, so a measurement stays valid whatever the policy becomes.
 */
export function buildLoudnormArgs(inputPath: string): string[] {
  return [
    '-hide_banner',
    '-nostats',
    '-loglevel',
    'info',
    '-f',
    'f32le',
    '-ar',
    String(LOUDNESS_ANALYSIS_SAMPLE_RATE),
    '-ac',
    String(LOUDNESS_ANALYSIS_CHANNELS),
    '-i',
    inputPath,
    '-map',
    '0:a:0',
    '-af',
    'loudnorm=I=-18:TP=-3:print_format=json',
    '-f',
    'null',
    '-',
  ];
}

const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/** A finite number, or a string spelling one; anything else (`-inf`, `nan`, empty, missing) throws. */
function parseFiniteNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && DECIMAL.test(value.trim())) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new Error('Invalid loudness statistic');
}

/**
 * Reads the input loudness and true peak from the log of one `loudnorm` run (its lines joined with newlines): the
 * last flat JSON object holding both `input_i` and `input_tp`. Throws when there is none or a value is not a finite
 * number — a silent mix reports `-inf`, which is no measurement.
 */
export function parseLoudnormLog(log: string): LoudnessMeasurement {
  const candidates = log.match(/\{[^{}]*\}/g) ?? [];
  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    let stats: unknown;
    try {
      stats = JSON.parse(candidates[index]!);
    } catch {
      continue;
    }
    if (typeof stats !== 'object' || stats === null) continue;
    const record = stats as Record<string, unknown>;
    if (!Object.prototype.hasOwnProperty.call(record, 'input_i')) continue;
    if (!Object.prototype.hasOwnProperty.call(record, 'input_tp')) continue;
    return {
      integratedLufs: parseFiniteNumber(record.input_i),
      truePeakDbtp: parseFiniteNumber(record.input_tp),
    };
  }
  throw new Error('Missing loudnorm statistics');
}

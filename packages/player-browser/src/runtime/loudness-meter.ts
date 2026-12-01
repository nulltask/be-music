/**
 * Be-Music's own loudness meter for the analysis mix, after ITU-R BS.1770: the integrated loudness (K-weighting, 400 ms
 * blocks every 100 ms, an absolute gate at −70 LUFS and a relative one 10 LU under) and the true peak (4x oversampled
 * with the polyphase FIR of BS.1770's Annex 2). It reads the mix in parts — the segments the render produces — and
 * {@link finishLoudnessMeter} joins them, so a part is measured as soon as it is rendered.
 *
 * It is written for speed: it skips the parts of the signal whose true peak cannot exceed the peak found so far, and
 * the render measures each segment in the shared worker pool as soon as it is rendered. Nobody has checked it against
 * every requirement of BS.1770-5, so Be-Music does not claim compliance.
 */
import type { LoudnessMeasurement } from './loudness.ts';

/** What measures, and how: part of what a measurement is kept under. Bump it when the meter's results change. */
export const LOUDNESS_ANALYZER_VERSION = 'bs1770-js-v1';

/** A gating block is four of these 100 ms sub-blocks. */
const SUB_BLOCKS_PER_BLOCK = 4;
const ABSOLUTE_GATE_LUFS = -70;
const RELATIVE_GATE_LU = -10;
/** BS.1770's offset that makes a 1 kHz sine at full scale in one channel read −3.01 LKFS. */
const LOUDNESS_OFFSET = -0.691;

/** The frames of a 100 ms sub-block at `sampleRate`; a part of the mix starts on a sub-block's start. */
export function loudnessSubBlockFrames(sampleRate: number): number {
  return Math.round(sampleRate / 10);
}

/** A biquad's coefficients, `a0` normalized to 1. */
interface Biquad {
  readonly b0: number;
  readonly b1: number;
  readonly b2: number;
  readonly a1: number;
  readonly a2: number;
}

/** The two stages of BS.1770's K-weighting at `sampleRate` (the high shelf, then the high-pass), as libebur128 derives them. */
export function kWeightingFilters(sampleRate: number): readonly [Biquad, Biquad] {
  let k = Math.tan((Math.PI * 1681.974450955533) / sampleRate);
  const vh = 10 ** (3.999843853973347 / 20);
  const vb = vh ** 0.4996667741545416;
  let q = 0.7071752369554196;
  let a0 = 1 + k / q + k * k;
  const shelf: Biquad = {
    b0: (vh + (vb * k) / q + k * k) / a0,
    b1: (2 * (k * k - vh)) / a0,
    b2: (vh - (vb * k) / q + k * k) / a0,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / q + k * k) / a0,
  };
  k = Math.tan((Math.PI * 38.13547087602444) / sampleRate);
  q = 0.5003270373238773;
  a0 = 1 + k / q + k * k;
  const highPass: Biquad = { b0: 1, b1: -2, b2: 1, a1: (2 * (k * k - 1)) / a0, a2: (1 - k / q + k * k) / a0 };
  return [shelf, highPass];
}

/** BS.1770 Annex 2's interpolation filter: four phases of 12 taps, newest sample first. */
const TRUE_PEAK_PHASES: readonly (readonly number[])[] = (() => {
  const first = [
    0.001708984375, 0.010986328125, -0.0196533203125, 0.033203125, -0.0594482421875, 0.1373291015625, 0.97216796875,
    -0.102294921875, 0.047607421875, -0.026611328125, 0.014892578125, -0.00830078125,
  ];
  const second = [
    -0.0291748046875, 0.029296875, -0.0517578125, 0.089111328125, -0.16650390625, 0.465087890625, 0.77978515625,
    -0.2003173828125, 0.1015625, -0.0582275390625, 0.0330810546875, -0.0189208984375,
  ];
  return [first, second, [...second].reverse(), [...first].reverse()];
})();
const TRUE_PEAK_TAPS = 12;
const TRUE_PEAK_FILTER = Float64Array.from(TRUE_PEAK_PHASES.flat());
/** The most any phase can amplify: a stretch whose samples stay under `x` interpolates under `x` times this. */
const TRUE_PEAK_GAIN = Math.max(...TRUE_PEAK_PHASES.map((phase) => phase.reduce((sum, tap) => sum + Math.abs(tap), 0)));

/** One part of the mix, measured. */
export interface LoudnessMeterPart {
  /** The mix's sub-block the part starts on. */
  readonly firstSubBlock: number;
  /** Each whole sub-block's power: the channels' mean squares after K-weighting, summed. */
  readonly subBlockPowers: Float64Array;
  /** The highest absolute value of the 4x oversampled signal (and of the samples themselves). */
  readonly truePeak: number;
}

/** What {@link meterLoudnessPart} reads. */
export interface LoudnessMeterInput {
  /** The part's channels; frame 0 of each is frame `startFrame` of the mix. */
  readonly channels: readonly Float32Array[];
  readonly sampleRate: number;
  /** The first frame of the part's own (the frames before it only warm the filters up); on a sub-block's start. */
  readonly measureFrom: number;
  /** Where the part ends, in its frames. */
  readonly measureTo: number;
  /** The mix's frame that frame 0 of the channels is. */
  readonly startFrame: number;
  /** The highest true peak already found elsewhere in the mix: stretches that cannot pass it are skipped. */
  readonly peakSoFar?: number;
}

/**
 * Measures frames `[measureFrom, measureTo)` of the channels. The filters run from frame 0, so frames before
 * `measureFrom` (a render's pre-roll) settle them as the whole mix would have. Throws on a sample that is not finite
 * (one in the part's last partial sub-block is not read).
 */
export function meterLoudnessPart(input: LoudnessMeterInput): LoudnessMeterPart {
  const subBlock = loudnessSubBlockFrames(input.sampleRate);
  if ((input.startFrame + input.measureFrom) % subBlock !== 0) throw new Error('A part must start on a sub-block');
  const count = Math.floor((input.measureTo - input.measureFrom) / subBlock);
  const powers = new Float64Array(count);
  const [shelf, highPass] = kWeightingFilters(input.sampleRate);
  let truePeak = input.peakSoFar ?? 0;
  const { b0, b1, b2, a1, a2 } = shelf;
  const { a1: c1, a2: c2 } = highPass;
  for (const data of input.channels) {
    // Both stages in one pass, in doubles: the shelf's output feeds the high-pass. The frames before `measureFrom`
    // only settle the filters.
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    let z1 = 0;
    let z2 = 0;
    for (let block = -1; block < count; block += 1) {
      const start = block < 0 ? 0 : input.measureFrom + block * subBlock;
      const end = block < 0 ? input.measureFrom : start + subBlock;
      let sum = 0;
      for (let index = start; index < end; index += 1) {
        const x = data[index]!;
        const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1;
        x1 = x;
        const z = y - 2 * y1 + y2 - c1 * z1 - c2 * z2;
        y2 = y1;
        y1 = y;
        z2 = z1;
        z1 = z;
        sum += z * z;
      }
      if (block >= 0) powers[block]! += sum;
    }
    truePeak = Math.max(truePeak, channelTruePeak(data, input.measureFrom, input.measureTo, subBlock / 10, truePeak));
  }
  // A sample that is not finite spreads through the filters into every sub-block after it.
  if (powers.some((power) => !Number.isFinite(power))) throw new Error('Non-finite PCM sample');
  for (let index = 0; index < count; index += 1) powers[index]! /= subBlock;
  return { firstSubBlock: (input.startFrame + input.measureFrom) / subBlock, subBlockPowers: powers, truePeak };
}

/**
 * The true peak of `data` over `[from, to)`, or `floor` when nothing there passes it. Stretches of `stretch` frames
 * (10 ms) are read loudest first, and a stretch whose samples (and the taps reaching back before it) are too quiet to
 * interpolate past the peak so far is skipped: the result is what reading every sample would give.
 */
function channelTruePeak(data: Float32Array, from: number, to: number, stretch: number, floor: number): number {
  const stretches = Math.ceil((to - from) / stretch);
  const loudest = new Float64Array(stretches);
  for (let at = 0; at < stretches; at += 1) {
    let most = 0;
    const end = Math.min(to, from + (at + 1) * stretch);
    for (let index = from + at * stretch; index < end; index += 1) {
      const value = Math.abs(data[index]!);
      if (value > most) most = value;
    }
    loudest[at] = most;
  }
  // The filter reaches back 11 samples: into the stretch before, or the frames before the part.
  let lead = 0;
  for (let index = Math.max(0, from - TRUE_PEAK_TAPS + 1); index < from; index += 1) {
    lead = Math.max(lead, Math.abs(data[index]!));
  }
  const reach = (at: number): number => Math.max(loudest[at]!, at === 0 ? lead : loudest[at - 1]!);
  const order = Array.from(loudest.keys()).sort((left, right) => reach(right) - reach(left));
  let peak = floor;
  for (const at of order) {
    if (reach(at) * TRUE_PEAK_GAIN <= peak) break;
    const start = from + at * stretch;
    const end = Math.min(to, start + stretch);
    for (let index = start; index < end; index += 1) {
      const sample = Math.abs(data[index]!);
      if (sample > peak) peak = sample;
      for (let phase = 0; phase < 4; phase += 1) {
        let sum = 0;
        const taps = phase * TRUE_PEAK_TAPS;
        for (let tap = 0; tap < TRUE_PEAK_TAPS && tap <= index; tap += 1)
          sum += TRUE_PEAK_FILTER[taps + tap]! * data[index - tap]!;
        const value = Math.abs(sum);
        if (value > peak) peak = value;
      }
    }
  }
  return peak;
}

/**
 * Joins the parts of a mix into its measurement: the integrated loudness over every whole 400 ms block, gated, and the
 * true peak in dBTP. Throws when every block falls under the absolute gate or the mix is silent: that is no
 * measurement.
 */
export function finishLoudnessMeter(parts: readonly LoudnessMeterPart[]): LoudnessMeasurement {
  const subBlocks = Math.max(0, ...parts.map((part) => part.firstSubBlock + part.subBlockPowers.length));
  const powers = new Float64Array(subBlocks);
  for (const part of parts) powers.set(part.subBlockPowers, part.firstSubBlock);
  const blocks: number[] = [];
  for (let start = 0; start + SUB_BLOCKS_PER_BLOCK <= subBlocks; start += 1) {
    let power = 0;
    for (let offset = 0; offset < SUB_BLOCKS_PER_BLOCK; offset += 1) power += powers[start + offset]!;
    blocks.push(power / SUB_BLOCKS_PER_BLOCK);
  }
  const loudness = (power: number): number => LOUDNESS_OFFSET + 10 * Math.log10(power);
  const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
  const audible = blocks.filter((power) => loudness(power) > ABSOLUTE_GATE_LUFS);
  if (audible.length === 0) throw new Error('Silent mix: every block is under the absolute gate');
  const relativeGate = loudness(mean(audible)) + RELATIVE_GATE_LU;
  const gated = audible.filter((power) => loudness(power) > relativeGate);
  const truePeak = Math.max(0, ...parts.map((part) => part.truePeak));
  return { integratedLufs: loudness(mean(gated)), truePeakDbtp: 20 * Math.log10(truePeak) };
}

/**
 * The DSP of the low-latency compressor (`CompressorEngine` `'low-latency'`): a feed-forward compressor that takes the
 * parameters of a Web Audio `DynamicsCompressorNode` but has no look-ahead. Browsers delay a `DynamicsCompressorNode`'s
 * output by a fixed 6 ms pre-delay so its gain can come down before a peak arrives; the split bus chains two of them, so
 * every keysound reaches the speakers 12 ms late. This kernel reacts to a peak as it arrives instead, and a soft clip
 * on the last stage catches the overshoot of its attack.
 *
 * The audio worklet (`low-latency-compressor.ts`) runs this class from its source text, so it must stay
 * self-contained: no imports, no module-level helpers or constants, nothing but globals such as `Math`.
 */

/** A compressor's parameters, in the units of the `DynamicsCompressorNode` properties of the same names. */
export interface CompressorKernelParams {
  threshold: number;
  knee: number;
  ratio: number;
  attack: number;
  release: number;
}

/**
 * Compresses stereo-linked blocks of samples. The static curve is a soft knee spanning `threshold` to
 * `threshold + knee`, as a `DynamicsCompressorNode`'s does, and the gain follows it with one-pole attack and release
 * smoothing. Like the native node, it adds a makeup gain of 0.6 times the curve's reduction at 0 dBFS, so switching
 * engines keeps the level close.
 */
export class LowLatencyCompressorKernel {
  readonly sampleRate: number;
  private threshold: number;
  private knee: number;
  private ratio: number;
  private attackCoefficient: number;
  private releaseCoefficient: number;
  private makeupGain: number;
  private softClip: boolean;
  /** The smoothed gain change in dB (0 or below). */
  private gainDb: number;

  constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
    this.threshold = -24;
    this.knee = 30;
    this.ratio = 12;
    this.attackCoefficient = 0;
    this.releaseCoefficient = 0;
    this.makeupGain = 1;
    this.softClip = false;
    this.gainDb = 0;
    // The `DynamicsCompressorNode` defaults.
    this.setParams({ threshold: -24, knee: 30, ratio: 12, attack: 0.003, release: 0.25 });
  }

  /** Sets the parameters; non-finite values keep the current ones and the rest are clamped to the Web Audio ranges. */
  setParams(params: Partial<CompressorKernelParams>): void {
    const pick = (value: number | undefined, current: number, min: number, max: number): number =>
      typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : current;
    this.threshold = pick(params.threshold, this.threshold, -100, 0);
    this.knee = pick(params.knee, this.knee, 0, 40);
    this.ratio = pick(params.ratio, this.ratio, 1, 20);
    const attack = pick(params.attack, this.attackSeconds(), 0, 1);
    const release = pick(params.release, this.releaseSeconds(), 0, 1);
    this.attackCoefficient = attack > 0 ? Math.exp(-1 / (attack * this.sampleRate)) : 0;
    this.releaseCoefficient = release > 0 ? Math.exp(-1 / (release * this.sampleRate)) : 0;
    this.makeupGain = 10 ** ((-0.6 * this.curveDb(0)) / 20);
  }

  /** Whether the output passes through a soft clip that holds it under full scale. */
  setSoftClip(enabled: boolean): void {
    this.softClip = enabled;
  }

  /** The current gain reduction in dB (0 or below), not counting the makeup gain. */
  reductionDb(): number {
    return this.gainDb;
  }

  /** The output level in dB of a steady input at `inputDb`, before the makeup gain. */
  curveDb(inputDb: number): number {
    const threshold = this.threshold;
    const knee = this.knee;
    const slope = 1 / this.ratio;
    if (inputDb <= threshold) return inputDb;
    if (knee > 0 && inputDb < threshold + knee) {
      const over = inputDb - threshold;
      return inputDb + ((slope - 1) * over * over) / (2 * knee);
    }
    // At the top of the knee the curve has come down `(1 - slope) * knee / 2` and runs on at `slope`.
    return threshold + knee - ((1 - slope) * knee) / 2 + (inputDb - threshold - knee) * slope;
  }

  /**
   * Compresses `frames` samples of `input` into `output`. Every output channel reads the input channel of its index
   * (the last one when the input has fewer); an empty input is silence, during which the gain recovers.
   */
  process(input: readonly Float32Array[], output: readonly Float32Array[], frames: number): void {
    const channels = input.length;
    const outputs = output.length;
    const attack = this.attackCoefficient;
    const release = this.releaseCoefficient;
    const makeup = this.makeupGain;
    const softClip = this.softClip;
    let gainDb = this.gainDb;
    for (let frame = 0; frame < frames; frame += 1) {
      let peak = 0;
      for (let channel = 0; channel < channels; channel += 1) {
        const level = Math.abs(input[channel]![frame]!);
        if (level > peak) peak = level;
      }
      const inputDb = peak > 1e-10 ? 20 * Math.log10(peak) : -200;
      const target = inputDb > this.threshold ? this.curveDb(inputDb) - inputDb : 0;
      const coefficient = target < gainDb ? attack : release;
      gainDb = target + coefficient * (gainDb - target);
      const gain = 10 ** (gainDb / 20) * makeup;
      for (let channel = 0; channel < outputs; channel += 1) {
        const source = channels === 0 ? undefined : input[Math.min(channel, channels - 1)];
        let sample = source === undefined ? 0 : source[frame]! * gain;
        if (softClip) {
          // Unity below −1 dBFS, then a tanh curve that meets full scale only at infinity, with the slope kept at 1
          // where the curve begins.
          const level = Math.abs(sample);
          const knee = 0.8912509381337456;
          if (level > knee) {
            const headroom = 1 - knee;
            sample = Math.sign(sample) * (knee + headroom * Math.tanh((level - knee) / headroom));
          }
        }
        output[channel]![frame] = sample;
      }
    }
    this.gainDb = gainDb;
  }

  private attackSeconds(): number {
    return this.attackCoefficient > 0 ? -1 / (Math.log(this.attackCoefficient) * this.sampleRate) : 0;
  }

  private releaseSeconds(): number {
    return this.releaseCoefficient > 0 ? -1 / (Math.log(this.releaseCoefficient) * this.sampleRate) : 0;
  }
}

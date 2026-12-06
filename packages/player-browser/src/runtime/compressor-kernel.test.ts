import { describe, expect, it } from 'vite-plus/test';
import { LowLatencyCompressorKernel, type CompressorKernelParams } from './compressor-kernel.ts';

const SAMPLE_RATE = 48_000;

function kernelWith(params: Partial<CompressorKernelParams> = {}): LowLatencyCompressorKernel {
  const kernel = new LowLatencyCompressorKernel(SAMPLE_RATE);
  kernel.setParams(params);
  return kernel;
}

function run(kernel: LowLatencyCompressorKernel, input: Float32Array[]): Float32Array[] {
  const frames = input[0]?.length ?? 128;
  const output = [new Float32Array(frames), new Float32Array(frames)];
  kernel.process(input, output, frames);
  return output;
}

const dbToLinear = (db: number): number => 10 ** (db / 20);

describe('LowLatencyCompressorKernel.curveDb', () => {
  const kernel = kernelWith({ threshold: -20, knee: 10, ratio: 4 });

  it('passes levels at or below the threshold unchanged', () => {
    expect(kernel.curveDb(-40)).toBe(-40);
    expect(kernel.curveDb(-20)).toBe(-20);
  });

  it('bends through the knee and continues at the ratio above it', () => {
    // Top of the knee: −10 − (1 − 1/4) · 10 / 2 = −13.75.
    expect(kernel.curveDb(-10)).toBeCloseTo(-13.75, 10);
    expect(kernel.curveDb(-15)).toBeCloseTo(-15 + ((0.25 - 1) * 25) / 20, 10);
    expect(kernel.curveDb(10)).toBeCloseTo(-13.75 + 20 / 4, 10);
  });

  it('is continuous with a hard knee', () => {
    const hard = kernelWith({ threshold: -6, knee: 0, ratio: 3 });
    expect(hard.curveDb(-6)).toBe(-6);
    expect(hard.curveDb(0)).toBeCloseTo(-4, 10);
  });
});

describe('LowLatencyCompressorKernel.process', () => {
  it('starts the output on the same sample as the input (no look-ahead)', () => {
    const kernel = kernelWith({ threshold: -6, knee: 3, ratio: 3, attack: 0.012, release: 0.08 });
    const input = new Float32Array(256);
    input[100] = 0.1;
    const [left] = run(kernel, [input, input]);
    expect(left!.findIndex((sample) => sample !== 0)).toBe(100);
  });

  it('leaves quiet signals at the makeup gain only', () => {
    const kernel = kernelWith({ threshold: -6, knee: 3, ratio: 3 });
    // Makeup: 0.6 × (the curve's 3 dB of reduction at 0 dBFS) = 1.8 dB.
    const input = new Float32Array(64).fill(0.1);
    const [left] = run(kernel, [input]);
    expect(left![63]).toBeCloseTo(0.1 * dbToLinear(1.8), 6);
    expect(kernel.reductionDb()).toBe(0);
  });

  it('settles a steady loud signal on the static curve', () => {
    const kernel = kernelWith({ threshold: -20, knee: 0, ratio: 4, attack: 0.001, release: 0.1 });
    const level = dbToLinear(-4);
    const input = new Float32Array(SAMPLE_RATE / 10).fill(level);
    run(kernel, [input]);
    // −4 dB in → −16 dB out: 12 dB of reduction.
    expect(kernel.reductionDb()).toBeCloseTo(-12, 3);
  });

  it('attacks and releases at their own speeds', () => {
    const kernel = kernelWith({ threshold: -20, knee: 0, ratio: 20, attack: 0.001, release: 0.1 });
    const loud = new Float32Array(SAMPLE_RATE / 1000).fill(1);
    run(kernel, [loud]);
    // One attack time in, about 63% of the ~19 dB target is reached.
    const target = -20 + 20 / 20;
    expect(kernel.reductionDb()).toBeCloseTo(target * (1 - Math.exp(-1)), 1);
    const settle = new Float32Array(SAMPLE_RATE / 50).fill(1);
    run(kernel, [settle]);
    const reduced = kernel.reductionDb();
    run(kernel, [new Float32Array(SAMPLE_RATE / 10)]);
    expect(kernel.reductionDb()).toBeCloseTo(reduced * Math.exp(-1), 1);
  });

  it('links stereo channels on the louder one', () => {
    const kernel = kernelWith({ threshold: -20, knee: 0, ratio: 20, attack: 0, release: 0.1 });
    const left = new Float32Array(16).fill(1);
    const right = new Float32Array(16).fill(0.01);
    const [outLeft, outRight] = run(kernel, [left, right]);
    expect(outRight![15]! / 0.01).toBeCloseTo(outLeft![15]! / 1, 6);
  });

  it('fills every output channel from a mono input and outputs silence without input', () => {
    const kernel = kernelWith({ threshold: -6 });
    const mono = new Float32Array(8).fill(0.05);
    const [left, right] = run(kernel, [mono]);
    expect(right).toEqual(left);
    const output = [new Float32Array(8).fill(1), new Float32Array(8).fill(1)];
    kernel.process([], output, 8);
    expect(output[0]).toEqual(new Float32Array(8));
  });

  it('holds the output under full scale with the soft clip, and leaves it alone below −1 dBFS', () => {
    const kernel = kernelWith({ threshold: 0, knee: 0, ratio: 1 });
    kernel.setSoftClip(true);
    const input = Float32Array.from([0.5, -0.5, 1, -1.1, 10]);
    const [left] = run(kernel, [input]);
    expect(left![0]).toBeCloseTo(0.5, 6);
    expect(left![1]).toBeCloseTo(-0.5, 6);
    for (const sample of left!.slice(2, 4)) expect(Math.abs(sample)).toBeLessThan(1);
    expect(left![4]).toBeLessThanOrEqual(1);
    expect(left![3]).toBeLessThan(0);
  });

  it('keeps the current value of a non-finite parameter and clamps the rest', () => {
    const kernel = kernelWith({ threshold: -10, knee: 0, ratio: 50 });
    kernel.setParams({ threshold: Number.NaN });
    // Ratio clamped to 20: 10 dB over → 0.5 dB over.
    expect(kernel.curveDb(0)).toBeCloseTo(-9.5, 10);
  });
});

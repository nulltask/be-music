import { describe, expect, it } from 'vite-plus/test';
import {
  finishLoudnessMeter,
  kWeightingFilters,
  loudnessSubBlockFrames,
  meterLoudnessPart,
  type LoudnessMeterPart,
} from './loudness-meter.ts';

const RATE = 48_000;

/** `seconds` of a sine at `hz` and `amplitude`, starting at `phase`. */
function sine(hz: number, amplitude: number, seconds: number, phase = 0, rate = RATE): Float32Array {
  return Float32Array.from(
    { length: Math.round(seconds * rate) },
    (_, index) => amplitude * Math.sin((2 * Math.PI * hz * index) / rate + phase),
  );
}

function join(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Measures stereo `left` / `right` in one part. */
function measure(left: Float32Array, right = left, rate = RATE) {
  return finishLoudnessMeter([
    meterLoudnessPart({
      channels: [left, right],
      sampleRate: rate,
      measureFrom: 0,
      measureTo: left.length,
      startFrame: 0,
    }),
  ]);
}

describe('kWeightingFilters', () => {
  it('matches the coefficients BS.1770 tabulates for 48 kHz', () => {
    const [shelf, highPass] = kWeightingFilters(RATE);
    expect(shelf.b0).toBeCloseTo(1.53512485958697, 8);
    expect(shelf.b1).toBeCloseTo(-2.69169618940638, 8);
    expect(shelf.b2).toBeCloseTo(1.19839281085285, 8);
    expect(shelf.a1).toBeCloseTo(-1.69065929318241, 8);
    expect(shelf.a2).toBeCloseTo(0.73248077421585, 8);
    expect(highPass.a1).toBeCloseTo(-1.99004745483398, 8);
    expect(highPass.a2).toBeCloseTo(0.99007225036621, 8);
  });
});

describe('meterLoudnessPart / finishLoudnessMeter', () => {
  it('reads a 997 Hz sine at −6 dBFS in both channels as −6 LUFS', () => {
    const { integratedLufs } = measure(sine(997, 0.5, 4));
    expect(integratedLufs).toBeCloseTo(-6.02, 1);
  });

  it('reads one channel 3 LU under both', () => {
    const tone = sine(997, 0.5, 4);
    expect(measure(tone, new Float32Array(tone.length)).integratedLufs).toBeCloseTo(-9.03, 1);
  });

  it('measures at another sample rate', () => {
    expect(measure(sine(997, 0.5, 4, 0, 24_000), undefined, 24_000).integratedLufs).toBeCloseTo(-6.02, 1);
  });

  it('gates out silence and passages 10 LU under the rest', () => {
    const loud = sine(997, 0.5, 4);
    // Only the few blocks across the edge, part loud and part quiet, pull it down a little.
    expect(measure(join(loud, new Float32Array(4 * RATE))).integratedLufs).toBeGreaterThan(-6.3);
    // 40 dB down: under the relative gate, so it does not pull the loudness down either.
    expect(measure(join(loud, sine(997, 0.005, 4))).integratedLufs).toBeGreaterThan(-6.3);
    // 6 dB down counts: the result falls between the two levels.
    const mixed = measure(join(loud, sine(997, 0.25, 4))).integratedLufs;
    expect(mixed).toBeLessThan(-7);
    expect(mixed).toBeGreaterThan(-11);
  });

  it('finds the peak between samples', () => {
    // A quarter of the sample rate at 45°: every sample is at 0.707 of the wave's crest.
    const tone = sine(RATE / 4, 1, 1, Math.PI / 4);
    expect(Math.max(...tone.map(Math.abs))).toBeCloseTo(Math.SQRT1_2, 5);
    expect(measure(tone).truePeakDbtp).toBeGreaterThan(-0.5);
    expect(measure(tone).truePeakDbtp).toBeLessThan(0.5);
  });

  it('reads the same in parts as whole, each part settling its filters on the frames before it', () => {
    const subBlock = loudnessSubBlockFrames(RATE);
    let seed = 7;
    const noise = (seconds: number, level: number) =>
      Float32Array.from({ length: seconds * RATE }, () => {
        seed = (seed * 16_807) % 2_147_483_647;
        return level * (seed / 2_147_483_647 - 0.5);
      });
    const left = join(noise(4, 0.8), noise(4, 0.1), noise(4, 0.4));
    const right = join(noise(4, 0.2), noise(4, 0.6), noise(4, 0.3));
    const whole = measure(left, right);
    const cut = 50 * subBlock;
    const preroll = 2 * RATE;
    const parts: LoudnessMeterPart[] = [
      meterLoudnessPart({ channels: [left, right], sampleRate: RATE, measureFrom: 0, measureTo: cut, startFrame: 0 }),
    ];
    parts.push(
      meterLoudnessPart({
        channels: [left.subarray(cut - preroll), right.subarray(cut - preroll)],
        sampleRate: RATE,
        measureFrom: preroll,
        measureTo: left.length - cut + preroll,
        startFrame: cut - preroll,
        peakSoFar: parts[0]!.truePeak,
      }),
    );
    const split = finishLoudnessMeter(parts);
    expect(split.integratedLufs).toBeCloseTo(whole.integratedLufs, 4);
    expect(split.truePeakDbtp).toBeCloseTo(whole.truePeakDbtp, 6);
  });

  it('skips only what cannot pass the peak: the same peak as reading every sample', () => {
    const signal = join(
      sine(5_000, 0.1, 3),
      sine(11_000, 0.9, 0.5, 0.3),
      sine(3_000, 0.3, 3, 1),
      sine(17_000, 0.85, 0.2),
    );
    // Every sample through every phase of the filter, nothing skipped.
    const phases = [
      [
        0.001708984375, 0.010986328125, -0.0196533203125, 0.033203125, -0.0594482421875, 0.1373291015625, 0.97216796875,
        -0.102294921875, 0.047607421875, -0.026611328125, 0.014892578125, -0.00830078125,
      ],
      [
        -0.0291748046875, 0.029296875, -0.0517578125, 0.089111328125, -0.16650390625, 0.465087890625, 0.77978515625,
        -0.2003173828125, 0.1015625, -0.0582275390625, 0.0330810546875, -0.0189208984375,
      ],
    ];
    phases.push([...phases[1]!].reverse(), [...phases[0]!].reverse());
    let peak = 0;
    for (let index = 0; index < signal.length; index += 1) {
      peak = Math.max(peak, Math.abs(signal[index]!));
      for (const phase of phases) {
        let sum = 0;
        for (let tap = 0; tap < 12 && tap <= index; tap += 1) sum += phase[tap]! * signal[index - tap]!;
        peak = Math.max(peak, Math.abs(sum));
      }
    }
    expect(measure(signal).truePeakDbtp).toBeCloseTo(20 * Math.log10(peak), 6);
  });

  it('rejects a silent mix and a sample that is not finite', () => {
    expect(() => measure(new Float32Array(RATE))).toThrow('Silent');
    const broken = sine(997, 0.5, 1);
    broken[100] = Number.NaN;
    expect(() => measure(broken)).toThrow('Non-finite');
  });

  it('wants each part to start on a sub-block', () => {
    expect(() =>
      meterLoudnessPart({
        channels: [new Float32Array(RATE)],
        sampleRate: RATE,
        measureFrom: 1,
        measureTo: RATE,
        startFrame: 0,
      }),
    ).toThrow('sub-block');
  });
});

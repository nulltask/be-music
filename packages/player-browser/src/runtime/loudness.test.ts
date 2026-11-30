import { describe, expect, it } from 'vite-plus/test';
import {
  buildLoudnessMeasureArgs,
  calculateNormalizationGain,
  clampLoudnessOffsetDb,
  explainNormalizationGain,
  encodeStereoF32LE,
  LOUDNESS_POLICY,
  offsetLoudnessMeasurement,
  parseLoudnessSummary,
  resolveNormalizationGainDb,
  type StereoPCMSource,
} from './loudness.ts';

describe('calculateNormalizationGain', () => {
  it.each([
    // input LUFS, true peak dBTP, applied dB
    [-10, -0.5, -8],
    [-18, -5, 0],
    [-24, -12, 6],
    [-24, -1, -2],
    [-40, -30, 12],
  ])('brings %d LUFS at %d dBTP to %d dB', (integratedLufs, truePeakDbtp, appliedDb) => {
    expect(resolveNormalizationGainDb({ integratedLufs, truePeakDbtp })).toBeCloseTo(appliedDb, 12);
    expect(calculateNormalizationGain(true, { integratedLufs, truePeakDbtp })).toBeCloseTo(10 ** (appliedDb / 20), 6);
  });

  it('matches the linear gains of the policy table', () => {
    expect(calculateNormalizationGain(true, { integratedLufs: -10, truePeakDbtp: -0.5 })).toBeCloseTo(0.398107, 6);
    expect(calculateNormalizationGain(true, { integratedLufs: -24, truePeakDbtp: -12 })).toBeCloseTo(1.995262, 6);
    expect(calculateNormalizationGain(true, { integratedLufs: -24, truePeakDbtp: -1 })).toBeCloseTo(0.794328, 6);
    expect(calculateNormalizationGain(true, { integratedLufs: -40, truePeakDbtp: -30 })).toBeCloseTo(3.981072, 6);
  });

  it('stays at unity when off, without a measurement or with a non-finite one', () => {
    expect(calculateNormalizationGain(false, { integratedLufs: -10, truePeakDbtp: -1 })).toBe(1);
    expect(calculateNormalizationGain(true, undefined)).toBe(1);
    expect(calculateNormalizationGain(true, { integratedLufs: Number.NaN, truePeakDbtp: -1 })).toBe(1);
    expect(calculateNormalizationGain(true, { integratedLufs: -20, truePeakDbtp: Number.POSITIVE_INFINITY })).toBe(1);
    expect(calculateNormalizationGain(true, { integratedLufs: Number.NEGATIVE_INFINITY, truePeakDbtp: -70 })).toBe(1);
  });

  it('caps the boost and lets a positive true peak cut', () => {
    expect(resolveNormalizationGainDb({ integratedLufs: -90, truePeakDbtp: -80 })).toBe(LOUDNESS_POLICY.maxBoostDb);
    expect(resolveNormalizationGainDb({ integratedLufs: -18, truePeakDbtp: 2 })).toBe(-5);
    expect(resolveNormalizationGainDb({ integratedLufs: 5, truePeakDbtp: 6 })).toBe(-23);
  });
});

function stereoBuffer(left: number[], right: number[], sampleRate = 48_000): StereoPCMSource {
  const channels = [Float32Array.from(left), Float32Array.from(right)];
  return { numberOfChannels: 2, sampleRate, length: left.length, getChannelData: (channel) => channels[channel]! };
}

describe('clampLoudnessOffsetDb', () => {
  it.each([
    [undefined, 0],
    [6, 6],
    [-3.5, -3.5],
    [20, 12],
    [-20, -12],
    [Number.NaN, 0],
    [Infinity, 0],
  ])('clamps %s to %s', (offset, expected) => {
    expect(clampLoudnessOffsetDb(offset)).toBe(expected);
  });
});

describe('explainNormalizationGain', () => {
  it('moves the target by the offset, within the peak ceiling and the boost cap', () => {
    // −10 LUFS, −0.5 dBTP: the target asks −8 dB; +5 asks −3 dB.
    expect(explainNormalizationGain({ integratedLufs: -10, truePeakDbtp: -0.5 }, 5)).toMatchObject({
      requestedDb: -3,
      appliedDb: -3,
      limitedBy: 'target',
    });
    // +8 asks 0 dB, but the true peak allows −2.5 dB at most.
    expect(explainNormalizationGain({ integratedLufs: -10, truePeakDbtp: -0.5 }, 8)).toMatchObject({
      requestedDb: 0,
      appliedDb: -2.5,
      limitedBy: 'peak',
    });
    // A quiet mix: the offset does not lift the boost cap.
    expect(explainNormalizationGain({ integratedLufs: -40, truePeakDbtp: -30 }, 6)).toMatchObject({
      requestedDb: 28,
      appliedDb: 12,
      limitedBy: 'boost',
    });
    // A negative offset turns every chart down further; past ±12 it is clamped.
    expect(explainNormalizationGain({ integratedLufs: -18, truePeakDbtp: -5 }, -20)?.appliedDb).toBe(-12);
  });

  it('names the bound that set the gain', () => {
    expect(explainNormalizationGain({ integratedLufs: -24, truePeakDbtp: -12 })).toEqual({
      requestedDb: 6,
      peakLimitedDb: 9,
      appliedDb: 6,
      limitedBy: 'target',
    });
    expect(explainNormalizationGain({ integratedLufs: -24, truePeakDbtp: -1 })).toMatchObject({
      appliedDb: -2,
      limitedBy: 'peak',
    });
    expect(explainNormalizationGain({ integratedLufs: -40, truePeakDbtp: -30 })).toMatchObject({
      appliedDb: 12,
      limitedBy: 'boost',
    });
    expect(explainNormalizationGain({ integratedLufs: Number.NaN, truePeakDbtp: -1 })).toBeUndefined();
  });
});

describe('offsetLoudnessMeasurement', () => {
  it('moves the loudness and the true peak by the gain in dB', () => {
    const moved = offsetLoudnessMeasurement({ integratedLufs: -10, truePeakDbtp: -1 }, 0.5);
    expect(moved!.integratedLufs).toBeCloseTo(-10 - 6.0206, 4);
    expect(moved!.truePeakDbtp).toBeCloseTo(-1 - 6.0206, 4);
    expect(offsetLoudnessMeasurement({ integratedLufs: -10, truePeakDbtp: -1 }, 1)).toEqual({
      integratedLufs: -10,
      truePeakDbtp: -1,
    });
  });

  it('has no measurement for a gain that silences the mix', () => {
    for (const gain of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(offsetLoudnessMeasurement({ integratedLufs: -10, truePeakDbtp: -1 }, gain)).toBeUndefined();
    }
  });

  it('leaves the normalized level where it would be without #VOLWAV, until a cap binds', () => {
    const measured = { integratedLufs: -20, truePeakDbtp: -12 };
    const db = (gain: number) => 20 * Math.log10(gain);
    // At #VOLWAV 100 the mix goes up 2 dB; at #VOLWAV 50 it goes up 6 dB more, to the same -18 LUFS.
    expect(db(calculateNormalizationGain(true, offsetLoudnessMeasurement(measured, 1)))).toBeCloseTo(2, 6);
    const half = calculateNormalizationGain(true, offsetLoudnessMeasurement(measured, 0.5));
    expect(measured.integratedLufs + db(0.5) + db(half)).toBeCloseTo(-18, 6);
    // At #VOLWAV 25 the +12 dB cap binds, so the chart stays under the target.
    const quarter = calculateNormalizationGain(true, offsetLoudnessMeasurement(measured, 0.25));
    expect(db(quarter)).toBeCloseTo(12, 6);
  });
});

describe('encodeStereoF32LE', () => {
  it('interleaves left and right as little-endian floats', () => {
    const bytes = encodeStereoF32LE(stereoBuffer([0.25, -0.5], [1, -1]));
    const view = new DataView(bytes.buffer);
    expect(bytes.byteLength).toBe(16);
    expect([0, 4, 8, 12].map((offset) => view.getFloat32(offset, true))).toEqual([0.25, 1, -0.5, -1]);
    // 0.25 is 0x3e800000: its low byte comes first.
    expect([...bytes.subarray(0, 4)]).toEqual([0x00, 0x00, 0x80, 0x3e]);
  });

  it('keeps samples beyond full scale', () => {
    const view = new DataView(encodeStereoF32LE(stereoBuffer([1.75], [-3])).buffer);
    expect(view.getFloat32(0, true)).toBe(1.75);
    expect(view.getFloat32(4, true)).toBe(-3);
  });

  it('rejects non-finite samples and other layouts', () => {
    expect(() => encodeStereoF32LE(stereoBuffer([0, Number.NaN], [0, 0]))).toThrow('Non-finite');
    expect(() => encodeStereoF32LE(stereoBuffer([0], [Number.POSITIVE_INFINITY]))).toThrow('Non-finite');
    expect(() => encodeStereoF32LE(stereoBuffer([0], [0], 44_100))).toThrow('stereo 48 kHz');
    const mono: StereoPCMSource = {
      numberOfChannels: 1,
      sampleRate: 48_000,
      length: 1,
      getChannelData: () => new Float32Array(1),
    };
    expect(() => encodeStereoF32LE(mono)).toThrow('stereo 48 kHz');
  });
});

describe('buildLoudnessMeasureArgs', () => {
  it('reads raw stereo 48 kHz floats and measures to the null muxer', () => {
    const args = buildLoudnessMeasureArgs('loudness.f32');
    expect(args.join(' ')).toBe(
      '-hide_banner -nostats -loglevel info -f f32le -ar 48000 -ac 2 -i loudness.f32 -map 0:a:0 ' +
        '-af ebur128=peak=true:framelog=verbose -f null -',
    );
  });
});

/** The tail of a real `ebur128=peak=true` run in the ffmpeg.wasm core (0.12.10), one log line per entry. */
const WASM_LOG_LINES = [
  '[Parsed_ebur128_0 @ 0xe63510] t: 2.9      TARGET:-23 LUFS    M:  -6.0 S:  -6.0     I:  -6.0 LUFS       LRA:   0.0 LU  FTPK:  -6.0 dBFS  TPK:  -6.0 dBFS',
  'size=N/A time=00:00:03.00 bitrate=N/A speed= 107x    ',
  'video:0kB audio:562kB subtitle:0kB other streams:0kB global headers:0kB muxing overhead: unknown',
  '[Parsed_ebur128_0 @ 0xe63510] Summary:',
  '',
  '  Integrated loudness:',
  '    I:          -6.0 LUFS',
  '    Threshold: -16.0 LUFS',
  '',
  '  Loudness range:',
  '    LRA:        20.0 LU',
  '    Threshold: -26.0 LUFS',
  '    LRA low:   -26.0 LUFS',
  '    LRA high:   -6.0 LUFS',
  '',
  '  True peak:',
  '    Peak:       -6.0 dBFS',
  'Aborted()',
];

/** A summary with the given integrated loudness and peak, as `ebur128` prints them. */
const summary = (integrated: string, peak: string): string =>
  ['[Parsed_ebur128_0 @ 0x1] Summary:', '', `    I:         ${integrated} LUFS`, `    Peak:       ${peak} dBFS`].join(
    '\n',
  );

describe('parseLoudnessSummary', () => {
  it('reads the integrated loudness and true peak of a multi-line log', () => {
    expect(parseLoudnessSummary(WASM_LOG_LINES.join('\n'))).toEqual({ integratedLufs: -6, truePeakDbtp: -6 });
  });

  it('takes the last summary, not the frame lines before it', () => {
    const log = [summary('-30.0', '-10.0'), 'more output', summary('-12.5', '+0.7')].join('\n');
    expect(parseLoudnessSummary(log)).toEqual({ integratedLufs: -12.5, truePeakDbtp: 0.7 });
  });

  it.each([
    ['silence (everything gated out)', summary('-70.0', '-inf'), 'Invalid'],
    ['a quiet mix with a silent peak', summary('-40.0', '-inf'), 'Invalid'],
    ['nan', summary('nan', '-3.0'), 'Invalid'],
    ['a missing peak', '[Parsed_ebur128_0 @ 0x1] Summary:\n    I:   -12.0 LUFS', 'Missing'],
    ['no summary', 'Error opening input file loudness.f32.', 'Missing'],
    ['frame lines only', WASM_LOG_LINES[0]!, 'Missing'],
    ['an empty log', '', 'Missing'],
  ])('rejects %s', (_name, log, message) => {
    expect(() => parseLoudnessSummary(log)).toThrow(message);
  });
});

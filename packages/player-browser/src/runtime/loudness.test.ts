import { describe, expect, it } from 'vite-plus/test';
import {
  buildLoudnormArgs,
  calculateNormalizationGain,
  explainNormalizationGain,
  encodeStereoF32LE,
  LOUDNESS_POLICY,
  offsetLoudnessMeasurement,
  parseLoudnormLog,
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

describe('explainNormalizationGain', () => {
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

describe('buildLoudnormArgs', () => {
  it('reads raw stereo 48 kHz floats and measures to the null muxer', () => {
    const args = buildLoudnormArgs('loudness.f32');
    expect(args.join(' ')).toBe(
      '-hide_banner -nostats -loglevel info -f f32le -ar 48000 -ac 2 -i loudness.f32 -map 0:a:0 ' +
        '-af loudnorm=I=-18:TP=-3:print_format=json -f null -',
    );
  });
});

/** The tail of a real `loudnorm` run in the ffmpeg.wasm core (0.12.10), one log line per entry. */
const WASM_LOG_LINES = [
  'Input file #0 (/in.f32):',
  '  Input stream #0:0 (audio): 235 packets read (1920000 bytes); 235 frames decoded (240000 samples); ',
  '[Parsed_loudnorm_0 @ 0x1234] ',
  '{',
  '\t"input_i" : "-6.05",',
  '\t"input_tp" : "-6.02",',
  '\t"input_lra" : "0.00",',
  '\t"input_thresh" : "-16.05",',
  '\t"output_i" : "-17.98",',
  '\t"output_tp" : "-17.97",',
  '\t"output_lra" : "0.00",',
  '\t"output_thresh" : "-27.98",',
  '\t"normalization_type" : "dynamic",',
  '\t"target_offset" : "-0.02"',
  '}',
  'Statistics: 1920000 bytes read, 0 seeks',
  'Aborted()',
];

describe('parseLoudnormLog', () => {
  it('reads the input statistics of a multi-line log', () => {
    expect(parseLoudnormLog(WASM_LOG_LINES.join('\n'))).toEqual({ integratedLufs: -6.05, truePeakDbtp: -6.02 });
  });

  it('takes the last object with the input statistics among other JSON', () => {
    const log = [
      '{"unrelated": 1}',
      '{"input_i": "-30.00", "input_tp": "-10.00"}',
      'more output',
      '{"input_i": "-12.5", "input_tp": "+0.75"}',
      '{"output_i": "-18"}',
    ].join('\n');
    expect(parseLoudnormLog(log)).toEqual({ integratedLufs: -12.5, truePeakDbtp: 0.75 });
  });

  it('accepts numbers and exponents', () => {
    expect(parseLoudnormLog('{"input_i": -20, "input_tp": "-1e0"}')).toEqual({ integratedLufs: -20, truePeakDbtp: -1 });
  });

  it.each([
    ['silence', '{"input_i": "-inf", "input_tp": "-inf"}', 'Invalid'],
    ['nan', '{"input_i": "nan", "input_tp": "-3"}', 'Invalid'],
    ['an empty value', '{"input_i": "", "input_tp": "-3"}', 'Invalid'],
    ['a word', '{"input_i": "-12 LUFS", "input_tp": "-3"}', 'Invalid'],
    ['a missing peak', '{"input_i": "-12"}', 'Missing'],
    ['no JSON', 'Error opening input file loudness.f32.', 'Missing'],
    ['an empty log', '', 'Missing'],
    ['broken JSON', '{"input_i": "-12", "input_tp": }', 'Missing'],
  ])('rejects %s', (_name, log, message) => {
    expect(() => parseLoudnormLog(log)).toThrow(message);
  });
});

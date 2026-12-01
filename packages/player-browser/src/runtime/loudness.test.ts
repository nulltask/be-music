import { describe, expect, it } from 'vite-plus/test';
import {
  calculateNormalizationGain,
  clampLoudnessOffsetDb,
  explainNormalizationGain,
  LOUDNESS_POLICY,
  offsetLoudnessMeasurement,
  resolveNormalizationGainDb,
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

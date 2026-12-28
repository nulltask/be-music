import { expect, test } from 'vite-plus/test';
import {
  adjustBeatorajaJudgeTiming,
  createBeatorajaJudgeTimingCorrection,
  createLR2JudgeTimingSamples,
  isLR2JudgeTimingAutoAdjust,
  JUDGE_TIMING_AUTO_ADJUST_MODES,
  resolveJudgeTimingAutoAdjust,
  sampleLR2JudgeTiming,
  settleLR2JudgeTiming,
} from './judge-timing.ts';

/** The timing after each hit, from one play's correction. */
function adjusted(startMs: number, hits: readonly (readonly [judge: string, deltaMs: number | undefined])[]): number[] {
  const correction = createBeatorajaJudgeTimingCorrection();
  let current = startMs;
  return hits.map(([judge, deltaMs]) => (current = adjustBeatorajaJudgeTiming(current, correction, judge, deltaMs)));
}

test('beatoraja adds a 30th of each offset and moves by every whole millisecond', () => {
  for (const judge of ['PERFECT', 'GREAT', 'GOOD']) {
    // Small offsets add up: 10 ms late takes three hits.
    expect(
      adjusted(20, [
        [judge, 10],
        [judge, 10],
        [judge, 11],
        [judge, 10],
      ]),
    ).toEqual([20, 20, 21, 21]);
    expect(
      adjusted(20, [
        [judge, -10],
        [judge, -10],
        [judge, -11],
        [judge, -10],
      ]),
    ).toEqual([20, 20, 19, 19]);
    // What a hit leaves over goes to the next.
    expect(
      adjusted(20, [
        [judge, 45],
        [judge, 45],
      ]),
    ).toEqual([21, 23]);
    expect(
      adjusted(20, [
        [judge, 45],
        [judge, -45],
      ]),
    ).toEqual([21, 20]);
    // The largest offset that counts moves by the limit of a hit.
    expect(
      adjusted(20, [
        [judge, 150],
        [judge, 150.001],
        [judge, -150],
      ]),
    ).toEqual([25, 25, 20]);
  }
});

test('beatoraja ignores misses, mines, bad hits, automated hits and invalid samples', () => {
  for (const judge of ['BAD', 'POOR', 'READY']) expect(adjusted(7, [[judge, 100]])).toEqual([7]);
  for (const delta of [undefined, NaN, Infinity]) expect(adjusted(7, [['PERFECT', delta]])).toEqual([7]);
});

test('beatoraja keeps automatic updates within ±500 ms', () => {
  expect(
    adjusted(498, [
      ['GOOD', 150],
      ['GOOD', 150],
    ]),
  ).toEqual([500, 500]);
  expect(
    adjusted(-498, [
      ['GOOD', -150],
      ['GOOD', -150],
    ]),
  ).toEqual([-500, -500]);
});

test('reads every mode, and the boolean replays recorded before the modes', () => {
  for (const mode of JUDGE_TIMING_AUTO_ADJUST_MODES) expect(resolveJudgeTimingAutoAdjust(mode)).toBe(mode);
  expect(resolveJudgeTimingAutoAdjust(true)).toBe('BEATORAJA');
  for (const value of [false, undefined, null, 'ON', 1]) expect(resolveJudgeTimingAutoAdjust(value)).toBe('OFF');
  expect(isLR2JudgeTimingAutoAdjust('LR2-ON')).toBe(true);
  expect(isLR2JudgeTimingAutoAdjust('LR2-SILENT')).toBe(true);
  expect(isLR2JudgeTimingAutoAdjust('BEATORAJA')).toBe(false);
  expect(isLR2JudgeTimingAutoAdjust(undefined)).toBe(false);
});

test('LR2 samples PGREAT to BAD hits of normal notes, in whole milliseconds', () => {
  const samples = createLR2JudgeTimingSamples();
  for (const judge of ['PERFECT', 'GREAT', 'GOOD', 'BAD'])
    expect(sampleLR2JudgeTiming(samples, judge, 3.4, false)).toBe(true);
  expect(samples).toEqual({ count: 4, sumMs: 12 });
  // A miss or an empty POOR, a long note, and a judgment without an offset are not sampled.
  expect(sampleLR2JudgeTiming(samples, 'POOR', 100, false)).toBe(false);
  expect(sampleLR2JudgeTiming(samples, 'PERFECT', 5, true)).toBe(false);
  expect(sampleLR2JudgeTiming(samples, 'BAD', -50, true)).toBe(false);
  expect(sampleLR2JudgeTiming(samples, 'GREAT', undefined, false)).toBe(false);
  expect(sampleLR2JudgeTiming(samples, 'GREAT', NaN, false)).toBe(false);
  expect(samples).toEqual({ count: 4, sumMs: 12 });
});

test('LR2 steps 1 ms by the sign of the sum once more than nine hits are sampled', () => {
  const late = createLR2JudgeTimingSamples();
  for (let index = 0; index < 9; index += 1) sampleLR2JudgeTiming(late, 'GOOD', 40, false);
  // Nine samples leave the timing and the window alone.
  expect(settleLR2JudgeTiming(98, late)).toBe(98);
  expect(late.count).toBe(9);
  sampleLR2JudgeTiming(late, 'PERFECT', -1, false);
  // The tenth steps it by 1 ms only, past LR2's ±99 select range, and empties the window.
  expect(settleLR2JudgeTiming(99, late)).toBe(100);
  expect(late).toEqual({ count: 0, sumMs: 0 });

  const early = { count: 25, sumMs: -1 };
  expect(settleLR2JudgeTiming(0, early)).toBe(-1);
  const balanced = { count: 10, sumMs: 0 };
  expect(settleLR2JudgeTiming(7, balanced)).toBe(7);
  expect(balanced).toEqual({ count: 0, sumMs: 0 });
});

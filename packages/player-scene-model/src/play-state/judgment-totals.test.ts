import { describe, expect, test } from 'vite-plus/test';
import { countJudgmentTotals } from './judgment-totals.ts';

describe('countJudgmentTotals', () => {
  const counts = { perfect: 50, great: 20, good: 10, bad: 3, poor: 2 };

  test('counts every judgment of a note, and the BADs and POORs among them as combo breaks and BP', () => {
    expect(countJudgmentTotals(counts)).toEqual({
      notePoor: 2,
      emptyPoor: 0,
      judgedNotes: 85,
      comboBreaks: 5,
      missCount: 5,
    });
  });

  test('takes the empty POORs into the BP alone, once, whether or not the POOR shown counts them in', () => {
    const expected = { notePoor: 2, emptyPoor: 4, judgedNotes: 85, comboBreaks: 5, missCount: 9 };
    expect(countJudgmentTotals({ ...counts, emptyPoor: 4 })).toEqual(expected);
    // As LR2 shows them: POOR 6, 2 of them notes.
    expect(countJudgmentTotals({ ...counts, poor: 6, judgedPoor: 2, emptyPoor: 4 })).toEqual(expected);
  });

  test('takes the mine hits into the BP alone', () => {
    const expected = { notePoor: 2, emptyPoor: 4, judgedNotes: 85, comboBreaks: 5, missCount: 16 };
    expect(countJudgmentTotals({ ...counts, poor: 9, minePoor: 7, emptyPoor: 4 })).toEqual(expected);
    expect(countJudgmentTotals({ ...counts, poor: 13, judgedPoor: 9, minePoor: 7, emptyPoor: 4 })).toEqual(expected);
  });
});

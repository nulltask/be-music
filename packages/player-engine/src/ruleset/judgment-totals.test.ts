import { describe, expect, test } from 'vite-plus/test';
import { countJudgedNotes, countJudgmentTotals, resolveResultJudgments } from './judgment-totals.ts';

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

  test('takes the play’s own count of the notes judged over the judgments', () => {
    const ownCount = { ...counts, judgedNotes: 81 };
    expect(countJudgedNotes(ownCount)).toBe(81);
    expect(countJudgmentTotals(ownCount)).toEqual({ ...countJudgmentTotals(counts), judgedNotes: 81 });
  });

  test('takes the empty POORs into the BP alone', () => {
    expect(countJudgmentTotals({ ...counts, emptyPoor: 4 })).toEqual({
      notePoor: 2,
      emptyPoor: 4,
      judgedNotes: 85,
      comboBreaks: 5,
      missCount: 9,
    });
  });

  test('takes the mine hits into the BP alone', () => {
    const mined = { ...counts, poor: 9, minePoor: 7, emptyPoor: 4 };
    expect(countJudgmentTotals(mined)).toEqual({
      notePoor: 2,
      emptyPoor: 4,
      judgedNotes: 85,
      comboBreaks: 5,
      missCount: 16,
    });
    expect(countJudgedNotes(mined)).toBe(85);
  });
});

test('the counts of a result are the same whether or not its POOR shows the empty POORs', () => {
  // As LR2 shows them: POOR 6, 2 of them notes.
  const score = { perfect: 50, great: 20, good: 10, bad: 3, poor: 6, emptyPoor: 4 };
  expect(resolveResultJudgments({ score, judgedPoor: 2 })).toEqual({ ...score, poor: 2 });
  expect(resolveResultJudgments({ score })).toBe(score);
});

import { describe, expect, it } from 'vite-plus/test';
import { resolveRuntimeJudgmentTotals } from './judgment-totals.ts';

describe('resolveRuntimeJudgmentTotals', () => {
  it('takes the figures the player worked out, whatever the POOR shown counts in', () => {
    const judgmentTotals = { notePoor: 1, emptyPoor: 4, judgedNotes: 303, comboBreaks: 3, missCount: 7 };
    expect(resolveRuntimeJudgmentTotals({ perfect: 300, bad: 2, poor: 5, judgmentTotals })).toBe(judgmentTotals);
  });

  it('counts a runtime without them from its judgments, the empty POORs beside them', () => {
    expect(resolveRuntimeJudgmentTotals({ perfect: 300, bad: 2, poor: 1 }, 4)).toEqual({
      notePoor: 1,
      emptyPoor: 4,
      judgedNotes: 303,
      comboBreaks: 3,
      missCount: 7,
    });
    expect(resolveRuntimeJudgmentTotals({})).toMatchObject({ judgedNotes: 0, comboBreaks: 0, missCount: 0 });
  });
});

import { describe, expect, it } from 'vite-plus/test';
import { countDisplayedJudgedNotes } from './play-session.ts';

describe('countDisplayedJudgedNotes', () => {
  const summary = { perfect: 10, great: 5, good: 2, bad: 1, poor: 4, emptyPoor: 3 };

  it('counts every judgment, and leaves out empty POORs where the POOR display counts them', () => {
    expect(countDisplayedJudgedNotes(summary, { emptyPoorCountsInPoorDisplay: false })).toBe(22);
    expect(countDisplayedJudgedNotes(summary, { emptyPoorCountsInPoorDisplay: true })).toBe(19);
  });

  it('leaves out mine POORs and never goes below zero', () => {
    expect(
      countDisplayedJudgedNotes({ ...summary, minePoor: 2 } as typeof summary, { emptyPoorCountsInPoorDisplay: false }),
    ).toBe(20);
    expect(
      countDisplayedJudgedNotes(
        { perfect: 0, great: 0, good: 0, bad: 0, poor: 1, emptyPoor: 3 },
        { emptyPoorCountsInPoorDisplay: true },
      ),
    ).toBe(0);
  });
});

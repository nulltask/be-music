import { describe, expect, test, vi } from 'vite-plus/test';
import { bestScorePaceOf, loadBestScorePace, resolveBestPaceEXScore } from './best-pace.ts';
import type { GhostJudgmentStep } from './ghost-timeline.ts';

const NONE = { perfect: 0, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 };
const step = (exScore: number, counts: Partial<typeof NONE>): GhostJudgmentStep => ({
  seconds: 0,
  judgment: 'PERFECT',
  emptyPoor: false,
  combo: 0,
  maxCombo: 0,
  exScore,
  gauge: 0,
  counts: { ...NONE, ...counts },
});
/** A best score that hit its first note perfect, missed the second and hit the third great. */
const pace = bestScorePaceOf({
  noteCount: 3,
  judgments: [step(2, { perfect: 1 }), step(2, { perfect: 1, poor: 1 }), step(3, { perfect: 1, poor: 1, great: 1 })],
});
const played = (total: number, counts: Partial<typeof NONE>) => ({ ...NONE, ...counts, total });

describe('resolveBestPaceEXScore', () => {
  test('follows the course of the best score by the notes judged, not a share of it', () => {
    expect([0, 1, 2, 3].map((good) => resolveBestPaceEXScore(pace, 3, played(3, { good })))).toEqual([0, 2, 2, 3]);
  });

  test('leaves the share to stand in for a replay of another play, and for another number of notes', () => {
    expect(resolveBestPaceEXScore(pace, 5, played(3, { good: 1 }))).toBeUndefined();
    expect(resolveBestPaceEXScore(pace, 3, played(4, { good: 1 }))).toBeUndefined();
    expect(resolveBestPaceEXScore(undefined, 3, played(3, { good: 1 }))).toBeUndefined();
  });
});

describe('loadBestScorePace', () => {
  test('has no pace without a replay, once the play is gone, or when the replay cannot be read', async () => {
    expect(await loadBestScorePace({ kind: 'own-best', load: async () => undefined })).toBeUndefined();
    const load = vi.fn(async () => ({}) as never);
    expect(await loadBestScorePace({ kind: 'own-best', load }, () => false)).toBeUndefined();
    expect(load).toHaveBeenCalledTimes(1);
    expect(
      await loadBestScorePace({ kind: 'own-best', load: () => Promise.reject(new Error('unreadable')) }),
    ).toBeUndefined();
  });
});

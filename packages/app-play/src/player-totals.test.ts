import { describe, expect, it } from 'vite-plus/test';
import { EMPTY_PLAYER_TOTALS, type PlayerTotals } from '@be-music/player-engine/records';
import {
  addResultToTotals,
  parsePlayerTotals,
  serializePlayerTotals,
  type TotaledPlayResult,
} from './player-totals.ts';

const result = (over: Partial<TotaledPlayResult> = {}): TotaledPlayResult => ({
  score: { total: 4, perfect: 2, great: 1, good: 0, bad: 0, poor: 3, emptyPoor: 2, exScore: 5, score: 100 },
  judgedPoor: 1,
  judgments: [
    { judge: 'PERFECT', seconds: 1 },
    { judge: 'POOR', seconds: 2 },
    { judge: 'GREAT', seconds: 3 },
    { judge: 'PERFECT', seconds: 4 },
  ],
  cleared: true,
  playSeconds: 61.5,
  ...over,
});

describe('parsePlayerTotals / serializePlayerTotals', () => {
  const totals: PlayerTotals = {
    plays: 5,
    clears: 3,
    fails: 2,
    judgments: { perfect: 6, great: 5, good: 4, bad: 3, poor: 2, emptyPoor: 1 },
    combo: 7,
    maxCombo: 90,
    playSeconds: 3600,
  };

  it('round-trips the totals', () => {
    expect(parsePlayerTotals(serializePlayerTotals(totals))).toEqual(totals);
  });

  it('reads nothing played from an absent, broken or unknown store, and 0 for a malformed count', () => {
    for (const raw of [undefined, null, '', '{', '[]', '{"version":9,"totals":{"plays":5}}', '{"version":0}']) {
      expect(parsePlayerTotals(raw)).toEqual(EMPTY_PLAYER_TOTALS);
    }
    const raw = JSON.stringify({
      version: 0,
      totals: { plays: 4, clears: -1, fails: '2', judgments: null, combo: 1.5 },
    });
    expect(parsePlayerTotals(raw)).toEqual({ ...EMPTY_PLAYER_TOTALS, plays: 4 });
  });
});

describe('addResultToTotals', () => {
  it('adds a play, each empty POOR once', () => {
    expect(addResultToTotals(EMPTY_PLAYER_TOTALS, result())).toEqual({
      plays: 1,
      clears: 1,
      fails: 0,
      judgments: { perfect: 2, great: 1, good: 0, bad: 0, poor: 1, emptyPoor: 2 },
      combo: 2,
      maxCombo: 2,
      playSeconds: 61,
    });
  });

  it('adds a course stage without counting a play', () => {
    const totals = addResultToTotals(EMPTY_PLAYER_TOTALS, result({ cleared: false }), 'course-stage');
    expect(totals).toMatchObject({ plays: 0, clears: 0, fails: 0, playSeconds: 61, combo: 2 });
  });

  it('counts a two-player play once, by the better player, with the judgments of both', () => {
    const secondPlayer = result({ judgments: [{ judge: 'BAD', seconds: 5 }] }) as never;
    expect(addResultToTotals(EMPTY_PLAYER_TOTALS, result({ cleared: false, secondPlayer }))).toMatchObject({
      plays: 1,
      clears: 1,
      fails: 0,
      judgments: { perfect: 4, great: 2, poor: 2, emptyPoor: 4 },
      combo: 0,
      maxCombo: 2,
      playSeconds: 61,
    });
  });
});

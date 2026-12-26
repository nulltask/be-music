import type { ChartRanking } from '@be-music/player-scene-model';
import { describe, expect, test } from 'vite-plus/test';
import type { ScoreboardRulesetResult, ScoreboardSubmitResult } from '../scoreboard.ts';
import {
  answeredPlayRanking,
  failedPlayRanking,
  sendingPlayRanking,
  unsentPlayRanking,
  withSummaryCounts,
} from './sent-play-ranking.ts';

const RIVAL = { name: 'RIVAL', exScore: 900, lamp: 'HARD' } as const;
const BEFORE: ChartRanking = {
  state: 'loaded',
  sinceMs: 10,
  players: 20,
  clearedPlayers: 12,
  fullComboPlayers: 3,
  myRank: 9,
  rival: RIVAL,
};
const NOTHING = { exScore: false, lamp: false, missCount: false };
const answer = (entry: Partial<ScoreboardRulesetResult> = {}, rest: { unranked?: string } = {}) =>
  ({
    status: 'accepted',
    scoreId: 's1',
    results: [
      { ruleset: 'beatoraja', exScore: 1, clearLamp: 1, missCount: 1, rank: 1, players: 1, improved: NOTHING },
      { ruleset: 'lr2', exScore: 1000, clearLamp: 5, missCount: 4, rank: 7, players: 20, improved: NOTHING, ...entry },
    ],
    ...rest,
  }) as Exclude<ScoreboardSubmitResult, { status: 'failed' }>;

describe('a play sent to the ranking', () => {
  test('keeps the place from before while it is on its way', () => {
    expect(sendingPlayRanking(BEFORE, 'main', 500)).toEqual({
      ...BEFORE,
      state: 'loading',
      sinceMs: 500,
      sentAtMs: 500,
      previousRank: 9,
    });
  });

  test('has no place to compare with on the board of assisted plays, or with nothing known', () => {
    expect(sendingPlayRanking(BEFORE, 'assisted', 500).previousRank).toBeUndefined();
    expect(sendingPlayRanking(undefined, 'main', 500)).toEqual({ state: 'loading', sinceMs: 500, sentAtMs: 500 });
  });

  test('takes the place and the players of the ruleset it was judged by', () => {
    const sending = sendingPlayRanking(BEFORE, 'main', 500);
    expect(answeredPlayRanking(sending, answer(), 'lr2', 900, 'SENT')).toMatchObject({
      state: 'loaded',
      sinceMs: 900,
      sentAtMs: 500,
      myRank: 7,
      previousRank: 9,
      players: 20,
      message: 'SENT',
    });
    expect(answeredPlayRanking(sending, answer({ rank: 0 }), 'lr2', 900, 'SENT').myRank).toBeUndefined();
  });

  test('leaves the ranking as it was for a play that is kept unranked', () => {
    const sending = sendingPlayRanking(BEFORE, 'main', 500);
    const unranked = answer({}, { unranked: 'tempo' });
    expect(answeredPlayRanking(sending, unranked, 'lr2', 900, 'KEPT')).toMatchObject({
      state: 'loaded',
      myRank: 9,
      players: 20,
    });
    const unknown = sendingPlayRanking(undefined, 'main', 500);
    expect(answeredPlayRanking(unknown, unranked, 'lr2', 900, 'KEPT').state).toBe('failed');
  });

  test('says why it failed, or why it was not sent', () => {
    expect(failedPlayRanking(sendingPlayRanking(BEFORE, 'main', 500), 700, 'NO NETWORK')).toMatchObject({
      state: 'failed',
      sinceMs: 700,
      sentAtMs: 500,
      message: 'NO NETWORK',
    });
    expect(unsentPlayRanking('NOT IMPROVED')).toEqual({ state: 'offline', message: 'NOT IMPROVED' });
  });

  test('takes the clears from a summary of as many players only', () => {
    const answered = answeredPlayRanking(sendingPlayRanking(BEFORE, 'main', 0), answer({ players: 21 }), 'lr2', 1, '');
    expect(withSummaryCounts(answered, BEFORE).clearedPlayers).toBeUndefined();
    expect(withSummaryCounts(answered, { ...BEFORE, players: 21, clearedPlayers: 13 })).toMatchObject({
      players: 21,
      clearedPlayers: 13,
      fullComboPlayers: 3,
      rival: RIVAL,
    });
    const sending = sendingPlayRanking(BEFORE, 'main', 0);
    expect(withSummaryCounts(sending, undefined)).toBe(sending);
  });
});

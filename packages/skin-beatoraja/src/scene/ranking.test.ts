import { OFFLINE_RANKING, type ChartRanking } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import {
  beatorajaOnlineOps,
  beatorajaRankingNumber,
  beatorajaRankingTimerStart,
  beatorajaResultRankingPosition,
  beatorajaSelectRankingOps,
  type BeatorajaRankingScreen,
} from './ranking.ts';

const LOADED: ChartRanking = {
  state: 'loaded',
  sinceMs: 700,
  players: 300,
  clearedPlayers: 200,
  fullComboPlayers: 13,
  myRank: 12,
  previousRank: 20,
};
const STATES = ['offline', 'none', 'waiting', 'loading', 'failed'] as const;

describe('beatorajaRankingNumber', () => {
  const read = (ranking: ChartRanking | undefined, screen: BeatorajaRankingScreen, ids: readonly number[]) =>
    ids.map((id) => beatorajaRankingNumber(id, ranking, screen));

  it('reads the place, the players and their clears once the ranking is read', () => {
    for (const screen of ['select', 'result'] as const) {
      expect(read(LOADED, screen, [179, 180, 200])).toEqual([12, 300, 300]);
      // 200 of 300 is 66.6 %, 13 of 300 4.3 %.
      expect(read(LOADED, screen, [226, 227, 241, 228, 229, 242])).toEqual([200, 66, 6, 13, 4, 3]);
    }
    expect(read(LOADED, 'select', [182, 220])).toEqual([undefined, undefined]);
    expect(read(LOADED, 'result', [182, 220])).toEqual([20, undefined]);
  });

  it('hides them on select until then, and counts down the wait', () => {
    for (const state of STATES) {
      expect(read({ ...LOADED, state }, 'select', [179, 180, 200, 226, 227, 229, 242])).toEqual(
        Array(7).fill(undefined),
      );
      expect(beatorajaRankingNumber(220, { state }, 'select')).toBe(state === 'waiting' ? 1 : undefined);
    }
  });

  it('shows the places on a result from the sending on, 0 without one', () => {
    expect(read({ state: 'loading', myRank: 20, previousRank: 20, players: 300 }, 'result', [179, 180, 182])).toEqual([
      20, 300, 20,
    ]);
    expect(read({ state: 'loading' }, 'result', [179, 180, 200, 182, 226, 227])).toEqual([
      0,
      0,
      0,
      0,
      undefined,
      undefined,
    ]);
    expect(read(undefined, 'result', [179, 180, 182])).toEqual([undefined, undefined, undefined]);
  });

  it('has no rate over nobody and none the ranking does not say', () => {
    expect(read({ state: 'loaded', players: 0, clearedPlayers: 0 }, 'select', [179, 180, 226, 227, 228])).toEqual([
      0,
      0,
      0,
      undefined,
      undefined,
    ]);
    // The lamps one by one, and the ranking's rows.
    expect(read(LOADED, 'select', [202, 210, 222, 230, 240, 380, 390])).toEqual(Array(7).fill(undefined));
  });
});

describe("the ranking's ops", () => {
  it('names how the reading stands, 606 for no reading at all', () => {
    const ops = (ranking: ChartRanking | undefined) => beatorajaSelectRankingOps(ranking);
    expect(ops(LOADED)).toEqual([624]);
    expect(ops({ state: 'loaded', players: 0 })).toEqual([624, 603]);
    expect(ops({ state: 'failed' })).toEqual([624, 604]);
    expect(ops({ state: 'loading' })).toEqual([624, 608]);
    for (const ranking of [undefined, OFFLINE_RANKING, { state: 'none' }, { state: 'waiting' }] as const) {
      expect(ops(ranking)).toEqual([624, 606]);
    }
  });

  it('compares with a rival on the chart', () => {
    const rival = { name: 'RIVAL', exScore: 10, lamp: 'EASY' } as const;
    expect(beatorajaSelectRankingOps({ ...LOADED, rival })).toEqual([625]);
  });

  it('says whether a ranking is read at all', () => {
    expect([true, false, undefined].map(beatorajaOnlineOps)).toEqual([[51], [50], []]);
  });
});

describe('beatorajaRankingTimerStart', () => {
  const starts = (ranking: ChartRanking | undefined, screen: BeatorajaRankingScreen) =>
    [172, 173, 174, 175].map((id) => beatorajaRankingTimerStart(id, ranking, screen));

  it('runs one timer at a time on select', () => {
    expect(starts({ state: 'loading', sinceMs: 500 }, 'select')).toEqual([500, undefined, undefined, undefined]);
    expect(starts(LOADED, 'select')).toEqual([undefined, 700, undefined, undefined]);
    expect(starts({ state: 'failed', sinceMs: 900 }, 'select')).toEqual([undefined, undefined, 900, undefined]);
    for (const state of ['offline', 'none', 'waiting'] as const) {
      expect(starts({ state, sinceMs: 1 }, 'select')).toEqual(Array(4).fill(undefined));
    }
    expect(starts(undefined, 'select')).toEqual(Array(4).fill(undefined));
  });

  it('keeps the sending running on a result once the answer is there', () => {
    expect(starts({ state: 'loading', sinceMs: 500, sentAtMs: 500 }, 'result')).toEqual([
      500,
      undefined,
      undefined,
      undefined,
    ]);
    expect(starts({ ...LOADED, sentAtMs: 500 }, 'result')).toEqual([500, 700, undefined, undefined]);
  });
});

describe('beatorajaResultRankingPosition', () => {
  it('lists from five places above the player, past the tenth', () => {
    expect(beatorajaResultRankingPosition(LOADED)).toBeCloseTo(7 / 300);
    expect(beatorajaResultRankingPosition({ ...LOADED, myRank: 10 })).toBe(0);
    expect(beatorajaResultRankingPosition({ ...LOADED, state: 'loading' })).toBe(0);
    expect(beatorajaResultRankingPosition(undefined)).toBe(0);
  });
});

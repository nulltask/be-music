import { describe, expect, test } from 'vite-plus/test';
import { describeChartScoreboard } from './chart-scoreboard.ts';

describe('describeChartScoreboard', () => {
  const rival = { name: 'Alice', exScore: 712, lamp: 'HARD' } as const;

  test('says nothing of a chart without a summary', () => {
    expect(describeChartScoreboard(undefined, { exScore: 700 })).toBeUndefined();
  });

  test('tells the place, the clear rate and the lead over the opponent', () => {
    const scoreboard = { players: 340, clearedPlayers: 166, myRank: 12, rival };
    expect(describeChartScoreboard(scoreboard, { exScore: 700 })).toEqual({
      rivalName: 'Alice',
      rivalScore: '712 (-12)',
      standing: '#12 / 340 players',
      clearRate: '48% cleared',
    });
    expect(describeChartScoreboard(scoreboard, { exScore: 715 }, 'ja')).toEqual({
      rivalName: 'Alice',
      rivalScore: '712 (+3)',
      standing: '12 位 / 340 人',
      clearRate: '48% がクリア',
    });
    expect(describeChartScoreboard(scoreboard, { exScore: 712 })?.rivalScore).toBe('712 (±0)');
  });

  test('gives no difference without a score of the player', () => {
    expect(describeChartScoreboard({ players: 1, clearedPlayers: 1, rival })?.rivalScore).toBe('712');
    expect(describeChartScoreboard({ players: 1, clearedPlayers: 1, rival }, {})?.rivalScore).toBe('712');
  });

  test('hides the clear rate of fewer than ten players', () => {
    expect(describeChartScoreboard({ players: 9, clearedPlayers: 9 })).toEqual({ standing: '9 players' });
    expect(describeChartScoreboard({ players: 1, clearedPlayers: 0 })).toEqual({ standing: '1 player' });
    expect(describeChartScoreboard({ players: 10, clearedPlayers: 10 })?.clearRate).toBe('100% cleared');
  });

  test('never rounds a clear rate up to 100%', () => {
    expect(describeChartScoreboard({ players: 1000, clearedPlayers: 999 })?.clearRate).toBe('99% cleared');
  });
});

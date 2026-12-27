import { EMPTY_PLAYER_TOTALS } from '@be-music/player-engine/records';
import { describe, expect, test } from 'vite-plus/test';
import { beatorajaHostChartText, beatorajaHostInputs, beatorajaRankingTimerOnScreen } from './host-inputs.ts';

describe('beatorajaHostInputs', () => {
  test('names the ranking and the player on it only while one is read', () => {
    const app = { version: 'Player 1.0.0', rankingName: 'Ranking' };
    expect(beatorajaHostInputs({ app, ranking: { state: 'offline' } }, 'ME')).toEqual({
      online: false,
      host: { version: 'Player 1.0.0' },
    });
    expect(beatorajaHostInputs({ app, ranking: { state: 'none' } }, 'ME')).toEqual({
      online: true,
      host: { version: 'Player 1.0.0', rankingName: 'Ranking', rankingPlayerName: 'ME' },
    });
    expect(beatorajaHostInputs(undefined, 'ME')).toEqual({ online: false, host: {} });
  });

  test('passes on the totals and whether the chart has a text file', () => {
    expect(beatorajaHostInputs({ playerTotals: EMPTY_PLAYER_TOTALS }).playerTotals).toBe(EMPTY_PLAYER_TOTALS);
    expect([true, false].map((readme) => beatorajaHostInputs({ readme }).readme)).toEqual([true, false]);
  });
});

test('the texts of a chart read its hashes and the table it was picked from', () => {
  const table = { name: 'Insane', level: '★1' };
  expect(beatorajaHostChartText({ hashes: { md5: 'aa' }, table, app: {} })).toEqual({ md5: 'aa', table });
  expect(beatorajaHostChartText(undefined)).toEqual({});
});

describe('beatorajaRankingTimerOnScreen', () => {
  test('counts from the entry of the screen, and from its start for a ranking read before it', () => {
    const clock = { enteredAtMs: 1_000 };
    expect(beatorajaRankingTimerOnScreen(173, { state: 'loaded', sinceMs: 1_250 }, 'select', clock)).toBe(250);
    expect(beatorajaRankingTimerOnScreen(173, { state: 'loaded', sinceMs: 400 }, 'select', clock)).toBe(0);
    expect(beatorajaRankingTimerOnScreen(174, { state: 'loaded', sinceMs: 400 }, 'select', clock)).toBeUndefined();
    expect(beatorajaRankingTimerOnScreen(173, undefined, 'result', clock)).toBeUndefined();
  });
});

import { DatabaseSync } from 'node:sqlite';
import { CLEAR_LAMPS, clearLampRank } from '@be-music/player-engine/ruleset';
import { describe, expect, test } from 'vite-plus/test';
import { clearLampOrderSQL, clearLampRankAtOrderSQL } from './clear-lamp-sql.ts';

const evaluate = (expression: string): unknown =>
  new DatabaseSync(':memory:').prepare(`select ${expression} as value`).get()!.value;

describe('clear lamps in SQL', () => {
  test('a stored rank has the place of its lamp, and the place leads back to the rank', () => {
    for (const [order, lamp] of CLEAR_LAMPS.entries()) {
      const rank = clearLampRank(lamp);
      expect(evaluate(clearLampOrderSQL(String(rank))), lamp).toBe(order);
      expect(evaluate(clearLampRankAtOrderSQL(String(order))), lamp).toBe(rank);
    }
  });

  test('a rank no lamp has is the lowest, and no play has no lamp', () => {
    expect(evaluate(clearLampOrderSQL('99'))).toBe(0);
    expect(evaluate(clearLampRankAtOrderSQL('null'))).toBeNull();
  });
});

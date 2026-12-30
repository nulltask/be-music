import { describe, expect, it } from 'vite-plus/test';
import { beatorajaPropertyId, isBeatorajaNumberId } from './property-names.ts';
import { BEATORAJA_NUM } from './runtime-ids.ts';

describe('beatorajaPropertyId', () => {
  it("resolves the names of beatoraja's property factories, spelled as there", () => {
    expect(beatorajaPropertyId('number', 'score')).toBe(BEATORAJA_NUM.BEST_SCORE);
    // The factory's own misspelling.
    expect(beatorajaPropertyId('number', 'playtime_totla_saecond')).toBe(19);
    expect(beatorajaPropertyId('number', 'hispeed_lr2')).toBe(BEATORAJA_NUM.HISPEED_LR2);
  });

  it("resolves bmz-player's names after beatoraja's", () => {
    expect(beatorajaPropertyId('text', 'bmz_chart_text')).toBe(20100);
    expect(beatorajaPropertyId('text', 'bmz_difficulty_tables_text')).toBe(20400);
    expect(beatorajaPropertyId('text', 'bmz_difficulty_table_1')).toBe(20401);
    expect(beatorajaPropertyId('text', 'bmz_difficulty_table_10')).toBe(20410);
    expect(beatorajaPropertyId('text', 'bmz_difficulty_table_11')).toBeUndefined();
    expect(beatorajaPropertyId('option', 'bmz_difficulty_tables_visible')).toBe(20411);
  });

  it('knows no other name, an inherited one of the table included', () => {
    expect(beatorajaPropertyId('number', 'no_such_number')).toBeUndefined();
    expect(beatorajaPropertyId('number', 'constructor')).toBeUndefined();
    expect(beatorajaPropertyId('number', 'toString')).toBeUndefined();
  });
});

describe('isBeatorajaNumberId', () => {
  it('tells the ids beatoraja has a number for', () => {
    expect(isBeatorajaNumberId(BEATORAJA_NUM.BEST_SCORE)).toBe(true);
    expect(isBeatorajaNumberId(BEATORAJA_NUM.JUDGETIMING)).toBe(true);
    expect(isBeatorajaNumberId(99_999)).toBe(false);
  });
});

import { describe, expect, it } from 'vite-plus/test';
import { CLEAR_LAMPS } from '@be-music/player-engine/ruleset';
import {
  CLEAR_LAMP_COLORS,
  CLEAR_LAMP_LABELS,
  CLEAR_LAMP_SHORT_LABELS,
  CLEAR_LAMP_FLICKER_MS,
  describeBestRecord,
  folderLampRows,
  FULL_COMBO_LAMP_CYCLE_MS,
  resolveClearLampLight,
} from './select-record.ts';

describe('folderLampRows', () => {
  const none = Object.fromEntries(CLEAR_LAMPS.map((lamp) => [lamp, 0])) as Record<(typeof CLEAR_LAMPS)[number], number>;

  it('lists every lamp, worst first, the ones at 0 included', () => {
    const rows = folderLampRows({ total: 3, playable: 3, lamps: { ...none, NO_PLAY: 1, HARD: 2 } });
    expect(rows.map(({ lamp }) => lamp)).toEqual([...CLEAR_LAMPS]);
    expect(rows.filter(({ count }) => count > 0).map(({ label, count }) => [label, count])).toEqual([
      ['NO PLAY', 1],
      ['HARD', 2],
    ]);
  });

  it('counts the charts that cannot be played apart, so the rows add up to the total', () => {
    const rows = folderLampRows({ total: 5, playable: 2, lamps: { ...none, EASY: 2 } });
    expect(rows[0]).toEqual({ lamp: undefined, label: 'NOT PLAYABLE', count: 3 });
    expect(rows.reduce((sum, { count }) => sum + count, 0)).toBe(5);
  });
});

describe('describeBestRecord', () => {
  it('is undefined without a record', () => {
    expect(describeBestRecord(undefined, 1000)).toBeUndefined();
  });

  it('names the lamp and works the rate and DJ Rank out of the best EX score', () => {
    expect(
      describeBestRecord({ lamp: 'HARD', exScore: 1708, maxCombo: 812, missCount: 14, playCount: 9 }, 1000),
    ).toEqual({
      lamp: 'HARD',
      lampLabel: 'HARD CLEAR',
      exScore: 1708,
      maxExScore: 2000,
      rate: 0.854,
      rateLabel: '85.40%',
      rank: 'AA',
      missCount: 14,
      maxCombo: 812,
      playCount: 9,
    });
  });

  it('cuts the rate rather than rounding it up', () => {
    expect(describeBestRecord({ lamp: 'FULL_COMBO', exScore: 1999 }, 1000)?.rateLabel).toBe('99.95%');
    expect(describeBestRecord({ lamp: 'FULL_COMBO', exScore: 2999 }, 1500)?.rateLabel).toBe('99.96%');
    expect(describeBestRecord({ lamp: 'MAX', exScore: 2000 }, 1000)).toMatchObject({
      rateLabel: '100.00%',
      rank: 'AAA',
    });
  });

  it('leaves the rate and rank out when the notes are unknown or the record keeps no score', () => {
    expect(describeBestRecord({ lamp: 'EASY', exScore: 500, playCount: 2 })).toEqual({
      lamp: 'EASY',
      lampLabel: 'EASY CLEAR',
      exScore: 500,
      playCount: 2,
    });
    expect(describeBestRecord({ lamp: 'ASSIST_EASY', playCount: 1 }, 1000)).toEqual({
      lamp: 'ASSIST_EASY',
      lampLabel: 'ASSIST CLEAR',
      playCount: 1,
    });
    expect(describeBestRecord({ lamp: 'FAILED', exScore: 10 }, 0)?.rank).toBeUndefined();
  });
});

describe('clear lamp labels and colours', () => {
  it('names and colours every lamp', () => {
    for (const lamp of CLEAR_LAMPS) {
      expect(CLEAR_LAMP_LABELS[lamp]).toMatch(/\S/);
      expect(CLEAR_LAMP_SHORT_LABELS[lamp]).toMatch(/\S/);
      expect(CLEAR_LAMP_COLORS[lamp]).toBeGreaterThanOrEqual(0);
    }
    expect([CLEAR_LAMP_LABELS.HARD, CLEAR_LAMP_SHORT_LABELS.HARD]).toEqual(['HARD CLEAR', 'HARD']);
  });
});

describe('resolveClearLampLight', () => {
  it('leaves NO PLAY unlit', () => {
    expect(resolveClearLampLight('NO_PLAY', 0)).toMatchObject({ alpha: 0, flash: false });
  });

  it('flickers every lit lamp at full brightness, flashing towards white', () => {
    const flash = CLEAR_LAMP_FLICKER_MS / 2;
    const channels = (color: number) => [(color >> 16) & 255, (color >> 8) & 255, color & 255];
    for (const lamp of ['FAILED', 'EASY', 'NORMAL'] as const) {
      expect(resolveClearLampLight(lamp, flash)).toEqual({ color: CLEAR_LAMP_COLORS[lamp], alpha: 1, flash: false });
      const lit = resolveClearLampLight(lamp, 0);
      expect([lit.alpha, lit.flash]).toEqual([1, true]);
      channels(lit.color).forEach((channel, i) =>
        expect(channel).toBeGreaterThanOrEqual(channels(CLEAR_LAMP_COLORS[lamp])[i]!),
      );
      expect(resolveClearLampLight(lamp, CLEAR_LAMP_FLICKER_MS).color).toBe(lit.color);
    }
    expect(resolveClearLampLight('EASY', 0).color).not.toBe(CLEAR_LAMP_COLORS.EASY);
    expect(resolveClearLampLight('FAILED', -flash).alpha).toBe(1);
  });

  it('flickers every lit lamp visibly, the near-white HARD and MAX included', () => {
    const channels = (color: number) => [(color >> 16) & 255, (color >> 8) & 255, color & 255];
    const distance = (a: number, b: number) =>
      Math.max(...channels(a).map((channel, i) => Math.abs(channel - channels(b)[i]!)));
    for (const lamp of CLEAR_LAMPS) {
      if (lamp === 'NO_PLAY') continue;
      const flash = resolveClearLampLight(lamp, 0);
      const between = resolveClearLampLight(lamp, CLEAR_LAMP_FLICKER_MS / 2);
      expect([flash.alpha, between.alpha]).toEqual([1, 1]);
      expect(distance(flash.color, between.color), lamp).toBeGreaterThanOrEqual(40);
    }
  });

  it('cycles FULL COMBO through the hues, offset by phase', () => {
    const start = resolveClearLampLight('FULL_COMBO', 0).color;
    expect(resolveClearLampLight('FULL_COMBO', FULL_COMBO_LAMP_CYCLE_MS / 3).color).not.toBe(start);
    expect(resolveClearLampLight('FULL_COMBO', FULL_COMBO_LAMP_CYCLE_MS).color).toBe(start);
    // 0 ms and 0.3 of the cycle both fall in a flash, so only the phase moves the hue.
    expect(resolveClearLampLight('FULL_COMBO', 0, 0.3).color).toBe(
      resolveClearLampLight('FULL_COMBO', FULL_COMBO_LAMP_CYCLE_MS * 0.3).color,
    );
    expect(resolveClearLampLight('FULL_COMBO', -FULL_COMBO_LAMP_CYCLE_MS / 2).alpha).toBe(1);
  });

  it('washes PERFECT and MAX towards white', () => {
    const channels = (color: number) => [(color >> 16) & 255, (color >> 8) & 255, color & 255];
    const spread = (color: number) => Math.max(...channels(color)) - Math.min(...channels(color));
    expect(spread(resolveClearLampLight('MAX', 0).color)).toBeLessThan(
      spread(resolveClearLampLight('PERFECT', 0).color),
    );
    expect(spread(resolveClearLampLight('PERFECT', 0).color)).toBeLessThan(
      spread(resolveClearLampLight('FULL_COMBO', 0).color),
    );
  });
});

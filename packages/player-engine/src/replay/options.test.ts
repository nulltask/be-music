import { describe, expect, test } from 'vite-plus/test';
import {
  diffReplayOptions,
  parseReplayOptionChanges,
  parseReplayOptionState,
  resolveReplayOptionsAt,
  selectReplayOptions,
} from './options.ts';
import type { ReplayOptionChange } from './options.ts';

describe('replay option timeline', () => {
  test('preserves source names and primitive values without keeping mutable caller objects', () => {
    const source = { displayAreaInfo: 'ON', noteDurationMs: 300, visualConstant: true, future: null };
    const parsed = parseReplayOptionState(JSON.parse(JSON.stringify(source)));
    source.noteDurationMs = 9;
    expect(parsed).toEqual({ displayAreaInfo: 'ON', noteDurationMs: 300, visualConstant: true, future: null });
    for (const value of [{ nested: {} }, { array: [] }, { n: Infinity }, []])
      expect(() => parseReplayOptionState(value)).toThrow();
  });
  test('rejects invalid times and retains edits sharing one chart time', () => {
    for (const timeUs of [-0.5, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
      expect(() => parseReplayOptionChanges([{ timeUs, values: {} }])).toThrow();
    expect(() =>
      parseReplayOptionChanges([
        { timeUs: 2, values: {} },
        { timeUs: 1, values: {} },
      ]),
    ).toThrow();
    expect(() =>
      parseReplayOptionChanges([
        { timeUs: 0, values: {} },
        { timeUs: -1, values: {} },
      ]),
    ).toThrow();
    // A play that starts before its chart changes options at negative times.
    expect(parseReplayOptionChanges([{ timeUs: -1_000_000, values: { lift1P: 3 } }])).toEqual([
      { timeUs: -1_000_000, values: { lift1P: 3 } },
    ]);
    expect(() => parseReplayOptionChanges({})).toThrow();
    expect(() => parseReplayOptionChanges([{ timeUs: 0, values: { n: {} } }])).toThrow();
    const changes = parseReplayOptionChanges([
      { timeUs: 0, values: { lift1P: 3 } },
      { timeUs: 0, values: { lift1P: 4 } },
    ]);
    expect(resolveReplayOptionsAt({ lift1P: 2 }, changes, 0)).toEqual({ lift1P: 4 });
  });
  test('reconstructs forward playback and backward seeks without mutating initial values', () => {
    const initial = { lift1P: 2, displayAreaInfo: 'OFF' };
    const changes: ReplayOptionChange[] = [
      { timeUs: 10, values: { lift1P: 3 } },
      { timeUs: 20, values: { displayAreaInfo: 'ON' } },
    ];
    expect(resolveReplayOptionsAt(initial, changes, 20)).toEqual({ lift1P: 3, displayAreaInfo: 'ON' });
    expect(resolveReplayOptionsAt(initial, changes, 9)).toEqual(initial);
    expect(initial.lift1P).toBe(2);
    expect(diffReplayOptions(initial, initial)).toBeUndefined();
    expect(diffReplayOptions(initial, { ...initial, lift1P: 3 })).toEqual({ lift1P: 3 });
    expect(resolveReplayOptionsAt(undefined, undefined, 0)).toEqual({});
  });
  test.each([
    ['gauge1P', 'HARD', 'play.gauge'],
    ['autoPlay', true, 'play.mode'],
    ['random2P', 'MIRROR', 'play.randomLane'],
    ['mineModifier', 'REMOVE', 'play.mines'],
    ['hiSpeed', 2, 'play.view'],
  ])('refuses %s, which a field of the replay holds', (option, value, place) => {
    expect(() => parseReplayOptionState({ [option]: value })).toThrow(`play.options.${option}: recorded in ${place}`);
    expect(() => parseReplayOptionChanges([{ timeUs: 0, values: { [option]: value } }])).toThrow(
      `play.optionChanges[0].values.${option}: recorded in ${place}`,
    );
    expect(selectReplayOptions({ [option]: value, displayAreaInfo: 'ON' })).toEqual({ displayAreaInfo: 'ON' });
  });
  test('names no option of a practice play, which records no replay', () => {
    expect(() => parseReplayOptionState({ practice: true })).toThrow(
      'play.options.practice: a replay is not of a practice play',
    );
    expect(selectReplayOptions({ practiceTempo: 0.5, toString: 'own' })).toEqual({ toString: 'own' });
  });
});

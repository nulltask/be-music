import { describe, expect, test } from 'vite-plus/test';
import {
  findZoneMismatch,
  zoneInnerCheck,
  zoneStartCheck,
  type DocumentTime,
  type DocumentZoneObject,
} from './chart-verification-zones.ts';
import type { ReplayNote } from './format.ts';

const BEAT_US = 500_000;
const at = (beat: number): DocumentTime => ({ timeUs: beat * BEAT_US, toleranceUs: 100 });
const object = (beat: number, paired = false): DocumentZoneObject => ({
  column: '17',
  paired,
  ends: false,
  measure: Math.floor(beat / 4),
  beat,
  at: at(beat),
  tail: at(beat + 1),
});
const zone = (from: number, to: number, column = '17'): ReplayNote => ({
  type: 'freezone',
  zone: true,
  channel: column,
  timeUs: from * BEAT_US,
  endTimeUs: to * BEAT_US,
});

describe('findZoneMismatch', () => {
  // Work that grew with the square of the count would run into the test's timeout.
  const COUNT = 100_000;
  const beats = (step: number) => Array.from({ length: COUNT }, (_, index) => index * step);

  test.each([
    ['merged half a beat apart', beats(0.5).map((beat) => object(beat)), [zone(0, (COUNT - 1) / 2 + 1)], 0],
    ['merged across rounded measure lengths', beats(1).map((beat) => object(beat)), [zone(0, COUNT)], 0.01],
    [
      'in pairs',
      beats(0.5).map((beat) => object(beat, true)),
      Array.from({ length: COUNT / 2 }, (_, index) => zone(index, index + 0.5)),
      0,
    ],
  ])('compares any number of objects %s', (_name, objects, zones, slack) => {
    expect(findZoneMismatch(zones, objects, [], () => slack)).toBeUndefined();
    const last = zones.at(-1)!;
    const moved = [...zones.slice(0, -1), { ...last, endTimeUs: last.endTimeUs! + 1000 }];
    expect(findZoneMismatch(moved, objects, [], () => slack)).toContain("is not the document's");
  });

  test('compares any number of zones that FREE ZONE notes start with', () => {
    const objects = beats(1).map((beat) => object(beat));
    const notes = objects.map((entry) => ({ column: '17', at: entry.at }));
    expect(findZoneMismatch([], objects, notes, () => 0.01)).toBeUndefined();
    expect(findZoneMismatch([], objects, notes.slice(1), () => 0.01)).toContain("is not the document's");
    expect(findZoneMismatch([zone(0.5, 2)], objects, notes, () => 0.01)).toContain('document none');
  });

  test('tells zones apart that start within the tolerance of each other', () => {
    const near = 60 / BEAT_US;
    const objects = [object(0, true), object(near, true), object(3, true), object(4, true)];
    const zones = [zone(0, 1), zone(near, 3), zone(4, 5)];
    expect(findZoneMismatch(zones, objects, [], () => 0)).toBeUndefined();
  });
});

describe('zoneInnerCheck', () => {
  const tap = (beat: number, zoneInner: boolean, channel = '16'): ReplayNote => ({
    type: 'normal',
    channel,
    timeUs: beat * BEAT_US,
    ...(zoneInner ? { zoneInner } : {}),
  });

  test('takes a zone from its start to its end, and zones that overlap or touch together', () => {
    // On the lane of column 17: 1-4 with 2-3 inside it, 4-5 touching it, and 7-8. On that of 27: 0-9.
    const zones = [zone(7, 8), zone(1, 4), zone(2, 3), zone(4, 5), zone(0, 9, '27')];
    const check = zoneInnerCheck(zones, false);
    const checkWithBranches = zoneInnerCheck(zones, true);
    for (const [beat, inside] of [
      [0.5, false],
      [1, true],
      [3.5, true],
      [4.5, true],
      [5, true],
      [6, false],
      [7, true],
      [8, true],
      [8.5, false],
    ] as const) {
      expect(check(tap(beat, true), '16', true)).toBe(inside);
      expect(check(tap(beat, false), '16', true)).toBe(!inside);
      // A tap that is charted elsewhere or as another object is no inner note.
      expect(check(tap(beat, false), '11', true)).toBe(true);
      expect(check(tap(beat, true), '16', false)).toBe(false);
      // A zone of a `#CONDITIONAL` branch, which is not looked at, may explain a mark outside these zones.
      expect(checkWithBranches(tap(beat, true), '16', true)).toBe(true);
      expect(checkWithBranches(tap(beat, true), '16', false)).toBe(!inside);
    }
  });

  test('checks any number of notes against any number of zones', () => {
    const count = 100_000;
    const check = zoneInnerCheck(
      Array.from({ length: count }, (_, index) => zone(index, index + 0.5)),
      false,
    );
    for (let index = 0; index < count; index += 1) {
      if (!check(tap(index + 0.25, true), '16', true) || check(tap(index + 0.25, false), '16', true))
        expect.unreachable(`tap ${index}`);
    }
  });
});

test('zoneStartCheck finds the zone that starts at a time of its column', () => {
  const starts = zoneStartCheck([zone(4, 5), zone(1, 2), { ...zone(2, 3, '27'), sourceChannel: '17' }]);
  expect([1, 2, 4].every((beat) => starts('17', at(beat)))).toBe(true);
  expect(starts('17', { timeUs: BEAT_US + 100, toleranceUs: 100 })).toBe(true);
  expect(starts('17', { timeUs: BEAT_US + 101, toleranceUs: 100 })).toBe(false);
  expect(starts('27', at(2))).toBe(false);
});

import { expect, test } from 'vite-plus/test';
import { differences, compareReference, type Observation } from './compare.ts';

const sound = (timeUs: number, lane = '11'): Observation => ({ kind: 'audio', timeUs, data: { lane } });
const tolerance = { audio: 999 };

test('only the measured timestamps allow sub-millisecond drift', () => {
  expect(differences([sound(0)], [sound(999)], tolerance)).toEqual([]);
  expect(differences([sound(0)], [sound(1000)], tolerance)[0]?.reason).toBe('time');
  const judge = { ...sound(0), kind: 'judgment' as const };
  expect(differences([judge], [{ ...judge, timeUs: 1 }], tolerance)[0]?.reason).toBe('time');
  expect(() => differences([], [], { audio: -1 })).toThrow(RangeError);
  expect(() => differences([], [sound(NaN)])).toThrow(RangeError);
});
test('event order, kind, multiplicity and payload are exact', () => {
  const a = sound(0),
    b = sound(0, '12');
  expect(differences([a, b, a], [b, a], tolerance).map((d) => d.reason)).toEqual(['structure', 'structure', 'missing']);
  expect(differences([a], [{ ...a, kind: 'input' }, a], tolerance).map((d) => d.reason)).toEqual([
    'structure',
    'extra',
  ]);
});
test('a known difference pins the previous behavior until reviewed', () => {
  const compare = (baseline: number, now: number) =>
    compareReference([sound(0)], [sound(baseline)], [sound(now)], tolerance).status;
  expect(compare(0, 10)).toBe('match');
  expect(compare(0, 1000)).toBe('regression');
  expect(compare(2000, 2000)).toBe('known');
  expect(compare(2000, 2001)).toBe('changed');
  expect(compare(2000, 0)).toBe('resolved');
});

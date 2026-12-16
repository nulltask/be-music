import { describe, expect, test } from 'vite-plus/test';
import {
  bm98ZoneJudge,
  judgedZoneAutoJudge,
  recordJudgedZoneHit,
  resolveJudgedZoneJudge,
  countsAsZoneHit,
  isJudgedZoneOpen,
  judgedZoneDueUs,
  judgedZoneJudge,
  judgedZoneLane,
  resolveZonePress,
} from './judged-zone.ts';

describe('judged FREE ZONE rules', () => {
  test('a zone is played on the scratch lane beside its column', () => {
    expect(judgedZoneLane('17')).toBe('16');
    expect(judgedZoneLane('27')).toBe('26');
    expect(judgedZoneLane('16')).toBeUndefined();
  });

  test('a zone is open from its start to its close, both included', () => {
    const zone = { startUs: 1_000, closeUs: 3_000 };
    expect([999, 1_000, 2_000, 3_000, 3_001].map((atUs) => isJudgedZoneOpen(zone, atUs))).toEqual([
      false,
      true,
      true,
      true,
      false,
    ]);
  });

  test('a zone falls due at its end, or once its last pending inner note can no longer be pressed', () => {
    expect(judgedZoneDueUs(2_000, 2_500, [])).toBe(2_000);
    expect(judgedZoneDueUs(2_000, 2_500, [1_200, 1_900])).toBe(2_000);
    expect(judgedZoneDueUs(2_000, 2_500, [1_200, 2_300])).toBe(2_300);
    // A hit inner note no longer holds the zone open.
    expect(judgedZoneDueUs(2_000, 2_500, [1_200, Number.NEGATIVE_INFINITY])).toBe(2_000);
    // Never later than the close.
    expect(judgedZoneDueUs(2_000, 2_500, [2_500, 2_600])).toBe(2_500);
  });

  test('a zone is missed unpressed, a PGREAT with every inner note hit and a GREAT otherwise', () => {
    expect(judgedZoneJudge(false, 0, 0)).toBe(4);
    expect(judgedZoneJudge(false, 2, 2)).toBe(4);
    expect(judgedZoneJudge(true, 0, 0)).toBe(0);
    expect(judgedZoneJudge(true, 2, 2)).toBe(0);
    expect(judgedZoneJudge(true, 1, 2)).toBe(1);
  });

  test('BM98’s rule: missed unpressed, a GREAT when every hit landed at the top and a GOOD otherwise', () => {
    expect(bm98ZoneJudge(false, 0, false)).toBe(4);
    expect(bm98ZoneJudge(true, 0, false)).toBe(2);
    expect(bm98ZoneJudge(true, 2, false)).toBe(1);
    expect(bm98ZoneJudge(true, 2, true)).toBe(2);
    const progress = { pressed: false, hits: 0, topHits: 0, broken: false };
    recordJudgedZoneHit(progress, 1);
    expect(resolveJudgedZoneJudge('bm98', progress, 2)).toBe(1);
    // KaleidBeat's rule reads the same progress: one of two inner notes hit.
    expect(resolveJudgedZoneJudge(undefined, progress, 2)).toBe(1);
    recordJudgedZoneHit(progress, 2);
    expect(progress).toEqual({ pressed: true, hits: 2, topHits: 1, broken: true });
    expect(resolveJudgedZoneJudge('bm98', progress, 2)).toBe(2);
    expect(resolveJudgedZoneJudge(undefined, progress, 2)).toBe(0);
    expect([judgedZoneAutoJudge('bm98'), judgedZoneAutoJudge(undefined)]).toEqual([1, 0]);
  });

  test('an inner note counts when it is hit GOOD or better', () => {
    expect(([0, 1, 2, 3] as const).map(countsAsZoneHit)).toEqual([true, true, true, false]);
  });

  test('a press goes to the inner note it hits, inside a zone or not', () => {
    expect(resolveZonePress(true, 'inner', 0)).toBe('inner');
    expect(resolveZonePress(false, 'inner', 3)).toBe('inner');
  });

  test('inside a zone an empty press and a BAD on another tap are silent', () => {
    expect(resolveZonePress(true, 'none', undefined)).toBe('silent');
    expect(resolveZonePress(true, 'tap', 3)).toBe('silent');
    expect(resolveZonePress(true, 'tap', 2)).toBe('judge');
    // A long note's head keeps its judgment.
    expect(resolveZonePress(true, 'long', 3)).toBe('judge');
  });

  test('outside a zone every other press is judged as usual', () => {
    expect(resolveZonePress(false, 'none', undefined)).toBe('judge');
    expect(resolveZonePress(false, 'tap', 3)).toBe('judge');
    expect(resolveZonePress(false, 'long', 0)).toBe('judge');
  });
});

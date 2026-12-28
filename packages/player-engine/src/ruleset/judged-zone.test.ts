import { describe, expect, test } from 'vite-plus/test';
import {
  countsAsZoneHit,
  createZoneLookup,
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

describe('createZoneLookup', () => {
  test('finds the first zone, by start, that a time lies in, ends included', () => {
    const long = { startUs: 0, endUs: 100 };
    const inside = { startUs: 10, endUs: 20 };
    const late = { startUs: 90, endUs: 200 };
    const zoneAt = createZoneLookup([long, inside, late]);
    expect(zoneAt(-1)).toBeUndefined();
    expect([0, 15, 20, 95, 100].map((timeUs) => zoneAt(timeUs))).toEqual([long, long, long, long, long]);
    expect([101, 200].map((timeUs) => zoneAt(timeUs))).toEqual([late, late]);
    expect(zoneAt(201)).toBeUndefined();
    // The next one that is accepted, when the first is not.
    expect(zoneAt(15, (zone) => zone !== long)).toBe(inside);
    expect(zoneAt(50, (zone) => zone !== long)).toBeUndefined();
    expect(createZoneLookup([])(0)).toBeUndefined();
  });

  test('answers as a search through every zone does', () => {
    let state = 7;
    const pick = (count: number) => {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      return (state >>> 16) % count;
    };
    for (let round = 0; round < 50; round += 1) {
      const zones = Array.from({ length: pick(12) }, () => {
        const startUs = pick(60);
        return { startUs, endUs: startUs + 1 + pick(25) };
      }).sort((left, right) => left.startUs - right.startUs);
      const zoneAt = createZoneLookup(zones);
      for (let timeUs = 0; timeUs < 90; timeUs += 1)
        expect(zoneAt(timeUs)).toBe(zones.find((zone) => zone.startUs <= timeUs && timeUs <= zone.endUs));
    }
  });
});

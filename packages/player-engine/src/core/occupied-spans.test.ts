import { describe, expect, test } from 'vite-plus/test';
import { OccupiedSpans } from './occupied-spans.ts';

describe('OccupiedSpans', () => {
  test('a span meets another that shares any instant with it, ends included', () => {
    const spans = new OccupiedSpans([5, 1, 2, 3, 4, 2]);
    expect(spans.meets(1, 5)).toBe(false);
    spans.add(2, 3);
    expect(spans.meets(1, 1)).toBe(false);
    expect(spans.meets(1, 2)).toBe(true);
    expect(spans.meets(3, 5)).toBe(true);
    expect(spans.meets(4, 5)).toBe(false);
    expect(spans.meets(1, 5)).toBe(true);
  });

  test('answers as a comparison with every span does', () => {
    let state = 1;
    const pick = (count: number) => {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      return (state >>> 16) % count;
    };
    for (let round = 0; round < 50; round += 1) {
      const queries = Array.from({ length: 40 }, () => {
        const start = pick(60) / 4;
        return { start, end: start + (pick(3) === 0 ? pick(12) / 4 : 0) };
      });
      const spans = new OccupiedSpans(queries.flatMap(({ start, end }) => [start, end]));
      const held: typeof queries = [];
      for (const query of queries) {
        const meets = held.some((span) => span.start <= query.end && query.start <= span.end);
        expect(spans.meets(query.start, query.end)).toBe(meets);
        if (meets) continue;
        spans.add(query.start, query.end);
        held.push(query);
      }
    }
  });

  test('refuses a time that was not named', () => {
    expect(() => new OccupiedSpans([1]).add(1, 2)).toThrow(RangeError);
  });
});

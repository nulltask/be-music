import { describe, expect, test } from 'vite-plus/test';
import { createScrollClock, thawStops, type StitchedStop } from './stops.ts';

const THAW = 0.25;

/** The time a chart gives an object laid at the scroll position of `seconds`: a STOP counts from just after its own. */
function chartSeconds(seconds: number, stops: readonly StitchedStop[]): number {
  const scrollSeconds = createScrollClock(stops);
  const position = scrollSeconds(seconds);
  const before = stops.filter((stop) => scrollSeconds(stop.seconds) < position);
  return before.reduce((total, stop) => total + stop.duration, position);
}

describe('createScrollClock', () => {
  /** Every STOP added for each time, as the first stitched charts were made. */
  function addedUp(seconds: number, stops: readonly StitchedStop[]): number {
    let frozen = 0;
    for (const stop of stops) {
      if (stop.seconds >= seconds) break;
      frozen += Math.min(stop.duration, seconds - stop.seconds);
    }
    return seconds - frozen;
  }
  let seed = 1;
  const random = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;

  test('gives the same time to the last bit as adding every STOP up', () => {
    for (let round = 0; round < 300; round += 1) {
      // Long ones hold the start of others, as those of two stages do at a seam.
      const longest = round % 2 === 0 ? 0.3 : 6;
      const stops = Array.from({ length: round % 40 }, () => ({
        seconds: random() * 20,
        duration: random() * longest,
      }));
      stops.sort((left, right) => left.seconds - right.seconds);
      const scrollSeconds = createScrollClock(stops);
      const edges = stops.flatMap(({ seconds, duration }) => [seconds, seconds + duration]);
      for (const seconds of [...edges, -1, 0, 100, ...Array.from({ length: 20 }, () => random() * 25)])
        expect(scrollSeconds(seconds)).toBe(addedUp(seconds, stops));
    }
  });

  test('answers for any number of STOPs', () => {
    // Work that grew with the square of the count would run into the test's timeout.
    const count = 200_000;
    const scrollSeconds = createScrollClock(
      Array.from({ length: count }, (_, index) => ({ seconds: index, duration: 0.5 })),
    );
    for (let index = 0; index < count; index += 1)
      if (scrollSeconds(index + 0.75) !== (index + 1) / 2 - 0.25) expect.unreachable(`time ${index}`);
  });
});

describe('thawStops', () => {
  test('leaves a STOP that holds no object as it is', () => {
    const stops = [{ seconds: 2, duration: 3 }];
    expect(thawStops(stops, [0, 1, 2, 5.5, 8], THAW)).toEqual(stops);
    expect(thawStops([], [1], THAW)).toEqual([]);
  });

  test('splits a STOP before an object inside it and keeps its length', () => {
    expect(thawStops([{ seconds: 2, duration: 3 }], [4], THAW)).toEqual([
      { seconds: 2, duration: 1.75 },
      { seconds: 4, duration: 1.25 },
    ]);
  });

  test.each([
    ['objects inside, at the end of and after a STOP', [[2, 3]], [1, 2, 3, 4, 5, 5.5, 9]],
    ['STOPs that overlap', [[2, 3], [4, 4]], [1, 3, 4, 6, 8, 9]], // prettier-ignore
    ['a STOP inside a longer one', [[2, 6], [4, 1]], [1, 5, 7, 9, 12]], // prettier-ignore
    ['STOPs that start together', [[2, 3], [2, 1]], [2, 4, 6]], // prettier-ignore
    ['a STOP right behind another', [[2, 3], [5.125, 1]], [3, 5.125, 7, 9]], // prettier-ignore
    ['a STOP that starts before the one before it has caught up', [[2, 3], [5.375, 1]], [2.5, 3, 3.5, 4, 5.375, 8]], // prettier-ignore
  ] as Array<[string, number[][], number[]]>)('keeps the time of every object: %s', (_name, stops, times) => {
    const thawed = thawStops(
      stops.map(([seconds, duration]) => ({ seconds: seconds!, duration: duration! })),
      times,
      THAW,
    );
    expect(times.map((seconds) => chartSeconds(seconds, thawed))).toEqual(times);
    // One STOP to a position.
    const scrollSeconds = createScrollClock(thawed);
    const positions = thawed.map((stop) => scrollSeconds(stop.seconds));
    for (const [index, position] of positions.entries())
      if (index > 0) expect(position - positions[index - 1]!).toBeGreaterThanOrEqual(THAW);
  });
});

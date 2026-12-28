import { expect, test } from 'vite-plus/test';
import { createLaneCover, type LanePlace } from './lane-cover.ts';

const compare = (left: number, right: number): number => left - right;

test('a tap takes its own place, and a long note every place from its start through its end', () => {
  const covers = createLaneCover(
    [
      { lane: '11', start: 1 },
      { lane: '11', start: 4, end: 6 },
      { lane: '12', start: 2 },
    ],
    compare,
  );
  const taken = [0, 1, 2, 3, 4, 5, 6, 7].filter((place) => covers('11', place));
  expect(taken).toEqual([1, 4, 5, 6]);
  expect(covers('12', 1)).toBe(false);
  expect(covers('13', 1)).toBe(false);
});

test('a long note reaches past the notes that start inside it, and one that ends before its start is a tap', () => {
  const covers = createLaneCover(
    [
      { lane: '11', start: 5 },
      { lane: '11', start: 0, end: 8 },
      { lane: '11', start: 2, end: 3 },
      { lane: '11', start: 10, end: 9 },
    ],
    compare,
  );
  expect([4, 7, 8, 9, 10].map((place) => covers('11', place))).toEqual([true, true, true, false, true]);
});

test('finds what looking at every note finds', () => {
  let seed = 7;
  const random = (limit: number): number => {
    seed = (seed * 48271) % 2147483647;
    return seed % limit;
  };
  for (let round = 0; round < 200; round += 1) {
    const notes: LanePlace<number>[] = Array.from({ length: random(12) }, () => {
      const start = random(20);
      const lane = `1${random(2)}`;
      return random(3) === 0 ? { lane, start, end: start + random(8) } : { lane, start };
    });
    const covers = createLaneCover(notes, compare);
    for (const lane of ['10', '11'])
      for (let place = 0; place < 30; place += 1)
        expect(covers(lane, place)).toBe(
          notes.some((note) => note.lane === lane && note.start <= place && place <= (note.end ?? note.start)),
        );
  }
});

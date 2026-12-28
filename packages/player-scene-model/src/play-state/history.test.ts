import { describe, expect, it } from 'vite-plus/test';
import { appendPlayHistory, playHistoryArray, type PlayHistory } from './history.ts';

const historyOf = (...entries: number[]): PlayHistory<number> =>
  entries.reduce<PlayHistory<number>>((history, entry) => appendPlayHistory(history, entry), []);

describe('appendPlayHistory', () => {
  it('adds after the last entry and leaves the list before as it was', () => {
    const start = [1, 2];
    const three = appendPlayHistory(start, 3);
    const four = appendPlayHistory(three, 4);
    expect(start).toEqual([1, 2]);
    expect([...three]).toEqual([1, 2, 3]);
    expect([...four]).toEqual([1, 2, 3, 4]);
    expect(three.length).toBe(3);
    expect(three.at(3)).toBeUndefined();
  });

  it('keeps two lists that go on from the same one apart', () => {
    const start = historyOf(1, 2);
    const left = appendPlayHistory(start, 3);
    const right = appendPlayHistory(start, 4);
    const further = appendPlayHistory(right, 5);
    expect([...left]).toEqual([1, 2, 3]);
    expect([...right]).toEqual([1, 2, 4]);
    expect([...further]).toEqual([1, 2, 4, 5]);
    expect([...appendPlayHistory(left, 6)]).toEqual([1, 2, 3, 6]);
    expect([...start]).toEqual([1, 2]);
  });

  it('reads as an array does', () => {
    // A longer list shares its storage, whose later entries it must not show.
    const history = historyOf(1, 2, 3);
    appendPlayHistory(history, 4);
    const array = [1, 2, 3];
    for (const index of [0, 2, 3, -1, -3, -4]) expect(history.at(index)).toBe(array.at(index));
    for (const start of [undefined, 0, 2, 3, 5, -1, -3, -5]) expect(history.slice(start)).toEqual(array.slice(start));
    expect(historyOf().at(-1)).toBeUndefined();
  });

  it('copies nothing as a play goes on', () => {
    let slices = 0;
    const start = Object.assign([0], {
      slice(from?: number) {
        slices += 1;
        return Array.prototype.slice.call(this, from) as number[];
      },
    });
    let history: PlayHistory<number> = start;
    for (let entry = 1; entry <= 100; entry += 1) history = appendPlayHistory(history, entry);
    expect(history.length).toBe(101);
    expect(slices).toBe(1);
  });
});

describe('playHistoryArray', () => {
  it('is the same array for the same list, and another one once the list has grown', () => {
    const history = historyOf(1, 2);
    const array = playHistoryArray(history);
    expect(array).toEqual([1, 2]);
    expect(playHistoryArray(history)).toBe(array);
    const grown = playHistoryArray(appendPlayHistory(history, 3));
    expect(grown).toEqual([1, 2, 3]);
    expect(array).toEqual([1, 2]);
  });

  it('gives an array back as it is', () => {
    const array = [1, 2];
    expect(playHistoryArray(array)).toBe(array);
  });
});

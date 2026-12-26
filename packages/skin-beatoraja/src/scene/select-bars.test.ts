import { CLEAR_LAMPS } from '@be-music/player-engine/ruleset';
import type { LibraryCourse, LibraryEntry, LibraryFolder } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import type { BeatorajaDestinationGroup } from '../elements/destination.ts';
import {
  beatorajaBarLevel,
  beatorajaBarLevelIndex,
  beatorajaBarTrophyIndex,
  beatorajaFolderLampIndex,
  isBeatorajaBarNew,
  resolveBeatorajaBarLabels,
  resolveBeatorajaBarTextIndex,
  resolveBeatorajaBarValue,
} from './select-bars.ts';

/** An array of a song list with destinations only at `indices`. */
const placesAt = (...indices: number[]): (BeatorajaDestinationGroup | undefined)[] =>
  Array.from({ length: 11 }, (_, index) =>
    indices.includes(index) ? ({ id: index } as BeatorajaDestinationGroup) : undefined,
  );
const chart = (availability?: string) => ({ kind: 'chart', chart: { availability } }) as unknown as LibraryEntry;
const folder = (kind?: LibraryFolder['kind']) => ({ kind: 'folder', folder: { kind } }) as unknown as LibraryEntry;
const course = (overrides: Partial<LibraryCourse>) =>
  ({ kind: 'course', course: { playable: true, ...overrides } }) as unknown as LibraryEntry;

describe('resolveBeatorajaBarValue', () => {
  it('tells a chart the player can start from one the library lacks', () => {
    expect([chart(), chart('candidates'), chart('unavailable')].map(resolveBeatorajaBarValue)).toEqual([0, 0, 4]);
  });

  it('tells the tables and favourites from the folders', () => {
    const kinds = ['difficulty-table', 'level', 'courses', 'favorites', 'artist', undefined] as const;
    expect(kinds.map((kind) => resolveBeatorajaBarValue(folder(kind)))).toEqual([2, 2, 2, 2, 1, 1]);
  });

  it('tells a course, a drawn one and one with a missing stage', () => {
    const random = {} as LibraryCourse['random'];
    const bars = [course({}), course({ random }), course({ playable: false }), course({ playable: false, random })];
    expect(bars.map(resolveBeatorajaBarValue)).toEqual([3, 2, 4, 4]);
  });
});

describe('isBeatorajaBarNew', () => {
  it('is a chart taken in within the last day, by whole seconds', () => {
    const day = 24 * 60 * 60 * 1000;
    expect([0, day, day + 999, day + 1000].map((nowMs) => isBeatorajaBarNew(0, nowMs))).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(isBeatorajaBarNew(undefined, 0)).toBe(false);
  });
});

describe('resolveBeatorajaBarTextIndex', () => {
  it('gives a new song and a folder with one their own look, else the new one of any bar', () => {
    const look = (value: number, ...indices: number[]) =>
      resolveBeatorajaBarTextIndex(value, placesAt(...indices), true);
    expect([look(0, 0, 1, 2, 3, 4, 5), look(1, 0, 1, 2, 3, 4, 5)]).toEqual([3, 5]);
    expect([look(0, 0, 1, 2, 4), look(1, 0, 1, 2, 4)]).toEqual([1, 1]);
    // A course, a table's folder or a missing song is never new.
    expect(look(3, 0, 1, 7)).toBe(7);
  });

  it('picks the look of the bar it is on', () => {
    const texts = placesAt(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10);
    expect([0, 1, 2, 3, 4, 5, 6].map((value) => resolveBeatorajaBarTextIndex(value, texts))).toEqual([
      2, 4, 6, 7, 8, 9, 10,
    ]);
  });

  it('falls back to the first look', () => {
    expect([0, 1, 2, 4].map((value) => resolveBeatorajaBarTextIndex(value, placesAt(0, 1)))).toEqual([0, 0, 0, 0]);
  });
});

it('beatorajaBarLevel is the level as a whole number, 0 without a readable one', () => {
  expect([12, 11.5, '10', '9?', '★3', undefined].map(beatorajaBarLevel)).toEqual([12, 11, 10, 9, 0, 0]);
});

describe('beatorajaBarLevelIndex', () => {
  it('is the difficulty, 0 for one out of its range', () => {
    expect([undefined, -1, 0, 3, 6, 7].map(beatorajaBarLevelIndex)).toEqual([0, 0, 0, 3, 6, 0]);
  });
});

describe('resolveBeatorajaBarLabels', () => {
  const all = placesAt(0, 1, 2, 3, 4);
  const none = { mine: false, random: false };

  it('draws the long notes by their mode', () => {
    const labels = ([0, 1, 2] as const).map((longNote) => resolveBeatorajaBarLabels({ ...none, longNote }, all));
    expect(labels).toEqual([[0], [3], [4]]);
    expect(resolveBeatorajaBarLabels(none, all)).toEqual([]);
  });

  it("shows LN's for the modes a skin has no label for", () => {
    expect(resolveBeatorajaBarLabels({ ...none, longNote: 2 }, placesAt(0, 1, 2))).toEqual([0]);
    expect(resolveBeatorajaBarLabels({ ...none, longNote: 2 }, placesAt(1, 2))).toEqual([]);
  });

  it('draws the mines and RANDOM after them, each only where the skin has it', () => {
    const features = { longNote: 1, mine: true, random: true } as const;
    expect(resolveBeatorajaBarLabels(features, all)).toEqual([3, 2, 1]);
    expect(resolveBeatorajaBarLabels(features, placesAt(3, 1))).toEqual([3, 1]);
  });
});

describe('beatorajaFolderLampIndex', () => {
  const lamps = (counts: Record<string, number>) =>
    Object.fromEntries(CLEAR_LAMPS.map((lamp) => [lamp, counts[lamp] ?? 0])) as Record<
      (typeof CLEAR_LAMPS)[number],
      number
    >;

  it('is the worst lamp the folder has', () => {
    expect(beatorajaFolderLampIndex(lamps({ HARD: 3, EASY: 1, MAX: 2 }))).toBe(4);
    expect(beatorajaFolderLampIndex(lamps({ NO_PLAY: 1, MAX: 9 }))).toBe(0);
  });

  it('is NO PLAY for an empty or uncounted folder', () => {
    expect([beatorajaFolderLampIndex(lamps({})), beatorajaFolderLampIndex(undefined)]).toEqual([0, 0]);
  });
});

describe('beatorajaBarTrophyIndex', () => {
  it('is the place of the medal, none for another name', () => {
    expect(['bronzemedal', 'silvermedal', 'goldmedal', 'other', undefined].map(beatorajaBarTrophyIndex)).toEqual([
      0,
      1,
      2,
      undefined,
      undefined,
    ]);
  });
});

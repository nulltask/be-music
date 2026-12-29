import type { LibraryChart, LibraryEntry, LibraryFolder } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { makeChart, makeCourse } from '../../../session/select/test-support.ts';
import { beatorajaBarFeatures, beatorajaBarTitle, isNewBar } from './bar-facts.ts';

const chart = (channels: readonly string[], overrides: Partial<LibraryChart> = {}): LibraryChart => ({
  ...makeChart('a', 'pack', { channels }),
  ...overrides,
});
const bar = (entry: LibraryChart): LibraryEntry => ({ kind: 'chart', chart: entry });
const folder = { label: 'Pack', charts: [chart(['51'])] } as unknown as LibraryFolder;

/** A chart with a long note and `#LNMODE mode`. */
function longNoteChart(mode?: 1 | 2 | 3): LibraryChart {
  const entry = chart(['11', '51']);
  if (mode !== undefined) entry.chart.metadata.lnMode = mode;
  return entry;
}

describe('beatorajaBarTitle', () => {
  it("is a chart's title with its subtitle, and a folder's or a course's name", () => {
    expect(beatorajaBarTitle(bar(chart([], { title: 'Song', subtitle: '[ANOTHER]' })))).toBe('Song [ANOTHER]');
    expect(beatorajaBarTitle({ kind: 'folder', folder })).toBe('Pack');
    expect(beatorajaBarTitle({ kind: 'course', course: makeCourse('Dan') })).toBe('Dan');
  });
});

describe('isNewBar', () => {
  const added = (addedAtMs?: number) => chart([], addedAtMs !== undefined ? { addedAtMs } : {});
  const nowMs = 200_000_000;

  it('is a chart of the last day, or a folder with one at any depth', () => {
    expect([added(nowMs), added(0), added()].map((entry) => isNewBar(bar(entry), nowMs))).toEqual([true, false, false]);
    const nested = { label: 'Out', charts: [added(0)], folders: [{ label: 'In', charts: [added(nowMs)] }] };
    expect(isNewBar({ kind: 'folder', folder: nested as unknown as LibraryFolder }, nowMs)).toBe(true);
    expect(isNewBar({ kind: 'folder', folder }, nowMs)).toBe(false);
    expect(isNewBar({ kind: 'course', course: makeCourse('Dan') }, nowMs)).toBe(false);
  });
});

describe('beatorajaBarFeatures', () => {
  it('has nothing for plain notes and for a folder', () => {
    expect(beatorajaBarFeatures(bar(chart(['11'])), 0)).toEqual({ mine: false, random: false });
    expect(beatorajaBarFeatures({ kind: 'folder', folder }, 0)).toEqual({ mine: false, random: false });
  });

  it("tells the long notes by #LNMODE, by the player's LN mode without one", () => {
    const longNotes = ([1, 2, 3, undefined] as const).map(
      (mode) => beatorajaBarFeatures(bar(longNoteChart(mode)), 2).longNote,
    );
    expect(longNotes).toEqual([0, 1, 2, 2]);
    const undeclared = bar(longNoteChart());
    expect(([0, 1, 2] as const).map((mode) => beatorajaBarFeatures(undeclared, mode).longNote)).toEqual([0, 1, 2]);
  });

  it('tells the mines', () => {
    expect(beatorajaBarFeatures(bar(chart(['11', 'D3'])), 0).mine).toBe(true);
  });

  it('has nothing for a chart the library lacks', () => {
    const missing = { ...longNoteChart(2), availability: 'unavailable' } satisfies LibraryChart;
    expect(beatorajaBarFeatures(bar(missing), 0)).toEqual({ mine: false, random: false });
  });

  it("puts a course's charts together, when it can start", () => {
    const stages = [longNoteChart(1), longNoteChart(3), chart(['D3'])].map((stage) => ({ title: 's', chart: stage }));
    const features = (playable: boolean) =>
      beatorajaBarFeatures({ kind: 'course', course: makeCourse('Dan', { stages, playable }) }, 0);
    expect(features(true)).toEqual({ longNote: 2, mine: true, random: false });
    expect(features(false)).toEqual({ mine: false, random: false });
  });
});

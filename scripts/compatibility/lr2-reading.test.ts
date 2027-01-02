import { resolveChart } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { diffCharts } from './chart-diff.ts';
import { asLR2Counts, LR2_TOLERANCE, readOpenLR2Chart, type OpenLR2Dump, type OpenLR2Note } from './lr2-reading.ts';

const note = (lane: number, position = 1920, timeMs = 2000): OpenLR2Note => [lane, position, timeMs, -1, -1, -1];
const dump = (overrides: Partial<OpenLR2Dump> = {}): OpenLR2Dump => ({
  keymode: 7,
  totalNotes: 1,
  start: [0, 0],
  notes: [note(1)],
  mines: [],
  hidden: [],
  ...overrides,
});

describe('readOpenLR2Chart', () => {
  test.each([
    [5, 'BEAT_5K', [1, 5, 0], [0, 4, 5]],
    [7, 'BEAT_7K', [1, 7, 0], [0, 6, 7]],
    [9, 'POPN_9K', [1, 9], [0, 8]],
    [10, 'BEAT_10K', [0, 11, 15, 10], [5, 6, 10, 11]],
    [14, 'BEAT_14K', [0, 11, 17, 10], [7, 8, 14, 15]],
  ])('numbers the lanes of key mode %i as beatoraja does', (keymode, mode, lanes, expected) => {
    const reading = readOpenLR2Chart(dump({ keymode, notes: lanes.map((lane) => note(lane)) }));
    expect(reading.mode).toBe(mode);
    expect(reading.notes.map(([lane]) => lane)).toEqual(expected);
  });

  test('has no lane for a key the mode lacks', () => {
    expect(readOpenLR2Chart(dump({ keymode: 5, notes: [note(6)] })).notes[0]![0]).toBe(-1);
  });

  test('leaves out the measure LR2 adds before an object at the very start', () => {
    const reading = readOpenLR2Chart(dump({ start: [1920, 2000], notes: [[1, 1920, 2000, 2400, 2500, -1]] }));
    expect(reading.notes).toEqual([[0, 0, 0, 1, 500_000, 1]]);
  });

  test('has no finite time after a tempo of 0', () => {
    expect(readOpenLR2Chart(dump({ notes: [[1, 1920, null, -1, -1, -1]] })).notes).toEqual([[0, 4, Infinity]]);
  });

  test('keeps the value of a mine, and one invisible object a position', () => {
    const reading = readOpenLR2Chart(dump({ mines: [[2, 1920, 2000, -1, -1, 10]], hidden: [note(3), note(3)] }));
    expect(reading.mines).toEqual([[1, 4, 2_000_000, 10]]);
    expect(reading.hidden).toEqual([[2, 4, 2_000_000]]);
  });
});

describe('asLR2Counts', () => {
  test('counts a charge note once, as an LN', () => {
    const chart = resolveChart(parseBMS(['#BPM 120', '#LNMODE 2', '#00151:0101'].join('\n')));
    const reading = asLR2Counts(chart);
    expect(reading.totalNotes).toBe(1);
    expect(reading.notes).toEqual([[0, 4, 2_000_000, 6, 3_000_000, 1]]);
  });

  test('equals the same chart as LR2 reads it', () => {
    const chart = resolveChart(parseBMS(['#BPM 120', '#00111:01', '#00119:0001'].join('\n')));
    // The second position strays as single precision does.
    const expected = readOpenLR2Chart(dump({ totalNotes: 2, notes: [note(1), note(7, 2880.0001, 3000.0001)] }));
    expect(diffCharts(expected, asLR2Counts(chart), LR2_TOLERANCE)).toEqual([]);
  });
});

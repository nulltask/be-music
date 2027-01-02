import { resolveChart } from '@be-music/chart-model';
import { parseBMS, parseBmson } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { diffCharts, readBeMusicChart, timeToleranceUs, type ChartReading } from './chart-diff.ts';

const read = (lines: readonly string[], chartPath = 'chart.bms'): ChartReading =>
  readBeMusicChart(resolveChart(parseBMS(lines.join('\n')), { chartPath }));

const reading = (overrides: Partial<ChartReading> = {}): ChartReading => ({
  mode: 'BEAT_7K',
  totalNotes: 1,
  stops: 0,
  notes: [[0, 4, 2_000_000]],
  mines: [],
  hidden: [],
  ...overrides,
});

describe('readBeMusicChart', () => {
  test("numbers the lanes as beatoraja does: a side's keys, then its scratch", () => {
    const chart = read(['#BPM 120', '#00111:01', '#00118:01', '#00119:01', '#00116:01', '#00121:01', '#00126:01']);
    expect(chart.mode).toBe('BEAT_14K');
    expect(chart.notes.map(([lane]) => lane).sort((left, right) => left - right)).toEqual([0, 5, 6, 7, 8, 15]);
    expect(chart.notes[0]).toEqual([expect.any(Number), 4, 2_000_000]);
  });

  test('reads a PMS chart on nine lanes', () => {
    const chart = read(['#BPM 120', '#00115:01', '#00122:01', '#00125:01'], 'chart.pms');
    expect(chart.mode).toBe('POPN_9K');
    expect(chart.notes.map(([lane]) => lane)).toEqual([4, 5, 8]);
  });

  test('puts the keyboard wheel after the 24 keys', () => {
    const notes = [1, 24, 25, 26].map((x) => ({ x, y: 0, l: 0, c: false }));
    const source = {
      version: '1.0.0',
      info: { title: '', init_bpm: 120, resolution: 240, mode_hint: 'keyboard-24k' },
      sound_channels: [{ name: 'a.wav', notes }],
    };
    const chart = readBeMusicChart(resolveChart(parseBmson(JSON.stringify(source))));
    expect(chart.mode).toBe('KEYBOARD_24K');
    expect(chart.notes.map(([lane]) => lane).sort((left, right) => left - right)).toEqual([0, 23, 24, 25]);
  });

  test('counts a charge note twice and gives its end and kind', () => {
    const chart = read(['#BPM 120', '#LNMODE 2', '#00151:0101']);
    expect(chart.totalNotes).toBe(2);
    expect(chart.notes).toEqual([[0, 4, 2_000_000, 6, 3_000_000, 2]]);
  });

  test('keeps mines and their damage, and one invisible object a position', () => {
    const chart = read(['#BPM 120', '#00111:01', '#001D2:02', '#00133:01', '#00133:02']);
    expect(chart.mines).toEqual([[1, 4, 2_000_000, 2]]);
    expect(chart.hidden).toEqual([[2, 4, 2_000_000]]);
  });
});

describe('diffCharts', () => {
  test('finds nothing between equal readings', () => {
    expect(diffCharts(reading(), reading())).toEqual([]);
  });

  test('reports missing and extra notes by lane', () => {
    const found = diffCharts(reading(), reading({ notes: [[1, 4, 2_000_000]] }));
    expect(found.map(({ kind }) => kind)).toEqual(['note-missing', 'note-extra']);
  });

  test('ignores lanes when the modes differ', () => {
    const found = diffCharts(reading(), reading({ mode: 'POPN_9K', notes: [[1, 4, 2_000_000]] }));
    expect(found).toEqual([{ kind: 'mode', expected: 'BEAT_7K', actual: 'POPN_9K' }]);
  });

  test('allows a microsecond a STOP and no more', () => {
    const stops = 3;
    const limit = timeToleranceUs({ stops });
    const late = (us: number) => diffCharts(reading({ stops }), reading({ stops, notes: [[0, 4, 2_000_000 + us]] }));
    expect(late(limit)).toEqual([]);
    expect(late(limit + 1).map(({ kind }) => kind)).toEqual(['note-time']);
  });

  test('tells a long note of another kind, length or end time', () => {
    const long = (...tail: number[]) => reading({ notes: [[0, 4, 2_000_000, ...tail]] });
    const kinds = (actual: ChartReading) => diffCharts(long(6, 3_000_000, 1), actual).map(({ kind }) => kind);
    expect(kinds(reading())).toEqual(['note-type']);
    expect(kinds(long(6, 3_000_000, 2))).toEqual(['note-type']);
    expect(kinds(long(7, 3_500_000, 1))).toEqual(['note-type']);
    expect(kinds(long(6, 3_000_100, 1))).toEqual(['note-time']);
  });

  test('compares mine damage and the note count', () => {
    const found = diffCharts(
      reading({ mines: [[1, 4, 2_000_000, 2]] }),
      reading({ totalNotes: 2, mines: [[1, 4, 2_000_000, 4]] }),
    );
    expect(found.map(({ kind }) => kind)).toEqual(['total-notes', 'mine-damage']);
  });
});

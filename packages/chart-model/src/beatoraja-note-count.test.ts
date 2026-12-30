import { expect, test } from 'vite-plus/test';
import { parseChart } from '@be-music/chart-parser';
import { countBeatorajaNote } from './beatoraja-note-count.ts';
import { resolveChart } from './resolved-chart.ts';

/** What beatoraja counts each note of `lines` as, by lane. */
const countsOf = (...lines: string[]) =>
  resolveChart(parseChart(['#BPM 120', '#LNTYPE 1', ...lines].join('\n'), 'bms')).notes.map(
    (note) => [note.channel, countBeatorajaNote(note)] as const,
  );

test('a tap is one note, and a long note one or two by its mode', () => {
  expect(countsOf('#00111:01')).toEqual([['11', 1]]);
  expect([1, 2, 3, 4].map((lnMode) => countsOf(`#LNMODE ${lnMode}`, '#00151:0101')[0]![1])).toEqual([1, 2, 2, 1]);
});

test('a FREE ZONE is no note, whatever the mode of the long notes, and a key of 9 KEY is one', () => {
  expect(countsOf('#00117:01')).toEqual([['17', 0]]);
  expect(countsOf('#LNMODE 2', '#00117:01')).toEqual([['17', 0]]);
  const nineKeys = resolveChart(parseChart('#BPM 120\n#00117:01', 'bms'), { chartPath: 'chart.pms' });
  expect(nineKeys.notes.map(countBeatorajaNote)).toEqual([1]);
});

test('a judged zone is no note, and the taps inside it are', () => {
  expect(countsOf('#LNMODE 2', '#001SG:01000001', '#00116:00010000')).toEqual([
    ['17', 0],
    ['16', 1],
  ]);
});

import { parseBMS } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { countScoredNotes, resolveChart } from './resolved-chart.ts';

/** `position` in measures, `>end` for a long note, and the object, of the notes of a chart. */
function notesOf(...lines: readonly string[]): string[] {
  const chart = parseBMS(['#BPM 120', '#LNOBJ ZZ', '#00111:01', ...lines].join('\n'));
  const resolved = resolveChart(chart);
  expect(countScoredNotes(chart).notes).toBe(resolved.notes.length);
  return resolved.notes.map(
    ({ beat, endBeat, event }) => `${beat / 4}${endBeat === undefined ? '' : `>${endBeat / 4}`} ${event.value}`,
  );
}

describe('a note and an #LNOBJ object at one position', () => {
  test('stay a note where the #LNOBJ line is the later one, as in LR2 and beatoraja', () => {
    expect(notesOf('#00211:02', '#00211:ZZ')).toEqual(['1 01', '2 02']);
  });

  test('end the note before where the #LNOBJ line is the earlier one, as in LR2 and beatoraja', () => {
    expect(notesOf('#00211:ZZ', '#00211:02')).toEqual(['1>2 01']);
  });

  test('leave the next #LNOBJ no note to end, as in LR2', () => {
    expect(notesOf('#00211:02', '#00211:ZZ', '#00311:ZZ')).toEqual(['1 01', '2 02', '3 ZZ']);
  });
});

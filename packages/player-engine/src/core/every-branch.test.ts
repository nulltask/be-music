import { resolveChart } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser/core';
import { describe, expect, test } from 'vite-plus/test';
import { preparePlaybackChart } from './bootstrap.ts';
import { chartOfEveryBranch, selectDefaultObjects } from './every-branch.ts';
import { resolvePlayChart } from './play-chart.ts';

const HEAD = ['#BPM 240', '#LNTYPE 1', '#WAV01 a.wav', '#WAV02 b.wav', '#00111:01010101'];

/** The chart of `lines` prepared as a play prepares it, with a branch never taken that holds `untaken`. */
function prepare(untaken: readonly string[]) {
  const block = ['#CONDITIONAL 2', '#WHEN MISS>=99', ...untaken, '#DEFAULT', '#00211:01', '#ENDCONDITIONAL'];
  const { chart, conditionalChart } = resolvePlayChart(parseBMS([...HEAD, ...block].join('\n')), {
    conditionalBranches: true,
  });
  return preparePlaybackChart(resolveChart(chart), { conditionalChart }, 0, () => 0.5);
}

const counts = (chart: Parameters<typeof chartOfEveryBranch>[0]['everyBranch']) => ({
  notes: chart.notes.length,
  mines: chart.mines.length,
  invisibleNotes: chart.invisibleNotes.length,
  sounds: chart.sampleTriggers.length,
});

describe('the objects of a chart with #CONDITIONAL blocks', () => {
  test('are of the #DEFAULT branches on the default chart, and of every branch apart from it', () => {
    const prepared = prepare(['#00312:01', '#003D1:01', '#00431:02', '#01001:02']);
    expect(counts(prepared.defaultChart)).toEqual({ notes: 5, mines: 0, invisibleNotes: 0, sounds: 5 });
    expect(counts(prepared.everyBranch)).toMatchObject({ notes: 6, mines: 1, invisibleNotes: 1 });
    expect(prepared.everyBranch.sampleTriggers.some(({ sampleKey }) => sampleKey === '02')).toBe(true);
    // The judge's own lists hold every branch, and tell which are in play.
    expect(prepared.notes).toHaveLength(6);
  });

  test('leave the default chart as it is without the block, its last note too', () => {
    const plain = prepare([]);
    const prepared = prepare(['#00852:0101', '#009D1:01']);
    expect(counts(prepared.defaultChart)).toEqual(counts(plain.defaultChart));
    expect(prepared.defaultChart.lastNoteSeconds).toBe(plain.defaultChart.lastNoteSeconds);
    expect(prepared.defaultChart.lastNoteSeconds).toBe(2);
  });

  test('come back together only where every branch is asked for', () => {
    const prepared = prepare(['#00312:01']);
    const every = chartOfEveryBranch(prepared);
    expect(every.notes).toBe(prepared.everyBranch.notes);
    expect(every.timing).toBe(prepared.defaultChart.timing);
  });

  test('are one chart without a block', () => {
    const chart = resolveChart(parseBMS(HEAD.join('\n')));
    expect(selectDefaultObjects(chart, undefined)).toBe(chart);
    expect(selectDefaultObjects(chart, [])).toBe(chart);
    const prepared = preparePlaybackChart(chart, {}, 0, () => 0.5);
    expect(counts(prepared.everyBranch)).toEqual(counts(prepared.defaultChart));
  });
});

import { resolveChart, type ResolvedChart } from '@be-music/chart-model';
import { parseBMS, parseBmson, resolveBMSControlFlow } from '@be-music/chart-parser';
import { describe, expect, it } from 'vite-plus/test';
import { LARGE_BMS_TEXT, LARGE_BMSON_TEXT, LARGE_CHART_SIZE } from './chart-fixtures.ts';

/** Notes the drawn `#RANDOM` branches add: 4 on the scratch in each block. */
const RANDOM_NOTES = LARGE_CHART_SIZE.randomBlocks * 4;

function countLongNotes(chart: ResolvedChart): number {
  return chart.notes.filter((note) => note.endBeat !== undefined && note.endBeat > note.beat).length;
}

describe('the large benchmark chart', () => {
  const undrawn = parseBMS(LARGE_BMS_TEXT);
  const bms = resolveBMSControlFlow(undrawn, { random: () => 0.25 });
  const bmson = parseBmson(LARGE_BMSON_TEXT);

  it('has the size it states as a BMS chart', () => {
    const chart = resolveChart(bms);
    expect(chart.notes).toHaveLength(LARGE_CHART_SIZE.notes + RANDOM_NOTES);
    expect(countLongNotes(chart)).toBe(LARGE_CHART_SIZE.longNotes);
    expect(chart.mines).toHaveLength(LARGE_CHART_SIZE.mines);
    expect(chart.invisibleNotes).toHaveLength(LARGE_CHART_SIZE.invisibleNotes);
    expect(Object.keys(bms.resources.wav)).toHaveLength(LARGE_CHART_SIZE.samples);
    expect(Object.keys(bms.resources.bmp)).toHaveLength(LARGE_CHART_SIZE.images);
  });

  it('has the size it states as a bmson chart', () => {
    const chart = resolveChart(bmson);
    expect(chart.notes).toHaveLength(LARGE_CHART_SIZE.notes);
    expect(countLongNotes(chart)).toBe(LARGE_CHART_SIZE.longNotes);
    expect(chart.mines).toHaveLength(LARGE_CHART_SIZE.mines);
    expect(chart.invisibleNotes).toHaveLength(LARGE_CHART_SIZE.invisibleNotes);
  });

  it('runs the tempo, stop and control-flow rules', () => {
    for (const json of [bms, bmson]) {
      const { timing } = resolveChart(json);
      expect(new Set(timing.tempoPoints.map((point) => point.bpm)).size).toBeGreaterThan(5);
      expect(timing.stopPoints.length).toBeGreaterThan(5);
    }
    const randoms = undrawn.bms.controlFlow.filter((entry) => entry.kind === 'directive' && entry.command === 'RANDOM');
    expect(randoms).toHaveLength(LARGE_CHART_SIZE.randomBlocks);
    expect(bms.events.length).toBeGreaterThan(undrawn.events.length);
  });
});

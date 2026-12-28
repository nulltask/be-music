import { resolveChart, type ResolvedChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { describe, expect, it, vi } from 'vite-plus/test';
import { computeBeatorajaBPMGraph } from './bpm-graph.ts';
import { BeatorajaChartGraphs } from './chart-graphs.ts';
import { computeBeatorajaChartNoteDistribution } from './note-distribution.ts';

const CHART = resolveChart(
  parseChart(['#BPM 240', '#00111:0101', '#00203:78', '#00212:01'].join('\n'), 'bms') as Parameters<
    typeof resolveChart
  >[0],
);

describe('BeatorajaChartGraphs', () => {
  it('resolves the chart once, when the first graph is asked for, and keeps every graph', () => {
    const resolve = vi.fn((): ResolvedChart | undefined => CHART);
    const graphs = new BeatorajaChartGraphs(resolve);
    expect(resolve).not.toHaveBeenCalled();
    expect(graphs.bpmGraph).toEqual(computeBeatorajaBPMGraph(CHART));
    expect(graphs.distribution).toEqual(computeBeatorajaChartNoteDistribution(CHART));
    expect(graphs.bpmGraph).toBe(graphs.bpmGraph);
    expect(graphs.distribution).toBe(graphs.distribution);
    expect(graphs.judgeStates).toBe(graphs.judgeStates);
    expect(graphs.chart).toBe(CHART);
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it("applies the play's scroll modifier to the BPM graph", () => {
    const graphs = new BeatorajaChartGraphs(() => CHART, { played: { scrollModifier: 'REMOVE' } });
    expect(graphs.bpmGraph).toEqual(computeBeatorajaBPMGraph(CHART, { scrollModifier: 'REMOVE' }));
    expect(graphs.bpmGraph).not.toEqual(computeBeatorajaBPMGraph(CHART));
  });

  it('counts every note as not judged yet without judgments, and by them with', () => {
    const countsOf = (graphs: BeatorajaChartGraphs) => graphs.judgeStates?.graph(1)?.buckets.flat();
    const unjudged = countsOf(new BeatorajaChartGraphs(() => CHART));
    const judged = countsOf(
      new BeatorajaChartGraphs(() => CHART, {
        judgments: [{ judge: 'PERFECT', seconds: 1, deltaMs: 0, channel: '11' }],
      }),
    );
    expect(unjudged?.reduce((sum, count) => sum + count, 0)).toBe(3);
    expect(judged?.reduce((sum, count) => sum + count, 0)).toBe(3);
    expect(judged).not.toEqual(unjudged);
  });

  it('draws nothing of a chart that does not resolve, and tries it once', () => {
    const resolve = vi.fn((): ResolvedChart | undefined => undefined);
    const graphs = new BeatorajaChartGraphs(resolve);
    expect([graphs.bpmGraph, graphs.distribution, graphs.judgeStates, graphs.chart]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(resolve).toHaveBeenCalledTimes(1);
  });
});

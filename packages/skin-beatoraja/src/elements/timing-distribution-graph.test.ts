import { describe, expect, it } from 'vite-plus/test';
import { normalizeBeatorajaTimingDistributionGraphs } from './timing-distribution-graph.ts';

describe('normalizeBeatorajaTimingDistributionGraphs', () => {
  it("fills in beatoraja's defaults", () => {
    expect(normalizeBeatorajaTimingDistributionGraphs([{ id: 'tdg' }])).toEqual([
      {
        id: 'tdg',
        width: 301,
        lineWidth: 1,
        drawAverage: true,
        drawDev: true,
        graphColor: { color: 0x00ff00, alpha: 1 },
        averageColor: { color: 0xffffff, alpha: 1 },
        devColor: { color: 0xffffff, alpha: 1 },
        judgeColors: [0x000088, 0x008800, 0x888800, 0x880000, 0x000000].map((color) => ({ color, alpha: 1 })),
        ifCodes: [],
      },
    ]);
  });

  it('reads the authored fields', () => {
    const [graph] = normalizeBeatorajaTimingDistributionGraphs([
      { id: 'tdg', width: 200, lineWidth: 2, drawAverage: 0, drawDev: 0, graphColor: 'cccccc80', PRColor: '11223300' },
    ]);
    expect(graph).toMatchObject({
      width: 200,
      lineWidth: 2,
      drawAverage: false,
      drawDev: false,
      graphColor: { color: 0xcccccc, alpha: 0x80 / 255 },
    });
    expect(graph?.judgeColors[4]).toEqual({ color: 0x112233, alpha: 0 });
  });

  it('keeps the line width within the graph', () => {
    const lineWidths = [0, 5, 400].map(
      (lineWidth) => normalizeBeatorajaTimingDistributionGraphs([{ id: 'tdg', lineWidth }])[0]?.lineWidth,
    );
    expect(lineWidths).toEqual([1, 5, 301]);
  });

  it('drops entries without an id', () => {
    expect(normalizeBeatorajaTimingDistributionGraphs([{ lineWidth: 2 }, { id: 'ok' }])).toHaveLength(1);
  });

  it('returns an empty array on missing input', () => {
    expect(normalizeBeatorajaTimingDistributionGraphs(undefined)).toEqual([]);
    expect(normalizeBeatorajaTimingDistributionGraphs(null)).toEqual([]);
  });
});

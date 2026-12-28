import { loadLR2SkinFromSourceFiles, type LR2Skin } from '@be-music/skin-lr2';
import { Container } from 'pixi.js';
import { describe, expect, it } from 'vite-plus/test';
import { LR2DrawSlice } from '../../skin/lr2/draw-slice.ts';
import type { LR2SceneContext } from '../../skin/lr2/scene-elements.ts';
import { drawnNodes } from '../../skin/lr2/test-support.ts';
import type { BeatorajaChartNoteDistribution } from '../../chart/beatoraja/note-distribution.ts';
import { countTimingDistribution } from '../beatoraja/skin-view/timing-layout.ts';
import { LR2DialectCharts, listLR2DialectCharts, resolveLR2ChartProps } from './dialect-charts.ts';

const CLOCK = { nowMs: 1000, playing: false };

function skinOf(...rows: string[]): LR2Skin {
  const files = new Map([['skin/main.lr2skin', new TextEncoder().encode(rows.join('\n'))]]);
  return loadLR2SkinFromSourceFiles(files)!;
}

const NOTE_CHART = ['#SRC_NOTECHART_1P,0,0,0,0,0,0,0,0,0,0,100,50', '#DST_NOTECHART_1P,0,0,20,90,0,0,0,128,255,0,0,1'];
const TIMING_CHART = ['#SRC_TIMINGCHART_1P,0,0,0,301,40,1', '#DST_TIMINGCHART_1P,0,0,20,90,0,0,0,255,255,255,255,1'];

/** Four seconds of a chart with a note on each. */
const DISTRIBUTION = {
  buckets: [
    [0, 0, 1, 0, 0, 0, 0],
    [0, 0, 1, 0, 0, 0, 0],
    [0, 0, 1, 0, 0, 0, 0],
    [0, 0, 1, 0, 0, 0, 0],
  ],
  maxCount: 20,
} as unknown as BeatorajaChartNoteDistribution;

describe('LR2DialectCharts', () => {
  it('stretches a note graph over its box, with the look of its row', () => {
    const [chart] = skinOf(...NOTE_CHART).beatorajaCharts!;
    const charts = new LR2DialectCharts({ resolveNoteDistribution: () => DISTRIBUTION });
    const node = charts.draw(chart!, chart!.destination, CLOCK)!;
    const bounds = node.getBounds();
    expect([bounds.x, bounds.y].map(Math.round)).toEqual([20, 40]);
    expect(node.alpha).toBeCloseTo(128 / 255);
    expect(node.tint).toBe(0xff0000);
    charts.destroy();
  });

  it('draws nothing while the screen has nothing to show in a graph', () => {
    const { beatorajaCharts = [] } = skinOf(...NOTE_CHART, ...TIMING_CHART);
    const charts = new LR2DialectCharts({});
    expect(beatorajaCharts.map((chart) => charts.draw(chart, chart.destination, CLOCK))).toEqual([
      undefined,
      undefined,
    ]);
    charts.destroy();
  });

  it("shows a play's timing once it is over", () => {
    const [chart] = skinOf(...TIMING_CHART).beatorajaCharts!;
    const windows = undefined;
    const charts = new LR2DialectCharts({
      resolveTimingDistribution: () => ({ distribution: countTimingDistribution([0, 3, -3]), windows }),
    });
    expect(charts.draw(chart!, chart!.destination, CLOCK)?.visible).toBe(true);
    charts.destroy();
  });

  it("draws each player's gauge, opening over the time and in the line the skin gives", () => {
    const skin = skinOf(
      '#STRETCH,1',
      '#SRC_GAUGECHART_1P,0,0,0,0,1,4,0,0,0,0,100,54,500,2500',
      '#DST_GAUGECHART_1P,0,0,20,90,0,0,0,255,255,255,255,1',
      '#SRC_GAUGECHART_2P,0,0,0,0,1,4,0,0,0,0,100,54,0,0',
      '#DST_GAUGECHART_2P,0,0,200,90,0,0,0,255,255,255,255,1',
    );
    const [first, second] = skin.beatorajaCharts!;
    const graph = { mode: 2 as const, border: 0.8, points: [{ progress: 0, value: 0.2 }], sections: [] };
    const charts = new LR2DialectCharts({ resolveGaugeGraph: (side) => (side === '1P' ? graph : undefined) });
    const lineAt = (nowMs: number) => {
      const node = charts.draw(first!, first!.destination, { nowMs, playing: false })!;
      const { width, height } = (node.children[1] as Container).getLocalBounds();
      return [width, height];
    };
    expect(lineAt(1000)).toEqual([50, 4]);
    expect(lineAt(2000)).toEqual([100, 4]);
    // The 2P graph waits for a second player.
    expect(charts.draw(second!, second!.destination, CLOCK)).toBeUndefined();
    charts.destroy();
  });

  it('keeps a graph from one frame of a scene view to the next', () => {
    const skin = skinOf(...NOTE_CHART);
    const charts = new LR2DialectCharts({ resolveNoteDistribution: () => DISTRIBUTION });
    const elements = listLR2DialectCharts(skin, () => charts);
    const context = {
      state: { ops: new Set() },
      timerActive: () => true,
      elapsedSinceTimer: () => 1000,
    } as unknown as LR2SceneContext;
    const layer = new Container();
    const slice = new LR2DrawSlice(layer);
    const frame = () => {
      slice.begin();
      slice.acquireSprite();
      for (const element of elements) element.draw(context, slice);
      slice.end();
      return drawnNodes(layer)[1];
    };
    const node = frame();
    expect(node).toBeDefined();
    expect(frame()).toBe(node);
    expect(node?.destroyed).toBe(false);
    charts.destroy();
    expect(drawnNodes(layer)).toHaveLength(1);
    expect(node?.destroyed).toBe(true);
  });
});

describe('resolveLR2ChartProps', () => {
  const [chart] = skinOf(...NOTE_CHART).beatorajaCharts!;

  it('mirrors a rect of a negative size about its corner', () => {
    expect(resolveLR2ChartProps({ ...chart!.destination, x: 50, y: 60, w: -30, h: -20 })).toMatchObject({
      visible: true,
      x: 20,
      y: 40,
      width: 30,
      height: 20,
      mirrorX: true,
      mirrorY: true,
    });
  });

  it('hides a rect without an area', () => {
    expect(resolveLR2ChartProps({ ...chart!.destination, h: 0 }).visible).toBe(false);
  });
});

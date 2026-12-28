import { describe, expect, it } from 'vite-plus/test';
import { loadLR2SkinFromSourceFiles } from '../skin.ts';
import type { LR2Skin } from './types.ts';

function loadRows(...rows: string[]): LR2Skin {
  const files = new Map([['skin/main.lr2skin', new TextEncoder().encode(rows.join('\n'))]]);
  const skin = loadLR2SkinFromSourceFiles(files);
  if (!skin) throw new Error('the skin did not load');
  return skin;
}

describe("beatoraja's graphs", () => {
  it('reads a note graph, whose rows place its bottom edge and whose source gives its size', () => {
    const skin = loadRows(
      '#SRC_NOTECHART_1P,2,0,0,0,0,0,0,0,0,0,560,150,0,0,500,1,1,1,1',
      '#DST_NOTECHART_1P,0,0,91,922,7,7,0,255,255,255,255,0,0,0,0,0,41,177,81,0,43',
      '#DST_NOTECHART_1P,0,500,91,900,0,0,0,0,255,255,255',
    );
    expect(skin.dialect).toBe('beatoraja');
    expect(skin.beatorajaCharts).toHaveLength(1);
    const [chart] = skin.beatorajaCharts!;
    expect(chart).toMatchObject({
      kind: 'note',
      style: { type: 2, delay: 500, backTexOff: 1, orderReverse: 1, noGap: 1, noGapX: 1 },
    });
    // beatoraja blends a graph's blend 0 as it does any element's.
    expect(chart?.keyframes[0]).toMatchObject({ x: 91, y: 772, w: 560, h: 150, blend: 1, timer: 41, ops: [177, 81] });
    expect(chart?.destination).toMatchObject({ time: 500, y: 750, w: 560, h: 150, alpha: 0, timer: 41 });
  });

  it("reads the select screen's name of the note graph", () => {
    const [chart] = loadRows(
      '#SRC_NOTECHART,0,0,0,0,0,0,0,0,0,0,10,20',
      '#DST_NOTECHART,0,0,1,30,0,0,0,255,255,255,255',
    ).beatorajaCharts!;
    expect(chart).toMatchObject({ kind: 'note', style: { type: 0, delay: 0 }, destination: { x: 1, y: 10 } });
  });

  it('reads the tempo graph, whose size comes first', () => {
    const [chart] = loadRows(
      '#SRC_BPMCHART,306,52,500,1,00ff00,0000ff,ff0000,ffff00,ff00ff,7f7f7f',
      '#DST_BPMCHART,0,0,1436,660,306,52,0,255,255,255,255,1',
    ).beatorajaCharts!;
    expect(chart).toMatchObject({
      kind: 'bpm',
      style: {
        delay: 500,
        lineWidth: 1,
        mainBPMColor: '00ff00',
        minBPMColor: '0000ff',
        maxBPMColor: 'ff0000',
        otherBPMColor: 'ffff00',
        stopLineColor: 'ff00ff',
        transitionLineColor: '7f7f7f',
      },
      destination: { x: 1436, y: 608, w: 306, h: 52 },
    });
  });

  it('reads the timing displays of the play and the result screens', () => {
    const charts = loadRows(
      '#SRC_TIMING_1P,0,0,0,560,125,250,2,00ff00ff,ffffffff,0088ffcc,00ff88cc,ffff00cc,ff8800cc,ff0000cc,1,1',
      '#DST_TIMING_1P,0,0,91,922,0,0,0,255,255,255,255',
      '#SRC_TIMINGCHART_1P,0,0,0,301,100,3,01,02,03,04,05,06,07,08,1,0',
      '#DST_TIMINGCHART_1P,0,0,20,200,0,0,0,255,255,255,255',
    ).beatorajaCharts!;
    expect(charts[0]).toMatchObject({
      kind: 'timing',
      style: {
        width: 560,
        judgeWidthMillis: 250,
        lineWidth: 2,
        lineColor: '00ff00ff',
        centerColor: 'ffffffff',
        PGColor: '0088ffcc',
        PRColor: 'ff0000cc',
        transparent: 1,
        drawDecay: 1,
      },
      destination: { y: 797, w: 560, h: 125 },
    });
    expect(charts[1]).toMatchObject({
      kind: 'timing-distribution',
      style: {
        width: 301,
        lineWidth: 3,
        graphColor: '01',
        averageColor: '02',
        devColor: '03',
        PGColor: '04',
        PRColor: '08',
        drawAverage: 1,
        drawDev: 0,
      },
      destination: { x: 20, y: 100, w: 301, h: 100 },
    });
  });

  it('joins a row to the latest graph of its kind and leaves out a graph without one', () => {
    const { beatorajaCharts, images } = loadRows(
      '#IMAGE,a.png',
      '#DST_BPMCHART,0,0,9,9,0,0,0,255,255,255,255',
      '#SRC_NOTECHART_1P,0,0,0,0,0,0,0,0,0,0,10,10',
      '#SRC_BPMCHART,10,10',
      '#SRC_IMAGE,0,0,0,0,10,10,1,1,0,0',
      '#DST_IMAGE,0,0,0,0,10,10,0,255,255,255,255',
      '#SRC_NOTECHART_1P,1,0,0,0,0,0,0,0,0,0,10,10',
      '#DST_NOTECHART_1P,0,0,2,20,0,0,0,255,255,255,255',
      '#DST_BPMCHART,0,0,3,20,0,0,0,255,255,255,255',
    );
    expect(beatorajaCharts?.map(({ kind, style, destination }) => [kind, style['type'], destination.x])).toEqual([
      ['bpm', undefined, 3],
      ['note', 1, 2],
    ]);
    // Drawn in the order of the first rows, as any element.
    const [bpm, note] = beatorajaCharts!;
    expect(note!.declarationOrder).toBeGreaterThan(images[0]!.declarationOrder);
    expect(bpm!.declarationOrder).toBeGreaterThan(note!.declarationOrder);
  });

  it('has none on a skin of LR2', () => {
    expect(loadRows('#IMAGE,a.png').beatorajaCharts).toBeUndefined();
  });

  it('reads the gauge graph of the result, in place of the one LR2 draws', () => {
    const skin = loadRows(
      '#IMAGE,a.png',
      '#IMAGESET,0,0,0,0,1,1,1,1',
      '#SRC_GAUGECHART_1P,0,111,0,0,1,1,1,1,0,0,514,253,500,750',
      '#DST_GAUGECHART_1P,0,0,64,327,1,1,0,255,255,255,255,1',
      '#SRC_GAUGECHART_2P,1,111,0,0,1,2,1,1,0,0,514,253,0,1500',
      '#DST_GAUGECHART_2P,1,0,70,327,1,1,0,255,255,255,255,1',
    );
    expect(skin.gaugeCharts).toEqual([]);
    expect(skin.beatorajaCharts).toEqual([
      expect.objectContaining({
        kind: 'gauge',
        style: expect.objectContaining({ lineWidth: 1, delay: 250, player: 0 }),
        destination: expect.objectContaining({ x: 64, y: 74, w: 514, h: 253 }),
      }),
      expect.objectContaining({ style: expect.objectContaining({ lineWidth: 2, delay: 1500, player: 1 }) }),
    ]);
  });

  it("leaves LR2's gauge graph to a skin of LR2", () => {
    const skin = loadRows(
      '#IMAGE,a.png',
      '#SRC_GAUGECHART_1P,0,0,0,0,1,1,1,1,0,0,514,253,500,750',
      '#DST_GAUGECHART_1P,0,0,64,327,1,1,0,255,255,255,255,1',
    );
    expect(skin.gaugeCharts).toHaveLength(1);
    expect(skin.beatorajaCharts).toBeUndefined();
  });
});

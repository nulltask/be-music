import { describe, expect, it } from 'vite-plus/test';
import { parseChart } from '@be-music/chart-parser';
import { resolveChart } from '@be-music/chart-model';
import {
  computeBeatorajaBPMGraph,
  computeBeatorajaShownBPMGraph,
  layoutBeatorajaBPMGraph,
  type BeatorajaBPMGraph,
  type BeatorajaPlayedScroll,
} from './bpm-graph.ts';

const GREEN = 0x00ff00;
const BLUE = 0x0000ff;
const RED = 0xff0000;
const YELLOW = 0xffff00;
const MAGENTA = 0xff00ff;
const GREY = 0x7f7f7f;

function graphOf(lines: readonly string[], played?: BeatorajaPlayedScroll): BeatorajaBPMGraph | undefined {
  return computeBeatorajaBPMGraph(resolveChart(parseChart(lines.join('\n'), 'bms')), played);
}

function valuesOf(graph: BeatorajaBPMGraph | undefined): [number, number][] | undefined {
  return graph?.segments.map((segment) => [Math.round(segment.timeMs), segment.bpm]);
}

describe('computeBeatorajaBPMGraph', () => {
  it('plots a constant BPM as one value, up to a second past the last object', () => {
    // Measure 2 starts at 4 s at 120 BPM.
    expect(graphOf(['#BPM 120', '#00111:01', '#00211:01'])).toEqual({
      segments: [{ timeMs: 0, bpm: 120 }],
      mainBPM: 120,
      minBPM: 120,
      maxBPM: 120,
      totalMs: 5000,
    });
  });

  it('plots the BPM changes, the main BPM being the one most notes sit at', () => {
    const graph = graphOf(['#BPM 60', '#BPM01 240', '#00011:01', '#00108:01', '#00111:01010101', '#00203:78']);
    expect(valuesOf(graph)).toEqual([
      [0, 60],
      [4000, 240],
      [5000, 120],
    ]);
    expect(graph).toMatchObject({ mainBPM: 240, minBPM: 60, maxBPM: 240 });
  });

  it.each([
    { name: 'half-length', length: 0.5, timeMs: 1000 },
    { name: '6/4', length: 1.5, timeMs: 3000 },
  ])('places a change written in the middle of a $name measure, and skips empty ones', ({ length, timeMs }) => {
    const graph = graphOf(['#BPM 60', `#00002:${length}`, '#00003:00F0', '#00103:0000', '#00111:01']);
    expect(valuesOf(graph)).toEqual([
      [0, 60],
      [timeMs, 240],
    ]);
  });

  it('starts from the header BPM when the chart changes it at once, as SongInformation does', () => {
    const graph = graphOf(['#BPM 60', '#00003:78', '#00111:01']);
    expect(valuesOf(graph)).toEqual([
      [0, 60],
      [0, 120],
    ]);
    expect(graph).toMatchObject({ mainBPM: 120, minBPM: 60, maxBPM: 120 });
  });

  it('reads 0 from a STOP until the next timeline, not until the STOP ends', () => {
    // The STOP at measure 1 holds 2 s from 2 s on; the next timeline is the note half a measure later, at 5 s.
    const chart = ['#BPM 120', '#STOP01 192', '#00109:01', '#00111:0001', '#00211:01'];
    const graph = graphOf(chart);
    expect(valuesOf(graph)).toEqual([
      [0, 120],
      [2000, 0],
      [5000, 120],
    ]);
    expect(graph).toMatchObject({ mainBPM: 120, minBPM: 120, maxBPM: 120, totalMs: 7000 });
    // A BGM, BGA or layer object is a timeline too.
    for (const channel of ['01', '04', '07'])
      expect(valuesOf(graphOf([...chart, `#001${channel}:00010000`]))![2]).toEqual([4500, 120]);
  });

  it('stays at 0 over STOPs on timelines in a row', () => {
    expect(valuesOf(graphOf(['#BPM 120', '#STOP01 48', '#00109:01010000', '#00111:01', '#00211:01']))).toEqual([
      [0, 120],
      [2000, 0],
      [5000, 120],
    ]);
  });

  it('multiplies SCROLL in, and takes the main BPM without it', () => {
    const graph = graphOf([
      '#BPM 120',
      '#SCROLL01 0.5',
      '#SCROLL02 -1',
      '#001SC:01',
      '#002SC:02',
      '#00011:01',
      '#00311:01',
    ]);
    expect(valuesOf(graph)).toEqual([
      [0, 120],
      [2000, 60],
      [4000, -120],
    ]);
    expect(graph).toMatchObject({ mainBPM: 120, minBPM: 60, maxBPM: 120 });
  });

  it('applies the scroll modifier a play ran with', () => {
    const chart = [
      '#BPM 120',
      '#BPM01 240',
      '#STOP01 192',
      '#SCROLL01 2',
      '#00011:01',
      '#00108:01',
      '#00209:01',
      '#003SC:01',
      '#00411:01',
    ];
    // 2 s, 1 s, the STOP's 1 s, then two measures at 240.
    const totalMs = 2000 + 1000 + 1000 + 2000 + 1000;
    expect(graphOf(chart)).toMatchObject({ totalMs });
    expect(graphOf(chart)!.segments.length).toBeGreaterThan(3);
    // REMOVE keeps every object at its time.
    expect(graphOf(chart, { scrollModifier: 'REMOVE' })).toEqual({
      segments: [{ timeMs: 0, bpm: 120 }],
      mainBPM: 120,
      minBPM: 120,
      maxBPM: 120,
      totalMs,
    });
    // ADD puts its values in place of the chart's SCROLL and leaves the tempo.
    const added = graphOf(chart, {
      scrollModifier: 'ADD',
      scrollModifierTimeline: [
        { beat: 0, speed: 1 },
        { beat: 12, speed: 0.5 },
      ],
    });
    expect(valuesOf(added)).toEqual([
      [0, 120],
      [2000, 240],
      [3000, 0],
      [5000, 120],
    ]);
  });

  it('holds the first SCROLL under REMOVE', () => {
    expect(
      valuesOf(
        graphOf(['#BPM 120', '#SCROLL01 0.5', '#000SC:01', '#00108:01', '#00111:01'], { scrollModifier: 'REMOVE' }),
      ),
    ).toEqual([
      [0, 120],
      [0, 60],
    ]);
  });

  it('ends with the last BGM object when it comes after the last note', () => {
    expect(graphOf(['#BPM 120', '#00111:01', '#00301:01'])!.totalMs).toBe(7000);
  });

  it('draws nothing for a chart without judged notes', () => {
    expect(graphOf(['#BPM 120', '#BPM01 240', '#00108:01', '#00201:01'])).toBeUndefined();
    expect(graphOf(['#BPM 120', '#00108:01', '#00201:01'], { scrollModifier: 'REMOVE' })).toBeUndefined();
  });

  it('reads the BGA of a bmson chart as timelines', () => {
    const chart = parseChart(
      JSON.stringify({
        version: '1.0.0',
        info: { title: 'T', artist: 'A', genre: 'G', level: 1, init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' },
        lines: [{ y: 0 }, { y: 960 }, { y: 1920 }],
        stop_events: [{ y: 960, duration: 960 }],
        sound_channels: [{ name: 'a.wav', notes: [{ x: 1, y: 0, l: 0, c: false }] }],
        bga: {
          bga_header: [{ id: 1, name: 'a.png' }],
          bga_events: [{ y: 1200, id: 1 }],
          layer_events: [],
          poor_events: [],
        },
      }),
      'bmson',
    );
    const graph = computeBeatorajaBPMGraph(resolveChart(chart));
    expect(valuesOf(graph)).toEqual([
      [0, 120],
      [2000, 0],
      [4500, 120],
    ]);
    expect(graph!.totalMs).toBe(5500);
  });
});

describe('computeBeatorajaShownBPMGraph', () => {
  it('resolves the chart, and draws nothing for one that does not resolve', () => {
    const chart = parseChart(['#BPM 120', '#00111:01'].join('\n'), 'bms');
    expect(computeBeatorajaShownBPMGraph(chart, { chartPath: 'a.bms' })).toMatchObject({ mainBPM: 120, totalMs: 3000 });
    expect(computeBeatorajaShownBPMGraph({ ...chart, events: undefined as never })).toBeUndefined();
  });
});

describe('layoutBeatorajaBPMGraph', () => {
  const graph = (segments: [number, number][], rest: Partial<BeatorajaBPMGraph> = {}): BeatorajaBPMGraph => ({
    segments: segments.map(([timeMs, bpm]) => ({ timeMs, bpm })),
    mainBPM: 100,
    minBPM: 50,
    maxBPM: 800,
    totalMs: 1000,
    ...rest,
  });

  it('draws one line across the box, halfway up, for a constant BPM', () => {
    // 60 px above the 2 px of the line: the main BPM is halfway up them.
    expect(layoutBeatorajaBPMGraph(graph([[0, 100]]), 200, 62)).toEqual([
      { x: 0, y: 30, width: 200, height: 2, color: GREEN },
    ]);
  });

  it('places the values on a log scale from 1/8 to 8 times the main BPM, each in its colour', () => {
    const rects = layoutBeatorajaBPMGraph(
      graph([
        [0, 100],
        [200, 50],
        [400, 800],
        [600, 200],
        [800, 0],
      ]),
      100,
      62,
    );
    expect(rects.filter((rect) => rect.color !== GREY)).toEqual([
      { x: 0, y: 30, width: 22, height: 2, color: GREEN },
      { x: 20, y: 40, width: 22, height: 2, color: BLUE },
      { x: 40, y: 0, width: 22, height: 2, color: RED },
      { x: 60, y: 20, width: 22, height: 2, color: YELLOW },
      { x: 80, y: 60, width: 20, height: 2, color: MAGENTA },
    ]);
  });

  it('joins two values with a grey line between their lines, none when they touch', () => {
    const rects = layoutBeatorajaBPMGraph(
      graph([
        [0, 100],
        [500, 50],
      ]),
      100,
      62,
    );
    expect(rects[0]).toEqual({ x: 50, y: 32, width: 2, height: 8, color: GREY });
    const near = graph([
      [0, 100],
      [500, 101],
    ]);
    expect(layoutBeatorajaBPMGraph(near, 100, 62).some((rect) => rect.color === GREY)).toBe(false);
  });

  it('clamps values past the scale to its ends, a negative one to the bottom, inside the box', () => {
    const rects = layoutBeatorajaBPMGraph(
      graph([
        [0, 5000],
        [500, -100],
      ]),
      100,
      62,
    );
    expect(rects.filter((rect) => rect.color !== GREY).map((rect) => [rect.y, rect.color])).toEqual([
      [0, YELLOW],
      [60, MAGENTA],
    ]);
    for (const rect of rects) {
      expect(rect.x + rect.width).toBeLessThanOrEqual(100);
      expect(rect.y + rect.height).toBeLessThanOrEqual(62);
    }
  });

  it('names the main BPM before the lowest and the highest', () => {
    const steady = graph([[0, 100]], { minBPM: 100, maxBPM: 100 });
    expect(layoutBeatorajaBPMGraph(steady, 10, 10).map((rect) => rect.color)).toEqual([GREEN]);
  });
});

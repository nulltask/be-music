import { describe, expect, it } from 'vite-plus/test';
import { parseChart } from '@be-music/chart-parser';
import { resolveChart } from '@be-music/chart-model';
import {
  computeBeatorajaBPMGraph,
  computeBeatorajaShownBPMGraph,
  type BeatorajaBPMGraph,
  type BeatorajaPlayedScroll,
} from './bpm-graph.ts';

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

  it('holds the BPM a change at the very start sets under REMOVE, with no later change or STOP', () => {
    const chart = [
      '#BPM 120',
      '#BPM01 240',
      '#BPM02 60',
      '#STOP01 192',
      '#00008:01',
      '#00009:01',
      '#00108:02',
      '#00211:01',
    ];
    const graph = graphOf(chart, { scrollModifier: 'REMOVE' });
    expect(valuesOf(graph)).toEqual([
      [0, 120],
      [0, 240],
    ]);
    expect(graph!.mainBPM).toBe(240);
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

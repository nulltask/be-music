import { resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { describe, expect, it } from 'vite-plus/test';
import { computeBeatorajaChartMarkers } from './markers.ts';

describe('computeBeatorajaChartMarkers', () => {
  it('places BPM changes and STOPs by the length of their measure', () => {
    // Measure 0 is half length (beats 0-2) and measure 1 is 6/4 (beats 2-8).
    const chart = parseChart(
      ['#BPM 120', '#STOP01 48', '#00002:0.5', '#00102:1.5', '#00003:00F0', '#00109:0001', '#00211:01'].join('\n'),
      'bms',
    );
    const markers = computeBeatorajaChartMarkers(chart);
    expect(markers).toEqual({ group: [0, 2, 8], bpm: [1], stop: [5], time: [] });

    const { beatResolver } = resolveChart(chart);
    const beatsOf = (channel: string) =>
      chart.events.filter((event) => event.channel === channel).map(beatResolver.eventToBeat);
    expect(markers.bpm).toEqual(beatsOf('03'));
    expect(markers.stop).toEqual(beatsOf('09'));
  });
});

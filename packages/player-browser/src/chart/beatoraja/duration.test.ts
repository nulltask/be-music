import { resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { describe, expect, it } from 'vite-plus/test';
import { computeBeatorajaChartTotalSeconds } from './duration.ts';

describe('computeBeatorajaChartTotalSeconds', () => {
  it('is 0 for a chart without sounds', () => {
    expect(computeBeatorajaChartTotalSeconds(parseChart('#BPM 120\n#00003:F0', 'bms'))).toBe(0);
  });

  it.each([
    { name: 'half-length', length: 0.5, seconds: 0.5 },
    { name: '6/4', length: 1.5, seconds: 1.5 },
  ])('ends at a note in the middle of a $name measure', ({ length, seconds }) => {
    const chart = parseChart(['#BPM 120', `#00002:${length}`, '#00011:0001'].join('\n'), 'bms');
    expect(computeBeatorajaChartTotalSeconds(chart)).toBe(seconds);
    expect(resolveChart(chart).timing.eventToSeconds(chart.events[0]!)).toBe(seconds);
  });

  it('adds the BPM changes and STOPs where they fall in short and long measures', () => {
    // 1 beat at 120, 1 beat at 240, a 1-beat STOP at 240 in the middle of the 6/4 measure, then its last 3 beats.
    const chart = parseChart(
      ['#BPM 120', '#STOP01 48', '#00002:0.5', '#00102:1.5', '#00003:00F0', '#00109:0001', '#00211:01'].join('\n'),
      'bms',
    );
    const note = chart.events.find((event) => event.channel === '11')!;
    expect(computeBeatorajaChartTotalSeconds(chart)).toBeCloseTo(2.5);
    expect(computeBeatorajaChartTotalSeconds(chart)).toBeCloseTo(resolveChart(chart).timing.eventToSeconds(note));
  });
});

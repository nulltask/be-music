import { resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { describe, expect, it } from 'vite-plus/test';
import { collectBMZBPMSegments, resolveBMZLongNoteProfile } from './bmz-chart.ts';

const chartOf = (...lines: readonly string[]) => resolveChart(parseChart(['#BPM 120', ...lines].join('\n'), 'bms'));

describe('collectBMZBPMSegments', () => {
  it('multiplies the BPM by SCROLL, and is 0 through a STOP', () => {
    // A measure takes 2 seconds, and 96/192 of one 1 second.
    const chart = chartOf('#SCROLL01 0.5', '#STOP01 96', '#001SC:01', '#00209:01', '#00303:F0', '#00411:01');
    expect(collectBMZBPMSegments(chart)).toEqual([
      { seconds: 0, bpm: 120 },
      { seconds: 2, bpm: 60 },
      { seconds: 4, bpm: 0 },
      { seconds: 5, bpm: 60 },
      { seconds: 7, bpm: 120 },
    ]);
  });
});

describe('resolveBMZLongNoteProfile', () => {
  const long = ['#LNTYPE 1', '#00151:0101'];

  it('tells a long note the chart leaves to the player from an LN, a CN and an HCN', () => {
    const profiles = [[], ['#LNMODE 1'], ['#LNMODE 2'], ['#LNMODE 3']].map((mode) =>
      resolveBMZLongNoteProfile(chartOf(...mode, ...long)),
    );
    expect(profiles).toEqual([1, 2, 4, 8]);
  });

  it('takes the mode a stitched chart keeps for a note as one the chart names', () => {
    const { source } = chartOf(...long, '#00152:0101');
    source.events.find(({ channel }) => channel === '51')!.prepared = { lnMode: 1 };
    expect(resolveBMZLongNoteProfile(resolveChart(source))).toBe(1 | 2);
  });

  it('is 0 without a long note', () => {
    expect(resolveBMZLongNoteProfile(chartOf('#00111:01'))).toBe(0);
  });
});

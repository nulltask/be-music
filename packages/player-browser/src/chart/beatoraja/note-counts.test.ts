import { parseChart } from '@be-music/chart-parser';
import { getPlayModeLayouts, resolveChart, type ResolveChartOptions } from '@be-music/chart-model';
import { describe, expect, it } from 'vite-plus/test';
import { computeBeatorajaNoteBreakdown, isBeatorajaScratchLane } from './note-counts.ts';

const breakdownOf = (lines: readonly string[], options?: ResolveChartOptions) =>
  computeBeatorajaNoteBreakdown(resolveChart(parseChart(['#BPM 120', ...lines].join('\n'), 'bms'), options));

describe('computeBeatorajaNoteBreakdown (numbers 350-353)', () => {
  it('counts taps and long notes, on keys and on scratches', () => {
    const lines = ['#LNTYPE 1', '#00111:0101', '#00116:01', '#00252:0101', '#00256:0101'];
    expect(breakdownOf(lines)).toEqual({ normal: 2, ln: 1, scratch: 1, bss: 1 });
  });

  it('counts an `#LNOBJ` long note once, and its start as no tap', () => {
    expect(breakdownOf(['#LNOBJ ZZ', '#00111:01ZZ', '#00112:01'])).toEqual({ normal: 1, ln: 1, scratch: 0, bss: 0 });
  });

  it('counts the long notes of a bmson chart', () => {
    const info = { title: '', artist: '', genre: '', level: 1, init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' };
    const notes = [
      { x: 1, y: 0, l: 240, c: false },
      { x: 2, y: 0, l: 0, c: false },
      { x: 8, y: 0, l: 240, c: false },
    ];
    const source = JSON.stringify({ version: '1.0.0', info, sound_channels: [{ name: 'a.wav', notes }] });
    const chart = resolveChart(parseChart(source, 'bmson'));
    expect(computeBeatorajaNoteBreakdown(chart)).toEqual({ normal: 1, ln: 1, scratch: 0, bss: 1 });
  });

  it("counts a CN's and an HCN's end as a note, and an HLN's not", () => {
    const counts = [1, 2, 3, 4].map((lnMode) => breakdownOf([`#LNMODE ${lnMode}`, '#LNTYPE 1', '#00151:0101']).ln);
    expect(counts).toEqual([1, 2, 2, 1]);
  });

  it('has no scratch in a 9 KEY chart, whichever channels its keys are on', () => {
    const keys = { normal: 3, ln: 0, scratch: 0, bss: 0 };
    expect(breakdownOf(['#00111:01', '#00122:01', '#00125:01'], { chartPath: 'chart.pms' })).toEqual(keys);
    // The BME type has keys 6 and 7 on `16` and `17`.
    expect(breakdownOf(['#00111:01', '#00116:01', '#00117:01'], { chartPath: 'chart.pms' })).toEqual(keys);
  });

  it('leaves FREE ZONE out', () => {
    expect(breakdownOf(['#00111:01', '#00117:01'])).toEqual({ normal: 1, ln: 0, scratch: 0, bss: 0 });
  });
});

describe('isBeatorajaScratchLane', () => {
  it("asks the play variant's lanes", () => {
    const scratches = (playVariant: '7' | '14' | '9' | '24', channels: readonly string[]) =>
      channels.filter((channel) => isBeatorajaScratchLane(channel, { playVariant, footPedalChannel: undefined }));
    expect(scratches('7', ['11', '16', '18', '19'])).toEqual(['16']);
    expect(scratches('14', ['11', '16', '21', '26'])).toEqual(['16', '26']);
    expect(scratches('9', ['11', '16', '22', '25'])).toEqual([]);
  });

  it('counts both directions of the 24 KEY wheel, and no key of the keyboard', () => {
    const lanes = getPlayModeLayouts('24').flatMap((layout) => layout.lanes);
    const scratches = lanes.filter(({ channel }) =>
      isBeatorajaScratchLane(channel, { playVariant: '24', footPedalChannel: undefined }),
    );
    expect(scratches.map(({ kind }) => kind)).toEqual(['wheel-up', 'wheel-down']);
  });

  it('is no scratch where a foot pedal is on `26`', () => {
    expect(isBeatorajaScratchLane('26', { playVariant: '7', footPedalChannel: '26' })).toBe(false);
  });
});

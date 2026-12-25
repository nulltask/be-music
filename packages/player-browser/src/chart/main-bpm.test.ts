import type { BeMusicJSON } from '@be-music/chart-source';
import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { resolveShownChartMainBPM } from './main-bpm.ts';

function bms(lines: string[]) {
  return parseChart(lines.join('\n'), 'song.bms');
}

describe('resolveShownChartMainBPM', () => {
  test('is the BPM the most judged notes sit at, not the header BPM', () => {
    // One note at the header's 120, three after the change to 180.
    const chart = bms(['#BPM 120', '#00011:01', '#00103:B4', '#00211:010101']);
    expect(resolveShownChartMainBPM(chart)).toBe(180);
  });

  test('uses Type 1 when #LNTYPE is omitted, like playback', () => {
    const chart = bms(['#BPM 120', '#00051:01010101', '#00103:B4', '#00211:0101']);
    expect(resolveShownChartMainBPM(chart)).toBe(120);
  });

  test('counts the notes of a #DEFAULT branch', () => {
    const block = ['#CONDITIONAL 2', '#DEFAULT', '#00103:B4', '#00211:010101', '#ENDCONDITIONAL'];
    expect(resolveShownChartMainBPM(bms(['#BPM 120', '#00011:01', ...block]))).toBe(180);
  });

  test('is undefined for a chart without notes, and for one that does not resolve', () => {
    expect(resolveShownChartMainBPM(bms(['#BPM 150']))).toBeUndefined();
    expect(resolveShownChartMainBPM({ metadata: {} } as unknown as BeMusicJSON)).toBeUndefined();
  });
});

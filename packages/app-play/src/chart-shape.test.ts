import { parseBMS } from '@be-music/chart-parser';
import type { LibraryChart } from '@be-music/player-scene-model';
import { describe, expect, test } from 'vite-plus/test';
import { chartShapeFor } from './chart-shape.ts';

const entry = (chartPath: string, ...lines: string[]): LibraryChart => ({
  id: chartPath,
  sourceId: chartPath,
  sourceLabel: chartPath,
  sourceKind: 'directory',
  chartPath,
  directoryLabel: '',
  fileLabel: chartPath,
  title: chartPath,
  totalNotes: 1,
  chart: parseBMS(['#BPM 120', '#00111:01', '#00118:01', ...lines].join('\n')),
});

describe('chartShapeFor', () => {
  test('gives the keys and the sides of a chart', () => {
    expect(chartShapeFor(entry('song.bms'))).toEqual({ keys: 7, isDouble: false, isPMS: false });
    expect(chartShapeFor(entry('song.bms', '#00121:01'))).toEqual({ keys: 14, isDouble: true, isPMS: false });
    expect(chartShapeFor(entry('song.pms'))).toEqual({ keys: 9, isDouble: false, isPMS: true });
  });

  test('tells a foot pedal, one in the #DEFAULT branch of a #CONDITIONAL block included', () => {
    expect(chartShapeFor(entry('FP/song.bms', '#00117:01')).footPedal).toBe(true);
    const branch = (...lines: string[]) => ['#CONDITIONAL 1', ...lines, '#ENDCONDITIONAL'];
    expect(chartShapeFor(entry('FP/song.bms', ...branch('#WHEN COMBO>=9', '#DEFAULT', '#00117:01'))).footPedal).toBe(
      true,
    );
    expect(
      chartShapeFor(entry('FP/song.bms', ...branch('#WHEN COMBO>=9', '#00117:01', '#DEFAULT'))).footPedal,
    ).toBeUndefined();
  });
});

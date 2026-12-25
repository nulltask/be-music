import { describe, expect, test } from 'vite-plus/test';
import { INTRODUCTION_CHART, readChartLines, REST } from './chart-lines.ts';

describe('readChartLines', () => {
  test('reads each key as a line of two-character sounds', () => {
    expect(readChartLines('#00116:0100\n#00111:001A\n#00112:1B00001C')).toEqual([
      { label: '#00116:', lane: 'scratch', objects: ['01', '00'] },
      { label: '#00111:', lane: 'white', objects: ['00', '1A'] },
      { label: '#00112:', lane: 'black', objects: ['1B', '00', '00', '1C'] },
    ]);
  });

  test('leaves out headers, other channels and incomplete data', () => {
    expect(readChartLines('#TITLE First Light\n#WAV01 kick.wav\n#00101:0101\n#00121:0101\n#00111:010\n')).toEqual([]);
  });
});

describe('INTRODUCTION_CHART', () => {
  test('is one measure of the turntable and seven keys, in sixteen steps', () => {
    const lines = readChartLines(INTRODUCTION_CHART);
    expect(lines.map((line) => line.lane)).toEqual([
      'scratch',
      'white',
      'black',
      'white',
      'black',
      'white',
      'black',
      'white',
    ]);
    // `--steps` in service-web-theme's introduction.css lays out as many columns.
    for (const line of lines) expect(line.objects, line.label).toHaveLength(16);
    expect(lines.flatMap((line) => line.objects).filter((object) => object !== REST)).toHaveLength(22);
  });
});

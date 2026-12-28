import { parseBMS, parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { resolveChart, type ResolveChartOptions } from './index.ts';

const mines = (source: string | ReturnType<typeof parseBMS>, options?: ResolveChartOptions): Array<[string, number]> =>
  resolveChart(typeof source === 'string' ? parseBMS(source) : source, options).mines.map((mine) => [
    mine.channel,
    mine.beat,
  ]);

describe('a mine at the place of another object of its lane', () => {
  test('is left out on a tap, whichever line comes first', () => {
    expect(mines('#00111:01\n#001D1:0A0B')).toEqual([['11', 6]]);
    expect(mines('#001D1:0A0B\n#00111:01')).toEqual([['11', 6]]);
    // Another lane, the other player's side and an invisible object take no place of it.
    expect(mines('#00112:01\n#00121:01\n#00131:01\n#001D1:0A')).toEqual([['11', 4]]);
  });

  test.each([
    ['#LNTYPE 1', '#LNTYPE 1\n#00151:00010001'],
    ['#LNOBJ', '#LNOBJ ZZ\n#00111:000100ZZ'],
  ])('is left out from the start of a long note through its end (%s)', (_name, longNote) => {
    // The long note runs from beat 5 to beat 7.
    expect(mines(`${longNote}\n#001D1:0A0A0A0A0A0A0A0A`)).toEqual([
      ['11', 4],
      ['11', 4.5],
      ['11', 7.5],
    ]);
  });

  test('is left out of a bmson chart as well, at the end of a long note too', () => {
    const chart = parseChart(
      JSON.stringify({
        version: '1.0.0',
        info: { title: 't', init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' },
        // A bar of 7/6 of a beat puts the places off the binary fractions.
        lines: [{ y: 0 }, { y: 280 }, { y: 1240 }],
        sound_channels: [{ name: 'a.wav', notes: [{ x: 1, y: 300, l: 187, c: false }] }],
        mine_channels: [{ name: 'm.wav', notes: [299, 300, 400, 487, 488].map((y) => ({ x: 1, y, damage: 3 })) }],
      }),
      'chart.bmson',
    );
    expect(mines(chart).map(([, beat]) => Math.round(beat * 240))).toEqual([299, 488]);
  });

  test('is one of several at one place: the one with the lowest value', () => {
    const chart = parseBMS('#001D1:0B\n#001D1:0A\n#001D2:0A');
    expect(resolveChart(chart).mines.map(({ channel, damage }) => [channel, damage])).toEqual([
      ['11', 10],
      ['12', 10],
    ]);
  });

  test('stays inside a FREE ZONE, which judges nothing', () => {
    expect(mines('#00111:01\n#00116:01\n#00117:01\n#001D7:0A')).toEqual([['17', 4]]);
  });

  test('is kept on request, for a replay that holds it', () => {
    const source = '#LNTYPE 1\n#00151:0101\n#001D1:0A0A0A0A\n#001D1:0B';
    expect(mines(source)).toEqual([['11', 7]]);
    expect(mines(source, { keepCoveredMines: true })).toHaveLength(5);
  });
});

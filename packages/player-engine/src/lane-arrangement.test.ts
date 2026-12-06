import { resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { preparePlaybackChart } from './core/bootstrap.ts';
import { arrangeChartLanes } from './lane-arrangement.ts';

const SEVEN_KEY = '#BPM 120\n#00111:0101\n#00112:01\n#00113:01\n#00114:01\n#00115:01\n#00118:01\n#00119:01\n#00116:01';
const FOURTEEN_KEY = '#BPM 120\n#PLAYER 3\n#00111:01\n#00112:01\n#00121:01\n#00122:01';

function prepare(source: string, playVariant: '7' | '14') {
  return preparePlaybackChart(resolveChart(parseChart(source, 'bms'), { playVariant }));
}

function channels(prepared: ReturnType<typeof prepare>): string[] {
  return prepared.notes.map((note) => note.channel);
}

const noRandom = (): number => {
  throw new Error('drew an unseeded random');
};

describe('arrangeChartLanes', () => {
  test('a seed gives the same arrangement every time and draws nothing else', () => {
    const first = prepare(SEVEN_KEY, '7');
    const second = prepare(SEVEN_KEY, '7');
    const options = { selection: { random1P: 'RANDOM' }, randomSeed1P: '1234', random: noRandom };
    expect(arrangeChartLanes(first, options)).toEqual({ seeds: { p1: '1234' } });
    arrangeChartLanes(second, options);
    expect(channels(first)).toEqual(channels(second));
    expect(channels(first).filter((channel) => channel === '16')).toHaveLength(1);
  });

  test('a seed of -1 draws a new seed from the random and returns it', () => {
    const prepared = prepare(SEVEN_KEY, '7');
    const { seeds } = arrangeChartLanes(prepared, {
      selection: { random1P: 'MIRROR' },
      randomSeed1P: '-1',
      random: () => 0.5,
    });
    expect(seeds.p1).toBe(String(Math.floor(0.5 * 16777216)));
    // MIRROR reverses the seven keys and leaves the scratch.
    const mirror: Record<string, string> = { '11': '19', '12': '18', '13': '15', '14': '14', '16': '16' };
    for (const note of prepared.notes)
      if (mirror[note.event.channel] !== undefined) expect(note.channel).toBe(mirror[note.event.channel]);
  });

  test('DP FLIP swaps the sides of a double-play chart', () => {
    const prepared = prepare(FOURTEEN_KEY, '14');
    // Without a seed, each side draws a new one (and records it) even when its option is OFF.
    const { seeds } = arrangeChartLanes(prepared, { selection: {}, dpFlip: true, random: () => 0 });
    expect(seeds).toEqual({ p1: '0', p2: '0' });
    expect(channels(prepared).sort()).toEqual(['11', '12', '21', '22']);
    expect(prepared.notes.find((note) => note.event.channel === '11')?.channel).toBe('21');
  });

  test('an invalid seed is rejected', () => {
    expect(() =>
      arrangeChartLanes(prepare(SEVEN_KEY, '7'), {
        selection: { random1P: 'RANDOM' },
        randomSeed1P: 'seed',
        random: noRandom,
      }),
    ).toThrow(/Invalid lane random seed/);
  });
});

import { resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { preparePlaybackChart } from './core/bootstrap.ts';
import { resolvePlayChart } from './core/play-chart.ts';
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

  test('DP FLIP moves a FREE ZONE column with its notes', () => {
    const prepared = prepare(`${FOURTEEN_KEY}\n#00117:01\n#001SF:0001`, '14');
    expect([...prepared.activeFreeZoneChannels]).toEqual(['17']);
    arrangeChartLanes(prepared, { selection: {}, dpFlip: true, random: () => 0 });
    expect([...prepared.activeFreeZoneChannels]).toEqual(['27']);
    // The four taps and the judged zone, on the scratch lane beside its column.
    expect(prepared.scorableNotes.map((note) => note.channel).sort()).toEqual(['11', '12', '21', '22', '26']);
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

/** A row of ten notes at the block, held long notes included, of which a play of either branch shows six. */
const BRANCHES = [
  '#BPM 120',
  '#LNTYPE 1',
  '#00119:01',
  '#00218:01',
  '#CONDITIONAL 2',
  '#WHEN MISS>=1',
  '#00211:0101',
  '#00212:01',
  '#00213:01',
  '#00254:0101',
  '#DEFAULT',
  '#00153:00000001',
  '#00253:01',
  '#00211:01',
  '#00212:01',
  '#00214:01',
  '#00215:01',
  '#ENDCONDITIONAL',
].join('\n');

function prepareBranches(source: string, playVariant: '7' | '9' | '14') {
  const { chart, conditionalChart } = resolvePlayChart(parseChart(source, 'bms'), { conditionalBranches: true });
  return preparePlaybackChart(resolveChart(chart, { playVariant }), { conditionalChart });
}

/** The pairs of notes on one lane at one time that a play taking `branch` shows. */
function sharedLanes(prepared: ReturnType<typeof prepareBranches>, branch: number, blockSeconds: number): string[] {
  const shown = prepared.notes.filter(({ event: { prepared: { conditional: tag } = {} }, seconds }) =>
    tag === undefined ? true : seconds < blockSeconds ? tag.branch === 1 : tag.branch === branch,
  );
  return shown.flatMap((note, index) =>
    shown
      .slice(index + 1)
      .filter(
        (other) =>
          other.channel === note.channel &&
          other.seconds <= (note.endSeconds ?? note.seconds) &&
          note.seconds <= (other.endSeconds ?? other.seconds),
      )
      .map((other) => `${note.event.channel} and ${other.event.channel} on ${note.channel} at ${other.seconds}`),
  );
}

describe('arrangeChartLanes with #CONDITIONAL branches', () => {
  test.each([
    ['7', 'lr2:S-RANDOM'],
    ['7', 'SCATTER'],
    ['7', 'lr2:CONVERGE'],
    ['9', 'S-RANDOM-CORRECTED'],
  ] as const)('%s KEY %s gives the notes of one play a lane each', (playVariant, random1P) => {
    for (let seed = 0; seed < 40; seed += 1) {
      const prepared = prepareBranches(BRANCHES, playVariant);
      arrangeChartLanes(prepared, { selection: { random1P }, randomSeed1P: String(seed), random: noRandom });
      expect(sharedLanes(prepared, 0, 4)).toEqual([]);
      expect(sharedLanes(prepared, 1, 4)).toEqual([]);
    }
  });

  test.each(['lr2:S-RANDOM', 'SCATTER', 'lr2:CONVERGE'] as const)(
    '%s gives the notes at a block written at a rounded position a lane each',
    (random1P) => {
      // The block is written just past two thirds of the measure: the row there is still the branches'.
      const source = [
        '#BPM 120',
        '#CONDITIONAL 2.666667',
        '#WHEN MISS>=1',
        ...['11', '12', '18', '19'].map((channel) => `#002${channel}:000001`),
        '#DEFAULT',
        ...['11', '12', '13', '14', '15'].map((channel) => `#002${channel}:000001`),
        '#ENDCONDITIONAL',
      ].join('\n');
      for (let seed = 0; seed < 40; seed += 1) {
        const prepared = prepareBranches(source, '7');
        arrangeChartLanes(prepared, { selection: { random1P }, randomSeed1P: String(seed), random: noRandom });
        expect(sharedLanes(prepared, 0, 5)).toEqual([]);
        expect(sharedLanes(prepared, 1, 5)).toEqual([]);
      }
    },
  );

  test('a row one play fills past its lanes is refused, as on a chart without branches', () => {
    // The #DEFAULT long note is held into the other branch, whose notes and the shared ones take all seven lanes.
    const source = BRANCHES.replace('#00213:01', '#00213:01\n#00215:01\n#00219:01');
    expect(() =>
      arrangeChartLanes(prepareBranches(source, '7'), {
        selection: { random1P: 'lr2:S-RANDOM' },
        randomSeed1P: '1',
        random: noRandom,
      }),
    ).toThrow('S-RANDOM has more simultaneous events than available lanes.');
  });

  test("14 KEY S-RANDOM starts whatever lanes the other branches' long notes hold", () => {
    // LR2 keeps the notes beside a 1P scratch off keys 4 to 7, so long notes on keys 1 to 3 leave it no lane.
    const source = [
      '#BPM 120',
      '#PLAYER 3',
      '#LNTYPE 1',
      '#00121:01',
      '#CONDITIONAL 2',
      '#WHEN MISS>=1',
      ...['51', '52', '53', '54', '55'].map((channel) => `#002${channel}:01000001`),
      '#DEFAULT',
      '#00216:0001',
      '#00211:0001',
      '#ENDCONDITIONAL',
      // LR2's sort puts the scratch first in its row only among enough notes.
      '#00122:01010101',
      '#00321:01010101',
    ].join('\n');
    for (let seed = 0; seed < 40; seed += 1) {
      const prepared = prepareBranches(source, '14');
      arrangeChartLanes(prepared, {
        selection: { random1P: 'lr2:S-RANDOM' },
        randomSeed1P: String(seed),
        randomSeed2P: '0',
        random: noRandom,
      });
      expect(sharedLanes(prepared, 0, 4)).toEqual([]);
      expect(sharedLanes(prepared, 1, 4)).toEqual([]);
    }
  });

  test('a seed keeps its lanes where every row has room for all the branches', () => {
    // The lanes drawn before branches could share one.
    const source = BRANCHES.replace('#00254:0101\n', '').replace('#00215:01\n', '').replace('#00253:01\n', '');
    const arranged = (chart: string) => {
      const prepared = prepareBranches(chart.replace('#00153:00000001\n', ''), '7');
      arrangeChartLanes(prepared, { selection: { random1P: 'lr2:S-RANDOM' }, randomSeed1P: '77', random: noRandom });
      return prepared.notes.map((note) => `${note.event.channel}>${note.channel}`).join(' ');
    };
    expect(arranged(source)).toBe('19>18 11>11 11>18 12>19 12>14 13>13 14>15 18>12 11>13');
    expect(arranged(SEVEN_KEY)).toBe('11>18 12>11 13>15 14>13 15>19 16>16 18>12 19>14 11>15');
  });
});

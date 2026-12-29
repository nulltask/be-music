import { parseChart } from '@be-music/chart-parser';
import type { BeMusicJSON } from '@be-music/chart-source';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { parseReplay, serializeReplay, type ReplayInputEvent } from '../replay/format.ts';
import { simulateReplay } from '../replay/simulate.ts';
import type { RulesetId } from '../ruleset/index.ts';
import { runRecordedPlay } from '../test-support/recorded-play.ts';
import type { PlayerOptions } from './engine.ts';

/**
 * A mine that an option adds deals the option's damage and makes no sound of the chart's, whatever the format of the
 * chart. The value of a bmson chart's own mine names its sound and its `damage` alone tells what it takes, so an added
 * mine has to carry its damage too.
 */

/** The damage of the BMS chart's own mine, more than any option deals. The bmson chart's states none, so it deals none. */
const AUTHORED_DAMAGE = 101;

/** Notes on lane 11 at 1 s and 3 s, and a mine of the chart's own on lane 12 at 4 s. */
function loadCharts(): Record<'BMS' | 'bmson', BeMusicJSON> {
  const bmson = parseChart(
    JSON.stringify({
      version: '1.0.0',
      info: { title: 'mines', init_bpm: 240, resolution: 240, mode_hint: 'beat-5k', total: 10 },
      lines: [0, 960, 1920, 2880, 3840].map((y) => ({ y })),
      sound_channels: [{ name: 'a.wav', notes: [960, 2880].map((y) => ({ x: 1, y, l: 0, c: false })) }],
      mine_channels: [{ name: 'mine.wav', notes: [{ x: 2, y: 3840 }] }],
    }),
    'bmson',
  );
  // An explosion sound, so that a mine which should make none would be heard.
  bmson.resources.wav['00'] = 'explode.wav';
  const bms = ['#BPM 240', '#TOTAL 20', '#WAV00 explode.wav', '#WAV01 a.wav', '#00111:01', '#00311:01', '#004D2:2T'];
  return { BMS: parseChart(bms.join('\n'), 'bms'), bmson };
}

const hold = (channel: string, source: number, fromUs: number, toUs: number): ReplayInputEvent[] => [
  { timeUs: fromUs, action: 'down', channels: [channel], source },
  { timeUs: toUs, action: 'up', channels: [channel], source },
];
/** Both notes hit on time and every key held across the mines around them. */
const HELD = [
  ...hold('11', 0, 1_000_000, 2_900_000),
  ...hold('11', 0, 3_000_000, 4_500_000),
  ...['12', '13', '14', '15'].flatMap((channel, index) => hold(channel, index + 1, 500_000, 4_500_000)),
].sort((left, right) => left.timeUs - right.timeUs);

/** What a play did with its mines: the damage of each that went off, and the lanes of those that sounded. */
async function playMines(json: BeMusicJSON, ruleset: RulesetId, options: PlayerOptions) {
  // beatoraja's ADD RANDOM and nanasigroove's ADDMINE draw from this, the same for both charts.
  let state = 1;
  vi.spyOn(Math, 'random').mockImplementation(() => (state = (state * 16_807) % 2_147_483_647) / 2_147_483_647);
  const output: string[] = [];
  const { replay } = await runRecordedPlay(json, HELD, ruleset, {
    ...options,
    writeOutput: (text) => void output.push(...text.split('\n')),
  });
  const field = (line: string, name: string): string | undefined => new RegExp(`\\b${name}:(\\S+)`).exec(line)?.[1];
  const hits = output
    .filter((line) => line.includes('kind:mine-hit'))
    .map((line) => ({ channel: field(line, 'channel')!, damage: Number(field(line, 'damage')) }));
  const sounds = output.filter((line) => line.includes('source:mine-hit')).map((line) => field(line, 'channel'));
  return { replay, hits, sounds };
}

afterEach(() => {
  vi.restoreAllMocks();
});

const ADDITIONS: ReadonlyArray<[name: string, options: PlayerOptions, damage: number | undefined]> = [
  ["LR2's ADD MINES", { lr2Mania: { addMines: 100, seed: '7' } }, 4],
  ["beatoraja's ADD RANDOM", { mineModifier: 'ADD_RANDOM' }, 10],
  ["beatoraja's ADD NEAR", { mineModifier: 'ADD_NEAR' }, 10],
  ["beatoraja's ADD ALL", { mineModifier: 'ADD_BLANK' }, 10],
  // Each of its mines draws a damage of its own.
  ["nanasigroove's ADDMINE", { mineModifier: 'NANASI_ADD' }, undefined],
];

describe.each(['lr2', 'beatoraja', 'dx', 'plugout'] as const)('under %s', (ruleset) => {
  test.each(ADDITIONS)(
    'a mine of %s deals on a bmson chart what it deals on a BMS chart',
    async (_, options, damage) => {
      const { BMS, bmson } = loadCharts();
      const onBMS = await playMines(BMS, ruleset, options);
      const onBmson = await playMines(bmson, ruleset, options);
      const mines = ({ replay }: typeof onBMS) => replay.chart.notes.filter((note) => note.type === 'mine');
      const asBmson = <T extends { damage?: number }>(list: readonly T[]) =>
        list.map((mine) => (mine.damage === AUTHORED_DAMAGE ? { ...mine, damage: 0 } : mine));
      expect(mines(onBmson)).toEqual(asBmson(mines(onBMS)));
      expect(onBmson.hits).toEqual(asBmson(onBMS.hits));

      const added = mines(onBMS).filter((mine) => mine.damage !== AUTHORED_DAMAGE);
      expect(added).toHaveLength(mines(onBMS).length - 1);
      if (damage !== undefined) {
        expect(new Set(added.map((mine) => mine.damage))).toEqual(new Set([damage]));
        expect(added.every((mine) => mine.silent === true)).toBe(true);
      }
      expect(onBMS.hits).toContainEqual({ channel: '12', damage: AUTHORED_DAMAGE });
      expect(onBMS.hits.length).toBeGreaterThan(1);
      // Only nanasigroove's mines sound, as the chart's own does.
      if (damage !== undefined) expect([onBMS.sounds, onBmson.sounds]).toEqual([['12'], ['12']]);

      for (const { replay } of [onBMS, onBmson]) {
        const saved = parseReplay(serializeReplay(replay));
        expect(simulateReplay(saved, { ruleset }).gauge).toMatchObject({ final: replay.results!.native!.gauge.final });
      }
    },
  );
});

test("a mine of LR2's ADD MINES takes 4% of the gauge of a bmson chart", async () => {
  const { bmson } = loadCharts();
  const final = async (options: PlayerOptions): Promise<number> =>
    (await playMines(bmson, 'lr2', options)).replay.results!.native!.gauge.final;
  const added = await final({ lr2Mania: { addMines: 100, seed: '7' } });
  expect(added).toBeGreaterThan(20);
  expect((await final({})) - added).toBeCloseTo(4, 6);
});

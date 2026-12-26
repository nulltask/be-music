import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import type { PlayerOptions } from '../engine-types.ts';
import { resolvePlayChart } from '../play-chart.ts';
import { command, observePlay, tap, type CharacterizationPlay, type ScriptStep } from './harness.ts';

/**
 * The sounds a seek starts partway on a chart with `#CONDITIONAL` blocks: those of the branches the judge has in play at
 * the second sought. A replay and AUTO judge the chart again up to there; a live play starts its judge afresh there, so
 * the blocks it passes read the values of a play that has judged nothing.
 */

/**
 * Notes at 1 s, 5 s and 7 s, and a block at 3 s: its `#WHEN` branch has the background sound `02` and a note `04` on
 * key 3, its `#DEFAULT` branch the sound `03` and a note `05` on key 1. Both branches have a sound at 2 s too, before
 * the block's time, where only the `#DEFAULT` branch's (`07`) plays.
 */
function chartWith(condition: string) {
  const source = [
    '#PLAYER 1',
    '#BPM 240',
    '#RANK 3',
    '#TOTAL 300',
    ...['01', '02', '03', '04', '05', '06', '07'].map((key) => `#WAV${key} ${key}.wav`),
    '#00111:01',
    '#CONDITIONAL 3',
    `#WHEN ${condition}`,
    '#00201:06',
    '#00301:02',
    '#00313:04',
    '#DEFAULT',
    '#00201:07',
    '#00301:03',
    '#00311:05',
    '#ENDCONDITIONAL',
    '#00511:01',
    '#00711:01',
  ].join('\n');
  return resolvePlayChart(parseChart(source, 'bms'), { conditionalBranches: true });
}

const DEFAULT_SOUND = '03';
const WHEN_SOUND = '02';
/** The `#DEFAULT` branch's sound before the block's time. */
const EARLY_SOUND = '07';

interface Play {
  readonly condition: string;
  readonly driver?: CharacterizationPlay['driver'];
  readonly script?: readonly ScriptStep[];
  readonly options?: PlayerOptions;
}

async function play({ condition, driver = 'manual', script = [], options }: Play) {
  const { chart, randomDraws, conditionalChart } = chartWith(condition);
  const observed = await observePlay({
    driver,
    chart,
    script: [...script].sort((left, right) => left.atMs - right.atMs),
    options: { judgeRuleset: 'lr2', randomDraws, conditionalChart, ...options },
  });
  expect(observed.outcome).toBe('completed');
  return observed;
}

const seekTo = (atMs: number, seconds: number): ScriptStep => command(atMs, { kind: 'seek', seconds });

/** The samples of `channel` started partway (`trigger-at`) or, with `trigger`, on time, in order. */
function sounds(audio: readonly string[], channel = '01', kind: 'trigger' | 'trigger-at' = 'trigger-at'): string[] {
  return audio.flatMap((entry) => {
    const [, name, event] = entry.split(' ');
    return name === kind && event!.startsWith(`${channel}:`) ? [event!.slice(3, 5)] : [];
  });
}

/** The options that play a recorded play back, with the branches it recorded. */
async function playbackOf(condition: string, script: readonly ScriptStep[], options: PlayerOptions = {}) {
  const { replay } = await play({ condition, script, options });
  const blocks = replay!.chart.conditionalBlocks!;
  return {
    blocks,
    options: {
      ...options,
      replayInputs: replay!.inputs,
      replayInputSources: replay!.play.inputSources,
      conditionalSelections: blocks.map((block) => block.branch),
      ...(blocks.some((block) => block.secondPlayer !== undefined)
        ? { conditionalSelections2P: blocks.map((block) => block.secondPlayer?.branch) }
        : {}),
    } satisfies PlayerOptions,
  };
}

describe.each(['auto', 'manual'] as const)('a seek of a %s play past a block', (driver) => {
  describe.each([
    ['#DEFAULT', 'MISS>0', DEFAULT_SOUND],
    ['the #WHEN branch', 'MISS<1', WHEN_SOUND],
  ])('that takes %s', (_branch, condition, sound) => {
    test.each([3, 3.2, 5])('starts only its sound at %s s', async (seconds) => {
      const forward = await play({ condition, driver, script: [seekTo(1500, seconds)] });
      expect(sounds(forward.audio)).toEqual([EARLY_SOUND, sound]);
      const backward = await play({ condition, driver, script: [seekTo(6000, seconds)] });
      expect(sounds(backward.audio)).toEqual([EARLY_SOUND, sound]);
      const started = await play({ condition, driver, options: { startAtSeconds: seconds } });
      expect(sounds(started.audio)).toEqual([EARLY_SOUND, sound]);
    });

    test('leaves a sound still to come to its time', async () => {
      const { audio } = await play({ condition, driver, script: [seekTo(1500, 2.8)] });
      expect(sounds(audio)).toEqual([EARLY_SOUND]);
      expect(sounds(audio, '01', 'trigger')).toEqual([sound]);
    });
  });
});

test('a live seek back drops the branch the play took: its judge starts afresh', async () => {
  const { audio } = await play({ condition: 'PGREAT>0', script: [...tap(1000, '11'), seekTo(4000, 3.5)] });
  expect(sounds(audio, '01', 'trigger')).toEqual([EARLY_SOUND, WHEN_SOUND]);
  expect(sounds(audio)).toEqual([EARLY_SOUND, DEFAULT_SOUND]);
});

test("a live seek to the chart's start starts the sound of a block there", async () => {
  const source = ['#PLAYER 1', '#BPM 240', '#WAV02 a.wav', '#WAV03 b.wav', '#CONDITIONAL 0', '#WHEN MISS<1'];
  source.push('#00001:02', '#DEFAULT', '#00001:03', '#ENDCONDITIONAL', '#00211:02');
  const { chart, conditionalChart } = resolvePlayChart(parseChart(source.join('\n'), 'bms'), {
    conditionalBranches: true,
  });
  const { audio } = await observePlay({
    driver: 'manual',
    chart,
    script: [seekTo(1500, 0)],
    options: { conditionalChart },
  });
  expect(sounds(audio)).toEqual([WHEN_SOUND]);
});

test('AUTO play judges its way to the block again on a seek', async () => {
  for (const [atMs, seconds] of [
    [500, 3.5],
    [4000, 3.5],
  ] as const) {
    const { audio } = await play({ condition: 'PGREAT>0', driver: 'auto', script: [seekTo(atMs, seconds)] });
    expect(sounds(audio)).toEqual([EARLY_SOUND, WHEN_SOUND]);
  }
});

test('AUTO play starts only the keysounds of the branch in play', async () => {
  const taken = await play({ condition: 'MISS<1', driver: 'auto', script: [seekTo(1500, 3.2)] });
  expect(sounds(taken.audio, '13')).toEqual(['04']);
  expect(sounds(taken.audio, '11')).toEqual(['01']);
  const defaults = await play({ condition: 'MISS>0', driver: 'auto', script: [seekTo(1500, 3.2)] });
  expect(sounds(defaults.audio, '13')).toEqual([]);
  expect(sounds(defaults.audio, '11')).toEqual(['01', '05']);
});

describe('a replay that seeks', () => {
  test.each([
    ['#DEFAULT', tap(1000, '11'), 1, DEFAULT_SOUND],
    ['the #WHEN branch', [], 0, WHEN_SOUND],
  ] as const)('starts the sound of the branch it recorded: %s', async (_branch, script, branch, sound) => {
    const { blocks, options } = await playbackOf('MISS>0', script);
    expect(blocks).toMatchObject([{ branch }]);
    for (const [atMs, seconds] of [
      [500, 3.2],
      [500, 5],
      [6000, 3.2],
    ] as const) {
      const { audio } = await play({ condition: 'MISS>0', options, script: [seekTo(atMs, seconds)] });
      expect(sounds(audio)).toEqual([EARLY_SOUND, sound]);
    }
  });

  test.each([
    ['1P', '11', DEFAULT_SOUND, [1, 0]],
    ['2P', '21', WHEN_SOUND, [0, 1]],
  ] as const)(
    "follows the 1P player's branches when only %s hits the first note",
    async (_player, lane, sound, branches) => {
      const { blocks, options } = await playbackOf('MISS>0', tap(1000, lane), { battleMode: 'TWO-PLAYER' });
      expect(blocks).toMatchObject([{ branch: branches[0], secondPlayer: { branch: branches[1] } }]);
      for (const atMs of [500, 6000]) {
        const { audio } = await play({ condition: 'MISS>0', options, script: [seekTo(atMs, 3.2)] });
        expect(sounds(audio)).toEqual([EARLY_SOUND, sound]);
      }
    },
  );
});

test('a chart without #CONDITIONAL starts its background sounds before the keysounds, as before', async () => {
  const chart = parseChart(
    ['#PLAYER 1', '#BPM 240', '#WAV01 a.wav', '#WAV02 b.wav', '#00111:01', '#00101:02', '#00511:01'].join('\n'),
    'bms',
  );
  const { audio } = await observePlay({ driver: 'auto', chart, script: [seekTo(500, 1.5)] });
  expect(audio.filter((entry) => entry.includes('trigger-at')).map((entry) => entry.split(' ')[2])).toEqual([
    '01:02@1+0/1',
    '11:01@1+0/1',
  ]);
});

import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { simulateReplay, type BeMusicReplay, type ReplayRulesetResult } from '../../replay/index.ts';
import type { PlayerOptions } from '../engine-types.ts';
import { resolvePlayChart } from '../play-chart.ts';
import { command, observePlay, tap, type CharacterizationPlay, type ScriptStep } from './harness.ts';

/**
 * The background sounds of a `#CONDITIONAL` block whose time the audio reaches on the tick that takes its branch: at the
 * chart's start, and after a stall.
 */

interface ConditionalChart {
  readonly condition: string;
  /** The measure (and second) the block takes effect at. */
  readonly block?: number;
  readonly common?: readonly string[];
  readonly when: readonly string[];
  readonly fallback: readonly string[];
}

/** BPM 240: measure `n` starts at `n` s. */
function chartOf({ condition, block = 0, common = ['#00111:01'], when, fallback }: ConditionalChart) {
  const source = [
    '#BPM 240',
    '#RANK 3',
    '#TOTAL 300',
    ...['01', '02', '03', '04', '05'].map((key) => `#WAV${key} ${key}.wav`),
    ...common,
    `#CONDITIONAL ${block}`,
    `#WHEN ${condition}`,
    ...when,
    '#DEFAULT',
    ...fallback,
    '#ENDCONDITIONAL',
  ].join('\n');
  return resolvePlayChart(parseChart(source, 'bms'), { conditionalBranches: true });
}

type Play = Pick<CharacterizationPlay, 'driver' | 'script' | 'audio' | 'reportsKeyReleases'> & {
  readonly options?: PlayerOptions;
};

async function play(input: ConditionalChart, { options, ...rest }: Play) {
  const { chart, randomDraws, conditionalChart } = chartOf(input);
  const observed = await observePlay({
    chart,
    ...rest,
    options: { judgeRuleset: 'lr2', randomDraws, conditionalChart, ...options },
  });
  expect(observed.outcome).toBe('completed');
  return observed;
}

/** The background sounds queued, in order, each `<sample>@<measure>`. */
const backgroundSounds = (audio: readonly string[]): string[] =>
  audio.flatMap((entry) => {
    const [, name, event] = entry.split(' ');
    return /^(?:trigger|schedule)$/.test(name!) && event!.startsWith('01:')
      ? [event!.slice(3).replace(/\+0\/\d+$/, '')]
      : [];
  });

const withoutRuleset = ({ ruleset: _ruleset, ...figures }: ReplayRulesetResult) => figures;
const liveResult = (replay: BeMusicReplay) => withoutRuleset(replay.results!.native!);
const rejudged = (replay: BeMusicReplay) => withoutRuleset(simulateReplay(replay, { ruleset: 'lr2' }));

/** A condition a play with nothing judged fails, so it keeps `#DEFAULT`, and one it meets. */
const KEEPS_DEFAULT = 'MISS>0';
const TAKES_WHEN = 'MISS<1';
/** A block at 0 s, each branch with sounds at 0 s and 0.5 s. */
const OPENING = { when: ['#00001:0202'], fallback: ['#00001:0303'] };
const DEFAULT_SOUNDS = ['03@0', '03@0+1/2'];
const WHEN_SOUNDS = ['02@0', '02@0+1/2'];

const takeOver: ScriptStep = command(100, { kind: 'auto-play', enabled: true });
const PLAYS: ReadonlyArray<readonly [string, Play]> = [
  ['AUTO play', { driver: 'auto' }],
  ['a manual play', { driver: 'manual' }],
  ['a manual play from a terminal without key releases', { driver: 'manual', reportsKeyReleases: false }],
  // The lead-in takes the command, so AUTO has the lanes on the first tick.
  ['AUTO with the lanes of a manual play', { driver: 'manual', script: [takeOver], options: { leadInMs: 500 } }],
  ['a replay', { driver: 'manual', options: { replayInputs: [] } }],
  ['a two-player AUTO play', { driver: 'auto', options: { battleMode: 'TWO-PLAYER' } }],
  ['a two-player manual play', { driver: 'manual', options: { battleMode: 'TWO-PLAYER' } }],
];

describe.each(PLAYS)("%s sounds a block at the chart's start", (_name, input) => {
  test.each([
    ['#DEFAULT', KEEPS_DEFAULT, DEFAULT_SOUNDS],
    ['#WHEN', TAKES_WHEN, WHEN_SOUNDS],
  ])('by the branch taken: %s', async (_branch, condition, played) => {
    for (const audio of [
      {},
      { writeAheadMs: 50, schedulesAhead: true },
      { writeAheadMs: 400, schedulesAhead: true },
      { writeAheadMs: 50, chartStartDelayMs: 800 },
    ]) {
      const observed = await play({ condition, ...OPENING }, { ...input, audio });
      expect(backgroundSounds(observed.audio), JSON.stringify(audio)).toEqual(played);
    }
  });

  test('with a lead-in', async () => {
    const options = { ...input.options, leadInMs: 1500 };
    const observed = await play({ condition: TAKES_WHEN, ...OPENING }, { ...input, options });
    expect(backgroundSounds(observed.audio)).toEqual(WHEN_SOUNDS);
  });
});

test('the background sounds of a two-player play follow the branches of the 1P player', async () => {
  const chart = {
    condition: 'GAUGE>=100',
    common: ['#PLAYER 3', '#00111:01', '#00121:01'],
    ...OPENING,
  };
  const twoPlayers = (gauge: 'HARD' | 'GROOVE', gauge2P: 'HARD' | 'GROOVE'): Play => ({
    driver: 'manual',
    options: { battleMode: 'TWO-PLAYER', gauge, gauge2P },
  });
  expect(backgroundSounds((await play(chart, twoPlayers('HARD', 'GROOVE'))).audio)).toEqual(WHEN_SOUNDS);
  expect(backgroundSounds((await play(chart, twoPlayers('GROOVE', 'HARD'))).audio)).toEqual(DEFAULT_SOUNDS);
});

test("a volume change at the chart's start comes before the sounds of a block there", async () => {
  const { audio } = await play(
    { condition: TAKES_WHEN, common: ['#00111:01', '#00016:01', '#00097:80'], ...OPENING },
    { driver: 'manual', options: { autoScratch: true } },
  );
  const triggered = audio.flatMap((entry) => (/ trigger /.test(entry) ? [entry.split(' ')[2]!.slice(0, 5)] : []));
  expect(triggered.slice(0, 3).sort()).toEqual(['01:02', '16:01', '97:80']);
  expect(triggered[0]).toBe('97:80');
});

describe('a stall that runs over the time of a block', () => {
  // The audible clock moves a second at a time: from 2 s to 3 s, the block's time, and on to 4 s.
  const stalled = { quantumMs: 1000 };
  const later = { block: 3, when: ['#00301:02'], fallback: ['#00301:03'] };

  test.each(['auto', 'manual'] as const)('leaves its sounds to be played: %s', async (driver) => {
    for (const [condition, played] of [
      ['PGREAT>=100', ['03@3']],
      ['PGREAT<100', ['02@3']],
    ] as const) {
      const observed = await play({ condition, ...later }, { driver, audio: stalled });
      expect(backgroundSounds(observed.audio)).toEqual(played);
    }
  });

  test('counts the notes AUTO plays on the same tick, before the block', async () => {
    const chart = { condition: 'PGREAT>=2', common: ['#00111:01', '#00211:0000000000000001', '#00511:01'], ...later };
    const observed = await play(chart, { driver: 'auto', audio: stalled });
    expect(backgroundSounds(observed.audio)).toEqual(['02@3']);
  });

  test.each([
    // LR2's BAD window is 200 ms, so the note at 2.75 s is missed at 2.95 s and the one at 2.875 s at 3.075 s.
    ['a miss before the block counts', '#00211:0000000000000100', 0, ['02@3']],
    ['a miss after the block does not', '#00211:0000000000000001', 1, ['03@3']],
  ])('takes the branch by the values at its time: %s', async (_name, note, branch, played) => {
    const chart = { condition: 'MISS>0', common: [note, '#00511:01'], ...later };
    const smooth = await play(chart, { driver: 'manual' });
    const jumped = await play(chart, { driver: 'manual', audio: stalled });
    expect(backgroundSounds(smooth.audio)).toEqual(played);
    expect(backgroundSounds(jumped.audio)).toEqual(played);
    for (const { replay } of [smooth, jumped]) {
      expect(replay!.chart.conditionalBlocks![0]!.branch).toBe(branch);
      expect(rejudged(replay!)).toEqual(liveResult(replay!));
    }
  });
});

test('playback and re-judging agree with a live play that pressed a note at 0 s', async () => {
  // The press comes after the block took its branch, so it does not count in the condition.
  const chart = {
    condition: 'PGREAT>0',
    when: ['#00001:0202', '#00013:01'],
    fallback: ['#00001:0303', '#00011:01'],
  };
  const live = await play(chart, { driver: 'manual', script: [...tap(0, '11'), ...tap(1000, '11')] });
  const replay = live.replay!;
  expect(replay.chart.conditionalBlocks![0]!.branch).toBe(1);
  expect(replay.results!.native).toMatchObject({ judge: { pgreat: 2 } });
  expect(backgroundSounds(live.audio)).toEqual(DEFAULT_SOUNDS);
  expect(rejudged(replay)).toEqual(liveResult(replay));

  const playback = await play(chart, {
    driver: 'manual',
    options: {
      replayInputs: replay.inputs,
      replayInputSources: replay.play.inputSources,
      conditionalSelections: replay.chart.conditionalBlocks!.map((block) => block.branch),
    },
  });
  expect(backgroundSounds(playback.audio)).toEqual(DEFAULT_SOUNDS);
  expect(playback.summary).toMatchObject({ perfect: 2 });
});

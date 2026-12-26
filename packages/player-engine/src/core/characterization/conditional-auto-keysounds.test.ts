import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import type { PlayerOptions } from '../engine-types.ts';
import { resolvePlayChart } from '../play-chart.ts';
import { command, observePlay, type CharacterizationPlay } from './harness.ts';

/**
 * The keysounds AUTO sounds on a chart with `#CONDITIONAL` blocks: those of the notes in play. From a block's time on
 * they are the notes of the branch taken; before it, the `#DEFAULT` branch's.
 */

interface ConditionalChart {
  readonly condition: string;
  /** Header lines, and the notes outside the block. */
  readonly common?: readonly string[];
  /** The measure (and second) the block takes effect at. */
  readonly block?: number;
  readonly when: readonly string[];
  readonly fallback: readonly string[];
}

/** BPM 240: measure `n` starts at `n` s. */
function chartOf({ condition, common = ['#00111:01', '#00511:01'], block = 3, when, fallback }: ConditionalChart) {
  const source = [
    '#BPM 240',
    '#RANK 3',
    '#TOTAL 300',
    ...['01', '02', '03', '04', '05', '06', '07', '08'].map((key) => `#WAV${key} ${key}.wav`),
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

/** An AUTO play, or AUTO given the lanes of a manual play before its first tick. */
type Player = 'AUTO play' | 'AUTO with the lanes of a manual play';
const PLAYERS: readonly Player[] = ['AUTO play', 'AUTO with the lanes of a manual play'];

/** Plays the chart, and returns the keysounds in the order they were queued, each `<channel>:<sample>@<measure>`. */
async function keysoundsOf(
  input: ConditionalChart,
  player: Player = 'AUTO play',
  options: PlayerOptions = {},
  audio?: CharacterizationPlay['audio'],
): Promise<string[]> {
  const { chart, randomDraws, conditionalChart } = chartOf(input);
  const observed = await observePlay({
    chart,
    ...(player === 'AUTO play'
      ? { driver: 'auto' }
      : { driver: 'manual', script: [command(100, { kind: 'auto-play', enabled: true })] }),
    // The lead-in takes the command, so AUTO has the lanes on the first tick.
    options: { judgeRuleset: 'lr2', leadInMs: 500, randomDraws, conditionalChart, ...options },
    ...(audio !== undefined ? { audio } : {}),
  });
  expect(observed.outcome).toBe('completed');
  return observed.audio.flatMap((entry) => {
    const [, name, event] = entry.split(' ');
    return /^(?:trigger|trigger-at|schedule)$/.test(name!) && !event!.startsWith('01:')
      ? [event!.replace(/\+0\/\d+$/, '')]
      : [];
  });
}

/** A condition AUTO play fails, so it keeps `#DEFAULT`, and one it meets. */
const KEEPS_DEFAULT = 'MISS>0';
const TAKES_WHEN = 'MISS<1';

describe.each(PLAYERS)('%s', (player) => {
  test('sounds the notes of the branch taken, and before its time those of #DEFAULT', async () => {
    const notes = { when: ['#00213:02', '#00313:04'], fallback: ['#00211:03', '#00311:05'] };
    expect(await keysoundsOf({ condition: KEEPS_DEFAULT, ...notes }, player)).toEqual([
      '11:01@1',
      '11:03@2',
      '11:05@3',
      '11:01@5',
    ]);
    expect(await keysoundsOf({ condition: TAKES_WHEN, ...notes }, player)).toEqual([
      '11:01@1',
      '11:03@2',
      '13:04@3',
      '11:01@5',
    ]);
  });

  test("sounds a long note's end with its note: by the note's branch, and by when the note starts", async () => {
    // Long notes from 2.5 s to 3.5 s, across the block's time, and from 4 s to 4.5 s, each with its own end sound.
    const longNotes = {
      common: ['#CNOBJ ZZ', '#00111:01'],
      when: ['#00213:0002', '#00313:00ZZ', '#00313:0006', '#00413:02ZZ', '#00413:0006'],
      fallback: ['#00211:0003', '#00311:00ZZ', '#00311:0007', '#00411:03ZZ', '#00411:0007'],
    };
    const acrossTheBlock = ['11:01@1', '11:03@2+1/2', '11:07@3+1/2'];
    expect(await keysoundsOf({ condition: KEEPS_DEFAULT, ...longNotes }, player)).toEqual([
      ...acrossTheBlock,
      '11:03@4',
      '11:07@4+1/2',
    ]);
    expect(await keysoundsOf({ condition: TAKES_WHEN, ...longNotes }, player)).toEqual([
      ...acrossTheBlock,
      '13:02@4',
      '13:06@4+1/2',
    ]);
  });

  test('sounds the notes inside a FREE ZONE by their branch', async () => {
    // Each branch has a zone of one beat from 3 s, with two scratch notes in it.
    const zones = {
      when: ['#003SF:01', '#00316:0200000000000000', '#00316:0002000000000000'],
      fallback: ['#003SF:01', '#00316:0300000000000000', '#00316:0003000000000000'],
    };
    expect(await keysoundsOf({ condition: KEEPS_DEFAULT, ...zones }, player)).toEqual([
      '11:01@1',
      '16:03@3',
      '16:03@3+1/8',
      '11:01@5',
    ]);
    expect(await keysoundsOf({ condition: TAKES_WHEN, ...zones }, player)).toEqual([
      '11:01@1',
      '16:02@3',
      '16:02@3+1/8',
      '11:01@5',
    ]);
  });

  test.each([0, 50, 400])('takes the block before its keysounds are queued %d ms ahead', async (writeAheadMs) => {
    const audio = { writeAheadMs, schedulesAhead: true };
    const later = { when: ['#00313:04'], fallback: ['#00311:05'] };
    expect(await keysoundsOf({ condition: KEEPS_DEFAULT, ...later }, player, {}, audio)).toEqual([
      '11:01@1',
      '11:05@3',
      '11:01@5',
    ]);
    expect(await keysoundsOf({ condition: TAKES_WHEN, ...later }, player, {}, audio)).toEqual([
      '11:01@1',
      '13:04@3',
      '11:01@5',
    ]);
    // A block at the chart's start is due on the first tick.
    const opening = { block: 0, when: ['#00013:0404'], fallback: ['#00011:0505'] };
    expect(await keysoundsOf({ condition: KEEPS_DEFAULT, ...opening }, player, {}, audio)).toEqual([
      '11:05@0',
      '11:05@0+1/2',
      '11:01@1',
      '11:01@5',
    ]);
    expect(await keysoundsOf({ condition: TAKES_WHEN, ...opening }, player, {}, audio)).toEqual([
      '13:04@0',
      '13:04@0+1/2',
      '11:01@1',
      '11:01@5',
    ]);
  });
});

test.each([
  ['1P', ['#00111:0101', '#00121:01'], ['13:04@3', '21:05@3']],
  ['2P', ['#00111:01', '#00121:0101'], ['11:05@3', '23:04@3']],
])('each side of a two-player AUTO play sounds its own branches: %s has the combo', async (_player, common, played) => {
  const sounds = await keysoundsOf(
    {
      condition: 'COMBO>=2',
      common: ['#PLAYER 3', ...common],
      when: ['#00313:04', '#00323:04'],
      fallback: ['#00311:05', '#00321:05'],
    },
    'AUTO play',
    { battleMode: 'TWO-PLAYER' },
  );
  expect(sounds.filter((sound) => sound.endsWith('@3')).sort()).toEqual(played);
});

test('the trace of a play without a UI lists only the keysounds of the branch taken', async () => {
  const { chart, randomDraws, conditionalChart } = chartOf({
    condition: TAKES_WHEN,
    when: ['#00313:04'],
    fallback: ['#00311:05'],
  });
  const { output } = await observePlay({
    driver: 'auto',
    chart,
    ui: false,
    options: { judgeRuleset: 'lr2', randomDraws, conditionalChart },
  });
  const traced = output.filter((line) => line.includes('auto-note'));
  expect(traced.some((line) => line.includes('04.wav'))).toBe(true);
  expect(traced.some((line) => line.includes('05.wav'))).toBe(false);
});

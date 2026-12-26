import { parseBMS } from '@be-music/chart-parser/core';
import { describe, expect, test } from 'vite-plus/test';
import { expectSameAudioCalls, readAudioCalls, writeOutBranches } from './characterization/conditional.ts';
import { command, observePlay, tap, type CharacterizationPlay } from './characterization/harness.ts';
import type { PlayerOptions } from './engine-types.ts';
import { resolvePlayChart } from './play-chart.ts';
import type { PlayPractice } from './practice.ts';

/*
 * The volume changes (`97` / `98`) of a chart with `#CONDITIONAL` blocks: a play applies those of the branches it takes,
 * on their clock, as the chart written out with those branches does. At BPM 240 a measure lasts one second.
 */

const HEADER = [
  '#BPM 240',
  '#BPM01 120',
  '#BPM02 -240',
  '#STOP01 96',
  '#RANK 3',
  ...['01', '02', '03'].map((key) => `#WAV${key} ${key}.wav`),
];

async function play(lines: readonly string[], request: Omit<CharacterizationPlay, 'chart'>) {
  const { chart, conditionalChart } = resolvePlayChart(parseBMS([...HEADER, ...lines].join('\n')), {
    conditionalBranches: true,
  });
  const observed = await observePlay({
    ...request,
    chart,
    options: {
      judgeRuleset: 'lr2',
      ...request.options,
      ...(conditionalChart !== undefined ? { conditionalChart } : {}),
    } satisfies PlayerOptions,
  });
  expect(observed.outcome).toBe('completed');
  return observed;
}

/** Each sound of a play with the BGM and key volume it starts at, in time order. */
function readSoundLevels(audio: readonly string[]): string[] {
  let levels: Record<string, string> = {};
  const sounds: string[] = [];
  for (const entry of audio) {
    const [, kind, event] = entry.split(' ');
    const [channel, value] = (event ?? '').split(/[:@]/);
    if (kind === 'seek') levels = {};
    else if (channel === '97' || channel === '98') levels[channel] = value!;
    else if (value !== undefined) sounds.push(`${event} bgm=${levels['97'] ?? 'FF'} key=${levels['98'] ?? 'FF'}`);
  }
  return sounds.sort();
}

/** Both branches change both volumes at the block and behind it, over sounds at the same places. */
const BRANCHES = [
  '#00101:01',
  '#00111:01',
  '#00197:C0',
  '#CONDITIONAL 2',
  '#WHEN COMBO>=1',
  '#00297:40',
  '#00298:41',
  '#00201:02',
  '#00211:02',
  '#00397:0050',
  '#DEFAULT',
  '#00297:80',
  '#00298:81',
  '#00201:03',
  '#00211:03',
  '#00397:0090',
  '#ENDCONDITIONAL',
  '#00301:01010101',
  '#00311:01',
  '#00498:70',
  '#00401:01',
  '#00411:01',
];
/** A branch taken moves the changes behind it along with the sounds. */
const TEMPO = [
  '#00111:01',
  '#CONDITIONAL 2',
  '#WHEN COMBO>=1',
  '#00208:01',
  '#00397:40',
  '#DEFAULT',
  '#00397:80',
  '#ENDCONDITIONAL',
  '#00201:01010101',
  '#00297:00A0',
  '#00301:01',
  '#00498:70',
  '#00411:01',
  '#00401:01',
];
/** The second block's clock is the same whichever branch the first takes. */
const MEETING_TEMPOS = [
  '#CONDITIONAL 1',
  '#WHEN AUTO>=0',
  '#00109:01',
  '#DEFAULT',
  '#00209:01',
  '#ENDCONDITIONAL',
  '#00197:00A0',
  '#00101:01010101',
  '#00111:01',
  '#CONDITIONAL 3',
  '#WHEN COMBO>=1',
  '#00397:40',
  '#DEFAULT',
  '#00397:80',
  '#ENDCONDITIONAL',
  '#00301:01',
  '#00311:01',
];
const NESTED = [
  '#00111:01',
  '#CONDITIONAL 2',
  '#WHEN COMBO>=1',
  '#00297:40',
  '#CONDITIONAL 3',
  '#WHEN COMBO>=1',
  '#00397:50',
  '#DEFAULT',
  '#00397:60',
  '#ENDCONDITIONAL',
  '#DEFAULT',
  '#00297:80',
  '#ENDCONDITIONAL',
  '#00201:01',
  '#00301:01',
  '#00401:01',
];

describe.each(['auto', 'manual'] as const)('the volume changes of %s play', (driver) => {
  test.each([
    ['the branch taken', BRANCHES, [0], 1],
    ['the #DEFAULT branch', BRANCHES, [1], 0],
    ['a branch with a tempo of its own', TEMPO, [0], 1],
    ['the #DEFAULT branch, on the chart tempo', TEMPO, [1], 0],
  ] as const)('are those of %s', async (_name, lines, picks, combo) => {
    // AUTO always has the combo the condition asks for: the branches are given, as a replay gives them.
    const script = driver === 'manual' && combo > 0 ? tap(1000, '11') : [];
    const options = driver === 'auto' ? { conditionalSelections: picks } : {};
    for (const audio of [{ writeAheadMs: 0 }, { writeAheadMs: 50, schedulesAhead: true }]) {
      const played = await play(lines, { driver, script, options, audio });
      const written = await play(writeOutBranches(lines, picks), { driver, script, audio });
      expectSameAudioCalls(
        readAudioCalls(played.audio, /^9[78]/),
        readAudioCalls(written.audio, /^9[78]/),
        audio.writeAheadMs,
      );
      expect(readSoundLevels(played.audio)).toEqual(readSoundLevels(written.audio));
      expect(Math.abs(played.endedAtMs - written.endedAtMs)).toBeLessThanOrEqual(17);
    }
  });

  test.each([
    [MEETING_TEMPOS, [0, 0]],
    [MEETING_TEMPOS, [0, 1]],
    [MEETING_TEMPOS, [1, 0]],
    [MEETING_TEMPOS, [1, 1]],
    [NESTED, [0, 0]],
    [NESTED, [0, 1]],
    [NESTED, [1, 0]],
  ])('follow several blocks (%#)', async (lines, picks) => {
    const nested = lines === NESTED;
    const written =
      nested && picks[0] === 0
        ? NESTED.filter((line) => !line.startsWith('#00297:80') && !line.startsWith(`#00397:${picks[1] ? 50 : 60}`))
        : nested
          ? NESTED.filter((line) => !/^#00(297:40|397:)/.test(line))
          : writeOutBranches(lines, picks);
    const played = await play(lines, { driver, options: { conditionalSelections: picks } });
    const expected = await play(
      written.filter((line) => !/^#(CONDITIONAL|WHEN|DEFAULT|ENDCONDITIONAL)/.test(line)),
      { driver },
    );
    expectSameAudioCalls(readAudioCalls(played.audio, /^9[78]/), readAudioCalls(expected.audio, /^9[78]/));
    expect(readSoundLevels(played.audio)).toEqual(readSoundLevels(expected.audio));
  });

  test.each([
    ['back', 4500],
    ['ahead', 1500],
  ])('stand as in a play up to there after a seek %s', async (_name, atMs) => {
    for (const [lines, picks] of [
      [BRANCHES, [0]],
      [BRANCHES, [1]],
      [TEMPO, [0]],
      [NESTED, [0, 1]],
    ] as const)
      for (const seconds of [2, 2.6, 3.2]) {
        const script = [command(atMs, { kind: 'seek', seconds })];
        const options = { conditionalSelections: picks };
        const played = await play(lines, { driver, script, options });
        const written =
          lines === NESTED
            ? ['#00111:01', '#00297:40', '#00397:60', '#00201:01', '#00301:01', '#00401:01']
            : writeOutBranches(lines, picks);
        expect(readSoundLevels(played.audio)).toEqual(readSoundLevels((await play(written, { driver, script })).audio));
      }
  });
});

test('a reversal stops the volume changes behind it only in the branch that has it', async () => {
  const lines = [
    '#00111:01',
    '#CONDITIONAL 2',
    '#WHEN COMBO>=9',
    '#00308:02',
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#00397:0040',
    '#00401:01',
  ];
  const { chart, conditionalChart } = resolvePlayChart(parseBMS([...HEADER, ...lines].join('\n')), {
    conditionalBranches: true,
  });
  for (const [branch, volumes] of [
    [1, 1],
    [0, 0],
  ] as const) {
    // A reversed play waits for the player to leave it.
    const { audio } = await observePlay({
      driver: 'manual',
      chart,
      options: { judgeRuleset: 'lr2', conditionalChart, conditionalSelections: [branch] },
      script: [command(6000, { kind: 'interrupt', reason: 'escape' })],
    });
    expect(readAudioCalls(audio, /^97/)).toHaveLength(volumes);
  }
});

test('the volume changes of a two-player play follow the 1P player', async () => {
  const lines = ['#PLAYER 3', '#00121:01', ...BRANCHES];
  for (const [lane, value] of [
    ['11', '40'],
    ['21', '80'],
  ] as const) {
    const { audio, replay } = await play(lines, {
      driver: 'manual',
      script: tap(1000, lane),
      options: { battleMode: 'TWO-PLAYER' },
    });
    const [block] = replay!.chart.conditionalBlocks!;
    expect([block!.branch, block!.secondPlayer!.branch]).toEqual(lane === '11' ? [0, 1] : [1, 0]);
    const calls = readAudioCalls(audio, /^97/).map(([, call]) => call);
    expect(calls).toEqual(['trigger 97:C0@1+0/1', `trigger 97:${value}@2+0/1`, expect.stringMatching(/97:[59]0@3/)]);
  }
});

test('a looping PRACTICE play applies them again on each round', async () => {
  const practice = { startMs: 3000, endMs: 4000, gauge: 'GROOVE', startGauge: 20, loop: true } satisfies PlayPractice;
  const levels = async (lines: readonly string[], options: PlayerOptions) => {
    const { chart, conditionalChart } = resolvePlayChart(parseBMS([...HEADER, ...lines].join('\n')), {
      conditionalBranches: true,
    });
    const { audio } = await observePlay({
      driver: 'manual',
      chart,
      options: { judgeRuleset: 'lr2', practice, ...options, ...(conditionalChart ? { conditionalChart } : {}) },
      script: [command(12_000, { kind: 'interrupt', reason: 'escape' })],
    });
    return readSoundLevels(audio);
  };
  const played = await levels(BRANCHES, { conditionalSelections: [0] });
  expect(played.filter((sound) => sound === '01:02@2+0/1 bgm=40 key=41').length).toBeGreaterThan(1);
  expect(played).toEqual(await levels(writeOutBranches(BRANCHES, [0]), {}));
});

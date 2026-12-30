import { parseBMS } from '@be-music/chart-parser/core';
import { describe, expect, test } from 'vite-plus/test';
import { expectSameAudioCalls, readAudioCalls, writeOutBranches } from './characterization/conditional.ts';
import { observePlay, tap } from './characterization/harness.ts';
import { resolvePlayChart } from './play-chart.ts';

/*
 * The keysound of a press that judges no note, on a chart with `#CONDITIONAL` blocks: that of the last note on the lane
 * as it is played, never of a note only another branch has. At BPM 240 a measure lasts one second.
 */

const RULESETS = ['lr2', 'beatoraja', 'dx', 'plugout'] as const;
const HEADER = ['#BPM 240', '#RANK 3', '#WAV01 a.wav', '#WAV02 b.wav', '#WAV03 c.wav'];

async function playSounds(lines: readonly string[], judgeRuleset: (typeof RULESETS)[number]) {
  const { chart, conditionalChart } = resolvePlayChart(parseBMS([...HEADER, ...lines].join('\n')), {
    conditionalBranches: true,
  });
  const { audio, summary } = await observePlay({
    driver: 'manual',
    chart,
    options: { judgeRuleset, ...(conditionalChart !== undefined ? { conditionalChart } : {}) },
    script: [...tap(1000, '11'), ...tap(3300, '11'), ...tap(5000, '11')],
  });
  return { calls: readAudioCalls(audio), summary };
}

/** Notes at 1 s and 5 s on key 1, and a block at 2 s between them. */
const chartWith = (condition: string, when: readonly string[], otherwise: readonly string[]) => [
  '#00111:01',
  '#CONDITIONAL 2',
  `#WHEN ${condition}`,
  ...when,
  '#DEFAULT',
  ...otherwise,
  '#ENDCONDITIONAL',
  '#00511:01',
];

describe.each(RULESETS)('a press on no note under %s', (ruleset) => {
  test.each([
    ['the #DEFAULT note replaced by the branch taken', 'COMBO>=0', ['#00313:02'], ['#00311:03'], 0],
    ['a note of the branch not taken', 'COMBO>=9', ['#00311:02'], ['#00313:03'], 1],
    ['an invisible note of the branch not taken', 'COMBO>=9', ['#00331:02'], [], 1],
    ['the #DEFAULT invisible note replaced by the branch taken', 'COMBO>=0', ['#00313:02'], ['#00331:03'], 0],
  ] as const)('does not sound %s', async (_name, condition, when, otherwise, taken) => {
    const lines = chartWith(condition, when, otherwise);
    const played = await playSounds(lines, ruleset);
    const written = await playSounds(writeOutBranches(lines, [taken]), ruleset);
    // The press at 3.3 s plays the note of 1 s again.
    expect(played.calls.filter(([atMs]) => atMs >= 3000 && atMs < 4000).map(([, call]) => call)).toEqual([
      'trigger 11:01@1+0/1',
    ]);
    expectSameAudioCalls(played.calls, written.calls);
    expect(played.summary).toMatchObject({
      perfect: written.summary!.perfect,
      poor: written.summary!.poor,
      emptyPoor: written.summary!.emptyPoor,
    });
  });

  test('sounds an invisible note of the branch taken', async () => {
    const lines = chartWith('COMBO>=0', ['#00331:02'], ['#00331:03']);
    const played = await playSounds(lines, ruleset);
    expect(played.calls.map(([, call]) => call)).toContain('trigger 31:02@3+0/1');
    expectSameAudioCalls(played.calls, (await playSounds(writeOutBranches(lines, [0]), ruleset)).calls);
  });
});

describe('a press on no note of a plugout lane whose sound is a note ahead', () => {
  const block = (condition: string, when: readonly string[], otherwise: readonly string[]) => [
    '#CONDITIONAL 2',
    `#WHEN ${condition}`,
    ...when,
    '#DEFAULT',
    ...otherwise,
    '#ENDCONDITIONAL',
  ];
  const LONG = ['#LNTYPE 1', '#00151:0101'];
  test.each([
    // The lane starts on its first note.
    ['its first note', ['#00511:01', ...block('COMBO>=9', ['#00311:02'], [])], 1, '11:01@5+0/1'],
    // A long note let go leaves the lane on the note after it, or on itself as the last one.
    ['the note after a long note', [...LONG, ...block('COMBO>=0', ['#00411:02'], ['#00311:03'])], 0, '11:02@4+0/1'],
    ['the last note of the lane', [...LONG, ...block('COMBO>=9', ['#00311:02'], [])], 1, '51:01@1+0/2'],
  ] as const)('is of a note in play: %s', async (_name, lines, taken, sound) => {
    const play = async (source: readonly string[]) => {
      const { chart, conditionalChart } = resolvePlayChart(parseBMS([...HEADER, ...source].join('\n')), {
        conditionalBranches: true,
      });
      const { audio } = await observePlay({
        driver: 'manual',
        chart,
        options: { judgeRuleset: 'plugout', conditionalChart },
        script: [...tap(1000, '11', 500), ...tap(2200, '11')],
      });
      return readAudioCalls(audio);
    };
    const calls = await play(lines);
    expect(calls.at(-1)![1]).toBe(`trigger ${sound}`);
    expectSameAudioCalls(calls, await play(writeOutBranches(lines, [taken])));
  });
});

test('a press that waits for a block sounds the note the block can still bring in, and none of a block behind it', async () => {
  const lines = [
    ...chartWith('COMBO>=9', ['#00311:02'], []),
    '#CONDITIONAL 4',
    '#WHEN COMBO>=0',
    '#00411:03',
    '#DEFAULT',
    '#ENDCONDITIONAL',
  ];
  const { chart, conditionalChart } = resolvePlayChart(parseBMS([...HEADER, ...lines].join('\n')), {
    conditionalBranches: true,
  });
  const play = async (atMs: number) => {
    const { audio } = await observePlay({
      driver: 'manual',
      chart,
      options: { judgeRuleset: 'lr2', conditionalChart },
      script: [...tap(1000, '11'), ...tap(atMs, '11', 5)],
    });
    return readAudioCalls(audio).at(-1)![1];
  };
  // Just before the second block: its note at 4 s, which the press then hits.
  expect(await play(3985)).toBe('trigger 11:03@4+0/1');
  // Well before it: the note of 1 s, not the one the first block left out at 3 s.
  expect(await play(3300)).toBe('trigger 11:01@1+0/1');
});

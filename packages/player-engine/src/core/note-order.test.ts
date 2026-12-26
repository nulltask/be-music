import { describe, expect, test } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser/core';
import type { BeMusicEvent } from '@be-music/chart-source';
import type { TimedPlayableNote } from '../playable-notes.ts';
import { playConditional } from './characterization/conditional.ts';
import { observePlay, tap } from './characterization/harness.ts';
import { compareJudgedNotes, inBeatOrder } from './note-order.ts';
import { resolvePlayChart } from './play-chart.ts';

/*
 * A `#CONDITIONAL` branch at another tempo moves the notes after it, so the time order the judge walks and the beat
 * order the playfield draws in part. At BPM 240 a measure lasts one second.
 */

const RULESETS = ['lr2', 'beatoraja'] as const;
/** A measure divided in 32 with one object, the one at `index`. */
const at32nd = (index: number): string => '00'.repeat(index) + '01' + '00'.repeat(31 - index);

function event(channel: string): BeMusicEvent {
  return { measure: 0, channel, position: [0, 1], value: '01' };
}

function note(channel: string, seconds: number, endSeconds?: number): TimedPlayableNote {
  return {
    event: event(channel),
    channel,
    beat: seconds,
    seconds,
    judged: false,
    ...(endSeconds !== undefined ? { endSeconds, endBeat: endSeconds } : {}),
  };
}

test('orders notes at one instant as a replay lists them: by lane, a long note before a tap', () => {
  const tapped = note('11', 1);
  const long = note('11', 1, 2);
  const other = note('12', 1);
  const early = note('19', 0.5);
  expect([other, tapped, long, early].sort(compareJudgedNotes)).toEqual([early, long, tapped, other]);
});

test('puts notes in beat order, and keeps a list that already is', () => {
  const ordered = [note('11', 1), note('12', 2)];
  expect(inBeatOrder(ordered)).toBe(ordered);
  const swapped = [ordered[1]!, ordered[0]!];
  expect(inBeatOrder(swapped)).toEqual(ordered);
  expect(swapped[0]!.channel).toBe('12');
});

describe.each(RULESETS)('a branch at another tempo under %s', (judgeRuleset) => {
  // The shared note of measure 3 is hit before the block is reached and keeps its second, 3.0625 s. The branch at 60 BPM
  // brings a note a 32nd before it, at 3.125 s, and moves the notes after them to 7 s and later.
  const slower = (condition: string) => [
    '#BPM01 60',
    '#00211:01',
    '#CONDITIONAL 3',
    '#WHEN COMBO>=0',
    '#00308:01',
    `#00311:${at32nd(1)}`,
    '#DEFAULT',
    '#ENDCONDITIONAL',
    `#00312:${at32nd(2)}`,
    '#00413:01',
    '#CONDITIONAL 5',
    `#WHEN ${condition}`,
    '#00513:01',
    '#DEFAULT',
    '#00514:01',
    '#ENDCONDITIONAL',
    '#00613:01',
  ];

  test('counts a miss when it happens, for the next block to see', async () => {
    const { replay, judges } = await playConditional({
      lines: slower('MISS>=1'),
      script: [...tap(2000, '11'), ...tap(2990, '12'), ...tap(7000, '13')],
      judgeRuleset,
    });
    expect(replay.chart.conditionalBlocks?.map((block) => block.branch)).toEqual([0, 0]);
    // The branch's own note goes by at 3.125 s.
    const miss = judges.find((line) => line.includes('POOR'));
    expect(Number.parseFloat(miss!)).toBeLessThan(3600);
  });

  test('judges every note after it', async () => {
    const { counts } = await playConditional({
      lines: slower('MISS>=99'),
      script: [
        ...tap(2000, '11'),
        ...tap(2990, '12'),
        ...tap(3125, '11'),
        ...tap(7000, '13'),
        ...tap(11000, '14'),
        ...tap(15000, '13'),
      ],
      judgeRuleset,
    });
    expect(counts).toMatchObject({ pgreat: 5, bad: 0, poor: 0, emptyPoor: 0 });
  });

  test('hits the long note of the branch where it lies on a shared tap, as re-judging does', async () => {
    const lines = ['#LNTYPE 1', '#00111:01', '#00311:01', '#CONDITIONAL 3', '#WHEN COMBO>=0'];
    await playConditional({
      lines: [...lines, '#00351:01000100', '#DEFAULT', '#ENDCONDITIONAL', '#00512:01'],
      script: [...tap(1000, '11'), ...tap(3010, '11')],
      judgeRuleset,
    });
  });
});

describe.each([
  ['slower, taken', '60', 0],
  ['faster, taken', '480', 0],
  ['slower, not taken', '60', 9999],
  ['faster, not taken', '480', 9999],
])('a branch %s', (_name, bpm, combo) => {
  test('leaves the notes, mines and invisible notes a frame draws in beat order', async () => {
    const shared = [3, 4, 5].flatMap((measure) =>
      [`11:0101`, `12:01`, `31:0101`, `D3:0101`].map((data) => `#00${measure}${data}`),
    );
    const source = parseBMS(
      [
        '#BPM 240',
        `#BPM01 ${bpm}`,
        '#WAV01 a.wav',
        '#00111:01',
        '#CONDITIONAL 2',
        `#WHEN COMBO>=${combo}`,
        '#00208:01',
        ...shared.map((line) => line.replace('0101', '0001')),
        '#DEFAULT',
        '#ENDCONDITIONAL',
        ...shared,
      ].join('\n'),
    );
    const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
    const unordered = new Set<string>();
    let frames = 0;
    await observePlay({
      driver: 'auto',
      chart,
      options: { conditionalChart },
      onFrame: (frame) => {
        frames += 1;
        for (const list of ['notes', 'landmineNotes', 'invisibleNotes'] as const) {
          const beats = (frame[list] ?? []).map(({ beat }) => beat);
          if (beats.some((beat, index) => index > 0 && beat < beats[index - 1]!)) unordered.add(list);
        }
      },
    });
    expect(frames).toBeGreaterThan(0);
    expect([...unordered]).toEqual([]);
  });
});

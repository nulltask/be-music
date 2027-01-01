import { describe, expect, test } from 'vite-plus/test';
import {
  comparePlayedNotes,
  compareReplayNotes,
  diffArrangedNotes,
  keepReplayNotes,
  resolveReplayArrangedNotes,
} from './arranged-notes.ts';
import type { ReplayChart, ReplayNote } from './format.ts';

function note(channel: string, timeUs: number, rest: Partial<ReplayNote> = {}): ReplayNote {
  return { channel, type: 'normal', timeUs, ...rest };
}

describe('arranged notes', () => {
  test('are the notes themselves where no branch changed any', () => {
    const notes = [note('11', 1_000_000)];
    expect(resolveReplayArrangedNotes({ notes })).toBe(notes);
    expect(diffArrangedNotes(notes, [{ timeUs: 1_000_000, type: 'normal', channel: '11' }])).toEqual({
      removed: [],
      added: [],
    });
  });

  test('come back from what a branch changed: moved, replaced, left out and brought in', () => {
    const notes = [
      note('11', 1_000_000),
      note('12', 2_000_000, { movedAtUs: 1_500_000 }),
      note('13', 3_000_000),
      note('14', 4_000_000, { conditional: { block: 0, branch: 1 } }),
    ];
    const arranged = [note('11', 1_000_000), note('12', 2_500_000), note('13', 3_000_000, { type: 'mine' })];
    const change = diffArrangedNotes(notes, arranged);
    expect(change).toEqual({ removed: [1, 2, 3], added: [arranged[1], arranged[2]] });
    expect(resolveReplayArrangedNotes({ notes, arrangedNotes: change })).toEqual(arranged);
  });

  test('count each of several equal notes', () => {
    const same = note('11', 1_000_000);
    expect(diffArrangedNotes([same, { ...same }], [same])).toEqual({ removed: [1], added: [] });
    expect(diffArrangedNotes([same], [same, { ...same }])).toEqual({ removed: [], added: [same] });
  });

  test('come back in the order they were laid out where they start together on one lane', () => {
    const zone = (endTimeUs: number, branch: number): ReplayNote =>
      note('17', 1_000_000, { type: 'freezone', zone: true, endTimeUs, conditional: { block: 0, branch } });
    const arranged = [zone(3_000_000, 1), zone(2_000_000, 0), note('18', 1_000_000)];
    const notes = [zone(2_000_000, 0), note('18', 1_000_000)];
    const change = diffArrangedNotes(notes, arranged);
    expect(change).toEqual({ removed: [0], added: [arranged[0], arranged[1]] });
    expect(resolveReplayArrangedNotes({ notes, arrangedNotes: change })).toEqual(arranged);
    // Already in order: only what is missing is added.
    expect(diffArrangedNotes([arranged[0]!, arranged[2]!], arranged)).toEqual({ removed: [], added: [arranged[1]] });
  });

  test('stay with the notes of one side of a two-player chart', () => {
    const arranged = [note('11', 1_000_000), note('12', 2_500_000), note('21', 2_600_000)];
    const notes = [note('11', 1_000_000), note('21', 2_000_000), note('12', 2_100_000)];
    const chart = { notes, arrangedNotes: diffArrangedNotes(notes, arranged) } as ReplayChart;
    const own = keepReplayNotes(chart, ({ channel }) => channel.startsWith('1'));
    expect(own.notes).toEqual([notes[0], notes[2]]);
    expect(resolveReplayArrangedNotes(own)).toEqual([arranged[0], arranged[1]]);
  });
});

test('a replay lists a tap and a long note of one cell as they were judged, or the long note first with blocks', () => {
  const tap = note('11', 1_000_000);
  const long = note('11', 1_000_000, { type: 'long', endTimeUs: 2_000_000 });
  const mine = note('11', 1_000_000, { type: 'mine' });
  const others = [note('12', 1_000_000), note('19', 500_000)];
  const [early, other] = [others[1]!, others[0]!];
  expect([...others, mine, tap, long].sort(comparePlayedNotes)).toEqual([early, tap, long, mine, other]);
  expect([...others, mine, long, tap].sort(comparePlayedNotes)).toEqual([early, long, tap, mine, other]);
  expect([...others, mine, tap, long].sort(compareReplayNotes)).toEqual([early, long, mine, tap, other]);
});

import { parseChart } from '@be-music/chart-parser';
import { resolveChart } from '@be-music/chart-model';
import { describe, expect, test } from 'vite-plus/test';
import { addLongNotes, removeLongNoteTails, type LongNotePlacement } from './long-note-modifier.ts';
import { toTimedPlayableNote, type TimedPlayableNote } from '../playable-notes.ts';

function note(channel: string, longNoteMode?: 1 | 2 | 3): TimedPlayableNote {
  return {
    event: { channel, measure: 1, position: [0, 1], value: '01' } as TimedPlayableNote['event'],
    channel,
    beat: 4,
    seconds: 2,
    endBeat: 8,
    endSeconds: 4,
    longNoteMode,
    judged: false,
  };
}

test('OFF preserves all long-note modes', () => {
  const notes = [note('11', 1), note('12', 2), note('16', 3)];
  const before = structuredClone(notes);
  expect(removeLongNoteTails(notes, 'OFF', 1)).toBe(0);
  expect(notes).toEqual(before);
});

test('LEGACY removes charge-note and scratch tails but retains ordinary LN', () => {
  const notes = [note('11', 1), note('12', 2), note('16', 2), note('26', 3)];
  const event = notes[2]!.event;
  expect(removeLongNoteTails(notes, 'LEGACY', 1)).toBe(2);
  expect(notes[0]!.endSeconds).toBe(4);
  expect(notes[3]!.endSeconds).toBe(4);
  for (const value of notes.slice(1, 3)) {
    expect(value.endSeconds).toBeUndefined();
    expect(value.endBeat).toBeUndefined();
    expect(value.longNoteMode).toBeUndefined();
    expect(value.seconds).toBe(2);
  }
  expect(notes[2]!.event).toBe(event);
  expect(notes.map((value) => value.channel)).toEqual(['11', '12', '16', '26']);
});

test('REMOVE and LEGACY leave FREE ZONEs, which are no long notes', () => {
  const notes = [
    { ...note('17', 2), freeZone: true as const },
    { ...note('17', 2), judgedZone: true as const },
  ];
  const before = structuredClone(notes);
  expect(removeLongNoteTails(notes, 'REMOVE', 1)).toBe(0);
  expect(removeLongNoteTails(notes, 'LEGACY', 2)).toBe(0);
  expect(notes).toEqual(before);
});

test('LN REMOVE handles all modes and chart fallback without changing taps', () => {
  const tap = note('13');
  delete tap.endSeconds;
  delete tap.endBeat;
  const notes = [note('11', 1), note('12', 2), note('16', 3), note('26'), tap];
  expect(removeLongNoteTails(notes, 'REMOVE', 1)).toBe(4);
  expect(notes.every((value) => value.endSeconds === undefined)).toBe(true);
  expect(removeLongNoteTails(notes, 'REMOVE', 1)).toBe(0);
  expect(removeLongNoteTails([note('16')], 'LEGACY', 2)).toBe(1);
  expect(removeLongNoteTails([note('16')], 'LEGACY', 1)).toBe(0);
});

describe('recorded long-note additions', () => {
  // Rows at 0 s, 1 s and 2 s.
  const resolved = resolveChart(parseChart('#BPM 120\n#00011:01\n#00012:01\n#00013:0101\n#00118:01', 'bms'), {
    playVariant: '7',
  });
  const placement = (sourceChannel: string, endTimeUs: number, lnMode: 1 | 2 | 3 = 2): LongNotePlacement => ({
    sourceChannel,
    timeUs: 0,
    endTimeUs,
    lnMode,
  });
  const rebuild = (placements: LongNotePlacement[], lr2Rate?: number) => {
    const notes = resolved.notes.map(toTimedPlayableNote);
    addLongNotes(resolved, notes, 'ADD_CN', {
      placements,
      lr2AddLongNotes: lr2Rate === undefined ? undefined : { rate: lr2Rate, keyLanes: new Set(['11', '12', '13']) },
    });
    return notes.filter((note) => note.endSeconds !== undefined).map((note) => `${note.channel}-${note.endSeconds}`);
  };

  test('end on the next row and are of the mode added', () => {
    expect(rebuild([placement('11', 1_000_000)])).toEqual(['11-1']);
    expect(() => rebuild([placement('11', 1_000_000), placement('12', 500_000)])).toThrow(
      /not the next source timeline/,
    );
    expect(() => rebuild([placement('12', 1_000_000, 1)])).toThrow(/Invalid recorded long-note/);
    expect(() => rebuild([placement('15', 1_000_000)])).toThrow(/not an eligible source note/);
  });

  test("leave out the long notes LR2's ADD LONGNOTES made after them", () => {
    const lengthened = placement('11', 1_500_000);
    const [shorter, otherMode] = [placement('12', 500_000), placement('12', 1_000_000, 1)];
    // LR2 made the long note on 12; it can have lengthened the one on 11, which it never makes of mode 2.
    expect(rebuild([lengthened, shorter], 50)).toEqual(['11-1']);
    expect(rebuild([lengthened, otherMode], 50)).toEqual(['11-1']);
  });

  test('go to the `#CONDITIONAL` branch they are of', () => {
    const notes = resolved.notes.map(toTimedPlayableNote).filter((note) => note.channel === '11');
    const conditional = { block: 0, branch: 1 };
    notes[0]!.event = { ...notes[0]!.event, prepared: { conditional } } as TimedPlayableNote['event'];
    const placements = [placement('11', 1_000_000, 3), { ...placement('11', 1_000_000, 2), conditional }];
    addLongNotes(resolved, notes, 'ADD_ALL', { placements, lr2AddLongNotes: { rate: 50, keyLanes: new Set(['11']) } });
    expect(notes[0]).toMatchObject({ endSeconds: 1, longNoteMode: 2 });
  });
});

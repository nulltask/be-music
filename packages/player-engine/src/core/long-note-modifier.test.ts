import { parseChart } from '@be-music/chart-parser';
import { resolveChart } from '@be-music/chart-model';
import { describe, expect, test } from 'vite-plus/test';
import { addLongNotes, removeLongNoteTails, type LongNotePlacement } from './long-note-modifier.ts';
import { preparePlaybackChart } from './bootstrap.ts';
import { resolvePlayChart } from './play-chart.ts';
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

  test('go to the note they number among those that several blocks decide together', () => {
    // Two versions of the tap with one tag, a branch no block takes. LR2 made only the second one a long note.
    const conditional = { block: 0, branch: 3 };
    const conditionalBlocks = [{ measure: 1, branches: [{ when: 'COMBO>=1' }, { default: true as const }] }];
    const versions = [0, 1].map(() => {
      const tap = toTimedPlayableNote(resolved.notes.find(({ channel }) => channel === '11')!);
      tap.event = { ...tap.event, prepared: { conditional } } as TimedPlayableNote['event'];
      return tap;
    });
    const lr2AddLongNotes = { rate: 50, keyLanes: new Set(['11']) };
    const placements = [{ ...placement('11', 1_000_000), conditional: { ...conditional, alternate: 1 } }];
    addLongNotes(resolved, versions, 'ADD_CN', { placements, lr2AddLongNotes, conditionalBlocks });
    expect(versions.map(({ endSeconds }) => endSeconds)).toEqual([undefined, 1]);
  });

  test('go to the taps of one microsecond that end where they do', () => {
    // At 10^12 BPM the two taps of the lane, with a row between them, are at one microsecond. Only the second one was
    // made a long note, up to the row half a measure on at 120 BPM.
    const chart = parseChart(
      '#BPM 120\n#BPM01 1000000000000\n#BPM02 120\n#00108:01000000\n#00111:01000100\n#00112:00010000\n#00108:00000002',
      'bms',
    );
    const warp = resolveChart(chart, { playVariant: '7' });
    const lane = warp.notes.filter(({ channel }) => channel === '11').map(({ seconds }) => Math.round(seconds * 1e6));
    expect(lane).toEqual([2_000_000, 2_000_000]);
    const live = warp.notes.map(toTimedPlayableNote);
    const draws = [0.9, 0.1, 0.9, 0.9];
    addLongNotes(warp, live, 'ADD_CN', { rate: 0.5, random: () => draws.shift() ?? 0.9 });
    const back = warp.notes.map(toTimedPlayableNote);
    addLongNotes(warp, back, 'ADD_CN', { rate: 0.5, placements: placementsOf(live) });
    expect(back).toEqual(live);
    // EXTRA NOTE runs after this modifier, and the recorded number counts the note it put between the two.
    const beside = warp.notes.map(toTimedPlayableNote);
    const counted = placementsOf(live).map((made) => ({ ...made, alternate: 2 }));
    addLongNotes(warp, beside, 'ADD_CN', { rate: 0.5, placements: counted });
    expect(beside).toEqual(live);
    const both = warp.notes.map(toTimedPlayableNote);
    addLongNotes(warp, both, 'ADD_CN', { random: () => 0 });
    const again = warp.notes.map(toTimedPlayableNote);
    addLongNotes(warp, again, 'ADD_CN', { placements: placementsOf(both) });
    expect(again).toEqual(both);
  });
});

/** The placements a replay of `notes` gives. */
function placementsOf(notes: readonly TimedPlayableNote[]): LongNotePlacement[] {
  return notes.flatMap(({ generatedLongNote, channel, seconds, endSeconds, longNoteMode, event }) =>
    generatedLongNote === true
      ? [
          {
            sourceChannel: channel,
            timeUs: Math.round(seconds * 1e6),
            endTimeUs: Math.round(endSeconds! * 1e6),
            lnMode: longNoteMode!,
            conditional: event.prepared?.conditional,
          },
        ]
      : [],
  );
}

test('a note of a chart with `#CONDITIONAL` tempo changes is made a long note in every branch, on its clock', () => {
  const lines = [
    '#BPM 120',
    '#BPM01 60',
    '#CONDITIONAL 1',
    '#WHEN COMBO>=1',
    '#00108:01',
    '#DEFAULT',
    '#ENDCONDITIONAL',
  ];
  const source = parseChart([...lines, '#00211:01', '#00212:0001'].join('\n'), 'bmd');
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const resolved = resolveChart(chart, { playVariant: '7' });
  const prepare = (longNoteModifierPlacements?: LongNotePlacement[]) =>
    preparePlaybackChart(
      resolved,
      { conditionalChart, longNoteModifier: 'ADD_CN', longNoteRate: 1, longNoteModifierPlacements },
      0,
      () => 0,
    ).notes;
  const live = prepare();
  const ends = live.filter(({ channel }) => channel === '11').map(({ seconds, endSeconds }) => [seconds, endSeconds]);
  // Measure 2 is at 4 s in the default chart and at 6 s where the branch plays measure 1 at 60 BPM.
  expect(ends).toEqual([
    [4, 5],
    [6, 8],
  ]);
  expect(prepare(placementsOf(live))).toEqual(live);
});

test('a note stays a tap where a STOP that takes time back puts the next row no later than it', () => {
  // At BPM 240 the undefined STOP on the note takes back 5.2 ms, and the row after it is 3.9 ms on.
  const objects = (channel: string, index: number) =>
    `#001${channel}:${'00'.repeat(index)}01${'00'.repeat(255 - index)}`;
  const text = ['#BPM 240', '#00109:05', objects('11', 0), objects('12', 1), '#00211:01'].join('\n');
  const resolved = resolveChart(parseChart(text, 'bms'), { playVariant: '7' });
  const prepare = (longNoteModifierPlacements?: LongNotePlacement[]) =>
    preparePlaybackChart(
      resolved,
      { longNoteModifier: 'ADD_LN', longNoteRate: 1, longNoteModifierPlacements },
      0,
      () => 0,
    ).notes;
  const live = prepare();
  expect(live.map(({ channel, beat, endBeat }) => [channel, beat, endBeat])).toEqual([
    ['11', 4, undefined],
    ['12', 4 + 1 / 64, 8],
    ['11', 8, undefined],
  ]);
  expect(live[1]!.seconds).toBeLessThan(live[0]!.seconds);
  expect(prepare(placementsOf(live))).toEqual(live);
});

test('the last note of a cell is made a long note, and each of those that only several blocks decide', () => {
  const tap = (value: string, branch?: number): TimedPlayableNote => ({
    event: {
      channel: '11',
      measure: 1,
      position: [0, 1],
      value,
      ...(branch !== undefined ? { prepared: { conditional: { block: 0, branch } } } : {}),
    },
    channel: '11',
    beat: 4,
    seconds: 2,
    judged: false,
  });
  const resolved = resolveChart(parseChart('#BPM 120\n#00111:01\n#00212:01', 'bms'), { playVariant: '7' });
  const conditionalBlocks = [{ measure: 1, branches: [{ when: 'COMBO>=1' }, { default: true as const }] }];
  const madeOf = (notes: TimedPlayableNote[]): string[] => {
    addLongNotes(resolved, notes, 'ADD_LN', { random: () => 0, conditionalBlocks });
    return notes.filter(({ generatedLongNote }) => generatedLongNote === true).map(({ event }) => event.value);
  };
  expect(madeOf([tap('01'), tap('02')])).toEqual(['02']);
  expect(madeOf([tap('01', 0), tap('02', 0), tap('03', 1)])).toEqual(['02', '03']);
  // Three is past the two branches and the empty one: no block takes it.
  expect(madeOf([tap('01', 3), tap('02', 3)])).toEqual(['01', '02']);
});

import { describe, expect, test } from 'vite-plus/test';
import { parseChart } from '@be-music/chart-parser';
import { resolveChart } from '@be-music/chart-model';
import { toTimedPlayableNote, toTimedLandmineNote } from '../playable-notes.ts';
import { addExtraNotes, clampExtraNoteDepth, type RecordedExtraNotes } from './extra-note-modifier.ts';
import { collectRealtimeAudioTriggers } from './engine-audio.ts';

const chart = (body: string, variant: '7' | '9' | '14' = '7') =>
  resolveChart(parseChart(`#BPM 120\n${body}`, 'bms'), { playVariant: variant });
const prepare = (source: ReturnType<typeof chart>, depth = 1, scratch = false) => {
  const notes = source.notes.map(toTimedPlayableNote);
  return { notes, ...addExtraNotes(source, notes, source.mines.map(toTimedLandmineNote), { depth, scratch }) };
};

test('EXTRA depth has the source default and integer bounds', () => {
  expect([NaN, Infinity, -1, 0, 1.9, 100, 101].map(clampExtraNoteDepth)).toEqual([0, 0, 0, 0, 1, 100, 100]);
});

test('disabled EXTRA retains source chart, audio and note arrays', () => {
  const source = chart('#00101:01');
  const result = prepare(source, 0);
  expect(result.chart).toBe(source);
  expect(result.changes).toBe(0);
  expect(result.notes).toHaveLength(0);
  expect(source.sampleTriggers[0]!.channel).toBe('01');
});

test('EXTRA converts the first BGM and keeps the rest as background, without changing the source', () => {
  const source = chart('#00101:01\n#00101:02\n#00111:03');
  const result = prepare(source);
  expect(result.changes).toBe(1);
  expect(result.notes.map(({ channel, event }) => [channel, event.value])).toEqual([
    ['11', '03'],
    ['12', '01'],
  ]);
  expect(
    collectRealtimeAudioTriggers(result.chart, (channel) => channel === '01').map((trigger) => trigger.sampleKey),
  ).toEqual(['02']);
  expect(result.chart.sampleTriggers.find((trigger) => trigger.sampleKey === '01')!.event).toBe(result.notes[1]!.event);
  expect(source.notes).toHaveLength(1);
  expect(source.sampleTriggers.filter((trigger) => trigger.channel === '01')).toHaveLength(2);
});

test('source depth iterations can overwrite a converted note and remove both background sounds', () => {
  const source = chart('#00101:01\n#00101:01');
  const result = prepare(source, 2);
  expect(result.changes).toBe(2);
  expect(result.notes).toHaveLength(1);
  expect(result.notes[0]!.channel).toBe('11');
  expect(result.chart.sampleTriggers).toHaveLength(1);
  expect(result.chart.sampleTriggers[0]!.channel).toBe('11');
});

test('scratch inclusion follows source lane order and remembered WAVs reuse the same key', () => {
  const source = chart('#00101:01\n#00201:01');
  const excluded = prepare(source);
  expect(excluded.notes.map((note) => note.channel)).toEqual(['11', '11']);
  const included = prepare(source, 1, true);
  expect(included.notes.map((note) => note.channel)).toEqual(['16', '16']);
});

test('heads, held LNs, exact tails and mines block conversion, while hidden objects do not', () => {
  const source = chart(
    '#LNOBJ ZZ\n#00111:01\n#00311:ZZ\n#00101:02\n#00201:02\n#00301:02\n#00401:02\n#002D2:10\n#00131:03',
  );
  const result = prepare(source);
  expect(
    result.notes
      .filter((note) => note.event.channel !== '11' || note.event.value === '02')
      .map((note) => [note.beat, note.channel]),
  ).toEqual([
    [4, '12'],
    [8, '13'],
    [12, '12'],
    [16, '12'],
  ]);
  const hidden = prepare(chart('#00131:03\n#00101:02'));
  expect(hidden.notes[0]!.channel).toBe('11');
});

test('a completely occupied row retains all background sounds and has no actual assist change', () => {
  const source = chart(
    ['11', '12', '13', '14', '15', '18', '19'].map((lane) => `#001${lane}:01`).join('\n') + '\n#00101:02',
  );
  const result = prepare(source, 100);
  expect(result.changes).toBe(0);
  expect(result.chart).toBe(source);
});

test('DP and PMS use their full source lane domain', () => {
  expect(prepare(chart('#00101:01', '14'), 1, true).notes[0]!.channel).toBe('26');
  expect(prepare(chart('#00101:01', '9')).notes[0]!.channel).toBe('19');
});

test('bmson conversion retains slice offsets, lengths and sample identity', () => {
  const source = resolveChart(
    parseChart(
      JSON.stringify({
        version: '1.0.0',
        info: { init_bpm: 120, resolution: 240, mode_hint: 'beat-7k' },
        sound_channels: [
          {
            name: 'a.wav',
            notes: [
              { x: 0, y: 0, l: 0, c: false },
              { x: 0, y: 240, l: 0, c: true },
            ],
          },
        ],
      }),
      'bmson',
    ),
  );
  const result = prepare(source);
  expect(result.changes).toBe(2);
  expect(result.chart.source).toBe(source.source);
  expect(result.chart.timing).toBe(source.timing);
  expect(
    result.chart.sampleTriggers.map(({ sampleKey, sampleOffsetSeconds, sampleDurationSeconds, sampleSliceId }) => [
      sampleKey,
      sampleOffsetSeconds,
      sampleDurationSeconds,
      sampleSliceId,
    ]),
  ).toEqual(
    source.sampleTriggers.map(({ sampleKey, sampleOffsetSeconds, sampleDurationSeconds, sampleSliceId }) => [
      sampleKey,
      sampleOffsetSeconds,
      sampleDurationSeconds,
      sampleSliceId,
    ]),
  );
  expect(result.chart.sampleTriggers.every((trigger) => trigger.channel === '11')).toBe(true);
});

test('EXTRA notes of one lane at one time stay in the order of their rows', () => {
  // Measure 1 passes in less time than a number of this size can tell.
  const { notes } = prepare(chart('#BPM01 1e18\n#BPM02 120\n#00108:01\n#00208:02\n#00101:0102010201020102'), 1);
  const [first] = notes;
  const together = notes.filter(({ channel, seconds }) => channel === first!.channel && seconds === first!.seconds);
  expect(together.length).toBeGreaterThan(1);
  expect(together.map(({ beat }) => beat)).toEqual(together.map(({ beat }) => beat).sort((a, b) => a - b));
});

describe('EXTRA from a recorded play', () => {
  const unrecordedLanes = new Set(['16']);
  const rebuild = (
    source: ReturnType<typeof chart>,
    notes: ReturnType<typeof toTimedPlayableNote>[],
    recorded: RecordedExtraNotes,
    mines: ReturnType<typeof toTimedLandmineNote>[] = [],
  ) => {
    const rebuilt = [...notes];
    addExtraNotes(source, rebuilt, mines, { depth: 1, scratch: true, recorded });
    return rebuilt.filter((note) => !notes.includes(note)).map(({ channel, seconds }) => `${channel}@${seconds}`);
  };

  test('finds by the recorded notes which cells of a lane it lacks the mines of were open', () => {
    const source = chart('#00101:01\n#00201:01\n#00301:01');
    // The play had a mine on the scratch in measure 2, and the sound went back to the first key from there on.
    const live: ReturnType<typeof toTimedPlayableNote>[] = [];
    const mine = { ...toTimedLandmineNote(chart('#002D6:01').mines[0]!), silent: true as const };
    addExtraNotes(source, live, [mine], { depth: 1, scratch: true });
    expect(live.map((note) => note.channel)).toEqual(['16', '11', '16']);
    const notes = live
      .filter((note) => note.channel !== '16')
      .map(({ channel, seconds }) => ({ channel, timeUs: seconds * 1e6 }));
    expect(rebuild(source, [], { unrecordedLanes, unsure: true, notes })).toEqual(['16@2', '11@4', '16@6']);
    // Without the lane named, the cells are as they seem.
    expect(rebuild(source, [], { notes })).toEqual(['16@2', '16@4', '16@6']);
  });

  test('takes the cell a long note ends on as open where the play has a note there', () => {
    const source = chart('#00011:01\n#00101:02');
    const held = { ...toTimedPlayableNote(source.notes[0]!), endBeat: 4, endSeconds: 2 };
    const scratchTaken = { ...held, channel: '16' };
    const [head, other] = [
      { channel: '11', timeUs: 0 },
      { channel: '12', timeUs: 2_000_000 },
    ];
    expect(rebuild(source, [held, scratchTaken], { notes: [head, other] })).toEqual(['12@2']);
    expect(rebuild(source, [held, scratchTaken], { notes: [head, { ...other, channel: '11' }] })).toEqual(['11@2']);
  });

  test('keeps to the beats where a tempo puts several rows in one microsecond', () => {
    // The long note on 11 ends on the first of two rows at 2 s. The second has a sound for every key.
    const later = ['02', '03', '04', '05', '06', '07', '08'].map((value) => `#00101:00${value}`);
    const source = chart(['#BPM01 1e12\n#BPM02 120\n#00011:01\n#00108:01\n#00208:02\n#00101:01', ...later].join('\n'));
    const held = { ...toTimedPlayableNote(source.notes[0]!), endBeat: 4, endSeconds: 2 };
    const make = (recorded?: RecordedExtraNotes) => {
      const notes = [held];
      addExtraNotes(source, notes, [], { depth: 100, recorded });
      return notes.filter((note) => note !== held).map(({ channel, beat }) => ({ channel, beat }));
    };
    const live = make();
    expect(live).toContainEqual({ channel: '11', beat: 6 });
    expect(live).not.toContainEqual({ channel: '11', beat: 4 });
    expect(make({ notes: live.map(({ channel }) => ({ channel, timeUs: 2_000_000 })) })).toEqual(live);
  });

  test('takes a cell with a mine as open where the play has a note there', () => {
    // In the play the mine was less than a microsecond off the row; the replay's time puts it on the row.
    const source = chart('#00101:01');
    const mine = toTimedLandmineNote(chart('#001D1:01').mines[0]!);
    const scratchTaken = { ...toTimedPlayableNote(chart('#00111:01').notes[0]!), channel: '16' };
    const [first, second] = ['11', '12'].map((channel) => ({ channel, timeUs: 2_000_000 }));
    expect(rebuild(source, [scratchTaken], { notes: [first!] }, [mine])).toEqual(['11@2']);
    expect(rebuild(source, [scratchTaken], { notes: [second!] }, [mine])).toEqual(['12@2']);
    // A note there that is a copy of the one on 12 does not tell that the cell was open.
    const resolveCopies = (_timeUs: number, placed: readonly string[]) => new Set(placed.includes('12') ? ['11'] : []);
    expect(rebuild(source, [scratchTaken], { notes: [first!, second!], resolveCopies }, [mine])).toEqual(['12@2']);
  });

  test('expects no recorded note on a lane the replay does not record', () => {
    // The mine beside 11 makes the search try both ways, and the sound goes to the open scratch in each.
    const source = chart('#00101:01');
    const mine = toTimedLandmineNote(chart('#001D1:01').mines[0]!);
    const resolveCopies = () => new Set(['11']);
    const notes = [{ channel: '11', timeUs: 2_000_000 }];
    const recorded = { unrecordedLanes, notes, resolveCopies };
    expect(rebuild(source, [], recorded, [mine])).toEqual(['16@2']);
  });

  test('tells the notes of a later copy from its own', () => {
    // The sound goes on in the lane that had it: on the scratch while that is open, else on a key. A copy of the note on
    // 11 is on 13, which the play did not give the sound.
    const source = chart('#00101:01\n#00201:01');
    const notes = ['11', '13'].map((channel) => ({ channel, timeUs: 4_000_000 }));
    const resolveCopies = (_timeUs: number, placed: readonly string[]) => new Set(placed.includes('11') ? ['13'] : []);
    expect(rebuild(source, [], { unrecordedLanes, unsure: true, notes, resolveCopies })).toEqual(['16@2', '11@4']);
  });
});

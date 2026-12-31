import { resolveChart, type ConditionalPlayState } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser/core';
import { describe, expect, test } from 'vite-plus/test';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import { preparePlaybackChart } from './bootstrap.ts';
import { advanceConditionalPlay, createConditionalPlay, resetConditionalPlay } from './conditional-play.ts';
import { listChartNotes, listJudgeNotes } from './note-lists.ts';
import { clearJudgeMarks, MARKS_AT_START, type NoteMark } from './note-state.ts';
import { resolvePlayChart } from './play-chart.ts';
import { resetPlayNotes } from './play-seek.ts';

type Note = TimedPlayableNote | TimedLandmineNote;

const MARKS = Object.keys(MARKS_AT_START) as NoteMark[];

// BPM 240: measure `n` starts at `n` s. Every kind of note, outside the block and in each of its branches.
const { chart, conditionalChart } = resolvePlayChart(
  parseBMS(
    [
      '#BPM 240',
      '#LNTYPE 1',
      '#WAV01 a.wav',
      '#WAV02 b.wav',
      '#00111:01',
      '#00112:02',
      '#00152:0101',
      '#00133:01',
      '#001D3:0A',
      '#00117:01',
      '#001H1:01',
      '#002J2:01',
      '#003J2:01',
      '#00416:0001000000000000',
      '#CONDITIONAL 3',
      '#WHEN COMBO>=0',
      '#00312:01',
      '#00332:01',
      '#003D4:0A',
      '#003H4:01',
      '#00317:01',
      '#004SF:01',
      '#DEFAULT',
      '#00313:01',
      '#00333:01',
      '#003D5:0A',
      '#003H5:01',
      '#00317:01',
      '#004SG:01',
      '#ENDCONDITIONAL',
    ].join('\n'),
  ),
  { conditionalBranches: true },
);

function prepare() {
  const prepared = preparePlaybackChart(resolveChart(chart), {
    conditionalChart,
    practice: {
      startMs: 1000,
      endMs: 6000,
      gauge: 'NORMAL',
      startGauge: 20,
      restBarsBefore: 0,
      restBarsAfter: 0,
      loop: true,
    },
  });
  const blocks = conditionalChart?.prepared?.conditionalBlocks;
  const conditional = createConditionalPlay(blocks, prepared.resolvedChart, { auto: false })!;
  resetConditionalPlay(conditional, prepared);
  return { prepared, conditional };
}

/** The notes of every list of the chart, whatever `listChartNotes` says of the list. */
function collectNotes(prepared: ReturnType<typeof prepare>['prepared']): Note[] {
  const { practiceSourceNotes: _counted, shadowedNotes: _sounding, ...lists } = prepared;
  const listed = Object.values(lists).flatMap((value: unknown) => (Array.isArray(value) ? (value as unknown[]) : []));
  const isNote = (item: unknown): item is Note => typeof item === 'object' && item !== null && 'judged' in item;
  return [...new Set(listed.filter(isNote))];
}

/** The value of `mark` on `note`, that of a FREE ZONE's link being the taps it holds. */
function readMark(note: Note, mark: NoteMark): unknown {
  const value = (note as TimedPlayableNote)[mark];
  if (typeof value !== 'object') return value;
  const describeTaps = (taps: readonly Note[] = []): string[] => taps.map((tap) => `${tap.channel}@${tap.seconds}`);
  return { inner: describeTaps(value.inner), waiting: describeTaps(value.waiting) };
}

const readMarks = (note: Note) => Object.fromEntries(MARKS.map((mark) => [mark, readMark(note, mark)]));

describe('the marks of a play', () => {
  test('are all put back on every list of the chart when the play starts over', () => {
    const { prepared, conditional } = prepare();
    const notes = collectNotes(prepared);
    const atStart = notes.map(readMarks);

    // The block hides and shows notes, and a later one can take the taps out of a zone.
    const values = () => ({ COMBO: 0 }) as ConditionalPlayState;
    advanceConditionalPlay(conditional, prepared, 0, 10, () => undefined, values);
    for (const [index, note] of notes.entries()) {
      note.judged = atStart[index]!.judged !== true;
      if ('mine' in note) continue;
      Object.assign(note, { missDeltaMs: -150, missIsBad: true, visibleUntilBeat: 4 });
      if (note.zone !== undefined) note.zone.inner = [];
    }
    // A new mark has to be made here too.
    const played = notes.map(readMarks);
    for (const mark of MARKS)
      expect(played.map((marks) => marks[mark])).not.toEqual(atStart.map((marks) => marks[mark]));

    resetPlayNotes(prepared);
    resetConditionalPlay(conditional, prepared);
    expect(notes.map(readMarks)).toEqual(atStart);
  });

  test('are cleared without adding a field to a note', () => {
    for (const note of collectNotes(prepare().prepared)) {
      const fields = Object.keys(note);
      clearJudgeMarks(note);
      expect(Object.keys(note)).toEqual(fields);
    }
  });
});

describe('the lists of a chart', () => {
  test('hold the notes their kind tells', () => {
    const { prepared } = prepare();
    const lists = listChartNotes(prepared);
    const notesOf = (...kinds: string[]): Set<Note> =>
      new Set(lists.filter(({ kind }) => kinds.includes(kind)).flatMap(({ notes }) => notes));
    for (const { kind, notes } of lists) expect(notes.length, kind).toBeGreaterThan(0);

    const laidOut = notesOf('laid out');
    const isPreview = (note: Note): boolean => laidOut.has(Object.getPrototypeOf(note) as Note);
    const others = (kind: string): Note[] => [...notesOf(kind)].filter((note) => !laidOut.has(note));
    expect(others('judged').map((note) => 'zone' in note && note.zone !== undefined)).toEqual([true, true]);
    expect(others('drawn').length).toBeGreaterThan(0);
    expect(others('drawn').every(isPreview)).toBe(true);
    const marked = notesOf('laid out', 'judged', 'drawn');
    expect([...notesOf('repeated')].filter((note) => !marked.has(note))).toEqual([]);
  });

  test('of the judge hold every note of a branch but the columns of the judged FREE ZONEs', () => {
    const { prepared } = prepare();
    const listed = new Set(listJudgeNotes(prepared).flatMap(({ notes }) => notes));
    const left = listChartNotes(prepared)
      .filter(({ kind }) => kind === 'laid out')
      .flatMap(({ notes }) => notes)
      .filter((note) => !listed.has(note));
    expect(left.map((note) => 'judgedZone' in note && note.judgedZone)).toEqual([true, true]);
  });
});

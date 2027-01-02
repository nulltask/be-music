import type { ResolvedChart } from '@be-music/chart-model';
import { readBeMusicChart, type ChartReading, type ChartTolerance, type NoteRow } from './chart-diff.ts';

/**
 * `[lane, position, time, position of the end, time of the end, mine value]` in LR2's numbers, -1 where unset. A time
 * is `null` where a tempo of 0 makes it infinite.
 */
export type OpenLR2Note = readonly [number, number, number | null, number, number | null, number];

/** A line of `DumpOpenLR2Charts.cpp`. */
export interface OpenLR2Dump {
  keymode: number;
  totalNotes: number;
  start: readonly [position: number, timeMs: number];
  notes: readonly OpenLR2Note[];
  mines: readonly OpenLR2Note[];
  hidden: readonly OpenLR2Note[];
}

const MODES: Readonly<Record<number, string>> = {
  5: 'BEAT_5K',
  7: 'BEAT_7K',
  9: 'POPN_9K',
  10: 'BEAT_10K',
  14: 'BEAT_14K',
};
/** LR2 has 1920 positions in a 4/4 measure. */
const POSITIONS_PER_BEAT = 480;

/**
 * LR2 keeps the place of an object in its measure in single precision, so its positions and times stray with the length
 * of the measure. Most charts agree within 2 µs; the rest are gimmicks with extreme measures or tempos.
 */
export const LR2_TOLERANCE: ChartTolerance = { beat: 1e-3, timeUs: 100 };

/** LR2's reading in beatoraja's lane numbers, counted from the chart's own first measure. */
export function readOpenLR2Chart(dump: OpenLR2Dump): ChartReading {
  const keys = dump.keymode === 10 ? 5 : dump.keymode === 14 ? 7 : dump.keymode;
  const microseconds = (timeMs: number | null): number =>
    timeMs === null ? Infinity : Math.round((timeMs - dump.start[1]) * 1000);
  const row = ([lane, position, timeMs]: OpenLR2Note): [number, number, number] => [
    laneOf(lane, keys),
    (position - dump.start[0]) / POSITIONS_PER_BEAT,
    microseconds(timeMs),
  ];
  return {
    mode: MODES[dump.keymode] ?? String(dump.keymode),
    totalNotes: dump.totalNotes,
    stops: 0,
    notes: dump.notes.map((note) =>
      note[3] < 0
        ? row(note)
        : [...row(note), (note[3] - dump.start[0]) / POSITIONS_PER_BEAT, microseconds(note[4]), 1],
    ),
    mines: dump.mines.map((note) => [...row(note), note[5]]),
    hidden: [...new Map(dump.hidden.map((note) => [`${note[0]}@${note[1]}`, row(note)])).values()],
  };
}

/** Be-Music's reading counted as LR2 counts: a long note is one note, whatever its kind. */
export function asLR2Counts(chart: ResolvedChart): ChartReading {
  const reading = readBeMusicChart(chart);
  const notes = reading.notes.map((note): NoteRow =>
    note.length > 3 ? [note[0], note[1], note[2], note[3]!, note[4]!, 1] : note,
  );
  return { ...reading, notes, totalNotes: notes.length };
}

/** LR2's lanes are the scratch (0) and the keys from 1, and the 2P side from 10. */
function laneOf(lane: number, keys: number): number {
  const key = lane % 10;
  if (keys === 9) return lane - 1;
  if (key > keys) return -1;
  return (lane >= 10 ? keys + 1 : 0) + (key === 0 ? keys : key - 1);
}

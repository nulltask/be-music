import type { ResolvedChart, ResolvedNote } from '@be-music/chart-model';
import { countBeatorajaNote } from '@be-music/chart-model';

/** `[lane, beat, timeUs]`, and for a long note `endBeat, endTimeUs, kind` (1 LN, 2 CN, 3 HCN). */
export type NoteRow = readonly [lane: number, beat: number, timeUs: number, ...longNote: number[]];
/** `[lane, beat, timeUs, damage]`. */
export type MineRow = readonly [lane: number, beat: number, timeUs: number, damage: number];

/** What a player reads from a chart, in beatoraja's lane numbers. */
export interface ChartReading {
  /** beatoraja's name of the mode (`BEAT_7K`), or Be-Music's variant where beatoraja has none. */
  mode: string;
  /** The notes beatoraja's score counts: a CN or HCN is two. */
  totalNotes: number;
  /** How many positions have a STOP. Each may cost beatoraja a fraction of a microsecond. */
  stops: number;
  notes: readonly NoteRow[];
  mines: readonly MineRow[];
  hidden: readonly NoteRow[];
}

export type DifferenceKind =
  | 'mode'
  | 'total-notes'
  | 'note-missing'
  | 'note-extra'
  | 'note-type'
  | 'note-time'
  | 'mine-missing'
  | 'mine-extra'
  | 'mine-damage'
  | 'mine-time'
  | 'hidden-missing'
  | 'hidden-extra'
  | 'hidden-time';

export interface ChartDifference {
  kind: DifferenceKind;
  expected?: unknown;
  actual?: unknown;
}

const MODES: Readonly<Record<string, string>> = {
  '5': 'BEAT_5K',
  '7': 'BEAT_7K',
  '9': 'POPN_9K',
  '10': 'BEAT_10K',
  '14': 'BEAT_14K',
  '24': 'KEYBOARD_24K',
  '48': 'KEYBOARD_24K_DOUBLE',
};

const FIVE_KEYS = ['11', '12', '13', '14', '15', '16'];
const SEVEN_KEYS = ['11', '12', '13', '14', '15', '18', '19', '16'];
const secondSide = (lanes: readonly string[]): string[] => lanes.map((channel) => `2${channel[1]}`);
/** A side of the 24 / 48 KEY modes: the keys, then the wheel up and down. */
const KEYBOARD_KEYS = Array.from('123456789ABCDEFGHIJKLMNOPQ', (code) => `1${code}`);
/** The channels of beatoraja's lanes 0, 1, 2 … in each mode: a side's keys, then its scratch. */
const LANES: Readonly<Record<string, readonly string[]>> = {
  BEAT_5K: FIVE_KEYS,
  BEAT_7K: SEVEN_KEYS,
  BEAT_10K: [...FIVE_KEYS, ...secondSide(FIVE_KEYS)],
  BEAT_14K: [...SEVEN_KEYS, ...secondSide(SEVEN_KEYS)],
  POPN_9K: ['11', '12', '13', '14', '15', '22', '23', '24', '25'],
  KEYBOARD_24K: KEYBOARD_KEYS,
  KEYBOARD_24K_DOUBLE: [...KEYBOARD_KEYS, ...secondSide(KEYBOARD_KEYS)],
};
const BME_NINE_KEYS = ['11', '12', '13', '14', '15', '18', '19', '16', '17'];

/** Positions closer than this are one position: both players derive beats from fractions in floating point. */
export const BEAT_EPSILON = 1e-5;

const toMicroseconds = (seconds: number): number => Math.round(seconds * 1_000_000);

/**
 * Be-Music's reading of a chart whose `#RANDOM`s are drawn. FREE ZONE notes, which beatoraja drops, are left out. A lane
 * beatoraja's mode does not have is -1. Invisible objects at one position count once, since beatoraja keeps one.
 */
export function readBeMusicChart(chart: ResolvedChart): ChartReading {
  const mode = MODES[chart.playVariant] ?? chart.playVariant;
  const judged = chart.notes.filter((note) => countBeatorajaNote(note) > 0);
  const nineKeyBME = mode === 'POPN_9K' && !chart.notes.some((note) => note.channel.startsWith('2'));
  const lanes = nineKeyBME ? BME_NINE_KEYS : (LANES[mode] ?? []);
  const row = (note: ResolvedNote): [number, number, number] => [
    lanes.indexOf(note.channel),
    note.beat,
    toMicroseconds(note.seconds),
  ];
  return {
    mode,
    totalNotes: judged.reduce((total, note) => total + countBeatorajaNote(note), 0),
    stops: chart.timing.stopPoints.length,
    notes: judged.map((note) =>
      note.kind === 'ln'
        ? [...row(note), note.endBeat ?? note.beat, toMicroseconds(note.endSeconds ?? note.seconds), note.lnMode ?? 1]
        : row(note),
    ),
    mines: chart.mines.map((note) => [...row(note), note.damage ?? 0]),
    hidden: [...new Map(chart.invisibleNotes.map((note) => [`${note.channel}@${note.beat}`, row(note)])).values()],
  };
}

/**
 * How far two times may lie apart and still be the same. beatoraja keeps whole microseconds and cuts each STOP to one,
 * so its times fall behind by up to 1 µs a STOP; 2 µs more cover the rounding of the two times.
 */
export function timeToleranceUs(reference: Pick<ChartReading, 'stops'>): number {
  return 2 + reference.stops;
}

/** How far apart two positions, in beats, and two times may lie and still be the same. */
export interface ChartTolerance {
  beat: number;
  timeUs: number;
}

/** Lists where `actual` reads a chart otherwise than `expected`, the reference. Lanes only compare in the same mode. */
export function diffCharts(
  expected: ChartReading,
  actual: ChartReading,
  tolerance: ChartTolerance = { beat: BEAT_EPSILON, timeUs: timeToleranceUs(expected) },
): ChartDifference[] {
  const found: ChartDifference[] = [];
  const sameMode = expected.mode === actual.mode;
  if (!sameMode) found.push({ kind: 'mode', expected: expected.mode, actual: actual.mode });
  if (expected.totalNotes !== actual.totalNotes)
    found.push({ kind: 'total-notes', expected: expected.totalNotes, actual: actual.totalNotes });
  const late = (left: number, right: number): boolean => Math.abs(left - right) > tolerance.timeUs;

  const families = [
    ['note', expected.notes, actual.notes],
    ['mine', expected.mines, actual.mines],
    ['hidden', expected.hidden, actual.hidden],
  ] as const;
  for (const [family, left, right] of families) {
    for (const [reference, own] of pairRows(left, right, sameMode, tolerance.beat)) {
      const values = { expected: reference, actual: own };
      if (own === undefined) found.push({ kind: `${family}-missing`, ...values });
      else if (reference === undefined) found.push({ kind: `${family}-extra`, ...values });
      else {
        if (late(reference[2], own[2])) found.push({ kind: `${family}-time`, ...values });
        if (family === 'mine' && Math.abs(reference[3]! - own[3]!) > 1e-9)
          found.push({ kind: 'mine-damage', ...values });
        if (family === 'note') {
          const sameType = reference.length === own.length && reference[5] === own[5];
          if (!sameType || (own.length > 3 && Math.abs(reference[3]! - own[3]!) > tolerance.beat))
            found.push({ kind: 'note-type', ...values });
          else if (own.length > 3 && !late(reference[2], own[2]) && late(reference[4]!, own[4]!))
            found.push({ kind: 'note-time', ...values });
        }
      }
    }
  }
  return found;
}

type Row = readonly number[];

/** Pairs the rows at one lane and beat; a row without a partner comes with `undefined`. */
function pairRows(expected: readonly Row[], actual: readonly Row[], byLane: boolean, epsilon: number): [Row?, Row?][] {
  const order = (left: Row, right: Row): number => {
    const lane = byLane ? left[0]! - right[0]! : 0;
    if (lane !== 0) return lane;
    return Math.abs(left[1]! - right[1]!) <= epsilon ? 0 : left[1]! - right[1]!;
  };
  const sorted = (rows: readonly Row[]): Row[] =>
    [...rows].sort((left, right) => (byLane ? left[0]! - right[0]! : 0) || left[1]! - right[1]!);
  const left = sorted(expected);
  const right = sorted(actual);
  const pairs: [Row?, Row?][] = [];
  let l = 0;
  let r = 0;
  while (l < left.length || r < right.length) {
    const side = l === left.length ? 1 : r === right.length ? -1 : order(left[l]!, right[r]!);
    pairs.push([side <= 0 ? left[l++] : undefined, side >= 0 ? right[r++] : undefined]);
  }
  return pairs;
}

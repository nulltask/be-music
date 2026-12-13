import { getPlayModeLayouts, type ChartPlayVariant } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { resolveJudgeRankPercent } from '../core/judge-window.ts';
import { classifyReplayAssists, resolveAssistClass } from '../records/assist-policy.ts';
import type { BeMusicReplay, ReplayChart, ReplayNote } from './format.ts';

/** Why a replay's chart was left unchecked against its play document. */
export type ReplayChartUncheckedReason =
  /** An assisted play: its options may add, drop or convert notes, and it ranks apart from unassisted plays. */
  | 'assisted'
  /** A NONSTOP run's stitched play has no play document; the server rebuilds its chart from the stage charts. */
  | 'nonstop'
  /** The chart's own NOTES option (COPY and the like) builds another layout than the document's. */
  | 'chart-notes-option'
  /** A negative BPM or STOP: the engine's LR2 timing for these is not reproduced from a document. */
  | 'timing';

/** What a replay's chart disagrees with its play document on. */
export type ReplayChartMismatchReason =
  | 'document'
  | 'lane-mode'
  | 'judge-rank'
  | 'total'
  | 'reversal'
  | 'notes'
  | 'mines';

export type ReplayChartVerification =
  | { status: 'verified' }
  | { status: 'unchecked'; reason: ReplayChartUncheckedReason }
  | { status: 'mismatch'; reason: ReplayChartMismatchReason; detail: string };

/** Rounding of recorded microseconds plus floating-point noise. */
const BASE_TOLERANCE_US = 100;
/**
 * The fingerprint snaps decimal BPM, STOP and `#STP` values to a small-denominator rational within a relative 1e-5
 * (docs/fingerprint-spec.md section 3.2), so a time computed from the document can drift that far from the engine's.
 */
const RELATIVE_TOLERANCE = 2e-5;
/** The fingerprint's measure-length snap, in beats per measure (`MEASURE_BEAT_TOLERANCE`). */
const MEASURE_SNAP_BEATS = 1 / 4608;
const VALUE_RELATIVE_TOLERANCE = 2e-5;

class DocumentError extends Error {}

/**
 * Checks that the chart a replay carries is the chart its play document describes (verification layer L5,
 * docs/scoreboard.md section 5.3). A replay is re-judged from its own `chart` section, so an edit there — notes moved
 * onto the player's presses, notes dropped, a wider judge rank, a larger TOTAL, a made-up LR2 reversal — changes the
 * result while the fingerprints stay valid. The play document is bound to the play fingerprint (L3), so it is the
 * reference: every judged note of the document must be in the replay on its source lane at its time, with its long-note
 * end and mode, and nothing else; the mines, the judge rank, its `#EXRANK` changes, the TOTAL and the lane mode must be
 * the document's.
 *
 * Lane arrangements only move notes between lanes, so notes are compared on their source lanes. The long-note and mine
 * modifiers that keep a play unassisted leave every note head in place: under one, tails (or mines) are not compared.
 * An assisted play (`classifyReplayAssists`) is not checked; it never ranks with unassisted plays.
 *
 * Times are compared with a tolerance that covers the fingerprint's snapping of decimal values, far below any judge
 * window. `playDocument` is the client's, so it is read defensively; the caller must have checked it against the play
 * fingerprint.
 */
export function verifyReplayChart(
  replay: Pick<BeMusicReplay, 'chart' | 'play'>,
  playDocument: unknown,
): ReplayChartVerification {
  const { chart, play } = replay;
  if (play.course?.kind === 'nonstop') return { status: 'unchecked', reason: 'nonstop' };
  if (resolveAssistClass(classifyReplayAssists(replay)) !== 'none') return { status: 'unchecked', reason: 'assisted' };
  if (chart.chartPlayOptions?.options.notes !== undefined) return { status: 'unchecked', reason: 'chart-notes-option' };

  let document: PlayDocument;
  try {
    document = readPlayDocument(playDocument);
  } catch (error) {
    if (error instanceof DocumentError) return mismatch('document', error.message);
    throw error;
  }
  if (
    document.bpm <= 0 ||
    document.tempo.some((change) => change.value <= 0) ||
    document.stops.some((s) => s.value < 0)
  )
    return { status: 'unchecked', reason: 'timing' };

  const laneLabels = laneModeLabels(document.laneMode);
  if (laneLabels !== undefined && !laneLabels.includes(chart.laneMode))
    return mismatch('lane-mode', `replay ${chart.laneMode}, document ${document.laneMode}`);

  const timing = createDocumentTiming(document);
  return (
    checkJudgeRank(chart, document, timing) ??
    checkTotal(chart, document) ??
    checkReversal(replay) ??
    checkNotes(replay, document, timing) ??
    checkMines(replay, document, timing) ?? { status: 'verified' }
  );
}

function mismatch(reason: ReplayChartMismatchReason, detail: string): ReplayChartVerification {
  return { status: 'mismatch', reason, detail };
}

// ---------------------------------------------------------------------------------------------------------------------
// The play document, as numbers
// ---------------------------------------------------------------------------------------------------------------------

interface DocumentPosition {
  measure: number;
  position: number;
}

interface DocumentNote extends DocumentPosition {
  lane: string;
  end?: DocumentPosition;
  lnMode?: number;
  freeZone: boolean;
}

interface DocumentValue extends DocumentPosition {
  value: number;
}

interface PlayDocument {
  laneMode: string;
  bpm: number;
  judge: { kind: 'rank' | 'exRank'; value: number };
  total: { kind: 'bms' | 'bmson'; value: number } | undefined;
  /** Measure lengths other than 1, by measure, in measure order. */
  lengths: Array<{ measure: number; length: number }>;
  notes: DocumentNote[];
  mines: Array<DocumentPosition & { lane: string }>;
  tempo: DocumentValue[];
  /** STOPs in beats. */
  stops: DocumentValue[];
  /** `#STP` stops in milliseconds. */
  stps: DocumentValue[];
  exRanks: DocumentValue[];
}

function readPlayDocument(input: unknown): PlayDocument {
  const document = record(input, 'document');
  if (document.random !== undefined) throw new DocumentError('a chart document is not a play document');
  const judge = record(document.judge, 'judge');
  const total = document.total === null ? undefined : record(document.total, 'total');
  const measures = record(document.measures, 'measures');
  const timeline = list(document.timeline, 'timeline').map((entry) => {
    const event = record(entry, 'timeline');
    return { ...position(event, 'timeline'), type: text(event.type, 'timeline.type'), value: rational(event.v, 'v') };
  });
  const ofType = (type: string): DocumentValue[] => timeline.filter((event) => event.type === type);
  return {
    laneMode: text(document.laneMode, 'laneMode'),
    bpm: rational(document.bpm, 'bpm'),
    judge:
      judge.exRank !== undefined
        ? { kind: 'exRank', value: rational(judge.exRank, 'judge.exRank') }
        : { kind: 'rank', value: rational(judge.rank, 'judge.rank') },
    total:
      total === undefined
        ? undefined
        : total.bmson !== undefined
          ? { kind: 'bmson', value: rational(total.bmson, 'total.bmson') }
          : { kind: 'bms', value: rational(total.bms, 'total.bms') },
    lengths: list(measures.lengths, 'measures.lengths')
      .map((entry) => {
        const pair = list(entry, 'measures.lengths');
        return { measure: rational(pair[0], 'measure'), length: rational(pair[1], 'length') };
      })
      .sort((left, right) => left.measure - right.measure),
    notes: list(document.notes, 'notes').map((entry) => {
      const note = record(entry, 'notes');
      return {
        ...position(note, 'notes'),
        lane: text(note.lane, 'notes.lane'),
        ...(note.end !== undefined ? { end: position(record(note.end, 'notes.end'), 'notes.end') } : {}),
        ...(note.ln !== undefined ? { lnMode: rational(note.ln, 'notes.ln') } : {}),
        freeZone: note.fz === true,
      };
    }),
    mines: list(document.mines, 'mines').map((entry) => {
      const mine = record(entry, 'mines');
      return { ...position(mine, 'mines'), lane: text(mine.lane, 'mines.lane') };
    }),
    tempo: ofType('bpm'),
    stops: ofType('stop'),
    stps: ofType('stp'),
    exRanks: ofType('exrank'),
  };
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new DocumentError(`${path}: object`);
  return value as Record<string, unknown>;
}

function list(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new DocumentError(`${path}: array`);
  return value;
}

function text(value: unknown, path: string): string {
  if (typeof value !== 'string') throw new DocumentError(`${path}: string`);
  return value;
}

/** A document number: an integer `"n"` or a rational `"p/q"` (docs/fingerprint-spec.md section 4). */
function rational(value: unknown, path: string): number {
  const match = typeof value === 'string' ? /^(-?\d+)(?:\/(\d+))?$/.exec(value) : null;
  if (match === null) throw new DocumentError(`${path}: number`);
  const result = Number(match[1]) / (match[2] === undefined ? 1 : Number(match[2]));
  if (!Number.isFinite(result)) throw new DocumentError(`${path}: number`);
  return result;
}

function position(value: Record<string, unknown>, path: string): DocumentPosition {
  const measure = rational(value.m, `${path}.m`);
  const inMeasure = rational(value.p, `${path}.p`);
  if (!Number.isInteger(measure) || measure < 0 || inMeasure < 0 || inMeasure >= 1)
    throw new DocumentError(`${path}: position`);
  return { measure, position: inMeasure };
}

/** The engine's lane-mode labels of a document's lane mode, or `undefined` for one this build does not know. */
function laneModeLabels(laneMode: string): string[] | undefined {
  try {
    const layouts = getPlayModeLayouts(laneMode as ChartPlayVariant);
    return layouts.length > 0 ? layouts.map((layout) => layout.label) : undefined;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Timing: the engine's rules (`createTimingResolver` in `@be-music/chart-model`) over the document's exact positions
// ---------------------------------------------------------------------------------------------------------------------

interface DocumentTiming {
  /** The time of a position in microseconds. */
  timeUs(at: DocumentPosition): number;
  /** How far a recorded time may lie from {@link timeUs} of the same position. */
  toleranceUs(at: DocumentPosition, timeUs: number): number;
}

function createDocumentTiming(document: PlayDocument): DocumentTiming {
  const { lengths } = document;
  // Beats the measures before each listed measure gain or lose against 4/4.
  const extraBefore: number[] = [];
  let extra = 0;
  for (const entry of lengths) {
    extraBefore.push(extra);
    extra += entry.length - 1;
  }
  const lengthIndexBefore = (measure: number): number => {
    let low = 0;
    let high = lengths.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (lengths[middle]!.measure < measure) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  const beatOf = (at: DocumentPosition): number => {
    const index = lengthIndexBefore(at.measure);
    const own = lengths[index]?.measure === at.measure ? lengths[index]!.length : 1;
    const before = index < lengths.length ? extraBefore[index]! : extra;
    return 4 * (at.measure + before + at.position * own);
  };

  // Tempo points, as `createTempoPoints` integrates them: of several changes at one beat the last wins.
  const points: Array<{ beat: number; bpm: number; seconds: number }> = [{ beat: 0, bpm: document.bpm, seconds: 0 }];
  const changes = document.tempo.map((change) => ({ beat: beatOf(change), bpm: change.value }));
  changes.sort((left, right) => left.beat - right.beat);
  for (const change of changes) {
    const last = points.at(-1)!;
    if (Math.abs(change.beat - last.beat) < 1e-9) {
      last.bpm = change.bpm;
      continue;
    }
    points.push({ ...change, seconds: last.seconds + ((change.beat - last.beat) * 60) / last.bpm });
  }
  const pointAt = (beat: number): number => {
    let low = 0;
    let high = points.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (points[middle]!.beat <= beat) low = middle + 1;
      else high = middle;
    }
    return Math.max(0, low - 1);
  };

  // A STOP lasts its beats at the tempo in force where it stands; a `#STP` lasts its milliseconds.
  const stops = [
    ...document.stps.map((stop) => ({ beat: beatOf(stop), seconds: stop.value / 1000 })),
    ...document.stops.map((stop) => {
      const beat = beatOf(stop);
      return { beat, seconds: (stop.value * 60) / points[pointAt(beat)]!.bpm };
    }),
  ].sort((left, right) => left.beat - right.beat);
  const stoppedThrough: number[] = [];
  let stopped = 0;
  for (const stop of stops) {
    stopped += stop.seconds;
    stoppedThrough.push(stopped);
  }
  // A note on a STOP's own position sounds before the STOP: only the stops strictly before a beat delay it.
  const stoppedBefore = (beat: number): number => {
    let low = 0;
    let high = stops.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (stops[middle]!.beat < beat) low = middle + 1;
      else high = middle;
    }
    return low === 0 ? 0 : stoppedThrough[low - 1]!;
  };

  // What the measure-length snap can move a position by: each listed measure may be off by `MEASURE_SNAP_BEATS`, played
  // at the slowest tempo the measure holds.
  const snapSecondsThrough: number[] = [];
  let snapSeconds = 0;
  for (const [index, entry] of lengths.entries()) {
    const start = 4 * (entry.measure + extraBefore[index]!);
    const end = start + 4 * entry.length;
    let slowest = points[pointAt(start)]!.bpm;
    for (let point = pointAt(start) + 1; point < points.length && points[point]!.beat < end; point += 1)
      slowest = Math.min(slowest, points[point]!.bpm);
    snapSeconds += (MEASURE_SNAP_BEATS * 60) / slowest;
    snapSecondsThrough.push(snapSeconds);
  }

  return {
    timeUs(at) {
      const beat = beatOf(at);
      if (beat <= 0) return 0;
      const point = points[pointAt(beat)]!;
      return (point.seconds + ((beat - point.beat) * 60) / point.bpm + stoppedBefore(beat)) * 1e6;
    },
    toleranceUs(at, timeUs) {
      // The listed measures up to and including the position's own.
      const index = lengthIndexBefore(at.measure + 1);
      const snap = index === 0 ? 0 : snapSecondsThrough[index - 1]!;
      return BASE_TOLERANCE_US + RELATIVE_TOLERANCE * Math.abs(timeUs) + snap * 1e6;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------------------------------------------------

function sameValue(left: number, right: number): boolean {
  return Math.abs(left - right) <= VALUE_RELATIVE_TOLERANCE * Math.max(1, Math.abs(right));
}

/**
 * The judge rank the fingerprint reads from the facts a replay records (docs/fingerprint-spec.md section 3.5), so the
 * replay's `#RANK` / `#DEFEXRANK` are the document's, and the percent is the one the engine resolves from them.
 */
function checkJudgeRank(
  chart: ReplayChart,
  document: PlayDocument,
  timing: DocumentTiming,
): ReplayChartVerification | undefined {
  const { sourceRank, sourceExRank, percent, timeline, stageRanks } = chart.judgeRank;
  const bmson = chart.sourceFormat === 'bmson';
  const hasExRank = sourceExRank !== undefined && sourceExRank > 0;
  const recorded: PlayDocument['judge'] = bmson
    ? { kind: 'exRank', value: hasExRank ? sourceExRank : 100 }
    : hasExRank
      ? { kind: 'exRank', value: sourceExRank }
      : { kind: 'rank', value: normalizeRank(sourceRank ?? 2) };
  if (recorded.kind !== document.judge.kind || !sameValue(recorded.value, document.judge.value))
    return mismatch('judge-rank', `replay ${recorded.kind} ${recorded.value}, document ${document.judge.kind}`);

  // The percent every LR2-axis window is scaled from, resolved as the recorder resolves it.
  const expectedPercent = resolveJudgeRankPercent({
    sourceFormat: chart.sourceFormat,
    metadata: { rank: sourceRank },
    bms: { defExRank: sourceExRank },
    bmson: { info: { judgeRank: sourceExRank } },
  } as unknown as BeMusicJSON);
  if (!sameValue(percent, expectedPercent))
    return mismatch('judge-rank', `percent ${percent}, expected ${expectedPercent}`);

  // Only a stitched NONSTOP play changes rank by stage.
  if (stageRanks !== undefined && stageRanks.length > 0) return mismatch('judge-rank', 'stage ranks');

  // `#EXRANK` changes: the document keeps the one applied at a position and drops a change to the value in force.
  const recordedChanges = effectiveExRankChanges(timeline ?? []);
  const expectedChanges = document.exRanks.map((change) => ({
    at: change,
    timeUs: timing.timeUs(change),
    value: change.value,
  }));
  expectedChanges.sort((left, right) => left.timeUs - right.timeUs);
  if (recordedChanges.length !== expectedChanges.length)
    return mismatch('judge-rank', `${recordedChanges.length} #EXRANK changes, document ${expectedChanges.length}`);
  for (const [index, expected] of expectedChanges.entries()) {
    const change = recordedChanges[index]!;
    if (
      Math.abs(change.timeUs - expected.timeUs) > timing.toleranceUs(expected.at, expected.timeUs) ||
      !sameValue(change.exRankValue, expected.value)
    )
      return mismatch('judge-rank', `#EXRANK change ${index}`);
  }
  return undefined;
}

/** The last change of each time, without the changes that repeat the value before them. */
function effectiveExRankChanges(
  timeline: ReadonlyArray<{ timeUs: number; exRankValue: number }>,
): Array<{ timeUs: number; exRankValue: number }> {
  const result: Array<{ timeUs: number; exRankValue: number }> = [];
  for (const change of [...timeline].sort((left, right) => left.timeUs - right.timeUs)) {
    if (result.at(-1)?.timeUs === change.timeUs) result.pop();
    if (result.at(-1)?.exRankValue === change.exRankValue) continue;
    result.push(change);
  }
  return result;
}

/** `normalizeRank` of the fingerprint: the `#RANK` values every ruleset reads as NORMAL are 2. */
function normalizeRank(rank: number): number {
  if (Number.isInteger(rank)) return rank >= 0 && rank <= 4 ? rank : 2;
  return rank <= -1 || (rank > 2 && rank < 3) || rank > 4 ? 2 : rank;
}

/** The TOTAL the fingerprint reads from the replay's raw TOTAL and format (docs/fingerprint-spec.md section 3.5). */
function checkTotal(chart: ReplayChart, document: PlayDocument): ReplayChartVerification | undefined {
  // Only a stitched NONSTOP chart names its TOTAL unit.
  if (chart.totalUnit !== undefined) return mismatch('total', 'total unit');
  const bmson = chart.sourceFormat === 'bmson';
  const positive = chart.total !== undefined && chart.total > 0;
  const recorded: PlayDocument['total'] =
    !positive || (bmson && sameValue(chart.total!, 100))
      ? undefined
      : { kind: bmson ? 'bmson' : 'bms', value: chart.total! };
  const equal =
    recorded === undefined || document.total === undefined
      ? recorded === document.total
      : recorded.kind === document.total.kind && sameValue(recorded.value, document.total.value);
  return equal ? undefined : mismatch('total', `replay ${chart.total}, document ${document.total?.value ?? 'none'}`);
}

/** A chart without a negative BPM has no LR2 reversal, which would stop the judging where it stands. */
function checkReversal(replay: Pick<BeMusicReplay, 'chart' | 'play'>): ReplayChartVerification | undefined {
  const { chart, play } = replay;
  return chart.reversalTimeUs !== undefined ||
    chart.reversalActivationUs !== undefined ||
    play.exitedReversal === true ||
    play.completedAtReversal === true
    ? mismatch('reversal', 'a reversal on a chart without a negative BPM')
    : undefined;
}

function sourceLane(note: ReplayNote): string {
  return note.sourceChannel ?? note.channel;
}

function byLane<T>(items: readonly T[], laneOf: (item: T) => string): Map<string, T[]> {
  const lanes = new Map<string, T[]>();
  for (const item of items) {
    const lane = laneOf(item).toUpperCase();
    const group = lanes.get(lane);
    if (group === undefined) lanes.set(lane, [item]);
    else group.push(item);
  }
  return lanes;
}

function checkNotes(
  replay: Pick<BeMusicReplay, 'chart' | 'play'>,
  document: PlayDocument,
  timing: DocumentTiming,
): ReplayChartVerification | undefined {
  const { chart, play } = replay;
  // A long-note modifier that keeps the play unassisted converts tails and leaves every head in place; a course stage
  // may play under the course's long-note constraint.
  const tailsAsCharted =
    (play.longNoteModifier === undefined || play.longNoteModifier === 'OFF') && play.course === undefined;
  const recorded = byLane(
    chart.notes.filter((note) => note.type === 'normal' || note.type === 'long' || note.type === 'freezone'),
    sourceLane,
  );
  const expected = byLane(document.notes, (note) => note.lane);
  for (const lane of new Set([...recorded.keys(), ...expected.keys()])) {
    const notes = (recorded.get(lane) ?? []).sort((left, right) => left.timeUs - right.timeUs);
    const charted = (expected.get(lane) ?? [])
      .map((note) => ({ note, timeUs: timing.timeUs(note) }))
      .sort((left, right) => left.timeUs - right.timeUs);
    if (notes.length !== charted.length)
      return mismatch('notes', `lane ${lane}: ${notes.length} notes, document ${charted.length}`);
    for (const [index, { note: source, timeUs }] of charted.entries()) {
      const note = notes[index]!;
      if (Math.abs(note.timeUs - timeUs) > timing.toleranceUs(source, timeUs))
        return mismatch('notes', `lane ${lane} note ${index}: ${note.timeUs} us, document ${Math.round(timeUs)} us`);
      // A FREE ZONE note is not scored, so a judged note must not pass for one.
      if (note.type === 'freezone' && !source.freeZone) return mismatch('notes', `lane ${lane} note ${index}: type`);
      if (!tailsAsCharted || source.freeZone) continue;
      if (source.end === undefined) {
        if (note.type !== 'normal') return mismatch('notes', `lane ${lane} note ${index}: type`);
        continue;
      }
      const endTimeUs = timing.timeUs(source.end);
      if (
        note.type !== 'long' ||
        note.endTimeUs === undefined ||
        Math.abs(note.endTimeUs - endTimeUs) > timing.toleranceUs(source.end, endTimeUs) ||
        (note.lnMode ?? chart.lnMode) !== source.lnMode
      )
        return mismatch('notes', `lane ${lane} note ${index}: long note`);
    }
  }
  return undefined;
}

function checkMines(
  replay: Pick<BeMusicReplay, 'chart' | 'play'>,
  document: PlayDocument,
  timing: DocumentTiming,
): ReplayChartVerification | undefined {
  const { chart, play } = replay;
  // A mine modifier or the chart's ADDMINE places or removes mines of its own.
  if (
    (play.mineModifier !== undefined && play.mineModifier !== 'OFF') ||
    chart.chartPlayOptions?.options.addMine !== undefined ||
    (play.lr2Mania?.addMines ?? 0) > 0
  )
    return undefined;
  const recorded = byLane(
    chart.notes.filter((note) => note.type === 'mine'),
    sourceLane,
  );
  const expected = byLane(document.mines, (mine) => mine.lane);
  for (const lane of new Set([...recorded.keys(), ...expected.keys()])) {
    const mines = (recorded.get(lane) ?? []).sort((left, right) => left.timeUs - right.timeUs);
    const charted = (expected.get(lane) ?? [])
      .map((mine) => ({ mine, timeUs: timing.timeUs(mine) }))
      .sort((left, right) => left.timeUs - right.timeUs);
    if (mines.length !== charted.length)
      return mismatch('mines', `lane ${lane}: ${mines.length} mines, document ${charted.length}`);
    for (const [index, { mine, timeUs }] of charted.entries()) {
      if (Math.abs(mines[index]!.timeUs - timeUs) > timing.toleranceUs(mine, timeUs))
        return mismatch('mines', `lane ${lane} mine ${index}`);
    }
  }
  return undefined;
}

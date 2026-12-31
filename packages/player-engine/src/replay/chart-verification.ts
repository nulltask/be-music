import {
  readConditionalReversalPaths,
  getPlayModeLayouts,
  resolveChart,
  type ChartPlayVariant,
  type PlayModeLayout,
  type ResolvedChart,
  type ResolvedNote,
} from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import type { PlayerStageRank } from '../core/engine-types.ts';
import { readChartJudgeRank, resolveExRankValue } from '../core/judge-window.ts';
import { resolveOverriddenLongNoteMode } from '../core/long-note-override.ts';
import { isOpenLongNote } from '../course/nonstop/long-note-modes.ts';
import { classifyReplayAssists } from '../records/assist-policy.ts';
import {
  findZoneMismatch,
  zoneInnerCheck,
  zoneStartCheck,
  type DocumentTime,
  type DocumentZoneObject,
} from './chart-verification-zones.ts';
import { findNoteTheBlocksDoNotGive } from './chart-verification-blocks.ts';
import { isTwoPlayerReplay } from './modifiers.ts';
import { resolveReplaySourceChannel } from './source-channel.ts';
import {
  isReplayDefaultNote,
  isReplayNotePlayed,
  type BeMusicReplay,
  type ReplayChart,
  type ReplayConditionalBlock,
  type ReplayNote,
} from './format.ts';
import { toMicroseconds } from '../microseconds.ts';

/** Why a replay's chart was left unchecked against its play document. */
export type ReplayChartUncheckedReason =
  /**
   * A play with an option that builds another chart (EXTRA NOTE, BATTLE, 7 to 9, LR2's mania generators, ...), also one
   * that put two players on a chart for one.
   */
  | 'assisted'
  /** A NONSTOP run's stitched play, given without the chart rebuilt from its stage charts ({@link StitchedChart}). */
  | 'nonstop'
  /** The chart's own NOTES option (COPY and the like) builds another layout than the document's. */
  | 'chart-notes-option'
  /**
   * The play took a `#CONDITIONAL` branch other than the default. The document holds the `#DEFAULT` branches only, so
   * neither the branch's notes nor the block itself can be told from made-up ones, which would hide missed notes.
   */
  | 'conditional'
  /**
   * A negative BPM or STOP: the engine's LR2 timing for these is not reproduced from a document. Also a reversal in a
   * `#CONDITIONAL` branch that the document's reversal paths leave out or do not decide.
   */
  | 'timing';

/** What a replay's chart disagrees with its play document on. */
export type ReplayChartMismatchReason =
  | 'document'
  | 'source-format'
  | 'lane-mode'
  | 'judge-rank'
  | 'total'
  | 'reversal'
  | 'bpm-range'
  | 'scroll'
  | 'notes'
  | 'mines';

export type ReplayChartVerification =
  | { status: 'verified' }
  | { status: 'unchecked'; reason: ReplayChartUncheckedReason }
  | { status: 'mismatch'; reason: ReplayChartMismatchReason; detail: string };

/**
 * The chart a NONSTOP play was stitched into, rebuilt from its stage charts (`prepareNonstopCourse`). Its play document
 * leaves out the ranks its later stages are judged by, and holds the one it opens with in the fingerprint's precision.
 */
export interface StitchedChart {
  chart: BeMusicJSON;
  /** `NonstopStitchMap.stageRanks`. */
  stageRanks: readonly PlayerStageRank[];
}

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
 * Lane arrangements only move notes between lanes, so notes are compared on their source lanes. A long-note or mine
 * modifier may convert exactly what it is defined to convert, and each fact that decides the play's assist class must be
 * the one the document gives: which notes the long-note options changed, how many mines were removed, whether scroll
 * REMOVE changed anything and the range of BPMs. An option that builds another chart
 * ({@link CHART_BUILDING_ASSISTS}) leaves all but the format unchecked; such a play never ranks with unassisted plays.
 * A chart with a negative BPM or STOP has only its format, judge rank and TOTAL compared, and the notes of a NONSTOP
 * play.
 *
 * A NONSTOP play ran on a chart no file holds, so it is compared only with `stitched`, the chart rebuilt from the course's
 * stages, whose document `playDocument` then is.
 *
 * Re-judging a play with `#CONDITIONAL` blocks starts from the notes as the play first laid them out. Judged as it was
 * played, the replay has to end on the notes compared here (`chart-verification-blocks.ts`).
 *
 * Times are compared with a tolerance that covers the fingerprint's snapping of decimal values. It grows with every
 * measure length the document lists, to tens of milliseconds in a chart that lists hundreds, so the judged notes of a
 * NONSTOP play, whose chart is at hand, are held to its exact times as well.
 *
 * `playDocument` is the client's, so it is read defensively; the caller must have checked it against the play fingerprint.
 */
export function verifyReplayChart(
  replay: BeMusicReplay,
  playDocument: unknown,
  stitched?: StitchedChart,
): ReplayChartVerification {
  const result = verifyAgainstDocument(replay, playDocument, stitched);
  if (result.status === 'mismatch') return result;
  const otherNote = findNoteTheBlocksDoNotGive(replay);
  return otherNote === undefined ? result : mismatch('notes', otherNote);
}

function verifyAgainstDocument(
  replay: Pick<BeMusicReplay, 'chart' | 'play'>,
  playDocument: unknown,
  stitched: StitchedChart | undefined,
): ReplayChartVerification {
  const { chart, play } = replay;
  if (play.course?.kind === 'nonstop' && stitched === undefined) return { status: 'unchecked', reason: 'nonstop' };

  let document: PlayDocument;
  try {
    document = readPlayDocument(playDocument);
  } catch (error) {
    if (error instanceof DocumentError) return mismatch('document', error.message);
    throw error;
  }
  const otherFormat = checkSourceFormat(chart, document);
  if (otherFormat !== undefined) return otherFormat;
  if (buildsAnotherChart(replay)) return { status: 'unchecked', reason: 'assisted' };
  if (chart.chartPlayOptions?.options.notes !== undefined) return { status: 'unchecked', reason: 'chart-notes-option' };

  const untimed =
    (stitched === undefined ? checkNoStageRanks(chart) : checkStitchedChart(chart, stitched)) ??
    checkBaseJudgeRank(chart, document) ??
    checkTotal(chart, document);
  if (untimed !== undefined) return untimed;
  const stitchedNotes = stitched && resolveChart(stitched.chart);

  const branchTimeUs = findFirstBranchTimeUs(chart);
  let reversalUnchecked = false;
  if (document.conditionalReversals) {
    const result = checkConditionalReversal(replay, document.conditionalReversals);
    if (result?.status === 'mismatch') return result;
    reversalUnchecked = result !== undefined;
  } else {
    // A document that leaves out the table of a `#CONDITIONAL` chart cannot tell which branch leads to a reversal.
    reversalUnchecked = branchTimeUs !== undefined && (recordsReversal(replay) || recordsPreviousReversal(replay));
  }
  if (
    document.bpm <= 0 ||
    document.tempo.some((change) => change.value <= 0) ||
    document.stops.some((s) => s.value < 0)
  )
    return checkStitchedNotes(replay, stitchedNotes) ?? { status: 'unchecked', reason: 'timing' };

  const laneLabels = document.footPedalChannel ? ['FOOTPEDAL'] : laneModeLabels(document.laneMode);
  // A play of a chart without a single object ran on no lanes at all.
  const hasLanes = chart.laneMode !== 'UNKNOWN' || chart.notes.length > 0;
  if (laneLabels !== undefined && hasLanes && !laneLabels.includes(chart.laneMode))
    return mismatch('lane-mode', `replay ${chart.laneMode}, document ${document.laneMode}`);

  const timing = createDocumentTiming(document);
  // The play document holds a `#CONDITIONAL` chart with its `#DEFAULT` branches: the other branches' notes are not in it.
  const defaultReplay =
    chart.conditionalBlocks === undefined
      ? replay
      : {
          ...replay,
          chart: { ...chart, notes: chart.notes.filter((note) => isReplayDefaultNote(note, chart.conditionalBlocks)) },
        };
  return (
    checkExRankChanges(chart, document, timing, branchTimeUs) ??
    (document.conditionalReversals || reversalUnchecked ? undefined : checkReversal(replay)) ??
    checkBPMRange(replay, document, timing) ??
    checkScrollRemoval(replay, document, timing, branchTimeUs) ??
    checkNotes(defaultReplay, { ...document, notes: listNotes(document, stitchedNotes) }, timing) ??
    checkStitchedNotes(replay, stitchedNotes) ??
    checkMines(defaultReplay, listMines(document, stitchedNotes), timing, findDepartureUs(chart)) ??
    checkPlayedEnds(chart) ??
    (reversalUnchecked
      ? { status: 'unchecked', reason: 'timing' }
      : leavesDefaultBranches(chart)
        ? { status: 'unchecked', reason: 'conditional' }
        : { status: 'verified' })
  );
}

/**
 * The assisted options (`classifyReplayAssists`) whose chart is not the document's with conversions this check can
 * follow: they add notes, fold sides together or map lanes of another mode.
 */
const CHART_BUILDING_ASSISTS: ReadonlySet<string> = new Set([
  'extra-notes',
  'seven-to-nine',
  'BATTLE',
  'BATTLE-AS',
  'D-BATTLE',
  'SP-TO-DP',
  'lr2-add-notes',
  'lr2-loudness',
  'lr2-add-longnotes',
  'lr2-extra-mode',
  'nanasi-notes:COPY',
  'nanasi-notes:DBLCOPY',
]);

function buildsAnotherChart(replay: Pick<BeMusicReplay, 'chart' | 'play'>): boolean {
  const { play } = replay;
  // No assist, but it plays a chart for one player on the lanes of two.
  if (isTwoPlayerReplay(play) && (play.battle?.sourceVariant === '5' || play.battle?.sourceVariant === '7'))
    return true;
  return classifyReplayAssists(replay).some((finding) => CHART_BUILDING_ASSISTS.has(finding.option));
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
  /** A zone object that is the chart's `#LNOBJ` object. */
  zoneEnd: boolean;
}

interface DocumentValue extends DocumentPosition {
  value: number;
}

interface PlayDocument {
  conditionalReversals?: import('@be-music/chart-source').ConditionalReversalPath[];
  laneMode: string;
  footPedalChannel?: '17' | '26';
  bpm: number;
  judge: { kind: 'rank' | 'exRank' | 'bmson'; value: number };
  total: { kind: 'bms' | 'bmson'; value: number } | undefined;
  /** Measure lengths other than 1, by measure, in measure order. */
  lengths: Array<{ measure: number; length: number }>;
  notes: DocumentNote[];
  /** A potion is listed as a mine with a negative damage. */
  mines: Array<DocumentPosition & { lane: string; damage: number }>;
  tempo: DocumentValue[];
  /** STOPs in beats. */
  stops: DocumentValue[];
  /** `#STP` stops in milliseconds. */
  stps: DocumentValue[];
  exRanks: DocumentValue[];
  scroll: DocumentValue[];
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
    conditionalReversals:
      document.conditionalReversals === undefined ? undefined : readReversals(document.conditionalReversals),
    laneMode: text(document.laneMode, 'laneMode'),
    footPedalChannel:
      document.footPedalChannel === '17' || document.footPedalChannel === '26' ? document.footPedalChannel : undefined,
    bpm: rational(document.bpm, 'bpm'),
    judge:
      judge.bmson !== undefined
        ? { kind: 'bmson', value: rational(judge.bmson, 'judge.bmson') }
        : judge.exRank !== undefined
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
        zoneEnd: note.zoneEnd === true,
      };
    }),
    mines: list(document.mines, 'mines').map((entry) => {
      const mine = record(entry, 'mines');
      return {
        ...position(mine, 'mines'),
        lane: text(mine.lane, 'mines.lane'),
        damage: rational(mine.damage, 'mines.damage'),
      };
    }),
    tempo: ofType('bpm'),
    stops: ofType('stop'),
    stps: ofType('stp'),
    exRanks: ofType('exrank'),
    scroll: ofType('scroll'),
  };
}

function readReversals(input: unknown) {
  const paths = readConditionalReversalPaths(input);
  if (!paths) throw new DocumentError('invalid conditionalReversals');
  return paths;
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
  const layouts = playModeLayoutsOf(laneMode);
  return layouts.length > 0 ? layouts.map((layout) => layout.label) : undefined;
}

/** The layouts of a document's lane mode; none for one this build does not know. */
function playModeLayoutsOf(laneMode: string): readonly PlayModeLayout[] {
  try {
    return getPlayModeLayouts(laneMode as ChartPlayVariant);
  } catch {
    return [];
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
  beatOf(at: DocumentPosition): number;
  /** The time one beat after a position. */
  oneBeatAfter(at: DocumentPosition): DocumentTime;
  /** How far the distance between positions in two measures may be off by the snapped measure lengths, in beats. */
  snapBeats(fromMeasure: number, toMeasure: number): number;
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

  const beatTimeUs = (beat: number): number => {
    if (beat <= 0) return 0;
    const point = points[pointAt(beat)]!;
    return (point.seconds + ((beat - point.beat) * 60) / point.bpm + stoppedBefore(beat)) * 1e6;
  };
  /** The tolerance of a time behind the first `measures` listed measures. */
  const toleranceBehind = (measures: number, timeUs: number): number => {
    const snap = measures === 0 ? 0 : snapSecondsThrough[measures - 1]!;
    return BASE_TOLERANCE_US + RELATIVE_TOLERANCE * Math.abs(timeUs) + snap * 1e6;
  };

  return {
    beatOf,
    timeUs: (at) => beatTimeUs(beatOf(at)),
    // The listed measures up to and including the position's own.
    toleranceUs: (at, timeUs) => toleranceBehind(lengthIndexBefore(at.measure + 1), timeUs),
    oneBeatAfter(at) {
      const beat = beatOf(at) + 1;
      const timeUs = beatTimeUs(beat);
      // The listed measures that start before it, too.
      let measures = lengthIndexBefore(at.measure + 1);
      let high = lengths.length;
      while (measures < high) {
        const middle = (measures + high) >> 1;
        if (4 * (lengths[middle]!.measure + extraBefore[middle]!) < beat) measures = middle + 1;
        else high = middle;
      }
      return { timeUs, toleranceUs: toleranceBehind(measures, timeUs) };
    },
    snapBeats: (fromMeasure, toMeasure) =>
      (lengthIndexBefore(toMeasure + 1) - lengthIndexBefore(fromMeasure)) * MEASURE_SNAP_BEATS,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------------------------------------------------

function sameValue(left: number, right: number): boolean {
  return Math.abs(left - right) <= VALUE_RELATIVE_TOLERANCE * Math.max(1, Math.abs(right));
}

/** The rulesets choose the judgment windows by the format, and only a bmson chart has a `bmson` judge rank. */
function checkSourceFormat(
  { sourceFormat }: ReplayChart,
  { judge }: PlayDocument,
): ReplayChartVerification | undefined {
  return (sourceFormat === 'bmson') === (judge.kind === 'bmson')
    ? undefined
    : mismatch('source-format', `replay ${sourceFormat}, document ${judge.kind}`);
}

/** The judge rank the fingerprint reads from the facts a replay records (docs/fingerprint-spec.md section 3.5). */
function checkBaseJudgeRank(chart: ReplayChart, document: PlayDocument): ReplayChartVerification | undefined {
  const { rank } = chart.judgeRank;
  const isBmson = chart.sourceFormat === 'bmson';
  // A bmson chart has no `#RANK`, and the rulesets would judge by one.
  if (isBmson && rank?.unit === 'index') return mismatch('judge-rank', '#RANK on a bmson chart');
  const exRank = resolveExRankValue(chart.judgeRank);
  const recorded: PlayDocument['judge'] = isBmson
    ? { kind: 'bmson', value: exRank ?? 100 }
    : exRank !== undefined
      ? { kind: 'exRank', value: exRank }
      : { kind: 'rank', value: normalizeRank(rank?.unit === 'index' ? rank.value : 2) };
  return recorded.kind === document.judge.kind && sameValue(recorded.value, document.judge.value)
    ? undefined
    : mismatch('judge-rank', `replay ${recorded.kind} ${recorded.value}, document ${document.judge.kind}`);
}

/**
 * The `#EXRANK` changes. The document holds those of the `#DEFAULT` branches, so they are compared up to the first block
 * the play took another branch of (`branchTimeUs`).
 */
function checkExRankChanges(
  chart: ReplayChart,
  document: PlayDocument,
  timing: DocumentTiming,
  branchTimeUs = Number.POSITIVE_INFINITY,
): ReplayChartVerification | undefined {
  interface RankChange {
    readonly timeUs: number;
    readonly toleranceUs: number;
    readonly value: number;
    readonly recorded: boolean;
  }
  const recorded = (chart.judgeRank.timeline ?? []).map(({ timeUs, exRankValue }): RankChange => ({
    timeUs,
    toleranceUs: 0,
    value: exRankValue,
    recorded: true,
  }));
  const expected = document.exRanks.map((change): RankChange => {
    const timeUs = timing.timeUs(change);
    return { timeUs, toleranceUs: timing.toleranceUs(change, timeUs), value: change.value, recorded: false };
  });
  const changes = [...recorded, ...expected].sort((left, right) => left.timeUs - right.timeUs);
  let recordedRank: number | undefined;
  let expectedRank: number | undefined;
  for (const [index, change] of changes.entries()) {
    // A change within the tolerance of the block can fall on either side of it.
    if (change.timeUs >= branchTimeUs - change.toleranceUs) return undefined;
    if (change.recorded) recordedRank = change.value;
    else expectedRank = change.value;
    // The rank in force is compared once every change of the instant is in: a very fast tempo puts several there. The
    // document also drops a change to the value in force, or to one a little off it, which its rounding makes the same.
    const next = changes[index + 1];
    if (next !== undefined && next.timeUs - change.timeUs <= Math.max(change.toleranceUs, next.toleranceUs)) continue;
    if (recordedRank === expectedRank) continue;
    if (recordedRank !== undefined && expectedRank !== undefined && sameValue(recordedRank, expectedRank)) continue;
    const at = `${Math.round(change.timeUs)} us`;
    return change.recorded
      ? mismatch('judge-rank', `#EXRANK change to ${change.value} at ${at}`)
      : mismatch('judge-rank', `no #EXRANK change to ${change.value} at ${at}`);
  }
  return undefined;
}

/** Only a stitched NONSTOP play changes rank by stage. */
function checkNoStageRanks({ judgeRank }: ReplayChart): ReplayChartVerification | undefined {
  return (judgeRank.stageRanks ?? []).length > 0 ? mismatch('judge-rank', 'stage ranks') : undefined;
}

/**
 * The facts of a stitched NONSTOP chart its document leaves out ({@link StitchedChart}): the rank it opens with, which the
 * document rounds, and the rank each later stage is judged by. Both sides come from the same stitch, so they are equal
 * to the bit.
 */
function checkStitchedChart(
  { judgeRank, conditionalBlocks }: ReplayChart,
  { chart, stageRanks }: StitchedChart,
): ReplayChartVerification | undefined {
  // Each stage is stitched with its branches settled.
  if (conditionalBlocks !== undefined) return mismatch('notes', 'a #CONDITIONAL block in a stitched chart');
  const opening = readChartJudgeRank(chart);
  if (
    judgeRank.defExRank !== opening.defExRank ||
    judgeRank.rank?.value !== opening.rank?.value ||
    judgeRank.rank?.unit !== opening.rank?.unit
  )
    return mismatch('judge-rank', 'the rank the stitched chart opens with');
  const recorded = judgeRank.stageRanks ?? [];
  if (recorded.length !== stageRanks.length)
    return mismatch('judge-rank', `${recorded.length} stage ranks, stitched chart ${stageRanks.length}`);
  const differs = recorded.findIndex(({ timeUs, rank, table }, index) => {
    const expected = stageRanks[index]!;
    return timeUs !== toMicroseconds(expected.seconds) || rank !== expected.rank || table !== expected.table;
  });
  return differs < 0 ? undefined : mismatch('judge-rank', `stage rank ${differs}`);
}

/**
 * Holds the judged notes of a NONSTOP play to those of the stitched chart: the exact times on their source lanes, and the
 * mode of each long note. The document has mode 1 both for a stage that names LN and for one that names no mode, but the
 * stitched chart tells them apart ({@link isOpenLongNote}): only the long notes of the latter take the player's LN MODE,
 * one for the whole play.
 */
function checkStitchedNotes(
  { chart: { notes, lnMode }, play }: Pick<BeMusicReplay, 'chart' | 'play'>,
  stitched: ResolvedChart | undefined,
): ReplayChartVerification | undefined {
  if (stitched === undefined) return undefined;
  const { source: chart } = stitched;
  const starts = new Map<string, ResolvedNote[]>();
  for (const note of stitched.notes) {
    const start = `${resolveReplaySourceChannel(note)}|${toMicroseconds(note.seconds)}`;
    const sameStart = starts.get(start);
    if (sameStart) sameStart.push(note);
    else starts.set(start, [note]);
  }
  let playedMode: number | undefined;
  for (const note of notes) {
    if (note.type !== 'normal' && note.type !== 'long') continue;
    const lane = sourceLane(note);
    const charted = (starts.get(`${lane}|${note.timeUs}`) ?? []).filter(
      ({ endSeconds }) =>
        note.type === 'normal' ||
        note.generatedLongNote === true ||
        (endSeconds !== undefined && toMicroseconds(endSeconds) === note.endTimeUs),
    );
    if (charted.length === 0)
      return mismatch('notes', `lane ${lane}: no note at ${note.timeUs} us in the stitched chart`);
    // LEGACY takes the tails of the CNs alone, and REMOVE those of every long note, whose mode then changes nothing.
    const isRemovedCN = note.type === 'normal' && note.tailRemoved === true && play.longNotes?.modifier === 'LEGACY';
    if (note.type === 'long' ? note.generatedLongNote === true : !isRemovedCN) continue;
    const mode = isRemovedCN ? 2 : (note.sourceLNMode ?? note.lnMode ?? lnMode);
    const longNotes = charted.filter(({ endSeconds }) => endSeconds !== undefined);
    if (longNotes.some((source) => source.lnMode === mode && !isOpenLongNote(chart, source))) continue;
    const isPlayerMode = mode >= 1 && mode <= 3 && (playedMode === undefined || playedMode === mode);
    if (!isPlayerMode || !longNotes.some((source) => isOpenLongNote(chart, source)))
      return mismatch('notes', `lane ${lane}: a long note of mode ${mode} at ${note.timeUs} us`);
    playedMode = mode;
  }
  return undefined;
}

/** `normalizeRank` of the fingerprint: the `#RANK` values every ruleset reads as NORMAL are 2. */
function normalizeRank(rank: number): number {
  if (Number.isInteger(rank)) return rank >= 0 && rank <= 4 ? rank : 2;
  return rank <= -1 || (rank > 2 && rank < 3) || rank > 4 ? 2 : rank;
}

/** The TOTAL the fingerprint reads from the one the replay records (docs/fingerprint-spec.md section 3.5). */
function checkTotal({ total }: ReplayChart, document: PlayDocument): ReplayChartVerification | undefined {
  // The document's kinds are the units: a v0.21 bmson's TOTAL is absolute, as `#TOTAL` is.
  const isPercent = total?.unit === 'percent';
  const recorded: PlayDocument['total'] =
    total === undefined || total.value <= 0 || (isPercent && sameValue(total.value, 100))
      ? undefined
      : { kind: isPercent ? 'bmson' : 'bms', value: total.value };
  const equal =
    recorded === undefined || document.total === undefined
      ? recorded === document.total
      : recorded.kind === document.total.kind && sameValue(recorded.value, document.total.value);
  return equal ? undefined : mismatch('total', `replay ${total?.value}, document ${document.total?.value ?? 'none'}`);
}

/** Whether a position is the start of the chart, where a change gives the value the chart opens with. */
function isChartStart(at: DocumentPosition, timing: DocumentTiming): boolean {
  return timing.beatOf(at) < 1e-9;
}

/** The value the chart opens with, and the changes to another one: `initial` holds when none stands at the start. */
function splitOpeningValue(
  changes: readonly DocumentValue[],
  initial: number,
  timing: DocumentTiming,
): { opening: number; later: number[] } {
  const opening = changes.filter((change) => isChartStart(change, timing)).at(-1)?.value ?? initial;
  return { opening, later: changes.filter((change) => !isChartStart(change, timing)).map(({ value }) => value) };
}

/** The BPMs the play ran through, which decide whether BPM GUIDE and a constant scroll assisted it. */
function checkBPMRange(
  { chart, play }: Pick<BeMusicReplay, 'chart' | 'play'>,
  document: PlayDocument,
  timing: DocumentTiming,
): ReplayChartVerification | undefined {
  const { opening, later } = splitOpeningValue(document.tempo, document.bpm, timing);
  // Scroll REMOVE plays the chart at the BPM it opens with.
  const played = play.scroll?.modifier === 'REMOVE' ? [opening] : [opening, ...later];
  const [min, max] = [Math.min(...played), Math.max(...played)];
  const { bpmRange } = chart;
  if (bpmRange !== undefined && sameValue(bpmRange.min, min) && sameValue(bpmRange.max, max)) return undefined;
  const recorded = bpmRange === undefined ? 'none' : `${bpmRange.min}-${bpmRange.max}`;
  return mismatch('bpm-range', `replay ${recorded}, document ${min}-${max}`);
}

/**
 * Refuses a replay that hides what scroll REMOVE took out (`removeScrollChanges`): a change of BPM, a STOP or a change of
 * SCROLL. Only the changes before `branchTimeUs` count, where the play took a branch other than the default: the
 * document does not have that branch. A replay that names a change the document lacks passes. The document leaves out a
 * change to a value that snaps to the one before it, and naming a change only makes the play an assisted one.
 */
function checkScrollRemoval(
  { play }: Pick<BeMusicReplay, 'play'>,
  document: PlayDocument,
  timing: DocumentTiming,
  branchTimeUs = Number.POSITIVE_INFINITY,
): ReplayChartVerification | undefined {
  if (play.scroll?.modifier !== 'REMOVE' || play.scroll.changed) return undefined;
  const played = (changes: readonly DocumentValue[]): DocumentValue[] =>
    changes.filter((change) => {
      const timeUs = timing.timeUs(change);
      return timeUs < branchTimeUs - timing.toleranceUs(change, timeUs);
    });
  const bpm = splitOpeningValue(played(document.tempo), document.bpm, timing);
  const scroll = splitOpeningValue(played(document.scroll), 1, timing);
  const changed =
    bpm.later.some((value) => value !== bpm.opening) ||
    scroll.later.some((value) => value !== scroll.opening) ||
    played([...document.stops, ...document.stps]).some(({ value }) => value !== 0);
  return changed ? mismatch('scroll', 'scroll REMOVE changed the chart, the replay says otherwise') : undefined;
}

/**
 * Checks the recorded reversal against the paths of the document that take the branches the play took, and the one before
 * each block that changed it (`previousReversal`) against those with that block still on its default.
 */
function checkConditionalReversal(
  { chart, play }: Pick<BeMusicReplay, 'chart' | 'play'>,
  paths: NonNullable<PlayDocument['conditionalReversals']>,
): ReplayChartVerification | undefined {
  const choices = chart.conditionalBlocks;
  for (const [index, { previousReversal }] of (choices ?? []).entries()) {
    if (previousReversal === undefined) continue;
    const before = choices!.map(({ branch, ...block }, at) =>
      at < index && branch !== undefined ? { ...block, branch } : block,
    );
    const expected = findTakenReversal(before, true, paths);
    // No path has a block inside a branch taken still ahead, so nothing can be said of the reversal before that one.
    if (expected === undefined || ('status' in expected && expected.status === 'unchecked')) continue;
    if ('status' in expected) return expected;
    if ((previousReversal.timeUs ?? null) !== expected.timeUs)
      return mismatch('reversal', `block ${index} changed a different reversal`);
  }
  const taken = findTakenReversal(choices, recordsReversal({ chart, play }), paths);
  if (taken === undefined || 'status' in taken) return taken;
  const { timeUs } = taken;
  if (timeUs === null)
    return recordsReversal({ chart, play })
      ? mismatch('reversal', 'a reversal on a path without a negative BPM')
      : undefined;
  if (chart.reversalTimeUs !== timeUs) return mismatch('reversal', 'the selected path has a different reversal');
  if (chart.reversalActivationUs !== undefined && chart.reversalActivationUs < timeUs)
    return mismatch('reversal', 'activation precedes the selected reversal');
  if (chart.reversalActivationUs === undefined && endsAtReversal(play))
    return mismatch('reversal', 'missing reversal activation');
  return undefined;
}

/**
 * The reversal of the path that takes `choices`, `null` for a path without one. A block the play never reached was still
 * on its default. Where no path has that default (a block inside a branch another choice opened), the paths bind the
 * reversal only if it precedes the block: otherwise `unchecked` where the replay `records` one, and `undefined` where it
 * does not.
 */
function findTakenReversal(
  choices: readonly ReplayConditionalBlock[] | undefined,
  records: boolean,
  paths: NonNullable<PlayDocument['conditionalReversals']>,
): { readonly timeUs: number | null } | ReplayChartVerification | undefined {
  const taken = paths.filter(
    (path) =>
      (!choices || choices.length === path.blocks.length) &&
      path.blocks.every((block, i) => {
        const choice = choices?.[i];
        if (!choice) return block.branch === block.defaultBranch;
        return (
          block.defaultBranch === choice.defaultBranch &&
          (choice.branch === undefined || (block.branch === choice.branch && block.timeUs === choice.timeUs))
        );
      }),
  );
  if (taken.length === 0) return mismatch('reversal', 'no timing path for the recorded branches');
  const onDefaults = taken.filter((path) =>
    path.blocks.every((block, i) => choices?.[i]?.branch !== undefined || block.branch === block.defaultBranch),
  );
  if (onDefaults.length > 1) return mismatch('reversal', 'no unique timing path for the recorded branches');
  const [path] = onDefaults.length === 1 ? onDefaults : taken;
  const expected = path!.reversalTimeUs;
  if (onDefaults.length === 0) {
    const bound = taken.every(
      ({ blocks, reversalTimeUs }) =>
        reversalTimeUs === expected &&
        blocks.every(({ timeUs }, i) => choices![i]!.branch !== undefined || timeUs >= (reversalTimeUs ?? Infinity)),
    );
    if (!bound) return records ? { status: 'unchecked', reason: 'timing' } : undefined;
  }
  return { timeUs: expected };
}

/** A chart without a negative BPM has no LR2 reversal, which would stop the judging where it stands. */
function checkReversal(replay: Pick<BeMusicReplay, 'chart' | 'play'>): ReplayChartVerification | undefined {
  return recordsReversal(replay) || recordsPreviousReversal(replay)
    ? mismatch('reversal', 'a reversal on a chart without a negative BPM')
    : undefined;
}

function recordsReversal({ chart, play }: Pick<BeMusicReplay, 'chart' | 'play'>): boolean {
  return chart.reversalTimeUs !== undefined || chart.reversalActivationUs !== undefined || endsAtReversal(play);
}

/** Whether the chart had a reversal until a `#CONDITIONAL` block changed it. */
function recordsPreviousReversal({ chart }: Pick<BeMusicReplay, 'chart'>): boolean {
  return (chart.conditionalBlocks ?? []).some(({ previousReversal }) => previousReversal?.timeUs !== undefined);
}

function endsAtReversal({ end }: Pick<BeMusicReplay['play'], 'end'>): boolean {
  return end.reason === 'quit-after-reversal' || end.reason === 'complete-at-reversal';
}

/** Whether a player took a branch other than the default of any `#CONDITIONAL` block. */
function leavesDefaultBranches(chart: ReplayChart): boolean {
  return (chart.conditionalBlocks ?? []).some(({ branch, defaultBranch, secondPlayer }) =>
    [branch, secondPlayer?.branch].some((taken) => taken !== undefined && taken !== defaultBranch),
  );
}

/**
 * The time of the first `#CONDITIONAL` block the play took a branch other than the default of, if any. In a two-player
 * play it is the 1P player's, whose branches alone move the clock.
 */
function findFirstBranchTimeUs(chart: ReplayChart): number | undefined {
  let first: number | undefined;
  for (const { branch, defaultBranch, timeUs } of chart.conditionalBlocks ?? [])
    if ((branch ?? defaultBranch) !== defaultBranch) first = Math.min(first ?? timeUs, timeUs);
  return first;
}

/**
 * When either player first took a branch other than the default of a `#CONDITIONAL` block. Until then the play had just
 * what the document holds; without such a branch it always did (`Infinity`).
 */
function findDepartureUs(chart: ReplayChart): number {
  return (chart.conditionalBlocks ?? []).reduce(
    (first, { secondPlayer, defaultBranch, timeUs }) =>
      (secondPlayer?.branch ?? defaultBranch) === defaultBranch
        ? first
        : Math.min(first, secondPlayer!.timeUs ?? timeUs),
    findFirstBranchTimeUs(chart) ?? Number.POSITIVE_INFINITY,
  );
}

/**
 * The tails the replay says were played elsewhere than charted (`playedEndTimeUs`), which the simulation judges by: only
 * a branch other than the default moves one, and only a tail behind the first such block. In a two-player play the 2P
 * player's own branches can end a note of theirs too.
 */
function checkPlayedEnds(chart: ReplayChart): ReplayChartVerification | undefined {
  const clockUs = findFirstBranchTimeUs(chart) ?? Number.POSITIVE_INFINITY;
  const secondPlayerUs = findDepartureUs(chart);
  for (const note of chart.notes) {
    const { endTimeUs, playedEndTimeUs } = note;
    const branchTimeUs = note.channel.startsWith('2') ? secondPlayerUs : clockUs;
    if (playedEndTimeUs === undefined || playedEndTimeUs === endTimeUs || branchTimeUs <= endTimeUs!) continue;
    return mismatch('notes', `lane ${sourceLane(note)}: played to ${playedEndTimeUs} us, charted to ${endTimeUs} us`);
  }
  return undefined;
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

/** The long-note mode a long-note modifier gives the notes it generates; `undefined` for ADD ALL, which mixes them. */
const GENERATED_LONG_NOTE_MODES: Readonly<Record<string, 1 | 2 | 3 | undefined>> = {
  ADD_LN: 1,
  ADD_CN: 2,
  ADD_HCN: 3,
  ADD_ALL: undefined,
};

/** The FREE ZONE column each channel of KaleidBeat's zone objects draws on. */
const ZONE_OBJECT_COLUMNS: Record<string, string | undefined> = { SF: '17', SG: '17', SH: '27', SI: '27' };

/** The columns a play of the document judges zones on: the FREE ZONEs of its lane mode. */
function zoneColumnsOf(document: PlayDocument): ReadonlySet<string> {
  if (document.footPedalChannel === '17') return new Set();
  // A pedal play on channel 26 takes that lane from the 2P side and keeps the 1P FREE ZONE.
  if (document.footPedalChannel === '26') return new Set(['17']);
  return new Set(
    playModeLayoutsOf(document.laneMode).flatMap((layout) => layout.freeZones.map(({ channel }) => channel)),
  );
}

/**
 * Compares the recorded judged FREE ZONEs with those the document's zone objects place. Objects on a column that is no
 * FREE ZONE in the document's lane mode place none.
 */
function checkJudgedZones(
  zones: readonly ReplayNote[],
  document: PlayDocument,
  timing: DocumentTiming,
): ReplayChartVerification | undefined {
  const columns = zoneColumnsOf(document);
  const objects = document.notes
    .flatMap((note): DocumentZoneObject[] => {
      const channel = note.lane.toUpperCase();
      const column = ZONE_OBJECT_COLUMNS[channel];
      if (column === undefined || !columns.has(column)) return [];
      return [
        {
          column,
          paired: channel === 'SG' || channel === 'SI',
          ends: note.zoneEnd,
          measure: note.measure,
          beat: timing.beatOf(note),
          at: documentTime(timing, note),
          tail: timing.oneBeatAfter(note),
        },
      ];
    })
    .sort((left, right) => left.beat - right.beat);
  // An `#LNOBJ` object and another one at one position are one object that may end a zone.
  const merged = new Map<string, DocumentZoneObject>();
  for (const object of objects) {
    const place = `${object.column}:${object.paired}:${object.beat}`;
    const same = merged.get(place);
    if (same === undefined) merged.set(place, object);
    else if (object.ends) same.ends = true;
  }
  const freeZoneNotes = document.notes.flatMap((note) =>
    note.freeZone ? [{ column: note.lane, at: documentTime(timing, note) }] : [],
  );
  const detail = findZoneMismatch(zones, [...merged.values()], freeZoneNotes, (from, to) =>
    timing.snapBeats(from.measure, to.measure),
  );
  return detail === undefined ? undefined : mismatch('notes', detail);
}

function documentTime(timing: DocumentTiming, at: DocumentPosition): DocumentTime {
  const timeUs = timing.timeUs(at);
  return { timeUs, toleranceUs: timing.toleranceUs(at, timeUs) };
}

function checkNotes(
  replay: Pick<BeMusicReplay, 'chart' | 'play'>,
  document: PlayDocument,
  timing: DocumentTiming,
): ReplayChartVerification | undefined {
  const { chart, play } = replay;
  const modifier = play.longNotes?.modifier ?? 'OFF';
  const generates = modifier in GENERATED_LONG_NOTE_MODES;
  // A judged FREE ZONE is not a note of a lane: its objects are compared on their own.
  const zones = chart.notes.filter((note) => note.zone === true);
  const zoneMismatch = checkJudgedZones(zones, document, timing);
  if (zoneMismatch !== undefined) return zoneMismatch;
  const recorded = byLane(
    chart.notes.filter(
      (note) => note.type === 'normal' || note.type === 'long' || (note.type === 'freezone' && note.zone !== true),
    ),
    sourceLane,
  );
  const startsZone = zoneStartCheck(zones);
  const marksInner = zoneInnerCheck(zones, chart.conditionalBlocks !== undefined);
  const expected = byLane(
    document.notes.filter(
      (note) =>
        ZONE_OBJECT_COLUMNS[note.lane.toUpperCase()] === undefined &&
        // A FREE ZONE note that starts with a recorded zone is played as that zone.
        !(note.freeZone && startsZone(note.lane, documentTime(timing, note))),
    ),
    (note) => note.lane,
  );
  // A note the Long Note Override changed keeps the mode it had, which is what the document is held to.
  const override = play.longNoteOverride ?? 'AUTO';
  const zoneLanes = zoneColumnsOf(document);
  for (const lane of new Set([...recorded.keys(), ...expected.keys()])) {
    const charted = (expected.get(lane) ?? [])
      .map((note) => ({ note, timeUs: timing.timeUs(note) }))
      .sort((left, right) => left.timeUs - right.timeUs);
    // Rows that a very fast tempo put in one microsecond are in the order of the notes' numbers.
    const notes = (recorded.get(lane) ?? []).sort(
      (left, right) => left.timeUs - right.timeUs || (left.alternate ?? 0) - (right.alternate ?? 0),
    );
    if (play.extraNotes !== undefined) dropUnplayedExtraNotes(notes, charted, chart);
    // No note on a FREE ZONE column is scored, whichever channel it is written on, and the engine plays several of them
    // at one time as one.
    if (zoneLanes.has(lane)) {
      if (notes.some((note) => note.type !== 'freezone')) return mismatch('notes', `lane ${lane}: a scored note`);
      continue;
    }
    if (notes.length !== charted.length)
      return mismatch('notes', `lane ${lane}: ${notes.length} notes, document ${charted.length}`);
    for (const [index, { note: source, timeUs }] of charted.entries()) {
      const note = notes[index]!;
      if (Math.abs(note.timeUs - timeUs) > timing.toleranceUs(source, timeUs))
        return mismatch('notes', `lane ${lane} note ${index}: ${note.timeUs} us, document ${Math.round(timeUs)} us`);
      if (note.type === 'freezone') return mismatch('notes', `lane ${lane} note ${index}: type`);
      if (!marksInner(note, lane, source.end === undefined))
        return mismatch('notes', `lane ${lane} note ${index}: inner note of a zone`);
      const mode = note.sourceLNMode ?? note.lnMode ?? chart.lnMode;
      if (note.type === 'long') {
        const played = note.lnMode ?? chart.lnMode;
        if (played !== resolveOverriddenLongNoteMode(override, mode) || note.sourceLNMode === played)
          return mismatch('notes', `lane ${lane} note ${index}: long-note override`);
      }
      if (source.end === undefined) {
        if (note.type === 'normal' && note.generatedLongNote !== true && note.tailRemoved !== true) continue;
        // A generated long note: only under a modifier that generates them, flagged as one, in the modifier's mode and
        // ending before the lane's next note.
        const generatedMode = GENERATED_LONG_NOTE_MODES[modifier];
        const nextTimeUs = notes[index + 1]?.timeUs ?? Number.POSITIVE_INFINITY;
        if (
          !generates ||
          note.type !== 'long' ||
          note.generatedLongNote !== true ||
          note.endTimeUs === undefined ||
          note.endTimeUs < note.timeUs ||
          note.endTimeUs > nextTimeUs ||
          (generatedMode !== undefined && mode !== generatedMode)
        )
          return mismatch('notes', `lane ${lane} note ${index}: type`);
        continue;
      }
      // A tail the modifier removes: every long note under REMOVE, charge notes under LEGACY. A chart that leaves its
      // long-note mode open reads as mode 1 in the document and may be played in another (below).
      const removable =
        modifier === 'REMOVE' ||
        (modifier === 'LEGACY' && (source.lnMode === 2 || (source.lnMode === 1 && mode === 2)));
      if (removable && note.type === 'normal' && note.tailRemoved === true) continue;
      const endTimeUs = timing.timeUs(source.end);
      if (
        note.type !== 'long' ||
        note.generatedLongNote === true ||
        note.endTimeUs === undefined ||
        Math.abs(note.endTimeUs - endTimeUs) > timing.toleranceUs(source.end, endTimeUs) ||
        // beatoraja's LN MODE and a course's long-note constraint choose the mode of a chart that names none, which
        // the document holds as mode 1; a mode the chart names is the only one.
        (mode !== source.lnMode && source.lnMode !== 1)
      )
        return mismatch('notes', `lane ${lane} note ${index}: long note`);
    }
  }
  return undefined;
}

/**
 * Takes the notes that EXTRA NOTE made in a `#DEFAULT` branch the play left out of `notes`, those of a lane in time order.
 * The play had none of them, so it is no assisted one for them, and they are compared with a document that lacks them.
 */
function dropUnplayedExtraNotes(
  notes: ReplayNote[],
  charted: readonly { readonly timeUs: number }[],
  { conditionalBlocks }: Pick<ReplayChart, 'conditionalBlocks'>,
): void {
  const isUnplayed = (at: number): boolean => at >= 0 && !isReplayNotePlayed(notes[at]!, conditionalBlocks);
  for (const [index, { timeUs }] of charted.entries()) {
    const distance = (at: number): number => Math.abs(notes[at]!.timeUs - timeUs);
    // EXTRA NOTE fills open cells only, so the note nearest to a charted one is that one.
    while (notes.length > charted.length && isUnplayed(index) && distance(index + 1) < distance(index))
      notes.splice(index, 1);
  }
  while (notes.length > charted.length && isUnplayed(notes.length - 1)) notes.pop();
}

/** Whether a recorded mine or potion is one of this damage: a potion refills the gauge by what it is below zero. */
function isMine({ type, recovery = 0 }: ReplayNote, damage: number): boolean {
  return type === 'potion' ? damage <= 0 && sameValue(recovery, -damage) : damage >= 0;
}

/**
 * The notes a play is held to: those of the document. A long note of a NONSTOP play too short for its rounding has no end
 * there, so it gets back the one the stitched chart has, at the note's own position.
 */
function listNotes({ notes }: PlayDocument, stitched: ResolvedChart | undefined): DocumentNote[] {
  if (stitched === undefined) return notes;
  const played = byLane(stitched.notes, ({ channel }) => channel);
  return [...byLane(notes, ({ lane }) => lane)].flatMap(([lane, charted]) => {
    const inLane = [...(played.get(lane) ?? [])].sort((left, right) => left.beat - right.beat);
    if (inLane.length !== charted.length) return charted;
    return [...charted]
      .sort((left, right) => left.measure - right.measure || left.position - right.position)
      .map((note, index) => {
        const { seconds, endSeconds, lnMode = 1 } = inLane[index]!;
        // One without any length is played as a tap.
        return note.end === undefined && endSeconds !== undefined && endSeconds > seconds
          ? { ...note, end: note, lnMode }
          : note;
      });
  });
}

/**
 * The mines and potions a play is held to: those of the document, or of the stitched chart in a NONSTOP play. The
 * document leaves one out where its rounding puts the mine under a note, such as right behind the end of a long note.
 */
function listMines({ mines }: PlayDocument, stitched: ResolvedChart | undefined): PlayDocument['mines'] {
  if (stitched === undefined) return mines;
  const toMine = ({ event, channel }: ResolvedNote, damage: number): PlayDocument['mines'][number] => ({
    measure: event.measure,
    position: event.position[0] / event.position[1],
    lane: channel,
    damage,
  });
  return [
    ...stitched.mines.map((mine) => toMine(mine, mine.damage ?? 0)),
    // As in the document, a potion is a mine with a negative damage.
    ...stitched.potions.map((potion) => toMine(potion, -(potion.recovery ?? 0))),
  ];
}

function checkMines(
  replay: Pick<BeMusicReplay, 'chart' | 'play'>,
  documentMines: PlayDocument['mines'],
  timing: DocumentTiming,
  departureUs: number,
): ReplayChartVerification | undefined {
  const { chart, play } = replay;
  const removes = play.mines?.modifier === 'REMOVE';
  // A mine modifier that adds, the chart's ADDMINE and LR2's ADD MINES place mines of their own among the chart's.
  const adds =
    (play.mines !== undefined && !removes) ||
    chart.chartPlayOptions?.options.addMine !== undefined ||
    (play.lr2Mania?.addMines ?? 0) > 0;
  const recorded = byLane(
    // A potion is listed among the chart's mines (with a negative damage) and outlives mine REMOVE.
    chart.notes.filter((note) => note.type === 'mine' || note.type === 'potion'),
    sourceLane,
  );
  const expected = byLane(documentMines, (mine) => mine.lane);
  let removed = 0;
  let potions = 0;
  for (const lane of new Set([...recorded.keys(), ...expected.keys()])) {
    const mines = (recorded.get(lane) ?? []).sort((left, right) => left.timeUs - right.timeUs);
    const charted = (expected.get(lane) ?? [])
      .map((mine) => ({ mine, timeUs: timing.timeUs(mine) }))
      .sort((left, right) => left.timeUs - right.timeUs);
    // Both lists are in time order, so the charted mines are matched in one pass; a recorded mine between two of them
    // is an added one.
    let next = 0;
    for (const [index, { mine, timeUs }] of charted.entries()) {
      const toleranceUs = timing.toleranceUs(mine, timeUs);
      let at = next;
      const isCharted = (found: ReplayNote): boolean =>
        found.timeUs >= timeUs - toleranceUs && isMine(found, mine.damage);
      while (adds && at < mines.length && mines[at]!.timeUs <= timeUs + toleranceUs && !isCharted(mines[at]!)) at += 1;
      const found = mines[at];
      if (found !== undefined && found.timeUs <= timeUs + toleranceUs && isCharted(found)) {
        next = at + 1;
        if (found.type === 'potion') potions += 1;
        continue;
      }
      if (!removes || mine.damage < 0) return mismatch('mines', `lane ${lane} mine ${index}`);
      // The document does not tell the mines of a `#DEFAULT` branch the play left, which the replay does not count.
      if (timeUs < departureUs - toleranceUs) removed += 1;
    }
    if (!adds && next !== mines.length)
      return mismatch('mines', `lane ${lane}: ${mines.length} mines, document ${charted.length}`);
  }
  if (chart.notes.filter((note) => note.type === 'potion').length !== potions)
    return mismatch('mines', 'a potion the document does not have');
  // The notes cannot show a mine that is gone, and the number of them decides the assist class. The number also holds the
  // mines the document does not list: those an option added and those of the `#CONDITIONAL` branches taken. A replay from
  // before the number was that of the branches taken has the mines of every branch in it.
  if (play.mines?.modifier === 'REMOVE') {
    const isExact = !adds && chart.conditionalBlocks === undefined;
    if (isExact ? removed !== play.mines.removed : removed > play.mines.removed)
      return mismatch('mines', `mine modifier removed ${removed} mines, replay reports ${play.mines.removed}`);
  }
  return undefined;
}

// Per-second, per-category note distribution analysis for a parsed BMS chart.
//
// Mirrors beatoraja's `SkinNoteDistributionGraph.updateData()` (TYPE_NORMAL = 0): for each
// 1-second bucket of chart playback, count notes split into seven categories whose colors
// the upstream renderer hard-codes. The same chart walk also extracts the BPM transitions
// (timeline-ordered `(timeMs, bpm)` segments) since `SkinBPMGraph` plots the same curve at
// the same destination box.
//
// Output is consumed by the select / decide / play scenes' `notes-graph` (judgegraph type=0)
// and `bpmgraph` destinations. Caches at the host level keyed by `song.id` — the analysis
// is pure-data and stable for the chart's lifetime.

import {
  countBeatorajaNote,
  getPlayModeLayouts,
  isCountedNote,
  resolveChartMainBPM,
  type ResolvedChart,
  type ResolvedNote,
} from '@be-music/chart-model';
import {
  beatorajaNoteGraphHeight,
  BeatorajaJudgeStateTracker,
  type BeatorajaJudgeGraphNote,
} from '@be-music/skin-beatoraja/scene';
import { beatorajaLastTimeMs, MAX_ANALYSIS_DURATION_MS } from './density.ts';
import { isBeatorajaScratchLane } from './note-counts.ts';
import { resolveBeatorajaInitialBPM } from './timing.ts';

/**
 * Note distribution category indices. Mirrors `SkinNoteDistributionGraph.JGRAPH[0]` —
 * the order doubles as the stack order (cat 0 stacks at the bottom of each bar).
 */
export const NOTE_DISTRIBUTION_CATEGORIES = {
  /** Scratch lane (lane 6) LN-end note. */
  SCRATCH_LN_END: 0,
  /** Scratch lane LN body — counts every bucket the LN spans. */
  SCRATCH_LN_BODY: 1,
  /** Scratch lane normal (single-tap) note. */
  SCRATCH_NORMAL: 2,
  /** Key lane (everything except scratch) LN-end note. */
  KEY_LN_END: 3,
  /** Key lane LN body — counts every bucket the LN spans. */
  KEY_LN_BODY: 4,
  /** Key lane normal note. */
  KEY_NORMAL: 5,
  /** Mine note (any lane). */
  MINE: 6,
} as const;

const NOTE_DISTRIBUTION_CATEGORY_COUNT = 7;

/**
 * BPM transition point produced by the chart walk. `timeMs = 0` for the chart's initial
 * BPM; subsequent entries are at the millisecond offset of each `#BPMxx` change event in
 * playback time order. STOP events produce a synthetic `(stopStart, 0)` entry per the
 * upstream `SkinBPMGraph` convention so the BPM graph can render the magenta stop line.
 */
export interface BeatorajaBPMSegment {
  /** Wallclock millisecond offset from chart start. */
  timeMs: number;
  /** BPM value applying from `timeMs` onward (= 0 = stop). */
  bpm: number;
}

export interface BeatorajaChartNoteDistribution {
  /**
   * One bucket per second of chart playback up to `totalMs` and one more, as `SongInformation` counts them; none for a
   * chart without anything in it or one beatoraja finds too long to analyse. Each entry is a 7-element array indexed by
   * {@link NOTE_DISTRIBUTION_CATEGORIES}.
   */
  buckets: ReadonlyArray<ReadonlyArray<number>>;
  /** The graph's height in notes ({@link beatorajaNoteGraphHeight}). */
  maxCount: number;
  /**
   * The notes a judgment each falls to, in chart time ({@link listJudgeGraphNotes}). The judge graphs (`judgegraph[]`
   * types 1 and 2) follow them.
   */
  judgedNotes: readonly BeatorajaJudgeGraphNote[];
  /** Whether the chart is for 9 keys (`Mode.POPN_9K`), whose judge graphs have colours of their own. */
  popn: boolean;
  /** The chart's end in ms: its last note, mine, invisible object, BGM or BGA image ({@link beatorajaLastTimeMs}). */
  totalMs: number;
  /** BPM transitions in playback time order. First entry is at `timeMs = 0`. */
  bpmSegments: ReadonlyArray<BeatorajaBPMSegment>;
  /**
   * The chart's main BPM, the BPM the most judged notes sit at (`resolveChartMainBPM`, the one
   * rule HS-FIX and the replay read too), else the initial BPM for a chart without notes.
   */
  mainBPM: number;
}

/** The judge graphs (`judgegraph[]` types 1 and 2) of a chart's notes, none of them judged yet. */
export function trackBeatorajaJudgeStates({
  judgedNotes,
  buckets,
  totalMs,
  popn,
}: BeatorajaChartNoteDistribution): BeatorajaJudgeStateTracker {
  // The judge graphs count from the chart itself, which leaves them a second shorter than the note graph.
  const seconds = buckets.length > 0 ? Math.floor(totalMs / 1000) + 1 : 0;
  return new BeatorajaJudgeStateTracker(judgedNotes, seconds, totalMs, popn);
}

/**
 * Counts a chart's notes per second of its time and category, and lists its BPM changes and STOPs, for the judgegraph
 * elements and the skin's BPM numbers. The bpmgraph elements plot `computeBeatorajaBPMGraph`.
 *
 * Mirrors `SkinNoteDistributionGraph.updateData()` for the categories: a long note's body counts in every second it
 * spans, and under LN its last second counts as the end instead. FREE ZONE, which beatoraja drops, is not in the note
 * graph. The main BPM is the chart's (`resolveChartMainBPM`).
 */
export function computeBeatorajaChartNoteDistribution(resolved: ResolvedChart): BeatorajaChartNoteDistribution {
  const initialBPM = resolveBeatorajaInitialBPM(resolved.source);
  const bpmSegments = collectBPMSegments(resolved, initialBPM);
  const popn = resolved.playVariant === '9';

  const cells: { readonly second: number; readonly category: number }[] = [];
  const judgedNotes: BeatorajaJudgeGraphNote[] = [];
  const add = (ms: number, category: number): void => {
    cells.push({ second: Math.max(0, Math.floor(ms / 1000)), category });
  };
  for (const note of resolved.notes) {
    judgedNotes.push(...listJudgeGraphNotes(note, resolved));
    const count = countBeatorajaNote(note);
    if (count === 0) continue;
    const startMs = secondsToMs(note.seconds);
    const scratch = isBeatorajaScratchLane(note.channel, resolved);
    if (note.kind !== 'ln' || note.endSeconds === undefined) {
      add(startMs, scratch ? NOTE_DISTRIBUTION_CATEGORIES.SCRATCH_NORMAL : NOTE_DISTRIBUTION_CATEGORIES.KEY_NORMAL);
      continue;
    }
    const endMs = secondsToMs(note.endSeconds);
    const body = scratch ? NOTE_DISTRIBUTION_CATEGORIES.SCRATCH_LN_BODY : NOTE_DISTRIBUTION_CATEGORIES.KEY_LN_BODY;
    const end = scratch ? NOTE_DISTRIBUTION_CATEGORIES.SCRATCH_LN_END : NOTE_DISTRIBUTION_CATEGORIES.KEY_LN_END;
    const endSecond = Math.floor(endMs / 1000);
    for (let second = Math.floor(startMs / 1000); second < endSecond; second += 1) add(second * 1000, body);
    // The end of a CN or HCN, a note of its own, counts with the body.
    add(endMs, count === 2 ? body : end);
  }
  for (const mine of resolved.mines) add(secondsToMs(mine.seconds), NOTE_DISTRIBUTION_CATEGORIES.MINE);

  // A chart with nothing in it has no seconds, so its graphs stay hidden, and one too long to analyse is left empty.
  const lastMs = beatorajaLastTimeMs(resolved);
  const totalMs = Math.max(0, lastMs ?? 0);
  const hasSeconds = (lastMs !== undefined || bpmSegments.length > 1) && totalMs <= MAX_ANALYSIS_DURATION_MS;
  const secondCount = hasSeconds ? Math.floor(totalMs / 1000) + 2 : 0;
  const buckets = Array.from({ length: secondCount }, () =>
    Array.from({ length: NOTE_DISTRIBUTION_CATEGORY_COUNT }, () => 0),
  );
  for (const { second, category } of cells) if (second < secondCount) buckets[second]![category]! += 1;
  const maxCount = beatorajaNoteGraphHeight(buckets.map((bucket) => bucket.reduce((sum, count) => sum + count, 0)));

  // The chart's main BPM: one rule for the graph, the skin's main-BPM numbers, HS-FIX and the replay.
  const mainBPM = resolveChartMainBPM(resolved) ?? initialBPM;

  return { buckets, maxCount, totalMs, bpmSegments, mainBPM, judgedNotes, popn };
}

/**
 * The notes of the judge graphs that `note` gives, one for each judgment it gets in a play: a tap, a long note from its
 * head to its end, and the end of a CN or HCN as a note of its own. A FREE ZONE and a tap inside a judged zone get no
 * judgment. A judged zone gets one, at its end, on the scratch lane beside its column.
 */
function listJudgeGraphNotes(
  note: ResolvedNote,
  { playVariant }: Pick<ResolvedChart, 'playVariant'>,
): BeatorajaJudgeGraphNote[] {
  if (!isCountedNote(note)) return [];
  const { channel } = note;
  const startMs = secondsToMs(note.seconds);
  if (note.kind !== 'ln' || note.endSeconds === undefined) return [{ channel, startMs, endMs: startMs }];
  const endMs = secondsToMs(note.endSeconds);
  if (note.judgedZone === true) {
    const zone = getPlayModeLayouts(playVariant)[0]!.freeZones.find((column) => column.channel === channel);
    return [{ channel: zone?.scratch ?? channel, startMs: endMs, endMs }];
  }
  // Under LN the head's judgment covers the whole note.
  if (countBeatorajaNote(note) === 1) return [{ channel, startMs, endMs }];
  return [
    { channel, startMs, endMs: startMs, head: true },
    { channel, startMs: endMs, endMs },
  ];
}

/** Chart seconds in ms, without the float error that would put a note on a second's edge in the second before. */
function secondsToMs(seconds: number): number {
  return Math.round(seconds * 1e6) / 1e3;
}

/** The BPM changes in time order from the header's, a STOP as BPM 0 from its start to the BPM after it. */
function collectBPMSegments({ timing }: ResolvedChart, initialBPM: number): BeatorajaBPMSegment[] {
  const segments: BeatorajaBPMSegment[] = [{ timeMs: 0, bpm: initialBPM }];
  const { tempoPoints, stopPoints } = timing;
  let stopIndex = 0;
  let bpm = initialBPM;
  const addStopsBefore = (beat: number): void => {
    for (; stopIndex < stopPoints.length && stopPoints[stopIndex]!.beat < beat; stopIndex += 1) {
      const stop = stopPoints[stopIndex]!;
      if (!(stop.seconds > 0)) continue;
      // Stops on one beat follow one another.
      const timeMs = Math.max(timing.beatToSeconds(stop.beat) * 1000, segments.at(-1)!.timeMs);
      segments.push({ timeMs, bpm: 0 }, { timeMs: timeMs + stop.seconds * 1000, bpm });
    }
  };
  for (const point of tempoPoints) {
    addStopsBefore(point.beat);
    // The header's own point, or one of a header without a BPM above 0, which beatoraja reads as 130.
    if (!(point.bpm > 0) || (point.beat <= 0 && point.bpm === bpm)) continue;
    bpm = point.bpm;
    segments.push({ timeMs: Math.max(timing.beatToSeconds(point.beat) * 1000, segments.at(-1)!.timeMs), bpm });
  }
  addStopsBefore(Number.POSITIVE_INFINITY);
  return segments;
}

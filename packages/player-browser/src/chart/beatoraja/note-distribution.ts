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
  isCountedNote,
  resolveChart,
  resolveChartMainBPM,
  type ResolveChartOptions,
  type ResolvedChart,
} from '@be-music/chart-model';
import { normalizeChannel, type BeMusicJSON } from '@be-music/chart-source';
import {
  beatorajaNoteGraphHeight,
  BeatorajaJudgeStateTracker,
  type BeatorajaJudgeGraphNote,
} from '@be-music/skin-beatoraja/scene';
import { beatorajaLastTimeMs, MAX_ANALYSIS_DURATION_MS } from './density.ts';
import {
  collectBeatorajaChartTimingEntries,
  hasBeatorajaEventValue,
  resolveBeatorajaInitialBPM,
  type BeatorajaChartTimingEntry,
} from './timing.ts';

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
   * chart without anything in it or one beatoraja finds too long to analyse. Each entry is a 7-element array indexed by {@link NOTE_DISTRIBUTION_CATEGORIES}.
   */
  buckets: ReadonlyArray<ReadonlyArray<number>>;
  /** The graph's height in notes ({@link beatorajaNoteGraphHeight}). */
  maxCount: number;
  /**
   * The notes a judgment each falls to, in chart time: every tap, long note (from its head to its end) and, for a CN or
   * HCN, its end as a note of its own. Mines are not among them. The judge graphs (`judgegraph[]` types 1 and 2) follow
   * them.
   */
  judgedNotes: readonly BeatorajaJudgeGraphNote[];
  /** Whether the chart is for 9 keys (`Mode.POPN_9K`), whose judge graphs have colours of their own. */
  popn: boolean;
  /** The chart's end in ms: its last note, mine, invisible object, BGM or BGA image ({@link beatorajaLastTimeMs}). */
  totalMs: number;
  /** BPM transitions in playback time order. First entry is at `timeMs = 0`. */
  bpmSegments: ReadonlyArray<BeatorajaBPMSegment>;
  /**
   * What the BPM graph plots: the BPM times its `#SCROLL` from `timeMs` on, 0 from a STOP to the next thing in the chart.
   */
  speedSegments: ReadonlyArray<BeatorajaBPMSegment>;
  /**
   * The chart's main BPM, the BPM the most judged notes sit at (`resolveChartMainBPM`, the one
   * rule HS-FIX and the replay read too), else the initial BPM for a chart without notes.
   * Beatoraja's BPM graph normalises the y axis around this value, so segments at `mainBPM`
   * paint at the vertical centre and segments at half / double map to the bottom / top edges.
   */
  mainBPM: number;
  /** The lowest of {@link speedSegments} over 0, which the BPM graph colours as the minimum BPM. */
  minBPM: number;
  /** The highest of {@link speedSegments}. */
  maxBPM: number;
}

/**
 * The distribution of a play held at one BPM (scroll REMOVE), the one the chart starts at without `bpm`: the notes keep
 * their times, and the tempo has no changes and no STOPs.
 */
export function holdBeatorajaDistributionBPM(
  distribution: BeatorajaChartNoteDistribution,
  bpm: number = distribution.bpmSegments.filter((segment) => segment.timeMs === 0 && segment.bpm > 0).at(-1)?.bpm ??
    distribution.mainBPM,
): BeatorajaChartNoteDistribution {
  const segments = [{ timeMs: 0, bpm }];
  return {
    ...distribution,
    bpmSegments: segments,
    speedSegments: segments,
    mainBPM: bpm,
    minBPM: bpm,
    maxBPM: bpm,
  };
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
 * Counts a chart's notes per second of its time and category, and lists its BPM changes and STOPs, for the bpmgraph and
 * judgegraph elements.
 *
 * Mirrors `SkinNoteDistributionGraph.updateData()` for the categories and `SkinBPMGraph.updateGraph` for the speed
 * segments: a long note's body counts in every second it spans, and under LN its last second counts as the end
 * instead. The notes are the resolved chart's (`resolveChart`), so `#LNOBJ` ends, `#LNTYPE` pairs and bmson lengths
 * read as they play. The main BPM is the chart's (`resolveChartMainBPM`), which `SkinBPMGraph` counts the same way.
 * `options` tells how the chart is played: its path (`.pms` is 9 keys) or its play variant.
 */
export function computeBeatorajaChartNoteDistribution(
  chart: BeMusicJSON,
  options: Pick<ResolveChartOptions, 'chartPath' | 'playVariant'> = {},
): BeatorajaChartNoteDistribution {
  const initialBPM = resolveBeatorajaInitialBPM(chart);
  const timingEntries = collectBeatorajaChartTimingEntries(chart);
  const bpmSegments = collectBPMSegments(timingEntries, initialBPM);
  const resolved = resolveChart(chart, options);
  const speedSegments = collectSpeedSegments(resolved, timingEntries, initialBPM);
  const popn = resolved.playVariant === '9';
  const isScratch = (channel: string): boolean => channel[1] === '6' && !popn;

  const cells: { readonly second: number; readonly category: number }[] = [];
  const judgedNotes: BeatorajaJudgeGraphNote[] = [];
  const add = (ms: number, category: number): void => {
    cells.push({ second: Math.max(0, Math.floor(ms / 1000)), category });
  };
  for (const note of resolved.notes) {
    const { channel } = note;
    const startMs = secondsToMs(note.seconds);
    const scratch = isScratch(channel);
    if (note.kind !== 'ln' || note.endSeconds === undefined) {
      add(startMs, scratch ? NOTE_DISTRIBUTION_CATEGORIES.SCRATCH_NORMAL : NOTE_DISTRIBUTION_CATEGORIES.KEY_NORMAL);
      if (isCountedNote(note)) judgedNotes.push({ channel, startMs, endMs: startMs });
      continue;
    }
    const endMs = secondsToMs(note.endSeconds);
    // A CN's or HCN's end is judged on its own; under LN the head's judgment covers the whole note.
    const endIsJudged = note.lnMode === 2 || note.lnMode === 3;
    const body = scratch ? NOTE_DISTRIBUTION_CATEGORIES.SCRATCH_LN_BODY : NOTE_DISTRIBUTION_CATEGORIES.KEY_LN_BODY;
    const end = scratch ? NOTE_DISTRIBUTION_CATEGORIES.SCRATCH_LN_END : NOTE_DISTRIBUTION_CATEGORIES.KEY_LN_END;
    const endSecond = Math.floor(endMs / 1000);
    for (let second = Math.floor(startMs / 1000); second < endSecond; second += 1) add(second * 1000, body);
    add(endMs, endIsJudged ? body : end);
    if (endIsJudged) {
      judgedNotes.push({ channel, startMs, endMs: startMs, head: true }, { channel, startMs: endMs, endMs });
    } else {
      judgedNotes.push({ channel, startMs, endMs });
    }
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

  // The lowest and the highest speed, without the stops.
  let minBPM = Number.POSITIVE_INFINITY;
  let maxBPM = 0;
  for (const seg of speedSegments) {
    if (seg.bpm <= 0) continue;
    if (seg.bpm < minBPM) minBPM = seg.bpm;
    if (seg.bpm > maxBPM) maxBPM = seg.bpm;
  }
  if (!Number.isFinite(minBPM)) minBPM = initialBPM;
  if (maxBPM <= 0) maxBPM = initialBPM;

  return { buckets, maxCount, totalMs, bpmSegments, speedSegments, mainBPM, minBPM, maxBPM, judgedNotes, popn };
}

/** Chart seconds in ms, without the float error that would put a note on a second's edge in the second before. */
function secondsToMs(seconds: number): number {
  return Math.round(seconds * 1e6) / 1e3;
}

/** The BPM changes in time order from the header's, a STOP as BPM 0 from its start to the BPM after it. */
function collectBPMSegments(
  timingEntries: readonly BeatorajaChartTimingEntry[],
  initialBPM: number,
): BeatorajaBPMSegment[] {
  const segments: BeatorajaBPMSegment[] = [{ timeMs: 0, bpm: initialBPM }];
  let bpm = initialBPM;
  let timeMs = 0;
  let cursorBeat = 0;
  for (const entry of timingEntries) {
    if (entry.beat > cursorBeat) {
      timeMs += ((entry.beat - cursorBeat) * 60_000) / bpm;
      cursorBeat = entry.beat;
    }
    if (entry.kind === 'bpm') {
      bpm = entry.bpm;
      segments.push({ timeMs, bpm });
    } else {
      segments.push({ timeMs, bpm: 0 });
      timeMs += (entry.durationBeats * 60_000) / bpm;
      segments.push({ timeMs, bpm });
    }
  }
  return segments;
}

/** The channels whose objects make a timeline of their own in beatoraja's model, beside the bar lines. */
const TIMELINE_CHANNEL = /^(?:01|03|04|07|08|09|SC|[1-6DE][1-9])$/;

/**
 * The speeds of a BPM graph (`SkinBPMGraph.updateGraph`): the BPM times the scroll, looked at on every timeline of the
 * chart. A STOP is 0 from its own timeline to the next one, which comes after the STOP has ended.
 */
function collectSpeedSegments(
  resolved: ResolvedChart,
  timingEntries: readonly BeatorajaChartTimingEntry[],
  initialBPM: number,
): BeatorajaBPMSegment[] {
  const changes = new Map<number, { bpm?: number; scroll?: number; stopBeats?: number }>();
  const changeAt = (beat: number): { bpm?: number; scroll?: number; stopBeats?: number } => {
    let change = changes.get(beat);
    if (change === undefined) changes.set(beat, (change = {}));
    return change;
  };
  for (const beat of resolved.barLines) changeAt(beat);
  for (const event of resolved.sortedEvents) {
    if (hasBeatorajaEventValue(event.value) && TIMELINE_CHANNEL.test(normalizeChannel(event.channel))) {
      changeAt(resolved.beatResolver.eventToBeat(event));
    }
  }
  for (const { beat, speed } of resolved.scroll) changeAt(beat).scroll = speed;
  for (const entry of timingEntries) {
    const change = changeAt(entry.beat);
    if (entry.kind === 'bpm') change.bpm = entry.bpm;
    else change.stopBeats = (change.stopBeats ?? 0) + entry.durationBeats;
  }

  const segments: BeatorajaBPMSegment[] = [{ timeMs: 0, bpm: initialBPM }];
  let bpm = initialBPM;
  let scroll = 1;
  let speed = initialBPM;
  let timeMs = 0;
  let cursorBeat = 0;
  for (const [beat, change] of [...changes].sort(([left], [right]) => left - right)) {
    if (beat > cursorBeat) {
      timeMs += ((beat - cursorBeat) * 60_000) / bpm;
      cursorBeat = beat;
    }
    bpm = change.bpm ?? bpm;
    scroll = change.scroll ?? scroll;
    const stopBeats = change.stopBeats ?? 0;
    const next = stopBeats > 0 ? 0 : bpm * scroll;
    if (next !== speed) {
      speed = next;
      segments.push({ timeMs, bpm: speed });
    }
    timeMs += (stopBeats * 60_000) / bpm;
  }
  return segments;
}

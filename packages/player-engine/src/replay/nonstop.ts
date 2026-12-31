import { resolveChart, type RandomDraw, type ResolvedNote } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import type { NonstopConnection } from '../course/definition.ts';
import type { NonstopStitchMap } from '../course/nonstop/compose.ts';
import type { NONSTOP_STITCH_VERSION } from '../course/nonstop/stitch-version.ts';
import { resolveCourseCarry } from './course-carry.ts';
import { resolveReplayQuitUs } from './end.ts';
import type { BeMusicReplay, ReplayChart, ReplayCourseCarry, ReplayNote } from './format.ts';
import { resolveReplayJudgedAtUs } from './judged-time.ts';
import { cutNonstopStage } from './nonstop-cut.ts';
import { countReplayGaugeNotes } from './rulesets.ts';
import { simulateReplay, type SimulateReplayOptions } from './simulate.ts';
import { resolveReplaySourceChannel } from './source-channel.ts';
import { toMicroseconds } from '../microseconds.ts';

/**
 * A NONSTOP course run (`BeMusicCourseReplay.nonstop`): the play of the stitched chart, which is what was judged, and
 * where each stage sat in it. A stage has no replay of its own in the file: it is cut out of the play when it is needed
 * ({@link splitNonstopReplay}), so its result can not disagree with the run's (ADR 0076).
 */
export interface ReplayNonstopRun {
  connections: NonstopConnection[];
  placement: 'intended' | 'lr2';
  /** The stitching rules the stitched chart was built by. A run of other rules cannot be rebuilt, so it is not read. */
  stitch: typeof NONSTOP_STITCH_VERSION;
  /** The stitched play, as recorded: authoritative for the course result. */
  replay: BeMusicReplay;
  stages: ReplayNonstopStage[];
  /** The stage each note of {@link replay} belongs to, by the note's position in `replay.chart.notes`. */
  noteStages: number[];
}

/** One stage of a NONSTOP run: its chart, and where it sat in the stitched play. */
export interface ReplayNonstopStage extends ReplayNonstopStagePlacement {
  /** The stage's own chart, which keys the course and names a stage cut out of the play. */
  chart: NonstopStageChartFacts;
}

/** Where one stage sat in a stitched NONSTOP play, in its µs clock. */
export interface ReplayNonstopStagePlacement {
  /** Stitched time of the stage's own time zero. */
  offsetUs: number;
  /** The span the stage owned: from the previous boundary to its own (open for the last stage). */
  windowStartUs: number;
  windowEndUs?: number;
  /** FIT's time-stretch the stage was played at (1 without FIT). */
  rate: number;
  /**
   * The `#RANDOM` / `#SWITCH` draws the stage chart was resolved with before stitching, as `play.randomDraws` records a
   * single play's. With the stage's source chart they rebuild the stitched chart (the Scoreboard verifies a NONSTOP run
   * that way). Absent for a chart without control flow.
   */
  randomDraws?: RandomDraw[];
}

/**
 * The {@link ReplayNonstopStagePlacement}s of a stitched chart's map, with each stage's `#RANDOM` / `#SWITCH` draws when
 * `stageDraws` gives them (one list per stage; an empty list records none).
 */
export function resolveNonstopReplayStages(
  map: NonstopStitchMap,
  stageDraws: ReadonlyArray<readonly RandomDraw[] | undefined> = [],
): ReplayNonstopStagePlacement[] {
  return map.stages.map((stage, index) => {
    const draws = stageDraws[index];
    return {
      offsetUs: toMicroseconds(stage.placement.offsetSeconds),
      windowStartUs: toMicroseconds(stage.windowStart),
      ...(Number.isFinite(stage.windowEnd) ? { windowEndUs: toMicroseconds(stage.windowEnd) } : {}),
      rate: stage.placement.rate,
      ...(draws !== undefined && draws.length > 0 ? { randomDraws: draws.map((draw) => ({ ...draw })) } : {}),
    };
  });
}

/**
 * The stage of every note of a stitched replay, in the order of its notes. A judged or invisible note belongs to the stage whose
 * keysound it plays (the stitched keys are per stage); a mine, whose value is its damage, and a judged FREE ZONE, which
 * plays none, to the stage whose window it falls in. Notes are matched to the stitched chart by time and by the lane the
 * chart has them on (`sourceChannel`), since a replay lists them after the lane options moved them. A note the chart
 * does not have there, one a play option made, goes to the stage whose window it falls in.
 */
export function resolveNonstopNoteStages(
  stitchedChart: BeMusicJSON,
  map: NonstopStitchMap,
  notes: readonly ReplayNote[],
): number[] {
  const stageOfKey = new Map<string, number>();
  map.stages.forEach((stage, index) => stage.wavKeys.forEach((key) => stageOfKey.set(key, index)));
  const windows = resolveNonstopReplayStages(map);
  const stageAt = (timeUs: number): number => {
    const index = windows.findIndex((window) => window.windowEndUs === undefined || timeUs < window.windowEndUs);
    return index < 0 ? windows.length - 1 : index;
  };
  const resolved = resolveChart(stitchedChart);
  /** The stitched chart's notes no replay note was matched to yet, by time. */
  const pending = new Map<number, StitchedNote[]>();
  const add = (note: ResolvedNote, type: StitchedNote['type']): void => {
    const timeUs = toMicroseconds(note.seconds);
    // A judged FREE ZONE's value names no sound.
    const keyStage = note.judgedZone === true ? undefined : stageOfKey.get(note.sampleKey);
    const stitched = { type, lane: resolveReplaySourceChannel(note), stage: keyStage ?? stageAt(timeUs), taken: false };
    const others = pending.get(timeUs);
    if (others === undefined) pending.set(timeUs, [stitched]);
    else others.push(stitched);
  };
  for (const note of resolved.notes) add(note, note.kind === 'ln' ? 'long' : 'normal');
  for (const note of resolved.invisibleNotes) add(note, 'invisible');
  return notes.map((note) => {
    if (note.type === 'mine' || note.type === 'potion') return stageAt(note.timeUs);
    const type = note.type === 'freezone' ? 'long' : note.type;
    const lane = note.sourceChannel ?? note.channel;
    // Of several at one place, the replay lists the earlier stage's first.
    let match: StitchedNote | undefined;
    for (const stitched of pending.get(note.timeUs) ?? []) {
      const here = stitched.lane === lane && (stitched.type === 'invisible') === (type === 'invisible');
      if (here && !stitched.taken && (match === undefined || stitched.stage < match.stage)) match = stitched;
    }
    if (match === undefined) return stageAt(note.timeUs);
    match.taken = true;
    return match.stage;
  });
}

/** A note of the stitched chart as {@link resolveNonstopNoteStages} matches a replay's notes to it. */
interface StitchedNote {
  readonly type: 'normal' | 'long' | 'invisible';
  readonly lane: string;
  readonly stage: number;
  taken: boolean;
}

/** The facts of a stage chart its cut-out log names: what identifies it and its title. */
export type NonstopStageChartFacts = Pick<
  ReplayChart,
  'title' | 'subtitle' | 'artist' | 'genre' | 'playLevel' | 'difficulty' | 'sha256' | 'md5' | 'chartFingerprint' | 'bmd'
>;

/**
 * Cuts each reached stage out of a stitched NONSTOP replay as a self-contained single-chart log:
 *
 * - its notes and every other time of the play, from the stage's own zero (`offsetUs`), still at the FIT-stretched speed
 *   it was played at (`play.course.rate` records the stretch);
 * - the inputs that played them: a press goes to the stage of the nearest note on its lanes (to the stage whose window it
 *   falls in when its lanes have none), a release with the press it ends. After an LR2 reversal that is the time the
 *   press was judged at, on the mirrored clock;
 * - the options, view and tempo the stage began with, and their changes in its window;
 * - the state the stitched play was in when the stage began (`play.course.carryIn`), simulated under `options`;
 * - the whole play's note counts (`play.course.gaugeNotes`): the play ran on one gauge, whose values come from them.
 *
 * A stage is reached when the play got to its window. Judgments of a cut-out stage can differ from the stitched play at
 * the seams (a press there may have judged the other stage's note); the course result always comes from the stitched
 * play.
 */
export function splitNonstopReplay(
  run: Pick<ReplayNonstopRun, 'replay' | 'stages' | 'noteStages'>,
  options: Omit<SimulateReplayOptions, 'course'>,
): BeMusicReplay[] {
  const { replay, stages, noteStages } = run;
  const endUs = resolveReplayQuitUs(replay.play.end);
  const inputStages = assignInputs(replay, noteStages, stages);
  const gaugeNotes = countReplayGaugeNotes(replay);
  return stages.slice(0, countNonstopStagesReached(run)).map((stage, index) => {
    const course = { ...(replay.play.course ?? { kind: 'nonstop' as const }), rate: stage.rate, gaugeNotes };
    delete course.carryIn;
    if (index > 0) {
      course.carryIn = carryAt(replay, stage.windowStartUs, options);
    }
    return cutNonstopStage(replay, {
      index,
      stage,
      facts: stage.chart,
      notes: replay.chart.notes.filter((_note, position) => noteStages[position] === index),
      inputs: replay.inputs.filter((_input, position) => inputStages[position] === index),
      course,
      ...(endUs !== undefined && endUs < (stage.windowEndUs ?? Number.POSITIVE_INFINITY) ? { quitUs: endUs } : {}),
    });
  });
}

/** How many stages of a NONSTOP run its play got to: those whose window it reached before its last note, input or quit. */
export function countNonstopStagesReached(run: Pick<ReplayNonstopRun, 'replay' | 'stages'>): number {
  const { replay, stages } = run;
  let reachedUntil = resolveReplayQuitUs(replay.play.end);
  if (reachedUntil === undefined) {
    reachedUntil = replay.inputs.at(-1)?.timeUs ?? 0;
    for (const note of replay.chart.notes) reachedUntil = Math.max(reachedUntil, note.timeUs);
  }
  const unreached = stages.findIndex((stage, index) => index > 0 && stage.windowStartUs > reachedUntil!);
  return unreached < 0 ? stages.length : unreached;
}

/** The stage each input of a stitched play goes to (see {@link splitNonstopReplay}). */
function assignInputs(
  replay: BeMusicReplay,
  noteStages: readonly number[],
  stages: readonly ReplayNonstopStagePlacement[],
): number[] {
  const byChannel = new Map<string, IndexedReplayNote[]>();
  replay.chart.notes.forEach((note, order) => {
    if (note.type === 'mine' || note.type === 'invisible') return;
    const channel = byChannel.get(note.channel);
    if (channel === undefined) byChannel.set(note.channel, [{ note, order }]);
    else channel.push({ note, order });
  });
  for (const [channel, notes] of byChannel) {
    notes.sort((left, right) => left.note.timeUs - right.note.timeUs);
    // At the same time, the first note in the replay wins.
    byChannel.set(
      channel,
      notes.filter(({ note }, index) => note.timeUs !== notes[index - 1]?.note.timeUs),
    );
  }
  const windowStage = (timeUs: number): number => {
    const index = stages.findIndex((stage) => stage.windowEndUs === undefined || timeUs < stage.windowEndUs);
    return index < 0 ? stages.length - 1 : index;
  };
  const held = new Map<string, number>();
  return replay.inputs.map((input) => {
    const timeUs = resolveReplayJudgedAtUs(replay.chart, input.timeUs);
    if (input.action === 'up') {
      const stage = input.channels.map((channel) => held.get(channel)).find((value) => value !== undefined);
      for (const channel of input.channels) held.delete(channel);
      return stage ?? windowStage(timeUs);
    }
    let nearest: IndexedReplayNote | undefined;
    for (const channel of input.channels) {
      const notes = byChannel.get(channel);
      if (notes === undefined) continue;
      const found = findNearestInputNote(notes, timeUs);
      if (nearest === undefined || Math.abs(found.note.timeUs - timeUs) < Math.abs(nearest.note.timeUs - timeUs)) {
        nearest = found;
      }
    }
    const stage = (nearest !== undefined ? noteStages[nearest.order] : undefined) ?? windowStage(timeUs);
    for (const channel of input.channels) held.set(channel, stage);
    return stage;
  });
}

interface IndexedReplayNote {
  note: ReplayNote;
  order: number;
}

/** Finds the nearest note in a nonempty lane sorted by time, with one note per timestamp. */
function findNearestInputNote(notes: readonly IndexedReplayNote[], timeUs: number): IndexedReplayNote {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (notes[mid]!.note.timeUs < timeUs) lo = mid + 1;
    else hi = mid;
  }
  const before = notes[lo - 1];
  const after = notes[lo];
  if (before === undefined) return after!;
  if (after === undefined) return before;
  const earlierDistance = timeUs - before.note.timeUs;
  const laterDistance = after.note.timeUs - timeUs;
  return earlierDistance < laterDistance || (earlierDistance === laterDistance && before.order < after.order)
    ? before
    : after;
}

/** The gauges and combo a stitched play had reached at `timeUs`: the play simulated up to that point. */
function carryAt(
  replay: BeMusicReplay,
  timeUs: number,
  options: Omit<SimulateReplayOptions, 'course'>,
): ReplayCourseCarry {
  const upTo: BeMusicReplay = {
    ...replay,
    inputs: replay.inputs.filter((input) => input.timeUs < timeUs),
    play: { ...replay.play, end: { reason: 'quit', timeUs } },
  };
  // Only the state it ends in is asked for: a caller that listens hears the stages themselves.
  return resolveCourseCarry(simulateReplay(upTo, { ...options, onJudgment: undefined, onFailure: undefined }));
}

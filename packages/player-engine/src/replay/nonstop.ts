import { shiftChartOptionProgram } from './chart-options.ts';
import { resolveChart, type RandomDraw, type ResolvedNote } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import type { NonstopConnection } from '../course/definition.ts';
import type { NonstopStitchMap } from '../course/nonstop/compose.ts';
import { resolveCourseCarry } from './course-carry.ts';
import type {
  BeMusicReplay,
  ReplayChart,
  ReplayCourseCarry,
  ReplayInputEvent,
  ReplayJudgeRank,
  ReplayNote,
} from './format.ts';
import { countReplayGaugeNotes } from './rulesets.ts';
import { simulateReplay, type SimulateReplayOptions } from './simulate.ts';
import { resolveReplaySourceChannel } from './source-channel.ts';

/**
 * A NONSTOP course run (`BeMusicCourseReplay.nonstop`): the play of the stitched chart, which is what was judged, and
 * where each stage sat in it. The course log's `stages` hold each reached stage cut out of it
 * ({@link splitNonstopReplay}), so a stage still replays on its own.
 */
export interface ReplayNonstopRun {
  connections: NonstopConnection[];
  placement: 'intended' | 'lr2';
  /**
   * The stitching rules the stitched chart was built by (`NONSTOP_STITCH_VERSION`), so it is rebuilt the same way after
   * the rules change. Absent in logs from before it was recorded, which read as version 1.
   */
  stitch?: number;
  /** The stitched play, as recorded: authoritative for the course result. */
  replay: BeMusicReplay;
  stages: ReplayNonstopStage[];
  /** The stage each note of {@link replay} belongs to, by note id. */
  noteStages: number[];
}

/** Where one stage sat in a stitched NONSTOP play, in its µs clock. */
export interface ReplayNonstopStage {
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
   * that way). Absent for a chart without control flow, and in logs from before they were recorded.
   */
  randomDraws?: RandomDraw[];
}

const toUs = (seconds: number): number => Math.round(seconds * 1_000_000);

/**
 * The {@link ReplayNonstopStage}s of a stitched chart's map, with each stage's `#RANDOM` / `#SWITCH` draws when
 * `stageDraws` gives them (one list per stage; an empty list records none).
 */
export function resolveNonstopReplayStages(
  map: NonstopStitchMap,
  stageDraws: ReadonlyArray<readonly RandomDraw[] | undefined> = [],
): ReplayNonstopStage[] {
  return map.stages.map((stage, index) => {
    const draws = stageDraws[index];
    return {
      offsetUs: toUs(stage.placement.offsetSeconds),
      windowStartUs: toUs(stage.windowStart),
      ...(Number.isFinite(stage.windowEnd) ? { windowEndUs: toUs(stage.windowEnd) } : {}),
      rate: stage.placement.rate,
      ...(draws !== undefined && draws.length > 0 ? { randomDraws: draws.map((draw) => ({ ...draw })) } : {}),
    };
  });
}

/** The stitching rules from which a run's `noteStages` finds a note by its lane as well ({@link resolveNonstopNoteStages}). */
const NOTE_STAGES_BY_LANE_VERSION = 6;

/**
 * The stage of every note of a stitched replay, by note id. A judged or invisible note belongs to the stage whose
 * keysound it plays (the stitched keys are per stage); a mine, whose value is its damage, and a judged FREE ZONE, which
 * plays none, to the stage whose window it falls in. Notes are matched to the stitched chart by time and by the lane the
 * chart has them on (`sourceChannel`), since a replay lists them after the lane options moved them. A note the chart
 * does not have there, one a play option made, goes to the stage whose window it falls in.
 *
 * `options.stitch` is the run's stitching rule version (the current rules by default). A run of a version before 6 was
 * matched by time and type only, which can swap the stages of two notes at one time at a seam. Its list is resolved that
 * way still, so it stays the list the run recorded.
 */
export function resolveNonstopNoteStages(
  stitchedChart: BeMusicJSON,
  map: NonstopStitchMap,
  notes: readonly ReplayNote[],
  options: { stitch?: number } = {},
): number[] {
  const stageOfKey = new Map<string, number>();
  map.stages.forEach((stage, index) => stage.wavKeys.forEach((key) => stageOfKey.set(key, index)));
  const windows = resolveNonstopReplayStages(map);
  const stageAt = (timeUs: number): number => {
    const index = windows.findIndex((window) => window.windowEndUs === undefined || timeUs < window.windowEndUs);
    return index < 0 ? windows.length - 1 : index;
  };
  const byLane = options.stitch === undefined || options.stitch >= NOTE_STAGES_BY_LANE_VERSION;
  const slotOf = (timeUs: number, type: 'normal' | 'long' | 'invisible', lane: string): string =>
    byLane ? `${timeUs}:${type === 'invisible' ? type : 'judged'}:${lane}` : `${timeUs}:${type}`;
  const resolved = resolveChart(stitchedChart);
  const pending = new Map<string, number[]>();
  const add = (note: ResolvedNote, type: 'normal' | 'long' | 'invisible'): void => {
    const timeUs = toUs(note.seconds);
    // A judged FREE ZONE's value names no sound.
    const keyStage = byLane && note.judgedZone === true ? undefined : stageOfKey.get(note.sampleKey);
    const slot = slotOf(timeUs, type, resolveReplaySourceChannel(note));
    pending.set(slot, [...(pending.get(slot) ?? []), keyStage ?? stageAt(timeUs)]);
  };
  for (const note of resolved.notes) add(note, note.kind === 'ln' ? 'long' : 'normal');
  for (const note of resolved.invisibleNotes) add(note, 'invisible');
  for (const stages of pending.values()) stages.sort((left, right) => left - right);
  return notes.map((note) => {
    if (note.type === 'mine' || note.type === 'potion') return stageAt(note.timeUs);
    const type = note.type === 'freezone' ? 'long' : note.type;
    const stages = pending.get(slotOf(note.timeUs, type, note.sourceChannel ?? note.channel));
    return stages?.shift() ?? stageAt(note.timeUs);
  });
}

/** The facts of a stage chart its cut-out log names: what identifies it and its title. */
export type NonstopStageChartFacts = Pick<
  ReplayChart,
  'title' | 'subtitle' | 'artist' | 'genre' | 'playLevel' | 'difficulty' | 'sha256' | 'md5' | 'chartFingerprint'
>;

/**
 * Cuts each reached stage out of a stitched NONSTOP replay as a self-contained single-chart log:
 *
 * - its notes, timed from the stage's own zero (`offsetUs`), still at the FIT-stretched speed it was played at
 *   (`play.course.rate` records the stretch);
 * - the inputs that played them: a press goes to the stage of the nearest note on its lanes (to the stage whose window it
 *   falls in when its lanes have none), a release with the press it ends;
 * - the state the stitched play was in when the stage began (`play.course.carryIn`), simulated under `options`;
 * - the whole play's note counts (`play.course.gaugeNotes`): the play ran on one gauge, whose values come from them.
 *
 * A stage is reached when the play got to its window. Judgments of a cut-out stage can differ from the stitched play at
 * the seams (a press there may have judged the other stage's note); the course result always comes from the stitched
 * play.
 */
export function splitNonstopReplay(
  run: Pick<ReplayNonstopRun, 'replay' | 'stages' | 'noteStages'>,
  stageCharts: readonly NonstopStageChartFacts[],
  options: Omit<SimulateReplayOptions, 'course'>,
): BeMusicReplay[] {
  const { replay, stages, noteStages } = run;
  const endUs = replay.play.aborted === true ? (replay.play.abortedAtUs ?? Number.POSITIVE_INFINITY) : undefined;
  let reachedUntil = endUs ?? replay.inputs.at(-1)?.timeUs ?? 0;
  if (endUs === undefined) {
    for (const note of replay.chart.notes) reachedUntil = Math.max(reachedUntil, note.timeUs);
  }
  const inputStages = assignInputs(replay, noteStages, stages);
  const gaugeNotes = countReplayGaugeNotes(replay);
  const logs: BeMusicReplay[] = [];
  stages.forEach((stage, index) => {
    if (index > 0 && stage.windowStartUs > reachedUntil) return;
    const notes = replay.chart.notes
      .filter((note) => noteStages[note.id] === index)
      .map((note, id): ReplayNote => {
        const local: ReplayNote = { ...note, id, timeUs: note.timeUs - stage.offsetUs };
        if (note.endTimeUs !== undefined) local.endTimeUs = note.endTimeUs - stage.offsetUs;
        if (note.playedEndTimeUs !== undefined) local.playedEndTimeUs = note.playedEndTimeUs - stage.offsetUs;
        return local;
      });
    const inputs = replay.inputs
      .filter((_input, position) => inputStages[position] === index)
      .map((input, seq): ReplayInputEvent => ({ ...input, seq, timeUs: input.timeUs - stage.offsetUs }));
    const course = { ...(replay.play.course ?? { kind: 'nonstop' as const }), rate: stage.rate, gaugeNotes };
    delete course.carryIn;
    if (index > 0) {
      course.carryIn = carryAt(replay, stage.windowStartUs, options);
    }
    const facts = stageCharts[index] ?? {};
    const stageLog: BeMusicReplay = {
      format: replay.format,
      version: replay.version,
      ...(replay.createdAt !== undefined ? { createdAt: replay.createdAt } : {}),
      ...(replay.recorder !== undefined ? { recorder: replay.recorder } : {}),
      clock: replay.clock,
      chart: {
        ...facts,
        ...(replay.chart.chartOptions
          ? { chartOptions: shiftChartOptionProgram(replay.chart.chartOptions, stage) }
          : {}),
        sourceFormat: replay.chart.sourceFormat,
        ...(replay.chart.totalUnit !== undefined ? { totalUnit: replay.chart.totalUnit } : {}),
        laneMode: replay.chart.laneMode,
        lnMode: replay.chart.lnMode,
        judgeRank: shiftJudgeRank(replay.chart.judgeRank, stage.offsetUs),
        noteCount: notes.filter((note) => note.type === 'normal' || note.type === 'long').length,
        notes,
        ...(replay.chart.total !== undefined ? { total: replay.chart.total } : {}),
      },
      inputs,
      play: { ...replay.play, course },
    };
    // Only the first stage's own chart started the play: the later stages begin inside it.
    if (index > 0) delete stageLog.play.openingMeasureUs;
    if (endUs !== undefined && endUs < (stage.windowEndUs ?? Number.POSITIVE_INFINITY)) {
      stageLog.play.abortedAtUs = endUs - stage.offsetUs;
    } else {
      delete stageLog.play.aborted;
      delete stageLog.play.abortedAtUs;
    }
    logs.push(stageLog);
  });
  return logs;
}

/** The stitched play's judge rank in a stage's own clock: its rank changes moved by the stage's offset. */
function shiftJudgeRank(judgeRank: ReplayJudgeRank, offsetUs: number): ReplayJudgeRank {
  const shifted: ReplayJudgeRank = { ...judgeRank };
  if (judgeRank.timeline !== undefined) {
    shifted.timeline = judgeRank.timeline.map((change) => ({ ...change, timeUs: change.timeUs - offsetUs }));
  }
  if (judgeRank.stageRanks !== undefined) {
    shifted.stageRanks = judgeRank.stageRanks.map((change) => ({ ...change, timeUs: change.timeUs - offsetUs }));
  }
  return shifted;
}

/** The stage each input of a stitched play goes to (see {@link splitNonstopReplay}). */
function assignInputs(
  replay: BeMusicReplay,
  noteStages: readonly number[],
  stages: readonly ReplayNonstopStage[],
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
    if (input.action === 'up') {
      const stage = input.channels.map((channel) => held.get(channel)).find((value) => value !== undefined);
      for (const channel of input.channels) held.delete(channel);
      return stage ?? windowStage(input.timeUs);
    }
    let nearest: ReplayNote | undefined;
    for (const channel of input.channels) {
      const notes = byChannel.get(channel);
      if (notes === undefined) continue;
      const note = findNearestInputNote(notes, input.timeUs);
      if (nearest === undefined || Math.abs(note.timeUs - input.timeUs) < Math.abs(nearest.timeUs - input.timeUs)) {
        nearest = note;
      }
    }
    const stage =
      nearest !== undefined ? (noteStages[nearest.id] ?? windowStage(input.timeUs)) : windowStage(input.timeUs);
    for (const channel of input.channels) held.set(channel, stage);
    return stage;
  });
}

interface IndexedReplayNote {
  note: ReplayNote;
  order: number;
}

/** Finds the nearest note in a nonempty lane sorted by time, with one note per timestamp. */
function findNearestInputNote(notes: readonly IndexedReplayNote[], timeUs: number): ReplayNote {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (notes[mid]!.note.timeUs < timeUs) lo = mid + 1;
    else hi = mid;
  }
  const before = notes[lo - 1];
  const after = notes[lo];
  if (before === undefined) return after!.note;
  if (after === undefined) return before.note;
  const earlierDistance = timeUs - before.note.timeUs;
  const laterDistance = after.note.timeUs - timeUs;
  return earlierDistance < laterDistance || (earlierDistance === laterDistance && before.order < after.order)
    ? before.note
    : after.note;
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
    play: { ...replay.play, aborted: true, abortedAtUs: timeUs },
  };
  return resolveCourseCarry(simulateReplay(upTo, options));
}

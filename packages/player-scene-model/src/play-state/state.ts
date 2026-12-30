import { normalizeFloatingLaneCover } from '../play-options/floating-hi-speed.ts';
import { createCourseCombo, reduceCourseCombo, type CourseComboState } from '../course-view/course-combo.ts';
import type { HSFix } from '../play-options/options.ts';
import { createHiSpeedState, reduceHiSpeed, type HiSpeedCommand, type HiSpeedState } from './hi-speed.ts';
import { appendPlayHistory, playHistoryArray, type PlayHistory } from './history.ts';
import { isFullCombo } from '@be-music/player-engine/ruleset';
import { reduceLaneCovers, type LaneCoverCommand, type LaneCoverState } from './lane-cover.ts';
import {
  gaugePercent,
  isJudgmentKind,
  JUDGMENT_KINDS,
  type GaugeHistorySample,
  type JudgmentKind,
  type JudgmentTiming,
  type PlayFrameInput,
  type PlayGauge,
  type PlayGaugeInput,
  type PlayJudgeInput,
  type PlayJudgment,
  type PlayPassedNote,
  type PlayScoreInput,
  type PlaySeekSnapshot,
  type ScoreHistorySample,
} from './types.ts';

/** How many of a judgment's timed hits were early (< 0 ms) and late (> 0 ms). */
export interface EarlyLateCount {
  readonly early: number;
  readonly late: number;
}

/**
 * What the player sees of a play apart from what is judged (the glossary's view settings): the hi-speed, the lane
 * covers of each side with lanes, and the HS-FIX the hi-speed is kept with.
 */
export interface PlayViewState {
  readonly hiSpeed: HiSpeedState;
  readonly covers: readonly LaneCoverState[];
  readonly hsFix?: HSFix;
  readonly fixedDisplayArea?: true;
}

/**
 * The state of a play as every screen reads it, fed by the engine's frames and judgments: the running gauge and EX
 * score with their graphs, the combo and max combo (and the course combo of a course stage), every timed judgment with
 * the early / late count of each judgment, and the view. Immutable: {@link reducePlayState} returns a new state, keeping
 * the parts that did not change, and the same state when nothing did. What grows with every judgment is a
 * {@link PlayHistory}, so that taking a judgment in costs the same early and late in a play.
 */
export interface PlayState {
  /** The chart's length in seconds: chart-time fractions of the graphs are taken over it. */
  readonly totalSeconds: number;
  /** The gauge in percent, as of the last frame. */
  readonly gauge: number;
  /** The same gauge on its own scale; absent before the first frame that carries one. */
  readonly gaugeOnScale?: PlayGauge;
  readonly gaugeType?: string;
  /** The source of that gauge, when it is not the judge ruleset's own (`lr2:HARD` under beatoraja judging). */
  readonly gaugeSource?: string;
  readonly cleared: boolean;
  /** The EX score, as of the last frame. */
  readonly exScore: number;
  readonly combo: number;
  readonly maxCombo: number;
  /** A course stage's course-wide combo; absent outside a course. */
  readonly courseCombo?: CourseComboState;
  readonly gaugeHistory: PlayHistory<GaugeHistorySample>;
  readonly scoreHistory: PlayHistory<ScoreHistorySample>;
  /** Every timed judgment, oldest first. */
  readonly judgeTimings: PlayHistory<JudgmentTiming>;
  /**
   * The judgment of every note so far, oldest first: beside the timed ones the autoplayed notes, but no empty POOR,
   * which judges no note.
   */
  readonly judgments: PlayHistory<PlayJudgment>;
  readonly earlyLate: Readonly<Record<JudgmentKind, EarlyLateCount>>;
  /** The signed offset of the latest timed judgment; absent before the first. */
  readonly lastJudgeDeltaMs?: number;
  readonly view: PlayViewState;
}

/** How a play starts. */
export interface PlayStateInit {
  /** The gauge (percent) the play starts at: seeds the graphs at the chart's start. Without it the first frame does. */
  gauge?: number;
  totalSeconds?: number;
  /** For a course stage: the course combo carried in from the previous stage (`{ combo: 0, maxCombo: 0 }` for the first). */
  courseCarryIn?: { combo: number; maxCombo: number };
  /** The view the play starts with; a default hi-speed and no covers when absent. */
  view?: Partial<PlayViewState>;
}

const NO_EARLY_LATE: Readonly<Record<JudgmentKind, EarlyLateCount>> = Object.fromEntries(
  JUDGMENT_KINDS.map((judge) => [judge, { early: 0, late: 0 }]),
) as Record<JudgmentKind, EarlyLateCount>;

/** A play state at the start of a play. */
export function createPlayState(init: PlayStateInit = {}): PlayState {
  const gauge = init.gauge ?? 0;
  const seeded = init.gauge !== undefined;
  return {
    totalSeconds: init.totalSeconds ?? 0,
    gauge,
    cleared: false,
    exScore: 0,
    combo: 0,
    maxCombo: 0,
    ...(init.courseCarryIn !== undefined ? { courseCombo: createCourseCombo(init.courseCarryIn) } : {}),
    gaugeHistory: seeded ? [{ progress: 0, value: gauge }] : [],
    scoreHistory: seeded ? [{ progress: 0, exScore: 0 }] : [],
    judgeTimings: [],
    judgments: [],
    earlyLate: NO_EARLY_LATE,
    view: {
      hiSpeed: init.view?.hiSpeed ?? createHiSpeedState(),
      covers: init.view?.covers ?? [],
      ...(init.view?.fixedDisplayArea ? { fixedDisplayArea: true as const } : {}),
      ...(init.view?.hsFix !== undefined ? { hsFix: init.view.hsFix } : {}),
    },
  };
}

/** What a play state is fed. */
export type PlayEvent =
  /** An engine frame: the running gauge and EX score, and the chart's length. */
  | { type: 'frame'; frame: PlayFrameInput }
  /**
   * A judgment the engine published, at chart time `seconds` and play-clock `atMs`. It moves the combo, records its
   * timing, and samples the graphs.
   */
  | { type: 'judge'; judge: PlayJudgeInput; seconds: number; atMs: number }
  /**
   * An empty POOR (or a miss) at chart time `seconds`: the gauge moved without a judgment of a note, so the graphs are
   * sampled (the engine's `trigger-poor-bga` command; see {@link playEventFromUICommand}).
   */
  | { type: 'empty-poor'; seconds: number }
  /** A note went by after it had drawn its one miss (the engine's `note-passed` command): missed, without a judgment. */
  | { type: 'note-passed'; note: PlayPassedNote }
  /** The play's final judgment counts: a full combo's max combo is every note. */
  | { type: 'finish'; summary: PlayScoreInput }
  /**
   * The play sought to chart second `seconds`, at play-clock `atMs` (chart time running `tempo` times as fast as the play
   * clock, 1 when absent): the state becomes the one `snapshot` describes — its gauge, EX score, combos and judgments,
   * the graphs and timings rebuilt from them — keeping the chart's length, the start of the graphs and the view.
   */
  | { type: 'seek'; snapshot: PlaySeekSnapshot; seconds: number; atMs: number; tempo?: number }
  | HiSpeedCommand
  | LaneCoverCommand;

/**
 * The play event an engine UI command stands for, when it stands for one (`trigger-poor-bga` → `empty-poor`,
 * `note-passed`).
 */
export function playEventFromUICommand(
  command: { kind: string; seconds?: number } | ({ kind: 'note-passed' } & PlayPassedNote),
): PlayEvent | undefined {
  if (command.kind === 'note-passed') {
    const { channel, seconds, deltaMs } = command as PlayPassedNote;
    return { type: 'note-passed', note: { channel, seconds, deltaMs } };
  }
  return command.kind === 'trigger-poor-bga' && command.seconds !== undefined
    ? { type: 'empty-poor', seconds: command.seconds }
    : undefined;
}

/** The chart-time fraction of `seconds` over the play's chart, 0..1 (0 before the chart's length is known). */
export function playProgress(state: Pick<PlayState, 'totalSeconds'>, seconds: number): number {
  return state.totalSeconds > 0 ? Math.max(0, Math.min(1, seconds / state.totalSeconds)) : 0;
}

/** The play state with one more graph sample, at `seconds`, of the gauge and EX score as of the last frame. */
function sample(state: PlayState, seconds: number): Pick<PlayState, 'gaugeHistory' | 'scoreHistory'> {
  const progress = playProgress(state, seconds);
  return {
    gaugeHistory: appendPlayHistory(state.gaugeHistory, { progress, value: state.gauge }),
    scoreHistory: appendPlayHistory(state.scoreHistory, { progress, exScore: state.exScore }),
  };
}

/** The gauge of a frame on its own scale: `previous` itself while nothing of it changed. */
function gaugeOnScale(gauge: PlayGaugeInput | undefined, previous: PlayGauge | undefined): PlayGauge | undefined {
  if (gauge === undefined) return previous;
  const { current, max, clearThreshold: border } = gauge;
  // A host's placeholder before the engine's first frame has no TOTAL.
  const total = (gauge.effectiveTotal ?? 0) > 0 ? gauge.effectiveTotal : undefined;
  if (
    previous !== undefined &&
    previous.current === current &&
    previous.max === max &&
    previous.border === border &&
    previous.total === total
  ) {
    return previous;
  }
  return {
    current,
    max,
    ...(border !== undefined ? { border } : {}),
    ...(total !== undefined ? { total } : {}),
  };
}

function applyFrame(state: PlayState, frame: PlayFrameInput): PlayState {
  const gauge = frame.summary.gauge;
  const onScale = gaugeOnScale(gauge, state.gaugeOnScale);
  const value = gauge !== undefined ? gaugePercent(gauge) : state.gauge;
  const totalSeconds = frame.totalSeconds > 0 ? frame.totalSeconds : state.totalSeconds;
  const cleared = gauge?.cleared ?? state.cleared;
  const gaugeType = gauge?.type ?? state.gaugeType;
  const gaugeSource = gauge?.source ?? state.gaugeSource;
  // The engine's own combos, when the frame carries them, win over what the judgments counted.
  const combo = frame.summary.combo ?? state.combo;
  const maxCombo = frame.summary.maxCombo !== undefined ? Math.max(frame.summary.maxCombo, combo) : state.maxCombo;
  const courseCombo = frameCourseCombo(state.courseCombo, frame.summary.course, combo);
  if (
    value === state.gauge &&
    onScale === state.gaugeOnScale &&
    frame.summary.exScore === state.exScore &&
    totalSeconds === state.totalSeconds &&
    cleared === state.cleared &&
    gaugeType === state.gaugeType &&
    gaugeSource === state.gaugeSource &&
    combo === state.combo &&
    maxCombo === state.maxCombo &&
    courseCombo === state.courseCombo
  ) {
    return state;
  }
  const next: PlayState = {
    ...state,
    gauge: value,
    ...(onScale !== undefined ? { gaugeOnScale: onScale } : {}),
    exScore: frame.summary.exScore,
    totalSeconds,
    cleared,
    combo,
    maxCombo,
    ...(gaugeType !== undefined ? { gaugeType } : {}),
    ...(gaugeSource !== undefined ? { gaugeSource } : {}),
    ...(courseCombo !== undefined ? { courseCombo } : {}),
  };
  // The graphs start at the gauge the play starts with; without a starting gauge given, the first frame tells it.
  if (state.gaugeHistory.length === 0 && gauge !== undefined) {
    return { ...next, gaugeHistory: [{ progress: 0, value }], scoreHistory: [{ progress: 0, exScore: 0 }] };
  }
  return next;
}

/**
 * A course stage's course combo after a frame: the engine's course combo and max combo when the frame carries them (the
 * same state when they did not change), else the one counted from the judgments.
 */
function frameCourseCombo(
  state: CourseComboState | undefined,
  course: PlayFrameInput['summary']['course'],
  stageCombo: number,
): CourseComboState | undefined {
  if (state === undefined || course === undefined) return state;
  const maxCombo = Math.max(course.maxCombo, course.combo);
  if (state.combo === course.combo && state.maxCombo === maxCombo && state.stageCombo === stageCombo) return state;
  return { combo: course.combo, maxCombo, stageCombo };
}

/** The judgment of a note a judgment stands for: none for a readout reset, or a POOR or BAD that takes no note. */
function noteJudgment(judge: PlayJudgeInput, seconds: number): PlayJudgment | undefined {
  if (!isJudgmentKind(judge.judge) || judge.poor !== undefined || judge.keepsNote === true) return undefined;
  // Filled in, not spread together: a seek makes one for every judgment of the play.
  const judgment: { -readonly [K in keyof PlayJudgment]: PlayJudgment[K] } = { judge: judge.judge, seconds };
  if (judge.deltaMs !== undefined && Number.isFinite(judge.deltaMs)) judgment.deltaMs = judge.deltaMs;
  if (judge.channel !== undefined) judgment.channel = judge.channel;
  return judgment;
}

/** What a note that went by after it had drawn its miss came to: a POOR, at the press that drew it. */
function passedNoteJudgment({ channel, seconds, deltaMs }: PlayPassedNote): PlayJudgment {
  return { judge: 'POOR', seconds, deltaMs, channel };
}

function applyJudge(state: PlayState, judge: PlayJudgeInput, seconds: number, atMs: number): PlayState {
  // The engine publishes READY to reset its readouts; it is no judgment.
  if (judge.judge === 'READY') return state;
  const combo = judge.combo;
  const next: { -readonly [K in keyof PlayState]: PlayState[K] } = {
    ...state,
    combo,
    maxCombo: Math.max(state.maxCombo, combo),
    ...sample(state, seconds),
  };
  if (state.courseCombo !== undefined) next.courseCombo = reduceCourseCombo(state.courseCombo, combo);
  const judgment = noteJudgment(judge, seconds);
  if (judgment !== undefined) next.judgments = appendPlayHistory(state.judgments, judgment);
  const deltaMs = judge.deltaMs;
  if (deltaMs !== undefined && Number.isFinite(deltaMs) && isJudgmentKind(judge.judge)) {
    const timing: JudgmentTiming = { atMs, deltaMs, judge: judge.judge };
    if (judge.channel !== undefined) timing.channel = judge.channel;
    next.judgeTimings = appendPlayHistory(state.judgeTimings, timing);
    next.lastJudgeDeltaMs = deltaMs;
    if (deltaMs !== 0) {
      const count = state.earlyLate[judge.judge];
      next.earlyLate = {
        ...state.earlyLate,
        [judge.judge]: deltaMs < 0 ? { ...count, early: count.early + 1 } : { ...count, late: count.late + 1 },
      };
    }
  }
  return next;
}

function applyFinish(state: PlayState, summary: PlayScoreInput): PlayState {
  // The verdict of the clear lamp: the combo reached every note, even where the engine published no combo for some of
  // them (an autoplayed chord).
  const hits = summary.perfect + summary.great + summary.good;
  const fullCombo = isFullCombo(summary);
  // A full combo by the play's own verdict holds the notes played, which on a chart with `#CONDITIONAL` blocks may be
  // more or fewer than its total.
  const notes = summary.fullCombo === true ? hits : summary.total;
  if (!fullCombo || state.maxCombo >= notes) return state;
  const combo = Math.max(state.combo, notes);
  return {
    ...state,
    combo,
    maxCombo: notes,
    ...(state.courseCombo !== undefined ? { courseCombo: reduceCourseCombo(state.courseCombo, combo) } : {}),
  };
}

/**
 * The play state a seek rebuilt (see the `seek` {@link PlayEvent}): the graphs from their start sample on, one sample
 * per judgment with the gauge and EX score right after it, the timed judgments with their early / late counts, and the
 * gauge, EX score and combos of the snapshot.
 */
function applySeek(state: PlayState, event: Extract<PlayEvent, { type: 'seek' }>): PlayState {
  const { snapshot, seconds, atMs } = event;
  const tempo = event.tempo !== undefined && event.tempo > 0 ? event.tempo : 1;
  const { summary } = snapshot;
  const gauge = summary.gauge;
  const startGauge =
    state.gaugeHistory.at(0)?.value ??
    (gauge?.initial !== undefined ? gaugePercent({ ...gauge, current: gauge.initial }) : undefined);
  const gaugeHistory: GaugeHistorySample[] = startGauge !== undefined ? [{ progress: 0, value: startGauge }] : [];
  const scoreHistory: ScoreHistorySample[] = startGauge !== undefined ? [{ progress: 0, exScore: 0 }] : [];
  const judgeTimings: JudgmentTiming[] = [];
  const judgments: PlayJudgment[] = [];
  const earlyLate = Object.fromEntries(JUDGMENT_KINDS.map((judge) => [judge, { early: 0, late: 0 }])) as Record<
    JudgmentKind,
    { -readonly [K in keyof EarlyLateCount]: EarlyLateCount[K] }
  >;
  let lastJudgeDeltaMs: number | undefined;
  let gaugeValue = startGauge ?? 0;
  for (const judgment of snapshot.judgments) {
    if (judgment.judge === 'READY') continue;
    if (judgment.gauge !== undefined && gauge !== undefined)
      gaugeValue = gaugePercent({ current: judgment.gauge, max: gauge.max });
    const progress = playProgress(state, judgment.seconds);
    gaugeHistory.push({ progress, value: gaugeValue });
    scoreHistory.push({ progress, exScore: judgment.exScore });
    const ofNote = noteJudgment(judgment, judgment.seconds);
    if (ofNote !== undefined) judgments.push(ofNote);
    const deltaMs = judgment.deltaMs;
    if (deltaMs === undefined || !Number.isFinite(deltaMs) || !isJudgmentKind(judgment.judge)) continue;
    const timing: JudgmentTiming = {
      atMs: atMs - ((seconds - judgment.seconds) * 1000) / tempo,
      deltaMs,
      judge: judgment.judge,
    };
    if (judgment.channel !== undefined) timing.channel = judgment.channel;
    judgeTimings.push(timing);
    lastJudgeDeltaMs = deltaMs;
    if (deltaMs < 0) earlyLate[judgment.judge].early += 1;
    else if (deltaMs > 0) earlyLate[judgment.judge].late += 1;
  }
  for (const note of snapshot.passedNotes ?? []) judgments.push(passedNoteJudgment(note));
  const { lastJudgeDeltaMs: _previousDelta, ...kept } = state;
  const gaugeType = gauge?.type ?? state.gaugeType;
  const gaugeSource = gauge?.source ?? state.gaugeSource;
  const onScale = gaugeOnScale(gauge, state.gaugeOnScale);
  const courseCombo =
    state.courseCombo !== undefined && summary.course !== undefined
      ? {
          combo: summary.course.combo,
          maxCombo: Math.max(summary.course.maxCombo, summary.course.combo),
          stageCombo: snapshot.combo,
        }
      : state.courseCombo;
  return {
    ...kept,
    gauge: gauge !== undefined ? gaugePercent(gauge) : gaugeValue,
    ...(onScale !== undefined ? { gaugeOnScale: onScale } : {}),
    cleared: gauge?.cleared ?? false,
    ...(gaugeType !== undefined ? { gaugeType } : {}),
    ...(gaugeSource !== undefined ? { gaugeSource } : {}),
    exScore: summary.exScore,
    combo: snapshot.combo,
    maxCombo: Math.max(snapshot.maxCombo, snapshot.combo),
    ...(courseCombo !== undefined ? { courseCombo } : {}),
    gaugeHistory,
    scoreHistory,
    judgeTimings,
    judgments,
    earlyLate,
    ...(lastJudgeDeltaMs !== undefined ? { lastJudgeDeltaMs } : {}),
  };
}

/**
 * Applies one event to a play state. Pure: the same state and event give the same result, the state given is never
 * changed, and no clock is read — time comes in with the events.
 */
export function reducePlayState(state: PlayState, event: PlayEvent): PlayState {
  switch (event.type) {
    case 'frame':
      return applyFrame(state, event.frame);
    case 'judge':
      return applyJudge(state, event.judge, event.seconds, event.atMs);
    case 'empty-poor':
      return { ...state, ...sample(state, event.seconds) };
    case 'note-passed':
      return { ...state, judgments: appendPlayHistory(state.judgments, passedNoteJudgment(event.note)) };
    case 'finish':
      return applyFinish(state, event.summary);
    case 'seek':
      return applySeek(state, event);
    case 'floating-speed-mode':
    case 'floating-speed-restore':
    case 'floating-speed-recalculate':
    case 'hi-speed-fine':
    case 'hi-speed-scale':
    case 'hi-speed-step':
    case 'hi-speed-set':
    case 'chart-hi-speed':
    case 'hi-speed-drawn': {
      if (event.type === 'hi-speed-fine' && state.view.covers.some((cover) => cover.suddenOn || cover.liftOn))
        return state;
      const hiSpeed = reduceHiSpeed(state.view.hiSpeed, event);
      return hiSpeed === state.view.hiSpeed
        ? state
        : {
            ...state,
            view: {
              ...state.view,
              hiSpeed,
              ...(event.type === 'floating-speed-mode' && event.enabled && !state.view.fixedDisplayArea
                ? { covers: state.view.covers.map(normalizeFloatingLaneCover) }
                : {}),
            },
          };
    }
    case 'cover-adjust':
    case 'cover-toggle':
    case 'cover-set': {
      if (state.view.fixedDisplayArea && !(event.type === 'cover-set' && event.recorded)) return state;
      const covers = reduceLaneCovers(
        state.view.covers,
        event,
        state.view.hiSpeed.locked && event.type !== 'cover-set',
      );
      let hiSpeed = state.view.hiSpeed;
      if (hiSpeed.floating && event.type !== 'cover-set' && event.part === 'sudden') {
        const cover = covers.find((cover) => event.side === undefined || cover.side === event.side);
        const previous = state.view.covers.find((cover) => event.side === undefined || cover.side === event.side);
        const liftOn = cover?.liftOn ?? false;
        const recalculate =
          event.type === 'cover-adjust'
            ? cover?.suddenOn
            : liftOn
              ? previous?.suddenOn && !cover?.suddenOn
              : !previous?.suddenOn && cover?.suddenOn;
        const visible = liftOn && previous?.suddenOn && !cover?.suddenOn ? previous : cover;
        if (recalculate && visible)
          hiSpeed = reduceHiSpeed(hiSpeed, {
            type: 'floating-speed-recalculate',
            bpm: event.bpm ?? hiSpeed.floating.bpm,
            visibleFraction: Math.max(0, 1 - visible.sudden - ((visible.liftOn ?? false) ? visible.lift : 0)),
          });
      }
      return covers === state.view.covers && hiSpeed === state.view.hiSpeed
        ? state
        : { ...state, view: { ...state.view, covers, hiSpeed } };
    }
  }
}

/** The latest `count` timed judgments, oldest first (what a live timing meter shows): one array per judgment list. */
export function recentJudgeTimings(
  state: Pick<PlayState, 'judgeTimings'>,
  count: number = RECENT_JUDGE_TIMING_COUNT,
): readonly JudgmentTiming[] {
  const all = state.judgeTimings;
  if (all.length <= count) return playHistoryArray(all);
  const key = `${count}`;
  let byCount = RECENT_MEMO.get(all);
  if (byCount === undefined) {
    byCount = new Map();
    RECENT_MEMO.set(all, byCount);
  }
  let recent = byCount.get(key);
  if (recent === undefined) {
    recent = all.slice(all.length - count);
    byCount.set(key, recent);
  }
  return recent;
}

/** How many judgments {@link recentJudgeTimings} keeps by default. */
export const RECENT_JUDGE_TIMING_COUNT = 64;

const RECENT_MEMO = new WeakMap<PlayHistory<JudgmentTiming>, Map<string, readonly JudgmentTiming[]>>();

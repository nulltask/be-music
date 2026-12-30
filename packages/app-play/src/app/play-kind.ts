// What kind of play runs, and what follows from it. A start asks for a play (`PlayStart`), the play route decides its kind
// once as it makes it (`resolvePlay`), and everything that depends on the kind reads `PLAY_RULES`, so a new kind has to say
// what it does everywhere before it compiles. What is not a kind stays a condition beside it: the tempo, the assists, a
// TOTAL that recovers nothing, a play that was sought in.

import type { BeMusicReplay } from '@be-music/player-engine/replay';
import type { RecordRule } from '../chart-best-records.ts';
import type { CourseStagePlay, LiveCourseStage, ReplayedCourseStage } from '../course-flow.ts';
import type { TotaledPlayKind } from '../player-totals.ts';
import type { LiveNonstopPlay, NonstopPlay, ReplayedNonstopPlay } from './routes/nonstop.ts';

/** What a play is of, exactly one of the four: a chart on its own, a replay, a course's stage, a NONSTOP run. */
interface OfAChart {
  readonly replay?: undefined;
  readonly courseStage?: undefined;
  readonly nonstop?: undefined;
}
interface OfAReplay {
  readonly replay: BeMusicReplay;
  readonly courseStage?: undefined;
  readonly nonstop?: undefined;
}
interface OfAStage<Stage extends CourseStagePlay = CourseStagePlay> {
  readonly replay?: undefined;
  readonly courseStage: Stage;
  readonly nonstop?: undefined;
}
interface OfANonstopRun<Run extends NonstopPlay = NonstopPlay> {
  readonly replay?: undefined;
  readonly courseStage?: undefined;
  readonly nonstop: Run;
}
export type PlaySubject = OfAChart | OfAReplay | OfAStage | OfANonstopRun;

/** What only the start of a chart on its own can ask for. */
interface ChartRequests {
  /** PRACTICE; the option's when the start says nothing. */
  readonly practice?: boolean;
  /** The play whose note arrangement this one repeats (the result's retry on the same arrangement). */
  readonly fixedArrangement?: Pick<BeMusicReplay, 'chart' | 'play'>;
}
type NoChartRequests = { readonly [Key in keyof ChartRequests]?: undefined };

/** What a start asks to play. A replay, a course's and a NONSTOP run's too, plays in the mode it was recorded in. */
export type PlayStart =
  | (OfAReplay & NoChartRequests & { readonly autoPlay?: undefined })
  | (((OfAChart & ChartRequests) | (OfAStage & NoChartRequests) | (OfANonstopRun & NoChartRequests)) & {
      /** AUTO; the option's when the start says nothing. */
      readonly autoPlay?: boolean;
    });

/** A play, by its kind, with what that kind is played from. */
export type Play =
  | (OfAChart & { readonly kind: 'single' | 'auto' })
  | (OfAChart & { readonly kind: 'practice'; readonly autoPlay: boolean })
  | (OfAReplay & { readonly kind: 'replay' })
  | (OfAStage<LiveCourseStage> & { readonly kind: 'stage' | 'auto-stage' })
  | (OfAStage<ReplayedCourseStage> & { readonly kind: 'replay-stage' })
  | (OfANonstopRun<LiveNonstopPlay> & { readonly kind: 'nonstop' | 'auto-nonstop' })
  | (OfANonstopRun<ReplayedNonstopPlay> & { readonly kind: 'replay-nonstop' });

export type PlayKind = Play['kind'];

/** A play of a NONSTOP run, live or played back. */
export type NonstopRunPlay = Extract<Play, { readonly nonstop: NonstopPlay }>;

/** What follows from a play's kind. */
export interface PlayRules {
  /** The best record of its chart it may better, and the rule that record's key is made by. A course keeps its own. */
  readonly record: RecordRule;
  /** What the player's totals count it as. */
  readonly totals: TotaledPlayKind | 'none';
  /**
   * Whether the Scoreboard is sent the play, finished or given up. `refused`: it is handed over once finished, for the
   * status line to say why it is not sent. A course is sent as one run.
   */
  readonly sent: 'yes' | 'refused' | 'no';
  /** Whether its result saves into the replay slots of its chart, only shows them, or has none. */
  readonly replaySlots: 'saves' | 'shows' | 'none';
  /** Whether its replay is saved as a file of its own. */
  readonly replayFile: boolean;
  /** Whether a ghost may play along. */
  readonly ghost: boolean;
  /** Whether it plays on the arrangement asked for or pinned in the Options dialog. */
  readonly fixedArrangement: boolean;
  /** Whether its arrangement is the one the Options dialog can pin next. */
  readonly remembersArrangement: boolean;
  /** The best record it is paced against; `practice-bars`: its chart's, cut down to the bars it loops. */
  readonly pacedBy: 'chart' | 'practice-bars' | 'course';
  /** What ESC does: `leave` saves nothing. */
  readonly onExit: 'save-as-failed' | 'leave' | 'give-up-course' | 'nonstop-result' | 'stop-course-replay';
  /** What F5 does. A NONSTOP run is stitched again, as LR2 allows quick retry there; a course allows none. */
  readonly onRestart: 'play-again' | 'abandon-course' | 'restitch';
  /** Where its end leads. */
  readonly onFinish: 'result' | 'play-again' | 'stage' | 'nonstop-result';
}

/**
 * What each kind of play does. Every row is written out: a kind that took over another's row would also take over its answer
 * to a question added later.
 */
export const PLAY_RULES: Readonly<Record<PlayKind, PlayRules>> = {
  single: {
    record: 'play',
    totals: 'play',
    sent: 'yes',
    replaySlots: 'saves',
    replayFile: true,
    ghost: true,
    fixedArrangement: true,
    remembersArrangement: true,
    pacedBy: 'chart',
    onExit: 'save-as-failed',
    onRestart: 'play-again',
    onFinish: 'result',
  },
  auto: {
    record: 'none',
    totals: 'none',
    sent: 'refused',
    replaySlots: 'shows',
    replayFile: true,
    ghost: true,
    fixedArrangement: true,
    remembersArrangement: true,
    pacedBy: 'chart',
    onExit: 'leave',
    onRestart: 'play-again',
    onFinish: 'result',
  },
  practice: {
    record: 'none',
    totals: 'none',
    sent: 'no',
    replaySlots: 'none',
    replayFile: false,
    ghost: true,
    fixedArrangement: true,
    remembersArrangement: false,
    pacedBy: 'practice-bars',
    onExit: 'leave',
    onRestart: 'play-again',
    onFinish: 'play-again',
  },
  replay: {
    record: 'none',
    totals: 'none',
    sent: 'no',
    replaySlots: 'shows',
    replayFile: false,
    ghost: false,
    fixedArrangement: false,
    remembersArrangement: false,
    pacedBy: 'chart',
    onExit: 'leave',
    onRestart: 'play-again',
    onFinish: 'result',
  },
  stage: {
    record: 'course-stage',
    totals: 'course-stage',
    sent: 'no',
    replaySlots: 'none',
    replayFile: false,
    ghost: false,
    fixedArrangement: false,
    remembersArrangement: false,
    pacedBy: 'chart',
    onExit: 'give-up-course',
    onRestart: 'abandon-course',
    onFinish: 'stage',
  },
  'auto-stage': {
    record: 'none',
    totals: 'none',
    sent: 'no',
    replaySlots: 'none',
    replayFile: false,
    ghost: false,
    fixedArrangement: false,
    remembersArrangement: false,
    pacedBy: 'chart',
    onExit: 'give-up-course',
    onRestart: 'abandon-course',
    onFinish: 'stage',
  },
  'replay-stage': {
    record: 'none',
    totals: 'none',
    sent: 'no',
    replaySlots: 'none',
    replayFile: false,
    ghost: false,
    fixedArrangement: false,
    remembersArrangement: false,
    pacedBy: 'chart',
    onExit: 'stop-course-replay',
    onRestart: 'abandon-course',
    onFinish: 'stage',
  },
  nonstop: {
    record: 'none',
    totals: 'play',
    sent: 'no',
    replaySlots: 'none',
    replayFile: false,
    ghost: false,
    fixedArrangement: false,
    remembersArrangement: false,
    pacedBy: 'course',
    onExit: 'nonstop-result',
    onRestart: 'restitch',
    onFinish: 'nonstop-result',
  },
  'auto-nonstop': {
    record: 'none',
    totals: 'none',
    sent: 'no',
    replaySlots: 'none',
    replayFile: false,
    ghost: false,
    fixedArrangement: false,
    remembersArrangement: false,
    pacedBy: 'course',
    onExit: 'nonstop-result',
    onRestart: 'restitch',
    onFinish: 'nonstop-result',
  },
  'replay-nonstop': {
    record: 'none',
    totals: 'none',
    sent: 'no',
    replaySlots: 'none',
    replayFile: false,
    ghost: false,
    fixedArrangement: false,
    remembersArrangement: false,
    pacedBy: 'course',
    onExit: 'stop-course-replay',
    onRestart: 'restitch',
    onFinish: 'nonstop-result',
  },
};

/** The play `start` asks for. `picked` is AUTO and PRACTICE as this start plays: its own, else the Options dialog's. */
export function resolvePlay(start: PlayStart, picked: { autoPlay: boolean; practice: boolean }): Play {
  const { autoPlay, practice } = picked;
  if (start.replay !== undefined) return { kind: 'replay', replay: start.replay };
  if (start.courseStage !== undefined) {
    const { courseStage } = start;
    if (courseStage.replay !== undefined) return { kind: 'replay-stage', courseStage };
    return { kind: autoPlay ? 'auto-stage' : 'stage', courseStage };
  }
  if (start.nonstop !== undefined) {
    const { nonstop } = start;
    if (nonstop.replay !== undefined) return { kind: 'replay-nonstop', nonstop };
    return { kind: autoPlay ? 'auto-nonstop' : 'nonstop', nonstop };
  }
  if (practice) return { kind: 'practice', autoPlay };
  return { kind: autoPlay ? 'auto' : 'single' };
}

/** The replay a play plays back, a course's or a NONSTOP run's included. */
export function replayOf(play: PlaySubject): BeMusicReplay | undefined {
  return play.replay ?? play.courseStage?.replay ?? play.nonstop?.replay?.nonstop.replay;
}

/** Whether AUTO plays: a replay plays in the mode it was recorded in. */
export function isAutoPlay(play: Play): boolean {
  switch (play.kind) {
    case 'single':
    case 'stage':
    case 'nonstop':
      return false;
    case 'auto':
    case 'auto-stage':
    case 'auto-nonstop':
      return true;
    case 'practice':
      return play.autoPlay;
    case 'replay':
    case 'replay-stage':
    case 'replay-nonstop':
      return replayOf(play)?.play.mode === 'auto';
  }
}

/**
 * The start that plays a play again (F5, R on the result) as it was played, whatever the Options dialog says now: without
 * its own AUTO, one started from a skin's AUTO button would start again as a manual play. A stage plays again as its chart
 * alone: a course allows no retry, and this one's run is over.
 */
export function playAgain(play: Play): PlayStart {
  switch (play.kind) {
    case 'single':
    case 'stage':
      return { autoPlay: false };
    case 'auto':
    case 'auto-stage':
      return { autoPlay: true };
    case 'practice':
      return { autoPlay: play.autoPlay, practice: true };
    case 'replay':
      return { replay: play.replay };
    case 'replay-stage':
      return { replay: play.courseStage.replay };
    case 'nonstop':
      return { nonstop: play.nonstop, autoPlay: false };
    case 'auto-nonstop':
      return { nonstop: play.nonstop, autoPlay: true };
    case 'replay-nonstop':
      return { nonstop: play.nonstop };
  }
}

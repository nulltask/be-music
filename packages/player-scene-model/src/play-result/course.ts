import type { ScrollTimelinePoint } from '@be-music/chart-model';
import type { CourseRunStageExtras } from '@be-music/player-engine/course';
import type { ScrollModifier } from '@be-music/player-engine/lanes';
import { resolveCourseRunAssistClass } from '@be-music/player-engine/records';
import {
  isRulesetId,
  poorCountsEmptyPoors,
  resolveDisplayedPoor,
  resolveLR2MoneyScore,
  resolvePlugoutScore,
  type ScoreSummary,
} from '@be-music/player-engine/ruleset';
import { listCoursePlays, type BeMusicCourseReplay, type ReplayCourseResult } from '@be-music/player-engine/replay';
import { resolveCourseView } from '../course-view/course-view.ts';
import type { LibraryChart, LibraryCourse } from '../library/entries.ts';
import type { PlayOptions } from '../play-options/options.ts';
import type { EarlyLateCount } from '../play-state/state.ts';
import type { GaugeHistorySample, ScoreHistorySample } from '../play-state/types.ts';
import { resultGaugeOf } from './final-gauge.ts';
import type { PlayResult, PlayResultCourseRun } from './result.ts';
import { resultScoreOf } from './shown-score.ts';

/** A stage's gauge and EX-score graphs (`progress` 0..1 over the stage), as its result shows them. */
export interface CourseStageHistory extends CourseRunStageExtras {
  gaugeHistory: readonly GaugeHistorySample[];
  scoreHistory: readonly ScoreHistorySample[];
  /** The stage's play time in seconds (its result's `playSeconds`), when known. */
  playSeconds?: number;
  /** The scroll modifier the stage ran with (its result's `scrollModifier`), when it had one. */
  scrollModifier?: ScrollModifier;
  /** The SCROLL values that modifier drew (its result's `scrollModifierTimeline`). */
  scrollModifierTimeline?: readonly ScrollTimelinePoint[];
  /** The options the stage ran with (its result's `playOptions`), when known. */
  playOptions?: PlayOptions;
  /** How many of each judgment's timed hits were early and late (its result's `earlyLate`), when known. */
  earlyLate?: PlayResult['earlyLate'];
  /** The stage's timed judgments and its note count (its result's `judgeTimings` and `score`), when known. */
  judgeTimings?: PlayResult['judgeTimings'];
  score?: Pick<PlayResult['score'], 'total'>;
  /** The gauge the stage ended on (its result's `finalGauge`), when known. */
  finalGauge?: PlayResult['finalGauge'];
  /** Whether the stage was assisted, and the BATTLE mode it was played in (its result's), when known. */
  assisted?: boolean;
  battleMode?: PlayResult['battleMode'];
}

/** A stage without graphs (given up, or played without them). */
export const EMPTY_COURSE_STAGE_HISTORY: CourseStageHistory = { gaugeHistory: [], scoreHistory: [] };

/**
 * Every stage's graphs joined into one over the whole course, as beatoraja's course result draws its graphs
 * (`CourseResult.create`): each stage takes a share of the width by its `weights` (its length), the EX score runs on
 * from the stages before it, and a stage the run never reached reads a gauge of 0 (beatoraja fills it with zeros) with
 * the EX score where the run left it. The scroll modifier is the last stage's: beatoraja's course result still holds that
 * stage's chart, whose BPM graph it draws.
 */
export function joinCourseStageHistories(
  stages: readonly CourseStageHistory[],
  weights: readonly number[],
): CourseStageHistory {
  const total = weights.reduce((sum, weight) => sum + Math.max(0, weight), 0);
  const share = (index: number): number =>
    total > 0 ? Math.max(0, weights[index] ?? 0) / total : 1 / Math.max(1, weights.length);
  const gaugeHistory: GaugeHistorySample[] = [];
  const scoreHistory: ScoreHistorySample[] = [];
  let start = 0;
  let exScore = 0;
  weights.forEach((_weight, index) => {
    const width = share(index);
    const stage = stages[index];
    if (stage === undefined) {
      gaugeHistory.push({ progress: start, value: 0 }, { progress: start + width, value: 0 });
      scoreHistory.push({ progress: start, exScore }, { progress: start + width, exScore });
    } else {
      for (const sample of stage.gaugeHistory) {
        gaugeHistory.push({ progress: start + sample.progress * width, value: sample.value });
      }
      for (const sample of stage.scoreHistory) {
        scoreHistory.push({ progress: start + sample.progress * width, exScore: exScore + sample.exScore });
      }
      exScore += stage.scoreHistory.at(-1)?.exScore ?? 0;
    }
    start += width;
  });
  return { gaugeHistory, scoreHistory, ...scrollOf(stages.at(-1)) };
}

/**
 * The early and late hits of a whole run: its stages' added up, as beatoraja's `CourseResult` reads them, or a NONSTOP
 * run's own, which is one stitched play. `undefined` unless every stage played kept them.
 */
function runEarlyLateOf(stages: readonly CourseStageHistory[]): PlayResult['earlyLate'] {
  const [first, ...rest] = stages.map((stage) => stage.earlyLate);
  let sum = first;
  for (const counts of rest) {
    if (sum === undefined || counts === undefined) return undefined;
    sum = {
      PERFECT: addEarlyLate(sum.PERFECT, counts.PERFECT),
      GREAT: addEarlyLate(sum.GREAT, counts.GREAT),
      GOOD: addEarlyLate(sum.GOOD, counts.GOOD),
      BAD: addEarlyLate(sum.BAD, counts.BAD),
      POOR: addEarlyLate(sum.POOR, counts.POOR),
    };
  }
  return sum;
}

/**
 * The timed judgments of a whole run, its stages' in order, with the notes of those stages. A stage that kept none, as
 * one given up, adds neither, as beatoraja's `CourseResult` adds nothing for a stage without a score.
 */
function runTimingsOf(stages: readonly CourseStageHistory[]): {
  judgeTimings?: PlayResult['judgeTimings'];
  playedNotes: number;
} {
  const timed = stages.filter(({ judgeTimings }) => judgeTimings !== undefined);
  const playedNotes = timed.reduce((sum, { score }) => sum + (score?.total ?? 0), 0);
  return timed.length > 0
    ? { judgeTimings: timed.flatMap(({ judgeTimings }) => judgeTimings!), playedNotes }
    : { playedNotes };
}

/**
 * The gauge a run ended on. A course gauge runs to 100 and clears unless it empties, and its TOTAL is each stage's own. A
 * NONSTOP run plays on a single play's gauge, whose border its course log does not say.
 */
function runGaugeOf(course: LibraryCourse, result: ReplayCourseResult): PlayResult['finalGauge'] {
  const gauge = { current: result.gauge.final, max: 100 };
  return course.definition.kind === 'nonstop' ? gauge : { ...gauge, border: 0 };
}

/** The song a run's result shows: the course's name over the song of one of its stages, the first unless told. */
function runChartOf(
  course: LibraryCourse,
  result: ReplayCourseResult,
  song: LibraryChart = {
    ...course.stages[0]!.chart!,
    subtitle: `${result.stagesPlayed} / ${course.stages.length} STAGES${result.trophy !== undefined ? ` · ${result.trophy}` : ''}`,
  },
): LibraryChart {
  return { ...song, id: `course:${course.id}`, title: course.definition.name, totalNotes: result.noteCount };
}

/** What a run's result says of the course beside its score. */
function courseRunOf(result: ReplayCourseResult): PlayResultCourseRun {
  return {
    stagesPlayed: result.stagesPlayed,
    ...(result.trophy !== undefined ? { trophy: result.trophy } : {}),
    missCount: result.missCount,
  };
}

function addEarlyLate(a: EarlyLateCount, b: EarlyLateCount): EarlyLateCount {
  return { early: a.early + b.early, late: a.late + b.late };
}

function scrollOf(
  history: CourseStageHistory | undefined,
): Pick<CourseStageHistory, 'scrollModifier' | 'scrollModifierTimeline'> {
  const { scrollModifier, scrollModifierTimeline } = history ?? {};
  return {
    ...(scrollModifier !== undefined ? { scrollModifier } : {}),
    ...(scrollModifierTimeline !== undefined ? { scrollModifierTimeline } : {}),
  };
}

/**
 * The score a course run's result shows, on the scale its stages' results use under the ruleset: LR2's money score over
 * the course's notes, plugout's 100000-point score, else the EX score, which a ruleset this does not know shows too.
 */
export function resolveCourseRunScore(
  result: Pick<ReplayCourseResult, 'judge' | 'noteCount' | 'exScore'>,
  judgeRuleset: string,
): number {
  const { judge, noteCount } = result;
  if (!isRulesetId(judgeRuleset)) return result.exScore;
  switch (judgeRuleset) {
    case 'lr2':
      return resolveLR2MoneyScore({ total: noteCount, perfect: judge.pgreat, great: judge.great, good: judge.good });
    case 'plugout':
      return resolvePlugoutScore(judge, noteCount);
    case 'beatoraja':
    case 'dx':
      return result.exScore;
  }
}

/**
 * The result of a course run as one play: the course's summed judgments, BP, course max combo, final gauge and lamp,
 * under the course's name (the first stage's chart supplies the song and its images, or with `lastStageSong` the last
 * played one's), with each stage's graphs. `history` is the graph the result itself draws: LR2 shows the last stage's
 * (its result clears the graph at each stage start, OpenLR2 L24151); `stageHistories` are every stage's, for beatoraja's
 * joined course graph and the run's early and late counts. A run is assisted when one of its stages was
 * (`resolveCourseRunAssistClass`), and then saves no score.
 *
 * SCORE reads on the stage results' scale: LR2's money score over the course's notes (out of 200000, as LR2 keeps a
 * course's best), else the EX score. PLAY TIME is `playSeconds` (the stages' play time, `CourseRun.playSeconds`), else
 * `history.playSeconds`. An EXPERT / GRADE run is a `course` run (its verdict reads COURSE CLEAR / COURSE FAILED).
 *
 * A NONSTOP run is one play, whose result {@link playResultFromNonstopRun} reads. This reads only what its course log
 * says, for a log whose play is not at hand (a replay left before it started).
 */
export function playResultFromCourseRun(
  course: LibraryCourse,
  result: ReplayCourseResult,
  courseLog: BeMusicCourseReplay | undefined,
  history: CourseStageHistory = EMPTY_COURSE_STAGE_HISTORY,
  options: {
    playSeconds?: number;
    stageHistories?: readonly CourseStageHistory[];
    practice?: boolean;
    /** The run is a course replay played back ({@link PlayResult.fromReplay}). */
    fromReplay?: boolean;
    /**
     * Under the course's name the result shows the song of the stage last played, its own subtitle included, as
     * beatoraja's `CourseResult` does: it reads the song data that stage left. Without it the song is the first stage's
     * and the subtitle tells the stages reached.
     */
    lastStageSong?: boolean;
  } = {},
): PlayResult {
  const lastSong =
    options.lastStageSong === true
      ? (course.stages[result.stagesPlayed - 1]?.chart ?? course.stages[0]!.chart!)
      : undefined;
  const played = options.stageHistories ?? [];
  const earlyLate = runEarlyLateOf(played);
  const { judgeTimings, playedNotes } = runTimingsOf(played);
  const lastPlay = courseLog === undefined ? undefined : listCoursePlays(courseLog).at(-1);
  // A run without a log is a practice, whose stages' results tell.
  const assisted =
    courseLog !== undefined
      ? resolveCourseRunAssistClass(courseLog) !== 'none'
      : (options.stageHistories ?? [history]).some((stage) => stage.assisted === true);
  const battleMode = lastPlay !== undefined ? lastPlay.play.battle?.mode : history.battleMode;
  // A result names its ruleset with the revision (`beatoraja/0`).
  const resultRuleset = result.ruleset.split('/')[0];
  const judgeRuleset = lastPlay?.play.rules.ruleset ?? (isRulesetId(resultRuleset) ? resultRuleset : 'lr2');
  const score: ScoreSummary = {
    total: result.noteCount,
    perfect: result.judge.pgreat,
    great: result.judge.great,
    good: result.judge.good,
    bad: result.judge.bad,
    poor: result.judge.poor,
    emptyPoor: result.judge.emptyPoor,
    ...(result.minePoor !== undefined ? { minePoor: result.minePoor } : {}),
    ...(result.judgedNotes !== undefined ? { judgedNotes: result.judgedNotes } : {}),
    exScore: result.exScore,
    score: resolveCourseRunScore(result, judgeRuleset),
  };
  return {
    ...(options.practice === true ? { practice: true } : {}),
    ...(options.fromReplay === true ? { fromReplay: true } : {}),
    // A course runs every stage AUTO or none: the last one played tells.
    ...(lastPlay?.play.mode === 'auto' ? { autoPlay: true } : {}),
    ...resultScoreOf(score, resolveDisplayedPoor(score, poorCountsEmptyPoors(judgeRuleset))),
    maxCombo: result.maxCombo,
    missCount: result.missCount,
    gauge: result.gauge.final,
    ...resultGaugeOf(runGaugeOf(course, result)),
    cleared: result.lamp !== 'FAILED',
    playSeconds: options.playSeconds ?? history.playSeconds ?? 0,
    chart: runChartOf(course, result, lastSong),
    gaugeHistory: [...history.gaugeHistory],
    scoreHistory: [...history.scoreHistory],
    ...scrollOf(history),
    ...(history.playOptions !== undefined ? { playOptions: history.playOptions } : {}),
    lamp: result.lamp,
    assisted,
    savesScore: options.practice !== true && !assisted,
    battleMode: battleMode ?? 'OFF',
    gaugeType: result.gauge.type,
    run: course.definition.kind === 'nonstop' ? 'nonstop' : 'course',
    course: resolveCourseView(course),
    courseRun: {
      ...courseRunOf(result),
      ...(judgeTimings !== undefined ? { playedNotes } : {}),
      ...(options.stageHistories !== undefined ? { stageHistories: options.stageHistories } : {}),
    },
    judgeRuleset,
    fast: result.fast,
    slow: result.slow,
    ...(earlyLate !== undefined ? { earlyLate } : {}),
    ...(judgeTimings !== undefined ? { judgeTimings } : {}),
  };
}

/**
 * The result of a NONSTOP run. The run is one play of its stitched chart, so its result is that play's (`play`), with
 * only what the course decides said over it: the lamp under the course's rules, the BP the course's record keeps, the
 * stages reached and the trophy (`result`, from the run's course log), under the course's name. A practice run leaves no
 * course log, and so no `result`: it reads as its play.
 */
export function playResultFromNonstopRun(
  course: LibraryCourse,
  play: PlayResult,
  result: ReplayCourseResult | undefined,
): PlayResult {
  const run: PlayResult = { ...play, run: 'nonstop', course: resolveCourseView(course) };
  if (result === undefined) return run;
  return {
    ...run,
    lamp: result.lamp,
    cleared: result.lamp !== 'FAILED',
    missCount: result.missCount,
    chart: runChartOf(course, result),
    courseRun: { ...courseRunOf(result), playedNotes: play.score.total },
  };
}

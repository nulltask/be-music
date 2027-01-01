import type { ScrollTimelinePoint } from '@be-music/chart-model';
import type { EffectiveBattleMode, ScrollModifier } from '@be-music/player-engine/lanes';
import {
  resolvePlayTime,
  type BeMusicReplay,
  type PlayedTempo,
  type ReplayRulesetResult,
} from '@be-music/player-engine/replay';
import {
  applyRecordPolicyLamp,
  recordPlayFromResult,
  resolveReplayRecordPolicy,
} from '@be-music/player-engine/records';
import { isRulesetId, resolveClearLamp, type ClearLamp, type ScoreSummary } from '@be-music/player-engine/ruleset';
import type { CourseView } from '../course-view/course-view.ts';
import type { LibraryChart } from '../library/entries.ts';
import type { PlayOptions } from '../play-options/options.ts';
import { playHistoryArray } from '../play-state/history.ts';
import type { DisplayedScore } from '../play-state/judgment-totals.ts';
import type { EarlyLateCount, PlayState } from '../play-state/state.ts';
import type {
  GaugeHistorySample,
  JudgmentKind,
  JudgmentTiming,
  PlayGauge,
  PlayJudgment,
  PlayJudgeWindows,
  ScoreHistorySample,
} from '../play-state/types.ts';
import type { CourseStageHistory } from './course.ts';
import { resultGaugeOf } from './final-gauge.ts';
import { resultScoreOf } from './shown-score.ts';

/**
 * Which play a result is of: a single play, one stage of an EXPERT / GRADE course, a whole EXPERT / GRADE course run,
 * or a NONSTOP course run (one stitched play).
 */
export type PlayRunKind = 'single' | 'stage' | 'course' | 'nonstop';

/**
 * The one result payload every result screen reads, whatever the run and whatever the skin family: the score, the
 * gauge and its verdict, the clear lamp, the graphs, the timed judgments and the replay, with the course a stage or a
 * run belongs to.
 *
 * What follows from the play rather than from a skin (the lamp, the BP, whether it was assisted and saves its score, the
 * BATTLE mode, the gauge it ended on) is worked out once, by the two builders ({@link playResultFromPlayState} and
 * `playResultFromCourseRun`), and required here: a screen shows it, and never works it out again. A NONSTOP run is one
 * play, so `playResultFromNonstopRun` starts from that play's result.
 */
export interface PlayResult {
  /** A seek made this play practice: never save a record, rank it or auto-save its replay. */
  practice?: boolean;
  /** The 2P player's result of a two-player play (LR2 BATTLE); this result is the 1P player's. */
  secondPlayer?: PlayResult;
  /** A live course-stage outcome for carrying practice into the next stage without a replay. */
  stageOutcome?: ReplayRulesetResult;
  /** Per-judgment counts, total notes, EX score and the displayed score (LR2's money score, else the EX score). */
  score: ScoreSummary;
  /**
   * The POOR judgments alone, when `score.poor` also counts the empty POORs (a play under LR2, whose POOR readout folds
   * them in): a sum over `score` that adds `emptyPoor` too, such as BP, reads this in place of `score.poor`.
   */
  judgedPoor?: number;
  /** The longest unbroken combo (a course run: the course-wide one). */
  maxCombo: number;
  /**
   * The play's BP, as its record keeps it: the BADs, POORs and empty POORs, each empty POOR once, plus the notes the play
   * never judged (a course run: those of the stages it never reached included). On a chart with `#CONDITIONAL` blocks the
   * notes are those of the branches taken, which `score.total` does not count.
   */
  missCount: number;
  /** The final gauge in percent (0..100). */
  gauge: number;
  /** The final gauge on its own scale, with its clear border and TOTAL: beatoraja shows its value, not a percentage. */
  finalGauge: PlayGauge;
  /** The ruleset's clear verdict, including full-combo precedence (a course run: whether the run cleared). */
  cleared: boolean;
  /**
   * The time played, in seconds of play, as LR2 and beatoraja count it: at tempo 0.5 a play takes twice its chart time (a
   * course run: every stage's).
   */
  playSeconds: number;
  /**
   * The time the whole chart takes at the tempo it was played at, on the clock of {@link playSeconds}; absent when the
   * chart's length is not known and for an EXPERT / GRADE run. {@link chartSeconds} is the chart time of the same span.
   */
  playLengthSeconds?: number;
  /** The chart played: its metadata for the song info panel (a course run: the course under its first stage's chart). */
  chart: LibraryChart;
  /** The gauge graph, from the start of the play to its end. */
  gaugeHistory: GaugeHistorySample[];
  /** The chart's length in chart time, the span the histories' `progress` runs over; absent when it is not known. */
  chartSeconds?: number;
  /**
   * The gauge whose graph `gaugeHistory` holds when the result screen stepped the graph off the played gauge
   * (beatoraja's CHANGE_GRAPH); absent while it is the play's own. The gauge value, type and lamp stay the play's.
   */
  gaugeGraphType?: string;
  /** The EX-score graph. */
  scoreHistory: ScoreHistorySample[];
  /** The replay the engine recorded, when it recorded one. */
  replay?: BeMusicReplay;
  /**
   * The play was a replay played back, not a live play: a dropped replay, a course replay's stage or its course result.
   * Skins mark it (LR2 op 84, as LR2 keeps its replay status on through the results).
   */
  fromReplay?: boolean;
  /**
   * The play was a full AUTO play: every note played by itself, live or as an AUTO play's replay played back. Skins
   * mark it (LR2 op 33, beatoraja's `OPTION_AUTOPLAYON`); read it through {@link isAutoPlayResult}.
   */
  autoPlay?: boolean;
  /**
   * The scroll modifier the play ran with (a replay played back: the recorded one); absent when it had none. The chart
   * keeps its own tempo, so a graph of it needs this: under REMOVE the play had no BPM changes and no STOPs.
   */
  scrollModifier?: ScrollModifier;
  /** The SCROLL values the play drew in place of the chart's own, under ADD and SOFTLANDING. */
  scrollModifierTimeline?: readonly ScrollTimelinePoint[];
  /** The clear lamp (FAILED, the gauge cleared on, FULL COMBO, …), limited by the options the play was assisted with. */
  lamp: ClearLamp;
  /**
   * Whether the play used an assisted option (AUTO SCRATCH, a widened judge, …), by the assist policy the lamp and the
   * records follow (`resolveReplayRecordPolicy`): a replay played back by the options it was recorded with, a course run
   * by those of its stages.
   */
  assisted: boolean;
  /**
   * Whether the play's options let its score better a record: no for a practice and for an assisted play, which keeps its
   * lamp alone. A replay played back says what its play did.
   */
  savesScore: boolean;
  /** The BATTLE mode the chart was played in, a replay played back in the one it was recorded with; `OFF` without one. */
  battleMode: EffectiveBattleMode;
  /** The gauge the play ran on, as the ruleset names it (`GROOVE`, `HARD`, `EX-HARD`, …). */
  gaugeType?: string;
  /** The gauge's clear border in percent (0..100), when the play reported it ({@link finalGauge}). */
  gaugeBorder?: number;
  /** The TOTAL the gauge ran on, when the play reported it ({@link finalGauge}). */
  gaugeTotal?: number;
  /** Which play this is of; absent reads as a single play. */
  run?: PlayRunKind;
  /** The course a stage or a course run belongs to (with the stage being played for a stage). */
  course?: CourseView;
  /** A course run's facts beside the summed score: the stages reached and the trophy earned. */
  courseRun?: PlayResultCourseRun;
  /** The judge ruleset the play ran under (`lr2` / `beatoraja` / `dx`). */
  judgeRuleset?: string;
  /** FAST (early) and SLOW (late) GREAT / GOOD counts. */
  fast?: number;
  slow?: number;
  /** The options the play ran with, as they stood at its end: the option readouts of a classic skin's result. */
  playOptions?: PlayOptions;
  /**
   * The target the play paced against at its end: its EX score over the chart, and its name when it has one. On a course
   * run's result, the player's target over the whole course.
   */
  target?: { readonly exScore: number; readonly name?: string };
  /** The LR2 play skin asked for the result on the 2P side (`#FLIPRESULT`); the result skin can take it back. */
  flipResult?: true;
  /** Every timed judgment of the play, oldest first. */
  judgeTimings?: readonly JudgmentTiming[];
  /**
   * The judgment of every note the play judged, oldest first, with the autoplayed ones: a graph of the judgments over
   * the chart.
   */
  judgments?: readonly PlayJudgment[];
  /** The key lanes' judge windows the play was judged by, which a graph of its timings marks. */
  judgeWindows?: PlayJudgeWindows;
  /** How many of each judgment's timed hits were early and late (beatoraja's early / late counts). */
  earlyLate?: Readonly<Record<JudgmentKind, EarlyLateCount>>;
}

/** What a course run's result carries beside its summed score. */
export interface PlayResultCourseRun {
  /** How many stages the run reached. */
  stagesPlayed: number;
  /** The best trophy the run earned, by name. */
  trophy?: string;
  /**
   * The run's BP (`ReplayCourseResult.missCount`): the summed BAD, POOR and empty POOR, plus the notes the run never
   * judged, those of the stages it never reached included.
   */
  missCount?: number;
  /** The notes of the stages whose timed judgments the result holds, which beatoraja's average duration counts. */
  playedNotes?: number;
  /**
   * Each stage's graphs, in order (an unreached stage left out): beatoraja's course result draws them joined
   * (`joinCourseStageHistories`), LR2's the last one, which the result's own graphs are.
   */
  stageHistories?: readonly CourseStageHistory[];
}

/** Which play a result is of: its `run`, a single play when it names none. */
export function playResultRun(result: Pick<PlayResult, 'run'>): PlayRunKind {
  return result.run ?? 'single';
}

/**
 * Whether a result is of a full AUTO play: its `autoPlay` flag, or the replay it recorded being an AUTO play's (the
 * replay's `play.mode`, which also tells the Scoreboard to take no AUTO play).
 */
export function isAutoPlayResult(result: Pick<PlayResult, 'autoPlay' | 'replay'>): boolean {
  return result.autoPlay === true || result.replay?.play.mode === 'auto';
}

/** How a result screen presents a run, as LR2 does. */
export interface ResultPresentation {
  /** Shown on the course-result skin (falling back to the result skin). */
  courseResultSkin: boolean;
  /** Plays the course-clear / course-fail jingles (falling back to the clear / fail ones). */
  courseJingles: boolean;
  /** R plays the chart again from the result. */
  quickRetry: boolean;
}

/**
 * How a result screen presents its run, as LR2 does. A course run (EXPERT / GRADE) ends on the course result: the
 * course-result skin (falling back to the result skin) with the course jingles, and no quick retry. A NONSTOP run has no
 * course-result step (OpenLR2 `Main.cpp` M1406-M1412 only moves EXPERT / GRADE on to it), so it shows on the result
 * skin with the clear / fail jingles, and R retries it as for a single play (L2854 allows the result's quick retry
 * outside a course and on NONSTOP). A course stage's result offers no retry.
 */
export function resolveResultPresentation(run: PlayRunKind): ResultPresentation {
  const course = run === 'course';
  return { courseResultSkin: course, courseJingles: course, quickRetry: run === 'single' || run === 'nonstop' };
}

/** What a play's result adds to its final play state. */
export interface PlayResultFacts {
  practice?: boolean;
  chart: LibraryChart;
  /** The final judgment counts and scores as the readouts show them: the result's `score.poor` is the POOR shown. */
  score: DisplayedScore;
  /** Chart time the play ended at, in seconds: the graphs' last sample. */
  seconds: number;
  /** The tempo the play ran at, which turns that chart time into the time played. */
  tempo: PlayedTempo;
  judgeRuleset?: string;
  fast?: number;
  slow?: number;
  /** The replay the play recorded ({@link PlayResult.replay}). */
  replay?: BeMusicReplay;
  /**
   * The replay the play played back, which records none of its own: it marks the result ({@link PlayResult.fromReplay})
   * and limits the lamp by the options it was recorded with.
   */
  playedReplay?: BeMusicReplay;
  /** The play was a full AUTO play ({@link PlayResult.autoPlay}). */
  autoPlay?: boolean;
  /** The BATTLE mode the chart was prepared in, read when there is no replay to tell ({@link PlayResult.battleMode}). */
  battleMode?: EffectiveBattleMode;
  /** The scroll modifier the play ran with ({@link PlayResult.scrollModifier}). */
  scrollModifier?: ScrollModifier;
  /** The SCROLL values that modifier drew ({@link PlayResult.scrollModifierTimeline}). */
  scrollModifierTimeline?: readonly ScrollTimelinePoint[];
  /** The key lanes' judge windows ({@link PlayResult.judgeWindows}). */
  judgeWindows?: PlayJudgeWindows;
  run?: PlayRunKind;
  course?: CourseView;
}

/**
 * The result of a play from its final play state: the score and gauge, the graphs with a last sample at the end of the
 * play (so they reach the right edge when the last judgment came well before the end), the clear lamp by the one
 * clear-lamp rule (`resolveClearLamp`), the timed judgments and their early / late counts. A single play's lamp is limited
 * by its assisted options (`resolveReplayRecordPolicy`, #602): an assisted clear is LIGHT ASSIST EASY or ASSIST EASY
 * under beatoraja rules, at most EASY under LR2's and ASSIST EASY under That-Which-Must-Not-Be-Named's. A replay played
 * back gets the lamp its play got, and reads assisted and in its BATTLE mode as its play did.
 */
export function playResultFromPlayState(state: PlayState, facts: PlayResultFacts): PlayResult {
  const gaugeLamp = resolveClearLamp({
    cleared: state.cleared,
    score: facts.score,
    ...(state.gaugeType !== undefined ? { gauge: state.gaugeType } : {}),
    ...(state.gaugeSource !== undefined ? { gaugeSource: state.gaugeSource } : {}),
    ...(facts.judgeRuleset !== undefined ? { ruleset: facts.judgeRuleset } : {}),
  });
  const ruleset = facts.judgeRuleset !== undefined && isRulesetId(facts.judgeRuleset) ? facts.judgeRuleset : undefined;
  const recorded = facts.playedReplay ?? facts.replay;
  const policy = recorded !== undefined ? resolveReplayRecordPolicy(recorded, ruleset) : undefined;
  const lamp =
    facts.practice !== true &&
    policy !== undefined &&
    recorded?.play.course === undefined &&
    facts.course === undefined &&
    (facts.run === undefined || facts.run === 'single')
      ? applyRecordPolicyLamp(gaugeLamp, policy)
      : gaugeLamp;
  const progress = state.totalSeconds > 0 ? Math.max(0, Math.min(1, facts.seconds / state.totalSeconds)) : 1;
  const { shownPoor, ...score } = facts.score;
  const time = resolvePlayTime(facts.seconds, state.totalSeconds, facts.tempo);
  const shown = resultScoreOf(score, shownPoor);
  const cleared = lamp !== 'FAILED';
  const { missCount } = recordPlayFromResult({ ...shown, maxCombo: state.maxCombo, cleared });
  return {
    ...shown,
    ...(facts.practice === true ? { practice: true } : {}),
    maxCombo: state.maxCombo,
    missCount,
    gauge: state.gauge,
    ...resultGaugeOf(state.gaugeOnScale ?? { current: state.gauge, max: 100 }),
    cleared,
    playSeconds: time.playedSeconds,
    chart: facts.chart,
    gaugeHistory: [...state.gaugeHistory, { progress, value: state.gauge }],
    ...(state.totalSeconds > 0 ? { chartSeconds: state.totalSeconds, playLengthSeconds: time.lengthSeconds } : {}),
    scoreHistory: [...state.scoreHistory, { progress, exScore: state.exScore }],
    ...(facts.practice !== true && facts.replay !== undefined ? { replay: facts.replay } : {}),
    ...(facts.playedReplay !== undefined ? { fromReplay: true } : {}),
    ...(facts.autoPlay === true ? { autoPlay: true } : {}),
    ...(facts.scrollModifier !== undefined && facts.scrollModifier !== 'OFF'
      ? { scrollModifier: facts.scrollModifier }
      : {}),
    ...(facts.scrollModifierTimeline !== undefined ? { scrollModifierTimeline: facts.scrollModifierTimeline } : {}),
    lamp,
    assisted: policy !== undefined && policy.assistClass !== 'none',
    savesScore: facts.practice !== true && policy?.updatesScore !== false,
    battleMode: (recorded !== undefined ? recorded.play.battle?.mode : facts.battleMode) ?? 'OFF',
    ...(state.gaugeType !== undefined ? { gaugeType: state.gaugeType } : {}),
    ...(facts.run !== undefined ? { run: facts.run } : {}),
    ...(facts.course !== undefined ? { course: facts.course } : {}),
    ...(facts.judgeRuleset !== undefined ? { judgeRuleset: facts.judgeRuleset } : {}),
    ...(facts.fast !== undefined ? { fast: facts.fast } : {}),
    ...(facts.slow !== undefined ? { slow: facts.slow } : {}),
    judgeTimings: playHistoryArray(state.judgeTimings),
    judgments: playHistoryArray(state.judgments),
    ...(facts.judgeWindows !== undefined ? { judgeWindows: facts.judgeWindows } : {}),
    earlyLate: state.earlyLate,
  };
}

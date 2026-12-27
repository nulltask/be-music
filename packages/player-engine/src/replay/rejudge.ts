/**
 * Re-judging a replay under a ruleset, with ADR 0019's outcomes: a result that is simulated in full, one that is
 * truncated at the point the played run stopped, or none at all ("not simulated") with the reason.
 *
 * {@link simulateReplay} stays the plain simulator: it judges whatever it is given. These wrappers decide first whether
 * the replay can be judged under the target at all, and never synthesize inputs the played run did not record.
 */
import { resolveGaugeTypes, splitGaugePick, type GaugePick, type GaugeType } from '../ruleset/gauge-type.ts';
import { courseGoesOnAfterGivingUp, isCourseStageFailed } from '../ruleset/course.ts';
import type { RulesetId } from '../ruleset/index.ts';
import { simulateCourseReplay, type BeMusicCourseReplay, type ReplayCourseResult } from './course.ts';
import type { BeMusicReplay, ReplayRulesetResult } from './format.ts';
import { simulateReplay, type SimulateReplayOptions } from './simulate.ts';

/**
 * Why a replay is not simulated under a ruleset:
 *
 * - `gauge` — the replay's bare gauge is not one the ruleset defines (`P-ATTACK` under beatoraja, `EX-HARD` under LR2,
 *   `DEATH` under AC outside a course). It is never mapped to a lookalike. A qualified gauge (`lr2:P-ATTACK`) is its
 *   source's under every ruleset, so it is never a reason (#1171).
 * - `custom-judge` — CUSTOM JUDGE stays beatoraja's (#933): it has no reading under another ruleset.
 *
 * Gauge auto-shift is carried under every ruleset, along the target's own gauge ladder (`resolveGaugeShiftLadder`), so
 * it is no reason by itself (#933).
 */
export type ReplayNotSimulatedReason = 'gauge' | 'custom-judge';

/** One ruleset's outcome of re-judging a replay (ADR 0019). */
export type ReplayRejudgeOutcome =
  | { status: 'simulated'; result: ReplayRulesetResult }
  | {
      /**
       * The played run stopped where its survival gauge emptied, and this ruleset's gauge would have survived that
       * point: judged up to it ({@link stoppedAtUs}) and no further. Not ranked.
       */
      status: 'truncated';
      result: ReplayRulesetResult;
      stoppedAtUs: number;
    }
  | { status: 'not-simulated'; reason: ReplayNotSimulatedReason };

/** One ruleset's outcome of re-judging a course replay; a course is truncated where its played run stopped early. */
export type ReplayCourseRejudgeOutcome =
  | { status: 'simulated'; result: ReplayCourseResult }
  | { status: 'truncated'; result: ReplayCourseResult }
  | { status: 'not-simulated'; reason: ReplayNotSimulatedReason; stage?: number };

/** The ruleset a replay was played under (LR2 when the log does not say). */
function playedRuleset(replay: BeMusicReplay): RulesetId {
  return replay.play.judgeRuleset ?? 'lr2';
}

/**
 * Whether `ruleset` defines the bare gauge pick `gauge`. A course stage plays the pick on the ruleset's course gauges,
 * which take every pick but the attack gauges outside LR2, EX-HARD or ASSIST EASY under LR2, ASSIST EASY under plugout,
 * and plugout's EX picks anywhere else (`resolveCourseGaugeId`).
 */
function definesGauge(ruleset: RulesetId, pick: GaugePick, courseStage: boolean): boolean {
  // A bare pick on the ruleset's menu, the common case, needs no split.
  if (!courseStage && resolveGaugeTypes(ruleset).includes(pick as GaugeType)) return true;
  // A qualified gauge keeps its source's reading under every ruleset (carried, ADR 0019).
  if (pick.includes(':') && splitGaugePick(pick)?.source !== undefined) return true;
  if (!courseStage) return false;
  // Anything else, a bare pick or no pick at all, reads as it is.
  const gauge = pick as GaugeType;
  // plugout's course gauges take every pick of its own but ASSIST EASY; its EX picks exist nowhere else.
  if (ruleset === 'plugout') return gauge !== 'ASSIST-EASY' && gauge !== 'P-ATTACK' && gauge !== 'G-ATTACK';
  if (gauge === 'EX-GROOVE' || gauge === 'EX-EASY' || gauge === 'EX-DEATH') return false;
  return ruleset === 'lr2'
    ? gauge !== 'EX-HARD' && gauge !== 'ASSIST-EASY'
    : gauge !== 'P-ATTACK' && gauge !== 'G-ATTACK';
}

/**
 * Why `replay` cannot be judged under `ruleset`, or `undefined` when it can. `player` picks the side of a recorded
 * two-player play, whose gauge it reads.
 */
export function findReplayNotSimulatedReason(
  replay: BeMusicReplay,
  ruleset: RulesetId,
  player: 1 | 2 = 1,
): ReplayNotSimulatedReason | undefined {
  const gauge = player === 2 ? (replay.play.gauge2P ?? replay.play.gauge) : replay.play.gauge;
  // Under the played ruleset too: the engine refuses a bare gauge its ruleset lacks, so only a replay recorded before
  // that (a bare DEATH under That-Which-Must-Not-Be-Named, once played as EX-HARD) fails here, and it is reported.
  if (!definesGauge(ruleset, gauge, replay.play.course !== undefined)) return 'gauge';
  if (ruleset === 'beatoraja') return undefined;
  if (replay.play.customJudge !== undefined) return 'custom-judge';
  return undefined;
}

/**
 * The replay cut where judging stopped at `stoppedAtUs`: nothing after it is judged, and no note past it is missed,
 * as for a run given up there.
 */
function stopReplayAt(replay: BeMusicReplay, stoppedAtUs: number): BeMusicReplay {
  return {
    ...replay,
    inputs: replay.inputs.filter((input) => input.timeUs <= stoppedAtUs),
    // Judgments due at the stop itself still count: it was the judgment that emptied the played gauge.
    play: { ...replay.play, aborted: true, abortedAtUs: stoppedAtUs + 1 },
  };
}

/**
 * Where the played run stopped because its survival gauge emptied (`play.endOnFailure`), re-judged under its own
 * ruleset; `undefined` when it did not stop early for that.
 */
function findFailureStop(replay: BeMusicReplay, options: Omit<SimulateReplayOptions, 'ruleset'>): number | undefined {
  if (replay.play.endOnFailure !== true || replay.play.aborted === true) return undefined;
  const ruleset = playedRuleset(replay);
  const gaugeKey = options.player === 2 && replay.play.gauge2P !== undefined ? 'gauge2P' : 'gauge';
  const gauge = replay.play[gaugeKey];
  // Older dx replays used EX-HARD for a bare DEATH pick. Reconstruct their stop on that curve.
  if (ruleset === 'dx' && replay.play.course === undefined && (gauge === 'DEATH' || gauge === 'DEATH-CORRECTED')) {
    replay = { ...replay, play: { ...replay.play, [gaugeKey]: 'EX-HARD' } };
  }
  let stoppedAtUs: number | undefined;
  simulateReplay(replay, {
    ...options,
    ruleset,
    onJudgment: undefined,
    onFailure: (atUs) => (stoppedAtUs = atUs),
  });
  return stoppedAtUs;
}

/**
 * Re-judges `replay` under `options.ruleset` by ADR 0019's declared rules. Under the played ruleset the replay is
 * simulated as recorded, unless it carries a bare gauge the engine now refuses there. Under another ruleset:
 *
 * - a gauge or option the ruleset cannot read makes it `not-simulated` (see {@link ReplayNotSimulatedReason});
 * - a run that stopped where its survival gauge emptied is judged only up to that point, and is `truncated` when this
 *   ruleset's gauge would have survived it.
 */
export function rejudgeReplay(replay: BeMusicReplay, options: SimulateReplayOptions): ReplayRejudgeOutcome {
  const reason = findReplayNotSimulatedReason(replay, options.ruleset, options.player);
  if (reason !== undefined) return { status: 'not-simulated', reason };
  const stoppedAtUs = options.ruleset === playedRuleset(replay) ? undefined : findFailureStop(replay, options);
  if (stoppedAtUs === undefined) return { status: 'simulated', result: simulateReplay(replay, options) };
  const result = simulateReplay(stopReplayAt(replay, stoppedAtUs), options);
  return result.gauge.failedMidPlay === true
    ? { status: 'simulated', result }
    : { status: 'truncated', result, stoppedAtUs };
}

/** Runs {@link rejudgeReplay} for each ruleset. */
export function rejudgeReplayRulesets(
  replay: BeMusicReplay,
  rulesets: readonly RulesetId[],
  options: Omit<SimulateReplayOptions, 'ruleset'> = {},
): Record<string, ReplayRejudgeOutcome> {
  const outcomes: Record<string, ReplayRejudgeOutcome> = {};
  for (const ruleset of rulesets) outcomes[ruleset] = rejudgeReplay(replay, { ...options, ruleset });
  return outcomes;
}

/** Whether a course result's run ended because a stage failed, by the course rule (`isCourseStageFailed`). */
function endedOnFailedStage(result: ReplayCourseResult): boolean {
  const last = result.stages.at(-1);
  return last !== undefined && isCourseStageFailed(last.ruleset, last.gauge);
}

/** The course replay with its last play, `lastLog`, cut where judging stopped ({@link stopReplayAt}). */
function stopCourseReplayAt(
  courseLog: BeMusicCourseReplay,
  lastLog: BeMusicReplay,
  stoppedAtUs: number,
): BeMusicCourseReplay {
  const cut = stopReplayAt(lastLog, stoppedAtUs);
  if (courseLog.nonstop !== undefined) return { ...courseLog, nonstop: { ...courseLog.nonstop, replay: cut } };
  return {
    ...courseLog,
    stages: courseLog.stages.map((entry) =>
      entry.played && entry.replay === lastLog ? { played: true, replay: cut } : entry,
    ),
  };
}

const playedStageLogs = (courseLog: BeMusicCourseReplay): BeMusicReplay[] =>
  courseLog.stages.flatMap((entry) => (entry.played ? [entry.replay] : []));

/**
 * Why a course replay cannot be judged under `ruleset`, or `undefined` when it can: the reason of its stitched NONSTOP
 * play, else of the first played stage that has one, with that stage's index ({@link findReplayNotSimulatedReason}).
 */
export function findCourseReplayNotSimulatedReason(
  courseLog: BeMusicCourseReplay,
  ruleset: RulesetId,
  player: 1 | 2 = 1,
): { reason: ReplayNotSimulatedReason; stage?: number } | undefined {
  if (courseLog.nonstop !== undefined) {
    const reason = findReplayNotSimulatedReason(courseLog.nonstop.replay, ruleset, player);
    if (reason !== undefined) return { reason };
  }
  for (const [stage, log] of playedStageLogs(courseLog).entries()) {
    const reason = findReplayNotSimulatedReason(log, ruleset, player);
    if (reason !== undefined) return { reason, stage };
  }
  return undefined;
}

/**
 * Re-judges a course replay under `options.ruleset` by ADR 0019's rules, as {@link rejudgeReplay} does for one play:
 * a stage log the ruleset cannot read makes the run `not-simulated`. A run that the played ruleset ended at a failed
 * stage (its last played stage cut where its gauge emptied, or followed by unreached stages) is `truncated` under a
 * ruleset whose gauge would have carried on, since the stages and notes after that point were never played. So is a
 * run that ended on a stage given up, under a ruleset whose course gauge goes on past one (`courseGoesOnAfterGivingUp`).
 * A run this ruleset ends before the last stage played is complete: what the stages after it did is not its own.
 */
export function rejudgeCourseReplay(
  courseLog: BeMusicCourseReplay,
  options: Omit<SimulateReplayOptions, 'course'>,
): ReplayCourseRejudgeOutcome {
  const refusal = findCourseReplayNotSimulatedReason(courseLog, options.ruleset, options.player);
  if (refusal !== undefined) return { status: 'not-simulated', ...refusal };
  const stageLogs = playedStageLogs(courseLog);
  const lastLog = courseLog.nonstop?.replay ?? stageLogs.at(-1);
  if (lastLog === undefined || options.ruleset === playedRuleset(lastLog)) {
    return { status: 'simulated', result: simulateCourseReplay(courseLog, options) };
  }
  const stoppedAtUs = findFailureStop(lastLog, options);
  const judged = stoppedAtUs === undefined ? courseLog : stopCourseReplayAt(courseLog, lastLog, stoppedAtUs);
  const result = simulateCourseReplay(judged, options);
  if (courseLog.nonstop === undefined && result.stages.length < stageLogs.length) {
    return { status: 'simulated', result };
  }
  if (stoppedAtUs === undefined) {
    if (courseLog.nonstop === undefined && lastLog.play.aborted === true) {
      // The played run ended on a stage given up. Where this ruleset's course gauge goes on past it (LR2's), the stages
      // after it were never played, so the result stops short of the run this ruleset would have had.
      const givenUp = result.stages.at(-1);
      const goesOn =
        stageLogs.length < courseLog.stages.length &&
        givenUp !== undefined &&
        courseGoesOnAfterGivingUp(givenUp.ruleset, givenUp);
      return goesOn ? { status: 'truncated', result } : { status: 'simulated', result };
    }
    const unreached =
      courseLog.nonstop === undefined && stageLogs.length < courseLog.stages.length && lastLog.play.aborted !== true;
    if (!unreached || endedOnFailedStage(result)) return { status: 'simulated', result };
    // A stage passed here that failed the played run: the stages after it were never played.
    const played = simulateCourseReplay(courseLog, { ...options, ruleset: playedRuleset(lastLog) });
    return endedOnFailedStage(played) ? { status: 'truncated', result } : { status: 'simulated', result };
  }
  const failed =
    judged.nonstop !== undefined
      ? simulateReplay(judged.nonstop.replay, options).gauge.failedMidPlay === true
      : result.stages.at(-1)?.gauge.failedMidPlay === true;
  return failed ? { status: 'simulated', result } : { status: 'truncated', result };
}

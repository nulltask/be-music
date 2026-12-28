import { replayObservation } from '../scores/replay-reuse.ts';
import { eq } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import {
  checkCourseReplayEligibility,
  findCourseReplayNotSimulatedReason,
  REPLAY_ENGINE_VERSION,
  rejudgeCourseReplay,
  resolveCoursePlayedRuleset,
  type BeMusicCourseReplay,
  type BeMusicReplay,
  type CourseReplayUnrankedReason,
  type ReplayCourseResult,
  hasLegacyCourseLongNoteStructure,
} from '@be-music/player-engine/replay';
import { normalizeCourseConstraints } from '@be-music/player-engine/course';
import type { Database } from '../db/client.ts';
import { course, courseBestScore, courseScore, courseScoreResult } from '../db/schema.ts';
import { sha256HexAsync as sha256Hex } from '@be-music/shared-utils/hash';
import {
  byRulesetOrder,
  isRuleset,
  rankedResults,
  RULESET_IDS,
  type PlayedRulesetId,
  type RulesetId,
  type ResultOutcome,
} from '../rulesets.ts';
import {
  checkPlayedChart,
  checkReplayChart,
  gzipText,
  lowestVerification,
  playedChartStatements,
  putChartDocument,
  type PlayedChart,
  type PlayVerification,
} from '../scores/played-chart.ts';
import { checkChartPlayOptions } from '../scores/chart-play-options.ts';
import { identifyPlay, notSimulatedOf, type SubmissionDeps, outcomeOf } from '../scores/submit.ts';
import { resultOutcome, type NotSimulatedOutcome } from '../scores/simulate-play.ts';
import { storeOnce } from '../scores/store-once.ts';
import { mergeBestScores } from '../scoring/best.ts';
import { clearLampRank } from '@be-music/player-engine/ruleset';
import { mergedCourseBestColumns, selectCourseBestScores, toCourseBestScoreRow, toCourseBestScores } from './bests.ts';
import { courseTrophyRank, mergeCourseTrophy, toCourseStageFigures } from './figures.ts';
import { countCoursePlayers, rankOfCourseExScore } from './ranking.ts';
import { checkNonstopStageCharts, checkUnreachedStageCharts, type StageChartInput } from './stage-charts.ts';
import { checkCourseRun } from './verify.ts';

/** The fingerprint documents of one played stage, in the order the stages were played. */
export interface CourseStageDocuments {
  playDocument: unknown;
  chartDocument?: unknown;
}

export interface CourseSubmissionInput {
  userId: string;
  courseLog: BeMusicCourseReplay;
  /** The course replay as stored (canonical JSON text). */
  courseLogText: string;
  /** One entry per played stage; none for a NONSTOP run, whose stages are rebuilt from {@link stageCharts}. */
  stages: readonly CourseStageDocuments[];
  /** The charts of the stages the server rebuilds: every unreached stage, and every stage of a NONSTOP run. */
  stageCharts?: readonly StageChartInput[];
  submittedBy?: string;
}

export interface CourseRulesetOutcome {
  ruleset: RulesetId;
  rulesetRevision: string;
  exScore: number;
  noteCount: number;
  /** The course lamp, by its rank (`clearLampRank`). */
  clearLamp: number;
  missCount: number;
  maxCombo: number;
  stagesPlayed: number;
  trophy: string | null;
  rank: number;
  players: number;
  improved: { exScore: boolean; lamp: boolean; missCount: boolean; trophy: boolean };
  /** Why the figures are stored unranked ({@link ResultOutcome}). */
  outcome?: ResultOutcome;
}

export type CourseSubmissionOutcome =
  | {
      status: 'accepted' | 'duplicate';
      courseScoreId: string;
      courseFingerprint: string;
      results: CourseRulesetOutcome[];
      /** The rulesets the run cannot be judged under; absent when it is judged under every one. */
      notSimulated?: NotSimulatedOutcome[];
      /** Why the run was stored without ranking it; its results then carry rank and players 0. */
      unranked?: CourseReplayUnrankedReason;
    }
  | { status: 'rejected'; httpStatus: 400 | 409 | 422; reason: string; stage?: number };

/**
 * Accepts one course run (docs/scoreboard.md section 6.1). Each played stage passes the checks a single play does
 * (eligibility, fingerprint documents, chart registration), each unreached stage's chart backs up its facts
 * (`checkUnreachedStageCharts`), the run is re-simulated under every ruleset with `simulateCourseReplay`, and
 * `checkCourseRun` refuses runs whose stages do not follow from each other. A NONSTOP run is
 * verified on its stitched play instead: the server stitches the stage charts again (`checkNonstopStageCharts`) and the
 * play must have been recorded on that chart. A course run creates no chart scores. Rejections never write anything;
 * the course replay goes to R2 before the D1 batch, as for single plays. A run that does not rank (a stage at another
 * tempo, an unreleased course: `checkCourseReplayEligibility`'s `unranked`) is stored and simulated all the same, but
 * moves no course best and takes no place in the course ranking.
 */
export async function submitCourseScore(
  deps: SubmissionDeps,
  input: CourseSubmissionInput,
): Promise<CourseSubmissionOutcome> {
  const { db, blobs } = deps;
  const { courseLog } = input;
  const eligibility = checkCourseReplayEligibility(courseLog);
  if (!eligibility.eligible) {
    return { status: 'rejected', httpStatus: 422, reason: eligibility.reason, ...stageOf(eligibility.stage) };
  }
  const { courseFingerprint, assistFlags, assistClass, unranked } = eligibility;
  // A run with an assisted stage is stored unranked (`assist`, #602); `assisted` keeps which board it would be on.
  const assisted = assistClass !== 'none';
  const playedLogs = courseLog.stages.flatMap((entry) => (entry.played ? [entry.replay] : []));
  const nonstop =
    courseLog.nonstop !== undefined && eligibility.nonstop !== undefined ? eligibility.nonstop : undefined;
  if (input.stages.length !== (nonstop !== undefined ? 0 : playedLogs.length)) {
    return { status: 'rejected', httpStatus: 400, reason: 'invalid-submission' };
  }

  const submissionId = await sha256Hex(
    nonstop !== undefined
      ? identifyNonstopRun(courseFingerprint, courseLog.nonstop!.replay, nonstop.playFingerprint)
      : identifyCourseRun(courseFingerprint, playedLogs, eligibility.stages),
  );
  const existing = await findStoredRun(db, submissionId, input);
  if (existing !== undefined) return existing.answer;

  // Each played stage's chart, as a single play's (L3, chart registration, L4).
  const stageChecks = await checkPlayedStages(db, blobs, eligibility.stages, input.stages, playedLogs);
  if ('rejection' in stageChecks) return stageChecks.rejection;
  const { playedCharts, stageVerifications } = stageChecks;

  // A NONSTOP run's stitched play runs no stage's gameplay options.
  if (nonstop !== undefined && !checkChartPlayOptions(courseLog.nonstop!.replay, undefined).ok) {
    return { status: 'rejected', httpStatus: 422, reason: 'chart-play-options-mismatch' };
  }
  const playedRuleset = resolveCoursePlayedRuleset(courseLog);
  if (playedRuleset === undefined) {
    return { status: 'rejected', httpStatus: 422, reason: 'course-ruleset-mismatch' };
  }
  const stageCharts = input.stageCharts ?? [];
  const charts =
    nonstop !== undefined
      ? checkNonstopStageCharts(courseLog, stageCharts, {
          playFingerprint: nonstop.playFingerprint,
          ruleset: playedRuleset,
        })
      : checkUnreachedStageCharts(courseLog, stageCharts);
  if (!charts.ok) return { status: 'rejected', httpStatus: 422, reason: charts.reason, ...stageOf(charts.stage) };
  const { simulated, notSimulated } = simulateCourseRun(courseLog);
  // The run is checked under the ruleset it was played with, which the Scoreboard need not rank.
  const playedRun =
    (isRuleset(playedRuleset) ? simulated.get(playedRuleset)?.result : undefined) ??
    simulatePlayedRun(courseLog, playedRuleset);
  if (playedRun === undefined) return { status: 'rejected', httpStatus: 422, reason: 'course-ruleset-mismatch' };
  const run = checkCourseRun(courseLog, playedRun);
  if (!run.ok) return { status: 'rejected', httpStatus: 422, reason: run.reason, ...stageOf(run.stage) };

  const now = deps.now();
  const courseScoreId = deps.newId();
  const replayKey = `course-replays/${courseScoreId}.bmcourse.json.gz`;
  await Promise.all([
    gzipText(input.courseLogText).then((compressed) =>
      blobs.put(replayKey, compressed, {
        httpMetadata: { contentType: 'application/json', contentEncoding: 'gzip' },
      }),
    ),
    ...uniqueRegistrations(playedCharts).map((played) => putChartDocument(blobs, played)),
  ]);

  const figures = courseFigures(simulated, { courseScoreId, now, trophies: courseLog.course.trophies });
  // A result with an outcome moves no course best and takes no place in a ranking.
  const ranked = figures.filter(({ outcome }) => outcome === undefined);

  const statements = await courseRunStatements(db, {
    input,
    courseLog,
    nonstop: nonstop !== undefined,
    playedLogs,
    playedCharts,
    stageVerifications,
    now,
    courseFingerprint,
    courseScoreId,
    submissionId,
    playedRuleset,
    assisted,
    assistFlags,
    replayKey,
    unranked,
    figures,
    ranked,
  });
  // As for a single play, the bests read first are the very ones the batch's upserts merge the run into.
  const batch = await storeOnce({
    id: courseScoreId,
    store: () => db.batch([selectCourseBestScores(db, input.userId, courseFingerprint, assisted), ...statements]),
    findStored: () => findStoredRun(db, submissionId, input),
    blobs,
    replayKey,
  });
  if ('stored' in batch) return batch.stored;
  const [bestsBefore] = batch.rows;
  const currentBests = new Map(bestsBefore.map((row) => [row.ruleset, toCourseBestScores(row)]));

  const results = await Promise.all(
    figures.map(async ({ ruleset, result, outcome, lamp, play, trophy }): Promise<CourseRulesetOutcome> => {
      if (unranked !== undefined || outcome !== undefined) {
        return {
          ...unrankedCourseOutcome({ ...result, ruleset, rulesetRevision: result.ruleset, clearLamp: lamp }),
          ...outcomeOf(outcome),
        };
      }
      const current = currentBests.get(ruleset);
      const update = mergeBestScores(current, play);
      const filter = { courseFingerprint, ruleset, assisted, includeAnonymous: true, playedHereOnly: false };
      const [rank, players] = await Promise.all([
        rankOfCourseExScore(db, filter, update.next.bestEx, input.userId),
        countCoursePlayers(db, filter),
      ]);
      return {
        ruleset,
        rulesetRevision: result.ruleset,
        exScore: result.exScore,
        noteCount: result.noteCount,
        clearLamp: lamp,
        missCount: result.missCount,
        maxCombo: result.maxCombo,
        stagesPlayed: result.stagesPlayed,
        trophy: result.trophy ?? null,
        rank,
        players,
        improved: { ...update.improved, trophy: mergeCourseTrophy(current?.trophy, trophy).improved },
      };
    }),
  );
  return {
    status: 'accepted',
    courseScoreId,
    courseFingerprint,
    results,
    ...notSimulatedOf(notSimulated),
    ...(unranked !== undefined ? { unranked } : {}),
  };
}

/** The run stored under a submission id and the answer to its resubmission; undefined when none is. */
async function findStoredRun(
  db: Database,
  submissionId: string,
  { userId, courseLog }: Pick<CourseSubmissionInput, 'userId' | 'courseLog'>,
): Promise<{ id: string; answer: CourseSubmissionOutcome } | undefined> {
  const existing = await db.query.courseScore.findFirst({ where: eq(courseScore.submissionId, submissionId) });
  if (existing === undefined) return undefined;
  if (existing.userId !== userId) {
    return { id: existing.id, answer: { status: 'rejected', httpStatus: 409, reason: 'play-already-submitted' } };
  }
  return {
    id: existing.id,
    answer: {
      status: 'duplicate',
      courseScoreId: existing.id,
      courseFingerprint: existing.courseFingerprint,
      results: await loadCourseOutcomes(db, existing),
      ...notSimulatedOf(
        RULESET_IDS.flatMap((ruleset) => {
          const refusal = findCourseReplayNotSimulatedReason(courseLog, ruleset);
          return refusal === undefined ? [] : [{ ruleset, reason: refusal.reason }];
        }),
      ),
      ...(existing.unranked !== null ? { unranked: existing.unranked } : {}),
    },
  };
}

/** A course run that passed the eligibility check. */
type EligibleCourseRun = Extract<ReturnType<typeof checkCourseReplayEligibility>, { eligible: true }>;

/** A refused course submission. */
type CourseRejection = Extract<CourseSubmissionOutcome, { status: 'rejected' }>;

/**
 * Checks each played stage's chart as a single play's (L3, chart registration, L4, L5), in play order. The first stage
 * that fails ends the check with its rejection.
 */
async function checkPlayedStages(
  db: Database,
  blobs: R2Bucket,
  stages: EligibleCourseRun['stages'],
  documents: readonly CourseStageDocuments[],
  playedLogs: readonly BeMusicReplay[],
): Promise<{ rejection: CourseRejection } | { playedCharts: PlayedChart[]; stageVerifications: PlayVerification[] }> {
  const playedCharts: PlayedChart[] = [];
  const stageVerifications: PlayVerification[] = [];
  for (const [index, stage] of stages.entries()) {
    const check = await checkPlayedChart(db, blobs, { ...stage, ...documents[index]! });
    if (!check.ok)
      return { rejection: { status: 'rejected', httpStatus: check.httpStatus, reason: check.reason, stage: index } };
    const chartOptions = checkChartPlayOptions(playedLogs[index]!, documents[index]!.playDocument);
    if (!chartOptions.ok)
      return { rejection: { status: 'rejected', httpStatus: 422, reason: chartOptions.reason, stage: index } };
    // L5, as for a single play. A NONSTOP run sends no stage documents and is rebuilt from its stage charts below.
    const replayChart = checkReplayChart(playedLogs[index]!, documents[index]!.playDocument, check.verification);
    if (!replayChart.ok)
      return { rejection: { status: 'rejected', httpStatus: 422, reason: replayChart.reason, stage: index } };
    playedCharts.push(check);
    stageVerifications.push(replayChart.verification);
  }
  return { playedCharts, stageVerifications };
}

/**
 * Re-judges the run under every ruleset by ADR 0019's rules, as a single play's: a ruleset that cannot read it stores
 * nothing, and a truncated run stores its figures unranked.
 */
function simulateCourseRun(courseLog: BeMusicCourseReplay): {
  simulated: Map<RulesetId, { result: ReplayCourseResult; outcome: ResultOutcome | undefined }>;
  notSimulated: NotSimulatedOutcome[];
} {
  const simulated = new Map<RulesetId, { result: ReplayCourseResult; outcome: ResultOutcome | undefined }>();
  const notSimulated: NotSimulatedOutcome[] = [];
  for (const ruleset of RULESET_IDS) {
    const outcome = rejudgeCourseReplay(courseLog, { ruleset });
    if (outcome.status === 'not-simulated') notSimulated.push({ ruleset, reason: outcome.reason });
    else
      simulated.set(ruleset, {
        result: outcome.result,
        outcome: resultOutcome(outcome.status === 'truncated', hasLegacyCourseLongNoteStructure(courseLog, ruleset)),
      });
  }
  return { simulated, notSimulated };
}

/** Each simulated ruleset's figures, with the play and the trophy the player's bests on the course are merged with. */
function courseFigures(
  simulated: ReturnType<typeof simulateCourseRun>['simulated'],
  run: { courseScoreId: string; now: number; trophies: BeMusicCourseReplay['course']['trophies'] },
) {
  const { courseScoreId, now } = run;
  return [...simulated].map(([ruleset, { result, outcome }]) => {
    const lamp = clearLampRank(result.lamp);
    const play = {
      scoreId: courseScoreId,
      playedAt: now,
      exScore: result.exScore,
      lamp,
      missCount: result.missCount,
    };
    const trophy = {
      scoreId: courseScoreId,
      trophy: result.trophy ?? null,
      rank: courseTrophyRank(run.trophies, result.trophy),
    };
    return { ruleset, result, outcome, lamp, play, trophy };
  });
}

/** The figures of one ruleset's result, as {@link courseFigures} gives them. */
type CourseFigures = ReturnType<typeof courseFigures>[number];

/**
 * The D1 statements that store an accepted run, in batch order: the played stages' charts, the course, the run, its
 * results, and the course bests it moves.
 */
async function courseRunStatements(
  db: Database,
  run: {
    input: CourseSubmissionInput;
    courseLog: BeMusicCourseReplay;
    nonstop: boolean;
    playedLogs: readonly BeMusicReplay[];
    playedCharts: readonly PlayedChart[];
    stageVerifications: readonly PlayVerification[];
    now: number;
    courseFingerprint: string;
    courseScoreId: string;
    submissionId: string;
    playedRuleset: PlayedRulesetId;
    assisted: boolean;
    assistFlags: EligibleCourseRun['assistFlags'];
    replayKey: string;
    unranked: CourseReplayUnrankedReason | undefined;
    figures: readonly CourseFigures[];
    ranked: readonly CourseFigures[];
  },
): Promise<BatchItem<'sqlite'>[]> {
  const { input, courseLog, nonstop, playedLogs, playedCharts, stageVerifications, now } = run;
  const { courseFingerprint, courseScoreId, submissionId, playedRuleset, assisted, assistFlags } = run;
  const { replayKey, unranked, figures, ranked } = run;
  // A NONSTOP run's gauge is its stitched play's.
  const lastPlayed = courseLog.nonstop?.replay ?? playedLogs.at(-1)!;
  const statements: BatchItem<'sqlite'>[] = [
    // A NONSTOP run registers no stage charts: its cut-out stages carry the stitched play's judge rank and TOTAL, not
    // their charts' own.
    ...(nonstop
      ? []
      : playedLogs.flatMap((replay, index) =>
          playedChartStatements(db, input.userId, replay, playedCharts[index]!, now),
        )),
    db
      .insert(course)
      .values({
        courseFingerprint,
        name: courseLog.course.name,
        kind: courseLog.course.kind,
        constraints: [...new Set(normalizeCourseConstraints(courseLog.course.constraints))].sort(),
        stageChartFingerprints: courseLog.stages.map((entry) =>
          entry.played ? entry.replay.chart.chartFingerprint! : entry.chartFingerprint!,
        ),
        createdAt: new Date(now),
        updatedAt: new Date(now),
      })
      // The first run names the course; a concurrent first run may have registered it already.
      .onConflictDoNothing(),
    db.insert(courseScore).values({
      id: courseScoreId,
      submissionId,
      ...(await replayObservation(
        courseScore,
        input.userId,
        courseFingerprint,
        nonstop ? [courseLog.nonstop!.replay] : playedLogs,
      )),
      userId: input.userId,
      courseFingerprint,
      playedRuleset,
      gauge: lastPlayed.play.gauge,
      assisted,
      assistFlags,
      // A NONSTOP run's charts were all rebuilt here from the stage charts, which hash to their chart fingerprints.
      verification: lowestVerification(stageVerifications),
      stagesPlayed: playedLogs.length,
      recordedBy: courseLog.recorder !== undefined ? { ...courseLog.recorder } : null,
      submittedBy: input.submittedBy ?? null,
      serverEngine: REPLAY_ENGINE_VERSION,
      replayKey,
      unranked: unranked ?? null,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    }),
    ...figures.map(({ ruleset, result, outcome, lamp, trophy }) =>
      db.insert(courseScoreResult).values({
        courseScoreId,
        ruleset,
        rulesetRevision: result.ruleset,
        exScore: result.exScore,
        noteCount: result.noteCount,
        clearLamp: lamp,
        missCount: result.missCount,
        maxCombo: result.maxCombo,
        stagesPlayed: result.stagesPlayed,
        trophy: trophy.trophy,
        trophyRank: trophy.rank,
        stages: result.stages.map(toCourseStageFigures),
        gaugeType: result.gauge.type,
        gaugeFinal: result.gauge.final,
        judges: { ...result.judge, fast: result.fast, slow: result.slow },
        outcome: outcome ?? null,
      }),
    ),
    // An unranked run moves no course best. The row holds this run alone; a stored best is merged with it.
    ...(unranked !== undefined ? [] : ranked).map(({ ruleset, play, trophy }) =>
      db
        .insert(courseBestScore)
        .values(
          toCourseBestScoreRow(
            { userId: input.userId, courseFingerprint, ruleset, assisted },
            mergeBestScores(undefined, play).next,
            mergeCourseTrophy(undefined, trophy).next,
            playedRuleset === ruleset,
            now,
          ),
        )
        .onConflictDoUpdate({
          target: [
            courseBestScore.userId,
            courseBestScore.courseFingerprint,
            courseBestScore.ruleset,
            courseBestScore.assisted,
          ],
          set: mergedCourseBestColumns(play.lamp),
        }),
    ),
  ];
  return statements;
}

/** The outcome of an unranked run under one ruleset: its figures, with no rank, players or best moved. */
/** The run judged under the ruleset it was played with; `undefined` when that ruleset cannot read it. */
function simulatePlayedRun(courseLog: BeMusicCourseReplay, ruleset: PlayedRulesetId): ReplayCourseResult | undefined {
  const outcome = rejudgeCourseReplay(courseLog, { ruleset });
  return outcome.status === 'not-simulated' ? undefined : outcome.result;
}

function unrankedCourseOutcome(figures: {
  ruleset: RulesetId;
  rulesetRevision: string;
  exScore: number;
  noteCount: number;
  clearLamp: number;
  missCount: number;
  maxCombo: number;
  stagesPlayed: number;
  trophy?: string | null;
}): CourseRulesetOutcome {
  return {
    ruleset: figures.ruleset,
    rulesetRevision: figures.rulesetRevision,
    exScore: figures.exScore,
    noteCount: figures.noteCount,
    clearLamp: figures.clearLamp,
    missCount: figures.missCount,
    maxCombo: figures.maxCombo,
    stagesPlayed: figures.stagesPlayed,
    trophy: figures.trophy ?? null,
    rank: 0,
    players: 0,
    improved: { exScore: false, lamp: false, missCount: false, trophy: false },
  };
}

/**
 * What identifies a course run regardless of who recorded it or when: the course and each played stage as
 * `identifyPlay` identifies a single play. Its hash is the course submission id.
 */
export function identifyCourseRun(
  courseFingerprint: string,
  playedLogs: readonly BeMusicReplay[],
  stages: ReadonlyArray<{ playFingerprint: string }>,
): string {
  return JSON.stringify({
    courseFingerprint,
    stages: playedLogs.map((replay, index) => identifyPlay(replay, stages[index]!.playFingerprint)),
  });
}

/** {@link identifyCourseRun} for a NONSTOP run: the course and its stitched play, as `identifyPlay` identifies it. */
export function identifyNonstopRun(courseFingerprint: string, replay: BeMusicReplay, playFingerprint: string): string {
  return JSON.stringify({ courseFingerprint, nonstop: identifyPlay(replay, playFingerprint) });
}

function stageOf(stage: number | undefined): { stage?: number } {
  return stage === undefined ? {} : { stage };
}

/** The new charts among the stages, once each (a course can play one chart twice). */
function uniqueRegistrations(playedCharts: readonly PlayedChart[]): PlayedChart[] {
  const seen = new Set<string>();
  return playedCharts.filter((played) => {
    if (played.registration === undefined || seen.has(played.chartFingerprint)) return false;
    seen.add(played.chartFingerprint);
    return true;
  });
}

/** The outcome of an already stored run, for a resubmission. Ranks reflect the current standings. */
async function loadCourseOutcomes(
  db: Database,
  run: Pick<typeof courseScore.$inferSelect, 'id' | 'userId' | 'courseFingerprint' | 'assisted' | 'unranked'>,
): Promise<CourseRulesetOutcome[]> {
  const { courseFingerprint, assisted } = run;
  const rows = await db.select().from(courseScoreResult).where(eq(courseScoreResult.courseScoreId, run.id));
  const outcomes = await Promise.all(
    rankedResults(rows).map(async (row): Promise<CourseRulesetOutcome> => {
      if (run.unranked !== null || row.outcome !== null) {
        return { ...unrankedCourseOutcome(row), ...outcomeOf(row.outcome) };
      }
      const filter = {
        courseFingerprint,
        ruleset: row.ruleset,
        assisted,
        includeAnonymous: true,
        playedHereOnly: false,
      };
      const [rank, players] = await Promise.all([
        rankOfCourseExScore(db, filter, row.exScore, run.userId),
        countCoursePlayers(db, filter),
      ]);
      return {
        ruleset: row.ruleset,
        rulesetRevision: row.rulesetRevision,
        exScore: row.exScore,
        noteCount: row.noteCount,
        clearLamp: row.clearLamp,
        missCount: row.missCount,
        maxCombo: row.maxCombo,
        stagesPlayed: row.stagesPlayed,
        trophy: row.trophy,
        rank,
        players,
        improved: { exScore: false, lamp: false, missCount: false, trophy: false },
      };
    }),
  );
  return outcomes.sort(byRulesetOrder);
}

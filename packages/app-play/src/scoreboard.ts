import type { LibraryChart } from '@be-music/player-scene-model';
import { scoreboardLink } from './service-links.ts';
import type { RankingPage } from './services/ranking-target.ts';
import { playerText } from './player-copy.ts';
import { scoreboardPlayerName } from './account.ts';
import {
  computeFingerprintOfDocument,
  createChartFingerprintDocument,
  createPlayFingerprintDocument,
  hasControlFlow,
  hasFootPedalPath,
  isPMSChartPath,
  type BeMusicFingerprintDocument,
} from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { resolveBMSControlFlowWithDraws } from '@be-music/chart-parser/core';
import { readRenewedSession, renewSession, sendWithSession } from './session-renewal.ts';
import { libraryChartFingerprint } from './services/library-chart-fingerprint.ts';
import {
  checkCourseReplayEligibility,
  checkReplayEligibility,
  resolveCourseStageChartFingerprints,
  type BeMusicCourseReplay,
  type BeMusicReplay,
  parseReplay,
  type CourseReplayIneligibleReason,
  type CourseReplayUnrankedReason,
  type ReplayUnrankedReason,
  type RulesetId,
  listCoursePlays,
} from '@be-music/player-engine/replay';

/** What the Scoreboard API needs for one play (docs/scoreboard.md section 5.1). */
export interface ScoreboardSubmission {
  replay: BeMusicReplay;
  playDocument: BeMusicFingerprintDocument;
  chartDocument: BeMusicFingerprintDocument;
}

export type SubmissionPreparation =
  | { ok: true; submission: ScoreboardSubmission }
  | { ok: false; reason: 'auto-play' | 'two-player' | 'missing-fingerprint' | 'fingerprint-mismatch' };

/**
 * Builds the submission of a finished play from its replay and the song's chart as loaded. The play document is
 * rebuilt the way the recorder fingerprinted the play (the source chart resolved with the log's `#RANDOM` / `#SWITCH`
 * draws, the chart path as the lane-mode input), then checked against the log's play fingerprint, so a play the server would
 * reject as a mismatch is never sent. Only auto plays and logs without fingerprints are skipped here: a play the
 * Scoreboard does not rank (another tempo) is still sent, and the Scoreboard decides what it shows.
 */
export function prepareScoreboardSubmission(
  replay: BeMusicReplay,
  sourceChart: BeMusicJSON,
  chartPath: string | undefined,
): SubmissionPreparation {
  // The server applies the same check (`checkReplayEligibility`); it ranks assists apart and stores unranked plays.
  const eligibility = checkReplayEligibility(replay);
  if (!eligibility.eligible) {
    return { ok: false, reason: eligibility.reason };
  }
  const documents = rebuildDocuments(replay, sourceChart, chartPath, eligibility);
  if (documents === undefined) return { ok: false, reason: 'fingerprint-mismatch' };
  return { ok: true, submission: { replay, ...documents } };
}

/**
 * Both fingerprint documents of a play, rebuilt from the source chart as the recorder fingerprinted it, or `undefined`
 * when they would not hash to the replay's fingerprints.
 */
function rebuildDocuments(
  replay: BeMusicReplay,
  sourceChart: BeMusicJSON,
  chartPath: string | undefined,
  fingerprints: { chartFingerprint: string; playFingerprint: string },
): { playDocument: BeMusicFingerprintDocument; chartDocument: BeMusicFingerprintDocument } | undefined {
  const playedChart = hasControlFlow(sourceChart)
    ? resolveBMSControlFlowWithDraws(sourceChart, replay.play.randomDraws ?? [])
    : sourceChart;
  const options = { chartPath };
  const playDocument = createPlayFingerprintDocument(playedChart, options);
  const chartDocument = createChartFingerprintDocument(sourceChart, options);
  if (
    computeFingerprintOfDocument(playDocument) !== fingerprints.playFingerprint ||
    computeFingerprintOfDocument(chartDocument) !== fingerprints.chartFingerprint
  ) {
    return undefined;
  }
  return { playDocument, chartDocument };
}

/** The API's answer for one ruleset (`RulesetOutcome` in `@be-music/app-scoreboard`). */
export interface ScoreboardRulesetResult {
  ruleset: RulesetId;
  exScore: number;
  clearLamp: number;
  missCount: number;
  /** 0 for a play the Scoreboard stores but does not rank. */
  rank: number;
  players: number;
  improved: { exScore: boolean; lamp: boolean; missCount: boolean };
  /**
   * Set on figures the Scoreboard keeps unranked. `truncated`: judged only up to where the play stopped on failure (ADR
   * 0019).
   */
  outcome?: 'truncated';
}

/** A ruleset the Scoreboard cannot judge the play under (`NotSimulatedOutcome` in `@be-music/app-scoreboard`). */
export interface ScoreboardNotSimulated {
  ruleset: RulesetId;
  reason: string;
}

/** Why the Scoreboard stored a play or a course run without ranking it. */
export type ScoreboardUnrankedReason = ReplayUnrankedReason | CourseReplayUnrankedReason;

export type ScoreboardSubmitResult =
  | {
      status: 'accepted' | 'duplicate';
      scoreId: string;
      results: ScoreboardRulesetResult[];
      /** The rulesets the Scoreboard cannot judge the play under. */
      notSimulated?: ScoreboardNotSimulated[];
      /** Why the Scoreboard stored the play without ranking it. */
      unranked?: ReplayUnrankedReason;
    }
  | { status: 'failed'; httpStatus: number; error: string };

export interface ScoreboardClientOptions {
  /** Defaults to the global `fetch`. Requests are same-origin, so the session cookie rides along. */
  fetch?: typeof fetch;
  /** Sent as `Be-Music-Client` (docs/scoreboard.md section 5.1). */
  client?: string;
  /**
   * Renews a session that ended while the player stayed open (`session-renewal.ts`). Defaults to a hidden frame in a
   * browser and to nothing elsewhere.
   */
  renewSession?: () => Promise<void>;
  /** The only player it is sent for (`libraryOwner`): another account's session counts as none. Anyone's by default. */
  owner?: string;
}

/**
 * Sends one play to the Scoreboard: requires an Accounts session, posts the replay gzipped
 * with its play document, and resends with the chart document when the server does not know the chart (409).
 */
export async function submitToScoreboard(
  submission: ScoreboardSubmission,
  options: ScoreboardClientOptions = {},
): Promise<ScoreboardSubmitResult> {
  const response = await postWithChartDocuments('/api/v0/scores', options, (withChartDocument) => ({
    replay: submission.replay,
    playDocument: submission.playDocument,
    ...(withChartDocument ? { chartDocument: submission.chartDocument } : {}),
  }));
  if (!(response instanceof Response)) return response;
  if (response.status === 201 || response.status === 200) {
    const body = (await response.json()) as {
      scoreId: string;
      results: ScoreboardRulesetResult[];
      notSimulated?: ScoreboardNotSimulated[];
      unranked?: ReplayUnrankedReason;
    };
    return { status: response.status === 201 ? 'accepted' : 'duplicate', ...body };
  }
  return { status: 'failed', httpStatus: response.status, error: (await readError(response)) ?? 'unknown' };
}

/** The top run on a chart's Scoreboard ranking: its replay and the name of the player who set it. */
export interface ScoreboardTopRun {
  readonly replay: BeMusicReplay;
  /** The player's display name, else their handle; absent when the ranking names neither. */
  readonly playerName?: string;
}

/**
 * Fetches the replay of the top run on a chart's Scoreboard ranking under `ruleset` (unassisted plays): the ranking's
 * first entry (`GET /api/v0/charts/:chartFingerprint/scoreboard?limit=1`), then the replay of the score that set it
 * (`GET /api/v0/scores/:id/replay`, gzip-compressed on the wire). `undefined` when the chart has no ranked run or its
 * replay cannot be read; a replay ghost then plays without one, and `log` hears why. No session is needed for a public
 * replay. With `rivals`, the top run among the signed-in player's rivals instead, which needs a session.
 */
export async function fetchScoreboardTopReplay(
  chartFingerprint: string,
  ruleset: RulesetId,
  options: Pick<ScoreboardClientOptions, 'fetch'> & { rivals?: boolean; log?: (message: string) => void } = {},
): Promise<ScoreboardTopRun | undefined> {
  const doFetch = options.fetch ?? fetch.bind(globalThis);
  const board = options.rivals === true ? 'rivals’ ranking' : 'ranking';
  const none = (reason: string): undefined => {
    options.log?.(
      `no ${options.rivals === true ? 'rival' : 'Scoreboard'} ghost for ${chartFingerprint} (${ruleset}): ${reason}`,
    );
    return undefined;
  };
  const query = new URLSearchParams({ ruleset, limit: '1', ...(options.rivals === true ? { rivals: '1' } : {}) });
  const ranking = await sendWithSession(
    () =>
      doFetch(`/api/v0/charts/${encodeURIComponent(chartFingerprint)}/scoreboard?${query}`, {
        credentials: 'same-origin',
      }),
    { fetch: doFetch },
  );
  if (!ranking.ok)
    return none(
      ranking.status === 401
        ? `the ${board} needs a session (HTTP 401)`
        : `the ${board} could not be read (HTTP ${ranking.status})`,
    );
  const body = (await ranking.json().catch(() => undefined)) as
    | { entries?: { exScoreId?: unknown; displayName?: unknown; handle?: unknown }[] }
    | undefined;
  if (body === undefined) return none(`the ${board} is not JSON`);
  const top = body.entries?.[0];
  const scoreId = top?.exScoreId;
  if (typeof scoreId !== 'string' || scoreId.length === 0) return none(`the ${board} has no unassisted run`);
  const replay = await doFetch(`/api/v0/scores/${encodeURIComponent(scoreId)}/replay`, { credentials: 'same-origin' });
  if (!replay.ok)
    return none(
      replay.status === 404
        ? `the replay of score ${scoreId} is private, hidden or gone (HTTP 404)`
        : `the replay of score ${scoreId} could not be read (HTTP ${replay.status})`,
    );
  // The browser undoes the `content-encoding: gzip` the replay is served with.
  const playerName = top === undefined ? undefined : scoreboardPlayerName(top);
  return { replay: parseReplay(await replay.text()), ...(playerName !== undefined ? { playerName } : {}) };
}

/**
 * Reads a stretch of a chart's Scoreboard ranking under `ruleset` (unassisted plays): the EX scores from `offset`,
 * best first, and the ranking's player count (`GET /api/v0/charts/:chartFingerprint/scoreboard`). `undefined` when
 * the ranking cannot be read. No session is needed. With `rivals`, the ranking holds only the signed-in player's
 * rivals, and cannot be read without a session.
 */
export async function fetchScoreboardRankingPage(
  chartFingerprint: string,
  ruleset: RulesetId,
  offset: number,
  limit: number,
  options: Pick<ScoreboardClientOptions, 'fetch'> & { rivals?: boolean } = {},
): Promise<RankingPage | undefined> {
  const doFetch = options.fetch ?? fetch.bind(globalThis);
  const query = new URLSearchParams({
    ruleset,
    offset: String(offset),
    limit: String(limit),
    ...(options.rivals === true ? { rivals: '1' } : {}),
  });
  const response = await sendWithSession(
    () =>
      doFetch(`/api/v0/charts/${encodeURIComponent(chartFingerprint)}/scoreboard?${query}`, {
        credentials: 'same-origin',
      }),
    { fetch: doFetch },
  ).catch(() => undefined);
  if (response === undefined || !response.ok) return undefined;
  const body = (await response.json().catch(() => undefined)) as
    | { entries?: { exScore?: unknown; handle?: unknown }[]; players?: unknown }
    | undefined;
  if (!Array.isArray(body?.entries) || typeof body.players !== 'number') return undefined;
  const exScores: number[] = [];
  const handles: string[] = [];
  for (const entry of body.entries) {
    if (typeof entry.exScore !== 'number') return undefined;
    exScores.push(entry.exScore);
    if (typeof entry.handle === 'string') handles.push(entry.handle);
  }
  // Each entry's player too, when every entry names one: RIVAL_<n> looks one rival up by handle.
  return handles.length === exScores.length && handles.length > 0
    ? { exScores, handles, players: body.players }
    : { exScores, players: body.players };
}

/**
 * The handles of the signed-in player's rivals, in the order the player set on the Scoreboard (`GET /api/v0/me/rivals`),
 * which `RIVAL_<n>` counts in. `undefined` when they cannot be read: signed out, or no network.
 */
export async function fetchScoreboardRivalOrder(
  options: Pick<ScoreboardClientOptions, 'fetch'> = {},
): Promise<string[] | undefined> {
  const doFetch = options.fetch ?? fetch.bind(globalThis);
  const response = await sendWithSession(() => doFetch('/api/v0/me/rivals', { credentials: 'same-origin' }), {
    fetch: doFetch,
  }).catch(() => undefined);
  if (response === undefined || !response.ok) return undefined;
  const body = (await response.json().catch(() => undefined)) as { rivals?: { handle?: unknown }[] } | undefined;
  if (!Array.isArray(body?.rivals)) return undefined;
  const handles = body.rivals.map((rival) => rival.handle);
  return handles.every((handle): handle is string => typeof handle === 'string') ? handles : undefined;
}

/**
 * Requires a session, posts `body(false)` gzipped, and resends `body(true)` (with
 * the chart documents) when the server does not know a chart (409 `chart-document-required`).
 */
async function postWithChartDocuments(
  path: string,
  options: ScoreboardClientOptions,
  body: (withChartDocuments: boolean) => unknown,
): Promise<Response | { status: 'failed'; httpStatus: number; error: string }> {
  const doFetch = options.fetch ?? fetch.bind(globalThis);
  const renew = options.renewSession ?? renewSession;
  // Asked first: a signed-out player sends nothing, so the browser logs no 401.
  const session = await readRenewedSession(doFetch, renew);
  // A failing service has not said that nobody is signed in: the play did not get through.
  if (!session.answered) throw new Error('the session could not be read');
  if (!session.signedIn || (options.owner !== undefined && session.owner !== options.owner))
    return { status: 'failed', httpStatus: 401, error: 'sign-in-required' };

  const post = (withChartDocuments: boolean): Promise<Response> =>
    sendWithSession(
      async () =>
        doFetch(path, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'content-type': 'application/json',
            'content-encoding': 'gzip',
            ...(options.client !== undefined ? { 'be-music-client': options.client } : {}),
          },
          body: await gzipJSON(body(withChartDocuments)),
        }),
      // The play is of whoever was signed in just now, also on a page that could not tell whose it is.
      { fetch: doFetch, renewSession: renew, ...(session.owner === undefined ? {} : { owner: session.owner }) },
    );

  const response = await post(false);
  if (response.status === 409 && (await readError(response.clone())) === 'chart-document-required') {
    return await post(true);
  }
  return response;
}

/**
 * What the Scoreboard API needs for one course run: the course replay, each played stage's documents, and the charts
 * of the stages the server rebuilds (every unreached stage, and every stage of a NONSTOP run).
 */
export interface CourseScoreboardSubmission {
  courseReplay: BeMusicCourseReplay;
  /** One entry per played stage; none for a NONSTOP run. */
  stages: Array<{ playDocument: BeMusicFingerprintDocument; chartDocument: BeMusicFingerprintDocument }>;
  stageCharts: Array<{ stage: number; chart: BeMusicJSON; pms?: boolean; pedal?: boolean }>;
}

export type CourseSubmissionPreparation =
  | { ok: true; submission: CourseScoreboardSubmission }
  | { ok: false; reason: CourseReplayIneligibleReason | 'fingerprint-mismatch' };

/**
 * Builds the submission of a finished course run: the course replay, with the fingerprint documents of each played
 * stage rebuilt from the stage's chart as the course played it (`stageCharts`, one per course stage, in order) and
 * checked like a single play's, and the chart of each stage the server rebuilds itself: every stage the run never
 * reached (the server checks the notes they count as BP), and every stage of a NONSTOP run (the server stitches them
 * again; a NONSTOP run sends no documents). Each such chart must hash to the chart fingerprint the log names for its
 * stage. Runs the server would refuse outright (auto play, a stage chart without its fingerprint) are skipped here
 * (`checkCourseReplayEligibility`); a run the Scoreboard stores without ranking (another tempo, an unreleased course) is
 * sent.
 */
export function prepareCourseScoreboardSubmission(
  courseReplay: BeMusicCourseReplay,
  stageCharts: ReadonlyArray<{ chart: BeMusicJSON; chartPath: string | undefined }>,
): CourseSubmissionPreparation {
  const eligibility = checkCourseReplayEligibility(courseReplay);
  if (!eligibility.eligible) {
    return { ok: false, reason: eligibility.reason };
  }
  const stages: CourseScoreboardSubmission['stages'] = [];
  const rebuilt: CourseScoreboardSubmission['stageCharts'] = [];
  const chartFingerprints = resolveCourseStageChartFingerprints(courseReplay);
  // A NONSTOP run has no replay of a stage: the server rebuilds the chart of every one.
  const replays = courseReplay.nonstop !== undefined ? [] : listCoursePlays(courseReplay);
  for (const [index, chartFingerprint] of chartFingerprints.entries()) {
    const stageChart = stageCharts[index];
    if (stageChart === undefined) return { ok: false, reason: 'fingerprint-mismatch' };
    const replay = replays[index];
    if (replay !== undefined) {
      const documents = rebuildDocuments(replay, stageChart.chart, stageChart.chartPath, eligibility.stages[index]!);
      if (documents === undefined) return { ok: false, reason: 'fingerprint-mismatch' };
      stages.push(documents);
      continue;
    }
    if (courseStageChartFingerprint(stageChart) !== chartFingerprint) {
      return { ok: false, reason: 'fingerprint-mismatch' };
    }
    // The server needs what the path says about the lanes, not the path.
    const pms = isPMSChartPath(stageChart.chartPath);
    const pedal = !pms && hasFootPedalPath(stageChart.chartPath);
    rebuilt.push({
      stage: index,
      chart: stageChart.chart,
      ...(pms ? { pms } : {}),
      ...(pedal ? { pedal } : {}),
    });
  }
  return { ok: true, submission: { courseReplay, stages, stageCharts: rebuilt } };
}

/**
 * The chart fingerprint of a course stage's chart, as the recorder would record it had the stage been played (the
 * chart as the course plays it, the chart path as the lane-mode input). It keys an unreached stage of a course play
 * log; `undefined` when the chart cannot be fingerprinted.
 */
export function courseStageChartFingerprint(stage: {
  chart: BeMusicJSON;
  chartPath: string | undefined;
}): string | undefined {
  return libraryChartFingerprint(stage);
}

/** The API's answer for one ruleset of a course run (`CourseRulesetOutcome` in `@be-music/app-scoreboard`). */
export interface CourseScoreboardRulesetResult extends ScoreboardRulesetResult {
  stagesPlayed: number;
  trophy: string | null;
}

export type CourseScoreboardSubmitResult =
  | {
      status: 'accepted' | 'duplicate';
      courseScoreId: string;
      results: CourseScoreboardRulesetResult[];
      /** The rulesets the Scoreboard cannot judge the run under. */
      notSimulated?: ScoreboardNotSimulated[];
      /** Why the Scoreboard stored the run without ranking it. */
      unranked?: CourseReplayUnrankedReason;
    }
  | { status: 'failed'; httpStatus: number; error: string };

/**
 * Sends one course run to the Scoreboard (`POST /api/v0/course-scores`), using the existing Accounts session and
 * resending with every stage's chart document when the server does not know a stage chart. The stage charts the server
 * rebuilds go with every request.
 */
export async function submitCourseToScoreboard(
  submission: CourseScoreboardSubmission,
  options: ScoreboardClientOptions = {},
): Promise<CourseScoreboardSubmitResult> {
  const response = await postWithChartDocuments('/api/v0/course-scores', options, (withChartDocuments) => ({
    courseReplay: submission.courseReplay,
    stages: submission.stages.map((stage) => ({
      playDocument: stage.playDocument,
      ...(withChartDocuments ? { chartDocument: stage.chartDocument } : {}),
    })),
    stageCharts: submission.stageCharts,
  }));
  if (!(response instanceof Response)) return response;
  if (response.status === 201 || response.status === 200) {
    const body = (await response.json()) as {
      courseScoreId: string;
      results: CourseScoreboardRulesetResult[];
      notSimulated?: ScoreboardNotSimulated[];
      unranked?: CourseReplayUnrankedReason;
    };
    return { status: response.status === 201 ? 'accepted' : 'duplicate', ...body };
  }
  return { status: 'failed', httpStatus: response.status, error: (await readError(response)) ?? 'unknown' };
}

/** The Scoreboard's answer to a player whom a moderator has suspended (docs/scoreboard.md section 12). */
const ACCOUNT_SUSPENDED = 'account-suspended';

/** Why the Scoreboard refused a play, for the status line; a refusal without a text of its own shows as it came. */
export function describeRefusal(error: string): string {
  return error === ACCOUNT_SUSPENDED ? playerText().lb.suspended : error;
}

/**
 * A play the Scoreboard did not take, for the status line: `error` is its answer, or none when it could not be reached,
 * and `kept` whether the play stays in this browser to be sent later.
 */
export function describeUnsentPlay(error: string | undefined, kept: boolean): string {
  const copy = playerText().lb;
  if (kept && error === ACCOUNT_SUSPENDED) return copy.keptSuspended;
  return (kept ? copy.kept : copy.notSubmitted)(error === undefined ? copy.networkError : describeRefusal(error));
}

/** {@link describeUnsentPlay} for a course run. */
export function describeUnsentCourse(error: string | undefined, kept: boolean): string {
  const copy = playerText().lb;
  if (kept && error === ACCOUNT_SUSPENDED) return copy.courseKeptSuspended;
  return (kept ? copy.courseKept : copy.courseNotSubmitted)(
    error === undefined ? copy.networkError : describeRefusal(error),
  );
}

/** {@link describeScoreboardResult} for a course run: the course rank under the ruleset the run was played with. */
export function describeCourseScoreboardResult(result: CourseScoreboardSubmitResult, playedRuleset: string): string {
  if (result.status === 'failed') return describeUnsentCourse(result.error, false);
  return describeRankedResult(result, playedRuleset, true);
}

/**
 * One status-line summary of a submission, for the ruleset the play was judged under: rank, players, EX score, and
 * which personal bests it improved.
 */
export function describeScoreboardResult(
  result: ScoreboardSubmitResult,
  playedRuleset: string,
  board?: 'main' | 'assisted' | 'unranked',
): string {
  if (result.status === 'failed') return describeUnsentPlay(result.error, false);
  const line = describeRankedResult(result, playedRuleset, false);
  // A ranked play names the board it is ranked on; a stored one already says it is not ranked.
  if (result.unranked !== undefined || board === undefined || board === 'unranked') return line;
  return `${line} · ${playerText().record.board[board]}`;
}

function describeRankedResult(
  result: {
    status: 'accepted' | 'duplicate';
    results: readonly ScoreboardRulesetResult[];
    notSimulated?: readonly ScoreboardNotSimulated[];
    unranked?: ScoreboardUnrankedReason;
  },
  playedRuleset: string,
  course: boolean,
): string {
  const copy = playerText().lb;
  const again = result.status === 'duplicate' ? copy.already : '';
  if (result.unranked !== undefined) return copy.stored(describeUnranked(result.unranked), again);
  const mine =
    result.results.find((entry) => entry.ruleset === playedRuleset) ??
    result.results.find((entry) => entry.outcome === undefined);
  if (mine === undefined) return copy.submitted;
  const improved = [
    mine.improved.exScore ? 'EX' : undefined,
    mine.improved.lamp ? copy.lamp : undefined,
    mine.improved.missCount ? 'BP' : undefined,
  ].filter((part) => part !== undefined);
  const best = result.status === 'accepted' && improved.length > 0 ? copy.newBest(improved.join(' / ')) : '';
  // The other rulesets that could not judge the play in full (ADR 0019): a skipped judgment must never pass silently.
  const truncated = result.results.filter((entry) => entry.outcome === 'truncated').map((entry) => entry.ruleset);
  const notSimulated = (result.notSimulated ?? []).map((entry) => entry.ruleset);
  const others =
    (truncated.length > 0 ? copy.truncated(truncated.join(', ')) : '') +
    (notSimulated.length > 0 ? copy.notSimulated(notSimulated.join(', ')) : '');
  const line = course ? copy.courseRanked : copy.ranked;
  return line(mine.ruleset, mine.rank, mine.players, mine.exScore, best + others, again);
}

/**
 * Why the Scoreboard stored a play without ranking it, for the status line. A page older than the Scoreboard can meet a
 * reason it has no text for, and shows it as it came.
 */
function describeUnranked(reason: ScoreboardUnrankedReason): string {
  const texts: Partial<Record<string, string>> = playerText().lb.unranked;
  return texts[reason] ?? reason;
}

/** Why a play was not sent, for the status line (a skipped play must never pass silently). */
export function describeSkippedSubmission(reason: Exclude<SubmissionPreparation, { ok: true }>['reason']): string {
  return playerText().lb.skipped[reason];
}

/** Why a course run was not sent, for the status line. */
export function describeSkippedCourseSubmission(
  reason: Exclude<CourseSubmissionPreparation, { ok: true }>['reason'],
): string {
  return playerText().lb.courseSkipped[reason];
}

async function gzipJSON(value: unknown): Promise<Blob> {
  const stream = new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream('gzip'));
  return await new Response(stream).blob();
}

async function readError(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.json()) as { error?: unknown };
    return typeof body.error === 'string' ? body.error : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The Scoreboard page of `chart`'s ranking (`/charts/:chartFingerprint`), LR2's IR page for it; `undefined` for a chart
 * that cannot be fingerprinted.
 */
export function chartRankingURL(
  chart: Pick<LibraryChart, 'chart' | 'chartPath'>,
  hostname: string,
): string | undefined {
  const fingerprint = libraryChartFingerprint(chart);
  if (fingerprint === undefined) return undefined;
  return scoreboardLink(`/charts/${encodeURIComponent(fingerprint)}`, hostname);
}

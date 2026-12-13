import { ENTRY_CHART } from '../tables/matching.ts';
import { and, eq, sql } from 'drizzle-orm';
import {
  matchChartDocumentOutcome,
  type BeMusicFingerprintDocument,
  type BeMusicPlayFingerprintDocument,
} from '@be-music/chart-model';
import type { BatchItem } from 'drizzle-orm/batch';
import { verifyReplayChart, type BeMusicReplay } from '@be-music/player-engine/replay';
import type { Database } from '../db/client.ts';
import { chart, chartAlias } from '../db/schema.ts';
import { checkFingerprintDocument } from '../submission/documents.ts';
import { nextHasLongNotes, replayHasLongNotes } from './long-notes.ts';
import { fileHashAliases } from './played-file.ts';
import { readStoredJSON } from './stored-json.ts';

/** What the server makes of the chart one replay played, before anything is written. */
export interface PlayedChart {
  chartFingerprint: string;
  playFingerprint: string;
  /** The chart's row, when the server knows the chart already. */
  known: typeof chart.$inferSelect | undefined;
  /** The chart document to register, when the chart is new. */
  registration: { document: unknown } | undefined;
  /** Highest verification layer the play passed (docs/scoreboard.md section 5.3). */
  verification: PlayVerification;
  /** Whether the play fingerprint is an outcome of the chart the server had not recorded yet. */
  newOutcome: boolean;
}

/** The verification layers a stored play can have passed, lowest first. */
export type PlayVerification = 'L3' | 'L4' | 'L5';

export type PlayedChartCheck = ({ ok: true } & PlayedChart) | { ok: false; httpStatus: 409 | 422; reason: string };

/**
 * Checks the chart one replay played (verification layers L3 and L4, docs/scoreboard.md section 5.3): the play
 * document must hash to the play fingerprint, and a chart the server does not know needs its chart document, which must
 * hash to the chart fingerprint. A play fingerprint that is not the chart's own must be an outcome of the chart
 * document's `#RANDOM` branches. Shared by single plays and the stages of a course run.
 */
export async function checkPlayedChart(
  db: Database,
  blobs: R2Bucket,
  input: { chartFingerprint: string; playFingerprint: string; playDocument: unknown; chartDocument?: unknown },
): Promise<PlayedChartCheck> {
  const { chartFingerprint, playFingerprint } = input;
  // L3: the play document must hash to the claimed play fingerprint.
  const playCheck = checkFingerprintDocument(input.playDocument, playFingerprint);
  if (!playCheck.ok) {
    return { ok: false, httpStatus: 422, reason: `play-document-${playCheck.reason}` };
  }

  const known = await db.query.chart.findFirst({ where: eq(chart.chartFingerprint, chartFingerprint) });
  let registration: PlayedChart['registration'];
  if (known === undefined) {
    if (input.chartDocument === undefined) {
      return { ok: false, httpStatus: 409, reason: 'chart-document-required' };
    }
    const chartCheck = checkFingerprintDocument(input.chartDocument, chartFingerprint);
    if (!chartCheck.ok) {
      return { ok: false, httpStatus: 422, reason: `chart-document-${chartCheck.reason}` };
    }
    registration = { document: input.chartDocument };
  }

  // L4 holds trivially when the chart has no control flow (both fingerprints equal) or the play fingerprint was
  // verified before. A new one is looked for among the outcomes the chart document composes: the play document is the
  // client's, so without this any notes could be played under the fingerprint of a chart with `#RANDOM`.
  const knownPlayFingerprints = known?.playFingerprints ?? [];
  if (chartFingerprint === playFingerprint || knownPlayFingerprints.includes(playFingerprint)) {
    return { ok: true, chartFingerprint, playFingerprint, known, registration, verification: 'L4', newOutcome: false };
  }
  const chartDocument = registration?.document ?? (await loadChartDocument(blobs, known?.documentKey));
  const match =
    chartDocument === undefined
      ? 'undecidable'
      : matchChartDocumentOutcome(
          chartDocument as BeMusicFingerprintDocument,
          input.playDocument as BeMusicPlayFingerprintDocument,
        );
  if (match === 'not-an-outcome') return { ok: false, httpStatus: 422, reason: 'play-not-a-chart-outcome' };
  // A chart whose outcomes are too many to compose, or opaque, cannot be decided: the play stays at L3.
  const verified = match === 'outcome';
  return {
    ok: true,
    chartFingerprint,
    playFingerprint,
    known,
    registration,
    verification: verified ? 'L4' : 'L3',
    newOutcome: verified,
  };
}

/** A known chart's document from R2; `undefined` when it is missing or unreadable, which decides nothing. */
async function loadChartDocument(blobs: R2Bucket, documentKey: string | undefined): Promise<unknown> {
  if (documentKey === undefined) return undefined;
  try {
    const object = await blobs.get(documentKey);
    return object === null ? undefined : await readStoredJSON(object);
  } catch {
    return undefined;
  }
}

export type ReplayChartCheck =
  | { ok: true; verification: PlayVerification }
  | { ok: false; reason: 'replay-chart-mismatch'; detail: string };

/**
 * Checks the chart a replay carries against its play document (verification layer L5, docs/scoreboard.md section 5.3,
 * `verifyReplayChart`): the play is re-judged from the replay's own notes, judge rank and TOTAL, so they must be the
 * chart's. A mismatch refuses the play. A play that passes moves from L4 to L5; one the check does not cover (an
 * assisted play, a chart with a negative BPM) and one whose play document is not known to be an outcome of its chart
 * (L3) keep their layer.
 */
export function checkReplayChart(
  replay: Pick<BeMusicReplay, 'chart' | 'play'>,
  playDocument: unknown,
  verification: PlayVerification,
): ReplayChartCheck {
  const result = verifyReplayChart(replay, playDocument);
  if (result.status === 'mismatch') {
    return { ok: false, reason: 'replay-chart-mismatch', detail: `${result.reason}: ${result.detail}` };
  }
  return { ok: true, verification: result.status === 'verified' && verification === 'L4' ? 'L5' : verification };
}

/** The lowest of several plays' layers: what a course run's stages all passed (L4 for a run without stage plays). */
export function lowestVerification(layers: readonly PlayVerification[]): PlayVerification {
  return layers.includes('L3') ? 'L3' : layers.includes('L4') || layers.length === 0 ? 'L4' : 'L5';
}

export function chartDocumentKey(chartFingerprint: string): string {
  return `charts/${chartFingerprint}.json`;
}

/** Stores a new chart's document in R2, gzip-compressed (a no-op for a known chart). */
export async function putChartDocument(blobs: R2Bucket, played: PlayedChart): Promise<void> {
  if (played.registration === undefined) return;
  const document = await gzipText(JSON.stringify(played.registration.document));
  await blobs.put(chartDocumentKey(played.chartFingerprint), document, {
    httpMetadata: { contentType: 'application/json', contentEncoding: 'gzip' },
  });
}

/**
 * The statements that record what one play says about its chart: a new chart's row, what a known chart learns from the
 * play (the level of charts registered before replays carried it, whether it has long notes), and the file hashes the
 * client claims as aliases.
 */
export function playedChartStatements(
  db: Database,
  replay: BeMusicReplay,
  played: PlayedChart,
  now: number,
): BatchItem<'sqlite'>[] {
  const { chartFingerprint, playFingerprint, known } = played;
  const playedLongNotes = replayHasLongNotes(replay.chart);
  const chartValues = played.registration
    ? [
        db
          .insert(chart)
          .values({
            chartFingerprint,
            title: replay.chart.title ?? null,
            artist: replay.chart.artist ?? null,
            subtitle: replay.chart.subtitle ?? null,
            genre: replay.chart.genre ?? null,
            playLevel: replay.chart.playLevel ?? null,
            difficulty: replay.chart.difficulty ?? null,
            sourceFormat: replay.chart.sourceFormat,
            laneMode: replay.chart.laneMode,
            total: replay.chart.total ?? null,
            lnMode: replay.chart.lnMode,
            hasLongNotes: playedLongNotes,
            judgeRank: chartJudgeRank(replay.chart.judgeRank),
            noteCount: replay.chart.noteCount,
            playFingerprints: played.verification === 'L4' ? [playFingerprint] : [],
            documentKey: chartDocumentKey(chartFingerprint),
            createdAt: new Date(now),
            updatedAt: new Date(now),
          })
          // A concurrent first submission of the same chart may have registered it already.
          .onConflictDoNothing(),
      ]
    : [];
  // What a known chart learns from this play, in one statement: charts registered before replays carried the level
  // take it from the first play that does, and whether the chart has long notes (see `nextHasLongNotes`).
  const learned: Partial<typeof chart.$inferInsert> = {};
  if (known !== undefined && known.playLevel === null && replay.chart.playLevel !== undefined) {
    learned.playLevel = replay.chart.playLevel;
    learned.difficulty = replay.chart.difficulty ?? null;
  }
  const hasLongNotes = known === undefined ? undefined : nextHasLongNotes(known.hasLongNotes, playedLongNotes);
  if (hasLongNotes !== undefined) learned.hasLongNotes = hasLongNotes;
  // An outcome verified for the first time is recorded, so the next play of it need not compose the chart again.
  if (known !== undefined && played.newOutcome && !known.playFingerprints.includes(playFingerprint))
    learned.playFingerprints = [...known.playFingerprints, playFingerprint];
  const learnedValues =
    Object.keys(learned).length > 0
      ? [db.update(chart).set(learned).where(eq(chart.chartFingerprint, chartFingerprint))]
      : [];
  // The file hashes the client claims (`chart.sha256`, `chart.md5`). The server cannot check them without the file, so
  // they identify the chart in difficulty tables and on other sites; well-formed ones are kept, lowercased.
  const aliasValues = fileHashAliases(replay.chart).map((alias) =>
    db
      .insert(chartAlias)
      .values({ ...alias, chartFingerprint })
      .onConflictDoNothing(),
  );
  const statements: BatchItem<'sqlite'>[] = [...chartValues, ...learnedValues, ...aliasValues];
  // Course stages register aliases too. Use the indexed hashes to narrow candidates before resolving conflicts.
  if (known?.status !== 'listed') {
    statements.push(
      db
        .update(chart)
        .set({ status: 'listed' })
        .where(
          and(
            eq(chart.chartFingerprint, chartFingerprint),
            eq(chart.status, 'provisional'),
            sql`exists (select 1 from chart_alias a
        join difficulty_table_entry e on (a.kind = 'sha256' and a.hash = e.sha256) or (a.kind = 'md5' and a.hash = e.md5)
        where a.chart_fingerprint = ${chartFingerprint} and a.chart_fingerprint = ${sql.raw(ENTRY_CHART)})`,
          ),
        ),
    );
  }
  return statements;
}

/** The chart's own judge rank, without the in-play changes (`timeline`). */
function chartJudgeRank(judgeRank: { percent: number; sourceRank?: number; sourceExRank?: number }) {
  return {
    percent: judgeRank.percent,
    ...(judgeRank.sourceRank !== undefined ? { sourceRank: judgeRank.sourceRank } : {}),
    ...(judgeRank.sourceExRank !== undefined ? { sourceExRank: judgeRank.sourceExRank } : {}),
  };
}

/** gzip of text stored in R2 (replays and chart documents). */
export async function gzipText(text: string): Promise<ArrayBuffer> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return await new Response(stream).arrayBuffer();
}

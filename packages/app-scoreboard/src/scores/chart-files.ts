import { and, eq, inArray, notExists, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { chartHashKey, MAX_BINDING_HASHES, type ChartHash } from '@be-music/registry-schema';
import type { Database } from '../db/client.ts';
import { chart, confirmedChartFile, chartFileClaim } from '../db/schema.ts';
import type { Env } from '../env.ts';
import { registryChartFiles } from '../registry.ts';
import { ENTRY_CHART } from '../tables/matching.ts';

/** Players who must agree on a chart file before anyone but themselves is told which chart it is. */
export const CONFIRMING_PLAYERS = 2;

/**
 * How long the Registry's answer about a file stands before it is asked again, when it did not know the file or a player
 * says the file is another chart.
 */
export const RECHECK_FILE_MS = 7 * 24 * 60 * 60 * 1000;

/** The files a player claims: all of them, or those of one chart. */
interface ClaimScope {
  userId: string;
  chartFingerprint?: string;
}

const claimsOf = ({ userId, chartFingerprint }: ClaimScope): SQL =>
  chartFingerprint === undefined
    ? sql`select kind, hash from chart_file_claim where user_id = ${userId}`
    : sql`select kind, hash from chart_file_claim where user_id = ${userId} and chart_fingerprint = ${chartFingerprint}`;

/**
 * Confirms the files a player claims by the players' claims: a file is the chart most of them say it is, once
 * {@link CONFIRMING_PLAYERS} who are not guests do (a guest account costs nothing). An even split keeps the chart a file
 * has, and a file the Registry confirmed stays as it is.
 */
function confirmByPlayers(db: Database, scope: ClaimScope, now: number): BatchItem<'sqlite'> {
  return db
    .insert(confirmedChartFile)
    .select(
      sql`select kind, hash, chart_fingerprint, 'players', ${now} from (
        select c.kind, c.hash, c.chart_fingerprint, count(*) as players, row_number() over (
          partition by c.kind, c.hash
          order by count(*) desc, max(a.chart_fingerprint is not null) desc, c.chart_fingerprint
        ) as place
        from chart_file_claim c
        join user u on u.id = c.user_id and u.is_anonymous = 0
        left join confirmed_chart_file a on a.kind = c.kind and a.hash = c.hash and a.chart_fingerprint = c.chart_fingerprint
        where (c.kind, c.hash) in (${claimsOf(scope)})
        group by c.kind, c.hash, c.chart_fingerprint
      ) where place = 1 and players >= ${CONFIRMING_PLAYERS}`,
    )
    .onConflictDoUpdate({
      target: [confirmedChartFile.kind, confirmedChartFile.hash],
      set: { chartFingerprint: sql`excluded.chart_fingerprint`, confirmedAt: sql`excluded.confirmed_at` },
      setWhere: sql`${confirmedChartFile.confirmedBy} = 'players' and ${confirmedChartFile.chartFingerprint} <> excluded.chart_fingerprint`,
    });
}

/** Lists the provisional charts a difficulty table names by one of these files (`select kind, hash`). */
function listTableCharts(db: Database, files: SQL): BatchItem<'sqlite'> {
  return db
    .update(chart)
    .set({ status: 'listed' })
    .where(
      and(
        eq(chart.status, 'provisional'),
        inArray(
          chart.chartFingerprint,
          sql`(select a.chart_fingerprint from confirmed_chart_file a
            join difficulty_table_entry e
              on (a.kind = 'sha256' and a.hash = e.sha256) or (a.kind = 'md5' and a.hash = e.md5)
            where (a.kind, a.hash) in (${files}) and a.chart_fingerprint = ${sql.raw(ENTRY_CHART)})`,
        ),
      ),
    );
}

/**
 * The statements that record which files a player's client says a chart is, and what follows from it: a file two players
 * agree on is known to everyone, and lists the chart when a difficulty table names it. The server never sees the file,
 * so until then the claim counts only for that player.
 */
export function chartFileStatements(
  db: Database,
  userId: string,
  chartFingerprint: string,
  files: readonly ChartHash[],
  now: number,
): BatchItem<'sqlite'>[] {
  return [
    ...files.map((file) =>
      db
        .insert(chartFileClaim)
        .values({ ...file, userId, chartFingerprint })
        .onConflictDoUpdate({
          target: [chartFileClaim.kind, chartFileClaim.hash, chartFileClaim.userId],
          set: { chartFingerprint, registryCheckedAt: null },
          setWhere: sql`${chartFileClaim.chartFingerprint} <> excluded.chart_fingerprint`,
        }),
    ),
    ...(files.length === 0 ? [] : [confirmByPlayers(db, { userId, chartFingerprint }, now)]),
    listTableCharts(db, sql`select kind, hash from confirmed_chart_file where chart_fingerprint = ${chartFingerprint}`),
  ];
}

/** The statements that count a player's claims anew, once they are no longer a guest or took over a guest's claims. */
export function recountChartFileStatements(db: Database, userId: string, now: number): BatchItem<'sqlite'>[] {
  return [confirmByPlayers(db, { userId }, now), listTableCharts(db, claimsOf({ userId }))];
}

/** The statements that move one account's claims to another (a guest merged into it), whose own claims come first. */
export function reassignChartFileStatements(
  db: Database,
  fromUserId: string,
  toUserId: string,
  now: number,
): BatchItem<'sqlite'>[] {
  return [
    db
      .insert(chartFileClaim)
      .select(
        sql`select kind, hash, ${toUserId}, chart_fingerprint, registry_checked_at from chart_file_claim
          where user_id = ${fromUserId}`,
      )
      .onConflictDoNothing(),
    db.delete(chartFileClaim).where(eq(chartFileClaim.userId, fromUserId)),
    ...recountChartFileStatements(db, toUserId, now),
  ];
}

/**
 * Asks the Registry which charts the claimed files are: it has read the files its Releases deliver and those identified
 * for Courses and tables, so its answer overrides the players'. Asks about up to {@link MAX_BINDING_HASHES} files, of
 * all or of those in `scope`, the ones never asked about first. A file it does not know is asked about again after
 * {@link RECHECK_FILE_MS}, and so is one it confirmed while a claim names another chart: the fingerprint of the chart may
 * have changed since. Until the Registry itself gives another chart, a file it confirmed stays as it is. Returns how many
 * files it confirmed or moved to another chart.
 */
export async function confirmByRegistry(
  db: Database,
  env: Pick<Env, 'REGISTRY'>,
  now: number,
  { userId, chartFingerprint }: Partial<ClaimScope> = {},
): Promise<number> {
  const asked = await db
    .select({ kind: chartFileClaim.kind, hash: chartFileClaim.hash })
    .from(chartFileClaim)
    .where(
      and(
        userId === undefined ? undefined : eq(chartFileClaim.userId, userId),
        chartFingerprint === undefined ? undefined : eq(chartFileClaim.chartFingerprint, chartFingerprint),
        sql`(${chartFileClaim.registryCheckedAt} is null or ${chartFileClaim.registryCheckedAt} < ${now - RECHECK_FILE_MS})`,
        // A claim that agrees with what the Registry confirmed leaves nothing to ask.
        notExists(
          db
            .select({ hash: confirmedChartFile.hash })
            .from(confirmedChartFile)
            .where(
              and(
                eq(confirmedChartFile.kind, chartFileClaim.kind),
                eq(confirmedChartFile.hash, chartFileClaim.hash),
                eq(confirmedChartFile.confirmedBy, 'registry'),
                eq(confirmedChartFile.chartFingerprint, chartFileClaim.chartFingerprint),
              ),
            ),
        ),
      ),
    )
    .groupBy(chartFileClaim.kind, chartFileClaim.hash)
    .orderBy(sql`min(coalesce(${chartFileClaim.registryCheckedAt}, 0))`)
    .limit(MAX_BINDING_HASHES);
  if (asked.length === 0) return 0;
  const answers = await registryChartFiles(env, asked);
  if (answers === undefined) return 0;
  // An MD5 can, in rare cases, name files of several charts: such a hash confirms none.
  const confirmed = asked.flatMap((file) => {
    const charts = answers[chartHashKey(file)] ?? [];
    return charts.length === 1 ? [{ ...file, chartFingerprint: charts[0]! }] : [];
  });
  const hashesOf = (files: readonly ChartHash[]) =>
    sql`select json_extract(j.value, '$.kind'), json_extract(j.value, '$.hash') from json_each(${JSON.stringify(files)}) j`;
  const [stored] = await db.batch([
    // A chart nobody has submitted a play of has no row to name.
    db
      .insert(confirmedChartFile)
      .select(
        sql`select json_extract(j.value, '$.kind'), json_extract(j.value, '$.hash'), c.chart_fingerprint, 'registry', ${now}
          from json_each(${JSON.stringify(confirmed)}) j
          join chart c on c.chart_fingerprint = json_extract(j.value, '$.chartFingerprint')
          where true`,
      )
      .onConflictDoUpdate({
        target: [confirmedChartFile.kind, confirmedChartFile.hash],
        set: {
          chartFingerprint: sql`excluded.chart_fingerprint`,
          confirmedBy: 'registry',
          // The chart's own files are the same as before when the players had it right.
          confirmedAt: sql`iif(${confirmedChartFile.chartFingerprint} = excluded.chart_fingerprint, ${confirmedChartFile.confirmedAt}, excluded.confirmed_at)`,
        },
        setWhere: sql`${confirmedChartFile.confirmedBy} <> 'registry' or ${confirmedChartFile.chartFingerprint} <> excluded.chart_fingerprint`,
      }),
    db
      .update(chartFileClaim)
      .set({ registryCheckedAt: new Date(now) })
      .where(sql`(${chartFileClaim.kind}, ${chartFileClaim.hash}) in (${hashesOf(asked)})`),
    listTableCharts(db, hashesOf(confirmed)),
  ]);
  return stored.meta.changes;
}

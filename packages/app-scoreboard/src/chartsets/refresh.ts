import { errorReason } from '@be-music/service-auth-client/error-log';
import { and, asc, eq, exists, gt, isNotNull, isNull, lt, or } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { chart, confirmedChartFile, chartset } from '../db/schema.ts';
import { lookupBMSSearchPattern, type BMSSearchPattern } from './bms-search.ts';

/** How long a chart's BMS Search answer stands before it is asked again. */
export const RECHECK_LINKED_MS = 30 * 24 * 60 * 60 * 1000;
/** Unlinked charts are asked more often: BMS Search's maintainers may link them any day. */
export const RECHECK_UNLINKED_MS = 7 * 24 * 60 * 60 * 1000;
/** Charts asked about per scheduled run, well under a Worker's subrequest limit (two lookups per chart at most). */
export const REFRESH_BATCH = 20;

/** Looks a chart up by its file hashes; `undefined` when BMS Search knows none of them. */
export type ChartsetLookup = (
  aliases: ReadonlyArray<{ kind: 'sha256' | 'md5'; hash: string }>,
) => Promise<BMSSearchPattern | undefined>;

/** The lookup against the live BMS Search API. */
export const bmsSearchLookup =
  (fetcher: typeof fetch = fetch): ChartsetLookup =>
  (aliases) =>
    lookupBMSSearchPattern(fetcher, aliases);

/** Whether one of a chart's files was confirmed after BMS Search was last asked about the chart. */
const confirmedSinceCheck = (db: Database) =>
  exists(
    db
      .select({ hash: confirmedChartFile.hash })
      .from(confirmedChartFile)
      .where(
        and(
          eq(confirmedChartFile.chartFingerprint, chart.chartFingerprint),
          gt(confirmedChartFile.confirmedAt, chart.chartsetCheckedAt),
        ),
      ),
  );

/**
 * Asks BMS Search which work a chart belongs to and files the chart under that chartset (or under none). A chart with
 * no confirmed file has nothing to look up: it stays where it is filed and is only marked checked. When BMS Search
 * cannot be reached the chart stays due, behind the other charts that are: it is marked asked first, so one that keeps
 * failing, or that ends the run, never holds the others up.
 */
export async function refreshChartset(
  db: Database,
  lookup: ChartsetLookup,
  chartFingerprint: string,
  now: number,
): Promise<void> {
  await db
    .update(chart)
    .set({ chartsetAskedAt: new Date(now) })
    .where(eq(chart.chartFingerprint, chartFingerprint));
  const aliases = await db
    .select({ kind: confirmedChartFile.kind, hash: confirmedChartFile.hash })
    .from(confirmedChartFile)
    .where(eq(confirmedChartFile.chartFingerprint, chartFingerprint));
  let found: BMSSearchPattern | undefined;
  try {
    if (aliases.length === 0) {
      await db
        .update(chart)
        .set({ chartsetCheckedAt: new Date(now) })
        .where(eq(chart.chartFingerprint, chartFingerprint));
      return;
    }
    found = await lookup(aliases);
  } catch (error) {
    console.warn(`The chartset lookup for ${chartFingerprint} failed: ${errorReason(error)}`);
    return;
  }
  const checkedAt = new Date(now);
  const linked = found?.chartset ?? null;
  if (linked !== null) {
    await db
      .insert(chartset)
      .values({ id: linked.id, title: linked.title, event: linked.event, createdAt: checkedAt, updatedAt: checkedAt })
      .onConflictDoUpdate({
        target: chartset.id,
        set: { title: linked.title, event: linked.event, updatedAt: checkedAt },
      });
  }
  await db
    .update(chart)
    .set({ chartsetId: linked?.id ?? null, packType: found?.packType ?? null, chartsetCheckedAt: checkedAt })
    .where(eq(chart.chartFingerprint, chartFingerprint));
}

/** Files a chart BMS Search has not been asked about yet, or not since one of its files was confirmed. */
export async function refreshChartsetIfUnchecked(
  db: Database,
  lookup: ChartsetLookup,
  chartFingerprint: string,
  now: number,
): Promise<void> {
  const [due] = await db
    .select({ chartFingerprint: chart.chartFingerprint })
    .from(chart)
    .where(
      and(eq(chart.chartFingerprint, chartFingerprint), or(isNull(chart.chartsetCheckedAt), confirmedSinceCheck(db))),
    );
  if (due === undefined) return;
  await refreshChartset(db, lookup, chartFingerprint, now);
}

/**
 * The scheduled run: asks BMS Search about up to {@link REFRESH_BATCH} charts it owes an answer about: never checked, past
 * their re-check period, or with a file confirmed since. The charts never asked about come first, then the ones asked
 * longest ago, answered or not. Returns how many it asked about.
 */
export async function refreshStaleChartsets(
  db: Database,
  lookup: ChartsetLookup,
  now: number,
  limit = REFRESH_BATCH,
): Promise<number> {
  const due = await db
    .select({ chartFingerprint: chart.chartFingerprint })
    .from(chart)
    .where(
      or(
        isNull(chart.chartsetCheckedAt),
        confirmedSinceCheck(db),
        and(isNotNull(chart.chartsetId), lt(chart.chartsetCheckedAt, new Date(now - RECHECK_LINKED_MS))),
        and(isNull(chart.chartsetId), lt(chart.chartsetCheckedAt, new Date(now - RECHECK_UNLINKED_MS))),
      ),
    )
    .orderBy(asc(chart.chartsetAskedAt))
    .limit(limit);
  for (const { chartFingerprint } of due) {
    await refreshChartset(db, lookup, chartFingerprint, now);
  }
  return due.length;
}

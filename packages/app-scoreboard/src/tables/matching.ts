import { sql, type SQL } from 'drizzle-orm';

/** An entry's chart, by the confirmed chart files (`confirmed_chart_file`): the SHA-256 first, then the MD5. */
export const ENTRY_CHART = `coalesce(
  (select a.chart_fingerprint from confirmed_chart_file a where a.kind = 'sha256' and a.hash = e.sha256),
  (select a.chart_fingerprint from confirmed_chart_file a where a.kind = 'md5' and a.hash = e.md5))`;

/**
 * An entry's chart on one player's own pages: as {@link ENTRY_CHART}, and for a file not confirmed yet the chart that
 * player's plays reported it as, so their progress does not wait for a second player.
 */
export const playerEntryChart = (userId: string): SQL => sql`coalesce(${sql.raw(ENTRY_CHART)},
  (select c.chart_fingerprint from chart_file_claim c where c.kind = 'sha256' and c.hash = e.sha256 and c.user_id = ${userId}),
  (select c.chart_fingerprint from chart_file_claim c where c.kind = 'md5' and c.hash = e.md5 and c.user_id = ${userId}))`;

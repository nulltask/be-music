import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

/**
 * Who may learn that a chart was played (docs/scoreboard.md section 7), written once for every query. Everyone may
 * learn of the plays of a listed chart. On a chart not listed yet, a player learns of their own alone, and of their
 * rivals' where the query is about rivals and the player has a record on the chart.
 *
 * Every query that counts or names a chart's players has one of these conditions. `unlisted-charts.test.ts` asks every
 * route before and after such a play.
 */

/** {@link listedChart} as text, for a statement that is not built with Drizzle. */
export const listedChartText = (chart: string): string => `${chart}.status = 'listed'`;

/** Whether a chart is listed; `chart` is the name the query gives its row. */
export const listedChart = (chart: string): SQL => sql.raw(listedChartText(chart));

/** {@link listedChart} for a query that does not read the chart's row. */
export const listedFingerprint = (fingerprint: SQLWrapper | string): SQL =>
  sql`exists (select 1 from chart told where told.chart_fingerprint = ${fingerprint} and ${listedChart('told')})`;

/** Whether `viewerId`, undefined for someone without a session, may learn of a play by the player in `userId`. */
export const toldTo = (viewerId: string | undefined, listed: SQL, userId: SQLWrapper): SQL =>
  viewerId === undefined ? listed : sql`(${listed} or ${userId} = ${viewerId})`;

/** Whether the viewer may learn of a rival's plays, given the condition that the viewer has a record on the chart. */
export const toldOfRivals = (listed: SQL, viewerHasRecord: SQL): SQL => sql`(${listed} or ${viewerHasRecord})`;

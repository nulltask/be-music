/**
 * Brings up to date what SQLite knows of the size of the tables and the reach of their indexes, for the Cron. Without it
 * SQLite takes every index to be equally good, and a chart's hash is looked up by walking all published Releases. The
 * mask asks for every table that was never measured or whose size changed about tenfold; the plain `PRAGMA optimize`
 * looks only at the tables its own connection has read. SQLite samples each index, so a run stays short.
 */
export async function refreshStatistics(db: D1Database): Promise<void> {
  await db.prepare('PRAGMA optimize(0x10002)').run();
}

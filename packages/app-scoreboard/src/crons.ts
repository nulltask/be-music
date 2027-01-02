/** The Cron Triggers `cloudflare.config.ts` sets, which the scheduled handler tells apart (src/index.ts). */

/** Reads what other services answer again: chartsets, tables and chart files. */
export const HOURLY_CRON = '17 * * * *';
/** Pushes the notifications whose time has come. */
export const NOTIFICATIONS_CRON = '*/5 * * * *';

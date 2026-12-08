import { and, count, countDistinct, eq, isNull, max, sql } from 'drizzle-orm';
import type { Database } from './db/client.ts';
import { courseScore, profile, score } from './db/schema.ts';

/** How far back `playsThisWeek` counts. */
export const SUMMARY_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** The signed-in player's totals, for the Dashboard's summary (glance) of the Scoreboard (`GET /api/v0/me/summary`). */
export interface PlayerSummary {
  /** The Accounts `sub` the summary belongs to: the Dashboard shows it only to the same account. */
  accountId: string;
  handle: string;
  plays: number;
  charts: number;
  playsThisWeek: number;
  playTimeMs: number;
  courseRuns: number;
  /** The newest play (epoch ms), or null without any. */
  lastPlayedAt: number | null;
}

/** An aggregated timestamp: D1 hands MAX back as a number even where the column maps to a Date. */
const epochMs = (value: Date | number | null | undefined): number | null =>
  value === null || value === undefined ? null : typeof value === 'number' ? value : value.getTime();

/**
 * The totals of `userId`, counted as the player's page counts them: hidden and unranked plays and course runs are left
 * out. Undefined when the player has no profile.
 */
export async function loadPlayerSummary(
  db: Database,
  input: { userId: string; accountId: string; now: number },
): Promise<PlayerSummary | undefined> {
  const since = input.now - SUMMARY_WEEK_MS;
  const [[player], [plays], [runs]] = await Promise.all([
    db.select({ handle: profile.handle }).from(profile).where(eq(profile.userId, input.userId)),
    db
      .select({
        plays: count(),
        charts: countDistinct(score.chartFingerprint),
        playsThisWeek: sql<number | null>`sum(${score.createdAt} >= ${since})`,
        playTimeMs: sql<number | null>`sum(${score.durationMs})`,
        last: max(score.createdAt),
      })
      .from(score)
      .where(and(eq(score.userId, input.userId), eq(score.hidden, false), isNull(score.unranked))),
    db
      .select({ runs: count() })
      .from(courseScore)
      .where(and(eq(courseScore.userId, input.userId), eq(courseScore.hidden, false), isNull(courseScore.unranked))),
  ]);
  if (player === undefined) return undefined;
  return {
    accountId: input.accountId,
    handle: player.handle,
    plays: plays?.plays ?? 0,
    charts: plays?.charts ?? 0,
    playsThisWeek: Number(plays?.playsThisWeek ?? 0),
    playTimeMs: Number(plays?.playTimeMs ?? 0),
    courseRuns: runs?.runs ?? 0,
    lastPlayedAt: epochMs(plays?.last),
  };
}

/**
 * The CORS headers that let the Dashboard read the summary from the browser with the Scoreboard's session: only the
 * Accounts issuer's origin (the Dashboard), with credentials. Any other origin gets none. The Registry answers its
 * summary the same way (ADR 0047).
 */
export function dashboardCORS(origin: string | undefined, issuer: string | undefined): Record<string, string> {
  if (origin === undefined || issuer === undefined) return { vary: 'origin' };
  let dashboard: string;
  try {
    dashboard = new URL(issuer).origin;
  } catch {
    return { vary: 'origin' };
  }
  return origin === dashboard
    ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', vary: 'origin' }
    : { vary: 'origin' };
}

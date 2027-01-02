import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { courseScore, courseScoreReport, playerReport, profile, score, scoreReport } from '../db/schema.ts';
import type { ModerationSubject } from './actions.ts';
import { recordAction, type Moderation } from './history.ts';

/**
 * The open reports of a subject (`open`), one viewer's report of it (`by`), and the statement that files one. A viewer
 * has one report of each subject, so filing a second changes nothing.
 */
const REPORTS = {
  score: {
    table: scoreReport,
    subject: scoreReport.scoreId,
    file: (db: Database, id: string, reporterId: string, reason: string) =>
      db.insert(scoreReport).values({ scoreId: id, reporterId, reason }).onConflictDoNothing(),
  },
  'course-score': {
    table: courseScoreReport,
    subject: courseScoreReport.courseScoreId,
    file: (db: Database, id: string, reporterId: string, reason: string) =>
      db.insert(courseScoreReport).values({ courseScoreId: id, reporterId, reason }).onConflictDoNothing(),
  },
  player: {
    table: playerReport,
    subject: playerReport.playerId,
    file: (db: Database, id: string, reporterId: string, reason: string) =>
      db.insert(playerReport).values({ playerId: id, reporterId, reason }).onConflictDoNothing(),
  },
} as const;

/** The open reports of a subject, one reporter's alone when given. */
function openReports(kind: ModerationSubject, id: string, reporterId?: string): SQL {
  const { table, subject } = REPORTS[kind];
  return and(
    eq(subject, id),
    isNull(table.resolvedAt),
    reporterId === undefined ? undefined : eq(table.reporterId, reporterId),
  )!;
}

/** Whether the viewer has reported the subject. It takes one report from each viewer, so they get no second form. */
export async function hasReported(
  db: Database,
  kind: ModerationSubject,
  id: string,
  reporterId: string,
): Promise<boolean> {
  const { table, subject } = REPORTS[kind];
  const rows = await db
    .select({ reporterId: table.reporterId })
    .from(table)
    .where(and(eq(subject, id), eq(table.reporterId, reporterId)));
  return rows.length > 0;
}

/** Whether a report of the subject waits for a moderator. */
export async function hasOpenReport(db: Database, kind: ModerationSubject, id: string): Promise<boolean> {
  const { table } = REPORTS[kind];
  const rows = await db.select({ reporterId: table.reporterId }).from(table).where(openReports(kind, id)).limit(1);
  return rows.length > 0;
}

/** The player a report of `id` is about, when others can see it: a play that is not hidden, or any player. */
async function findReportable(db: Database, kind: ModerationSubject, id: string): Promise<string | undefined> {
  if (kind === 'player') {
    const found = await db.query.profile.findFirst({ where: eq(profile.userId, id), columns: { userId: true } });
    return found?.userId;
  }
  const plays = kind === 'score' ? score : courseScore;
  const [found] = await db
    .select({ userId: plays.userId })
    .from(plays)
    .where(and(eq(plays.id, id), eq(plays.hidden, false)));
  return found?.userId;
}

/** Files a viewer's report. False when there is nothing they may report: it is hidden, gone, or their own. */
export async function fileReport(
  db: Database,
  kind: ModerationSubject,
  id: string,
  reporterId: string,
  reason: string,
): Promise<boolean> {
  const playerId = await findReportable(db, kind, id);
  if (playerId === undefined || playerId === reporterId) return false;
  await REPORTS[kind].file(db, id, reporterId, reason);
  return true;
}

/** The statement that closes the open reports of a subject, one reporter's alone when given. */
export function resolveReports(
  db: Database,
  kind: ModerationSubject,
  id: string,
  { moderatorId, now }: Moderation,
  reporterId?: string,
) {
  return db
    .update(REPORTS[kind].table)
    .set({ resolvedBy: moderatorId, resolvedAt: new Date(now) })
    .where(openReports(kind, id, reporterId));
}

/** Closes one reporter's report and leaves what it is about as it is. */
export async function dismissReport(
  db: Database,
  kind: ModerationSubject,
  id: string,
  reporterId: string,
  moderation: Moderation,
): Promise<void> {
  const { table } = REPORTS[kind];
  const playerId =
    kind === 'player'
      ? sql`${id}`
      : sql`(select user_id from ${kind === 'score' ? score : courseScore} where id = ${id})`;
  await db.batch([
    recordAction(
      db,
      moderation,
      'dismiss',
      { kind, id },
      playerId,
      sql`from ${table} where ${openReports(kind, id, reporterId)}`,
    ),
    resolveReports(db, kind, id, moderation, reporterId),
  ]);
}

import { and, eq, getTableName, inArray, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Database } from './db/client.ts';
import {
  courseScore,
  courseScoreReport,
  event,
  eventEntry,
  handleHistory,
  moderationAction,
  notification,
  oidcIdentity,
  playerReport,
  playerSuspension,
  pushMute,
  pushSubscription,
  rival,
  rivalBlock,
  score,
  scoreReport,
  user,
} from './db/schema.ts';
import { withholdStatements } from './moderation/suspension.ts';
import { DEFAULT_RIVAL_LIMIT } from './rivals.ts';
import { reassignChartFileStatements } from './scores/chart-files.ts';
import { recomputeBests } from './scoring/bests.ts';

/** A guest merged into another account (docs/scoreboard.md section 3): `from` is the guest, `to` the account kept. */
interface AccountMerge {
  from: string;
  to: string;
  now: number;
  /** Rivals one player may have (`resolveRivalLimit`). */
  rivalLimit: number;
}

/** What a merge does with some of the columns that name an account. */
interface MergeStep {
  /** As `table.column`. */
  columns: readonly string[];
  /** Leaves no row naming the guest in these columns. */
  statements(db: Database, merge: AccountMerge): readonly BatchItem<'sqlite'>[];
}

/** What a report moved onto one the account already has does: it reopens a resolved one if it is open itself. */
const keepOpenReport = (table: typeof scoreReport | typeof courseScoreReport | typeof playerReport) => ({
  set: {
    reason: sql`excluded.reason`,
    createdAt: sql`excluded.created_at`,
    resolvedAt: null,
    resolvedBy: null,
  },
  setWhere: sql`${table.resolvedAt} is not null and excluded.resolved_at is null`,
});

/**
 * The steps of a merge, in order. Every column of the schema that refers to an account has its place here, in
 * {@link MOVED_WITH_THE_GUEST} or in {@link LEFT_WITH_THE_GUEST}, and a test fails for one that has none: deleting the
 * guest would delete its rows.
 */
const MERGE_STEPS: readonly MergeStep[] = [
  ...[
    { table: scoreReport, subject: scoreReport.scoreId },
    { table: courseScoreReport, subject: courseScoreReport.courseScoreId },
    { table: playerReport, subject: playerReport.playerId },
  ].map(({ table, subject }): MergeStep => {
    const name = getTableName(table);
    return {
      // The account kept may have reported the same subject. An unresolved report takes precedence over a dismissed one.
      columns: [`${name}.reporter_id`],
      statements: (db, { from, to }) => [
        db
          .insert(table)
          .select(
            sql`select ${sql.identifier(subject.name)}, ${to}, reason, created_at, resolved_at, resolved_by
              from ${table} where reporter_id = ${from}`,
          )
          .onConflictDoUpdate({ target: [subject, table.reporterId], ...keepOpenReport(table) }),
        db.delete(table).where(eq(table.reporterId, from)),
      ],
    };
  }),
  {
    // The reports of the guest's profile and what moderators did about the guest. A player does not report themselves.
    columns: ['player_report.player_id', 'moderation_action.player_id'],
    statements: (db, { from, to }) => [
      db
        .insert(playerReport)
        .select(
          sql`select ${to}, reporter_id, reason, created_at, resolved_at, resolved_by from player_report
            where player_id = ${from}`,
        )
        .onConflictDoUpdate({
          target: [playerReport.playerId, playerReport.reporterId],
          ...keepOpenReport(playerReport),
        }),
      db
        .delete(playerReport)
        .where(
          or(eq(playerReport.playerId, from), and(eq(playerReport.playerId, to), eq(playerReport.reporterId, to))),
        ),
      db
        .update(moderationAction)
        .set({
          playerId: to,
          subjectId: sql`case when subject_kind = 'player' then ${to} else subject_id end`,
        })
        .where(eq(moderationAction.playerId, from)),
    ],
  },
  {
    // A suspension follows the player into the account kept, or signing in would lift it.
    columns: ['player_suspension.user_id'],
    statements: (db, { from, to }) => [
      db
        .insert(playerSuspension)
        .select(sql`select ${to}, created_at from player_suspension where user_id = ${from}`)
        .onConflictDoNothing(),
      db.delete(playerSuspension).where(eq(playerSuspension.userId, from)),
    ],
  },
  {
    // Every best of the account kept is recomputed rather than those on the guest's charts: a list of charts read ahead
    // of the transaction could miss a play stored since.
    columns: ['score.user_id', 'best_score.user_id', 'course_score.user_id', 'course_best_score.user_id'],
    statements: (db, { from, to, now }) => [
      db.update(score).set({ userId: to }).where(eq(score.userId, from)),
      db.update(courseScore).set({ userId: to }).where(eq(courseScore.userId, from)),
      // The plays of both, when the account is suspended now.
      ...withholdStatements(db, to),
      // This also lists the guest's charts that the account now counts towards.
      ...recomputeBests(db, 'chart', { userIds: [from, to] }, now),
      ...recomputeBests(db, 'course', { userIds: [from, to] }, now),
    ],
  },
  {
    columns: ['chart_file_claim.user_id'],
    statements: (db, { from, to, now }) => reassignChartFileStatements(db, from, to, now),
  },
  {
    columns: ['rival_block.user_id', 'rival_block.blocked_user_id'],
    statements: (db, { from, to }) => [
      db
        .delete(rivalBlock)
        .where(and(inArray(rivalBlock.userId, [from, to]), inArray(rivalBlock.blockedUserId, [from, to]))),
      db
        .insert(rivalBlock)
        .select(sql`select ${to}, blocked_user_id, created_at from rival_block where user_id = ${from}`)
        .onConflictDoNothing(),
      db
        .insert(rivalBlock)
        .select(sql`select user_id, ${to}, created_at from rival_block where blocked_user_id = ${from}`)
        .onConflictDoNothing(),
      db.delete(rivalBlock).where(or(eq(rivalBlock.userId, from), eq(rivalBlock.blockedUserId, from))),
    ],
  },
  {
    // Out first go the two as each other's rivals, and whoever a block now stands between: the step above has made every
    // block one of the account kept. The guest's rivals then follow that account's own as far as the limit goes, and its
    // followers stay with a player who allows rivals.
    columns: ['rival.user_id', 'rival.rival_user_id'],
    statements: (db, { from, to, rivalLimit }) => [
      db.delete(rival).where(sql`
        (user_id in (${from}, ${to}) and (rival_user_id in (${from}, ${to})
          or rival_user_id in (select user_id from rival_block where blocked_user_id = ${to})))
        or (rival_user_id in (${from}, ${to})
          and user_id in (select blocked_user_id from rival_block where user_id = ${to}))`),
      db.insert(rival).select(
        sql`select ${to}, r.rival_user_id,
            coalesce((select max(position) + 1 from rival where user_id = ${to}), 0)
              + row_number() over (order by r.position, r.created_at) - 1,
            r.created_at
          from rival r where r.user_id = ${from}
            and r.rival_user_id not in (select rival_user_id from rival where user_id = ${to})
          order by r.position, r.created_at
          limit max(0, ${rivalLimit} - (select count(*) from rival where user_id = ${to}))`,
      ),
      db
        .insert(rival)
        .select(
          sql`select user_id, ${to}, position, created_at from rival where rival_user_id = ${from}
            and exists (select 1 from profile where user_id = ${to} and allow_rivals = 1)`,
        )
        .onConflictDoNothing(),
      db.delete(rival).where(or(eq(rival.userId, from), eq(rival.rivalUserId, from))),
    ],
  },
  {
    columns: ['event.owner_user_id', 'event_entry.user_id'],
    statements: (db, { from, to }) => [
      db.update(event).set({ ownerUserId: to }).where(eq(event.ownerUserId, from)),
      // Equal scores rank by who joined first, so an event both joined keeps the earlier time.
      db
        .insert(eventEntry)
        .select(sql`select event_id, ${to}, created_at from event_entry where user_id = ${from}`)
        .onConflictDoUpdate({
          target: [eventEntry.eventId, eventEntry.userId],
          set: { createdAt: sql`min(${eventEntry.createdAt}, excluded.created_at)` },
        }),
      db.delete(eventEntry).where(eq(eventEntry.userId, from)),
    ],
  },
  {
    // The guest's own handle becomes a former one too, so links to its page lead to the account kept.
    columns: ['handle_history.user_id'],
    statements: (db, { from, to, now }) => [
      db.update(handleHistory).set({ userId: to }).where(eq(handleHistory.userId, from)),
      db
        .insert(handleHistory)
        .select(sql`select handle, ${to}, ${now} from profile where user_id = ${from}`)
        .onConflictDoNothing(),
    ],
  },
  {
    // The browsers of the guest get the account's pushes, and the account keeps its own choice of what is pushed.
    columns: ['notification.account_id', 'push_subscription.account_id', 'push_mute.account_id'],
    statements: (db, { from, to }) => [
      // An account has one notification of a group waiting for its push: the guest's goes to the list only.
      db.update(notification).set({ pushAfter: null }).where(sql`account_id = ${from} and push_after is not null
        and group_key in (select group_key from notification where account_id = ${to} and push_after is not null)`),
      db.update(notification).set({ accountId: to }).where(eq(notification.accountId, from)),
      db.update(pushSubscription).set({ accountId: to }).where(eq(pushSubscription.accountId, from)),
      db.delete(pushMute).where(eq(pushMute.accountId, from)),
    ],
  },
];

/** Moved by {@link retireStatements}. */
const MOVED_WITH_THE_GUEST: readonly string[] = ['oidc_identity.user_id'];

/** Deleted along with the guest: how it signed in, and the name and settings of an account that is no more. */
const LEFT_WITH_THE_GUEST: readonly string[] = [
  'session.user_id',
  'account.user_id',
  'passkey.user_id',
  'profile.user_id',
];

/** Every column that refers to an account, by what a merge does with it (test only). */
export const MERGED_COLUMNS = {
  moved: MERGE_STEPS.flatMap(({ columns }) => columns),
  movedWithTheGuest: MOVED_WITH_THE_GUEST,
  left: LEFT_WITH_THE_GUEST,
};

/**
 * Deletes the guest. Its identity mappings stay as tombstones that name the account kept: an old guest token must never
 * recreate the same account.
 */
function retireStatements(db: Database, { from, to }: AccountMerge): readonly BatchItem<'sqlite'>[] {
  return [
    db.update(oidcIdentity).set({ userId: to }).where(eq(oidcIdentity.userId, from)),
    db.delete(user).where(eq(user.id, from)),
  ];
}

export interface MergeOptions {
  now?: number;
  /** Rivals one player may have. */
  rivalLimit?: number;
  /** Also deletes the guest. Better Auth deletes its own. */
  retire?: boolean;
}

/**
 * Moves everything the guest `from` has to the account `to`. It is one transaction, with the guest's deletion where
 * `retire` asks for it: a merge that fails changes nothing, so the next request does it whole, and a play the guest
 * stores meanwhile either moves or is refused.
 */
export async function mergeAccount(
  db: Database,
  from: string,
  to: string,
  { now = Date.now(), rivalLimit = DEFAULT_RIVAL_LIMIT, retire = false }: MergeOptions = {},
): Promise<void> {
  // Better Auth also reports a sign-in that ends on the same account.
  if (from === to) return;
  const merge = { from, to, now, rivalLimit };
  const [first, ...rest] = [
    ...MERGE_STEPS.flatMap((step) => step.statements(db, merge)),
    ...(retire ? retireStatements(db, merge) : []),
  ];
  await db.batch([first!, ...rest]);
}

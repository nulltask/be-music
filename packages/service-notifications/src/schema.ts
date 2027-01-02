import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/**
 * The tables of a service's notifications. Each service re-exports them from its own schema, so its migrations make
 * them in its own database. `account_id` is whatever the service names an account by.
 */

/**
 * What an account was told, kept for the bell in the header. While `push_after` is set the notification waits for its
 * push, and a further event of the same `group_key` joins it instead of making another.
 */
export const notification = sqliteTable(
  'notification',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    /** What the account turns pushes on and off by. */
    kind: text('kind').notNull(),
    groupKey: text('group_key').notNull(),
    /** The events it tells of, oldest first: a JSON array of objects, each with a `key` of its own. */
    itemsJSON: text('items_json').notNull(),
    /** When its latest event happened. */
    createdAt: integer('created_at').notNull(),
    readAt: integer('read_at'),
    pushAfter: integer('push_after'),
    pushAttempts: integer('push_attempts').notNull().default(0),
  },
  (table) => [
    index('notification_account_idx').on(table.accountId, table.createdAt, table.id),
    index('notification_unread_idx')
      .on(table.accountId)
      .where(sql`${table.readAt} is null`),
    index('notification_created_idx').on(table.createdAt),
    index('notification_push_idx')
      .on(table.pushAfter)
      .where(sql`${table.pushAfter} is not null`),
    uniqueIndex('notification_group_idx')
      .on(table.accountId, table.groupKey)
      .where(sql`${table.pushAfter} is not null`),
  ],
);

/** A browser that receives an account's pushes. A browser has one subscription, so it serves one account at a time. */
export const pushSubscription = sqliteTable(
  'push_subscription',
  {
    endpoint: text('endpoint').primaryKey(),
    accountId: text('account_id').notNull(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    /** The language its pushes are written in. */
    locale: text('locale').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('push_subscription_account_idx').on(table.accountId, table.createdAt)],
);

/** The kinds an account gets no push of. The bell lists them all the same. */
export const pushMute = sqliteTable(
  'push_mute',
  { accountId: text('account_id').notNull(), kind: text('kind').notNull() },
  (table) => [primaryKey({ columns: [table.accountId, table.kind] })],
);

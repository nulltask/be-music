import type { Locale } from '@be-music/service-web-theme';
import type { PushTarget } from './web-push.ts';

/** One event a notification tells of: plain values, which the service that wrote them words for the page and the push. */
export type NotificationItem = Readonly<Record<string, string | number | null>> & { readonly key: string };

/** An event to tell accounts of. */
export interface Notice {
  kind: string;
  /** Events of one group join while their notification waits for its push. */
  groupKey: string;
  item: NotificationItem;
  /** An account, or a query that selects `account_id`. */
  recipients: string | { readonly sql: string; readonly params: readonly (string | number)[] };
  now: number;
  /** How long the push waits for further events of the group. */
  delayMs?: number;
  /** Tells an account nothing if it was told of the same group this recently. */
  quietMs?: number;
}

/** Events one notification holds; what comes after is dropped until its push is out. */
export const MAX_ITEMS = 50;

/**
 * The statement that stores a notice, in two parts, as a caller may add conditions with `and` between them. It may
 * write no row (nobody to tell, an event told already), so nothing may depend on what it changed.
 */
export function noticeSQL(notice: Notice): { insert: string; onConflict: string; params: (string | number)[] } {
  const { recipients, now } = notice;
  const from = typeof recipients === 'string' ? { sql: 'select ? as account_id', params: [recipients] } : recipients;
  const quiet = notice.quietMs ?? 0;
  return {
    insert: `insert into notification
        (id, account_id, kind, group_key, items_json, created_at, read_at, push_after, push_attempts)
      select lower(hex(randomblob(16))), r.account_id, v.kind, v.group_key, v.items, v.now, null, v.push_after, 0
      from (select ? as kind, ? as group_key, ? as items, ? as now, ? as push_after, ? as quiet_since) v
        join (${from.sql}) r
      where not exists (select 1 from notification told
        where told.account_id = r.account_id and told.group_key = v.group_key and told.created_at > v.quiet_since)`,
    onConflict: `on conflict (account_id, group_key) where push_after is not null do update set
        items_json = json_insert(items_json, '$[#]', json_extract(excluded.items_json, '$[0]')),
        created_at = excluded.created_at, read_at = null
      where json_array_length(notification.items_json) < ${MAX_ITEMS} and not exists (
        select 1 from json_each(notification.items_json) item
        where json_extract(item.value, '$.key') = json_extract(excluded.items_json, '$[0].key'))`,
    params: [
      notice.kind,
      notice.groupKey,
      JSON.stringify([notice.item]),
      now,
      now + (notice.delayMs ?? 0),
      quiet > 0 ? now - quiet : Number.MAX_SAFE_INTEGER,
      ...from.params,
    ],
  };
}

/** {@link noticeSQL} as one statement, stored only if `when` holds: a condition over its own anonymous parameters. */
export function noticeStatement(
  DB: D1Database,
  notice: Notice,
  when?: { readonly sql: string; readonly params: readonly (string | number)[] },
): D1PreparedStatement {
  const { insert, onConflict, params } = noticeSQL(notice);
  return DB.prepare(`${insert}${when === undefined ? '' : ` and ${when.sql}`} ${onConflict}`).bind(
    ...params,
    ...(when?.params ?? []),
  );
}

export interface StoredNotification {
  id: string;
  kind: string;
  items: NotificationItem[];
  createdAt: number;
  read: boolean;
}

interface NotificationRow {
  id: string;
  kind: string;
  items_json: string;
  created_at: number;
  read_at: number | null;
}

const PAGE_SIZE = 30;

/** Where the next page of the list starts. */
const cursorOf = (row: NotificationRow) => `${row.created_at}-${row.id}`;

/** An account's notifications, the latest first, a page at a time. */
export async function listNotifications(
  DB: D1Database,
  accountId: string,
  cursor?: string,
): Promise<{ notifications: StoredNotification[]; next?: string }> {
  const after = /^(\d{1,15})-([0-9a-f]{32})$/.exec(cursor ?? '');
  const { results } = await DB.prepare(
    `select id, kind, items_json, created_at, read_at from notification
     where account_id = ? ${after === null ? '' : 'and (created_at, id) < (?, ?)'}
     order by created_at desc, id desc limit ${PAGE_SIZE + 1}`,
  )
    .bind(accountId, ...(after === null ? [] : [Number(after[1]), after[2]!]))
    .all<NotificationRow>();
  const rows = results.slice(0, PAGE_SIZE);
  return {
    notifications: rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      items: JSON.parse(row.items_json) as NotificationItem[],
      createdAt: row.created_at,
      read: row.read_at !== null,
    })),
    ...(results.length > PAGE_SIZE ? { next: cursorOf(rows.at(-1)!) } : {}),
  };
}

/** The highest count the bell tells apart; it shows `99+` for more. */
const COUNT_LIMIT = 100;

/** How many notifications an account has not read, counted to {@link COUNT_LIMIT} at most. */
export async function countUnread(DB: D1Database, accountId: string): Promise<number> {
  const count = await DB.prepare(
    `select count(*) as unread from
       (select 1 from notification where account_id = ? and read_at is null limit ${COUNT_LIMIT})`,
  )
    .bind(accountId)
    .first<number>('unread');
  return count ?? 0;
}

/**
 * Marks what happened up to `through` as read: what the bell showed, and not what came since. What was read waits for
 * no push any more, so the next event of its group is told of by itself, and not together with what was seen.
 */
export async function markRead(DB: D1Database, accountId: string, through: number, now: number): Promise<void> {
  await DB.prepare(
    'update notification set read_at = ?, push_after = null where account_id = ? and read_at is null and created_at <= ?',
  )
    .bind(now, accountId, through)
    .run();
}

/** Marks one notification of the account as read: the one whose push was clicked. */
export async function markOneRead(DB: D1Database, accountId: string, id: string, now: number): Promise<void> {
  await DB.prepare(
    'update notification set read_at = ?, push_after = null where id = ? and account_id = ? and read_at is null',
  )
    .bind(now, id, accountId)
    .run();
}

/** Browsers of one account that get pushes; one more drops the oldest. */
export const MAX_SUBSCRIPTIONS = 10;

/** Sends an account's pushes to a browser, which then gets no other account's. */
export async function saveSubscription(
  DB: D1Database,
  accountId: string,
  target: PushTarget,
  locale: Locale,
  now: number,
  selection?: { kinds: readonly string[]; pushed: ReadonlySet<string> },
): Promise<void> {
  await DB.batch([
    DB.prepare(
      `insert into push_subscription (endpoint, account_id, p256dh, auth, locale, created_at) values (?, ?, ?, ?, ?, ?)
       on conflict (endpoint) do update set account_id = excluded.account_id, p256dh = excluded.p256dh,
         auth = excluded.auth, locale = excluded.locale, created_at = excluded.created_at`,
    ).bind(target.endpoint, accountId, target.p256dh, target.auth, locale, now),
    DB.prepare(
      `delete from push_subscription where account_id = ?1 and endpoint not in (
         select endpoint from push_subscription where account_id = ?1
         order by created_at desc, endpoint limit ${MAX_SUBSCRIPTIONS})`,
    ).bind(accountId),
    ...(selection ? kindStatements(DB, accountId, selection.kinds, selection.pushed) : []),
  ]);
}

export async function removeSubscription(DB: D1Database, accountId: string, endpoint: string): Promise<void> {
  await DB.prepare('delete from push_subscription where account_id = ? and endpoint = ?')
    .bind(accountId, endpoint)
    .run();
}

/** Whether the browser at `endpoint` gets the account's pushes, which from now on are written in `locale`. */
export async function refreshSubscription(
  DB: D1Database,
  accountId: string,
  endpoint: string,
  locale: Locale,
): Promise<boolean> {
  const found = await DB.prepare(
    'update push_subscription set locale = ? where account_id = ? and endpoint = ? returning 1 as found',
  )
    .bind(locale, accountId, endpoint)
    .first();
  return found !== null;
}

/** The kinds an account gets no push of. */
export async function listMutedKinds(DB: D1Database, accountId: string): Promise<Set<string>> {
  const { results } = await DB.prepare('select kind from push_mute where account_id = ?')
    .bind(accountId)
    .all<{ kind: string }>();
  return new Set(results.map(({ kind }) => kind));
}

/** Has an account get pushes of the kinds in `pushed` and of no other of `kinds`. Its list shows them all. */
export async function setPushedKinds(
  DB: D1Database,
  accountId: string,
  kinds: readonly string[],
  pushed: ReadonlySet<string>,
): Promise<void> {
  if (kinds.length === 0) return;
  await DB.batch(kindStatements(DB, accountId, kinds, pushed));
}

function kindStatements(DB: D1Database, accountId: string, kinds: readonly string[], pushed: ReadonlySet<string>) {
  return kinds.map((kind) =>
    DB.prepare(
      pushed.has(kind)
        ? 'delete from push_mute where account_id = ? and kind = ?'
        : 'insert or ignore into push_mute (account_id, kind) values (?, ?)',
    ).bind(accountId, kind),
  );
}

/** How long a notification stays in the list. */
export const KEPT_MS = 90 * 24 * 60 * 60 * 1000;

/** Deletes the notifications older than {@link KEPT_MS}. */
export async function pruneNotifications(DB: D1Database, now: number): Promise<void> {
  await DB.prepare('delete from notification where created_at < ?')
    .bind(now - KEPT_MS)
    .run();
}

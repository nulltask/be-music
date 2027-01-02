import { errorReason } from '@be-music/service-auth-client/error-log';
import { isLocale, type Locale } from '@be-music/service-web-theme';
import type { NotificationItem } from './store.ts';
import { readVapidKey, sendPush, type PushOutcome, type PushTarget } from './web-push.ts';

/** A notification in words: `href` is a path of the service. */
export interface NotificationText {
  title: string;
  body?: string;
  href: string;
}

/** A service's words for the notifications it stores; `items` has at least one. */
export type DescribeNotification = (
  kind: string,
  items: readonly NotificationItem[],
  locale: Locale,
) => NotificationText;

export interface DeliveryOptions {
  DB: D1Database;
  /** The `VAPID_KEY` secret. Without it nothing is pushed, and the list works as ever. */
  vapidKey: string | undefined;
  /** The service's origin, which also tells the push services who sends. */
  origin: string;
  describe: DescribeNotification;
  now: () => number;
  fetch?: typeof fetch;
}

/** Notifications one run pushes; the rest wait for the next. */
const DELIVERY_BATCH = 50;
/** How long a claimed notification stays out of other runs' reach, and waits for another attempt. */
const CLAIM_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 3;
/** A push this late is not sent any more. */
const STALE_MS = 24 * 60 * 60 * 1000;

interface DueRow {
  id: string;
  account_id: string;
  push_after: number;
  push_attempts: number;
}

interface ClaimedRow {
  kind: string;
  items_json: string;
  created_at: number;
  read_at: number | null;
  muted: number;
}

/** Cuts a text to `length` characters, so a message always fits one push. */
const cut = (text: string, length: number) => {
  const characters = Array.from(text);
  return characters.length <= length ? text : `${characters.slice(0, length - 1).join('')}…`;
};

/** The message the service worker shows (`SERVICE_WORKER_JS`). */
const messageOf = (id: string, { title, body, href }: NotificationText) =>
  JSON.stringify({ title: cut(title, 200), ...(body === undefined ? {} : { body: cut(body, 400) }), href, tag: id });

/**
 * Pushes the notifications whose time has come to the browsers of their accounts, and returns how many it was done
 * with. One that was read, whose kind the account turned off, that has no browser to go to or is a day old is only
 * marked as done: it stays in the list. Each is claimed first, so two runs never push the same one; it is tried again
 * only if it reached none of the browsers, as another attempt would show it twice on the others.
 */
export async function deliverPushes(options: DeliveryOptions): Promise<number> {
  const { DB, now } = options;
  const due = await DB.prepare(
    `select id, account_id, push_after, push_attempts from notification
     where push_after <= ? order by push_after, id limit ${DELIVERY_BATCH}`,
  )
    .bind(now())
    .all<DueRow>();
  if (due.results.length === 0) return 0;
  const key = options.vapidKey === undefined ? undefined : await readVapidKey(options.vapidKey);
  const sender = key && { key, subject: options.origin, now, fetch: options.fetch ?? fetch.bind(globalThis) };
  let done = 0;
  for (const row of due.results) {
    const claimed = await DB.prepare(
      `update notification set push_after = ?, push_attempts = push_attempts + 1 where id = ? and push_after = ?
       returning kind, items_json, created_at, read_at, exists (select 1 from push_mute m
         where m.account_id = notification.account_id and m.kind = notification.kind) as muted`,
    )
      .bind(now() + CLAIM_MS, row.id, row.push_after)
      .first<ClaimedRow>();
    if (claimed === null) continue;
    const wanted =
      sender !== undefined && claimed.read_at === null && !claimed.muted && claimed.created_at > now() - STALE_MS;
    const outcomes = wanted ? await pushTo(options, sender, row, claimed) : [];
    const again = outcomes.includes('retry') && !outcomes.includes('sent') && row.push_attempts + 1 < MAX_ATTEMPTS;
    if (again) continue;
    await DB.prepare('update notification set push_after = null where id = ?').bind(row.id).run();
    done += 1;
  }
  return done;
}

async function pushTo(
  { DB, describe }: DeliveryOptions,
  sender: Parameters<typeof sendPush>[0],
  { id, account_id: accountId }: DueRow,
  { kind, items_json }: ClaimedRow,
): Promise<PushOutcome[]> {
  const { results } = await DB.prepare(
    'select endpoint, p256dh, auth, locale from push_subscription where account_id = ?',
  )
    .bind(accountId)
    .all<PushTarget & { locale: string }>();
  const items = JSON.parse(items_json) as NotificationItem[];
  return Promise.all(
    results.map(async ({ locale, ...target }): Promise<PushOutcome> => {
      let outcome: PushOutcome;
      try {
        outcome = await sendPush(
          sender,
          target,
          messageOf(id, describe(kind, items, isLocale(locale) ? locale : 'en')),
        );
      } catch (error) {
        // One browser's keys must not keep the others from their push.
        console.warn(`A push could not be made: ${errorReason(error)}`);
        outcome = 'failed';
      }
      if (outcome === 'gone')
        await DB.prepare('delete from push_subscription where endpoint = ?').bind(target.endpoint).run();
      if (outcome === 'failed') console.warn(`${new URL(target.endpoint).hostname} refused a push`);
      return outcome;
    }),
  );
}

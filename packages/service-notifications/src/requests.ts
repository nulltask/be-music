import type { Locale } from '@be-music/service-web-theme';
import type { DescribeNotification, NotificationText } from './deliver.ts';
import { NOTIFICATIONS_PATH, PUSH_KINDS_PATH, PUSH_PATH, PUSH_STATUS_PATH, READ_PATH, RECENT_PATH } from './paths.ts';
import {
  listNotifications,
  markOneRead,
  markRead,
  refreshSubscription,
  removeSubscription,
  saveSubscription,
  setPushedKinds,
} from './store.ts';
import { parsePushTarget } from './web-push.ts';

/** One notification in the answer of {@link RECENT_PATH}. */
export interface RecentNotification extends NotificationText {
  createdAt: number;
  read: boolean;
}

/** The answer of {@link RECENT_PATH}. */
export interface RecentNotifications {
  notifications: RecentNotification[];
  /** The `?cursor=` of the notifications before these; absent with the oldest. */
  next?: string;
  /** Whether the service can push at all. */
  pushes: boolean;
}

export interface NotificationRequestOptions {
  DB: D1Database;
  /** Who is signed in. The service has checked the session, and that the request comes from its own pages. */
  accountId: string;
  locale: Locale;
  /** The kinds the account can turn pushes on and off by. */
  kinds: readonly string[];
  describe: DescribeNotification;
  /** The `VAPID_KEY` secret; without it nobody is invited to pushes. */
  vapidKey: string | undefined;
  now: number;
}

/** More than any request here needs. */
const MAX_BODY_BYTES = 16 * 1024;

const HEADERS = { 'cache-control': 'private, no-store' };
const answer = (status: number, body?: unknown) =>
  body === undefined
    ? new Response(null, { status, headers: HEADERS })
    : Response.json(body, { status, headers: HEADERS });

/** The fields of a JSON request, or `undefined` if it is none. */
async function readFields(request: Request): Promise<Record<string, unknown> | undefined> {
  try {
    const value: unknown = await request.json();
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/** Answers what the settings page, the bell and their elements send, or `undefined` for a request that is none of theirs. */
export async function answerNotificationRequest(
  request: Request,
  { DB, accountId, locale, kinds, describe, vapidKey, now }: NotificationRequestOptions,
): Promise<Response | undefined> {
  const url = new URL(request.url);
  const route = `${request.method} ${url.pathname}`;
  if (route === `GET ${RECENT_PATH}`) {
    const { notifications, next } = await listNotifications(DB, accountId, url.searchParams.get('cursor') ?? undefined);
    const recent: RecentNotification[] = notifications.map(({ kind, items, createdAt, read }) => ({
      ...describe(kind, items, locale),
      createdAt,
      read,
    }));
    return answer(200, {
      notifications: recent,
      ...(next === undefined ? {} : { next }),
      pushes: vapidKey !== undefined,
    } satisfies RecentNotifications);
  }
  const known = [`POST ${READ_PATH}`, `PUT ${PUSH_PATH}`, `DELETE ${PUSH_PATH}`, `POST ${PUSH_STATUS_PATH}`];
  if (route !== `POST ${PUSH_KINDS_PATH}` && !known.includes(route)) return undefined;
  // Browsers always send the length of these bodies.
  const length = Number(request.headers.get('content-length') ?? Number.NaN);
  if (!(length <= MAX_BODY_BYTES)) return answer(413);

  if (route === `POST ${PUSH_KINDS_PATH}`) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return answer(400);
    }
    const pushed = new Set(form.getAll('kind').filter((kind) => typeof kind === 'string'));
    await setPushedKinds(DB, accountId, kinds, pushed);
    return new Response(null, { status: 303, headers: { ...HEADERS, location: NOTIFICATIONS_PATH } });
  }

  const fields = await readFields(request);
  if (fields === undefined) return answer(400);
  if (route === `POST ${READ_PATH}`) {
    // A clicked push names its notification; the bell names how far it showed them.
    if (typeof fields.id === 'string') await markOneRead(DB, accountId, fields.id, now);
    else if (Number.isSafeInteger(fields.through)) await markRead(DB, accountId, fields.through as number, now);
    else return answer(400);
    return answer(204);
  }
  if (route === `PUT ${PUSH_PATH}`) {
    const target = parsePushTarget(fields);
    if (target === undefined) return answer(400);
    const selected = fields.kinds;
    if (
      selected !== undefined &&
      (!Array.isArray(selected) || !selected.every((kind) => typeof kind === 'string' && kinds.includes(kind)))
    )
      return answer(400);
    await saveSubscription(
      DB,
      accountId,
      target,
      locale,
      now,
      selected === undefined ? undefined : { kinds, pushed: new Set<string>(selected) },
    );
    return answer(204);
  }
  if (typeof fields.endpoint !== 'string') return answer(400);
  if (route === `POST ${PUSH_STATUS_PATH}`)
    return answer(200, { subscribed: await refreshSubscription(DB, accountId, fields.endpoint, locale) });
  await removeSubscription(DB, accountId, fields.endpoint);
  return answer(204);
}

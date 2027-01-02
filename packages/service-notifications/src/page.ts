import { readVapidKey } from './web-push.ts';
import type { Locale } from '@be-music/service-web-theme';
import { html, localTimeTemplate, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { DescribeNotification } from './deliver.ts';
import { NOTIFICATIONS_PATH, PUSH_KINDS_PATH, PUSH_SETTINGS_ID } from './paths.ts';
import { listMutedKinds, listNotifications, type StoredNotification } from './store.ts';

/** A kind in words, for its push setting. */
export interface KindLabel {
  kind: string;
  label: string;
}

const TEXT = {
  en: {
    title: 'Notifications',
    empty: 'No notifications yet.',
    kept: 'Notifications stay here for 90 days.',
    unread: 'Unread',
    older: 'Older',
    latest: 'Back to the latest',
    push: 'Push notifications',
    pushLead: 'Get notified in this browser even while the page is closed.',
    settings: 'Notification settings',
    kinds: 'Notification types',
    kindsLead: 'Your choices apply to all browsers. All notifications still appear on this page.',
    save: 'Save notification types',
  },
  ja: {
    title: '通知',
    empty: '通知はまだありません。',
    kept: '通知は 90 日間ここに残ります。',
    unread: '未読',
    older: '以前の通知',
    latest: '最新の通知へ戻る',
    push: 'Push 通知',
    pushLead: 'ページを閉じていても、このブラウザで通知を受け取れます。',
    settings: '通知設定',
    kinds: '受け取る通知の種類',
    kindsLead: 'Push を有効にしたすべてのブラウザに適用されます。オフにした通知も、このページには表示されます。',
    save: '通知の種類を保存',
  },
} as const;

export const notificationsTitle = (locale: Locale): string => TEXT[locale].title;

export interface NotificationsPageOptions {
  DB: D1Database;
  accountId: string;
  locale: Locale;
  kinds: readonly KindLabel[];
  describe: DescribeNotification;
  /** The `VAPID_KEY` secret; without it the page offers no pushes. */
  vapidKey: string | undefined;
  /** `?cursor=` of the page's URL. */
  cursor?: string | undefined;
}

/** The notifications page with a shortcut past the list to the push settings. */
export async function notificationsPage(options: NotificationsPageOptions): Promise<TemplateResult> {
  const { DB, accountId, locale, kinds, describe, vapidKey, cursor } = options;
  const t = TEXT[locale];
  const [{ notifications, next }, muted, key] = await Promise.all([
    listNotifications(DB, accountId, cursor),
    listMutedKinds(DB, accountId),
    vapidKey === undefined ? undefined : readVapidKey(vapidKey),
  ]);
  const latest = notifications[0];
  return html`<div class="grid gap-8">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${t.title}</h1>
      ${key === undefined ? nothing : html`<a class="btn" data-size="sm" data-variant="outline" href=${'#' + PUSH_SETTINGS_ID} hx-boost="false">${t.settings}</a>`}
    </div>
    <section class="grid gap-3" data-notifications>
      ${
        latest === undefined
          ? html`<p class="text-muted-foreground text-sm">${t.empty}</p>`
          : html`<ul class="divide-y border-y">
              ${notifications.map((notification) => notificationItem(notification, describe, locale))}
            </ul>`
      }
      ${
        next === undefined && cursor === undefined
          ? nothing
          : html`<div class="flex flex-wrap gap-2">
              ${
                cursor === undefined
                  ? nothing
                  : html`<a class="btn" data-variant="outline" data-size="sm" href=${NOTIFICATIONS_PATH}
                      >${t.latest}</a
                    >`
              }
              ${
                next === undefined
                  ? nothing
                  : html`<a
                      class="btn"
                      data-variant="outline"
                      data-size="sm"
                      href=${`${NOTIFICATIONS_PATH}?cursor=${next}`}
                      >${t.older}</a
                    >`
              }
            </div>`
      }
      <p class="text-muted-foreground text-xs">${t.kept}</p>
      ${
        latest === undefined || latest.read
          ? nothing
          : html`<be-music-notifications-read through=${String(latest.createdAt)}></be-music-notifications-read>`
      }
    </section>
    ${
      key === undefined
        ? nothing
        : html`<section class="grid gap-4 border-t pt-6" aria-labelledby=${PUSH_SETTINGS_ID} data-push-settings>
            <form method="post" action=${PUSH_KINDS_PATH} hx-boost="false">
              <be-music-push-settings public-key=${key.publicKey} locale=${locale}>
                <h2 slot="heading" class="text-lg font-semibold" id=${PUSH_SETTINGS_ID} tabindex="-1">${t.push}</h2>
                <p slot="lead" class="text-muted-foreground text-sm">${t.pushLead}</p>
                <fieldset class="grid gap-2 text-sm">
                  <legend class="mb-1 font-medium">${t.kinds}</legend>
                  <p class="text-muted-foreground">${t.kindsLead}</p>
                  ${kinds.map(
                    ({ kind, label }) =>
                      html`<label class="flex w-fit items-center gap-2"
                        ><input
                          class="input"
                          type="checkbox"
                          name="kind"
                          value=${kind}
                          ?checked=${!muted.has(kind)}
                        />${label}</label
                      >`,
                  )}
                </fieldset>
                <button slot="save" class="btn" data-size="sm" data-variant="outline" type="submit">${t.save}</button>
              </be-music-push-settings>
            </form>
          </section>`
    }
  </div>`;
}

function notificationItem(
  { kind, items, createdAt, read }: StoredNotification,
  describe: DescribeNotification,
  locale: Locale,
): TemplateResult {
  const { title, body, href } = describe(kind, items, locale);
  return html`<li>
    <a class="hover:bg-muted flex items-start gap-3 px-2 py-3 text-sm no-underline" href=${href}>
      <span class="flex h-5 w-2 shrink-0 items-center">
        ${
          read
            ? nothing
            : html`<span class="bg-primary size-2"></span><span class="sr-only">${TEXT[locale].unread}</span>`
        }
      </span>
      <span class="grid min-w-0 flex-1 gap-0.5">
        <span class=${read ? 'break-words' : 'font-medium break-words'}>${title}</span>
        ${body === undefined ? nothing : html`<span class="text-muted-foreground break-words">${body}</span>`}
        <span class="text-muted-foreground text-xs"
          >${localTimeTemplate({
            at: createdAt,
            fallback: `${new Date(createdAt).toISOString().slice(0, 16).replace('T', ' ')} UTC`,
            precision: 'minute',
          })}</span
        >
      </span>
    </a>
  </li>`;
}

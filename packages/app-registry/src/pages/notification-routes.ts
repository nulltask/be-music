import {
  answerNotificationRequest,
  NOTIFICATIONS_PATH,
  SERVICE_WORKER_HEADERS,
  SERVICE_WORKER_JS,
  SERVICE_WORKER_PATH,
} from '@be-music/service-notifications';
import { notificationsPage, notificationsTitle } from '@be-music/service-notifications/page';
import { html } from '@be-music/service-web-theme/server';
import type { Hono } from 'hono';
import { requireAccount, type AppEnv } from '../context.ts';
import { Problem } from '../http/problem.ts';
import { isModerator } from '../moderation/moderation.ts';
import { NOTIFICATION_KINDS } from '../notifications/notices.ts';
import { describeNotification, kindLabels } from '../notifications/describe.ts';
import { MANIFEST_PATH } from './layout.ts';
import { authorOrSignIn, frameFor, localeOf, page } from './page-kit.ts';
import { pageText } from './text.ts';

/** What the browser reads besides the pages, the same for everyone: the service worker and the web app manifest. */
export function mountNotificationAssets(app: Hono<AppEnv>): void {
  app.get(SERVICE_WORKER_PATH, (c) => c.body(SERVICE_WORKER_JS, 200, SERVICE_WORKER_HEADERS));
  // Safari on iPhone and iPad takes pushes only for a site on the Home Screen that opens as an app.
  app.get(MANIFEST_PATH, (c) =>
    c.body(
      JSON.stringify({
        name: pageText('en').service,
        short_name: 'Registry',
        start_url: '/',
        scope: '/',
        display: 'standalone',
      }),
      200,
      { 'content-type': 'application/manifest+json', 'cache-control': 'public, max-age=3600' },
    ),
  );
}

/** The signed-in Account's notifications (docs/registry-spec.md section 3.8), in full and under the header's bell. */
export function mountNotificationPages(pages: Hono<AppEnv>): void {
  pages.get(NOTIFICATIONS_PATH, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const { actor } = author;
    const frame = await frameFor(c, actor);
    const title = notificationsTitle(frame.locale);
    const body = await notificationsPage({
      DB: c.env.DB,
      accountId: actor.sub,
      locale: frame.locale,
      kinds: kindLabels(frame.locale, isModerator(c.env, actor)),
      describe: describeNotification,
      vapidKey: c.env.VAPID_KEY,
      cursor: c.req.query('cursor'),
    });
    return page(
      c,
      { ...frame, notifications: { href: NOTIFICATIONS_PATH, unread: 0, current: true } },
      title,
      html`<div class="grid gap-6">
        <h1 class="text-2xl font-semibold tracking-tight">${title}</h1>
        ${body}
      </div>`,
    );
  });

  pages.on(['GET', 'POST', 'PUT', 'DELETE'], `${NOTIFICATIONS_PATH}/*`, async (c) => {
    const actor = await requireAccount(c);
    const response = await answerNotificationRequest(c.req.raw, {
      DB: c.env.DB,
      accountId: actor.sub,
      locale: localeOf(c),
      kinds: NOTIFICATION_KINDS.filter((kind) => kind !== 'report' || isModerator(c.env, actor)),
      describe: describeNotification,
      vapidKey: c.env.VAPID_KEY,
      now: c.get('deps').now(),
    });
    if (response === undefined) throw new Problem(404, 'not-found', 'No such resource.');
    return response;
  });
}

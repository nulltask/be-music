import {
  answerNotificationRequest,
  NOTIFICATIONS_PATH,
  SERVICE_WORKER_HEADERS,
  SERVICE_WORKER_JS,
  SERVICE_WORKER_PATH,
} from '@be-music/service-notifications';
import { notificationsPage, notificationsTitle } from '@be-music/service-notifications/page';
import { html, renderHTML } from '@be-music/service-web-theme/server';
import type { Hono } from 'hono';
import type { AppEnv } from '../app.ts';
import { describeNotification, kindLabels, NOTIFICATION_KINDS } from '../notifications.ts';
import { Layout, PageHeader } from './layout.ts';
import { meta, PAGE_CACHE, pageLocale, pageMessages, signInPage, validOrigin } from './page.ts';

/** The signed-in player's notifications (docs/scoreboard.md section 9.2), in full and under the header's bell. */
export function mountNotifications(app: Hono<AppEnv>): void {
  app.get(SERVICE_WORKER_PATH, (c) => c.body(SERVICE_WORKER_JS, 200, SERVICE_WORKER_HEADERS));

  app.get(NOTIFICATIONS_PATH, async (c) => {
    c.header('cache-control', PAGE_CACHE);
    const locale = pageLocale(c);
    const title = notificationsTitle(locale);
    const pageMeta = { ...meta(c, title, title, [{ label: title }]), noindex: true };
    const viewer = c.get('viewer');
    if (viewer === null) {
      return signInPage(
        c,
        pageMeta,
        html`${PageHeader({ title })}
          <button type="button" class="btn" data-account-action="open-sign-in">
            ${pageMessages(c).settings.signIn}
          </button>`,
      );
    }
    const list = await notificationsPage({
      DB: c.env.DB,
      accountId: viewer.userId,
      locale,
      kinds: kindLabels(locale),
      describe: describeNotification,
      vapidKey: c.env.VAPID_KEY,
      cursor: c.req.query('cursor'),
    });
    return c.html(
      renderHTML(
        Layout({
          // The page shows them, so its own bell counts none.
          meta: { ...pageMeta, viewer: { ...viewer, unread: 0 } },
          children: html`${PageHeader({ title })}${list}`,
        }),
      ),
    );
  });

  app.on(['GET', 'POST', 'PUT', 'DELETE'], `${NOTIFICATIONS_PATH}/*`, async (c) => {
    if (c.req.method !== 'GET' && !validOrigin(c)) return c.json({ error: 'invalid-origin' }, 403);
    const viewer = c.get('viewer');
    if (viewer === null) return c.json({ error: 'sign-in-required' }, 401);
    const response = await answerNotificationRequest(c.req.raw, {
      DB: c.env.DB,
      accountId: viewer.userId,
      locale: pageLocale(c),
      kinds: NOTIFICATION_KINDS,
      describe: describeNotification,
      vapidKey: c.env.VAPID_KEY,
      now: Date.now(),
    });
    return response ?? c.json({ error: 'not-found' }, 404);
  });
}

import { READ_PATH } from './paths.ts';

/**
 * The service worker that shows a push (`messageOf` in deliver.ts). It has no `fetch` handler, so the pages load as
 * they do without it. A click goes to a tab that already shows the page, or opens a new one: it never navigates a tab
 * of the viewer's, which may be in the middle of an upload. The click marks that notification as read first, so the page
 * it opens no longer counts it; a slow or refused answer holds the page up for a second at most.
 */
export const SERVICE_WORKER_JS = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('push', (event) => {
  const message = event.data ? event.data.json() : {};
  event.waitUntil(self.registration.showNotification(message.title || 'Be-Music', {
    body: message.body,
    tag: message.tag,
    data: { href: message.href, id: message.tag },
  }));
});
const markRead = (id) => Promise.race([
  fetch('${READ_PATH}', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id }),
    credentials: 'same-origin',
    keepalive: true,
  }).catch(() => {}),
  new Promise((resolve) => setTimeout(resolve, 1000)),
]);
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { href, id } = event.notification.data || {};
  const url = new URL(href || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    if (id) await markRead(id);
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((client) => client.url === url.href);
    return open ? open.focus() : self.clients.openWindow(url.href);
  })());
});
`;

/** Read again on every check, so a new version replaces the old one. */
export const SERVICE_WORKER_HEADERS: Readonly<Record<string, string>> = {
  'content-type': 'text/javascript; charset=utf-8',
  'cache-control': 'no-cache',
  'x-content-type-options': 'nosniff',
};

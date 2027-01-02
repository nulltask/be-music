import { html, nothing, type TemplateResult } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import type { Locale } from './locale.ts';
import { popoverTemplate } from './popover-template.ts';

const BELL_ICON =
  '<svg class="lucide lucide-bell" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/></svg>';

/** The signed-in account's notifications on this service. */
export interface NotificationBell {
  /** The page of the push settings. */
  href: string;
  unread: number;
}

/** A count as the bell shows it. */
export const unreadText = (unread: number): string => (unread > 99 ? '99+' : String(unread));

/**
 * The header's bell with how many notifications are unread. It opens the latest ones in a popover, which
 * `<be-music-notification-list>` of `@be-music/service-notifications/client` fills. The link under them leads to the
 * push settings.
 */
export function notificationBellTemplate(locale: Locale, { href, unread }: NotificationBell): TemplateResult {
  const name = locale === 'ja' ? '通知' : 'Notifications';
  const count = unreadText(unread);
  const label = unread === 0 ? name : locale === 'ja' ? `${name}（未読 ${count} 件）` : `${name} (${count} unread)`;
  const icon = html`<span class="relative inline-flex shrink-0 [&>svg]:size-4" aria-hidden="true"
    >${unsafeHTML(BELL_ICON)}${
      unread === 0
        ? nothing
        : html`<span
            class="bg-destructive absolute -top-2 left-2 min-w-4 rounded-full px-1 text-center text-[10px] leading-4 font-semibold text-background"
            data-unread-count
            >${count}</span
          >`
    }</span
  >`;
  return popoverTemplate({
    id: 'notifications-menu',
    label,
    tooltip: name,
    buttonSize: 'icon-sm',
    width: 'w-88',
    trigger: icon,
    content: html`<h2 class="border-b px-2 py-2 font-medium">${name}</h2>
      <be-music-notification-list locale=${locale}></be-music-notification-list>
      <div class="border-t pt-1">
        <a class="hover:bg-muted focus-visible:bg-muted block rounded-md px-2 py-1.5 no-underline" href=${href}
          >${locale === 'ja' ? 'Push 通知の設定' : 'Push notification settings'}</a
        >
      </div>`,
  });
}

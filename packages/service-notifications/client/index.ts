import { BeMusicNotificationListElement } from './bell-list.ts';
import { BeMusicPushSettingsElement } from './push-settings.ts';
import { markReadThrough } from './read.ts';

export { stopPushForSignOut } from './push.ts';

/**
 * Marks what the page shows as read once someone sees it: not for a page loaded ahead of a click or in a background
 * tab, which is why opening the page alone does not do it.
 */
export class BeMusicNotificationsReadElement extends HTMLElement {
  private readonly seen = () => {
    if (document.visibilityState !== 'visible') return;
    this.stop();
    void markReadThrough(Number(this.getAttribute('through')));
  };

  connectedCallback(): void {
    // A prerendered page is hidden until it is opened.
    document.addEventListener('visibilitychange', this.seen);
    this.seen();
  }

  disconnectedCallback(): void {
    this.stop();
  }

  private stop(): void {
    document.removeEventListener('visibilitychange', this.seen);
  }
}

/** Registers the elements of the notifications page and of the header's bell. */
export function defineNotificationUI(registry: CustomElementRegistry = customElements): void {
  if (registry.get('be-music-push-settings') === undefined)
    registry.define('be-music-push-settings', BeMusicPushSettingsElement);
  if (registry.get('be-music-notifications-read') === undefined)
    registry.define('be-music-notifications-read', BeMusicNotificationsReadElement);
  if (registry.get('be-music-notification-list') === undefined)
    registry.define('be-music-notification-list', BeMusicNotificationListElement);
}

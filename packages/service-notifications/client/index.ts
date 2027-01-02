import { BeMusicNotificationListElement } from './bell-list.ts';
import { BeMusicPushSettingsElement } from './push-settings.ts';

export { stopPushForSignOut } from './push.ts';

/** Registers the elements of the push settings page and of the header's bell. */
export function defineNotificationUI(registry: CustomElementRegistry = customElements): void {
  if (registry.get('be-music-push-settings') === undefined)
    registry.define('be-music-push-settings', BeMusicPushSettingsElement);
  if (registry.get('be-music-notification-list') === undefined)
    registry.define('be-music-notification-list', BeMusicNotificationListElement);
}

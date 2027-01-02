/** The paths every service with notifications answers, all on its own origin. */

/** The page of every notification and the push settings. */
export const NOTIFICATIONS_PATH = '/notifications';
/** The push settings on that page. */
export const PUSH_SETTINGS_ID = 'push-settings';
export const PUSH_SETTINGS_HREF = `${NOTIFICATIONS_PATH}#${PUSH_SETTINGS_ID}`;
/** GET answers the latest notifications, for the popover of the header's bell. */
export const RECENT_PATH = `${NOTIFICATIONS_PATH}/recent`;
/** Marks the notifications a page showed as read: POST `{ through }`. */
export const READ_PATH = `${NOTIFICATIONS_PATH}/read`;
/** A browser's pushes: PUT a subscription to start them, DELETE `{ endpoint }` to stop them. */
export const PUSH_PATH = `${NOTIFICATIONS_PATH}/push`;
/** POST `{ endpoint }` answers `{ subscribed }`: an endpoint is a secret, so it is never in a URL. */
export const PUSH_STATUS_PATH = `${PUSH_PATH}/status`;
/** The form that picks the kinds to push. */
export const PUSH_KINDS_PATH = `${PUSH_PATH}/kinds`;
/** At the root, as a service worker serves only the paths under its own. */
export const SERVICE_WORKER_PATH = '/sw.js';

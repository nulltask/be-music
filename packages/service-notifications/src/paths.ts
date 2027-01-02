/** The paths every service with notifications answers, all on its own origin. */

/** The page of the push settings. The notifications themselves are under the header's bell. */
export const NOTIFICATIONS_PATH = '/notifications';
/** GET answers the latest notifications for the popover of the header's bell, and those before `?cursor=` as it scrolls. */
export const RECENT_PATH = `${NOTIFICATIONS_PATH}/recent`;
/** Marks the notifications the bell showed as read: POST `{ through }`. */
export const READ_PATH = `${NOTIFICATIONS_PATH}/read`;
/** A browser's pushes: PUT a subscription to start them, DELETE `{ endpoint }` to stop them. */
export const PUSH_PATH = `${NOTIFICATIONS_PATH}/push`;
/** POST `{ endpoint }` answers `{ subscribed }`: an endpoint is a secret, so it is never in a URL. */
export const PUSH_STATUS_PATH = `${PUSH_PATH}/status`;
/** The form that picks the kinds to push. */
export const PUSH_KINDS_PATH = `${PUSH_PATH}/kinds`;
/** At the root, as a service worker serves only the paths under its own. */
export const SERVICE_WORKER_PATH = '/sw.js';

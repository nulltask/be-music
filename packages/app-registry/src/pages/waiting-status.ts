/**
 * The classes of a live status with a visual indicator, which the server pages (draft-pages.ts) and the client
 * (client/upload.ts) each render with their own `html`. It imports no template library: the Worker cannot load lit,
 * which reads `document` and `HTMLElement` as it loads, and the client cannot load the server entry.
 */
export const waitingStatusClass = (muted = false) =>
  `flex items-center gap-2 text-sm${muted ? ' text-muted-foreground' : ''}`;

/** The indicator's class, from the Registry's stylesheet. */
export const WAITING_RING_CLASS = 'registry-waiting-ring';

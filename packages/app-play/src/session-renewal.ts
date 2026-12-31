import { currentLibraryOwner, libraryOwner, UNVERIFIED_OWNER } from './services/library-owner.ts';

/**
 * Keeping the player signed in while it stays open. A service session ends after at most ten minutes and has no
 * refresh token (docs/services.md section 3); a page load signs in again on its own, but the player is one page that
 * stays open across many plays. So a session that has ended is renewed in a hidden frame, which signs in through
 * Accounts without a prompt and lands on `/session-renewed`, as the Registry does.
 *
 * Whatever the page asks for its player goes through {@link sendWithSession}, which renews once the session turns out
 * to have ended, or asks {@link readRenewedSession} first, where a signed-out player must not send it at all.
 */

/** Where the frame lands once the silent sign-in has run, whether it worked or not (worker-play). */
export const SESSION_RENEWED_PATH = '/session-renewed';
/** Where the frame starts: the silent sign-in, coming back to {@link SESSION_RENEWED_PATH}. */
export const RENEW_PATH = `/api/auth/sign-in?automatic=1&returnTo=${encodeURIComponent(SESSION_RENEWED_PATH)}`;
/** `SILENT_SIGN_IN_HEADER` of `@be-music/service-auth-client`: a silent sign-in would succeed. */
export const SILENT_SIGN_IN_HEADER = 'be-music-sign-in';
const RENEW_TIMEOUT_MS = 20_000;
/** The answer is worked out from the cookie alone. Requests that wait for it must not wait for ever. */
const SESSION_TIMEOUT_MS = 10_000;

/** What `GET /api/auth/get-session` says. */
export interface SessionState {
  /** Whether the service said anything. It has no session to tell of when it fails, which is not a signed-out player. */
  readonly answered: boolean;
  readonly signedIn: boolean;
  /** Whose session it is (`libraryOwner`). */
  readonly owner?: string;
  /** Without a session: whether a silent sign-in would bring one. */
  readonly renewable: boolean;
}

export async function readSession(doFetch: typeof fetch): Promise<SessionState> {
  const response = await doFetch('/api/auth/get-session', {
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(SESSION_TIMEOUT_MS),
  });
  // What is not JSON, such as a network's own sign-in page, says nothing of the player.
  const session: unknown = response.ok ? await response.json().catch(() => undefined) : undefined;
  const answered = session !== undefined;
  const signedIn = answered && session !== null;
  const owner = signedIn ? libraryOwner(session) : undefined;
  return {
    answered,
    signedIn,
    ...(owner === undefined ? {} : { owner }),
    renewable: answered && !signedIn && response.headers.get(SILENT_SIGN_IN_HEADER) === 'available',
  };
}

/** The player's session, renewed with `renew` when it has ended and someone is still signed in to Accounts. */
export async function readRenewedSession(doFetch: typeof fetch, renew: () => Promise<void>): Promise<SessionState> {
  const first = await readSession(doFetch);
  if (first.signedIn || !first.renewable) return first;
  await renew().catch(() => undefined);
  return readSession(doFetch);
}

/** The session is another account's than the page's, or the page's own has ended for good. */
export class SessionChangedError extends Error {
  public constructor() {
    super('The session is no longer that of the page’s player.');
  }
}

export interface SessionRequestOptions {
  /** How the session is asked for. */
  readonly fetch?: typeof fetch;
  readonly renewSession?: () => Promise<void>;
  /** Whom the request is for (`libraryOwner`): another account's session counts as none. The page's owner by default. */
  readonly owner?: string;
  /** Tells an answer given to a signed-out player, where the service has one for them too. */
  readonly isSignedOut?: (answer: Response) => Promise<boolean>;
}

/** Whether the Worker refused because the session is not of the account the request names (`be-music-library-owner`). */
async function isSessionChanged(response: Response): Promise<boolean> {
  if (response.status !== 409) return false;
  const body = (await response
    .clone()
    .json()
    .catch(() => undefined)) as { error?: unknown } | null | undefined;
  return body?.error === 'session-changed';
}

/**
 * Sends a request of the player's, and once more when their session turns out to have ended and is renewed. It is never
 * sent again under another account's session. The answer is the caller's own to read: a 409 is a conflict of what it
 * sent, since a session that is not the player's any more throws {@link SessionChangedError}. `send` starts at once, so
 * the request of a closing page still leaves.
 */
export async function sendWithSession(
  send: () => Promise<Response>,
  options: SessionRequestOptions = {},
): Promise<Response> {
  const { owner = currentLibraryOwner() } = options;
  const first = await send();
  const changed = await isSessionChanged(first);
  const refused = changed || first.status === 401 || (await options.isSignedOut?.(first.clone())) === true;
  if (!refused) return first;
  const session = await readRenewedSession(
    options.fetch ?? fetch.bind(globalThis),
    options.renewSession ?? renewSession,
  );
  if (session.signedIn && (owner === undefined || owner === UNVERIFIED_OWNER || session.owner === owner)) {
    const second = await send();
    if (await isSessionChanged(second)) throw new SessionChangedError();
    return second;
  }
  if (changed || session.signedIn) throw new SessionChangedError();
  return first;
}

/** `renew` shared by every caller while one runs: a play and a course run that both find the session ended renew once. */
export function sharedRenewal(renew: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | undefined;
  return () => (running ??= renew().finally(() => (running = undefined)));
}

/** Runs the silent sign-in in a hidden frame; settles once the frame has loaded, or gives up after a while. */
function renewInFrame(): Promise<void> {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.hidden = true;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      frame.remove();
      resolve();
    };
    // The frame loads once, after the redirects through Accounts; a provider that never answers gives up instead.
    const timer = setTimeout(finish, RENEW_TIMEOUT_MS);
    frame.addEventListener('load', finish);
    frame.src = RENEW_PATH;
    document.body.append(frame);
  });
}

/** The renewal the player uses: one hidden frame at a time. */
export const renewSession: () => Promise<void> = sharedRenewal(renewInFrame);

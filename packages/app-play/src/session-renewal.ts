/**
 * Keeping the player signed in while it stays open. A service session ends after at most ten minutes and has no
 * refresh token (docs/services.md section 3); a page load signs in again on its own, but the player is one page that
 * stays open across many plays. So before it sends a play, a session that has ended is renewed in a hidden frame,
 * which signs in through Accounts without a prompt and lands on `/session-renewed`, as the Registry does.
 */

/** Where the frame lands once the silent sign-in has run, whether it worked or not (worker-play). */
export const SESSION_RENEWED_PATH = '/session-renewed';
/** Where the frame starts: the silent sign-in, coming back to {@link SESSION_RENEWED_PATH}. */
export const RENEW_PATH = `/api/auth/sign-in?automatic=1&returnTo=${encodeURIComponent(SESSION_RENEWED_PATH)}`;
/** `SILENT_SIGN_IN_HEADER` of `@be-music/service-auth-client`: a silent sign-in would succeed. */
export const SILENT_SIGN_IN_HEADER = 'be-music-sign-in';
const RENEW_TIMEOUT_MS = 20_000;

/** What `GET /api/auth/get-session` says: a session, or none and whether a silent sign-in would bring one. */
export async function readSession(doFetch: typeof fetch): Promise<{ signedIn: boolean; renewable: boolean }> {
  const response = await doFetch('/api/auth/get-session', { credentials: 'same-origin', cache: 'no-store' });
  const signedIn = response.ok && (await response.json().catch(() => null)) !== null;
  return { signedIn, renewable: !signedIn && response.headers.get(SILENT_SIGN_IN_HEADER) === 'available' };
}

/**
 * Whether the player has a session, renewing it with `renew` when it has ended and someone is still signed in to
 * Accounts.
 */
export async function ensureSession(doFetch: typeof fetch, renew: () => Promise<void>): Promise<boolean> {
  const first = await readSession(doFetch);
  if (first.signedIn || !first.renewable) return first.signedIn;
  await renew().catch(() => undefined);
  return (await readSession(doFetch)).signedIn;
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

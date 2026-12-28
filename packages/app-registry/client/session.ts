/**
 * Keeping a long upload signed in. A session ends after at most ten minutes and has no refresh token
 * (docs/services.md section 3); a page navigation signs the author in again on its own, but a `fetch` cannot follow
 * that redirect. So a request refused with 401 renews the session in a hidden frame, which signs in through Accounts
 * without a prompt and lands on `/session-renewed`, and is then sent once more.
 */

/** Where the frame starts: the silent sign-in, coming back to the page that may be framed. */
export const RENEW_PATH = `/api/auth/sign-in?automatic=1&returnTo=${encodeURIComponent('/session-renewed')}`;
/** Where the author signs in again by hand, in another tab, when the silent sign-in did not work. */
export const SIGN_IN_AGAIN_PATH = `/api/auth/sign-in?returnTo=${encodeURIComponent('/session-renewed')}`;
const RENEW_TIMEOUT_MS = 20_000;

/** `renew` shared by every caller while one runs: concurrent uploads that all hit 401 renew the session once. */
export function sharedRenewal(renew: () => Promise<boolean>): () => Promise<boolean> {
  let running: Promise<boolean> | undefined;
  return () => (running ??= renew().finally(() => (running = undefined)));
}

/** `send`, and once more after a renewed session if the first answer was 401. */
export async function sendWithRenewal(send: () => Promise<Response>, renew: () => Promise<boolean>): Promise<Response> {
  const response = await send();
  if (response.status !== 401 || !(await renew().catch(() => false))) return response;
  return send();
}

/** How long a session must still last for a form to post on it: the post itself has to arrive in time. */
export const SESSION_MARGIN_MS = 60_000;

/**
 * When the Registry's session ends, in epoch milliseconds: `null` without a session, `undefined` when the Registry
 * could not say.
 */
export async function sessionExpiry(): Promise<number | null | undefined> {
  try {
    const response = await fetch('/api/auth/get-session', { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) return undefined;
    const body = (await response.json()) as { session?: { expiresAt?: unknown } } | null;
    if (body === null) return null;
    const expiresAt = typeof body.session?.expiresAt === 'string' ? Date.parse(body.session.expiresAt) : Number.NaN;
    return Number.isNaN(expiresAt) ? undefined : expiresAt;
  } catch {
    return undefined;
  }
}

/**
 * Whether a form may post now: the session lasts past `margin`, or it was renewed. A session the Registry could not
 * report lets the post through, so the Registry itself answers it.
 */
export async function ensureSession(
  expiry: () => Promise<number | null | undefined>,
  renew: () => Promise<boolean>,
  now: number,
  margin = SESSION_MARGIN_MS,
): Promise<boolean> {
  const ends = await expiry();
  if (ends === undefined || (ends !== null && ends - now > margin)) return true;
  return renew().catch(() => false);
}

/** Whether the Registry has a session now. */
async function signedIn(): Promise<boolean> {
  return typeof (await sessionExpiry()) === 'number';
}

/** Renews the session in a hidden frame; true when the Registry has a session afterwards. */
export function renewInFrame(): Promise<boolean> {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.hidden = true;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      frame.remove();
      void signedIn().then(resolve);
    };
    // The frame loads once, after the redirects through Accounts; a provider that never answers gives up instead.
    const timer = setTimeout(finish, RENEW_TIMEOUT_MS);
    frame.addEventListener('load', finish);
    frame.src = RENEW_PATH;
    document.body.append(frame);
  });
}

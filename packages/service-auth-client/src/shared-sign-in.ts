/**
 * The sign-in state Accounts and the services share across the site (docs/adr/0050-shared-sign-in-state.md).
 *
 * Every service keeps a host-only session of its own, so signing in or out on one host used to leave the others as
 * they were. One cookie on the site's domain now carries the state: Accounts writes a fingerprint of its session
 * when someone signs in, and any host writes `signed-out` when someone signs out. A service session remembers the
 * fingerprint it was made under and stops counting once the cookie says something else.
 *
 * The cookie holds no credential: a fingerprint is a hash of the Accounts session cookie, and a forged value can
 * only make a service drop its session or try a silent sign-in.
 */

/** The value a host writes when someone signs out; every session made before it stops counting. */
export const SIGNED_OUT = 'signed-out';
const FINGERPRINT = /^s\.[\w-]{22}$/;
/** Long enough to outlive any session; browsers cap it at 400 days. */
const MAX_AGE = 400 * 24 * 60 * 60;

/** What the shared cookie says: someone signed in (`fingerprint`), signed out, or nothing yet. */
export type SharedSignIn = { state: 'signed-in'; fingerprint: string } | { state: 'signed-out' } | undefined;

/**
 * The shared cookie's name for a site domain. Each domain has its own, because the production site's cookie also
 * reaches the preview hosts under it.
 */
export function sharedSignInCookieName(domain: string): string {
  return `__Secure-be-music.signed-in.${domain}`;
}

/** Whether `domain` is a bare domain name the shared cookie can be scoped to. */
export function isSharedSignInDomain(domain: string): boolean {
  return /^(?=.{1,253}$)(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/.test(domain);
}

/** Read the shared cookie for `domain` from a `Cookie` header. An unknown value counts as nothing yet. */
export function readSharedSignIn(cookieHeader: string | null, domain: string | undefined): SharedSignIn {
  if (!domain) return undefined;
  const name = `${sharedSignInCookieName(domain)}=`;
  const value = (cookieHeader ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(name))
    ?.slice(name.length);
  if (value === SIGNED_OUT) return { state: 'signed-out' };
  if (value !== undefined && FINGERPRINT.test(value)) return { state: 'signed-in', fingerprint: value };
  return undefined;
}

/** A `Set-Cookie` value that writes `value` (a fingerprint or `SIGNED_OUT`) to the shared cookie of `domain`. */
export function sharedSignInSetCookie(domain: string, value: string): string {
  return `${sharedSignInCookieName(domain)}=${value}; Domain=${domain}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE}`;
}

/** The fingerprint of an Accounts session cookie's value: the first 128 bits of its SHA-256, base64url. */
export async function sharedSignInFingerprint(sessionCookie: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sessionCookie)));
  const encoded = btoa(String.fromCharCode(...digest.subarray(0, 16)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
  return `s.${encoded}`;
}

/**
 * Accounts' cookies are host-only: every name carries the `__Host-` prefix, so no subdomain of the site can overwrite
 * one (docs/adr/0048-user-content-subdomain.md). Better Auth has no setting for the prefix, only for `__Secure-`, so
 * the prefix is part of the cookie prefix here and Better Auth's own is off.
 */
const HOST_PREFIX = '__Host-';
const COOKIE_PREFIX = 'be-music-accounts';

/**
 * Better Auth's `advanced` cookie options for an issuer at `origin`. Over HTTPS every cookie is `__Host-` prefixed and
 * `Secure`; a plain-HTTP origin (a local run) cannot set either, so its cookies keep the bare prefix.
 */
export function accountsCookieOptions(origin: string): {
  cookiePrefix: string;
  useSecureCookies: false;
  defaultCookieAttributes: { secure: boolean };
} {
  const secure = origin.startsWith('https://');
  return {
    cookiePrefix: secure ? `${HOST_PREFIX}${COOKIE_PREFIX}` : COOKIE_PREFIX,
    useSecureCookies: false,
    defaultCookieAttributes: { secure },
  };
}

/**
 * One `Set-Cookie` value with what a `__Host-` cookie needs: `Path=/` and no `Domain`. A browser drops a `__Host-`
 * cookie without them, and a Better Auth plugin may scope one to a path (the OIDC logout confirmation). Other cookies
 * pass unchanged.
 */
export function hostOnlySetCookie(setCookie: string): string {
  if (!setCookie.trimStart().startsWith(HOST_PREFIX)) return setCookie;
  const [pair, ...attributes] = setCookie.split(';');
  const kept = attributes.filter((attribute) => !/^\s*(?:path|domain)\s*(?:=|$)/i.test(attribute));
  return [pair, ' Path=/', ...kept].join(';');
}

/** `response` with every `__Host-` cookie it sets made valid (`hostOnlySetCookie`). */
export function withHostOnlyCookies(response: Response): Response {
  const cookies = response.headers.getSetCookie();
  if (cookies.every((cookie) => hostOnlySetCookie(cookie) === cookie)) return response;
  const headers = new Headers(response.headers);
  headers.delete('set-cookie');
  for (const cookie of cookies) headers.append('set-cookie', hostOnlySetCookie(cookie));
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

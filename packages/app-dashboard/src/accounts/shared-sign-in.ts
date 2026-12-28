import {
  readSharedSignIn,
  SIGNED_OUT,
  sharedSignInFingerprint,
  sharedSignInSetCookie,
} from '@be-music/service-auth-client/shared-sign-in';
import type { Env } from './auth.ts';
import { accountsCookieOptions, hostOnlySetCookie } from './cookies.ts';

/** The value of cookie `name` in a `Cookie` header. */
function cookieIn(header: string | null, name: string): string | undefined {
  const prefix = `${name}=`;
  return (header ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}

/** What `response` does to cookie `name`: sets it to a value, clears it, or leaves it. */
function setCookieOf(response: Response, name: string): { value: string } | 'cleared' | undefined {
  const prefix = `${name}=`;
  const found = response.headers
    .getSetCookie()
    .filter((cookie) => cookie.startsWith(prefix))
    .at(-1);
  if (found === undefined) return undefined;
  const value = found.slice(prefix.length).split(';')[0]!;
  return value === '' || /;\s*max-age=0\s*(?:;|$)/i.test(found) ? 'cleared' : { value };
}

/**
 * Run `handle` with Accounts' side of the shared sign-in state (docs/adr/0050-shared-sign-in-state.md):
 *
 * - When another host signed out, end the Accounts session first, so no page or silent sign-in sees it again.
 * - Afterwards, write the fingerprint of the Accounts session to the shared cookie, or `signed-out` when there is
 *   none, so the services follow a sign-in or sign-out made here.
 *
 * Without `SHARED_SIGN_IN_DOMAIN` it only runs `handle`.
 */
export async function withSharedSignIn(
  request: Request,
  env: Env,
  handle: (request: Request) => Promise<Response>,
  endSession: (request: Request) => Promise<Response>,
): Promise<Response> {
  const domain = env.SHARED_SIGN_IN_DOMAIN;
  if (!domain) return handle(request);
  const prefix = accountsCookieOptions(env.AUTH_ORIGIN).cookiePrefix;
  const sessionCookie = `${prefix}.session_token`;
  const shared = readSharedSignIn(request.headers.get('cookie'), domain);
  let session = cookieIn(request.headers.get('cookie'), sessionCookie);
  const added: string[] = [];
  let ended: string[] = [];
  if (shared?.state === 'signed-out' && session !== undefined) {
    ended = (await endSession(request)).headers.getSetCookie().map(hostOnlySetCookie);
    // The rest of the request runs as signed out: without the Accounts session's cookies.
    const headers = new Headers(request.headers);
    const kept = (request.headers.get('cookie') ?? '')
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part !== '' && !part.startsWith(`${prefix}.session_`));
    headers.set('cookie', kept.join('; '));
    request = new Request(request, { headers });
    session = undefined;
  }
  const response = await handle(request);
  const change = setCookieOf(response, sessionCookie);
  if (change === 'cleared') session = undefined;
  else if (change !== undefined) session = change.value;
  const wanted =
    session !== undefined
      ? await sharedSignInFingerprint(session)
      : shared?.state === 'signed-in' || ended.length > 0
        ? SIGNED_OUT
        : undefined;
  const current =
    shared?.state === 'signed-in' ? shared.fingerprint : shared?.state === 'signed-out' ? SIGNED_OUT : undefined;
  if (wanted !== undefined && wanted !== current) added.push(sharedSignInSetCookie(domain, wanted));
  // A request that both ends the old session and signs in again keeps the new session's cookies.
  added.push(...ended.filter((cookie) => setCookieOf(response, cookie.split('=', 1)[0]!) === undefined));
  if (added.length === 0) return response;
  const result = new Response(response.body, response);
  for (const cookie of added) result.headers.append('set-cookie', cookie);
  return result;
}

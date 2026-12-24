import { CHOOSE_ACCOUNT_PARAM } from '@be-music/service-auth-client/social-sign-in';
import { eq } from 'drizzle-orm';
import type { createAuth } from './auth.ts';
import type { Database } from './db/client.ts';
import { onAccountKept } from './profiles.ts';
import { session as sessionTable, user } from './schema.ts';

export const AUTHORIZE_PATH = '/api/auth/oauth2/authorize';
const REGISTRATION_OPTIONS_PATH = '/api/auth/passkey/generate-register-options';
const REGISTRATION_PATH = '/api/auth/passkey/verify-registration';
const PROVIDER_CALLBACK_PREFIX = '/api/auth/callback/';

/** `request` without its cookies, so Better Auth answers it as signed out. The browser keeps them. */
function withoutCookies(request: Request): Request {
  const headers = new Headers(request.headers);
  headers.delete('cookie');
  return new Request(request, { headers });
}

/**
 * Run a Better Auth request (`handle`) with what a guest's session needs around it; any other session passes through:
 *
 * - An authorization request that asks to choose an account (`CHOOSE_ACCOUNT_PARAM`) shows the sign-in page, instead of
 *   returning to the app as the same guest.
 * - Registering a passkey needs a session younger than a day. A guest has nothing to sign in again with, so its session
 *   counts as new.
 * - Once a passkey, Google or Discord keeps the account, its session is replaced, so every service reads the account
 *   again instead of showing the guest until its own session ends.
 */
export async function withGuestSession(
  request: Request,
  auth: ReturnType<typeof createAuth>,
  db: Database,
  handle: (request: Request) => Promise<Response>,
): Promise<Response> {
  const { pathname, searchParams } = new URL(request.url);
  const choosing = pathname === AUTHORIZE_PATH && searchParams.has(CHOOSE_ACCOUNT_PARAM);
  const registering = pathname === REGISTRATION_PATH;
  const returning = pathname.startsWith(PROVIDER_CALLBACK_PREFIX);
  if (!choosing && !registering && !returning && pathname !== REGISTRATION_OPTIONS_PATH) return handle(request);
  const guest = await auth.api.getSession({ headers: request.headers, query: { disableRefresh: true } });
  if (guest?.user.isAnonymous !== true) return handle(request);
  if (choosing) return handle(withoutCookies(request));
  if (!returning)
    await db.update(sessionTable).set({ createdAt: new Date() }).where(eq(sessionTable.id, guest.session.id));

  const response = await handle(request);
  if (registering && response.ok) {
    await db.update(user).set({ isAnonymous: false }).where(eq(user.id, guest.user.id));
    await onAccountKept(db, guest.user.id);
  } else if (returning) {
    // Linking a provider keeps the guest's account (`databaseHooks`). Signing in to another account removes it.
    const account = await db.query.user.findFirst({
      where: eq(user.id, guest.user.id),
      columns: { isAnonymous: true },
    });
    if (account === undefined || account.isAnonymous === true) return response;
  } else return response;

  const reissued = await auth.api.reissueSession({ headers: request.headers, asResponse: true });
  const result = new Response(response.body, response);
  for (const cookie of reissued.headers.getSetCookie()) result.headers.append('set-cookie', cookie);
  return result;
}

import { createAuthEndpoint, getSessionFromCtx } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';

/**
 * A Better Auth plugin with one server-only endpoint, `auth.api.reissueSession`: it replaces the session of the request
 * with a new one for the same user. The shared sign-in cookie names the Accounts session by its fingerprint
 * (docs/adr/0050-shared-sign-in-state.md), so a service whose session still says what the account used to be signs in
 * again. No HTTP route reaches it.
 */
export function sessionReissue() {
  return {
    id: 'be-music-session-reissue',
    endpoints: {
      reissueSession: createAuthEndpoint.serverOnly({ method: 'POST', requireHeaders: true }, async (ctx) => {
        const current = await getSessionFromCtx(ctx, { disableRefresh: true });
        if (!current) return ctx.json({ reissued: false });
        const session = await ctx.context.internalAdapter.createSession(current.user.id);
        await setSessionCookie(ctx, { session, user: current.user });
        await ctx.context.internalAdapter.deleteSession(current.session.token);
        return ctx.json({ reissued: true });
      }),
    },
  };
}

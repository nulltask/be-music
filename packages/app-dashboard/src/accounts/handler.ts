import { oauthProviderAuthServerMetadata, oauthProviderOpenIdConfigMetadata } from '@better-auth/oauth-provider';
import { eq } from 'drizzle-orm';
import { createAuth, provisionClients, type Env } from './auth.ts';
import { withHostOnlyCookies } from './cookies.ts';
import { AUTHORIZE_PATH, withGuestSession } from './guest-requests.ts';
import { isLocale, localeFromCookie, localeSetCookie, resolveLocale } from '@be-music/service-web-theme';
import { accountNotice, renderAccountPage, renderWelcomePage } from './page.ts';
import { CLIENT_JS } from './client.generated.ts';
import { avatarURL } from './avatars.ts';
import { profileHTTP } from './profile-http.ts';
import { createProfile, handleChangeOf, needsOnboarding, welcomeNextPath } from './profiles.ts';
import { openDatabase } from './db/client.ts';
import { account, passkey, profile } from './schema.ts';

/** A redirect that is never cached. */
function redirect(location: string, status: 301 | 302 = 302): Response {
  return new Response(null, { status, headers: { location, 'cache-control': 'no-store' } });
}

/**
 * The authorization response, for a service's hidden frame to follow. Be-Music Play is cross-origin isolated, and a
 * browser applies the page's embedder policy to every redirect a frame in it follows: without this header Chromium
 * blocks the silent sign-in, and a player open for longer than its session cannot renew it. `same-site` lets the
 * services' hosts through and no other site.
 */
function withFrameableRedirect(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('cross-origin-resource-policy', 'same-site');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** Accounts routes on the Dashboard host: Better Auth, OIDC metadata, profiles, avatars and the account pages. */
export async function handleAccounts(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  // The sign-in page's former address. The query may be a signed OIDC request, so it is passed on as it came.
  if (url.pathname === '/login' && request.method === 'GET') return redirect(`/sign-in${url.search}`, 301);
  const profileResponse = await profileHTTP(request, env);
  if (profileResponse) return profileResponse;
  await provisionClients(env);
  const auth = createAuth(env);
  if (
    url.pathname === '/.well-known/openid-configuration' ||
    url.pathname === '/api/auth/.well-known/openid-configuration'
  )
    return oauthProviderOpenIdConfigMetadata(auth)(request);
  if (url.pathname === '/.well-known/oauth-authorization-server/api/auth')
    return oauthProviderAuthServerMetadata(auth)(request);
  if (url.pathname.startsWith('/api/auth/')) {
    const response = withHostOnlyCookies(
      await withGuestSession(request, auth, openDatabase(env.DB), (request) => auth.handler(request)),
    );
    return url.pathname === AUTHORIZE_PATH ? withFrameableRedirect(response) : response;
  }
  if (url.pathname === '/assets/client.js' && request.method === 'GET')
    return new Response(CLIENT_JS, { headers: { 'content-type': 'text/javascript', 'cache-control': 'no-cache' } });
  if (['/sign-in', '/sign-up', '/account', '/welcome'].includes(url.pathname) && request.method === 'GET') {
    const session = await auth.api.getSession({ headers: request.headers });
    if (session && url.pathname === '/sign-up') return redirect('/account');
    let current;
    let handleChange;
    let linkedDiscord = false;
    let linkedGoogle = false;
    let passkeyCount = 0;
    if (session) {
      const db = openDatabase(env.DB);
      await createProfile(db, session.user.id, session.user.isAnonymous === true);
      current = await db.query.profile.findFirst({ where: eq(profile.userId, session.user.id) });
      handleChange = await handleChangeOf(db, session.user.id);
      const providers = await db
        .select({ providerId: account.providerId })
        .from(account)
        .where(eq(account.userId, session.user.id));
      linkedDiscord = providers.some((row) => row.providerId === 'discord');
      linkedGoogle = providers.some((row) => row.providerId === 'google');
      // A new account is welcomed before its account page (docs/services.md, "Welcome after sign-up").
      if (url.pathname === '/account') {
        if (await needsOnboarding(db, session.user.id))
          return redirect(`/welcome?next=${encodeURIComponent('/account')}`);
        passkeyCount = await db.$count(passkey, eq(passkey.userId, session.user.id));
      }
    } else if (url.pathname === '/welcome') return redirect('/sign-in');
    const locale = resolveLocale({
      query: url.searchParams.get('lang') ?? undefined,
      cookie: localeFromCookie(request.headers.get('cookie')),
      acceptLanguage: request.headers.get('accept-language') ?? undefined,
    });
    const chosen = url.searchParams.get('lang');
    const common = {
      buildInfo: env.BUILD_TIMESTAMP
        ? { builtAt: env.BUILD_TIMESTAMP, revision: env.BUILD_REVISION ?? 'unknown' }
        : undefined,
      showDonateLink: env.SHOW_DONATE_LINK === 'true',
      anonymous: session?.user.isAnonymous === true,
      name: current?.displayName ?? session?.user.name ?? '',
      profile: current
        ? {
            handle: current.handle,
            displayName: current.displayName,
            avatarURL: avatarURL(current.handle, current.avatarKey),
            customAvatar: current.avatarKey !== null,
            handleChange,
          }
        : undefined,
      locale,
      requestURL: request.url,
      discord: !!env.DISCORD_CLIENT_ID && !!env.DISCORD_CLIENT_SECRET,
      google: !!env.GOOGLE_CLIENT_ID && !!env.GOOGLE_CLIENT_SECRET,
      linkedDiscord,
      linkedGoogle,
      notice: accountNotice(url.searchParams.get('error'), locale),
      apps: { dashboard: '/dashboard', ...(JSON.parse(env.OIDC_CLIENTS) as Record<string, string>) },
    };
    const body =
      url.pathname === '/welcome'
        ? renderWelcomePage({
            ...common,
            next: welcomeNextPath(url.searchParams.get('next')),
            continuing: url.searchParams.has('oauth_query'),
            returnClient: new URLSearchParams(url.searchParams.get('oauth_query') ?? '').get('client_id') ?? undefined,
            step: ['finish', 'keep'].includes(url.searchParams.get('step') ?? '') ? 'finish' : 'profile',
          })
        : renderAccountPage({
            ...common,
            passkeyCount,
            signedIn: !!session,
            login: url.pathname !== '/account',
            register: url.pathname === '/sign-up',
          });
    return new Response(body, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'private, no-store',
        vary: 'cookie, accept-language',
        ...(isLocale(chosen) ? { 'set-cookie': localeSetCookie(chosen, url.protocol === 'https:') } : {}),
        'content-security-policy':
          "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        // Not `no-referrer`: under it a browser sends `Origin: null` with the page's own forms, and the Dashboard's
        // sign-out form (`/sign-out`) refuses them. `same-origin` still keeps the URL from every other site.
        'referrer-policy': 'same-origin',
        'x-content-type-options': 'nosniff',
      },
    });
  }
  return new Response('Not Found', { status: 404 });
}

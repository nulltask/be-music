/// <reference types="@cloudflare/workers-types" />
import { loggableError } from '@be-music/service-auth-client/error-log';
import {
  isLocale,
  localeFromCookie,
  localeSetCookie,
  resolveLocale,
  SERVICE_CSS,
  SERVICE_STYLESHEET_HEADERS,
  SERVICE_STYLESHEET_PATH,
} from '@be-music/service-web-theme';
import { createAuth, provisionClients, type Env as AccountsEnv } from './accounts/auth.ts';
import { withSharedSignIn } from './accounts/shared-sign-in.ts';
import { handleAccounts } from './accounts/handler.ts';
import { publicProfile } from './accounts/profile-http.ts';
import { createProfile, needsOnboarding } from './accounts/profiles.ts';
import { openDatabase } from './accounts/db/client.ts';
import { DASHBOARD_JS } from './dashboard-client.generated.ts';
import { imageResponse } from './images.ts';
import { INTRODUCTION_JS } from './introduction-client.generated.ts';
import { renderIntroduction } from './introduction.ts';
import { registryLink, renderDashboard, type DashboardAccount } from './page.ts';

/**
 * The Dashboard Worker (docs/services.md, ADR 0039). It is also the Accounts service: Better Auth and the OIDC provider
 * run on this host, so the Dashboard reads the Accounts session directly instead of signing in as an OIDC client.
 */
export interface Env extends AccountsEnv {
  PLAY_ORIGIN: string;
  SCOREBOARD_ORIGIN: string;
  DONATE_ORIGIN: string;
  /** The Registry, whose summary the page's script reads (docs/registry-spec.md section 3.1). */
  REGISTRY_ORIGIN?: string;
}

/** The Registry's origin: configured, or next to this host (`registry.be-music.app` beside `be-music.app`). */
export function registryOrigin(env: Pick<Env, 'REGISTRY_ORIGIN'>, hostname: string): string {
  if (env.REGISTRY_ORIGIN) return `${new URL(env.REGISTRY_ORIGIN).origin}/`;
  return registryLink(hostname);
}

/** The signed-in reader as the pages show them, with the account's `sub`. Creates the profile of a new account. */
async function readAccount(
  request: Request,
  env: Env,
): Promise<{ id: string; account: DashboardAccount; onboarding: boolean } | undefined> {
  const session = await createAuth(env).api.getSession({ headers: request.headers });
  if (!session) return undefined;
  const { id, isAnonymous } = session.user;
  const db = openDatabase(env.DB);
  await createProfile(db, id, isAnonymous === true);
  const onboarding = await needsOnboarding(db, id);
  const profile = await publicProfile(env, id);
  if (!profile) throw new Error('Profile unavailable');
  return {
    id,
    account: {
      handle: profile.handle,
      displayName: profile.displayName,
      anonymous: isAnonymous === true,
      avatarURL: profile.avatarURL,
    },
    onboarding,
  };
}

/** What both pages take from the request and the deployment. */
function pageInput(request: Request, env: Env) {
  const url = new URL(request.url);
  const chosen = url.searchParams.get('lang');
  return {
    buildInfo: env.BUILD_TIMESTAMP
      ? { builtAt: env.BUILD_TIMESTAMP, revision: env.BUILD_REVISION ?? 'unknown' }
      : undefined,
    showDonateLink: env.SHOW_DONATE_LINK === 'true',
    locale: resolveLocale({
      query: chosen ?? undefined,
      cookie: localeFromCookie(request.headers.get('cookie')),
      acceptLanguage: request.headers.get('accept-language') ?? undefined,
    }),
    requestURL: request.url,
    links: {
      play: env.PLAY_ORIGIN,
      scoreboard: env.SCOREBOARD_ORIGIN,
      donate: env.DONATE_ORIGIN,
      registry: registryOrigin(env, url.hostname),
    },
  };
}

/** An HTML page of this host. `policy` adds what the page needs to the content security policy. */
function pageResponse(request: Request, body: string, policy = ''): Response {
  const url = new URL(request.url);
  const chosen = url.searchParams.get('lang');
  return new Response(body, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'private, no-store',
      vary: 'cookie, accept-language',
      ...(isLocale(chosen) ? { 'set-cookie': localeSetCookie(chosen, url.protocol === 'https:') } : {}),
      'content-security-policy': `default-src 'none'; ${policy}style-src 'self' 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
    },
  });
}

/**
 * The top page: what Be-Music is, for everyone. A profile that cannot be read only leaves the account out of its header.
 */
async function introduction(request: Request, env: Env): Promise<Response> {
  const reader = await readAccount(request, env).catch((error: unknown) => {
    console.error(loggableError(error));
    return undefined;
  });
  return pageResponse(
    request,
    renderIntroduction({
      ...pageInput(request, env),
      account: reader?.account,
      userAgent: request.headers.get('user-agent') ?? '',
    }),
    `script-src 'self'; `,
  );
}

async function dashboard(request: Request, env: Env): Promise<Response> {
  let reader: Awaited<ReturnType<typeof readAccount>>;
  try {
    reader = await readAccount(request, env);
  } catch (error) {
    console.error(loggableError(error));
    return new Response('Account profile temporarily unavailable', {
      status: 503,
      headers: { 'cache-control': 'no-store', 'retry-after': '30' },
    });
  }
  // A new account is welcomed first, then comes back here.
  if (reader?.onboarding === true)
    return new Response(null, {
      status: 302,
      headers: { location: '/welcome?next=%2Fdashboard', 'cache-control': 'no-store' },
    });
  const input = pageInput(request, env);
  const connect = [input.links.registry, input.links.scoreboard].map((link) => new URL(link).origin).join(' ');
  return pageResponse(
    request,
    renderDashboard({
      ...input,
      hostname: new URL(request.url).hostname,
      account: reader?.account,
      providers: {
        google: !!env.GOOGLE_CLIENT_ID && !!env.GOOGLE_CLIENT_SECRET,
        discord: !!env.DISCORD_CLIENT_ID && !!env.DISCORD_CLIENT_SECRET,
      },
      ...(reader === undefined ? {} : { accountId: reader.id }),
    }),
    `script-src 'self'; connect-src ${connect}; `,
  );
}

/** End the Accounts session `request` carries through Better Auth; the response clears its cookies. */
function endAccountsSession(request: Request, env: Env): Promise<Response> {
  return createAuth(env).handler(
    new Request(new URL('/api/auth/sign-out', env.AUTH_ORIGIN), {
      method: 'POST',
      headers: { cookie: request.headers.get('cookie') ?? '', origin: env.AUTH_ORIGIN },
    }),
  );
}

/** The sign-out form of this host's pages: ends the Accounts session through Better Auth and returns to the top page. */
async function signOut(request: Request, env: Env): Promise<Response> {
  if (request.headers.get('origin') !== env.AUTH_ORIGIN) return new Response('Invalid origin', { status: 403 });
  const response = await endAccountsSession(request, env);
  const headers = new Headers({ location: '/', 'cache-control': 'no-store' });
  for (const cookie of response.headers.getSetCookie()) headers.append('set-cookie', cookie);
  return new Response(null, { status: 303, headers });
}

/** The pages and files this host serves itself; undefined for any other path. */
async function page(request: Request, env: Env): Promise<Response | undefined> {
  const { pathname } = new URL(request.url);
  if (pathname === '/') {
    await provisionClients(env);
    return introduction(request, env);
  }
  if (pathname === '/dashboard') {
    await provisionClients(env);
    return dashboard(request, env);
  }
  // The stylesheet of the Dashboard's and Accounts' pages, named after its content hash.
  if (pathname === SERVICE_STYLESHEET_PATH) return new Response(SERVICE_CSS, { headers: SERVICE_STYLESHEET_HEADERS });
  if (pathname === '/assets/dashboard.js') {
    return new Response(DASHBOARD_JS, {
      headers: { 'content-type': 'text/javascript', 'cache-control': 'no-cache' },
    });
  }
  if (pathname === '/assets/introduction.js') {
    return new Response(INTRODUCTION_JS, {
      headers: { 'content-type': 'text/javascript', 'cache-control': 'no-cache' },
    });
  }
  return imageResponse(pathname);
}

/** The Dashboard host's routes: the introduction of Be-Music, the Dashboard, then Accounts. */
async function route(request: Request, env: Env): Promise<Response> {
  if (request.method === 'GET' || request.method === 'HEAD') {
    const response = await page(request, env);
    // HEAD answers as GET does, without the body.
    if (response !== undefined) return request.method === 'HEAD' ? new Response(null, response) : response;
  }
  if (new URL(request.url).pathname === '/sign-out' && request.method === 'POST') return signOut(request, env);
  return handleAccounts(request, env);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).origin !== env.AUTH_ORIGIN) return new Response('Unknown origin', { status: 400 });
    // Sign-ins and sign-outs here reach the services, and a sign-out on a service ends the session here.
    try {
      return await withSharedSignIn(
        request,
        env,
        (request) => route(request, env),
        (request) => endAccountsSession(request, env),
      );
    } catch (error) {
      // Cloudflare reports what is thrown here, and a failed query would name the session or the address it was for.
      throw loggableError(error);
    }
  },
} satisfies ExportedHandler<Env>;

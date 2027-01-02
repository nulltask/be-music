import { Hono, type MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { loggableError } from '@be-music/service-auth-client/error-log';
import { claimAccount } from './accounts.ts';
import { mountPublicReads, PUBLIC_API_PATH } from './api/public.ts';
import { createV0API } from './api/v0.ts';
import { createAuth, oidcAuth } from './auth.ts';
import { bmsSearchLookup, type ChartsetLookup } from './chartsets/refresh.ts';
import { openDatabase, type Database } from './db/client.ts';
import type { Env } from './env.ts';
import { serverTiming } from './http/server-timing.ts';
import type { DrawLinkCard } from '@be-music/service-link-preview';
import { mountPages } from './pages/routes.ts';
import type { Viewer } from './pages/viewer.ts';

interface Variables {
  db: Database;
  userId: string | undefined;
  /** The signed-in Account's Accounts `sub` and whether it is a guest, with OIDC sessions only (src/library.ts). */
  account: { sub: string; anonymous: boolean } | undefined;
  /** The signed-in player on the pages (src/pages/viewer.ts); null when signed out. */
  viewer: Viewer | null;
  /** On the pages, whether `viewer` is null because Accounts could not confirm the sign-in the request brings. */
  accountsUnavailable: boolean | undefined;
}

export type AppEnv = { Bindings: Env; Variables: Variables };

/** The Scoreboard API (docs/scoreboard.md section 8). */
export function createApp(
  options: {
    now?: () => number;
    newId?: () => string;
    chartsetLookup?: ChartsetLookup;
    /** Draws the pages' link-preview pictures; the site's card stands in without it. */
    drawLinkCard?: DrawLinkCard;
  } = {},
) {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? (() => crypto.randomUUID());
  const chartsetLookup = options.chartsetLookup ?? bmsSearchLookup();

  const app = new Hono<AppEnv>();

  // Hono's own answer, except that a failed query is logged without its parameters.
  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse();
    console.error(loggableError(error));
    return c.text('Internal Server Error', 500);
  });

  // Every response says how long it took and how much of that the database did.
  app.use('*', serverTiming<AppEnv>());

  const publicAPI: MiddlewareHandler<AppEnv> = async (c, next) => {
    if (c.env.ENABLE_PUBLIC_API !== 'true') return c.json({ error: 'not-found' }, 404);
    await next();
  };
  app.use(PUBLIC_API_PATH + '/*', publicAPI);
  app.use('/api/v0/openapi.json', publicAPI);
  app.use('/api-reference', publicAPI);
  mountPublicReads(app);

  app.use('*', async (c, next) => {
    if (c.env.AUTH_ISSUER && !c.req.path.startsWith('/api/')) {
      const response = await oidcAuth(c.req.raw, c.env);
      if (response) return response;
    }
    await next();
  });

  app.on(['GET', 'POST'], '/api/auth/*', async (c) => {
    if (c.env.AUTH_ISSUER) return (await oidcAuth(c.req.raw, c.env)) ?? c.json({ error: 'not-found' }, 404);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(c.req.url).hostname))
      return c.json({ error: 'oidc-not-configured' }, 503);
    const auth = createAuth(c.env, new URL(c.req.url).origin);
    const response = await auth.handler(c.req.raw);
    // A registered passkey is a way back into the account, so it stops being a guest (docs/scoreboard.md section 3).
    if (c.req.path === '/api/auth/passkey/verify-registration' && response.ok) {
      const session = await auth.api.getSession({ headers: c.req.raw.headers });
      if (session !== null) await claimAccount(openDatabase(c.env.DB), session.user.id);
    }
    return response;
  });

  app.use('/api/v0/*', async (c, next) => {
    if (
      c.env.AUTH_ISSUER &&
      !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) &&
      !c.req.header('authorization') &&
      c.req.header('origin') !== c.env.PUBLIC_ORIGIN
    )
      return c.json({ error: 'invalid-origin' }, 403);
    await next();
  });

  app.route('/api/v0', createV0API({ now, newId, chartsetLookup }));

  // Anything else under `/api`, an unknown version included, answers in JSON like the API does.
  app.all('/api/*', (c) => c.json({ error: 'not-found' }, 404));

  mountPages(app, options.drawLinkCard);

  return app;
}

export type AppType = ReturnType<typeof createApp>;

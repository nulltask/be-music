import {
  isLocale,
  localeSetCookie,
  percentDecoded,
  SERVICE_CSS,
  SERVICE_STYLESHEET_HEADERS,
  SERVICE_STYLESHEET_PATH,
} from '@be-music/service-web-theme';
import { Hono } from 'hono';
import { mountPublicReadDocs, publicReadCORS } from './api/public-read.ts';
import { createV0API } from './api/v0.ts';
import { authenticateRequest, fetchAccountProfile, oidcRoutes } from './auth.ts';
import type { AppContext, AppEnv, RegistryDependencies } from './context.ts';
import { openDatabase } from './db/client.ts';
import { Problem, problemResponse } from './http/problem.ts';
import { createPages, problemPage } from './pages/routes.ts';
import { servePreviewBemuseFile, servePreviewFile, servePreviewManifest } from './prepare/preview.ts';
import { servePackagePreviewCatalog } from './packages/preview.ts';
import { createBemuseCatalogRoutes } from './catalogs/serve.ts';
import { createDeliveryRoutes } from './releases/delivery.ts';
import { contentOriginOf } from './releases/publish.ts';
import { renamedPackagePath } from './http/legacy-paths.ts';
import { rateLimit } from './http/rate-limit.ts';
import { INERT_HEADERS } from './http/inert-headers.ts';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The API and sign-in answer problems as JSON; the author pages answer them as pages. */
const isPagePath = (path: string) =>
  !path.startsWith('/v0/') &&
  !path.startsWith('/api/') &&
  !path.startsWith('/preview/') &&
  !path.startsWith('/releases/') &&
  !path.startsWith('/bemuse/');

const isContentHost = (url: string, content: string) => content !== '' && new URL(url).origin === content;

/** Whether a request is for uploaded files: a published one on whichever host serves it, or a draft's preview. */
const isFileRequest = (c: AppContext) =>
  c.req.path.startsWith('/releases/') ||
  c.req.path.startsWith('/preview/') ||
  isContentHost(c.req.url, contentOriginOf(c.env));

/** A problem as the content host answers it: the status and one line of plain text, not a Registry page. */
const plainProblem = (problem: Problem) =>
  new Response(`${problem.message}\n`, {
    status: problem.status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });

function defaultDependencies(): RegistryDependencies {
  return {
    now: Date.now,
    randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
    authenticate: authenticateRequest,
    fetchProfile: fetchAccountProfile,
    runInBackground: (c, task) => {
      const running = task().catch((error: unknown) => console.error(error));
      try {
        c.executionCtx.waitUntil(running);
      } catch {
        // No execution context (a test or a local call): the task runs on without one.
      }
    },
  };
}

/** The Registry Worker (docs/registry-spec.md sections 7 to 9). */
export function createApp(overrides: Partial<RegistryDependencies> = {}) {
  const deps: RegistryDependencies = { ...defaultDependencies(), ...overrides };
  const app = new Hono<AppEnv>();

  // The preview stays out of search engines: its files, catalogs and tables are read without Cloudflare Access
  // (docs/services.md section 2.1). First, so it also covers errors, redirects and the content host.
  app.use('*', async (c, next) => {
    await next();
    if (c.env.REGISTRY_ENVIRONMENT === 'preview') c.header('x-robots-tag', 'noindex');
  });

  // Also ahead of everything that answers, so errors, redirects and preflights beside the files carry the headers too.
  app.use('*', async (c, next) => {
    await next();
    if (!isFileRequest(c)) return;
    for (const [name, value] of Object.entries(INERT_HEADERS)) c.header(name, value);
  });

  // `?lang=` on a page picks its language for the next ones too, as on the Dashboard. Only a page of the viewer's own
  // carries the cookie: a public, cached answer (a difficulty table) is the same for everyone.
  app.use('*', async (c, next) => {
    await next();
    const chosen = c.req.query('lang');
    if (c.req.method !== 'GET' || !isLocale(chosen) || !isPagePath(c.req.path)) return;
    if (!c.res.headers.get('content-type')?.startsWith('text/html')) return;
    if (!c.res.headers.get('cache-control')?.includes('private')) return;
    c.header('set-cookie', localeSetCookie(chosen, new URL(c.req.url).protocol === 'https:'), { append: true });
  });

  app.use('*', async (c, next) => {
    c.set('deps', deps);
    c.set('db', openDatabase(c.env.DB));
    c.set('requestId', c.req.header('cf-ray') ?? crypto.randomUUID());
    c.set('actor', undefined);
    await next();
  });

  // Published files have a host of their own where one is configured (docs/registry-spec.md section 9.1): it answers
  // nothing else, and the Registry's host, whose cookies it never sees, does not serve them.
  app.use('*', async (c, next) => {
    const content = contentOriginOf(c.env);
    if (content !== '' && isContentHost(c.req.url, content) !== c.req.path.startsWith('/releases/')) {
      throw new Problem(404, 'not-found', 'No such resource.');
    }
    await next();
  });

  // Packages were Compilations: their old URLs move to the new ones, keeping the method (308) and the query. A
  // cross-origin reader follows the redirect only when it carries CORS; a preflight is answered where it stands.
  app.use('*', async (c, next) => {
    const renamed = c.req.method === 'OPTIONS' ? undefined : renamedPackagePath(c.req.path);
    if (renamed === undefined) return next();
    c.header('access-control-allow-origin', '*');
    return c.redirect(`${renamed}${new URL(c.req.url).search}`, 308);
  });

  const answer = (c: AppContext, problem: Problem) => {
    if (isContentHost(c.req.url, contentOriginOf(c.env))) return plainProblem(problem);
    return isPagePath(c.req.path) ? problemPage(c, problem) : problemResponse(problem, c.get('requestId'));
  };

  app.onError((error, c) => {
    if (!(error instanceof Problem)) console.error(error);
    return answer(c, error instanceof Problem ? error : new Problem(500, 'internal', 'Something went wrong.'));
  });

  app.notFound((c) => answer(c, new Problem(404, 'not-found', 'No such resource.')));

  // The pages' stylesheet, before the sign-in checks: it is the same for everyone.
  app.get(SERVICE_STYLESHEET_PATH, (c) => c.body(SERVICE_CSS, 200, SERVICE_STYLESHEET_HEADERS));

  app.on(['GET', 'POST'], '/api/auth/*', async (c) => {
    const response = await oidcRoutes(c.req.raw, c.env);
    if (response === null) throw new Problem(404, 'not-found', 'Sign-in is not configured.');
    return response;
  });

  // A session lasts at most ten minutes and has no refresh token (docs/services.md section 3): opening an author page
  // after it ends signs the author in again without a prompt, as the Scoreboard and the Play do. `handleAuth` starts
  // that only for a top-level document navigation, never for a fetch.
  app.use('*', async (c, next) => {
    if (isPagePath(c.req.path) && c.req.method === 'GET') {
      const response = await oidcRoutes(c.req.raw, c.env);
      if (response !== null) return response;
    }
    await next();
  });

  // A cookie-authenticated update must come from the Registry's own pages (an exact Origin match); a bearer token is
  // not sent by the browser on its own, so it needs no such check.
  app.use('*', async (c, next) => {
    if (c.req.path.startsWith('/api/auth/')) return next();
    if (!SAFE_METHODS.has(c.req.method) && !c.req.header('authorization')) {
      const origin = c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin;
      if (c.req.header('origin') !== origin) {
        throw new Problem(403, 'invalid-origin', 'The request did not come from the Registry.');
      }
    }
    await next();
  });

  app.use('*', publicReadCORS);
  app.use('*', rateLimit);
  mountPublicReadDocs(app);

  // A prepared draft's preview (section 3.3): the link is the credential, so any origin may read it.
  app.get('/preview/packages/:token/catalog.json', (c) => servePackagePreviewCatalog(c, c.req.param('token')));
  app.get('/preview/:token/manifest.json', (c) => servePreviewManifest(c, c.req.param('token')));
  app.get('/preview/:token/files/:sha256', (c) => servePreviewFile(c, c.req.param('token'), c.req.param('sha256')));
  app.get('/preview/:token/bemuse/*', (c) => {
    const prefix = `/preview/${c.req.param('token')}/bemuse/`;
    const path = percentDecoded(c.req.path.slice(prefix.length)) ?? '';
    return servePreviewBemuseFile(c, c.req.param('token'), path);
  });
  app.options('/preview/*', (c) =>
    c.body(null, 204, {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, HEAD',
      'access-control-allow-headers': 'range',
      'access-control-max-age': '86400',
    }),
  );

  app.route('/', createDeliveryRoutes());
  app.route('/', createBemuseCatalogRoutes());
  app.route('/v0', createV0API());
  app.route('/', createPages());

  return app;
}

export type AppType = ReturnType<typeof createApp>;

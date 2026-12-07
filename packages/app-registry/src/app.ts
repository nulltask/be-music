import { Hono } from 'hono';
import { createV1API } from './api/v1.ts';
import { authenticateRequest, fetchAccountProfile, oidcRoutes } from './auth.ts';
import type { AppEnv, RegistryDependencies } from './context.ts';
import { openDatabase } from './db/client.ts';
import { Problem, problemResponse } from './http/problem.ts';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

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

  app.use('*', async (c, next) => {
    c.set('deps', deps);
    c.set('db', openDatabase(c.env.DB));
    c.set('requestId', c.req.header('cf-ray') ?? crypto.randomUUID());
    c.set('actor', undefined);
    await next();
  });

  app.onError((error, c) => {
    if (error instanceof Problem) return problemResponse(error, c.get('requestId'));
    console.error(error);
    return problemResponse(new Problem(500, 'internal', 'Something went wrong.'), c.get('requestId'));
  });

  app.notFound((c) => problemResponse(new Problem(404, 'not-found', 'No such resource.'), c.get('requestId')));

  app.on(['GET', 'POST'], '/api/auth/*', async (c) => {
    const response = await oidcRoutes(c.req.raw, c.env);
    if (response === null) throw new Problem(404, 'not-found', 'Sign-in is not configured.');
    return response;
  });

  // A cookie-authenticated update must come from the Registry's own pages (an exact Origin match); a bearer token is
  // not sent by the browser on its own, so it needs no such check.
  app.use('/v1/*', async (c, next) => {
    if (!SAFE_METHODS.has(c.req.method) && !c.req.header('authorization')) {
      const origin = c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin;
      if (c.req.header('origin') !== origin) {
        throw new Problem(403, 'invalid-origin', 'The request did not come from the Registry.');
      }
    }
    await next();
  });

  app.route('/v1', createV1API());

  return app;
}

export type AppType = ReturnType<typeof createApp>;

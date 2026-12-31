import type { Handler, Hono, MiddlewareHandler } from 'hono';
import { matchedRoutes } from 'hono/route';
import type { AppEnv } from '../context.ts';

/** Marks the routes {@link publicRead} declares: {@link publicReadCORS} finds it among the routes a request matches. */
const readableByAnyPage: MiddlewareHandler<AppEnv> = (_c, next) => next();

const PREFLIGHT_HEADERS = {
  'access-control-allow-methods': 'GET, HEAD',
  'access-control-allow-headers': 'if-none-match, range',
  'access-control-max-age': '86400',
};

/**
 * Declares a GET route that answers a visitor, so any page may read it without credentials (docs/registry-spec.md
 * section 6.4), and its preflight. Every read that needs no sign-in is declared with it, one that tells a signed-in
 * author more included: another origin sends no session, so it reads what a visitor does.
 */
export function publicRead<Path extends string>(app: Hono<AppEnv>, path: Path, handler: Handler<AppEnv, Path>): void {
  app.options(path, readableByAnyPage, (c) => c.body(null, 204, PREFLIGHT_HEADERS));
  app.get(path, readableByAnyPage, handler);
}

/**
 * Lets any page read what the routes of {@link publicRead} answer. It runs ahead of all that may refuse such a request,
 * the rate limit for one, since a browser reports a refusal without these headers as a failure of the network.
 */
export const publicReadCORS: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  if (!matchedRoutes(c).some(({ handler }) => handler === readableByAnyPage)) return;
  // What a signed-in reader is answered may be for them alone, unless a shared cache may keep it.
  const signedIn = (c.get('actor') ?? null) !== null;
  if (signedIn && !c.res.headers.get('cache-control')?.includes('public')) return;
  c.header('access-control-allow-origin', '*');
  c.header(
    'access-control-expose-headers',
    'accept-ranges, content-disposition, content-length, content-range, etag, retry-after, x-manifest-digest',
  );
};

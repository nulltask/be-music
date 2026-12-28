import {
  bmsLibraryCatalogJSONSchema,
  bmsReleaseManifestJSONSchema,
  CATALOG_JSON_SCHEMA_PATH,
  MANIFEST_JSON_SCHEMA_PATH,
} from '@be-music/registry-schema';
import type { Hono, MiddlewareHandler } from 'hono';
import type { AppContext, AppEnv } from '../context.ts';
import { registryOpenAPI } from './openapi.ts';

const PUBLIC_READ_PATH =
  /^(?:\/schemas\/bms-(?:catalog|release|package)\/[^/]+\.json|\/v0\/(?:openapi\.json|tracks(?:\/[^/]+)?|(?:charts|pages)\/resolve|catalogs\/[^/]+\/[^/]+|releases\/[^/]+(?:\/manifest)?|distributions\/[^/]+\/releases\/[^/]+\/manifest))$/u;

/** Allow anonymous browser clients to revalidate public Registry reads and inspect their response headers. */
export const publicReadCORS: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!PUBLIC_READ_PATH.test(c.req.path)) return next();
  if (c.req.method === 'OPTIONS') {
    return c.body(null, 204, {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, HEAD',
      'access-control-allow-headers': 'if-none-match',
      'access-control-max-age': '86400',
    });
  }
  await next();
  if ((c.req.method === 'GET' || c.req.method === 'HEAD') && !c.res.headers.get('cache-control')?.includes('private')) {
    c.header('access-control-allow-origin', '*');
    c.header('access-control-expose-headers', 'etag, x-manifest-digest, retry-after');
  }
};

const originOf = (c: AppContext) => new URL(c.env.PUBLIC_ORIGIN ?? c.req.url).origin;

export function mountPublicReadDocs(app: Hono<AppEnv>): void {
  const schema = (c: AppContext, document: Record<string, unknown>) =>
    c.json(document, 200, {
      'content-type': 'application/schema+json; charset=utf-8',
      'cache-control': 'public, max-age=60',
    });
  app.get(MANIFEST_JSON_SCHEMA_PATH, (c) => schema(c, bmsReleaseManifestJSONSchema(originOf(c))));
  app.get(CATALOG_JSON_SCHEMA_PATH, (c) => schema(c, bmsLibraryCatalogJSONSchema(originOf(c))));
  // The BMS Release Manifest was first published as the BMS Package Manifest: its schema URL still resolves.
  app.get('/schemas/bms-package/:file', (c) => c.redirect(`/schemas/bms-release/${c.req.param('file')}`, 308));
  app.get('/v0/openapi.json', (c) => c.json(registryOpenAPI(originOf(c))));
}

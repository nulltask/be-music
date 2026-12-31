import {
  bmsLibraryCatalogJSONSchema,
  bmsReleaseManifestJSONSchema,
  CATALOG_JSON_SCHEMA_PATH,
  MANIFEST_JSON_SCHEMA_PATH,
} from '@be-music/registry-schema';
import type { Hono } from 'hono';
import type { AppContext, AppEnv } from '../context.ts';
import { publicRead } from '../http/public-read.ts';
import { registryOpenAPI } from './openapi.ts';

const originOf = (c: AppContext) => new URL(c.env.PUBLIC_ORIGIN ?? c.req.url).origin;

export function mountPublicReadDocs(app: Hono<AppEnv>): void {
  const schema = (c: AppContext, document: Record<string, unknown>) =>
    c.json(document, 200, {
      'content-type': 'application/schema+json; charset=utf-8',
      'cache-control': 'public, max-age=60',
    });
  publicRead(app, MANIFEST_JSON_SCHEMA_PATH, (c) => schema(c, bmsReleaseManifestJSONSchema(originOf(c))));
  publicRead(app, CATALOG_JSON_SCHEMA_PATH, (c) => schema(c, bmsLibraryCatalogJSONSchema(originOf(c))));
  // The BMS Release Manifest was first published as the BMS Package Manifest: its schema URL still resolves.
  publicRead(app, '/schemas/bms-package/:file', (c) => c.redirect(`/schemas/bms-release/${c.req.param('file')}`, 308));
  publicRead(app, '/v0/openapi.json', (c) => c.json(registryOpenAPI(originOf(c))));
}

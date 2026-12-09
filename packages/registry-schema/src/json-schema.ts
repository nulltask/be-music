/**
 * The public JSON Schemas (registry spec §3.6, §4.1), Draft 2020-12, generated from the valibot schemas. They describe
 * shapes, patterns, lengths and ranges. The URL rules and the referential rules have no JSON Schema form and are left
 * out; a document that passes the JSON Schema can still fail the validator.
 */
import * as v from 'valibot';
import { toJsonSchema } from '@valibot/to-json-schema';
import { REGISTRY_LIMITS } from './schema-primitives.ts';
import { bmsLibraryCatalogSchema, catalogEntrySchema, CATALOG_SCHEMA_VERSION } from './catalog.ts';
import { MANIFEST_SCHEMA_VERSION, bmsPackageManifestSchema, chartSchema, profileSchema } from './manifest-schema.ts';

export type JSONSchemaDocument = Record<string, unknown>;

/** The Registry serves the schemas under these paths of its origin. */
export const MANIFEST_JSON_SCHEMA_PATH = `/schemas/bms-package/${MANIFEST_SCHEMA_VERSION}.json`;
export const CATALOG_JSON_SCHEMA_PATH = `/schemas/bms-catalog/${CATALOG_SCHEMA_VERSION}.json`;

/** The JSON Schema of the BMS Package Manifest, with `$id` on `origin` (the Registry's HTTPS origin). */
export function bmsPackageManifestJSONSchema(
  origin: string,
  version: '0.0.0' | typeof MANIFEST_SCHEMA_VERSION = MANIFEST_SCHEMA_VERSION,
): JSONSchemaDocument {
  const path = `/schemas/bms-package/${version}.json`;
  return generate(
    version === '0.0.0' ? legacyManifestSchema : bmsPackageManifestSchema,
    `${origin}${path}`,
    'BMS Package Manifest',
  );
}

/** The JSON Schema of the BMS Library Catalog, with `$id` on `origin` (the Registry's HTTPS origin). */
export function bmsLibraryCatalogJSONSchema(
  origin: string,
  version: '0.0.0' | typeof CATALOG_SCHEMA_VERSION = CATALOG_SCHEMA_VERSION,
): JSONSchemaDocument {
  const path = `/schemas/bms-catalog/${version}.json`;
  return generate(
    version === '0.0.0' ? legacyCatalogSchema : bmsLibraryCatalogSchema,
    `${origin}${path}`,
    'BMS Library Catalog',
  );
}

const legacyManifestSchema = v.object({
  ...bmsPackageManifestSchema.entries,
  charts: v.pipe(v.array(v.omit(chartSchema, ['presentation'])), v.maxLength(REGISTRY_LIMITS.charts)),
  profiles: v.pipe(
    v.array(v.omit(profileSchema, ['chartCapabilities'])),
    v.minLength(1),
    v.maxLength(REGISTRY_LIMITS.profiles),
  ),
});
const legacyCatalogSchema = v.object({
  ...bmsLibraryCatalogSchema.entries,
  entries: v.pipe(v.array(v.omit(catalogEntrySchema, ['charts'])), v.maxLength(REGISTRY_LIMITS.catalogEntries)),
});

function generate(schema: v.GenericSchema, id: string, title: string): JSONSchemaDocument {
  // `check` actions (URLs, real dates) have no JSON Schema form; the validator enforces them.
  const generated = toJsonSchema(schema, { target: 'draft-2020-12', errorMode: 'ignore' }) as JSONSchemaDocument;
  return { ...generated, $id: id, title };
}

/**
 * The public JSON Schemas (registry spec §3.6, §4.1), Draft 2020-12, generated from the valibot schemas. They describe
 * shapes, patterns, lengths and ranges. The URL rules and the referential rules have no JSON Schema form and are left
 * out; a document that passes the JSON Schema can still fail the validator.
 */
import { toJsonSchema } from '@valibot/to-json-schema';
import { bmsLibraryCatalogSchema, CATALOG_SCHEMA_VERSION } from './catalog.ts';
import { MANIFEST_SCHEMA_VERSION, bmsReleaseManifestSchema } from './manifest-schema.ts';

export type JSONSchemaDocument = Record<string, unknown>;

/** The Registry serves the schemas under these paths of its origin. */
export const MANIFEST_JSON_SCHEMA_PATH = `/schemas/bms-release/${MANIFEST_SCHEMA_VERSION}.json`;
export const CATALOG_JSON_SCHEMA_PATH = `/schemas/bms-catalog/${CATALOG_SCHEMA_VERSION}.json`;

/** The JSON Schema of the BMS Release Manifest, with `$id` on `origin` (the Registry's HTTPS origin). */
export function bmsReleaseManifestJSONSchema(origin: string): JSONSchemaDocument {
  return generate(bmsReleaseManifestSchema, `${origin}${MANIFEST_JSON_SCHEMA_PATH}`, 'BMS Release Manifest');
}

/** The JSON Schema of the BMS Library Catalog, with `$id` on `origin` (the Registry's HTTPS origin). */
export function bmsLibraryCatalogJSONSchema(origin: string): JSONSchemaDocument {
  return generate(bmsLibraryCatalogSchema, `${origin}${CATALOG_JSON_SCHEMA_PATH}`, 'BMS Library Catalog');
}

function generate(
  schema: typeof bmsReleaseManifestSchema | typeof bmsLibraryCatalogSchema,
  id: string,
  title: string,
): JSONSchemaDocument {
  // `check` actions (URLs, real dates) have no JSON Schema form; the validator enforces them.
  const generated = toJsonSchema(schema, { target: 'draft-2020-12', errorMode: 'ignore' }) as JSONSchemaDocument;
  return { ...generated, $id: id, title };
}

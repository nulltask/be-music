/**
 * The BMS Library Catalog v1 (registry spec §3.6): one page of the releases an Artist, Organization, Compilation or
 * Track publishes. Subscribers page through it and fetch each manifest from `manifestURL`.
 */
import * as v from 'valibot';
import {
  type ParseDocumentOptions,
  type RegistryIssue,
  issue,
  jsonPointer,
  majorVersionOf,
  readStrictJSONDocument,
  schemaIssues,
} from './issues.ts';
import {
  REGISTRY_LIMITS,
  countSchema,
  dateTimeSchema,
  httpsOriginSchema,
  publisherSchema,
  sha256Schema,
  textSchema,
  uriSchema,
  uuidSchema,
} from './schema-primitives.ts';

/** The catalog major version this package reads. */
export const CATALOG_MAJOR_VERSION = 1;
/** The version this package writes and publishes the JSON Schema for. */
export const CATALOG_SCHEMA_VERSION = '1.0.0';

export const catalogEntrySchema = v.object({
  trackId: uuidSchema,
  distributionId: uuidSchema,
  releaseId: uuidSchema,
  manifestURL: uriSchema,
  manifestDigest: sha256Schema,
  title: textSchema,
  artist: textSchema,
  publisher: publisherSchema,
  chartIds: v.optional(v.pipe(v.array(uuidSchema), v.maxLength(REGISTRY_LIMITS.charts))),
  position: v.optional(countSchema),
});

export const bmsLibraryCatalogSchema = v.object({
  schemaVersion: v.pipe(
    v.string(),
    v.regex(/^1\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/, `Expected version ${CATALOG_MAJOR_VERSION}.x.y`),
  ),
  issuer: httpsOriginSchema,
  target: v.object({
    type: v.picklist(['artist', 'organization', 'compilation', 'track']),
    id: uuidSchema,
    name: textSchema,
  }),
  revision: countSchema,
  editionId: v.optional(uuidSchema),
  updatedAt: dateTimeSchema,
  entries: v.pipe(v.array(catalogEntrySchema), v.maxLength(REGISTRY_LIMITS.catalogEntries)),
  nextCursor: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(REGISTRY_LIMITS.text))),
});

export type CatalogEntry = v.InferOutput<typeof catalogEntrySchema>;
export type BMSLibraryCatalogV1 = v.InferOutput<typeof bmsLibraryCatalogSchema>;

export type CatalogValidationResult =
  | { ok: true; catalog: BMSLibraryCatalogV1 }
  | { ok: false; issues: RegistryIssue[] };

/** Parses and validates one catalog page's bytes or text. */
export function parseBMSLibraryCatalog(
  input: string | Uint8Array,
  options: ParseDocumentOptions = {},
): CatalogValidationResult {
  const document = readStrictJSONDocument(input, options);
  return document.ok ? validateBMSLibraryCatalog(document.value) : document;
}

/**
 * Validates a catalog page that is already a JSON value. Besides the schema: release ids are unique within the page,
 * and only a Compilation catalog carries an `editionId` and entry `position`s.
 */
export function validateBMSLibraryCatalog(value: unknown): CatalogValidationResult {
  const major = majorVersionOf(value);
  if (major !== undefined && major !== CATALOG_MAJOR_VERSION) {
    return {
      ok: false,
      issues: [
        issue('UNSUPPORTED_CATALOG_VERSION', '/schemaVersion', `catalog major version ${major} is not supported`),
      ],
    };
  }
  const parsed = v.safeParse(bmsLibraryCatalogSchema, value);
  if (!parsed.success) {
    return { ok: false, issues: schemaIssues(parsed.issues) };
  }
  const catalog = parsed.output;
  const issues: RegistryIssue[] = [];
  const compilation = catalog.target.type === 'compilation';
  if (!compilation && catalog.editionId !== undefined) {
    issues.push(issue('SCHEMA_VIOLATION', '/editionId', 'only a compilation catalog has an editionId'));
  }
  const releases = new Set<string>();
  catalog.entries.forEach((entry, index) => {
    if (releases.has(entry.releaseId)) {
      issues.push(issue('DUPLICATE_ID', jsonPointer(['entries', index, 'releaseId']), 'duplicate releaseId'));
    }
    releases.add(entry.releaseId);
    if (!compilation && entry.position !== undefined) {
      issues.push(
        issue('SCHEMA_VIOLATION', jsonPointer(['entries', index, 'position']), 'only a compilation orders entries'),
      );
    }
  });
  return issues.length === 0 ? { ok: true, catalog } : { ok: false, issues };
}

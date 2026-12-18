/**
 * The BMS Library Catalog v0 (registry spec §3.6): one page of the releases an Artist, Team, Package or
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
import { chartSchema } from './manifest-schema.ts';
import { checkDistributionPath } from './distribution-path.ts';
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
export const CATALOG_MAJOR_VERSION = 0;
/** The version this package writes and publishes the JSON Schema for. */
export const CATALOG_SCHEMA_VERSION = '0.0.0';

const catalogChartSchema = v.pick(chartSchema, [
  'chartId',
  'format',
  'sourcePath',
  'sha256',
  'md5',
  'chartFingerprint',
  'mode',
  'title',
  'subtitle',
  'artist',
  'difficulty',
  'level',
  'bpm',
  'durationMs',
  'noteCount',
  'requiredCapabilities',
  'presentation',
]);

export type CatalogChart = v.InferOutput<typeof catalogChartSchema>;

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
  charts: v.optional(v.pipe(v.array(catalogChartSchema), v.maxLength(REGISTRY_LIMITS.charts))),
});

export const bmsLibraryCatalogSchema = v.object({
  schemaVersion: v.pipe(
    v.string(),
    v.regex(/^0\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/, `Expected version ${CATALOG_MAJOR_VERSION}.x.y`),
  ),
  issuer: httpsOriginSchema,
  target: v.object({
    type: v.picklist(['artist', 'team', 'package', 'track', 'chart']),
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
export type BMSLibraryCatalogV0 = v.InferOutput<typeof bmsLibraryCatalogSchema>;

export type CatalogValidationResult =
  | { ok: true; catalog: BMSLibraryCatalogV0 }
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
 * A Package catalog's target type was `compilation` before the rename (registry spec §3.6); a page published then reads
 * as a Package's. The JSON Schema names only `package`.
 */
function withRenamedTargetType(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || !('target' in value)) return value;
  const { target } = value;
  if (typeof target !== 'object' || target === null || !('type' in target) || target.type !== 'compilation') {
    return value;
  }
  return { ...value, target: { ...target, type: 'package' } };
}

/**
 * Validates a catalog page that is already a JSON value. Besides the schema: release ids are unique within the page,
 * and only a Package catalog carries an `editionId` and entry `position`s.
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
  const parsed = v.safeParse(bmsLibraryCatalogSchema, withRenamedTargetType(value));
  if (!parsed.success) {
    return { ok: false, issues: schemaIssues(parsed.issues) };
  }
  const catalog = parsed.output;
  const issues: RegistryIssue[] = [];
  const pkg = catalog.target.type === 'package';
  if (!pkg && catalog.editionId !== undefined) {
    issues.push(issue('SCHEMA_VIOLATION', '/editionId', 'only a package catalog has an editionId'));
  }
  issues.push(...entryIssues(catalog.entries, pkg, ['entries']));
  return issues.length === 0 ? { ok: true, catalog } : { ok: false, issues };
}

/** What {@link validateCatalogEntries} answers. */
export type CatalogEntriesValidationResult =
  | { ok: true; entries: CatalogEntry[] }
  | { ok: false; issues: RegistryIssue[] };

/**
 * Validates a list of catalog entries outside a catalog page, as a list a Registry serves beside its catalogs (the
 * newest releases) carries them: the entry schema, and the checks {@link validateBMSLibraryCatalog} makes of a page's
 * entries. Such a list is no Package's, so its entries carry no `position`.
 */
export function validateCatalogEntries(value: unknown): CatalogEntriesValidationResult {
  const parsed = v.safeParse(v.pipe(v.array(catalogEntrySchema), v.maxLength(REGISTRY_LIMITS.catalogEntries)), value);
  if (!parsed.success) return { ok: false, issues: schemaIssues(parsed.issues) };
  const issues = entryIssues(parsed.output, false, []);
  return issues.length === 0 ? { ok: true, entries: parsed.output } : { ok: false, issues };
}

/** The issues of a page's entries beyond the schema: unique releases and charts, valid paths, a Package's order. */
function entryIssues(entries: readonly CatalogEntry[], pkg: boolean, at: readonly string[]): RegistryIssue[] {
  const issues: RegistryIssue[] = [];
  const releases = new Set<string>();
  entries.forEach((entry, index) => {
    if (releases.has(entry.releaseId)) {
      issues.push(issue('DUPLICATE_ID', jsonPointer([...at, index, 'releaseId']), 'duplicate releaseId'));
    }
    releases.add(entry.releaseId);
    const chartIds = new Set<string>();
    const selected = entry.chartIds === undefined ? undefined : new Set(entry.chartIds);
    entry.charts?.forEach(({ chartId, sourcePath }, chartIndex) => {
      if (checkDistributionPath(sourcePath) !== undefined) {
        issues.push(
          issue('INVALID_PATH', jsonPointer([...at, index, 'charts', chartIndex, 'sourcePath']), 'invalid chart path'),
        );
      }
      const path = jsonPointer([...at, index, 'charts', chartIndex, 'chartId']);
      if (chartIds.has(chartId)) issues.push(issue('DUPLICATE_ID', path, 'duplicate chartId'));
      if (selected !== undefined && !selected.has(chartId)) {
        issues.push(issue('UNKNOWN_REFERENCE', path, 'chart is outside the catalog entry selection'));
      }
      chartIds.add(chartId);
    });
    if (!pkg && entry.position !== undefined) {
      issues.push(issue('SCHEMA_VIOLATION', jsonPointer([...at, index, 'position']), 'only a package orders entries'));
    }
  });
  return issues;
}

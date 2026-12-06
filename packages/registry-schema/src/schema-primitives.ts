/**
 * The scalar schemas manifests and catalogs share (registry spec §4.2, §4.3). The JSON Schema export keeps their
 * patterns, lengths and ranges; the URL and path checks run only in the validator.
 */
import * as v from 'valibot';
import { checkManifestURL, isHTTPSOrigin } from './manifest-url.ts';

/** String and array limits; initial values that the JSON Schema publishes (spec §4.4). */
export const REGISTRY_LIMITS = {
  shortText: 256,
  text: 1024,
  longText: 16_384,
  url: 2048,
  tags: 64,
  credits: 256,
  links: 64,
  sourceFiles: 65_536,
  charts: 1024,
  profiles: 32,
  assets: 65_536,
  bundles: 4096,
  stringList: 1024,
  catalogEntries: 1000,
} as const;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const MD5_PATTERN = /^[0-9a-f]{32}$/;
const CHART_FINGERPRINT_PATTERN = /^bmfp0:[0-9a-f]{64}$/;
const DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const MEDIA_TYPE_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*(?:\s*;.*)?$/;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A lower-case, hyphenated RFC 9562 UUID. The Registry issues v7; other issuers' ids are any version. */
export const uuidSchema = v.pipe(v.string(), v.regex(UUID_PATTERN, 'Expected a lower-case hyphenated UUID'));
export const sha256Schema = v.pipe(v.string(), v.regex(SHA256_PATTERN, 'Expected 64 lower-case hex digits'));
export const md5Schema = v.pipe(v.string(), v.regex(MD5_PATTERN, 'Expected 32 lower-case hex digits'));
export const chartFingerprintSchema = v.pipe(
  v.string(),
  v.regex(CHART_FINGERPRINT_PATTERN, 'Expected a chart fingerprint (bmfp0:…)'),
);
/** RFC 3339 in UTC (`Z`). */
export const dateTimeSchema = v.pipe(
  v.string(),
  v.regex(DATE_TIME_PATTERN, 'Expected an RFC 3339 UTC date-time'),
  v.check((value) => !Number.isNaN(Date.parse(value)), 'Expected a real date-time'),
);
/** A URL relative to the document, or an absolute HTTPS URL. */
export const uriSchema = v.pipe(
  v.string(),
  v.maxLength(REGISTRY_LIMITS.url),
  v.check((value) => checkManifestURL(value) === undefined, 'Expected a relative or HTTPS URL without credentials'),
);
export const httpsOriginSchema = v.pipe(
  v.string(),
  v.maxLength(REGISTRY_LIMITS.url),
  v.check(isHTTPSOrigin, 'Expected an HTTPS origin without a path, query or fragment'),
);
export const mediaTypeSchema = v.pipe(
  v.string(),
  v.maxLength(REGISTRY_LIMITS.shortText),
  v.regex(MEDIA_TYPE_PATTERN, 'Expected a lower-case media type'),
);
export const slugSchema = v.pipe(v.string(), v.maxLength(64), v.regex(SLUG_PATTERN, 'Expected a lower-case slug'));
export const shortTextSchema = v.pipe(v.string(), v.maxLength(REGISTRY_LIMITS.shortText));
export const textSchema = v.pipe(v.string(), v.maxLength(REGISTRY_LIMITS.text));
export const longTextSchema = v.pipe(v.string(), v.maxLength(REGISTRY_LIMITS.longText));
/** A nonnegative safe integer: sizes, times and offsets. */
export const countSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
export const positiveCountSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
export const finiteSchema = v.pipe(v.number(), v.finite());
export const positiveFiniteSchema = v.pipe(v.number(), v.finite(), v.gtValue(0));
export const nonnegativeFiniteSchema = v.pipe(v.number(), v.finite(), v.minValue(0));

export const publisherSchema = v.object({
  id: uuidSchema,
  kind: v.picklist(['artist', 'organization']),
  name: textSchema,
});

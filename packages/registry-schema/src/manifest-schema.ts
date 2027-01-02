/**
 * The BMS Release Manifest v0 data model (registry spec §4.3) as valibot schemas. The types are inferred from the
 * schemas, so the JSON Schema export and the TypeScript types cannot drift apart. Objects accept unknown keys, since a
 * v0 reader ignores the optional fields later 0.x versions add; the parsed output leaves them out.
 */
import * as v from 'valibot';
import {
  REGISTRY_LIMITS,
  chartFingerprintSchema,
  countSchema,
  dateTimeSchema,
  finiteSchema,
  httpsOriginSchema,
  longTextSchema,
  md5Schema,
  mediaTypeSchema,
  nonnegativeFiniteSchema,
  positiveCountSchema,
  positiveFiniteSchema,
  publisherSchema,
  sha256Schema,
  shortTextSchema,
  slugSchema,
  textSchema,
  uriSchema,
  uuidSchema,
} from './schema-primitives.ts';

/** The manifest major version this package reads. */
export const MANIFEST_MAJOR_VERSION = 0;
/** The version this package writes and publishes the JSON Schema for. */
export const MANIFEST_SCHEMA_VERSION = '0.0.0';

/**
 * The capability dictionary (spec §4.4). A required capability outside it refuses the manifest; the player refuses a
 * profile whose capabilities it lacks.
 */
export const REQUIRED_CAPABILITIES = [
  'bms',
  'bmson',
  'lrx',
  'audio-ogg-vorbis',
  'audio-opus',
  'event-bga',
  'video-mp4',
  'video-webm',
  'dp',
  'random',
] as const;
export type RequiredCapability = (typeof REQUIRED_CAPABILITIES)[number];

/** `PlayModeLayoutId` of `@be-music/chart-model`; generic bmson modes have 1 to 70 keys. */
const MODE_PATTERN = /^(?:5|7|9-pms|9-bme|10|14|24|48|generic-(?:[1-9]|[1-6][0-9]|70))$/;
const SCHEMA_VERSION_PATTERN = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

const stringListSchema = v.pipe(v.array(shortTextSchema), v.maxLength(REGISTRY_LIMITS.stringList));
const capabilityListSchema = v.pipe(v.array(shortTextSchema), v.maxLength(REGISTRY_LIMITS.stringList));
const pathSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(1024));
const chartIdListSchema = v.pipe(v.array(uuidSchema), v.maxLength(REGISTRY_LIMITS.charts));

export const blobDescriptorSchema = v.object({
  sha256: sha256Schema,
  size: countSchema,
  mediaType: mediaTypeSchema,
  url: uriSchema,
});

const chartPresentationSchema = v.object({
  preview: v.optional(blobDescriptorSchema),
  banner: v.optional(blobDescriptorSchema),
});

export const sourceFileSchema = v.object({
  path: pathSchema,
  role: v.picklist(['chart', 'audio', 'image', 'video', 'readme', 'other']),
  sha256: sha256Schema,
  size: countSchema,
  mediaType: mediaTypeSchema,
  url: v.optional(uriSchema),
});

export const chartSchema = v.object({
  chartId: uuidSchema,
  format: v.picklist(['bms', 'bme', 'bml', 'pms', 'mbm', 'bmc', 'bmd', 'bmson', 'lrx', 'n2s']),
  sourcePath: pathSchema,
  sha256: sha256Schema,
  md5: md5Schema,
  chartFingerprint: chartFingerprintSchema,
  encoding: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  mode: v.pipe(v.string(), v.regex(MODE_PATTERN, 'Expected a play mode layout id')),
  title: textSchema,
  subtitle: v.optional(textSchema),
  artist: v.optional(textSchema),
  subartists: v.optional(v.pipe(v.array(textSchema), v.maxLength(REGISTRY_LIMITS.credits))),
  difficulty: v.optional(finiteSchema),
  level: v.optional(nonnegativeFiniteSchema),
  bpm: v.optional(v.object({ initial: positiveFiniteSchema, min: positiveFiniteSchema, max: positiveFiniteSchema })),
  durationMs: v.optional(countSchema),
  noteCount: v.optional(v.object({ value: countSchema, algorithm: shortTextSchema })),
  features: stringListSchema,
  requiredCapabilities: capabilityListSchema,
  assetRefs: v.pipe(v.array(pathSchema), v.maxLength(REGISTRY_LIMITS.assets)),
  resolutionComplete: v.boolean(),
  /** Sounds the chart plays that are in no file: its publisher released it without them, and they stay silent. */
  missingSoundCount: v.optional(positiveCountSchema),
  presentation: v.optional(chartPresentationSchema),
});

export const creditSchema = v.object({
  name: textSchema,
  role: v.picklist(['music', 'chart', 'bga', 'artwork', 'vocal', 'other']),
  url: v.optional(uriSchema),
});

export const rightsSchema = v.object({
  licenseExpression: v.optional(shortTextSchema),
  licenseURL: v.optional(uriSchema),
  attribution: v.optional(longTextSchema),
  webPlayback: v.boolean(),
  originalDownload: v.boolean(),
  derivatives: v.boolean(),
  bemuseDistribution: v.boolean(),
});

export const bundleSliceSchema = v.object({
  bundleId: slugSchema,
  offset: countSchema,
  length: positiveCountSchema,
  sha256: sha256Schema,
  mediaType: mediaTypeSchema,
});

/** A logical path maps to a standalone blob or to a range of a bundle, never both. */
export const assetMappingSchema = v.union([
  v.object({ sourcePath: pathSchema, blob: blobDescriptorSchema, bundleSlice: v.optional(v.never()) }),
  v.object({ sourcePath: pathSchema, bundleSlice: bundleSliceSchema, blob: v.optional(v.never()) }),
]);

export const profileSchema = v.object({
  id: slugSchema,
  kind: v.picklist(['original', 'optimized']),
  chartIds: chartIdListSchema,
  requiredCapabilities: capabilityListSchema,
  chartCapabilities: v.optional(v.record(uuidSchema, capabilityListSchema)),
  assets: v.pipe(v.array(assetMappingSchema), v.maxLength(REGISTRY_LIMITS.assets)),
  bundles: v.optional(
    v.pipe(v.array(v.object({ id: slugSchema, blob: blobDescriptorSchema })), v.maxLength(REGISTRY_LIMITS.bundles)),
  ),
  conversion: v.optional(
    v.object({
      recipeId: shortTextSchema,
      toolchain: textSchema,
      parameters: v.record(shortTextSchema, v.union([textSchema, finiteSchema, v.boolean()])),
    }),
  ),
});

export const presentationSchema = v.object({
  preview: v.optional(blobDescriptorSchema),
  artwork: v.optional(blobDescriptorSchema),
  banner: v.optional(blobDescriptorSchema),
  readmePath: v.optional(pathSchema),
  loudness: v.optional(
    v.object({
      integratedLufs: finiteSchema,
      truePeakDbtp: finiteSchema,
      algorithm: shortTextSchema,
      referenceChartId: uuidSchema,
    }),
  ),
});

export const bmsReleaseManifestSchema = v.object({
  $schema: v.optional(uriSchema),
  schemaVersion: v.pipe(
    v.string(),
    v.regex(SCHEMA_VERSION_PATTERN, 'Expected a SemVer version'),
    v.startsWith(`${MANIFEST_MAJOR_VERSION}.`, `Expected version ${MANIFEST_MAJOR_VERSION}.x.y`),
  ),
  issuer: httpsOriginSchema,
  distributionId: uuidSchema,
  trackId: uuidSchema,
  releaseId: uuidSchema,
  revision: positiveCountSchema,
  publishedAt: dateTimeSchema,
  publisher: publisherSchema,
  track: v.object({
    title: textSchema,
    artist: textSchema,
    genre: v.optional(textSchema),
    description: v.optional(longTextSchema),
    tags: v.optional(v.pipe(v.array(shortTextSchema), v.maxLength(REGISTRY_LIMITS.tags))),
    credits: v.pipe(v.array(creditSchema), v.maxLength(REGISTRY_LIMITS.credits)),
    links: v.optional(
      v.pipe(v.array(v.object({ label: textSchema, url: uriSchema })), v.maxLength(REGISTRY_LIMITS.links)),
    ),
  }),
  rights: rightsSchema,
  sourceFiles: v.pipe(v.array(sourceFileSchema), v.maxLength(REGISTRY_LIMITS.sourceFiles)),
  charts: v.pipe(v.array(chartSchema), v.maxLength(REGISTRY_LIMITS.charts)),
  profiles: v.pipe(v.array(profileSchema), v.minLength(1), v.maxLength(REGISTRY_LIMITS.profiles)),
  presentation: v.optional(presentationSchema),
  distributions: v.optional(
    v.object({
      originalArchive: v.optional(blobDescriptorSchema),
      /** The ZIP of the files the download profile (`native-web`) delivers, under the extensions of what they are. */
      compactArchive: v.optional(blobDescriptorSchema),
      bemuse: v.optional(v.object({ manifestURL: uriSchema, chartIds: chartIdListSchema })),
      ipfs: v.optional(v.object({ cid: v.pipe(v.string(), v.minLength(1), v.maxLength(256)) })),
    }),
  ),
  extensions: v.optional(v.record(shortTextSchema, v.unknown())),
});

export type BlobDescriptor = v.InferOutput<typeof blobDescriptorSchema>;
export type SourceFile = v.InferOutput<typeof sourceFileSchema>;
export type FileRole = SourceFile['role'];
export type Chart = v.InferOutput<typeof chartSchema>;
export type ChartFormat = Chart['format'];
export type Credit = v.InferOutput<typeof creditSchema>;
export type Rights = v.InferOutput<typeof rightsSchema>;
export type BundleSlice = v.InferOutput<typeof bundleSliceSchema>;
export type AssetMapping = v.InferOutput<typeof assetMappingSchema>;
export type Profile = v.InferOutput<typeof profileSchema>;
export type Presentation = v.InferOutput<typeof presentationSchema>;
export type BMSReleaseManifestV0 = v.InferOutput<typeof bmsReleaseManifestSchema>;

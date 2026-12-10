/**
 * Validates BMS Release Manifests: the schema, then the referential rules a schema cannot express (registry spec §4.4).
 * The Registry Worker, the scan Container and the player all run this, so a manifest one accepts the others accept.
 */
import * as v from 'valibot';
import { computeManifestDigest } from './canonical-json.ts';
import {
  type ParseDocumentOptions,
  type RegistryIssue,
  issue,
  jsonPointer,
  majorVersionOf,
  readStrictJSONDocument,
  schemaIssues,
  warning,
} from './issues.ts';
import {
  type BMSReleaseManifestV0,
  MANIFEST_MAJOR_VERSION,
  REQUIRED_CAPABILITIES,
  bmsReleaseManifestSchema,
} from './manifest-schema.ts';
import { checkDistributionPath, distributionPathCollisionKey } from './distribution-path.ts';

export type ManifestValidationResult =
  | { ok: true; manifest: BMSReleaseManifestV0; issues: RegistryIssue[] }
  | { ok: false; issues: RegistryIssue[] };

export type ManifestParseResult =
  | { ok: true; manifest: BMSReleaseManifestV0; manifestDigest: string; issues: RegistryIssue[] }
  | { ok: false; issues: RegistryIssue[] };

const KNOWN_CAPABILITIES: ReadonlySet<string> = new Set(REQUIRED_CAPABILITIES);

/**
 * Parses and validates a manifest's bytes or text and computes its manifestDigest. Duplicate keys, lone surrogates and
 * documents over the size limit are refused. `issues` of a success holds only warnings.
 */
export function parseBMSReleaseManifest(
  input: string | Uint8Array,
  options: ParseDocumentOptions = {},
): ManifestParseResult {
  const document = readStrictJSONDocument(input, options);
  if (!document.ok) {
    return document;
  }
  const result = validateBMSReleaseManifest(document.value);
  if (!result.ok) {
    return result;
  }
  return { ...result, manifestDigest: computeManifestDigest(document.value) };
}

/**
 * Validates a manifest that is already a JSON value, such as one the Registry assembled before publishing. Its output
 * drops unknown fields; compute the digest from the value itself.
 */
export function validateBMSReleaseManifest(value: unknown): ManifestValidationResult {
  const major = majorVersionOf(value);
  if (major !== undefined && major !== MANIFEST_MAJOR_VERSION) {
    return {
      ok: false,
      issues: [
        issue('UNSUPPORTED_MANIFEST_VERSION', '/schemaVersion', `manifest major version ${major} is not supported`),
      ],
    };
  }
  const parsed = v.safeParse(bmsReleaseManifestSchema, value);
  if (!parsed.success) {
    return { ok: false, issues: schemaIssues(parsed.issues) };
  }
  const manifest = parsed.output;
  const issues = checkManifestReferences(manifest);
  if (issues.some((found) => found.severity === 'error')) {
    return { ok: false, issues };
  }
  return { ok: true, manifest, issues };
}

/** The referential rules of spec §4.4 over a schema-valid manifest. */
export function checkManifestReferences(manifest: BMSReleaseManifestV0): RegistryIssue[] {
  const issues: RegistryIssue[] = [];
  const sourceFiles = checkSourceFiles(manifest, issues);
  const charts = new Map<string, BMSReleaseManifestV0['charts'][number]>();

  manifest.charts.forEach((chart, index) => {
    const at = ['charts', index];
    if (charts.has(chart.chartId)) {
      issues.push(issue('DUPLICATE_ID', jsonPointer([...at, 'chartId']), 'duplicate chartId', chart.chartId));
    }
    charts.set(chart.chartId, chart);
    const source = sourceFiles.get(chart.sourcePath);
    if (source === undefined) {
      issues.push(
        issue(
          'UNKNOWN_REFERENCE',
          jsonPointer([...at, 'sourcePath']),
          'sourcePath is not in sourceFiles',
          chart.chartId,
        ),
      );
    } else {
      if (source.role !== 'chart') {
        issues.push(
          issue(
            'INVALID_CHART_SOURCE',
            jsonPointer([...at, 'sourcePath']),
            'the source file is not role=chart',
            chart.chartId,
          ),
        );
      }
      if (source.url === undefined) {
        issues.push(
          issue(
            'INVALID_CHART_SOURCE',
            jsonPointer([...at, 'sourcePath']),
            'the chart source file has no url',
            chart.chartId,
          ),
        );
      }
      if (source.sha256 !== chart.sha256) {
        issues.push(
          issue('HASH_MISMATCH', jsonPointer([...at, 'sha256']), 'sha256 differs from the source file', chart.chartId),
        );
      }
    }
    checkCapabilities(chart.requiredCapabilities, [...at, 'requiredCapabilities'], issues, chart.chartId);
    chart.assetRefs.forEach((ref, refIndex) => {
      if (checkDistributionPath(ref) !== undefined) {
        issues.push(
          issue('INVALID_PATH', jsonPointer([...at, 'assetRefs', refIndex]), 'invalid asset path', chart.chartId),
        );
      }
    });
  });

  const profileIds = new Set<string>();
  manifest.profiles.forEach((profile, index) => {
    const at = ['profiles', index];
    if (profileIds.has(profile.id)) {
      issues.push(issue('DUPLICATE_ID', jsonPointer([...at, 'id']), 'duplicate profile id'));
    }
    profileIds.add(profile.id);
    if (profile.kind === 'original' && !manifest.rights.originalDownload) {
      issues.push(
        issue('RIGHTS_VIOLATION', jsonPointer([...at, 'kind']), 'an original profile needs originalDownload'),
      );
    }
    checkCapabilities(profile.requiredCapabilities, [...at, 'requiredCapabilities'], issues);
    if (profile.chartCapabilities !== undefined) {
      const members = new Set(profile.chartIds);
      for (const [chartId, required] of Object.entries(profile.chartCapabilities)) {
        const key = [...at, 'chartCapabilities', chartId];
        if (!members.has(chartId))
          issues.push(issue('UNKNOWN_REFERENCE', jsonPointer(key), 'chart is not in the profile'));
        checkCapabilities(required, key, issues, chartId);
      }
    }

    const bundleSizes = new Map<string, number>();
    profile.bundles?.forEach((bundle, bundleIndex) => {
      if (bundleSizes.has(bundle.id)) {
        issues.push(issue('DUPLICATE_ID', jsonPointer([...at, 'bundles', bundleIndex, 'id']), 'duplicate bundle id'));
      }
      bundleSizes.set(bundle.id, bundle.blob.size);
    });

    const mapped = new Set<string>();
    profile.assets.forEach((asset, assetIndex) => {
      const assetAt = [...at, 'assets', assetIndex];
      if (mapped.has(asset.sourcePath)) {
        issues.push(issue('DUPLICATE_ID', jsonPointer([...assetAt, 'sourcePath']), 'the path is mapped twice'));
      }
      mapped.add(asset.sourcePath);
      if (!sourceFiles.has(asset.sourcePath)) {
        issues.push(
          issue('UNKNOWN_REFERENCE', jsonPointer([...assetAt, 'sourcePath']), 'sourcePath is not in sourceFiles'),
        );
      }
      const slice = asset.bundleSlice;
      if (slice !== undefined) {
        const size = bundleSizes.get(slice.bundleId);
        if (size === undefined) {
          issues.push(
            issue('UNKNOWN_REFERENCE', jsonPointer([...assetAt, 'bundleSlice', 'bundleId']), 'unknown bundle'),
          );
        } else if (slice.offset + slice.length > size) {
          issues.push(
            issue(
              'BUNDLE_SLICE_OUT_OF_RANGE',
              jsonPointer([...assetAt, 'bundleSlice']),
              'the slice ends past the bundle',
            ),
          );
        }
      }
    });

    profile.chartIds.forEach((chartId, chartIndex) => {
      const chartAt = jsonPointer([...at, 'chartIds', chartIndex]);
      const chart = charts.get(chartId);
      if (chart === undefined) {
        issues.push(issue('UNKNOWN_REFERENCE', chartAt, 'unknown chartId', chartId));
        return;
      }
      if (!chart.resolutionComplete) {
        issues.push(issue('INCOMPLETE_CHART_IN_PROFILE', chartAt, 'the chart did not resolve completely', chartId));
      }
      for (const ref of chart.assetRefs) {
        if (!mapped.has(ref)) {
          issues.push(warning('UNRESOLVED_ASSET', chartAt, `profile ${profile.id} does not map ${ref}`, chartId));
        }
      }
    });
  });

  checkPresentation(manifest, sourceFiles, charts, issues);
  checkDistributions(manifest, charts, issues);
  return issues;
}

function checkSourceFiles(
  manifest: BMSReleaseManifestV0,
  issues: RegistryIssue[],
): Map<string, BMSReleaseManifestV0['sourceFiles'][number]> {
  const byPath = new Map<string, BMSReleaseManifestV0['sourceFiles'][number]>();
  const byCollisionKey = new Map<string, string>();
  manifest.sourceFiles.forEach((file, index) => {
    const at = jsonPointer(['sourceFiles', index, 'path']);
    const problem = checkDistributionPath(file.path);
    if (problem !== undefined) {
      issues.push(issue('INVALID_PATH', at, `invalid path (${problem})`));
      return;
    }
    if (byPath.has(file.path)) {
      issues.push(issue('DUPLICATE_ID', at, 'duplicate path'));
      return;
    }
    const key = distributionPathCollisionKey(file.path);
    const other = byCollisionKey.get(key);
    if (other !== undefined) {
      issues.push(issue('PATH_COLLISION', at, `the path collides with ${other} under NFC or case folding`));
    }
    byCollisionKey.set(key, file.path);
    byPath.set(file.path, file);
  });
  return byPath;
}

function checkCapabilities(
  capabilities: readonly string[],
  at: (string | number)[],
  issues: RegistryIssue[],
  chartId?: string,
): void {
  capabilities.forEach((capability, index) => {
    if (!KNOWN_CAPABILITIES.has(capability)) {
      issues.push(
        issue('UNKNOWN_CAPABILITY', jsonPointer([...at, index]), `unknown capability ${capability}`, chartId),
      );
    }
  });
}

function checkPresentation(
  manifest: BMSReleaseManifestV0,
  sourceFiles: ReadonlyMap<string, unknown>,
  charts: ReadonlyMap<string, unknown>,
  issues: RegistryIssue[],
): void {
  const presentation = manifest.presentation;
  if (presentation?.readmePath !== undefined && !sourceFiles.has(presentation.readmePath)) {
    issues.push(issue('UNKNOWN_REFERENCE', '/presentation/readmePath', 'readmePath is not in sourceFiles'));
  }
  const reference = presentation?.loudness?.referenceChartId;
  if (reference !== undefined && !charts.has(reference)) {
    issues.push(issue('UNKNOWN_REFERENCE', '/presentation/loudness/referenceChartId', 'unknown chartId', reference));
  }
}

function checkDistributions(
  manifest: BMSReleaseManifestV0,
  charts: ReadonlyMap<string, unknown>,
  issues: RegistryIssue[],
): void {
  const distributions = manifest.distributions;
  if (distributions?.originalArchive !== undefined && !manifest.rights.originalDownload) {
    issues.push(
      issue('RIGHTS_VIOLATION', '/distributions/originalArchive', 'an original archive needs originalDownload'),
    );
  }
  if (
    distributions?.compactArchive !== undefined &&
    !(manifest.rights.originalDownload && manifest.rights.derivatives)
  ) {
    issues.push(
      issue(
        'RIGHTS_VIOLATION',
        '/distributions/compactArchive',
        'a compact archive needs originalDownload and derivatives',
      ),
    );
  }
  const bemuse = distributions?.bemuse;
  if (bemuse === undefined) {
    return;
  }
  if (!manifest.rights.bemuseDistribution) {
    issues.push(issue('RIGHTS_VIOLATION', '/distributions/bemuse', 'Bemuse delivery needs bemuseDistribution'));
  }
  bemuse.chartIds.forEach((chartId, index) => {
    if (!charts.has(chartId)) {
      issues.push(
        issue(
          'UNKNOWN_REFERENCE',
          jsonPointer(['distributions', 'bemuse', 'chartIds', index]),
          'unknown chartId',
          chartId,
        ),
      );
    }
  });
}

/**
 * Choosing a delivery profile and resolving its files (registry spec §4.4, §4.5). A reader passes the capabilities it
 * supports; the profile it gets maps every source path it needs to an absolute URL and the hash its bytes must have.
 * Pure: fetching and hashing are the reader's.
 */
import type { BMSPackageManifestV0, Profile } from './manifest-schema.ts';

/** Why a profile was passed over: the capabilities its charts or the profile need that the reader lacks. */
export interface UnsupportedProfile {
  profileId: string;
  missingCapabilities: string[];
}

export interface ProfileSelection {
  /** The profile to play, or `undefined` when no profile is supported. */
  profile: Profile | undefined;
  unsupported: UnsupportedProfile[];
}

/** A file a profile delivers: where to fetch it and what its bytes must be. */
export interface ResolvedReleaseFile {
  /** The distribution-relative path the charts name it by. */
  path: string;
  role: 'chart' | 'asset';
  /** Absolute URL: the blob, or the bundle that holds the slice. */
  url: string;
  sha256: string;
  size: number;
  mediaType: string;
  /** For a bundle slice: the byte range of `url` to read. */
  range?: { offset: number; length: number };
  /** For a chart: its MD5, which compatibility lookups key on. */
  md5?: string;
}

/**
 * The profile a reader with `capabilities` plays: the first optimized profile it supports, else the first original
 * one. A profile is supported when the reader has every capability the profile and its charts require. Profiles are
 * tried in the manifest's order, which is the publisher's preference: the Registry lists the smallest first and a
 * profile without loss after it, so a reader that lacks a codec lands on the next one it can decode (spec §4.5).
 */
export function selectManifestProfile(
  manifest: BMSPackageManifestV0,
  capabilities: ReadonlySet<string>,
  selectedChartId?: string,
): ProfileSelection {
  const charts = new Map(manifest.charts.map((chart) => [chart.chartId, chart]));
  const unsupported: UnsupportedProfile[] = [];
  const supported: Profile[] = [];
  for (const profile of manifest.profiles) {
    if (selectedChartId !== undefined && !profile.chartIds.includes(selectedChartId)) continue;
    const required = new Set(
      (selectedChartId === undefined ? undefined : profile.chartCapabilities?.[selectedChartId]) ??
        profile.requiredCapabilities,
    );
    for (const chartId of selectedChartId === undefined ? profile.chartIds : [selectedChartId]) {
      for (const capability of charts.get(chartId)?.requiredCapabilities ?? []) required.add(capability);
    }
    const missing = [...required].filter((capability) => !capabilities.has(capability));
    if (missing.length > 0) {
      unsupported.push({ profileId: profile.id, missingCapabilities: missing });
    } else {
      supported.push(profile);
    }
  }
  const profile = supported.find((found) => found.kind === 'optimized') ?? supported[0];
  return { profile, unsupported };
}

/**
 * The files `profile` delivers: its charts' source files, then its assets, with URLs resolved against `manifestURL`.
 * A chart's source file must carry a URL, which a validated manifest guarantees; a profile that names an unknown chart
 * or bundle throws, as a validated manifest never does.
 */
export function resolveProfileFiles(
  manifest: BMSPackageManifestV0,
  profile: Profile,
  manifestURL: string,
  selectedChartIds?: readonly string[],
): ResolvedReleaseFile[] {
  const sourceFiles = new Map(manifest.sourceFiles.map((file) => [file.path, file]));
  const charts = new Map(manifest.charts.map((chart) => [chart.chartId, chart]));
  const bundles = new Map((profile.bundles ?? []).map((bundle) => [bundle.id, bundle.blob]));
  const files: ResolvedReleaseFile[] = [];
  const selected = selectedChartIds === undefined ? undefined : new Set(selectedChartIds);
  const assets = selected === undefined ? undefined : new Set<string>();
  for (const chartId of profile.chartIds) {
    if (selected !== undefined && !selected.has(chartId)) continue;
    for (const path of charts.get(chartId)?.assetRefs ?? []) assets?.add(path);
    const chart = charts.get(chartId);
    const source = chart === undefined ? undefined : sourceFiles.get(chart.sourcePath);
    if (chart === undefined || source?.url === undefined) {
      throw new Error(`profile ${profile.id} names chart ${chartId}, which has no deliverable source file`);
    }
    files.push({
      path: chart.sourcePath,
      role: 'chart',
      url: new URL(source.url, manifestURL).href,
      sha256: source.sha256,
      size: source.size,
      mediaType: source.mediaType,
      md5: chart.md5,
    });
  }
  for (const asset of profile.assets) {
    if (assets !== undefined && !assets.has(asset.sourcePath)) continue;
    if (asset.blob !== undefined) {
      files.push({
        path: asset.sourcePath,
        role: 'asset',
        url: new URL(asset.blob.url, manifestURL).href,
        sha256: asset.blob.sha256,
        size: asset.blob.size,
        mediaType: asset.blob.mediaType,
      });
      continue;
    }
    const slice = asset.bundleSlice;
    const bundle = slice === undefined ? undefined : bundles.get(slice.bundleId);
    if (slice === undefined || bundle === undefined) {
      throw new Error(`profile ${profile.id} maps ${asset.sourcePath} to an unknown bundle`);
    }
    files.push({
      path: asset.sourcePath,
      role: 'asset',
      url: new URL(bundle.url, manifestURL).href,
      sha256: slice.sha256,
      size: slice.length,
      mediaType: slice.mediaType,
      range: { offset: slice.offset, length: slice.length },
    });
  }
  return files;
}

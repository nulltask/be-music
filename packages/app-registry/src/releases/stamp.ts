import type { BMSReleaseManifestV0, BlobDescriptor } from '@be-music/registry-schema';

/** What publishing fixes in a prepared manifest (docs/registry-spec.md sections 4.2 and 4.6). */
export interface ReleaseStamp {
  distributionId: string;
  trackId: string;
  releaseId: string;
  revision: number;
  publishedAt: string;
  /**
   * Where the Release's files are served: the HTTPS origin of the Delivery Worker, or `''` to serve them from the
   * Registry's own host with root-relative URLs (a deployment without a content host, and local runs).
   */
  contentOrigin: string;
  /** The chart IDs of an earlier Release of the Distribution, by the chart ID the preparation chose. */
  chartIds?: ReadonlyMap<string, string>;
}

/** The path under which the content host serves a Release's files and its Bemuse export. */
export const releaseContentPath = (releaseId: string) => `/releases/${releaseId}/`;

/** Whether `url` is relative to the manifest (no scheme, not root-relative): a file of the preparation. */
const isDocumentRelative = (url: string) => !/^[A-Za-z][A-Za-z0-9+.-]*:/.test(url) && !url.startsWith('/');

/**
 * The manifest of the Release a prepared manifest becomes: the IDs, revision and time publishing chose, a chart keeping
 * the ID it had in the Distribution's earlier Releases, and every URL relative to the preparation rebased onto the
 * Release's own delivery path, so the manifest can be served from any URL (section 4.4).
 */
export function stampReleaseManifest(prepared: BMSReleaseManifestV0, stamp: ReleaseStamp): BMSReleaseManifestV0 {
  const base = `${stamp.contentOrigin}${releaseContentPath(stamp.releaseId)}`;
  const url = (value: string) => (isDocumentRelative(value) ? `${base}${value}` : value);
  const blob = (descriptor: BlobDescriptor): BlobDescriptor => ({ ...descriptor, url: url(descriptor.url) });
  const chartId = (id: string) => stamp.chartIds?.get(id) ?? id;
  const { presentation, distributions } = prepared;
  return {
    ...prepared,
    distributionId: stamp.distributionId,
    trackId: stamp.trackId,
    releaseId: stamp.releaseId,
    revision: stamp.revision,
    publishedAt: stamp.publishedAt,
    sourceFiles: prepared.sourceFiles.map((file) => (file.url === undefined ? file : { ...file, url: url(file.url) })),
    charts: prepared.charts.map((chart) => ({
      ...chart,
      chartId: chartId(chart.chartId),
      ...(chart.presentation === undefined
        ? {}
        : {
            presentation: {
              ...(chart.presentation.preview === undefined ? {} : { preview: blob(chart.presentation.preview) }),
              ...(chart.presentation.banner === undefined ? {} : { banner: blob(chart.presentation.banner) }),
            },
          }),
    })),
    profiles: prepared.profiles.map((profile) => ({
      ...profile,
      chartIds: profile.chartIds.map(chartId),
      ...(profile.chartCapabilities === undefined
        ? {}
        : {
            chartCapabilities: Object.fromEntries(
              Object.entries(profile.chartCapabilities).map(([id, capabilities]) => [chartId(id), capabilities]),
            ),
          }),
      assets: profile.assets.map((asset) => (asset.blob === undefined ? asset : { ...asset, blob: blob(asset.blob) })),
      ...(profile.bundles === undefined
        ? {}
        : { bundles: profile.bundles.map((bundle) => ({ ...bundle, blob: blob(bundle.blob) })) }),
    })),
    ...(presentation === undefined
      ? {}
      : {
          presentation: {
            ...presentation,
            ...(presentation.preview === undefined ? {} : { preview: blob(presentation.preview) }),
            ...(presentation.artwork === undefined ? {} : { artwork: blob(presentation.artwork) }),
            ...(presentation.banner === undefined ? {} : { banner: blob(presentation.banner) }),
            ...(presentation.loudness === undefined
              ? {}
              : {
                  loudness: {
                    ...presentation.loudness,
                    referenceChartId: chartId(presentation.loudness.referenceChartId),
                  },
                }),
          },
        }),
    ...(distributions === undefined
      ? {}
      : {
          distributions: {
            ...distributions,
            ...(distributions.originalArchive === undefined
              ? {}
              : { originalArchive: blob(distributions.originalArchive) }),
            ...(distributions.compactArchive === undefined
              ? {}
              : { compactArchive: blob(distributions.compactArchive) }),
            ...(distributions.bemuse === undefined
              ? {}
              : {
                  bemuse: {
                    manifestURL: url(distributions.bemuse.manifestURL),
                    chartIds: distributions.bemuse.chartIds.map(chartId),
                  },
                }),
          },
        }),
  };
}

/** A blob a Release delivers, with the role it plays, for `release_blobs`. */
export interface ReleaseBlob {
  sha256: string;
  size: number;
  role: string;
  mediaType: string;
}

/**
 * Every blob a manifest gives a URL for: the Delivery Worker serves a Release's blob only if it is listed here
 * (section 9.2). A blob with several roles is listed once per role.
 */
export function releaseBlobsOf(manifest: BMSReleaseManifestV0, ownOnly = false): ReleaseBlob[] {
  const blobs = new Map<string, ReleaseBlob>();
  const add = (role: string, descriptor: { sha256: string; size: number; mediaType: string; url?: string }) => {
    if (ownOnly && !descriptor.url?.replace(/^https:\/\/[^/]+/, '').startsWith(releaseContentPath(manifest.releaseId)))
      return;
    blobs.set(`${descriptor.sha256} ${role}`, {
      sha256: descriptor.sha256,
      size: descriptor.size,
      role,
      mediaType: descriptor.mediaType,
    });
  };
  for (const file of manifest.sourceFiles) if (file.url !== undefined) add(`source-${file.role}`, file);
  for (const profile of manifest.profiles) {
    for (const asset of profile.assets) if (asset.blob !== undefined) add('asset', asset.blob);
    for (const bundle of profile.bundles ?? []) add('bundle', bundle.blob);
  }
  for (const { presentation } of manifest.charts) {
    if (presentation?.preview !== undefined) add('preview', presentation.preview);
    if (presentation?.banner !== undefined) add('banner', presentation.banner);
  }
  const { presentation, distributions } = manifest;
  if (presentation?.preview !== undefined) add('preview', presentation.preview);
  if (presentation?.artwork !== undefined) add('artwork', presentation.artwork);
  if (presentation?.banner !== undefined) add('banner', presentation.banner);
  if (distributions?.originalArchive !== undefined) add('original-archive', distributions.originalArchive);
  if (distributions?.compactArchive !== undefined) add('compact-archive', distributions.compactArchive);
  return [...blobs.values()];
}

/** Title, artist, genre and the charts' subtitles, each once, as the track search matches them: NFKC, lower case, one space between words. */
export function trackSearchText(track: {
  readonly title: string;
  readonly artist: string;
  readonly genre?: string | undefined;
  readonly subtitles?: readonly string[] | undefined;
}): string {
  return [track.title, track.artist, track.genre ?? '', ...new Set(track.subtitles)]
    .join(' ')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

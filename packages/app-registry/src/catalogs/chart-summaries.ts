import type { BMSReleaseManifestV0, CatalogChart } from '@be-music/registry-schema';

/** What a chart revision records beside its hashes, for search results and resolution. */
export function chartMetadata(
  chart: Pick<
    BMSReleaseManifestV0['charts'][number],
    'title' | 'subtitle' | 'artist' | 'mode' | 'difficulty' | 'level' | 'bpm' | 'durationMs'
  >,
) {
  const { title, subtitle, artist, mode, difficulty, level, bpm, durationMs } = chart;
  return { title, subtitle, artist, mode, difficulty, level, bpm, durationMs };
}

/** Selects playable chart metadata from a fixed release manifest for catalog entries. */
export function catalogChartsOf(manifest: BMSReleaseManifestV0): CatalogChart[] {
  const deliverable = new Set(manifest.profiles.flatMap(({ chartIds }) => chartIds));
  return manifest.charts
    .filter(({ chartId }) => deliverable.has(chartId))
    .map(
      ({
        chartId,
        format,
        sourcePath,
        sha256,
        md5,
        chartFingerprint,
        requiredCapabilities,
        noteCount,
        presentation,
        ...chart
      }) => {
        const preview = presentation?.preview ?? manifest.presentation?.preview;
        const banner = presentation?.banner ?? manifest.presentation?.banner;
        return {
          chartId,
          format,
          sourcePath,
          sha256,
          md5,
          chartFingerprint,
          requiredCapabilities,
          noteCount,
          ...(preview === undefined && banner === undefined ? {} : { presentation: { preview, banner } }),
          ...chartMetadata(chart),
        };
      },
    );
}

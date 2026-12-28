import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { chartMetadata } from '../catalogs/chart-summaries.ts';
import { archiveIndexKey, blobKey } from '../storage/blob-key.ts';
import { isArchiveRole } from './archive-rights.ts';
import { releaseBlobsOf, type ReleaseBlob } from './stamp.ts';

/** A chart of a Release as publishing writes it to `charts`, `chart_revisions` and `release_charts`. */
export interface ReleaseChartRow {
  chartId: string;
  revisionId: string;
  path: string;
  sha256: string;
  md5: string;
  fingerprint: string;
  format: string;
  metadata: string;
}

/** The chart rows of a Release's manifest, in its order; `newRevisionId` is asked once for each. */
export function releaseChartRows(
  charts: BMSReleaseManifestV0['charts'],
  newRevisionId: () => string,
): ReleaseChartRow[] {
  return charts.map((chart) => ({
    chartId: chart.chartId,
    revisionId: newRevisionId(),
    path: chart.sourcePath,
    sha256: chart.sha256,
    md5: chart.md5,
    fingerprint: chart.chartFingerprint,
    format: chart.format,
    metadata: JSON.stringify(chartMetadata(chart)),
  }));
}

/** A blob of a Release as publishing writes it to `blobs` and `release_blobs`: with the R2 key that holds it. */
export interface ReleaseBlobRow extends ReleaseBlob {
  key: string;
}

/**
 * The rows of the blobs a Release delivers itself. A ZIP is kept as the index it is made from when `indexed` names it;
 * without `indexed` (the preparation stored them moments ago) every ZIP is.
 */
export function releaseBlobRows(manifest: BMSReleaseManifestV0, indexed?: ReadonlySet<string>): ReleaseBlobRow[] {
  return releaseBlobsOf(manifest, true).map((blob) => ({
    ...blob,
    key:
      isArchiveRole(blob.role) && (indexed?.has(blob.sha256) ?? true)
        ? archiveIndexKey(blob.sha256)
        : blobKey(blob.sha256),
  }));
}

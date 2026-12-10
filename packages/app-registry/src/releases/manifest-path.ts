/** An immutable manifest object. The original keeps its publication-time key. */
export const releaseManifestKey = (releaseId: string, metadataDigest?: string) =>
  metadataDigest === undefined
    ? `releases/${releaseId}/manifest.json`
    : `releases/${releaseId}/manifest-${metadataDigest}.json`;

/** The publication-time URL, or the immutable URL of an enriched manifest for the same release. */
export const releaseManifestPath = (distributionId: string, revision: number, metadataDigest?: string | null) =>
  `/v0/distributions/${distributionId}/releases/${revision}/manifest${metadataDigest == null ? '' : `?metadata=${metadataDigest}`}`;

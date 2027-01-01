import type { Row } from '../db/rows.ts';

/** An immutable manifest object. The original keeps its publication-time key. */
export const releaseManifestKey = (releaseId: string, metadataDigest?: string) =>
  metadataDigest === undefined
    ? `releases/${releaseId}/manifest.json`
    : `releases/${releaseId}/manifest-${metadataDigest}.json`;

/** The object of the manifest a Release is served with now: the published one, or the copy made since. */
export const currentManifestKey = (release: Row<'releases', 'id' | 'manifest_key' | 'metadata_manifest_digest'>) =>
  release.metadata_manifest_digest === null
    ? release.manifest_key
    : releaseManifestKey(release.id, release.metadata_manifest_digest);

/** The publication-time URL, or the immutable URL of an enriched manifest for the same release. */
export const releaseManifestPath = (distributionId: string, revision: number, metadataDigest?: string | null) =>
  `/v0/distributions/${distributionId}/releases/${revision}/manifest${metadataDigest == null ? '' : `?metadata=${metadataDigest}`}`;

/** The R2 key of a blob in the artifacts bucket: content-addressed, so a file stored once serves every release. */
export const blobKey = (sha256: string) => `blobs/${sha256}`;

/**
 * The R2 key of the index of a ZIP the Registry serves without storing it: the files it holds, by the SHA-256 the ZIP
 * has (docs/registry-spec.md section 4.4).
 */
export const archiveIndexKey = (sha256: string) => `archives/${sha256}.json`;

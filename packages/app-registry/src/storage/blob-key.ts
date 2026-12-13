/** The R2 key of a blob in the artifacts bucket: content-addressed, so a file stored once serves every release. */
export const blobKey = (sha256: string) => `blobs/${sha256}`;

/**
 * The proof that goes with a claimed file (docs/registry-spec.md section 5.1, ADR 0051): the SHA-256 of these bytes
 * followed by the file's. A file's SHA-256 is public (a manifest lists it for every original), so it cannot show that
 * the claimant has the file; this digest can be made only from the whole file, and one made for a draft says nothing
 * to another.
 */
export function claimProofPrefix(draftId: string): Uint8Array {
  return new TextEncoder().encode(`be-music-registry-claim-v1\n${draftId}\n`);
}

/** A file this short is sent as it is: claiming it saves nothing worth a request. */
export const CLAIM_MIN_BYTES = 1024;

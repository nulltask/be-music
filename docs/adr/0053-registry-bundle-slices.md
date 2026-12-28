[日本語版](./0053-registry-bundle-slices.ja.md)

# Store small assets in their delivery bundles

## Context

A player fetches a bundle in one request. Keeping each member separately duplicates its bytes. Reassembling the bundle on every play would move hundreds of reads onto the playback path. Upload claims, later preparations and ZIP downloads still need to read a file by its own SHA-256.

## Decision

Keep the bundle whole. When a new original or converted asset goes into a bundle, create a zero-byte R2 object at its individual `blobs/{sha256}` key. Its custom metadata records the bundle hash, total bytes, offset and length. Readers translate file ranges into bounded bundle ranges. Delivery still checks the requested hash against the release before resolving its location. A reference grants no access to adjacent bytes.

Use a conditional write so an existing object wins, including a file already held in another bundle. A bundle itself always writes its full bytes, even if the same content was previously a member. This keeps references one level deep. Existing full objects remain usable without migration.

## Consequences

- The preparation keeps candidates under an attempt-specific prefix until all profiles have settled. It deletes temporary copies after writing the final locations, then releases staging. Failed attempts can leave temporary objects for preparation GC.
- Playback keeps the same URLs and bundle reads. An individual member needs a lookup and a range read. ZIP downloads can make two R2 requests per member. Temporary writes and metadata objects increase the operation count.
- GC must follow live references to their bundles, including those from other revisions. Deploy readers before enabling writers across mixed Worker versions. A rollback to readers unaware of slices requires materializing individual files first.
- A file may still occur in several different bundles. Small video outputs written directly by the video converter remain standalone.

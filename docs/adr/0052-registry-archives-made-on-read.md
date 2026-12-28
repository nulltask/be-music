[日本語版](./0052-registry-archives-made-on-read.ja.md)

# Keep an index of a release's ZIP and make the ZIP when it is read

## Context

A release whose originals may be downloaded offers them as a ZIP, and a compact ZIP of the converted files beside it. The preparation built each ZIP from the files' blobs and stored it as a blob of its own.

- A ZIP holds every byte of its files again. In the preview Registry (2026-12-13) the ZIPs were 2.3 GB of 7.4 GB of blobs, the largest single class, and about as much as every individually stored file together.
- A changed release makes a new ZIP of mostly unchanged files, so content addressing does not share anything between revisions.
- The ZIP is stored (uncompressed) entries with UTF-8 names and one fixed timestamp, and each local header carries the entry's CRC-32 and size. Nothing in it depends on when or how it was built. (Later, each entry took its file's own time from the upload instead, which the index records; it still does not depend on when the ZIP is built. See the specification §4.4.)

## Decision

The Registry stores no ZIP. The preparation stores the ZIP's index, `archives/{sha256}.json`: the entries in order, each with its path, size, CRC-32, the SHA-256 of the blob that holds its bytes and, where the upload recorded one, the file's time. The Delivery Worker makes the ZIP from the index and the blobs as the response is read.

```mermaid
sequenceDiagram
  participant P as Preparation
  participant R as R2
  participant D as Delivery Worker
  participant C as Client
  P->>R: Read each file once (SHA-256 of the ZIP)
  P->>R: Put archives/{sha256}.json
  C->>D: GET /releases/{id}/files/{sha256}, Range
  D->>R: Get the index
  D->>R: Get the blobs, or the stretches, the range covers
  D-->>C: Headers made here, file bytes from the blobs
```

- **Same contract**: the manifest still describes the ZIP as a blob (`sha256`, `size`, `url`). The bytes served are the bytes the preparation hashed, so a client that verifies the SHA-256 keeps working, and the manifest schema does not change.
- **Byte ranges**: the place of every byte follows from the index alone, so a range is answered without the bytes before it: headers that fall in the range are made, and each file is read from R2 with the stretch the range covers. A download resumes as it does for a stored file, with the same `ETag`.
- **Reading ahead**: small files are read several at a time and a large one as a stream of its own, as the preparation reads them.
- **Publishing**: the check that a release's objects exist covers the index and the blobs of all entries in both indexes, since a ZIP is only as complete as the blobs under it.
- **Stored ZIPs**: a ZIP stored whole by an earlier preparation has no index and is served as the stored blob. Nothing is migrated or deleted by this change.

## Trade-offs

- **Read costs before [ADR 0053](./0053-registry-bundle-slices.md)**: a ZIP of 1,200 files is 1,200 reads in one invocation. The Worker's subrequest limit is already raised for the preparation, the bytes pass through without being copied into memory, and downloads of whole ZIPs are rare beside the reads of a play.
- **A missing blob breaks the download midway**: the response has started by the time a later file is read. Publishing checks the blobs, and a blob GC must keep every blob an index of a live release names; undelivered originals are kept for that reason too.
- **The preparation still reads every file once**: the ZIP's SHA-256 is part of the manifest, so it is computed, but nothing is written back. The second read, which stored the ZIP, is gone.
- **Considered**: storing the ZIP and dropping the individual originals instead (rejected: the claims of ADR 0051, the conversions and the bundles all read originals by SHA-256, and ranged reads into a ZIP would tie every reader to one release's layout); compressing the ZIP (rejected: BMS files are mostly audio and images that do not compress, and compressed entries would lose the fixed layout that makes ranges and the on-read build possible); a ZIP without a declared SHA-256, with a data descriptor after each entry (rejected: it changes the manifest's contract and still needs the CRC-32s).

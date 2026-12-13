[日本語版](./0051-registry-upload-claims.ja.md)

# Skip the upload of a file the Registry holds, on proof of possession

## Context

The Registry stores every file as a content-addressed blob (`blobs/{sha256}`), so two releases with the same file share one object. The browser still sent every byte of every registration: an updated BMS re-sent its unchanged keysounds and videos, hundreds of megabytes that the preparation then found it already had.

- The server learns a file's SHA-256 only after the file arrives, so it cannot say beforehand that it has it.
- A published manifest lists the SHA-256 of every original file of a release, including originals nobody may download (`originalDownload` is off by default). "The Registry has this hash" therefore must not be enough to obtain the file: anyone could add a stranger's undownloadable original to their own draft and publish it with downloads on.

## Decision

The browser hashes each file before sending it and claims it with `POST /v0/drafts/:id/upload-claims`. The Registry takes a claim when it holds a blob of that SHA-256 and size and the claim proves the sender has the file's bytes. A taken file is not sent. Everything else is sent as before.

```mermaid
flowchart TD
  F[File to send] --> S{1 KiB or more,<br/>not partly sent?}
  S -- no --> U[Send]
  S -- yes --> H[Hash in a Web Worker]
  H --> C[upload-claims]
  C --> T{Blob held and<br/>proof matches?}
  T -- yes --> D[Done, nothing sent]
  T -- no --> U
```

- **Scope**: every blob of the Registry, whichever publisher stored it. The proof makes the scope safe, so no per-publisher index of blobs is needed.
- **Proof**: the SHA-256 of `be-music-registry-claim-v1\n{draftId}\n` followed by the file's bytes. It cannot be computed from the file's own SHA-256, and a proof made for one draft is useless for another. The Worker reads the whole blob to check it and compares digests in constant time.
- **One answer for every miss**: a missing blob, a wrong size and a wrong proof are all left out of the answer in the same way. How much a request checks depends only on the sizes the claims declare, so the list of deferred files says nothing about what the Registry holds.
- **Records**: a claimed file is an `upload_sessions` row with `source = 'blob'`. The scan and the preparation read it from `ARTIFACTS` and never copy it; the manifest, the bundles and the ZIPs come out as they would for a sent file.
- **Best effort in the browser**: claiming is skipped for files under 1 KiB and for partly sent files, and any failure of hashing or of the request falls back to sending.

## Trade-offs

- **The Worker reads what the browser does not send**: a claim costs an R2 read and a hash of the blob in the Worker, up to 512 MiB a request, instead of an upload. That is cheaper than receiving and storing the bytes, and it is rate-limited as an upload.
- **The browser hashes every file twice over**: files up to 16 MiB go through Web Crypto; larger ones through the incremental SHA-256 of `@be-music/shared-utils/hash`, since Web Crypto takes a message whole. A first registration pays this for nothing.
- **Existence is not fully hidden**: someone with the exact bytes learns that the Registry holds them, and the time a claim takes may differ between a missing blob and a wrong proof. Neither gives access to bytes the claimant lacks.
- **A claimed blob must outlive its draft's preparation**: nothing deletes blobs today. A future blob GC must treat a completed `source = 'blob'` session of a live draft as a reference; a blob gone anyway fails the job for good and names the file to upload again.
- **Considered**: matching on the hash alone (rejected: the hole above); reuse within one publisher through `release_blobs` (rejected: undelivered originals are not listed there, so it would match almost nothing, and it misses files shared across publishers); a proof over sampled ranges of the file (rejected: silence and headers make samples guessable, and the samples would not fit a JSON request).

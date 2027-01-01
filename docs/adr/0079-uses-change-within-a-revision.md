[Japanese version](./0079-uses-change-within-a-revision.ja.md)

# 0079: Change the permitted uses of a release within its revision

## Context

A release records which uses its publisher permits, and its manifest carries them. A manifest is immutable, so a publisher who wanted to stop the downloads of a track, or to allow them later, had to publish a new revision. Nothing in the files had changed, yet the track got a new revision number and a new release, and the earlier release went on offering its ZIP.

The Registry already replaces the manifest of a release in one case. When chart metadata is computed again, it stores a copy of the manifest with the new values and serves that copy under `?metadata={digest}` ([Registry specification §4.6](../registry-spec.md#46-url-examples)).

Not every use can change that way. Whether files may be converted decides which sounds and videos a player receives, and web playback is what a release is published for.

## Decision

**Downloads and delivery through Bemuse can change after publication, and the revision stays.** The release gets a copy of its manifest with the new rights, by the mechanism chart metadata already uses. The files, the charts and the play stay as they are.

**The other two uses stay fixed.** Changing conversion takes a new revision. To stop web playback, the publisher makes the release private.

**A use that ends stops at once; a use that is added waits until its data is ready.** A job makes the ZIPs or the Bemuse export, and the release goes on as it was until the job is done. If the job fails, nothing about the release changes.

**The manifest and the release's row change together.** Both record the rights. One database batch switches both, and it does nothing if the release changed after it was read.

**Every change adds a rights declaration.** It records who declared what, when, and under which version of the terms. Earlier declarations stay.

The alternatives were:

- **Keep requiring a new revision.** The revision number would go on saying that something changed in the files when nothing did, and ending a use would still leave the earlier release to be taken down.
- **Keep the rights only in the database** and leave the manifest as published. A client reads the manifest, which would offer a ZIP that the Registry refuses.
- **Allow every use to change.** A change of conversion replaces the sounds and videos of a release, so the same revision would deliver different files.

## Consequences

- The manifest as published stays readable without the query parameter, because a stored catalog may name it with its digest. It still states the old rights. The files of a use that ended are no longer served, whichever manifest names them.
- `GET /v0/releases/:id/manifest` returns the current manifest, and so do catalogs and release details through `manifestURL`. An add-on chart builds on the current manifest of its main BMS.
- The Registry cannot take back files that people have already downloaded. The page says so beside the setting.
- A release with converted files stops serving its original sounds when downloads end, except while an add-on plays them.
- A use can be added only if the Registry still has every file of the release. Otherwise the page asks for an update of the track.
- A release held by a rights report can end a use, but cannot add one until the report is decided.
- The change is made on the page of the published registration. The public API has no operation for it.

[Japanese version](./0071-versions-start-at-zero.ja.md)

# 0071: Set every version to 0, and skip data another version wrote

## Context

Be-Music puts a version on most of the data it writes: replays, option programs, NONSTOP stitching rules, browser storage, the skin API, Registry manifests and reports, and HTTP APIs. Until December 2026 these numbers had grown apart. Some formats said `0`, meaning "still being defined". Others had reached `3`, `4` or `9` within weeks, although nothing about them was more settled.

Each old number also kept code alive: branches that read earlier shapes, conversions of renamed values, jobs that filled in old rows, and redirects from old URLs. That code had to be tested with every change, and a mistake in it changed the results of plays nobody could play again.

Be-Music is still in its public beta. Its services say that data may be deleted, and its APIs say that they may change.

## Decision

**Every version Be-Music assigns is `0` (`0.0.0`, `v0`) until its format is declared stable.** While a version is `0`, the format may change without the number moving.

**A reader accepts only the versions it knows, and checks the whole shape besides the number.** At version 0 the number alone does not say which shape the data has. A missing version counts as an unknown one.

**Data that cannot be read is skipped.** Skipping never stops the rest of the screen, page or job. It never deletes what a player or publisher made. What can be made again is made again.

**No code converts what earlier versions wrote.** This includes data written before this decision.

**The first stable version takes a number that no stored data can still carry.** For most formats that is not `1`: replays recorded in 2026 name stitching rules up to `9`, so the first stable rules are `10`. [Versioning and migration](../versioning.md) lists the number for each format.

**Each kind of data has its migration strategy written down before its first stable version.** The strategy depends on whether the data can be made again, whether the change affects results, and who else reads it. [Versioning and migration](../versioning.md) holds the strategies and the steps of a version change.

The alternatives were:

- **Keep the numbers and only stop adding branches.** The numbers would go on suggesting a promise that Be-Music does not make, and the existing branches would stay.
- **Convert the data of the beta once.** The replays that differ most are those whose judging rules changed. Converting one means keeping its old rules, which is the code this decision removes.

## Consequences

- Replays and course replays recorded before this change cannot be played or judged again, in the browser and from the Scoreboard. The scores already stored on the Scoreboard stay, since its pages read the stored figures.
- Local best records of charts whose content an option changed start again.
- A draft in the Registry has to be scanned and prepared again. A release published earlier stays playable, but its ZIP downloads stop until their indexes are written again.
- Skins that declare API revision `1` are refused, and have to be built against the current SDK.
- Some versions stay as they are, because Be-Music does not choose them: IndexedDB database numbers, which cannot be `0`, npm package versions, the versions of external formats, and the beatoraja release a replay names ([ADR 0070](./0070-beatoraja-release-rules.md)).
- From the first stable version of a format on, dropping its older versions is a decision of its own. This one covers only the time before.

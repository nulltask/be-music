[Japanese version](./versioning.ja.md)

# Versioning and migration

This page lists every version Be-Music puts on its own data and APIs, what a reader does with another version, and how to migrate when a version changes. [ADR 0072](./adr/0072-versions-start-at-zero.md) records why every version is `0` today.

## 1. Rules

1. **`0` is the development version.** The format may change while the number stays. No migration is written for such a change.
2. **A reader accepts only the versions it knows.** It also checks the complete shape, since two shapes can both say `0`. A missing version is an unknown version.
3. **Unreadable data is skipped.** One unreadable record does not stop the records beside it. A file the user picked, a submission and an HTTP request answer with an error that says why.
4. **Skipping deletes nothing that a person made.** Caches, measurements and indexes that Be-Music can make again may be replaced. Two cases need care, and section 4 describes them: a store kept as one document, and a replay slot that cannot be read as a slot.
5. **A number is never used twice.** The first stable version is above every number that stored data may still carry. The tables below give it as "First stable".
6. **Declaring a format stable is a decision of its own.** The pull request sets the number, pins an example file in the tests, and says so in the changeset. The project owner decides it for each format.

## 2. Choosing a strategy

From the first stable version on, a change that a current reader would misread needs a new version. An added optional field that older readers can ignore does not, except where the version is a [semantic version](https://semver.org/). Be-Music JSON, the Registry manifest and replays raise the minor version for it. A replay's minor version also tells a reader what it cannot read: the readers of replays refuse a field they do not know ([ADR 0075](./adr/0075-replay-unknown-fields.md)). The strategy follows from three questions.

```mermaid
flowchart TD
  start[A stable format changes] --> derived{Can Be-Music make the data again?}
  derived -->|Yes| regenerate[Regenerate]
  derived -->|No| outside{Does someone else's code read or write it?}
  outside -->|Yes| parallel[Run both versions]
  outside -->|No| results{Does the change affect the result of a play?}
  results -->|Yes| rules[Keep the old rules]
  results -->|No| convert[Convert]
```

- **Regenerate.** Raise the version. A reader treats the old data as absent, and the usual path writes it again. No conversion code is written.
- **Convert.** Write one pure function from version `n` to `n + 1`, and run the functions in order where the data is read. Everything behind that boundary sees only the newest shape. A version whose data can no longer exist loses its function.
- **Keep the old rules.** The data names the rules it was made under, and each version of the rules stays in the code as long as such data exists. New data always uses the newest rules. The version is read in one place, where the rules are chosen.
- **Run both versions.** The new version is served beside the old one. Announce when the old one ends, measure its use, and then remove it.

## 3. Plays and charts

| Data                                                         | Version now                                                       | First stable | Another version today                                       | When a stable version changes                                                                                              |
| ------------------------------------------------------------ | ----------------------------------------------------------------- | ------------ | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Replay and course replay (`version`)                         | `0.0.0`                                                           | `1.0.0`      | Not played, judged or accepted                              | A minor version adds fields. A major version is converted while parsing; the stored file stays as recorded                 |
| Long-note semantics (`play.rules.longNotes`)                 | `0`                                                               | `2`          | The replay is refused                                       | Keep the old rules                                                                                                         |
| Judge rulesets (`lr2/0`, `beatoraja/0`, `dx/0`, `plugout/0`) | `/0`                                                              | `/2`         | The stored result is ignored and the replay is judged again | Judge again (see below)                                                                                                    |
| Rules of each source (`play.rules.versions`)                 | `lr2` `beta3 100201`, `beatoraja` `0.9.0`, `dx` and `plugout` `0` | —            | The replay is refused                                       | Keep the old rules, as [ADR 0070](./adr/0070-beatoraja-release-rules.md) decides for beatoraja                             |
| NONSTOP stitching (`nonstop.stitch`)                         | `0`                                                               | `10`         | The course replay is refused                                | Keep the old rules, since they fix when each input falls                                                                   |
| Chart option program                                         | `0`                                                               | `5`          | The replay is refused                                       | Convert if the meaning stays, otherwise keep the old rules                                                                 |
| Play option program                                          | `0`                                                               | `4`          | The replay is refused                                       | Convert if the meaning stays, otherwise keep the old rules                                                                 |
| Chart fingerprint and play fingerprint                       | `bmfp0`                                                           | `bmfp2`      | Another key, so nothing is found under it                   | Compute again from the chart (see below)                                                                                   |
| Course fingerprint                                           | `bmcourse0`                                                       | `bmcourse1`  | Another key, so nothing is found under it                   | Compute again from the stages' fingerprints                                                                                |
| Be-Music JSON (`format`)                                     | `0.0.0`                                                           | `1.0.0`      | The file is refused as a chart                              | A minor version adds optional fields. A major version is converted while parsing ([Versioning](./json-spec.md#versioning)) |

**Rulesets.** A replay is the record of a play, and a result is computed from it. A corrected stable ruleset therefore raises its version and judges the stored replays again. Results of two versions are never ranked together: the Scoreboard counts a result only if its ruleset still has the version it was judged by ([Scoreboard §6](./scoreboard.md#6-scoring-rules)). The Scoreboard has no job that judges its stored replays again; it needs one before the first stable ruleset. Until a replay is judged again, its play has no place under that ruleset, and its page still shows the earlier figures.

The versions are in one table, `RULESET_REVISIONS` (`packages/player-engine/src/ruleset/definitions.ts`). A stored personal best does not name the version of its plays, so the change that raises one also computes the bests of the ruleset again in a migration, as `0032_repair_personal_bests.sql` did, from the results of the new version alone. Run the file again after the deployment, because the Worker still running between the two stores bests of the earlier version. A test in `src/scoring/bests.test.ts` of the Scoreboard lists the versions the stored bests are of, so a raised one fails it and points here.

**Fingerprints.** The Registry stores chart files and can compute new fingerprints for them ([Registry operations §5.3](./registry-operations.md#53-computing-fingerprints-again)). The Scoreboard stores fingerprint documents, not chart files, so it cannot do so alone. During a change, players send the old and the new fingerprint of a chart together, the Registry supplies the pairs of its own charts, and the Scoreboard moves scores to the new one. A chart nobody sends stays under its old fingerprint and keeps its scores there.

## 4. Browser storage

| Data                                                         | Version now       | First stable | Another version today                                                            | When a stable version changes                                                          |
| ------------------------------------------------------------ | ----------------- | ------------ | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Settings, on the device and in the account                   | `0`               | `2`          | Read as no settings; an unknown value alone falls back to its default            | Convert when read; the next save writes the new version                                |
| LR2 skin choices                                             | `0`               | `2`          | Read as none                                                                     | Convert when read                                                                      |
| Best records and their option profiles (`v0:`)               | `0`               | `4`          | Read as none                                                                     | Convert when read                                                                      |
| Dan ranks and play totals                                    | `0`               | `1`          | Read as none                                                                     | Convert when read                                                                      |
| Made, imported and recent courses, recent plays              | `0`               | `2`          | Read as none                                                                     | Convert when read                                                                      |
| Replay slots (`REPLAY_SLOT_STORAGE_REVISION`)                | `0`               | `2`          | A readable slot stays listed, and playing its replay says that it cannot be read | Convert when the database opens, with one step per version (`replay-slot-revision.ts`) |
| Plays waiting for the Scoreboard, and the bests it has taken | `0`               | `1`          | Left where it is, not sent                                                       | Convert when read                                                                      |
| Offline copies of folders                                    | `v0`              | `v2`         | Listed as incomplete, for the player to delete or make again                     | Convert if the files stay as they are, otherwise ask the player to copy again          |
| Folder snapshots                                             | `0`               | `2`          | The folder is walked                                                             | Regenerate                                                                             |
| Loudness measurements                                        | `0`, `-v0`        | `4`          | The sound is measured again                                                      | Regenerate                                                                             |
| Files kept from other sites, fonts and the default SoundFont | `v0`              | `v4`         | The old cache is deleted and the files are fetched again                         | Regenerate                                                                             |
| Parsed charts                                                | The build's stamp | —            | The store is cleared                                                             | Regenerate with every build                                                            |

**One registry.** `packages/app-play/src/player-storage.ts` lists every `localStorage` key, IndexedDB database and cache of the player, with what it holds, its version, and whether each account has its own or all accounts on the browser share it. For an account's own it also says what happens when a guest is merged into the account. The player stores a value only under a name from this list. Offline copies of folders are files in the origin private file system, so they are not in it.

**Stores kept as one document.** Settings, best records, dan ranks, play totals and LR2 skin choices are each one document, so a save after an unreadable read would replace all of it. The player therefore does not save over a document that a newer version of the player wrote: one whose version is above its own and at least the first stable version. It meets one when two tabs run different builds, or after a deploy is rolled back. What changes in such a document during the visit then stays in memory, and settings are not sent to the account. The favorites and the lists of the library have keys of their own and are still stored. A document with a number from before versions started at `0`, such as best records of version `3`, is replaced by the next save, because no player reads it any more. Made courses are not protected yet: `course-maker-store.ts` saves over a record of another version. It needs the same check before the first stable version.

**Long absences.** A browser may skip many versions between two visits, so conversions run in a chain from any stable version.

**Replay slots.** A record that cannot be read as a slot cannot be listed or deleted by the player, so it is removed with its replay when the database opens. A slot whose replay alone cannot be read stays, and the player deletes it.

## 5. Skin API

A skin's `apiVersion` is `0` now, and the first stable one is `2`. A skin that names another version is refused, and the message lists the versions the player runs. When a stable version changes, run both versions, with an adapter for the older one.

A skin is built by its author, so a new API version cannot reach it by itself. The player keeps running the previous version for at least one release that also runs the new one.

## 6. Services

| Data                                            | Version now      | First stable     | Another version today                                                  | When a stable version changes                                                 |
| ----------------------------------------------- | ---------------- | ---------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Registry manifest and catalog (`schemaVersion`) | `0.0.0`          | `1.0.0`          | Refused; a draft is prepared again                                     | A minor version adds optional fields. A major version runs beside the old one |
| Registry scan report                            | `0`              | `2`              | The draft has to be scanned again                                      | Regenerate from the draft's files                                             |
| Registry ZIP index                              | `0`              | `2`              | The ZIP is not served; preparing the same files writes the index again | Regenerate from the release's files, before the reader changes                |
| Note count (`be-music-unconditional-v0`)        | `v0`             | `v2`             | Kept as published                                                      | Count again in new releases; a published manifest does not change             |
| Conversion recipes (`web-opus-0` and others)    | `-0`             | `-4`             | Not reused; the file is converted again                                | Regenerate in new releases; a published release keeps its files               |
| Registry catalog snapshots (`CATALOG_BUILDER`)  | `0`              | —                | The catalog is built again when it is next read                        | Regenerate                                                                    |
| Registry API                                    | `/v0`            | `/v1`            | No route                                                               | Run both versions                                                             |
| Scoreboard API                                  | `/api/v0`        | `/api/v1`        | No route                                                               | Run both versions                                                             |
| Scoreboard public charts                        | `/api/public/v0` | `/api/public/v1` | No route                                                               | Run both versions                                                             |
| Generated avatar (`?v=g0`)                      | `g0`             | `g4`             | The current image is served                                            | Regenerate; the version is only in the URL, to leave old caches behind        |

**A published release never changes.** Its manifest is immutable and named by its digest, so no migration rewrites it. A reader of a new major version has to read the old one too, or the release has to be published again. The manifest's first stable version can be `1.0.0` because only drafts carried that label before; they have to be prepared again or deleted first.

**Conversion recipes and catalog snapshots** number the code that made them, and what they made stays in use for as long as the number does. Rule 1 therefore does not cover them: a change of what they make needs a new number during development too. A recipe takes `-4`, then the numbers after it, which does not declare it stable. `CATALOG_BUILDER` rises by one. A test records a digest of each recipe and of what the catalogs list and say, and fails until the author has either raised the number or recorded that the output is the same. The digest of a recipe covers its parameters, FFmpeg arguments and toolchain, but not the code of the two Node commands that compress SoundFonts and render previews: a change there needs the author's own judgment.

**Database tables** have no version in their rows. A table changes through a numbered SQL migration, which runs before the code that needs it. To drop a column, first deploy the code that no longer reads or writes it, and drop the column in a later migration. The Deploy workflow applies every migration before it deploys any code, so the code of the branch as it was runs on the new database for some minutes. CI therefore compares the database that the migrations leave with those of `main` and `devel` (`scripts/database/check-migrations.ts`, `pnpm run check:migrations`) and refuses a migration that drops or renames what that code declares, changes a column's type, makes one required, or adds a required one without a default. To drop a table or a column:

1. Leave it out of the code and of the Drizzle schema, whose queries name every column, and list it under `retired` in the package's `database.json`. A required column first needs a default.
2. Once `main` runs that code, drop it in a migration and take it off the list.

A migration whose change the running code can take anyway says so in a comment: `-- running code may lose: table.column`. The check does not see a narrower `check` constraint, a new unique index or a trigger that refuses what the running code writes, nor a change of what a value means.

**R2 objects** are not covered by a SQL migration. A change of their shape needs a job that rewrites them, or a reader for both shapes until the job has finished.

## 7. Tools

| Data                                          | Version now | First stable | Another version today                                          | When a stable version changes                                          |
| --------------------------------------------- | ----------- | ------------ | -------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Benchmark snapshot (`schemaVersion`)          | `0`         | `2`          | Nothing is compared, and the report shows only the new figures | Regenerate; the first run after the change has nothing to compare with |
| Compatibility trace (`semanticsVersion`)      | `0`         | `2`          | The test fails                                                 | Record the expected file again and review the difference               |
| Test hook of the player page                  | `0`         | `2`          | The test fails                                                 | Change the hook and its tests together                                 |
| Options dialog layout (`options-layout.json`) | `0`         | —            | The build's tests fail                                         | Change the file and its reader together, since they ship together      |

A benchmark case's `revision` says which work the case measures. It rises as [AGENTS.md](../AGENTS.md) describes and is not a format version.

## 8. Changing a version

1. Name the data, its strategy from section 2, and who still holds data of the old version.
2. Change the constant, the writer and the reader in one pull request. For services, deploy a reader for both versions first and the new writer after it, so that a rollback can still read what was written.
3. Add tests: the new version is written; the old version is converted, judged by its own rules or skipped, whichever the strategy says; a version above the newest is skipped; and one unreadable record leaves its neighbours alone.
4. Keep an example file of every stable version that is still read, and never edit it. For replays, the judge rulesets and NONSTOP stitching, these are the [golden replays](../test/regression/README.md#golden-replays): their test fails when judging or stitching changes under the same version, and says whether to record them again or to raise the version.
5. Update this page, the format's specification and the changeset. The changeset says what users lose or have to do again.
6. When old support ends, first check that no data of that version is left, or announce its end. Then remove the reader, its example file and its row here.

## 9. Not covered

These numbers are not versions that Be-Music defines for its data:

- npm package versions, which Changesets assigns.
- Versions in external formats and APIs, such as bmson's `version`, ZIP and DXA headers, or the BMS SEARCH API.
- IndexedDB database numbers and the numbers of SQL migrations. An IndexedDB number rises only when object stores are added or removed, and it starts at `1` because `open` refuses `0`.
- Counters such as a draft's `generation`, which tell one edit from the next.
- Versions of the tools Be-Music ships or runs, such as FFmpeg.
- The draft number of the Registry's terms.

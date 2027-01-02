[日本語版](./registry-spec.ja.md)

# Be-Music Registry implementation specification

> Status: draft (0.0-draft.4, 2026-12-10). Implemented in `packages/registry-schema`, `packages/app-registry` and the player, and deployed to the preview and to production: see [Registry operations](./registry-operations.md). Production (`registry.be-music.app`, with published files on `usercontent.be-music.app`) opened on 2026-12-29 with its intake paused, because uploads stay closed until the terms and the privacy policy have been reviewed (§10.1). The BMS Release Manifest Specification 0.0.0 and the BMS Library Catalog 0.0.0 are new specifications defined here, not existing BMS standards. Version 0 is not stable: the API under `/v0`, the manifest and the catalog (`schemaVersion` 0.x) may change incompatibly until version 1.

- Audience: coding agents and Be-Music developers
- Requirement levels: MUST = required; SHOULD = required unless an exception is recorded with its reason; MAY = optional
- Terms: follow the [glossary](./glossary.md). A musical work is a Track and a playable score is a Chart. `song` is used only for names in external specifications such as Bemuse (`songs[]`, `bemuse-song.json`). IR means the intermediate representation of `@be-music/chart-source`; internet ranking is the Scoreboard

## 0. Instructions for coding agents

First survey the repository's layout, authentication, BMS parser, asset resolution, player, FFmpeg processing, the Scoreboard's chart identity (the Be-Music Fingerprint), UI components and Cloudflare configuration. Reuse existing implementations first, and do not refactor unrelated code or change frameworks. Package names and limits below are initial proposals; adjust them to the naming rules in [AGENTS.md](../AGENTS.md) and record the changes in an ADR. Domains and service boundaries follow §0.1 and [Services and environments](./services.md).

MUST: deliver the implementation, D1 migrations, JSON Schemas, tests, Cloudflare deployment configuration and runbooks in the same change set. Do not claim "fully compatible" until compatibility is verified against the real Bemuse. Never ignore unsupported formats or failures silently. Check existing licenses and do not copy external implementations without permission.

### 0.1 What the repository already decides

This specification assumes the following facts about the `be-music` repository (`devel`, as of 2026-12-07). Where they conflict with this document, the existing policy wins; changing one needs an ADR.

| Area                        | Existing policy or implementation                                                                                                                                                                                                                 | How this specification treats it                                                                                                                                                                                                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hosts                       | Dashboard and Accounts run on the apex `be-music.app` ([ADR 0039](./adr/0039-accounts-in-dashboard.md)). The Registry is `registry.be-music.app`, its preview `registry.preview.be-music.app` ([Services and environments](./services.md) §1, §2) | The Registry owns the author pages, the API and the catalogs. The Dashboard shows a summary (glance) of the Registry and links to it for details                                                                                                                                                                              |
| User content                | Served from a separate registrable domain, never a subdomain of `be-music.app`; configured as `USER_CONTENT_ORIGIN` ([Services and environments](./services.md) §4, §5)                                                                           | Changed to the subdomain `usercontent.be-music.app` (preview `usercontent.preview.be-music.app`), under the conditions in §10; [ADR 0048](./adr/0048-user-content-subdomain.md) amends services.md §4. The Delivery Worker runs on `USER_CONTENT_ORIGIN`, and URL examples here write it as `https://{USER_CONTENT_ORIGIN}/…` |
| Authentication              | Accounts (inside the Dashboard Worker) is the OIDC issuer. Each service is an OIDC client through `@be-music/service-auth-client`                                                                                                                 | Add the Registry to `SERVICE_NAMES` (`scripts/cloudflare/env.ts`) and `OIDC_CLIENTS`. Accounts are referenced by their OIDC `sub`                                                                                                                                                                                             |
| Public profiles             | Accounts owns the handle, display name and avatar ([ADR 0009](./adr/0009-accounts-profiles.md))                                                                                                                                                   | An Artist is a projection of them; §3.4                                                                                                                                                                                                                                                                                       |
| Chart identity              | The Scoreboard, courses and replays key charts by the chart fingerprint (`bmfp0:…`, [Be-Music Fingerprint specification](./fingerprint-spec.md)). SHA-256 and MD5 are file aliases (`confirmedChartFile`)                                         | Add the chart fingerprint to the manifest and the resolve API; §4.2                                                                                                                                                                                                                                                           |
| Grouping charts into works  | The Scoreboard's `chartset` groups charts by BMS Search's work ID                                                                                                                                                                                 | Used to suggest Tracks; a Track and a chartset are never merged automatically; §5.2                                                                                                                                                                                                                                           |
| Environments and deployment | Two environments: production (from `main`) and preview (from `devel`). Preview sits behind Cloudflare Access. Configuration is `cloudflare.config.ts` with `cf deploy`; D1 uses drizzle and `scripts/cloudflare/d1-migrate.ts`                    | Use these two environments instead of dev/staging/prod; §9.1                                                                                                                                                                                                                                                                  |
| API                         | The Scoreboard uses Hono, valibot, `@valibot/to-json-schema`, Scalar and a generated `openapi.json`                                                                                                                                               | Use the same stack; §7                                                                                                                                                                                                                                                                                                        |
| Web UI                      | Lit and htmx; server pages render through `@be-music/service-web-theme/server` ([AGENTS.md](../AGENTS.md) Web UI Rules)                                                                                                                           | The author pages follow it; §3.1                                                                                                                                                                                                                                                                                              |
| Bemuse                      | The player (`@be-music/app-play`) reads `index.json`, `assets/metadata.json` and `.bemuse` chunks and keeps them in Cache Storage ([Bemuse implementation specifications](./bemuse-spec.md))                                                      | Extend that importer; §6                                                                                                                                                                                                                                                                                                      |
| Fetching external URLs      | The player fetches Bemuse servers without CORS, `?music=` archives and difficulty tables through `/__url-load-proxy` (`packages/worker-play/src/url-load-proxy.ts`)                                                                               | The Registry never fetches on a client's behalf. The player's existing proxy stays; §3.5, §6.4                                                                                                                                                                                                                                |
| Storing external sources    | Bemuse server URLs and difficulty table URLs live in the Options settings document, synced per account (`packages/worker-play/src/player-settings.ts`)                                                                                            | External catalog URLs go into the same document. The Registry keeps no table for them                                                                                                                                                                                                                                         |
| Loudness                    | The player measures the AUTO play mix with its own BS.1770 meter ([ADR 0045](./adr/0045-own-loudness-meter.md), [Loudness normalization](./loudness-normalization.md)); browser only                                                              | §5.3                                                                                                                                                                                                                                                                                                                          |
| Asset resolution            | `resolveChartAsset` and its siblings live in the collection layer of `@be-music/player-browser`; the case-insensitive index in `@be-music/shared-utils`                                                                                           | Moved to `@be-music/chart-model` (`asset-resolution.ts`), which the Container can share; §5.2                                                                                                                                                                                                                                 |
| Folder drops                | `dropEntries` in `@be-music/player-browser` walks `webkitGetAsEntry()` recursively                                                                                                                                                                | The author pages reuse it; §3.2                                                                                                                                                                                                                                                                                               |

## 1. Purpose and scope

Provide a registry where BMS authors, add-on chart authors and licensed distributors register, validate, optimize, try, publish, update and take down BMS using only a web browser. Anyone can search, listen to previews, play, and download originals where the license allows. Implement reading and writing of Bemuse music servers, and resolve charts by the MD5 / SHA-256 that existing BMS difficulty tables use and by the Scoreboard's chart fingerprint. Courses, dan certifications and difficulty tables that refer to charts can be registered and published too (§3.7).

### 1.1 Non-goals

- Do not require a user-facing CLI, native app, local FFmpeg, manual ZIP extraction or manual file hosting.
- A BMS chart editor, a reimplementation of the Scoreboard, running an IPFS node and server-side crawling of arbitrary URLs are not v0 requirements.
- Publishing directly from the Editor (`edit.be-music.app`) is out of scope for v0. The v0 API and data model must allow adding it later.
- Reproducing every BMS dialect in Bemuse is not a goal. Distinguish delivery compatibility from gameplay and judgment compatibility.
- No DRM. Nothing can fully prevent saving material a browser can play.

### 1.2 Approach

1. The native manifest is the authoritative delivery format; the Bemuse-compatible view is derived from it.
2. Never change the bytes of an original chart. Keep BMS hashes and delivered asset hashes apart.
3. Deliver from Cloudflare only: Workers for control, R2 for data, D1 for metadata, Workflows to orchestrate long jobs, and Containers for heavy work such as native FFmpeg.
4. Finish processing on the server after upload. FFmpeg in the browser is an optional optimization (previews and the like), never a requirement.
5. Keep originals, derivatives, publishing rights and chart identity separate.
6. The Registry (`registry.be-music.app`) owns the author pages, the API and the catalogs; user content is served from `USER_CONTENT_ORIGIN`. Accounts is authoritative for accounts and profiles.

## 2. Architecture

```mermaid
flowchart TD
  U[Author browser] --> UI[Registry author pages]
  UI --> API[Registry Worker / API]
  UI -->|authenticated chunked upload| UP[Upload Worker]
  UP --> Q[(R2 staging)]
  API --> DB[(D1)]
  API --> W[Cloudflare Workflows]
  Q -->|uploaded files| W
  W --> DO[Converter Durable Objects]
  DO <-->|file bytes, no network| C[Cloudflare Containers / native FFmpeg]
  W -->|verified artifacts| B[(R2 private blobs)]
  DO <-->|videos, SoundFonts, previews| B
  W --> API
  API -->|switch public pointer| DB
  P[Be-Music Play] --> API
  P --> CDN[Delivery Worker]
  BM[Bemuse Player] --> COMP[Bemuse catalog / manifest]
  COMP --> CDN
  CDN --> DB
  CDN --> B
  API --> COMP
```

| Component                          | Responsibility                                                                                                                                      |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| be-music.app (Dashboard, Accounts) | Existing. Sign-in, the OIDC issuer, the authoritative public profiles and avatars. The Dashboard shows a summary (glance) of the Registry           |
| registry.be-music.app              | Author pages, admin pages, public pages, API, search, hash resolution, catalogs, schema hosting                                                     |
| `USER_CONTENT_ORIGIN`              | The Delivery Worker; serves files of published releases (R2 stays private). `usercontent.be-music.app` (preview `usercontent.preview.be-music.app`) |
| play.be-music.app                  | The existing Be-Music Play; native and Bemuse importers                                                                                             |
| D1                                 | Permissions, releases, jobs, file references, public pointers, search index                                                                         |
| R2 staging                         | Unverified uploads and intermediate job output. Private                                                                                             |
| R2 blobs                           | Verified objects keyed by SHA-256. Private                                                                                                          |
| Workflows                          | Job orchestration that can retry and recover state. Never holds binaries in its state                                                               |
| Containers                         | Media conversion: sounds, images, videos, SoundFonts and generated previews. Shared by the jobs; each conversion works in a directory of its own    |
| Queues                             | Optional. Event handling such as catalog regeneration, GC and notifications. In v0 Workflows alone orchestrate the main jobs                        |

In v0 the Upload Worker and the Delivery Worker are not Workers of their own. They are the Registry Worker's upload routes, and its delivery routes on `USER_CONTENT_ORIGIN`.

A Cloudflare Worker has 128 MB of memory. Never hold a large file whole with `arrayBuffer()` / `formData()`. The HTTP request size limit depends on the zone's plan, so the application standardizes on 16 MiB upload parts. Containers have no network: their Durable Objects pass them the files, as streams when they are large. Given the Workflow step limits, never wait on a long conversion within one HTTP request or one step.

[Services and environments](./services.md) §4 said public files are served from a public bucket and private and unlisted files through signed URLs. This specification serves public files from private R2 through the Delivery Worker as well, so takedowns take effect at once and references are checked. [ADR 0048](./adr/0048-user-content-subdomain.md) records the change, and services.md §4 follows it.

Containers are a paid resource. When implementing, check their availability, limits and pricing on the target account. If they are not available, do not force FFmpeg into Workers; a switch to browser preprocessing needs its own ADR.

## 3. Browser UX

### 3.1 Pages

| Page              | What it does                                                                                  |
| ----------------- | --------------------------------------------------------------------------------------------- |
| Track list        | List and search drafts, processing, published, taken down and failed                          |
| New registration  | ZIP, folder picker, drag and drop. Can add to an existing track                               |
| Upload            | Progress, retry, pause, resume, size and limits                                               |
| Scan results      | Charts, BPM, mode, encoding, missing assets, warnings, splitting into tracks                  |
| Metadata          | Title, artist, genre, tags, credits, event, source, license                                   |
| Delivery settings | Original download, native / Bemuse publishing, preview, BGA, conversion settings              |
| Try               | Preview every chart in the existing player; show whether it is Bemuse compatible and why      |
| Publish review    | Visibility, size, license, changes, confirmation                                              |
| After publishing  | Play URL, Bemuse URL, manifest URL, MD5 / SHA-256, update and take down                       |
| Transfers         | Hand tracks and Packages over to another Publisher; accept, decline or cancel several at once |
| Admin             | Reports, review, takedown, reprocessing, audit, storage and job limits                        |
| Courses           | Create dan certifications and courses, search and order charts, constraints, trophies, export |
| Difficulty tables | Create a table, add charts per level, edit together, publication history                      |

The pages are Registry server pages built with Lit and htmx and rendered through `@be-music/service-web-theme/server` ([AGENTS.md](../AGENTS.md) Web UI Rules). Trying a chart uses the player components of `@be-music/player-ui`. The Dashboard (`be-music.app`) is where each service's summary (glance) is listed. For the Registry it shows the signed-in account's summary (drafts in progress, failed jobs, numbers published, open reports, subscriptions with updates) and links to the matching Registry pages. The Registry returns the summary from `GET /v0/me/summary`. The Dashboard keeps working when the Registry does not respond. Registering and editing stay out of the Dashboard.

```mermaid
flowchart LR
  A[Sign in] --> B[ZIP or folder]
  B --> C[Chunked upload]
  C --> K[Enter registration details]
  K --> D[Server scan]
  D --> F[Generate delivery data]
  F --> H[Apply visibility]
  H --> I[Share if visible]
  I --> J[Update or take down]
  D -->|needs fixes| E[Correct and resubmit]
  E --> K
  F -->|failed| E
```

During or after the upload, enter the track information, rights, release visibility and permission for public Packages in one form. The form defaults to public visibility and allows BMS downloads. An update instead starts from the current revision's visibility and its permission for public Packages, and from the track's add-on policy, so updating a hidden track does not publish it unless the author chooses so. The uploader's role (the track's author, or a distributor with the rights holder's permission) starts without a choice, and the later steps wait for one, so a declaration never records a role its author passed over. An update names the role the published revision was declared with and asks again. A bulk upload takes the role from the shared settings or from each track's own, and asks at the first track that has none. The button that registers the track follows the visibility: **Register and publish**, **Register as unlisted** or **Register as private**, with what happens next above it. It lets the Registry scan, prepare and apply the selected release visibility. For an add-on that needs the approval of the main BMS's creator it reads **Register and request approval**. In a bulk upload it also gives the number of tracks, and when their visibility differs, the number of tracks for each visibility stands above it. A Team editor's registration does not settle the visibility, so an editor's button does not mention publishing. Once the track is registered, its page leads with labelled buttons that open the track page and Be-Music Play in a new tab, and below them gives the same links to copy. An unlisted track has only the one to Be-Music Play; a private, held or taken-down one has neither.

The author's pages call a registration by its title. Before the charts are read it is a **New track**, and once they are read without giving a title, **Title not set**; a track may itself be titled “Untitled”. An update goes by the title its track is published under until it has one of its own. The heading, the breadcrumb trail and the browser tab change together when the page updates in place.

- Choose **Explore** in the header to search public works and Creators. In **Studio**, you can manage the selected Artist’s or Team’s work, including drafts, and access profile and Team settings. **View public page** opens the selected publisher’s page.
- The front page (`/`) is where a reader meets the works, the same for everyone. It opens with one search over every public list and how many tracks, Packages, Courses, difficulty tables and Artists each list holds, each count a link to its list. The counts are stored and may be a few minutes old, or up to about an hour when nobody has opened the page. The newest tracks and Packages follow, beside the newest Artists, difficulty tables and Courses, in the rows their own lists use. A short note about the Registry closes the page and links Studio, where publishing happens, and the guide for authors. The search (`/search?q=`) shows the first matches of each list and links each list's full results.
- The guide for authors (`/guide`) explains how publishing goes, what the author decides and what each setting starts as, updating, pausing and taking down a track, submitting an add-on chart, making a package or a team, common questions, and the upload limits. The header links it beside Explore and Studio. It is readable signed out and while the intake is paused. Its pictures of the screens are not screenshots: the same code that draws the screens draws them, with nothing in them usable, so they follow a change of the screen, the language and the color scheme. The terms (`/terms`) are what binds; the guide only describes what the Registry does now, so a change to an initial setting, a limit or what a permission means updates it too.
- The charts of a registration and of a track's page are listed by key mode, fewest keys first, then by level from the lowest, then by difficulty and path. A chart without a level comes last in its key mode. Only the pages use this order; the manifest and the API keep the order of the paths.
- **Studio** starts at its overview (`/studio`), which is about the Creator the Account acts as rather than everyone's works. It starts with the tracks that need fixes or failed, how many there are and the last changed of them. Then come the last changed of the other tracks, and the last changed Packages, Courses and difficulty tables, each with how many the Creator has and a link to the whole list. The counts and the lists cover everything the Creator has, not one page of it. A Creator with nothing yet sees only how to register a first track. A Team's members manage its work together, each with their own role.
- Search engines may list the front page, the first page of each public list, the terms, and the page of every public track, Package, Course, difficulty table, Artist and Team. An Artist or a Team that publishes nothing stays out, as it does from the Registry's own lists. These pages, and the pages of unlisted works, carry a title, a description and a picture for link previews (Open Graph). Unlisted works, searches, later pages of a list and every other page carry `noindex`. A page has to say that it is public (`publicMeta`), so a new one stays out until it does. Search engines are pointed to a table's page for readers (`/difficulty-tables/{slug}`), not to the URL players add.
- **Manage tracks** shows one row per track: its latest revision with who can play it, and a link to each update in progress. A new registration has a row of its own until it is registered. The registration page of the latest revision links the earlier ones. Each row also gives the artist and genre, and a search looks for text in the title, artist and genre of every track, published or not. A track with nothing left but Releases that were taken down stays out of the list, its total and Studio's overview; a link under the list shows those tracks. Those who may publish for the owner can select any tracks of a page, up to 200, and change their visibility (§3.3), add them to a Package (§3.4) or offer them to another creator (§3.9). The actions stand side by side at the foot of the window while any track is selected, and the visibilities open in a menu. While any track is selected, a click anywhere on a row toggles its selection instead of opening a page.
- **Manage packages**, **Manage Courses** and **Manage difficulty tables** also leave out what was taken down, as do their totals and Studio's overview; a link under each list shows it. A moderator's view of a Studio (§10.1) keeps Packages, Courses and tables that were taken down in its lists and overview.
- Switching between **Explore** and **Studio** from a track, Package, Course or difficulty table opens the corresponding list. Lists and search results show the newest items first.
- The public track list and the page of an Artist or a Team can also be ordered by when the files last changed, newest or oldest first (`?sort=modified`, `?sort=modified-asc`), so works made years ago line up in the order they were made whatever day they were uploaded. The links of the order keep the search. A track whose files carry no usable time stands at its publication time. The track list shows the time it is ordered by, and a track's page shows it beside the publication date. The pages call it the date the work was made. Package pages keep the Package's order.
- In **Studio**, open **New** and choose Tracks, Packages, Courses or Difficulty tables. The creation dialog opens on the current page if available. Otherwise, the Registry opens the corresponding Studio list and shows the dialog there.
- Choose **Tracks** to upload BMS files. The upload dialog leaves room for a drop zone. Once the scan has read the title, artist and genre from the charts, the draft page opens the registration details in a dialog, filled with them; the dialog's bottom-right button sends them. When files keep charts from being distributed, the top of the page names them and adds or replaces files in a dialog: with no chart to distribute the registration does not open, and with some it names the charts left out. The tab keeps what the author changed in the registration details, and the step they were at, until they send or discard it, delete the draft or close the tab, so it comes back after a reload, another page or a new check; the fields they left alone follow the charts. The page says beside the button that opens the details that they were not sent, and offers to continue or discard them. Nothing of it goes to the server before it is sent. The upload starts the registration through `POST /v0/registrations`, as do uploads from a Package or add-on page. Uploading accepts the terms of use (`/terms`), and Registry records the rights declaration when you submit the registration details. For a Package, Course or difficulty table, submitting the creation dialog opens its edit page.
- The registration form can grant other publishers permission to include a release in their public Packages. Starting from a Package's edit page registers the release for that Package. Publishing an eligible release adds it to the Package draft. The Package edit page starts with its tracks and opens a dialog for each way to add one: a registered release, chosen from the author's own or found by title or artist, or a new upload. It keeps the author's releases that the Package's visibility rules out in the list, disabled with the reason. Its details, publication and take-down follow in that order. The preview loads when its dialog opens, and a published Package's visibility changes beside its publication, at once.
- An update starts with the files of the latest published revision, so its author sends only what changed. Each file becomes a completed upload of the blob the Release keeps (§5.1), without a claim's proof, since the files come from the publisher's own Release, and it keeps the time of its first upload, so the browser sends a file that changed since. An update of an add-on carries only the add-on's own files. An update without files, such as one whose files were cleaned up (§9.3), offers to take them. The draft page compares the files with that revision: the chart count before and after and the names of replaced, added and removed files. A chart that is gone, under its path and under its bytes, is named there and at the top of the registration. Nothing stops an update that changes no file.
- Files picked for a draft that has files take the paths that replace the most of them: as picked, with the picked folder standing in for the BMS's folder, or inside it. A file picked without its folder replaces the only file of its name, and a name that differs only in case or normalization is the same name. When the pick is a folder or a ZIP with a chart, or has a chart and covers at least half of the draft's files, and it leaves some of those files out, the page names them and asks before it sends anything: keep them, or replace everything. Files to remove go (`POST /v0/drafts/:id/upload-removals`) once the new ones have arrived, before the inventory is committed.
- When the last file arrives, the browser commits the inventory and queues the scan, whether or not the form was sent. A form sent while files are still uploading saves the settings and rights declaration, and the upload commits the files when it finishes; a form sent once every file has arrived does both in one transaction. A form that does not arrive (the connection breaks, or the server answers with an error) stays as entered, and the page says that it was not sent, so it can be sent again. While the scan is queued or running, a sent form saves at the same generation, since the scan reads only the files, and the scan keeps settings saved while it ran. The draft page keeps the registration details out until the scan ends and updates itself while the scan runs. The scan fills blank title, artist and genre fields with information the charts share, and the registration details start from them. For example, `Song [NORMAL]` and `Song [HYPER]` give the title `Song`.
- A successful scan continues to preparation when the rights allow web playback. If the intake is paused or the publisher is preparing another draft, the scheduled sweep starts preparation when capacity opens. Saving changes to the track information or rights of a prepared draft queues another preparation; a change to the visibility or the Package permission keeps the preparation.
- When an Artist, Team owner or Team admin submits the form, the Registry applies the selected visibility as soon as preparation succeeds. It checks the account's publishing permission again before creating the Release. A Team editor can submit the files for preparation. An owner or admin then sends the registration again to apply the visibility; a prepared draft whose preparation still holds is published at once. The draft page has no separate publish button.
- The draft page shows job progress and lists each chart's title, keys, BPM, note count, length, MD5 and its Scoreboard link.
- An author can archive a registration in any state, from its row in **Manage tracks** or its page. Archiving takes it out of that list, the Package edit page's drafts in progress and the Dashboard's totals, and nothing else: its state, files, jobs and Release stay, the files' retention (§9.3) keeps running, and a published Release is still served. The list offers to undo it at once, and **Archived registrations** (`/studio/archived`) restores any of them later. A Team's members share one archive, and whoever may edit a draft may archive or restore it. Taking down (final) and deleting an unpublished draft (final) stay separate.

### 3.2 Input and resuming

- Support ZIP (required), folder selection (required where the browser supports it) and multiple file selection. RAR, 7z and LZH may come later. The picker says beforehand that these have to be extracted. An archive beside a chart is left out of the upload and named during it, in the review of a bulk upload and on the draft's page; without a chart outside the archives the pick is refused. The same holds for the files of a ZIP.
- A new registration takes several ZIPs at once, picked together or within a folder. A ZIP outside every chart's folder is listed in the browser, and each chart folder in it becomes a track of its own in the review of a bulk upload, beside the tracks in folders. The browser unpacks a ZIP when its track is sent. A ZIP over 512 MiB, one that cannot be read and, among several tracks, one without a chart are left out and named; the other tracks go on. A ZIP beside or below a chart is a file of that track and stays closed. An upload into an existing draft takes one track, so it refuses ZIPs that hold several.
- Leave out the metadata macOS and Windows write, without naming it. From macOS: a file whose own name starts with `._` (AppleDouble, which keeps the extension of the chart, sound or ZIP it belongs to), anything in a `__MACOSX` folder, and `.DS_Store`. From Windows, in any case: `Thumbs.db`, `ehthumbs.db`, `ehthumbs_vista.db`, `desktop.ini`, a file whose name ends with `:Zone.Identifier`, and anything in a `$RECYCLE.BIN` or `System Volume Information` folder. This holds for picked and dropped files, for the files of a ZIP and for the ZIPs in a folder or a ZIP. The scan takes such a file sent through the API for neither a chart nor an asset type (§5.2).
- Leave out the sounds, images and videos that no chart names, and name them during the upload and on the draft's page; a bulk upload gives their number for each track. Every other file of the track is uploaded, above all its texts. The browser reads the picked charts with the scan's parser and the player's rules for finding files. A file counts as named when a definition is never played, is in any `#RANDOM` or `#SWITCH` branch, or is a `#WAV` that an `#EXWAV` replaces. A file that is there under the very name a chart gives stays, even where the player prefers another format. So does a sound whose own name starts with `preview`, in any case, as a player may play it on its song list without the chart naming it. Nothing is left out when the pick has no chart or one that cannot be read, or when the draft keeps a chart the pick lacks, as that chart may use the file. The draft's own copy of a file left out goes too. The API takes every file it is sent.
- Check each file against the single-file limit (§9.3) before sending, and name the one that is over it.
- Feature-detect `webkitdirectory` and `File.webkitRelativePath` for folder selection. For drops use `webkitGetAsEntry()` and recurse until `readEntries()` returns nothing (reuse `dropEntries` from `@be-music/player-browser`, moving it into a shared browser module if needed). Keep relative paths and upload each file (§5.1). Do not require the File System Access API. Always keep plain ZIP input.
- The browser keeps no upload state of its own. On a return visit the author picks the same files again; the page matches them to the uploads the Registry holds and sends only the missing parts.
- A file the Registry already holds is not sent: the browser hashes it and claims it (§5.1), and the status says how many files and bytes were left out. Files under 1 KiB and partly sent files skip this.
- Target the latest stable desktop Chrome / Edge, Safari and Firefox. On iOS and Android, ZIP upload is the minimum goal; say that folder selection is unsupported. Record the versions tested.
- An upload outlives the ten-minute session ([Services and environments](./services.md) §3). A request refused with 401 renews the session in a hidden frame that signs in through Accounts without a prompt and lands on `/session-renewed`, the one page that may be framed (by the Registry only), and is sent again. When that fails, the upload pauses and asks the author to sign in again in another tab, then resumes from the parts already sent.
- A form on the author pages also outlives the session. Before it posts, the client script asks `/api/auth/get-session` when the session ends; one that ends within a minute is renewed in the same hidden frame first, and the form posts once the session is good. When the renewal fails, the form keeps what was typed and asks the author to sign in again in another tab, then send it again. A page navigation needs none of this: it signs in again on its own.
- An upload also outlives moving between the Registry's pages in the same tab. With the client script, a link or a search between Registry pages fetches the page the server renders and swaps its body into the page in view, and back and forward restore pages the same way through htmx's history; the script and its upload stay. An upload at work moves into a panel at the bottom right (the dock), where it goes on with its progress, pause and resume, and a link back to its page. Opening that page puts it back in the page's upload section. A paused upload stays on its page as before. A form that posts, a link to another service or a file, and any page that cannot be swapped in load the plain way, so the browser asks before it stops the upload. When an upload finishes in the dock, it commits the files and says to open its page for the registration instead of reloading.
- Once every file has arrived, the scan continues with the browser closed; once the registration form is also accepted, so do the preparation and the application of the selected visibility. If the browser closes during the file transfer, reopen the draft and choose the same files to resume from completed parts.
- Poll by default; SSE is optional. Progress counts items actually processed; show indeterminate progress when it cannot be computed.
- The upload's bar counts bytes. A request's body is watched as it goes out, so the bar moves within a 16 MiB part or bundle. A file that goes in a bundle is read into it before anything of it is sent, and reading it already moves the bar by a fifth of its bytes; such a file is listed as being bundled until its bundle goes out. Opening a ZIP says that the files are being read.
- A running job writes its stage and the stage's count to `progress_json` as `{ stage, done, total }`: at once for a new stage, then at most every two seconds. A scan goes through `read` (files hashed) and `analyze`; a preparation through `store` (files stored as blobs), `convert` (sounds and images), `bundle`, `archive` (the ZIPs), `bemuse` (each sound counted when its Ogg bytes are found or converted and again when it is packed), `video`, `soundfont`, `preview` (the preview made for charts that name none) and `manifest`, skipping a stage with nothing to do. The ZIPs, the Bemuse export, the videos, the SoundFonts and the preview are made at once and shown one after another in that order. The draft page shows the stage as a step among the job's stages, with a bar of its count, and reads itself again every two seconds; htmx morphs the new page into the one in view, so the progress moves while the elements that did not change, such as the Be-Music Play preview, stay as they are, and the registration opens only once the job is done. Without the client script the page reloads itself every five seconds. The page's forms (preparing, cancelling and retrying a job, the registration, the add-on policy, removing files, the Package permission), the Package editor's forms and the track page's add-on review are sent the same way and post the plain way without the script; a form that opens another tab (trying a chart), and deleting or taking down, which leave the page, stay plain posts; `GET /v0/jobs/:id` returns the same object in `progress`. The `video` stage counts the videos that ended plus the fraction of each running one, so `done` may be fractional and the bar moves while one video is converted; the page shows the whole videos as the count. The fraction is the time FFmpeg has written (`-progress`) over the source's duration, which the Container reads before it starts; a source without a duration counts only when it ends. A finished job's `progress` is its summary, and a failed attempt's is its error.
- Supported browsers need no extra software. Errors have Japanese / English i18n keys and machine-readable codes. Text that Lit renders is localized through its bindings.

### 3.3 Permissions and visibility

A draft is visible only to its owner, editors granted access and admins. Files for trying a draft require authentication, are served through a short-lived session, and carry `Cache-Control: private, no-store`. Trying a chart in Bemuse itself happens only after publishing (never hand a draft's signed URL to a third-party site). Visibility is `public` (searchable), `unlisted` (reachable by URL, not listed in search) or `private` (not published). Unlisted is not access control.

Releases, Packages, Courses and difficulty tables can all be `private`, and their visibility can change after publication, to private and back. Those who may publish for the owner change it on the item's own page or through `PUT /v0/{releases,packages,courses,tables}/:id/visibility` (anyone else gets 404, or 403 for a Package, Course or table they can read). **Manage tracks** changes the visibility of the selected tracks with one request, up to all 200 of a page. It changes each track's latest Release on its own, and its other settings stay as they are. A Release that cannot change, such as one on hold over a report, does not stop the others, and the list names the tracks that did not change. The change takes effect at once, unlike a draft's visibility, which waits for the next publication; for a Package, Course or table it also becomes the draft's visibility, so the next publication keeps it, and the draft's generation advances, so an edit form opened before the change is refused instead of changing the visibility back. A private item is reachable only by its owner's members: it leaves search, lists and catalogs, and its public reads answer 404. A private Release's files and manifest answer its authors with `Cache-Control: private, no-store`; a private Package's catalog, a private Course's page and exports, and a private table's URL do not answer at all, as players read them without signing in. A Release taken down stays as it is (409). Making a Release or Package private or public again emits an outbox event (`release.visibility-changed`, `package.visibility-changed`) that rebuilds the catalogs it is in; reads that check visibility as they read (manifests, files, Package Editions, difficulty tables, course resolution) follow at once, and responses already cached expire within their `max-age` (60 s). A private Package may list its owner's public and unlisted Releases, and another Publisher's public ones only through a grant for that Package. A difficulty table published before keeps the copy of a Course its header holds; a table published later cannot list a private Course.

### 3.4 Publishers, packages and shared management (normative)

| Term                           | Definition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Be-Music Account               | The authenticated principal. Accounts (the OIDC issuer) manages it, and the Registry refers to it by its OIDC `sub`. It owns subscriptions and play history                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Artist                         | The author identity, one per Account. Each account gets exactly one Artist with an immutable ID (created at first use, or lazily and idempotently). Its display name, handle and avatar are a projection of the Accounts public profile, which the Registry does not edit ([ADR 0009](./adr/0009-accounts-profiles.md)). When Accounts has given a handle to another account, the Artist that still shows it moves to its account's present handle, or to its own ID ([ADR 0071](./adr/0071-handle-changes.md)). The Registry stores only Registry-specific fields such as a bio and external links. The author's page shows links to known social services as logos, by the same list as the [Scoreboard's player pages](./scoreboard.md) |
| Team                           | A team that several Accounts manage together. It can register BMS directly under its own public name. The Registry stores its name, slug and icon                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Publisher                      | The common publishing identity of an Artist or a Team. Distinct from an Account                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Track / Distribution / Release | The musical work / the delivery unit of one BMS / an immutable published version of it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Package                        | A collection of several tracks, such as GroundbreakinG or the BMS Starter Pack, managed by an Artist or a Team. It is not a BMS file delivery unit, which is a Distribution. The uploaded files of one BMS are called a BMS, and npm packages and Bemuse asset packages are always qualified as such                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Subscription                   | Something added to the player's library. Unrelated to publishing or purchase rights                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

```mermaid
erDiagram
  ACCOUNT ||--|| ARTIST : has
  ACCOUNT ||--o{ TEAM_MEMBER : joins
  TEAM ||--o{ TEAM_MEMBER : has
  PUBLISHER ||--o{ TRACK : owns
  PUBLISHER ||--o{ DISTRIBUTION : owns
  PUBLISHER ||--o{ PACKAGE : owns
  TRACK ||--o{ DISTRIBUTION : has
  DISTRIBUTION ||--o{ RELEASE : versions
  PACKAGE ||--o{ PACKAGE_EDITION : versions
  PACKAGE_EDITION ||--o{ PACKAGE_ENTRY : contains
  RELEASE ||--o{ PACKAGE_ENTRY : referenced_by
  ACCOUNT ||--o{ SUBSCRIPTION : follows
```

A Publisher ID is shared, exclusively, by Artists and Teams. An Artist ID need not equal the Account's `sub`. Changing a display name or slug changes neither IDs nor subscriptions. A chart's `#ARTIST` / `#SUBARTIST` and credits are credits: never use them for ownership or to link an Artist page automatically. A track published under a Team goes into the Team's catalog and is not copied into every member's Artist catalog. Publishing under one's own name remains possible where the license allows.

The Publisher who first registers a Track controls add-on intake on its track page. The default is `approval`, which requires the main BMS's publisher to review the prepared add-on before publication. `closed` does not accept add-ons, and `open` allows automatic publication. Approval applies to the reviewed generation. A published add-on stays attached: the Registry does not offer detaching one, and a moderator takes its Release down where that is needed (§10.1).

A Track's title, artist and genre are those of its main BMS's latest Release. Publishing an update with corrected names corrects them on every page, in the search, and in every catalog that lists a Release of the Track, its earlier revisions in Packages and its add-ons included. An add-on never names the Track, and taking a Release down does not bring earlier names back. A private update leaves the names as they are while the Track has a Release that is not private, so its names do not show before it does; they apply when it becomes unlisted or public. Each Release's manifest keeps the names it was published with.

An add-on upload starts on the track page and publishes as a separate Distribution of the same Track. Its profiles reference the main BMS's playback assets at their existing URLs. The BMS download contains the files the add-on author uploaded. Add-ons using this registration flow do not get a Bemuse Server export. Taking down the main BMS also stops delivery of dependent add-ons.

The Registry's author pages provide switching the publisher (personal Artist or a Team one belongs to), inviting, leaving and changing member roles, and managing Packages. The switch also makes a Team: its last item opens the form in a dialog, as the Teams page's button does. The new Team becomes the context, and its settings open so that its members can be invited. A Team's page lists its members first, makes an invitation in a dialog that shows its link once, asks before a member is removed or leaves, and turns off the role and the leaving of its only owner with the reason. An invitation's link shows its invitee the Team, who invites, the role and the expiry before joining, and says why when it can no longer be accepted; joining makes the Team the context and opens its page. A wrong link and an Account other than the invitee read the same "not found", so a link never tells that an invitation exists. Signed out, the page says that an Account can be made while signing in, and signing in returns to the invitation. The switch sets the context of the author pages rather than a field of each form: every author page shows who the Account acts as, new drafts, Packages, Courses and difficulty tables start under that Publisher, and the Account's own lists show what that Publisher owns. The author pages stand apart from the public pages: the Account's own lists and the forms that start a registration live under `/studio` with their own navigation and the Publisher switch, while the front page and the public lists show only what is published and are the same for a visitor and a signed-in Account. Each side links to the other. The choice is remembered in a cookie and is only a default; every operation still checks the Account's role under the Publisher it names. The Publisher is fixed when the BMS is uploaded. Registering directly under a Team does not require a Package. Existing published Releases can be added to a Package, also after a new BMS is registered. A Package's authors can also register a BMS for it when the work's author does not use the Registry: the draft is created under the Package's owner, goes through the usual upload, rights declaration, scan, preparation and publication (the uploader declares the rights the rights holder gave them), and its Release joins the end of the Package's draft entries when it is published, if the Package may list it (not a private Release, nor an unlisted one in a public Package). Several Packages reference the same Release without copying files. Adding another Publisher's published Release requires the scope its distributor explicitly allowed (all public Packages, or a grant for a specific Package). Adding to a Package grants no right to rehost, edit the track or take it down. When the permission is revoked, the entry is hidden.

| Action                                                               | Artist (self) | Team owner | Team admin | Team editor |
| -------------------------------------------------------------------- | ------------- | ---------- | ---------- | ----------- |
| Edit the owner's Registry-specific profile and settings              | Yes           | Yes        | Yes        | No          |
| Create a BMS draft, upload, try                                      | Yes           | Yes        | Yes        | Yes         |
| Publish a BMS, publish an update, take down                          | Yes           | Yes        | Yes        | No          |
| Set the add-on policy; approve or decline another Publisher's add-on | Yes           | Yes        | Yes        | No          |
| Create a Package, edit and reorder entries                           | Yes           | Yes        | Yes        | Yes         |
| Offer, cancel, accept or decline a transfer (§3.9)                   | Yes           | Yes        | Yes        | No          |
| Publish or take down a Package                                       | Yes           | Yes        | Yes        | No          |
| Invite members, manage editors                                       | —             | Yes        | Yes        | No          |
| Change admins / owners, delete the Team                              | —             | Yes        | No         | No          |

Refuse the last owner leaving or being demoted. Invitations expire, are accepted once and need the invitee's acceptance. An invitation targets one Account, or is open: made without naming anyone, so that it can be sent to someone who has no Account yet. Whoever has the link of an open invitation may accept it, and the first Account to do so becomes its invitee; a guest must keep its account first. An invitation can be revoked by those who may make it, and the open invitations of a member who leaves, is removed or is demoted are revoked as far as that member could no longer make them. Every API checks current membership, and leaving or demotion revokes any operation rights already issued. BMS and Packages owned by a Team stay when the member who registered them leaves. Joining a team does not transfer a personal Artist's property. In v0, transferring ownership goes through admin review and never happens automatically. Audit records keep both the acting Account (`sub`) and the Publisher. Shared management of a Package uses the Team's permissions; inviting collaborators directly to a personally owned Package is out of scope for v0. How to handle an account deleted or merged in Accounts (including merging a guest) is decided in an ADR, following how Accounts notifies other services.

A Package Edition fixes, at publication, an ordered list of Release references and selected charts. Edits are a draft; publishing makes a new Edition. Subscribing to a Package follows its latest published Edition; updates of individual Releases do not replace entries automatically (a Package stays reproducible). A takedown or permission revocation of an earlier version overrides the fixed Edition, and the track shows as unavailable. In v0, unlisted or private tracks without collection permission cannot be added to a public Package. Taking down or deleting a Package does not affect the individual Releases' publishing rights. Packages do not nest.

The tracks selected in **Manage tracks** can go into a Package together. `/studio/packages/add` shows them in the list's order and offers two ways on: create a Package, whose draft starts with them, or add them to one the same Publisher owns that was not taken down. Added tracks go to the end of the draft; those already in it stay where they are. The page names the tracks a Package cannot hold, such as private ones, and leaves them out. While an unlisted track is among them, the Package cannot be public. If a track stops being allowed before the form is sent, no Package is created or changed.

### 3.5 Adding to and subscribing in the player's library (normative)

Be-Music Play (`play.be-music.app`) lists what the player adds from the Registry in its library, beside the folders and Bemuse servers, on the same select screen rather than another. Adding to the library is the one way to keep up with a publisher: there is no separate Follow ([ADR 0065](./adr/0065-add-to-library-without-follow.md)). Put an "Add to library" button on the Registry's public pages (`/artists/{slug}`, `/teams/{slug}`, `/packages/{slug}`, and a track's page `/artists/{slug}/tracks/{id}` or `/teams/{slug}/tracks/{id}`, which `/tracks/{id}` leads to) and in the player's search. The Registry also lists and searches what is public at `/artists`, `/tracks`, `/packages`, `/courses` and `/difficulty-tables`; the last two link each Course's page (`/courses/{slug}`) and each table's page for readers (`/difficulty-tables/{slug}`). Those pages list the stages or the charts by level, link a chart the Registry hosts to its track's page and to Be-Music Play on its Release, and carry the button that adds the Course or the table to Be-Music Play; the Course's or the table's ID in place of the slug leads to the same page. A table's own URL, which players add, stays `/tables/{slug}/` (§3.7). `/artists` lists Teams beside Artists, each Team with the avatars of its members, and a Team's page links each member's Artist page. An avatar is the one Accounts serves for the Artist's handle (`/profiles/{handle}/avatar`), which an Artist's slug mirrors. For a signed-in Account the button says when the subject is in its library already, and why: "In your library (Artist “…”)", naming each subscription that brings it there (the track itself, its Artist or Team, or a Package whose current Edition holds it). A Play link beside it opens the chart on the player's select screen without adding anything (`?release=&chart=&from=`, see [Be-Music Play](./player-browser.md)). Ordinary HTTPS links work from other sites and social media. No native app, extension or custom URI scheme is needed.

The select screen lists what the player added in one root folder, **Be-Music Registry**, never the whole Registry. It holds a folder per kind, each shown only when it has something: **Artist** (one folder per Artist or Team added to the library, and an added Track under its publisher; a release opened by its own link sits under its artist), **Package** (one folder per added Package or external catalog), **Difficulty Table** (every difficulty table, from the Registry or Options), and **Course**, **Dan** and **Non Stop** (the Registry Courses by kind, apart from the player's own MY COURSES, MY DAN and MY NONSTOP). A release no longer in the library leaves these folders. A chart file that several releases deliver (the same SHA-256, as when a track is registered again) is listed once in a folder, from the newest of those releases.

This is the select screen of the LR2 and beatoraja skins. The built-in screen lists the library by category instead ([Browse](./scene-model.md#library)): under Added from, the Artists and Teams in Creators and the Packages and external catalogs in Packages; the difficulty tables and the Registry Courses in categories of their own. A release opened by its own link or loaded for a course's missing stage is only tried: it is listed in Recent and found by a search, not in the library. A chart that a catalog in the library lists and a link also loads is listed once, by its catalog row, whose id (`registry:{issuer}:{releaseId}:{chartId}`) leaves out the manifest's digest, so a favourite or a cursor position outlasts an update of the release's metadata.

```text
https://play.be-music.app/library/add?type=artist&id={uuid}
https://play.be-music.app/library/add?type=team&id={uuid}
https://play.be-music.app/library/add?type=package&id={uuid}
https://play.be-music.app/library/add?type=track&id={uuid}
https://play.be-music.app/library/add?type=chart&id={uuid}
https://play.be-music.app/library/add?type=course&id={uuid}
https://play.be-music.app/library/add?type=table&id={uuid}
```

```mermaid
sequenceDiagram
  participant U as User
  participant P as Player
  participant A as Registry API
  participant D as Registry D1
  participant R as Delivery Worker
  U->>P: Add link / Search / Paste URL
  P->>A: Resolve target (read only)
  A-->>P: Display metadata and availability
  U->>P: Confirm Add to library
  Note over P,A: Sign in if necessary, then restore the pending intent
  P->>A: PUT subscription (access token)
  A->>D: Insert or return existing subscription
  A-->>P: Subscription + catalog reference
  P->>A: GET catalog (ETag)
  A-->>P: Entries and release references
  U->>P: Select chart and play
  P->>A: Resolve release manifest
  P->>R: Fetch selected assets
```

- An add link (GET) never creates a subscription by itself. Show the target and update only on an explicit action. When not signed in, return to the same confirmation after signing in. Redirect only to allowed internal paths. Adding twice is idempotent; removing deletes the named target. Guests keep playing local files and trying public charts, but persistent subscriptions need an Account, guests included (v0 policy). The player calls the Registry API, as it does the Scoreboard, with an Accounts access token whose audience is the Registry.
- An Artist subscription shows the latest Release of each searchable public Distribution under that name; a Team subscription the same for the team's name; a Track subscription the latest Release of each public Distribution of the Track; a Package subscription the fixed entries of the latest Edition; a chart subscription (`chart`, the logical chart's ID) the latest Release of the chart's Distribution narrowed to that chart, while that Release still delivers it ([ADR 0061](./adr/0061-registry-chart-subscriptions.md)). `GET /v0/me/library/contains?type=&id=` says why a target is in the Account's library: each subscription that brings it there. A chart is there through its own subscription, its track's reasons, or a Package whose current Edition selects it. Members' personal tracks are not included. Subscribing to a Package does not follow the external Artists it contains.
- Registry subscriptions are stored with the account (in the Registry's D1) and synced across devices. When the same Release / Chart arrives by several routes, every list deduplicates by `(issuer, releaseId, chartId)`, and the chart is in the folder of each Artist, Team and Package that brings it there. Charts with the same SHA-256 or chart fingerprint but different assets or Releases are not merged automatically. A Package's fixed earlier version and the Artist's latest version are shown apart. Records (bests, lamps) are looked up by chart fingerprint as today, so the same chart shares its records whatever the route.
- Revalidate right after subscribing, at player start, on returning to the page and on a manual reload of the folders; never replace the list or a chart during play. Do not check on a timer: a list the player is reading does not change by itself. Use ETag / 304, and fetch catalog changes page by page. No WebSocket. A subscription call refused because the session ended renews the session and asks again. A catalog that cannot be read keeps what it listed before; one that is gone (404, 410) lists nothing. A chart whose release is no longer delivered says so and does not start.
- Fetch only catalogs and metadata when subscribing; fetch keysounds, BGA and the like for the selected chart as needed. Follow the existing Cache Storage approach (`services/remote-cache.ts`, `bemuse-chunk-store.ts`) with a size limit, LRU and user deletion. Unsubscribing never deletes play history, scores or tracks reached through other subscriptions. A taken-down track refuses new fetches but stays in history. Subscriptions grant no purchase or limited-access rights.
- External URLs recognized are public page URLs, native catalogs / manifests and Bemuse catalogs / manifests. Registry public pages are recognized at the service's fixed origin. A Track page has its ID in the path; an Artist, Team, Package, Course or difficulty table page has only a slug, whose ID the player asks the Registry for (`GET /v0/pages/resolve?path=`, §7). External sources are stored, like the existing Bemuse server URLs and difficulty table URLs, in the Options settings document (already synced per account); the Registry adds no table or API for them. External sources are never republished as Registry tracks.
- The player fetches external URLs; the Registry never fetches them on its behalf. The player uses its existing approach: fetch directly, and only when CORS blocks it go through `/__url-load-proxy`. Direct fetches omit credentials and enforce size and time limits and schema validation. Never register URLs to local or private networks, non-HTTPS URLs, URLs with credentials, or URLs carrying secret tokens. Say when a format is unknown.
- Trying a chart needs no subscription: the Play link on a track's, a Package's, a Course's or a table's public page opens it on the select screen, where the player starts it. Say clearly when a profile is unsupported, rights are suspended or fetching fails, and never play a different chart by mistake.

### 3.6 Catalog format (BMS Library Catalog v0.0.0)

The Release Manifest (§4) describes one Release. The catalogs one subscribes to are defined by a separate public JSON Schema, `/schemas/bms-catalog/0.0.0.json`. The catalogId is the subscription target's ID; revision is a monotonically increasing integer of the published catalog, which for a Package equals the Edition number. When takedowns change what an Edition shows, update the HTTP ETag but never alter the Edition's content.

```ts
interface BMSLibraryCatalogV0 {
  schemaVersion: '0.0.0';
  issuer: string; // HTTPS origin
  target: { type: 'artist' | 'team' | 'package' | 'track' | 'chart'; id: UUID; name: string };
  revision: number;
  editionId?: UUID; // package only
  updatedAt: DateTime;
  entries: {
    trackId: UUID;
    distributionId: UUID;
    releaseId: UUID;
    manifestURL: URI;
    manifestDigest: SHA256;
    title: string;
    artist: string;
    publisher: { id: UUID; kind: 'artist' | 'team'; name: string };
    chartIds?: UUID[]; // omit = all published charts
    charts?: CatalogChart[];
    position?: number; // package order
  }[];
  nextCursor?: string; // omitted if final page
}
```

`charts` lists the playable charts for this entry in manifest order. Each summary carries the chart identifiers and display metadata from §4.3, along with its format, source path, and capability requirements. A catalog whose entries omit this field requires the client to read the manifest for those entries. The `be-music-unconditional-v0` note count uses the unconditional chart plus the `#DEFAULT` branches of its KaleidBeat `#CONDITIONAL` blocks, and excludes FREE ZONE tails. A block inside an `#IF` or a `#SWITCH` is left out. A scan report records the algorithm of its counts, and the manifest repeats it. Manifests published before 2026-12-29 may hold a count of another rule under the same name. `durationMs` measures the end of the last note of the same content. A chart summary can also carry a directly playable audio preview and a banner. The chart’s authored media takes precedence over release-level presentation media.

Catalog pages are bound to one snapshot / ETag; if it changes midway, start again from the first page. A snapshot is generated per generation whenever visibility changes and stored in R2, and the cursor carries the generation. Snapshots of old generations are deleted after a grace period, and their cursors get 409 / `catalog-changed`. The name of a snapshot also says which revision of the code built it (`CATALOG_BUILDER` in `catalogs/build.ts`): a catalog another revision built is built again under a new generation when it is next read. Deletions are applied only after a full sync completes; an error midway never removes existing library entries. UUIDs are qualified by their issuer. A Package keeps its entry order; other catalogs sort stably by publication time and ID. Takedowns and permission revocations apply both to the latest catalog and to authorization at delivery. A catalog itself grants no delivery permission.

### 3.7 Courses, dan certifications and difficulty tables (normative)

The initial release hides Courses, dan certifications and difficulty tables from public pages, search and Studio. Set `SHOW_COURSES_AND_TABLES=true` to enable their pages and forms. While hidden, those routes return HTTP 404. The v0 API, stored data and published `header.json` and `data.json` files remain available.

Besides delivering charts, the Registry registers and publishes lists that refer to charts. Each refers to charts only by chart fingerprint and file hashes, never copying audio or chart files, and may refer to charts the Registry does not host (charts distributed elsewhere).

| Kind              | What it is                                                                                                        | Existing format                                                                                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Course            | Charts played in order. kind is `grade` (dan certification), `expert` or `nonstop`, with constraints and trophies | `CourseDefinition` (`@be-music/player-engine/course`). Exported as beatoraja `course/*.json`, LR2 `.lr2crs` and the `course` of a difficulty table header        |
| Dan certification | A Course of `kind: 'grade'`; no separate type                                                                     | As above                                                                                                                                                         |
| Difficulty table  | A list of charts with levels, plus its courses                                                                    | The de facto difficulty table format (an HTML page with `<meta name="bmstable">`, `header.json`, `data.json`), which beatoraja and Be-Music Play read from a URL |

- **Ownership and editing:** a Publisher (Artist or Team) owns them, following the Package rows of the permission table in §3.4. Difficulty tables are often maintained by many people, so a Team's editors edit drafts and admins or owners publish.
- **Identity:** a Course stage requires a chart fingerprint and also carries sha256 / md5 for external tools. The chart fingerprint of an external chart is looked up in the Registry's chart_revisions and chart_identities, then in the Scoreboard's confirmed chart files (`confirmedChartFile`). An author can identify a chart the Registry does not host by its file: the server parses the uploaded chart file, records its sha256, md5 and chart fingerprint in chart_identities, and keeps neither the file nor anything else of it. The edit pages add such charts as stages or table entries. Once a change of the fingerprints outdates that record, no lookup finds the chart until its file is identified again. Publishing computes and keeps the course fingerprint (`bmcourse0:…`, the Scoreboard's own `computeCourseFingerprint`), so the course shares the Scoreboard's ranking. A course with a stage whose chart fingerprint cannot be found stays a draft.
- **Versions:** each publication of a Course makes an immutable revision; changing charts or constraints changes the course fingerprint. Difficulty tables are updated continually, so the public URL returns the latest version, and every publication is kept as a revision so differences can be shown.
- **Dan ranks:** the player's dan rank stays a local record judged from the course name ([Courses and dan certification](./course.md)). A dan course registered in the Registry is not an official certification. How to handle official certification is left to a future ADR.
- **Table contents:** each entry has `md5` (required, for compatibility with existing tools), `sha256`, `level`, `title`, `artist`, `url` / `url_diff` (the source and add-on URLs, HTTPS only) and `comment`. An entry referring to a published Registry Release puts its public page in `url`. Private, unlisted and taken-down Releases are never listed: every read of the data leaves out an entry whose Release is no longer listed.
- **Rights:** courses and tables only refer to charts and grant no delivery permission. External URLs are user input; the Registry never fetches them (v0 does not detect broken links either).
- **Delivery:** a table is served anonymously with CORS as `registry.be-music.app/tables/{slug}/` (the HTML, `header.json`, `data.json`). Courses are served through the API and exports (`.lr2crs`, beatoraja JSON).
- **Player:** a table URL is added the same way as the existing difficulty table list in Options (the settings document). A Course is kept on the device by its ID and revision, apart from the player's own courses, in the Be-Music Registry folder by its kind (§3.5, [ADR 0062](./adr/0062-registry-course-storage.md)). The player offers a newer revision and takes it only when the player chooses. The built-in select screen also lists a table's charts by level from `data_url` ([Be-Music Play](./player-browser.md)); that is a player change and not part of the Registry's acceptance criteria.

### 3.8 Notifications

The Registry tells Accounts of five kinds of events, under the bell and, if they turned it on, by push ([Services §8](./services.md#8-notifications)):

| Kind         | Event                                                                                                     | Who is told                                              |
| ------------ | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Registration | It was published, is ready to publish, needs fixes, failed, or could not be published by itself           | The Account that sent the registration                   |
| Invitation   | An invitation to a Team that names an Account                                                             | The invitee                                              |
| Transfer     | A track or Package is offered to them (§3.9), or their own offer was accepted or declined                 | Everyone who may accept; the Account that made the offer |
| Moderation   | A moderator held a release over a report, it came back after the review, or was taken down by a moderator | The Artist, or every member of the Team                  |
| Report       | A new report                                                                                              | The moderators                                           |

- A notification is stored in the batch of the change it tells of, so none tells of a change that was not made.
- The Publisher never learns from a notification who reported a release or what the report says.
- A notification of an invitation links to its page without the token. The page opens for the signed-in invitee alone; the API still takes the token.
- Registrations that end within two minutes share one push. So do transfers offered to the same recipient, or answered by it, within one minute.

### 3.9 Transfers

A Publisher can hand a Track or a Package over to another one, an Artist or a Team ([ADR 0081](./adr/0081-transfers-move-ownership.md)). Nothing moves until the recipient accepts.

```mermaid
flowchart LR
  A[Choose works and a recipient] --> B[Offered]
  B -->|recipient accepts| C[Moved to the recipient]
  B -->|recipient declines| D[Stays with the sender]
  B -->|sender cancels| D
```

- **Who may do it:** those who may publish for the sender offer and cancel; those who may publish for the recipient accept and decline (§3.4). An offer has no time limit, and a work has one open offer at a time.
- **Together:** a form offers up to 200 works, as many as a page of **Manage tracks** lists, and the recipient accepts or declines up to 200 offers chosen with checkboxes on `/studio/transfers`. Each is decided on its own: one that cannot move stays offered, and the others move.
- **What cannot move:** a track on hold over a report, taken down, or with an update in progress, and a Package taken down. This is checked when the work is offered and again, in the same batch as the move, when it is accepted.
- **What moves with a track:** the sender's Distributions of it with every revision, their charts and their registrations. The add-ons of others stay theirs. From then on only the recipient edits, updates and takes it down. The Release Manifests already published are immutable and keep naming the Publisher they were published under.
- **URLs:** every ID stays. A track's page under a former Publisher redirects to its page under the current one, however often it moved. A Package's page, manifests, catalogs of the track and play links have no Publisher in their URLs and do not change.
- **Packages:** the sender's Packages go on listing the public Releases that moved, and a Package that moved goes on listing the sender's public Releases: the transfer adds a permission for that Package (§3.4), which the Release's owner can revoke. An unlisted Release is listed only in its own Publisher's Packages, so it leaves the Package unless both move.
- **Getting there:** **Manage tracks** and **Manage packages** link `/studio/transfers` under their headings. While an offer to or from the Account is open, the link says how many wait for its answer and how many for the recipient's, and Studio's overview shows it, too.
- Offering and answering have pages only; the v0 API has no endpoint for them.

## 4. BMS Release Manifest Specification v0.0.0

### 4.1 Principles

One manifest describes one immutable Release. A Distribution is the delivery unit of one BMS, a Track the musical work, a Chart a logical chart, a Chart Revision one version of a chart file's bytes, and a Release a published version of a Distribution. In v0 a Distribution has exactly one Track; an archive holding several tracks is split at registration. An external add-on chart is a separate Distribution that can be attached to the same Track (after the approval in §3.4). The file format is named after the Release it describes; it was called the BMS Package Manifest until the word Package went to collections, and its old schema URL redirects. A Package is a user-facing collection of Releases (§3.4), a different thing from this format.

JSON is UTF-8 with Content-Type `application/json; charset=utf-8`. Versions follow SemVer. A v0 reader MUST ignore unknown optional fields of 0.x. An unknown major version is `UNSUPPORTED_MANIFEST_VERSION`. During development, writers set `schemaVersion` to `0.0.0`. The format and schema may change incompatibly without a version bump. From version 1 onward, breaking changes are major and optional additions are minor. An unknown required capability refuses playback. The public JSON Schema lives at `/schemas/bms-release/0.0.0.json` and follows the draft format. Published schemas are immutable per version from version 1 onward. Use JSON Schema Draft 2020-12. Generate the schema from valibot definitions with the same `@valibot/to-json-schema` the Scoreboard uses, which emits Draft 2020-12 directly, and test that the schema and the generated types agree. `$schema` is an optional annotation; validation never fetches it.

The types, the validator and the JCS digest live in a runtime-neutral shared package, so the Registry Worker, the Container and the player run the same code. The package is `@be-music/registry-schema` ([ADR 0046](./adr/0046-registry-schema-package.md)).

### 4.2 Identifiers and hashes

| Item                                           | Rule                                                                                                                                                                                                                                                                 |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| trackId / distributionId / chartId / releaseId | UUID v7 (lower case, hyphenated), permanent within the registry, qualified by the external issuer. Existing services use `crypto.randomUUID()` (v4), so put a v7 generator in the shared package                                                                     |
| revision                                       | A positive integer per distribution, increasing from 1. Gaps (failures) are allowed; numbers are never reused                                                                                                                                                        |
| sha256                                         | 64 lower-case hex characters: SHA-256 of the original bytes or of that blob's bytes                                                                                                                                                                                  |
| md5                                            | 32 lower-case hex characters, for original charts only, for compatibility lookups. Never used for integrity or authorization                                                                                                                                         |
| chartFingerprint                               | The chart fingerprint of the Be-Music Fingerprint (`bmfp0:…`, [Be-Music Fingerprint specification](./fingerprint-spec.md)), the same key the Scoreboard, courses and replays use. Computed by `@be-music/chart-model` from the original chart and its file extension |
| manifestDigest                                 | SHA-256 of the manifest's UTF-8 bytes canonicalized with RFC 8785 JCS. Not part of the manifest itself; served by the API and in the ETag                                                                                                                            |

Never change a chart's line endings, BOM, encoding, whitespace or content before hashing. The same original chart does not always play the same with different assets. A file hash says "the same file"; the chart fingerprint says "a chart that plays the same". Neither stands in for the other. The Scoreboard keeps receiving the chart fingerprint, the play fingerprint and the file's SHA-256 / MD5. In addition, native history keeps the releaseId, manifestDigest, chartId and profileId. Replays already record the RANDOM outcomes and the parser and judge versions.

### 4.3 Types (normative data model)

Translate the types and constraints below into JSON Schema. Check referential integrity that a schema cannot express with a separate validator. `?` means optional; `null` is allowed only where a type says so explicitly. The publisher keeps array order stable except where order means something. Identifier and JSON key casing follows the Naming Rules in [AGENTS.md](../AGENTS.md) (`manifestURL`, `licenseURL`).

```ts
type UUID = string;
type SHA256 = string;
type MD5 = string;
type ChartFingerprint = string; // 'bmfp0:' + digest
type DateTime = string; // RFC3339 UTC
// A URL is relative to the manifest URL, or an absolute HTTPS URL
type URI = string;

// The same values as PlayModeLayoutId in @be-music/chart-model
type Mode = '5' | '7' | '9-pms' | '9-bme' | '10' | '14' | '24' | '48' | `generic-${number}`;
// Format of the original file. .n2s is a container around .pms (ADR 0042); .lrx is its own format (ADR 0043).
// .mbm is MacBeat's: BMS that uses #WAVCMD (ADR 0024)
// .bmc and .bmd are KaleidBeat's: BMS with its extension commands, and BMS with synthesizer sounds (ADR 0057)
type ChartFormat = 'bms' | 'bme' | 'bml' | 'pms' | 'mbm' | 'bmc' | 'bmd' | 'bmson' | 'lrx' | 'n2s';
type FileRole = 'chart' | 'audio' | 'image' | 'video' | 'readme' | 'other';
interface BlobDescriptor {
  sha256: SHA256;
  size: number; // nonnegative safe integer; bytes
  mediaType: string;
  url: URI;
}
interface SourceFile {
  path: string; // distribution-root relative, not a URL
  role: FileRole;
  sha256: SHA256;
  size: number;
  mediaType: string;
  url?: URI; // only when delivering the original is allowed; always required for a role=chart entry a chart names (§4.4)
}
interface Chart {
  chartId: UUID;
  format: ChartFormat;
  sourcePath: string; // exactly one sourceFiles entry with role=chart
  sha256: SHA256; // must equal source file sha256
  md5: MD5;
  chartFingerprint: ChartFingerprint;
  encoding: string; // decoder label e.g. shift_jis, utf-8; bmson=utf-8
  mode: Mode;
  title: string;
  subtitle?: string;
  artist?: string;
  subartists?: string[];
  difficulty?: number; // raw declared value, no forced interpretation
  level?: number; // finite, >=0
  bpm?: { initial: number; min: number; max: number };
  durationMs?: number;
  noteCount?: { value: number; algorithm: string };
  features: string[]; // e.g. random, stop, scroll, lnobj, event-bga
  requiredCapabilities: string[];
  assetRefs: string[]; // logical source paths, union of supported branches
  resolutionComplete: boolean;
  missingSoundCount?: number; // sounds the chart plays that the publisher released it without
  presentation?: { preview?: BlobDescriptor; banner?: BlobDescriptor };
}
interface Credit {
  name: string;
  role: 'music' | 'chart' | 'bga' | 'artwork' | 'vocal' | 'other';
  url?: URI;
}
interface Rights {
  // Publication requires confirmed grants for each enabled use.
  licenseExpression?: string; // SPDX expression if applicable
  licenseURL?: URI;
  attribution?: string;
  webPlayback: boolean;
  originalDownload: boolean;
  derivatives: boolean;
  bemuseDistribution: boolean;
}
interface BundleSlice {
  bundleId: string;
  offset: number; // absolute byte offset in the complete bundle
  length: number;
  sha256: SHA256; // hash of slice bytes
  mediaType: string;
}
// A logical path maps to either a standalone blob or a range in a bundle, never both
type AssetMapping = { sourcePath: string } & (
  | { blob: BlobDescriptor; bundleSlice?: never }
  | { bundleSlice: BundleSlice; blob?: never }
);
interface Profile {
  id: string; // unique, lower-case slug, e.g. native-original, native-web
  kind: 'original' | 'optimized';
  chartIds: UUID[];
  requiredCapabilities: string[];
  chartCapabilities?: Record<UUID, string[]>;
  assets: AssetMapping[];
  bundles?: { id: string; blob: BlobDescriptor }[];
  conversion?: { recipeId: string; toolchain: string; parameters: Record<string, string | number | boolean> };
}
interface Presentation {
  preview?: BlobDescriptor;
  artwork?: BlobDescriptor;
  banner?: BlobDescriptor;
  readmePath?: string;
  // Measurements only. The playback policy (docs/loudness-normalization.md) decides the gain applied
  loudness?: {
    integratedLufs: number;
    truePeakDbtp: number;
    algorithm: string; // meter and mix version; the player uses the values only when it matches its own meter (§5.3)
    referenceChartId: UUID;
  };
}
interface BMSReleaseManifestV0 {
  $schema?: URI;
  schemaVersion: string; // 0.x.y
  issuer: URI; // HTTPS origin (no path/query/fragment)
  distributionId: UUID;
  trackId: UUID;
  releaseId: UUID;
  revision: number;
  publishedAt: DateTime;
  publisher: { id: UUID; kind: 'artist' | 'team'; name: string }; // snapshot of the name at publication
  track: {
    title: string;
    artist: string;
    genre?: string;
    description?: string;
    tags?: string[];
    credits: Credit[];
    links?: { label: string; url: URI }[];
  };
  rights: Rights;
  sourceFiles: SourceFile[];
  charts: Chart[];
  profiles: Profile[];
  presentation?: Presentation;
  distributions?: {
    originalArchive?: BlobDescriptor;
    compactArchive?: BlobDescriptor; // the download profile's files
    bemuse?: { manifestURL: URI; chartIds: UUID[] };
    ipfs?: { cid: string }; // optional; do not invent CID from SHA-256 alone
  };
  extensions?: Record<string, unknown>; // reverse-DNS namespace
}
```

### 4.4 Constraints, references and the public manifest

- `sourceFiles` lists the originals the published profiles can reference. Originals that are not published (assets before conversion and so on) stay in a separate internal source inventory. Even when only an optimized profile is published, the original charts are published for delivery, with their MD5 / SHA-256 and chart fingerprint.
- Include `SourceFile.url` only when access to the original is allowed. It is always required for the entry a `Chart.sourcePath` names. Logical asset paths may reference source entries without a URL. If even the paths and digests of unpublished originals must stay secret, refuse the registration or leave it to a future specification.
- With `originalDownload=false`, omit `originalArchive` and publish no original profile. The license screen still states that the original charts, and the converted assets needed to play, can be fetched.
- With `originalDownload=true`, the preparation packs every uploaded file into `originalArchive`: a ZIP of stored (uncompressed) entries under their paths, with UTF-8 names, each dated with the file's own time where the upload recorded one (§5.1): the local time in the DOS fields and the instant in an Info-ZIP extended timestamp. A file without a time gets 1980-01-01 00:00, the earliest DOS date, and no extra field. The same files with the same times always make the same bytes. The Registry does not store the ZIP. Every byte of such a ZIP follows from its files' paths, sizes, times and CRC-32s, so the preparation stores that list as the ZIP's index (`archives/{sha256}.json`, by the SHA-256 the ZIP has) and the Delivery Worker makes the ZIP, or any byte range of it, from the files' blobs as it is read. `originalArchive` describes it as any blob: its SHA-256, its size and its URL, with `Range` and `ETag` as for a stored file. Publishing checks that the index and the blobs of the files it names are there. The Delivery Worker serves it with `Content-Disposition: attachment` named after the track, and the track page links it. A release whose index is of another version, or missing, offers no ZIP until the index is written again.
- With both `originalDownload=true` and `derivatives=true`, the preparation also packs `compactArchive`, the compact version: a ZIP made the same way of every uploaded file, each one the download profile (`native-web`) converted replaced by what it became, under the extension of what it now is (`kick.wav` as `kick.ogg`, `bg.bmp` as `bg.png`). The charts are not changed: LR2 and beatoraja look a sound up as Ogg and an image up as PNG when the name a chart gives is missing ([asset lookup](./format-compat-bms.md#219-asset-file-lookup)). A file whose new name another uploaded file has already, in any case, stays as it was uploaded. Without a converted file there is no compact version. The Delivery Worker names it after the track with ` (compact)`, and the track page links it beside the originals. A reader may download it only while the Release's rights still hold both permissions. Releases published before it get none.
- A published Package that is not private offers the ZIP of all its tracks at `{USER_CONTENT_ORIGIN}/releases/packages/{packageId}/original.zip`, and at `compact.zip` with the compact version of each track that has one and the originals of the others. It holds the tracks of the latest Edition that the Package may list now (§3.4) and that allow the download; the Package's page says how many when it is not all of them. Each track is whole, whichever charts the Edition selects, in a folder named `[artist] title`, which takes the place of a folder that holds all the track's files. Characters Windows refuses become `_`, and a name already taken gets a number. Nothing is stored for this ZIP: the Delivery Worker makes it, or any byte range of it, from the indexes of the tracks' ZIPs, and uses ZIP64 past 4 GiB or 65,534 files. Its `ETag` follows from the tracks it holds, so a download resumed with `If-Range` after one changed starts over. A track whose ZIP has no index is left out until it is migrated.
- With `derivatives=false`, generate no converted audio, images, previews, BGA and so on; the originals are delivered as they are, in `native-original` with `originalDownload=true` and otherwise in a `native-web` profile that passes them through (`passthrough-0`). Only `webPlayback=false` stops a preparation.
- `bemuseDistribution=true` means web playback, the necessary conversions and fetching by third-party players are allowed. Without it, omit `distributions.bemuse`.
- `sourceFiles.path` is UTF-8 NFC, `/`-separated and relative. Refuse empty segments, `.`, `..`, backslashes, NUL and control characters, absolute paths, drive letters and URL forms. Paths are at most 1024 UTF-8 bytes. The browser decodes a ZIP's file names as it unpacks the ZIP and sends the decoded paths; the original name bytes are not kept. Never alter the original archive.
- Paths are case-sensitive and unique. On a collision under NFC or case folding, never overwrite: ask the user to fix it. Alternative resolution by case and extension shares the existing player's rules (§5.2), and the result is recorded.
- URIs follow the HTTP client's URL resolver: a URL relative to the manifest, or HTTPS only. `data:`, `file:`, `javascript:` and URLs with credentials are forbidden. Never confuse paths with URLs; encode per segment. File URLs in manifests the service issues are limited to the release's own Delivery Worker paths.
- chartIds, profileIds, bundleIds and source paths are unique within their scope. Chart.sha256 equals SourceFile.sha256. chartFingerprint equals the value recomputed from the original. A profile's chartIds are a subset of charts. Assets reference only paths in sourceFiles. Every asset a chart needs resolves in each profile (a profile without BGA needs an explicit capability or constraint). Bundle slices satisfy `0 <= offset`, `0 < length`, `offset+length <= bundle.size`. Hashes match the actual bytes.
- A chart is `resolutionComplete=false` when a sound that one of its objects plays, in any RANDOM branch, resolves to no file. A definition that no object uses does not count. Such a chart is not part of any published profile, unless the author accepts the missing sounds: the preparation then delivers it with `resolutionComplete=true` and counts them in `missingSoundCount`, and they stay silent. The acceptance covers the files as scanned, so a new scan drops it, and no other error can be accepted. Never publish while ignoring some RANDOM branches. When analysis fails, say why.
- Sizes, times and offsets are nonnegative safe integers; BPM is a finite positive number; loudness values are finite. No NaN or Infinity. Refuse duplicate JSON keys. A manifest is at most 8 MiB (initial setting). Put per-string and per-array limits in the JSON Schema.
- `requiredCapabilities` contains only strings whose meaning the implementation defines. Initial v0 candidates: `bms`, `bmson`, `lrx`, `audio-ogg-vorbis`, `audio-opus`, `event-bga`, `video-mp4`, `video-webm`, `dp`, `random`. Publish the capability dictionary with the specification, and refuse unknown required values. The player picks a supported profile and says why others are unsupported.
- `rights` is the distributor's public summary of what they declare, not proof of rights. Never put rights evidence or personal data in a manifest. Rights are recorded per release; the current takedown state and Package permissions (mutable) are resolved by the Registry API. A release whose `originalDownload` or `bemuseDistribution` changed after publication is served with a copy of its manifest that has the new `rights` (§10.1). Package permissions stay separate from the immutable manifest's rights snapshot.

### 4.5 Delivery profiles and bundles

When playing one chart, consider only profiles containing its ID. Use the chart’s `requiredCapabilities` and the chosen profile’s `chartCapabilities[chartId]` for its resources. If that entry is absent, use the profile’s aggregate `requiredCapabilities` with the chart’s requirements. After choosing a profile, load the chart file and the mappings for its `assetRefs`.

`native-original` is offered only when allowed. The two `native-web` profiles are optimized: one for browser playback, one as the smaller download that LR2, beatoraja and browsers all read. The Registry writes them in the order a player should try them:

- `native-web-opus`, the browser profile, when a file was converted for it: the lossless sounds as Ogg Opus, the BMP images as lossless WebP (§5.3.1) and the BGA videos as WebM (§5.3.2). It requires `audio-opus` when it holds an Opus sound.
- `native-web`, the download profile, when a file was converted for it, or when the originals may not be downloaded: the lossless sounds as Ogg Vorbis and the BMP images as PNG, which lose nothing, and the videos as they were uploaded, which LR2 and beatoraja play. It requires `audio-ogg-vorbis` when it holds a Vorbis sound. With nothing converted, or without the `derivatives` right, it passes every asset through (`passthrough-0`).
- `native-original`, when the originals may be downloaded: every file as it was uploaded.

A player takes the first optimized profile whose capabilities it has, else the first original one (`selectManifestProfile`). Be-Music Play decodes a short Ogg Opus sound with `decodeAudioData` to learn whether the browser has `audio-opus`; one that does not plays the download profile, whose Vorbis may lose a few samples at a sound's start or end (§5.3.1). Each profile bundles the files it delivers, converted or not.

Audio is delivered as individual blobs or, optionally, as bundles. In v0 a native delivery bundle is plain concatenation (no header; offsets are absolute from the start of the file). It supports range or whole fetches, checked by the slice SHA-256. The Bemuse-compatible bundle is a different format (`.bemuse`, §6.3).

The Registry bundles a profile's small assets when it prepares a draft, because a release of a thousand keysounds otherwise costs a thousand requests, and the requests, not the bytes, are what a play waits for:

- A file of 1 MiB or less goes into a bundle; a larger one (a video, a long sound) and an empty one stay blobs of their own.
- A bundle holds at most 8 MiB. Files are added in path order, so those of one directory share a bundle.
- A file listed under several paths is held once, and a bundle that would hold one file is not made.
- A bundle is a content-addressed blob like any other (`files/{sha256}`), with the media type `application/octet-stream`.

Be-Music Play fetches a bundle whole when a play first reads one of its slices, cuts the other slices from the same bytes, and drops them 30 seconds after the last read.

Never rewrite an original BMS to replace file names. The player's resolver maps logical paths to converted assets. Only when a converted BMS is needed for compatibility is it a derived chart with its own hash.

Be-Music Play fetches a single bundle slice with one HTTP Range request when it needs only that slice and the slice occupies at most one quarter of the bundle. When it needs multiple slices from a bundle, it fetches the bundle once and uses its slices. If a server returns the whole bundle to a range request, the player extracts and verifies the requested slice.

For new bundled originals and converted sounds and images, the individual `blobs/{sha256}` object has a zero-byte body. R2 metadata records the bundle SHA-256, total size, offset and length. Individual reads stay within this range. Existing files and references remain usable. GC must retain the bundles of live references ([ADR 0053](./adr/0053-registry-bundle-slices.md)).

### 4.6 URL examples

```text
https://registry.be-music.app/v0/distributions/{distributionId}/releases/{revision}/manifest
https://registry.be-music.app/v0/releases/{releaseId}/manifest
https://{USER_CONTENT_ORIGIN}/releases/{releaseId}/files/{sha256}
https://{USER_CONTENT_ORIGIN}/releases/{releaseId}/bemuse/bemuse-song.json
```

`{USER_CONTENT_ORIGIN}` is `usercontent.be-music.app` on the official deployment (preview `usercontent.preview.be-music.app`); a self-hosted instance sets its own ([Services and environments](./services.md) §5). The public pointer (latest) is mutable; a revision's manifest is immutable but refused once taken down. "Immutable" does not mean permanently reachable.

When chart metadata was regenerated, or a permitted use changed after publication (§10.1), catalogs and release details return a manifest URL with `?metadata={digest}` and the matching manifest digest. This URL identifies an immutable copy for the same Release, which `GET /v0/releases/:id/manifest` returns too. The URL without the query parameter still serves the original document and its digest. Both URLs follow the Release's visibility and takedown rules. Clients should use the complete `manifestURL` supplied by the Registry.

After a change of the fingerprints, moderators can compute the stored ones again with `POST /v0/admin/fingerprints/recompute`, which defaults to a dry run. It makes such a copy of each Release's manifest from its chart files, then updates the latest revision of each Course. See the [operations guide §5.3](./registry-operations.md#53-computing-fingerprints-again).

## 5. Registration and conversion pipeline

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Registry API
  participant R as R2
  participant W as Workflow
  participant C as Container
  participant D as D1
  B->>A: create draft + upload session
  loop 16 MiB parts
    B->>A: upload part (stream)
    A->>R: uploadPart
    A-->>B: ETag
  end
  B->>A: complete upload
  A->>R: complete multipart + HEAD
  B->>A: submit registration details
  A->>D: save settings, rights, inventory and scan job
  A->>W: start or reconcile job
  W->>R: read chart files
  W->>W: analyze and validate
  W->>R: store scan report
  W->>D: SCANNED / NEEDS_FIX
  W->>D: queue preparation after a successful scan
  W->>W: run preparation when capacity is available
  W->>C: convert, package, verify
  C->>R: immutable blobs + manifests
  W->>D: Apply the selected release visibility
  B->>A: Check the result
  A-->>B: Release details
```

### 5.1 Upload

MUST: use the R2 multipart API. The Upload Worker streams parts from the browser through. Check part number, length, session owner, expiry and quota. Every part but the last is a fixed 16 MiB (above R2's 5 MiB minimum). The session stores the uploadId and the R2 key; the client can never choose a key. An ETag manages the transfer and is not a SHA-256. On completion, check every part and the total size, and compute the SHA-256 on the server.

Start with the authenticated Upload Worker. Presigned PUT / UploadPart directly to R2 may come after load measurements. Signed URLs must then be short-lived, fixed to one key and part, with CORS limited to the exact origin and verification and quota after completion. Never give long-lived R2 credentials to the browser.

Folder input is a file inventory with relative paths plus per-file uploads (small files by streamed PUT, large ones by multipart). Small files may travel together: `POST /v0/drafts/:id/upload-bundles` takes a ZIP of stored (uncompressed) entries of at most 16 MiB of files and 500 entries, and completes each file as its own upload, so a folder of thousands of keysounds costs a few requests instead of three per file. A compressed entry is refused, so no entry expands beyond the body. The rate limit counts a bundle as one upload. The Worker holds a bundle's files whole, so it computes each one's SHA-256 there, has R2 check it on the way in and records it with the upload; the scan then reads only the charts among them. A file sent on its own goes out in parts, three of a file at a time, so the pause while the Worker stores each part in R2 does not leave the connection idle. Each file's session belongs to the draft; after all files arrive, the browser commits the inventory and starts the scan. Generating a streaming ZIP in a Web Worker / OPFS is allowed as an option, never required. Never hold a huge Blob whole in memory. Keep the original files' bytes, and keep a generated ZIP apart from "the original ZIP the author supplied".

Each file carries the time it last changed, as `modifiedAt` on `uploads` and `upload-claims`, and in each bundle entry's DOS fields and extended timestamp. The time is ISO 8601 to the second with the UTC offset of the clock that dated it (`2008-05-01T21:30:13+09:00`), so the ZIPs a track offers (§4.4) keep both the instant and the local time an archiver without the extended timestamp shows. The browser dates a picked file by its `lastModified` on the browser's clock, and a file from a ZIP by its entry: the extended timestamp or NTFS time with the offset its DOS time implies, or the DOS time alone on the browser's clock. An entry dated 1980-01-01 00:00 alone records no time. A converted file in the compact ZIP keeps the time of the file it was made from. A file without a time, including one uploaded before the Registry kept times, is dated as §4.4 says.

A Release keeps the newest of these times among its chart files as `files_modified_at`, apart from `published_at`, which is when it was published on the Registry. Only the charts count: a readme or a sound added for the upload does not make the work newer. A time up to 1980-01-01, where the clocks of ZIPs and of undated files start, and a time after the publication are left out, and a Release with no time left has none. The public API returns it as `filesModifiedAt` in a Release. It is not in the manifest, and the author cannot edit it.

The browser reads and sends a draft's files in this order:

```mermaid
flowchart TD
  zip["ZIP: unpacked in a Web Worker,<br/>dated by its entries"] --> list
  folder["Folder or files:<br/>dated by lastModified"] --> list
  list["File list<br/>path, size, modifiedAt"] --> sent["Drop the files already sent<br/>GET uploads"]
  sent -->|1 KiB or more| claim["Hash and claim<br/>upload-claims"]
  sent -->|smaller| queue
  claim -->|taken| held["Not sent:<br/>the stored blob is used"]
  claim -->|not taken| queue["Send queue<br/>large files first, 8 at once"]
  queue -->|large| parts["uploads and parts<br/>16 MiB, 3 at a time"]
  queue -->|small| bundles["upload-bundles<br/>stored ZIP of up to 16 MiB"]
```

Whichever way a file arrives, the Upload Worker records it as one `upload_sessions` row:

```mermaid
flowchart TD
  subgraph requests[Requests]
    bundle[upload-bundles]
    upload[uploads and parts]
    claimed[upload-claims]
  end
  bundle --> staging[("R2 staging<br/>unverified files")]
  upload --> staging
  claimed --> blobs[("R2 blobs<br/>nothing written")]
  staging --> sessions["D1 upload_sessions<br/>path, size, sha256, modifiedAt"]
  blobs --> sessions
  sessions --> commit["Commit the inventory<br/>and queue the scan"]
```

A file the Registry already holds as a blob is not sent again. Before sending a file of 1 KiB or more, the browser hashes it in a Web Worker and claims it with `POST /v0/drafts/:id/upload-claims`:

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Upload Worker
  participant R as R2 ARTIFACTS
  B->>B: SHA-256 and proof of each file
  B->>W: upload-claims (path, size, sha256, proof)
  W->>R: Read blobs/{sha256}
  W->>W: Compare size and proof
  W-->>B: items (taken), deferred
  B->>W: Send only the other files
```

- **Scope**: every blob of the Registry, whichever publisher stored it. A hash alone claims nothing, because a published manifest lists the SHA-256 of every original, including those nobody may download.
- **Proof of possession**: `proof` is the SHA-256 of `be-music-registry-claim-v1\n{draftId}\n` (UTF-8) followed by the file's bytes. Only someone with the whole file can compute it, and it is good for that draft alone. The Worker reads the blob to check it.
- **Answer**: `items` lists the claims taken. A blob that is missing, has another size or does not match the proof is left out in the same way, with no reason given. `deferred` lists paths the request did not get to: a request checks up to 512 MiB, counted from the sizes the claims declare, so the answer does not depend on what the Registry holds. The first file is always checked. The browser claims deferred files again and sends the others the usual way.
- **Limits**: 200 files and 64 KiB of JSON per request, under the upload rate limit. A claimed file counts toward the draft's quota like a sent one and replaces an earlier file of the same path. Each request that takes a file leaves one `upload.claim` audit row.
- **Session**: a claimed file is an `upload_sessions` row with `source = 'blob'`, completed, with its SHA-256; nothing is written to staging. The scan and the preparation read such a file from `blobs/{sha256}` and never store it again. When the blob is gone by then, the job fails for good and names the file to upload again.
- **Failure**: claiming only saves a transfer. When hashing or the request fails, the browser sends the files as before; only a lost session pauses the upload.

A blob a completed `source = 'blob'` session of a live draft names is referenced: blob GC (§9.3) must keep it.

### 5.2 Validation and analysis

A scan runs these steps; the rules for each follow.

```mermaid
flowchart TD
  read["Read the inventory<br/>upload_sessions"] --> parse["Analyze the charts<br/>chart-parser, asset references"]
  parse --> report["Store the report in R2 staging<br/>and fill blank track fields"]
  report -->|errors| fix[NEEDS_FIX]
  report -->|no errors| scanned[SCANNED]
  scanned --> queued["Queue the preparation<br/>when the rights allow it"]
  details["Author sends the details<br/>settings, rights, visibility"] --> queued
```

- The Registry receives single files: the browser unpacks a ZIP before the upload. Check each file's path and size and the draft's totals (§9.3). The scan tells a file's kind by its extension, except that the metadata macOS and Windows write (§3.2) is kept as a file of no kind.
- Compute the original MD5 / SHA-256 and the chart fingerprint of BMS / BME / BML / PMS / MBM / BMC / BMD / bmson / `.n2s`. LRX (`.lrs`, `.lrh`) is not scanned yet: the file is kept and reported as unsupported. Read `.mbm` and `.bmc` as BMS and `.bmd` as the player does, with its object IDs in base 62 ([ADR 0057](./adr/0057-bmd-synthesis.md)). Detect UTF-8 / BOM, CP932 / Shift_JIS and other encodings; let the user choose when ambiguous. Validate bmson JSON as UTF-8.
- Suggest candidates for the same track, but never merge into another author's track by title or hash alone. Candidates come from the Registry's Tracks and the Scoreboard's `chartset` (BMS Search's works). Record the chartset match as a reference only; never use it for Track ownership or permissions. An hourly sweep records each listed Track's chartset (`tracks.chartset_id`), and a draft's page shows the work its charts are filed under and the Registry's other Tracks of it ([ADR 0055](./adr/0055-registry-scoreboard-bindings.md)). When stripping a common folder prefix, check the path references.
- Extract BPM, STOP, SCROLL, RANDOM, LN, BGA, mode and so on with the existing parser (`@be-music/chart-parser`, in the Worker or its Workflow) and `@be-music/chart-model`. State the noteCount algorithm and version. For RANDOM, check the assets each branch depends on; exceeding the search limit blocks publishing that chart rather than warning.
- A parsed chart takes several times its file's size, so the Worker, which has 128 MB, reads charts of at most 8 MiB, 48 MiB together. The video Container analyzes the others, up to 32 MiB each, with the same code (`container/analyze-chart.ts`): its Durable Object streams the chart from R2 after a line of JSON that lists the draft's files, and returns the analysis. A larger chart is an error (`chart-too-large`). The Bemuse export, which parses its charts in the Worker, leaves out a chart over 8 MiB; the release still delivers it.
- Resolve a BMS's asset references (case, relative paths, alternative extensions) exactly as the existing player does. The rules live in `@be-music/chart-model` (`resolveChartAssetKey`, `resolveChartAudioKey`, `resolveChartBGAKey` and the candidate lists they walk), which is runtime-neutral: the web player, the Container and the players that read from disk pass their own case-insensitive file index as the lookup. Classify missing audio, conflicts and broken files. Having no BGA is not an error. A release leaves out a chart that misses a sound, so a draft none of whose charts has all of its sounds is an error (`no-playable-charts`) and goes to `NEEDS_FIX`. A release delivers the files its charts refer to: the sounds the player loads (a valid `#EXWAV` names its slot's file instead of the slot's `#WAV`), the `#PREVIEW` file (bmson `preview_music`) when it resolves to one, the BGA (with the video of a `#VIDEOFILE` or `#MOVIE`) and the header images. The sounds, BGA, videos and header images that only a `#RANDOM` or `#SWITCH` branch names are among them, whichever branch it is. A `.bmd` `#WAV` that defines a synthesizer sound names no file and is never missing; such a chart's `#SOUNDFONT` file is one of its assets, and a font the draft lacks is a warning, as the player then plays the chart with its default font. A `#MIDIFILE` is an asset too, with the chart's `#SOUNDFONT`; a MIDI file the draft lacks is a warning (`missing-midi`), as the player then plays the chart without it.

### 5.3 Media conversion

| Target           | Initial policy (adjust after measuring)                                                                                                                                                 |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Native keysounds | The originals when allowed. Ogg Opus (`web-opus-0`) for the browser profile, Ogg Vorbis (`bemuse-ogg-0`) for the download profile (§5.3.1)                                              |
| Bemuse keysounds | Ogg Vorbis, the download profile's conversion. Check in Bemuse how it resolves the original names and the `.ogg` alternatives                                                           |
| Images           | From a BMP without alpha, lossless WebP (`web-webp-0`) for the browser and PNG (`web-png-0`) for the download, keeping every pixel; other images as they are                            |
| Video            | VP9 in WebM (`web-vp9-0`) for the browser, from the largest of a video's uploaded formats or from one no browser plays; the download keeps the upload (§5.3.2)                          |
| SoundFont        | The font a `.bmd` chart names, trimmed to what its charts play, as an SFe bank of Ogg Vorbis samples (`soundfont-sfe-vorbis-0`) for the browser; the download keeps the upload (§5.3.3) |
| Preview          | The file a chart's `#PREVIEW` names. When no chart names one, the loudest 30 seconds of a chart as Ogg Vorbis (`preview-ogg-0`) (§5.3.4)                                                |
| Loudness         | Optional. Put into `presentation.loudness` only when measured with the player's own meter and mix (below)                                                                               |

Never normalize audio files individually. Keep the keysounds' balance, leading silence, length, sample positions, bmson audio slicing, loops and so on. Measure with fixtures the drift codec delay / padding and resampling cause. When optimizing assets would lose fidelity, provide the original profile or a lossless fallback rather than forcing a conversion.

#### 5.3.1 Web recipes and what was measured

With the `derivatives` right, the prepare job converts the assets its charts use in the Container. A recipe's ID names its FFmpeg arguments and toolchain (`src/convert/recipes.ts`), and a file converted once is reused by that ID, so a recipe whose output changes takes a new one ([Versioning](./versioning.md#6-services)).

| Recipe         | Input                                  | Output     | Parameters                                                                                    |
| -------------- | -------------------------------------- | ---------- | --------------------------------------------------------------------------------------------- |
| `web-opus-0`   | WAV or FLAC, 50 ms or longer, ≤ 32 MiB | Ogg Opus   | libopus, 96 kbit/s VBR (48 kbit/s mono), no filter; FFmpeg resamples to the nearest Opus rate |
| `web-webp-0`   | BMP of 1, 4, 8 or 24 bits per pixel    | WebP       | lossless, `-compression_level 4 -quality 75`, no scaling                                      |
| `bemuse-ogg-0` | WAV or FLAC, ≤ 32 MiB                  | Ogg Vorbis | libvorbis, quality 3, no filter; the sample rate stays                                        |
| `web-png-0`    | BMP of 1, 4, 8 or 24 bits per pixel    | PNG        | lossless, `-pred mixed`, no scaling                                                           |

The browser profile takes the first two, the download profile the last two. The pixels are the same under every setting; the settings trade the time to encode for the size of the file. An earlier recipe (`-compression_level 6 -quality 100`) tried every way to encode: on four images of 640x480 it took 6 to 18 times as long as its successor (`-quality 90`) for files at most 1.5% smaller. `web-webp-0` lowers the method too: on eight generated images (FFmpeg on one thread, arm64) it took 63% to 64% of the time of that successor, for files 1.0% to 1.7% larger.

- Opus takes 96 kbit/s for a stereo sound, the lower end of Xiph's recommended 96 to 128 kbit/s for stored music. In the public multiformat listening test of July 2014 (listening-test.coresv.net), Opus 1.1 at 96 kbit/s scored 4.65 of 5, ahead of AAC (4.40), Ogg Vorbis (4.24) and MP3 at 128 kbit/s (4.24). A mono sound takes half, 48 kbit/s, by the channels in its WAV or FLAC header; a sound whose header gives none takes the stereo rate. An earlier recipe took 128 kbit/s for every sound.
- A sound that is already lossy (Ogg, MP3, AAC, …) stays as it is: converting it again only loses more.
- A file stays as it is when its header does not fit the recipe, when FFmpeg cannot read it, or when the result is no smaller. So a profile maps each path to its converted file or to the original.
- No sound of a draft is converted to Opus when one of its charts plays a sound at an `#EXWAV` frequency (`f`): the player pitches such a sound against its file's sample rate, which Opus does not keep. Vorbis keeps it, so the download profile still converts them.
- A converted file is a blob under its own SHA-256. The D1 table `derived_files` records, by recipe and source SHA-256, where it is, or why the file was kept. A preparation reads the records of all its sources in one query, so a rerun, or another draft with the same files, converts only what is left.

**Measured on 2026-12-08.** Synthetic keysound fixtures (a click on the first sample, 50 ms of leading silence, 8-bit 11 and 22 kHz, 48 kHz, 96 kHz 24-bit, sounds of 64 to 4,000 samples, a 30-second sound with a click every second, unequal channels, a full-scale square wave) were encoded with the pinned FFmpeg and decoded with `decodeAudioData` at 44.1 and 48 kHz in Chrome 158, Firefox 161 and Safari 27.2 on macOS. Each result is compared with the WAV decoded the same way.

| Codec             | Browser | Length against the WAV                                                  | Start of the sound                             |
| ----------------- | ------- | ----------------------------------------------------------------------- | ---------------------------------------------- |
| Opus, 128 kbit/s  | Chrome  | −1 to +2 frames                                                         | unchanged                                      |
| Opus, 128 kbit/s  | Firefox | 0 to +1 frames; +196 to +312 for a sound of 400 samples or fewer        | unchanged                                      |
| Opus, 128 kbit/s  | Safari  | 0 to +2 frames                                                          | unchanged                                      |
| Vorbis, quality 5 | Chrome  | the last 128 to 256 source samples are missing; a 64-sample sound fails | unchanged                                      |
| Vorbis, quality 5 | Firefox | unchanged                                                               | unchanged                                      |
| Vorbis, quality 5 | Safari  | 59 to 557 frames shorter; a 64-sample sound is empty                    | up to the first 819 frames (17 ms) are missing |

- Opus keeps the length despite its pre-skip and its 48 kHz rate, because the decoder drops the pre-skip and trims the end to the granule position. The clicks of the 30-second sound stay on the same frame at 0, 9, 19 and 29 seconds.
- The level stays within 0.1 dB and the two channels keep their balance, for both codecs. A full-scale square wave decodes to peaks of 1.3 in floating point, unclipped.
- Firefox pads an Opus stream of a single packet by the pre-skip. That is why `web-opus-0` leaves a sound under 50 ms alone; such a sound saves little anyway.
- Safari drops the start of an Ogg Vorbis sound: the click on the first sample came back 7 dB quieter. Chrome drops the end. This also holds for Ogg Vorbis sounds an author uploads, which the Registry does not change.
- The fixtures were encoded at 128 kbit/s, as an earlier recipe did. The pre-skip and the granule position that keep the length do not depend on the bitrate, so the lengths should hold at 96 and 48 kbit/s (inferred, not measured again).
- Size: a 0.5-second 44.1 kHz stereo WAV of 88,244 bytes becomes 8,716 bytes of Opus at 128 kbit/s; the 30-second one goes from 5,292,044 to 406,129 bytes.
- Images: the PNG has the same pixels as the BMP in every fixture (24-bit, and 32-bit with and without an alpha mask). A 256×256 24-bit BGA frame goes from 196,662 to 2,005 bytes.
- **Measured on 2026-12-10**, the 60 8-bit BGA BMPs of one package: 3,468,238 bytes as BMP, 1,067,803 as PNG and 749,632 as lossless WebP from the pinned FFmpeg, every pixel equal to the BMP's. Lossy WebP at quality 80 was 383,524 bytes but turned 4.4% of the pure-black pixels, which a layer BGA keys out, into other colours, so it is not used. libwebp may change the colour under a transparent pixel, which is why only BMPs without alpha are converted; it writes an opaque image without alpha, so Be-Music Play keys `#EXBMP` on it as it would on the BMP. LR2 and beatoraja do not read WebP, so the download profile takes PNG.

So the browser profile is Opus: each browser measured decodes it without losing samples. The download profile is Ogg Vorbis, which LR2 and beatoraja play (whether they play Opus was not checked); a browser plays it only when it lacks Opus, and may then lose the samples above. The Bemuse export packs the same Vorbis, so each sound is converted to Vorbis once.

#### 5.3.2 Video

With the `derivatives` right, the prepare job also converts the BGA videos its charts use for the browser profile.

| Recipe      | Input                                                                                                       | Output      | Parameters                                                                                                 |
| ----------- | ----------------------------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------- |
| `web-vp9-0` | MPEG-1/2 (`.mpg`, `.mpeg`, `.m1v`, `.m2v`), AVI and WMV, or the largest of a video's formats; 1 GiB or less | VP9 in WebM | libvpx-vp9, `-crf 32 -b:v 0`, `-deadline good -cpu-used 5`, 4:2:0, the first video stream only, no scaling |

- Every frame keeps its timestamp (`-fps_mode passthrough`), so a variable frame rate stays one and the BGA keeps its timing. No frame is added, dropped or resized, and the audio is left out.
- A video may be uploaded in several formats of one name in one folder (`bga.mpg`, `bga.wmv`, `BGA.mp4`). The video Container then measures the frame of each, from what FFmpeg prints as it opens the file (the image has no `ffprobe`), and converts the one of the largest width × height, whatever its format. On a tie the file the chart resolves to wins; a file it cannot measure is passed over. A video uploaded in one format is not measured.
- Otherwise an MP4, WebM, QuickTime or Matroska video stays as it is: a browser that plays its codec plays the file, and Be-Music Play transcodes the rest itself, as it does for a folder on disk.
- `native-web-opus` delivers the converted video under the path the chart resolves to (`bga.mpg`, or `bga.mp4` where the player would take that instead), with the media type `video/webm`. `native-web` and `native-original` deliver the upload, which LR2 and beatoraja play and no browser plays in every format.
- The profiles require no capability for it. Be-Music Play reads a video's container from its first bytes, not from its path, and a browser that does not play WebM gets the file transcoded by the player's own FFmpeg, as it would the original (inferred; no such browser was measured).
- A converted video is delivered even when it is larger than its source, since it is converted to be played. A video FFmpeg cannot convert, or does not finish in 45 minutes, stays as it is.
- H.264 would play in the same browsers but needs libopenh264, the only H.264 encoder in the pinned LGPL build.

A video is too large for RPC (32 MiB, `MAX_CONVERSION_INPUT_BYTES`) and takes longer than one call may wait, so it runs in a Container of its own, `registry-video-converter-object` on `standard-2` (1 vCPU, 6 GiB, 12 GB disk), driven by short calls that each move the conversion on (§5.4):

```mermaid
sequenceDiagram
  participant J as Prepare job
  participant D as Video Durable Object
  participant C as Container
  participant R as R2
  participant B as D1
  J->>D: advance(source)
  D->>R: read source
  D->>C: write input, start FFmpeg detached
  D-->>J: running
  loop every 1 to 5 s
    J->>D: advance(source)
    D->>C: status
    D-->>J: running
  end
  J->>D: advance(source)
  D->>C: status, read output
  D->>R: store blobs/<SHA-256>
  D-->>J: done (SHA-256, size)
  J->>B: record in derived_files
```

- The Durable Object streams the source from R2 into the Container and the result back, so a video never sits in a Worker's memory and the Container needs neither network nor credentials.
- The conversion lives in a directory named by the recipe and the source's SHA-256, and a source always goes to the same instance. A prepare job that stopped and was claimed again therefore finds its conversion still running, and two drafts with the same video share one.
- A Container that restarted has lost the conversion; the next call sends the source again. The job renews its lease while it waits.

**Measured on 2026-12-08.** 17 BGA videos of BMS (6 MPEG-1 `.mpg`, 2 `.mpeg`, 1 `.m1v`, 5 WMV with MS-MPEG-4 v3, WMV2, WMV3 and VC-1, 3 AVI with MPEG-4 and raw video; 256×256 to 1280×720, 24 to 59.94 fps, 465 MiB in all) were converted whole with the recipe's arguments by FFmpeg 9.1 on one thread of an Apple M5. The pinned FFmpeg converted the first 10 seconds of each under emulation, without an error, and ran the detached start, status and read-back commands as the Container's user.

| Measure                            | Result                                                                                                          |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Converted                          | 17 of 17; each output has as many frames as its source (1 to 9,973)                                             |
| Timestamps                         | within 1 ms of the source's, the resolution of WebM (checked on 3 files, one of 29.97 fps)                      |
| Size                               | 465 MiB to 185 MiB (40%); one 640×480 MPEG-1 grew from 24.1 to 26.2 MiB                                         |
| Time, one thread of an Apple M5    | 0.1 to 1.6 times the video's length, 0.5 on average; 261 s for 166 s of 512×512 at 59.94 fps                    |
| `-deadline realtime -cpu-used 8`   | 4 to 13 times faster, 28% larger in all; not used, since a video is converted once and downloaded by every play |
| Playback from a blob (256×256 VP9) | Chrome 158, Firefox 161 and Safari 27.2 on macOS play it                                                        |
| The same blob typed `video/mpeg`   | Chrome and Firefox play it; Safari reports a duration of 0 and shows no frame                                   |

The last row is why the player reads the container from the bytes: a converted video keeps its `.mpg` path.

**On the preview environment, 2026-12-08.** A draft with one keysound and two videos (30 seconds of 1280×720 MPEG-4 in an AVI, 8.1 MiB, and the first 8 seconds of a 256×256 MPEG-1) was prepared in 115 seconds from the request, with both Containers starting cold. That covers the path the tests do not: the Container's `exec` with a stream on standard input, the detached FFmpeg and the Durable Object's stream into R2. The AVI became 5,871,129 bytes, 15 fewer than on the M5, where FFmpeg alone took 40 seconds. The stored blob has the SHA-256 its manifest names, and Be-Music Play in Chrome 158 showed the video from the `native-web-opus` profile without transcoding it.

**Not measured.** The time of one conversion on a Cloudflare vCPU apart from the Containers' start: the run above bounds it at 3 times the M5's. At that rate the 59.94 fps video takes 13 minutes and a typical 2-minute BGA 3. At $0.000020 per vCPU-second, $0.0000025 per GiB-second of memory and $0.00000007 per GB-second of disk, 3 minutes on `standard-2` cost about $0.006, before the amounts the Workers Paid plan includes. A video larger than 10 MB, a prepare job that stops while a conversion runs, and Safari on iOS were not tried.

The player owns loudness measurement. Before playing, it renders the AUTO play mix in an OfflineAudioContext, measures integrated loudness and true peak with its own BS.1770 meter (`runtime/loudness-meter.ts`, [ADR 0045](./adr/0045-own-loudness-meter.md)), and decides the gain from the −18 LUFS target, the true peak ceiling and the maximum boost ([Loudness normalization](./loudness-normalization.md)). The meter runs only in browsers, and FFmpeg's `ebur128` in the Container would not give the same values.

So the v0 Registry works as follows:

- The Registry never decides a gain. It publishes only measurements (integrated loudness, true peak); the playback policy decides the gain.
- `presentation.loudness` is optional. Include it only when the Container can run the same rendering as the player (a Node mix such as `@be-music/chart-audio-renderer`) with the same meter, and tests show it agrees with the player within tolerance on the same fixtures. `algorithm` names the meter and mix version.
- The player uses the values only when `algorithm` matches its own meter; otherwise it measures as it does today.
- Bemuse reads the `replaygain` of an export with its playback formula (volume `10^((gain + 4) / 20)`, [Bemuse implementation specifications](./bemuse-spec.md)). Decide how to compute it after checking what basis Bemuse's official tools use (an open question in §13); until then, omit it.
- When analysis fails, omit the value and say why. Successful audio conversion alone never claims BGA compatibility.

#### 5.3.3 SoundFonts

A `.bmd` chart's synthesizer sounds are rendered from the SoundFont its `#SOUNDFONT` names; the player looks for that file in the chart's folder and falls back to its default font ([ADR 0057](./adr/0057-bmd-synthesis.md)). With the `derivatives` right, the prepare job compresses each font a delivered chart names the way Be-Music's default font is built, keeping only what the charts play on it: `soundfont-sfe-vorbis-0` rewrites it as an SFe bank whose samples are Ogg Vorbis from libvorbis at quality 5. Both run `compressSoundBankWithFFmpeg` of `@be-music/audio-synth/ffmpeg` with the FFmpeg arguments of `soundFontVorbisFFmpegArgs`.

- The scan lists what each `.bmd` chart's sound definitions play on its font (`ScanChart.soundFontNotes`): the instrument, the note and the velocity, written as a definition (`P48 B16 N65 V70`). The rest of a definition (gate, pan, curves, controllers) changes how the samples sound, not which ones play. The conversion keeps what every chart that names the font plays, the charts of another path with the same bytes included.
- Before encoding, the conversion removes the presets, instrument zones and samples none of those sounds plays. A sound's preset is the one the synthesizer selects for it, its fallback for a bank or program the font lacks included; a preset keeps the zones whose key and velocity ranges hold one of its notes. When trimming would change the preset a sound selects, the font is kept whole. Trimming GeneralUser GS (32 MB) to nine sounds leaves 0.75 MB of PCM, and each of them renders the same samples from both banks.
- A font a chart's report does not list notes for is kept whole: the font of a chart with a `#MIDIFILE`, which may play any of it, and one of a chart whose report lists no notes for it.
- A sample that is already compressed (an SF3 or SFe font's Vorbis stream) is not encoded again; neither is a sample without a rate or of fewer than two frames, nor one libvorbis refuses. The bank's other chunks, the INFO chunk with its copyright and comments included, stay as they were read.
- The video Container runs it: Node runs the bundle of `container/compress-soundfont.ts` (`pnpm run build:container`), which starts FFmpeg once for each sample. The Durable Object streams the font from R2 into the Container and the bank back, as it does a video, so a font never sits in a Worker's memory.
- The browser profile delivers the bank under the path the chart names, so the player reads it as the chart's own font; the synthesizer reads an SFe bank by its contents, whatever its extension. The download profile keeps the upload: whether KaleidBeat reads an SFe bank is not known.
- A font is delivered as it is when it is over 512 MiB (the Container holds the font, its samples and the bank it writes in the instance's 6 GiB), when the conversion fails, or when the bank comes back no smaller, as an SF3 font does. A result is recorded in `derived_files` by recipe and the source's SHA-256, as any conversion is, or, for a trimmed font, by the SHA-256 of the source's SHA-256 and the notes it keeps (`soundFontConversionKey`), so another draft that plays other notes on the same font converts it again. It is stored as a blob under its own SHA-256.
- A SoundFont is an asset like any other: its rights are part of the author's declaration, and the Registry shows nothing of its own about it.

#### 5.3.4 Previews

A chart's `presentation.preview` is the file its `#PREVIEW` names (bmson `preview_music`), when the draft has that file. When a delivered chart has none, the manifest carries a `presentation.preview` of its own, and the catalogs list that one for the chart. It is the first preview another delivered chart names. When no chart names one, the prepare job makes it, with the `derivatives` right: `preview-ogg-0` renders a chart with its sounds and keeps 30 seconds as Ogg Vorbis (libvorbis, quality 4, 44.1 kHz stereo).

- The job renders one chart (`previewSource`), chosen among those whose sounds all resolved: a chart without `#RANDOM` before one with it, then the chart with the most notes, then the first path. A `.bmd` chart that names no SoundFont of the draft comes last, because the Container neither holds the player's default font nor has a network to fetch it over. For the same reason the preview leaves a `#MIDIFILE` out.
- `@be-music/chart-audio-renderer` renders the whole chart with every note hit, taking the first branch of each `#RANDOM` and `#SWITCH`, so the same files give the same song. FFmpeg first decodes the sounds the renderer has no decoder for; one that FFmpeg cannot read stays silent.
- The preview starts at a measure line: the one whose next 30 seconds hold the most energy, or the earliest of those within 2% of it. It fades in over 20 ms and out over 3 seconds. A song of 30 seconds or less is its own preview, whole.
- No preview is made when the chart names no sound, when the chart and its sounds are over 512 MiB, or when its compressed sounds are over 128 MiB, since the Container decodes them all in the instance's 6 GiB. Neither is one made when the last sound starts after 30 minutes, when the chart plays synthesizer sounds without a font, or when the result is silent (a peak below −60 dBFS).
- The video Container runs it: Node runs the bundle of `container/render-preview.ts` (`pnpm run build:container`). The Durable Object streams the chart and its sounds from R2 as one input, which starts with a list of their paths and sizes (`src/convert/preview-input.ts`), and streams the preview back. Node pipes the 30 seconds as PCM into FFmpeg, which encodes them.
- Be-Music Play decodes the preview in the browser, or with its own libvorbis where the browser cuts the start of a Vorbis sound (§5.3.1). A browser that decodes no Ogg Vorbis at all does not play it.
- The result is recorded in `derived_files` by recipe and by the SHA-256 of the paths and SHA-256 of the chart and its sounds (`previewConversionKey`), so preparing the same files again does not render them again. A chart that could not be rendered is recorded too.
- A release never fails for want of a preview. When the Container fails three times in a row or takes longer than 20 minutes, the release goes on without one and nothing is recorded, so the next preparation tries again.
- An add-on gets no preview of its own, since it is played with the main BMS. A release published before this recipe keeps its manifest, without a generated preview.
- Not built yet: choosing where the preview starts, listening to it on the draft page, and putting it into the Bemuse export (§6.2).

### 5.4 Running and retrying jobs

A preparation runs these steps; the rules below say how they run.

```mermaid
flowchart TD
  load["Read the settings and scan report<br/>and build the manifest first"] --> read["Read each original once<br/>store it as a blob, CRC-32"]
  load --> convert["Convert in the Container<br/>FFmpeg, 16 files a batch"]
  read --> convert
  read --> bundles["Bundle each profile's files"]
  convert --> bundles
  bundles --> original["Original ZIP<br/>index only"]
  bundles --> compact["Compact ZIP<br/>index only"]
  bundles --> bemuse["Bemuse export"]
  original --> release["Let go of staging<br/>sessions switch to blobs"]
  compact --> release
  bemuse --> release
  release --> manifest["Store the manifest<br/>PREPARING to READY"]
```

- A Workflow starts scan, prepare, catalog refresh and the like as independent jobs, linking the jobId to the instance ID. Large data passes through R2.
- Send the Container short start / status / cancel RPCs. Make work rerunnable per checkpoint. Persist job state in D1 / R2; never make the Container's local disk or process the only place state lives.
- After a Container stops or times out, a new instance reruns the unfinished steps. Retry at most 3 times with exponential backoff; never retry invalid input. A cancel also applies to the final publishing CAS.
- A job whose attempts ran out on a failure that says nothing about its input (its Worker stopped, D1 was overloaded, no Container could be had, a Container did not know a recipe yet) is put off instead of failing: it stays queued with fresh attempts and a `retry_at` 1, 5, 15, 30 and then every 60 minutes later, up to `MAX_JOB_DEFERRALS` (24) times, about a day, before it fails. Meanwhile its draft keeps its state, a preparation holds no slot (§9.3), the draft page says when it runs again, and a retry runs it at once. The sweep clears `retry_at` once it has passed, a preparation's only into a free slot. A handler that throws fails its attempt at once instead of waiting for the lease to run out.
- Pin the toolchain and recipeId. Artifacts are identified by SHA-256, and retries within a job never publish twice. Do not assume re-encoding is byte-for-byte deterministic.
- Recover failures between D1 and starting the Workflow with an outbox / reconciler. If a Queue is used, assume at-least-once delivery.
- Keep several R2 calls in flight, and make few: a job waits on R2 for most of its time. A job has at most six R2 calls of its own in flight, the connections an invocation has waiting for response headers (`R2_CONCURRENCY`). For the web and Bemuse conversions a job reads ahead: it holds up to `CONVERSIONS_IN_FLIGHT` sources, of `CONVERSION_BYTES_IN_FLIGHT` together, from their read to their results, so each converter instance finds its next batch waiting.
- Convert sounds and images in batches. FFmpeg converts a keysound in a few milliseconds and takes far longer to start, so one process converts up to `BATCH_SOURCES` files (`BATCH_BYTES` together), each by all of its recipes. The work grows with the bytes, so `BATCH_BYTES` is 2 MiB: short keysounds leave sixteen at a time, and a BMP of a megabyte, whose lossless WebP takes a quarter of a vCPU many seconds, leaves nearly alone. One FFmpeg run may take `CONVERSION_TIMEOUT_MS` for each of its files, and a run that takes longer is killed. An instance that asks for its Container may be told that there is no container instance to give it, although the Container then starts: seen on the preview for ten minutes after a deployment, while half of the sixteen were shown as ready. That batch goes to the instances that have one, and the instance rests for `CONVERTER_REST_MS`, twice as long each time up to `CONVERTER_REST_MAX_MS`, before it is asked again. The conversion fails only when no batch has ended for `CONVERTER_WAIT_MS`. An instance that still runs the code of before a deployment and does not know a new recipe (`No such recipe`, seen a minute after a deployment) is rested the same way, and so is one whose Container did not start (`The Container did not start`, which the Durable Object scheduling policy reports, see below). A job that began before a deployment which removed its recipe fails and has to be prepared again. The inputs go into the Container as one tar archive and the outputs come back as one: three commands a batch instead of five a file and recipe. An instance converts one batch at a time, and the calls that arrive meanwhile form the next; nothing waits for a batch to fill. When FFmpeg fails, the batch is halved and each half run again, down to the one output FFmpeg refuses; only that file is kept as it is (`conversion-failed`).
- Read what the preparation stored from memory or a bundle, not a request a file. The ZIPs and the Bemuse export take every file of the draft again, and a BMS is mostly small files. The profiles no video is part of are bundled first, and a small file is then taken from memory or from the bundle that holds it, which is one request for hundreds of files. The original ZIP, the compact ZIP and the Bemuse export are made at once, while the videos convert. The conversions also compute each result's CRC-32, so the compact ZIP reads no file for it.
- A scan that queues the preparation hands it to its own Workflow instance, which runs it as the next step (at most `MAX_CHAINED_JOBS` in a row), so the preparation does not wait for an instance to start. A job whose attempt failed is run again the same way, after a wait of 10 s that doubles with each failure, and does not wait for the Cron sweep. The scan takes a file's SHA-256 from the upload where it has one and reads only the charts: an upload bundle hashes its files (§5.1), and an upload of one part is hashed as it passes to R2. A file of several parts is hashed by the scan.
- Spread the small R2 calls over relays (`BlobRelayObject`, `src/storage/relay.ts`). A call to a Durable Object is an invocation with six connections of its own, so a job hands batches to `RELAY_INSTANCES` relays: a relay copies up to `RELAY_BATCH_ITEMS` staged uploads into blobs and returns their bytes, stores as many conversions, or tells the sizes of `RELAY_BATCH_KEYS` stored objects. A file over `RELAY_FILE_MAX_BYTES`, a bundle and a ZIP stay with the job. Without the binding the job makes every call itself.
- Publishing checks that every blob of the release is stored, through the relays or with `R2_CONCURRENCY` requests at once. The publication a preparation makes itself (§3.1) skips the check: that job stored the blobs a moment before.
- The video conversion is looked at after one second and then at growing pauses up to five (`videoPollDelayMs`), so a short video is not waited for longer than it takes.
- Read each uploaded file once in the preparation. It converts the bytes as it reads them. Small assets and conversion results are stored temporarily under the preparation attempt until the profiles settle. The job writes the final file or bundle reference before deleting that temporary copy. It reads the small originals in the order of their bundles and stores each bundle of originals once its last file arrives, so a profile delivering the originals takes those bundles as they are. Where no profile delivers every original as it is (derivatives without `originalDownload`), a profile of converted files groups its files differently from the first file a recipe takes (WAV, FLAC or BMP, by extension) on, so only the bundles of originals that close before that file are made: the others would be blobs no release names. Other small files and the results stay in memory for the bundles (`BUNDLE_CACHE_BYTES`), so the bundles read only what did not fit. The videos are stored first and convert while the other files are stored and converted.
- Once every file is stored as a blob, the preparation lets go of the staged copies: each upload session of the inventory becomes one of the blob of its SHA-256 (`source = 'blob'`, as a claimed file, §5.1) and its staged object is deleted. The scan and a later preparation of the draft read the files from the blobs. The sessions change before the objects are deleted, so a run that stops in between leaves staged copies nothing reads, which go with the draft's other staging (§9.3).
- The preparation computes each original's CRC-32 as it stores the file, so the originals' ZIP reads each file once, for the ZIP's SHA-256, and stores only its index (§4.4). That read keeps the next small files in flight (`R2_CONCURRENCY`) rather than reading one file after another.
- A deploy leaves running Workflow instances on the version they started with. Cloudflare does not document this; we tested it on 2026-12-28 with a separate Worker and no Container:
  - We deployed a new version about 35 s into twelve instances: steps of two and eight minutes, a two-minute sleep, and calls to a Durable Object. All twelve finished without an error, and the steps that began after the deploy still ran the old version. A migration must therefore work for those jobs too.
  - A Durable Object switched to the new version between two short calls, while a call already in progress ran its eight minutes on the old one. Do not rely on the latter: Cloudflare may reset an object that is still busy [five minutes after a deploy](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/).
  - When a deployment replaces a Container depends on the application's [scheduling policy](https://developers.cloudflare.com/containers/configuration/scheduling-policy/). Every environment converts under the Durable Object policy. The applications of Cloudflare's default policy, which is deprecated, stay to go back to until they are removed ([operations](./registry-operations.md) §2.4).
    - Default policy: Cloudflare replaces the Containers when the image or an instance setting changes. Every deployment builds the image again, and its digest has changed without a change to the Dockerfile, so any deployment may replace them. A Container then gets a SIGTERM and [up to 15 minutes](https://developers.cloudflare.com/containers/configuration/rollouts/) to stop. We did not test this.
    - Durable Object policy: the Durable Object names the image and the instance size as it starts the Container, and Cloudflare never replaces a running one. The start also labels the Container with a hash of the toolchains the recipes name. A Durable Object that finds a Container with another label destroys it and starts the current image, so the toolchain a new job records is the one that converts; a conversion cut short this way is sent again. Any other change to the image takes effect once the Container has stopped for lack of work (`src/convert/scheduled-container.ts`). Tested on 2026-12-29: on the preview, two running video Containers outlived a deployment that changed the image, and stopped when their time without work was up. The replacement for another label was tested with `cf dev` only.
- A preparation runs as one Worker invocation, a Workflow step, and a BMS of a thousand files makes several thousand R2, D1 and converter calls. The Worker raises its subrequest limit (`limits.subrequests`), since the default stopped such a preparation midway.
- Measured on 2026-12-10 in Miniflare with 20 ms added to every R2 call:
  - A draft of 600 keysounds and 20 BMPs sent in upload bundles scanned in 0.8 s instead of 17.4 s: 3.2 s from the parallel reads, the rest from the SHA-256 the upload computed (§5.1). It prepared in 18 s instead of 82 s.
  - A real BMS of 1,199 files (473 MiB: 1,194 WAVs, a WMV and 4 charts) prepared in 38 s instead of 224 s, with 3,754 R2 calls instead of 12,070. Reading each file once took it from 64 s to 38 s. Making the originals' bundles as the files are read took the bundles from 14 s to 0.8 s and saved 400 MB of reads, but the reads they saved made the store no faster in Miniflare, which is bound by the bytes it moves.
- Measured on 2026-12-11, the same way but with the real clock (the test clock renewed the lease and wrote the progress at every file), on a draft of 600 keysounds, 20 BMPs and 4 charts with every use allowed (both ZIPs and the Bemuse export):
  - The preparation took 4.5 s instead of 26.8 s. Reading the stored files back took 25 requests instead of 3,746, and the relays took 2,466 of the 2,509 calls left. With no delay added it takes 4.1 s, so what is left is Miniflare's own time and not the wait for R2. Without the relays it takes 10.9 s.
  - Publishing took 0.5 s instead of 16.0 s for its 632 checks, and makes none when the preparation publishes.
  - The scan of the same files sent one upload each took 0.12 s instead of 2.8 s, as it does for an upload bundle: 5 R2 calls instead of 625.
  - In the converter image (amd64, emulated), 40 keysounds of 265 KB each became Opus and Vorbis in 8.1 s in batches of eight, against 27.6 s with a process for each file and recipe. The outputs have the same sizes and differ only in the Ogg stream serial number.
  - On the local dev server (`cf dev`: workerd, the relay Durable Objects and the converter Container, amd64 emulated), a draft of 600 keysounds of 0.4 s each with every use allowed was prepared in 25 s instead of 116 s, and published in 0.1 s. A batch of 8 files took 30 s, of 16 files 25 s and of 32 files 24 s, so `BATCH_SOURCES` is 16. At most six R2 calls were in flight in one invocation and 31 over the relays. The SHA-256 an upload of one part computes there, with `DigestStream`, is the file's. There the conversions take 23 s of the 25 s and the machine's six cores are all busy, so the count of instances decides the rest: the converter runs on up to 16, each `basic` instance a quarter of a vCPU, billed for the CPU it uses. With each Container held to a quarter of a core, as a `basic` instance is, the same draft was prepared in 36 s on 16 instances and in 55 s on 8.
  - On the preview (deployed, 2026-12-11), the same kind of draft of 600 keysounds was scanned in 2.4 to 2.8 s, prepared in 17.8 to 22.0 s and published as unlisted in 1.4 to 1.6 s, each measured from the request to the draft's new state. About a second of the scan and of the preparation is the Workflow instance starting.
  - With images (300 keysounds and 192 BMPs, twelve of 640x480 and the rest of 256x256, 54 MiB; an earlier WebP recipe at `-quality 90`), the preview scanned a draft in 1.6 s, prepared it in 27.3 s, of which the conversion took 18 s, and published it in 1.0 s. One run, of generated images. A heavier draft (as many files, half of the BMPs of 640x480 and all with grain, 113 MiB) took 2.6 s and 4.5 s to scan, 58.6 s and 68.8 s to prepare, of which the conversion took 46 s, and 1.6 s and 1.4 s to publish. With `web-webp-0` the same draft took 2.2 s to scan, 43.4 s to prepare, of which the conversion took 25 s, the bundles 4 s and the archives 12 s, and 1.1 s to publish (one run). A run begun a minute after the deployment that brought `web-webp-0` failed its first attempt after 27 s and succeeded on its second, in 64.6 s in all. With `web-webp-0` a draft of 192 BMPs and 312 keysounds (50 MiB) took 4 min 50 s to prepare.

## 6. Bemuse music server compatibility

### 6.1 Scope

Importer: the player (`@be-music/app-play`) already reads `songs[]` of `index.json`, `assets/metadata.json` and `.bemuse` chunks and keeps them in Cache Storage ([Bemuse implementation specifications](./bemuse-spec.md), `bemuse-server.ts`, `services/bemuse-servers.ts`). It also takes a single `bemuse-song.json`. v0 extends it, completing the items still open in the checklist of that document. Do not build a second importer. Exporter: generate the same formats from the service's published releases. Prefer Bemuse's current Song Workshop method. Add the legacy music server's default file layout after confirming it with fixtures. Ignore unknown fields, but validate required fields, URLs, sizes and hashes.

The official catalog holds a `songs` array with each song's metadata and charts expanded. Treat `path` as the song's base URL. A single-song manifest resolves relative URLs against its actual URL. Confirm the precedence of `path` and the manifest URL, and the legacy default paths, against the Bemuse commit targeted, and pin them in fixtures.

Bemuse's documentation limits regular BGA, #RANK, #TOTAL and more. Publish only confirmed modes such as 5K and 7K; do not treat DP, PMS, special LN, bmson, LRX and the like as compatible until tested on the real Bemuse. MacBeat's `.mbm` and KaleidBeat's `.bmc` and `.bmd` are left out: Bemuse does not index any of these extensions, and has no synthesizer for a `.bmd`. From a mixed distribution, export only the supported charts, and show the author why the others are left out.

### 6.2 Delivery layout

```text
registry.be-music.app/bemuse/index.json
registry.be-music.app/bemuse/artists/{id}/index.json
registry.be-music.app/bemuse/teams/{id}/index.json
registry.be-music.app/bemuse/packages/{id}/index.json
{USER_CONTENT_ORIGIN}/releases/{releaseId}/bemuse/
  bemuse-song.json
  hyper.bms
  assets/metadata.json
  assets/ogg.0.{md5-8}.bemuse
```

Chunks are named as the official packer names them, `<group>.<seq>.<first 8 hex digits of the payload MD5>.bemuse`, and the asset index sits at the default `assets/metadata.json`, so it is found even without `bemusepack_url`. Not built yet: the preview (at the default name `_bemuse_preview.mp3`, or named by `preview_url`) and the BGA in the export. Catalog JSON is served from `registry.be-music.app` and files from `USER_CONTENT_ORIGIN`.

`GET /bemuse/index.json` returns only the latest compatible releases that are published. Per Artist or Team, it returns that publisher's latest published compatible Releases; per Package, the Releases of the latest Edition (selected charts only) that are currently published, permitted for the Package and Bemuse compatible. Takedowns show without changing the Package Edition. Bemuse gets no account-synced subscriptions; catalog URLs are shared instead. When native and Bemuse select different charts, show why. Unlisted tracks are reachable only by their single-song URL and in the catalogs of their owner's unlisted Packages (§3.4). `songOfTheDayEnabled=false`. A catalog `id` is a stable distribution identifier; `path` is the revision's delivery base URL (with a trailing slash). When including an external add-on distribution of the same Track, avoid catalog ID collisions.

```json
{
  "songOfTheDayEnabled": false,
  "songs": [
    {
      "id": "example-distribution",
      "path": "https://usercontent.be-music.app/releases/EXAMPLE/bemuse/",
      "title": "Example",
      "artist": "Example Artist",
      "genre": "TECHNO",
      "bpm": 150,
      "charts": [
        {
          "md5": "0123456789abcdef0123456789abcdef",
          "info": {
            "title": "Example",
            "artist": "Example Artist",
            "genre": "TECHNO",
            "subtitles": [],
            "subartists": [],
            "difficulty": 3,
            "level": 8
          },
          "noteCount": 750,
          "bpm": { "init": 150, "min": 150, "median": 150, "max": 150 },
          "duration": 120,
          "scratch": true,
          "keys": "7K",
          "file": "hyper.bms"
        }
      ]
    }
  ]
}
```

The data above is synthetic and only illustrates the structure; it is not a playable fixture. Compute real chart MD5s, BPM medians, note counts and durations with Bemuse-compatible algorithms. `duration` is in seconds here; native uses ms. Do not output `replaygain` until §5.3 decides how to compute it. Include preview_url, video_url, video_offset, readme and the like only once generated and verified. In Bemuse, video_offset is the chart second at which the video starts ([Bemuse implementation specifications](./bemuse-spec.md)); confirm its sign against the targeted source.

### 6.3 The .bemuse binary

Follow [Bemuse implementation specifications](./bemuse-spec.md) and the player's reader (`packages/app-play/src/bemuse-server.ts`). Where the official documentation and official code disagree, apply that document's "Differences between primary sources and adoption rules".

- The first 10 bytes are ASCII `BEMUSEPACK`, the next 4 bytes a UInt32LE `metadataLength`. A metadata area of `metadataLength` bytes follows, then the concatenated audio data (the payload).
- Reading: the payload starts at `14 + metadataLength`. Never assume `metadataLength` is 0 (the official code reads it).
- Writing: as the official tools do today, leave the metadata area empty (`metadataLength = 0`).
- `metadata.json.files[].ref` is `[chunkIndex, start, end]`, with start and end relative to the start of the payload, as `[start, end)`.
- `refs[].path` is a URL relative to metadata.json; `hash` is the MD5 of the payload (lower-case hex). The player caches only chunks whose hash matches, so a hash including the header would stop the existing player from caching them. The export leaves out `size` (the byte length of the whole chunk file), as the official packer does; readers treat it as optional.
- A chunk holds at most 1,474,560 bytes, the official packer's `max`. Pack files in descending size order. A file larger than the limit gets a chunk of its own and is never split.
- File names follow Bemuse's actual resolver (a map of lower-cased names, and `SamplesLoader`'s alternative extensions). Detect same-name collisions caused by conversion, and never mix up the original keysounds.

```ts
// decode example; validate header, metadataLength, size, MD5 and ranges first
const payloadOffset = 14 + metadataLength;
const sample = chunk.subarray(payloadOffset + start, payloadOffset + end);
```

If the exporter has to generate a derived chart, its MD5 is that of the derived bytes delivered. Never fake the original BMS's MD5. The chart fingerprint excludes BGA and audio, so a derived chart and its original may share it. Scoreboard records group by chart fingerprint, while file hashes are kept apart.

### 6.4 URLs and external integration

Single song: `https://bemuse.ninja/?server=` + `encodeURIComponent(bemuseSongManifestURL)`

Catalog: `https://bemuse.ninja/?server=` + `encodeURIComponent(catalogURL)`

Public files are served over HTTPS, to anonymous GET / HEAD, with CORS `Access-Control-Allow-Origin: *` (no credentials) and correct Content-Types. Bemuse fetches external servers directly from the browser, so the Registry and `USER_CONTENT_ORIGIN` always send CORS headers. Every read that needs no sign-in sends them (`publicRead` in `http/public-read.ts` declares each), its errors and the rate limit's 429 included, since a browser reports an answer without them as a network failure. An answer meant for a signed-in author alone never does. The Registry never works around other servers' restrictions with a server-side proxy. When Be-Music Play reads an external Bemuse server without CORS, it may keep using its existing `/__url-load-proxy` (an existing player feature, separate from Registry delivery). In v0, registering an external server stays the user's personal reference (the Options settings document); redistributing through the Registry needs permission and the originals. Never trust what an external importer downloads; check sizes, URLs and hashes.

## 7. Registry HTTP API v0

Use the existing authentication. As an OIDC client of Accounts (`@be-music/service-auth-client`), the Registry accepts a host-only service session for the author pages, and for API calls from the player an Accounts access token whose audience is the Registry (as the Scoreboard does). Define the API with Hono and valibot, like the Scoreboard, and provide OpenAPI 3.1 (a generated `openapi.json` with a Scalar reference) and a typed client. The table lists the main routes; `GET /v0/openapi.json` lists all of them. JSON responses are UTF-8. Public APIs allow anonymous reads; updates require authentication and an ownership check. With cookie authentication, protect against CSRF (exact Origin check). Every update leaves an audit event.

| Method         | Path                                                                                                  | Purpose                                                                                                                                                                                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET            | `/v0/releases/:id`                                                                                    | Release manifest pointer and any currently available original ZIP, including archives added after publication                                                                                                                                                   |
| GET            | `/v0/artists?q=&cursor=` / `/v0/artists/:id`                                                          | Search artists, profile (display name, handle and avatar from the Accounts public profile)                                                                                                                                                                      |
| GET/PATCH      | `/v0/me/artist`                                                                                       | Get one's Artist, edit Registry-specific fields (created idempotently)                                                                                                                                                                                          |
| GET            | `/v0/teams?q=&cursor=` / `/v0/teams/:id`                                                              | Search teams, public information                                                                                                                                                                                                                                |
| POST/PATCH     | `/v0/teams` / `/v0/teams/:id`                                                                         | Create a team, settings                                                                                                                                                                                                                                         |
| GET/POST       | `/v0/teams/:id/invitations`                                                                           | List and issue invitations                                                                                                                                                                                                                                      |
| DELETE         | `/v0/teams/:id/invitations/:invitationId`                                                             | Revoke a pending invitation                                                                                                                                                                                                                                     |
| POST           | `/v0/invitations/:id/accept`                                                                          | Accept an invitation                                                                                                                                                                                                                                            |
| GET            | `/v0/teams/:id/members`                                                                               | Members, as permissions allow                                                                                                                                                                                                                                   |
| PATCH/DELETE   | `/v0/teams/:id/members/:accountId`                                                                    | Change role, leave or remove (`accountId` is the OIDC `sub`)                                                                                                                                                                                                    |
| GET            | `/v0/packages?q=&cursor=` / `/v0/packages/:id`                                                        | Search packages, details                                                                                                                                                                                                                                        |
| POST           | `/v0/packages`                                                                                        | Create a Package (ownerPublisherId required)                                                                                                                                                                                                                    |
| PATCH          | `/v0/packages/:id/draft`                                                                              | Edit metadata and the ordered entries (If-Match)                                                                                                                                                                                                                |
| POST           | `/v0/packages/:id/publish` / `/v0/packages/:id/yank`                                                  | Publish an Edition, take the Package down                                                                                                                                                                                                                       |
| GET            | `/v0/packages/:id/editions/:revision`                                                                 | A published Edition (with current delivery permissions applied)                                                                                                                                                                                                 |
| GET/PUT/DELETE | `/v0/releases/:id/package-grants` / `/v0/releases/:id/package-grants/:packageId` (or `public`)        | Manage Package permissions (publisher only); `public` allows every public Package                                                                                                                                                                               |
| GET            | `/v0/catalogs/:type/:id?cursor=`                                                                      | Native subscription catalogs (artist / team / package / track / chart)                                                                                                                                                                                          |
| GET            | `/v0/me/subscriptions`                                                                                | The signed-in Account's subscriptions                                                                                                                                                                                                                           |
| PUT/DELETE     | `/v0/me/subscriptions/:type/:id`                                                                      | Subscribe, unsubscribe (idempotent)                                                                                                                                                                                                                             |
| GET            | `/v0/me/library/contains?type=&id=`                                                                   | Why a target is in the signed-in Account's library: the subscriptions that bring it there                                                                                                                                                                       |
| GET            | `/bemuse/artists/:id/index.json` / `/bemuse/teams/:id/index.json` / `/bemuse/packages/:id/index.json` | Bemuse-compatible catalogs per publisher and Package                                                                                                                                                                                                            |
| GET            | `/v0/tracks?q=&cursor=&limit=&sort=`                                                                  | Search public tracks by title, artist and genre                                                                                                                                                                                                                 |
| GET            | `/v0/tracks/:trackId`                                                                                 | A public track, its available distributions and charts                                                                                                                                                                                                          |
| GET            | `/v0/discover/new?cursor=&limit=&snapshotId=`                                                         | The newest public releases as catalog entries, newest first, with their publication years (`publicationYears`), genres (`genres`) and the times their chart files last changed (`filesModifiedAt`, §5.1) by release ID, for a player's Be-Music Registry folder |
| GET            | `/v0/discover/packages?cursor=&limit=&snapshotId=`                                                    | The public Packages, newest first, each with its catalog URL, for the same folder                                                                                                                                                                               |
| POST           | `/tracks/:trackId/add-on-policy`                                                                      | Set the track's add-on policy in the author UI (`closed` / `approval` / `open`)                                                                                                                                                                                 |
| POST           | `/drafts/:id/add-on-policy`                                                                           | Set the add-on policy of the track a published registration became; an unpublished registration carries it in its settings (`addOnPolicy`) to the track when published                                                                                          |
| POST           | `/tracks/:trackId/add-ons/:draftId/review`                                                            | Approve or reject a prepared add-on in the author UI                                                                                                                                                                                                            |
| GET            | `/v0/courses?q=&cursor=` / `/v0/courses/:id`                                                          | Search courses, details (kind, stages, course fingerprint)                                                                                                                                                                                                      |
| POST/PATCH     | `/v0/courses` / `/v0/courses/:id/draft`                                                               | Create a course, edit its draft (If-Match)                                                                                                                                                                                                                      |
| POST           | `/v0/chart-identities`                                                                                | Identify chart files (multipart `files`, up to 32) the Registry does not host: returns and records their sha256, md5 and chart fingerprint, not the files                                                                                                       |
| POST           | `/v0/courses/:id/publish` / `/v0/courses/:id/yank`                                                    | Publish a new revision, take down                                                                                                                                                                                                                               |
| GET            | `/v0/courses/:id/export?format=lr2crs\|beatoraja`                                                     | Export a course                                                                                                                                                                                                                                                 |
| GET            | `/v0/tables?q=&cursor=` / `/v0/tables/:id`                                                            | Search difficulty tables, details                                                                                                                                                                                                                               |
| POST/PATCH     | `/v0/tables` / `/v0/tables/:id/draft`                                                                 | Create a table, edit its draft (If-Match)                                                                                                                                                                                                                       |
| POST           | `/v0/tables/:id/publish` / `/v0/tables/:id/yank`                                                      | Publish a new revision, take down                                                                                                                                                                                                                               |
| GET            | `/tables/:slug/` / `/tables/:slug/header.json` / `/tables/:slug/data.json`                            | The public table format                                                                                                                                                                                                                                         |
| GET            | `/v0/me/summary`                                                                                      | Totals for the signed-in account, for the Dashboard's summary (glance)                                                                                                                                                                                          |
| GET            | `/v0/distributions/:distributionId`                                                                   | Latest published version, publication history                                                                                                                                                                                                                   |
| GET            | `/v0/distributions/:distributionId/releases/:revision/manifest`                                       | The immutable native manifest                                                                                                                                                                                                                                   |
| GET            | `/v0/releases/:releaseId/manifest`                                                                    | The current manifest by the Release ID alone (for links and the Be-Music Play embed)                                                                                                                                                                            |
| GET            | `/v0/charts/resolve?fingerprint=...`                                                                  | Delivery candidates by chart fingerprint (for courses and the Scoreboard)                                                                                                                                                                                       |
| GET            | `/v0/charts/resolve?sha256=...`                                                                       | Delivery candidates by the original chart's hash                                                                                                                                                                                                                |
| GET            | `/v0/charts/resolve?md5=...`                                                                          | Compatibility lookup for LR2 and others                                                                                                                                                                                                                         |
| GET            | `/v0/pages/resolve?path=...`                                                                          | What a public Artist, Team, Package, Course or difficulty table page is about: its type, ID and name, by the path in its address (for a pasted page URL)                                                                                                        |
| POST           | `/v0/drafts`                                                                                          | New registration, or a draft updating an existing distribution (publisherId required; for updates it must match the owner). An optional packageId of the same Publisher adds the Release to that Package's draft when published                                 |
| GET            | `/v0/drafts`                                                                                          | The actor's drafts, newest first; `?archived=true` lists the archived ones instead                                                                                                                                                                              |
| GET            | `/v0/drafts/:id`                                                                                      | Draft, state, latest job                                                                                                                                                                                                                                        |
| PATCH          | `/v0/drafts/:id`                                                                                      | Metadata, license, target charts, conversion settings                                                                                                                                                                                                           |
| PUT/DELETE     | `/v0/drafts/:id/archive`                                                                              | Archive, restore (idempotent, 204)                                                                                                                                                                                                                              |
| POST           | `/v0/drafts/:id/uploads`                                                                              | Create a multipart session                                                                                                                                                                                                                                      |
| GET            | `/v0/uploads/:id`                                                                                     | Expiry, uploaded parts                                                                                                                                                                                                                                          |
| PUT            | `/v0/uploads/:id/parts/:number`                                                                       | Send a part; responds with its ETag                                                                                                                                                                                                                             |
| POST           | `/v0/uploads/:id/complete`                                                                            | Commit the part list                                                                                                                                                                                                                                            |
| DELETE         | `/v0/uploads/:id`                                                                                     | Abort; multipart abort                                                                                                                                                                                                                                          |
| POST           | `/v0/drafts/:id/upload-removals`                                                                      | Remove up to 1,000 of the draft's files at once (`uploads`, their IDs); an ID from elsewhere refuses them all                                                                                                                                                   |
| POST           | `/v0/drafts/:id/inventory/commit`                                                                     | Commit the inventory after every upload completes; starts the scan                                                                                                                                                                                              |
| GET            | `/v0/drafts/:id/scan-report`                                                                          | Scan results, warnings and errors                                                                                                                                                                                                                               |
| POST           | `/v0/drafts/:id/accept-missing-sounds`                                                                | Deliver the charts that miss sounds too (`If-Match`); a draft only they stopped goes on to SCANNED                                                                                                                                                              |
| POST           | `/v0/drafts/:id/prepare`                                                                              | Start conversion and delivery preparation                                                                                                                                                                                                                       |
| GET            | `/v0/jobs/:id`                                                                                        | State, progress, whether it can be retried                                                                                                                                                                                                                      |
| POST           | `/v0/jobs/:id/cancel`                                                                                 | Request cancellation                                                                                                                                                                                                                                            |
| POST           | `/v0/jobs/:id/retry`                                                                                  | Retry a failed or cancelled job, or run a job put off now                                                                                                                                                                                                       |
| POST           | `/v0/drafts/:id/previews`                                                                             | Issue an authenticated try session                                                                                                                                                                                                                              |
| POST           | `/v0/drafts/:id/publish`                                                                              | Publish the verified release                                                                                                                                                                                                                                    |
| POST           | `/v0/releases/:id/yank`                                                                               | Take down (never rolls back to an earlier version automatically)                                                                                                                                                                                                |
| PUT            | `/v0/{releases,packages,courses,tables}/:id/visibility`                                               | Change the visibility after publication, to private and back (§3.3)                                                                                                                                                                                             |
| POST           | `/v0/reports`                                                                                         | Report rights infringement, abusive registrations and the like                                                                                                                                                                                                  |
| GET            | `/bemuse/index.json`                                                                                  | The catalog of published tracks judged compatible                                                                                                                                                                                                               |

Every page of `/v0/discover/new` and `/v0/discover/packages` includes an opaque `snapshotId`, even when `nextCursor` is null. Each feed has its own publication generation. Clients may send the same feed’s `snapshotId` alongside the next `cursor`. A stale identifier or cursor returns HTTP 409 (`catalog-changed`). Start again from the first page without either parameter. Play keeps the displayed rows while it does: each page read again replaces the rows it covers, a row that has gone leaves the list, and none is listed twice. It starts again at once, and waits longer each time a change stops it before it gets further than it was. The identifier does not grant access to past generations.

There is no API to register external sources (Bemuse servers, external catalog URLs); they live in the player's Options settings document (§3.5).

The Registry Worker receives upload parts (`PUT /v0/uploads/:id/parts/:number`) itself. If they later move to a separate Upload Worker, the path and authorization stay the same.

- Creating, completing, committing the inventory, prepare and publish (POST) require an `Idempotency-Key`, bound to the actor, the operation and a hash of the request. The same key with a different request is 409. PATCH and publish use optimistic locking with `If-Match` or the draft generation. Starting work returns 202 with a jobId; creation returns 201.
- Search uses a stable cursor order (publication time plus ID, or with `sort=modified` / `sort=modified-asc` the time the files last changed plus ID, §5.1); a cursor continues only the order that gave it. limit defaults to 50, at most 100. Never return private, taken-down or unreviewed items. When several match an MD5, return them all. A chart fingerprint may also match several Releases (different assets, re-saves). Prefer SHA-256, and never treat an MD5 or fingerprint match alone as the one delivery.
- A public manifest's ETag matches the actual HTTP representation. If the JCS digest is served in another field or header, keep it apart from the raw response's strong ETag, or serve the JCS form as is.
- Errors are `application/problem+json` (RFC 9457) with `code`, `requestId` and, where needed, `issues` (path, message). Never return internal paths or secrets. Use 400 / 401 / 403 / 404 / 409 / 410 / 411 / 413 / 415 / 416 / 422 / 428 / 429 / 503 distinctly. While Accounts cannot tell whether an access token is valid, a route that needs an Account answers 503 `accounts-unavailable` rather than 401, and every other route answers as it does signed out. Never reveal to third parties that a private resource exists. On a page, say what the error means and what to do next in the page's language, and fold the API's English detail, the `code` and the `requestId` under "Technical details". Never offer a reload after a form. Do not tell a page that does not exist from one the reader may not see.
- Hash lookups return candidates that can be delivered. They never crawl difficulty table URLs or infer delivery permission.

### 7.1 Read a chart from a public catalog

`/v0/openapi.json` documents the public reading API. Versioned JSON Schemas for catalogs and manifests are available under `/schemas/`. The other answers Be-Music Play and the Dashboard read are checked by the types the Registry answers with: `registry-answers.test.ts` of `app-play` and `registry-summary.test.ts` of `app-dashboard` fail when one renames a field the reader needs, and the first also when the player asks for a route it does not cover.

Save this example as `read-registry.mjs` and run `node read-registry.mjs <catalog-url>`. Set `capabilities` to what the client supports. The example selects the first chart on the first page, downloads its delivery files and verifies their SHA-256 hashes. It obtains the original ZIP URL from the release details.

```js
const catalogURL = new URL(process.argv[2]);
const capabilities = new Set(['bms', 'bmson', 'event-bga', 'audio-opus', 'video-webm']);
const get = async (url, options) => {
  const response = await fetch(url, { credentials: 'omit', ...options });
  if (!response.ok) throw new Error(`HTTP ${response.status} ${url}`);
  return response;
};

const firstPage = await get(catalogURL);
const catalog = await firstPage.json();
const entry = catalog.entries.find(({ charts }) => charts?.length > 0);
if (!entry) throw new Error('This page has no chart summaries');
const chart = entry.charts[0];
console.log(chart.title, chart.mode, chart.level);

const manifestURL = new URL(entry.manifestURL, firstPage.url);
const manifestResponse = await get(manifestURL);
const manifest = await manifestResponse.json();
const digest = async (bytes) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
const canonical = (value) => {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
    .join(',')}}`;
};
if (
  manifest.issuer !== catalog.issuer ||
  manifest.releaseId !== entry.releaseId ||
  (await digest(new TextEncoder().encode(canonical(manifest)))) !== entry.manifestDigest
)
  throw new Error('The manifest differs from the selected release');

const selected = manifest.charts.find(({ chartId }) => chartId === chart.chartId);
if (!selected || selected.sha256 !== chart.sha256) throw new Error('The catalog chart differs from the manifest');
const supported = manifest.profiles.filter(
  (profile) =>
    profile.chartIds.includes(selected.chartId) &&
    [
      ...selected.requiredCapabilities,
      ...(profile.chartCapabilities?.[selected.chartId] ?? profile.requiredCapabilities),
    ].every((capability) => capabilities.has(capability)),
);
const profile = supported.find(({ kind }) => kind === 'optimized') ?? supported[0];
if (!profile) throw new Error('No supported delivery profile');

const chartFile = manifest.sourceFiles.find(({ path }) => path === selected.sourcePath);
const fetchBlob = async ({ url, sha256, size }, base) => {
  const bytes = await (await get(new URL(url, base))).arrayBuffer();
  if (bytes.byteLength !== size || (await digest(bytes)) !== sha256) throw new Error('Blob verification failed');
  return bytes;
};
if (chart.presentation?.preview) await fetchBlob(chart.presentation.preview, firstPage.url);
await fetchBlob(chartFile, manifestResponse.url);

const needed = new Set(selected.assetRefs);
const files = profile.assets.filter(({ sourcePath }) => needed.has(sourcePath));
for (const file of files) {
  if (file.blob) {
    await fetchBlob(file.blob, manifestResponse.url);
    continue;
  }
  const slice = file.bundleSlice;
  const bundle = profile.bundles.find(({ id }) => id === slice.bundleId);
  const end = slice.offset + slice.length;
  const response = await get(new URL(bundle.blob.url, manifestResponse.url), {
    headers: { Range: `bytes=${slice.offset}-${end - 1}` },
  });
  const body = await response.arrayBuffer();
  const bytes = response.status === 206 ? body : body.slice(slice.offset, end);
  if (bytes.byteLength !== slice.length || (await digest(bytes)) !== slice.sha256) {
    throw new Error('Bundle slice verification failed');
  }
}

const detail = await (await get(new URL(`/v0/releases/${entry.releaseId}`, manifestResponse.url))).json();
console.log('Original ZIP:', detail.originalArchive?.url ?? 'unavailable');
```

A subscribing client saves the first page’s `ETag` and sends it in `If-None-Match` on the next read of that URL. On `304`, reuse the complete saved catalog. On `200`, follow `nextCursor` and replace the saved catalog after the last page. Restart the walk on `409`. The release details and file delivery return `410` after a takedown.

## 8. D1 data model and consistency

The Registry has its own D1 (`registry` / `registry-preview`) and R2 (add them to the Storage ownership table of [Services and environments](./services.md)). Accounts and profiles live in Accounts' D1, a separate database, so no foreign key can reach them. Refer to an account by its OIDC `sub` (column `account_sub`) and check its existence and state when verifying tokens and in consistency audits. Do not copy display names, handles or avatars; if needed, keep a read projection as the Scoreboard does ([ADR 0009](./adr/0009-accounts-profiles.md)). The tables below are logical. Define the schema with drizzle and apply migrations with `scripts/cloudflare/d1-migrate.ts`. Artists and Teams reference the shared publishers table. UUID v7 is TEXT, sizes and times INTEGER, JSON TEXT stored after validation. Define FK, UNIQUE, CHECK and indexes in the migrations. The rows of raw SQL are typed from the schema (`Row` and `Cell` of `db/rows.ts`), so a query stops compiling when a column it reads is renamed, dropped or made nullable; `db/schema.test.ts` holds the schema to the database the migrations leave.

| Table                          | Main columns and constraints                                                                                                                                                                                                        |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| publishers                     | id, kind (artist/team), slug, display_name, status; UNIQUE(kind,slug). An artist's display_name is projected from Accounts                                                                                                          |
| artists                        | publisher_id PK/FK, account_sub NOT NULL UNIQUE, bio, links_json                                                                                                                                                                    |
| teams                          | publisher_id PK/FK, created_by_account_sub, created_at                                                                                                                                                                              |
| team_members                   | team_id FK, account_sub, role (owner/admin/editor), joined_at; UNIQUE(team_id,account_sub)                                                                                                                                          |
| team_invitations               | id, team_id, invitee_account_sub, role, token_hash, expires_at, status                                                                                                                                                              |
| packages                       | id, owner_publisher_id, slug, title, description, visibility, state, current_edition_id, next_revision; UNIQUE(slug)                                                                                                                |
| package_editions               | id, package_id, revision, title, digest, published_at; UNIQUE(package_id,revision)                                                                                                                                                  |
| package_entries                | edition_id, release_id, position, selected_chart_ids_json (nullable); UNIQUE(edition_id,release_id), UNIQUE(edition_id,position)                                                                                                    |
| package_drafts                 | package_id PK, generation, metadata_json, updated_by_account_sub                                                                                                                                                                    |
| package_draft_entries          | package_id, release_id, position, selected_chart_ids_json (nullable); UNIQUE(package_id,release_id)                                                                                                                                 |
| subscriptions                  | account_sub, target_kind, target_id, created_at; UNIQUE(account_sub,target_kind,target_id)                                                                                                                                          |
| subscription_revisions         | account_sub, target_kind, target_id, revision; composite PK(account_sub,target_kind,target_id)                                                                                                                                      |
| tracks                         | id, publisher_id, title, artist, genre, add_on_policy (closed/approval/open), chartset_id (nullable; a reference to the Scoreboard's chartset), chartset_checked_at, created_at                                                     |
| distributions                  | id, track_id, publisher_id, next_revision, current_release_id                                                                                                                                                                       |
| charts                         | id, track_id, owner_publisher_id, logical_label                                                                                                                                                                                     |
| chart_revisions                | id, chart_id, sha256, md5, chart_fingerprint, format, metadata_json; UNIQUE(chart_id,sha256)                                                                                                                                        |
| chart_identities               | sha256 PK, md5, chart_fingerprint, format, title, artist, identified_by_account_sub, created_at, outdated; INDEX(md5)                                                                                                               |
| drafts                         | id, publisher_id, distribution_id, package_id, add_on_release_id, add_on_review_generation, add_on_review, created_by_account_sub, generation, state, config_json, updated_at, archived_at                                          |
| rights_declarations            | id, draft_id, publisher_id, account_sub, role, uses_json, source_url, terms_version, declared_at                                                                                                                                    |
| releases                       | id, distribution_id, revision, manifest_key, manifest_digest, state, visibility, rights_json, published_at, files_modified_at; UNIQUE(distribution_id,revision)                                                                     |
| release_charts                 | release_id, chart_revision_id; composite PK                                                                                                                                                                                         |
| blobs                          | sha256 PK, size, r2_key, created_at                                                                                                                                                                                                 |
| release_blobs                  | release_id, sha256, role; composite PK (including role)                                                                                                                                                                             |
| derived_files                  | recipe_id, source_sha256, sha256, size, kept, toolchain; composite PK(recipe_id,source_sha256)                                                                                                                                      |
| upload_sessions                | id, draft_id, r2_key, upload_id, expected_size, state, expires_at, source (`staging`, or `blob` for a claimed file, §5.1); one session per file path                                                                                |
| upload_inventory               | draft_id, generation, path, session_id, expected_size; UNIQUE(draft_id,generation,path)                                                                                                                                             |
| release_package_grants         | release_id, scope (public_packages/specific_package), package_id (empty for public_packages), granted_by_account_sub, revoked_at; composite PK(release_id,scope,package_id)                                                         |
| transfers                      | id, kind (track/package), target_id, from_publisher_id, to_publisher_id, status (pending/accepted/declined/cancelled), offered_by_account_sub, created_at, decided_by_account_sub, decided_at; one pending row per (kind,target_id) |
| catalog_generations            | target_kind, target_id, generation, snapshot_key, updated_at; composite PK(target_kind,target_id)                                                                                                                                   |
| discovery_generations          | feed PK, token                                                                                                                                                                                                                      |
| upload_parts                   | session_id, part_number, etag, size; composite PK                                                                                                                                                                                   |
| jobs                           | id, draft_id, generation, kind, state, attempts, workflow_id, report_key, progress_json, lease_until, retry_at, deferrals                                                                                                           |
| outbox                         | id, event_type, payload_json, status, next_attempt_at                                                                                                                                                                               |
| courses                        | id, owner_publisher_id, slug, kind (grade/expert/nonstop), state, visibility, current_revision_id, next_revision; UNIQUE(slug)                                                                                                      |
| course_revisions               | id, course_id, revision, course_fingerprint, definition_json, published_at; UNIQUE(course_id,revision)                                                                                                                              |
| course_drafts                  | course_id PK, generation, definition_json, updated_by_account_sub                                                                                                                                                                   |
| difficulty_tables              | id, owner_publisher_id, slug, name, symbol, state, visibility, current_revision_id, next_revision; UNIQUE(slug)                                                                                                                     |
| difficulty_table_revisions     | id, table_id, revision, header_key, data_key, digest, published_at; UNIQUE(table_id,revision)                                                                                                                                       |
| difficulty_table_drafts        | table_id PK, generation, metadata_json, updated_by_account_sub                                                                                                                                                                      |
| difficulty_table_draft_entries | table_id, position, md5, sha256, chart_fingerprint, level, title, artist, url, url_diff, comment, release_id (nullable); UNIQUE(table_id,position)                                                                                  |
| idempotency_keys               | actor_sub, operation, key, request_digest, result_json, expires_at                                                                                                                                                                  |
| reports                        | id, release_id, reporter_sub (nullable), category, status, evidence_key                                                                                                                                                             |
| audit_events                   | id, actor_sub, action, target_id, request_id, created_at, detail_json                                                                                                                                                               |
| registry_settings              | key PK, value_json, updated_at, updated_by_sub                                                                                                                                                                                      |
| draft_quotas                   | account_sub PK, daily_limit (nullable), updated_at, updated_by_sub                                                                                                                                                                  |

There is no table for external sources (§3.5).

Further consistency rules: a Publisher's kind matches its Artist / Team subtype; a Release of a suspended Publisher is listed nowhere (`listedRelease` in `catalogs/build.ts` is the one condition every list asks); the last Team owner is protected; publishing a Package Edition atomically checks the generation CAS, the publication state of each entry's Release and the Package permission. Subscriptions check that the target kind and ID exist and are public. D1's polymorphic references combine application checks with consistency audits. Publishing a Package, changing a Package permission, taking down or updating a Release, changing a Release's or Package's visibility, renaming a Publisher, and suspending a publisher all bump the generation of the affected catalogs and emit outbox events. A Publisher's new display name and its event (`publisher.renamed`) are stored in one batch (`publishers/names.ts`), and every native catalog that names the Publisher follows. Subscriptions never copy tracks.

Indexes: subscriptions(account_sub,target_kind), team_members(account_sub), distributions(publisher_id), package_entries(release_id), packages(owner_publisher_id), transfers(to_publisher_id,status), transfers(from_publisher_id,status), release_package_grants(release_id), chart_revisions(sha256), chart_revisions(md5), chart_revisions(chart_fingerprint), course_revisions(course_fingerprint), difficulty_table_draft_entries(release_id), releases(distribution_id,state,revision), tracks(publisher_id), jobs(state,lease_until), outbox(status,next_attempt_at). Each public list keeps a normalized search column (`search_text`), indexed by an FTS5 table with the trigram tokenizer (`tracks_search`, `packages_search`, `courses_search`, `difficulty_tables_search`) that triggers keep in step: a search of three or more characters goes through the index, a shorter one reads the column with LIKE, and both match any part of the text ([ADR 0056](./adr/0056-registry-fts5-trigram-search.md)). A migration that rebuilds one of those tables must create its triggers again, and D1's `export` does not support the virtual tables (backups use Time Travel). Large manifests, scan results and logs go in R2; D1 holds only references.

Publishing first confirms that every artifact exists in R2 and that the draft generation and permissions match, then updates the release state, current_release_id and outbox in one atomic D1 batch or an equivalent CAS. D1 runs later statements even when a conditional update matched 0 rows, so apply the same condition to every update or roll back on failure. A guarded change and what goes with it (the audit event, the outbox event, the job it starts, the change that follows) run as one unit through `runChange` (`db/change.ts`), the only place that asks `changes()`; statements before and after the unit carry conditions of their own. Do not assume distributed transactions across R2 and D1. R2 objects are unreachable from outside before publication; orphans are collected by GC. Authorization and takedown checks never use a stale read replica.

```mermaid
flowchart TD
  start["Automatic after the preparation<br/>or an owner's submission"] --> check["Check state, generation,<br/>rights and permission"]
  check --> artifacts["Check the artifacts in R2<br/>skipped when the preparation publishes"]
  artifacts --> batch["One D1 batch<br/>Release, release_blobs, Package grants"]
  batch --> outbox["outbox release.published<br/>catalogs regenerate later"]
```

State transitions:

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> UPLOADING
  UPLOADING --> UPLOADED: inventory committed
  UPLOADING --> DRAFT: upload aborted
  UPLOADED --> SCANNING
  SCANNING --> NEEDS_FIX
  NEEDS_FIX --> UPLOADING: files replaced
  NEEDS_FIX --> SCANNED: missing sounds accepted
  SCANNING --> SCANNED
  SCANNED --> PREPARING
  READY --> PREPARING: prepare again
  PREPARING --> READY
  PREPARING --> FAILED
  SCANNING --> FAILED
  UPLOADED --> CANCELLED: cancel
  SCANNING --> CANCELLED: cancel
  PREPARING --> CANCELLED: cancel
  FAILED --> SCANNING: retry scan
  FAILED --> PREPARING: retry prepare
  CANCELLED --> SCANNING: retry scan
  CANCELLED --> PREPARING: retry prepare
  FAILED --> SCANNED: settings changed after a preparation
  CANCELLED --> SCANNED: settings changed after a preparation
  READY --> SCANNED: settings changed
  READY --> PUBLISHED: submitted registration or publish
  PUBLISHED --> YANKED: takedown
```

Edits advance the generation, so a stale job can never move a draft to READY or PUBLISHED. Changing the files returns a draft that no job holds to UPLOADING, or to DRAFT when none remain. CANCELLED means the job was stopped; the draft and existing artifacts remain. Changes after publication go through a new draft and release; a published version is never overwritten. The exceptions are the visibility (§3.3) and the permission to download and to deliver through Bemuse (§10.1). A taken-down release is never restored without an explicit re-publication review. When the latest published version is taken down, latest becomes empty or an explicitly chosen other version.

## 9. Cloudflare delivery and operations

### 9.1 Bindings and environments

- Follow the existing services: define each package's configuration in `cloudflare.config.ts` (`cf/config`) and deploy with `cf deploy` / `cf deploy --mode preview`. Derive hosts from `serviceHosts` (`scripts/cloudflare/env.ts`) and add `registry` to `SERVICE_NAMES`. Pin the account ID with `cloudflareAccountId()`.
- Registry Worker (`registry` / `registry-preview`): D1 `DB`, R2 `STAGING` / `ARTIFACTS`, a Workflow binding, a Service Binding `ACCOUNTS` to Accounts (as the Scoreboard has, so the issuer is reached through the binding rather than the public network), `AUTH_ISSUER`, `PUBLIC_ORIGIN`, `OIDC_CLIENT_ID`, `API_AUDIENCE`, `USER_CONTENT_ORIGIN`, `SESSION_SECRET`. Compatibility flags are `nodejs_compat` and `global_fetch_strictly_public`, like the others. Place the Worker near D1 (`WORKER_PLACEMENT_REGION`).
- Content host (`USER_CONTENT_ORIGIN`): the Registry Worker answers it, with the delivery routes only (§4.6). It checks publication state and release / blob relations in D1 on every request and keeps no server-side cache. Disable the bucket's r2.dev and any direct public custom domain so nothing bypasses access control. Accounts cookies never reach this host; try sessions are checked with short-lived tokens the Registry issues.
- Containers: Linux amd64, an image pinned by digest, non-root, no network, no public HTTP entry. Under the Durable Object scheduling policy (§5.4), Cloudflare gives every process [the capabilities of root](https://developers.cloudflare.com/containers/api/durable-object-container/) whatever its user, so there the user limits nothing; the isolation is the Container itself, with no network and no credentials. `registry-converter-object` (`basic`, up to 16 instances) converts sounds and images, whose bytes its Durable Object passes over RPC. `registry-video-converter-object` (`standard-2`, up to 2 instances) converts videos: its Durable Object (`VIDEO_CONVERTER`) streams the source from R2 into the Container and the result back, so the Container itself holds no credentials (§5.3.2). `registry-converter` and `registry-video-converter` are the same two under the default policy, and convert nothing.
- The same two environments as the rest: production (from `main`) and preview (from `devel`), sharing no data. CI pins dependencies, compatibility dates, the Container image and the FFmpeg version. Provide D1 migrations, binding checks, smoke tests, staged deployment and rollback procedures.
- Preview hosts sit behind Cloudflare Access ([Services and environments](./services.md) §2.1). The real Bemuse (`bemuse.ninja`) and beatoraja cannot get through Access for the tests on them (AC-09, AC-27, AC-35), so exempt only the paths below from Access. Only public data read by anonymous GET / HEAD is exempted; the author pages, updating APIs and issuing try sessions require a Registry session or access token, which only people allowed through Access can get. Preview holds only licensed test fixtures and sends `X-Robots-Tag: noindex`. [Services and environments](./services.md) §2.1 lists every path exempted from Access, including those Be-Music Play reads.
  - the whole preview `USER_CONTENT_ORIGIN` host (files of published releases; the Delivery Worker checks their publication state)
  - `/bemuse/*` (Bemuse catalogs) and `/tables/*` (difficulty tables) of `registry.preview.be-music.app`. A table's author pages (`/tables/{id}/edit` and its forms) share the prefix and are protected by the session above.
  - `/v0/*` (the API, which authorizes each request itself) and `/preview/*` (a draft's signed preview links) of the same host, which Be-Music Play reads from its own origin
- Never let version preview URLs or workers.dev bypass Access.
- Relays (`BLOB_RELAY`, the Durable Object `BlobRelayObject`): no Container and no state, only the Worker's two buckets (§5.4).
- Workflows return only job state and references; binaries go to R2. Design for Containers sleeping and restarting, Workflows rerunning, and the Worker memory limit.

### 9.2 Delivery and takedowns

Public assets use URLs carrying the releaseId; check the release's visibility and its reference to the blob before reading the cache. Implement R2 range GETs, HEAD, Content-Length, ETag and 206 / 416. CORS is `*` (no credentials) for public assets only. Never store authenticated responses, errors or private previews in a shared cache.

The Delivery Worker serves a release's file in this order:

```mermaid
flowchart TD
  request["GET /releases/:releaseId/files/:sha256"] --> servable{"Release servable?"}
  servable -->|taken down| gone[410]
  servable -->|yes| listed{"In release_blobs<br/>and allowed?"}
  listed -->|no| missing[404]
  listed -->|ZIP| zip["Build it from the index<br/>archives/{sha256}.json and blobs"]
  listed -->|other file| blob["Serve blobs/{sha256}<br/>with ranges"]
```

Generate catalogs only from published, Bemuse-compatible releases. Leave unlisted ones out, except the owner's own in an unlisted Package's catalog (§3.4). Per-Artist, per-Team and per-Package catalogs apply the same conditions. Regenerate through the outbox when publication changes, and reconcile periodically. Check the publication state on every request, so a taken-down release's URLs are refused at once. Confirm that no automatic cache in front bypasses the Worker. Data clients already fetched cannot be recalled. Because the first version values fast takedowns, it uses no long-lived immutable client caching, only short TTLs (60 seconds).

### 9.3 Initial limits (product proposals, not Cloudflare limits)

| Item                | Initial value                                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Compressed upload   | 512 MiB per distribution                                                                                                             |
| Total extracted     | 2 GiB per distribution                                                                                                               |
| Files               | 10,000 per distribution                                                                                                              |
| Single file         | 512 MiB                                                                                                                              |
| Charts              | 200 per distribution                                                                                                                 |
| Single chart        | 32 MiB (§5.2)                                                                                                                        |
| Compression ratio   | Not checked: the browser unpacks the ZIP (512 MiB at most), and the limits above apply to the files                                  |
| Concurrent prepares | 4 in all and 2 per publisher, set by operations; free slots go round the publishers                                                  |
| Unfinished uploads  | Aborted after 24 hours                                                                                                               |
| Unpublished staging | 7 days while it is the author's turn (see below); the uploaded files leave staging after the preparation stored them as blobs (§5.4) |
| Manifest            | 8 MiB                                                                                                                                |

The 7 days of unpublished staging run only while it is the author's turn. The cleanup keeps a draft whose author can only wait:

- a submitted registration in the queue for its preparation;
- a prepared add-on that the main BMS's publisher has not reviewed, or whose main BMS a moderator holds for review (an author who may review it themself waits for nobody);
- a prepared registration that the Registry is about to publish by itself;
- a prepared registration that a team member submitted and an owner or admin has to publish;
- while the intake is paused, every draft whose next step it refuses: all but the prepared ones.

The author has 7 days again from when the wait ends, whether or not that touched the draft: a rejection, a track closed to add-ons, a main BMS taken down, an intake open again. The hourly cleanup records in `drafts.waited_at` when it last found the draft waiting. Nothing limits how long a draft may wait.

Measure with large real data and make the limits configurable. Estimate the Container's temporary disk from the peak of extracted, converted and original data together; 8 GB or more is the initial candidate. Decide after checking the instance types or custom sizes, prices and concurrency available on the actual account. Implement quotas, concurrency limits and budget alerts, with a way to stop accepting new jobs when something goes wrong. A Worker never reads a whole archive into an arrayBuffer.

### 9.3.1 Blob and ZIP index candidates

A moderator can request a read-only inventory of D1 and R2 with `GET /v0/admin/gc/report`. It runs independently of scheduled cleanup and has no deletion path or switch. See the [operations guide](./registry-operations.md#51-estimating-reclaimable-storage).

The Registry reads only prepared manifests of the current `schemaVersion`, and validates their complete shape. A draft prepared under another version has to be prepared again before it can be previewed or published. The report and the migration stop when they meet such a manifest, since they cannot tell what it refers to.

Moderators can verify legacy ZIPs and standalone copies of bundled files by SHA-256 with `POST /v0/admin/storage/migrate`. It defaults to a dry run. With intake paused and `apply: true`, it replaces verified ZIPs with indexes and individual copies with bundle references. See the [operations guide §5.2](./registry-operations.md#52-migrating-existing-data).

```mermaid
flowchart TD
  R[All releases] --> M[Manifests]
  D[Unpublished drafts] --> M
  R --> L[Delivery records]
  D --> S[Completed claims]
  M --> Z[ZIP indexes or legacy ZIPs]
  L --> Z
  M --> F[Originals and delivered files]
  L --> F
  S --> F
  Z --> F
  F --> B[Backing bundles]
```

- Read the publication and enriched manifests of all releases, including private, held and yanked ones. Retain originals without URLs. Follow `release_blobs` as well, which lists ZIPs that an immutable manifest does not name. Retain both forms when an index and a legacy ZIP coexist.
- For each unpublished draft, including archived registrations, protect the latest successful preparation of its current generation and completed `source='blob'` sessions. A conversion cache entry alone does not keep a file alive.
- Retain every ZIP member and every bundle backing an individual file. First list `blobs/` with metadata to find backing bundles, then list it again to count each object once. This covers bundles that sort before their members.

The estimate cannot provide a consistent snapshot across D1 and R2. A future sweep must record when an object was first observed unreferenced, wait a grace period and check again. Coordinate deletion with claims, publication and preparation to prevent new references during the final check and deletion. Respect active leases and audit holds. Never put a blanket R2 expiry on shared blobs.

## 10. Security, rights and moderation

- Roles follow §3.4 (Artist owner, Team owner / admin / editor) plus service moderators (`MODERATOR_SUBS`). Integrate publishing, takedown and editing permissions with existing authorization and prevent IDOR. Audit admins' privileged operations. The moderators' pages and API answer anyone else, signed in or not, with the 404 of a route that does not exist. A moderator can also read any active Publisher's Studio under `/admin/studio`: its tracks, Packages, Courses and difficulty tables, with drafts and private works, and each registration's declaration, scan report, file list and preview. Those pages change nothing, and the author's own pages and API still refuse a moderator who is not a member.
- Refuse ZIP Slip, symlinks and hard links, ZIP bombs, duplicate paths, huge metadata, integer overflow and broken files. The browser extracts archives, and the Registry checks every uploaded file and path. Decode media in an isolated Container, non-root, with timeouts and CPU, memory and disk limits. Start FFmpeg with an argument array, never by concatenating a shell string, and restrict network protocols and external playlists. FFmpeg may be built with GPL components (libx264 and the like). Never include nonfree components (those that cannot be redistributed and need `--enable-nonfree`, such as libfdk-aac). FFmpeg only runs on the server and its binaries are not distributed, but if the Container image is ever published to a public registry, make the corresponding source available as the GPL requires. The repository's Dockerfile is a build recipe and contains no GPL binaries. The Dockerfile names the prebuilt build it takes (its release, version and variant) and checks the archive against a pinned SHA-256, and each conversion records that build in the manifest (`toolchain`). This identifies the build, so its `./configure` arguments are not recorded separately; `ffmpeg -version` prints them.
- The Registry never fetches arbitrary external URLs on the server. The player's existing `/__url-load-proxy` is outside this rule (§6.4). If the Registry ever implements a proxy, it needs SSRF protection, DNS re-resolution, re-checking redirect targets, refusing internal and reserved IPs, and size and time limits.
- Never trust READMEs, titles, artists, images or media. Sanitize Markdown and forbid HTML and scripts. Never serve SVG or HTML as raw inline public assets. Set `X-Content-Type-Options: nosniff` and a suitable CSP. Put user content on the subdomain `usercontent.be-music.app` (`USER_CONTENT_ORIGIN`). [Services and environments](./services.md) §4 asked for a separate registrable domain, so [ADR 0048](./adr/0048-user-content-subdomain.md) amends it to the conditions below.
  - **Execute nothing:** never serve formats that can run scripts, such as HTML, SVG or XML. Every response carries `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`. Downloads such as the original ZIP are served with `Content-Disposition: attachment`.
  - **Protect cookies:** every service's cookies that hold a credential or take part in signing in, Accounts' included, use the `__Host-` prefix (host-only, no `Domain` attribute), so a subdomain cannot overwrite them (cookie tossing). Cookies that only remember a preference may go without; which ones, and why, is in [ADR 0048](./adr/0048-user-content-subdomain.md). The Delivery Worker sets no cookies. The services' `__Host-be-music.session` already qualifies; Accounts' (better-auth) cookies carry it too, through the cookie prefix (`packages/app-dashboard/src/accounts/cookies.ts`).
  - **Protect with Origin:** the subdomain is same-site, so SameSite does not stop CSRF. Updates stay protected by an exact Origin match, as today ([ADR 0009](./adr/0009-accounts-profiles.md)).
  - **Protect the reputation:** an original with malware could get all of `be-music.app` flagged by Safe Browsing and the like. Scan original archives for malware during the scan (SHOULD), watch for domain warnings in Google Search Console or similar, and allow immediate takedown from a report.
- Rights declarations distinguish delivering originals, browser playback, transcoding and preview generation, and delivery to third-party players such as Bemuse. An add-on chart author does not automatically hold redistribution rights to the original audio and BGA. Distinguish linking to an external source from rehosting. Store when a declaration was made, the terms version and who made it.
- Before publishing, provide license confirmation, a report form, immediate takedown by admins, a way to file objections, and auditing (§10.1). The operator must review the privacy policy and terms. This specification alone does not guarantee legal compliance.
- Rate-limit uploads, search, reports and publishing. Adopt WAF / Turnstile against abuse as needed, with accessibility in mind. Never log secrets, signed URLs, personal data or the contents of originals.

### 10.1 Terms and operating policy

The following is an outline of policy, not the wording. The operator writes the terms of use, privacy policy and rights declarations, and accepts publications only after a legal review. Also check how far Japan's Information Distribution Platform Act (formerly the Provider Liability Limitation Act) and similar laws apply. Days and counts are initial values the operator can change in settings.

| Item                    | Policy                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rights declaration      | Uploading accepts the terms linked beside the upload. The declaration is recorded when the uploader submits the registration details: by default as the author, with web playback and conversion allowed. On the draft page the uploader can choose another role (the author / a distributor licensed by the rights holder / an add-on chart author) and tick each use allowed (distributing originals, web playback, conversion and preview generation, delivery to third-party players such as Bemuse). The terms ask that every file is the uploader's own work or one whose redistribution its rights holders permit, and say that uploading ripped BMS (charts, sounds or images extracted or converted from commercial releases) gets the Account suspended. Add-on chart authors are told they do not automatically hold redistribution rights to the original audio and BGA, and enter the main BMS's source URL. Store when the declaration was made, the terms version, the Account and the Publisher |
| Publication review      | Post-moderation by default: a publication takes effect at once. A Publisher's first publication, an add-on attached to another Publisher's Track under the `open` policy, and anything automatic checks warn about are reviewed before publication. A Publisher that has passed review is post-moderated only from then on. Guest accounts can play releases, but not draft or publish                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Reports                 | Categories: rights infringement, malware or broken files, inappropriate content, impersonation, other. A report may give a contact, and a rights report the name of the rights holder or their agent, the work and the basis of the right; these are optional, and the form keeps the last three folded. Every report needs a signed-in Account that is not a guest. A reporter's contact details are never disclosed to the author automatically. The form names the track, its creator and the revision, and shows what is wrong at each field. A release that does not exist and a private one the reader may not see answer alike                                                                                                                                                                                                                                                                                                                                                                           |
| Handling and objections | A report of any category leaves the release as it is. A moderator reads it on the admin page (within 72 hours as a target) and dismisses it, takes the release down, or holds the release while the review goes on. A hold hides the release and notifies the author. The author can object with reasons, and the operator decides whether to republish or keep it down. A Publisher with 3 confirmed infringements loses publishing rights. Taken-down data is kept 180 days for objections and audit, then deleted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Terms of use outline    | The license the operator receives is limited to what delivery needs (storing, converting, delivering, generating thumbnails and previews); no rights are transferred. Define prohibited content, when accounts are suspended, disclaimers, governing law (Japan) and jurisdiction. State that copies already downloaded cannot be recalled after a takedown. A terms version is the day it was written (`YYYY-MM-DD`), shown as a date on the page and in a declaration's record. The page now covers what may be uploaded, rights and uses, publishing and takedowns, reports and what is recorded; disclaimers, governing law and jurisdiction are not written yet                                                                                                                                                                                                                                                                                                                                            |
| Privacy                 | Define the data collected (what Accounts holds, upload and operation logs, report contents), retention periods for IP addresses and the like, and when data is disclosed to third parties. When an account is deleted, publications owned by a Team remain and a personal Artist's publications are taken down                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

While a moderator holds a release over a report, nothing brings the same work back. Its distribution takes no new revision, and no publisher publishes a registration that contains one of its chart files, byte for byte (SHA-256; shared sounds and images do not count). Nor can another release of the distribution, or one with such a chart file, move from private to unlisted or from unlisted to public. Everything else goes on: other works are published, and the held-back files can still be uploaded, scanned, prepared and previewed. The hold lasts as long as that report is open, so the author who takes the release down does not end it. The API answers `409 release-held`, and neither the answer nor the page tells who reported what. A registration already sent to be published waits: it is published by itself once the reports it is held over are dismissed, and after a takedown its author has to send it again.

The permission to distribute the originals (`originalDownload`) and to deliver through Bemuse (`bemuseDistribution`) can change on a published release without a new revision ([ADR 0079](./adr/0079-uses-change-within-a-revision.md)). Those who may publish change it on the draft page; anyone else gets 404.

- Ending a use stops the ZIPs, the original sounds and images, or the Bemuse export with that save. Originals an add-on plays are still served. The page says that files already obtained cannot be recalled.
- Adding a use starts a `permissions` job, which makes the ZIPs or the Bemuse export and applies the change once everything is stored. Until then, and when the job fails, the release is served as before. When an original file is gone, the job is not retried and the page asks for an update of the track. A held release, or one while the intake is paused, can gain no use (409 or 503).
- One batch switches the manifest copy and `releases.rights_json`, and changes nothing if the release changed after it was read. Saving another change while one is prepared cancels the earlier job.
- Every change adds a rights declaration and keeps the earlier ones. Once applied, it emits the outbox event `release.permissions-changed`, which rebuilds the catalogs the release is in.
- Web playback (`webPlayback`) and conversion (`derivatives`) cannot change. To stop web playback, make the release private; to change conversion, publish a new revision.

Not built yet: the review before a publication, the notice to the author, objections, the loss of publishing rights and the deletion after 180 days. Today a moderator holds a reported release, lifts the hold by dismissing the report, or takes the release down ([operations guide](./registry-operations.md)).

## 11. Tests and acceptance criteria

| ID    | Acceptance criterion                                                                                                                                                                                                              |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-01 | An author registers a ZIP from the browser and completes every step without extra software                                                                                                                                        |
| AC-02 | Browsers with folder selection allow the same; others are guided to ZIP input                                                                                                                                                     |
| AC-03 | An upload interrupted midway resumes and sends only the missing parts                                                                                                                                                             |
| AC-04 | After completion, scan / prepare continue with the tab closed, and a return visit restores the state                                                                                                                              |
| AC-05 | Original hashes and chart fingerprints of CP932 / UTF-8 and BMS / BME / BML / PMS / bmson / LRX match known fixtures (the chart fingerprint equals the player's and the Scoreboard's; record the coverage)                        |
| AC-06 | Audio conversion and package updates never change the original chart's MD5 / SHA-256 or chart fingerprint                                                                                                                         |
| AC-07 | With fixtures containing RANDOM / LN / BGA / DP, native dependency resolution is correct and unsupported features are stated                                                                                                      |
| AC-08 | Be-Music Play reads and plays a real Bemuse single-song manifest and index.json (licensed fixtures)                                                                                                                               |
| AC-09 | Single-song and catalog URLs the Be-Music Registry generates open in unmodified Bemuse and play the target charts' audio                                                                                                          |
| AC-10 | The .bemuse header (`metadataLength`), payload MD5, size and slices match the official packer's output in cross fixtures, and the existing player caches the chunks                                                               |
| AC-11 | Unsupported DP / BGA and the like never appear in a Bemuse catalog by mistake, and the author can see why                                                                                                                         |
| AC-12 | Stopping, rerunning and duplicate requests of jobs, Workflows and Containers never publish twice or publish something incomplete                                                                                                  |
| AC-13 | No one can read or edit another user's drafts, uploads, jobs or previews                                                                                                                                                          |
| AC-14 | ZIP Slip, bombs, invalid URLs, XSS, spoofed MIME types, broken bundles and the like are refused                                                                                                                                   |
| AC-15 | After a takedown, the release disappears from search, hash resolution and Bemuse catalogs, and new fetches of its delivery URLs are refused (copies already fetched aside)                                                        |
| AC-16 | Updates never alter earlier versions, and their manifest and blob digests can be verified again                                                                                                                                   |
| AC-17 | A browser compatibility table records the versions, OS and results tested for Chrome / Edge / Safari / Firefox                                                                                                                    |
| AC-18 | The Cloudflare preview environment verifies 512 MiB-class input, retries after failure, range delivery, CORS, cache takedowns and memory / disk limits                                                                            |
| AC-19 | An Account has exactly one Artist, never duplicated even by concurrent first creation; changing the handle or display name in Accounts keeps subscriptions and shows on the Artist page                                           |
| AC-20 | A Team registers and publishes directly under its name; editors only draft; a member who left loses access and their work remains                                                                                                 |
| AC-21 | A Team edits and publishes a Package together, and referencing the same Release from several Packages adds no blobs                                                                                                               |
| AC-22 | Permissions over the Package and Package permissions on a Release are kept apart; adding an external Release without permission, editing a third party's Release and removing the last owner are refused                          |
| AC-23 | A Package Edition reproduces its fixed order and versions, is not replaced when an entry's newer version appears, and reflects takedowns and revoked permissions                                                                  |
| AC-24 | The same Artist / Team / Package can be subscribed from public pages, player search and a pasted URL; returning after sign-in, idempotent adds, device sync and unsubscribing work                                                |
| AC-25 | New publications by an Artist / Team and new Package Editions sync to the player; subscribing does not fetch all audio at once; duplicates, history and tracks from other subscriptions are handled correctly                     |
| AC-26 | The player registers external Bemuse / native URLs, they sync across devices through the Options settings document, invalid URLs and huge JSON are refused, and the Registry neither fetches nor redistributes them               |
| AC-27 | Artist / Team / Package Bemuse URLs work in the real Bemuse, with takedowns, entry selection and the compatibility filter in effect                                                                                               |
| AC-28 | Catalog paging recovers from changes and network failures midway; a GET link alone never subscribes; no one can update another Account's subscriptions                                                                            |
| AC-29 | A folder drop keeps relative paths and every file; per-file uploads resume and processing after the inventory commit succeeds                                                                                                     |
| AC-30 | From the same originals, the Registry's scan and the player resolve the same assets (case, alternative extensions)                                                                                                                |
| AC-31 | `resolve?fingerprint=` returns published delivery candidates for a Scoreboard chart fingerprint and never taken-down ones                                                                                                         |
| AC-32 | Under the `approval` policy an add-on is not attached until the owner approves; under `open` it is attached as soon as requested                                                                                                  |
| AC-33 | When `presentation.loudness` is included, it agrees with the player's measurement within tolerance on the same fixtures, and the player measures itself when `algorithm` differs                                                  |
| AC-34 | A published course's course fingerprint matches the Scoreboard's, and the exported `.lr2crs`, beatoraja JSON and the `course` of a table header read back through Be-Music Play's existing parsers as the same `CourseDefinition` |
| AC-35 | Be-Music Play and beatoraja read a Registry difficulty table URL; private, unlisted and taken-down Releases are not listed; every entry has an `md5`                                                                              |
| AC-36 | The Dashboard shows only the signed-in account's Registry summary and keeps working when the Registry does not respond                                                                                                            |
| AC-37 | `usercontent.be-music.app` serves no HTML or SVG, every response carries `nosniff` and a `sandbox` CSP, and every cookie ADR 0048 asks it of uses the `__Host-` prefix                                                            |
| AC-38 | A guest account cannot publish; a Publisher's first publication waits for review; a report alone does not hide a release; a moderator's hold hides it and notifies the author; an objection can lead to republication             |

The table states the goal. Compared with the code and its tests on 2026-12-28, these criteria are not met in full:

| ID    | What is missing                                                                                                                               |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-05 | LRX files are kept but not scanned, so their charts have no fingerprint                                                                       |
| AC-10 | The packer's tests check the format of §6.3 and that the player reads its packages back. None compares them with the official packer's output |
| AC-17 | There is no browser compatibility table                                                                                                       |
| AC-38 | Publications are not reviewed beforehand, the author is not notified, and there are no objections (§10.1)                                     |

These have no recorded run with the data or in the environment they name: AC-08 (the tests use self-made data), AC-09 and AC-27 (the real Bemuse), AC-18 (512 MiB-class input and the limits on the preview) and AC-35 (beatoraja). AC-33 does not apply yet, because the Registry publishes no loudness. The [operations guide](./registry-operations.md#7-not-measured-yet) lists the work left on the preview. Update both lists when a criterion is met.

Test layers: unit tests of the parser / resolver, schemas and packer; integration tests of the API, D1 and R2; browser E2E; compatibility tests against the real Bemuse; load tests on Cloudflare preview. Keep small self-made fixtures in the repository and never redistribute third-party tracks without permission. Record the Bemuse commit or release tested and the date. Test the browser's audio autoplay restrictions with E2E that uses user gestures.

Initial performance targets: p95 of 500 ms or less for a public search of 100 items (measured on preview in the same region), no Worker memory overruns on large uploads, and time to start trying a chart measured with and without cache and by number of keysound files. Report the conditions and failure rates, and never count a target as met before measuring it.

## 12. Implementation order and deliverables

1. **Compatibility spike**: pin the target Bemuse commit and check fixtures of real JSON, the packer / resolver and catalogs. Write the JSON Schema, TypeScript types, validator and digest tests of native manifest v0.
2. **Reading**: integrate a native manifest reader into the existing player and complete the open items of the existing Bemuse reader (the checklist in [Bemuse implementation specifications](./bemuse-spec.md)). Move the asset resolution rules into a runtime-neutral package. Verify original hashes, chart fingerprints, profile resolution and CORS errors.
3. **Registration MVP**: the Registry Worker (`cloudflare.config.ts`, OIDC client registration), D1 migrations, one Artist per account (projected from Accounts) and Teams with membership and RBAC, switching publishers, drafts, chunked browser uploads, R2, the scan job, the scan results UI, rights settings. Verify resuming on Cloudflare preview.
4. **Generation and trying**: Containers / Workflows, the native profile, conversion, previews, private previews, retries. Finish the Bemuse exporter and its compatibility fixtures.
5. **Publishing and search**: release CAS, delivery, catalogs, hash resolution, updates and takedowns, reports and the admin UI, auditing, cache and GC.
6. **Packages, courses, tables and the Library**: Package permissions, Edition management, public pages, native / Bemuse catalogs per Artist / Team / Package, subscriptions, sync and integration into the player's select screen. Registering, publishing and exporting courses, dan certifications and difficulty tables. External URLs are added to the existing settings document. The Dashboard summary.
7. **Production readiness**: security, load, quotas, cost measurement, cross-browser checks, E2E on the real Bemuse, deployment / rollback / incident runbooks.

Deliverables: OpenAPI, the JSON Schemas of the BMS Release Manifest and the Library Catalog, updates to [Services and environments](./services.md) and its Storage ownership table, documents as English (`.md`) and Japanese (`.ja.md`) pairs, the capability dictionary, a manifest specification README, D1 migrations, Cloudflare configuration, the Container Dockerfile, the UI, test fixtures, a compatibility matrix, ADRs and runbooks. Following the monorepo's structure, split the parser, manifest, packaging and registry client into shared libraries. No user-facing CLI is needed, but internal CLIs and verification scripts for development and CI are allowed.

## 13. Sources and decisions before implementation

Accessed 2026-12-07 JST. These are references for upstream specifications and operational limits; the API and data model this document proposes are not upstream specifications.

- Bemuse Song Workshop: https://bemuse.ninja/project/docs/song-workshop/
- Bemuse pack format: https://bemuse.ninja/project/docs/bemusepack/
- Bemuse legacy music server: https://bemuse.ninja/project/docs/music-server/
- Bemuse BMS support: https://bemuse.ninja/project/docs/bms-support/
- Bemuse source: https://github.com/bemusic/bemuse
- Official catalog: https://github.com/bemusic/bemuse-official-music-server
- Song Workshop source: https://github.com/bemusic/song-workshop
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- R2 upload: https://developers.cloudflare.com/r2/objects/upload-objects/
- R2 limits: https://developers.cloudflare.com/r2/platform/limits/
- Containers limits: https://developers.cloudflare.com/containers/platform/limits/
- Containers lifecycle: https://developers.cloudflare.com/containers/concepts/architecture/
- Workflows: https://developers.cloudflare.com/workflows/get-started/guide/
- D1 limits: https://developers.cloudflare.com/d1/platform/limits/
- JSON Schema: https://json-schema.org/draft/2020-12
- JCS: https://www.rfc-editor.org/rfc/rfc8785
- UUID: https://www.rfc-editor.org/rfc/rfc9562
- Problem Details: https://www.rfc-editor.org/rfc/rfc9457

In this repository:

- Services, hosts, user content: [Services and environments](./services.md), `scripts/cloudflare/env.ts`
- Accounts and profiles: [ADR 0008](./adr/0008-accounts-oidc.md), [ADR 0009](./adr/0009-accounts-profiles.md), [ADR 0039](./adr/0039-accounts-in-dashboard.md)
- Chart identity: [Be-Music Fingerprint specification](./fingerprint-spec.md), `packages/app-scoreboard/src/db/schema.ts` (`chart`, `confirmedChartFile`, `chartset`)
- Bemuse: [Bemuse implementation specifications](./bemuse-spec.md), `packages/app-play/src/bemuse-server.ts`, `packages/app-play/src/services/bemuse-*.ts`
- Fetching external URLs and syncing settings: `packages/worker-play/src/url-load-proxy.ts`, `packages/worker-play/src/player-settings.ts`
- Loudness: [Loudness normalization](./loudness-normalization.md), [ADR 0045](./adr/0045-own-loudness-meter.md)
- Asset resolution and drops: `packages/chart-model/src/asset-resolution.ts`, `packages/player-browser/src/collection/collection.ts`, `packages/shared-utils/src/core.ts`
- Terms and naming: [Glossary](./glossary.md), [AGENTS.md](../AGENTS.md)

Open questions (the coding agent settles them in the first ADRs):

- How the Dashboard gets the Registry summary. The Registry has a Service Binding to Accounts (the Dashboard Worker), so a binding from the Dashboard to the Registry would make them depend on each other ([ADR 0009](./adr/0009-accounts-profiles.md) avoided such a cycle). Weigh it against the browser calling the Registry's summary API. Settled: the browser calls it ([ADR 0047](./adr/0047-dashboard-reads-registry-summary.md)).
- How to look up the chart fingerprint of an external chart in the Scoreboard (an API or a Service Binding). Settled: a Service Binding each way, typed in `@be-music/registry-schema`, which also carries the chartsets, play counts, tracks, Courses and difficulty tables the two services show of each other ([ADR 0055](./adr/0055-registry-scoreboard-bindings.md)).
- Which fields of a table's `header.json` and `data.json` to support, as used by beatoraja and the major tables. Settled: `name`, `symbol`, `data_url`, `level_order` and `course` in the header, and the entry fields of §3.7.
- Whether Accounts' (better-auth) cookies can use the `__Host-` prefix, and what to do if not. Settled: Better Auth has no setting for it, so the prefix is part of its cookie prefix and its own `__Secure-` prefix is off; a cookie a plugin scopes to a path is rewritten to `Path=/` ([ADR 0048](./adr/0048-user-content-subdomain.md)).
- How to scan original archives for malware (the scanner in the Container and keeping it updated).
- The Registry-specific fields of an Artist, and how Accounts reports deleted and merged accounts (including guests).
- Whether the Container can run the player's rendering and meter to publish `presentation.loudness`; how to compute Bemuse's `replaygain`.
- The Cloudflare plan and Container sizes and costs, the target Bemuse commit and every resolver / metadata field, compatibility and quality per codec, FFmpeg's build configuration, and the wording of the terms of use, privacy policy and rights declarations following §10.1, with a legal review.

Deploying to the real account, testing on the real Bemuse and estimating costs had not been done when this was written. The initial limits, the API and manifest v0 are implementation proposals; serving user content from the subdomain `usercontent.be-music.app`, serving public files through the Delivery Worker, fixed Package Editions, shared management by Team, explicit Package permissions, approval for attaching add-ons to Tracks, Accounts required for persistent subscriptions and the sync frequency are design decisions of this document. When tests or existing implementations conflict with it, record the reason in an ADR.

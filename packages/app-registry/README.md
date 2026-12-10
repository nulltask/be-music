[Japanese version](./README.ja.md)

# @be-music/app-registry

This Hono app is the Be-Music Registry Worker on Cloudflare Workers. It stores data in D1 and, later, R2. [Implementation specification](../../docs/registry-spec.md) · [Operations runbook](../../docs/registry-operations.md)

## What is implemented

The publisher part of the Registry HTTP API v0 (specification sections 3.4 and 7):

- `GET` / `PATCH /v0/me/artist`: the Account's one Artist, created on first use. Its slug and display name follow the Accounts public profile; the Registry stores only the bio and links.
- `GET /v0/me/publishers`: the Publishers the Account can publish as (its Artist and its Teams, with its role).
- `GET /v0/artists`, `GET /v0/teams` (`?q=&cursor=&limit=`) and `GET /v0/artists/:id`, `GET /v0/teams/:id`.
- `POST /v0/teams` and `PATCH /v0/teams/:id`: create a team, change its name or slug.
- `GET /v0/teams/:id/members`, `PATCH` / `DELETE /v0/teams/:id/members/:accountId`: members, role changes, leaving and removal. The last owner can neither leave nor be demoted.
- `GET` / `POST /v0/teams/:id/invitations` and `POST /v0/invitations/:id/accept`: invitations to one Account, by its Artist, that expire after 7 days.

Updates need a signed-in Account that is not a guest: an Accounts access token bound to this API, or the Registry's host-only session with an exact `Origin`. Creating POSTs take an `Idempotency-Key`. Errors are `application/problem+json`. Every update writes an audit event.

Drafts and uploads (specification sections 5.1 and 8):

- `POST /v0/drafts`, `GET` / `PATCH /v0/drafts/:id`: a draft under a Publisher the Account may author for (its Artist, or any role in a Team), with the track's names and the rights. `PATCH` needs `If-Match` with the draft's ETag (its generation) and advances the generation.
- `POST /v0/drafts/:id/uploads`, `GET /v0/drafts/:id/uploads`, `GET /v0/uploads/:id`: one R2 multipart upload per file path. The server chooses the R2 key. A file sent again under the same path replaces the earlier one; paths that differ only in case or normalization are refused. A draft holds at most 10,000 files and 2 GiB, each file at most 512 MiB.
- `PUT /v0/uploads/:id/parts/:number`, `POST /v0/uploads/:id/complete`, `DELETE /v0/uploads/:id`: parts of exactly 16 MiB (the last one shorter), sent in any order and again if lost. An upload lists the parts it has, so an interrupted one sends only the rest, and expires after 24 hours. Completing checks every part and the stored size.
- `POST /v0/drafts/:id/upload-bundles`: many small files in one request, as a ZIP of stored (uncompressed) entries of at most 16 MiB of files and 500 entries. Each file is completed as its own upload and replaces an earlier file of the same path; the draft's quota takes the bundle whole or not at all.
- `POST /v0/drafts/:id/inventory/commit` (with `If-Match`) fixes the files of the generation and queues its scan job. `GET /v0/jobs/:id` shows the job.

- `POST` / `GET /v0/drafts/:id/rights-declarations`: the uploader's rights declaration (specification section 10.1): their role (author, licensed distributor or add-on chart author), each use they allow, and for an add-on the main BMS's URL. The Registry records the terms version, the Account, the Publisher and the time; a declaration under terms other than the current ones (`TERMS_VERSION`) is refused. The draft shows its latest declaration and the uses its rights settings turn on that nobody declared.

The draft's states and the generation follow specification section 8. Drafts, uploads and jobs answer 404 to anyone who may not author under the Publisher.

The scan (specification section 5.2):

- The commit starts the scan right after its response; a Cron Trigger every minute picks up queued scans and those whose Worker stopped (a 10-minute lease), and fails a scan after 3 attempts.
- The scan reads every file from staging and computes its SHA-256 on the server. It parses each chart with `@be-music/chart-parser` and computes its MD5, chart fingerprint, encoding, mode and features. It resolves the chart's sounds, BGA and images with the player's rules from `@be-music/chart-model` (`src/scan/analyze.ts`).
- The report goes to staging. `GET /v0/drafts/:id/scan-report` returns the latest scan's, which still describes the files after the settings are edited. A draft with errors goes to NEEDS_FIX, otherwise to SCANNED. A scan of a generation the draft has left is cancelled, not applied.
- `POST /v0/jobs/:id/cancel` and `/retry` stop a scan or a preparation, or run it again.

Preparing and trying (specification sections 3.3, 4 and 5):

- `POST /v0/drafts/:id/prepare` (with `If-Match` and an `Idempotency-Key`) queues the preparation of a SCANNED or READY draft. Its rights settings must all be declared, and browser playback must be on. It runs like the scan: right after the response, then on the Cron sweep. Where the `JOB_WORKFLOW` binding exists, both start a Workflow instance (`src/jobs/workflow.ts`) instead of running in the request's Worker, so a job may run for minutes; the job still keeps its attempts and lease in D1, and renews the lease as it makes progress.
- The preparation copies every file into the artifacts bucket under its SHA-256 (`blobs/<sha256>`); R2 checks the hash on the way in. It writes a manifest v0 (`@be-music/registry-schema`). Without the `derivatives` right the manifest has one profile: `native-original` when the originals may be distributed, otherwise `native-web`, which passes the original assets through (`passthrough-1`). With it, the preparation converts lossless sounds (WAV, FLAC) to Ogg Opus and BMP images to PNG in the conversion Container, and puts a `native-web-opus` profile before a profile without loss (`src/prepare/web-profiles.ts`, specification section 5.3.1). A file is kept as it is when it is under 50 ms, cannot be read, or would not get smaller. It also converts the BGA videos no browser plays (MPEG, AVI, WMV) to VP9 in WebM in the video Container (`src/prepare/web-videos.ts`, specification section 5.3.2), and both web profiles deliver them under the paths the charts name. Each profile bundles the files it delivers. A chart whose sounds did not all resolve is described but left out of the profile. The draft becomes READY, and `GET /v0/drafts/:id/prepared` returns the manifest and a summary.
- When the rights allow delivery to Bemuse, the preparation also writes a Bemuse export beside the manifest (specification section 6), listed as `distributions.bemuse`. It holds the BMS charts in 5K or 7K of the folder with the most of them, unchanged, whose sounds all resolve. Each sound is packed under the name Bemuse looks up first (the `#WAV` name with `.ogg`) into `.bemuse` chunks written one at a time (`@be-music/chart-writer`), with `assets/metadata.json` and `bemuse-song.json`. Ogg sounds are packed as they are; the others are converted to Ogg Vorbis in the conversion Container, which the rights must allow (`derivatives`). The summary lists the charts left out and why, or why there is no export.
- The conversion Container (`container/Dockerfile`) is a prebuilt FFmpeg on a Debian image pinned by digest, run as a non-root user with no network. The FFmpeg is the LGPL build of the 8.1 branch from BtbN/FFmpeg-Builds (no GPL or nonfree components), from a month-end autobuild that the project keeps; the build checks the archive's SHA-256. A `ConverterContainer` Durable Object drives it with `exec` and recipes that are plain argument arrays (`src/convert/recipes.ts`); the bytes travel over RPC, so the container holds no credentials. Each conversion is stored under its recipe and source SHA-256 (`derived/<recipeId>/<sha256>`) as soon as it is made, so a rerun, or another draft with the same file, converts only what is left.
- The video Container is the same image on a larger instance (`standard-2`). A video is too large for RPC and takes minutes, so its `VideoConverterContainer` Durable Object streams the source from R2 into the Container, starts FFmpeg detached and returns; the preparation asks every 5 seconds until FFmpeg has ended, and the call that finds it ended streams the result into R2 (`src/convert/video-container.ts`, `src/convert/video-commands.ts`). The conversion is named by recipe and source, so a preparation that stopped and started again finds it still running.
- `POST /v0/drafts/:id/previews` returns a private preview: a manifest URL signed with `SESSION_SECRET` that expires after an hour, and a Be-Music Play URL that opens it. `/preview/:token/manifest.json` and `/preview/:token/files/:sha256` serve the manifest and the files it lists to anyone who holds the link, without caching, and stop (410) once the draft changes. With a Bemuse export, the preview also serves `/preview/:token/bemuse/…` and returns a `bemuse.ninja` link that opens it.

The author pages (specification section 3.1), rendered on the server with the shared service theme:

- `/` lists the drafts the Account may author and starts a new one under a chosen Publisher (`GET /v0/drafts` gives the same list).
- `/drafts/:id` shows a draft: its upload, the scan's status and results (charts, mode, BPM, encoding, MD5 and issues), its information, its rights and its preparation. It reloads itself every 5 seconds while a scan or preparation runs. Once prepared, it plays the preview in Be-Music Play's embed, framed from `/drafts/:id/preview-embed`, which redirects to the embed with a fresh preview link each time the frame loads; its "Try in Be-Music Play" button opens a fresh preview in the full player.
- The upload is the only script (`client/`, bundled into `src/pages/client.generated.ts` by `build:client`). It takes files, a folder or a drop, and opens a ZIP in the page. It sends each file in parts with retries, can pause, and resumes from what the Registry already holds: after a reload the author picks the same files again, and only the missing parts are sent.
- The forms post back to the page's own paths and run the same operations as the API, with the same Origin check. The rights form sets the draft's rights to exactly the uses it declares.

The scan runs in the Worker or a Workflow; it does not use the Container yet. LRX charts are not scanned yet, and a ZIP over 512 MiB must be extracted first. Previews are not generated yet.

Publishing and releases (specification sections 4.6, 7, 8 and 9.2):

- `POST /v0/drafts/:id/publish` (with `If-Match`, an `Idempotency-Key` and a `visibility` of `public`, `unlisted` or `private`) makes a READY draft a Release. It needs an owner or admin of the Publisher, and the rights declaration must still cover the prepared rights. The prepared manifest gets the Release's ID, revision and time, and its file URLs move onto the Release's own path (`/releases/:releaseId/…`). Publishing checks that every file it lists is in the artifacts bucket and writes the manifest under `releases/<id>/manifest.json`. Then one D1 batch inserts the Release only if the draft is still READY at that generation and the Distribution's next revision is still free; every later statement (the track, charts and their hashes, blobs, the Distribution's latest, the draft, the outbox and the audit) runs only if that row exists.
- A draft created with a `distributionId` of its Publisher publishes the next revision of that Distribution. A chart keeps its ID across revisions by its path, or else by its bytes.
- `POST /v0/releases/:id/yank` takes a Release down: its manifest and files answer 410, and the Distribution has no latest until another Release is published.
- `GET /v0/distributions/:id` shows the latest Release and the history. `GET /v0/distributions/:id/releases/:revision/manifest` serves the immutable manifest with its digest as the ETag. Private Releases are shown to the Publisher's authors only.
- `GET /releases/:releaseId/files/:sha256` and `/releases/:releaseId/bemuse/…` serve a published Release's files: only the blobs its manifest lists, with HEAD, byte ranges (206 and 416), `If-None-Match`, CORS `*` and a 60-second cache, after checking the Release's state on every request. Where `USER_CONTENT_DOMAIN` is set (`.env.cloudflare`), they answer on that registrable domain apart from the services (`USER_CONTENT_ORIGIN`), which answers nothing else, and the Registry's host stops serving them; set it for production. Without it, the Registry's host serves them.
- `GET /v0/charts/resolve?sha256=|md5=|fingerprint=` lists every public Release that delivers a chart, newest first. `GET /v0/tracks?q=&cursor=&limit=` searches public tracks by part of the title, artist or genre (NFKC, any case), with a cursor of publication time and Release ID. `GET /v0/tracks/:id` shows a public track and its charts.
- `POST /v0/reports` files a report about a Release the Account can see; the text goes to R2 and D1 keeps a reference. A rights report needs the reporter's `contact` and holds the Release at once: nothing serves or lists it until a moderator decides (specification section 10.1).

Catalogs, moderation and housekeeping (specification sections 3.6, 6.2, 8 and 10):

- `GET /v0/catalogs/:type/:id?cursor=` serves the native catalog (BMS Library Catalog v0) of an Artist, a Team or a Track: the latest public Release of each of its Distributions, 200 entries a page. `GET /bemuse/index.json`, `/bemuse/artists/:id/index.json` and `/bemuse/teams/:id/index.json` serve Bemuse music server indexes of the Releases with a Bemuse export, each song's `path` being the Release's export. Unlisted, private, held and taken-down Releases are in no catalog.
- Each catalog has a generation in D1 and a snapshot of it in R2. Publishing, taking down, holding and restoring a Release write an outbox event; the outbox, delivered right after the response and on every Cron run, advances the generation of each affected catalog and builds its snapshot. A cursor names its generation: a walk finishes on the snapshot it began on, and once that snapshot is collected the cursor answers 409 `catalog-changed`. Failed events are retried with a doubling wait and set aside after 8 attempts.
- The Accounts listed in `MODERATOR_SUBS` moderate: `GET /v0/admin/reports`, `POST /v0/admin/reports/:id/decision` (`takedown`, or `dismiss`, which lifts a hold) and `POST /v0/admin/releases/:id/takedown`, and the `/admin` page. Anyone else gets 404. Moderators' actions are audited under their Account.
- Every hour the Cron collects R2 objects nothing references, after a grace period: manifests of publications that lost their race (a day), snapshots of older catalog generations (an hour), and preparations that are neither a draft's latest nor a Release's Bemuse export (7 days). Blobs are shared between drafts and Releases and are not collected yet.
- The draft page publishes with the visibility in the registration: sending the registration publishes a prepared draft at once when the track information and rights are unchanged, and otherwise prepares it again and publishes it once that finishes. The page has no separate publish button. It then shows the Release with a link to its manifest and a button that takes it down.

Nothing caches delivery responses on the server, so a takedown applies at once to new requests; clients may reuse a response for up to 60 seconds. Objections and the publication review come later.

Packages and subscriptions (specification sections 3.4, 3.5 and 7):

- `POST /v0/packages` creates a Package under a Publisher, with an empty draft; any member may create one. `GET`/`PATCH /v0/packages/:id/draft` (with `If-Match`) edit its title, description, visibility (`public` or `unlisted`) and ordered entries, each a Release with an optional list of selected charts. An edit is refused (409 `entry-not-allowed`) when the Package may not list an entry.
- A Package lists its owner's public Releases (and unlisted ones in an unlisted Package) and other Publishers' public Releases whose distributor allowed it: `PUT`/`DELETE /v0/releases/:id/package-grants/:packageId` for one Package, or `…/public` for every public Package, and `GET /v0/releases/:id/package-grants`. Only the Release's owners, admins or Artist manage these. Private Releases are in no Package.
- `POST /v0/packages/:id/publish` (with `If-Match`; owners, admins and the Artist) publishes the draft as the next Edition. One D1 batch checks the draft generation, the revision and every entry's permission. An Edition never changes; `GET /v0/packages/:id/editions/:revision` returns it with each entry marked unavailable once its Release is taken down or its permission revoked, and its ETag follows that. `POST /v0/packages/:id/yank` takes the Package down; its Releases stay published.
- `GET /v0/catalogs/package/:id` and `/bemuse/packages/:id/index.json` list the latest Edition's available entries in order. The native catalog carries the Edition as `editionId` and its number as `revision`, and the Bemuse one keeps only the selected charts. Publishing an Edition, taking a Package down, and granting or revoking a permission rebuild them through the outbox, as do changes to the Releases they list. `GET /v0/packages?q=&cursor=` searches public Packages by slug and title, and `GET /v0/packages/:id` returns one.
- `GET /v0/me/subscriptions`, `PUT`/`DELETE /v0/me/subscriptions/:type/:id` keep an Account's subscriptions to Artists, Teams, Tracks and public Packages, each with its catalog URL. Subscribing again returns the same subscription (201 the first time, 200 after); guests cannot subscribe.
- `GET /v0/me/summary` totals the signed-in Account's drafts in progress and to fix, failed jobs, published Releases, Packages, Courses and tables, open reports, and subscriptions with those updated in the last seven days, for the Dashboard's Registry card. Only the Dashboard (the Accounts issuer's origin) may read it from the browser, with credentials ([ADR 0047](../../docs/adr/0047-dashboard-reads-registry-summary.md)).

Pages (specification sections 3.4 and 3.5):

- `/artists`, `/tracks`, `/packages`, `/courses` and `/difficulty-tables` are public lists with a search (`?q=`, and `?cursor=` for the next page), counted against the search rate limit as the API's searches are. They show only what anyone may find: Releases that are published, public and not held, and published public Packages, Courses and tables, of active Publishers. `/artists` lists the Artists with at least one such track. Every page carries a navigation between these lists and the Account's registrations.
- `/packages`, `/courses` and `/difficulty-tables` also hold a signed-in Account's own Packages, Courses and tables below the public list, with the form that creates one; `/tables` leads to `/difficulty-tables`. `/packages/:id/edit` edits the details, adds the Publisher's own releases or any release by ID, orders and removes entries, publishes an Edition and takes the Package down. It plays the draft's entries in Be-Music Play's embed: the frame loads `/packages/:id/preview-embed`, which signs an hour's link to `/preview/packages/:token/catalog.json`, a catalog of the entries the next Edition would list, and redirects to the embed with it; the link stops (410) once the draft changes. It also starts a registration for the Package (`POST /packages/:id/drafts`, or `packageId` in `POST /v0/drafts`) under the Package's owner, for a work whose author does not use the Registry, and lists those in progress. The draft page links back to the Package, and publishing adds the release to the end of the Package's draft entries when the Package may list it.
- `/artists/:slug`, `/teams/:slug` and `/packages/:slug` are public pages: what the subject publishes now, a "Try" link per track that opens its Release in Be-Music Play (`https://play…/?release=<manifest URL>`), its catalog URLs (a Package's page also embeds every entry in Be-Music Play's embed, `https://play…/embed/?catalog=<catalog URL>`, with the iframe code to copy), and an "Add to Be-Music Play" link to `https://play…/library/add?type=…&id=…`. That link only opens the player's confirmation, which asks a visitor to sign in; a signed-in Account that follows the subject already sees so on the page. An Artist's page also shows its bio and links, and `/artists/:id` leads to it.
- `/artists/:slug/tracks/:trackId` (`/teams/:slug/tracks/:trackId` for a team's track) is a track's page: its charts with their mode, level, BPM, file and MD5, a button that tries it and one that adds it to the library. `/tracks/:id` leads there and stays the same when the Publisher's handle changes; `/artists/:slug/tracks` leads to the Artist's page, which lists its tracks.
- A published release's draft page lets its owners allow or stop every public Package listing it.

The player reaches an Account's subscriptions through the Scoreboard: the `RegistryLibrary` entrypoint (`src/library/entrypoint.ts`) offers the same subscription operations over a service binding, for the Account the Scoreboard has signed in. Accounts issues tokens for the Scoreboard only, so the player never calls the Registry API with the Account.

Courses and dan certifications (specification sections 3.7 and 7):

- `POST /v0/courses` creates a Course (`grade`, `expert` or `nonstop`) under a Publisher with an empty draft. `GET`/`PATCH /v0/courses/:id/draft` (with `If-Match`) edit its name, visibility, stages (each an MD5 and/or SHA-256 with a title), constraints, trophies, key mode and NONSTOP connections. Members edit; owners, admins and the Artist publish and take down, as for Packages.
- `POST /v0/courses/:id/publish` finds every stage's chart fingerprint by hash: in the chart revisions of published, non-private Releases and in the chart files identified for Courses and tables, then in the Scoreboard's file-hash aliases through the `SCOREBOARD` binding (its `ScoreboardCharts` entrypoint). A stage whose chart is not found, or whose hashes name different charts, keeps the Course a draft (409 `chart-not-found`), as does a dan certification without a lane-option constraint (409 `invalid-course`). Each publication is an immutable revision with the Scoreboard's course fingerprint (`bmcourse0:…`); a NONSTOP course also reports the fingerprint under the LR2 placement.
- `GET /v0/courses?q=&fingerprint=&cursor=` searches public Courses by slug and name, or by course fingerprint; `GET /v0/courses/:id` returns one. `GET /v0/courses/:id/export?format=lr2crs|beatoraja` writes the latest revision as Be-Music Play reads it back. LR2 needs every stage's MD5, and beatoraja has no NONSTOP course. `POST /v0/courses/:id/yank` takes the Course down.
- `POST /v0/chart-identities` takes chart files (multipart `files`, up to 32) the Registry does not host, and returns and records each one's SHA-256, MD5, chart fingerprint, title and artist; it keeps neither the files nor anything else of them, and refuses the whole request (422) when a file is not a chart it reads.
- `/courses` lists the public Courses, and the Account's own with the form that creates one, `/courses/:id/edit` edits and publishes one, adds stages from chart files, and shows what kept it a draft, and `/courses/:slug` is its public page with its stages, fingerprints, exports and an "Add to Be-Music Play" link.

Difficulty tables (specification sections 3.7 and 7):

- `POST /v0/tables` creates a table with a name and symbol under a Publisher. `GET`/`PATCH /v0/tables/:id/draft` (with `If-Match`) edit its name, symbol, visibility, level order, the published Courses its header lists, and its charts, replaced whole (at most 2,000). Each chart has a level and an MD5, optionally a SHA-256, title, artist, HTTPS source and add-on URLs, a comment, and the ID of a Registry Release delivering it. A Release must be published and public, and must deliver a chart with those hashes. Charts get the chart fingerprint the Registry or the Scoreboard knows them by. Team members edit; owners, admins and the Artist publish.
- `POST /v0/tables/:id/publish` writes the revision's `header.json` and `data.json` to R2 and records the revision. A Release's chart links its Track page unless it has a URL. `/tables/{slug}/` serves the latest revision anonymously with CORS: an HTML page with `<meta name="bmstable" content="header.json">` that lists the charts by level and links "Add to Be-Music Play", `header.json` (`name`, `symbol`, `data_url`, `level_order`, `course`) and `data.json`. A chart whose Release is taken down, held, unlisted or made private leaves the served data at once, and the next publication refuses it. `GET /v0/courses/:id` and `GET /v0/tables/:id` answer with CORS `*`, so the player reads a published Course or table without credentials.
- `GET /v0/tables?q=&cursor=` searches public tables, `GET /v0/tables/:id` returns one, `GET /v0/tables/:id/revisions` lists every publication, and `…/revisions/:revision/data.json` returns an earlier one. `POST /v0/tables/:id/yank` takes the table down.
- `/difficulty-tables` lists the public tables, each linking `/tables/{slug}/`, and the Account's own with the form that creates one. `/tables/:id/edit` edits a table, with its charts as tab-separated lines; adds every chart of a Release, or charts from their files, at one level; publishes the table; and shows its revisions.

## Setup

Create the D1 databases (`cf d1 create --name registry --primary-location-hint apac`, and the same for `registry-preview`) and put their IDs in `REGISTRY_D1_PRODUCTION_ID` and `REGISTRY_D1_PREVIEW_ID` (`.env.cloudflare`). Create the R2 buckets `registry-staging`, `registry-artifacts` and their `-preview` counterparts, The Worker needs two secrets: `SESSION_SECRET`, and `MODERATOR_SUBS` with the moderators' Account IDs (comma-separated). A Worker that does not exist yet takes them from a file of `NAME=value` lines on its first deployment (`cf deploy --secrets-file <file>`); afterwards `cf workers secrets update <NAME> --worker <worker> --type secret_text --text <value>` changes one. The Dashboard registers the `registry` OIDC client from `SERVICE_NAMES` (`scripts/cloudflare/env.ts`).

## Local development

```bash
cp .dev.vars.example .dev.vars
pnpm db:migrate:local
pnpm dev
```

`pnpm dev` builds the client and the Worker and serves the Registry at <http://localhost:8788> (`cf dev`), on a local D1, local R2 buckets and local Workflows under `.cloudflare/state`. Delete that directory to start over, then apply the migrations again.

The dev server needs no Accounts. `DEV_ACCOUNT_SUB` in `.dev.vars` signs every request to a loopback host in as that Account, with an Artist named "Local developer", and `MODERATOR_SUBS` makes it a moderator, so `/admin` opens. `cloudflare.config.ts` declares the variable only for `cf dev`: a deployed Worker never has it.

- Preparing a release converts audio in the converter container, so it needs Docker running.
- The hourly cron does not fire by itself. Run it with `curl "http://localhost:8788/cdn-cgi/handler/scheduled"`.
- Published files are served from the Registry's own host, as in a deployment without `REGISTRY_USERCONTENT_HOST`.

## Database

`pnpm db:generate` writes a migration from `src/db/schema.ts`. `pnpm db:migrate:local`, `db:migrate:preview` and `db:migrate:production` apply them.

## Tests

`pnpm test --project @be-music/app-registry` runs the API against a workerd D1 (Miniflare), with a fake Accounts.

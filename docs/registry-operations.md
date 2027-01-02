[日本語版](./registry-operations.ja.md)

# Registry operations

How to deploy, roll back and run the Be-Music Registry (`packages/app-registry`), and what to do when something goes wrong. The [Registry specification](./registry-spec.md) §9 and §10 set the rules these procedures follow; [Services and environments](./services.md) §6 covers the deployment setup all services share.

Commands run from the repository root with `.env.cloudflare` filled in, unless a step says otherwise. Every command that touches the account uses `cf`, run in the package so its `cloudflare.config.ts` pins the account. Wrangler is not used. Commands marked _(unverified)_ follow the tools' documentation but have not been run against the Be-Music account yet; check them on the preview first.

## 1. Before the first deployment

Do this once per environment, preview first. The official instance now runs both: production opened on 2026-12-29 at `registry.be-music.app`, with published files on `usercontent.be-music.app`. The steps remain for a new environment.

1. Create the D1 databases and R2 buckets, and set the secrets (package README, "Setup"): `SESSION_SECRET` and `MODERATOR_SUBS` for each Worker, and `VAPID_KEY` for pushes ([Services §8](./services.md#8-notifications)).
2. Turn off `r2.dev` and any public custom domain on `registry-staging*` and `registry-artifacts*`. Only the Worker reads them (spec §9.1).
3. Apply the migrations: `pnpm --filter @be-music/app-registry run db:migrate:preview`.
4. Deploy the Dashboard first: the Registry binds its Accounts, and the Dashboard registers the `registry` OIDC client. Then deploy the Registry: `pnpm --filter @be-music/app-registry run deploy:preview`. The first deployment of a Worker also takes the secrets: add `--secrets-file <file>`, and delete the file afterwards. The rate limiter namespaces (`2101` to `2106` on preview, `1101` to `1106` in production) must be unused in the account.
5. Deploy the Scoreboard after the Registry. The Scoreboard binds the Registry's `RegistryLibrary`, and the Registry binds the Scoreboard's `ScoreboardCharts`. If Cloudflare refuses a binding to an entrypoint that is not deployed yet, deploy the Registry, then the Scoreboard, then the Registry again _(unverified)_.
6. Run the smoke checks (§2.3).
7. From then on the Deploy workflow (`.github/workflows/deploy.yml`) migrates and deploys the Registry on every push to `devel` and `main`, between the Dashboard and the Scoreboard. Give it the secrets `REGISTRY_D1_PREVIEW_ID` and `REGISTRY_D1_PRODUCTION_ID`, the variable `USER_CONTENT_DOMAIN` if published files have a host of their own, and an API token that can also edit Workers R2 Storage and Workers Containers. Workflows have no permission of their own: the token deploys them with the permission to edit Workers scripts. Finish steps 1 to 6 for an environment before the first push that reaches it: the workflow fails without the database, and the Scoreboard's deploy needs the Registry's Worker.

## 2. Deploying

### 2.1 Order

```mermaid
flowchart LR
  pr["PR to devel"] --> migrate["migrate preview D1"]
  migrate --> deploy["deploy registry-preview"]
  deploy --> smoke["smoke checks"]
  smoke --> main["devel → main"]
  main --> migrateProd["migrate production D1"]
  migrateProd --> deployProd["deploy registry"]
  deployProd --> smokeProd["smoke checks"]
```

- **Migrations run before the deploy and cannot be rolled back.** Every migration must work with the code that is still running: add first, switch the code, remove later (expand → switch → contract), as for the Scoreboard ([scoreboard.md](./scoreboard.md) §2.1). CI refuses one that takes away what the running code uses ([versioning.md](./versioning.md#6-services) §6).
- **A Container image change** (`container/Dockerfile`): a change of FFmpeg changes `FFMPEG_TOOLCHAIN` in `src/convert/recipes.ts`; one of Node or of a bundled command's dependencies changes `SOUND_FONT_TOOLCHAIN` or `PREVIEW_TOOLCHAIN`; a new base image digest changes none of them. Deploy it to preview and convert a fixture before production. Conversions of the old toolchain stay valid and are reused, and drafts prepared with it keep their manifests; if the new image makes files that must replace them, give the recipe a new ID ([Versioning](./versioning.md#6-services)). `recipes.test.ts` fails until the toolchains name what the Dockerfile installs and the recipes' new digests are recorded. Under the Durable Object scheduling policy (§2.4) a running Container is replaced only when one of these toolchains changes; any other change to the image reaches it after it has stopped, which takes 5 minutes without work, or 20 for the video Container.
- **A change to replay or fingerprint semantics** follows [ADR 0019](./adr/0019-source-qualified-option-values.md); published manifests are never rewritten. Once the new fingerprints are deployed, compute the stored ones again (§5.3).

### 2.2 Before deploying production

- The preview deploy of the same commit passed the smoke checks.
- No Registry job is running a long conversion you would cut short: the admin page shows the intake, and `select count(*) from jobs where state = 'running'` counts the running jobs. In our test a deploy did not stop a running Workflow: a job should finish on the code it started with, so old code can run for minutes after the deploy (spec §5.4). A deploy replaces a running Container, and cuts its conversion short, only when it changes a toolchain; the deploy that switches production (§2.4, step 3) may also replace the old ones. A job that stops runs again (§6.1), and a preparation then converts only what is left.

### 2.3 Smoke checks

Run against the environment just deployed (`$REGISTRY` is its origin, `$FILES` its `USER_CONTENT_ORIGIN`). On preview, Cloudflare Access lets only `/v0/*`, `/preview/*`, `/bemuse/*` and `/tables/*` of the Registry through ([services.md](./services.md) §2.1), so check `/` in a browser signed in to Access:

| Check                                                  | Expect                                                                 |
| ------------------------------------------------------ | ---------------------------------------------------------------------- |
| `curl -sI $REGISTRY/`                                  | 200, `content-security-policy` present                                 |
| `curl -s $REGISTRY/v0/tracks?q=test`                   | 200 JSON                                                               |
| `curl -s $REGISTRY/bemuse/index.json`                  | 200 JSON with `songs`, CORS `*`                                        |
| `curl -sI $FILES/releases/<release id>/files/<sha256>` | 200 for a published file, `x-content-type-options: nosniff`, no cookie |
| Sign in on `$REGISTRY`, open the drafts page           | the Artist and the drafts list                                         |
| Admin page as a moderator                              | the reports, and "Open" under "Uploads"                                |
| A fixture through upload → scan → prepare → try        | READY, and the preview plays                                           |

While the intake is paused (§4), the admin page shows the pause and its reason instead, and the fixture cannot be uploaded.

### 2.4 Moving the Containers to the Durable Object scheduling policy

Cloudflare has deprecated the default [scheduling policy](https://developers.cloudflare.com/containers/configuration/scheduling-policy/) that `registry-converter` and `registry-video-converter` were created with. It has given no end date. An application cannot change its policy, so two new applications replace them, each with a Durable Object class of its own:

| Default policy                                        | Durable Object policy                                     |
| ----------------------------------------------------- | --------------------------------------------------------- |
| `registry-converter`, `ConverterContainer`            | `registry-converter-object`, `ConverterObject`            |
| `registry-video-converter`, `VideoConverterContainer` | `registry-video-converter-object`, `VideoConverterObject` |

The preview's applications end in `-preview`. Do not add `schedulingPolicy` to an old entry: the deploy fails after the new Worker is live.

1. **Both side by side.** Every environment has all four applications. `objectScheduling` in `cloudflare.config.ts` selects the set that converts; the other set converts nothing.
2. **Check the preview.** Prepare a draft with WAV sounds, a BMP image, an MPEG video and no `#PREVIEW`, and one with a SoundFont. Both must become READY and play. Then deploy again and prepare another draft. On 2026-12-29 one draft with all of these became READY in 20 seconds and played with its sounds, image and video. Not checked: a new conversion in a Container that was running before a deployment.
3. **Switch production** (now). `objectScheduling` is `true` for every environment. Step 1 had not reached production before, so its next deployment creates the new applications and switches to them at once, as the preview's did. Deploy it while the intake is paused (§4) and no job is running. A job that is running stays with the old Containers, as its Workflow keeps the version it started with (spec §5.4), but the same deployment may replace those; the job then runs again (§6.1). Afterwards prepare a draft in production as in step 2, and check that the new applications ran it:

   ```bash
   pnpm --filter @be-music/app-registry exec cf containers applications instances list --application-id <application-id>
   ```

4. **Remove the old set** once nothing has used it for a few days: delete the old classes from the code and their applications from `containers`, and replace their entries in `exports` with [`deleted` tombstones](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/). The classes store nothing, so no data is lost. The deploy leaves the applications in the account; delete each by its ID _(unverified)_:

   ```bash
   pnpm --filter @be-music/app-registry exec cf containers applications list
   ```

   ```bash
   pnpm --filter @be-music/app-registry exec cf containers applications delete <application-id>
   ```

**Rolling back** the switch: set `objectScheduling` to `preview || dev` to return production alone, or to `false` to return every environment, and deploy. This works until step 4. Finished conversions are kept in R2 under their recipe and source, whichever Container made them, so a job that runs again converts only what is left. Keep the new classes in `exports`: a deploy that drops a class without a tombstone is refused.

## 3. Rolling back

Roll back the Worker, not the data.

1. List the versions and roll back to the last good one _(unverified)_. Cloudflare [refuses a version](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/) from before a deployment that created or deleted a Durable Object class, such as steps 1 and 4 of §2.4. Past such a deployment, revert the faulty change in the repository, keep the classes, and deploy:

   ```bash
   pnpm --filter @be-music/app-registry exec cf workers versions list --worker registry
   ```

   ```bash
   pnpm --filter @be-music/app-registry exec cf workers deployments create --worker registry --strategy percentage --versions '[{"version_id":"<version-id>","percentage":100}]'
   ```

2. Migrations stay applied. The previous code must run on the new schema, which the expand → switch → contract rule guarantees. If a migration itself is wrong, write a new migration that fixes it.
3. Restoring D1 to a point in time is the last resort: it loses every write after that point, including publications and takedowns. Pause the intake (§4) first, and record what was lost. The database ID is `REGISTRY_D1_PRODUCTION_ID` (or `REGISTRY_D1_PREVIEW_ID`) _(unverified)_:

   ```bash
   pnpm --filter @be-music/app-registry exec cf d1 time-travel restore <database-id> --timestamp <RFC 3339 time>
   ```

4. R2 objects are not rolled back. Blobs are content-addressed and kept while anything refers to them; the garbage collection only removes what no row refers to, after a grace period.

## 4. Pausing the intake

Pausing refuses new uploads, scans, preparations and job retries and starts no queued job. Running jobs finish; reading, publishing and taking down go on. Pause first whenever costs or the conversion Container misbehave, then investigate.

- **Admin page**: "Moderation" in the account menu (`/admin`) → Uploads → "Pause uploads…" → give a reason (authors see it when they are refused) → "Pause uploads". "Resume uploads…" opens it again.
- **API**: `PUT /v0/admin/intake` with `{"paused": true, "reason": "…"}`, as a moderator.

Both are audited (`intake.pause`, `intake.resume`), and the setting takes effect at once, with no deploy.

Production opened with its intake paused. Resume it only once the terms and the privacy policy have been reviewed (spec §10.1).

## 5. Limits

| Limit                             | Value                                                                              | Where                                                                            |
| --------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Upload sessions                   | 300 a minute per Account                                                           | `UPLOAD_LIMITER` in `cloudflare.config.ts`                                       |
| Publications (all kinds)          | 10 a minute per Account                                                            | `PUBLISH_LIMITER`                                                                |
| Reports                           | 5 a minute per Account or address                                                  | `REPORT_LIMITER`                                                                 |
| Searches and chart resolution     | 120 a minute per Account or address                                                | `SEARCH_LIMITER`                                                                 |
| New drafts                        | 30 a minute per Account                                                            | `DRAFT_LIMITER`                                                                  |
| New drafts                        | 100 a day per Account, or its own limit (§5.4)                                     | `DRAFT_QUOTA` in `src/drafts/quotas.ts`                                          |
| Job retries                       | 10 a minute per Account                                                            | `RETRY_LIMITER`                                                                  |
| Preparations at a time            | 4 in all and 2 per Publisher, retries included                                     | `PREPARES_IN_TOTAL`, `PREPARES_PER_PUBLISHER` in `cloudflare.config.ts`          |
| Files, sizes and charts per draft | spec §9.3                                                                          | `UPLOAD_LIMITS`, `src/scan/analyze.ts`                                           |
| Unfinished uploads                | aborted 24 hours after they open                                                   | `abortExpiredUploads`, hourly                                                    |
| Staged files                      | deleted once the draft is published or taken down, or left 7 days idle (spec §9.3) | `discardStaleStaging`, hourly                                                    |
| Idempotency keys                  | deleted 24 hours after the request                                                 | `purgeExpiredIdempotencyKeys`, hourly                                            |
| Front page counts                 | counted again once 5 minutes old, after the page that showed them                  | `COUNTS_MAX_AGE_MS` in `src/browse/counts.ts`; also hourly                       |
| Query planner statistics          | measured again when a table grows about tenfold                                    | `refreshStatistics`, hourly                                                      |
| Conversion Containers             | 16 instances, and 2 for videos, SoundFonts and previews                            | `CONVERTER_INSTANCES`, `VIDEO_CONVERTER_INSTANCES` in `src/convert/converter.ts` |

Cloudflare counts rate limits per location, so a limit is approximate. A 429 answers `rate-limited`; a refused preparation or retry answers `too-many-jobs`, and a draft over the daily quota `draft-quota`. The quota counts the drafts an Account started in the last 24 hours, deleted ones included. Changing a rate limit or the Container count takes a deploy.

A submitted registration that waits for a preparation slot starts as soon as one is free: when a preparation ends, the Registry gives the free slots round the Publishers, each Publisher's oldest waiting registration first and the Publishers with the fewest preparations under way before the others, so one Publisher's batch does not hold back the rest. The Cron sweep does the same every minute.

### 5.1 Estimating reclaimable storage

Sign in as a moderator and open `/v0/admin/gc/report` on the Registry. Each manual request reads manifests and ZIP indexes, lists `archives/` once and lists `blobs/` twice. It does not invoke scheduled cleanup.

The response always has `dryRun: true`. Both `blobs` and `archives` give object counts (`objects`) and stored R2 body sizes (`bytes`) for each category. A reference with an empty body counts as zero bytes.

| Category     | Meaning                                             |
| ------------ | --------------------------------------------------- |
| `referenced` | Used directly or indirectly by a release or draft   |
| `recent`     | Unreferenced and written within the last seven days |
| `candidates` | Unreferenced and written more than seven days ago   |
| `unknown`    | Unrecognized key format, excluded from candidates   |

`startedAt` and `cutoff` are Unix timestamps in milliseconds. The cutoff uses the object's upload time. The report cannot tell when the last reference disappeared. Never use the estimate to authorize deletion.

For `409 invalid-state`, first check whether a manifest or a ZIP index of another version is stored: the report cannot read it and stops until it is written again. Otherwise retry after the running jobs finish, during a quiet period. For `409 artifact-missing`, investigate missing references and storage objects. The report stops with `503` above 100,000 marked hashes. Failed requests return no partial counts.

### 5.2 Migrating existing data

Sign in to the target Registry as a moderator and run these dry runs in the browser console. Each request repeats the full inventory in §5.1 and verifies one ZIP or up to 500 files. Run pages serially to limit R2 traffic.

```js
async function migrateStorage(kind, apply = false, after) {
  let objects = 0;
  let bytesSaved = 0;
  do {
    const response = await fetch('/v0/admin/storage/migrate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, apply, after }),
    });
    if (!response.ok) throw new Error(await response.text());
    const page = await response.json();
    objects += page.objects;
    bytesSaved += page.bytesSaved;
    after = page.next;
    console.log({ kind, objects, bytesSaved, after });
  } while (after);
}
await migrateStorage('archives');
await migrateStorage('files');
```

`objects` counts verified objects. `bytesSaved` measures the reduction in R2 body bytes after subtracting new indexes. During a dry run this is a projection. The migration preserves ZIPs also used as ordinary files and keeps backing bundles whole.

1. Record the §5.1 totals. Let the running jobs finish and pause intake (§4). Avoid publishing, concurrent migrations and direct R2 writes throughout the window.
2. Applying deletes each old ZIP after storing and checking its index. It replaces each standalone copy with a range reference only if the verified ETag still matches. To apply, run `await migrateStorage('archives', true)` followed by `await migrateStorage('files', true)`.
3. On error, investigate and resume with the last successful page's `after` as the third argument. Partial writes persist. Restarting from the beginning skips completed objects.
4. Repeat both dry runs, compare the §5.1 totals and check SHA-256 and range downloads for representative ZIPs before resuming intake.

### 5.3 Computing fingerprints again

When a deploy changes what a chart fingerprint covers, the stored ones keep the old value until a moderator has them computed again. Until then, looking up a chart by its new fingerprint does not find it. The last such change is the one of the bmson charts ([ADR 0077](./adr/0077-bmson-judge-rank-in-fingerprints.md)).

Sign in to the target Registry as a moderator and run these dry runs in the browser console. Each request reads the chart files of one Release, or the stages of up to 50 Courses. `format` limits the Releases to the charts of one format; leave it out when the change reaches them all.

```js
async function recomputeFingerprints(kind, { format, apply = false, after } = {}) {
  let changed = 0;
  do {
    const response = await fetch('/v0/admin/fingerprints/recompute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, format, apply, after }),
    });
    if (!response.ok) throw new Error(await response.text());
    const page = await response.json();
    changed += page.changed.length;
    for (const problem of page.problems ?? []) console.warn(page.releaseId, problem);
    for (const course of page.unresolved ?? []) console.warn(course);
    after = page.next;
    console.log({ kind, changed, after });
  } while (after);
}
await recomputeFingerprints('releases', { format: 'bmson' });
await recomputeFingerprints('courses');
```

1. Apply the Releases first with `await recomputeFingerprints('releases', { format: 'bmson', apply: true })`. This updates the charts' rows and the catalogs, and stores a copy of each manifest with the new fingerprints. The published manifest stays as it is under its own URL (spec §4.6).
2. Then apply the Courses with `await recomputeFingerprints('courses', { apply: true })`. They take the fingerprints of their stages from the Releases, so a dry run made before step 1 finds nothing to change. The latest revision keeps its number and gets a new course fingerprint, under which its ranking starts empty.
3. Look into what the console warns about. A `problem` names a chart file that is missing or cannot be read, or a manifest of another version; that part keeps the old fingerprint. `unresolved` lists the stages, counted from 1, whose chart file has to be identified again, and leaves their Course unchanged.
4. Repeat both dry runs. They should report no change.

The Registry keeps no file of a chart identified only for Courses and tables, so it cannot compute that fingerprint. The migration that comes with the change marks such charts as outdated, and no lookup finds them until someone chooses the file again on the edit page of a Course or a table. Then repeat step 2.

The intake can stay open, and stopping halfway does no harm: every page is complete in itself, and running it again skips what is done. A draft scanned before the deploy still carries the old fingerprints when it is published, so repeat the steps once such drafts are out.

### 5.4 Giving an Account its own daily limit

Someone who registers many tracks at once, such as an agent for several artists, can have another daily limit or none. It applies from their next draft, with no deploy.

- **Admin page**: "Moderation" in the account menu (`/admin`) → Registration limits → "Set a user’s limit…" → choose the user, and a number or "No limit". "Change…" on a listed user edits the limit or returns the user to the standard one.
- **API**: as a moderator, `PUT /v0/admin/draft-quotas/:accountSub` with `{"limit": 500}`, or `{"limit": null}` for no limit. `DELETE` returns the Account to the default, and `GET /v0/admin/draft-quotas` lists the Accounts with their own limit and the drafts each started in the last 24 hours.

The limits are in the `draft_quotas` table; an Account without a row has `DRAFT_QUOTA`. Changes are audited (`draft-quota.set`, `draft-quota.reset`). The other limits in the table above, such as 30 new drafts a minute, still apply to an Account with no daily limit.

## 6. Incidents

Start every incident by writing down when it began, what users see and what you changed. Never log secrets, signed URLs, personal data or the contents of originals (spec §10).

### 6.1 Costs rise or conversions run away

1. Pause the intake (§4).
2. Look at the jobs: `select kind, state, count(*) from jobs group by 1, 2`, and at Workers analytics for the Container and the Workflow.
3. A job that keeps failing stops after `MAX_JOB_ATTEMPTS` (3). A passing failure (a deployment, an overloaded D1, no Container) puts the job off for up to about a day instead: `select id, kind, deferrals, retry_at from jobs where retry_at is not null`. A job running past its lease (10 minutes without a heartbeat) is claimed again by the next sweep; if one draft loops, cancel its job from the draft page as its author, or set it `cancelled` in D1 and note why.
4. Resume the intake once the cause is fixed and deployed.

### 6.2 A release must come down now

A report does not stop the release: it stays public until a moderator decides, so read new reports promptly. From the report on the admin page, a moderator holds the release while the review goes on, or takes it down; for one nobody reported, call `POST /v0/admin/releases/:id/takedown` with a reason. **Open Studio** on the report shows the Publisher's other works, drafts and private ones included, and the ID of each release. The Registry stops serving the release at once, though a client may reuse a response it already has for up to 60 seconds, and the outbox removes it from catalogs. Copies clients already downloaded cannot be recalled (spec §10.1).

While a release is on hold, its distribution takes no new revision and nobody publishes the same chart file (spec §10.1), so do not leave it on hold: dismissing the report lifts the hold, unless the release is also held over another open report. A registration that waits for the decision is published within a minute of a dismissal, or once the intake resumes. After a takedown the same files can be registered again, because the review for that is not built; watch for it and take the new release down too.

The hold covers the reported release alone. Other revisions of the distribution, and other publishers' releases, that already contain the same chart file stay available. List them, and take down those that infringe as well:

```sql
select distinct r.id, r.distribution_id, r.revision, r.visibility
from releases held
  join release_charts hc on hc.release_id = held.id
  join chart_revisions hcr on hcr.id = hc.chart_revision_id
  join chart_revisions cr on cr.sha256 = hcr.sha256
  join release_charts rc on rc.chart_revision_id = cr.id
  join releases r on r.id = rc.release_id
where held.id = '<release ID>' and r.id <> held.id and r.state = 'published';
```

If the catalogs still list it a few minutes later, check the outbox: `select id, event_type, attempts, status from outbox where status != 'done' order by created_at`. An event `failed` after 8 attempts waits for an operator: fix the cause, then set it back to `pending` with `attempts = 0`.

### 6.3 Malware or a domain warning

1. Take the release down (§6.2) and pause the intake if more uploads may follow.
2. Check Google Search Console (or the service that warned) for the affected host, `usercontent.be-music.app` or the Registry's.
3. Request a review once nothing harmful is served.

### 6.4 A secret leaked

- **`SESSION_SECRET`**: set a new one with `cf workers secrets update SESSION_SECRET --worker registry --type secret_text --text "$(openssl rand -base64 32)"` _(unverified)_. The shell makes the value in place, so it reaches neither the screen nor the shell history. Every Registry session ends; authors sign in again. Preview links signed with it stop working.
- **`VAPID_KEY`**: make and store a new one ([Services §8](./services.md#8-notifications)). Every push subscription ends, and people turn pushes on again.
- **OIDC or Accounts secrets**: follow the Dashboard's procedure; the Registry needs no change.
- **A moderator's account**: remove its `sub` from `MODERATOR_SUBS`, then check `audit_events` for what it did.

### 6.5 The Registry is down

The player keeps the releases it loaded and skips catalogs it cannot read. The Dashboard shows the Registry card without figures ([ADR 0047](./adr/0047-dashboard-reads-registry-summary.md)). Check the Issues of the `registry` Worker ([services.md, section 7](./services.md#7-monitoring)) and D1 for its status, roll back if a deploy caused it (§3), and say what happened in the service status channel.

## 7. Not measured yet

Production readiness (spec §12 step 7) also needs work that cannot be done from the repository alone. Do it on the preview with licensed fixtures before opening uploads to everyone, and record the results here.

| Work                                                                          | Status   |
| ----------------------------------------------------------------------------- | -------- |
| Load: uploads, catalogs and delivery at expected peaks                        | Not done |
| Cost: Container time and R2 storage per release, budget alerts in the account | Not done |
| Container disk and instance type against the largest real packages            | Not done |
| Cross-browser: upload, try and play in Chrome, Firefox and Safari             | Not done |
| E2E: catalogs and releases played on the real Bemuse (AC-09, AC-27, AC-35)    | Not done |
| Malware scanning of original archives (spec §10, SHOULD)                      | Not done |

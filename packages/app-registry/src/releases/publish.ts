import { readStoredManifest } from '../prepare/stored-manifest.ts';
import { blobSize } from '../storage/blob-read.ts';
import { namespaceRelays, relayedStore } from '../storage/relay.ts';
import {
  computeManifestDigest,
  isHTTPSOrigin,
  validateBMSReleaseManifest,
  type BMSReleaseManifestV0,
} from '@be-music/registry-schema';
import { eq } from 'drizzle-orm';
import { runWithConcurrency } from '@be-music/shared-utils/core';
import * as v from 'valibot';
import { catalogChartsOf } from '../catalogs/chart-summaries.ts';
import { auditRecord } from '../audit.ts';
import { outboxRecord, outboxStatement } from '../catalogs/events.ts';
import { entryAllowed, MAX_PACKAGE_ENTRIES } from '../packages/rules.ts';
import { newId, type Actor, type AppContext, type RegistryData } from '../context.ts';
import { noticeStatement, type Notice } from '@be-music/service-notifications';
import { registrationNotice } from '../notifications/notices.ts';
import { ChangeRecord, changeStatements, NextChange, runChange, type Change } from '../db/change.ts';
import type { Cell, Row } from '../db/rows.ts';
import {
  DEFAULT_ADD_ON_POLICY,
  distributions,
  RELEASE_VISIBILITIES,
  releases,
  type ReleaseVisibility,
} from '../db/schema.ts';
import { ADD_ON_MAY_PUBLISH, addOnBaseForRelease } from '../drafts/add-ons.ts';
import { mayPublishFor, publisherAllows } from '../drafts/access.ts';
import { checkDraftPackage, type DraftConfig, generationMismatch, loadDraftFor } from '../drafts/drafts.ts';
import { latestRightsDeclaration, missingRightsUses } from '../drafts/rights-model.ts';
import type { Env } from '../env.ts';
import { notFound, Problem } from '../http/problem.ts';
import { bemuseExportPrefix } from '../prepare/bemuse-run.ts';
import { R2_CONCURRENCY } from '../jobs/runner.ts';
import { blobKey } from '../prepare/run.ts';
import { archiveSizeOf, readArchiveIndex } from '../prepare/archive-run.ts';
import { isArchiveRole } from './archive-rights.ts';
import { filesModifiedAtOf, filesModifiedAtSQL } from './files-modified.ts';
import { latestPrepareJob } from '../prepare/start.ts';
import { matchCarriedCharts, type ReleasedChart } from './carried-charts.ts';
import { holdsOn, requireNoHold } from './holds.ts';
import { releaseManifestKey, releaseManifestPath } from './manifest-path.ts';
import { releaseBlobsOf, stampReleaseManifest, trackSearchText } from './stamp.ts';
import { releaseBlobRows, releaseChartRows } from './release-rows.ts';
import { trackNameStatements } from './track-names.ts';

export const publishSchema = v.strictObject({ visibility: v.picklist(RELEASE_VISIBILITIES) });

/** The HTTPS origin the Delivery Worker answers on, or `''` where the Registry's own host serves the files. */
export function contentOriginOf(env: Env): string {
  const origin = env.USER_CONTENT_ORIGIN;
  return origin !== undefined && isHTTPSOrigin(origin) ? origin : '';
}

const registryOrigin = (c: AppContext) => c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin;

/** The URL of a Release's immutable manifest (docs/registry-spec.md section 4.6). */
export const releaseManifestURL = (
  c: AppContext,
  distributionId: string,
  revision: number,
  metadataDigest?: string | null,
) => `${registryOrigin(c)}${releaseManifestPath(distributionId, revision, metadataDigest)}`;

export interface ReleaseView {
  id: string;
  distributionId: string;
  revision: number;
  state: 'published' | 'yanked';
  visibility: ReleaseVisibility;
  manifestURL: string;
  manifestDigest: string;
  publishedAt: string;
  /** When its chart files last changed, which for an older work is long before its publication here. */
  filesModifiedAt: string | null;
  yankedAt: string | null;
  /** Whether a moderator holds the Release for review: nothing serves or lists it meanwhile. */
  held: boolean;
}

type ReleaseRow = typeof releases.$inferSelect;

export function releaseView(c: AppContext, row: ReleaseRow): ReleaseView {
  return {
    id: row.id,
    distributionId: row.distributionId,
    revision: row.revision,
    state: row.state,
    visibility: row.visibility,
    manifestURL: releaseManifestURL(c, row.distributionId, row.revision, row.metadataManifestDigest),
    manifestDigest: row.metadataManifestDigest ?? row.manifestDigest,
    publishedAt: new Date(row.publishedAt).toISOString(),
    filesModifiedAt: filesModifiedAtOf(row.filesModifiedAt),
    yankedAt: row.yankedAt === null ? null : new Date(row.yankedAt).toISOString(),
    held: row.heldAt !== null,
  };
}

/** The Release a draft became, if it was published. */
export async function releaseOfDraft(c: AppContext, draftId: string): Promise<ReleaseView | null> {
  const row = await c.get('db').query.releases.findFirst({ where: eq(releases.draftId, draftId) });
  return row === undefined ? null : releaseView(c, row);
}

/** The charts of a distribution's Releases, the latest Release's first. */
async function releasedCharts(c: RegistryData, distributionId: string): Promise<ReleasedChart[]> {
  const rows = await c.env.DB.prepare(
    `select rc.source_path as sourcePath, cr.sha256 as sha256, cr.chart_id as chartId
     from release_charts rc join chart_revisions cr on cr.id = rc.chart_revision_id
       join releases r on r.id = rc.release_id
     where r.distribution_id = ? order by r.revision desc, rc.source_path`,
  )
    .bind(distributionId)
    .all<
      Row<'chart_revisions', 'sha256'> & {
        sourcePath: Cell<'release_charts', 'source_path'>;
        chartId: Cell<'chart_revisions', 'chart_id'>;
      }
    >();
  return rows.results;
}

/** The prepared manifest of a READY draft at `generation`, and the preparation that wrote it. */
async function preparedRelease(c: RegistryData, draftId: string, generation: number) {
  const job = await latestPrepareJob(c, draftId, generation);
  const object = job?.reportKey == null ? null : await c.env.ARTIFACTS?.get(job.reportKey);
  if (job === undefined || object === null || object === undefined) {
    throw new Problem(409, 'invalid-state', 'Prepare the draft before publishing it.');
  }
  return { job, prepared: await readStoredManifest(object) };
}

/**
 * Checks that every object the Release names is in the artifacts bucket, with the size the manifest says:
 * `R2_CONCURRENCY` at a time, or in batches over the relays (`src/storage/relay.ts`), as a Release of a thousand
 * files names a thousand blobs.
 */
async function requireArtifacts(c: RegistryData, manifest: BMSReleaseManifestV0, bemusePrefix: string | null) {
  const bucket = c.env.ARTIFACTS!;
  const blobs = releaseBlobsOf(manifest);
  const indexes = new Set<string>();
  const sizes = new Map<string, number>();
  for (const blob of blobs) {
    if (isArchiveRole(blob.role)) {
      const index = await readArchiveIndex(bucket, blob.sha256);
      if (index !== null) {
        if (archiveSizeOf(index) !== blob.size)
          throw new Problem(409, 'artifact-missing', 'The ZIP index has changed; prepare the draft again.');
        indexes.add(blob.sha256);
        // A compact ZIP may need a converted file that the profile lists only as a bundle slice.
        for (const entry of index.entries) sizes.set(entry.sha256, entry.size);
        continue;
      }
    }
    sizes.set(blob.sha256, blob.size);
  }
  const song = bemusePrefix === null ? [] : [`${bemusePrefix}bemuse-song.json`];
  const checks: { key: string; size?: number }[] = [
    ...[...sizes].map(([sha256, size]) => ({ key: blobKey(sha256), size })),
    ...song.map((key) => ({ key })),
  ];
  let missing: { key: string } | undefined;
  // Over the relays where they are bound, each of which asks R2 with connections of its own.
  const relay = c.env.BLOB_RELAY === undefined ? undefined : relayedStore(namespaceRelays(c.env.BLOB_RELAY));
  const sizeOf = async (key: string) => (relay === undefined ? blobSize(bucket, key) : relay.size(key));
  await runWithConcurrency(checks, relay === undefined ? R2_CONCURRENCY : checks.length, async (check) => {
    if (missing !== undefined) return;
    const size = await sizeOf(check.key);
    if (size !== null && (check.size === undefined || size === check.size)) return;
    missing ??= check;
  });
  if (missing === undefined) return indexes;
  throw new Problem(
    409,
    'artifact-missing',
    song.includes(missing.key)
      ? 'The Bemuse export is missing; prepare the draft again.'
      : 'A prepared file is missing; prepare the draft again.',
  );
}

/** How a Release is committed when it is not an author's own request. */
export interface CommitOptions {
  /** The registration's own publication: its guards are repeated at the write. */
  automatic?: boolean;
  /**
   * The preparation that stored or found every object of its manifest moments ago, in this run: a Release made of
   * that preparation's manifest is committed without asking R2 for each object again.
   */
  storedByJobId?: string;
}

/** Runs `tasks` at once and returns their results; when several fail, throws the failure of the first in order. */
async function allInOrder<T extends readonly (() => Promise<unknown>)[]>(
  tasks: T,
): Promise<{ [K in keyof T]: Awaited<ReturnType<T[K]>> }> {
  const settled = await Promise.allSettled(tasks.map((task) => task()));
  const failed = settled.find((result) => result.status === 'rejected');
  if (failed !== undefined) throw failed.reason;
  return settled.map((result) => (result as PromiseFulfilledResult<unknown>).value) as {
    [K in keyof T]: Awaited<ReturnType<T[K]>>;
  };
}

/**
 * Publishes a READY draft as a new Release (docs/registry-spec.md section 8). The manifest and every object it names
 * are checked in R2 first; then one D1 batch inserts the Release only if the draft is still READY at the generation
 * the author saw and the Distribution's next revision is still the one chosen, and every later statement runs only if
 * that Release row exists. A lost race leaves a manifest no row points to, for the GC.
 */
export async function publishDraft(
  c: AppContext,
  actor: Actor,
  draftId: string,
  generation: number,
  visibility: ReleaseVisibility,
): Promise<ReleaseView> {
  return releaseView(c, await commitRelease(c, actor, draftId, generation, visibility));
}

export async function commitRelease(
  c: RegistryData,
  actor: Actor,
  draftId: string,
  generation: number,
  visibility: ReleaseVisibility,
  options: CommitOptions = {},
): Promise<ReleaseRow> {
  const automatic = options.automatic === true;
  if (c.env.ARTIFACTS === undefined) throw new Problem(503, 'not-configured', 'Storage is not configured.');
  const { draft, publisher } = await loadDraftFor(c, actor, draftId, 'publish');
  if (draft.generation !== generation) throw generationMismatch();
  if (draft.state !== 'READY') {
    throw new Problem(409, 'invalid-state', `Only a prepared draft can be published, not ${draft.state}.`);
  }
  const db = c.get('db');
  const newDistribution = draft.distributionId === null;
  // What the Release is made of, read at once: each is a round trip to D1 or R2 of its own.
  const [, addOn, { job, prepared }, declaration, existing] = await allInOrder([
    async () => {
      if (automatic && draft.packageId !== null) {
        await checkDraftPackage(c, draft.publisherId, draft.packageId, visibility);
      }
    },
    () => publicationBase(c, draftId, draft.addOnReleaseId),
    () => preparedRelease(c, draftId, generation),
    () => latestRightsDeclaration(c, draftId),
    async () =>
      newDistribution
        ? undefined
        : db.query.distributions.findFirst({ where: eq(distributions.id, draft.distributionId!) }),
  ] as const);
  const missing = missingRightsUses(declaration, prepared.rights);
  if (declaration === null || missing.length > 0) {
    throw new Problem(409, 'rights-undeclared', 'The rights declaration no longer covers this release.');
  }
  const chartFiles = prepared.charts.map((chart) => chart.sha256);
  await requireNoHold(c.env.DB, draft.distributionId, chartFiles);

  let distributionId = prepared.distributionId;
  let trackId = addOn?.track_id ?? prepared.trackId;
  let revision = 1;
  let chartIds: Map<string, string> | undefined;
  if (!newDistribution) {
    if (existing === undefined || existing.publisherId !== draft.publisherId) throw notFound('The distribution');
    distributionId = existing.id;
    trackId = existing.trackId;
    revision = existing.nextRevision;
    chartIds = matchCarriedCharts(prepared.charts, await releasedCharts(c, distributionId));
  }

  const now = c.get('deps').now();
  const releaseId = newId(c);
  const manifest = stampReleaseManifest(prepared, {
    distributionId,
    trackId,
    releaseId,
    revision,
    publishedAt: new Date(now).toISOString(),
    contentOrigin: contentOriginOf(c.env),
    ...(chartIds === undefined ? {} : { chartIds }),
  });
  const validation = validateBMSReleaseManifest(manifest);
  if (!validation.ok) {
    throw new Problem(
      422,
      'invalid-manifest',
      'The release manifest does not validate.',
      validation.issues.map((issue) => ({ path: issue.path, message: issue.message })),
    );
  }
  const bemusePrefix =
    manifest.distributions?.bemuse === undefined ? null : bemuseExportPrefix(draftId, job.generation, job.id);
  const indexes = options.storedByJobId === job.id ? undefined : await requireArtifacts(c, manifest, bemusePrefix);
  const manifestKey = releaseManifestKey(releaseId);
  const manifestDigest = computeManifestDigest(manifest);
  await c.env.ARTIFACTS.put(manifestKey, JSON.stringify(manifest), {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
  });

  await c.env.DB.batch(
    releaseStatements(c, actor, {
      draft,
      publisherId: publisher.id,
      automatic,
      addOn,
      newDistribution,
      visibility,
      manifest,
      manifestKey,
      manifestDigest,
      bemusePrefix,
      indexed: indexes,
      now,
    }),
  );
  const row = await db.query.releases.findFirst({ where: eq(releases.id, releaseId) });
  if (row === undefined) {
    // A report that arrived meanwhile refuses the write as well.
    await requireNoHold(c.env.DB, draft.distributionId, chartFiles);
    throw generationMismatch();
  }
  return row;
}

/** What {@link releaseStatements} writes: a stamped manifest whose objects are all stored, and what was read for it. */
interface ReleaseCommit {
  draft: { id: string; generation: number; configJSON: string };
  publisherId: string;
  automatic: boolean;
  addOn: unknown;
  newDistribution: boolean;
  visibility: ReleaseVisibility;
  manifest: BMSReleaseManifestV0;
  manifestKey: string;
  manifestDigest: string;
  bemusePrefix: string | null;
  /** The ZIPs R2 holds an index of ({@link releaseBlobRows}). */
  indexed: ReadonlySet<string> | undefined;
  now: number;
}

/**
 * The statements that make a checked manifest a Release, for one D1 batch: the compare-and-set that inserts the
 * Release, and the rows that are written only if it did. Nothing is read or stored here.
 */
function releaseStatements(c: RegistryData, actor: Actor, input: ReleaseCommit): D1PreparedStatement[] {
  const { draft, publisherId, addOn, newDistribution, visibility, manifest, manifestKey, manifestDigest } = input;
  const { bemusePrefix, now } = input;
  const { id: draftId, generation } = draft;
  const { distributionId, trackId, releaseId, revision } = manifest;
  const DB = c.env.DB;
  const draftReady = draftReadyCondition(input.automatic);
  const chartFiles = JSON.stringify(manifest.charts.map((chart) => chart.sha256));
  const released = `exists (select 1 from releases where id = ?1)`;
  const chartRows = JSON.stringify(releaseChartRows(manifest.charts, () => newId(c)));
  const catalogCharts = catalogChartsOf(manifest);
  const blobRows = JSON.stringify(releaseBlobRows(manifest, input.indexed));
  const field = (name: string) => `json_extract(j.value, '$.${name}')`;
  const statements: D1PreparedStatement[] = [];
  const { addOnPolicy } = JSON.parse(draft.configJSON) as DraftConfig;
  statements.push(
    ...trackAndDistributionStatements(DB, draftReady, {
      draftId,
      generation,
      chartFiles,
      newDistribution,
      addOn,
      addOnPolicy,
      trackId,
      distributionId,
      publisherId,
      track: manifest.track,
      now,
    }),
  );
  statements.push(
    // The compare-and-set: the draft unchanged and the revision still free.
    DB.prepare(
      `insert into releases (id, distribution_id, draft_id, revision, manifest_key, manifest_digest, bemuse_prefix,
         state, visibility, rights_json, published_at, catalog_charts_json, files_modified_at)
       select ?4, ?5, ?1, ?6, ?7, ?8, ?9, 'published', ?10, ?11, ?12, ?14,
         ${filesModifiedAtSQL('?1', 'select value from json_each(?15)', '?12')} where ${draftReady}
         and (select next_revision from distributions where id = ?5 and publisher_id = ?13) = ?6`,
    ).bind(
      draftId,
      generation,
      chartFiles,
      releaseId,
      distributionId,
      revision,
      manifestKey,
      manifestDigest,
      bemusePrefix,
      visibility,
      JSON.stringify(manifest.rights),
      now,
      publisherId,
      JSON.stringify(catalogCharts),
      JSON.stringify(manifest.charts.map((chart) => chart.sourcePath)),
    ),
    DB.prepare(
      `insert or ignore into charts (id, track_id, owner_publisher_id, logical_label)
       select ${field('chartId')}, ?2, ?3, ${field('path')} from json_each(?4) j where ${released}`,
    ).bind(releaseId, trackId, publisherId, chartRows),
    DB.prepare(
      `insert or ignore into chart_revisions (id, chart_id, sha256, md5, chart_fingerprint, format, metadata_json)
       select ${field('revisionId')}, ${field('chartId')}, ${field('sha256')}, ${field('md5')},
         ${field('fingerprint')}, ${field('format')}, ${field('metadata')} from json_each(?2) j where ${released}`,
    ).bind(releaseId, chartRows),
    DB.prepare(
      `insert into release_charts (release_id, chart_revision_id, source_path)
       select ?1, (select id from chart_revisions where chart_id = ${field('chartId')} and sha256 = ${field('sha256')}),
         ${field('path')} from json_each(?2) j where ${released}`,
    ).bind(releaseId, chartRows),
    DB.prepare(
      `insert or ignore into blobs (sha256, size, r2_key, created_at)
       select ${field('sha256')}, ${field('size')}, ${field('key')}, ?2 from json_each(?3) j where ${released}`,
    ).bind(releaseId, now, blobRows),
    DB.prepare(
      `insert into release_blobs (release_id, sha256, role, media_type)
       select ?1, ${field('sha256')}, ${field('role')}, ${field('mediaType')} from json_each(?2) j where ${released}`,
    ).bind(releaseId, blobRows),
    DB.prepare(
      `update distributions set next_revision = ?3 + 1, current_release_id = ?1 where id = ?2 and ${released}`,
    ).bind(releaseId, distributionId, revision),
    DB.prepare(
      `update drafts set state = 'PUBLISHED', distribution_id = ?2, updated_at = ?3 where id = ?4 and ${released}`,
    ).bind(releaseId, distributionId, now, draftId),
    // A new Distribution's track was created with these names.
    ...(newDistribution ? [] : trackNameStatements(c, { releaseId, trackId }, manifest.track)),
    ...joinPackageStatements(c, actor, draftId, releaseId),
    ...packageGrantStatements(c, draft.configJSON, actor.sub, releaseId, visibility),
    outboxStatement(
      c,
      'release.published',
      { releaseId, distributionId, revision, visibility },
      { sql: released, params: [releaseId] },
    ),
    DB.prepare(
      `insert into audit_events (id, actor_sub, publisher_id, action, target_id, request_id, created_at, detail_json)
       select ?2, ?3, ?4, 'release.publish', ?1, ?5, ?6, ?7 where ${released}`,
    ).bind(
      releaseId,
      newId(c),
      actor.sub,
      publisherId,
      c.get('requestId'),
      now,
      JSON.stringify({ draftId, generation, distributionId, revision, visibility, manifestDigest }),
    ),
    // An author who publishes by hand sees the result at once.
    ...(input.automatic
      ? [
          noticeStatement(
            DB,
            registrationNotice({
              draftId,
              generation,
              distributionId,
              title: manifest.track.title,
              recipient: actor.sub,
              result: 'published',
              now,
            }),
            { sql: 'exists (select 1 from releases where id = ?)', params: [releaseId] },
          ),
        ]
      : []),
  );
  return statements;
}

/**
 * The SQL condition that the draft (?1) is still READY at the chosen generation (?2) and that no held Release stops
 * its chart files (?3, a JSON array of SHA-256), with the automatic guards if asked.
 */
function draftReadyCondition(automatic: boolean): string {
  // Repeat the automatic publication guards at the write, since roles and the Package can change
  // while R2 artifacts are being checked.
  const autoGuard = automatic
    ? `and ${mayPublishFor('d.publisher_id', `json_extract(d.config_json, '$.publication.accountSub')`)}
      and (d.package_id is null or exists (
        select 1 from packages c join package_drafts cd on cd.package_id = c.id
        where c.id = d.package_id and c.owner_publisher_id = d.publisher_id and c.state <> 'yanked'
          and (json_extract(d.config_json, '$.releaseVisibility') = 'public'
            or (json_extract(d.config_json, '$.releaseVisibility') = 'unlisted'
              and json_extract(cd.metadata_json, '$.visibility') in ('unlisted', 'private')))
          and (select count(*) from package_draft_entries e where e.package_id = c.id) < ${MAX_PACKAGE_ENTRIES}))`
    : '';
  return `exists (select 1 from drafts d where d.id = ?1 and d.generation = ?2
    and d.state = 'READY' and ${ADD_ON_MAY_PUBLISH}
    and not exists (${holdsOn('d.distribution_id', 'select value from json_each(?3)')}) ${autoGuard})`;
}

/** The statements that create a new Distribution's track and Distribution and carry the add-on policy to the track. */
function trackAndDistributionStatements(
  DB: D1Database,
  draftReady: string,
  input: {
    draftId: string;
    generation: number;
    chartFiles: string;
    newDistribution: boolean;
    addOn: unknown;
    addOnPolicy: DraftConfig['addOnPolicy'];
    trackId: string;
    distributionId: string;
    publisherId: string;
    track: { title: string; artist: string; genre?: string | undefined };
    now: number;
  },
): D1PreparedStatement[] {
  const { draftId, generation, chartFiles, newDistribution, addOn, addOnPolicy, trackId } = input;
  const { distributionId, publisherId, track, now } = input;
  const statements: D1PreparedStatement[] = [];
  if (newDistribution) {
    statements.push(
      ...(addOn !== null
        ? []
        : [
            DB.prepare(
              `insert into tracks (id, publisher_id, title, artist, genre, search_text, created_at, add_on_policy)
         select ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?12 where ${draftReady}
           and not exists (select 1 from distributions where id = ?11)`,
            ).bind(
              draftId,
              generation,
              chartFiles,
              trackId,
              publisherId,
              track.title,
              track.artist,
              track.genre ?? null,
              trackSearchText(track),
              now,
              distributionId,
              addOnPolicy ?? DEFAULT_ADD_ON_POLICY,
            ),
          ]),
      DB.prepare(
        `insert into distributions (id, track_id, publisher_id, next_revision, current_release_id, created_at)
         select ?4, ?5, ?6, 1, null, ?7 where ${draftReady} and not exists (select 1 from distributions where id = ?4)`,
      ).bind(draftId, generation, chartFiles, distributionId, trackId, publisherId, now),
    );
  }
  // The registration's add-on policy reaches the track with the release; an add-on's track is the main package's.
  if (addOn === null && addOnPolicy !== undefined) {
    statements.push(
      DB.prepare(`update tracks set add_on_policy = ?4 where id = ?5 and add_on_policy <> ?4 and ${draftReady}`).bind(
        draftId,
        generation,
        chartFiles,
        addOnPolicy,
        trackId,
      ),
    );
  }
  return statements;
}

/** The main BMS for an add-on whose reviewed generation and intake policy allow publication. */
async function publicationBase(c: RegistryData, draftId: string, baseReleaseId: string | null) {
  if (baseReleaseId === null) return null;
  const base = await addOnBaseForRelease(c.env.DB, baseReleaseId);
  const approved = await c.env.DB.prepare(`select 1 from drafts d where d.id = ? and ${ADD_ON_MAY_PUBLISH}`)
    .bind(draftId)
    .first();
  if (base === null || approved === null) {
    throw new Problem(409, 'invalid-state', 'The main BMS has not approved this add-on.');
  }
  return base;
}

function packageGrantStatements(
  c: RegistryData,
  configJSON: string,
  accountSub: string,
  releaseId: string,
  visibility: ReleaseVisibility,
) {
  const { publicPackageAllowed } = JSON.parse(configJSON) as DraftConfig;
  if (publicPackageAllowed !== true || visibility !== 'public') return [];
  return [
    c.env.DB.prepare(
      `insert into release_package_grants (release_id, scope, package_id, granted_by_account_sub, created_at)
     select ?1, 'public_packages', '', ?2, ?3 where exists (select 1 from releases where id = ?1)`,
    ).bind(releaseId, accountSub, c.get('deps').now()),
  ];
}

/**
 * The statements that add a new Release to the end of the draft of the Package its draft was started from (section
 * 3.4), for the batch that publishes it. The entry is added only if the Release exists, the Package is not taken
 * down and has room, and its draft may list the Release as the edit page would: a private Release, or an unlisted one
 * in a public Package, stays out. The Package's draft generation advances only when the entry was added.
 */
function joinPackageStatements(c: RegistryData, actor: Actor, draftId: string, releaseId: string) {
  const DB = c.env.DB;
  const now = c.get('deps').now();
  const allowed = entryAllowed({
    release: 'r',
    packageId: 'cd.package_id',
    visibility: `json_extract(cd.metadata_json, '$.visibility')`,
    ownerPublisherId: 'co.owner_publisher_id',
  });
  return changeStatements(DB, {
    change: DB.prepare(
      `insert or ignore into package_draft_entries (package_id, position, release_id, selected_chart_ids_json)
       select cd.package_id, coalesce((select max(position) + 1 from package_draft_entries e
           where e.package_id = cd.package_id), 0), r.id, null
       from drafts d join packages co on co.id = d.package_id
         join package_drafts cd on cd.package_id = co.id join releases r on r.id = ?2
       where d.id = ?1 and co.state <> 'yanked' and ${allowed}
         and (select count(*) from package_draft_entries e where e.package_id = cd.package_id) < ?3`,
    ).bind(draftId, releaseId, MAX_PACKAGE_ENTRIES),
    records: [
      ChangeRecord.select(
        DB,
        `insert into audit_events (id, actor_sub, publisher_id, action, target_id, request_id, created_at, detail_json)
       select ?2, ?3, co.owner_publisher_id, 'package.draft.update', co.id, ?4, ?5, ?6
       from drafts d join packages co on co.id = d.package_id where d.id = ?1`,
        draftId,
        newId(c),
        actor.sub,
        c.get('requestId'),
        now,
        JSON.stringify({ addedReleaseId: releaseId }),
      ),
    ],
    next: new NextChange(
      DB,
      `update package_drafts set generation = generation + 1, updated_by_account_sub = ?2, updated_at = ?3
       where package_id = (select package_id from drafts where id = ?1)`,
      [draftId, actor.sub, now],
    ),
  });
}

export const yankSchema = v.strictObject({
  reason: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(500))),
});

/**
 * Takes a Release down (docs/registry-spec.md section 8): its manifest and files answer 410 from then on, and when it
 * was the Distribution's latest, the Distribution has no latest until another Release is published; an earlier one is
 * never restored automatically. Taking down a Release already down changes nothing.
 */
export async function yankRelease(
  c: AppContext,
  actor: Actor,
  releaseId: string,
  reason: string | undefined,
): Promise<ReleaseView> {
  const db = c.get('db');
  const row = await db.query.releases.findFirst({ where: eq(releases.id, releaseId) });
  const distribution =
    row === undefined
      ? undefined
      : await db.query.distributions.findFirst({ where: eq(distributions.id, row.distributionId) });
  const publisher =
    distribution === undefined ? undefined : await publisherAllows(c, actor, distribution.publisherId, 'publish');
  if (row === undefined || publisher === undefined) throw notFound('The release');
  if (row.state === 'yanked') return releaseView(c, row);
  await takeDown(c, row, { actorSub: actor.sub, publisherId: publisher.id, action: 'release.yank', reason });
  const after = await db.query.releases.findFirst({ where: eq(releases.id, releaseId) });
  return releaseView(c, after!);
}

/**
 * Takes a published Release down in one D1 batch: the Release, its Distribution's latest, its draft, an outbox event
 * and an audit event. A second takedown racing the first changes nothing. `decision`, when given, is the change that
 * calls for it: the Release goes down only if that changed a row, and the answer is whether it did.
 */
export function takeDown(
  c: AppContext,
  row: Pick<ReleaseRow, 'id' | 'distributionId' | 'draftId' | 'revision'>,
  input: {
    actorSub: string;
    publisherId: string | null;
    action: string;
    reason: string | undefined;
    /** Who to tell, when someone else than the Publisher takes it down. */
    notice?: Notice | undefined;
  },
  decision?: Pick<Change, 'change' | 'records'>,
): Promise<boolean> {
  const now = c.get('deps').now();
  const DB = c.env.DB;
  const sql = `update releases set state = 'yanked', yanked_at = ?2 where id = ?1 and state = 'published'`;
  const params = [row.id, now];
  const { notice } = input;
  const records = [
    outboxRecord(c, 'release.yanked', { releaseId: row.id, distributionId: row.distributionId }),
    auditRecord(c, {
      actorSub: input.actorSub,
      publisherId: input.publisherId,
      action: input.action,
      targetId: row.id,
      detail: { distributionId: row.distributionId, revision: row.revision, reason: input.reason ?? null },
    }),
  ];
  const yanked = `exists (select 1 from releases where id = ?1 and state = 'yanked' and yanked_at = ?2)`;
  return runChange(DB, {
    ...(decision === undefined
      ? { change: DB.prepare(sql).bind(...params), records, notice }
      : { ...decision, next: new NextChange(DB, sql, params, { records, notice }) }),
    after: [
      DB.prepare(
        `update distributions set current_release_id = null where id = ?3 and current_release_id = ?1 and ${yanked}`,
      ).bind(row.id, now, row.distributionId),
      DB.prepare(
        `update drafts set state = 'YANKED', updated_at = ?2 where id = ?3 and state = 'PUBLISHED' and ${yanked}`,
      ).bind(row.id, now, row.draftId),
    ],
  });
}

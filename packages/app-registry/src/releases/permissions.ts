import {
  computeManifestDigest,
  validateBMSReleaseManifest,
  type BMSReleaseManifestV0,
  type Rights,
} from '@be-music/registry-schema';
import { and, desc, eq } from 'drizzle-orm';
import { auditRecord } from '../audit.ts';
import { outboxRecord } from '../catalogs/events.ts';
import { newId, type Actor, type AppContext, type RegistryData } from '../context.ts';
import { ChangeRecord, runChange } from '../db/change.ts';
import type { Row } from '../db/rows.ts';
import { distributions, jobs, releases, rightsDeclarations } from '../db/schema.ts';
import { publisherAllows } from '../drafts/access.ts';
import { jobView, type JobView } from '../drafts/inventory.ts';
import { latestRightsDeclaration, makeRightsDeclaration } from '../drafts/rights-model.ts';
import { notFound, Problem } from '../http/problem.ts';
import { assertIntakeOpen } from '../operations/intake.ts';
import type { PrepareSummary } from '../prepare/run.ts';
import { readStoredManifest } from '../prepare/stored-manifest.ts';
import { ReleaseHeld, requireNoHold } from './holds.ts';
import { currentManifestKey, releaseManifestKey } from './manifest-path.ts';
import { CHANGEABLE_USES, changeableUsesOf, permissionsManifest, type ChangeableUses } from './permissions-manifest.ts';
import { contentOriginOf } from './publish.ts';
import { releaseBlobRows } from './release-rows.ts';

/** What a change of a Release's permissions reads, and expects to find unchanged when it writes. */
export type PermittedRelease = Row<
  'releases',
  | 'id'
  | 'distribution_id'
  | 'draft_id'
  | 'state'
  | 'rights_json'
  | 'manifest_key'
  | 'manifest_digest'
  | 'metadata_manifest_digest'
  | 'bemuse_prefix'
>;

export async function readPermittedRelease(
  db: D1Database,
  by: { releaseId: string } | { draftId: string },
): Promise<PermittedRelease | null> {
  const [column, value] = 'releaseId' in by ? ['id', by.releaseId] : ['draft_id', by.draftId];
  return db
    .prepare(
      `select id, distribution_id, draft_id, state, rights_json, manifest_key, manifest_digest,
         metadata_manifest_digest, bemuse_prefix from releases where ${column} = ?`,
    )
    .bind(value)
    .first<PermittedRelease>();
}

/** The manifest a Release is served with now. */
export async function readCurrentManifest(bucket: R2Bucket, release: PermittedRelease): Promise<BMSReleaseManifestV0> {
  const object = await bucket.get(currentManifestKey(release));
  if (object === null) throw new Problem(409, 'artifact-missing', 'The manifest is not stored.');
  return readStoredManifest(object);
}

/**
 * Stores a manifest copy and returns the statements that have the Release serve it: the update that decides, and the
 * rows that follow it. The rights are in the manifest and in `releases`, and both change in the one batch, which
 * changes nothing if the Release is no longer as it was read. `guard` adds a condition, its parameters from `?8` on.
 */
export async function permissionsUpdate(
  c: RegistryData,
  release: PermittedRelease,
  manifest: BMSReleaseManifestV0,
  bemusePrefix: string | null,
  guard: { sql: string; params: readonly (string | number)[] } = { sql: '', params: [] },
) {
  const validation = validateBMSReleaseManifest(manifest);
  if (!validation.ok) throw new Error('The manifest of the changed permissions is not valid.');
  const { DB, ARTIFACTS: bucket } = c.env;
  if (!bucket) throw new Problem(503, 'storage-unavailable', 'Storage is not configured.');
  const published = computeManifestDigest(manifest);
  const digest = published === release.manifest_digest ? null : published;
  // Stored before the row names it; one no row comes to name is collected (`src/gc/collect.ts`).
  if (digest !== null && digest !== release.metadata_manifest_digest) {
    await bucket.put(releaseManifestKey(release.id, digest), JSON.stringify(manifest), {
      httpMetadata: { contentType: 'application/json; charset=utf-8' },
    });
  }
  const rights = JSON.stringify(manifest.rights);
  const blobs = JSON.stringify(releaseBlobRows(manifest));
  const applied =
    'exists (select 1 from releases where id = ?1 and rights_json = ?2 and metadata_manifest_digest is ?3)';
  const field = (name: string) => `json_extract(j.value, '$.${name}')`;
  return {
    change: DB.prepare(
      `update releases set rights_json = ?2, metadata_manifest_digest = ?3, bemuse_prefix = ?4
       where id = ?1 and state = 'published' and rights_json = ?5 and metadata_manifest_digest is ?6
         and bemuse_prefix is ?7 ${guard.sql}`,
    ).bind(
      release.id,
      rights,
      digest,
      bemusePrefix,
      release.rights_json,
      release.metadata_manifest_digest,
      release.bemuse_prefix,
      ...guard.params,
    ),
    after: [
      // A file nothing may have any more is not served, whatever an older manifest says. A ZIP added after publication
      // is in no manifest, and an add-on plays the sounds of the main BMS by the URLs its own manifest was given.
      DB.prepare(
        `delete from release_blobs where release_id = ?1 and ${applied}
           and sha256 || ' ' || role not in (select ${field('sha256')} || ' ' || ${field('role')} from json_each(?4) j)
           and (role not in ('original-archive', 'compact-archive') or json_extract(?2, '$.originalDownload') = 0)
           and (role not in ('asset', 'bundle') or not exists (
             select 1 from drafts a where a.add_on_release_id = ?1 and a.state <> 'YANKED'))`,
      ).bind(release.id, rights, digest, blobs),
      DB.prepare(
        `insert or ignore into blobs (sha256, size, r2_key, created_at)
         select ${field('sha256')}, ${field('size')}, ${field('key')}, ?5 from json_each(?4) j where ${applied}`,
      ).bind(release.id, rights, digest, blobs, c.get('deps').now()),
      DB.prepare(
        `insert or ignore into release_blobs (release_id, sha256, role, media_type)
         select ?1, ${field('sha256')}, ${field('role')}, ${field('mediaType')} from json_each(?4) j where ${applied}`,
      ).bind(release.id, rights, digest, blobs),
      // An update of the track starts from the draft's settings, so they follow what the Release allows.
      DB.prepare(
        `update drafts set config_json = json_set(config_json,
             ${CHANGEABLE_USES.map((use) => `'$.rights.${use}', json(iif(json_extract(?2, '$.${use}'), 'true', 'false'))`).join(', ')})
         where id = ?4 and ${applied}`,
      ).bind(release.id, rights, digest, release.draft_id),
    ],
  };
}

/**
 * Changes whether a published Release may be downloaded and delivered through Bemuse, without a new revision
 * (docs/registry-spec.md section 10.1, ADR 0079): the files and the play stay as they are. A use no longer allowed ends
 * with this change; the files people already have stay with them. A use allowed needs its ZIP or export first, so a job
 * makes them and the Release goes on as it is until they are ready (`./permissions-job.ts`). Every change adds a rights
 * declaration under the current terms and removes none. It also replaces a change that is still being prepared, or that
 * failed. Only those who may publish for the Publisher may do it; anyone else gets 404. Returns the job to start.
 */
export async function changeReleasePermissions(
  c: AppContext,
  actor: Actor,
  releaseId: string,
  input: { uses: ChangeableUses; termsVersion: string },
): Promise<{ jobId: string | null }> {
  const { DB, ARTIFACTS: bucket } = c.env;
  const release = await readPermittedRelease(DB, { releaseId });
  const distribution =
    release === null
      ? undefined
      : await c.get('db').query.distributions.findFirst({ where: eq(distributions.id, release.distribution_id) });
  const publisher =
    distribution === undefined ? undefined : await publisherAllows(c, actor, distribution.publisherId, 'publish');
  if (release === null || distribution === undefined || publisher === undefined) throw notFound('The release');
  if (release.state !== 'published') throw new Problem(409, 'release-taken-down', 'The release was taken down.');
  if (!bucket) throw new Problem(503, 'storage-unavailable', 'Storage is not configured.');
  const [declaration, latest, draft] = await Promise.all([
    latestRightsDeclaration(c, release.draft_id),
    latestPermissionsJob(c, release.draft_id),
    DB.prepare('select generation, add_on_release_id from drafts where id = ?')
      .bind(release.draft_id)
      .first<Row<'drafts', 'generation' | 'add_on_release_id'>>(),
  ]);
  if (declaration === null || draft === null) throw new Problem(409, 'rights-undeclared', 'Declare the rights first.');
  const rights = JSON.parse(release.rights_json) as Rights;
  const current = changeableUsesOf(rights);
  const wanted: ChangeableUses = {
    originalDownload: input.uses.originalDownload,
    // Bemuse reads a main BMS only.
    bemuseDistribution: input.uses.bemuseDistribution && draft.add_on_release_id === null,
  };
  const asked = pendingUses(latest, declaration.uses) ?? current;
  if (CHANGEABLE_USES.every((use) => wanted[use] === asked[use]) && latest?.state !== 'failed') return { jobId: null };
  const allows = CHANGEABLE_USES.some((use) => wanted[use] && !current[use]);
  const ends = CHANGEABLE_USES.some((use) => !wanted[use] && current[use]);
  const manifest = await readCurrentManifest(bucket, release);
  if (allows) {
    await assertIntakeOpen(c);
    // While a moderator holds a Release over a report, the files it covers are offered in no new way.
    await requireNoHold(
      DB,
      release.distribution_id,
      manifest.charts.map((chart) => chart.sha256),
    );
    const held = await DB.prepare('select 1 from releases where id = ? and held_at is not null')
      .bind(releaseId)
      .first();
    if (held !== null) throw new ReleaseHeld();
  }
  const now: ChangeableUses = {
    originalDownload: wanted.originalDownload && current.originalDownload,
    bemuseDistribution: wanted.bemuseDistribution && current.bemuseDistribution,
  };
  const update = await permissionsUpdate(
    c,
    release,
    ends ? permissionsManifest(manifest, now, { contentOrigin: contentOriginOf(c.env) }) : manifest,
    now.bemuseDistribution ? release.bemuse_prefix : null,
  );
  const jobId = allows ? newId(c) : null;
  const at = c.get('deps').now();
  const row = makeRightsDeclaration(
    c,
    actor,
    { id: release.draft_id, publisherId: publisher.id },
    {
      role: declaration.role,
      uses: { webPlayback: rights.webPlayback, derivatives: rights.derivatives, ...wanted },
      ...(declaration.sourceURL === null ? {} : { sourceURL: declaration.sourceURL }),
      termsVersion: input.termsVersion,
    },
  );
  const changed = await runChange(DB, {
    change: update.change,
    records: [
      ChangeRecord.insert(DB, rightsDeclarations, row),
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: publisher.id,
        action: 'release.permissions',
        targetId: releaseId,
        detail: { declarationId: row.id, termsVersion: row.termsVersion, from: current, to: wanted, jobId },
      }),
      ...(ends ? [outboxRecord(c, 'release.permissions-changed', { releaseId })] : []),
      ...(jobId === null
        ? []
        : [
            ChangeRecord.insert(DB, jobs, {
              id: jobId,
              draftId: release.draft_id,
              generation: draft.generation,
              kind: 'permissions',
              createdAt: at,
              updatedAt: at,
            }),
          ]),
    ],
    after: [
      ...update.after,
      // What was asked before no longer stands.
      DB.prepare(
        `update jobs set state = 'cancelled', lease_until = null, updated_at = ?2
         where draft_id = ?1 and kind = 'permissions' and state in ('queued', 'running', 'failed') and id is not ?3
           and exists (select 1 from rights_declarations where id = ?4)`,
      ).bind(release.draft_id, at, jobId, row.id),
    ],
  });
  if (!changed) throw new Problem(409, 'generation-mismatch', 'The release changed meanwhile; look at it again.');
  return { jobId };
}

const isActive = (job: Pick<JobView, 'state'> | null) => job?.state === 'queued' || job?.state === 'running';

/** What a Release will allow once the job under way is done; undefined when there is none. */
const pendingUses = (job: Pick<JobView, 'state'> | null, declared: ChangeableUses): ChangeableUses | undefined =>
  isActive(job) ? changeableUsesOf(declared) : undefined;

/** The latest job that prepares a use allowed after publication. */
async function latestPermissionsJob(c: RegistryData, draftId: string): Promise<JobView | null> {
  const [job] = await c
    .get('db')
    .select()
    .from(jobs)
    .where(and(eq(jobs.draftId, draftId), eq(jobs.kind, 'permissions')))
    .orderBy(desc(jobs.createdAt), desc(jobs.id))
    .limit(1);
  return job === undefined ? null : jobView(job);
}

/** What a published draft's page says about its permissions. */
export interface ReleasePermissions {
  /** What the Release allows now. */
  current: Rights;
  /** What it will allow once the job is done, while one is under way. */
  pending?: ChangeableUses;
  /** What could not be allowed, when the last job failed. */
  failed?: ChangeableUses;
  /** The job under way, or the one that failed. */
  job?: JobView;
  /** The Bemuse export made after the publication, in place of what the preparation reported. */
  bemuse?: NonNullable<PrepareSummary['bemuse']>;
}

export async function releasePermissions(
  c: AppContext,
  draftId: string,
  releaseId: string,
): Promise<ReleasePermissions> {
  const [release, declaration, job, exported] = await Promise.all([
    c.get('db').query.releases.findFirst({ where: eq(releases.id, releaseId), columns: { rightsJSON: true } }),
    latestRightsDeclaration(c, draftId),
    latestPermissionsJob(c, draftId),
    c.env.DB.prepare(
      `select json_extract(progress_json, '$.bemuse') as bemuse from jobs
       where draft_id = ? and kind = 'permissions' and state = 'succeeded'
         and json_extract(progress_json, '$.bemuse') is not null order by created_at desc, id desc limit 1`,
    )
      .bind(draftId)
      .first<{ bemuse: string }>(),
  ]);
  const current = JSON.parse(release!.rightsJSON) as Rights;
  const declared = declaration === null ? undefined : changeableUsesOf(declaration.uses);
  return {
    current,
    ...(job !== null && declared !== undefined && isActive(job) ? { pending: declared, job } : {}),
    ...(job !== null && declared !== undefined && job.state === 'failed' ? { failed: declared, job } : {}),
    ...(exported === null ? {} : { bemuse: JSON.parse(exported.bemuse) as NonNullable<PrepareSummary['bemuse']> }),
  };
}

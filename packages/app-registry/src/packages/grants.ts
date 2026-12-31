import { auditRecord } from '../audit.ts';
import { outboxRecord } from '../catalogs/events.ts';
import type { Actor, AppContext } from '../context.ts';
import { runChange, type Change } from '../db/change.ts';
import type { Row } from '../db/rows.ts';
import { publisherAllows } from '../drafts/access.ts';
import { notFound } from '../http/problem.ts';
import type { GrantTarget } from './rules.ts';

export interface PackageGrantView {
  scope: 'public_packages' | 'specific_package';
  /** The Package allowed, or `null` for all public Packages. */
  packageId: string | null;
  grantedAt: string;
}

/**
 * The Release and its Publisher, if the actor may manage who lists it (docs/registry-spec.md section 3.4): only its
 * distributor's owners, admins or Artist. Anyone else gets 404, as for a Release they cannot manage.
 */
async function releaseFor(c: AppContext, actor: Actor, releaseId: string) {
  const row = await c.env.DB.prepare(
    `select r.id, d.publisher_id from releases r join distributions d on d.id = r.distribution_id where r.id = ?`,
  )
    .bind(releaseId)
    .first<Row<'releases', 'id'> & Row<'distributions', 'publisher_id'>>();
  const publisher = row === null ? undefined : await publisherAllows(c, actor, row.publisher_id, 'publish');
  if (row === null || publisher === undefined) throw notFound('The release');
  return { releaseId: row.id, publisherId: publisher.id };
}

/** The permissions in effect for other Publishers' Packages to list a Release. */
export async function listPackageGrants(c: AppContext, actor: Actor, releaseId: string): Promise<PackageGrantView[]> {
  await releaseFor(c, actor, releaseId);
  const rows = await c.env.DB.prepare(
    `select scope, package_id, created_at from release_package_grants
     where release_id = ? and revoked_at is null order by created_at, package_id`,
  )
    .bind(releaseId)
    .all<Row<'release_package_grants', 'scope' | 'package_id' | 'created_at'>>();
  return rows.results.map((row) => ({
    scope: row.scope,
    packageId: row.package_id === '' ? null : row.package_id,
    grantedAt: new Date(row.created_at).toISOString(),
  }));
}

const packageIdOf = (target: GrantTarget) => (target.scope === 'specific_package' ? target.packageId : '');

/**
 * Allows or revokes a permission. With `whilePublic`, it does so only while the Release is public, as one of several
 * changes in a batch whose first makes it public (`src/releases/visibility.ts`).
 */
export function packageGrantChange(
  c: AppContext,
  actor: Actor,
  publisherId: string,
  releaseId: string,
  target: GrantTarget,
  allow: boolean,
  whilePublic = false,
): Change {
  const DB = c.env.DB;
  const now = c.get('deps').now();
  const packageId = packageIdOf(target);
  const reachable = `(?6 = 0 or exists (select 1 from releases where id = ?1 and visibility = 'public'))`;
  return {
    change: allow
      ? DB.prepare(
          `insert into release_package_grants (release_id, scope, package_id, granted_by_account_sub, created_at,
             revoked_at)
           select ?1, ?2, ?3, ?4, ?5, null where ${reachable}
           on conflict (release_id, scope, package_id) do update set revoked_at = null,
             granted_by_account_sub = excluded.granted_by_account_sub, created_at = excluded.created_at
           where revoked_at is not null`,
        ).bind(releaseId, target.scope, packageId, actor.sub, now, Number(whilePublic))
      : DB.prepare(
          `update release_package_grants set revoked_at = ?4
           where release_id = ?1 and scope = ?2 and package_id = ?3 and revoked_at is null
             and (?5 = 0 or exists (select 1 from releases where id = ?1 and visibility = 'public'))`,
        ).bind(releaseId, target.scope, packageId, now, Number(whilePublic)),
    records: [
      outboxRecord(c, 'release.grants-changed', { releaseId }),
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId,
        action: allow ? 'release.package-grant' : 'release.package-revoke',
        targetId: releaseId,
        detail: target,
      }),
    ],
  };
}

/**
 * Allows other Publishers' Packages to list the Release: all public ones, or one (section 3.4). Granting what is
 * already granted changes nothing; granting a revoked permission again restores it. A specific Package must exist.
 */
export async function grantPackage(
  c: AppContext,
  actor: Actor,
  releaseId: string,
  target: GrantTarget,
): Promise<PackageGrantView> {
  const { publisherId } = await releaseFor(c, actor, releaseId);
  const DB = c.env.DB;
  if (target.scope === 'specific_package') {
    const exists = await DB.prepare('select 1 from packages where id = ?').bind(target.packageId).first();
    if (exists === null) throw notFound('The Package');
  }
  const packageId = packageIdOf(target);
  await runChange(DB, packageGrantChange(c, actor, publisherId, releaseId, target, true));
  const row = await DB.prepare(
    `select created_at from release_package_grants where release_id = ? and scope = ? and package_id = ?`,
  )
    .bind(releaseId, target.scope, packageId)
    .first<Row<'release_package_grants', 'created_at'>>();
  return {
    scope: target.scope,
    packageId: packageId === '' ? null : packageId,
    grantedAt: new Date(row!.created_at).toISOString(),
  };
}

/**
 * Revokes a permission (section 3.4): Packages that listed the Release through it hide the entry from then on,
 * without changing their Editions. Revoking what is not granted changes nothing.
 */
export async function revokePackageGrant(
  c: AppContext,
  actor: Actor,
  releaseId: string,
  target: GrantTarget,
): Promise<void> {
  const { publisherId } = await releaseFor(c, actor, releaseId);
  await runChange(c.env.DB, packageGrantChange(c, actor, publisherId, releaseId, target, false));
}

import { IF_CHANGED, outboxStatement } from '../catalogs/events.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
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
    .first<{ id: string; publisher_id: string }>();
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
    .all<{ scope: PackageGrantView['scope']; package_id: string; created_at: number }>();
  return rows.results.map((row) => ({
    scope: row.scope,
    packageId: row.package_id === '' ? null : row.package_id,
    grantedAt: new Date(row.created_at).toISOString(),
  }));
}

const packageIdOf = (target: GrantTarget) => (target.scope === 'specific_package' ? target.packageId : '');

function auditStatement(
  c: AppContext,
  actor: Actor,
  publisherId: string,
  action: string,
  releaseId: string,
  detail: object,
) {
  return c.env.DB.prepare(
    `insert into audit_events (id, actor_sub, publisher_id, action, target_id, request_id, created_at, detail_json)
     select ?, ?, ?, ?, ?, ?, ?, ? where changes() > 0`,
  ).bind(
    newId(c),
    actor.sub,
    publisherId,
    action,
    releaseId,
    c.get('requestId'),
    c.get('deps').now(),
    JSON.stringify(detail),
  );
}

/** Keep the grant, catalog event and audit entry together when saving release settings. */
export function packageGrantStatements(
  c: AppContext,
  actor: Actor,
  publisherId: string,
  releaseId: string,
  target: GrantTarget,
  allow: boolean,
) {
  const DB = c.env.DB;
  const now = c.get('deps').now();
  const packageId = packageIdOf(target);
  return allow
    ? [
        DB.prepare(
          `insert into release_package_grants (release_id, scope, package_id, granted_by_account_sub, created_at,
         revoked_at)
       values (?1, ?2, ?3, ?4, ?5, null)
       on conflict (release_id, scope, package_id) do update set revoked_at = null,
         granted_by_account_sub = excluded.granted_by_account_sub, created_at = excluded.created_at
       where revoked_at is not null`,
        ).bind(releaseId, target.scope, packageId, actor.sub, now),
        outboxStatement(c, 'release.grants-changed', { releaseId }, IF_CHANGED),
        auditStatement(c, actor, publisherId, 'release.package-grant', releaseId, target),
      ]
    : [
        DB.prepare(
          `update release_package_grants set revoked_at = ?4
       where release_id = ?1 and scope = ?2 and package_id = ?3 and revoked_at is null`,
        ).bind(releaseId, target.scope, packageId, now),
        outboxStatement(c, 'release.grants-changed', { releaseId }, IF_CHANGED),
        auditStatement(c, actor, publisherId, 'release.package-revoke', releaseId, target),
      ];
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
  await DB.batch(packageGrantStatements(c, actor, publisherId, releaseId, target, true));
  const row = await DB.prepare(
    `select created_at from release_package_grants where release_id = ? and scope = ? and package_id = ?`,
  )
    .bind(releaseId, target.scope, packageId)
    .first<{ created_at: number }>();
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
  const DB = c.env.DB;
  await DB.batch(packageGrantStatements(c, actor, publisherId, releaseId, target, false));
}

import { newId, type Actor, type AppContext } from '../context.ts';
import { publisherAllows } from '../drafts/access.ts';
import { notFound } from '../http/problem.ts';
import type { GrantTarget } from './rules.ts';

export interface CompilationGrantView {
  scope: 'public_compilations' | 'specific_compilation';
  /** The Compilation allowed, or `null` for all public Compilations. */
  compilationId: string | null;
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

/** The permissions in effect for other Publishers' Compilations to list a Release. */
export async function listCompilationGrants(
  c: AppContext,
  actor: Actor,
  releaseId: string,
): Promise<CompilationGrantView[]> {
  await releaseFor(c, actor, releaseId);
  const rows = await c.env.DB.prepare(
    `select scope, compilation_id, created_at from release_compilation_grants
     where release_id = ? and revoked_at is null order by created_at, compilation_id`,
  )
    .bind(releaseId)
    .all<{ scope: CompilationGrantView['scope']; compilation_id: string; created_at: number }>();
  return rows.results.map((row) => ({
    scope: row.scope,
    compilationId: row.compilation_id === '' ? null : row.compilation_id,
    grantedAt: new Date(row.created_at).toISOString(),
  }));
}

const compilationIdOf = (target: GrantTarget) => (target.scope === 'specific_compilation' ? target.compilationId : '');

/** An event that makes the outbox rebuild the catalogs of the Compilations listing the Release. */
function grantsChangedStatement(c: AppContext, releaseId: string, now: number) {
  return c.env.DB.prepare(
    `insert into outbox (id, event_type, payload_json, status, attempts, next_attempt_at, created_at)
     select ?, 'release.grants-changed', ?, 'pending', 0, ?, ? where changes() > 0`,
  ).bind(newId(c), JSON.stringify({ releaseId }), now, now);
}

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

/**
 * Allows other Publishers' Compilations to list the Release: all public ones, or one (section 3.4). Granting what is
 * already granted changes nothing; granting a revoked permission again restores it. A specific Compilation must exist.
 */
export async function grantCompilation(
  c: AppContext,
  actor: Actor,
  releaseId: string,
  target: GrantTarget,
): Promise<CompilationGrantView> {
  const { publisherId } = await releaseFor(c, actor, releaseId);
  const DB = c.env.DB;
  if (target.scope === 'specific_compilation') {
    const exists = await DB.prepare('select 1 from compilations where id = ?').bind(target.compilationId).first();
    if (exists === null) throw notFound('The Compilation');
  }
  const now = c.get('deps').now();
  const compilationId = compilationIdOf(target);
  await DB.batch([
    DB.prepare(
      `insert into release_compilation_grants (release_id, scope, compilation_id, granted_by_account_sub, created_at,
         revoked_at)
       values (?1, ?2, ?3, ?4, ?5, null)
       on conflict (release_id, scope, compilation_id) do update set revoked_at = null,
         granted_by_account_sub = excluded.granted_by_account_sub, created_at = excluded.created_at
       where revoked_at is not null`,
    ).bind(releaseId, target.scope, compilationId, actor.sub, now),
    grantsChangedStatement(c, releaseId, now),
    auditStatement(c, actor, publisherId, 'release.compilation-grant', releaseId, target),
  ]);
  const row = await DB.prepare(
    `select created_at from release_compilation_grants where release_id = ? and scope = ? and compilation_id = ?`,
  )
    .bind(releaseId, target.scope, compilationId)
    .first<{ created_at: number }>();
  return {
    scope: target.scope,
    compilationId: compilationId === '' ? null : compilationId,
    grantedAt: new Date(row!.created_at).toISOString(),
  };
}

/**
 * Revokes a permission (section 3.4): Compilations that listed the Release through it hide the entry from then on,
 * without changing their Editions. Revoking what is not granted changes nothing.
 */
export async function revokeCompilationGrant(
  c: AppContext,
  actor: Actor,
  releaseId: string,
  target: GrantTarget,
): Promise<void> {
  const { publisherId } = await releaseFor(c, actor, releaseId);
  const DB = c.env.DB;
  const now = c.get('deps').now();
  await DB.batch([
    DB.prepare(
      `update release_compilation_grants set revoked_at = ?4
       where release_id = ?1 and scope = ?2 and compilation_id = ?3 and revoked_at is null`,
    ).bind(releaseId, target.scope, compilationIdOf(target), now),
    grantsChangedStatement(c, releaseId, now),
    auditStatement(c, actor, publisherId, 'release.compilation-revoke', releaseId, target),
  ]);
}

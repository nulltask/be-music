import { eq } from 'drizzle-orm';
import * as v from 'valibot';
import { newId, requireAccount, type Actor, type AppContext } from '../context.ts';
import { releases, REPORT_STATUSES } from '../db/schema.ts';
import type { Env } from '../env.ts';
import { notFound, Problem } from '../http/problem.ts';
import { releaseManifestURL, takedownStatements } from '../releases/publish.ts';

/** The Accounts (OIDC `sub`) that moderate this Registry, from `MODERATOR_SUBS` (comma-separated). */
export function moderatorsOf(env: Env): ReadonlySet<string> {
  return new Set(
    (env.MODERATOR_SUBS ?? '')
      .split(',')
      .map((sub) => sub.trim())
      .filter((sub) => sub !== ''),
  );
}

export const isModerator = (env: Env, actor: Actor | null) =>
  actor !== null && !actor.anonymous && moderatorsOf(env).has(actor.sub);

/** A moderator, or 404 for anyone else, so the admin routes never show that they exist. */
export async function requireModerator(c: AppContext): Promise<Actor> {
  const actor = await requireAccount(c);
  if (!isModerator(c.env, actor)) throw new Problem(404, 'not-found', 'No such resource.');
  return actor;
}

export interface ReportListing {
  id: string;
  category: string;
  status: string;
  createdAt: string;
  reporterSub: string | null;
  details: string | null;
  /** What a rights report names; a report filed before these were asked for has only the contact. */
  name: string | null;
  contact: string | null;
  work: string | null;
  basis: string | null;
  release: {
    id: string;
    distributionId: string;
    revision: number;
    state: string;
    held: boolean;
    title: string;
    manifestURL: string;
  };
}

const listQuerySchema = v.object({ status: v.optional(v.picklist(REPORT_STATUSES), 'open') });

/** Reports for moderators, oldest first, with the reporter's text read from R2 (docs/registry-spec.md section 10.1). */
export async function listReports(
  c: AppContext,
  query: Readonly<Record<string, string | undefined>>,
): Promise<ReportListing[]> {
  const parsed = v.safeParse(listQuerySchema, query);
  if (!parsed.success) throw new Problem(400, 'invalid-request', 'The status is invalid.');
  const rows = await c.env.DB.prepare(
    `select rp.id, rp.category, rp.status, rp.created_at, rp.reporter_sub, rp.evidence_key, r.id as release_id,
       r.distribution_id, r.revision, r.state, r.held_at, t.title
     from reports rp join releases r on r.id = rp.release_id join distributions d on d.id = r.distribution_id
       join tracks t on t.id = d.track_id
     where rp.status = ? order by rp.created_at, rp.id limit 100`,
  )
    .bind(parsed.output.status)
    .all<{
      id: string;
      category: string;
      status: string;
      created_at: number;
      reporter_sub: string | null;
      evidence_key: string;
      release_id: string;
      distribution_id: string;
      revision: number;
      state: string;
      held_at: number | null;
      title: string;
    }>();
  const listings: ReportListing[] = [];
  for (const row of rows.results) {
    const evidence = (await (await c.env.ARTIFACTS?.get(row.evidence_key))?.json().catch(() => null)) as {
      details?: string;
      name?: string;
      contact?: string;
      work?: string;
      basis?: string;
    } | null;
    listings.push({
      id: row.id,
      category: row.category,
      status: row.status,
      createdAt: new Date(row.created_at).toISOString(),
      reporterSub: row.reporter_sub,
      details: evidence?.details ?? null,
      name: evidence?.name ?? null,
      contact: evidence?.contact ?? null,
      work: evidence?.work ?? null,
      basis: evidence?.basis ?? null,
      release: {
        id: row.release_id,
        distributionId: row.distribution_id,
        revision: row.revision,
        state: row.state,
        held: row.held_at !== null,
        title: row.title,
        manifestURL: releaseManifestURL(c, row.distribution_id, row.revision),
      },
    });
  }
  return listings;
}

export const REPORT_DECISIONS = ['takedown', 'dismiss'] as const;
export const decisionSchema = v.strictObject({
  decision: v.picklist(REPORT_DECISIONS),
  note: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(1000))),
});

const auditStatement = (
  c: AppContext,
  actor: Actor,
  action: string,
  targetId: string,
  detail: Record<string, unknown>,
) =>
  c.env.DB.prepare(
    `insert into audit_events (id, actor_sub, publisher_id, action, target_id, request_id, created_at, detail_json)
     values (?, ?, null, ?, ?, ?, ?, ?)`,
  ).bind(newId(c), actor.sub, action, targetId, c.get('requestId'), c.get('deps').now(), JSON.stringify(detail));

/**
 * A moderator's decision on an open report (section 10.1). `takedown` takes the Release down for good (republishing
 * needs a new review); `dismiss` lifts the hold a rights report put on it, once no rights report on the Release is
 * open any more. Either closes the report, and both are audited under the moderator's Account.
 */
export async function decideReport(
  c: AppContext,
  actor: Actor,
  reportId: string,
  input: v.InferOutput<typeof decisionSchema>,
): Promise<{ id: string; status: string }> {
  const report = await c.env.DB.prepare('select release_id, status from reports where id = ?')
    .bind(reportId)
    .first<{ release_id: string; status: string }>();
  if (report === null) throw notFound('The report');
  if (report.status !== 'open') throw new Problem(409, 'invalid-state', 'The report was already decided.');
  const release = await c.get('db').query.releases.findFirst({ where: eq(releases.id, report.release_id) });
  if (release === undefined) throw notFound('The release');
  const now = c.get('deps').now();
  const status = input.decision === 'takedown' ? 'resolved' : 'dismissed';
  const DB = c.env.DB;
  const close = DB.prepare(`update reports set status = ? where id = ? and status = 'open'`).bind(status, reportId);
  const detail = { reportId, releaseId: release.id, note: input.note ?? null };
  if (input.decision === 'takedown') {
    await DB.batch([
      close,
      ...takedownStatements(c, release, {
        actorSub: actor.sub,
        publisherId: null,
        action: 'moderation.takedown',
        reason: input.note,
      }),
      auditStatement(c, actor, 'moderation.report.resolve', reportId, detail),
    ]);
  } else {
    await DB.batch([
      close,
      // The hold belongs to the rights reports (section 10.1): it lifts only when this decision closed the report and
      // no other rights report on the Release is still open. The outbox event right after it is written only if this
      // lifted the hold (`changes()`).
      DB.prepare(
        `update releases set held_at = null
         where id = ?1 and held_at is not null and changes() > 0
           and not exists (select 1 from reports where release_id = ?1 and category = 'rights' and status = 'open')`,
      ).bind(release.id),
      DB.prepare(
        `insert into outbox (id, event_type, payload_json, status, attempts, next_attempt_at, created_at)
         select ?3, 'release.restored', ?4, 'pending', 0, ?2, ?2 where changes() > 0`,
      ).bind(release.id, now, newId(c), JSON.stringify({ releaseId: release.id })),
      auditStatement(c, actor, 'moderation.report.dismiss', reportId, detail),
    ]);
  }
  return { id: reportId, status };
}

export const takedownSchema = v.strictObject({
  reason: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(1000)),
});

/** A moderator's takedown of a Release without a report (section 10): immediate, audited. */
export async function moderatorTakedown(c: AppContext, actor: Actor, releaseId: string, reason: string) {
  const release = await c.get('db').query.releases.findFirst({ where: eq(releases.id, releaseId) });
  if (release === undefined) throw notFound('The release');
  if (release.state === 'published') {
    await c.env.DB.batch(
      takedownStatements(c, release, { actorSub: actor.sub, publisherId: null, action: 'moderation.takedown', reason }),
    );
  }
  return { id: releaseId, state: 'yanked' as const };
}

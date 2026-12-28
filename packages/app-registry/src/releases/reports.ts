import { eq } from 'drizzle-orm';
import * as v from 'valibot';
import { newId, type Actor, type AppContext } from '../context.ts';
import { distributions, REPORT_CATEGORIES, releases } from '../db/schema.ts';
import { publisherAllows } from '../drafts/access.ts';
import { notFound, Problem } from '../http/problem.ts';

/** What a rights report needs besides its category and details (docs/registry-spec.md section 10). */
export const RIGHTS_REPORT_FIELDS = ['name', 'contact', 'work', 'basis'] as const;
export type RightsReportField = (typeof RIGHTS_REPORT_FIELDS)[number];

/** The longest text each of them holds. */
export const RIGHTS_REPORT_LENGTHS: Readonly<Record<RightsReportField, number>> = {
  name: 200,
  contact: 254,
  work: 1000,
  basis: 2000,
};
const REQUIRED_FOR_RIGHTS: Readonly<Record<RightsReportField, string>> = {
  name: 'The name of the rights holder or their agent is required for a rights report.',
  contact: 'The contact of the rights holder or their agent is required for a rights report.',
  work: 'The work is required for a rights report.',
  basis: 'The basis of the right is required for a rights report.',
};

export const reportSchema = v.strictObject({
  releaseId: v.pipe(v.string(), v.uuid()),
  category: v.picklist(REPORT_CATEGORIES),
  details: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(4000)),
  /** The rights holder, or the agent who writes for them. */
  name: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(RIGHTS_REPORT_LENGTHS.name))),
  /** Where the operator can reach the reporter. */
  contact: v.optional(v.pipe(v.string(), v.trim(), v.minLength(3), v.maxLength(RIGHTS_REPORT_LENGTHS.contact))),
  /** The work whose right is infringed. */
  work: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(RIGHTS_REPORT_LENGTHS.work))),
  /** Why the right is theirs. */
  basis: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(RIGHTS_REPORT_LENGTHS.basis))),
});
export type ReportInput = v.InferOutput<typeof reportSchema>;

/** The R2 key of a report's text: private, read only by the operator. */
export const reportEvidenceKey = (reportId: string) => `reports/${reportId}.json`;

/**
 * Files a report about a Release (docs/registry-spec.md section 10): rights infringement, abuse, impersonation, malware
 * or a broken release. A rights report needs {@link RIGHTS_REPORT_FIELDS} and holds the Release until a moderator decides.
 * The reporter's text goes to R2, D1 keeps only the reference; the report is open until a moderator decides it.
 * A private Release can be reported only by those who can see it, so a report never reveals that one exists.
 */
export async function fileReport(c: AppContext, actor: Actor, input: ReportInput) {
  const db = c.get('db');
  const release = await db.query.releases.findFirst({ where: eq(releases.id, input.releaseId) });
  const distribution =
    release === undefined
      ? undefined
      : await db.query.distributions.findFirst({ where: eq(distributions.id, release.distributionId) });
  if (release === undefined || distribution === undefined) throw notFound('The release');
  if (
    release.visibility === 'private' &&
    (await publisherAllows(c, actor, distribution.publisherId, 'author')) === undefined
  ) {
    throw notFound('The release');
  }
  const missing = input.category === 'rights' ? RIGHTS_REPORT_FIELDS.filter((field) => input[field] === undefined) : [];
  if (missing.length > 0) {
    throw new Problem(
      400,
      'invalid-body',
      'A rights report needs the name and contact of the rights holder or their agent, the work and the basis of the right.',
      missing.map((field) => ({ path: field, message: REQUIRED_FOR_RIGHTS[field] })),
    );
  }
  if (c.env.ARTIFACTS === undefined) throw new Problem(503, 'not-configured', 'Storage is not configured.');
  const id = newId(c);
  const now = c.get('deps').now();
  const evidenceKey = reportEvidenceKey(id);
  await c.env.ARTIFACTS.put(
    evidenceKey,
    JSON.stringify({ ...input, reporterSub: actor.sub, receivedAt: new Date(now).toISOString() }),
    { httpMetadata: { contentType: 'application/json; charset=utf-8' } },
  );
  const DB = c.env.DB;
  await DB.batch([
    DB.prepare(
      `insert into reports (id, release_id, reporter_sub, category, status, evidence_key, created_at)
       values (?, ?, ?, ?, 'open', ?, ?)`,
    ).bind(id, release.id, actor.sub, input.category, evidenceKey, now),
    DB.prepare(
      `insert into audit_events (id, actor_sub, publisher_id, action, target_id, request_id, created_at, detail_json)
       values (?, ?, ?, 'report.file', ?, ?, ?, ?)`,
    ).bind(
      newId(c),
      actor.sub,
      distribution.publisherId,
      id,
      c.get('requestId'),
      now,
      JSON.stringify({ releaseId: release.id, category: input.category }),
    ),
    // A rights report holds the Release until a moderator decides (section 10.1): nothing serves or lists it
    // meanwhile. The outbox event right after it is written only if this put the hold on (`changes()`).
    ...(input.category === 'rights'
      ? [
          DB.prepare(`update releases set held_at = ?2 where id = ?1 and state = 'published' and held_at is null`).bind(
            release.id,
            now,
          ),
          DB.prepare(
            `insert into outbox (id, event_type, payload_json, status, attempts, next_attempt_at, created_at)
             select ?1, 'release.held', ?2, 'pending', 0, ?3, ?3 where changes() > 0`,
          ).bind(newId(c), JSON.stringify({ releaseId: release.id, reportId: id }), now),
        ]
      : []),
  ]);
  return { id, releaseId: release.id, category: input.category, status: 'open' as const };
}

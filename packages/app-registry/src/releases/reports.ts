import * as v from 'valibot';
import { auditStatement } from '../audit.ts';
import { trackPath } from '../browse/browse.ts';
import { outboxRecord } from '../catalogs/events.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import { toStatement } from '../d1.ts';
import { changeStatements } from '../db/change.ts';
import type { Cell, Row } from '../db/rows.ts';
import { REPORT_CATEGORIES } from '../db/schema.ts';
import { publisherAllows } from '../drafts/access.ts';
import { notFound, Problem } from '../http/problem.ts';

/** What a report may name besides its category and details (docs/registry-spec.md section 10). */
export const RIGHTS_REPORT_FIELDS = ['name', 'contact', 'work', 'basis'] as const;
export type RightsReportField = (typeof RIGHTS_REPORT_FIELDS)[number];
/** What a reporter fills in. */
export type ReportField = 'category' | 'details' | RightsReportField;

/** The longest reason a report holds. */
export const REPORT_DETAILS_LENGTH = 4000;

/** The longest text each of them holds. */
export const RIGHTS_REPORT_LENGTHS: Readonly<Record<RightsReportField, number>> = {
  name: 200,
  contact: 254,
  work: 1000,
  basis: 2000,
};

export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const reportSchema = v.strictObject({
  releaseId: v.pipe(v.string(), v.uuid()),
  category: v.picklist(REPORT_CATEGORIES),
  details: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(REPORT_DETAILS_LENGTH)),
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

/** What a report is about, as its reporter sees it. */
export interface ReportTarget {
  title: string;
  artist: string;
  revision: number;
  publisher: { kind: 'artist' | 'team'; slug: string; name: string };
  /** Its public page, while it has one. */
  href: string | null;
}

interface ReportedRelease {
  target: ReportTarget;
  publisherId: string;
}

/**
 * The Release a report names. A private one only for those who can see it, so neither the form nor a report reveals that
 * one exists; 404 otherwise.
 */
async function reportedRelease(c: AppContext, actor: Actor, releaseId: string): Promise<ReportedRelease> {
  const row = await c.env.DB.prepare(
    `select r.revision, r.visibility, r.state, r.held_at, t.id as track_id, t.title, t.artist, p.id as publisher_id,
       p.kind, p.slug, p.display_name
     from releases r join distributions d on d.id = r.distribution_id join tracks t on t.id = d.track_id
       join publishers p on p.id = d.publisher_id
     where r.id = ?`,
  )
    .bind(releaseId)
    .first<
      Row<'releases', 'revision' | 'visibility' | 'state' | 'held_at'> &
        Row<'tracks', 'title' | 'artist'> &
        Row<'publishers', 'kind' | 'slug' | 'display_name'> & {
          track_id: Cell<'tracks', 'id'>;
          publisher_id: Cell<'publishers', 'id'>;
        }
    >();
  if (
    row === null ||
    (row.visibility === 'private' && (await publisherAllows(c, actor, row.publisher_id, 'author')) === undefined)
  ) {
    throw notFound('The release');
  }
  const open = row.visibility !== 'private' && row.state === 'published' && row.held_at === null;
  return {
    publisherId: row.publisher_id,
    target: {
      title: row.title,
      artist: row.artist,
      revision: row.revision,
      publisher: { kind: row.kind, slug: row.slug, name: row.display_name },
      href: open ? trackPath(row, row.track_id) : null,
    },
  };
}

/** What a report about the Release would be about; 404 where it cannot be reported. */
export const loadReportTarget = async (c: AppContext, actor: Actor, releaseId: string): Promise<ReportTarget> =>
  (await reportedRelease(c, actor, releaseId)).target;

/** The fields of a report as typed that it cannot be filed with. */
export function refusedReportFields(typed: Partial<Record<ReportField, string>>): ReadonlySet<ReportField> {
  const refused = new Set<ReportField>();
  for (const field of ['category', 'details', ...RIGHTS_REPORT_FIELDS] as const) {
    if (!v.safeParse(reportSchema.entries[field], typed[field]).success) refused.add(field);
  }
  return refused;
}

/**
 * Files a report about a Release (docs/registry-spec.md section 10): rights infringement, abuse, impersonation, malware
 * or a broken release. A rights report holds the Release until a moderator decides; who
 * holds the right, the work and its basis ({@link RIGHTS_REPORT_FIELDS}) are optional.
 * The reporter's text goes to R2, D1 keeps only the reference; the report is open until a moderator decides it.
 * A private Release can be reported only by those who can see it, so a report never reveals that one exists.
 */
export async function fileReport(c: AppContext, actor: Actor, input: ReportInput) {
  const { releaseId } = input;
  const { publisherId } = await reportedRelease(c, actor, releaseId);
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
    ).bind(id, releaseId, actor.sub, input.category, evidenceKey, now),
    toStatement(
      c,
      auditStatement(c, {
        actorSub: actor.sub,
        publisherId,
        action: 'report.file',
        targetId: id,
        detail: { releaseId, category: input.category },
      }),
    ),
    // A rights report holds the Release until a moderator decides (section 10.1): nothing serves or lists it
    // meanwhile.
    ...(input.category === 'rights'
      ? changeStatements({
          change: DB.prepare(
            `update releases set held_at = ?2 where id = ?1 and state = 'published' and held_at is null`,
          ).bind(releaseId, now),
          records: [outboxRecord(c, 'release.held', { releaseId, reportId: id })],
        })
      : []),
  ]);
  return { id, releaseId, category: input.category, status: 'open' as const };
}

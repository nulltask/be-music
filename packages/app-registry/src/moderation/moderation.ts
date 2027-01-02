import { eq } from 'drizzle-orm';
import * as v from 'valibot';
import { auditRecord } from '../audit.ts';
import { outboxRecord } from '../catalogs/events.ts';
import { currentActor, signInRequired, type Actor, type AppContext } from '../context.ts';
import { NextChange, runChange } from '../db/change.ts';
import type { Cell, Row } from '../db/rows.ts';
import { trackPath, type PublisherLink } from '../browse/browse.ts';
import { releases, REPORT_STATUSES } from '../db/schema.ts';
import type { Env } from '../env.ts';
import { notFound, Problem } from '../http/problem.ts';
import { releaseManifestURL, takeDown } from '../releases/publish.ts';
import type { ReportCategory } from '../releases/reports.ts';
import { moderationNoticeOf } from '../notifications/notices.ts';
import { moderatorsOf } from './moderators.ts';

export const isModerator = (env: Env, actor: Actor | null) =>
  actor !== null && !actor.anonymous && moderatorsOf(env).has(actor.sub);

/**
 * A moderator, or 404 for anyone else, signed in or not, so the admin routes never show that they exist. A sign-in that
 * Accounts could not confirm may be a moderator's, so it gets the 503 of {@link signInRequired}.
 */
export async function requireModerator(c: AppContext): Promise<Actor> {
  const actor = await currentActor(c);
  if (c.get('accountsUnavailable')) throw signInRequired(c);
  if (actor === null || !isModerator(c.env, actor)) throw new Problem(404, 'not-found', 'No such resource.');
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
  /** Whether a moderator held the Release over this report. */
  holding: boolean;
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

/** A report as the moderators' page shows it: the listing, and what the page needs to decide on it. */
export interface QueuedReport extends ReportListing {
  category: ReportCategory;
  publisher: PublisherLink;
  /** The public track page, or why the reported Release has none to open. */
  trackPage: { href: string } | { href: null; because: 'yanked' | 'held' | 'private' };
  /** The other open reports the Release is held over, which keep it held when this one is dismissed. */
  otherHolds: number;
}

/** The oldest open reports, and how many are open in all. */
export interface ModerationQueue {
  reports: QueuedReport[];
  open: number;
}

/** Reports a page of the queue holds. */
export const REPORTS_PER_PAGE = 100;

const listQuerySchema = v.object({ status: v.optional(v.picklist(REPORT_STATUSES), 'open') });

/** Reports for moderators, oldest first, with the reporter's text read from R2 (docs/registry-spec.md section 10.1). */
export async function listReports(
  c: AppContext,
  query: Readonly<Record<string, string | undefined>>,
): Promise<ReportListing[]> {
  const parsed = v.safeParse(listQuerySchema, query);
  if (!parsed.success) throw new Problem(400, 'invalid-request', 'The status is invalid.');
  return (await readReports(c, parsed.output.status)).map(({ listing }) => listing);
}

/** The open reports as the moderators' page shows them, oldest first. */
export async function moderationQueue(c: AppContext): Promise<ModerationQueue> {
  const [read, count] = await Promise.all([
    readReports(c, 'open'),
    c.env.DB.prepare(`select count(*) as open from reports where status = 'open'`).first<{ open: number }>(),
  ]);
  const reports = read.map(({ listing, row }): QueuedReport => {
    const publisher = { id: row.publisher_id, kind: row.kind, slug: row.slug, name: row.display_name };
    return {
      ...listing,
      category: row.category,
      publisher,
      trackPage:
        row.state !== 'published'
          ? { href: null, because: 'yanked' }
          : row.held_at !== null
            ? { href: null, because: 'held' }
            : row.visibility === 'private'
              ? { href: null, because: 'private' }
              : { href: trackPath(publisher, row.track_id) },
      otherHolds: row.holds - (listing.holding ? 1 : 0),
    };
  });
  return { reports, open: count?.open ?? reports.length };
}

type ReportRow = Row<'reports', 'id' | 'category' | 'status' | 'created_at' | 'reporter_sub' | 'evidence_key'> &
  Row<'releases', 'distribution_id' | 'revision' | 'state' | 'visibility' | 'held_at'> &
  Row<'tracks', 'title'> &
  Row<'publishers', 'kind' | 'slug' | 'display_name'> & {
    release_id: Cell<'releases', 'id'>;
    track_id: Cell<'tracks', 'id'>;
    publisher_id: Cell<'publishers', 'id'>;
    report_held_at: Cell<'reports', 'held_at'>;
    /** The open reports the Release is held over. */
    holds: number;
  };

async function readReports(
  c: AppContext,
  status: (typeof REPORT_STATUSES)[number],
): Promise<{ row: ReportRow; listing: ReportListing }[]> {
  const rows = await c.env.DB.prepare(
    `select rp.id, rp.category, rp.status, rp.created_at, rp.reporter_sub, rp.evidence_key,
       rp.held_at as report_held_at, r.id as release_id,
       r.distribution_id, r.revision, r.state, r.visibility, r.held_at, t.id as track_id, t.title,
       p.id as publisher_id, p.kind, p.slug, p.display_name,
       (select count(*) from reports o where o.release_id = r.id and o.held_at is not null and o.status = 'open')
         as holds
     from reports rp join releases r on r.id = rp.release_id join distributions d on d.id = r.distribution_id
       join tracks t on t.id = d.track_id join publishers p on p.id = d.publisher_id
     where rp.status = ? order by rp.created_at, rp.id limit ?`,
  )
    .bind(status, REPORTS_PER_PAGE)
    .all<ReportRow>();
  const listings: { row: ReportRow; listing: ReportListing }[] = [];
  for (const row of rows.results) {
    const evidence = (await (await c.env.ARTIFACTS?.get(row.evidence_key))?.json().catch(() => null)) as {
      details?: string;
      name?: string;
      contact?: string;
      work?: string;
      basis?: string;
    } | null;
    const listing: ReportListing = {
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
      holding: row.report_held_at !== null,
      release: {
        id: row.release_id,
        distributionId: row.distribution_id,
        revision: row.revision,
        state: row.state,
        held: row.held_at !== null,
        title: row.title,
        manifestURL: releaseManifestURL(c, row.distribution_id, row.revision),
      },
    };
    listings.push({ row, listing });
  }
  return listings;
}

export const REPORT_DECISIONS = ['hold', 'takedown', 'dismiss'] as const;
export const decisionSchema = v.strictObject({
  decision: v.picklist(REPORT_DECISIONS),
  note: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(1000))),
});

const alreadyDecided = () => new Problem(409, 'invalid-state', 'The report was already decided.');

/**
 * Holds the Release of an open report until the report is closed (section 10.1): nothing serves or lists it meanwhile.
 * The report stays open. Only a published Release can be held.
 */
async function holdRelease(
  c: AppContext,
  actor: Actor,
  reportId: string,
  release: { id: string; draftId: string },
  note: string | undefined,
) {
  const releaseId = release.id;
  const DB = c.env.DB;
  const now = c.get('deps').now();
  return runChange(DB, {
    change: DB.prepare(
      `update reports set held_at = ?2 where id = ?1 and status = 'open' and held_at is null
         and exists (select 1 from releases r where r.id = release_id and r.state = 'published')`,
    ).bind(reportId, now),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        action: 'moderation.report.hold',
        targetId: reportId,
        detail: { reportId, releaseId, note: note ?? null },
      }),
    ],
    // Another report may hold it already.
    next: new NextChange(
      DB,
      `update releases set held_at = ?2 where id = ?1 and state = 'published' and held_at is null`,
      [releaseId, now],
      {
        records: [outboxRecord(c, 'release.held', { releaseId, reportId })],
        notice: await moderationNoticeOf(DB, release, 'held', now),
      },
    ),
  });
}

/**
 * A moderator's decision on an open report (section 10.1). `hold` stops the Release's distribution and leaves the report
 * open ({@link holdRelease}); `takedown` takes the Release down for good (republishing needs a new review); `dismiss`
 * lifts the hold, once the Release is held over no other open report. The last two close the report, and all are audited
 * under the moderator's Account.
 */
export async function decideReport(
  c: AppContext,
  actor: Actor,
  reportId: string,
  input: v.InferOutput<typeof decisionSchema>,
): Promise<{ id: string; status: string }> {
  const report = await c.env.DB.prepare('select release_id, status, held_at from reports where id = ?')
    .bind(reportId)
    .first<Row<'reports', 'release_id' | 'status' | 'held_at'>>();
  if (report === null) throw notFound('The report');
  if (report.status !== 'open') throw alreadyDecided();
  const release = await c.get('db').query.releases.findFirst({ where: eq(releases.id, report.release_id) });
  if (release === undefined) throw notFound('The release');
  if (input.decision === 'hold') {
    if (report.held_at === null && !(await holdRelease(c, actor, reportId, release, input.note))) {
      throw new Problem(
        409,
        'invalid-state',
        'The report was already decided or held, or its release is no longer published.',
      );
    }
    return { id: reportId, status: 'open' };
  }
  const status = input.decision === 'takedown' ? 'resolved' : 'dismissed';
  const DB = c.env.DB;
  const takedown = input.decision === 'takedown';
  const closing = {
    change: DB.prepare(`update reports set status = ? where id = ? and status = 'open'`).bind(status, reportId),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        action: takedown ? 'moderation.report.resolve' : 'moderation.report.dismiss',
        targetId: reportId,
        detail: { reportId, releaseId: release.id, note: input.note ?? null },
      }),
    ],
  };
  const notice = await moderationNoticeOf(DB, release, takedown ? 'taken-down' : 'restored', c.get('deps').now());
  const closed = await (takedown
    ? takeDown(
        c,
        release,
        { actorSub: actor.sub, publisherId: null, action: 'moderation.takedown', reason: input.note, notice },
        closing,
      )
    : runChange(DB, {
        ...closing,
        // The hold belongs to the reports it was made over (section 10.1): it lifts only when this decision closed the
        // report and the Release is held over no other open one.
        next: new NextChange(
          DB,
          `update releases set held_at = null
           where id = ?1 and held_at is not null
             and not exists (select 1 from reports where release_id = ?1 and held_at is not null and status = 'open')`,
          [release.id],
          { records: [outboxRecord(c, 'release.restored', { releaseId: release.id })], notice },
        ),
      }));
  // Another moderator decided meanwhile, and that decision stands.
  if (!closed) throw alreadyDecided();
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
    const notice = await moderationNoticeOf(c.env.DB, release, 'taken-down', c.get('deps').now());
    await takeDown(c, release, {
      actorSub: actor.sub,
      publisherId: null,
      action: 'moderation.takedown',
      reason,
      notice,
    });
  }
  return { id: releaseId, state: 'yanked' as const };
}

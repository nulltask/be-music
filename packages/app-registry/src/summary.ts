import type { AppContext } from './context.ts';

/** How long a followed catalog counts as updated after it changed. */
export const SUMMARY_UPDATED_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The signed-in Account's totals for the Dashboard's summary (docs/registry-spec.md section 3.1): what it publishes as
 * its Artist or through its Teams, and what it follows.
 */
export interface AccountSummary {
  /** The OIDC `sub` the totals belong to, so the Dashboard shows them only to the same Account. */
  accountId: string;
  drafts: {
    /** Drafts neither published, taken down nor cancelled. */
    inProgress: number;
    /** Drafts a scan sent back (`NEEDS_FIX`) or that failed. */
    needsAttention: number;
  };
  /** Failed jobs of the current generation of a draft in progress. */
  failedJobs: number;
  published: { releases: number; packages: number; courses: number; tables: number };
  /** Open reports on the Releases of its Publishers. */
  openReports: number;
  subscriptions: {
    total: number;
    /** Followed catalogs that changed in the last {@link SUMMARY_UPDATED_WINDOW_MS}. */
    updated: number;
  };
}

const MY_PUBLISHERS = `select a.publisher_id as id from artists a join publishers p on p.id = a.publisher_id
    where a.account_sub = ?1 and p.status = 'active'
  union
  select m.team_id from team_members m join publishers p on p.id = m.team_id
    where m.account_sub = ?1 and p.status = 'active'`;

const DONE_DRAFT_STATES = `('PUBLISHED', 'YANKED', 'CANCELLED')`;

/** A registration the author's list shows: an archived one counts nowhere. */
const LISTED_DRAFT = `d.publisher_id in (select id from mine) and d.archived_at is null`;

/** The summary of `sub`, read in one batch so the totals agree with each other. */
export async function accountSummary(c: AppContext, sub: string): Promise<AccountSummary> {
  const db = c.env.DB;
  const since = c.get('deps').now() - SUMMARY_UPDATED_WINDOW_MS;
  const count = (sql: string, ...values: unknown[]) =>
    db.prepare(`with mine(id) as (${MY_PUBLISHERS}) select count(*) as n from ${sql}`).bind(sub, ...values);
  const results = await db.batch<{ n: number }>([
    count(`drafts d where ${LISTED_DRAFT} and d.state not in ${DONE_DRAFT_STATES}`),
    count(`drafts d where ${LISTED_DRAFT} and d.state in ('NEEDS_FIX', 'FAILED')`),
    count(
      `jobs j join drafts d on d.id = j.draft_id
       where ${LISTED_DRAFT} and d.state not in ${DONE_DRAFT_STATES}
         and j.generation = d.generation and j.state = 'failed'`,
    ),
    count(`distributions x where x.publisher_id in (select id from mine) and x.current_release_id is not null`),
    count(`packages x where x.owner_publisher_id in (select id from mine) and x.state = 'published'`),
    count(`courses x where x.owner_publisher_id in (select id from mine) and x.state = 'published'`),
    count(`difficulty_tables x where x.owner_publisher_id in (select id from mine) and x.state = 'published'`),
    count(
      `reports r join releases rel on rel.id = r.release_id join distributions x on x.id = rel.distribution_id
       where x.publisher_id in (select id from mine) and r.status = 'open'`,
    ),
    count(`subscriptions s where s.account_sub = ?1`),
    count(
      `subscriptions s join catalog_generations g on g.target_kind = s.target_kind and g.target_id = s.target_id
       where s.account_sub = ?1 and g.updated_at >= ?2`,
      since,
    ),
  ]);
  const [inProgress, needsAttention, failedJobs, releases, packages, courses, tables, openReports, total, updated] =
    results.map((result) => result.results[0]?.n ?? 0) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
  return {
    accountId: sub,
    drafts: { inProgress, needsAttention },
    failedJobs,
    published: { releases, packages, courses, tables },
    openReports,
    subscriptions: { total, updated },
  };
}

/**
 * The CORS headers that let the Dashboard read the summary from the browser with the Registry's session: only the
 * Accounts issuer's origin (the Dashboard), with credentials (section 3.1). Any other origin gets none.
 */
export function dashboardCORS(c: AppContext): Record<string, string> {
  const origin = c.req.header('origin');
  const issuer = c.env.AUTH_ISSUER;
  if (origin === undefined || issuer === undefined) return { vary: 'origin' };
  let dashboard: string;
  try {
    dashboard = new URL(issuer).origin;
  } catch {
    return { vary: 'origin' };
  }
  return origin === dashboard
    ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', vary: 'origin' }
    : { vary: 'origin' };
}

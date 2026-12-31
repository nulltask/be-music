import { Problem } from '../http/problem.ts';
import type { Row } from '../db/rows.ts';

/**
 * An SQL query for the held Releases that stop a publication (docs/registry-spec.md section 10.1). A rights report
 * holds one Release, and until a moderator decides it nothing brings the same work back: the held Release's
 * Distribution takes no new revision, and no Publisher publishes one of its chart files, byte for byte. The hold lasts
 * as long as the report, so the author who takes the Release down does not end it.
 *
 * Both parameters are SQL: an expression for the Distribution, and a query for the SHA-256 of the charts.
 */
export const holdsOn = (distributionId: string, charts: string) => `select hr.id
  from reports rp join releases hr on hr.id = rp.release_id
  where rp.status = 'open' and rp.category = 'rights' and hr.held_at is not null
    and (hr.distribution_id = ${distributionId} or exists (
      select 1 from release_charts hc join chart_revisions hcr on hcr.id = hc.chart_revision_id
      where hc.release_id = hr.id and hcr.sha256 in (${charts})))`;

/**
 * Refused until a moderator decides. `releaseIds` are the held Releases in the way, for a publication that waits for
 * them; the answer names neither them nor who reported them.
 */
export class ReleaseHeld extends Problem {
  readonly releaseIds: readonly string[];

  constructor(releaseIds: readonly string[] = []) {
    super(
      409,
      'release-held',
      'A release of this distribution, or one with the same chart file, is on hold until a moderator decides on a report. Publish this once that is decided.',
    );
    this.releaseIds = releaseIds;
  }
}

/** Throws {@link ReleaseHeld} if a held Release stops the publication of `charts` (SHA-256) in the Distribution. */
export async function requireNoHold(db: D1Database, distributionId: string | null, charts: readonly string[]) {
  const { results } = await db
    .prepare(holdsOn('?1', 'select value from json_each(?2)'))
    .bind(distributionId, JSON.stringify(charts))
    .all<Row<'releases', 'id'>>();
  if (results.length > 0) throw new ReleaseHeld([...new Set(results.map(({ id }) => id))]);
}

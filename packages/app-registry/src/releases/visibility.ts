import { eq } from 'drizzle-orm';
import { holdsOn, ReleaseHeld } from './holds.ts';
import { IF_CHANGED, outboxStatement } from '../catalogs/events.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import { distributions, releases, type ReleaseVisibility } from '../db/schema.ts';
import { publisherAllows } from '../drafts/access.ts';
import { notFound, Problem } from '../http/problem.ts';
import { readStoredManifest } from '../prepare/stored-manifest.ts';
import { releaseView, type ReleaseView } from './publish.ts';
import { trackNameStatements } from './track-names.ts';

/**
 * Changes who reaches a published Release (docs/registry-spec.md section 3.3): public, unlisted, or private to its
 * authors. Unlike a takedown it can be undone, and the Release and its files stay as they are. The catalogs that list
 * it are built again (`release.visibility-changed`), and every public read checks the visibility as it reads, so a
 * private Release leaves the lists, Packages, tables and downloads at once. A private Release may have left its Track
 * the names it had before, so one that is private no longer gives it its own (`./track-names.ts`). Only those who may
 * publish for its Publisher may change it; anyone else gets 404. Choosing the visibility it has changes nothing. A
 * Release taken down stays as it is (409).
 */
export async function changeReleaseVisibility(
  c: AppContext,
  actor: Actor,
  releaseId: string,
  visibility: ReleaseVisibility,
): Promise<ReleaseView> {
  const db = c.get('db');
  const row = await db.query.releases.findFirst({ where: eq(releases.id, releaseId) });
  const distribution =
    row === undefined
      ? undefined
      : await db.query.distributions.findFirst({ where: eq(distributions.id, row.distributionId) });
  const publisher =
    distribution === undefined ? undefined : await publisherAllows(c, actor, distribution.publisherId, 'publish');
  if (row === undefined || distribution === undefined || publisher === undefined) throw notFound('The release');
  if (row.state !== 'published') throw new Problem(409, 'release-taken-down', 'The release was taken down.');
  if (row.visibility === visibility) return releaseView(c, row);
  const names = row.visibility === 'private' ? await manifestNames(c, row.manifestKey) : undefined;
  const now = c.get('deps').now();
  const DB = c.env.DB;
  // Until a moderator decides on a rights report, what its hold covers reaches nobody new.
  const chartFiles = `select cr.sha256 from release_charts rc join chart_revisions cr on cr.id = rc.chart_revision_id
    where rc.release_id = releases.id`;
  const [changed] = await DB.batch([
    DB.prepare(
      `update releases set visibility = ?2 where id = ?1 and state = 'published' and visibility <> ?2
         and (?2 = 'private' or visibility = 'public' or not exists (${holdsOn('releases.distribution_id', chartFiles)}))`,
    ).bind(releaseId, visibility),
    outboxStatement(c, 'release.visibility-changed', { releaseId, visibility }, IF_CHANGED),
    DB.prepare(
      `insert into audit_events (id, actor_sub, publisher_id, action, target_id, request_id, created_at, detail_json)
       select ?, ?, ?, 'release.visibility', ?, ?, ?, ? where changes() > 0`,
    ).bind(
      newId(c),
      actor.sub,
      publisher.id,
      releaseId,
      c.get('requestId'),
      now,
      JSON.stringify({ from: row.visibility, to: visibility }),
    ),
    ...(names === undefined ? [] : trackNameStatements(c, { releaseId, trackId: distribution.trackId }, names)),
  ]);
  const after = await db.query.releases.findFirst({ where: eq(releases.id, releaseId) });
  if (changed!.meta.changes === 0 && after!.state === 'published' && after!.visibility !== visibility) {
    throw new ReleaseHeld();
  }
  return releaseView(c, after!);
}

/** What a Release's stored manifest calls its Track. */
async function manifestNames(c: AppContext, manifestKey: string) {
  const object = await c.env.ARTIFACTS?.get(manifestKey);
  if (object === null || object === undefined)
    throw new Problem(409, 'artifact-missing', 'The manifest is not stored.');
  return (await readStoredManifest(object)).track;
}

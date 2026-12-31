import { addOnPolicyStatements } from '../drafts/add-ons.ts';
import { packageGrantStatements } from '../packages/grants.ts';
import { eq } from 'drizzle-orm';
import { IF_CHANGED, outboxStatement } from '../catalogs/events.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import { distributions, releases, type AddOnPolicy, type ReleaseVisibility } from '../db/schema.ts';
import { publisherAllows } from '../drafts/access.ts';
import { notFound, Problem } from '../http/problem.ts';
import { releaseView, type ReleaseView } from './publish.ts';

/**
 * Changes who reaches a published Release (docs/registry-spec.md section 3.3): public, unlisted, or private to its
 * authors. Unlike a takedown it can be undone, and the Release and its files stay as they are. The catalogs that list
 * it are built again (`release.visibility-changed`), and every public read checks the visibility as it reads, so a
 * private Release leaves the lists, Packages, tables and downloads at once. Only those who may publish for its
 * Publisher may change it; anyone else gets 404. Choosing the visibility it has changes nothing. A Release taken down
 * stays as it is (409).
 */
export async function changeReleaseVisibility(
  c: AppContext,
  actor: Actor,
  releaseId: string,
  visibility: ReleaseVisibility,
  settings?: { publicPackageAllowed: boolean; addOnPolicy?: AddOnPolicy },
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
  // Disabled controls do not submit. Keep their stored values until the release becomes public again.
  const options = visibility === 'public' ? settings : undefined;
  if (row.visibility === visibility && !options) return releaseView(c, row);
  const grants = options
    ? packageGrantStatements(
        c,
        actor,
        publisher.id,
        releaseId,
        { scope: 'public_packages' },
        options.publicPackageAllowed,
      )
    : [];
  const policy = options?.addOnPolicy
    ? await addOnPolicyStatements(c, actor, distribution.trackId, options.addOnPolicy)
    : [];
  const now = c.get('deps').now();
  const DB = c.env.DB;
  await DB.batch([
    DB.prepare(`update releases set visibility = ?2 where id = ?1 and state = 'published' and visibility <> ?2`).bind(
      releaseId,
      visibility,
    ),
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
    ...grants,
    ...policy,
  ]);
  const after = await db.query.releases.findFirst({ where: eq(releases.id, releaseId) });
  return releaseView(c, after!);
}

import { addOnPolicyChange } from '../drafts/add-ons.ts';
import { packageGrantChange } from '../packages/grants.ts';
import { eq } from 'drizzle-orm';
import { holdsOn, ReleaseHeld } from './holds.ts';
import { auditRecord } from '../audit.ts';
import { outboxRecord } from '../catalogs/events.ts';
import type { Actor, AppContext } from '../context.ts';
import { changeStatements, runChange, type Change } from '../db/change.ts';
import { distributions, releases, type AddOnPolicy, type ReleaseVisibility } from '../db/schema.ts';
import { publisherGate } from '../drafts/access.ts';
import { TRACKS_PER_PAGE } from '../drafts/tracks.ts';
import { notFound, Problem } from '../http/problem.ts';
import { readStoredManifest } from '../prepare/stored-manifest.ts';
import { releaseView, type ReleaseView } from './publish.ts';
import { trackNamesOf, trackNameStatements } from './track-names.ts';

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
  settings?: { publicPackageAllowed: boolean; addOnPolicy?: AddOnPolicy },
  allowed = publisherGate(c, actor, 'publish'),
): Promise<ReleaseView> {
  const db = c.get('db');
  const [found] = await db
    .select({ row: releases, distribution: distributions })
    .from(releases)
    .innerJoin(distributions, eq(distributions.id, releases.distributionId))
    .where(eq(releases.id, releaseId));
  const publisher = found === undefined ? undefined : await allowed(found.distribution.publisherId);
  if (found === undefined || publisher === undefined) throw notFound('The release');
  const { row, distribution } = found;
  if (row.state !== 'published') throw new Problem(409, 'release-taken-down', 'The release was taken down.');
  // Disabled controls do not submit. Keep their stored values until the release becomes public again.
  const options = visibility === 'public' ? settings : undefined;
  if (row.visibility === visibility && options === undefined) return releaseView(c, row);
  const names = row.visibility === 'private' ? await manifestNames(c, row.manifestKey) : undefined;
  // These follow the visibility: a hold that keeps the release from the public keeps them as they were, too.
  const optionChanges: Change[] = [];
  if (options !== undefined) {
    const target = { scope: 'public_packages' } as const;
    optionChanges.push(
      packageGrantChange(c, actor, publisher.id, releaseId, target, options.publicPackageAllowed, true),
    );
    if (options.addOnPolicy !== undefined)
      optionChanges.push(await addOnPolicyChange(c, actor, distribution.trackId, options.addOnPolicy, releaseId));
  }
  const DB = c.env.DB;
  // While a moderator holds a Release over a report, what the hold covers reaches nobody new.
  const chartFiles = `select cr.sha256 from release_charts rc join chart_revisions cr on cr.id = rc.chart_revision_id
    where rc.release_id = releases.id`;
  const changed = await runChange(DB, {
    change: DB.prepare(
      `update releases set visibility = ?2 where id = ?1 and state = 'published' and visibility <> ?2
         and (?2 = 'private' or visibility = 'public' or not exists (${holdsOn('releases.distribution_id', chartFiles)}))`,
    ).bind(releaseId, visibility),
    records: [
      outboxRecord(c, 'release.visibility-changed', { releaseId, visibility }),
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: publisher.id,
        action: 'release.visibility',
        targetId: releaseId,
        detail: { from: row.visibility, to: visibility },
      }),
    ],
    after: [
      ...(names === undefined ? [] : trackNameStatements(c, { releaseId, trackId: distribution.trackId }, names)),
      ...optionChanges.flatMap((change) => changeStatements(DB, change)),
    ],
  });
  if (changed) return releaseView(c, { ...row, visibility });
  const after = await db.query.releases.findFirst({ where: eq(releases.id, releaseId) });
  if (after!.state === 'published' && after!.visibility !== visibility) {
    throw new ReleaseHeld();
  }
  return releaseView(c, after!);
}

/**
 * Releases one request may change: every track a page of the author's list shows. D1 takes 1,000 queries from a request,
 * where a batch counts as one. Each Release takes two, which leaves room for the outbox events the request delivers.
 */
export const MAX_BULK_RELEASES = TRACKS_PER_PAGE;

/** Releases changed at the same time; the rest of a bulk change waits for them. */
const BULK_CHANGES_IN_FLIGHT = 5;

/**
 * Changes who reaches several published Releases, each as {@link changeReleaseVisibility} does and on its own: one that
 * cannot change, as it is on hold or was taken down, leaves the others changed. Returns those that did not change.
 */
export async function changeReleaseVisibilities(
  c: AppContext,
  actor: Actor,
  releaseIds: readonly string[],
  visibility: ReleaseVisibility,
): Promise<{ failed: string[] }> {
  const ids = [...new Set(releaseIds)];
  if (ids.length > MAX_BULK_RELEASES)
    throw new Problem(422, 'invalid-body', `Change at most ${MAX_BULK_RELEASES} releases at a time.`);
  const allowed = publisherGate(c, actor, 'publish');
  const failed: string[] = [];
  for (let start = 0; start < ids.length; start += BULK_CHANGES_IN_FLIGHT) {
    await Promise.all(
      ids.slice(start, start + BULK_CHANGES_IN_FLIGHT).map(async (id) => {
        try {
          await changeReleaseVisibility(c, actor, id, visibility, undefined, allowed);
        } catch (error) {
          if (!(error instanceof Problem)) throw error;
          failed.push(id);
        }
      }),
    );
  }
  return { failed };
}

/** What a Release's stored manifest calls its Track. */
async function manifestNames(c: AppContext, manifestKey: string) {
  const object = await c.env.ARTIFACTS?.get(manifestKey);
  if (object === null || object === undefined)
    throw new Problem(409, 'artifact-missing', 'The manifest is not stored.');
  return trackNamesOf(await readStoredManifest(object));
}

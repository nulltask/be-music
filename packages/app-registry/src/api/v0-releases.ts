import type { Hono } from 'hono';
import { changeReleaseVisibility } from '../releases/visibility.ts';
import { visibilitySchema } from '../http/visibility.ts';
import { resolvePage } from '../browse/page-subject.ts';
import type { Row } from '../db/rows.ts';
import { RELEASE_VISIBILITIES } from '../db/schema.ts';
import { processOutbox } from '../catalogs/outbox.ts';
import { requireAccount, type AppContext, type AppEnv } from '../context.ts';
import { requireIfMatch } from '../drafts/drafts.ts';
import { readJSONBody } from '../http/body.ts';
import { runIdempotent } from '../http/idempotency.ts';
import { Problem } from '../http/problem.ts';
import { publicRead } from '../http/public-read.ts';
import { publishDraft, publishSchema, yankRelease, yankSchema } from '../releases/publish.ts';
import {
  distributionView,
  publicReleaseView,
  resolveCharts,
  searchTracks,
  serveReleaseManifest,
  trackView,
} from '../releases/read.ts';
import { fileReport, reportSchema } from '../releases/reports.ts';
import { privateJSON, uuidParam } from './v0.ts';
import { newestReleases, offeredPackages } from '../discover/discover.ts';

/** Delivers the outbox after the response, so catalogs follow a publication change at once; the Cron retries. */
export function deliverOutbox(c: AppContext): void {
  const deps = c.get('deps');
  deps.runInBackground(c, () => processOutbox({ env: c.env, now: deps.now }));
}

/** Public answers that change when a Release is published or taken down: cached only briefly. */
const SHORT_PUBLIC_CACHE = 'public, max-age=60';

/**
 * Publishing, taking down, and the public reads of Releases (docs/registry-spec.md sections 7 and 8): Distributions,
 * manifests, chart resolution, track search and reports.
 */
export function mountReleaseRoutes(v0: Hono<AppEnv>): void {
  v0.post('/drafts/:id/publish', async (c) => {
    const actor = await requireAccount(c);
    const draftId = uuidParam(c, 'id');
    const generation = requireIfMatch(c.req.header('if-match'));
    const { visibility } = await readJSONBody(c.req.raw, publishSchema);
    return runIdempotent(c, actor, 'draft.publish', { draftId, generation, visibility }, async () => {
      const release = await publishDraft(c, actor, draftId, generation, visibility);
      deliverOutbox(c);
      return { status: 201, body: release };
    });
  });

  v0.post('/releases/:id/yank', async (c) => {
    const actor = await requireAccount(c);
    const { reason } = await readJSONBody(c.req.raw, yankSchema);
    const release = await yankRelease(c, actor, uuidParam(c, 'id'), reason);
    deliverOutbox(c);
    return privateJSON(c, release);
  });

  v0.put('/releases/:id/visibility', async (c) => {
    const actor = await requireAccount(c);
    const { visibility } = await readJSONBody(c.req.raw, visibilitySchema(RELEASE_VISIBILITIES));
    const release = await changeReleaseVisibility(c, actor, uuidParam(c, 'id'), visibility);
    deliverOutbox(c);
    return privateJSON(c, release);
  });

  publicRead(v0, '/distributions/:id', async (c) => {
    // The answer depends on who asks (private Releases), so no shared cache keeps it.
    return privateJSON(c, await distributionView(c, uuidParam(c, 'id')));
  });

  publicRead(v0, '/releases/:id', async (c) => {
    const view = await publicReleaseView(c, uuidParam(c, 'id'));
    c.header('cache-control', SHORT_PUBLIC_CACHE);
    return c.json(view);
  });

  publicRead(v0, '/distributions/:id/releases/:revision/manifest', async (c) => {
    const revision = c.req.param('revision');
    if (!/^[1-9]\d{0,8}$/.test(revision)) throw new Problem(404, 'not-found', 'No such release.');
    return serveReleaseManifest(c, uuidParam(c, 'id'), Number(revision));
  });

  // A Release by its ID alone, so a link or an embed (`/embed/?release=<id>` on Be-Music Play) needs no Distribution.
  // The manifest's URLs are absolute (section 4.4), so serving it here reads the same as from its canonical URL. It is
  // the current one: a reader that names no digest is to see the uses allowed now.
  publicRead(v0, '/releases/:id/manifest', async (c) => {
    const row = await c.env.DB.prepare(
      'select distribution_id, revision, metadata_manifest_digest from releases where id = ?',
    )
      .bind(uuidParam(c, 'id'))
      .first<Row<'releases', 'distribution_id' | 'revision' | 'metadata_manifest_digest'>>();
    if (row === null) throw new Problem(404, 'not-found', 'No such release.');
    const digest = c.req.query('metadata') ?? row.metadata_manifest_digest ?? undefined;
    return serveReleaseManifest(c, row.distribution_id, row.revision, digest);
  });

  publicRead(v0, '/charts/resolve', async (c) => {
    c.header('cache-control', SHORT_PUBLIC_CACHE);
    return c.json(await resolveCharts(c, c.req.query()));
  });

  // A public page's URL has a slug; what follows or adds its subject needs the ID (section 3.5).
  publicRead(v0, '/pages/resolve', async (c) => {
    const subject = await resolvePage(c, c.req.query());
    c.header('cache-control', SHORT_PUBLIC_CACHE);
    return c.json(subject);
  });

  publicRead(v0, '/tracks', async (c) => {
    c.header('cache-control', SHORT_PUBLIC_CACHE);
    return c.json(await searchTracks(c, c.req.query()));
  });

  // Be-Music Play's "Discover the Registry" folder (src/discover/discover.ts).
  publicRead(v0, '/discover/new', async (c) => {
    c.header('cache-control', 'no-store');
    return c.json(await newestReleases({ env: c.env, now: c.get('deps').now }, c.req.query()));
  });

  publicRead(v0, '/discover/packages', async (c) => {
    c.header('cache-control', 'no-store');
    return c.json(await offeredPackages(c, c.req.query()));
  });

  publicRead(v0, '/tracks/:id', async (c) => {
    c.header('cache-control', SHORT_PUBLIC_CACHE);
    return c.json(await trackView(c, uuidParam(c, 'id')));
  });

  v0.post('/reports', async (c) => {
    const actor = await requireAccount(c);
    const input = await readJSONBody(c.req.raw, reportSchema);
    return runIdempotent(c, actor, 'report.file', input, async () => {
      const report = await fileReport(c, actor, input);
      deliverOutbox(c);
      return { status: 201, body: report };
    });
  });
}

import type { Hono } from 'hono';
import { releaseShareLinks } from '../browse/browse.ts';
import type { AppContext, AppEnv } from '../context.ts';
import { listMyCourses } from '../courses/courses.ts';
import { draftView } from '../drafts/drafts.ts';
import { scanReportOf } from '../drafts/jobs.ts';
import { earlierRevisions, listMyTracks, publishedTitleOf, trackOverview } from '../drafts/tracks.ts';
import { uploadsOfDraft } from '../drafts/uploads.ts';
import { Problem } from '../http/problem.ts';
import { scoreboardOrigin } from '../http/scoreboard-origin.ts';
import { requireModerator } from '../moderation/moderation.ts';
import { listMyPackages, packageOverview, releaseSummaries } from '../packages/listing.ts';
import { packageOfPublisher } from '../packages/packages.ts';
import { createModeratorPreview } from '../prepare/preview.ts';
import { searchArtists } from '../publishers/artists.ts';
import type { PublisherView } from '../publishers/publishers.ts';
import { searchTeams } from '../publishers/teams.ts';
import { releaseOfDraft } from '../releases/publish.ts';
import { listMyTables } from '../tables/tables.ts';
import { adminText } from './admin-text.ts';
import { browseText } from './browse-text.ts';
import { ADMIN_STUDIO_PATH, moderatedStudioPath } from './layout.ts';
import {
  moderatedCoursesBody,
  moderatedDraftBody,
  moderatedDraftTitle,
  moderatedOverviewBody,
  moderatedPackageBody,
  moderatedPackagesBody,
  moderatedTablesBody,
  moderatedTracksBody,
  publisherLookupBody,
} from './moderated-studio-pages.ts';
import { frameFor, idParam, orNotFound, page, UUID } from './page-kit.ts';
import { STUDIO_ROWS } from './studio-pages.ts';

/** The Artists, and the Teams, a lookup shows at most. */
const LOOKUP_ROWS = 20;

/** The active Publisher the path names, whoever owns it. */
async function publisherParam(c: AppContext): Promise<PublisherView> {
  const row = await c.env.DB.prepare(
    `select id, kind, slug, display_name as displayName from publishers where id = ? and status = 'active'`,
  )
    .bind(idParam(c))
    .first<PublisherView>();
  if (row === null) throw new Problem(404, 'not-found', 'No such page.');
  return row;
}

/** The draft the path names, if it is the Publisher's. */
async function draftOf(c: AppContext, publisher: PublisherView) {
  const id = c.req.param('draftId') ?? '';
  const draft = UUID.test(id)
    ? await c.get('db').query.drafts.findFirst({
        where: (drafts, { and, eq }) => and(eq(drafts.id, id), eq(drafts.publisherId, publisher.id)),
      })
    : undefined;
  if (draft === undefined) throw new Problem(404, 'not-found', 'No such page.');
  return draft;
}

/**
 * The Studio of any Publisher, for moderators to read (docs/registry-spec.md section 10.1); anyone else finds no such
 * page. The routes only answer GET, and the author's own routes and API go on refusing a moderator.
 */
export function mountModeratedStudioPages(pages: Hono<AppEnv>): void {
  const base = moderatedStudioPath(':id');

  pages.get(ADMIN_STUDIO_PATH, async (c) => {
    const actor = await requireModerator(c);
    const q = c.req.query('q')?.trim().replace(/^@/, '').slice(0, 64) || undefined;
    const [frame, artists, teams] = await Promise.all([
      frameFor(c, actor),
      q === undefined ? [] : searchArtists(c, { q }, LOOKUP_ROWS).then(({ items }) => items),
      q === undefined ? [] : searchTeams(c, { q }, LOOKUP_ROWS).then(({ items }) => items),
    ]);
    const input = { issuer: c.env.AUTH_ISSUER, q, publishers: [...artists, ...teams] };
    return page(c, frame, adminText(frame.locale).studio.heading, publisherLookupBody(frame.locale, input));
  });

  pages.get(base, async (c) => {
    const actor = await requireModerator(c);
    const publisher = await publisherParam(c);
    const frame = await frameFor(c, actor);
    const [tracks, packages, courses, tables] = await Promise.all([
      trackOverview(c, 'moderator', publisher.id, STUDIO_ROWS),
      packageOverview(c, 'moderator', publisher.id, STUDIO_ROWS, true),
      frame.showCoursesAndTables
        ? listMyCourses(c, 'moderator', { publisherId: publisher.id, takenDown: true }).then((list) => list.courses)
        : [],
      frame.showCoursesAndTables
        ? listMyTables(c, 'moderator', { publisherId: publisher.id, takenDown: true }).then((list) => list.tables)
        : [],
    ]);
    return page(
      c,
      frame,
      `${publisher.displayName} · ${browseText(frame.locale).nav.studio}`,
      moderatedOverviewBody(frame.locale, publisher, {
        issuer: c.env.AUTH_ISSUER,
        showCoursesAndTables: frame.showCoursesAndTables,
        tracks,
        packages,
        courses,
        tables,
      }),
    );
  });

  pages.get(`${base}/tracks`, async (c) => {
    const actor = await requireModerator(c);
    const publisher = await publisherParam(c);
    const frame = await frameFor(c, actor);
    const q = c.req.query('q')?.trim().slice(0, 64) || undefined;
    const list = await listMyTracks(c, 'moderator', {
      publisherId: publisher.id,
      cursor: c.req.query('cursor') || undefined,
      q,
      takenDown: true,
    });
    const body = moderatedTracksBody(frame.locale, publisher, { list, q, issuer: c.env.AUTH_ISSUER });
    return page(c, frame, browseText(frame.locale).mine.tracks, body);
  });

  pages.get(`${base}/packages`, async (c) => {
    const actor = await requireModerator(c);
    const publisher = await publisherParam(c);
    const frame = await frameFor(c, actor);
    const list = await listMyPackages(c, 'moderator', {
      publisherId: publisher.id,
      cursor: c.req.query('cursor') || undefined,
      takenDown: true,
    });
    const body = moderatedPackagesBody(frame.locale, publisher, { list, issuer: c.env.AUTH_ISSUER });
    return page(c, frame, browseText(frame.locale).mine.packages, body);
  });

  for (const kind of ['courses', 'tables'] as const) {
    pages.get(`${base}/${kind}`, async (c) => {
      const actor = await requireModerator(c);
      if (c.env.SHOW_COURSES_AND_TABLES !== 'true') return c.notFound();
      const publisher = await publisherParam(c);
      const frame = await frameFor(c, actor);
      const issuer = c.env.AUTH_ISSUER;
      const body =
        kind === 'courses'
          ? moderatedCoursesBody(frame.locale, publisher, {
              courses: (await listMyCourses(c, 'moderator', { publisherId: publisher.id, takenDown: true })).courses,
              issuer,
            })
          : moderatedTablesBody(frame.locale, publisher, {
              tables: (await listMyTables(c, 'moderator', { publisherId: publisher.id, takenDown: true })).tables,
              issuer,
            });
      return page(c, frame, browseText(frame.locale).mine[kind], body);
    });
  }

  pages.get(`${base}/drafts/:draftId`, async (c) => {
    const actor = await requireModerator(c);
    const publisher = await publisherParam(c);
    const draft = await draftOf(c, publisher);
    const [frame, view, uploads, scan, release, publishedTitle] = await Promise.all([
      frameFor(c, actor),
      draftView(c, draft, publisher),
      uploadsOfDraft(c, draft.id),
      orNotFound(scanReportOf(c, draft.id)),
      releaseOfDraft(c, draft.id),
      draft.distributionId === null ? null : publishedTitleOf(c.env.DB, draft.distributionId),
    ]);
    const input = {
      issuer: c.env.AUTH_ISSUER,
      draft: view,
      uploads,
      report: scan?.report ?? null,
      release,
      earlier:
        release === null || draft.distributionId === null
          ? []
          : await earlierRevisions(c, draft.distributionId, release.revision),
      scoreboardOrigin: scoreboardOrigin(c.env, c.req.url),
      ...(publishedTitle === null ? {} : { publishedTitle }),
      ...(release === null ? {} : { share: await releaseShareLinks(c, release, publisher) }),
      ...(draft.state === 'READY'
        ? { previewURL: `${moderatedStudioPath(publisher.id)}/drafts/${draft.id}/preview-embed` }
        : {}),
    };
    return page(c, frame, moderatedDraftTitle(frame.locale, input), moderatedDraftBody(frame.locale, input));
  });

  // The page's frame of Be-Music Play's embed: a fresh preview link each time the frame loads, as on the author's page.
  pages.get(`${base}/drafts/:draftId/preview-embed`, async (c) => {
    await requireModerator(c);
    const preview = await createModeratorPreview(c, await draftOf(c, await publisherParam(c)));
    c.header('cache-control', 'private, no-store');
    return c.redirect(preview.embedURL, 302);
  });

  pages.get(`${base}/packages/:packageId`, async (c) => {
    const actor = await requireModerator(c);
    const publisher = await publisherParam(c);
    const id = c.req.param('packageId');
    if (!UUID.test(id)) throw new Problem(404, 'not-found', 'No such page.');
    const [frame, found] = await Promise.all([frameFor(c, actor), packageOfPublisher(c, publisher.id, id)]);
    const releases = await releaseSummaries(
      c,
      found.draft.entries.map((entry) => entry.releaseId),
    );
    const body = moderatedPackageBody(frame.locale, publisher, { ...found, releases, issuer: c.env.AUTH_ISSUER });
    return page(c, frame, found.draft.title, body);
  });
}

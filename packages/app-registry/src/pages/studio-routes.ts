import type { Hono } from 'hono';
import type { AppEnv } from '../context.ts';
import { listMyCourses } from '../courses/courses.ts';
import { trackOverview } from '../drafts/tracks.ts';
import { packageOverview } from '../packages/listing.ts';
import { listMyTables } from '../tables/tables.ts';
import { transferCounts } from '../transfers/transfers.ts';
import { browseText } from './browse-text.ts';
import { STUDIO_TRACKS_PATH, STUDIO_PATH } from './layout.ts';
import { authorOrSignIn, frameFor, page } from './page-kit.ts';
import { STUDIO_ROWS, studioBody } from './studio-pages.ts';

/**
 * Studio's overview (docs/registry-spec.md section 3.1): what the Publisher the Account acts as is working on. An
 * Account with no Publisher yet goes on to its registrations, which make its Artist.
 */
export function mountStudioPages(pages: Hono<AppEnv>): void {
  pages.get(STUDIO_PATH, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const frame = await frameFor(c, author.actor);
    const context = frame.context;
    if (context === undefined) return c.redirect(STUDIO_TRACKS_PATH, 302);
    const publisherId = context.current.id;
    const [tracks, packages, courses, tables, transfers] = await Promise.all([
      trackOverview(c, author.actor, publisherId, STUDIO_ROWS),
      packageOverview(c, author.actor, publisherId, STUDIO_ROWS),
      frame.showCoursesAndTables ? listMyCourses(c, author.actor, { publisherId }).then((list) => list.courses) : [],
      frame.showCoursesAndTables ? listMyTables(c, author.actor, { publisherId }).then((list) => list.tables) : [],
      transferCounts(c, author.actor),
    ]);
    return page(
      c,
      frame,
      browseText(frame.locale).nav.studio,
      studioBody(frame.locale, {
        issuer: c.env.AUTH_ISSUER,
        showCoursesAndTables: frame.showCoursesAndTables,
        context,
        tracks,
        packages,
        courses,
        tables,
        transfers,
      }),
    );
  });
}

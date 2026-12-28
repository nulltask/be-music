import type { Hono } from 'hono';
import type { AppEnv } from '../context.ts';
import { listMyCourses } from '../courses/courses.ts';
import { listMyDrafts } from '../drafts/list.ts';
import { listMyPackages } from '../packages/listing.ts';
import { listMyTables } from '../tables/tables.ts';
import { browseText } from './browse-text.ts';
import { STUDIO_TRACKS_PATH, STUDIO_PATH } from './layout.ts';
import { authorOrSignIn, frameFor, page } from './page-kit.ts';
import { studioBody } from './studio-pages.ts';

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
    const [drafts, packages, courses, tables] = await Promise.all([
      listMyDrafts(c, author.actor, { publisherId, includePublication: true }),
      listMyPackages(c, author.actor, publisherId),
      frame.showCoursesAndTables ? listMyCourses(c, author.actor, publisherId) : [],
      frame.showCoursesAndTables ? listMyTables(c, author.actor, publisherId) : [],
    ]);
    return page(
      c,
      frame,
      browseText(frame.locale).nav.studio,
      studioBody(frame.locale, {
        issuer: c.env.AUTH_ISSUER,
        showCoursesAndTables: frame.showCoursesAndTables,
        context,
        drafts,
        packages,
        courses,
        tables,
      }),
    );
  });
}

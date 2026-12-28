import type { Hono } from 'hono';
import { browseArtists, browseTracks } from '../browse/browse.ts';
import { registryCounts } from '../browse/counts.ts';
import { currentActor, type AppContext, type AppEnv } from '../context.ts';
import { searchCourses } from '../courses/courses.ts';
import { searchPackages } from '../packages/packages.ts';
import { parseSearchQuery } from '../publishers/publishers.ts';
import { searchTables } from '../tables/tables.ts';
import { browseText } from './browse-text.ts';
import { courseRowItems, packageRowItems, trackRowItems, visitor } from './browse-routes.ts';
import { landingBody, searchBody, SEARCH_PATH, type HomeLists } from './home-pages.ts';
import { frameFor, page } from './page-kit.ts';

/** How many of the newest tracks and Packages the front page shows; the side lists show fewer. */
const HOME_MAIN_ROWS = 8;
const HOME_SIDE_ROWS = 5;
/** How many of each list's matches the search page shows before it links the whole list. */
const SEARCH_ROWS = 5;

/** The first `main` tracks and Packages and the first `side` of the other lists, matching `q` when given. */
async function homeLists(
  c: AppContext,
  q: string | undefined,
  main: number,
  side: number,
): Promise<{ lists: HomeLists; more: Set<keyof HomeLists> }> {
  const query = q === undefined ? {} : { q };
  const showCoursesAndTables = c.env.SHOW_COURSES_AND_TABLES === 'true';
  const empty = { items: [], nextCursor: null };
  const [tracks, packages, courses, tables, artists] = await Promise.all([
    browseTracks(c, query, main),
    searchPackages(c, { ...query, limit: main }),
    showCoursesAndTables ? searchCourses(c, { ...query, limit: side }) : empty,
    showCoursesAndTables ? searchTables(c, { ...query, limit: side }) : empty,
    browseArtists(c, query, side),
  ]);
  const [trackItems, packageItems] = await Promise.all([
    trackRowItems(c, tracks.items),
    packageRowItems(c, packages.items),
  ]);
  const more = new Set<keyof HomeLists>();
  for (const [key, result] of [
    ['tracks', tracks],
    ['packages', packages],
    ['courses', courses],
    ['tables', tables],
    ['artists', artists],
  ] as const) {
    if (result.nextCursor !== null) more.add(key);
  }
  return {
    lists: {
      tracks: trackItems,
      packages: packageItems,
      courses: courseRowItems(c, courses.items),
      tables: tables.items,
      artists: artists.items,
    },
    more,
  };
}

/**
 * The front page and the search over every public list (docs/registry-spec.md section 3.5). Both are the same for
 * everyone; the front page only changes the way in to Studio by who reads it.
 */
export function mountHomePages(pages: Hono<AppEnv>): void {
  pages.get('/', async (c) => {
    const actor = await currentActor(c);
    const [frame, { lists }, counts] = await Promise.all([
      frameFor(c, actor),
      homeLists(c, undefined, HOME_MAIN_ROWS, HOME_SIDE_ROWS),
      registryCounts(c),
    ]);
    const viewer = actor === null ? 'visitor' : actor.anonymous ? 'guest' : 'author';
    return page(
      c,
      frame,
      'Be-Music Registry',
      landingBody(frame.locale, {
        ...lists,
        showCoursesAndTables: frame.showCoursesAndTables,
        issuer: c.env.AUTH_ISSUER,
        viewer,
        counts,
      }),
    );
  });

  pages.get(SEARCH_PATH, async (c) => {
    const q = parseSearchQuery({ q: c.req.query('q') }).q || undefined;
    const frame = await frameFor(c, await visitor(c));
    const found = q === undefined ? undefined : await homeLists(c, q, SEARCH_ROWS, SEARCH_ROWS);
    return page(
      c,
      frame,
      browseText(frame.locale).search,
      searchBody(frame.locale, {
        issuer: c.env.AUTH_ISSUER,
        ...(q === undefined ? {} : { q }),
        tracks: [],
        packages: [],
        courses: [],
        tables: [],
        artists: [],
        ...found?.lists,
        more: found?.more ?? new Set(),
      }),
    );
  });
}

import type { AppContext } from '../context.ts';
import { loadCourse, loadCourseBySlug } from '../courses/courses.ts';
import { notFound, Problem } from '../http/problem.ts';
import { loadPackageBySlug, loadPublisherBySlug } from '../packages/listing.ts';
import { loadServedTable } from '../tables/tables.ts';
import { loadPublisherLink } from './browse.ts';

/**
 * What a public page is about, by the path in its address (docs/registry-spec.md section 3.5). The page's path has the
 * slug, while a catalog and an add link need the ID, so Be-Music Play asks here when a player pastes a page's URL.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface PageSubject {
  type: 'artist' | 'team' | 'package' | 'course' | 'table';
  id: string;
  name: string;
}

/**
 * The slug a path's segment names, lowercase; `undefined` when it can be none. Package and Team slugs are narrower, but
 * an Artist's is its Accounts handle: up to 64 characters without spaces or slashes.
 */
export function pageSlug(segment: string): string | undefined {
  if (segment.length === 0 || segment.length > 64 || /[\s/\p{Cc}]/u.test(segment)) return undefined;
  return segment.toLowerCase();
}

const PAGE_TYPES: Readonly<Record<string, PageSubject['type']>> = {
  artists: 'artist',
  // `/users/{handle}` is an Artist's page too.
  users: 'artist',
  teams: 'team',
  packages: 'package',
  courses: 'course',
  tables: 'table',
};

/** The kind and slug of the page at `path` (`/artists/{slug}`, `/tables/{slug}/`…), or `undefined` for another path. */
export function parsePagePath(path: string): { type: PageSubject['type']; slug: string } | undefined {
  const [, section, segment, ...rest] = path.split('/');
  if (path[0] !== '/' || section === undefined || segment === undefined || rest.join('') !== '' || rest.length > 1) {
    return undefined;
  }
  const type = Object.hasOwn(PAGE_TYPES, section) ? PAGE_TYPES[section] : undefined;
  let slug: string | undefined;
  try {
    slug = pageSlug(decodeURIComponent(segment));
  } catch {
    return undefined;
  }
  return type === undefined || slug === undefined ? undefined : { type, slug };
}

/** Reads by slug, then by ID where the page answers its ID too. */
async function bySlugOrId<T>(slug: string, bySlug: () => Promise<T>, byId: () => Promise<T | undefined>): Promise<T> {
  try {
    return await bySlug();
  } catch (error) {
    const found = UUID.test(slug) ? await byId() : undefined;
    if (found === undefined) throw error;
    return found;
  }
}

/** The subject of the public page at `path`, as anyone may read it: 400 for a missing path, 404 for no such page. */
export async function resolvePage(
  c: AppContext,
  { path }: Readonly<Record<string, string | undefined>>,
): Promise<PageSubject> {
  if (path === undefined || path === '') throw new Problem(400, 'invalid-request', 'Give the path of a public page.');
  const page = parsePagePath(path);
  if (page === undefined) throw notFound('The page');
  const { type, slug } = page;
  const subject = ({ id, name }: { id: string; name: string }): PageSubject => ({ type, id, name });
  switch (type) {
    case 'artist':
    case 'team':
      return subject(
        await bySlugOrId(
          slug,
          () => loadPublisherBySlug(c, type, slug),
          () => loadPublisherLink(c, type, slug),
        ),
      );
    case 'package': {
      const { package: pkg } = await loadPackageBySlug(c, null, slug);
      return subject({ id: pkg.id, name: pkg.title });
    }
    case 'course':
      return subject(
        await bySlugOrId(
          slug,
          async () => (await loadCourseBySlug(c, null, slug)).course,
          () => loadCourse(c, null, slug),
        ),
      );
    case 'table':
      return subject((await loadServedTable(c, slug)).table);
  }
}

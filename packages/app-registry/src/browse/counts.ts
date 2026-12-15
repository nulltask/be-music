import { LISTED_RELEASE } from '../catalogs/build.ts';
import type { AppContext } from '../context.ts';

/** How many of each kind the public lists hold, as the front page counts them. */
export interface RegistryCounts {
  tracks: number;
  packages: number;
  courses: number;
  tables: number;
  artists: number;
}

/** The tracks `/tracks` lists: a listed current Release that is not an add-on, of an active Publisher. */
const LISTED_TRACKS = `select t.id from tracks t join publishers p on p.id = t.publisher_id
    join distributions d on d.track_id = t.id join releases r on r.id = d.current_release_id
  where ${LISTED_RELEASE} and p.status = 'active'
    and not exists (select 1 from drafts ad where ad.id = r.draft_id and ad.add_on_release_id is not null)`;

/** A public, published row of `table` (aliased `x`) owned by an active Publisher, as its search lists it. */
const published = (table: string) =>
  `select count(*) from ${table} x join publishers p on p.id = x.owner_publisher_id
   where x.state = 'published' and x.visibility = 'public' and p.status = 'active'`;

/** A Publisher that owns something public, as `/artists` lists it. */
const OWNS_PUBLIC = (table: string) =>
  `exists (select 1 from ${table} where owner_publisher_id = p.id and state = 'published' and visibility = 'public')`;

/**
 * The size of each public list in one query: what `/tracks`, `/packages`, `/courses`, `/difficulty-tables` and
 * `/artists` find without a search.
 */
export async function registryCounts(c: AppContext): Promise<RegistryCounts> {
  const row = await c.env.DB.prepare(
    `select
       (select count(*) from (${LISTED_TRACKS})) as tracks,
       (${published('packages')}) as packages,
       (${published('courses')}) as courses,
       (${published('difficulty_tables')}) as tables,
       (select count(*) from publishers p where p.kind in ('artist', 'team') and p.status = 'active' and (
          exists (select 1 from distributions d join releases r on r.id = d.current_release_id
                  where d.publisher_id = p.id and ${LISTED_RELEASE})
          or ${OWNS_PUBLIC('courses')} or ${OWNS_PUBLIC('packages')} or ${OWNS_PUBLIC('difficulty_tables')})) as artists`,
  ).first<RegistryCounts>();
  return row ?? { tracks: 0, packages: 0, courses: 0, tables: 0, artists: 0 };
}

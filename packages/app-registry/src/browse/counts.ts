import { LISTED_RELEASE } from '../catalogs/build.ts';
import type { AppContext } from '../context.ts';
import type { Row } from '../db/rows.ts';

/** How old the stored counts get before a reader has them taken again. Counting reads every public row. */
export const COUNTS_MAX_AGE_MS = 5 * 60 * 1000;

/** How many of each kind the public lists hold, as the front page counts them. */
export interface RegistryCounts {
  tracks: number;
  packages: number;
  courses: number;
  tables: number;
  artists: number;
}

/** The tracks `/tracks` lists: a listed current Release that is not an add-on, of an active Publisher. */
const LISTED_TRACKS = `select t.id from tracks t
    join distributions d on d.track_id = t.id join releases r on r.id = d.current_release_id
  where ${LISTED_RELEASE}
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
 * `/artists` find without a search. It reads every public row, so a page shows `registryCounts` instead.
 */
export async function countPublicLists(db: D1Database): Promise<RegistryCounts> {
  const row = await db
    .prepare(
      `select
       (select count(*) from (${LISTED_TRACKS})) as tracks,
       (${published('packages')}) as packages,
       (${published('courses')}) as courses,
       (${published('difficulty_tables')}) as tables,
       (select count(*) from publishers p where p.kind in ('artist', 'team') and p.status = 'active' and (
          exists (select 1 from distributions d join releases r on r.id = d.current_release_id
                  where d.publisher_id = p.id and ${LISTED_RELEASE})
          or ${OWNS_PUBLIC('courses')} or ${OWNS_PUBLIC('packages')} or ${OWNS_PUBLIC('difficulty_tables')})) as artists`,
    )
    .first<RegistryCounts>();
  return row ?? { tracks: 0, packages: 0, courses: 0, tables: 0, artists: 0 };
}

const storeCounts = (db: D1Database, counts: RegistryCounts, now: number) =>
  db
    .prepare(
      `insert into registry_counts (id, tracks, packages, courses, tables, artists, counted_at)
       values (1, ?1, ?2, ?3, ?4, ?5, ?6)
       on conflict (id) do update set tracks = ?1, packages = ?2, courses = ?3, tables = ?4, artists = ?5,
         counted_at = ?6`,
    )
    .bind(counts.tracks, counts.packages, counts.courses, counts.tables, counts.artists, now)
    .run();

/**
 * Counts the lists again when the stored counts are older than `COUNTS_MAX_AGE_MS`, for the Cron and after a page that
 * showed old ones. The first to move `counted_at` counts, so many readers at once start one count, not one each.
 */
export async function refreshRegistryCounts(db: D1Database, now: number): Promise<void> {
  const claimed = await db
    .prepare('update registry_counts set counted_at = ?1 where id = 1 and counted_at <= ?2')
    .bind(now, now - COUNTS_MAX_AGE_MS)
    .run();
  if (claimed.meta.changes > 0) await storeCounts(db, await countPublicLists(db), now);
}

/**
 * The stored counts, which the front page shows. Old ones are shown as they are and taken again after the response, so
 * only the very first reader waits for a count.
 */
export async function registryCounts(c: AppContext): Promise<RegistryCounts> {
  const db = c.env.DB;
  const { now, runInBackground } = c.get('deps');
  const stored = await db
    .prepare('select tracks, packages, courses, tables, artists, counted_at from registry_counts where id = 1')
    .first<Row<'registry_counts', 'tracks' | 'packages' | 'courses' | 'tables' | 'artists' | 'counted_at'>>();
  if (stored === null) {
    const counts = await countPublicLists(db);
    await storeCounts(db, counts, now());
    return counts;
  }
  const { counted_at: countedAt, ...counts } = stored;
  if (countedAt <= now() - COUNTS_MAX_AGE_MS) runInBackground(c, () => refreshRegistryCounts(db, now()));
  return counts;
}

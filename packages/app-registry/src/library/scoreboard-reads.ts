import {
  bindingFingerprints,
  type RegistryChartEntry,
  type RegistryChartPictures,
  type RegistryChartTrack,
  type RegistryCourseLink,
  type RegistryPublishedTable,
} from '@be-music/registry-schema';
import {
  catalogEntryOf,
  LISTED_COLUMNS,
  LISTED_RELEASE,
  type CatalogContext,
  type ListedRow,
} from '../catalogs/build.ts';
import type { Env } from '../env.ts';
import { releasePictures } from '../releases/release-pictures.ts';
import { issuerOf } from '../prepare/run.ts';
import type { Cell, Row } from '../db/rows.ts';

/** The most tracks one chart names: the page links them, so a handful is plenty. */
export const MAX_TRACKS_PER_CHART = 5;

/** The most Courses one course fingerprint names. */
export const MAX_COURSES_PER_FINGERPRINT = 5;

/** The most difficulty tables the Scoreboard follows from the Registry, oldest first (ADR 0055). */
export const MAX_FOLLOWED_TABLES = 500;

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value : null);

/**
 * The public tracks that deliver each chart (ADR 0055), newest Release first, by chart fingerprint: what anyone reads
 * on the Registry's track pages, of active Publishers' listed Releases. A chart the Registry does not list is left out.
 */
export async function chartTracks(
  env: Pick<Env, 'DB'>,
  fingerprints: unknown,
): Promise<Record<string, RegistryChartTrack[]>> {
  const asked = bindingFingerprints(fingerprints);
  if (asked.length === 0) return {};
  const rows = await env.DB.prepare(
    `select cr.chart_fingerprint, t.id as track_id, t.title, t.artist, p.display_name as publisher, cr.metadata_json
     from chart_revisions cr join release_charts rc on rc.chart_revision_id = cr.id
       join releases r on r.id = rc.release_id join distributions d on d.id = r.distribution_id
       join tracks t on t.id = d.track_id join publishers p on p.id = d.publisher_id
     where cr.chart_fingerprint in (select value from json_each(?)) and ${LISTED_RELEASE}
     order by r.published_at desc, r.id desc`,
  )
    .bind(JSON.stringify(asked))
    .all<
      Row<'chart_revisions', 'chart_fingerprint' | 'metadata_json'> &
        Row<'tracks', 'title' | 'artist'> & {
          track_id: Cell<'tracks', 'id'>;
          publisher: Cell<'publishers', 'display_name'>;
        }
    >();
  const found: Record<string, RegistryChartTrack[]> = {};
  for (const row of rows.results) {
    const tracks = (found[row.chart_fingerprint] ??= []);
    if (tracks.length >= MAX_TRACKS_PER_CHART || tracks.some((track) => track.trackId === row.track_id)) continue;
    const metadata = JSON.parse(row.metadata_json) as Record<string, unknown>;
    tracks.push({
      trackId: row.track_id,
      title: row.title,
      artist: row.artist,
      publisher: row.publisher,
      chartTitle: text(metadata.title),
      chartSubtitle: text(metadata.subtitle),
    });
  }
  return found;
}

/**
 * The newest public Release that delivers each chart (ADR 0055), as a catalog lists it and narrowed to that chart, by
 * chart fingerprint: the first Release `GET /v0/charts/resolve` names for it, with what the web player needs to list
 * and play the chart. A chart the Registry does not list, or whose Release gives no summary of it, is left out.
 */
export async function chartEntries(
  ctx: CatalogContext,
  fingerprints: unknown,
): Promise<Record<string, RegistryChartEntry>> {
  const asked = bindingFingerprints(fingerprints);
  if (asked.length === 0) return {};
  const rows = await ctx.env.DB.prepare(
    `select * from (
       select ${LISTED_COLUMNS}, cr.chart_fingerprint, json_array(cr.chart_id) as selected_chart_ids_json,
         row_number() over (
           partition by cr.chart_fingerprint order by r.published_at desc, r.id desc, cr.chart_id
         ) as place
       from chart_revisions cr join release_charts rc on rc.chart_revision_id = cr.id
         join releases r on r.id = rc.release_id join distributions d on d.id = r.distribution_id
         join tracks t on t.id = d.track_id join publishers p on p.id = d.publisher_id
       where cr.chart_fingerprint in (select value from json_each(?)) and ${LISTED_RELEASE}
     ) where place = 1`,
  )
    .bind(JSON.stringify(asked))
    .all<ListedRow & Row<'chart_revisions', 'chart_fingerprint'>>();
  const issuer = issuerOf(ctx.env.PUBLIC_ORIGIN);
  const found: Record<string, RegistryChartEntry> = {};
  for (const row of rows.results) {
    const entry = catalogEntryOf(ctx.env, row);
    if (entry.charts?.length === 1) found[row.chart_fingerprint] = { issuer, entry };
  }
  return found;
}

/**
 * The pictures the newest public Release that delivers a chart shows for it, for the chart's card on the Scoreboard.
 * None for a chart the Registry does not list.
 */
export async function chartPictures(
  env: Pick<Env, 'DB' | 'ARTIFACTS'>,
  fingerprint: unknown,
): Promise<RegistryChartPictures> {
  const [asked] = bindingFingerprints([fingerprint]);
  if (asked === undefined) return {};
  const release = await env.DB.prepare(
    `select r.id from chart_revisions cr join release_charts rc on rc.chart_revision_id = cr.id
       join releases r on r.id = rc.release_id join distributions d on d.id = r.distribution_id
       join tracks t on t.id = d.track_id join publishers p on p.id = d.publisher_id
     where cr.chart_fingerprint = ? and ${LISTED_RELEASE} order by r.published_at desc, r.id desc limit 1`,
  )
    .bind(asked)
    .first<Row<'releases', 'id'>>();
  return release === null ? {} : releasePictures(env, release.id, asked);
}

/** The published, public Courses of active Publishers whose current revision has the course fingerprint. */
export async function coursesByFingerprint(
  env: Pick<Env, 'DB'>,
  courseFingerprint: unknown,
): Promise<RegistryCourseLink[]> {
  if (typeof courseFingerprint !== 'string' || !/^bmcourse0:[\x21-\x7e]{1,256}$/.test(courseFingerprint)) return [];
  const rows = await env.DB.prepare(
    `select c.slug, c.name, p.display_name as publisher
     from courses c join course_revisions r on r.id = c.current_revision_id
       join publishers p on p.id = c.owner_publisher_id
     where r.course_fingerprint = ? and c.state = 'published' and c.visibility = 'public' and p.status = 'active'
     order by r.published_at desc, c.id limit ${MAX_COURSES_PER_FINGERPRINT}`,
  )
    .bind(courseFingerprint)
    .all<Row<'courses', 'slug' | 'name'> & { publisher: Cell<'publishers', 'display_name'> }>();
  return rows.results;
}

/** The difficulty tables anyone finds on the Registry now: published, public, of an active Publisher. */
export async function publishedTables(env: Pick<Env, 'DB'>): Promise<RegistryPublishedTable[]> {
  const rows = await env.DB.prepare(
    `select t.slug, t.name from difficulty_tables t join publishers p on p.id = t.owner_publisher_id
     where t.state = 'published' and t.visibility = 'public' and t.current_revision_id is not null
       and p.status = 'active'
     order by t.created_at, t.id limit ${MAX_FOLLOWED_TABLES}`,
  ).all<Row<'difficulty_tables', 'slug' | 'name'>>();
  return rows.results;
}

/** The paths of a published table the Scoreboard may read through the binding: its page, header and data. */
export const TABLE_FILE_PATH = /^\/tables\/[a-z0-9-]+\/(?:header\.json|data\.json)?$/;

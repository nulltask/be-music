import type { StoredDraftConfig } from './drafts.ts';
import { isPublishing, type DraftSummary } from './list.ts';
import type { AppContext } from '../context.ts';
import { readerSub, readsStudioOf, type StudioReader } from './access.ts';
import type { Cell, Row } from '../db/rows.ts';
import type { DraftState, ReleaseState, ReleaseVisibility } from '../db/schema.ts';
import { searchTerms } from '../browse/search-text.ts';
import { pageInfo, parseListCursor, type ListCursor, type PageInfo } from '../http/list-page.ts';
import { trackSearchText } from '../releases/stamp.ts';

/** Tracks one page of the author's list shows at most; the newest first. */
export const TRACKS_PER_PAGE = 200;

/** The states of a draft that stopped and waits for its author to fix or retry it. */
const STOPPED_DRAFT_STATES = ['NEEDS_FIX', 'FAILED'] as const satisfies readonly DraftState[];

/** Whether a draft stopped and waits for its author to fix or retry it. */
export const draftStopped = (state: DraftState) => (STOPPED_DRAFT_STATES as readonly DraftState[]).includes(state);

/** A track as its author manages it: its latest Release, and what is in progress for it. */
export interface MyTrack {
  /** The latest Release, with the draft it came from; none before the first is registered. */
  latest?: {
    releaseId: string;
    draft: DraftSummary;
    revision: number;
    visibility: ReleaseVisibility;
    state: ReleaseState;
    held: boolean;
  };
  /** The unregistered drafts, the last changed first: the registration itself, or updates to `latest`. */
  drafts: DraftSummary[];
}

/** One page of the author's tracks. */
export interface MyTrackPage extends PageInfo {
  tracks: MyTrack[];
  /** The tracks whose every Release was taken down, of those the search finds, whether the list shows them or not. */
  takenDown: number;
}

/**
 * The drafts the Account (?1) may author for its Publishers, or for one (?2), which a moderator (no ?1) names, without the archived ones; and the tracks
 * they make. The drafts of one Distribution are one track; a draft with none yet is a track of its own. A track that has
 * nothing left but Releases that were taken down is left out unless ?3 is 1. ?4 is a JSON list of the tracks to choose
 * from, or null for all.
 */
const MY_TRACKS = `with mine as (
    select d.id, d.created_at, d.state, coalesce(d.distribution_id, d.id) as track_key
    from drafts d join publishers p on p.id = d.publisher_id
    where p.status = 'active' and d.archived_at is null and (?2 is null or d.publisher_id = ?2)
      and ${readsStudioOf('d.publisher_id', '?1', '?2')}
  ), found as (
    select track_key, max(created_at) as created_at, max(state <> 'YANKED') as standing from mine
    where ?4 is null or track_key in (select value from json_each(?4)) group by track_key
  ), tracks as (select track_key, created_at from found where standing or ?3 = 1)`;

/**
 * The drafts of the tracks in `page` that a row shows, in `order`: each track's latest Release and the drafts that are
 * none yet. `page` names a track by `track_key` and says with `created_at` when it began.
 * `main.tracks` is the table, which the `tracks` of `MY_TRACKS` hides.
 */
const trackRows = (order: string) => `ranked as (
    select mine.id, mine.track_key, page.created_at as track_created_at, r.id as release_id, r.revision, r.visibility,
      r.state as release_state, r.held_at,
      row_number() over (partition by mine.track_key, r.id is null order by r.revision desc) as place
    from page join mine on mine.track_key = page.track_key left join releases r on r.draft_id = mine.id
  )
  select ranked.*, d.state, d.generation, d.add_on_release_id, d.config_json, d.updated_at, d.publisher_id,
    p.kind, p.slug, p.display_name,
    t.title as published_title, t.artist as published_artist, t.genre as published_genre
  from ranked join page on page.track_key = ranked.track_key join drafts d on d.id = ranked.id
    join publishers p on p.id = d.publisher_id
    left join distributions ds on ds.id = d.distribution_id left join main.tracks t on t.id = ds.track_id
  where ranked.revision is null or ranked.place = 1
  order by ${order}, ranked.track_key desc, d.updated_at desc, d.id desc`;

/** A draft of a track, with its Release if it became one. */
type TrackDraftRow = Row<
  'drafts',
  'id' | 'state' | 'generation' | 'add_on_release_id' | 'config_json' | 'updated_at' | 'publisher_id'
> &
  Row<'publishers', 'kind' | 'slug' | 'display_name'> & {
    track_key: string;
    track_created_at: number;
    release_id: Cell<'releases', 'id'> | null;
    revision: Cell<'releases', 'revision'> | null;
    visibility: Cell<'releases', 'visibility'>;
    release_state: Cell<'releases', 'state'>;
    held_at: Cell<'releases', 'held_at'>;
  } & PublishedNames;

/** What a draft's track is published under; null before its first Release. */
interface PublishedNames {
  published_title: Cell<'tracks', 'title'> | null;
  published_artist: Cell<'tracks', 'artist'> | null;
  published_genre: Cell<'tracks', 'genre'>;
}

/** What a draft calls its track, or what the track is published under where the draft does not say. */
function namesOf(track: StoredDraftConfig['track'], row: PublishedNames) {
  const artist = track?.artist ?? row.published_artist;
  const genre = track?.genre ?? row.published_genre;
  return {
    title: track?.title ?? row.published_title,
    ...(artist ? { artist } : {}),
    ...(genre ? { genre } : {}),
  };
}

function draftSummary(row: TrackDraftRow): DraftSummary {
  const { track, publication } = JSON.parse(row.config_json) as StoredDraftConfig;
  return {
    id: row.id,
    publisher: { id: row.publisher_id, kind: row.kind, slug: row.slug, displayName: row.display_name },
    state: row.state,
    generation: row.generation,
    ...namesOf(track, row),
    ...(row.add_on_release_id === null && isPublishing(row.state, row.generation, publication)
      ? { publishing: true }
      : {}),
    ...(publication?.generation === row.generation &&
    publication.blocked === undefined &&
    publication.heldBy !== undefined
      ? { held: true }
      : {}),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

/** The title a Distribution's track is published under, or null before its first Release. */
export async function publishedTitleOf(db: D1Database, distributionId: string): Promise<string | null> {
  const row = await db
    .prepare('select t.title from distributions ds join tracks t on t.id = ds.track_id where ds.id = ?')
    .bind(distributionId)
    .first<Row<'tracks', 'title'>>();
  return row?.title ?? null;
}

/** Gathers the rows of a page, which come track by track, into its tracks. */
function gatherTracks(rows: readonly TrackDraftRow[]): MyTrack[] {
  const tracks = new Map<string, MyTrack>();
  for (const row of rows) {
    const track = tracks.get(row.track_key) ?? { drafts: [] };
    tracks.set(row.track_key, track);
    const draft = draftSummary(row);
    if (row.revision === null || row.release_id === null) track.drafts.push(draft);
    else {
      const { release_id: releaseId, revision, visibility, release_state: state } = row;
      track.latest = { releaseId, draft, revision, visibility, state, held: row.held_at !== null };
    }
  }
  return [...tracks.values()];
}

/**
 * The keys of the tracks whose title, artist, genre and subtitles hold every word of `q`, as JSON for `MY_TRACKS`. A draft keeps its
 * names in its settings, which have no search text of their own, so they are compared here as the public search does.
 */
async function tracksNamed(
  db: D1Database,
  accountSub: string | null,
  publisherId: string | null,
  q: string,
): Promise<string> {
  const { results } = await db
    .prepare(
      `${MY_TRACKS}, named as (
         select mine.id, mine.track_key, r.id as release_id, row_number() over (
           partition by mine.track_key order by r.revision desc, d.updated_at desc, d.id desc) as place
         from mine join drafts d on d.id = mine.id left join releases r on r.draft_id = mine.id
       )
       select named.track_key, json_extract(d.config_json, '$.track') as track,
         t.title as published_title, t.artist as published_artist, t.genre as published_genre,
         (select json_group_array(json_extract(cr.metadata_json, '$.subtitle'))
          from release_charts rc join chart_revisions cr on cr.id = rc.chart_revision_id
          where rc.release_id = named.release_id and json_extract(cr.metadata_json, '$.subtitle') is not null) as subtitles
       from named join drafts d on d.id = named.id
         left join distributions ds on ds.id = d.distribution_id left join main.tracks t on t.id = ds.track_id
       where named.place = 1`,
    )
    .bind(accountSub, publisherId, 1, null)
    .all<PublishedNames & { track_key: string; track: string | null; subtitles: string }>();
  const terms = searchTerms(q);
  const matches = results.filter((row) => {
    const names = namesOf(row.track === null ? undefined : (JSON.parse(row.track) as StoredDraftConfig['track']), row);
    const text = trackSearchText({
      artist: '',
      ...names,
      title: names.title ?? '',
      subtitles: JSON.parse(row.subtitles) as string[],
    });
    return terms.every((term) => text.includes(term));
  });
  return JSON.stringify(matches.map((row) => row.track_key));
}

/**
 * The tracks the Account may author, one entry each whatever its revisions, the one with the newest draft first: the
 * page that `cursor` starts, or the first one. A cursor that nothing follows any more, as after the last track of the
 * last page was deleted, leads to the first page. `q` is looked for in the title, artist, genre and the published charts' subtitles. Tracks that were
 * taken down are left out unless `takenDown` asks for them.
 */
export async function listMyTracks(
  c: AppContext,
  reader: StudioReader,
  options: {
    publisherId?: string | undefined;
    cursor?: string | undefined;
    q?: string | undefined;
    takenDown?: boolean | undefined;
  } = {},
): Promise<MyTrackPage> {
  const db = c.env.DB;
  const after = parseListCursor(options.cursor);
  const publisherId = options.publisherId ?? null;
  const q = trackSearchText({ title: options.q ?? '', artist: '' });
  const keys = q === '' ? null : await tracksNamed(db, readerSub(reader), publisherId, q);
  const scope = [readerSub(reader), publisherId, options.takenDown === true ? 1 : 0, keys] as const;
  const from = [after?.time ?? null, after?.id ?? null] as const;
  const [listed, counted] = (await db.batch([
    db
      .prepare(
        `${MY_TRACKS}, page as (
           select * from tracks where ?5 is null or (created_at, track_key) < (?5, ?6)
           order by created_at desc, track_key desc limit ${TRACKS_PER_PAGE}
         ), ${trackRows('track_created_at desc')}`,
      )
      .bind(...scope, ...from),
    // The tracks of the pages before this one, the cursor's own among them.
    db
      .prepare(
        `${MY_TRACKS} select count(*) as total,
           count(*) filter (where ?5 is not null and (created_at, track_key) >= (?5, ?6)) as skipped,
           (select count(*) from found where not standing) as taken_down from tracks`,
      )
      .bind(...scope, ...from),
  ])) as [D1Result<TrackDraftRow>, D1Result<{ total: number; skipped: number; taken_down: number }>];
  const tracks = gatherTracks(listed.results);
  if (tracks.length === 0 && after !== undefined) return listMyTracks(c, reader, { ...options, cursor: undefined });
  const { total, skipped, taken_down: takenDown } = counted.results[0] ?? { total: 0, skipped: 0, taken_down: 0 };
  const previous =
    skipped > TRACKS_PER_PAGE
      ? await db
          .prepare(
            `${MY_TRACKS} select track_key as id, created_at as time from tracks where (created_at, track_key) >= (?5, ?6)
             order by created_at, track_key limit 1 offset ${TRACKS_PER_PAGE}`,
          )
          .bind(...scope, ...from)
          .first<ListCursor>()
      : null;
  const last = listed.results.at(-1);
  return {
    tracks,
    takenDown,
    ...pageInfo({
      size: TRACKS_PER_PAGE,
      total,
      skipped,
      shown: tracks.length,
      paged: after !== undefined,
      previous,
      last: last && { time: last.track_created_at, id: last.track_key },
    }),
  };
}

/** What a Publisher's tracks look like at a glance: the last changed first, each list at most as long as asked. */
export interface TrackOverview {
  total: number;
  /** The tracks with a draft that stopped and waits for the author. */
  stopped: MyTrack[];
  stoppedTotal: number;
  /** The other tracks. */
  recent: MyTrack[];
}

/**
 * The last changed of all the Publisher's tracks (Studio's overview), those that stopped apart from the rest. Like the
 * list, it leaves out those that were taken down.
 */
export async function trackOverview(
  c: AppContext,
  reader: StudioReader,
  publisherId: string,
  limit: number,
): Promise<TrackOverview> {
  const db = c.env.DB;
  const standing = `${MY_TRACKS}, standing as (
      select mine.track_key, max(mine.created_at) as created_at, max(d.updated_at) as updated_at,
        max(d.state in (${STOPPED_DRAFT_STATES.map((state) => `'${state}'`).join(', ')})) as stopped
      from tracks join mine on mine.track_key = tracks.track_key join drafts d on d.id = mine.id
      group by mine.track_key
    )`;
  const scope = [readerSub(reader), publisherId, 0, null] as const;
  const [listed, counted] = (await db.batch([
    db
      .prepare(
        `${standing}, page as (
           select * from (
             select *, row_number() over (partition by stopped order by updated_at desc, track_key desc) as pick
             from standing
           ) where pick <= ?5
         ), ${trackRows('page.updated_at desc')}`,
      )
      .bind(...scope, limit),
    db
      .prepare(`${standing} select count(*) as total, coalesce(sum(stopped), 0) as stopped from standing`)
      .bind(...scope),
  ])) as [D1Result<TrackDraftRow>, D1Result<{ total: number; stopped: number }>];
  const tracks = gatherTracks(listed.results);
  const waits = (track: MyTrack) => track.drafts.some((draft) => draftStopped(draft.state));
  return {
    total: counted.results[0]?.total ?? 0,
    stoppedTotal: counted.results[0]?.stopped ?? 0,
    stopped: tracks.filter(waits),
    recent: tracks.filter((track) => !waits(track)),
  };
}

/** An earlier Release of a track, whose registration page still manages it. */
export interface EarlierRevision {
  draftId: string;
  revision: number;
  visibility: ReleaseVisibility;
  state: ReleaseState;
  publishedAt: string;
}

/** The Releases of a Distribution before `revision`, the latest first. */
export async function earlierRevisions(
  c: AppContext,
  distributionId: string,
  revision: number,
): Promise<EarlierRevision[]> {
  if (revision <= 1) return [];
  const { results } = await c.env.DB.prepare(
    `select draft_id, revision, visibility, state, published_at from releases
     where distribution_id = ? and revision < ? order by revision desc`,
  )
    .bind(distributionId, revision)
    .all<Row<'releases', 'draft_id' | 'revision' | 'visibility' | 'state' | 'published_at'>>();
  return results.map((row) => ({
    draftId: row.draft_id,
    revision: row.revision,
    visibility: row.visibility,
    state: row.state,
    publishedAt: new Date(row.published_at).toISOString(),
  }));
}

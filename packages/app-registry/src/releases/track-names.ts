import { outboxStatement } from '../catalogs/events.ts';
import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import type { RegistryData } from '../context.ts';
import { trackSearchText } from './stamp.ts';

/** What a Release's manifest calls its Track. */
export interface TrackNames {
  readonly title: string;
  readonly artist: string;
  readonly genre?: string | undefined;
  /** The subtitles of its charts, which only the search reads. */
  readonly subtitles: readonly string[];
}

/** The names a Release's manifest gives its Track. */
export function trackNamesOf(manifest: Pick<BMSReleaseManifestV0, 'track' | 'charts'>): TrackNames {
  const { title, artist, genre } = manifest.track;
  return { title, artist, genre, subtitles: manifest.charts.flatMap(({ subtitle }) => subtitle ?? []) };
}

/**
 * The Track the Release `?1` names, or none: only the latest Release of the Track's main BMS does, so neither an add-on
 * nor an earlier revision has a say. A private one names it only while the Track has nothing but private Releases, as
 * its names show wherever another Release of the Track is listed, a Package or an add-on for example.
 */
const NAMED_TRACK = `select nd.track_id from releases n join distributions nd on nd.current_release_id = n.id
    join drafts nf on nf.id = n.draft_id
  where n.id = ?1 and n.state = 'published' and nf.add_on_release_id is null
    and (n.visibility <> 'private' or not exists (
      select 1 from distributions od join releases o on o.distribution_id = od.id
      where od.track_id = nd.track_id and o.state = 'published' and o.visibility <> 'private'))`;

/**
 * The statements that give the Track what `names`, the Release's manifest, calls it. They go at the end of the batch
 * that makes the Release the latest of its Distribution or changes its visibility, since they read both, and change
 * nothing when the batch did not store the Release. The catalogs keep a copy of the title and the artist, so new ones
 * are stored together with the outbox event that has them built again. The event comes first, as it compares them.
 */
export function trackNameStatements(
  c: RegistryData,
  release: { readonly releaseId: string; readonly trackId: string },
  names: TrackNames,
): D1PreparedStatement[] {
  const { releaseId, trackId } = release;
  const { title, artist, genre } = names;
  return [
    outboxStatement(
      c,
      'track.renamed',
      { trackId },
      {
        sql: `exists (select 1 from tracks where id = (${NAMED_TRACK}) and (title <> ?2 or artist <> ?3))`,
        params: [releaseId, title, artist],
      },
    ),
    c.env.DB.prepare(
      `update tracks set title = ?2, artist = ?3, genre = ?4, search_text = ?5 where id = (${NAMED_TRACK})
         and (title <> ?2 or artist <> ?3 or genre is not ?4 or search_text <> ?5)`,
    ).bind(releaseId, title, artist, genre ?? null, trackSearchText(names)),
  ];
}

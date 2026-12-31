import { askBinding, MAX_BINDING_FINGERPRINTS, type ScoreboardChartset } from '@be-music/registry-schema';
import { trackPath } from '../browse/browse.ts';
import { LISTED_RELEASE } from '../catalogs/build.ts';
import type { Env } from '../env.ts';
import { agreedChartset, scoreboardChartsets } from './lookups.ts';
import type { Cell, Row } from '../db/rows.ts';

/** How long a track's chartset stands before the Scoreboard is asked again: BMS Search files new charts over time. */
export const CHARTSET_RECHECK_MS = 7 * 24 * 60 * 60 * 1000;

/** The most tracks one sweep asks about. */
export const CHARTSET_SWEEP_TRACKS = 20;

/** The most tracks of the same work a draft's page suggests. */
export const MAX_SAME_WORK_TRACKS = 5;

/**
 * Records the Scoreboard's chartset of the tracks asked about longest ago (ADR 0055): the work their listed charts
 * agree on, or none. A reference only: it suggests tracks of the same work and never decides ownership or permissions
 * (docs/registry-spec.md section 5.2). A Scoreboard that does not answer leaves every track as it was, to be asked
 * again on the next run. Returns how many tracks were recorded.
 */
export async function sweepTrackChartsets(env: Pick<Env, 'DB' | 'SCOREBOARD'>, now: number): Promise<number> {
  const scoreboard = env.SCOREBOARD;
  if (scoreboard?.chartsets === undefined) return 0;
  const due = await env.DB.prepare(
    `select t.id from tracks t
     where (t.chartset_checked_at is null or t.chartset_checked_at < ?)
       and exists (select 1 from distributions d join releases r on r.distribution_id = d.id
                   where d.track_id = t.id and ${LISTED_RELEASE})
     order by t.chartset_checked_at is not null, t.chartset_checked_at, t.id limit ${CHARTSET_SWEEP_TRACKS}`,
  )
    .bind(now - CHARTSET_RECHECK_MS)
    .all<Row<'tracks', 'id'>>();
  if (due.results.length === 0) return 0;
  const charts = await env.DB.prepare(
    `select distinct d.track_id, cr.chart_fingerprint from distributions d
       join releases r on r.distribution_id = d.id join release_charts rc on rc.release_id = r.id
       join chart_revisions cr on cr.id = rc.chart_revision_id
     where d.track_id in (select value from json_each(?)) and ${LISTED_RELEASE}`,
  )
    .bind(JSON.stringify(due.results.map((row) => row.id)))
    .all<Row<'distributions', 'track_id'> & Row<'chart_revisions', 'chart_fingerprint'>>();
  // Whole tracks only, up to what one call takes; the rest wait for the next run.
  const fingerprintsOf = new Map<string, string[]>();
  for (const row of charts.results)
    fingerprintsOf.set(row.track_id, [...(fingerprintsOf.get(row.track_id) ?? []), row.chart_fingerprint]);
  const asked: string[] = [];
  const tracks: string[] = [];
  for (const { id } of due.results) {
    const fingerprints = fingerprintsOf.get(id) ?? [];
    if (tracks.length > 0 && asked.length + fingerprints.length > MAX_BINDING_FINGERPRINTS) break;
    tracks.push(id);
    asked.push(...fingerprints.slice(0, MAX_BINDING_FINGERPRINTS));
  }
  const found = await askBinding<Record<string, ScoreboardChartset> | undefined>(
    () => scoreboard.chartsets!(asked),
    undefined,
    10_000,
  );
  if (found === undefined) return 0;
  await env.DB.batch(
    tracks.map((id) =>
      env.DB.prepare('update tracks set chartset_id = ?, chartset_checked_at = ? where id = ?').bind(
        agreedChartset(found, fingerprintsOf.get(id) ?? [])?.id ?? null,
        now,
        id,
      ),
    ),
  );
  return tracks.length;
}

/** A track of the same work the Registry lists, as a draft's page suggests it. */
export interface SameWorkTrack {
  title: string;
  artist: string;
  publisher: string;
  href: string;
}

/** The work a draft's charts are filed under on the Scoreboard, and the Registry's listed tracks of it. */
export interface SameWork {
  chartset: ScoreboardChartset;
  tracks: SameWorkTrack[];
}

/**
 * The work the Scoreboard files a draft's charts under, when they agree on one, and the listed tracks of active
 * Publishers recorded under the same work, other than `trackId` (docs/registry-spec.md section 5.2). Suggestions only:
 * the draft's track never joins another by them. Undefined when the Scoreboard knows no such work.
 */
export async function sameWork(
  env: Pick<Env, 'DB' | 'SCOREBOARD'>,
  fingerprints: readonly string[],
  trackId: string | null,
): Promise<SameWork | undefined> {
  const chartset = agreedChartset(await scoreboardChartsets(env, fingerprints), fingerprints);
  if (chartset === undefined) return undefined;
  const rows = await env.DB.prepare(
    `select t.id, t.title, t.artist, p.kind, p.slug, p.display_name as publisher from tracks t
       join publishers p on p.id = t.publisher_id
     where t.chartset_id = ? and t.id <> ? and p.status = 'active'
       and exists (select 1 from distributions d join releases r on r.id = d.current_release_id
                   where d.track_id = t.id and ${LISTED_RELEASE})
     order by t.created_at, t.id limit ${MAX_SAME_WORK_TRACKS}`,
  )
    .bind(chartset.id, trackId ?? '')
    .all<
      Row<'tracks', 'id' | 'title' | 'artist'> &
        Row<'publishers', 'kind' | 'slug'> & { publisher: Cell<'publishers', 'display_name'> }
    >();
  return {
    chartset,
    tracks: rows.results.map((row) => ({
      title: row.title,
      artist: row.artist,
      publisher: row.publisher,
      href: trackPath({ kind: row.kind, slug: row.slug }, row.id),
    })),
  };
}

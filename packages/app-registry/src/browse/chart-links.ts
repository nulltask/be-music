import { DELIVERED_CHART, LISTED_RELEASE } from '../catalogs/build.ts';
import type { AppContext } from '../context.ts';
import { playChartURL } from './browse.ts';
import type { Cell, Row } from '../db/rows.ts';

/** Where a chart the Registry hosts can be read about and tried: its track's page and Be-Music Play on its Release. */
export interface ChartLink {
  trackId: string;
  trackTitle: string;
  /** The track's public page. */
  href: string;
  /** Be-Music Play opened on the chart, in the Release that holds it (`playChartURL`), when the Release delivers it. */
  tryURL?: string;
}

/** A chart as a Course stage or a difficulty table entry names it. */
export interface ChartReference {
  md5?: string | undefined;
  sha256?: string | undefined;
}

export interface ChartLinks {
  /**
   * The link of the chart `reference` names, when a listed Release holds it; its Play link opens the folder of `from`
   * (`playChartURL`).
   */
  of(reference: ChartReference, from?: string): ChartLink | undefined;
}

type LinkRow = Row<'chart_revisions', 'md5' | 'sha256' | 'chart_id'> &
  Row<'tracks', 'title'> & { track_id: Cell<'tracks', 'id'>; release_id: Cell<'releases', 'id'>; playable: number };

/**
 * The listed Releases that hold the charts `references` name, for the pages of Courses and difficulty tables: a chart
 * found by its SHA-256, else by its MD5, in the current Release of a track that is published, public and not held.
 * A chart in several tracks links to the one published first, of those that deliver it when any does.
 */
export async function listedChartLinks(c: AppContext, references: readonly ChartReference[]): Promise<ChartLinks> {
  const md5s = [...new Set(references.flatMap((reference) => (reference.md5 === undefined ? [] : [reference.md5])))];
  const sha256s = [
    ...new Set(references.flatMap((reference) => (reference.sha256 === undefined ? [] : [reference.sha256]))),
  ];
  const byMD5 = new Map<string, LinkRow>();
  const bySHA256 = new Map<string, LinkRow>();
  if (md5s.length > 0 || sha256s.length > 0) {
    const rows = await c.env.DB.prepare(
      `select cr.md5, cr.sha256, cr.chart_id, t.id as track_id, t.title, r.id as release_id,
         ${DELIVERED_CHART} as playable
       from chart_revisions cr join release_charts rc on rc.chart_revision_id = cr.id
         join releases r on r.id = rc.release_id join distributions d on d.current_release_id = r.id
         join tracks t on t.id = d.track_id
       where (cr.md5 in (select value from json_each(?1)) or cr.sha256 in (select value from json_each(?2)))
         and ${LISTED_RELEASE}
       order by playable, r.published_at desc, r.id desc`,
    )
      .bind(JSON.stringify(md5s), JSON.stringify(sha256s))
      .all<LinkRow>();
    // Newest first, and the ones that deliver the chart last, so the first published of those is left in the maps.
    for (const row of rows.results) {
      byMD5.set(row.md5, row);
      bySHA256.set(row.sha256, row);
    }
  }
  return {
    of: (reference, from) => {
      const row =
        (reference.sha256 === undefined ? undefined : bySHA256.get(reference.sha256)) ??
        (reference.md5 === undefined ? undefined : byMD5.get(reference.md5));
      if (row === undefined) return undefined;
      return {
        trackId: row.track_id,
        trackTitle: row.title,
        href: `/tracks/${row.track_id}`,
        ...(row.playable === 0
          ? {}
          : {
              tryURL: playChartURL(c, {
                releaseId: row.release_id,
                chartId: row.chart_id,
                ...(from === undefined ? {} : { from }),
              }),
            }),
      };
    },
  };
}

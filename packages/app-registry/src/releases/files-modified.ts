import type { Cell } from '../db/rows.ts';

/**
 * When the work a Release delivers was last changed (docs/registry-spec.md section 5.1): the newest time among its
 * chart files, as their uploads dated them. A track made years before it came to the Registry keeps its place in time
 * by it, whatever day it was published here. Only the charts count, since a readme added for the upload is not the
 * work. A time outside what a file can honestly carry counts as none: up to 1980-01-01, where the clocks of ZIPs and
 * of files without a date start, or after the publication.
 */

/** 1980-01-02T00:00:00Z: past the first day a ZIP can record, in any time zone. */
const EARLIEST_SECONDS = 315_619_200;

/**
 * The SQL of that time in milliseconds, or null when no chart has one, from SQL expressions: the draft's ID, the chart
 * paths as a subquery, and the publication time in milliseconds. Migration 0034 holds a copy of it.
 */
export const filesModifiedAtSQL = (draftId: string, chartPaths: string, publishedAt: string) =>
  `(select max(unixepoch(s.modified_at)) * 1000
    from upload_inventory i join upload_sessions s on s.id = i.session_id
    where i.draft_id = ${draftId}
      and i.generation = (select max(generation) from upload_inventory where draft_id = ${draftId})
      and i.path in (${chartPaths})
      and unixepoch(s.modified_at) between ${EARLIEST_SECONDS} and ${publishedAt} / 1000)`;

/** The stored time as the API and the pages give it. */
export const filesModifiedAtOf = (value: Cell<'releases', 'files_modified_at'>): string | null =>
  value === null ? null : new Date(value).toISOString();

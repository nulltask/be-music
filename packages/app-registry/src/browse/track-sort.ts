/**
 * The orders a list of tracks offers besides its own (docs/registry-spec.md section 3.5): by when the files last
 * changed, newest or oldest first. A Release without that time stands at its publication.
 */
export const TRACK_SORTS = ['modified', 'modified-asc'] as const;
export type TrackSort = (typeof TRACK_SORTS)[number];

export const isTrackSort = (value: unknown): value is TrackSort => TRACK_SORTS.some((sort) => sort === value);

/** The time a Release `r` is sorted by. `releases_modified_idx` is on this expression, so it must stay as it is. */
export const MODIFIED_KEY = 'coalesce(r.files_modified_at, r.published_at)';

/** How a page of tracks is ordered, and read on from a cursor, which is the last item's `key` and `id`. */
export interface TrackOrder {
  key: string;
  id: string;
  direction: 'asc' | 'desc';
}

/** The order `sort` names, or `own`, the list's own order. */
export const trackOrder = (sort: TrackSort | undefined, own: TrackOrder): TrackOrder =>
  sort === undefined ? own : { key: MODIFIED_KEY, id: 'r.id', direction: sort === 'modified' ? 'desc' : 'asc' };

/** The `order by` terms of an order, or of its reverse. */
export function orderTerms({ key, id, direction }: TrackOrder, reverse = false): string {
  const way = (direction === 'desc') === reverse ? 'asc' : 'desc';
  return `${key} ${way}, ${id} ${way}`;
}

/** The condition that an item follows the cursor, whose time is bound twice and then its ID. */
export function afterCursor({ key, id, direction }: TrackOrder): string {
  const past = direction === 'desc' ? '<' : '>';
  return `(${key} ${past} ? or (${key} = ? and ${id} ${past} ?))`;
}

/** Entries of a Publisher's page in the order `sort` names, each at the time `timeOf` gives; equal ones keep theirs. */
export function sortByModified<T>(entries: readonly T[], sort: TrackSort | undefined, timeOf: (entry: T) => number) {
  if (sort === undefined) return [...entries];
  const sign = sort === 'modified' ? -1 : 1;
  return [...entries].sort((a, b) => sign * (timeOf(a) - timeOf(b)));
}

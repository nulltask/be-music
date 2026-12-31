import { Problem } from './problem.ts';

/** Where a page of a list ordered by creation starts: after the item created then with that ID. */
export interface ListCursor {
  time: number;
  id: string;
}

export function parseListCursor(cursor: string | undefined): ListCursor | undefined {
  if (cursor === undefined) return undefined;
  const [, time, id] = /^(\d{1,16})\.([0-9a-f-]{36})$/.exec(cursor) ?? [];
  if (time === undefined || id === undefined) {
    throw new Problem(400, 'invalid-request', 'The search parameters are invalid.');
  }
  return { time: Number(time), id };
}

const formatListCursor = (cursor: ListCursor) => `${cursor.time}.${cursor.id}`;

/** What a pager needs to move and to say where it is. */
export interface PageInfo {
  total: number;
  page: number;
  pages: number;
  /** Whether this is a page after the first. */
  paged: boolean;
  previousCursor: string | null;
  nextCursor: string | null;
}

/**
 * The pager of a page of at most `size` items that shows `shown` of `total` after `skipped`. `previous` is the item the
 * page before this one starts after, none when that is the first page; `last` is the last item shown.
 */
export function pageInfo(input: {
  size: number;
  total: number;
  skipped: number;
  shown: number;
  paged: boolean;
  previous: ListCursor | null;
  last: ListCursor | undefined;
}): PageInfo {
  const { size, total, skipped, shown, paged, previous, last } = input;
  const pages = Math.max(1, Math.ceil(total / size));
  return {
    total,
    pages,
    page: Math.min(pages, Math.floor(skipped / size) + 1),
    paged,
    previousCursor: previous === null ? null : formatListCursor(previous),
    nextCursor: last === undefined || skipped + shown >= total ? null : formatListCursor(last),
  };
}

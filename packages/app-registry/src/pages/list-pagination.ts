import { html, nothing } from '@be-music/service-web-theme/server';
import { actionIcon } from './action-icon.ts';
import type { BrowseText } from './browse-text.ts';

/**
 * A list page's URL with its search and cursor; an empty search and the first page add nothing. `more` are the list's
 * own parameters.
 */
export function listHref(
  path: string,
  q: string | undefined,
  cursor?: string | null,
  more: Readonly<Record<string, string>> = {},
): string {
  const params = new URLSearchParams();
  if (q !== undefined && q.trim() !== '') params.set('q', q.trim());
  if (cursor) params.set('cursor', cursor);
  for (const [name, value] of Object.entries(more)) params.set(name, value);
  const query = params.toString();
  return query === '' ? path : `${path}?${query}`;
}

/** What every public list shares: the search as it was asked and where its next page is. */
export interface ListState {
  issuer?: string | undefined;
  q?: string;
  /** Whether this is a page after the first. */
  paged: boolean;
  nextCursor: string | null;
}

export interface PagedList extends ListState {
  total: number;
  page: number;
  pages: number;
  previousCursor: string | null;
  /** The list's own parameters, which each page keeps. */
  more?: Readonly<Record<string, string>>;
}

/** The lists with a pager, and the text that names it. */
const PAGE_LABELS = {
  '/tracks': 'trackPages',
  '/packages': 'packagePages',
  '/artists': 'creatorPages',
  '/studio/tracks': 'registrationPages',
  '/studio/packages': 'myPackagePages',
} as const;
type PagedPath = keyof typeof PAGE_LABELS;

/** The buttons that move between a list's pages, and where this one is; nothing for a list of one page. `href` is the list's own
 * path where it differs from `path`, which names it. */
export function listPagination(t: BrowseText, input: PagedList, path: PagedPath, href: string = path) {
  if (input.pages <= 1 && !input.paged) return nothing;
  const button = (
    label: string,
    icon: 'ChevronsLeft' | 'ChevronLeft' | 'ChevronRight',
    cursor: string | null,
    disabled: boolean,
  ) => {
    const next = icon === 'ChevronRight';
    const first = icon === 'ChevronsLeft';
    const content = html`${next ? nothing : actionIcon(icon)}<span class=${first ? 'max-sm:sr-only' : nothing}
        >${label}</span
      >${next ? actionIcon(icon) : nothing}`;
    return disabled
      ? html`<button class="btn" data-size="sm" data-variant="outline" disabled>${content}</button>`
      : html`<a
          class="btn"
          data-size="sm"
          data-variant="outline"
          href=${listHref(href, input.q, cursor, input.more)}
          rel=${next ? 'next' : first ? 'first' : 'prev'}
          >${content}</a
        >`;
  };
  return html`<nav
    aria-label=${t[PAGE_LABELS[path]]}
    class="flex flex-wrap items-center justify-center gap-1 text-sm sm:gap-2"
  >
    ${button(t.pageFirst, 'ChevronsLeft', null, !input.paged)}
    ${button(t.pagePrevious, 'ChevronLeft', input.previousCursor, !input.paged)}
    <span class="px-1 text-xs tabular-nums sm:text-sm">${t.pagePosition(input.page, input.pages)}</span>
    ${button(t.pageNext, 'ChevronRight', input.nextCursor, input.nextCursor === null)}
  </nav>`;
}

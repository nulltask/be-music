import { html, nothing } from '@be-music/service-web-theme/server';
import type { TrackSort } from '../browse/track-sort.ts';
import type { BrowseText } from './browse-text.ts';
import { listHref } from './list-pagination.ts';

/**
 * The orders a list of tracks offers, as links that keep its search: the list's `own` order and the two by when the
 * files last changed (`TRACK_SORTS`). Each leads to the first page.
 */
export function sortLinks(
  t: BrowseText,
  input: { path: string; q?: string | undefined; sort?: TrackSort | undefined; own: string },
) {
  const choices: [string, TrackSort | undefined][] = [
    [input.own, undefined],
    [t.sortModified, 'modified'],
    [t.sortModifiedAsc, 'modified-asc'],
  ];
  return html`<nav class="flex flex-wrap items-center gap-1 text-sm" aria-label=${t.sort} data-sort>
    <span class="text-muted-foreground me-1">${t.sort}</span>
    ${choices.map(
      ([label, sort]) =>
        html`<a
          class="btn"
          data-size="sm"
          data-variant=${sort === input.sort ? 'secondary' : 'ghost'}
          aria-current=${sort === input.sort ? 'true' : nothing}
          href=${listHref(input.path, input.q, null, sort === undefined ? {} : { sort })}
          >${label}</a
        >`,
    )}
    ${input.sort === undefined ? nothing : html`<p class="text-muted-foreground w-full text-xs">${t.sortHint}</p>`}
  </nav>`;
}

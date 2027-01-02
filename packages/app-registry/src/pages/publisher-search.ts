import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { actionIcon } from './action-icon.ts';
import { adminText } from './admin-text.ts';
import { browseText } from './browse-text.ts';
import { ADMIN_STUDIO_PATH } from './layout.ts';

/** The search with which a moderator looks up the Publisher whose Studio to read. */
export function publisherSearchForm(locale: Locale, q?: string): TemplateResult {
  const label = adminText(locale).quota.userPlaceholder;
  return html`<form
    class="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-2"
    method="get"
    action=${ADMIN_STUDIO_PATH}
    role="search"
  >
    <input
      class="input w-full min-w-0"
      type="search"
      name="q"
      maxlength="64"
      value=${q ?? ''}
      aria-label=${label}
      placeholder=${label}
      required
    />
    <button class="btn" data-variant="outline" type="submit">
      ${actionIcon('Search')} ${browseText(locale).search}
    </button>
  </form>`;
}

/** The link from a Publisher's public page to its Studio, for a moderator; nothing without `href`. */
export const moderatedStudioLink = (locale: Locale, href: string | undefined): TemplateResult | typeof nothing =>
  href === undefined
    ? nothing
    : html`<a class="inline-flex items-center gap-1.5 text-sm [&>svg]:shrink-0" href=${href} data-moderated-studio
        >${actionIcon('Eye')} ${adminText(locale).studio.open}</a
      >`;

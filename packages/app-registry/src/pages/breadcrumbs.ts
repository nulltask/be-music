import { publisherLabel } from './publisher-label.ts';
import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { BREADCRUMBS_ID } from './in-place.ts';
import { entityIcon, type EntityKind } from './entity-icon.ts';

/** One step of the breadcrumb trail; the last one is the current page and has no link. */
export interface Crumb {
  artistSlug?: string | undefined;
  label: string;
  href?: string;
  /** What the step is, shown as its icon. */
  kind?: EntityKind;
}

const LABEL: Record<Locale, string> = { en: 'Breadcrumb', ja: 'パンくずリスト' };

/**
 * Where a page sits: … › this page, as the Scoreboard's trail reads (`Breadcrumbs` in app-scoreboard). The site name
 * in the header is the way home, so the trail does not repeat it. It stays on one line: the steps before this page
 * give way first, and a long name is cut short.
 */
export function breadcrumbs(
  locale: Locale,
  crumbs: readonly Crumb[],
  issuer?: string,
): TemplateResult | typeof nothing {
  if (crumbs.length === 0) return nothing;
  const step = (crumb: Crumb) =>
    crumb.artistSlug && (crumb.kind === 'artist' || crumb.kind === 'team')
      ? publisherLabel({ kind: crumb.kind, name: crumb.label, slug: crumb.artistSlug }, issuer)
      : html`${crumb.kind === undefined ? nothing : entityIcon(crumb.kind)}<span class="truncate"
            >${crumb.label}</span
          >`;
  return html`<nav class="breadcrumb" id=${BREADCRUMBS_ID} aria-label=${LABEL[locale]} data-breadcrumbs>
    <ol class="text-muted-foreground flex-nowrap gap-1.5 text-sm">
      ${crumbs.map((crumb, index) => {
        const last = index === crumbs.length - 1;
        return html`${index === 0 ? nothing : html`<li class="shrink-0" aria-hidden="true"><span aria-hidden="true">›</span></li>`}
          <li class=${last ? 'min-w-0' : 'min-w-0 shrink-[4]'}>
            ${
              last || crumb.href === undefined
                ? html`<span
                    class="text-foreground inline-flex max-w-[40ch] min-w-0 items-center gap-1"
                    aria-current=${last ? 'page' : nothing}
                    >${step(crumb)}</span
                  >`
                : html`<a
                    class="hover:text-foreground inline-flex max-w-[40ch] min-w-0 items-center gap-1"
                    href=${crumb.href}
                    >${step(crumb)}</a
                  >`
            }
          </li>`;
      })}
    </ol>
  </nav>`;
}

import { html, nothing, unsafeHTML, type TemplateResult } from '@be-music/service-web-theme/server';
import { groupProfileLinks } from '@be-music/service-web-theme/social-links';
import { actionIcon } from './action-icon.ts';
import type { BrowseText } from './browse-text.ts';

/** A creator's links: those to known services as a row of logos, then the others spelled out. */
export function creatorLinks(links: readonly string[], t: BrowseText): TemplateResult {
  const { social, others } = groupProfileLinks(links);
  return html`${
    social.length === 0
      ? nothing
      : html`<ul class="-ml-2 flex flex-wrap gap-1" aria-label=${t.socialLinks}>
          ${social.map(
            ({ href, label, svg }) =>
              html`<li>
                <a
                  class="btn"
                  data-variant="ghost"
                  data-size="icon"
                  href=${href}
                  rel="nofollow ugc noopener noreferrer"
                  target="_blank"
                  title=${label}
                  aria-label=${label}
                  ><span class="inline-flex shrink-0 [&>svg]:size-5" aria-hidden="true">${unsafeHTML(svg)}</span></a
                >
              </li>`,
          )}
        </ul>`
  }${
    others.length === 0
      ? nothing
      : html`<ul class="grid min-w-0 grid-cols-1 gap-2 text-sm" aria-label=${t.links}>
          ${others.map(
            ({ href, text }) =>
              html`<li>
                <a
                  class="inline-flex max-w-full items-start gap-2"
                  href=${href}
                  rel="nofollow ugc noopener noreferrer"
                  target="_blank"
                  ><span class="mt-0.5 shrink-0">${actionIcon('ExternalLink')}</span
                  ><span class="break-all">${text}</span></a
                >
              </li>`,
          )}
        </ul>`
  }`;
}

import type { Locale } from '@be-music/service-web-theme';
import { html, nothing } from '@be-music/service-web-theme/server';
import { LINK_PREVIEW_PATH } from './client.generated.ts';

/** What a public page tells search engines and link previews of itself (docs/registry-spec.md section 3.1). */
export interface PublicPageMeta {
  /** The Registry's own origin, whichever host the request came by. */
  origin: string;
  /** The page's own path, without a search or a cursor. */
  path: string;
  /** Plain text of any length; `previewDescription` shortens it. */
  description: string;
  /**
   * Whether search engines may list the page: what the Registry lists itself. An unlisted work is previewed where its
   * link is shared, and stays out of search engines.
   */
  listed: boolean;
}

/** About what search results and link previews show of a description before they cut it themselves. */
const MAX_DESCRIPTION_LENGTH = 200;

/** `text` on one line, cut with an ellipsis when it is long. */
export function previewDescription(text: string): string {
  const characters = Array.from(text.replace(/\s+/g, ' ').trim());
  if (characters.length <= MAX_DESCRIPTION_LENGTH) return characters.join('');
  return `${characters
    .slice(0, MAX_DESCRIPTION_LENGTH - 1)
    .join('')
    .trimEnd()}…`;
}

/** The facts of a work that describe it where its author wrote no description, without the missing ones. */
export const previewFacts = (facts: readonly (string | null | undefined)[]): string =>
  facts.filter((fact) => fact != null && fact.trim() !== '').join(' · ');

/**
 * The `<head>` tags about a page for those who have not opened it. A page that does not say that it is public
 * (`meta` is `undefined`: Studio, a draft, a form, an error) stays out of search engines and has no preview.
 */
export function pageMetaTags(meta: PublicPageMeta | undefined, title: string, locale: Locale, requestURL: string) {
  const noindex = html`<meta name="robots" content="noindex" />`;
  if (meta === undefined) return noindex;
  const url = new URL(meta.path, meta.origin).href;
  const languageURL = (language: Locale) => `${url}?lang=${language}`;
  const description = previewDescription(meta.description);
  return html`${
      meta.listed
        ? html`<link rel="canonical" href=${new URL(requestURL).searchParams.has('lang') ? languageURL(locale) : url} />
            <link rel="alternate" hreflang="ja" href=${languageURL('ja')} />
            <link rel="alternate" hreflang="en" href=${languageURL('en')} />
            <link rel="alternate" hreflang="x-default" href=${url} />`
        : noindex
    }
    ${description === '' ? nothing : html`<meta name="description" content=${description} />`}
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Be-Music Registry" />
    <meta property="og:title" content=${title} />
    ${description === '' ? nothing : html`<meta property="og:description" content=${description} />`}
    <meta property="og:url" content=${url} />
    <meta property="og:image" content=${new URL(LINK_PREVIEW_PATH, meta.origin).href} />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="Be-Music Registry" />
    <meta name="twitter:card" content="summary_large_image" />`;
}

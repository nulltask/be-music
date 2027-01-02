import type { Locale } from '@be-music/service-web-theme';
import { html, nothing } from '@be-music/service-web-theme/server';
import { linkCardVersion, type LinkCard } from '@be-music/service-link-preview';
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
  /** The page's own picture; the Registry's stands in without one. */
  card?: PageCard;
}

/** The picture of one page's link previews: what it says, and the path that serves it (card-routes.ts). */
export interface PageCard {
  path: string;
  content: LinkCard;
}

/**
 * Where a page's picture is, and the words that describe it. The address names the language the picture is in and
 * changes with what it says, so a preview does not keep the picture of an older title.
 */
function previewPicture(meta: PublicPageMeta, locale: Locale): { url: string; alt: string } {
  if (meta.card === undefined) return { url: new URL(LINK_PREVIEW_PATH, meta.origin).href, alt: 'Be-Music Registry' };
  const { path, content } = meta.card;
  const url = new URL(path, meta.origin);
  url.searchParams.set('lang', locale);
  url.searchParams.set('v', linkCardVersion(content));
  return { url: url.href, alt: previewFacts([content.title, content.subtitle, 'Be-Music Registry']) };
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
  const picture = previewPicture(meta, locale);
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
    <meta property="og:image" content=${picture.url} />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content=${picture.alt} />
    <meta name="twitter:card" content="summary_large_image" />`;
}

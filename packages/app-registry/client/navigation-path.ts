import { opensElsewhere } from './submit-target.ts';

/** Paths that are not pages: the APIs, the sign-in and the script's own files. */
const NOT_PAGES = /^\/(?:api|v0|assets)(?:\/|$)/;

/** A link, or a form's submission, as the navigation reads it. */
export interface NavigationRequest {
  /** The URL it opens, resolved against the page. */
  url: string;
  /** Its `target` (or the submitter's `formtarget`); empty for this tab. */
  target: string;
  /** Whether a link carries `download`. */
  download?: boolean;
  /** Whether it, or an element around it, asks for a plain load (`data-full-load`). */
  fullLoad?: boolean;
}

/**
 * The path, query and fragment a link or a search opens in place, or `undefined` when the browser should follow it:
 * another site or browsing context, a download, a path that is not a page, or a fragment of the page in view.
 */
export function navigationPath(request: NavigationRequest, current: string): string | undefined {
  if (request.download || request.fullLoad || opensElsewhere(null, request.target)) return undefined;
  let url: URL;
  let here: URL;
  try {
    here = new URL(current);
    url = new URL(request.url, here);
  } catch {
    return undefined;
  }
  if (url.origin !== here.origin || NOT_PAGES.test(url.pathname)) return undefined;
  if (url.hash !== '' && url.pathname === here.pathname && url.search === here.search) return undefined;
  return url.pathname + url.search + url.hash;
}

/** A page the navigation swaps in is HTML; anything else (a download, a JSON answer) loads the plain way. */
export const isPage = (contentType: string | null) => /^text\/html(?:\s*;|$)/i.test(contentType ?? '');

/** The language a page's `<html lang>` declares, or `undefined` when it declares none. */
export function languageOf(page: string): string | undefined {
  return /<html\b[^>]*?\blang=["']?([A-Za-z-]+)/i.exec(page)?.[1];
}

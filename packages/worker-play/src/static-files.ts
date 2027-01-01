/// <reference types="@cloudflare/workers-types" />

import { isPagePath } from '@be-music/app-play/page-paths';

/**
 * Answers `request` with a file of the player's build, and any other page of the player with its one page.
 *
 * A file the build does not have is a 404. Static Assets can answer every miss with the page
 * (`single-page-application`), but then a chunk of an earlier deployment, or one not uploaded yet, comes back as HTML with
 * status 200: the browser and the service worker keep it as the file, and an install stores a shell that cannot start.
 */
export async function serveStaticFile(request: Request, assets: Pick<Fetcher, 'fetch'>): Promise<Response> {
  const file = await assets.fetch(request);
  const url = new URL(request.url);
  if (file.status !== 404 || !isPagePath(url.pathname)) return file;
  return assets.fetch(new Request(new URL('/', url), request));
}

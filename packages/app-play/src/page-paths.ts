/**
 * Whether `pathname` names a page of the player (`/`, `/anything`, `/page.html`), which is answered with the player's
 * one page, rather than a file of its own (`/favicon.svg`). The Worker that serves the player and its service worker both
 * ask here, so a path that is a page online is one offline too.
 */
export function isPagePath(pathname: string): boolean {
  const last = pathname.slice(pathname.lastIndexOf('/') + 1);
  return !last.includes('.') || last.endsWith('.html');
}

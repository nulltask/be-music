/**
 * Whether a path belongs to the Scoreboard Worker on this origin: its API (`/api/*`, Better Auth included). The
 * Scoreboard's pages live on its own host (docs/services.md section 1).
 */
export function isScoreboardPath(pathname: string): boolean {
  return pathname.startsWith('/api/') && pathname !== '/api/player-settings';
}

/** The header identifies the page that sent a request. Only the Worker session authorizes it. */
export function librarySessionError(
  pathname: string,
  owner: string | null,
  subject: string | undefined,
): 401 | 409 | undefined {
  if (!pathname.startsWith('/api/v0/library/') || owner === null) return undefined;
  if (!subject) return owner === 'guest' ? undefined : 401;
  return owner === 'account-' + encodeURIComponent(subject) ? undefined : 409;
}

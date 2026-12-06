/**
 * Whether a path belongs to the Scoreboard Worker on this origin: its API (`/api/*`, Better Auth included). The
 * Scoreboard's pages live on its own host (docs/services.md section 1).
 */
export function isScoreboardPath(pathname: string): boolean {
  return pathname.startsWith('/api/') && pathname !== '/api/player-settings';
}

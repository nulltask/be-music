/**
 * Turns a Scoreboard page path (`/players/...`) into a link to the Scoreboard of the environment the player runs in
 * (docs/services.md section 1): `scoreboard.<site>` next to `play.<site>`, the preview Scoreboard from a branch Preview
 * URL of the preview Player, and production anywhere else (a local dev server).
 */
export function scoreboardLink(path: string, hostname: string): string {
  return `https://scoreboard.${scoreboardSite(hostname)}${path}`;
}

/** An avatar URL from the Scoreboard API, made absolute: a Scoreboard path resolves against {@link scoreboardLink}. */
export function scoreboardAvatarURL(url: string, hostname: string): string {
  return url.startsWith('/') ? scoreboardLink(url, hostname) : url;
}

/** `be-music.app` for `play.be-music.app`, `preview.be-music.app` for `play.preview.be-music.app`, else undefined. */
export function siteOfPlayHost(hostname: string): string | undefined {
  const match = /^play\.(.+)$/.exec(hostname.toLowerCase());
  return match?.[1];
}

function scoreboardSite(hostname: string): string {
  const site = siteOfPlayHost(hostname);
  if (site !== undefined) return site;
  return hostname.toLowerCase().endsWith('-play-preview.be-music.workers.dev')
    ? 'preview.be-music.app'
    : 'be-music.app';
}

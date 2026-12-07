import { configuredServiceOrigins, type ServiceName } from '@be-music/service-web-theme';
import {
  parseServiceOriginsMetaContent,
  SERVICE_ORIGINS_META_NAME,
  type PlayServiceOrigins,
} from './service-origins.ts';

let pageOrigins: PlayServiceOrigins | undefined;

/**
 * The service origins the Worker wrote into this page (`service-origins.ts`), read once. None outside a browser or on
 * a page the Worker did not serve, such as a local dev server.
 */
export function pageServiceOrigins(): PlayServiceOrigins {
  if (pageOrigins !== undefined) return pageOrigins;
  const content =
    typeof document === 'undefined'
      ? undefined
      : document.querySelector(`meta[name="${SERVICE_ORIGINS_META_NAME}"]`)?.getAttribute('content');
  pageOrigins = parseServiceOriginsMetaContent(content);
  return pageOrigins;
}

/** The footer's origins for the services the page's Worker configures; the footer derives the rest from the host. */
export function footerServiceOrigins(
  origins: PlayServiceOrigins = pageServiceOrigins(),
): Partial<Record<ServiceName, string>> {
  return configuredServiceOrigins(origins);
}

/**
 * Turns a Scoreboard page path (`/players/...`) into a link to the Scoreboard of the environment the player runs in
 * (docs/services.md section 1): the Scoreboard the Worker configures, else `scoreboard.<site>` next to `play.<site>`,
 * the preview Scoreboard from a branch Preview URL of the preview Player, and production anywhere else (a local dev
 * server).
 */
export function scoreboardLink(
  path: string,
  hostname: string,
  origins: PlayServiceOrigins = pageServiceOrigins(),
): string {
  const configured = configuredServiceOrigins({ scoreboard: origins.scoreboard }).scoreboard;
  if (configured !== undefined) return new URL(path, configured).href;
  return `https://scoreboard.${scoreboardSite(hostname)}${path}`;
}

/**
 * The Registry of the environment the player runs in: the one the Worker configures, else `registry.<site>` next to
 * the Scoreboard's site, as {@link scoreboardLink} derives it.
 */
export function registryOrigin(hostname: string, origins: PlayServiceOrigins = pageServiceOrigins()): string {
  if (origins.registry !== undefined) {
    try {
      return new URL(origins.registry).origin;
    } catch {
      // Fall through to the derived origin.
    }
  }
  return `https://registry.${scoreboardSite(hostname)}`;
}

/** An avatar URL from the Scoreboard API, made absolute: a Scoreboard path resolves against {@link scoreboardLink}. */
export function scoreboardAvatarURL(
  url: string,
  hostname: string,
  origins: PlayServiceOrigins = pageServiceOrigins(),
): string {
  return url.startsWith('/') ? scoreboardLink(url, hostname, origins) : url;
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

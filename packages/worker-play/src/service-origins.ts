import { playEnvironment } from './app-environment.ts';
import { SERVICE_ORIGINS_META_NAME, serviceOriginsMetaContent } from '@be-music/app-play/service-origins';

/** The bindings (cloudflare.config.ts) that name each service's public origin. */
export interface ServiceOriginBindings {
  PLAY_ENVIRONMENT?: string;
  /** The issuer, `https://<dashboard host>/api/auth`: Accounts runs in the Dashboard Worker. */
  AUTH_ISSUER: string;
  PUBLIC_ORIGIN: string;
  /** The Scoreboard's public origin, which is also its API's audience. */
  API_AUDIENCE: string;
  /** The Registry's public origin, whose catalogs the player's Library reads. Unset, the page derives it. */
  REGISTRY_ORIGIN?: string;
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' };

/** The origin of a URL, or `undefined` for anything else. */
export function originOf(value: string): string | undefined {
  try {
    return new URL(value).origin;
  } catch {
    return undefined;
  }
}

/** `value` as the text of a quoted attribute. */
export const escapeAttribute = (value: string): string => value.replace(/[&"<>]/g, (c) => ESCAPES[c] ?? c);

/**
 * The `<meta>` element that tells the player page its sibling services (`@be-music/app-play/service-origins`). The
 * built page cannot know them, and a workers.dev deployment shares no parent domain to derive them from.
 */
export function serviceOriginsMetaHTML(env: ServiceOriginBindings): string {
  const content = serviceOriginsMetaContent({
    sameOriginAvatars: playEnvironment(env) === 'preview',
    dashboard: originOf(env.AUTH_ISSUER),
    play: originOf(env.PUBLIC_ORIGIN),
    scoreboard: originOf(env.API_AUDIENCE),
    ...(env.REGISTRY_ORIGIN === undefined ? {} : { registry: originOf(env.REGISTRY_ORIGIN) }),
  });
  return `<meta name="${SERVICE_ORIGINS_META_NAME}" content="${escapeAttribute(content)}">`;
}

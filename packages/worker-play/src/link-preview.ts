import { playAppTitle } from '@be-music/app-play/app-title';
import { playEnvironment } from './app-environment.ts';
import { escapeAttribute, originOf, type ServiceOriginBindings } from './service-origins.ts';

/** The player's own picture, from the build of `@be-music/app-play` (scripts/build-link-preview.ts). */
const PLAY_PICTURE_PATH = '/link-preview.png';
const DESCRIPTION =
  'Play BMS charts in your browser: open your own folders and archives, or charts from Be-Music Registry.';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const SCORE_ID = /^[\w-]{1,64}$/u;

/**
 * The picture of what a link to the player opens, which the service that publishes it draws: a Registry Release
 * (`?release=`), a Registry Course (`?course=`) or a score's replay (`?replay=`). `undefined` for every other link, one
 * with a URL for an ID included: a picture comes from the sibling services alone.
 */
function linkedPicture(
  params: URLSearchParams,
  env: ServiceOriginBindings,
): { url: string; parameter: string; id: string } | undefined {
  const registry = env.REGISTRY_ORIGIN === undefined ? undefined : originOf(env.REGISTRY_ORIGIN);
  const scoreboard = originOf(env.API_AUDIENCE);
  const kinds = [
    { parameter: 'release', origin: registry, id: UUID, path: (id: string) => `/cards/releases/${id.toLowerCase()}` },
    { parameter: 'course', origin: registry, id: UUID, path: (id: string) => `/cards/courses/${id.toLowerCase()}` },
    { parameter: 'replay', origin: scoreboard, id: SCORE_ID, path: (id: string) => `/scores/${id}/card` },
  ];
  for (const { parameter, origin, id: pattern, path } of kinds) {
    const id = params.get(parameter)?.trim();
    if (!id) continue;
    return origin !== undefined && pattern.test(id) ? { url: origin + path(id), parameter, id } : undefined;
  }
  return undefined;
}

/** What the player's page at `href` tells link previews of itself, as `<meta>` elements. */
export function linkPreviewMetaHTML(href: string, env: ServiceOriginBindings): string {
  const { searchParams } = new URL(href);
  const title = playAppTitle(playEnvironment(env));
  const linked = linkedPicture(searchParams, env);
  const url = new URL('/', env.PUBLIC_ORIGIN);
  if (linked !== undefined) url.searchParams.set(linked.parameter, linked.id);
  const picture = linked?.url ?? new URL(PLAY_PICTURE_PATH, env.PUBLIC_ORIGIN).href;
  return [
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', title],
    ['property', 'og:title', title],
    ['property', 'og:description', DESCRIPTION],
    ['property', 'og:url', url.href],
    ['property', 'og:image', picture],
    ['property', 'og:image:width', '1200'],
    ['property', 'og:image:height', '630'],
    ['name', 'description', DESCRIPTION],
    ['name', 'twitter:card', 'summary_large_image'],
    ['name', 'twitter:image', picture],
  ]
    .map(([attribute, name, content]) => `<meta ${attribute}="${name}" content="${escapeAttribute(content!)}">`)
    .join('');
}

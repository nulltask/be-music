/**
 * The origins of the services next to this player, as its Worker configures them (cloudflare.config.ts). The built
 * page cannot know them: one build serves every deployment, and a deployment on workers.dev shares no parent domain to
 * derive them from. So the Worker writes them into each page it serves as a `<meta>` element, and the page reads them
 * back (`service-links.ts`). Without the element, as on a local dev server, the page derives them from its host.
 *
 * Kept free of runtime imports: the Worker bundles this module.
 */
export const SERVICE_ORIGINS_META_NAME = 'be-music-service-origins';

/** The services the player links to. The Dashboard also serves Accounts. */
export interface PlayServiceOrigins {
  dashboard?: string;
  play?: string;
  scoreboard?: string;
  /** The Be-Music Registry, whose catalogs the Library reads (docs/registry-spec.md section 3.5). */
  registry?: string;
}

/** The `content` of the `<meta>` element: the origins as JSON, without the ones left unset. */
export function serviceOriginsMetaContent(origins: PlayServiceOrigins): string {
  const entries = (['dashboard', 'play', 'scoreboard', 'registry'] as const)
    .map((name) => [name, origins[name]] as const)
    .filter(
      (entry): entry is readonly [keyof PlayServiceOrigins, string] => typeof entry[1] === 'string' && entry[1] !== '',
    );
  return JSON.stringify(Object.fromEntries(entries));
}

/** The origins in a `<meta>` element's `content`, or none when it is missing or not an object of strings. */
export function parseServiceOriginsMetaContent(content: string | null | undefined): PlayServiceOrigins {
  if (!content) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
  const record = parsed as Record<string, unknown>;
  const result: PlayServiceOrigins = {};
  for (const name of ['dashboard', 'play', 'scoreboard', 'registry'] as const) {
    const value = record[name];
    if (typeof value === 'string' && value !== '') result[name] = value;
  }
  return result;
}

// A play link (docs/player-browser.md, "Be-Music Registry releases"): `?release=<release ID | manifest URL>&chart=<chart ID>&from=<context>`
// opens a Registry release's chart on the select screen, without adding it to the library or starting a play. Be-Music
// Play and its embed read `release` and `chart` the same way.
import { resolveEmbedReleaseURL } from './embed/track-url.ts';

/** Where a link came from, which picks the folder the built-in select screen opens it in. */
export type PlayLinkContext =
  | { readonly kind: 'package'; readonly id: string }
  | { readonly kind: 'creator'; readonly id: string }
  | { readonly kind: 'table'; readonly id: string; readonly level?: string };

export interface PlayLink {
  /** The release's manifest URL: a release ID's on the player's Registry, or the URL as given. */
  readonly manifestURL: string;
  /** `?chart=`: a chart of the manifest (`charts[].chartId`); the release's first chart without one. */
  readonly chartId?: string;
  /** `?from=`: the page the link came from. */
  readonly from?: PlayLinkContext;
}

/** The parameters a play link adds, which the player takes out of the address once it has read the link. */
export const PLAY_LINK_PARAMS = ['release', 'chart', 'course', 'from'] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/**
 * Reads `?from=`: `package:<id>`, `creator:<id>` or `table:<id>[:<level>]`. `undefined` for anything else, so a link
 * from an unknown page still opens, in the default folder.
 */
export function parsePlayLinkContext(value: string | null | undefined): PlayLinkContext | undefined {
  const [kind, id, ...rest] = (value ?? '').trim().split(':');
  if (id === undefined || id === '') return undefined;
  if ((kind === 'package' || kind === 'creator') && rest.length === 0 && UUID.test(id)) {
    return { kind, id: id.toLowerCase() };
  }
  if (kind === 'table') {
    const level = rest.join(':');
    return level === '' ? { kind, id } : { kind, id, level };
  }
  return undefined;
}

/**
 * Reads a play link out of `href`; `undefined` without `?release=`, or when its value is neither a release ID nor a
 * URL the player may read. `registry` is the origin a release ID resolves against.
 */
export function parsePlayLink(href: string, registry: string): PlayLink | undefined {
  const params = new URL(href).searchParams;
  const release = params.get('release');
  if (!release) return undefined;
  const manifestURL = resolveEmbedReleaseURL(release, href, registry);
  if (manifestURL === undefined) return undefined;
  const chartId = params.get('chart')?.trim().toLowerCase();
  const from = parsePlayLinkContext(params.get('from'));
  return {
    manifestURL,
    ...(chartId ? { chartId } : {}),
    ...(from === undefined ? {} : { from }),
  };
}

/** `href` without the play link's parameters, so a reload does not load the link again. Other parameters stay. */
export function withoutPlayLink(href: string): string {
  const url = new URL(href);
  for (const name of PLAY_LINK_PARAMS) url.searchParams.delete(name);
  return url.href;
}

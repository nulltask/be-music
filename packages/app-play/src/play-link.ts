// A play link (docs/player-browser.md, "Be-Music Registry releases"): `?release=<release ID | manifest URL>&chart=<chart ID>&from=<context>`
// opens a Registry release's chart on the select screen, and `?course=<course ID | course URL>` a Registry Course, without
// adding it to the library or starting a play. Be-Music Play and its embed read `release` and `chart` the same way.
import { fetchableURL, resolveEmbedReleaseURL } from './embed/track-url.ts';

/** Where a link came from, which picks the folder the built-in select screen opens it in. */
export type PlayLinkContext =
  | { readonly kind: 'package'; readonly id: string }
  | { readonly kind: 'creator'; readonly id: string }
  | { readonly kind: 'table'; readonly id: string; readonly level?: string };

/** A link to a release's chart (`?release=`). */
export interface ReleasePlayLink {
  /** The release's manifest URL: a release ID's on the player's Registry, or the URL as given. */
  readonly manifestURL: string;
  /** `?chart=`: a chart of the manifest (`charts[].chartId`); the release's first chart without one. */
  readonly chartId?: string;
  /** `?from=`: the page the link came from. */
  readonly from?: PlayLinkContext;
}

/** A link to a Registry Course (`?course=`). */
export interface CoursePlayLink {
  /** The origin of the Registry that publishes it. */
  readonly issuer: string;
  readonly courseId: string;
}

export type PlayLink = ReleasePlayLink | CoursePlayLink;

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

/** Reads `?course=`: a Course ID on `registry`, or the URL a Registry answers the Course at (`/v0/courses/<id>`). */
function parseCourseLink(value: string, href: string, registry: string): CoursePlayLink | undefined {
  const given = value.trim();
  if (UUID.test(given)) return { issuer: new URL(registry).origin, courseId: given.toLowerCase() };
  const fetchable = fetchableURL(given, href);
  if (fetchable === undefined) return undefined;
  const { origin, pathname } = new URL(fetchable);
  const id = /^\/v0\/courses\/([^/]+)$/u.exec(pathname)?.[1];
  return id !== undefined && UUID.test(id) ? { issuer: origin, courseId: id.toLowerCase() } : undefined;
}

/** Whether `href` carries a play link, readable or not. */
export function hasPlayLink(href: string): boolean {
  const params = new URL(href).searchParams;
  return params.has('release') || params.has('course');
}

/**
 * Reads a play link out of `href`; `undefined` without `?release=` or `?course=` (a release wins), or when its value is
 * neither an ID nor a URL the player may read. `registry` is the origin an ID resolves against.
 */
export function parsePlayLink(href: string, registry: string): PlayLink | undefined {
  const params = new URL(href).searchParams;
  const release = params.get('release');
  if (!release) {
    const course = params.get('course');
    return course ? parseCourseLink(course, href, registry) : undefined;
  }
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

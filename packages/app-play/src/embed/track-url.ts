import { resolveURLLoadFetchURL } from '../url-load.ts';

/** How the embed plays a chart: `'preview'` plays it in AUTO like a video, `'play'` lets the viewer play it. */
export type EmbedMode = 'preview' | 'play';

/**
 * Whether the embed waits for a tap before downloading the track: on a phone or tablet (`touchFirst`), whose data may
 * be metered, and wherever the browser asks to save data. A desktop downloads at once.
 */
export function embedWaitsToDownload(device: { touchFirst: boolean }, saveData: boolean | undefined): boolean {
  return device.touchFirst || saveData === true;
}

/** The mode the embed's AUTO checkbox picks: checked plays in AUTO (`'preview'`), cleared lets the viewer play. */
export function embedModeOfAutoPlay(autoPlay: boolean): EmbedMode {
  return autoPlay ? 'preview' : 'play';
}

/**
 * The chart second a play goes on from after the AUTO checkbox changed during it: a started play resumes where it was,
 * in either direction; before the start, or at the top, it starts from the beginning.
 */
export function embedResumeSeconds(started: boolean, seconds: number | undefined): number | undefined {
  return started && seconds !== undefined && Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

/**
 * Whether a click or tap on the stage pauses the play, as it does a video. Not while the viewer plays (`'play'`): a tap
 * there is part of playing, not a request to stop, so only the controls bar and the play's own keys pause it.
 */
export function embedStageTapPauses(mode: EmbedMode): boolean {
  return mode !== 'play';
}

/** How the embed plays, read from the page's query whatever it previews. */
interface EmbedOptions {
  /** `?mode=`: `play` lets the viewer play with the keyboard; `preview` (the default, and any other value) plays in AUTO. */
  readonly mode: EmbedMode;
  /** `?chart=`: the chart to play on its own, a release's by its chart ID or any by its path (`findEmbedChart`); the whole track's list without one. */
  readonly chart?: string;
  /** `?course=`: an LR2 or beatoraja course file inside the archive. Takes precedence over `chart`. */
  readonly course?: string;
  /** `?courseName=`: one course in a file containing several; otherwise show their list. */
  readonly courseName?: string;
}

/** A chart archive an embed previews: the page's `?track=` URL, resolved against the page and fetched through the proxy. */
export interface EmbedArchive extends EmbedOptions {
  readonly kind: 'archive';
  /** The URL as given, resolved against the page. */
  readonly url: string;
  /** Where to fetch it from: the URL itself on this origin, the same-origin proxy otherwise. */
  readonly fetchURL: string;
  /** The archive's file name, for the collection's source label. */
  readonly fileName: string;
}

/**
 * A Be-Music Registry release an embed previews (`?release=`): its BMS Release Manifest, fetched from the Registry
 * directly, which lets any page read a public release.
 */
export interface EmbedRelease extends EmbedOptions {
  readonly kind: 'release';
  readonly manifestURL: string;
}

/**
 * The releases of a Be-Music Registry catalog an embed previews (`?catalog=`, or `?package=` for a Package):
 * a BMS Library Catalog, read page by page from the Registry, whose releases it lists together.
 */
export interface EmbedCatalog extends EmbedOptions {
  readonly kind: 'catalog';
  readonly catalogURL: string;
}

/** What an embed previews: a chart archive, a Registry release, or a Registry catalog of releases. */
export type EmbedTrack = EmbedArchive | EmbedRelease | EmbedCatalog;

const RELEASE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** `value` resolved against the page when it is HTTPS or on the page's own origin; `undefined` otherwise. */
export function fetchableURL(value: string, href: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value.trim(), href);
  } catch {
    return undefined;
  }
  return url.protocol === 'https:' || url.origin === new URL(href).origin ? url.href : undefined;
}

/**
 * The manifest URL a `?release=` value names: a release ID is the shortcut for that release on `registry` (the Registry
 * of the player's environment); anything else is a manifest URL, resolved against the page, which must be HTTPS or on
 * the page's own origin. `undefined` for anything else.
 */
export function resolveEmbedReleaseURL(value: string, href: string, registry: string): string | undefined {
  const trimmed = value.trim();
  if (RELEASE_ID.test(trimmed)) return new URL(`/v0/releases/${trimmed.toLowerCase()}/manifest`, registry).href;
  return fetchableURL(trimmed, href);
}

/**
 * The catalog URL an embed reads: `?catalog=` names one (HTTPS or on the page's origin), and `?package=` names a
 * Package by its ID on `registry` (`?compilation=`, its name before, still does). `undefined` without either, or for a value the embed cannot read.
 */
export function resolveEmbedCatalogURL(params: URLSearchParams, href: string, registry: string): string | undefined {
  const catalog = params.get('catalog');
  if (catalog) return fetchableURL(catalog, href);
  const pkg = (params.get('package') ?? params.get('compilation'))?.trim() ?? '';
  return RELEASE_ID.test(pkg) ? new URL(`/v0/catalogs/package/${pkg.toLowerCase()}`, registry).href : undefined;
}

/**
 * Reads `?track=` (or else `?release=`, or else `?catalog=` / `?package=`), `?mode=`, `?chart=` and the course
 * selectors from `href`; `undefined` without any, or when the URL is not one the embed can fetch. `registry` is the
 * origin a release or Package ID resolves against.
 */
export function parseEmbedTrack(href: string, registry = 'https://registry.be-music.app'): EmbedTrack | undefined {
  const params = new URL(href).searchParams;
  const chart = params.get('chart')?.trim();
  const course = params.get('course')?.trim();
  const courseName = params.get('courseName')?.trim();
  const options: EmbedOptions = {
    mode: params.get('mode')?.trim().toLowerCase() === 'play' ? 'play' : 'preview',
    ...(chart ? { chart } : {}),
    ...(course ? { course, ...(courseName ? { courseName } : {}) } : {}),
  };
  const raw = params.get('track');
  if (!raw) {
    const release = params.get('release');
    if (release) {
      const manifestURL = resolveEmbedReleaseURL(release, href, registry);
      return manifestURL === undefined ? undefined : { kind: 'release', manifestURL, ...options };
    }
    const catalogURL = resolveEmbedCatalogURL(params, href, registry);
    return catalogURL === undefined ? undefined : { kind: 'catalog', catalogURL, ...options };
  }
  let url: URL;
  try {
    url = new URL(raw, href);
  } catch {
    return undefined;
  }
  let fetchURL: string;
  try {
    fetchURL = resolveURLLoadFetchURL(url.href, href);
  } catch {
    return undefined;
  }
  const last = url.pathname.split('/').filter(Boolean).pop();
  let fileName = 'track.zip';
  if (last) {
    try {
      fileName = decodeURIComponent(last);
    } catch {
      fileName = last;
    }
  }
  if (!/\.zip$/iu.test(fileName)) fileName = `${fileName}.zip`;
  return { kind: 'archive', url: url.href, fetchURL, fileName, ...options };
}

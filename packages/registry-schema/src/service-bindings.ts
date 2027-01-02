import type { CatalogEntry } from './catalog.ts';

/**
 * The calls the Registry and the Scoreboard make to each other over Cloudflare service bindings (ADR 0055). Each
 * Worker exports one entrypoint (`RegistryLibrary` in app-registry, `ScoreboardCharts` in app-scoreboard) and binds
 * the other's; both sides type their end with these interfaces, so a change to one end fails to type-check at the
 * other. Every value crosses the boundary through structured clone: plain objects, arrays, strings and numbers only.
 *
 * The two Workers deploy apart, so a caller treats a method added later as optional on the binding it holds and
 * falls back to showing nothing when the method, the binding or the call is missing.
 */

/** A chart file hash, as Registry Course stages and difficulty table entries name charts. */
export interface ChartHash {
  kind: 'sha256' | 'md5';
  hash: string;
}

/** The key of a hash in a lookup's answer: `sha256:<hex>` or `md5:<hex>`. */
export const chartHashKey = (hash: ChartHash): string => `${hash.kind}:${hash.hash}`;

/** The most chart fingerprints one call takes: a creator page's or a track's worth, with room to spare. */
export const MAX_BINDING_FINGERPRINTS = 200;

/** A chart fingerprint (`bmfp0:…`), as loosely as the Registry's resolve API takes one. */
const CHART_FINGERPRINT = /^bmfp0:[\x21-\x7e]{1,256}$/;

/**
 * The distinct, well-formed chart fingerprints of a call's argument, at most {@link MAX_BINDING_FINGERPRINTS}: what
 * either end accepts from the other, whatever the caller sent.
 */
export function bindingFingerprints(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const found = new Set<string>();
  for (const item of value) {
    if (typeof item === 'string' && CHART_FINGERPRINT.test(item)) found.add(item);
    if (found.size >= MAX_BINDING_FINGERPRINTS) break;
  }
  return [...found];
}

/** The most file hashes one call takes: a Course's or a table page's worth. */
export const MAX_BINDING_HASHES = 1000;

const HASH_PATTERNS = { sha256: /^[0-9a-f]{64}$/, md5: /^[0-9a-f]{32}$/ } as const;

/**
 * The well-formed file hashes of a call's argument, at most {@link MAX_BINDING_HASHES}: what either end accepts from the
 * other, whatever the caller sent.
 */
export function bindingHashes(value: unknown): ChartHash[] {
  if (!Array.isArray(value)) return [];
  const found: ChartHash[] = [];
  for (const item of value) {
    const { kind, hash } = (typeof item === 'object' && item !== null ? item : {}) as Partial<ChartHash>;
    if ((kind === 'sha256' || kind === 'md5') && typeof hash === 'string' && HASH_PATTERNS[kind].test(hash))
      found.push({ kind, hash });
    if (found.length >= MAX_BINDING_HASHES) break;
  }
  return found;
}

/** How long a page waits for the other Worker before it renders without what it asked. */
export const BINDING_TIMEOUT_MS = 1500;

/**
 * Runs one call to the other Worker for a page, or answers `fallback` when the binding or its method is missing (the
 * two Workers deploy apart), the call fails, or it takes longer than `timeoutMs`: a page never fails, or waits long,
 * because the other Worker did not answer.
 */
export async function askBinding<T>(
  call: (() => Promise<T>) | undefined,
  fallback: T,
  timeoutMs: number = BINDING_TIMEOUT_MS,
): Promise<T> {
  if (call === undefined) return fallback;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), timeoutMs);
  });
  try {
    return await Promise.race([
      Promise.resolve()
        .then(call)
        .catch(() => fallback),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** The work (BMS Search's) the Scoreboard files a chart under (`chartset`). */
export interface ScoreboardChartset {
  id: string;
  title: string;
}

/**
 * How a chart has been played on the Scoreboard, under the LR2 ruleset its rankings default to. Every chart it has a
 * page for has one; the counts stay zero until the chart is listed.
 */
export interface ScoreboardChartSummary {
  players: number;
  plays: number;
  clears: number;
}

/** The Scoreboard's `ScoreboardCharts` entrypoint, as the Registry's `SCOREBOARD` binding reaches it. */
export interface ScoreboardChartsAPI {
  /** The chart fingerprint the Scoreboard's confirmed chart files give each hash, keyed by {@link chartHashKey}. */
  chartFingerprints(hashes: ChartHash[]): Promise<Record<string, string[]>>;
  /** The chartset each listed chart is filed under, by chart fingerprint; charts in none are left out. */
  chartsets?(fingerprints: string[]): Promise<Record<string, ScoreboardChartset>>;
  /** Play counts of each chart the Scoreboard has a page for, by chart fingerprint; other charts are left out. */
  chartSummaries?(fingerprints: string[]): Promise<Record<string, ScoreboardChartSummary>>;
}

/** A page of a Registry Artist's, Team's or track's published charts, for the Scoreboard's creator page. */
export interface RegistryChartStatsPage {
  name: string;
  total: number;
  more: boolean;
  charts: { fingerprint: string; title: string }[];
}

/** A public track on the Registry that delivers a chart, for the Scoreboard's chart page. */
export interface RegistryChartTrack {
  /** The Registry's track ID: `/tracks/{trackId}` on the Registry opens it. */
  trackId: string;
  title: string;
  artist: string;
  publisher: string;
  /** The chart's own title and subtitle in that Release, when its manifest gives them. */
  chartTitle: string | null;
  chartSubtitle: string | null;
}

/**
 * The newest public Release that delivers a chart, for the web player to list the chart outside its library: the
 * catalog entry, narrowed to that one chart, and the Registry that issued it.
 */
export interface RegistryChartEntry {
  issuer: string;
  entry: CatalogEntry;
}

/** The pictures a chart's newest public Release shows for it, as files: PNG, JPEG, GIF, WebP or BMP. */
export interface RegistryChartPictures {
  /** `#STAGEFILE`, or `#BACKBMP` where the chart has none. */
  stageFile?: Uint8Array;
  banner?: Uint8Array;
}

/** A published Registry Course, for the Scoreboard's course page. */
export interface RegistryCourseLink {
  /** `/courses/{slug}` on the Registry opens it. */
  slug: string;
  name: string;
  publisher: string;
}

/** A difficulty table the Registry publishes, for the Scoreboard to follow. */
export interface RegistryPublishedTable {
  /** `/tables/{slug}/` on the Registry serves it, with `header.json` and `data.json` next to it. */
  slug: string;
  name: string;
}

/** A subscription as the Registry keeps it. */
export interface LibrarySubscription {
  type: 'artist' | 'team' | 'package' | 'track' | 'chart';
  id: string;
  name: string | null;
  catalogURL: string;
  subscribedAt: string;
}

/** A subscription that brings a target into an Account's library, with its target's current name. */
export interface LibraryReason {
  kind: LibrarySubscription['type'];
  id: string;
  name: string;
}

/** A Registry library call's answer: its value, or the problem the Scoreboard answers the player with. */
export type LibraryResult<T> = { ok: true; value: T } | { ok: false; status: number; code: string; detail: string };

/** The Registry's `RegistryLibrary` entrypoint, as the Scoreboard's `REGISTRY` binding reaches it. */
export interface RegistryLibraryAPI {
  chartStatsPage?(kind: 'artist' | 'team' | 'track', id: string, page: number): Promise<RegistryChartStatsPage | null>;
  /** The public tracks that deliver each chart, by chart fingerprint; charts the Registry does not list are left out. */
  chartTracks?(fingerprints: string[]): Promise<Record<string, RegistryChartTrack[]>>;
  /**
   * The newest public Release that delivers each chart, as a catalog entry, by chart fingerprint; charts the Registry
   * does not list are left out.
   */
  chartEntries?(fingerprints: string[]): Promise<Record<string, RegistryChartEntry>>;
  /** The pictures of a chart a public Release delivers; none for a chart the Registry does not list. */
  chartPictures?(fingerprint: string): Promise<RegistryChartPictures>;
  /**
   * The charts each file hash names, keyed by {@link chartHashKey}, by the files the Registry has read itself; a hash of
   * no such file is left out.
   */
  chartFiles?(hashes: ChartHash[]): Promise<Record<string, string[]>>;
  /** The published Courses with this course fingerprint, newest first. */
  coursesByFingerprint?(courseFingerprint: string): Promise<RegistryCourseLink[]>;
  /** Every difficulty table the Registry publishes now. */
  publishedTables?(): Promise<RegistryPublishedTable[]>;
  /**
   * A GET of a published table's files (`/tables/{slug}/`, `header.json`, `data.json`), so the Scoreboard reads them
   * through the binding rather than the public network. Any other path answers 404.
   */
  fetch?(request: Request | string): Promise<Response>;
  subscriptions(accountSub: string): Promise<LibraryResult<LibrarySubscription[]>>;
  subscriptionRevision?(accountSub: string, type: string, id: string): Promise<LibraryResult<number>>;
  subscribe(
    accountSub: string,
    type: string,
    id: string,
    expected?: string,
  ): Promise<LibraryResult<{ subscription: LibrarySubscription; created: boolean }>>;
  unsubscribe(accountSub: string, type: string, id: string, expected?: string): Promise<LibraryResult<null>>;
  /** Why a target (`type` and `id` as a subscription names them) is in the Account's library; empty when it is not. */
  libraryReasons?(accountSub: string, type: string, id: string): Promise<LibraryResult<LibraryReason[]>>;
}

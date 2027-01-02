// A replay opened from a link, as the Scoreboard writes it: a score page's (`?replay=<score ID>`) or a course run page's
// (`?course-replay=<run ID>`). The stored replay is read through this origin's Scoreboard API, then the charts it was
// recorded on are looked for in the library and, when they are not there, on the Be-Music Registry. A chart is matched by
// its file's SHA-256 (or, for a course stage named without one, its MD5) or its chart fingerprint only, never by title
// alone, so a link cannot play a different chart.

import {
  listCourseReplayStageCharts,
  parseCourseReplay,
  parseReplay,
  type BeMusicCourseReplay,
  type BeMusicReplay,
  type CourseReplayStageChart,
} from '@be-music/player-engine/replay';
import type { LibraryChart } from '@be-music/player-scene-model';
import type { Fetch } from './bemuse-fetch.ts';

const SCORE_ID = /^[\w-]{1,64}$/;

function readLinkId(href: string, parameter: string): string | undefined {
  const id = new URL(href).searchParams.get(parameter) ?? '';
  return SCORE_ID.test(id) ? id : undefined;
}

/** The score a page URL asks to watch (`?replay=`), or `undefined` without a valid one. It is an ID, never a URL. */
export function parseReplayLink(href: string): string | undefined {
  return readLinkId(href, 'replay');
}

/**
 * The course run a page URL asks to watch (`?course-replay=`), or `undefined` without a valid one. A link that also names
 * a score (`?replay=`) is that score's.
 */
export function parseCourseReplayLink(href: string): string | undefined {
  return parseReplayLink(href) === undefined ? readLinkId(href, 'course-replay') : undefined;
}

/** `href` without its `?replay=` and `?course-replay=`, so a reload does not ask again. */
export function withoutReplayLink(href: string): string {
  const url = new URL(href);
  url.searchParams.delete('replay');
  url.searchParams.delete('course-replay');
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Why a linked replay cannot play: no such public replay, the Scoreboard out of reach, or a replay not readable here. */
export type ReplayLinkFailure = 'not-found' | 'unavailable' | 'unreadable';

type FetchedReplay<TReplay> = { replay: TReplay } | { failure: ReplayLinkFailure };

/** Reads a stored replay. The session rides along, so a player can watch a play only they can see. */
async function fetchStoredReplay<TReplay>(
  path: string,
  parse: (text: string) => TReplay,
  doFetch: Fetch,
): Promise<FetchedReplay<TReplay>> {
  let text: string;
  try {
    const url = new URL(path, globalThis.location?.href ?? 'http://localhost/').href;
    const response = await doFetch(url, { credentials: 'same-origin' });
    if (!response.ok) return { failure: response.status === 404 ? 'not-found' : 'unavailable' };
    text = await response.text();
  } catch {
    return { failure: 'unavailable' };
  }
  try {
    return { replay: parse(text) };
  } catch {
    return { failure: 'unreadable' };
  }
}

/** Reads a score's stored replay. */
export function fetchScoreReplay(scoreId: string, doFetch: Fetch = fetch): Promise<FetchedReplay<BeMusicReplay>> {
  return fetchStoredReplay(`/api/v0/scores/${encodeURIComponent(scoreId)}/replay`, parseReplay, doFetch);
}

/** Reads a course run's stored replay. */
export function fetchCourseRunReplay(
  runId: string,
  doFetch: Fetch = fetch,
): Promise<FetchedReplay<BeMusicCourseReplay>> {
  return fetchStoredReplay(`/api/v0/course-scores/${encodeURIComponent(runId)}/replay`, parseCourseReplay, doFetch);
}

/** A published release that delivers the chart, and the SHA-256 the chart's file has in it. */
export interface RegistryChartRelease {
  manifestURL: string;
  sha256: string;
}

/**
 * The newest Registry release that delivers a chart (`GET /v0/charts/resolve`): by the chart file's SHA-256, then by its
 * MD5 (all a difficulty table's song list may name), then by the chart fingerprint, which another file of the same chart
 * shares. `undefined` when none does or the Registry does not answer.
 */
export async function findRegistryChartRelease(
  chart: { readonly sha256?: string; readonly md5?: string; readonly chartFingerprint?: string },
  registryOrigin: string,
  doFetch: Fetch = fetch,
): Promise<RegistryChartRelease | undefined> {
  const queries = [
    ['sha256', chart.sha256?.toLowerCase()],
    ['md5', chart.md5?.toLowerCase()],
    ['fingerprint', chart.chartFingerprint],
  ] as const;
  for (const [key, value] of queries) {
    if (value === undefined || value.length === 0) continue;
    try {
      const url = new URL('/v0/charts/resolve', registryOrigin);
      url.searchParams.set(key, value);
      const response = await doFetch(url.href, { credentials: 'omit' });
      if (!response.ok) continue;
      const body = (await response.json()) as {
        items?: Array<{ sha256?: unknown; release?: { manifestURL?: unknown } }>;
      };
      const found = body.items?.[0];
      const manifestURL = found?.release?.manifestURL;
      if (typeof found?.sha256 === 'string' && typeof manifestURL === 'string') {
        return { manifestURL, sha256: found.sha256.toLowerCase() };
      }
    } catch {
      // The chart can still come from the player's own files.
    }
  }
  return undefined;
}

/** What identifies a chart a replay was recorded on. */
export type RecordedChart = Parameters<typeof findRegistryChartRelease>[0];

/** A link still being read; `progress` counts the releases loaded when it takes several. */
export interface ReplayLinkLoading {
  kind: 'loading';
  progress?: { loaded: number; total: number };
}

type PendingLinkState = ReplayLinkLoading | { kind: 'failed'; failure: ReplayLinkFailure };

export type ReplayLinkState =
  | PendingLinkState
  | { kind: 'ready'; replay: BeMusicReplay; chart: LibraryChart }
  /** The chart is neither in the library nor on the Registry: the link waits for the player to load it. */
  | { kind: 'missing'; replay: BeMusicReplay };

export type CourseReplayLinkState =
  | PendingLinkState
  /** `charts` holds every stage's chart, in order. */
  | { kind: 'ready'; replay: BeMusicCourseReplay; charts: LibraryChart[] }
  /** These stages' charts are neither in the library nor on the Registry: nothing plays until all are loaded. */
  | { kind: 'missing'; replay: BeMusicCourseReplay; stages: CourseReplayStageChart[] };

interface LinkDeps<TReplay, TState> {
  fetchReplay(): Promise<FetchedReplay<TReplay>>;
  findRelease(chart: RecordedChart): Promise<RegistryChartRelease | undefined>;
  loadRelease(manifestURL: string): Promise<void>;
  onChange(state: TState | PendingLinkState): void;
}

/** The SHA-256 of the Registry's file of a chart, by the chart's place in the replay. */
type ReleasedHashes = ReadonlyMap<number, string>;

type FoundCharts = ReadonlyArray<LibraryChart | undefined>;

/** One linked replay, from its link to every chart it plays on. */
abstract class ChartsLink<TReplay, TState extends { kind: string }> {
  private current: TState | PendingLinkState = { kind: 'loading' };
  /** The replay waiting for charts, and how many it lacks. */
  private waiting: { replay: TReplay; missing: number } | undefined;
  private readonly released = new Map<number, string>();
  private cancelled = false;
  private readonly linkDeps: LinkDeps<TReplay, TState>;

  protected constructor(deps: LinkDeps<TReplay, TState>) {
    this.linkDeps = deps;
  }

  /** The charts `replay` was recorded on, in order. */
  protected abstract chartsOf(replay: TReplay): readonly RecordedChart[];
  /** The library's chart for each of {@link chartsOf}. */
  protected abstract findCharts(replay: TReplay, released: ReleasedHashes): Promise<FoundCharts>;
  /** The state once the library was searched: ready with every chart, else missing some. */
  protected abstract settle(replay: TReplay, charts: FoundCharts): TState;

  public get state(): TState | PendingLinkState {
    return this.current;
  }

  /** The player turned the link down: no further release is loaded. */
  public cancel(): void {
    this.cancelled = true;
    this.waiting = undefined;
  }

  public async load(): Promise<void> {
    const fetched = await this.linkDeps.fetchReplay();
    if ('failure' in fetched) return this.set({ kind: 'failed', failure: fetched.failure });
    const { replay } = fetched;
    let charts = await this.findCharts(replay, this.released);
    if (charts.includes(undefined) && (await this.loadReleases(replay, charts))) {
      charts = await this.findCharts(replay, this.released);
    }
    if (!this.cancelled) this.search(replay, charts);
  }

  /** Looks for the missing charts again, after the library changed; says so when it found one. */
  public async recheck(): Promise<void> {
    const { waiting } = this;
    if (waiting === undefined) return;
    const charts = await this.findCharts(waiting.replay, this.released);
    if (this.waiting === waiting && countMissing(charts) < waiting.missing) this.search(waiting.replay, charts);
  }

  /** Loads the Registry releases that deliver the missing charts, one after another. Returns whether there was one. */
  private async loadReleases(replay: TReplay, found: FoundCharts): Promise<boolean> {
    const manifestURLs = new Set<string>();
    for (const [index, chart] of this.chartsOf(replay).entries()) {
      if (found[index] !== undefined) continue;
      if (this.cancelled) return false;
      const release = await this.linkDeps.findRelease(chart);
      if (release === undefined) continue;
      this.released.set(index, release.sha256);
      manifestURLs.add(release.manifestURL);
    }
    let loaded = 0;
    for (const manifestURL of manifestURLs) {
      if (this.cancelled) return false;
      if (manifestURLs.size > 1) this.set({ kind: 'loading', progress: { loaded, total: manifestURLs.size } });
      await this.linkDeps.loadRelease(manifestURL);
      loaded += 1;
    }
    return loaded > 0;
  }

  private search(replay: TReplay, charts: FoundCharts): void {
    const missing = countMissing(charts);
    this.waiting = missing > 0 ? { replay, missing } : undefined;
    this.set(this.settle(replay, charts));
  }

  private set(state: TState | PendingLinkState): void {
    this.current = state;
    this.linkDeps.onChange(state);
  }
}

function countMissing(charts: FoundCharts): number {
  return charts.filter((chart) => chart === undefined).length;
}

export interface ReplayLinkDeps extends LinkDeps<BeMusicReplay, ReplayLinkState> {
  /** The library's chart a replay was recorded on; `sha256` is another file hash the chart may have. */
  findChart(replay: BeMusicReplay, sha256?: string): Promise<LibraryChart | undefined>;
}

/** A linked replay of one chart (`?replay=`). */
export class ReplayLink extends ChartsLink<BeMusicReplay, ReplayLinkState> {
  private readonly deps: ReplayLinkDeps;

  public constructor(deps: ReplayLinkDeps) {
    super(deps);
    this.deps = deps;
  }

  protected chartsOf(replay: BeMusicReplay): readonly RecordedChart[] {
    return [replay.chart];
  }

  protected async findCharts(replay: BeMusicReplay, released: ReleasedHashes): Promise<FoundCharts> {
    return [await this.deps.findChart(replay, released.get(0))];
  }

  protected settle(replay: BeMusicReplay, [chart]: FoundCharts): ReplayLinkState {
    return chart === undefined ? { kind: 'missing', replay } : { kind: 'ready', replay, chart };
  }
}

export interface CourseReplayLinkDeps extends LinkDeps<BeMusicCourseReplay, CourseReplayLinkState> {
  /** The library's chart for each stage; `released` has another file hash a stage's chart may have, by stage index. */
  findStageCharts(replay: BeMusicCourseReplay, released: ReleasedHashes): Promise<FoundCharts>;
}

/** A linked replay of a course run (`?course-replay=`), which plays with every stage's chart or not at all. */
export class CourseReplayLink extends ChartsLink<BeMusicCourseReplay, CourseReplayLinkState> {
  private readonly deps: CourseReplayLinkDeps;

  public constructor(deps: CourseReplayLinkDeps) {
    super(deps);
    this.deps = deps;
  }

  protected chartsOf(replay: BeMusicCourseReplay): readonly RecordedChart[] {
    return listCourseReplayStageCharts(replay);
  }

  protected findCharts(replay: BeMusicCourseReplay, released: ReleasedHashes): Promise<FoundCharts> {
    return this.deps.findStageCharts(replay, released);
  }

  protected settle(replay: BeMusicCourseReplay, charts: FoundCharts): CourseReplayLinkState {
    const found = charts.filter((chart) => chart !== undefined);
    if (found.length === charts.length) return { kind: 'ready', replay, charts: found };
    const stages = listCourseReplayStageCharts(replay).filter((stage) => charts[stage.index] === undefined);
    return { kind: 'missing', replay, stages };
  }
}

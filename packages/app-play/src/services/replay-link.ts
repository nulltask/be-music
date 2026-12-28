// A replay opened from a link (`?replay=<score ID>`), as a Scoreboard score page writes it: the stored replay is read
// through this origin's Scoreboard API, then the chart it was recorded on is looked for in the library and, when it is
// not there, on the Be-Music Registry. The chart is matched by its file's SHA-256 or its chart fingerprint only, never by
// title, so a link cannot play a different chart.

import { parseReplay, type BeMusicReplay } from '@be-music/player-engine/replay';
import type { LibraryChart } from '@be-music/player-scene-model';
import type { Fetch } from './bemuse-fetch.ts';

const SCORE_ID = /^[\w-]{1,64}$/;

/** The score a page URL asks to watch (`?replay=`), or `undefined` without a valid one. It is an ID, never a URL. */
export function parseReplayLink(href: string): string | undefined {
  const id = new URL(href).searchParams.get('replay') ?? '';
  return SCORE_ID.test(id) ? id : undefined;
}

/** `href` without its `?replay=`, so a reload does not ask again. */
export function withoutReplayLink(href: string): string {
  const url = new URL(href);
  url.searchParams.delete('replay');
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Why a linked replay cannot play: no such public replay, the Scoreboard out of reach, or a replay not readable here. */
export type ReplayLinkFailure = 'not-found' | 'unavailable' | 'unreadable';

/** Reads a score's stored replay. The session rides along, so a player can watch a play only they can see. */
export async function fetchScoreReplay(
  scoreId: string,
  doFetch: Fetch = fetch,
): Promise<{ replay: BeMusicReplay } | { failure: ReplayLinkFailure }> {
  let text: string;
  try {
    const path = `/api/v0/scores/${encodeURIComponent(scoreId)}/replay`;
    const url = new URL(path, globalThis.location?.href ?? 'http://localhost/').href;
    const response = await doFetch(url, { credentials: 'same-origin' });
    if (!response.ok) return { failure: response.status === 404 ? 'not-found' : 'unavailable' };
    text = await response.text();
  } catch {
    return { failure: 'unavailable' };
  }
  try {
    return { replay: parseReplay(text) };
  } catch {
    return { failure: 'unreadable' };
  }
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

export type ReplayLinkState =
  | { kind: 'loading' }
  | { kind: 'ready'; replay: BeMusicReplay; chart: LibraryChart }
  /** The chart is neither in the library nor on the Registry: the link waits for the player to load it. */
  | { kind: 'missing'; replay: BeMusicReplay }
  | { kind: 'failed'; failure: ReplayLinkFailure };

export interface ReplayLinkDeps {
  fetchReplay(): ReturnType<typeof fetchScoreReplay>;
  /** The library's chart a replay was recorded on; `sha256` is another file hash the chart may have. */
  findChart(replay: BeMusicReplay, sha256?: string): Promise<LibraryChart | undefined>;
  findRelease(chart: BeMusicReplay['chart']): Promise<RegistryChartRelease | undefined>;
  loadRelease(manifestURL: string): Promise<void>;
  onChange(state: ReplayLinkState): void;
}

/** One linked replay, from its link to a chart it can play on. */
export class ReplayLink {
  private current: ReplayLinkState = { kind: 'loading' };
  private readonly deps: ReplayLinkDeps;

  public constructor(deps: ReplayLinkDeps) {
    this.deps = deps;
  }

  public get state(): ReplayLinkState {
    return this.current;
  }

  public async load(): Promise<void> {
    const fetched = await this.deps.fetchReplay();
    if ('failure' in fetched) return this.set({ kind: 'failed', failure: fetched.failure });
    const { replay } = fetched;
    let chart = await this.deps.findChart(replay);
    if (chart === undefined) {
      const release = await this.deps.findRelease(replay.chart);
      if (release !== undefined) {
        await this.deps.loadRelease(release.manifestURL);
        chart = await this.deps.findChart(replay, release.sha256);
      }
    }
    this.set(chart === undefined ? { kind: 'missing', replay } : { kind: 'ready', replay, chart });
  }

  /** Looks for a missing chart again, after the library changed. */
  public async recheck(): Promise<void> {
    if (this.current.kind !== 'missing') return;
    const { replay } = this.current;
    const chart = await this.deps.findChart(replay);
    if (chart !== undefined && this.current.kind === 'missing') this.set({ kind: 'ready', replay, chart });
  }

  private set(state: ReplayLinkState): void {
    this.current = state;
    this.deps.onChange(state);
  }
}

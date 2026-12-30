// The orders of the built-in select screen that take the Scoreboard's records (docs/scoreboard.md section 9): by the
// difference from a rival, by place and by clear rate. A folder is read whole once such a sort is picked in it or it is
// opened under one, and put in order once; what arrives later moves nothing.

import type { RankedRulesetId } from '@be-music/registry-schema';
import {
  SCOREBOARD_SORTS,
  type LibraryChart,
  type LibraryFolderOrder,
  type ScoreboardSort,
} from '@be-music/player-scene-model';
import type { ScoreboardSortRequest, ScoreboardSortSource } from '@be-music/player-browser/host';
import { playerText } from '../player-copy.ts';
import { rowChartFingerprint } from './library-chart-fingerprint.ts';
import { LIST_RETRY_MS, RetryLaterError } from './paged-list.ts';
import { ScoreboardCache, type ScoreboardCaches } from './scoreboard-caches.ts';
import { fetchChartSummaries, rankedRuleset, type ChartSummary } from './scoreboard-lists.ts';

/** How many charts one request names, as `POST /charts/summaries` takes at most. */
export const SORT_BATCH = 200;

/** How many requests run at once. */
const REQUESTS = 2;

/** How long a folder's summaries are kept: opened again or sorted another way until then, it is not read again. */
export const SORT_FRESH_MS = 5 * 60_000;

/** How long charts are fingerprinted before the screen gets to draw. */
const SLICE_MS = 8;

export interface ScoreboardSortsDeps {
  readonly caches: ScoreboardCaches;
  readonly ruleset: () => string;
  /** The player's own best EX score on a chart, as this device keeps it. */
  readonly ownEXScore: (chart: LibraryChart) => number | undefined;
  /** Gives the select screen a folder's order; `undefined` makes it forget the one it has and ask again. */
  readonly order: (order: LibraryFolderOrder | undefined) => void;
  readonly say: (text: string) => void;
  readonly warn: (message: string, error: unknown) => void;
  readonly now?: () => number;
  /** Lets the screen draw between two slices of fingerprinting. */
  readonly pause?: () => Promise<void>;
  readonly fingerprintOf?: (chart: LibraryChart) => string | undefined;
  readonly read?: typeof fetchChartSummaries;
}

/** What the Scoreboard said of one folder's charts, by chart id. */
interface FolderSummaries {
  readonly ruleset: RankedRulesetId;
  readonly folder: string;
  readonly readAt: number;
  /** A chart the Scoreboard has no record on is held as `undefined`. */
  readonly byId: ReadonlyMap<string, ChartSummary | undefined>;
}

/**
 * What puts a chart in its place under `sort`, the lowest first, or `undefined` for one that goes last: the player's EX
 * score less the best rival's, the player's place, or the share of players who cleared it, the highest first.
 */
export function scoreboardSortKey(
  sort: ScoreboardSort,
  summary: ChartSummary | undefined,
  ownEXScore: number | undefined,
): number | undefined {
  if (summary === undefined) return undefined;
  switch (sort) {
    case 'RIVAL_DIFF': {
      const rival = summary.rivals[0];
      return rival === undefined || ownEXScore === undefined ? undefined : ownEXScore - rival.exScore;
    }
    case 'RANK':
      return summary.myRank;
    case 'CLEAR_RATE':
      return summary.players > 0 ? -summary.clearedPlayers / summary.players : undefined;
  }
}

export class ScoreboardSorts extends ScoreboardCache implements ScoreboardSortSource {
  private readonly deps: Required<ScoreboardSortsDeps>;
  private reached = false;
  private player: string | undefined;
  /** The folder read last: going through its sorts reads it once. */
  private kept: FolderSummaries | undefined;
  /** The request being read for; a newer one, or a change of player or ruleset, replaces it. */
  private current: ScoreboardSortRequest | undefined;
  private pausedUntil = Number.NEGATIVE_INFINITY;
  /** Moves when a play of the player's was sent: a folder being read since before is not kept. */
  private epoch = 0;

  public constructor(deps: ScoreboardSortsDeps) {
    super(deps.caches);
    this.deps = {
      now: () => Date.now(),
      pause: () => new Promise((resolve) => setTimeout(resolve)),
      fingerprintOf: rowChartFingerprint,
      read: (query) => fetchChartSummaries(query),
      ...deps,
    };
  }

  /** The clear rate is anyone's to sort by; the others compare the signed-in player. */
  public available(): readonly ScoreboardSort[] {
    if (!this.reached || rankedRuleset(this.deps.ruleset()) === undefined) return [];
    return this.player === undefined ? ['CLEAR_RATE'] : SCOREBOARD_SORTS;
  }

  /** The Scoreboard answered, and says who is signed in, by handle. */
  public setPlayer(handle: string | undefined): void {
    if (this.reached && handle === this.player) return;
    this.reached = true;
    this.player = handle;
    this.forget();
  }

  /** A play of the player's reached the Scoreboard: the next folder opened is read again. The one shown stays. */
  public submitted(): void {
    this.epoch += 1;
    this.kept = undefined;
  }

  /** The judge ruleset changed: the orders are of its records. */
  public rulesetChanged(): void {
    this.forget();
  }

  public wanted(request: ScoreboardSortRequest): void {
    this.current = undefined;
    const ruleset = rankedRuleset(this.deps.ruleset());
    if (ruleset === undefined || !this.available().includes(request.sort)) return;
    const { kept } = this;
    if (
      kept !== undefined &&
      kept.ruleset === ruleset &&
      kept.folder === request.folder &&
      this.deps.now() - kept.readAt < SORT_FRESH_MS &&
      request.charts.every(({ id }) => kept.byId.has(id))
    ) {
      this.give(request, kept);
      return;
    }
    const copy = playerText().scoreboardSort;
    if (this.deps.now() < this.pausedUntil) {
      this.deps.say(copy.unread);
      return;
    }
    this.current = request;
    this.deps.say(copy.reading);
    void this.read(request, ruleset);
  }

  private forget(): void {
    this.kept = undefined;
    this.current = undefined;
    this.deps.order(undefined);
  }

  private give({ sort, folder, charts }: ScoreboardSortRequest, { byId }: FolderSummaries): void {
    const keys = new Map<string, number>();
    for (const chart of charts) {
      const key = scoreboardSortKey(sort, byId.get(chart.id), this.deps.ownEXScore(chart));
      if (key !== undefined) keys.set(chart.id, key);
    }
    this.deps.order({ sort, folder, keys });
  }

  private async read(request: ScoreboardSortRequest, ruleset: RankedRulesetId): Promise<void> {
    const copy = playerText().scoreboardSort;
    const readAt = this.deps.now();
    const { epoch } = this;
    try {
      const named = await this.fingerprints(request);
      if (named === undefined) return;
      const summaries = await this.summaries(request, ruleset, [...new Set(named.values())]);
      if (summaries === undefined) return;
      const byId = new Map(
        request.charts.map(({ id }) => {
          const fingerprint = named.get(id);
          return [id, fingerprint === undefined ? undefined : summaries.get(fingerprint)] as const;
        }),
      );
      const read = { ruleset, folder: request.folder, readAt, byId };
      if (epoch === this.epoch) this.kept = read;
      this.current = undefined;
      this.give(request, read);
      this.deps.say(copy.sorted);
    } catch (error) {
      if (this.current !== request) return;
      this.current = undefined;
      const waitMs = error instanceof RetryLaterError ? Math.max(error.retryAfterMs, LIST_RETRY_MS) : LIST_RETRY_MS;
      this.pausedUntil = this.deps.now() + waitMs;
      this.deps.say(copy.unread);
      this.deps.warn('Sort: the charts’ summaries could not be read', error);
    }
  }

  /** The fingerprints of the request's charts by id, worked out a slice at a time; `undefined` once it is replaced. */
  private async fingerprints(request: ScoreboardSortRequest): Promise<Map<string, string> | undefined> {
    const named = new Map<string, string>();
    let until = this.deps.now() + SLICE_MS;
    for (const chart of request.charts) {
      const fingerprint = this.deps.fingerprintOf(chart);
      if (fingerprint !== undefined) named.set(chart.id, fingerprint);
      if (this.deps.now() < until) continue;
      await this.deps.pause();
      if (this.current !== request) return undefined;
      until = this.deps.now() + SLICE_MS;
    }
    return named;
  }

  /** The summaries of `fingerprints`, {@link REQUESTS} requests at once; `undefined` once the request is replaced. */
  private async summaries(
    request: ScoreboardSortRequest,
    ruleset: RankedRulesetId,
    fingerprints: readonly string[],
  ): Promise<Map<string, ChartSummary> | undefined> {
    const all = new Map<string, ChartSummary>();
    const size = SORT_BATCH * REQUESTS;
    for (let start = 0; start < fingerprints.length; start += size) {
      const batches: string[][] = [];
      for (let from = start; from < Math.min(start + size, fingerprints.length); from += SORT_BATCH)
        batches.push(fingerprints.slice(from, from + SORT_BATCH));
      const answers = await Promise.all(
        batches.map((chartFingerprints) => this.deps.read({ ruleset, chartFingerprints })),
      );
      if (this.current !== request) return undefined;
      for (const answer of answers) for (const [fingerprint, summary] of answer) all.set(fingerprint, summary);
    }
    return all;
  }
}

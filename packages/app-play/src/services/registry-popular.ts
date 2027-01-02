// The Most played folder of Be-Music Registry (docs/scoreboard.md section 9): the offered charts by how many players
// have a record on them, as `POST /charts/summaries` tells it. Nothing is asked until the folder is opened with every
// release listed, and then a part at a time.

import type { RankedRulesetId } from '@be-music/registry-schema';
import type { LibraryChart, LibraryFolder } from '@be-music/player-scene-model';
import { playerText } from '../player-copy.ts';
import { rowChartFingerprint } from './library-chart-fingerprint.ts';
import { LIST_RETRY_MS, RetryLaterError } from './paged-list.ts';
import type { ReadOn } from './registry-views.ts';
import { ScoreboardCache, type ScoreboardCaches } from './scoreboard-caches.ts';
import { fetchChartSummaries, rankedRuleset } from './scoreboard-lists.ts';

/** The `moreId` of the folder once every release is listed: the key its records are asked for by. */
export const POPULAR_MORE_ID = 'registry-popular';

/** How many charts one request asks about, the most the Scoreboard answers for. */
export const POPULAR_BATCH = 200;

/** The most charts the folder lists. */
export const POPULAR_LIMIT = 100;

export interface PopularChartsDeps {
  readonly caches: ScoreboardCaches;
  readonly ruleset: () => string;
  /** Lists the folders again, keeping the select screen where it was. */
  readonly relist: () => unknown;
  readonly warn: (message: string, error: unknown) => void;
  readonly now?: () => number;
  readonly fingerprintOf?: (chart: LibraryChart) => string | undefined;
  readonly read?: typeof fetchChartSummaries;
}

/** What the Scoreboard said of the offered charts so far, under one ruleset. */
interface Told {
  readonly ruleset: RankedRulesetId;
  /** The charts asked about since the last play was sent, by id. */
  asked: Set<string>;
  /** The players with a record, by chart id. */
  readonly players: Map<string, number>;
  loading: boolean;
  failed: boolean;
}

export class PopularCharts extends ScoreboardCache {
  private readonly deps: Required<PopularChartsDeps>;
  private told: Told | undefined;
  private reached = false;
  private player: string | undefined;
  private charts: readonly LibraryChart[] = [];
  private pausedUntil = Number.NEGATIVE_INFINITY;

  public constructor(deps: PopularChartsDeps) {
    super(deps.caches);
    this.deps = {
      now: () => Date.now(),
      fingerprintOf: rowChartFingerprint,
      read: (query) => fetchChartSummaries(query),
      ...deps,
    };
  }

  /** The Scoreboard answered: the folder is listed from now on. */
  public setPlayer(handle: string | undefined): void {
    if (this.reached && handle === this.player) return;
    this.reached = true;
    this.player = handle;
    this.told = undefined;
    this.deps.relist();
  }

  /** The counts shown stay until the folder asks again. An answer on its way was counted before the play. */
  public submitted(): void {
    if (this.told === undefined) return;
    this.told = { ...this.told, asked: new Set(), players: new Map(this.told.players), loading: false };
    this.deps.relist();
  }

  public rulesetChanged(): void {
    if (this.reached) this.deps.relist();
  }

  /**
   * The folder of `charts`, the most players first, or `undefined` before the Scoreboard answered and under a ruleset it
   * does not rank. `more` says what is left to read of the releases, which comes first.
   */
  public folder(charts: readonly LibraryChart[], more: ReadOn): LibraryFolder | undefined {
    this.charts = charts;
    const ruleset = rankedRuleset(this.deps.ruleset());
    if (!this.reached || ruleset === undefined) return undefined;
    const told = this.told?.ruleset === ruleset ? this.told : undefined;
    const copy = playerText().selectCategories;
    const listed = charts
      .flatMap((chart) => {
        const players = told?.players.get(chart.id) ?? 0;
        return players > 0 ? [{ chart, players }] : [];
      })
      .sort((a, b) => b.players - a.players)
      .slice(0, POPULAR_LIMIT);
    const reading = more.moreId !== undefined || more.loading !== undefined;
    const left = told === undefined || charts.some(({ id }) => !told.asked.has(id));
    return {
      label: copy.mostPlayed,
      charts: listed.map(({ chart }) => chart),
      ordered: true,
      chartNotes: new Map(listed.map(({ chart, players }) => [chart.id, copy.playerCount(players)])),
      emptyLabel: told?.failed === true ? copy.scoreboardUnread : copy.nothingListed,
      ...(reading
        ? more
        : {
            ...(told?.loading === true ? { loading: { label: copy.loading } } : {}),
            ...(left ? { moreId: POPULAR_MORE_ID, readWhole: true } : {}),
          }),
    };
  }

  /** Asks about the next charts. Whether `id` was the folder's. */
  public more(id: string): boolean {
    if (id !== POPULAR_MORE_ID) return false;
    const ruleset = rankedRuleset(this.deps.ruleset());
    if (ruleset === undefined || this.deps.now() < this.pausedUntil) return true;
    if (this.told?.ruleset !== ruleset)
      this.told = { ruleset, asked: new Set(), players: new Map(), loading: false, failed: false };
    if (this.told.loading) return true;
    this.told.loading = true;
    void this.read(this.told);
    this.deps.relist();
    return true;
  }

  private async read(told: Told): Promise<void> {
    const batch = this.charts.filter(({ id }) => !told.asked.has(id)).slice(0, POPULAR_BATCH);
    const fingerprints = new Map(batch.map((chart) => [chart.id, this.deps.fingerprintOf(chart)]));
    const chartFingerprints = [...new Set(fingerprints.values())].filter((value) => value !== undefined);
    try {
      const summaries =
        chartFingerprints.length === 0 ? undefined : await this.deps.read({ ruleset: told.ruleset, chartFingerprints });
      if (this.told !== told) return;
      for (const [id, fingerprint] of fingerprints) {
        told.asked.add(id);
        told.players.set(id, (fingerprint && summaries?.get(fingerprint)?.players) || 0);
      }
      told.failed = false;
    } catch (error) {
      if (this.told !== told) return;
      told.failed = true;
      const wait = error instanceof RetryLaterError ? Math.max(error.retryAfterMs, LIST_RETRY_MS) : LIST_RETRY_MS;
      this.pausedUntil = this.deps.now() + wait;
      this.deps.warn('Most played: the charts’ summaries could not be read', error);
    }
    told.loading = false;
    this.deps.relist();
  }
}

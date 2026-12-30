import type { RankedRulesetId } from '@be-music/registry-schema';
import { localOnly } from '../local-only.ts';
// What the Scoreboard knows of the charts around the select screen's cursor (docs/scoreboard.md section 9): how many
// play and clear each, the player's place, and a rival to compare with. Asked for once the cursor rests, kept for a few
// minutes and never stored.

import { clearLampAtRank } from '@be-music/player-engine/ruleset';
import {
  OFFLINE_RANKING,
  type ChartRanking,
  type ChartRankingState,
  type LibraryChart,
  type LibraryFolder,
} from '@be-music/player-scene-model';
import type { BeMusicChartScoreboard } from '@be-music/player-skin-sdk';
import { rowChartFingerprint } from './library-chart-fingerprint.ts';
import { LIST_RETRY_MS, RetryLaterError } from './paged-list.ts';
import { ScoreboardCache, type ScoreboardCaches } from './scoreboard-caches.ts';
import {
  fetchChartSummaries,
  rankedRuleset,
  type ChartSummary,
  type Rival,
  type ScoreboardBest,
} from './scoreboard-lists.ts';

/** How long the cursor rests before the charts around it are asked for. */
export const SUMMARY_REST_MS = 150;

/** How long a chart's summary is kept before it is asked for again. */
export const SUMMARIES_FRESH_MS = 5 * 60_000;

/** How long charts are fingerprinted before the screen gets to draw. */
const SLICE_MS = 8;

/** A rival the charts of an open folder are compared with, and their best on a chart of it. */
export interface FolderOpponent {
  readonly rival: Rival;
  readonly bestOn: (chartFingerprint: string) => ScoreboardBest | undefined;
}

export interface ChartSummariesDeps {
  readonly caches: ScoreboardCaches;
  readonly ruleset: () => string;
  /** The rival whose folder is among `path`, if any. */
  readonly opponentIn: (path: readonly LibraryFolder[]) => FolderOpponent | undefined;
  /** Summaries arrived, or went: the select screen draws the same list again. */
  readonly redraw: () => void;
  readonly warn: (message: string, error: unknown) => void;
  readonly now?: () => number;
  /** The clock of the screens, which a ranking's state is dated by. */
  readonly screenNow?: () => number;
  /** Waits before going on: the cursor's rest, or a break (0) that lets the screen draw. */
  readonly wait?: (ms: number) => Promise<void>;
  readonly fingerprintOf?: (chart: LibraryChart) => string | undefined;
  readonly read?: typeof fetchChartSummaries;
}

interface KeptSummary {
  /** `undefined` for a chart the Scoreboard has no record on. */
  readonly summary: ChartSummary | undefined;
  readonly readAt: number;
}

export class ChartSummaries extends ScoreboardCache {
  private readonly deps: Required<ChartSummariesDeps>;
  /** By ruleset and chart fingerprint. */
  private kept = new Map<string, KeptSummary>();
  /** The fingerprints worked out so far, by parsed chart: drawing a row never works one out. */
  private readonly fingerprints = new WeakMap<LibraryChart['chart'], string>();
  /** The charts no fingerprint can be worked out of, such as one the library does not hold: no ranking is theirs. */
  private readonly unnamed = new WeakSet<LibraryChart['chart']>();
  private charts: readonly LibraryChart[] = [];
  private opponent: FolderOpponent | undefined;
  /** Whether the screen shows what it is told to a signed-in player only. */
  private signedInOnly = false;
  /** The summaries asked for and not answered yet, by the same keys. */
  private asking = new Set<string>();
  /** Moves when summaries asked for before no longer say how things stand: another player, or a play of theirs sent. */
  private epoch = 0;
  /** Who is signed in; the summaries say where they rank. */
  private player: string | undefined;
  /** Moves with everything that makes an ask not sent yet pointless: the cursor, the player, the ruleset. */
  private turn = 0;
  private pausedUntil = Number.NEGATIVE_INFINITY;
  /** The summaries whose last reading failed, by the same keys. */
  private failed = new Set<string>();
  /** The ranking state last shown, of which chart, and since when. */
  private shown: { state: ChartRankingState; chart: LibraryChart | undefined; sinceMs: number } | undefined;

  public constructor(deps: ChartSummariesDeps) {
    super(deps.caches);
    this.deps = {
      now: () => Date.now(),
      screenNow: () => performance.now(),
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      fingerprintOf: rowChartFingerprint,
      read: (query) => fetchChartSummaries(query),
      ...deps,
    };
  }

  /**
   * The charts around the cursor, the nearest first, in the folders of `path` (`on.around` of the select screen).
   * `signedInOnly` asks nothing while nobody is signed in, for a screen that then shows none of it ({@link ranking}).
   */
  public around(charts: readonly LibraryChart[], path: readonly LibraryFolder[], signedInOnly = false): void {
    if (localOnly) return;
    this.charts = charts;
    this.signedInOnly = signedInOnly;
    this.opponent = this.deps.opponentIn(path);
    this.ask();
  }

  /** Who is signed in, by handle, or `undefined`; another player's summaries are forgotten. */
  public setPlayer(handle: string | undefined): void {
    if (handle === this.player) return;
    this.player = handle;
    const shown = this.kept.size > 0;
    this.kept = new Map();
    this.outdate();
    this.opponent = undefined;
    if (shown) this.deps.redraw();
    this.ask();
  }

  /** A play of the player's reached the Scoreboard: every summary is asked for again, and shown as it was until then. */
  public submitted(): void {
    for (const [key, { summary }] of this.kept) this.kept.set(key, { summary, readAt: Number.NEGATIVE_INFINITY });
    this.outdate();
    this.ask();
  }

  /** The judge ruleset changed: the summaries are of its records. */
  public rulesetChanged(): void {
    this.ask();
  }

  /** What is known of `chart` now (`SelectRecords.scoreboard`). */
  public lookup(chart: LibraryChart): BeMusicChartScoreboard | undefined {
    const ruleset = rankedRuleset(this.deps.ruleset());
    const fingerprint = this.fingerprints.get(chart.chart);
    if (ruleset === undefined || fingerprint === undefined) return undefined;
    const summary = this.kept.get(summaryKey(ruleset, fingerprint))?.summary;
    if (summary === undefined) return undefined;
    const rival = this.rivalOn(fingerprint, summary);
    return {
      players: summary.players,
      clearedPlayers: summary.clearedPlayers,
      ...(summary.myRank === undefined ? {} : { myRank: summary.myRank }),
      ...(rival === undefined ? {} : { rival }),
    };
  }

  /**
   * The chart's internet ranking as far as it is known now, for the classic skins; without a chart (a folder's or a
   * course's bar) whether one is read at all. A ranking is read for a signed-in player and a ranked ruleset, and offline
   * otherwise. A summary being read again shows as it was. The state is dated by when the bar under the cursor came to
   * it: going from one read chart to another does not start it again (beatoraja), a new wait does (LR2).
   */
  public ranking(chart: LibraryChart | undefined): ChartRanking {
    const ruleset = rankedRuleset(this.deps.ruleset());
    if (localOnly || this.player === undefined || ruleset === undefined) {
      this.shown = undefined;
      return OFFLINE_RANKING;
    }
    const fingerprint = chart && this.fingerprints.get(chart.chart);
    const key = fingerprint === undefined ? undefined : summaryKey(ruleset, fingerprint);
    const kept = key === undefined ? undefined : this.kept.get(key);
    const state = this.rankingState(chart, key, kept);
    const { shown } = this;
    const lasts = shown?.state === state && (state !== 'waiting' || shown.chart === chart);
    const sinceMs = lasts ? shown.sinceMs : this.deps.screenNow();
    if (!lasts) this.shown = { state, chart, sinceMs };
    if (state !== 'loaded' || fingerprint === undefined) return { state, sinceMs };
    const summary = kept?.summary;
    const rival = summary && this.rivalOn(fingerprint, summary);
    return {
      state,
      sinceMs,
      players: summary?.players ?? 0,
      clearedPlayers: summary?.clearedPlayers ?? 0,
      // A Scoreboard that does not count them says nothing of them.
      ...(summary === undefined
        ? { fullComboPlayers: 0 }
        : summary.fullComboPlayers !== undefined
          ? { fullComboPlayers: summary.fullComboPlayers }
          : {}),
      ...(summary?.myRank !== undefined ? { myRank: summary.myRank } : {}),
      ...(rival !== undefined ? { rival } : {}),
    };
  }

  private rankingState(
    chart: LibraryChart | undefined,
    key: string | undefined,
    kept: KeptSummary | undefined,
  ): ChartRankingState {
    if (chart === undefined || this.unnamed.has(chart.chart)) return 'none';
    if (kept !== undefined) return 'loaded';
    if (key === undefined) return 'waiting';
    if (this.asking.has(key)) return 'loading';
    return this.failed.has(key) ? 'failed' : 'waiting';
  }

  /** In a rival's folder that rival, elsewhere the one with the best EX score on the chart. */
  private rivalOn(fingerprint: string, summary: ChartSummary): BeMusicChartScoreboard['rival'] {
    const { opponent } = this;
    const there = opponent?.bestOn(fingerprint);
    const found = opponent !== undefined && there !== undefined ? { ...opponent.rival, ...there } : summary.rivals[0];
    const lamp = found === undefined ? undefined : clearLampAtRank(found.clearLamp);
    if (found === undefined || lamp === undefined) return undefined;
    const name = found.displayName.trim() === '' ? `@${found.handle}` : found.displayName;
    return { name, exScore: found.exScore, lamp };
  }

  /** Answers on their way are dropped, and their charts may be asked for again. */
  private outdate(): void {
    this.epoch += 1;
    this.asking = new Set();
    this.failed = new Set();
  }

  private ask(): void {
    this.turn += 1;
    if (this.signedInOnly && this.player === undefined) return;
    if (this.charts.length > 0 && rankedRuleset(this.deps.ruleset()) !== undefined) void this.read(this.turn);
  }

  private async read(turn: number): Promise<void> {
    await this.deps.wait(SUMMARY_REST_MS);
    if (turn !== this.turn) return;
    const { charts } = this;
    const ruleset = rankedRuleset(this.deps.ruleset());
    if (ruleset === undefined) return;
    const asked = await this.unread(charts, ruleset, turn);
    if (asked === undefined) return;
    // Summaries kept from before show once their charts' fingerprints are known.
    if (asked.named && this.kept.size > 0) this.deps.redraw();
    if (asked.fingerprints.length === 0 || this.deps.now() < this.pausedUntil) return;
    const { epoch, asking } = this;
    const readAt = this.deps.now();
    const keys = asked.fingerprints.map((fingerprint) => summaryKey(ruleset, fingerprint));
    for (const key of keys) {
      asking.add(key);
      this.failed.delete(key);
    }
    try {
      const summaries = await this.deps.read({ ruleset, chartFingerprints: asked.fingerprints });
      // The cursor may have moved on: what arrived is kept all the same.
      if (epoch !== this.epoch) return;
      for (const fingerprint of asked.fingerprints) {
        this.kept.set(summaryKey(ruleset, fingerprint), { summary: summaries.get(fingerprint), readAt });
      }
      this.deps.redraw();
    } catch (error) {
      const waitMs = error instanceof RetryLaterError ? error.retryAfterMs : LIST_RETRY_MS;
      this.pausedUntil = this.deps.now() + waitMs;
      if (epoch === this.epoch) for (const key of keys) this.failed.add(key);
      this.deps.warn('Scoreboard: the charts’ summaries could not be read', error);
    } finally {
      for (const key of keys) asking.delete(key);
    }
  }

  /**
   * The fingerprints among `charts` without a fresh summary, worked out a slice at a time, and whether any was worked
   * out just now. `undefined` when the cursor moved on meanwhile.
   */
  private async unread(
    charts: readonly LibraryChart[],
    ruleset: RankedRulesetId,
    turn: number,
  ): Promise<{ fingerprints: string[]; named: boolean } | undefined> {
    const unread = new Set<string>();
    let named = false;
    let until = this.deps.now() + SLICE_MS;
    for (const chart of charts) {
      let fingerprint = this.fingerprints.get(chart.chart);
      if (fingerprint === undefined) {
        fingerprint = this.deps.fingerprintOf(chart);
        if (fingerprint === undefined) {
          this.unnamed.add(chart.chart);
          continue;
        }
        this.fingerprints.set(chart.chart, fingerprint);
        named = true;
        if (this.deps.now() >= until) {
          await this.deps.wait(0);
          if (turn !== this.turn) return undefined;
          until = this.deps.now() + SLICE_MS;
        }
      }
      const key = summaryKey(ruleset, fingerprint);
      if (this.asking.has(key)) continue;
      const kept = this.kept.get(key);
      if (kept === undefined || this.deps.now() - kept.readAt >= SUMMARIES_FRESH_MS) unread.add(fingerprint);
    }
    return { fingerprints: [...unread], named };
  }
}

const summaryKey = (ruleset: RankedRulesetId, fingerprint: string): string => `${ruleset}:${fingerprint}`;

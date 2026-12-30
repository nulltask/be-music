// The select screen's Not yet achieved folder of Challenges (docs/scoreboard.md section 9): the library's charts nobody
// cleared, full-comboed or has a record on, as `POST /charts/summaries` tells them. The library is asked about from its
// first chart on, a part at a time as one of the three folders is opened or its end nears, and what is learnt is shared
// by all three. A fingerprint takes milliseconds to work out, so a large library is never gone through at once.

import type { RankedRulesetId } from '@be-music/registry-schema';
import type { BestRecord } from '@be-music/player-engine/records';
import { compareClearLamps } from '@be-music/player-engine/ruleset';
import type { LibraryChart, LibraryEntry, LibraryFolder } from '@be-music/player-scene-model';
import { playerText, type PlayerCopy } from '../player-copy.ts';
import { rowChartFingerprint } from './library-chart-fingerprint.ts';
import { LIST_RETRY_MS, RetryLaterError } from './paged-list.ts';
import { ScoreboardCache, type ScoreboardCaches } from './scoreboard-caches.ts';
import { fetchChartSummaries, rankedRuleset, type ChartSummary } from './scoreboard-lists.ts';

/** The prefix of the `moreId` of the three folders, before the view. */
export const UNACHIEVED_MORE_PREFIX = 'unachieved:';

/** How many charts one request asks about, the most the Scoreboard answers for. */
export const UNACHIEVED_BATCH = 200;

/** How many requests run at once. */
const REQUESTS = 2;

/** How many times in a row the library is read on while the cursor does not move, {@link REQUESTS} batches each. */
export const UNACHIEVED_UNMOVED_READS = 5;

/** How long what was learnt is kept before the library is asked about again. */
export const UNACHIEVED_FRESH_MS = 5 * 60_000;

/** How long charts are fingerprinted before the screen gets to draw. */
const SLICE_MS = 8;

const VIEWS = ['no-clear', 'no-full-combo', 'no-record'] as const;
export type UnachievedView = (typeof VIEWS)[number];

const VIEW_LABELS = {
  'no-clear': 'nobodyCleared',
  'no-full-combo': 'nobodyFullCombo',
  'no-record': 'nobodyPlayed',
} as const satisfies Record<UnachievedView, keyof PlayerCopy['selectCategories']>;

/**
 * What nobody did yet on a chart the Scoreboard says `summary` of, `undefined` standing for no public record: a chart is
 * in one folder at most. A chart only others played, not public yet, is told as one without a record by the Scoreboard.
 */
export function unachievedView(summary: ChartSummary | undefined): UnachievedView | undefined {
  if (summary === undefined || summary.players === 0) return 'no-record';
  if (summary.clearedPlayers === 0) return 'no-clear';
  return summary.fullComboPlayers === 0 ? 'no-full-combo' : undefined;
}

/** Whether the player's record on this device, which the Scoreboard may not have, leaves `view` true of the chart. */
export function unachievedStands(view: UnachievedView, record: BestRecord | undefined): boolean {
  if (record === undefined || view === 'no-record') return true;
  return view === 'no-clear'
    ? compareClearLamps(record.lamp, 'FAILED') <= 0
    : compareClearLamps(record.lamp, 'FULL_COMBO') < 0;
}

export interface UnachievedChartsDeps {
  readonly caches: ScoreboardCaches;
  readonly ruleset: () => string;
  /** A chart's best record on this device, as far as it is known without hashing the chart. */
  readonly bestRecord: (chart: LibraryChart) => BestRecord | undefined;
  /** Lists the folders again, keeping the select screen where it was. */
  readonly relist: () => unknown;
  readonly warn: (message: string, error: unknown) => void;
  readonly now?: () => number;
  /** Lets the screen draw between two slices of fingerprinting. */
  readonly pause?: () => Promise<void>;
  readonly fingerprintOf?: (chart: LibraryChart) => string | undefined;
  readonly read?: typeof fetchChartSummaries;
}

/** What the Scoreboard said of the library's charts so far, under one ruleset. */
interface Scan {
  readonly ruleset: RankedRulesetId;
  readonly startedAt: number;
  /** The charts asked about, by id, and by fingerprint so that a chart the library holds twice is listed once. */
  readonly asked: Set<string>;
  readonly fingerprints: Set<string>;
  /** The charts nobody achieved, in the order they are listed: the library's, what was added to it since last. */
  readonly rows: { readonly id: string; readonly view: UnachievedView }[];
  loading: boolean;
  failed: boolean;
  /** Reads since the cursor last moved. */
  unmovedReads: number;
  /** A play was sent since: everything is asked about again once a folder of it is focused. */
  stale: boolean;
}

/** Charts to ask about at once: all of them by id, and each new fingerprint with its chart. */
interface Batch {
  readonly ids: readonly string[];
  readonly named: ReadonlyMap<string, string>;
}

export class UnachievedCharts extends ScoreboardCache {
  private readonly deps: Required<UnachievedChartsDeps>;
  private scan: Scan | undefined;
  private reached = false;
  /** Who is signed in: the Scoreboard tells a chart that is not public yet only to who played it. */
  private player: string | undefined;
  private library: readonly LibraryChart[] = [];
  private drawn = new WeakSet<LibraryFolder>();
  private pausedUntil = Number.NEGATIVE_INFINITY;
  private lastFocused: string | undefined;

  public constructor(deps: UnachievedChartsDeps) {
    super(deps.caches);
    this.deps = {
      now: () => Date.now(),
      pause: () => new Promise((resolve) => setTimeout(resolve)),
      fingerprintOf: rowChartFingerprint,
      read: (query) => fetchChartSummaries(query),
      ...deps,
    };
  }

  /** The Scoreboard answered, and says who is signed in, by handle: the folder is listed from now on. */
  public setPlayer(handle: string | undefined): void {
    if (this.reached && handle === this.player) return;
    this.reached = true;
    this.player = handle;
    this.scan = undefined;
    this.deps.relist();
  }

  /** A play of the player's reached the Scoreboard. */
  public submitted(): void {
    if (this.scan !== undefined) this.scan.stale = true;
  }

  /** The judge ruleset changed: the folders are of its records. */
  public rulesetChanged(): void {
    if (this.reached) this.deps.relist();
  }

  /**
   * The folder of `library`'s charts, for `LibraryCategorySources.unachieved`; `undefined` before the Scoreboard
   * answered, under a ruleset it does not rank, and for an empty library.
   */
  public folder(library: readonly LibraryChart[]): LibraryFolder | undefined {
    this.library = library;
    const ruleset = rankedRuleset(this.deps.ruleset());
    if (!this.reached || ruleset === undefined || library.length === 0) return undefined;
    const scan = this.scan?.ruleset === ruleset ? this.scan : undefined;
    const byId = new Map(scan === undefined ? [] : library.map((chart) => [chart.id, chart]));
    const complete = scan !== undefined && library.every(({ id }) => scan.asked.has(id));
    return {
      label: playerText().selectCategories.notYetAchieved,
      kind: 'challenge',
      charts: [],
      folders: VIEWS.map((view) => this.viewFolder(view, scan, byId, complete)),
    };
  }

  /** Reads on through the library, as a folder `id` names is opened or its end nears. Whether `id` was one's. */
  public more(id: string): boolean {
    if (!id.startsWith(UNACHIEVED_MORE_PREFIX)) return false;
    const ruleset = rankedRuleset(this.deps.ruleset());
    if (ruleset === undefined) return true;
    if (this.scan?.ruleset !== ruleset) this.scan = this.newScan(ruleset);
    const { scan } = this;
    if (scan.loading || scan.unmovedReads >= UNACHIEVED_UNMOVED_READS) return true;
    if (this.deps.now() < this.pausedUntil) {
      // Not asked: the folder says it could not be read, as after a failed read.
      if (!scan.failed) {
        scan.failed = true;
        this.deps.relist();
      }
      return true;
    }
    scan.unmovedReads += 1;
    scan.loading = true;
    void this.read(scan);
    this.deps.relist();
    return true;
  }

  /**
   * The select screen's cursor is on `entry`. On one of the folders, what was learnt a while ago, or before the player's
   * last play was sent, is dropped, so opening the folder asks again; the list on screen is never changed.
   */
  public focused(entry: LibraryEntry | undefined): void {
    const folder = entry?.kind === 'folder' ? entry.folder : undefined;
    // The bar saying a list is read, or empty, is no move of the cursor.
    if (entry === undefined || folder?.kind === 'loading' || folder?.kind === 'section') return;
    const focused =
      entry.kind === 'chart'
        ? `chart:${entry.chart.id}`
        : entry.kind === 'course'
          ? 'course'
          : `folder:${folder!.label}`;
    const { scan } = this;
    if (focused !== this.lastFocused) {
      this.lastFocused = focused;
      if (scan !== undefined) scan.unmovedReads = 0;
    }
    if (scan === undefined || scan.loading || folder === undefined || !this.drawn.has(folder)) return;
    if (!scan.stale && this.deps.now() - scan.startedAt < UNACHIEVED_FRESH_MS) return;
    this.scan = undefined;
    this.deps.relist();
  }

  private newScan(ruleset: RankedRulesetId): Scan {
    return {
      ruleset,
      startedAt: this.deps.now(),
      asked: new Set(),
      fingerprints: new Set(),
      rows: [],
      loading: false,
      failed: false,
      unmovedReads: 0,
      stale: false,
    };
  }

  private viewFolder(
    view: UnachievedView,
    scan: Scan | undefined,
    byId: ReadonlyMap<string, LibraryChart>,
    complete: boolean,
  ): LibraryFolder {
    const copy = playerText().selectCategories;
    const charts = (scan?.rows ?? []).flatMap((row) => {
      const chart = row.view === view ? byId.get(row.id) : undefined;
      return chart !== undefined && unachievedStands(view, this.deps.bestRecord(chart)) ? [chart] : [];
    });
    const read = scan !== undefined && (scan.asked.size > 0 || scan.failed);
    const folder: LibraryFolder = {
      label: copy[VIEW_LABELS[view]],
      charts,
      ordered: true,
      ...(scan?.loading === true ? { loading: { label: copy.loading } } : {}),
      ...(complete ? {} : { moreId: `${UNACHIEVED_MORE_PREFIX}${view}` }),
      ...(read
        ? {
            emptyLabel: scan.failed
              ? copy.scoreboardUnread
              : complete
                ? copy.nothingListed
                : copy.nothingListedSoFar(scan.asked.size),
          }
        : {}),
    };
    this.drawn.add(folder);
    return folder;
  }

  /** Asks about the next charts, {@link REQUESTS} batches at once; what arrives is added to the end in order. */
  private async read(scan: Scan): Promise<void> {
    const batches: (Batch & { answer: Promise<{ rows: Scan['rows'] } | { error: unknown }> })[] = [];
    try {
      for (let count = 0; count < REQUESTS; count += 1) {
        const batch = await this.nextBatch(scan, batches);
        if (this.scan !== scan) return;
        if (batch.ids.length === 0) break;
        batches.push({ ...batch, answer: this.ask(scan, batch.named) });
      }
      scan.failed = false;
      for (const { ids, named, answer } of batches) {
        const told = await answer;
        if (this.scan !== scan) return;
        if ('error' in told) throw told.error;
        for (const id of ids) scan.asked.add(id);
        for (const fingerprint of named.keys()) scan.fingerprints.add(fingerprint);
        scan.rows.push(...told.rows);
      }
    } catch (error) {
      if (this.scan !== scan) return;
      scan.failed = true;
      // A read that failed hid nothing: opening the folder again asks once its wait is over.
      scan.unmovedReads = 0;
      const waitMs = error instanceof RetryLaterError ? Math.max(error.retryAfterMs, LIST_RETRY_MS) : LIST_RETRY_MS;
      this.pausedUntil = this.deps.now() + waitMs;
      this.deps.warn('Not yet achieved: the charts’ summaries could not be read', error);
    } finally {
      scan.loading = false;
      if (this.scan === scan) this.deps.relist();
    }
  }

  private async ask(
    scan: Scan,
    named: ReadonlyMap<string, string>,
  ): Promise<{ rows: Scan['rows'] } | { error: unknown }> {
    if (named.size === 0) return { rows: [] };
    try {
      const summaries = await this.deps.read({ ruleset: scan.ruleset, chartFingerprints: [...named.keys()] });
      return {
        rows: [...named].flatMap(([fingerprint, id]) => {
          const view = unachievedView(summaries.get(fingerprint));
          return view === undefined ? [] : [{ id, view }];
        }),
      };
    } catch (error) {
      return { error };
    }
  }

  /**
   * The next charts of the library not asked about, nor being asked about in `before`, until they make
   * {@link UNACHIEVED_BATCH} fingerprints, worked out a slice at a time.
   */
  private async nextBatch(scan: Scan, before: readonly Batch[]): Promise<Batch> {
    const taken = new Set(before.flatMap(({ ids }) => ids));
    const known = (fingerprint: string) =>
      scan.fingerprints.has(fingerprint) || before.some((batch) => batch.named.has(fingerprint));
    const ids: string[] = [];
    const named = new Map<string, string>();
    let until = this.deps.now() + SLICE_MS;
    for (const chart of this.library) {
      if (scan.asked.has(chart.id) || taken.has(chart.id)) continue;
      if (named.size >= UNACHIEVED_BATCH) break;
      ids.push(chart.id);
      const fingerprint = this.deps.fingerprintOf(chart);
      if (fingerprint !== undefined && !known(fingerprint) && !named.has(fingerprint)) named.set(fingerprint, chart.id);
      if (this.deps.now() >= until) {
        await this.deps.pause();
        if (this.scan !== scan) break;
        until = this.deps.now() + SLICE_MS;
      }
    }
    return { ids, named };
  }
}

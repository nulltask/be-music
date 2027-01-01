// The select screen's Rivals folders (docs/scoreboard.md section 9): a folder per rival, each of the charts the player
// and the rival are compared on; and two folders of Challenges: Overtaken, the charts on which a rival passed them, and
// the Scoreboard's part of Almost there, those on which they are near a clear or the place above. A list is read as its
// folder is opened, a page at a time, and kept for a few minutes. Nothing of it is stored: signing out forgets it all.

import { RIVAL_CHART_VIEWS, type RankedRulesetId, type RivalChartView } from '@be-music/registry-schema';
import type { BestRecord } from '@be-music/player-engine/records';
import { clearLampAtRank, compareClearLamps } from '@be-music/player-engine/ruleset';
import type { LibraryChart, LibraryEntry, LibraryFolder } from '@be-music/player-scene-model';
import { CLEAR_LAMP_SHORT_LABELS } from '@be-music/player-skin-sdk';
import { Latest } from '../latest.ts';
import { playerText, type PlayerCopy } from '../player-copy.ts';
import type { FolderOpponent } from './chart-summaries.ts';
import { findLibraryCharts, type WantedChart } from './library-chart-finder.ts';
import { OvertakenSeen } from './overtaken-seen.ts';
import { PagedList, RetryLaterError, type ListPage } from './paged-list.ts';
import { narrowedEntryRowId, type RegistryCatalogCharts } from './registry-catalog-charts.ts';
import type { OfferedEntry } from './registry-offer.ts';
import { ScoreboardCache, type ScoreboardCaches } from './scoreboard-caches.ts';
import {
  fetchChartOffers,
  fetchNearCharts,
  fetchOvertaken,
  fetchRivalCharts,
  fetchRivals,
  NotARivalError,
  rankedRuleset,
  type NearChart,
  type Rival,
  type RivalChart,
} from './scoreboard-lists.ts';

/** The prefix of the `moreId` of a rival's list, before its key. */
export const RIVAL_MORE_PREFIX = 'rival-charts:';

/** How long a list, and the order of the rivals, is kept before it is read again. */
export const RIVAL_LISTS_FRESH_MS = 5 * 60_000;

/** How many pages in a row are read while the cursor does not move: the filters, or charts nobody has, hide the rest. */
export const MAX_UNMOVED_PAGES = 3;

/** How close two EX scores are for the Close list, in percent of the chart's maximum (`CLOSE_GAP_PERCENT` there). */
const CLOSE_GAP_PERCENT = 1;

export interface RivalChartsDeps {
  readonly caches: ScoreboardCaches;
  readonly catalog: Pick<RegistryCatalogCharts, 'listScoreboardCharts' | 'rowOf'>;
  /** The library's charts, in its order. */
  readonly charts: () => readonly LibraryChart[];
  readonly ruleset: () => string;
  /** A chart's best record on this device, as far as it is known without hashing the chart. */
  readonly bestRecord: (chart: LibraryChart) => BestRecord | undefined;
  /** Lists the folders again, keeping the select screen where it was. */
  readonly relist: () => unknown;
  readonly warn: (message: string, error: unknown) => void;
  readonly now?: () => number;
  readonly readRivals?: () => Promise<Rival[]>;
  readonly readCharts?: typeof fetchRivalCharts;
  readonly readOvertaken?: typeof fetchOvertaken;
  readonly readNear?: typeof fetchNearCharts;
  readonly readOffers?: typeof fetchChartOffers;
  readonly find?: (
    charts: readonly LibraryChart[],
    wanted: readonly WantedChart[],
  ) => Promise<Map<string, LibraryChart>>;
  readonly seen?: Pick<OvertakenSeen, 'open'>;
}

/** What a list lists: a view of one rival's charts, where any rival passed the player, or where a goal is near. */
type ListView = RivalChartView | 'overtaken' | 'near';

type ListItem = RivalChart | NearChart;

interface RivalList {
  readonly paged: PagedList<ListItem>;
  /** The rival it is of; none for `overtaken` and `near`. */
  readonly handle?: string;
  readonly view: ListView;
  readonly ruleset: RankedRulesetId;
  /** When its first page was asked for; long ago once it has to be read again. */
  readAt: number;
  /** Pages read since the cursor last moved. */
  unmovedPages: number;
  /** The latest passing the player had seen as `overtaken` was read; `undefined` the first time they open it. */
  seenBefore?: number;
}

/**
 * A folder label per rival, none twice, since a folder is opened by its label: the display name, with the handle for
 * the names more than one rival has.
 */
export function rivalLabels(rivals: readonly Rival[]): string[] {
  const named = rivals.map(({ handle, displayName }) => (displayName.trim() === '' ? `@${handle}` : displayName));
  const shared = (labels: readonly string[], label: string) => labels.filter((other) => other === label).length > 1;
  const labels = named.map((label, index) => (shared(named, label) ? `${label} (@${rivals[index]!.handle})` : label));
  // A name written like another's label gets its handle too; handles are unique.
  return labels.map((label, index) => (shared(labels, label) ? `${label} (@${rivals[index]!.handle})` : label));
}

/**
 * Whether a list still lists a chart, given the player's record on this device, which the Scoreboard may not have: a
 * chart cleared here is not cleared only by the rival, and one the rival no longer leads here is neither behind
 * nor overtaken.
 */
export function rivalChartStands(
  view: Exclude<ListView, 'near'>,
  item: RivalChart,
  record: BestRecord | undefined,
): boolean {
  if (record === undefined || view === 'recent') return true;
  if (view === 'rival-cleared') return compareClearLamps(record.lamp, 'FAILED') <= 0;
  const gap = Math.max(record.exScore ?? 0, item.mine?.exScore ?? 0) - item.rival.exScore;
  return view === 'behind' || view === 'overtaken'
    ? gap < 0
    : Math.abs(gap) * 100 <= CLOSE_GAP_PERCENT * 2 * item.judgmentCount;
}

/**
 * What a row says of the rival: their lamp, and by how many points the player leads (`+12`) or trails (`-24`) when both
 * have a score. The sign says who leads, never a colour alone.
 */
export function rivalChartNote(item: RivalChart, record: BestRecord | undefined): string {
  const lamp = clearLampAtRank(item.rival.clearLamp);
  const label = lamp === undefined ? '' : CLEAR_LAMP_SHORT_LABELS[lamp];
  const mine = Math.max(record?.exScore ?? -1, item.mine?.exScore ?? -1);
  if (mine < 0) return label;
  const gap = mine - item.rival.exScore;
  return `${label} ${gap > 0 ? '+' : gap === 0 ? '±' : ''}${gap}`.trim();
}

/** The widest name a row writes out, a full-width character counting as two: the points after it have to fit too. */
const ROW_NAME_WIDTH = 16;

/** `name`, cut with an ellipsis when it is too wide for a row. */
export function rowName(name: string): string {
  let width = 0;
  let cut = '';
  for (const character of name) {
    width += character.codePointAt(0)! < 0x1100 ? 1 : 2;
    if (width > ROW_NAME_WIDTH) return `${cut.trimEnd()}…`;
    if (width <= ROW_NAME_WIDTH - 1) cut += character;
  }
  return name;
}

/** What a row of the Overtaken folder says: who passed the player, by how many points they lead, and whether it is new. */
export function overtakenNote(
  item: RivalChart,
  record: BestRecord | undefined,
  seenBefore: number | undefined,
): string {
  const copy = playerText().selectCategories;
  const mine = Math.max(record?.exScore ?? 0, item.mine?.exScore ?? 0);
  const note = copy.overtakenBy(rowName(item.rival.displayName ?? ''), item.rival.exScore - mine);
  return seenBefore !== undefined && (item.at ?? 0) > seenBefore ? `NEW · ${note}` : note;
}

/**
 * What a row of Almost there says of a goal the Scoreboard knows, the player's record on this device counted in;
 * `undefined` once that record has reached it.
 */
export function nearChartNote({ mine, near }: NearChart, record: BestRecord | undefined): string | undefined {
  const copy = playerText().selectCategories;
  if (near.kind === 'clear') {
    if (record !== undefined && compareClearLamps(record.lamp, 'FAILED') > 0) return undefined;
    // Rounded up, so it is never said to be less than it takes; the margin is for the gauge's floating point.
    return copy.nearClear(Math.max(1, Math.ceil(near.gauge - 1e-6)));
  }
  const points = near.points - Math.max(0, (record?.exScore ?? 0) - mine.exScore);
  return points > 0 ? copy.nearPlace(near.rank, points) : undefined;
}

const VIEW_LABELS = {
  behind: 'rivalBehind',
  close: 'rivalClose',
  'rival-cleared': 'rivalCleared',
  recent: 'rivalRecent',
  overtaken: 'overtaken',
  near: 'almostThere',
} as const satisfies Record<ListView, keyof PlayerCopy['selectCategories']>;

/** What the row of `item` says in `view`; `undefined` when the device's record takes the chart out of the list. */
function rowNote(
  view: ListView,
  item: ListItem,
  record: BestRecord | undefined,
  seenBefore: number | undefined,
): string | undefined {
  if ('near' in item) return nearChartNote(item, record);
  if (view === 'near' || !rivalChartStands(view, item, record)) return undefined;
  return view === 'overtaken' ? overtakenNote(item, record, seenBefore) : rivalChartNote(item, record);
}

const sameCharts = (left: readonly LibraryChart[], right: readonly LibraryChart[]): boolean =>
  left === right || (left.length === right.length && left.every((chart, index) => chart === right[index]));

const listKey = (ruleset: string, view: ListView, handle = ''): string => `${ruleset}:${view}:${handle}`;

export class RivalCharts extends ScoreboardCache {
  private readonly deps: Required<RivalChartsDeps>;
  /** Who is signed in; everything below belongs to them. */
  private player: string | undefined;
  private rivals: readonly Rival[] = [];
  private readonly rivalReads = new Latest();
  private rivalsReadAt = Number.NEGATIVE_INFINITY;
  private lists = new Map<string, RivalList>();
  /** The folder each list was last drawn as: what the select screen says it focused. */
  private drawn = new WeakMap<LibraryFolder, string>();
  /** The library's chart of each fingerprint asked for, by its row's id, as found in {@link foundIn}. */
  private found = new Map<string, string>();
  private foundIn: readonly LibraryChart[] = [];
  /** What the Registry delivers of the charts the library does not hold; `undefined` for one it does not list. */
  private offers = new Map<string, OfferedEntry | undefined>();
  /** The Scoreboard asked to be left alone until then. */
  private pausedUntil = Number.NEGATIVE_INFINITY;
  private lastFocused: string | undefined;

  public constructor(deps: RivalChartsDeps) {
    super(deps.caches);
    this.deps = {
      now: () => Date.now(),
      readRivals: () => fetchRivals(),
      readCharts: (query) => fetchRivalCharts(query),
      readOvertaken: (query) => fetchOvertaken(query),
      readNear: (query) => fetchNearCharts(query),
      readOffers: (fingerprints) => fetchChartOffers(fingerprints),
      find: (charts, wanted) => findLibraryCharts(charts, wanted),
      seen: new OvertakenSeen(),
      ...deps,
    };
  }

  /**
   * Who is signed in on the Scoreboard, a guest too, by handle; `undefined` forgets the rivals and everything read of
   * them. Reads the player's rivals when another player signed in, or when they were read a while ago.
   */
  public setPlayer(handle: string | undefined): void {
    if (handle !== this.player) {
      this.player = handle;
      this.rivals = [];
      this.rivalsReadAt = Number.NEGATIVE_INFINITY;
      this.forget();
      this.offers = new Map();
      this.found = new Map();
      this.foundIn = [];
      this.deps.catalog.listScoreboardCharts([]);
      this.deps.relist();
    }
    if (handle !== undefined && this.deps.now() - this.rivalsReadAt >= RIVAL_LISTS_FRESH_MS) void this.readRivals();
  }

  /** A play of the player's reached the Scoreboard: every list is read again the next time its folder is opened. */
  public submitted(): void {
    for (const list of this.lists.values()) list.readAt = Number.NEGATIVE_INFINITY;
  }

  /** The judge ruleset changed: the folders list its records. */
  public rulesetChanged(): void {
    if (this.player !== undefined) this.deps.relist();
  }

  /** A folder per rival, in the player's order, for `LibraryCategorySources.rivals`. None under an unranked ruleset. */
  public folders(): LibraryFolder[] {
    const ruleset = rankedRuleset(this.deps.ruleset());
    if (ruleset === undefined || this.rivals.length === 0) return [];
    const byId = this.chartsById();
    const labels = rivalLabels(this.rivals);
    return this.rivals.map(({ handle }, index) => ({
      label: labels[index]!,
      kind: 'rivals',
      charts: [],
      folders: RIVAL_CHART_VIEWS.map((view) => this.folderOf(listKey(ruleset, view, handle), view, byId)),
    }));
  }

  /** The charts on which a rival passed the player, for `LibraryCategorySources.overtaken`; listed as {@link folders}. */
  public overtaken(): LibraryFolder | undefined {
    const ruleset = rankedRuleset(this.deps.ruleset());
    if (ruleset === undefined || this.rivals.length === 0) return undefined;
    return this.folderOf(listKey(ruleset, 'overtaken'), 'overtaken', this.chartsById());
  }

  /**
   * The charts near a goal, for `LibraryCategorySources.near`: `own`, those this device's records tell of, then the ones
   * only the Scoreboard knows, so nothing listed moves when it answers. `own` alone signed out or under an unranked
   * ruleset.
   */
  public near(own: LibraryFolder | undefined): LibraryFolder | undefined {
    const ruleset = rankedRuleset(this.deps.ruleset());
    if (ruleset === undefined || this.player === undefined) return own;
    return this.folderOf(listKey(ruleset, 'near'), 'near', this.chartsById(), own);
  }

  /** Reads the next page of the list `id` names, as its folder is opened or its end nears. Whether `id` was a list's. */
  public more(id: string): boolean {
    if (!id.startsWith(RIVAL_MORE_PREFIX)) return false;
    const key = id.slice(RIVAL_MORE_PREFIX.length);
    const ruleset = rankedRuleset(this.deps.ruleset());
    const now = this.deps.now();
    if (ruleset === undefined) return true;
    let list = this.lists.get(key);
    if (list === undefined) {
      const source = this.sourceOf(key, ruleset);
      if (source === undefined) return true;
      list = {
        paged: new PagedList(`Rivals: the ${source.view} list`, false, (item: ListItem) => item.chartFingerprint),
        ...source,
        ruleset,
        readAt: now,
        unmovedPages: 0,
      };
      this.lists.set(key, list);
    }
    if (now < this.pausedUntil) {
      // Not asked: the folder says it could not be read, as after a failed read.
      if (!list.paged.loading && !list.paged.failed) {
        list.paged.failed = true;
        this.deps.relist();
      }
      return true;
    }
    if (!list.paged.canRead(now) || list.unmovedPages >= MAX_UNMOVED_PAGES) return true;
    list.unmovedPages += 1;
    void this.read(list);
    this.deps.relist();
    return true;
  }

  /**
   * The select screen's cursor is on `entry`. On a list's folder, a list read a while ago, or before the player's last
   * play was sent, is dropped, so opening the folder reads it again; the list on screen is never changed.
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
    if (focused !== this.lastFocused) {
      this.lastFocused = focused;
      for (const list of this.lists.values()) list.unmovedPages = 0;
    }
    const key = folder === undefined ? undefined : this.drawn.get(folder);
    const list = key === undefined ? undefined : this.lists.get(key);
    if (list === undefined || list.paged.loading) return;
    if (this.deps.now() - list.readAt < RIVAL_LISTS_FRESH_MS) return;
    this.lists.delete(key!);
    this.deps.relist();
  }

  /** The rival whose list is open, among the folders of `path`, and their bests on the charts read of it. */
  public opponentIn(path: readonly LibraryFolder[]): FolderOpponent | undefined {
    for (const folder of path) {
      const list = this.lists.get(this.drawn.get(folder) ?? '');
      const rival = this.rivals.find(({ handle }) => handle === list?.handle);
      if (list === undefined || rival === undefined) continue;
      return {
        rival,
        bestOn: (fingerprint) => {
          const item = list.paged.items.find(({ chartFingerprint }) => chartFingerprint === fingerprint);
          return item !== undefined && 'rival' in item ? item.rival : undefined;
        },
      };
    }
    return undefined;
  }

  /** What the list `key` lists, or `undefined` when it is another ruleset's or of a player who is no rival any more. */
  private sourceOf(key: string, ruleset: RankedRulesetId): Pick<RivalList, 'view' | 'handle'> | undefined {
    if (key === listKey(ruleset, 'overtaken')) return { view: 'overtaken' };
    if (key === listKey(ruleset, 'near')) return { view: 'near' };
    const rival = this.rivals.find(({ handle }) => key.endsWith(`:${handle}`));
    if (rival === undefined) return undefined;
    const view = RIVAL_CHART_VIEWS.find((candidate) => key === listKey(ruleset, candidate, rival.handle));
    return view === undefined ? undefined : { view, handle: rival.handle };
  }

  /** The library's charts by id, once a list needs them; the charts listed are found again in a library that changed. */
  private chartsById(): ReadonlyMap<string, LibraryChart> {
    const charts = this.deps.charts();
    if (this.lists.size > 0 && !sameCharts(this.foundIn, charts)) void this.findAgain(charts);
    return new Map(this.found.size === 0 ? [] : charts.map((chart) => [chart.id, chart]));
  }

  private forget(): void {
    this.lists = new Map();
    this.drawn = new WeakMap();
  }

  /** The folder of the list `key`, after the charts of `own` when it adds to a folder of this device's. */
  private folderOf(
    key: string,
    view: ListView,
    byId: ReadonlyMap<string, LibraryChart>,
    own?: LibraryFolder,
  ): LibraryFolder {
    const copy = playerText().selectCategories;
    const list = this.lists.get(key);
    const charts: LibraryChart[] = [...(own?.charts ?? [])];
    const notes = new Map(own?.chartNotes);
    let total = charts.length;
    for (const item of list?.paged.items ?? []) {
      const chart = this.rowOf(item.chartFingerprint, byId);
      if (chart !== undefined && own?.chartNotes?.has(chart.id) === true) continue;
      const record = chart === undefined ? undefined : this.deps.bestRecord(chart);
      const note = rowNote(view, item, record, list?.seenBefore);
      if (note === undefined) continue;
      total += 1;
      if (chart === undefined || notes.has(chart.id)) continue;
      charts.push(chart);
      notes.set(chart.id, note);
    }
    const read = list !== undefined && (list.paged.items.length > 0 || list.paged.complete || list.paged.failed);
    const folder: LibraryFolder = {
      label: copy[VIEW_LABELS[view]],
      ...(view === 'near' ? { kind: 'challenge' } : {}),
      charts,
      chartNotes: notes,
      ordered: true,
      ...(list?.paged.loading === true ? { loading: { label: copy.loading } } : {}),
      ...(list?.paged.complete === true ? {} : { moreId: `${RIVAL_MORE_PREFIX}${key}` }),
      ...(read ? { emptyLabel: list.paged.failed ? copy.scoreboardUnread : copy.nothingListed } : {}),
      ...(total > charts.length ? { count: { total, playable: charts.length } } : {}),
    };
    this.drawn.set(folder, key);
    return folder;
  }

  /** The library's row of a chart, else the Registry's to try. */
  private rowOf(fingerprint: string, byId: ReadonlyMap<string, LibraryChart>): LibraryChart | undefined {
    const id = this.found.get(fingerprint);
    const own = id === undefined ? undefined : byId.get(id);
    if (own !== undefined) return own;
    const offer = this.offers.get(fingerprint);
    return offer === undefined ? undefined : this.deps.catalog.rowOf(narrowedEntryRowId(offer));
  }

  private async readRivals(): Promise<void> {
    const { player } = this;
    const request = this.rivalReads.begin();
    this.rivalsReadAt = this.deps.now();
    try {
      const rivals = await this.deps.readRivals();
      if (this.player !== player || !request.current) return;
      const changed = JSON.stringify(rivals) !== JSON.stringify(this.rivals);
      this.rivals = rivals;
      if (changed) this.deps.relist();
    } catch (error) {
      if (this.player !== player || !request.current) return;
      this.noteFailure(error);
      // The folders stay as they were, and the rivals are asked for again the next time the account is read.
      this.rivalsReadAt = Number.NEGATIVE_INFINITY;
      this.deps.warn('Rivals: the rivals could not be read', error);
    }
  }

  private async read(list: RivalList): Promise<void> {
    const { player } = this;
    await list.paged.read(async (cursor) => {
      try {
        const page = await this.readPage(list, cursor);
        // Which charts can be played is known before the page is listed, so no row is put in between others later.
        if (this.player === player) await this.locate(page.items, player);
        if (this.player === player && player !== undefined && list.view === 'overtaken' && cursor === undefined) {
          // The latest passing comes first.
          const latest = page.items[0];
          const at = latest !== undefined && 'at' in latest ? latest.at : undefined;
          list.seenBefore = this.deps.seen.open(player, list.ruleset, at ?? 0);
        }
        return page;
      } catch (error) {
        if (this.player === player) {
          this.noteFailure(error);
          // The player removed the rival elsewhere, or the rival ended it: their folder goes.
          if (list.handle !== undefined && error instanceof NotARivalError) void this.readRivals();
        }
        throw error;
      }
    }, this.deps);
    // A page that failed hid nothing: opening the folder again asks for it once its wait is over.
    if (list.paged.failed) list.unmovedPages = 0;
    if (this.player === player) this.deps.relist();
  }

  private readPage({ view, handle, ruleset }: RivalList, cursor: string | undefined): Promise<ListPage<ListItem>> {
    if (view === 'near') return this.deps.readNear({ ruleset, cursor });
    return view === 'overtaken' || handle === undefined
      ? this.deps.readOvertaken({ ruleset, cursor })
      : this.deps.readCharts({ handle, view, ruleset, cursor });
  }

  private noteFailure(error: unknown): void {
    if (error instanceof RetryLaterError) this.pausedUntil = this.deps.now() + error.retryAfterMs;
  }

  /** Finds each chart in the library, else asks where the Registry delivers it. */
  private async locate(items: readonly ListItem[], player: string | undefined): Promise<void> {
    const charts = this.deps.charts();
    const found = await this.deps.find(charts, items);
    if (this.player !== player) return;
    for (const [fingerprint, chart] of found) this.found.set(fingerprint, chart.id);
    if (this.foundIn.length === 0) this.foundIn = charts;
    const missing = items
      .map(({ chartFingerprint }) => chartFingerprint)
      .filter((fingerprint) => !found.has(fingerprint) && !this.offers.has(fingerprint));
    if (missing.length === 0) return;
    let offers: Map<string, OfferedEntry> | undefined;
    try {
      offers = await this.deps.readOffers(missing);
    } catch (error) {
      if (this.player === player) this.noteFailure(error);
      this.deps.warn('Rivals: the Registry’s charts could not be read', error);
    }
    // Without an answer the list shows the library's charts alone, and the next list asks again.
    if (offers === undefined || this.player !== player) return;
    for (const fingerprint of missing) this.offers.set(fingerprint, offers.get(fingerprint));
    this.deps.catalog.listScoreboardCharts([...this.offers.values()].filter((offer) => offer !== undefined));
  }

  /** Finds the charts listed again in a library that changed, and lists them as they are there now. */
  private async findAgain(charts: readonly LibraryChart[]): Promise<void> {
    const { player } = this;
    this.foundIn = charts;
    const items = [...this.lists.values()].flatMap(({ paged }) => paged.items);
    if (items.length === 0) return;
    const found = await this.deps.find(charts, items);
    if (this.player !== player || this.foundIn !== charts) return;
    const before = JSON.stringify([...this.found]);
    this.found = new Map([...found].map(([fingerprint, chart]) => [fingerprint, chart.id]));
    if (JSON.stringify([...this.found]) !== before) this.deps.relist();
  }
}

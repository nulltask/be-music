import { courseMark } from './course-mark.ts';
import type { BestRecord } from '@be-music/player-engine/records';
import { CLEAR_LAMPS, type ClearLamp } from '@be-music/player-engine/ruleset';
import type { BrowseFavorites } from '../browse/state.ts';
import {
  chartMusicKey,
  type LibraryChart,
  type LibraryCourse,
  type LibraryFolder,
  type LibraryRegistrySearch,
  type LibrarySearchSections,
} from './entries.ts';
import { nearGoalFolder, type NearGoalLabels } from './near-goals.ts';

/*
 * The built-in select screen's library, by category: the folders it lists at the root in place of the chart folders the
 * LR2 and beatoraja screens list (`libraryRootFolders`). Each category is a folder, shown in a fixed order and only
 * when it has something to list, except the library itself, which is always shown.
 */

/** The categories at the root of the built-in select screen, in the order they are listed. */
export const LIBRARY_CATEGORIES = [
  'explore',
  'library',
  'favorites',
  'recent',
  'challenge',
  'rivals',
  'level',
  'tables',
  'courses',
  'records',
  'origins',
] as const;

export type LibraryCategory = (typeof LIBRARY_CATEGORIES)[number];

/** The names the categories and their fixed folders are listed by, in the player's language. */
export interface LibraryCategoryLabels extends NearGoalLabels {
  readonly library: string;
  readonly groups?: Readonly<Record<'all' | 'title' | 'artist' | 'genre' | 'bpm' | 'other' | 'unknown', string>>;
  readonly favorites: string;
  readonly favoriteCharts: string;
  readonly favoriteMusic: string;
  readonly recent: string;
  readonly recentlyAdded?: string;
  readonly recentPlays: string;
  readonly recentCourses: string;
  /** What the player's own records suggest playing next. */
  readonly challenge: string;
  /** The charts the player and each of their rivals are compared on. */
  readonly rivals: string;
  readonly level: string;
  /** The level folder of the charts without a level. */
  readonly noLevel: string;
  readonly tables: string;
  readonly courses: string;
  readonly records: string;
  /** How the library's charts came in: the Packages and creators added, and the folders and servers. */
  readonly origins: string;
  readonly packages: string;
  readonly creators: string;
  readonly sources: string;
  /** What the Be-Music Registry offers to try, and its public Packages and newest releases. */
  readonly explore: string;
  readonly explorePackages: string;
  readonly exploreNewest: string;
  /** Its newest releases' charts the player has no record on. */
  readonly exploreUnplayed?: string;
  /** The bar a folder lists after its entries while more of them are read. */
  readonly loading: string;
  /** The search results' part of the Registry's charts, and the bar saying its search runs, failed or found nothing. */
  readonly searchRegistry: string;
  readonly searchRegistrySearching: string;
  readonly searchRegistryFailed: string;
  readonly searchExternal?: string;
  readonly searchRegistryNone: string;
}

export const DEFAULT_LIBRARY_CATEGORY_LABELS: LibraryCategoryLabels = {
  library: 'Library',
  groups: {
    all: 'All tracks',
    title: 'By title',
    artist: 'By artist',
    genre: 'By genre',
    bpm: 'By BPM',
    other: 'Other',
    unknown: 'Unknown',
  },
  favorites: 'Favorites',
  favoriteCharts: 'Charts',
  favoriteMusic: 'Music',
  recent: 'Recent',
  recentlyAdded: 'Recently added',
  recentPlays: 'Recently played',
  recentCourses: 'Recent courses',
  challenge: 'Challenges',
  rivals: 'Rivals',
  almostThere: 'Almost there',
  nearRank: (rank, points) => `${points} to ${rank}`,
  nearFullCombo: (bp) => `${bp} BP to FULL COMBO`,
  nothingListed: 'No matching charts',
  level: 'Level',
  noLevel: 'Other',
  tables: 'Difficulty tables',
  courses: 'Courses',
  records: 'Records',
  origins: 'Added from',
  packages: 'Packages',
  creators: 'Creators',
  sources: 'Folders and servers',
  explore: 'Be-Music Registry',
  explorePackages: 'Packages',
  exploreNewest: 'New',
  exploreUnplayed: 'Not played yet',
  loading: 'Loading…',
  searchRegistry: 'Be-Music Registry',
  searchRegistrySearching: 'Searching the Registry…',
  searchRegistryFailed: 'The Registry could not be searched',
  searchRegistryNone: 'Nothing found on the Registry',
};

/** How the Records category names each lamp's folder. */
const LAMP_FOLDER_LABELS: Readonly<Record<ClearLamp, string>> = {
  NO_PLAY: 'NO PLAY',
  FAILED: 'FAILED',
  ASSIST_EASY: 'ASSIST CLEAR',
  LIGHT_ASSIST_EASY: 'LIGHT ASSIST',
  EASY: 'EASY CLEAR',
  NORMAL: 'CLEAR',
  HARD: 'HARD CLEAR',
  EX_HARD: 'EX HARD CLEAR',
  FULL_COMBO: 'FULL COMBO',
  PERFECT: 'PERFECT',
  MAX: 'MAX',
};

/** A part of the Registry's offer (`LibraryCategorySources.explore`): its charts so far, and how it is read. */
export interface LibraryCategoryOffer {
  readonly charts: readonly LibraryChart[];
  /** Still being read: the folder is listed, saying so, before its charts arrive, and while more of them are read. */
  readonly loading?: boolean;
  /** More can be read: the host's key for the next part ({@link LibraryFolder.moreId}). */
  readonly moreId?: string;
}

/** The Registry's public Packages (`LibraryCategorySources.explore`): those read so far, and how the list is read. */
export interface LibraryPackagesOffer extends Omit<LibraryCategoryOffer, 'charts'> {
  /** Each a folder of its own, by a label no other has; its charts are read once it is opened (`moreId`). */
  readonly packages: readonly (LibraryCategoryOffer & { readonly label: string })[];
}

/**
 * What the host lists in the categories it knows the content of: the folders the Be-Music Registry and the player's
 * settings add, and the sources the charts came from. Every folder is listed as given.
 */
export interface LibraryCategorySources {
  /** Membership dates for known additions, in milliseconds since the epoch. */
  readonly addedAtByChart?: ReadonlyMap<string, number>;
  /** The difficulty tables, each a folder of its levels and courses. */
  readonly tables?: readonly LibraryFolder[];
  /** One folder per Package or catalog added to the library. */
  readonly packages?: readonly LibraryFolder[];
  /** One folder per Artist or Team added to the library. */
  readonly creators?: readonly LibraryFolder[];
  /** The sources the charts came from: the local folders, the Bemuse servers. */
  readonly sources?: readonly LibraryFolder[];
  /** One folder per rival, in the player's order, of folders of the charts the two are compared on. */
  readonly rivals?: readonly LibraryFolder[];
  /** The charts on which a rival passed the player, listed first in Challenges. */
  readonly overtaken?: LibraryFolder;
  /**
   * Adds the charts near a goal the host alone knows of after those the records on this device tell of (`own`,
   * `undefined` with nothing played here), in the folder of both. The folder is left out when it answers `undefined`.
   */
  readonly near?: (own: LibraryFolder | undefined) => LibraryFolder | undefined;
  /** The charts of the library (those only tried left out) nobody achieved yet, listed last in Challenges. */
  readonly unachieved?: (library: readonly LibraryChart[]) => LibraryFolder | undefined;
  /** The course folders: the Registry's courses by kind, the dropped course files and the player's own. */
  readonly courses?: readonly LibraryFolder[];
  /**
   * What the Be-Music Registry offers to try: its public Packages, a folder each, and the charts of its newest
   * releases, in their order. They are listed here (and in Recent once played), never in the library, its levels, its records or a
   * search, and playing them adds nothing to the library.
   */
  readonly explore?: {
    readonly packages?: LibraryPackagesOffer;
    readonly newest?: LibraryCategoryOffer;
    /** Views of the newest releases, listed after them as given. */
    readonly folders?: readonly LibraryFolder[];
    /** The Packages of events, listed last. */
    readonly events?: LibraryFolder;
  };
  /**
   * The charts tried without being added to the library (a Registry release opened by its own link): listed only where
   * the player reached them (Recent), under the lamp of a record on them and by a search, never in the library or its
   * levels.
   */
  readonly trialChartIds?: ReadonlySet<string>;
  /** The charts played or opened lately, newest first, by chart id. */
  readonly recentChartIds?: readonly string[];
  /**
   * The rows standing for the charts played lately, by chart id: what Recent lists for a chart the player can no longer
   * reach otherwise (its folder is gone, or its release no longer delivered), `unavailable`, or `looking` while it is looked up.
   */
  readonly recentPlays?: readonly LibraryChart[];
  /** The courses played lately, newest first: listed in Recent, in a folder of their own. */
  readonly recentCourses?: readonly LibraryCourse[];
  /**
   * The charts outside the library the player keeps because they favourited or played them (a Registry release tried
   * from the offer or a link): listed in Favorites and Recent. Played charts with a lamp also appear in Records.
   */
  readonly kept?: readonly LibraryChart[];
  /** The Be-Music Registry's results for the text searched for, listed after the library's (`searchSections`). */
  readonly registrySearch?: LibraryRegistrySearch;
  readonly labels?: LibraryCategoryLabels;
}

/** What {@link buildLibraryCategories} lists. */
export interface LibraryCategoryInput extends LibraryCategorySources {
  /** Every chart of the collection, in library order. */
  readonly charts: readonly LibraryChart[];
  readonly favorites: BrowseFavorites;
  /** A chart's best record; `undefined` for a chart never played. */
  readonly recordOf?: (chart: LibraryChart) => BestRecord | undefined;
}

const JAPANESE_COLLATOR = new Intl.Collator('ja', { numeric: true });

/**
 * The built-in select screen's root folders: Be-Music Registry, Library, Favorites, Recent, Challenges, Rivals, Level,
 * Difficulty tables, Courses, Records and Added from, in that order. The library is every chart but the ones tried
 * ({@link LibraryCategorySources.trialChartIds}); Level and Records group it, Challenges lists where a rival passed the
 * player and its charts just short of a goal ({@link nearGoalFolder}), Favorites and Recent list what the player marked or played (tried charts included),
 * and the rest are the host's folders as given: the Packages, the creators and the sources together in Added from. A
 * category with nothing to list is left out, but the library is always listed.
 */
export function buildLibraryCategories(input: LibraryCategoryInput): LibraryFolder[] {
  const labels = input.labels ?? DEFAULT_LIBRARY_CATEGORY_LABELS;
  const trial = input.trialChartIds;
  const library = trial === undefined || trial.size === 0 ? input.charts : input.charts.filter((c) => !trial.has(c.id));
  const { recordOf } = input;
  const reachable = reachableCharts(input);
  const recent = recentCharts(input, reachable);
  const recorded = [...library];
  if (recordOf && (recent.length || trial?.size)) {
    const seen = new Set(library.map(({ id }) => id));
    const outside = [...recent, ...(trial ? input.charts.filter(({ id }) => trial.has(id)) : [])];
    for (const chart of outside) {
      if (seen.has(chart.id)) continue;
      seen.add(chart.id);
      const lamp = recordOf(chart)?.lamp;
      if (lamp && lamp !== 'NO_PLAY') recorded.push(chart);
    }
  }
  const listed = (folder: LibraryFolder | undefined) => (folder === undefined ? [] : [folder]);
  const near = nearGoalFolder(library, recordOf, labels);
  const folders: Record<LibraryCategory, LibraryFolder | undefined> = {
    library: libraryFolder(library, labels),
    favorites: favoritesFolder(input, labels, reachable),
    recent: recentFolder(input, labels, recent, library),
    challenge: groupFolder(labels.challenge, 'challenge', [
      ...listed(input.overtaken),
      ...listed(input.near === undefined ? near : input.near(near)),
      ...listed(input.unachieved?.(library)),
    ]),
    rivals: groupFolder(labels.rivals, 'rivals', input.rivals ?? []),
    level: groupFolder(labels.level, 'level', levelFolders(library, labels)),
    tables: groupFolder(labels.tables, 'difficulty-table', input.tables ?? []),
    courses: groupFolder(labels.courses, 'courses', input.courses ?? []),
    records: groupFolder(labels.records, 'records', [
      ...recordFolders(recorded, recordOf && ((chart) => recordOf(chart)?.lamp)),
      ...listed(packageRecords(input, labels)),
    ]),
    origins: groupFolder(labels.origins, 'origins', [
      ...listed(groupFolder(labels.packages, 'package', input.packages ?? [])),
      ...listed(groupFolder(labels.creators, 'creators', input.creators ?? [])),
      ...listed(groupFolder(labels.sources, 'sources', input.sources ?? [])),
    ]),
    explore: groupFolder(labels.explore, 'explore', [
      offerFolder(labels.exploreNewest, input.explore?.newest, labels),
      ...listed(unplayedOfferFolder(input, labels)),
      ...(input.explore?.folders ?? []),
      packagesOfferFolder(input.explore?.packages, labels),
      ...listed(input.explore?.events),
    ]),
  };
  return LIBRARY_CATEGORIES.flatMap((category) => listed(folders[category]));
}

const KANA_ROWS = [
  'あぁいぃうぅえぇおぉゔ',
  'かがきぎくぐけげこごゕゖ',
  'さざしじすずせぜそぞ',
  'ただちぢつっづてでとど',
  'なにぬねの',
  'はばぱひびぴふぶぷへべぺほぼぽ',
  'まみむめも',
  'やゃゆゅよょ',
  'らりるれろ',
  'わゎゐゑをん',
];
const INITIALS = ['0–9', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''), ...KANA_ROWS.map((row) => row.charAt(0) + '行')];

function titleGroup(title: string, other: string): string {
  const initial = title.trim().normalize('NFKC').charAt(0);
  if (/^[0-9]$/u.test(initial)) return '0–9';
  if (/^[a-zA-Z]$/u.test(initial)) return initial.toUpperCase();
  if (!initial) return other;
  const kana = /[ァ-ヶ]/u.test(initial) ? String.fromCharCode(initial.charCodeAt(0) - 0x60) : initial;
  const row = KANA_ROWS.find((chars) => chars.includes(kana));
  return row ? row.charAt(0) + '行' : other;
}

function bpmGroup(chart: LibraryChart): number | undefined {
  const bpm = chart.catalogStats?.bpm?.initial ?? chart.bpm;
  if (bpm === undefined || !Number.isFinite(bpm) || bpm <= 0) return undefined;
  return bpm < 100 ? 0 : Math.floor(bpm / 20) * 20;
}

/**
 * The folders that group `charts` by title, by artist, by genre and by BPM, in that order, each of a folder per group.
 * Library and the Registry's offer group their charts alike. `genreOf` tells the genre of a chart whose row lacks it.
 */
export function chartGroupFolders(
  charts: readonly LibraryChart[],
  labels: Pick<LibraryCategoryLabels, 'groups'> = DEFAULT_LIBRARY_CATEGORY_LABELS,
  genreOf: (chart: LibraryChart) => string | undefined = (chart) => chart.genre,
): LibraryFolder[] {
  const names = labels.groups ?? DEFAULT_LIBRARY_CATEGORY_LABELS.groups!;
  function grouped<T extends string | number>(
    label: string,
    keyOf: (chart: LibraryChart) => T | undefined,
    compare: (a: T, b: T) => number,
    display: (key: T) => string = String,
  ): LibraryFolder {
    const groups = new Map<T | undefined, LibraryChart[]>();
    for (const chart of charts) {
      const key = keyOf(chart);
      const group = groups.get(key);
      if (group) group.push(chart);
      else groups.set(key, [chart]);
    }
    // Array.sort places undefined last.
    const folders = [...groups.keys()]
      .sort((a, b) => compare(a!, b!))
      .map((key) => ({ label: key === undefined ? names.unknown : display(key), charts: groups.get(key)! }));
    return { label, charts: [], descendantCharts: charts, ordered: true, folders };
  }
  const initials = [...INITIALS, names.other];
  const collator = new Intl.Collator('ja', { numeric: true });
  const byName = (a: string, b: string) =>
    Number(a === names.unknown) - Number(b === names.unknown) || collator.compare(a, b);
  return [
    grouped(
      names.title,
      (chart) => titleGroup(chart.title, names.other),
      (a, b) => initials.indexOf(a) - initials.indexOf(b),
    ),
    grouped<string>(names.artist, (chart) => chart.artist?.trim() || names.unknown, byName),
    grouped<string>(names.genre, (chart) => genreOf(chart)?.trim() || names.unknown, byName),
    grouped(
      names.bpm,
      bpmGroup,
      (a, b) => a - b,
      (start) => (start === 0 ? '<100' : start + '–' + (start + 19)),
    ),
  ];
}

function libraryFolder(charts: readonly LibraryChart[], labels: LibraryCategoryLabels): LibraryFolder {
  const names = labels.groups ?? DEFAULT_LIBRARY_CATEGORY_LABELS.groups!;
  return {
    label: labels.library,
    kind: 'library',
    charts: [],
    descendantCharts: charts,
    ordered: true,
    folders: [{ label: names.all, charts }, ...chartGroupFolders(charts, labels)],
  };
}

/** A category of `folders`, or `undefined` when none of them lists anything. */
function groupFolder(
  label: string,
  kind: NonNullable<LibraryFolder['kind']>,
  folders: readonly LibraryFolder[],
): LibraryFolder | undefined {
  const listed = folders.filter(hasEntries);
  return listed.length === 0 ? undefined : { label, kind, charts: [], folders: listed };
}

/**
 * A part of the Registry's offer, in its own order: listed while it is read, with its loading bar, and read further as
 * the cursor nears its end when there is more.
 */
function offerFolder(
  label: string,
  offer: LibraryCategoryOffer | undefined,
  labels: LibraryCategoryLabels,
): LibraryFolder {
  return {
    label,
    charts: offer?.charts ?? [],
    ordered: true,
    ...(offer?.loading === true ? { loading: { label: labels.loading } } : {}),
    ...(offer?.moreId !== undefined ? { moreId: offer.moreId } : {}),
  };
}

/** The newest releases' charts never played, newest first, read on as the newest are, once any release is listed. */
function unplayedOfferFolder(input: LibraryCategoryInput, labels: LibraryCategoryLabels): LibraryFolder | undefined {
  const { recordOf } = input;
  const newest = input.explore?.newest;
  if (recordOf === undefined || newest === undefined || newest.charts.length === 0) return undefined;
  const charts = newest.charts.filter((chart) => (recordOf(chart)?.lamp ?? 'NO_PLAY') === 'NO_PLAY');
  return {
    ...offerFolder(labels.exploreUnplayed ?? 'Not played yet', { ...newest, charts }, labels),
    emptyLabel: labels.nothingListed,
  };
}

/** The Registry's public Packages: a folder of Packages, each read as it is opened. */
function packagesOfferFolder(offer: LibraryPackagesOffer | undefined, labels: LibraryCategoryLabels): LibraryFolder {
  const folder = offerFolder(labels.explorePackages, offer && { ...offer, charts: [] }, labels);
  const packages = (offer?.packages ?? []).map((item): LibraryFolder => ({
    ...offerFolder(item.label, item, labels),
    kind: 'package',
  }));
  return { ...folder, folders: packages };
}

function hasEntries(folder: LibraryFolder): boolean {
  return (
    folder.charts.length > 0 ||
    // A folder still being read is listed before its first entries arrive, and one read when it is opened before then.
    folder.loading !== undefined ||
    folder.moreId !== undefined ||
    // One that says it has nothing to list stays, so that it does not go while the player looks at it.
    folder.emptyLabel !== undefined ||
    (folder.courses?.length ?? 0) > 0 ||
    (folder.descendantCharts?.length ?? 0) > 0 ||
    (folder.folders?.some(hasEntries) ?? false) ||
    // A Bemuse server's bar is listed before its charts arrive, greyed out.
    folder.disabled === true
  );
}

/**
 * Every chart the player can reach, by id: the collection's, then the Registry's offer, the charts of the rivals' lists and
 * the kept charts that are not in it. Favorites and Recent find their charts here, wherever the player marked or played them.
 */
function reachableCharts(input: LibraryCategoryInput): Map<string, LibraryChart> {
  const byId = new Map<string, LibraryChart>();
  const others = [
    ...(input.explore?.packages?.packages.flatMap(({ charts }) => charts) ?? []),
    ...(input.explore?.newest?.charts ?? []),
    ...(input.explore?.folders?.flatMap((folder) => folder.charts) ?? []),
    ...(input.rivals?.flatMap(({ folders }) => folders?.flatMap(({ charts }) => charts) ?? []) ?? []),
  ];
  for (const chart of [...input.charts, ...others, ...(input.kept ?? [])])
    if (!byId.has(chart.id)) byId.set(chart.id, chart);
  return byId;
}

/**
 * Favorites: the charts marked, in the order they were marked, and every chart of the music marked
 * ({@link chartMusicKey}), each in a folder of its own. A chart outside the library is listed too: a favourite is the
 * player's mark, not a reason a chart is in the library.
 */
function favoritesFolder(
  input: LibraryCategoryInput,
  labels: LibraryCategoryLabels,
  byId: ReadonlyMap<string, LibraryChart>,
): LibraryFolder | undefined {
  const charts = [...new Set(input.favorites.charts)].flatMap((id) => byId.get(id) ?? []);
  const musicKeys = new Set(input.favorites.music.flatMap((id) => byId.get(id) ?? []).map(chartMusicKey));
  const music = musicKeys.size === 0 ? [] : [...byId.values()].filter((chart) => musicKeys.has(chartMusicKey(chart)));
  const marks = new Set(input.favorites.courses);
  const courses: LibraryCourse[] = [];
  function visit(folder: LibraryFolder): void {
    for (const course of folder.courses ?? []) {
      const key = courseMark(course);
      if (key && marks.delete(key)) courses.push(course);
    }
    if (marks.size) folder.folders?.forEach(visit);
  }
  if (marks.size) {
    for (const folder of [...(input.courses ?? []), ...(input.tables ?? [])]) visit(folder);
    if (marks.size) visit({ label: '', charts: [], courses: input.recentCourses ?? [] });
  }
  return groupFolder(labels.favorites, 'favorites', [
    { label: labels.favoriteCharts, charts },
    { label: labels.favoriteMusic, charts: music },
    { label: labels.courses, charts: [], courses },
  ]);
}

/**
 * Recent: the charts played or opened lately, newest first, in the library or not; one the player can no longer reach
 * is listed by the row standing for it ({@link LibraryCategorySources.recentPlays}), else left out. The courses played lately follow in a folder of their own.
 */
function recentCharts(input: LibraryCategoryInput, byId: ReadonlyMap<string, LibraryChart>): LibraryChart[] {
  const played = new Map((input.recentPlays ?? []).map((chart) => [chart.id, chart]));
  return [...new Set(input.recentChartIds ?? [])].flatMap((id) => byId.get(id) ?? played.get(id) ?? []);
}

function recentFolder(
  input: LibraryCategoryInput,
  labels: LibraryCategoryLabels,
  charts: LibraryChart[],
  library: readonly LibraryChart[],
): LibraryFolder | undefined {
  const dates = input.addedAtByChart;
  const added = dates?.size
    ? library
        .filter((chart) => Number.isFinite(dates.get(chart.id)))
        .sort((left, right) => dates.get(right.id)! - dates.get(left.id)!)
    : [];
  return groupFolder(labels.recent, 'recent', [
    { label: labels.recentPlays, charts, ordered: true },
    { label: labels.recentlyAdded ?? 'Recently added', charts: added, ordered: true },
    { label: labels.recentCourses, charts: [], courses: input.recentCourses ?? [], ordered: true },
  ]);
}

/**
 * Level: one folder per `#PLAYLEVEL` as written (not rounded), in numeric order, then the charts without a level.
 * Each folder keeps the library's order.
 */
export function levelFolders(
  charts: readonly LibraryChart[],
  labels: Pick<LibraryCategoryLabels, 'noLevel'> = DEFAULT_LIBRARY_CATEGORY_LABELS,
): LibraryFolder[] {
  const levels = new Map<string, LibraryChart[]>();
  const none: LibraryChart[] = [];
  for (const chart of charts) {
    const level = chart.playLevel === undefined ? '' : String(chart.playLevel).trim();
    if (level === '') {
      none.push(chart);
      continue;
    }
    const listed = levels.get(level) ?? [];
    listed.push(chart);
    levels.set(level, listed);
  }
  const folders = [...levels.entries()]
    .sort(([left], [right]) => compareLevels(left, right))
    .map(([label, listed]): LibraryFolder => ({ label, charts: listed }));
  return none.length === 0 ? folders : [...folders, { label: labels.noLevel, charts: none }];
}

/** Numeric levels by value first, then the other spellings (`★3`, `?`) in Japanese-aware order. */
function compareLevels(left: string, right: string): number {
  const a = Number(left);
  const b = Number(right);
  const numeric = (value: number) => Number.isFinite(value);
  if (numeric(a) && numeric(b)) return a - b;
  if (numeric(a) !== numeric(b)) return numeric(a) ? -1 : 1;
  return JAPANESE_COLLATOR.compare(left, right);
}

// Keep the source folders in their published order. Records provides a separate drill-down by lamp and level.
function packageRecords(input: LibraryCategoryInput, labels: LibraryCategoryLabels): LibraryFolder | undefined {
  const { recordOf, packages, trialChartIds } = input;
  if (!recordOf || !packages?.length) return undefined;
  const groups: LibraryFolder[] = [];
  for (const folder of packages) {
    const charts = folder.charts.filter((chart) => !trialChartIds?.has(chart.id));
    if (!charts.length) continue;
    const lamps = recordFolders(charts, (chart) => recordOf(chart)?.lamp);
    const unplayed = lamps.find((lamp) => lamp.label === LAMP_FOLDER_LABELS.NO_PLAY)?.charts.length ?? 0;
    const progress = String(charts.length - unplayed) + '/' + charts.length;
    const folders = lamps.map((lamp) => ({
      label: lamp.label,
      charts: [],
      folders: levelFolders(lamp.charts, labels).map((level) => ({
        ...level,
        chartNotes: new Map(level.charts.map((chart) => [chart.id, folder.label + ' · ' + progress] as const)),
      })),
    }));
    groups.push({ label: folder.label, charts: [], folders });
  }
  return groupFolder(labels.packages, 'package', groups);
}

/** Records: one folder per clear lamp, worst first, each listing the charts whose best lamp it is. */
export function recordFolders(
  charts: readonly LibraryChart[],
  lampOf: ((chart: LibraryChart) => ClearLamp | undefined) | undefined,
): LibraryFolder[] {
  if (lampOf === undefined) return [];
  const byLamp = new Map<ClearLamp, LibraryChart[]>();
  for (const chart of charts) {
    const lamp = lampOf(chart) ?? 'NO_PLAY';
    const listed = byLamp.get(lamp) ?? [];
    listed.push(chart);
    byLamp.set(lamp, listed);
  }
  return CLEAR_LAMPS.flatMap((lamp) => {
    const listed = byLamp.get(lamp);
    return listed === undefined ? [] : [{ label: LAMP_FOLDER_LABELS[lamp], charts: listed }];
  });
}

/**
 * The parts of a search's results beyond the library on the built-in screen ({@link LibrarySearchSections}): the charts
 * tried ({@link LibraryCategorySources.trialChartIds}) and kept outside the library that were played lately, newest
 * first, with the rows standing for those the player can no longer reach, and the Registry's results.
 */
export function buildLibrarySearchSections(
  input: Pick<
    LibraryCategoryInput,
    | 'tables'
    | 'sources'
    | 'creators'
    | 'packages'
    | 'charts'
    | 'trialChartIds'
    | 'recentChartIds'
    | 'recentPlays'
    | 'kept'
    | 'registrySearch'
    | 'labels'
  >,
): LibrarySearchSections {
  const labels = input.labels ?? DEFAULT_LIBRARY_CATEGORY_LABELS;
  const outside = input.trialChartIds ?? new Set<string>();
  const byId = new Map<string, LibraryChart>();
  for (const chart of input.kept ?? []) byId.set(chart.id, chart);
  const library = new Set<string>();
  for (const chart of input.charts) {
    if (outside.has(chart.id)) byId.set(chart.id, chart);
    else library.add(chart.id);
  }
  for (const chart of input.recentPlays ?? []) {
    if (!byId.has(chart.id) && !library.has(chart.id)) byId.set(chart.id, chart);
  }
  const external = new Map<string, LibraryChart>();
  function collectCharts(charts: readonly LibraryChart[]): void {
    for (const chart of charts) {
      if (!library.has(chart.id) && !external.has(chart.id)) external.set(chart.id, chart);
    }
  }
  function collect(folder: LibraryFolder): void {
    collectCharts(folder.charts);
    if (folder.descendantCharts) collectCharts(folder.descendantCharts);
    else folder.folders?.forEach(collect);
  }
  for (const folders of [input.sources, input.packages, input.creators, input.tables]) folders?.forEach(collect);
  return {
    external: [...external.values()],
    outside,
    recent: (input.recentChartIds ?? []).flatMap((id) => byId.get(id) ?? []),
    ...(input.registrySearch !== undefined ? { registry: input.registrySearch } : {}),
    labels: {
      recent: labels.recentPlays,
      external: labels.searchExternal ?? 'Other sources and tables',
      registry: labels.searchRegistry,
      registrySearching: labels.searchRegistrySearching,
      registryFailed: labels.searchRegistryFailed,
      registryNone: labels.searchRegistryNone,
    },
  };
}

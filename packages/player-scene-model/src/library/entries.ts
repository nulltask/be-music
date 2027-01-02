import type { BeMusicJSON } from '@be-music/chart-source';
import type { CourseChartRecord, CourseDefinition, RandomCourseDefinition } from '@be-music/player-engine/course';
import type { ScoreboardSort } from '../browse/list-options.ts';

/*
 * The library a select screen browses: its charts, the folders they are grouped in and the courses. Types and fields
 * follow the glossary: a list entry is a chart, so a chart bar is `{ kind: 'chart', chart }`, a folder lists its
 * `charts` and a course stage names its `chart`.
 */

/** Where a chart of the library came from: a dropped directory, a zip, or loose files. */
export type ChartSourceKind = 'directory' | 'zip' | 'files';

/** One chart in the library: its metadata and the parsed chart. */
export interface LibraryChart {
  id: string;
  sourceId: string;
  sourceLabel: string;
  sourceKind: ChartSourceKind;
  bemuseServer?: true;
  chartPath: string;
  /**
   * The track the chart is a version of, when a catalog says so (a Be-Music Registry chart): the charts of one track
   * are one piece of music for a favourite of the music ({@link chartMusicKey}).
   */
  trackId?: string;
  directoryLabel: string;
  fileLabel: string;
  title: string;
  subtitle?: string;
  artist?: string;
  genre?: string;
  playLevel?: number | string;
  bpm?: number;
  /** The notes a play scores: judged notes without FREE ZONE tails; mines and invisible objects are not notes. */
  totalNotes: number;
  /** Selection metadata supplied by a catalog. An omitted field is unknown, even on a placeholder chart. */
  catalogStats?: {
    noteCount?: number;
    durationMs?: number;
    bpm?: { initial: number; min: number; max: number };
  };
  /**
   * Whether the chart can be played, when it is not a file at hand: `online`, a chart of the library read from the
   * Registry or a Bemuse server as it is played; `trial`, a Be-Music Registry chart tried
   * without adding it; `candidates`, a difficulty table's chart several Registry releases deliver, one of which the
   * player picks first; `looking`, a table's chart the Registry is being asked for; `unresolved`, a table's chart found
   * nowhere; `unavailable`, a chart the player cannot reach, for its {@link unavailableReason}; `unsupported`, one that
   * needs what this player lacks. Only an `online` or a `trial` chart starts a play ({@link canStartChart}).
   */
  availability?: 'online' | 'trial' | 'candidates' | 'looking' | 'unresolved' | 'unavailable' | 'unsupported';
  /**
   * Why an `unavailable` chart is: the folder it was played from is not open (`not-loaded`), its release is gone or
   * private (`not-found`) or was taken down, or the server could not be reached, which may pass.
   */
  unavailableReason?: 'not-loaded' | 'not-found' | 'taken-down' | 'unreachable' | 'offline';
  /** When the library first held the chart, in ms since the epoch; unknown when absent. */
  addedAtMs?: number;
  chart: BeMusicJSON;
}

/**
 * Whether deciding `chart` starts a play: one of the library's or a Registry chart tried. A difficulty table's chart
 * still to pick, to find, or found nowhere does not, nor does one out of reach or not supported; its host says what to
 * do instead.
 */
export function canStartChart(chart: Pick<LibraryChart, 'availability'>): boolean {
  const { availability } = chart;
  return availability === undefined || availability === 'online' || availability === 'trial';
}

/**
 * The piece of music `chart` is one chart of, for the favourites of the music: its track when a catalog names one, else
 * the directory it sits in, as beatoraja groups a song folder's charts. Never its title or artist (the glossary).
 */
export function chartMusicKey(chart: Pick<LibraryChart, 'trackId' | 'sourceId' | 'directoryLabel'>): string {
  return chart.trackId !== undefined ? `track:${chart.trackId}` : `folder:${chart.sourceId}/${chart.directoryLabel}`;
}

/**
 * One folder bar of the library. A chart folder (`groupChartsByFolder`) is labelled with the top-level directory of its
 * charts inside their source (falling back to the source label) and lists them in `charts`; a course folder (a course
 * file, or one group of a difficulty table's courses) lists courses instead; a folder of folders lists `folders`.
 */
/** How many charts a folder lists and how many of them can be played ({@link LibraryFolder.count}). */
export interface LibraryFolderCount {
  readonly total: number;
  readonly playable: number;
  /** Whether more of them may turn out to be playable: the host has not looked every one up yet. */
  readonly partial?: true;
}

export interface LibraryFolder {
  label: string;
  /** What the folder lists, when it is more than a folder of charts: the select screen marks these kinds. */
  kind?:
    | 'bemuse-server'
    | 'difficulty-table'
    | 'artist'
    | 'team'
    | 'package'
    // The built-in screen's categories (`buildLibraryCategories`).
    | 'library'
    | 'favorites'
    | 'recent'
    | 'challenge'
    | 'rivals'
    | 'level'
    | 'origins'
    | 'creators'
    | 'sources'
    | 'records'
    | 'courses'
    | 'explore'
    // The bar listed after a folder's entries while more of them are read (`LibraryFolder.loading`).
    | 'loading'
    // A disabled bar heading a part of the built-in screen's search results (`LibrarySearchSections`).
    | 'section';
  disabled?: true;
  /**
   * While set, the folder's entries are still being read: its bar says so, and the list inside shows a disabled bar of
   * kind `loading`, labelled `label`, after what it lists so far.
   */
  loading?: { readonly label: string };
  /**
   * More of the folder can be read: the host's key for reading the next part, asked for as the cursor nears the end of
   * its list (`browseWantsMore`).
   */
  moreId?: string;
  /**
   * The folder is read whole while it is open, wherever its cursor is: a view that sorts a list read in parts into
   * groups, where what is not read yet belongs anywhere in it, not at its end.
   */
  readWhole?: true;
  /** The folder lists its entries in their own order whatever the sort, as a list read in parts (the newest first). */
  ordered?: true;
  /** What the list says, on a disabled bar, when it has nothing to show and no search is on; otherwise it is empty. */
  emptyLabel?: string;
  /** What this folder says of some of its charts, by chart id: why it lists them ({@link LibraryEntry}'s `note`). */
  chartNotes?: ReadonlyMap<string, string>;
  /**
   * The charts in the folder and the folders inside it, told apart from those that can be played, for a folder that also
   * lists charts the library lacks, as a difficulty table does. Its bar shows it in place of its size.
   */
  count?: LibraryFolderCount;
  charts: readonly LibraryChart[];
  /** A course folder lists courses instead of charts. */
  courses?: readonly LibraryCourse[];
  /** A folder of folders lists these folder bars instead of charts or courses, each opened as a root folder is. */
  folders?: readonly LibraryFolder[];
  /** All charts below a chart-only tree, so listing and search can skip opening its subfolders. */
  descendantCharts?: readonly LibraryChart[];
}

/** One stage of a course in the library: the local chart it resolved to, if any. */
export interface LibraryCourseStage {
  /** The chart's title, or the course file's title for a stage that is not in the library. */
  title: string;
  chart?: LibraryChart;
}

/**
 * A course in the library: its definition (from `@be-music/player-engine/course`) with each stage matched to a local chart.
 * A course with a missing stage is listed but cannot be started.
 *
 * A beatoraja random course carries `random`: its stages are drawn from the library when it is started, so
 * `definition` has the course's name, kind and constraints but no stages yet, and each of `stages` has no `chart` and
 * shows the stage's title (or its filter, or `RANDOM`).
 */
export interface LibraryCourse {
  /** Stable within a session: the folder label and the course's index in it. */
  id: string;
  definition: CourseDefinition;
  stages: readonly LibraryCourseStage[];
  /** Every stage was found locally (for a random course: every stage filter can be evaluated). */
  playable: boolean;
  /**
   * Set on a course that is not `playable` when the Be-Music Registry delivers every stage missing from the
   * collection: the manifest URLs of the releases to load before it starts. See {@link canStartCourse}.
   */
  registryReleases?: readonly string[];
  /** Set on a random course: the definition its stages are drawn from. */
  random?: RandomCourseDefinition;
  /**
   * LR2's NEW COURSE bar, closing a list of the player's own courses: deciding it starts making a course of
   * `definition.kind` (no stages yet). A host routes it through its course-select callback.
   */
  newCourse?: true;
  /**
   * LR2's RANDOM MIX bar, after the NEW COURSE bar of the player's EXPERT and NONSTOP courses: deciding it draws a
   * course of `definition.kind` by the RANDOM MIX settings (`drawLR2RandomMix`) and plays it. A host routes it through
   * its course-select callback.
   */
  randomMix?: true;
  /** A course the player made: it can be renamed and deleted, and a NONSTOP one's connections edited. */
  editable?: true;
}

/**
 * Whether deciding `course` starts it: every stage is in the collection, or the Be-Music Registry delivers the missing
 * ones (`registryReleases`), which the host loads first. A select screen greys out a course for which this is `false`.
 */
export function canStartCourse(course: LibraryCourse): boolean {
  return course.playable || (course.registryReleases !== undefined && course.registryReleases.length > 0);
}

/**
 * One bar of the list a select screen shows: folder bars at the root and inside a folder of folders, chart bars inside a
 * chart folder (and at the root while searching), course bars inside a course folder.
 */
export type LibraryEntry =
  | { kind: 'folder'; folder: LibraryFolder }
  | { kind: 'chart'; chart: LibraryChart; /** What the folder it is listed in says of it. */ note?: string }
  | { kind: 'course'; course: LibraryCourse };

/**
 * What a select screen browses: the library's charts, grouped into chart folders at the root, and its course folders,
 * listed after them. A folder of folders among them labelled as a chart folder takes that folder's place. The browser player's chart collection is one.
 */
export interface Library {
  readonly charts: readonly LibraryChart[];
  readonly bemuseServerFolders?: readonly string[];
  readonly courseFolders?: readonly LibraryFolder[];
  /**
   * The folders listed at the root in place of the chart and course folders (`libraryRootFolders`), in their own order
   * whatever the sort: the built-in screen's categories (`buildLibraryCategories`).
   */
  readonly rootFolders?: readonly LibraryFolder[];
  /**
   * A search lists the matching charts of the whole library, at any depth, rather than those of the folder shown (the
   * built-in screen, whose categories list one chart in several folders).
   */
  readonly searchWholeLibrary?: true;
  /**
   * The built-in screen's search results beyond the library: the charts tried and played lately, and the Be-Music
   * Registry's results, listed after the library's under bars of kind `section` (select-library spec §4.7).
   */
  readonly searchSections?: LibrarySearchSections;
  /** The folder the host has an order for under the list's sort (a {@link ScoreboardSort}). */
  readonly folderOrder?: LibraryFolderOrder;
  /**
   * A chart as a chart filter search (`?…`) sees it: its song columns, best record and song information. Without it
   * the search reads what the library entry holds (`libraryChartFilterRecord`). Give a new function when what it reads
   * changes (a new best record): the list is derived again for it.
   */
  readonly chartFilterRecord?: (chart: LibraryChart) => CourseChartRecord;
}

/** The order of one folder's charts under a sort that takes the Be-Music Scoreboard's records, as the host read them. */
export interface LibraryFolderOrder {
  readonly sort: ScoreboardSort;
  /** The folder's `libraryFolderKey`. */
  readonly folder: string;
  /** By chart id, the lowest first. A chart without a key comes last. */
  readonly keys: ReadonlyMap<string, number>;
}

/** A Be-Music Registry search for a text: the charts it found, while it runs, or that it failed. */
export interface LibraryRegistrySearch {
  /** The text searched for, as typed: its results are listed while the search box holds the same query. */
  readonly query: string;
  readonly state: 'searching' | 'done' | 'failed';
  /** Request the next page near the end of this search only. */
  readonly moreId?: string;
  /** The charts found, in the Registry's order (rows to try, not the library's). */
  readonly charts: readonly LibraryChart[];
}

/** The labels of the search results' parts and of the Registry's state. */
export interface LibrarySearchLabels {
  readonly external?: string;
  readonly recent: string;
  readonly registry: string;
  readonly registrySearching: string;
  readonly registryFailed: string;
  readonly registryNone: string;
}

/**
 * A text search's results beyond the library on the built-in screen: the library's charts come first, then the charts
 * in registered folders, recent plays and Registry results. A chart is listed once, in the first part that has it.
 */
export interface LibrarySearchSections {
  readonly external?: readonly LibraryChart[];
  /** The charts of {@link Library.charts} that are not in the library (tried): searched through registered folders and recent plays. */
  readonly outside: ReadonlySet<string>;
  /** The charts outside the library played or opened lately, newest first. */
  readonly recent: readonly LibraryChart[];
  readonly registry?: LibraryRegistrySearch;
  readonly labels: LibrarySearchLabels;
}

/**
 * A key naming one bar of the list across rebuilds: a chart by its id, a folder by its label, a course by its id. A
 * restored browse state puts the cursor back on the bar with the key it saved (the glossary's focus key).
 */
export function libraryEntryKey(entry: LibraryEntry): string {
  switch (entry.kind) {
    case 'folder':
      return `folder:${entry.folder.label}`;
    case 'chart':
      return `chart:${entry.chart.id}`;
    case 'course':
      return `course:${entry.course.id}`;
  }
}

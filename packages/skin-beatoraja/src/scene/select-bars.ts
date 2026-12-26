import { canStartCourse, isPlayableListing, type LibraryEntry, type LibraryFolder } from '@be-music/player-scene-model';
import { CLEAR_LAMPS, type ClearLamp } from '@be-music/player-engine/ruleset';
import { BEATORAJA_CLEAR_INDICES } from './option-index.ts';
import { beatorajaPlayLevelNumber } from './song-numbers.ts';

/** What kind of bar a song list draws: the image of its `imageset[]` (`BarRenderer.BarArea.value`). */
export const BEATORAJA_BAR_VALUE = {
  SONG: 0,
  FOLDER: 1,
  TABLE: 2,
  COURSE: 3,
  /** A chart the library lacks, or a course with such a stage. */
  MISSING: 4,
  COMMAND: 5,
  SEARCH: 6,
} as const;

/**
 * The folders that stand for a `TableBar` or a `HashBar` of beatoraja's: a difficulty table, a level of one, the course
 * list and the favourites. The others are folders of the song directories to a skin.
 */
const TABLE_FOLDERS: ReadonlySet<LibraryFolder['kind']> = new Set([
  'difficulty-table',
  'level',
  'courses',
  'favorites',
]);

/** The value of an entry's bar. A course drawn from a list of charts (`RandomCourseBar`) is a table's. */
export function resolveBeatorajaBarValue(entry: LibraryEntry): number {
  switch (entry.kind) {
    case 'chart':
      return isPlayableListing(entry.chart) ? BEATORAJA_BAR_VALUE.SONG : BEATORAJA_BAR_VALUE.MISSING;
    case 'folder':
      return TABLE_FOLDERS.has(entry.folder.kind) ? BEATORAJA_BAR_VALUE.TABLE : BEATORAJA_BAR_VALUE.FOLDER;
    case 'course':
      if (!canStartCourse(entry.course)) return BEATORAJA_BAR_VALUE.MISSING;
      return entry.course.random !== undefined ? BEATORAJA_BAR_VALUE.TABLE : BEATORAJA_BAR_VALUE.COURSE;
  }
}

/**
 * Whether a chart the library first held at `addedAtMs` still shows as new at `nowMs`, both in ms since the epoch: for a
 * day, counted in whole seconds. One whose date is unknown does not.
 */
export function isBeatorajaBarNew(addedAtMs: number | undefined, nowMs: number): boolean {
  return addedAtMs !== undefined && Math.floor(nowMs / 1000) <= Math.floor(addedAtMs / 1000) + 24 * 3600;
}

/**
 * Which `songlist.text[]` a bar of `value` takes its title's look from: 2 a song (3 a new one), 4 a folder (5 a new
 * one), and 6-10 the values from 2 on; without that one, 1 for a new song or folder and 0 for the rest. The library
 * keeps no date for its folders, so no folder is new.
 */
export function resolveBeatorajaBarTextIndex(
  value: number,
  texts: readonly (object | undefined)[],
  isNew = false,
): number {
  if (value >= 2) return texts[value + 4] === undefined ? 0 : value + 4;
  const status = (value === BEATORAJA_BAR_VALUE.SONG ? 2 : 4) + (isNew ? 1 : 0);
  return texts[status] !== undefined ? status : isNew ? 1 : 0;
}

/** The level a chart's bar shows: `#PLAYLEVEL` as a whole number, 0 without a readable one (`SongData.setBMSModel`). */
export function beatorajaBarLevel(playLevel: number | string | undefined): number {
  return beatorajaPlayLevelNumber(playLevel) ?? 0;
}

/** Which `songlist.level[]` draws the level of a chart of `difficulty`: its own up to 6, else 0. */
export function beatorajaBarLevelIndex(difficulty: number | undefined): number {
  return difficulty !== undefined && difficulty >= 0 && difficulty < 7 ? Math.trunc(difficulty) : 0;
}

/** What the labels of a bar tell: the long notes of a chart, or of a course's charts together, and their traits. */
export interface BeatorajaBarFeatures {
  /** The strongest long notes (0 LN, 1 CN, 2 HCN); absent without any. */
  readonly longNote?: 0 | 1 | 2;
  readonly mine: boolean;
  readonly random: boolean;
}

/** The labels by the long notes' mode. */
const LONG_NOTE_LABELS = [0, 3, 4] as const;

/**
 * The `songlist.label[]` a bar draws, in order: the long notes' (0 LN, 3 CN, 4 HCN, a skin without the last two showing
 * LN's), the mines' (2) and `#RANDOM`'s (1).
 */
export function resolveBeatorajaBarLabels(
  features: BeatorajaBarFeatures,
  labels: readonly (object | undefined)[],
): number[] {
  const out: number[] = [];
  if (features.longNote !== undefined) {
    const label = LONG_NOTE_LABELS[features.longNote];
    out.push(labels[label] !== undefined ? label : 0);
  }
  if (features.mine) out.push(2);
  if (features.random) out.push(1);
  return out.filter((label) => labels[label] !== undefined);
}

/** The lamp of a folder's bar (`DirectoryBar.getLamp`): the worst its charts have, 0 (NO PLAY) for a folder without any. */
export function beatorajaFolderLampIndex(lamps: Readonly<Record<ClearLamp, number>> | undefined): number {
  if (lamps === undefined) return 0;
  const held = CLEAR_LAMPS.filter((lamp) => lamps[lamp] > 0).map((lamp) => BEATORAJA_CLEAR_INDICES[lamp]);
  return held.length > 0 ? Math.min(...held) : 0;
}

const TROPHIES: readonly string[] = ['bronzemedal', 'silvermedal', 'goldmedal'];

/** The `songlist.trophy[]` of a course's trophy by its name in the course file; `undefined` without one of the three. */
export function beatorajaBarTrophyIndex(name: string | undefined): number | undefined {
  const index = name === undefined ? -1 : TROPHIES.indexOf(name);
  return index >= 0 ? index : undefined;
}

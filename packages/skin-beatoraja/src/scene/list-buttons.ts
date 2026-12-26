import type { BrowseSort, KeysFilter } from '@be-music/player-scene-model';

/** The key-mode filters by the image of beatoraja's MODE button (`ModeFilter.skinNumber`), 0 ALL first. */
export const BEATORAJA_KEYS_FILTERS: readonly KeysFilter[] = [
  'ALL',
  'KEYS_5',
  'KEYS_7',
  'KEYS_10',
  'KEYS_14',
  'KEYS_9',
  'KEYS_24',
  'KEYS_48',
];

/** The key-mode filters in the order the MODE button steps through them (`ModeFilter`), which is not its images'. */
export const BEATORAJA_KEYS_FILTER_CYCLE: readonly KeysFilter[] = [
  'ALL',
  'KEYS_7',
  'KEYS_14',
  'KEYS_9',
  'KEYS_5',
  'KEYS_10',
  'KEYS_24',
  'KEYS_48',
];

/**
 * beatoraja's SORT images in order (`BarSorter.defaultSorter`, `MusicSelector.getSort`): the sort each Be-Music sort
 * shows as. beatoraja sorts by song title, artist, BPM, length, level, clear, score and miss count. Its LENGTH and MISS
 * COUNT have no sort here, and some of Be-Music's have no image there, which show the closest one: GENRE as ARTIST
 * (another text of the track), NOTES as LENGTH (how much chart there is), LASTPLAY as TITLE, whose image the library
 * order shares, and the Scoreboard's as what they compare: scores (RANK, RIVAL_DIFF) and clears (CLEAR_RATE).
 */
const SORT_IMAGES: Readonly<Record<BrowseSort, number>> = {
  OFF: 0,
  TITLE: 0,
  ARTIST: 1,
  GENRE: 1,
  BPM: 2,
  NOTES: 3,
  LEVEL: 4,
  CLEAR: 5,
  LASTPLAY: 0,
  RANK: 6,
  RIVAL_DIFF: 6,
  CLEAR_RATE: 5,
};

/**
 * The sorts the SORT button (`BUTTON_SORT`) steps through, in the order of their images. The Scoreboard's are left out:
 * only the built-in screen offers them.
 */
export const BEATORAJA_SORTS: readonly BrowseSort[] = [
  'OFF',
  'TITLE',
  'ARTIST',
  'GENRE',
  'BPM',
  'NOTES',
  'LEVEL',
  'CLEAR',
  'LASTPLAY',
];

/** A key-mode filter's place on beatoraja's MODE button (0 ALL … 7 24 KEYS DOUBLE). */
export function beatorajaKeysFilterIndex(filter: KeysFilter): number {
  return Math.max(0, BEATORAJA_KEYS_FILTERS.indexOf(filter));
}

/** The image of beatoraja's SORT button a sort shows ({@link SORT_IMAGES}). */
export function beatorajaSortIndex(sort: BrowseSort): number {
  return SORT_IMAGES[sort] ?? 0;
}

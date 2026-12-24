import type { LibraryChart, ScoreboardSort } from '@be-music/player-scene-model';

/** A folder the list is to be put in a Scoreboard sort's order in. */
export interface ScoreboardSortRequest {
  readonly sort: ScoreboardSort;
  /** The folder's key (`libraryFolderKey`), which its order names. */
  readonly folder: string;
  /** All of the folder's charts, filtered out or not. */
  readonly charts: readonly LibraryChart[];
}

/** The host's part of the sorts that take the Be-Music Scoreboard's records (`SCOREBOARD_SORTS`). */
export interface ScoreboardSortSource {
  /** The sorts the player can pick now. */
  available(): readonly ScoreboardSort[];
  /**
   * The player picked a sort in a folder, or opened a folder under one: the host reads what it takes and gives the
   * order through `setFolderOrder`, at once if it has it. The list keeps the library's order until then. Reported from
   * the frame, once for each pick and each opening.
   */
  wanted(request: ScoreboardSortRequest): void;
}

/**
 * LR2's bar graphs: what the length of a `#SRC_BARGRAPH` shows (its `type` column), 0..1 of the length the skin gives
 * it. beatoraja keeps these numbers less 100 for its LR2-compatible graphs.
 */
export const LR2_BARGRAPH = {
  /** Play: how far the chart has played. */
  PLAY_PROGRESS: 1,
  /** Decide and play: how much of the chart has loaded. */
  LOADING_PROGRESS: 2,
  /** The play level over the most its key mode shows: 9 for 5 / 10 KEYS, 12 for 7 / 14 KEYS, 42 for 9 KEYS. */
  PLAY_LEVEL: 3,
  /** The level of the folder's BEGINNER chart over the same. Graphs 5-9 are BEGINNER … INSANE. */
  FOLDER_LEVEL_BEGINNER: 5,
  /** The level of the folder's NORMAL chart. */
  FOLDER_LEVEL_NORMAL: 6,
  /** The level of the folder's HYPER chart. */
  FOLDER_LEVEL_HYPER: 7,
  /** The level of the folder's ANOTHER chart. */
  FOLDER_LEVEL_ANOTHER: 8,
  /** The level of the folder's INSANE chart. */
  FOLDER_LEVEL_INSANE: 9,
  /** The EX score over the highest one for every note. */
  EXSCORE: 10,
  /** The EX score the play ends with at the rate it has held so far. */
  EXSCORE_PREDICTED: 11,
  /** The best record's EX score at this point of the play. */
  HIGH_SCORE: 12,
  /** The best record's EX score. */
  HIGH_SCORE_FINAL: 13,
  /** The target's EX score at this point of the play; in a BATTLE the 2P player's. */
  TARGET_SCORE: 14,
  /** The target's EX score over the whole chart. */
  TARGET_SCORE_FINAL: 15,
  /** PERFECTs over the notes. */
  PERFECT: 20,
  /** GREATs over the notes. */
  GREAT: 21,
  /** GOODs over the notes. */
  GOOD: 22,
  /** BADs over the notes. */
  BAD: 23,
  /** POORs over the notes. */
  POOR: 24,
  /** The max combo over the notes. */
  MAX_COMBO: 25,
  /** The score over 200000. */
  SCORE: 26,
  /** The EX score, as `EXSCORE`. */
  EXSCORE_ALT: 27,
  /** 2P PERFECTs. Graphs 30-37 are the 2P player's 20-27. */
  PERFECT_2P: 30,
  /** 2P GREATs. */
  GREAT_2P: 31,
  /** 2P GOODs. */
  GOOD_2P: 32,
  /** 2P BADs. */
  BAD_2P: 33,
  /** 2P POORs. */
  POOR_2P: 34,
  /** The 2P max combo. */
  MAX_COMBO_2P: 35,
  /** The 2P score. */
  SCORE_2P: 36,
  /** The 2P EX score. */
  EXSCORE_2P: 37,
  /** The best record's PERFECTs. Graphs 40-47 are the best record's 20-27. */
  BEST_PERFECT: 40,
  /** The best record's GREATs. */
  BEST_GREAT: 41,
  /** The best record's GOODs. */
  BEST_GOOD: 42,
  /** The best record's BADs. */
  BEST_BAD: 43,
  /** The best record's POORs. */
  BEST_POOR: 44,
  /** The best record's max combo. */
  BEST_MAX_COMBO: 45,
  /** The best record's score. */
  BEST_SCORE: 46,
  /** The best record's EX score. */
  BEST_EXSCORE: 47,
  /** The share of SLOW among the 1P hits off time (OpenLR2 only). */
  SLOW_1P: 48,
  /** The share of FAST among the 1P hits off time (OpenLR2 only). */
  FAST_1P: 49,
  /** The share of SLOW among the 2P hits off time in a BATTLE (OpenLR2 only). */
  SLOW_2P: 58,
  /** The share of FAST among the 2P hits off time in a BATTLE (OpenLR2 only). */
  FAST_2P: 59,
} as const;

/** One of LR2's bar graphs ({@link LR2_BARGRAPH}). */
export type LR2Bargraph = (typeof LR2_BARGRAPH)[keyof typeof LR2_BARGRAPH];

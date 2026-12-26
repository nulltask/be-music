/**
 * LR2's numbers: the value a `#SRC_NUMBER` draws (its `num` column). beatoraja keeps these numbers for its LR2-compatible
 * values (`value[].ref`). A rate is drawn as an integer part plus a separate after-dot number.
 *
 * Grouped by the screen that fills them; a play-screen number also reads on the result screen.
 */
export const LR2_NUM = {
  // ─── Options and the clock (every scene) ────────────────────────────────────────────────────────────────────────
  /** 1P hi-speed × 100 (2.30× reads 230). */
  HISPEED_1P: 10,
  /** 2P hi-speed × 100. */
  HISPEED_2P: 11,
  /** The judge timing offset. */
  JUDGE_TIMING: 12,
  /** The default target rate. */
  TARGET_RATE: 13,
  /** 1P lane cover (SUDDEN+). */
  LANE_COVER_1P: 14,
  /** 2P lane cover (SUDDEN+). */
  LANE_COVER_2P: 15,
  /** Frames per second. */
  FPS: 20,
  /** The year now. */
  YEAR: 21,
  /** The month now. */
  MONTH: 22,
  /** The day now. */
  DAY: 23,
  /** The hour now. */
  HOUR: 24,
  /** The minute now. */
  MINUTE: 25,
  /** The second now. */
  SECOND: 26,

  // ─── Audio (every scene) ───────────────────────────────────────────────────────────────────────────────────────────
  /** The gain of equalizer band 0. Numbers 50-56 are bands 0-6. */
  EQ0: 50,
  /** The gain of equalizer band 1. */
  EQ1: 51,
  /** The gain of equalizer band 2. */
  EQ2: 52,
  /** The gain of equalizer band 3. */
  EQ3: 53,
  /** The gain of equalizer band 4. */
  EQ4: 54,
  /** The gain of equalizer band 5. */
  EQ5: 55,
  /** The gain of equalizer band 6. */
  EQ6: 56,
  /** The master volume. */
  MASTER_VOLUME: 57,
  /** The key sound volume. */
  KEY_VOLUME: 58,
  /** The BGM volume. */
  BGM_VOLUME: 59,
  /** The first parameter of effect 0. */
  FX0_P1: 60,
  /** The second parameter of effect 0. */
  FX0_P2: 61,
  /** The first parameter of effect 1. */
  FX1_P1: 62,
  /** The second parameter of effect 1. */
  FX1_P2: 63,
  /** The first parameter of effect 2. */
  FX2_P1: 64,
  /** The second parameter of effect 2. */
  FX2_P2: 65,
  /** The pitch. */
  PITCH: 66,

  // ─── Select: the player's totals ────────────────────────────────────────────────────────────────────────────────
  /** Plays in total. */
  TOTAL_PLAY_COUNT: 30,
  /** Clears in total. */
  TOTAL_CLEAR_COUNT: 31,
  /** Failures in total. */
  TOTAL_FAIL_COUNT: 32,
  /** PERFECTs in total. */
  TOTAL_PERFECT: 33,
  /** GREATs in total. */
  TOTAL_GREAT: 34,
  /** GOODs in total. */
  TOTAL_GOOD: 35,
  /** BADs in total. */
  TOTAL_BAD: 36,
  /** POORs in total. */
  TOTAL_POOR: 37,
  /** The running combo across plays: it grows on every GOOD or better and breaks on a BAD or POOR, play after play. */
  RUNNING_COMBO: 38,
  /** The longest running combo across plays. */
  RUNNING_COMBO_MAX: 39,
  /** LR2's trial level: the step of its ladder of play missions the player has reached (OpenLR2 `CheckMission`). */
  TRIAL_LEVEL: 40,
  /** The trial level less one: the last step cleared. */
  TRIAL_LEVEL_PREVIOUS: 41,

  // ─── Select: the selected chart ─────────────────────────────────────────────────────────────────────────────────
  /** The play level. */
  PLAY_LEVEL: 42,
  /** The level of the BEGINNER chart in the same folder, -1 without one. Numbers 45-49 are BEGINNER … INSANE. */
  FOLDER_LEVEL_BEGINNER: 45,
  /** The level of the NORMAL chart in the same folder. */
  FOLDER_LEVEL_NORMAL: 46,
  /** The level of the HYPER chart in the same folder. */
  FOLDER_LEVEL_HYPER: 47,
  /** The level of the ANOTHER chart in the same folder. */
  FOLDER_LEVEL_ANOTHER: 48,
  /** The level of the INSANE chart in the same folder. */
  FOLDER_LEVEL_INSANE: 49,
  /** The best score (LR2's 200000-point score). */
  BEST_SCORE: 70,
  /** The best EX score. */
  BEST_EXSCORE: 71,
  /** The highest EX score the chart allows (notes × 2). */
  EXSCORE_MAX: 72,
  /** The best score rate (%). */
  BEST_RATE: 73,
  /** The chart's notes. */
  TOTAL_NOTES: 74,
  /** The best max combo. */
  BEST_MAX_COMBO: 75,
  /** The fewest BAD + POOR. */
  BEST_MIN_BP: 76,
  /** Plays of the chart. */
  PLAY_COUNT: 77,
  /** Clears of the chart. */
  CLEAR_COUNT: 78,
  /** Failures of the chart. */
  FAIL_COUNT: 79,
  /** The best record's PERFECTs. */
  BEST_PERFECT: 80,
  /** The best record's GREATs. */
  BEST_GREAT: 81,
  /** The best record's GOODs. */
  BEST_GOOD: 82,
  /** The best record's BADs. */
  BEST_BAD: 83,
  /** The best record's POORs. */
  BEST_POOR: 84,
  /** The best record's PERFECTs as a percentage of the notes. */
  BEST_PERFECT_RATE: 85,
  /** The best record's GREATs as a percentage. */
  BEST_GREAT_RATE: 86,
  /** The best record's GOODs as a percentage. */
  BEST_GOOD_RATE: 87,
  /** The best record's BADs as a percentage. */
  BEST_BAD_RATE: 88,
  /** The best record's POORs as a percentage. */
  BEST_POOR_RATE: 89,
  /** The chart's highest BPM. */
  MAX_BPM: 90,
  /** The chart's lowest BPM. */
  MIN_BPM: 91,
  /** The player's place in the internet ranking. */
  IR_RANK: 92,
  /** Players in the internet ranking. */
  IR_PLAYERS: 93,
  /** The internet ranking's clear rate. */
  IR_CLEAR_RATE: 94,
  /** The best EX score less the rival's. */
  RIVAL_EXSCORE_DIFF: 95,
  /** The play level, as `PLAY_LEVEL`. */
  PLAY_LEVEL_ALT: 96,

  // ─── Play: the running score ────────────────────────────────────────────────────────────────────────────────────
  /** The score (LR2's 200000-point score). */
  SCORE: 100,
  /** The EX score. */
  EXSCORE: 101,
  /** The EX score as a percentage of the highest one for the notes judged so far (LR2's running rate). */
  SCORE_RATE: 102,
  /** The digits after the dot of `SCORE_RATE`. */
  SCORE_RATE_AFTERDOT: 103,
  /** The combo. */
  COMBO: 104,
  /** The max combo. */
  MAX_COMBO: 105,
  /** The chart's notes. */
  NOTES: 106,
  /** The gauge (%). */
  GAUGE: 107,
  /** The EX score less the rival's. */
  EXSCORE_DIFF: 108,
  /** Number 109: as `NEXT_RANK_DIFF` (OpenLR2 resolves the two alike). */
  NEXT_RANK_DIFF_ALT: 109,
  /** PERFECTs. */
  PERFECT: 110,
  /** GREATs. */
  GREAT: 111,
  /** GOODs. */
  GOOD: 112,
  /** BADs. */
  BAD: 113,
  /** POORs. */
  POOR: 114,
  /** The EX score as a percentage of the highest one for every note of the chart. */
  TOTAL_RATE: 115,
  /** The digits after the dot of `TOTAL_RATE`. */
  TOTAL_RATE_AFTERDOT: 116,

  // ─── Play: the 2P player's running score (a two-player BATTLE; OpenLR2 `SetObjectValue_Num` L700-L758) ──────────
  /** The 2P score. Numbers 120-136 are the 2P player's 100-116. */
  SCORE_2P: 120,
  /** The 2P EX score. */
  EXSCORE_2P: 121,
  /** The 2P running score rate. */
  SCORE_RATE_2P: 122,
  /** The digits after the dot of `SCORE_RATE_2P`. */
  SCORE_RATE_AFTERDOT_2P: 123,
  /** The 2P combo. */
  COMBO_2P: 124,
  /** The 2P max combo. */
  MAX_COMBO_2P: 125,
  /** The 2P player's notes. */
  NOTES_2P: 126,
  /** The 2P gauge (%). */
  GAUGE_2P: 127,
  /** The 2P EX score less the 1P player's. */
  EXSCORE_DIFF_2P: 128,
  /** The 2P EX score less the border of its next DJ Rank. */
  NEXT_RANK_DIFF_2P: 129,
  /** 2P PERFECTs. */
  PERFECT_2P: 130,
  /** 2P GREATs. */
  GREAT_2P: 131,
  /** 2P GOODs. */
  GOOD_2P: 132,
  /** 2P BADs. */
  BAD_2P: 133,
  /** 2P POORs. */
  POOR_2P: 134,
  /** The 2P EX score as a percentage of the highest one for every note. */
  TOTAL_RATE_2P: 135,
  /** The digits after the dot of `TOTAL_RATE_2P`. */
  TOTAL_RATE_AFTERDOT_2P: 136,
  /** The best record's EX score at this point of the play: its pacemaker (OpenLR2 `highScore.rate`). */
  HIGH_SCORE: 150,
  /** The target's EX score at this point of the play. */
  TARGET_SCORE: 151,
  /** The EX score less `HIGH_SCORE`. */
  HIGH_SCORE_DIFF: 152,
  /** The EX score less `TARGET_SCORE`. */
  TARGET_SCORE_DIFF: 153,
  /**
   * The EX score less the border of the next DJ Rank over every note: negative until it is reached, and less the
   * maximum from AAA on; 0 at the maximum (OpenLR2 `SetObjectValue_Num`).
   */
  NEXT_RANK_DIFF: 154,
  /** The best record's EX score at this point of the play as a percentage of the highest one for every note. */
  HIGH_SCORE_RATE: 155,
  /** The digits after the dot of `HIGH_SCORE_RATE`. */
  HIGH_SCORE_RATE_AFTERDOT: 156,
  /** The target's EX score at this point of the play as a percentage of the highest one for every note. */
  TARGET_SCORE_RATE: 157,
  /** The digits after the dot of `TARGET_SCORE_RATE`. */
  TARGET_SCORE_RATE_AFTERDOT: 158,
  /** The BPM now. */
  BPM: 160,
  /** Minutes played. */
  PLAY_MINUTE: 161,
  /** Seconds played (past the minute). */
  PLAY_SECOND: 162,
  /** Minutes left. */
  REMAINING_MINUTE: 163,
  /** Seconds left (past the minute). */
  REMAINING_SECOND: 164,
  /** Loading progress (%). */
  LOADING_PROGRESS: 165,

  // ─── Result: before and after this play ─────────────────────────────────────────────────────────────────────────
  /** The best EX score before this play. */
  RESULT_EXSCORE_BEFORE: 170,
  /** This play's EX score. */
  RESULT_EXSCORE: 171,
  /** This play's EX score less the previous best. */
  RESULT_EXSCORE_DIFF: 172,
  /** The best max combo before this play. */
  RESULT_MAX_COMBO_BEFORE: 173,
  /** This play's max combo. */
  RESULT_MAX_COMBO: 174,
  /** This play's max combo less the previous best. */
  RESULT_MAX_COMBO_DIFF: 175,
  /** The fewest BAD + POOR before this play. */
  RESULT_MIN_BP_BEFORE: 176,
  /** This play's BAD + POOR, the notes it never reached among them. */
  RESULT_MIN_BP: 177,
  /** This play's BAD + POOR less the previous fewest: negative when the play improved on it. */
  RESULT_MIN_BP_DIFF: 178,
  /** The player's place in the internet ranking after this play. */
  RESULT_IR_RANK: 179,
  /** Players in the internet ranking. */
  RESULT_IR_PLAYERS: 180,
  /** The internet ranking's clear rate. */
  RESULT_IR_CLEAR_RATE: 181,
  /** The player's place in the internet ranking before this play. */
  RESULT_IR_RANK_BEFORE: 182,
  /** The best score rate before this play. */
  RESULT_RATE_BEFORE: 183,
  /** The digits after the dot of `RESULT_RATE_BEFORE`. */
  RESULT_RATE_BEFORE_AFTERDOT: 184,

  // ─── The internet ranking by clear lamp; on play and result the timing of the play (OpenLR2) ───────────────────────
  /** Players in the internet ranking. */
  IR_PLAYERS_ALT: 200,
  /** Plays in the internet ranking. On the play screen, OpenLR2: how far off the last 1P hit was, in milliseconds. */
  IR_PLAY_COUNT: 201,
  /** Players at FAILED. On the play screen, OpenLR2: the last 1P hit was 0 on time, 1 FAST, 2 SLOW. */
  IR_FAILED_COUNT: 210,
  /** The percentage of players at FAILED. On the play screen, OpenLR2: 210 for 2P. */
  IR_FAILED_RATE: 211,
  /** Players at EASY. On play and result, OpenLR2: the play's FAST hits. */
  IR_EASY_COUNT: 212,
  /** The percentage of players at EASY. On the play screen, OpenLR2: 201 for 2P. */
  IR_EASY_RATE: 213,
  /** Players at NORMAL. On play and result, OpenLR2: the play's SLOW hits. */
  IR_CLEAR_COUNT: 214,
  /** The percentage of players at NORMAL. */
  IR_CLEARED_RATE: 215,
  /** Players at HARD. On play and result, OpenLR2: the play's combo breaks. */
  IR_HARD_COUNT: 216,
  /** The percentage of players at HARD. On the play screen, OpenLR2: the chart's notes. */
  IR_HARD_RATE: 217,
  /** Players at FULL COMBO. On play and result, OpenLR2: the notes judged. */
  IR_FULL_COMBO_COUNT: 218,
  /** The percentage of players at FULL COMBO. */
  IR_FULL_COMBO_RATE: 219,
  /** Seconds until the internet ranking refreshes, -1 while it does not wait. */
  IR_REFRESH_WAIT: 220,

  // ─── Courses (select, play, result; OpenLR2 L923-L942) ──────────────────────────────────────────────────────────
  /** The play level of course stage 1. Numbers 250-259 are stages 1-10. */
  COURSE_STAGE1_LEVEL: 250,
  /** The play level of course stage 2. */
  COURSE_STAGE2_LEVEL: 251,
  /** The play level of course stage 3. */
  COURSE_STAGE3_LEVEL: 252,
  /** The play level of course stage 4. */
  COURSE_STAGE4_LEVEL: 253,
  /** The play level of course stage 5. */
  COURSE_STAGE5_LEVEL: 254,
  /** The play level of course stage 6. */
  COURSE_STAGE6_LEVEL: 255,
  /** The play level of course stage 7. */
  COURSE_STAGE7_LEVEL: 256,
  /** The play level of course stage 8. */
  COURSE_STAGE8_LEVEL: 257,
  /** The play level of course stage 9. */
  COURSE_STAGE9_LEVEL: 258,
  /** The play level of course stage 10. */
  COURSE_STAGE10_LEVEL: 259,

  // ─── The rival's record on the selected chart (select) ─────────────────────────────────────────────────────────────
  /** The rival's score. Numbers 270-289 are the rival's 70-89. */
  RIVAL_SCORE: 270,
  /** The rival's EX score. */
  RIVAL_EXSCORE: 271,
  /** The highest EX score of the rival's record. */
  RIVAL_EXSCORE_MAX: 272,
  /** The rival's score rate (%). */
  RIVAL_RATE: 273,
  /** The notes of the rival's record. */
  RIVAL_TOTAL_NOTES: 274,
  /** The rival's max combo. */
  RIVAL_MAX_COMBO: 275,
  /** The rival's fewest BAD + POOR. */
  RIVAL_MIN_BP: 276,
  /** The rival's plays. */
  RIVAL_PLAY_COUNT: 277,
  /** The rival's clears. */
  RIVAL_CLEAR_COUNT: 278,
  /** The rival's failures. */
  RIVAL_FAIL_COUNT: 279,
  /** The rival's PERFECTs. */
  RIVAL_PERFECT: 280,
  /** The rival's GREATs. */
  RIVAL_GREAT: 281,
  /** The rival's GOODs. */
  RIVAL_GOOD: 282,
  /** The rival's BADs. */
  RIVAL_BAD: 283,
  /** The rival's POORs. */
  RIVAL_POOR: 284,
  /** The rival's PERFECTs as a percentage of the notes. */
  RIVAL_PERFECT_RATE: 285,
  /** The rival's GREATs as a percentage. */
  RIVAL_GREAT_RATE: 286,
  /** The rival's GOODs as a percentage. */
  RIVAL_GOOD_RATE: 287,
  /** The rival's BADs as a percentage. */
  RIVAL_BAD_RATE: 288,
  /** The rival's POORs as a percentage. */
  RIVAL_POOR_RATE: 289,
  /** The chart's highest BPM, as `MAX_BPM`. */
  MAX_BPM_ALT: 290,
  /** The chart's lowest BPM, as `MIN_BPM`. */
  MIN_BPM_ALT: 291,
  /** The rival's place in the internet ranking. */
  RIVAL_IR_RANK: 292,
  /** Players in the internet ranking. */
  IR_PLAYERS_ALT_2: 293,
  /** When the internet ranking was last updated: LR2 draws 0. */
  IR_LAST_UPDATE: 294,

  // ─── OpenLR2 only ──────────────────────────────────────────────────────────────────────────────────────────────────
  /** The 1P lane layout RANDOM drew, as the key numbers from the left (1234567 unchanged). */
  LANE_LAYOUT_1P: 295,
  /** The chart's `#TOTAL`. */
  GAUGE_TOTAL: 301,
  /** The 2P lane layout RANDOM drew. */
  LANE_LAYOUT_2P: 418,
  /** The 1P LIFT. */
  LIFT_1P: 421,
  /** The 2P LIFT. */
  LIFT_2P: 422,
} as const;

/** One of LR2's numbers ({@link LR2_NUM}). */
export type LR2Num = (typeof LR2_NUM)[keyof typeof LR2_NUM];

/**
 * LR2's buttons: what a `#SRC_BUTTON` does when clicked (its `type` column). A value button draws the cell of the value
 * it edits and steps up on its right half, down on its left (`ButtonByInput`). beatoraja keeps these numbers for its
 * LR2-compatible click events (`act`).
 *
 * All of them are buttons of the select screen, except the key config's (101-157) and the skin select's (170-226).
 */
export const LR2_BUTTON = {
  // ─── Panels ─────────────────────────────────────────────────────────────────────────────────────────────────────
  /** Opens / closes panel 1. Buttons 1-9 toggle panels 1-9. */
  PANEL1: 1,
  /** Opens / closes panel 2. */
  PANEL2: 2,
  /** Opens / closes panel 3. */
  PANEL3: 3,
  /** Opens / closes panel 4. */
  PANEL4: 4,
  /** Opens / closes panel 5. */
  PANEL5: 5,
  /** Opens / closes panel 6. */
  PANEL6: 6,
  /** Opens / closes panel 7. */
  PANEL7: 7,
  /** Opens / closes panel 8. */
  PANEL8: 8,
  /** Opens / closes panel 9. */
  PANEL9: 9,

  // ─── The bar list and starting a play ───────────────────────────────────────────────────────────────────────────
  /** Cycles the difficulty filter. */
  DIFFICULTY_FILTER: 10,
  /** Cycles the key-mode filter. */
  KEY_MODE_FILTER: 11,
  /** Cycles the sort. */
  SORT: 12,
  /** Opens the key config. */
  KEY_CONFIG: 13,
  /** Opens the skin select. */
  SKIN_SELECT: 14,
  /** Plays the selected bar. */
  PLAY: 15,
  /** Plays the selected bar with AUTOPLAY. */
  AUTOPLAY: 16,
  /** Shows the chart's text (readme) file. */
  READ_TEXT: 17,
  /** Clears the selected chart's tag. */
  TAG_RESET: 18,
  /** Plays the selected chart's replay. */
  REPLAY: 19,

  // ─── Audio ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  /** Cycles the kind of effect 0. */
  FX0_NAME: 20,
  /** Cycles the kind of effect 1. */
  FX1_NAME: 21,
  /** Cycles the kind of effect 2. */
  FX2_NAME: 22,
  /** Toggles effect 0. */
  FX0_ON: 23,
  /** Toggles effect 1. */
  FX1_ON: 24,
  /** Toggles effect 2. */
  FX2_ON: 25,
  /** Cycles what effect 0 applies to (master / key / BGM). */
  FX0_TARGET: 26,
  /** Cycles what effect 1 applies to (master / key / BGM). */
  FX1_TARGET: 27,
  /** Cycles what effect 2 applies to (master / key / BGM). */
  FX2_TARGET: 28,
  /** Toggles the equalizer. */
  EQ_ON: 29,
  /** Cycles the equalizer's presets. */
  EQ_PRESET: 30,
  /** Toggles the volume control. */
  VOLUME_ON: 31,
  /** Toggles the pitch. */
  PITCH_ON: 32,
  /** Cycles what the pitch changes (frequency / pitch / speed). */
  PITCH_TYPE: 33,

  // ─── Play options ───────────────────────────────────────────────────────────────────────────────────────────────
  /** Cycles the 1P gauge. */
  GAUGE_1P: 40,
  /** Cycles the 2P gauge. */
  GAUGE_2P: 41,
  /** Cycles 1P RANDOM. */
  RANDOM_1P: 42,
  /** Cycles 2P RANDOM. */
  RANDOM_2P: 43,
  /** Toggles 1P auto scratch. */
  AUTO_SCRATCH_1P: 44,
  /** Toggles 2P auto scratch. */
  AUTO_SCRATCH_2P: 45,
  /** Toggles LANE COVER. */
  LANE_COVER: 46,
  /** Cycles the 1P effect (HIDDEN / SUDDEN). */
  EFFECT_1P: 50,
  /** Cycles the 2P effect. */
  EFFECT_2P: 51,
  /** Toggles DP FLIP. */
  FLIP: 54,
  /** Cycles HS-FIX. */
  HS_FIX: 55,
  /** Cycles BATTLE (OFF / BATTLE / D-BATTLE / SP TO DP / G-BATTLE; OpenLR2 L10555). */
  BATTLE: 56,
  /** Steps the 1P hi-speed (`plusOnly` picks the direction). */
  HISPEED_1P: 57,
  /** Steps the 2P hi-speed. */
  HISPEED_2P: 58,
  /** Toggles the score graph. */
  SCORE_GRAPH: 70,
  /** Cycles the ghost's position (OFF / A / B / C). */
  GHOST: 71,
  /** Cycles the BGA (OFF / ON / AUTOPLAY only). */
  BGA: 72,
  /** Toggles the BGA size (NORMAL / EXTEND). */
  BGA_SIZE: 73,
  /** Steps the judge timing by 1 ms within −99..99 (OpenLR2 L10617). */
  JUDGE_TIMING: 74,
  /** Cycles the automatic judge timing (OFF / ON / SILENT; OpenLR2 L10625). */
  JUDGE_AUTO_ADJUST: 75,
  /** Steps the target rate of the rate target. */
  TARGET_RATE: 76,
  /** Cycles the target of the score graph. */
  TARGET: 77,
  /** Cycles the screen mode (FULL / WINDOW). */
  SCREEN_MODE: 80,
  /** Cycles the color depth. */
  COLOR_DEPTH: 81,
  /** Toggles VSYNC. */
  VSYNC: 82,
  /** Cycles which replays are saved. */
  REPLAY_SAVE: 83,
  /** Cycles the favorite mark of the selected chart. */
  FAVORITE: 90,
  /** Sets the difficulty filter to ALL. Buttons 91-96 set ALL, BEGINNER … INSANE. */
  DIFFICULTY_FILTER_ALL: 91,
  /** Sets the difficulty filter to BEGINNER. */
  DIFFICULTY_FILTER_BEGINNER: 92,
  /** Sets the difficulty filter to NORMAL. */
  DIFFICULTY_FILTER_NORMAL: 93,
  /** Sets the difficulty filter to HYPER. */
  DIFFICULTY_FILTER_HYPER: 94,
  /** Sets the difficulty filter to ANOTHER. */
  DIFFICULTY_FILTER_ANOTHER: 95,
  /** Sets the difficulty filter to INSANE. */
  DIFFICULTY_FILTER_INSANE: 96,

  // ─── The key config and the skin select ────────────────────────────────────────────────────────────────────────────
  /** Picks the key to assign for 1P. Buttons 101-113 are its keys 1-9, scratch up and down, START and SELECT. */
  KEY_CONFIG_1P: 101,
  /** Picks the key to assign for 2P. Buttons 121-133 are its keys. */
  KEY_CONFIG_2P: 121,
  /** Buttons 140-143: resets the key config, and steps its key mode and sensitivities. */
  KEY_CONFIG_SETTING: 140,
  /** Picks the slot to assign. Buttons 150-157 are the slots of a key. */
  KEY_CONFIG_SLOT: 150,
  /** Picks the kind of skin to change. Buttons 170-184 are the kinds. */
  SKIN_TYPE: 170,
  /** Steps the skin of the kind picked. */
  SKIN_CHANGE: 190,
  /** Shows a help file. Buttons 200-209 are the skin's help files 1-10. */
  HELP_FILE: 200,
  /** Opens the internet ranking's page of the selected chart. */
  RANKING_PAGE: 210,
  /** Steps a setting of the skin. Buttons 220-229 are the settings shown. */
  SKIN_CUSTOMIZE: 220,

  // ─── Making courses (OpenLR2 L11063-L11137) ─────────────────────────────────────────────────────────────────────
  /** Saves the course being made. */
  COURSE_FINISH: 230,
  /** Cancels the course being made. */
  COURSE_CANCEL: 231,
  /** Edits the selected course. */
  COURSE_EDIT: 232,
  /** Deletes the selected course of the player's own (after a confirmation). */
  COURSE_DELETE: 233,
  /** Steps the connection after stage 1 of the selected NONSTOP course. Buttons 240-248 are stages 1-9. */
  COURSE_CONNECTION1: 240,
  /** Steps the connection after stage 2. */
  COURSE_CONNECTION2: 241,
  /** Steps the connection after stage 3. */
  COURSE_CONNECTION3: 242,
  /** Steps the connection after stage 4. */
  COURSE_CONNECTION4: 243,
  /** Steps the connection after stage 5. */
  COURSE_CONNECTION5: 244,
  /** Steps the connection after stage 6. */
  COURSE_CONNECTION6: 245,
  /** Steps the connection after stage 7. */
  COURSE_CONNECTION7: 246,
  /** Steps the connection after stage 8. */
  COURSE_CONNECTION8: 247,
  /** Steps the connection after stage 9. */
  COURSE_CONNECTION9: 248,
  /** Steps the scroll changes the selected course allows. */
  COURSE_SOFLAN: 250,
  /** Steps the selected course's gauge. */
  COURSE_GAUGE: 251,
  /** Steps the play options the selected course allows. */
  COURSE_OPTIONS: 252,
  /**
   * Flags the selected course for IR (its `ir` column): a click turns an unflagged course's flag on, plays
   * `option_change` and makes the course read-only; on a flagged course it draws cell 1 and does nothing (OpenLR2
   * L11141-L11153).
   */
  COURSE_IR: 253,
  /** Steps the RANDOM MIX preferred level (`optimumlevel_7`, FAVORITE), 0-99. */
  RANDOM_MIX_PREFERRED_LEVEL: 260,
  /** Steps the RANDOM MIX max level, 0-99. */
  RANDOM_MIX_MAX_LEVEL: 261,
  /** Steps the RANDOM MIX min level, 0-99. */
  RANDOM_MIX_MIN_LEVEL: 262,
  /** Steps the RANDOM MIX BPM range around stage 1's max BPM, 0-99. */
  RANDOM_MIX_BPM_RANGE: 263,
  /** Steps the RANDOM MIX max BPM, 0-990 by 10. */
  RANDOM_MIX_MAX_BPM: 264,
  /** Steps the RANDOM MIX min BPM, 0-990 by 10. */
  RANDOM_MIX_MIN_BPM: 265,
  /** Steps the RANDOM MIX stage count, 0 (random) to 5. */
  RANDOM_MIX_STAGE_COUNT: 266,
  /** Steps the connection a new NONSTOP course gets. */
  COURSE_DEFAULT_CONNECTION: 268,
  /** Steps the gauge a new course gets. */
  COURSE_DEFAULT_GAUGE: 269,
  /** Toggles LIFT (OpenLR2 only). */
  LIFT: 331,
} as const;

/** One of LR2's buttons ({@link LR2_BUTTON}). */
export type LR2Button = (typeof LR2_BUTTON)[keyof typeof LR2_BUTTON];

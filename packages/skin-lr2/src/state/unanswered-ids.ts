import {
  LR2_BARGRAPH,
  LR2_NUM,
  LR2_OP,
  LR2_SLIDER,
  LR2_TEXT,
  type LR2Bargraph,
  type LR2Num,
  type LR2Op,
  type LR2Slider,
  type LR2Text,
} from '../ids/index.ts';

/**
 * The ids each screen leaves unanswered, grouped by why. An unanswered number draws 0 (`lr2UnansweredNumber`), a text or
 * a graph nothing and a slider its start, all without a word, so `unanswered-ids.test.ts` holds these lists to what the
 * screens answer: a new id is answered or listed here, and an id answered since leaves its list. No screen reads them.
 */
export interface LR2UnansweredIds {
  readonly numbers: readonly LR2Num[];
  readonly texts: readonly LR2Text[];
  readonly sliders: readonly LR2Slider[];
  readonly bargraphs: readonly LR2Bargraph[];
}

/** Be-Music has no equalizer, no effects and no pitch. */
const NO_SOUND_EFFECTS = {
  numbers: [
    LR2_NUM.EQ0,
    LR2_NUM.EQ1,
    LR2_NUM.EQ2,
    LR2_NUM.EQ3,
    LR2_NUM.EQ4,
    LR2_NUM.EQ5,
    LR2_NUM.EQ6,
    LR2_NUM.FX0_P1,
    LR2_NUM.FX0_P2,
    LR2_NUM.FX1_P1,
    LR2_NUM.FX1_P2,
    LR2_NUM.FX2_P1,
    LR2_NUM.FX2_P2,
    LR2_NUM.PITCH,
  ],
  sliders: [
    LR2_SLIDER.EQ0,
    LR2_SLIDER.EQ1,
    LR2_SLIDER.EQ2,
    LR2_SLIDER.EQ3,
    LR2_SLIDER.EQ4,
    LR2_SLIDER.EQ5,
    LR2_SLIDER.EQ6,
    LR2_SLIDER.MASTER_FX_P1,
    LR2_SLIDER.MASTER_FX_P2,
    LR2_SLIDER.KEY_FX_P1,
    LR2_SLIDER.KEY_FX_P2,
    LR2_SLIDER.BGM_FX_P1,
    LR2_SLIDER.BGM_FX_P2,
    LR2_SLIDER.PITCH,
  ],
} as const;

/** Be-Music has no trials, LR2's ladder of play missions. */
const NO_TRIALS = {
  numbers: [LR2_NUM.TRIAL_LEVEL, LR2_NUM.TRIAL_LEVEL_PREVIOUS],
  texts: [LR2_TEXT.OPTION_TRIAL_LINE_1, LR2_TEXT.OPTION_TRIAL_LINE_2],
} as const;

/** Be-Music keeps no tags. */
const NO_TAGS = [LR2_TEXT.TAG, LR2_TEXT.TAG_ALT] as const;

/** The Scoreboard's summary of a rival tells the EX score and the lamp alone. */
const RIVAL_NOT_TOLD = [
  LR2_NUM.RIVAL_SCORE,
  LR2_NUM.RIVAL_MAX_COMBO,
  LR2_NUM.RIVAL_MIN_BP,
  LR2_NUM.RIVAL_PLAY_COUNT,
  LR2_NUM.RIVAL_CLEAR_COUNT,
  LR2_NUM.RIVAL_FAIL_COUNT,
  LR2_NUM.RIVAL_PERFECT,
  LR2_NUM.RIVAL_GREAT,
  LR2_NUM.RIVAL_GOOD,
  LR2_NUM.RIVAL_BAD,
  LR2_NUM.RIVAL_POOR,
  LR2_NUM.RIVAL_PERFECT_RATE,
  LR2_NUM.RIVAL_GREAT_RATE,
  LR2_NUM.RIVAL_GOOD_RATE,
  LR2_NUM.RIVAL_BAD_RATE,
  LR2_NUM.RIVAL_POOR_RATE,
  LR2_NUM.RIVAL_IR_RANK,
] as const;

/** LR2 itself draws 0 for when the internet ranking was last updated. */
const ZERO_IN_LR2 = [LR2_NUM.IR_LAST_UPDATE] as const;

/** The Scoreboard's summary of a chart counts the players at FULL COMBO, not those at the other lamps, nor the plays. */
const RANKING_NOT_TOLD = {
  /** On every screen. */
  always: [LR2_NUM.IR_CLEARED_RATE],
  /** OpenLR2 gives these to the running play. */
  offPlay: [
    LR2_NUM.IR_PLAY_COUNT,
    LR2_NUM.IR_FAILED_COUNT,
    LR2_NUM.IR_FAILED_RATE,
    LR2_NUM.IR_EASY_RATE,
    LR2_NUM.IR_HARD_RATE,
  ],
  /** OpenLR2 gives these to the running play and to its result. */
  beforePlay: [LR2_NUM.IR_EASY_COUNT, LR2_NUM.IR_CLEAR_COUNT, LR2_NUM.IR_HARD_COUNT],
} as const;

/** Nothing has been played yet: the running score, the pacemakers and the play's clock. */
const NOT_PLAYED_YET = {
  numbers: [
    LR2_NUM.SCORE,
    LR2_NUM.EXSCORE,
    LR2_NUM.SCORE_RATE,
    LR2_NUM.SCORE_RATE_AFTERDOT,
    LR2_NUM.COMBO,
    LR2_NUM.MAX_COMBO,
    LR2_NUM.NOTES,
    LR2_NUM.GAUGE,
    LR2_NUM.EXSCORE_DIFF,
    LR2_NUM.NEXT_RANK_DIFF_ALT,
    LR2_NUM.PERFECT,
    LR2_NUM.GREAT,
    LR2_NUM.GOOD,
    LR2_NUM.BAD,
    LR2_NUM.POOR,
    LR2_NUM.TOTAL_RATE,
    LR2_NUM.TOTAL_RATE_AFTERDOT,
    LR2_NUM.SCORE_2P,
    LR2_NUM.EXSCORE_2P,
    LR2_NUM.SCORE_RATE_2P,
    LR2_NUM.SCORE_RATE_AFTERDOT_2P,
    LR2_NUM.COMBO_2P,
    LR2_NUM.MAX_COMBO_2P,
    LR2_NUM.NOTES_2P,
    LR2_NUM.GAUGE_2P,
    LR2_NUM.EXSCORE_DIFF_2P,
    LR2_NUM.NEXT_RANK_DIFF_2P,
    LR2_NUM.PERFECT_2P,
    LR2_NUM.GREAT_2P,
    LR2_NUM.GOOD_2P,
    LR2_NUM.BAD_2P,
    LR2_NUM.POOR_2P,
    LR2_NUM.TOTAL_RATE_2P,
    LR2_NUM.TOTAL_RATE_AFTERDOT_2P,
    LR2_NUM.HIGH_SCORE,
    LR2_NUM.TARGET_SCORE,
    LR2_NUM.HIGH_SCORE_DIFF,
    LR2_NUM.TARGET_SCORE_DIFF,
    LR2_NUM.NEXT_RANK_DIFF,
    LR2_NUM.HIGH_SCORE_RATE,
    LR2_NUM.HIGH_SCORE_RATE_AFTERDOT,
    LR2_NUM.TARGET_SCORE_RATE,
    LR2_NUM.TARGET_SCORE_RATE_AFTERDOT,
    LR2_NUM.PLAY_MINUTE,
    LR2_NUM.PLAY_SECOND,
    LR2_NUM.REMAINING_MINUTE,
    LR2_NUM.REMAINING_SECOND,
  ],
  sliders: [LR2_SLIDER.PLAY_PROGRESS],
  bargraphs: [
    LR2_BARGRAPH.PLAY_PROGRESS,
    LR2_BARGRAPH.EXSCORE,
    LR2_BARGRAPH.EXSCORE_PREDICTED,
    LR2_BARGRAPH.HIGH_SCORE,
    LR2_BARGRAPH.HIGH_SCORE_FINAL,
    LR2_BARGRAPH.TARGET_SCORE,
    LR2_BARGRAPH.TARGET_SCORE_FINAL,
    LR2_BARGRAPH.PERFECT,
    LR2_BARGRAPH.GREAT,
    LR2_BARGRAPH.GOOD,
    LR2_BARGRAPH.BAD,
    LR2_BARGRAPH.POOR,
    LR2_BARGRAPH.MAX_COMBO,
    LR2_BARGRAPH.SCORE,
    LR2_BARGRAPH.EXSCORE_ALT,
    LR2_BARGRAPH.PERFECT_2P,
    LR2_BARGRAPH.GREAT_2P,
    LR2_BARGRAPH.GOOD_2P,
    LR2_BARGRAPH.BAD_2P,
    LR2_BARGRAPH.POOR_2P,
    LR2_BARGRAPH.MAX_COMBO_2P,
    LR2_BARGRAPH.SCORE_2P,
    LR2_BARGRAPH.EXSCORE_2P,
    LR2_BARGRAPH.SLOW_1P,
    LR2_BARGRAPH.FAST_1P,
    LR2_BARGRAPH.SLOW_2P,
    LR2_BARGRAPH.FAST_2P,
  ],
} as const;

/** Select loads no chart. */
const NOTHING_LOADS = {
  numbers: [LR2_NUM.LOADING_PROGRESS],
  bargraphs: [LR2_BARGRAPH.LOADING_PROGRESS],
} as const;

/** Decide could tell these and does not yet: the chart's BPM, as select reads it, and how much of the chart has loaded. */
const NOT_READ_ON_DECIDE = {
  numbers: [LR2_NUM.BPM, LR2_NUM.LOADING_PROGRESS],
  bargraphs: [LR2_BARGRAPH.LOADING_PROGRESS],
} as const;

/** What a play changed in the record it met: only a result has it. */
const RESULT_ONLY = [
  LR2_NUM.RESULT_EXSCORE_BEFORE,
  LR2_NUM.RESULT_EXSCORE,
  LR2_NUM.RESULT_EXSCORE_DIFF,
  LR2_NUM.RESULT_MAX_COMBO_BEFORE,
  LR2_NUM.RESULT_MAX_COMBO,
  LR2_NUM.RESULT_MAX_COMBO_DIFF,
  LR2_NUM.RESULT_MIN_BP_BEFORE,
  LR2_NUM.RESULT_MIN_BP,
  LR2_NUM.RESULT_MIN_BP_DIFF,
  LR2_NUM.RESULT_RATE_BEFORE,
  LR2_NUM.RESULT_RATE_BEFORE_AFTERDOT,
] as const;

/** LR2 leaves the BPM the play ended at, which a result does not say. */
const BPM_NOT_IN_RESULT = [LR2_NUM.BPM] as const;

/** Be-Music has no skin select screen and no ranking list. */
const NO_SUCH_LIST = [LR2_SLIDER.SKIN_CUSTOMIZE_SCROLL, LR2_SLIDER.RANKING_SCROLL] as const;

/** The select screen's own: the search, the skin's name, the course under the cursor and the settings for making one. */
const SELECT_ONLY = {
  texts: [
    LR2_TEXT.SEARCH_WORD,
    LR2_TEXT.SKIN_NAME,
    LR2_TEXT.COURSE_CONNECTION1,
    LR2_TEXT.COURSE_CONNECTION2,
    LR2_TEXT.COURSE_CONNECTION3,
    LR2_TEXT.COURSE_CONNECTION4,
    LR2_TEXT.COURSE_CONNECTION5,
    LR2_TEXT.COURSE_CONNECTION6,
    LR2_TEXT.COURSE_CONNECTION7,
    LR2_TEXT.COURSE_CONNECTION8,
    LR2_TEXT.COURSE_CONNECTION9,
    LR2_TEXT.COURSE_IR,
    LR2_TEXT.RANDOM_MIX_PREFERRED_LEVEL,
    LR2_TEXT.RANDOM_MIX_MAX_LEVEL,
    LR2_TEXT.RANDOM_MIX_MIN_LEVEL,
    LR2_TEXT.RANDOM_MIX_BPM_RANGE,
    LR2_TEXT.RANDOM_MIX_MAX_BPM,
    LR2_TEXT.RANDOM_MIX_MIN_BPM,
    LR2_TEXT.RANDOM_MIX_STAGE_COUNT,
    LR2_TEXT.COURSE_DEFAULT_CONNECTION,
  ],
  sliders: [LR2_SLIDER.SELECT_POSITION],
} as const;

/** The skin's author (51) reads empty on every screen: LR2 names it on the skin select screen. */
const SKIN_AUTHOR = [LR2_TEXT.SKIN_AUTHOR] as const;

/** What every screen leaves unanswered. */
const EVERY_SCREEN = {
  numbers: [
    ...NO_SOUND_EFFECTS.numbers,
    ...NO_TRIALS.numbers,
    ...RIVAL_NOT_TOLD,
    ...RANKING_NOT_TOLD.always,
    ...ZERO_IN_LR2,
  ],
  texts: [...NO_TRIALS.texts, ...NO_TAGS, ...SKIN_AUTHOR],
  sliders: [...NO_SOUND_EFFECTS.sliders, ...NO_SUCH_LIST],
} as const;

/** The unanswered ids of each screen. */
export const LR2_UNANSWERED_IDS: Readonly<Record<'select' | 'decide' | 'play' | 'result', LR2UnansweredIds>> = {
  select: {
    numbers: [
      ...EVERY_SCREEN.numbers,
      ...RANKING_NOT_TOLD.offPlay,
      ...RANKING_NOT_TOLD.beforePlay,
      ...NOT_PLAYED_YET.numbers,
      ...NOTHING_LOADS.numbers,
      ...RESULT_ONLY,
    ],
    texts: EVERY_SCREEN.texts,
    sliders: [...EVERY_SCREEN.sliders, ...NOT_PLAYED_YET.sliders],
    bargraphs: [...NOT_PLAYED_YET.bargraphs, ...NOTHING_LOADS.bargraphs],
  },
  decide: {
    numbers: [
      ...EVERY_SCREEN.numbers,
      ...RANKING_NOT_TOLD.offPlay,
      ...RANKING_NOT_TOLD.beforePlay,
      ...NOT_PLAYED_YET.numbers,
      ...NOT_READ_ON_DECIDE.numbers,
      ...RESULT_ONLY,
    ],
    texts: [...EVERY_SCREEN.texts, ...SELECT_ONLY.texts],
    sliders: [...EVERY_SCREEN.sliders, ...SELECT_ONLY.sliders, ...NOT_PLAYED_YET.sliders],
    bargraphs: [...NOT_PLAYED_YET.bargraphs, ...NOT_READ_ON_DECIDE.bargraphs],
  },
  play: {
    numbers: [...EVERY_SCREEN.numbers, ...RESULT_ONLY],
    texts: [...EVERY_SCREEN.texts, ...SELECT_ONLY.texts],
    sliders: [...EVERY_SCREEN.sliders, ...SELECT_ONLY.sliders],
    bargraphs: [],
  },
  result: {
    numbers: [...EVERY_SCREEN.numbers, ...RANKING_NOT_TOLD.offPlay, ...BPM_NOT_IN_RESULT],
    texts: [...EVERY_SCREEN.texts, ...SELECT_ONLY.texts],
    sliders: [...EVERY_SCREEN.sliders, ...SELECT_ONLY.sliders],
    bargraphs: [],
  },
};

/** Be-Music has no ghosts to play against, no trials, no switch for the difficulty filter and no ranking list. */
const NOTHING_TO_LIGHT_FOR = [
  LR2_OP.GHOST_A,
  LR2_OP.GHOST_B,
  LR2_OP.GHOST_C,
  LR2_OP.GHOST_BATTLE_ON,
  LR2_OP.TRIAL_UPDATED,
  LR2_OP.DIFFICULTY_FILTER_OFF,
  LR2_OP.RANKING_SHOWN,
] as const;

/** States Be-Music's reading of a ranking never is in: it lights `IR_ACCESSING` (607) while one loads. */
const NO_SUCH_RANKING_STATE = [LR2_OP.IR_LOADING, LR2_OP.IR_BANNED, LR2_OP.IR_BUSY] as const;

/** beatoraja's own. A skin written for it is lit through `@be-music/skin-beatoraja`. */
const BEATORAJA_ONLY = [LR2_OP.PREVIOUS_RANK_0] as const;

/**
 * Not told apart: a course bar that starts a course or draws one from any other (`COURSE_BAR` lights for all), a play
 * being recorded from one that is not (`REPLAY_OFF` lights), and a best score read from the ranking from one played.
 */
const NOT_TOLD_APART = [
  LR2_OP.NEW_COURSE_BAR,
  LR2_OP.RANDOM_COURSE_BAR,
  LR2_OP.REPLAY_RECORDING,
  LR2_OP.IR_SCORE_IMPORTED,
] as const;

/** The ops no screen ever lights. */
export const LR2_UNLIT_OPS: readonly LR2Op[] = [
  ...NOTHING_TO_LIGHT_FOR,
  ...NO_SUCH_RANKING_STATE,
  ...BEATORAJA_ONLY,
  ...NOT_TOLD_APART,
];

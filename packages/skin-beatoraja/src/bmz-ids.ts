/**
 * The ids bmz-player adds to beatoraja's for the play, decide and result screens (`docs/skin.md` of bmz-player). They
 * are extensions a beatoraja skin may ask for: none of them changes what an id of beatoraja's means. Judge areas are
 * numbered from 0, the scratch before the keys, so `BASE + area * 2 + (keys ? 1 : 0)` is an area's id.
 */

/** Ops (`op`, `main_state.option`). */
export const BMZ_OP = {
  FLOATING_HISPEED: 1901,
  /** 4, 5, 6, 7, 8, 9, 10 and 14 KEY, in this order from here on. */
  KEYMODE_4K: 1905,
  KEYMODE_NO_SCRATCH: 1913,
  KEYMODE_SINGLE: 1914,
  KEYMODE_DOUBLE: 1915,
  E1_HELD: 1920,
  E2_HELD: 1921,
  E1_OR_E2_HELD: 1928,
  /** A setting of an older BMZ, which stays fixed. */
  LEGACY_GRADE_DIFF_HIDDEN: 1972,
  LEGACY_GRADE_DIFF_NEXT: 1973,
  NEAREST_GRADE_IS_CURRENT: 1981,
  NEAREST_GRADE_IS_NEXT: 1982,
  ON_GRADE_BORDER: 1983,
  GRADES_EQUALLY_NEAR: 1984,
  HAS_GRADE: 1985,
  FIRST_PLAY: 1986,
  /** beatoraja, LR2oraja, DX and LR2, in this order from here on. */
  RULE_BEATORAJA: 1988,
  /** The first judge area's scratch; see above. */
  SPLIT_PERFECT: 19020,
  SPLIT_FAST: 19030,
  SPLIT_SLOW: 19040,
  BPM_CHANGE_NEAR: 19064,
  BPM_CHANGE_UP: 19065,
  BPM_CHANGE_DOWN: 19066,
  BPM_CHANGE_AHEAD: 19067,
  /** AUTO(LN), AUTO(CN), AUTO(HCN), FORCE(LN), FORCE(CN) and FORCE(HCN), in this order from here on. */
  LN_POLICY_AUTO_LN: 19151,
  LN_POLICY_AUTO: 19157,
  LN_POLICY_FORCE: 19158,
  LN_POLICY_KNOWN: 19159,
  /** 4, 5, 6, 7, 8, 9, 10 and 14 KEY, in this order from here on. */
  SOURCE_KEYMODE_4K: 19181,
  /** Undefined LN, LN, CN and HCN, in this order from here on. */
  SOURCE_LN_UNDEFINED: 19191,
  SOURCE_LN_MIXED: 19195,
  SOURCE_LN_KNOWN: 19196,
  CHART_TEXT_VISIBLE: 20101,
  CHART_MISS_TEXT_ACTIVE: 20104,
  DIFFICULTY_TABLES_VISIBLE: 20411,
  KEYMODE_24K: 20500,
  KEYMODE_48K: 20501,
  SOURCE_KEYMODE_24K: 20502,
  SOURCE_KEYMODE_48K: 20503,
} as const;

/** Numbers (`value[].ref`, `main_state.number`), many of them image indices and texts too. */
export const BMZ_NUM = {
  HISPEED_MODE: 1900,
  FLOATING_HISPEED: 1901,
  TARGET_GREEN_NUMBER: 1902,
  KEYMODE: 1903,
  KEYMODE_LANES: 1904,
  BASE_HISPEED: 1916,
  NORMAL_HISPEED_LEVEL: 1917,
  HISPEED_SETTING: 1918,
  SESSION_MODE: 1970,
  LEGACY_GRADE_DIFF: 1971,
  GRADE_CURRENT: 1974,
  GRADE_NEXT: 1975,
  GRADE_NEAREST: 1976,
  GRADE_CURRENT_DIFF: 1977,
  GRADE_NEXT_DIFF: 1978,
  GRADE_NEAREST_DIFF: 1979,
  GRADE_NEAREST_DISTANCE: 1980,
  RULE: 1987,
  /** The first judge area's scratch. */
  SPLIT_DURATION: 19050,
  BPM_CHANGE_REMAINING_MS: 19060,
  BPM_CHANGE_AFTER: 19061,
  BPM_CHANGE_BEFORE: 19062,
  BPM_CHANGE_RATE: 19063,
  COURSE_STAGES: 19100,
  /** The first of ten stages, as the three below. */
  COURSE_STAGE_EXSCORE: 19110,
  COURSE_STAGE_GAUGE: 19120,
  COURSE_STAGE_MISSCOUNT: 19130,
  COURSE_STAGE_RATE: 19140,
  LN_POLICY: 19150,
  JUDGE_DIRECTION: 19170,
  SOURCE_KEYMODE: 19180,
  SOURCE_LN_PROFILE: 19190,
} as const;

/** Texts that are no number's name. */
export const BMZ_TEXT = {
  CHART_TEXT: 20100,
  CHART_MISS_TEXT: 20103,
  DIFFICULTY_TABLES: 20400,
  /** The first of ten tables. */
  DIFFICULTY_TABLE: 20401,
} as const;

/** Timers. */
export const BMZ_TIMER = {
  E1_PRESS: 19000,
  E2_PRESS: 19001,
  E1_OR_E2_PRESS: 19008,
  E1_AND_E2_RELEASE: 19009,
  /** The first judge area's scratch. */
  SPLIT_JUDGE: 19010,
  BPM_CHANGE_NEAR: 19068,
  BPM_CHANGED: 19069,
  RESULT_SETTLED: 19075,
  CHART_TEXT: 20102,
  CHART_MISS_TEXT: 20105,
} as const;

const INDEX_IDS: ReadonlySet<number> = new Set([
  BMZ_NUM.HISPEED_MODE,
  BMZ_NUM.KEYMODE,
  BMZ_NUM.BASE_HISPEED,
  BMZ_NUM.NORMAL_HISPEED_LEVEL,
  BMZ_NUM.HISPEED_SETTING,
  BMZ_NUM.SESSION_MODE,
  BMZ_NUM.GRADE_CURRENT,
  BMZ_NUM.GRADE_NEXT,
  BMZ_NUM.GRADE_NEAREST,
  BMZ_NUM.RULE,
  BMZ_NUM.LN_POLICY,
  BMZ_NUM.SOURCE_KEYMODE,
  BMZ_NUM.SOURCE_LN_PROFILE,
]);

const NUMBER_IDS: ReadonlySet<number> = new Set(Object.values(BMZ_NUM));

/** Whether `id` is a number of bmz-player's that Be-Music knows, with a value now or not. */
export function isBMZNumberId(id: number): boolean {
  return (
    NUMBER_IDS.has(id) ||
    (id >= BMZ_NUM.SPLIT_DURATION && id < BMZ_NUM.SPLIT_DURATION + 6) ||
    (id >= BMZ_NUM.COURSE_STAGE_EXSCORE && id < BMZ_NUM.COURSE_STAGE_RATE + 10)
  );
}

/** Whether `id` is an image index of bmz-player's (`image[].ref`, `imageset[].ref`, `main_state.event_index`). */
export function isBMZIndexId(id: number): boolean {
  return INDEX_IDS.has(id);
}

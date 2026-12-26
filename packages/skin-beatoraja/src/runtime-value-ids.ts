// The ids of a skin's numbers (`value[].ref`) and texts (`text[].ref`), which `runtime-ids.ts` re-exports.
//
// As there, LR2's own numbers take their value from `@be-music/skin-lr2/ids`.

import { LR2_NUM, LR2_TEXT } from '@be-music/skin-lr2/ids';

// ─── Text references (`text[].ref`) ────────────────────────────────────────────────────────────────
// Sources: prop.lua `local text = { ... }`. Used by `BeatorajaPlaySkinView` text destinations to look
// up the dynamic string the skin should display. Values not listed here resolve to `undefined` and the
// text node renders empty.

/**
 * Numeric value references (`value[].ref`). Values are pulled directly from prop.lua's `local num = { ... }`
 * dump (https://github.com/ovnz/blanket/blob/main/prop.lua) — the canonical authority for beatoraja's
 * numeric op IDs. Skin authors point a `value[].ref` at one of these to display the matching number on
 * screen (score, combo, BPM, judgment counts, gauge percent, etc.).
 *
 * Categories (mirroring prop.lua's grouping):
 *
 * - **Score** — `POINT` … `COMBOBREAK`, `*_RATE`, `*_AFTERDOT`: the play's or the result's; on the select screen
 *   the focused bar's best record.
 * - **Hispeed / lanecover** — `HISPEED`, `HISPEED_AFTERDOT`, `DURATION`, `LIFT1`, `HIDDEN1`.
 * - **Time / clock** — `PLAYTIME_*`, `TIMELEFT_*`, `SONGLENGTH_*`, `TIME_*` (wallclock), `CURRENT_FPS`.
 * - **Chart metadata** — `MAXBPM` / `MINBPM` / `MAINBPM`, `PLAYLEVEL`, the note kinds and densities.
 * - **Best record / target** — `HIGHSCORE`, `TARGET_*`, `DIFF_*`, `BEST_RATE`, `PLAYCOUNT`.
 * - **IR / folder stats** — Online and per-folder aggregates. The IR ones have no data here and hide.
 *
 * What a screen has no value for resolves to `undefined`, which hides the matching `value[]` as beatoraja's
 * `Integer.MIN_VALUE` does.
 */
export const BEATORAJA_NUM = {
  // ─── Hispeed / lanecover (10, 12-14, 310-315, 1312-1327) ──────────────────────────────────────
  /** prop.lua `hispeed_lr2 = 10` — hispeed × 100, LR2-compatible slot. */
  HISPEED_LR2: LR2_NUM.HISPEED_1P as typeof LR2_NUM.HISPEED_1P,
  /** SkinProperty `NUMBER_HISPEED_LR2_2P = 11`: as 10, for the 2P side. */
  HISPEED_LR2_2P: LR2_NUM.HISPEED_2P as typeof LR2_NUM.HISPEED_2P,
  /** prop.lua `judgetiming = 12` — manual judge offset (skin config). */
  JUDGETIMING: LR2_NUM.JUDGE_TIMING as typeof LR2_NUM.JUDGE_TIMING,
  /** prop.lua `lanecover1 = 14` — 1P lanecover percentage (skin config). */
  LANECOVER1: LR2_NUM.LANE_COVER_1P as typeof LR2_NUM.LANE_COVER_1P,
  /** SkinProperty `NUMBER_LANECOVER2 = 15`: as 14, for the 2P side. */
  LANECOVER2: LR2_NUM.LANE_COVER_2P as typeof LR2_NUM.LANE_COVER_2P,
  /** prop.lua `hispeed = 310` — current hispeed × 100 (e.g. 1.5× → 150). */
  HISPEED: 310,
  /** prop.lua `hispeed_afterdot = 311` — fractional digits of hispeed (e.g. 1.5× → 50). */
  HISPEED_AFTERDOT: 311,
  /** prop.lua `duration = 312` — green-number; ms a note takes from spawn to judgement. */
  DURATION: 312,
  /** prop.lua `duration_green = 313` — duration colored green (current variant). */
  DURATION_GREEN: 313,
  /** prop.lua `lift1 = 314` — 1P lanecover lift percentage. */
  LIFT1: 314,
  /** prop.lua `hidden1 = 315` — 1P lanecover hidden percentage. */
  HIDDEN1: 315,
  /** `lanecover2 = 316`: the lane cover as a share of the whole lane, above the LIFT. */
  LANECOVER_OF_LANE: 316,
  /** `duration_2p = 317`: as 312, for the 2P side. */
  DURATION_2P: 317,

  // ─── Wallclock / system (17-29) ───────────────────────────────────────────────────────────────
  /** prop.lua `totalplaytime_hour = 17` — accumulated play time, hour part. */
  TOTALPLAYTIME_HOUR: 17,
  /** prop.lua `totalplaytime_minute = 18`. */
  TOTALPLAYTIME_MINUTE: 18,
  /** prop.lua `totalplaytime_second = 19`. */
  TOTALPLAYTIME_SECOND: 19,
  /** prop.lua `current_fps = 20` — moving-average FPS. */
  CURRENT_FPS: LR2_NUM.FPS as typeof LR2_NUM.FPS,
  /** prop.lua `time_year = 21`. */
  TIME_YEAR: LR2_NUM.YEAR as typeof LR2_NUM.YEAR,
  /** prop.lua `time_month = 22`. */
  TIME_MONTH: LR2_NUM.MONTH as typeof LR2_NUM.MONTH,
  /** prop.lua `time_day = 23`. */
  TIME_DAY: LR2_NUM.DAY as typeof LR2_NUM.DAY,
  /** prop.lua `time_hour = 24`. */
  TIME_HOUR: LR2_NUM.HOUR as typeof LR2_NUM.HOUR,
  /** prop.lua `time_minute = 25`. */
  TIME_MINUTE: LR2_NUM.MINUTE as typeof LR2_NUM.MINUTE,
  /** prop.lua `time_second = 26`. */
  TIME_SECOND: LR2_NUM.SECOND as typeof LR2_NUM.SECOND,
  /** prop.lua `operating_time_hour = 27` — beatoraja runtime hour part. */
  OPERATING_TIME_HOUR: 27,
  /** prop.lua `operating_time_minute = 28`. */
  OPERATING_TIME_MINUTE: 28,
  /** prop.lua `operating_time_second = 29`. */
  OPERATING_TIME_SECOND: 29,

  // ─── The player's totals (30-37, 333) ─────────────────────────────────────────────────────────
  /** IntegerPropertyFactory `player_playcount = 30` … `player_poor = 37`: the player's totals over every play. */
  TOTAL_PLAYCOUNT: LR2_NUM.TOTAL_PLAY_COUNT as typeof LR2_NUM.TOTAL_PLAY_COUNT,
  TOTAL_CLEARCOUNT: LR2_NUM.TOTAL_CLEAR_COUNT as typeof LR2_NUM.TOTAL_CLEAR_COUNT,
  TOTAL_FAILCOUNT: LR2_NUM.TOTAL_FAIL_COUNT as typeof LR2_NUM.TOTAL_FAIL_COUNT,
  TOTAL_PERFECT: LR2_NUM.TOTAL_PERFECT as typeof LR2_NUM.TOTAL_PERFECT,
  TOTAL_GREAT: LR2_NUM.TOTAL_GREAT as typeof LR2_NUM.TOTAL_GREAT,
  TOTAL_GOOD: LR2_NUM.TOTAL_GOOD as typeof LR2_NUM.TOTAL_GOOD,
  TOTAL_BAD: LR2_NUM.TOTAL_BAD as typeof LR2_NUM.TOTAL_BAD,
  TOTAL_POOR: LR2_NUM.TOTAL_POOR as typeof LR2_NUM.TOTAL_POOR,
  /** IntegerPropertyFactory `player_notes = 333`: the PERFECT, GREAT, GOOD and BAD totals together. */
  TOTAL_PLAYNOTES: 333,

  // ─── Score block (71-89): the best record on music select, the run on a play and a result ─────
  /**
   * prop.lua `score = 71` (upstream `NUMBER_SCORE`, `createScoreProperty`): the stored best EX score of the focused
   * chart on music select, the running EX score during a play, and the finished run's EX score on a result
   * (`AbstractResult.getNewScore()`), not a best.
   */
  BEST_SCORE: LR2_NUM.BEST_EXSCORE as typeof LR2_NUM.BEST_EXSCORE,
  /** prop.lua `maxscore = 72` — the highest EX score the chart's notes can give (twice the notes). */
  BEST_MAXSCORE: LR2_NUM.EXSCORE_MAX as typeof LR2_NUM.EXSCORE_MAX,
  /** prop.lua `totalnotes = 74` — total scorable notes (also exposed as live `totalnotes2 = 106`). */
  TOTALNOTES: LR2_NUM.TOTAL_NOTES as typeof LR2_NUM.TOTAL_NOTES,
  /**
   * prop.lua `maxcombo = 75` (upstream `NUMBER_MAXCOMBO`). Context-dependent:
   *
   * - **During play**: running max-combo of the CURRENT run —
   *   `JudgeManager.getScoreData().getCombo()` refreshed via `score.setCombo(max(score, live))`
   *   on every judge.
   * - **Music select**: stored best-run combo for this chart
   *   (`BarManager.getSelected().getScore().getCombo()`).
   * - **Result**: max combo of the finished run (`AbstractResult.getNewScore().getCombo()`).
   *
   * Skins commonly author `value[].ref = MAIN.NUM.MAXCOMBO` on the judge popup's combo digits
   * (`judgen-*`), but per `SkinJudge.prepare()` (`SkinJudge.java:108`) upstream OVERRIDES that
   * ref with `JudgeManager.getNowCombo(player)` — the per-side live combo at the time of the
   * latest judge — via SkinNumber's explicit-value `prepare(time, state, value, ox, oy)`
   * overload. The judge expansion thus rewrites the matching `value[].ref` to
   * {@link SYNTHETIC_NUM_JUDGE_COMBO_1P} / `_2P` (resolved against the adapter's
   * `lastJudgeCombo[side]` latch); the running-max-combo interpretation of `MAXCOMBO` is
   * preserved for non-judge readouts (score boards, result screen, etc.).
   *
   * The `BEST_*` prefix in this enum is a naming holdover from the music-select interpretation.
   */
  BEST_MAXCOMBO: LR2_NUM.BEST_MAX_COMBO as typeof LR2_NUM.BEST_MAX_COMBO,
  /**
   * prop.lua `misscount = 76` (upstream `NUMBER_MISSCOUNT`, `createMissCountProperty`): the stored fewest BP of the
   * focused chart on music select, and the finished run's BP on a result.
   */
  BEST_MISSCOUNT: LR2_NUM.BEST_MIN_BP as typeof LR2_NUM.BEST_MIN_BP,
  /** prop.lua `playcount = 77`. */
  PLAYCOUNT: LR2_NUM.PLAY_COUNT as typeof LR2_NUM.PLAY_COUNT,
  /** prop.lua `clearcount = 78`. */
  CLEARCOUNT: LR2_NUM.CLEAR_COUNT as typeof LR2_NUM.CLEAR_COUNT,
  /** prop.lua `failcount = 79`. */
  FAILCOUNT: LR2_NUM.FAIL_COUNT as typeof LR2_NUM.FAIL_COUNT,
  /** prop.lua `perfect2 = 80` — best run's perfect count. */
  BEST_PERFECT: LR2_NUM.BEST_PERFECT as typeof LR2_NUM.BEST_PERFECT,
  /** prop.lua `great2 = 81`. */
  BEST_GREAT: LR2_NUM.BEST_GREAT as typeof LR2_NUM.BEST_GREAT,
  /** prop.lua `good2 = 82`. */
  BEST_GOOD: LR2_NUM.BEST_GOOD as typeof LR2_NUM.BEST_GOOD,
  /** prop.lua `bad2 = 83`. */
  BEST_BAD: LR2_NUM.BEST_BAD as typeof LR2_NUM.BEST_BAD,
  /** prop.lua `poor2 = 84`. */
  BEST_POOR: LR2_NUM.BEST_POOR as typeof LR2_NUM.BEST_POOR,

  // ─── Folder levels and effects (45-56, 60-65) ───────────────────────────────────────────────────
  /**
   * SkinProperty `NUMBER_FOLDER_BEGINNER = 45` … `NUMBER_FOLDER_INSANE = 49`: the play level, by the chart's
   * difficulty.
   */
  FOLDER_BEGINNER: 45,
  FOLDER_INSANE: 49,
  /**
   * SkinProperty `NUMBER_EQUALIZER0 = 50` … `6 = 56` and `NUMBER_EFFECT0_PARAM0 = 60` … `NUMBER_EFFECT2_PARAM1 = 65`.
   */
  EQUALIZER0: 50,
  EQUALIZER6: 56,
  EFFECT0_PARAM0: 60,
  EFFECT2_PARAM1: 65,

  // ─── Rates and volumes (57-59, 85-89) ──────────────────────────────────────────────────────────
  /** IntegerPropertyFactory `volume_system` / `volume_key` / `volume_background`: a volume in whole percent. */
  VOLUME_SYSTEM: 57,
  VOLUME_KEY: 58,
  VOLUME_BACKGROUND: 59,
  /** SkinProperty `NUMBER_PERFECT_RATE = 85` … `NUMBER_POOR_RATE = 89`: a judgment's share of the notes, in percent. */
  PERFECT_RATE: 85,
  GREAT_RATE: 86,
  GOOD_RATE: 87,
  BAD_RATE: 88,
  POOR_RATE: 89,

  // ─── Best record and target (128, 135-136, 150-158, 170-178, 183-184, 271) ─────────────────────
  /** SkinProperty `NUMBER_DIFF_EXSCORE2 = 128`: the same readout as {@link DIFF_EXSCORE}. */
  DIFF_EXSCORE2: 128,
  /** SkinProperty `NUMBER_TARGET_TOTAL_RATE = 135` / `_AFTERDOT = 136`: the target's rate, as 122 / 123. */
  TARGET_TOTAL_RATE: 135,
  TARGET_TOTAL_RATE_AFTERDOT: 136,
  /** SkinProperty `NUMBER_HIGHSCORE = 150`: the best record's EX score (on a result, before this run). */
  HIGHSCORE: 150,
  TARGET_SCORE2: 151,
  /** SkinProperty `NUMBER_DIFF_HIGHSCORE = 152`: the EX score less the best record's at the notes judged so far. */
  DIFF_HIGHSCORE: 152,
  /** SkinProperty `NUMBER_DIFF_TARGETSCORE = 153`: the EX score less the target's at the notes judged so far. */
  DIFF_TARGETSCORE: 153,
  /** SkinProperty `NUMBER_DIFF_NEXTRANK = 154`: the EX score still missing to the next rank. */
  DIFF_NEXTRANK: 154,
  /** SkinProperty `NUMBER_SCORE_RATE2 = 155` / `_AFTERDOT2 = 156`: the same readouts as 115 / 116. */
  SCORE_RATE2: 155,
  SCORE_RATE_AFTERDOT2: 156,
  TARGET_SCORE_RATE2: 157,
  TARGET_SCORE_RATE_AFTERDOT2: 158,
  HIGHSCORE2: 170,
  /** SkinProperty `NUMBER_SCORE3 = 171`: the EX score, as 71 and 101. */
  SCORE3: 171,
  DIFF_HIGHSCORE2: 172,
  /** SkinProperty `NUMBER_TARGET_MAXCOMBO = 173`: on a result, the best record's max combo before this run. */
  TARGET_MAXCOMBO: 173,
  MAXCOMBO3: 174,
  DIFF_MAXCOMBO: 175,
  /** SkinProperty `NUMBER_TARGET_MISSCOUNT = 176`: on a result, the best record's miss count before this run. */
  TARGET_MISSCOUNT: 176,
  MISSCOUNT2: 177,
  DIFF_MISSCOUNT: 178,
  /** SkinProperty `NUMBER_BEST_RATE = 183` / `_AFTERDOT = 184`: the best record's EX score rate. */
  BEST_RATE: 183,
  BEST_RATE_AFTERDOT: 184,
  RIVAL_SCORE: 271,

  // ─── Internet ranking (179-182, 200, 220-242) ──────────────────────────────────────────────────
  /** IntegerPropertyFactory `ir_rank = 179`: the player's place in the ranking. */
  IR_RANK: LR2_NUM.RESULT_IR_RANK as typeof LR2_NUM.RESULT_IR_RANK,
  /** `NUMBER_IR_TOTALPLAYER = 180` / `_2 = 200`: the players in the ranking. */
  IR_TOTALPLAYER: LR2_NUM.RESULT_IR_PLAYERS as typeof LR2_NUM.RESULT_IR_PLAYERS,
  IR_TOTALPLAYER2: LR2_NUM.IR_PLAYERS_ALT as typeof LR2_NUM.IR_PLAYERS_ALT,
  /** IntegerPropertyFactory `ir_prevrank = 182`: on a result, the place before the play. */
  IR_PREVRANK: LR2_NUM.RESULT_IR_RANK_BEFORE as typeof LR2_NUM.RESULT_IR_RANK_BEFORE,
  /** IntegerPropertyFactory `ir_update_waiting = 220`: the seconds until the select screen reads the ranking. */
  IR_UPDATE_WAITING: LR2_NUM.IR_REFRESH_WAIT as typeof LR2_NUM.IR_REFRESH_WAIT,
  /** `ir_totalclear = 226`, `ir_totalclearrate = 227` / `_afterdot = 241`: the players who cleared. */
  IR_TOTALCLEAR: 226,
  IR_TOTALCLEARRATE: 227,
  IR_TOTALCLEARRATE_AFTERDOT: 241,
  /** `ir_totalfullcombo = 228`, `ir_totalfullcomborate = 229` / `_afterdot = 242`: those with a FULL COMBO or better. */
  IR_TOTALFULLCOMBO: 228,
  IR_TOTALFULLCOMBORATE: 229,
  IR_TOTALFULLCOMBORATE_AFTERDOT: 242,

  // ─── Last play (243-249) ───────────────────────────────────────────────────────────────────────
  /** IntegerPropertyFactory `lastplay_timestamp = 243`: when the best record was last played, in Unix seconds. */
  LASTPLAY_TIMESTAMP: 243,
  /** IntegerPropertyFactory `lastplay_year = 244` … `lastplay_second = 249`, on the local clock. */
  LASTPLAY_YEAR: 244,
  LASTPLAY_MONTH: 245,
  LASTPLAY_DAY: 246,
  LASTPLAY_HOUR: 247,
  LASTPLAY_MINUTE: 248,
  LASTPLAY_SECOND: 249,

  // ─── Folder lamps, durations, judge timing (320-330, 372-373, 526-533) ─────────────────────────
  /** SkinProperty `NUMBER_FOLDER_NOPLAY = 320` … `NUMBER_FOLDER_MAX = 330`: a folder's charts per clear lamp. */
  FOLDER_NOPLAY: 320,
  FOLDER_MAX: 330,
  /** SkinProperty `NUMBER_AVERAGE_DURATION = 372` / `_AFTERDOT = 373`: the mean of the timings' absolute offsets. */
  AVERAGE_DURATION: 372,
  AVERAGE_DURATION_AFTERDOT: 373,
  /** SkinProperty `VALUE_JUDGE_2P_DURATION = 526` / `VALUE_JUDGE_3P_DURATION = 527`: as {@link JUDGE_1P_OFFSET_MS}. */
  JUDGE_2P_OFFSET_MS: 526,
  JUDGE_3P_OFFSET_MS: 527,
  /**
   * SkinProperty `VALUE_JUDGE_1P_KEYS_DURATION = 528` … `VALUE_JUDGE_3P_SCRATCH_DURATION = 533`: the same readout for a
   * plate's keys (528-530, by plate) and its scratch (531-533) alone, hidden until one of them was judged.
   */
  JUDGE_1P_KEYS_OFFSET_MS: 528,
  JUDGE_3P_SCRATCH_OFFSET_MS: 533,

  // ─── Chart metadata (90-92, 96) ───────────────────────────────────────────────────────────────
  /** prop.lua `maxbpm = 90`. */
  MAXBPM: LR2_NUM.MAX_BPM as typeof LR2_NUM.MAX_BPM,
  /** prop.lua `minbpm = 91`. */
  MINBPM: LR2_NUM.MIN_BPM as typeof LR2_NUM.MIN_BPM,
  /** prop.lua `mainbpm = 92`. */
  MAINBPM: 92,
  /** prop.lua `playlevel = 96` — chart difficulty rating from `#PLAYLEVEL`. */
  PLAYLEVEL: 96,

  // ─── Live-play block (100-116, 121-128, 135-136, 407, 410-427) ────────────────────────────────
  /** prop.lua `point = 100` — current run's score (NOT the best-ever record). */
  POINT: LR2_NUM.SCORE as typeof LR2_NUM.SCORE,
  /**
   * prop.lua `score2 = 101` — the current run's EX score (`IntegerPropertyFactory.createScoreProperty`: the play's
   * `getNowEXScore`, the result's new EX score), LR2's number 101.
   */
  SCORE2: LR2_NUM.EXSCORE as typeof LR2_NUM.EXSCORE,
  /** prop.lua `score_rate = 102` — EX-score percentage integer part. */
  SCORE_RATE: LR2_NUM.SCORE_RATE as typeof LR2_NUM.SCORE_RATE,
  /** prop.lua `score_rate_afterdot = 103` — EX-score percentage post-decimal digits. */
  SCORE_RATE_AFTERDOT: LR2_NUM.SCORE_RATE_AFTERDOT as typeof LR2_NUM.SCORE_RATE_AFTERDOT,
  /** prop.lua `combo = 104` — running combo. */
  COMBO: LR2_NUM.COMBO as typeof LR2_NUM.COMBO,
  /** prop.lua `maxcombo2 = 105` — max combo this run. */
  MAXCOMBO_LIVE: LR2_NUM.MAX_COMBO as typeof LR2_NUM.MAX_COMBO,
  /** prop.lua `totalnotes2 = 106`. */
  TOTALNOTES_LIVE: LR2_NUM.NOTES as typeof LR2_NUM.NOTES,
  /** prop.lua `groovegauge = 107` — gauge % (integer). */
  GROOVEGAUGE: LR2_NUM.GAUGE as typeof LR2_NUM.GAUGE,
  /** prop.lua `diff_exscore = 108`. */
  DIFF_EXSCORE: LR2_NUM.EXSCORE_DIFF as typeof LR2_NUM.EXSCORE_DIFF,
  /** prop.lua `perfect = 110`. */
  PERFECT: LR2_NUM.PERFECT as typeof LR2_NUM.PERFECT,
  /** prop.lua `great = 111`. */
  GREAT: LR2_NUM.GREAT as typeof LR2_NUM.GREAT,
  /** prop.lua `good = 112`. */
  GOOD: LR2_NUM.GOOD as typeof LR2_NUM.GOOD,
  /** prop.lua `bad = 113`. */
  BAD: LR2_NUM.BAD as typeof LR2_NUM.BAD,
  /** prop.lua `poor = 114`. */
  POOR: LR2_NUM.POOR as typeof LR2_NUM.POOR,
  /** prop.lua `total_rate = 115`. */
  TOTAL_RATE: LR2_NUM.TOTAL_RATE as typeof LR2_NUM.TOTAL_RATE,
  /** prop.lua `total_rate_afterdot = 116`. */
  TOTAL_RATE_AFTERDOT: LR2_NUM.TOTAL_RATE_AFTERDOT as typeof LR2_NUM.TOTAL_RATE_AFTERDOT,
  /** prop.lua `target_score = 121`. */
  TARGET_SCORE: 121,
  /** prop.lua `target_score_rate = 122`. */
  TARGET_SCORE_RATE: 122,
  /** prop.lua `target_score_rate_afterdot = 123`. */
  TARGET_SCORE_RATE_AFTERDOT: 123,
  /** prop.lua `groovegauge_afterdot = 407`. */
  GROOVEGAUGE_AFTERDOT: 407,
  /** prop.lua `early_perfect = 410`. */
  EARLY_PERFECT: 410,
  /** prop.lua `late_perfect = 411`. */
  LATE_PERFECT: 411,
  /** prop.lua `early_great = 412`. */
  EARLY_GREAT: 412,
  /** prop.lua `late_great = 413`. */
  LATE_GREAT: 413,
  /** prop.lua `early_good = 414`. */
  EARLY_GOOD: 414,
  /** prop.lua `late_good = 415`. */
  LATE_GOOD: 415,
  /** prop.lua `early_bad = 416`. */
  EARLY_BAD: 416,
  /** prop.lua `late_bad = 417`. */
  LATE_BAD: 417,
  /** prop.lua `early_poor = 418`. */
  EARLY_POOR: 418,
  /** prop.lua `late_poor = 419`. */
  LATE_POOR: 419,
  /** prop.lua `miss = 420` — empty-press POOR count (engine treats miss == poor). */
  MISS: 420,
  /** prop.lua `early_miss = 421`. */
  EARLY_MISS: 421,
  /** prop.lua `late_miss = 422`. */
  LATE_MISS: 422,
  /** prop.lua `totalearly = 423` — running fast tally. */
  TOTALEARLY: 423,
  /** prop.lua `totallate = 424` — running slow tally. */
  TOTALLATE: 424,
  /** prop.lua `combobreak = 425` — combo-break count = bad + poor. */
  COMBOBREAK: 425,
  /** prop.lua `poor_plus_miss = 426`. */
  POOR_PLUS_MISS: 426,
  /** prop.lua `bad_plus_poor_plus_miss = 427`. */
  BAD_PLUS_POOR_PLUS_MISS: 427,
  /**
   * prop.lua `judge_duration1 = 525` — SIGNED milliseconds offset of the most recent
   * judgment on the 1P plate, a missed POOR (late) and an empty POOR (its press) included.
   * Positive = early (fast), negative = late (slow). Backed by upstream's
   * `JudgeManager.getRecentJudgeTiming(0)` which is `judgefast[0]` in microseconds /
   * 1000 (= ms with sign).
   *
   * Despite the upstream name "duration", this is NOT a fade-out timer (ms elapsed since
   * the judgement). It's a hit-quality readout — beatoraja's default `play5.json` declares
   * `judgems-1pp` with `divx:12, divy:2` so positive offsets render from row 0 and
   * negative offsets from row 1 (the digit strip carries `+/-` signs alongside 0-9).
   * Returns 0 before the first judgement.
   *
   * Refs 526 and 527 are the same readout for the second and third judge plates.
   */
  JUDGE_1P_OFFSET_MS: 525,
  /**
   * Community-extended `total = 368` — the chart's `#TOTAL` header value (gauge total per
   * BMS spec). Not in beatoraja's stock public prop.lua but ModernChic / GdbG_Skin both
   * surface it through `value[]` ref 368. Sourced from `chart.metadata.total`.
   */
  BMS_TOTAL: 368,
  /** `judgerank = 400`: the chart's judge rank, in beatoraja's percent. */
  JUDGERANK: 400,
  /** SkinProperty `NUMBER_FOLDER_TOTALSONGS = 300`: the charts in the focused folder bar (select screen). */
  FOLDER_TOTALSONGS: 300,
  /** SkinProperty `NUMBER_TOTALNOTE_NORMAL = 350`: the focused chart's key taps. */
  TOTALNOTE_NORMAL: 350,
  /** SkinProperty `NUMBER_TOTALNOTE_LN = 351`: the focused chart's long notes on the keys. */
  TOTALNOTE_LN: 351,
  /** SkinProperty `NUMBER_TOTALNOTE_SCRATCH = 352`: the focused chart's scratch taps. */
  TOTALNOTE_SCRATCH: 352,
  /** SkinProperty `NUMBER_TOTALNOTE_BSS = 353`: the focused chart's long scratches. */
  TOTALNOTE_BSS: 353,
  /** SkinProperty `NUMBER_DENSITY_PEAK = 360` / `_AFTERDOT = 361`: the busiest second's notes. */
  DENSITY_PEAK: 360,
  DENSITY_PEAK_AFTERDOT: 361,
  /** SkinProperty `NUMBER_DENSITY_END = 362` / `_AFTERDOT = 363`: the notes of the second with the last note. */
  DENSITY_END: 362,
  DENSITY_END_AFTERDOT: 363,
  /** SkinProperty `NUMBER_DENSITY_AVERAGE = 364` / `_AFTERDOT = 365`: notes per second over the chart. */
  DENSITY_AVERAGE: 364,
  DENSITY_AVERAGE_AFTERDOT: 365,
  /** SkinProperty `NUMBER_CLEAR = 370`: the focused chart's best clear lamp (0 NO PLAY … 10 MAX). */
  CLEAR: 370,
  /** SkinProperty `NUMBER_TARGET_CLEAR = 371`: on a result, the best clear lamp before the play. */
  TARGET_CLEAR: 371,
  /**
   * Result-scene timing-statistics block (374-377). GdbG_Skin's result authors
   * `Avg X ms` / `Stdev X ms` text labels backed by these refs. ModernChic surfaces them on
   * its impression panel.
   *
   * The split between integer (`AVERAGE_TIMING`) and the post-decimal helper
   * (`AVERAGE_TIMING_AFTERDOT`) lets skins compose `M.NN` displays from two digit strips.
   * The mean keeps beatoraja's sign: positive when the play was early on average.
   */
  AVERAGE_TIMING: 374,
  AVERAGE_TIMING_AFTERDOT: 375,
  STDDEV_TIMING: 376,
  STDDEV_TIMING_AFTERDOT: 377,

  // ─── ModernChic-extended duration / green-number variants (1312-1327) ────────────────────
  // The "white number" (= visual scroll time, ms-to-traverse) and "green number" (= BPM-
  // invariant equivalent) for every combination of:
  //   - LANECOVER {ON = current cover state, OFF = no cover (raw scroll)}
  //   - BPM source {current / MAINBPM / MINBPM / MAXBPM}
  // ModernChic's `Play/lua/sp/cover.lua` surfaces all 16 so the player can read both
  // "what's my current scroll speed" AND "what would it be without cover / at min BPM" from
  // the cover-adjustment panel. Beatoraja's stock prop.lua doesn't define these; they live
  // in ModernChic's own `mainnumber.lua` extension.
  DURATION_LANECOVER_ON: 1312,
  DURATION_GREEN_LANECOVER_ON: 1313,
  DURATION_LANECOVER_OFF: 1314,
  DURATION_GREEN_LANECOVER_OFF: 1315,
  MAINBPM_DURATION_LANECOVER_ON: 1316,
  MAINBPM_DURATION_GREEN_LANECOVER_ON: 1317,
  MAINBPM_DURATION_LANECOVER_OFF: 1318,
  MAINBPM_DURATION_GREEN_LANECOVER_OFF: 1319,
  MINBPM_DURATION_LANECOVER_ON: 1320,
  MINBPM_DURATION_GREEN_LANECOVER_ON: 1321,
  MINBPM_DURATION_LANECOVER_OFF: 1322,
  MINBPM_DURATION_GREEN_LANECOVER_OFF: 1323,
  MAXBPM_DURATION_LANECOVER_ON: 1324,
  MAXBPM_DURATION_GREEN_LANECOVER_ON: 1325,
  MAXBPM_DURATION_LANECOVER_OFF: 1326,
  MAXBPM_DURATION_GREEN_LANECOVER_OFF: 1327,

  // ─── Time-based readouts (160-165, 1163-1164) ─────────────────────────────────────────────────
  /** prop.lua `nowbpm = 160` — current BPM (best effort: chart's canonical BPM). */
  NOWBPM: LR2_NUM.BPM as typeof LR2_NUM.BPM,
  /** prop.lua `playtime_minute = 161`. */
  PLAYTIME_MINUTE: LR2_NUM.PLAY_MINUTE as typeof LR2_NUM.PLAY_MINUTE,
  /** prop.lua `playtime_second = 162`. */
  PLAYTIME_SECOND: LR2_NUM.PLAY_SECOND as typeof LR2_NUM.PLAY_SECOND,
  /** prop.lua `timeleft_minute = 163`. */
  TIMELEFT_MINUTE: LR2_NUM.REMAINING_MINUTE as typeof LR2_NUM.REMAINING_MINUTE,
  /** prop.lua `timeleft_second = 164`. */
  TIMELEFT_SECOND: LR2_NUM.REMAINING_SECOND as typeof LR2_NUM.REMAINING_SECOND,
  /** prop.lua `loading_progress = 165` — 0..100. */
  LOADING_PROGRESS: LR2_NUM.LOADING_PROGRESS as typeof LR2_NUM.LOADING_PROGRESS,
  /** prop.lua `songlength_minute = 1163`. */
  SONGLENGTH_MINUTE: 1163,
  /** prop.lua `songlength_second = 1164`. */
  SONGLENGTH_SECOND: 1164,
} as const;

export const BEATORAJA_TEXT = {
  /** prop.lua `rival = 1`: during and after a play, the name of the score it runs against. */
  RIVAL: LR2_TEXT.RIVAL as typeof LR2_TEXT.RIVAL,
  /** prop.lua `player = 2`: the player's name. */
  PLAYER: LR2_TEXT.PLAYER as typeof LR2_TEXT.PLAYER,
  /** prop.lua `target = 3`: the target's name. */
  TARGET: 3,
  /** prop.lua `title = 10`. */
  TITLE: LR2_TEXT.TITLE as typeof LR2_TEXT.TITLE,
  /** prop.lua `subtitle = 11`. */
  SUBTITLE: LR2_TEXT.SUBTITLE as typeof LR2_TEXT.SUBTITLE,
  /** prop.lua `fulltitle = 12` (`title` + `" "` + `subtitle`). */
  FULLTITLE: LR2_TEXT.FULL_TITLE as typeof LR2_TEXT.FULL_TITLE,
  /** prop.lua `genre = 13`. */
  GENRE: LR2_TEXT.GENRE as typeof LR2_TEXT.GENRE,
  /** prop.lua `artist = 14`. */
  ARTIST: LR2_TEXT.ARTIST as typeof LR2_TEXT.ARTIST,
  /** prop.lua `subartist = 15`. */
  SUBARTIST: LR2_TEXT.SUBARTIST as typeof LR2_TEXT.SUBARTIST,
  /**
   * prop.lua `fullartist = 16` (`artist` + `" "` + `subartist`): beatoraja's own meaning of the number, where LR2 draws
   * the chart's tag (`LR2_TEXT.TAG`).
   */
  FULLARTIST: 16,
  /**
   * SkinProperty `STRING_COURSE1_TITLE = 150`: the title of course stage 1. Stages 2-10 follow at 151-159
   * (`STRING_COURSE10_TITLE = 159`), on the select screen for the focused course and elsewhere for the running one.
   */
  COURSE1_TITLE: LR2_TEXT.COURSE_STAGE1_TITLE as typeof LR2_TEXT.COURSE_STAGE1_TITLE,
  /** SkinProperty `STRING_COURSE10_TITLE = 159`: the last course stage title slot. */
  COURSE10_TITLE: 159,
  /** prop.lua `searchword = 30`. The select scene's current search query. */
  SEARCHWORD: LR2_TEXT.SEARCH_WORD as typeof LR2_TEXT.SEARCH_WORD,
  /** prop.lua `skin_name = 50`. The mounted skin's `header.name`. */
  SKIN_NAME: LR2_TEXT.SKIN_NAME as typeof LR2_TEXT.SKIN_NAME,
  /** prop.lua `skin_author = 51`. The mounted skin's `header.author`. */
  SKIN_AUTHOR: LR2_TEXT.SKIN_AUTHOR as typeof LR2_TEXT.SKIN_AUTHOR,
  /** `StringPropertyFactory` `mode` (60), `sort` (61) and `difficulty` (62): the filters and sort of the song list. */
  MODE: 60,
  SORT: 61,
  DIFFICULTY: 62,
  /** SkinProperty `STRING_NOTE_VISIBILITY_1P = 84` / `_2P = 85`: each side's HIDDEN / SUDDEN mode. */
  NOTE_VISIBILITY_1P: 84,
  NOTE_VISIBILITY_2P: 85,
  /** `chartreplication = 86`: how a rival's chart options are copied, which Be-Music does not offer. */
  CHART_REPLICATION: 86,
  /** `targetnamep10` … `targetnamep1` (200-209): the targets before the one set, nearest last. */
  TARGET_NAME_PREVIOUS: 200,
  /** `targetnamen1` … `targetnamen10` (210-219): the targets after the one set. */
  TARGET_NAME_NEXT: 210,
  /** `version = 1010`: the player's name and version. */
  VERSION: 1010,
  /** `primary_scoring_rule` (1011), `display_` (1012) and `configured_primary_scoring_rule` (1013): a judge ruleset. */
  PRIMARY_SCORING_RULE: 1011,
  DISPLAY_SCORING_RULE: 1012,
  CONFIGURED_PRIMARY_SCORING_RULE: 1013,
  /** `scoring_rule` (1014) and `primary_scoring_details` (1015): what a result was scored under. */
  SCORING_RULE: 1014,
  PRIMARY_SCORING_DETAILS: 1015,
  /** `irname` (1020) and `irUserName` (1021): the internet ranking and the player's name on it. */
  IR_NAME: 1020,
  IR_USER_NAME: 1021,
  /** SkinProperty `STRING_SONG_HASH_MD5 = 1030` / `_SHA256 = 1031`: the chart file's hashes. */
  SONG_HASH_MD5: 1030,
  SONG_HASH_SHA256: 1031,
  /** prop.lua `directory = 1000`. The current song's parent directory label. */
  DIRECTORY: 1000,
  /** prop.lua `tablename = 1001`. Difficulty-table name (e.g. `"★1"`) for table / dan-grade play. */
  TABLE_NAME: 1001,
  /** prop.lua `tablelevel = 1002`. Difficulty-table level value (e.g. `"1"`). */
  TABLE_LEVEL: 1002,
  /** prop.lua `tablefull = 1003`. `TABLE_NAME` + `" "` + `TABLE_LEVEL` joined. */
  TABLE_FULL: 1003,
} as const;

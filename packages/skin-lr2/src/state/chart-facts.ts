import type { LR2RecordSlot, PlayerTotals } from '@be-music/player-engine/records';
import { compareClearLamps, type ClearLamp } from '@be-music/player-engine/ruleset';
import {
  resolveLibraryChartDifficultyValue,
  resolveLibraryChartKeyMode,
  type ChartRankingState,
  type KeyMode,
  type LibraryChart,
} from '@be-music/player-scene-model';
import { LR2_BARGRAPH, LR2_BAR_LAMP_KINDS, LR2_NUM, LR2_OP } from '../ids/index.ts';
import { lr2PlayLevel, resolveLR2DifficultyOp, resolveLR2KeyModeOp } from './chart.ts';
import { resolveLR2BarLamp, resolveLR2LampOp } from './records.ts';
import { isLR2HostNumber } from './scene-state.ts';
import { lr2Percent, lr2RankIndex, lr2Ratio, lr2ScoreNumber, resolveLR2ScoreBargraph } from './score.ts';

/**
 * A best record as LR2's skins read it; the engine's `BestRecord` fits. Where a field is missing its numbers and graphs
 * read 0, as LR2 draws them for a chart never played.
 */
export interface LR2BestRecord {
  /** The best clear lamp (ops 100-105). */
  readonly lamp?: ClearLamp;
  /** The best EX score (numbers 71 / 73 / 95, graph 47, ops 110-117). */
  readonly exScore?: number;
  /** The best max combo (number 75, graph 45). */
  readonly maxCombo?: number;
  /** The fewest BAD + POOR, the empty POORs and the notes never reached among them (number 76). */
  readonly missCount?: number;
  /** How many times the chart was played (number 77). */
  readonly playCount?: number;
  /** How many of the plays cleared (number 78) and how many failed (79). */
  readonly clearCount?: number;
  readonly failCount?: number;
  /** The money score of the best EX score, out of 200000 (number 70, graph 46), for a host that keeps it. */
  readonly score?: number;
  /** The judgments of the best EX score (numbers 80-89, graphs 40-44), for a host that keeps them. */
  readonly judgments?: {
    readonly perfect: number;
    readonly great: number;
    readonly good: number;
    readonly bad: number;
    readonly poor: number;
    /** The empty POORs, where `poor` leaves them out: LR2 counts them into its POOR. */
    readonly emptyPoor?: number;
  };
  /** The options the chart was cleared with (`resolveLR2ClearOptions`): bit n lights op 118 + n. */
  readonly lr2ClearOptions?: number;
}

/** A rival's record on a chart (numbers 95 and 270-289, ops 624 / 625 and 640-657). */
export interface LR2Rival {
  /** The rival's name (text 1 where no target takes it). */
  readonly name?: string;
  readonly exScore: number;
  readonly lamp: ClearLamp;
}

/** A chart of the selected chart's folder, with the player's lamp on it (`NO_PLAY` when absent). */
export interface LR2FolderChart {
  readonly chart: LibraryChart;
  readonly lamp?: ClearLamp;
}

/** The chart's internet ranking (numbers 92-94, 179-182, 200, 218-220 and 293; ops 50 / 51, 334, 600-607 and 610-616). */
export interface LR2Ranking {
  /** How the reading of it stands (`loaded` when absent). */
  readonly state?: ChartRankingState;
  readonly players?: number;
  readonly clearedPlayers?: number;
  /** How many of the players have a FULL COMBO or better. */
  readonly fullComboPlayers?: number;
  /** The player's place, from 1; absent without a score on it. */
  readonly myRank?: number;
  /** The player's place before the play, on a result. */
  readonly previousRank?: number;
}

/**
 * What an LR2 skin reads of the selected chart beside the chart itself. LR2 keeps the bar chosen on select chosen
 * through decide, play and result and answers the same ids from it on each, so every screen takes these.
 */
export interface LR2ChartFacts {
  /** The player's best record on the chart (or on the course bar). */
  readonly record?: LR2BestRecord;
  /**
   * The records of the plays LR2 keeps a lamp of their own for (D-BATTLE, SP TO DP, EXTRA MODE). LR2 counts their plays
   * with the chart's (77-79) and lights ops 143-145 once one cleared above EASY.
   */
  readonly separateLamps?: Readonly<Partial<Record<LR2RecordSlot, LR2BestRecord>>>;
  /** The rival's record on the chart. Without one LR2 reads 0 for each of its numbers. */
  readonly rival?: LR2Rival;
  /**
   * The charts of the chart's folder, of any key mode; those of the chart's own key mode light ops 70-79 and 500-565
   * and draw numbers 45-49 and graphs 5-9. The array is read once: pass a new one when a chart or a lamp of it changes.
   * Without it the folder holds the chart alone.
   */
  readonly siblings?: readonly LR2FolderChart[];
  /** The chart's internet ranking; no internet ranking when absent. */
  readonly ranking?: LR2Ranking;
  /** The chart's lowest and highest BPM over its tempo map (numbers 90 / 91 and 290 / 291). */
  readonly bpmRange?: { readonly min: number; readonly max: number };
  /** Whether the chart's folder has a text (readme) file (ops 174 / 175). */
  readonly readme?: boolean;
  /** Whether the player has a replay of the chart (ops 196 / 197). */
  readonly replayExists?: boolean;
  /** What the player has played over every chart (numbers 30-39). */
  readonly playerTotals?: PlayerTotals;
  /** The notes of a course bar's stages, which its record's rates (73, 85-89, graphs 40-47) are over; 0 when absent. */
  readonly courseNotes?: number;
}

/** The charts of a folder by difficulty (0 BEGINNER … 4 INSANE), as LR2 lists them beside each song. */
interface FolderDifficulties {
  /** The level of each, -1 for a difficulty the folder does not have. */
  readonly levels: readonly number[];
  /** The bar lamp of each (0 NO PLAY … 5 FULL COMBO), -1 for a difficulty the folder does not have. */
  readonly lamps: readonly number[];
  /** How many charts of each the folder has. */
  readonly counts: readonly number[];
}

const NO_FOLDER: FolderDifficulties = {
  levels: [-1, -1, -1, -1, -1],
  lamps: [-1, -1, -1, -1, -1],
  counts: [0, 0, 0, 0, 0],
};

function barLampIndex(lamp: ClearLamp | undefined): number {
  return LR2_BAR_LAMP_KINDS.indexOf(resolveLR2BarLamp(lamp));
}

/** `folder` with the chart itself listed for its own difficulty. */
function withOwnChart(
  folder: FolderDifficulties,
  chart: LibraryChart,
  lamp: ClearLamp | undefined,
): FolderDifficulties {
  const index = (resolveLibraryChartDifficultyValue(chart) ?? 0) - 1;
  if (index < 0 || index > 4) return folder;
  const levels = [...folder.levels];
  const lamps = [...folder.lamps];
  const counts = [...folder.counts];
  levels[index] = lr2PlayLevel(chart) ?? 0;
  lamps[index] = barLampIndex(lamp);
  counts[index] = Math.max(1, counts[index]!);
  return { levels, lamps, counts };
}

function listFolder(charts: readonly LR2FolderChart[]): FolderDifficulties {
  const levels = [...NO_FOLDER.levels];
  const lamps = [...NO_FOLDER.lamps];
  const counts = [...NO_FOLDER.counts];
  for (const { chart, lamp } of charts) {
    const index = (resolveLibraryChartDifficultyValue(chart) ?? 0) - 1;
    if (index < 0 || index > 4) continue;
    levels[index] = lr2PlayLevel(chart) ?? 0;
    lamps[index] = barLampIndex(lamp);
    counts[index]! += 1;
  }
  return { levels, lamps, counts };
}

const FOLDERS = new WeakMap<readonly LR2FolderChart[], Map<KeyMode, FolderDifficulties>>();

/**
 * The difficulties beside a chart: the charts of its folder and key mode (LR2 lists them per folder and key mode).
 * Where the folder has several of one difficulty the last listed counts, but the chart itself for its own.
 */
function folderDifficulties(chart: LibraryChart, facts: LR2ChartFacts): FolderDifficulties {
  const lamp = facts.record?.lamp;
  const siblings = facts.siblings;
  if (siblings === undefined || siblings.length === 0) return withOwnChart(NO_FOLDER, chart, lamp);
  const keyMode = resolveLibraryChartKeyMode(chart);
  let byKeyMode = FOLDERS.get(siblings);
  if (byKeyMode === undefined) FOLDERS.set(siblings, (byKeyMode = new Map()));
  let folder = byKeyMode.get(keyMode);
  if (folder === undefined) {
    folder = listFolder(siblings.filter((sibling) => resolveLibraryChartKeyMode(sibling.chart) === keyMode));
    byKeyMode.set(keyMode, folder);
  }
  return withOwnChart(folder, chart, lamp);
}

/** The most a level graph and the level ops hold for a key mode: 9 for 5 / 10 KEYS, 12 for 7 / 14 KEYS, 42 for 9 KEYS. */
function levelLimit(keyModeOp: number): number {
  if (keyModeOp === LR2_OP.KEYS_9) return 42;
  return keyModeOp === LR2_OP.KEYS_5 || keyModeOp === LR2_OP.KEYS_10 ? 9 : 12;
}

/** The notes of a chart as its list entry knows them; `undefined` before they are counted. */
export function lr2ChartNotes(chart: LibraryChart): number | undefined {
  return chart.catalogStats === undefined ? chart.totalNotes : chart.catalogStats.noteCount;
}

/** The notes of the selected bar: the chart's, or the course's where the bar is not a chart. */
function barNotes(chart: LibraryChart | undefined, facts: LR2ChartFacts): number {
  return (chart !== undefined ? lr2ChartNotes(chart) : facts.courseNotes) ?? 0;
}

/** Whether LR2 has a play to report on the record: any lamp above NO PLAY. */
function isPlayed(record: LR2BestRecord | undefined): boolean {
  return record?.lamp !== undefined && record.lamp !== 'NO_PLAY';
}

/** Adds the op of the rank held by the best record (110 AAA … 117 F): none without a play or a known EX score. */
function addBestRankOp(ops: Set<number>, chart: LibraryChart, record: LR2BestRecord | undefined): void {
  if (!isPlayed(record) || record?.exScore === undefined) return;
  const rank = lr2RankIndex(record.exScore, lr2ChartNotes(chart) ?? 0);
  if (rank !== undefined) ops.add(LR2_OP.BEST_RANK_AAA + rank);
}

/** LR2's op for a ranking that is not loaded. LR2 names `BUSY` and `BANNED` too, which Be-Music's never is. */
const RANKING_STATE_OPS: Readonly<Record<Exclude<ChartRankingState, 'offline' | 'loaded'>, number>> = {
  none: LR2_OP.IR_NONE,
  waiting: LR2_OP.IR_WAITING,
  loading: LR2_OP.IR_ACCESSING,
  failed: LR2_OP.IR_FAILED,
};

/** The ranking when one is read or being read: `undefined` offline. */
function onlineRanking({ ranking }: LR2ChartFacts): LR2Ranking | undefined {
  return ranking?.state === 'offline' ? undefined : ranking;
}

/**
 * Adds the ops of the internet ranking (OpenLR2 `GetOptionFlag_dst` 50 / 51, 600-608 and 610-616): OFFLINE and nothing
 * loaded without one, else ONLINE with how the reading of it stands and how many players it has.
 */
function addRankingOps(ops: Set<number>, ranking: LR2Ranking | undefined): void {
  if (ranking === undefined) {
    ops.add(LR2_OP.OFFLINE).add(LR2_OP.IR_NONE).add(LR2_OP.RANKING_EMPTY);
    return;
  }
  const { state = 'loaded', players = 0 } = ranking;
  const stateOp =
    state === 'loaded' || state === 'offline'
      ? players > 0
        ? LR2_OP.IR_LOADED
        : LR2_OP.IR_NO_PLAYERS
      : RANKING_STATE_OPS[state];
  ops.add(LR2_OP.ONLINE).add(stateOp);
  if (players <= 0) ops.add(LR2_OP.RANKING_EMPTY);
  for (let over = 0; over < Math.min(6, players); over += 1) ops.add(LR2_OP.RANKING_OVER_0 + over);
}

/**
 * Whether the play moved the player up the internet ranking (op 334, OpenLR2 `GetOptionFlag_dst`): a lower place than
 * before the play, or none where there was one.
 */
export function isLR2RankingPlaceImproved(ranking: LR2Ranking | undefined): boolean {
  if (ranking === undefined || ranking.state === 'offline') return false;
  const { myRank = 0, previousRank = 0 } = ranking;
  return myRank === 0 ? previousRank > 0 : myRank < previousRank;
}

/** The bits LR2 keeps of a clear in one of its separate lamps, beside the options of the ordinary clears. */
const SEPARATE_LAMP_BITS: readonly (readonly [LR2RecordSlot, number])[] = [
  ['extra', LR2_OP.CLEARED_EXTRA_MODE - LR2_OP.CLEARED_GROOVE],
  ['d-battle', LR2_OP.CLEARED_DOUBLE_BATTLE - LR2_OP.CLEARED_GROOVE],
  ['sp-to-dp', LR2_OP.CLEARED_SP_TO_DP - LR2_OP.CLEARED_GROOVE],
];

/**
 * The record LR2 has on the bar: the chart's, with the plays of the separate lamps counted in and their options lit
 * (OpenLR2 `SaveResult`: a D-BATTLE, SP TO DP or EXTRA MODE play adds to the chart's play, clear and fail counts and,
 * cleared above EASY, sets its bit). Their lamps and scores stay out of it.
 */
function barRecord({ record, separateLamps }: LR2ChartFacts): LR2BestRecord | undefined {
  if (separateLamps === undefined) return record;
  let playCount = record?.playCount ?? 0;
  let clearCount = record?.clearCount ?? 0;
  let failCount = record?.failCount ?? 0;
  let lr2ClearOptions = record?.lr2ClearOptions ?? 0;
  for (const [slot, bit] of SEPARATE_LAMP_BITS) {
    const separate = separateLamps[slot];
    if (separate === undefined) continue;
    playCount += separate.playCount ?? 0;
    clearCount += separate.clearCount ?? 0;
    failCount += separate.failCount ?? 0;
    if (compareClearLamps(separate.lamp ?? 'NO_PLAY', 'EASY') > 0) lr2ClearOptions |= 1 << bit;
  }
  return { ...record, playCount, clearCount, failCount, lr2ClearOptions };
}

/** Adds the ops of the options the bar was cleared with (118-145), one for each bit LR2 keeps. */
function addClearOptionOps(ops: Set<number>, record: LR2BestRecord | undefined): void {
  const options = record?.lr2ClearOptions ?? 0;
  if (options === 0) return;
  for (let op: number = LR2_OP.CLEARED_GROOVE; op <= LR2_OP.CLEARED_SP_TO_DP; op += 1)
    if ((options & (1 << (op - LR2_OP.CLEARED_GROOVE))) !== 0) ops.add(op);
}

/** Adds the ops of the rival's record (624 / 625, 640-645 and 650-657): the lamp and rank only on a chart. */
function addRivalOps(ops: Set<number>, chart: LibraryChart | undefined, rival: LR2Rival | undefined): void {
  ops.add(rival !== undefined && rival.exScore > 0 ? LR2_OP.RIVAL_SCORE_SHOWN : LR2_OP.RIVAL_SCORE_NONE);
  if (chart === undefined) return;
  ops.add(LR2_OP.RIVAL_LAMP_NO_PLAY + barLampIndex(rival?.lamp));
  if (rival !== undefined && rival.lamp !== 'NO_PLAY') {
    const rank = lr2RankIndex(rival.exScore, lr2ChartNotes(chart) ?? 0);
    if (rank !== undefined) ops.add(LR2_OP.RIVAL_RANK_AAA + rank);
  }
}

/** Adds the ops of the level and of the folder's charts (70-79, 185 / 186 and 500-565). */
function addLevelOps(ops: Set<number>, chart: LibraryChart, facts: LR2ChartFacts): void {
  const { levels, lamps, counts } = folderDifficulties(chart, facts);
  const limit = levelLimit(resolveLR2KeyModeOp(chart));
  ops.add((lr2PlayLevel(chart) ?? 0) <= limit ? LR2_OP.LEVEL_WITHIN : LR2_OP.LEVEL_OVER);
  for (let index = 0; index < 5; index += 1) {
    const level = levels[index]!;
    // A difficulty the folder does not have holds level -1, which is within the limit.
    ops.add((level <= limit ? LR2_OP.LEVEL_WITHIN_BEGINNER : LR2_OP.LEVEL_OVER_BEGINNER) + index);
    ops.add((level === -1 ? LR2_OP.FOLDER_NO_BEGINNER : LR2_OP.FOLDER_HAS_BEGINNER) + index);
    if (counts[index] === 1) ops.add(LR2_OP.FOLDER_ONE_BEGINNER + index);
    else if (counts[index]! > 1) ops.add(LR2_OP.FOLDER_SEVERAL_BEGINNER + index);
    if (lamps[index]! >= 0) ops.add(LR2_OP.FOLDER_DIFFICULTY_LAMP + index * 10 + lamps[index]!);
  }
}

/**
 * Adds the ops LR2 reads off the selected bar on every screen beside its key mode, features and images: the lamp and rank of
 * the best record (100-117) and the options it was cleared with (118-145), the difficulty (150-155), the level against its limit (70-79, 185 / 186), the folder's
 * charts (500-565), the readme and the replay (174 / 175, 196 / 197), the internet ranking (50 / 51, 600-616), and the
 * ranking list and ghost battle, which Be-Music does not have (620, 622), and the rival (624-657). Without a chart, a
 * bar that is not one: no difficulty, no level and no lamp (LR2 lights 100-105 for a chart or a course only).
 */
export function addLR2ChartFactOps(ops: Set<number>, chart: LibraryChart | undefined, facts: LR2ChartFacts): void {
  ops.add(facts.readme === true ? LR2_OP.HAS_TEXT : LR2_OP.NO_TEXT);
  ops.add(facts.replayExists === true ? LR2_OP.HAS_REPLAY : LR2_OP.NO_REPLAY);
  addRankingOps(ops, onlineRanking(facts));
  addClearOptionOps(ops, barRecord(facts));
  ops.add(LR2_OP.RANKING_HIDDEN).add(LR2_OP.GHOST_BATTLE_OFF);
  addRivalOps(ops, chart, facts.rival);
  if (chart === undefined) {
    ops.add(LR2_OP.DIFFICULTY_UNDEFINED);
    return;
  }
  ops.add(resolveLR2LampOp(facts.record?.lamp));
  addBestRankOp(ops, chart, facts.record);
  ops.add(resolveLR2DifficultyOp(resolveLibraryChartDifficultyValue(chart)));
  addLevelOps(ops, chart, facts);
}

/** The numbers of the best record (70-89) and of the rival's (270-289), which LR2 keeps in one layout 200 apart. */
function recordNumber(
  num: number,
  record: LR2BestRecord | undefined,
  notes: number,
  keyModeOp: number | undefined,
): number | undefined {
  const judgments = record?.judgments;
  const poor = (judgments?.poor ?? 0) + (judgments?.emptyPoor ?? 0);
  switch (num) {
    case LR2_NUM.BEST_SCORE:
      return lr2ScoreNumber(record?.score ?? 0, keyModeOp);
    case LR2_NUM.BEST_EXSCORE:
      return record?.exScore ?? 0;
    case LR2_NUM.EXSCORE_MAX:
      return notes * 2;
    case LR2_NUM.BEST_RATE:
      return lr2Percent(record?.exScore ?? 0, notes * 2);
    case LR2_NUM.TOTAL_NOTES:
      return notes;
    case LR2_NUM.BEST_MAX_COMBO:
      return record?.maxCombo ?? 0;
    case LR2_NUM.BEST_MIN_BP:
      return record?.missCount ?? 0;
    case LR2_NUM.PLAY_COUNT:
      return record?.playCount ?? 0;
    case LR2_NUM.CLEAR_COUNT:
      return record?.clearCount ?? 0;
    // LR2 draws the plays less the clears; a record from before the counts were kept knows neither.
    case LR2_NUM.FAIL_COUNT:
      return record?.failCount ?? 0;
    case LR2_NUM.BEST_PERFECT:
      return judgments?.perfect ?? 0;
    case LR2_NUM.BEST_GREAT:
      return judgments?.great ?? 0;
    case LR2_NUM.BEST_GOOD:
      return judgments?.good ?? 0;
    case LR2_NUM.BEST_BAD:
      return judgments?.bad ?? 0;
    case LR2_NUM.BEST_POOR:
      return poor;
    case LR2_NUM.BEST_PERFECT_RATE:
      return lr2Percent(judgments?.perfect ?? 0, notes);
    case LR2_NUM.BEST_GREAT_RATE:
      return lr2Percent(judgments?.great ?? 0, notes);
    case LR2_NUM.BEST_GOOD_RATE:
      return lr2Percent(judgments?.good ?? 0, notes);
    case LR2_NUM.BEST_BAD_RATE:
      return lr2Percent(judgments?.bad ?? 0, notes);
    case LR2_NUM.BEST_POOR_RATE:
      return lr2Percent(poor, notes);
    default:
      return undefined;
  }
}

/**
 * The player's totals (numbers 30-39, OpenLR2 `playerstat`): the plays, the clears and fails, the judgments, the empty
 * POORs among the POORs, and the combo carried from play to play with its longest run.
 */
function totalsNumber(num: number, totals: PlayerTotals | undefined): number | undefined {
  switch (num) {
    case LR2_NUM.TOTAL_PLAY_COUNT:
      return totals?.plays ?? 0;
    case LR2_NUM.TOTAL_CLEAR_COUNT:
      return totals?.clears ?? 0;
    case LR2_NUM.TOTAL_FAIL_COUNT:
      return totals?.fails ?? 0;
    case LR2_NUM.TOTAL_PERFECT:
      return totals?.judgments.perfect ?? 0;
    case LR2_NUM.TOTAL_GREAT:
      return totals?.judgments.great ?? 0;
    case LR2_NUM.TOTAL_GOOD:
      return totals?.judgments.good ?? 0;
    case LR2_NUM.TOTAL_BAD:
      return totals?.judgments.bad ?? 0;
    case LR2_NUM.TOTAL_POOR:
      return totals === undefined ? 0 : totals.judgments.poor + totals.judgments.emptyPoor;
    case LR2_NUM.RUNNING_COMBO:
      return totals?.combo ?? 0;
    case LR2_NUM.RUNNING_COMBO_MAX:
      return totals?.maxCombo ?? 0;
    default:
      return undefined;
  }
}

const RIVAL_NUMBER_OFFSET = LR2_NUM.RIVAL_SCORE - LR2_NUM.BEST_SCORE;

/** A chart's highest or lowest BPM as LR2 draws it, -1 when it is not known. A `#DISPLAYBPM` takes both over. */
function bpmNumber(end: 'min' | 'max', chart: LibraryChart | undefined, facts: LR2ChartFacts): number {
  if (chart === undefined) return -1;
  const displayBPM = Number(chart.chart.bms.displayBPM);
  if (Number.isFinite(displayBPM) && displayBPM > 0) return Math.round(displayBPM);
  const range = chart.catalogStats === undefined ? facts.bpmRange : chart.catalogStats.bpm;
  return range === undefined ? -1 : Math.round(range[end]);
}

const CATALOG_NOTE_NUMBERS: ReadonlySet<number> = new Set([LR2_NUM.EXSCORE_MAX, LR2_NUM.TOTAL_NOTES]);
const CATALOG_BPM_NUMBERS: ReadonlySet<number> = new Set([
  LR2_NUM.BPM,
  LR2_NUM.MAX_BPM,
  LR2_NUM.MIN_BPM,
  LR2_NUM.MAX_BPM_ALT,
  LR2_NUM.MIN_BPM_ALT,
]);

/**
 * Whether a number reads what the catalog leaves out of a chart it lists: its notes or its BPM. LR2 lists only charts
 * it has scanned, so it has no reading for one; Be-Music leaves the number undrawn instead of showing a wrong 0.
 */
export function isLR2CatalogGap(num: number, chart: LibraryChart | undefined): boolean {
  const stats = chart?.catalogStats;
  if (stats === undefined) return false;
  if (CATALOG_NOTE_NUMBERS.has(num)) return stats.noteCount === undefined;
  return CATALOG_BPM_NUMBERS.has(num) && stats.bpm === undefined && !(Number(chart?.chart.bms.displayBPM) > 0);
}

/**
 * The numbers LR2 reads off the player and the selected bar on every screen (OpenLR2 `SetObjectValue_Num`): the
 * player's totals (30-39), the level (42 / 96) and
 * the levels of the folder's difficulties (45-49, -1 for one it does not have), the best record (70-89), the BPM range
 * (90 / 91 and 290 / 291), the internet ranking (92-94, 179-182, 200, 218-220 and 293), and the rival (95, 270-289 and 292).
 * Without a chart the levels read 0 and -1 and the BPM -1. `undefined` for any other number.
 *
 * `EXSCORE_MAX` and `TOTAL_NOTES` read the chart's notes also without a record, where LR2 reads the ones it saved with
 * the last scan: the same number.
 */
export function resolveLR2ChartFactNumber(
  num: number,
  chart: LibraryChart | undefined,
  facts: LR2ChartFacts,
): number | undefined {
  const { rival } = facts;
  const ranking = onlineRanking(facts);
  const notes = barNotes(chart, facts);
  const keyModeOp = chart !== undefined ? resolveLR2KeyModeOp(chart) : undefined;
  if (num >= LR2_NUM.BEST_SCORE && num <= LR2_NUM.BEST_POOR_RATE) {
    return recordNumber(num, barRecord(facts), notes, keyModeOp);
  }
  if (num >= LR2_NUM.RIVAL_SCORE && num <= LR2_NUM.RIVAL_POOR_RATE) {
    return recordNumber(num - RIVAL_NUMBER_OFFSET, rival, rival !== undefined ? notes : 0, keyModeOp);
  }
  const total = totalsNumber(num, facts.playerTotals);
  if (total !== undefined) return total;
  switch (num) {
    case LR2_NUM.PLAY_LEVEL:
    case LR2_NUM.PLAY_LEVEL_ALT:
      return (chart !== undefined ? lr2PlayLevel(chart) : undefined) ?? 0;
    case LR2_NUM.FOLDER_LEVEL_BEGINNER:
    case LR2_NUM.FOLDER_LEVEL_NORMAL:
    case LR2_NUM.FOLDER_LEVEL_HYPER:
    case LR2_NUM.FOLDER_LEVEL_ANOTHER:
    case LR2_NUM.FOLDER_LEVEL_INSANE:
      return chart === undefined ? -1 : folderDifficulties(chart, facts).levels[num - LR2_NUM.FOLDER_LEVEL_BEGINNER];
    case LR2_NUM.MAX_BPM:
    case LR2_NUM.MAX_BPM_ALT:
      return bpmNumber('max', chart, facts);
    case LR2_NUM.MIN_BPM:
    case LR2_NUM.MIN_BPM_ALT:
      return bpmNumber('min', chart, facts);
    case LR2_NUM.IR_RANK:
    case LR2_NUM.RESULT_IR_RANK:
      return ranking?.myRank ?? 0;
    case LR2_NUM.IR_PLAYERS:
    case LR2_NUM.RESULT_IR_PLAYERS:
    case LR2_NUM.IR_PLAYERS_ALT:
    case LR2_NUM.IR_PLAYERS_ALT_2:
      return ranking?.players ?? 0;
    case LR2_NUM.IR_CLEAR_RATE:
    case LR2_NUM.RESULT_IR_CLEAR_RATE:
      return lr2Percent(ranking?.clearedPlayers ?? 0, ranking?.players ?? 0);
    case LR2_NUM.IR_FULL_COMBO_COUNT:
      return ranking?.fullComboPlayers ?? 0;
    case LR2_NUM.IR_FULL_COMBO_RATE:
      return lr2Percent(ranking?.fullComboPlayers ?? 0, ranking?.players ?? 0);
    case LR2_NUM.RESULT_IR_RANK_BEFORE:
      return ranking?.previousRank ?? 0;
    // The whole seconds until the ranking is asked for: Be-Music asks within one.
    case LR2_NUM.IR_REFRESH_WAIT:
      return ranking?.state === 'waiting' ? 0 : -1;
    case LR2_NUM.RIVAL_EXSCORE_DIFF:
      return (facts.record?.exScore ?? 0) - (rival?.exScore ?? 0);
    case LR2_NUM.RIVAL_IR_RANK:
    case LR2_NUM.IR_LAST_UPDATE:
      return 0;
    default:
      return undefined;
  }
}

/**
 * The bar graphs LR2 fills from the selected bar on every screen (OpenLR2 `SetObjectValue_Bargraph`): the level over
 * the most its key mode shows (3), the levels of the folder's difficulties over the same (5-9) and the best record
 * (40-47). Without a chart each is empty. `undefined` for any other graph.
 */
export function resolveLR2ChartFactBargraph(
  type: number,
  chart: LibraryChart | undefined,
  facts: LR2ChartFacts,
): number | undefined {
  if (type >= LR2_BARGRAPH.BEST_PERFECT && type <= LR2_BARGRAPH.BEST_EXSCORE) {
    const { record } = facts;
    const none = { perfect: 0, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 };
    const { emptyPoor = 0, ...judgments } = record?.judgments ?? none;
    return resolveLR2ScoreBargraph(type, LR2_BARGRAPH.BEST_PERFECT, {
      ...judgments,
      poor: judgments.poor + emptyPoor,
      total: barNotes(chart, facts),
      maxCombo: record?.maxCombo ?? 0,
      score: record?.score ?? 0,
      exScore: record?.exScore ?? 0,
    });
  }
  const isFolderLevel = type >= LR2_BARGRAPH.FOLDER_LEVEL_BEGINNER && type <= LR2_BARGRAPH.FOLDER_LEVEL_INSANE;
  if (type !== LR2_BARGRAPH.PLAY_LEVEL && !isFolderLevel) return undefined;
  if (chart === undefined) return 0;
  const level = isFolderLevel
    ? folderDifficulties(chart, facts).levels[type - LR2_BARGRAPH.FOLDER_LEVEL_BEGINNER]!
    : (lr2PlayLevel(chart) ?? 0);
  return lr2Ratio(level, levelLimit(resolveLR2KeyModeOp(chart)));
}

const KNOWN_NUMBERS: ReadonlySet<number> = new Set(Object.values(LR2_NUM));

/**
 * What a number LR2 defines reads where nothing else answers it: 0, as LR2 draws a value it does not have (the
 * equalizer, the trial level), -1 for the level of a course stage there is none of (250-259), and nothing for the
 * clock and the frame rate, which only the host can pass. `undefined` for a number LR2 does not define, which stays
 * undrawn. `unanswered-ids.ts` lists the numbers each screen leaves to it.
 */
export function lr2UnansweredNumber(num: number): number | undefined {
  if (!KNOWN_NUMBERS.has(num) || isLR2HostNumber(num)) return undefined;
  return num >= LR2_NUM.COURSE_STAGE1_LEVEL && num <= LR2_NUM.COURSE_STAGE10_LEVEL ? -1 : 0;
}

import type { ClearLamp } from '@be-music/player-engine/ruleset';
import {
  resolveLibraryChartDifficultyValue,
  resolveLibraryChartKeyMode,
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
  /** The money score of the best EX score, out of 200000 (number 70, graph 46), for a host that keeps it. */
  readonly score?: number;
  /** The judgments of the best EX score (numbers 80-89, graphs 40-44), for a host that keeps them. */
  readonly judgments?: {
    readonly perfect: number;
    readonly great: number;
    readonly good: number;
    readonly bad: number;
    /** The empty POORs counted in, as LR2 counts them. */
    readonly poor: number;
  };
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

/** The chart's internet ranking (numbers 92-94, 179-181 and 200; ops 51, 602 / 603 and 611-616). */
export interface LR2Ranking {
  readonly players: number;
  readonly clearedPlayers: number;
  /** The player's place, from 1; absent without a score on it. */
  readonly myRank?: number;
}

/**
 * What an LR2 skin reads of the selected chart beside the chart itself. LR2 keeps the bar chosen on select chosen
 * through decide, play and result and answers the same ids from it on each, so every screen takes these.
 */
export interface LR2ChartFacts {
  /** The player's best record on the chart (or on the course bar). */
  readonly record?: LR2BestRecord;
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
  const own = { chart, ...(facts.record?.lamp !== undefined ? { lamp: facts.record.lamp } : {}) };
  const siblings = facts.siblings;
  if (siblings === undefined || siblings.length === 0) return listFolder([own]);
  const keyMode = resolveLibraryChartKeyMode(chart);
  let byKeyMode = FOLDERS.get(siblings);
  if (byKeyMode === undefined) FOLDERS.set(siblings, (byKeyMode = new Map()));
  let folder = byKeyMode.get(keyMode);
  if (folder === undefined) {
    folder = listFolder(siblings.filter((sibling) => resolveLibraryChartKeyMode(sibling.chart) === keyMode));
    byKeyMode.set(keyMode, folder);
  }
  const index = (resolveLibraryChartDifficultyValue(chart) ?? 0) - 1;
  if (index < 0 || index > 4) return folder;
  const levels = [...folder.levels];
  const lamps = [...folder.lamps];
  const counts = [...folder.counts];
  levels[index] = lr2PlayLevel(chart) ?? 0;
  lamps[index] = barLampIndex(own.lamp);
  counts[index] = Math.max(1, counts[index]!);
  return { levels, lamps, counts };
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

/** The op of the rank held by the best record (110 AAA … 117 F): none without a play or a known EX score. */
function bestRankOps(chart: LibraryChart, record: LR2BestRecord | undefined): number[] {
  if (!isPlayed(record) || record?.exScore === undefined) return [];
  const rank = lr2RankIndex(record.exScore, lr2ChartNotes(chart) ?? 0);
  return rank === undefined ? [] : [LR2_OP.BEST_RANK_AAA + rank];
}

/**
 * The ops of the internet ranking (OpenLR2 `GetOptionFlag_dst` 50 / 51, 600-608 and 610-616). Be-Music's ranking is
 * loaded or absent: ONLINE with a loaded ranking (or one without players), OFFLINE and nothing loaded without it.
 */
function rankingOps(ranking: LR2Ranking | undefined): number[] {
  if (ranking === undefined) return [LR2_OP.OFFLINE, LR2_OP.IR_NONE, LR2_OP.RANKING_EMPTY];
  if (ranking.players <= 0) return [LR2_OP.ONLINE, LR2_OP.IR_NO_PLAYERS, LR2_OP.RANKING_EMPTY];
  const ops: number[] = [LR2_OP.ONLINE, LR2_OP.IR_LOADED];
  for (let over = 0; over < Math.min(6, ranking.players); over += 1) ops.push(LR2_OP.RANKING_OVER_0 + over);
  return ops;
}

/** The ops of the rival's record (624 / 625, 640-645 and 650-657): the lamp and rank only on a chart. */
function rivalOps(chart: LibraryChart | undefined, rival: LR2Rival | undefined): number[] {
  const ops: number[] = [rival !== undefined && rival.exScore > 0 ? LR2_OP.RIVAL_SCORE_SHOWN : LR2_OP.RIVAL_SCORE_NONE];
  if (chart === undefined) return ops;
  ops.push(LR2_OP.RIVAL_LAMP_NO_PLAY + barLampIndex(rival?.lamp));
  if (rival !== undefined && rival.lamp !== 'NO_PLAY') {
    const rank = lr2RankIndex(rival.exScore, lr2ChartNotes(chart) ?? 0);
    if (rank !== undefined) ops.push(LR2_OP.RIVAL_RANK_AAA + rank);
  }
  return ops;
}

/** The ops of the level and of the folder's charts (70-79, 185 / 186 and 500-565). */
function levelOps(chart: LibraryChart, facts: LR2ChartFacts): number[] {
  const { levels, lamps, counts } = folderDifficulties(chart, facts);
  const limit = levelLimit(resolveLR2KeyModeOp(chart));
  const ops: number[] = [(lr2PlayLevel(chart) ?? 0) <= limit ? LR2_OP.LEVEL_WITHIN : LR2_OP.LEVEL_OVER];
  for (let index = 0; index < 5; index += 1) {
    const level = levels[index]!;
    // A difficulty the folder does not have holds level -1, which is within the limit.
    ops.push((level <= limit ? LR2_OP.LEVEL_WITHIN_BEGINNER : LR2_OP.LEVEL_OVER_BEGINNER) + index);
    ops.push((level === -1 ? LR2_OP.FOLDER_NO_BEGINNER : LR2_OP.FOLDER_HAS_BEGINNER) + index);
    if (counts[index] === 1) ops.push(LR2_OP.FOLDER_ONE_BEGINNER + index);
    else if (counts[index]! > 1) ops.push(LR2_OP.FOLDER_SEVERAL_BEGINNER + index);
    if (lamps[index]! >= 0) ops.push(LR2_OP.FOLDER_DIFFICULTY_LAMP + index * 10 + lamps[index]!);
  }
  return ops;
}

/**
 * The ops LR2 reads off the selected bar on every screen beside its key mode, features and images: the lamp and rank of
 * the best record (100-117), the difficulty (150-155), the level against its limit (70-79, 185 / 186), the folder's
 * charts (500-565), the readme and the replay (174 / 175, 196 / 197), the internet ranking (50 / 51, 600-616), and the
 * ranking list and ghost battle, which Be-Music does not have (620, 622), and the rival (624-657). Without a chart, a
 * bar that is not one: no difficulty, no level and no lamp (LR2 lights 100-105 for a chart or a course only).
 */
export function resolveLR2ChartFactOps(chart: LibraryChart | undefined, facts: LR2ChartFacts): number[] {
  const ops: number[] = [
    facts.readme === true ? LR2_OP.HAS_TEXT : LR2_OP.NO_TEXT,
    facts.replayExists === true ? LR2_OP.HAS_REPLAY : LR2_OP.NO_REPLAY,
    ...rankingOps(facts.ranking),
    LR2_OP.RANKING_HIDDEN,
    LR2_OP.GHOST_BATTLE_OFF,
    ...rivalOps(chart, facts.rival),
  ];
  if (chart === undefined) return [...ops, LR2_OP.DIFFICULTY_UNDEFINED];
  ops.push(
    resolveLR2LampOp(facts.record?.lamp),
    ...bestRankOps(chart, facts.record),
    resolveLR2DifficultyOp(resolveLibraryChartDifficultyValue(chart)),
    ...levelOps(chart, facts),
  );
  return ops;
}

/** The numbers of the best record (70-89) and of the rival's (270-289), which LR2 keeps in one layout 200 apart. */
function recordNumber(
  num: number,
  record: LR2BestRecord | undefined,
  notes: number,
  keyModeOp: number | undefined,
): number | undefined {
  const judgments = record?.judgments;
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
    // How many of the plays cleared is not kept.
    case LR2_NUM.CLEAR_COUNT:
    case LR2_NUM.FAIL_COUNT:
      return 0;
    case LR2_NUM.BEST_PERFECT:
      return judgments?.perfect ?? 0;
    case LR2_NUM.BEST_GREAT:
      return judgments?.great ?? 0;
    case LR2_NUM.BEST_GOOD:
      return judgments?.good ?? 0;
    case LR2_NUM.BEST_BAD:
      return judgments?.bad ?? 0;
    case LR2_NUM.BEST_POOR:
      return judgments?.poor ?? 0;
    case LR2_NUM.BEST_PERFECT_RATE:
      return lr2Percent(judgments?.perfect ?? 0, notes);
    case LR2_NUM.BEST_GREAT_RATE:
      return lr2Percent(judgments?.great ?? 0, notes);
    case LR2_NUM.BEST_GOOD_RATE:
      return lr2Percent(judgments?.good ?? 0, notes);
    case LR2_NUM.BEST_BAD_RATE:
      return lr2Percent(judgments?.bad ?? 0, notes);
    case LR2_NUM.BEST_POOR_RATE:
      return lr2Percent(judgments?.poor ?? 0, notes);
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
 * The numbers LR2 reads off the selected bar on every screen (OpenLR2 `SetObjectValue_Num`): the level (42 / 96) and
 * the levels of the folder's difficulties (45-49, -1 for one it does not have), the best record (70-89), the BPM range
 * (90 / 91 and 290 / 291), the internet ranking (92-94, 179-182, 200 and 293), and the rival (95, 270-289 and 292).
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
  const { ranking, rival } = facts;
  const notes = barNotes(chart, facts);
  const keyModeOp = chart !== undefined ? resolveLR2KeyModeOp(chart) : undefined;
  if (num >= LR2_NUM.BEST_SCORE && num <= LR2_NUM.BEST_POOR_RATE) {
    return recordNumber(num, facts.record, notes, keyModeOp);
  }
  if (num >= LR2_NUM.RIVAL_SCORE && num <= LR2_NUM.RIVAL_POOR_RATE) {
    return recordNumber(num - RIVAL_NUMBER_OFFSET, rival, rival !== undefined ? notes : 0, keyModeOp);
  }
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
      return ranking === undefined ? 0 : lr2Percent(ranking.clearedPlayers, ranking.players);
    case LR2_NUM.RIVAL_EXSCORE_DIFF:
      return (facts.record?.exScore ?? 0) - (rival?.exScore ?? 0);
    case LR2_NUM.RESULT_IR_RANK_BEFORE:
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
    const none = { perfect: 0, great: 0, good: 0, bad: 0, poor: 0 };
    return resolveLR2ScoreBargraph(type, LR2_BARGRAPH.BEST_PERFECT, {
      ...(record?.judgments ?? none),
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
 * equalizer, the player's totals), -1 for the level of a course stage there is none of (250-259), and nothing for the
 * clock and the frame rate, which only the host can pass. `undefined` for a number LR2 does not define, which stays
 * undrawn.
 */
export function lr2UnansweredNumber(num: number): number | undefined {
  if (!KNOWN_NUMBERS.has(num) || isLR2HostNumber(num)) return undefined;
  return num >= LR2_NUM.COURSE_STAGE1_LEVEL && num <= LR2_NUM.COURSE_STAGE10_LEVEL ? -1 : 0;
}

import { resolveLR2ClearOptions, resolveReplayRecordPolicy } from '@be-music/player-engine/records';
import {
  describeGauge,
  isRulesetId,
  resolveClearLamp,
  resolveResultJudgments,
  type ClearLamp,
} from '@be-music/player-engine/ruleset';
import { isAutoPlayResult, type PlayOptions, type PlayResult, type PlaySide } from '@be-music/player-scene-model';
import { LR2_BARGRAPH, LR2_NUM, LR2_OP, LR2_SLIDER, LR2_TEXT, LR2_TIMER } from '../ids/index.ts';
import { isLR2RankingPlaceImproved, lr2UnansweredNumber, type LR2BestRecord } from './chart-facts.ts';
import { resolveLR2KeyModeOp } from './chart.ts';
import { resolveLR2GaugeRangeOp } from './play.ts';
import {
  lr2EmptyStats,
  lr2FastSlowOf,
  lr2PlayerStats,
  lr2RankIndex,
  lr2TargetStats,
  resolveLR2FastSlowBargraph,
  resolveLR2FastSlowNumber,
  resolveLR2PaceBargraph,
  resolveLR2PaceNumber,
  resolveLR2PlayerBargraph,
  resolveLR2PlayerNumber,
  resolveLR2ScoreOps,
  type LR2FastSlow,
  type LR2Paces,
  type LR2PlayerStats,
} from './score.ts';
import { isLR2HostNumber, lr2ClockNumber, type LR2Clock, type LR2SceneState } from './scene-state.ts';
import {
  resolveLR2SongSceneBargraph,
  resolveLR2SongSceneButton,
  resolveLR2SongSceneNumber,
  resolveLR2SongSceneOps,
  resolveLR2SongSceneSlider,
  resolveLR2SongSceneText,
  type LR2SongSceneInput,
} from './song-scene.ts';
import { lr2RecordAfter, resolveLR2UpdateNumber, resolveLR2UpdateOps } from './updates.ts';

/**
 * What the LR2 result screen shows: a play's result, the course it belongs to, what the player has on the chart and the
 * skins' facts. `record` is the best record the play met, from before it: the numbers before the play (170-184) and the
 * updates (320-335) read it, and the best record's own (70-89, ops 100-117) what the play made of it.
 */
export interface LR2ResultInput extends LR2SongSceneInput {
  /** The result of the play (a single play, a course stage, a course run or a NONSTOP run). */
  readonly result: PlayResult;
  /**
   * Whether the result is flipped to the 2P side: `#FLIPRESULT` in the play skin, which `#DISABLEFLIP` in the result
   * skin takes back (op 351; 350 otherwise). LR2 then swaps the players, so the play reads as the second one (numbers
   * 120-136) and the target or the 2P player as the first.
   */
  readonly flipResult?: boolean;
  /**
   * The target the play paced against: its EX score over the chart and its name (text 1). It is numbers 151, 153 and
   * 157, bar graphs 14 / 15 and, outside a two-player BATTLE, the second player (numbers 108 and 120-136).
   */
  readonly target?: { readonly exScore: number; readonly name?: string };
  /**
   * Whether the skin shows the internet ranking's lamp counts ({@link showsLR2RankingCounts}): numbers 212-218 are then
   * the ranking's, as in LR2, and not OpenLR2's FAST and SLOW hits, combo breaks and notes judged.
   */
  readonly rankingCounts?: boolean;
  /** What became of the play in the internet ranking (text 20), in the host's words; empty when absent. */
  readonly rankingMessage?: string;
  /** The time of day (numbers 21-26). */
  readonly clock?: LR2Clock;
  /** The frame rate (number 20). */
  readonly fps?: number;
}

/** The LR2 result screen's state: a {@link LR2SceneState}, the fill of each bar graph and the cell of each button. */
export interface LR2ResultState extends LR2SceneState {
  /** How full a `#SRC_BARGRAPH` of this `type` is, 0..1; `undefined` leaves it undrawn. */
  bargraph(type: number): number | undefined;
  /** The cell a `#SRC_BUTTON` of this `type` draws; `undefined` for a button that shows no option the input has. */
  button(type: number): number | undefined;
}

/**
 * The key-config op (400-402) for a key-mode op: 7 / 14 KEYS share 400, 9 KEYS is 401, 5 / 10 KEYS share 402. The
 * stock result skin gates its per-key-mode panels on these.
 */
function keyConfigOp(keyModeOp: number): number {
  if (keyModeOp === LR2_OP.KEYS_9) return LR2_OP.KEY_CONFIG_9;
  if (keyModeOp === LR2_OP.KEYS_5 || keyModeOp === LR2_OP.KEYS_10) return LR2_OP.KEY_CONFIG_5_10;
  return LR2_OP.KEY_CONFIG_7_14;
}

/**
 * Whether a skin's numbers show how many players of the internet ranking hold each lamp: LR2's counts (210-218, even)
 * with their shares of the ranking (211-219, odd). OpenLR2 reads 212, 214, 216 and 218 as the play's own instead, which
 * a skin draws without the shares.
 */
export function showsLR2RankingCounts(skin: {
  readonly numbers: readonly { readonly source: { readonly num: number } }[];
}): boolean {
  return skin.numbers.some(
    ({ source: { num } }) =>
      num >= LR2_NUM.IR_FAILED_COUNT &&
      num <= LR2_NUM.IR_FULL_COMBO_COUNT + 1 &&
      (num - LR2_NUM.IR_FAILED_COUNT) % 2 === 1,
  );
}

/** A result as LR2 keeps the player's status after a play. */
function resultStats(result: PlayResult): LR2PlayerStats {
  return lr2PlayerStats(resolveResultJudgments(result), {
    // No running combo on the result: the stock skin's max-combo panel falls back to number 104.
    combo: result.maxCombo,
    maxCombo: result.maxCombo,
    gauge: result.gauge,
  });
}

/** The play's lamp, else the one clear-lamp rule over its result. */
function resultLamp(result: PlayResult): ClearLamp {
  return (
    result.lamp ??
    resolveClearLamp({
      cleared: result.cleared,
      score: result.score,
      ...(result.gaugeType !== undefined ? { gauge: result.gaugeType } : {}),
      ...(result.judgeRuleset !== undefined ? { ruleset: result.judgeRuleset } : {}),
    })
  );
}

/** The result as LR2 keeps it: the play, both players' slots, the paces and the record before and after. */
interface ResultScene {
  /** The input with the best record the play leaves, which every best-record id reads. */
  readonly input: LR2ResultInput;
  /** The player's own play, whichever slot it is in. */
  readonly own: LR2PlayerStats;
  /** The first and second players as they are drawn: swapped on a flipped result. */
  readonly player: LR2PlayerStats;
  readonly second: LR2PlayerStats;
  /** The result in the second slot, for the 2P player's graphs; none when the target or nothing fills it. */
  readonly secondResult?: PlayResult;
  readonly firstResult?: PlayResult;
  readonly paces: LR2Paces;
  readonly before?: LR2BestRecord;
}

function resultScene(source: LR2ResultInput): ResultScene {
  const { result, target, record: before } = source;
  const own = resultStats(result);
  const rival = result.secondPlayer;
  const other =
    rival !== undefined
      ? resultStats(rival)
      : target !== undefined
        ? lr2TargetStats(target.exScore, own.rateNotes, own.total)
        : lr2EmptyStats(own.total);
  // An AUTO play saves nothing. A replay's play is one of the record's already, so it stands for a record not passed.
  const saved = !isAutoPlayResult(result) && (result.fromReplay !== true || before === undefined);
  const lamp = resultLamp(result);
  const { replay } = result;
  const ruleset =
    result.judgeRuleset !== undefined && isRulesetId(result.judgeRuleset) ? result.judgeRuleset : undefined;
  const policy = replay !== undefined ? resolveReplayRecordPolicy(replay, ruleset) : undefined;
  const play = {
    lamp,
    exScore: own.exScore,
    maxCombo: own.maxCombo,
    ...(replay !== undefined ? { lr2ClearOptions: resolveLR2ClearOptions(replay, lamp) } : {}),
  };
  const record = saved ? lr2RecordAfter(before, play, own, policy) : before;
  const flipped = source.flipResult === true;
  const first = flipped ? rival : result;
  const last = flipped ? result : rival;
  return {
    input: record !== undefined ? { ...source, record } : source,
    own,
    player: flipped ? other : own,
    second: flipped ? own : other,
    ...(first !== undefined ? { firstResult: first } : {}),
    ...(last !== undefined ? { secondResult: last } : {}),
    paces: {
      ...(before?.exScore !== undefined ? { best: { exScore: before.exScore, finalEXScore: before.exScore } } : {}),
      ...(target !== undefined ? { target: { exScore: target.exScore, finalEXScore: target.exScore } } : {}),
    },
    ...(before !== undefined ? { before } : {}),
  };
}

/** The options the result was played with: those passed, with what the result itself says of the gauges and players. */
function resultOptions(input: LR2ResultInput): Partial<PlayOptions> {
  const { result } = input;
  // The result names the gauge by its ruleset's id (`HAZARD`, `NORMAL`), which LR2's options do not have.
  const gauge1P = describeGauge(result.gaugeType)?.lr2;
  const gauge2P = describeGauge(result.secondPlayer?.gaugeType)?.lr2;
  return {
    ...(result.secondPlayer !== undefined ? { battleMode: 'TWO-PLAYER' as const } : {}),
    ...input.options,
    ...(gauge1P !== undefined ? { gauge1P, gauge2P: gauge2P ?? gauge1P } : {}),
  };
}

function resultOps(scene: ResultScene): Set<number> {
  const { input, own, player, second } = scene;
  const { result } = input;
  const ops = resolveLR2SongSceneOps(result.chart, input, {
    options: resultOptions(input),
    // AUTOPLAY is the play's mode, kept through its results as the replay status is (a course replay's too).
    autoPlay: isAutoPlayResult(result),
    replay: result.fromReplay === true,
  });
  // LR2 reads LOADED off the play's READY timer, which runs on the play screen only.
  ops.add(LR2_OP.LOADING);
  ops.add(result.cleared ? LR2_OP.RESULT_CLEAR : LR2_OP.RESULT_FAIL);
  // The key mode in both ranges, as skins gate on either.
  ops.add(keyConfigOp(resolveLR2KeyModeOp(result.chart)));
  ops.add(input.flipResult === true ? LR2_OP.RESULT_FLIP_ON : LR2_OP.RESULT_FLIP_OFF);
  for (const op of resolveLR2ScoreOps(player, second, own)) ops.add(op);
  for (const op of resolveLR2UpdateOps(own, scene.before)) ops.add(op);
  if (isLR2RankingPlaceImproved(input.ranking)) ops.add(LR2_OP.IR_RANK_UPDATED);
  // The rank over the notes judged and the gauge range stay as the play left them; a target judges no note.
  addPlayedOps(ops, scene.firstResult, player, '1P');
  addPlayedOps(ops, scene.secondResult, second, '2P');
  return ops;
}

/** Adds the rank over the notes judged and the gauge range of the play in a player's slot, where one fills it. */
function addPlayedOps(ops: Set<number>, played: PlayResult | undefined, stats: LR2PlayerStats, side: PlaySide): void {
  if (played === undefined) return;
  const index = lr2RankIndex(stats.exScore, stats.rateNotes);
  if (index !== undefined) ops.add((side === '2P' ? LR2_OP.RANK_2P_AAA : LR2_OP.RANK_1P_AAA) + index);
  ops.add(resolveLR2GaugeRangeOp(played.gauge, side));
}

function resultFastSlow(result: PlayResult | undefined): LR2FastSlow | undefined {
  if (result?.earlyLate !== undefined) return lr2FastSlowOf(result.earlyLate);
  if (result?.fast === undefined && result?.slow === undefined) return undefined;
  return { fast: result.fast ?? 0, slow: result.slow ?? 0 };
}

function resultNumber(num: number, scene: ResultScene): number | undefined {
  const { input, own, player, second } = scene;
  const { result } = input;
  const remaining = Math.max(0, (result.playLengthSeconds ?? result.playSeconds) - result.playSeconds);
  switch (num) {
    case LR2_NUM.FPS:
      return input.fps !== undefined ? Math.round(input.fps) : undefined;
    case LR2_NUM.BPM:
      // LR2 leaves the BPM the play ended at, which a result does not say.
      return undefined;
    case LR2_NUM.PLAY_MINUTE:
      return Math.floor(result.playSeconds / 60);
    case LR2_NUM.PLAY_SECOND:
      return Math.floor(result.playSeconds % 60);
    case LR2_NUM.REMAINING_MINUTE:
      return Math.floor(remaining / 60);
    case LR2_NUM.REMAINING_SECOND:
      return Math.floor(remaining % 60);
    case LR2_NUM.LOADING_PROGRESS:
      return 100;
  }
  if (isLR2HostNumber(num)) return lr2ClockNumber(num, input.clock);
  return (
    resolveLR2PlayerNumber(num, player, second, resolveLR2KeyModeOp(result.chart)) ??
    resolveLR2PaceNumber(num, player, scene.paces) ??
    resolveLR2UpdateNumber(num, own, scene.before) ??
    (input.rankingCounts === true
      ? undefined
      : resolveLR2FastSlowNumber(num, resultFastSlow(scene.firstResult), player.comboBreaks, player.rateNotes)) ??
    resolveLR2SongSceneNumber(
      num,
      result.chart,
      input.gaugeTotal === undefined && result.gaugeTotal !== undefined
        ? { ...input, gaugeTotal: result.gaugeTotal }
        : input,
    ) ??
    lr2UnansweredNumber(num)
  );
}

function resultText(st: number, input: LR2ResultInput): string | undefined {
  // LR2 reuses text 20 for the internet ranking's message once a play is saved (OpenLR2 `SaveResult` clears it,
  // `ProcI_Result` sets it): with no internet ranking there is none.
  if (st === LR2_TEXT.TITLE_ALT) return input.rankingMessage ?? '';
  const { chart } = input.result;
  return resolveLR2SongSceneText(st, chart, input, input.target, resolveLR2KeyModeOp(chart));
}

function resultProgress(result: PlayResult): number | undefined {
  return result.playLengthSeconds && result.playLengthSeconds > 0
    ? Math.max(0, Math.min(1, result.playSeconds / result.playLengthSeconds))
    : undefined;
}

/**
 * How full a result `#SRC_BARGRAPH` of `type` is, as LR2 fills it (OpenLR2 `SetObjectValue_Bargraph`): 1 the play's
 * progress, 2 loading (done), 3 and 5-9 the levels, 10-15 the score graph's (the best record's from before the play),
 * 20-27 and 30-37 each player's counts, 40-47 the best record's, and OpenLR2's SLOW and FAST shares (48 / 49, 58 / 59).
 * An empty graph (0) draws nothing, as in LR2; `undefined` for any other type.
 */
function resultBargraph(type: number, scene: ResultScene): number | undefined {
  const { input, player, second, firstResult, secondResult } = scene;
  const { result } = input;
  if (type === LR2_BARGRAPH.PLAY_PROGRESS) return resultProgress(result);
  if (type === LR2_BARGRAPH.LOADING_PROGRESS) return 1;
  return (
    resolveLR2PaceBargraph(type, player, scene.paces, result.secondPlayer !== undefined ? second : undefined) ??
    resolveLR2PlayerBargraph(type, player, second) ??
    resolveLR2FastSlowBargraph(type, resultFastSlow(firstResult), resultFastSlow(secondResult)) ??
    resolveLR2SongSceneBargraph(type, result.chart, input)
  );
}

/**
 * The LR2 result screen's state for a play's result. The ops are the chart's and the player's facts on it, the options,
 * cleared / failed, the ranks and what the play changed in the record, the result flip and the course. The numbers,
 * texts, sliders, bar graphs and buttons are everything LR2 answers on the result screen: this play's score against the
 * second player's or the target's, the record before and after it, and the chart's own.
 */
export function resolveLR2ResultState(input: LR2ResultInput): LR2ResultState {
  const scene = resultScene(input);
  return {
    ops: resultOps(scene),
    number: (num) => resultNumber(num, scene),
    text: (st) => resultText(st, input),
    slider: (type) =>
      type === LR2_SLIDER.PLAY_PROGRESS ? resultProgress(input.result) : resolveLR2SongSceneSlider(type, input),
    bargraph: (type) => resultBargraph(type, scene),
    button: (type) => resolveLR2SongSceneButton(type, input),
  };
}

/** A moment of the result screen, as its LR2 timers read it; every time is on the clock the screen stamps timers with. */
export interface LR2ResultTimerInput {
  /** The time now, and when the screen was entered. */
  readonly clock: { readonly nowMs: number; readonly enteredAtMs: number };
  /** When input opens: the skin's `#STARTINPUT` after the entry. */
  readonly inputOpenAtMs: number;
  /** When the graphs start drawing: the `start` of the skin's gauge graph after the entry. `inputOpenAtMs` without one. */
  readonly graphStartAtMs?: number;
  /** When the graphs finished drawing, by themselves or skipped by the player; absent until then. */
  readonly graphShownAtMs?: number;
  /** When the player pressed on to the record update; absent until then. */
  readonly updateShownAtMs?: number;
  /** The screen's fade-out, once it has started. */
  readonly leaving?: { readonly atMs: number };
}

/**
 * The LR2 timers running on a moment of the result screen, each with when it started:
 *
 * - timer 0 (the scene) from the screen's entry;
 * - timer 1 (input) once input has opened, and timer 150 (the graphs start drawing) at the graphs' start;
 * - timer 151 (the graphs drawn: the rank and the score show) once the graphs have drawn or been skipped;
 * - timer 152 (the record update) once the player has pressed on to it;
 * - timer 2 (the fade-out) once the screen leaves.
 */
export function resolveLR2ResultTimers(input: LR2ResultTimerInput): ReadonlyMap<number, number> {
  const timers = new Map<number, number>([[LR2_TIMER.SCENE_START, input.clock.enteredAtMs]]);
  if (input.clock.nowMs >= input.inputOpenAtMs) timers.set(LR2_TIMER.START_INPUT, input.inputOpenAtMs);
  const graphStartAtMs = input.graphStartAtMs ?? input.inputOpenAtMs;
  if (input.clock.nowMs >= graphStartAtMs) timers.set(LR2_TIMER.RESULT_GRAPH_START, graphStartAtMs);
  if (input.graphShownAtMs !== undefined) timers.set(LR2_TIMER.RESULT_GRAPH_END, input.graphShownAtMs);
  if (input.updateShownAtMs !== undefined) timers.set(LR2_TIMER.RESULT_UPDATE, input.updateShownAtMs);
  if (input.leaving !== undefined) timers.set(LR2_TIMER.FADE_OUT, input.leaving.atMs);
  return timers;
}

/**
 * How much of a result graph shows, 0..1, `elapsedMs` after the screen's entry (`undefined`: not entered): nothing
 * before the graph's `start` ms, then a linear sweep to all of it at `end` ms. LR2 counts from timer 0 whatever timer
 * the graph's destination is on; its stock result skin sweeps from 500 to 2000 ms.
 */
export function resolveLR2GraphReveal(elapsedMs: number | undefined, start: number, end: number): number {
  if (elapsedMs === undefined || elapsedMs < start) return 0;
  if (end <= start) return 1;
  return Math.max(0, Math.min(1, (elapsedMs - start) / (end - start)));
}

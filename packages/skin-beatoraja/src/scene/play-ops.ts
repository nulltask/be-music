import type { LaneCoverState } from '@be-music/player-scene-model';
import { BEATORAJA_OP, type BeatorajaSide } from '../runtime-ids.ts';
import { beatorajaGaugeModeFromString } from '../elements/gauge.ts';
import { resolveBeatorajaScreenOps, type BeatorajaScreenOpInput } from './screen-ops.ts';
import { beatorajaKeysongOp, resolveBeatorajaChartOps, type BeatorajaChartTraits } from './chart-ops.ts';

/**
 * Gauge frame conditions from beatoraja's runtime class: groove (42) for classes 0–2, hard (43) for 3–8,
 * and EX (1046) for ASSIST-EASY, EASY, EX-HARD, HAZARD, EXCLASS and EXHARDCLASS. No class lights no frame.
 * Shares the gauge element's type mapping, including LR2 and That-Which-Must-Not-Be-Named aliases; independent of gauge value and mode.
 */
export function resolveBeatorajaGaugeTypeOps(type: string | undefined): number[] {
  if (type === undefined) return [];
  const mode = beatorajaGaugeModeFromString(type);
  const ops: number[] = [mode <= 2 ? BEATORAJA_OP.GAUGE_GROOVE : BEATORAJA_OP.GAUGE_HARD];
  if (mode === 0 || mode === 1 || mode === 4 || mode === 5 || mode === 7 || mode === 8) ops.push(BEATORAJA_OP.GAUGE_EX);
  return ops;
}

/** How a play starts on a play skin. */
export interface BeatorajaPlayStartInput extends BeatorajaScreenOpInput {
  readonly playVariant: string;
  readonly autoPlay: boolean;
  /** The play is a replay's. */
  readonly replay?: boolean;
  /** The play shows the chart's BGA; neither BGA op is lit when absent. */
  readonly bga?: boolean;
  /** The chart's traits; without them (no chart) only the key-mode op of the chart's own is lit. */
  readonly traits?: BeatorajaChartTraits;
  /** `#DIFFICULTY`. */
  readonly difficulty?: number;
  /** `#RANK`, or a rank in percent. */
  readonly judgeRank?: number;
}

/**
 * The ops a play skin starts a play with, before the engine's first frame: every screen's
 * ({@link resolveBeatorajaScreenOps}), the autoplay op (`AUTOPLAY_ON` or `AUTOPLAY_OFF`), the replay's
 * (`REPLAY_PLAYING`, or `REPLAY_OFF` when the player plays; AUTO PLAY lights neither), the BGA's (`BGA_ON` or
 * `BGA_OFF`), `NOW_LOADING` and the chart's ({@link resolveBeatorajaChartOps}). `NOW_LOADING` gives way to `LOADED`
 * when playback starts ({@link BEATORAJA_PLAY_STARTED_OPS}).
 */
export function resolveBeatorajaPlayStartOps(input: BeatorajaPlayStartInput): number[] {
  const ops: number[] = [
    ...resolveBeatorajaScreenOps(input),
    input.autoPlay ? BEATORAJA_OP.AUTOPLAY_ON : BEATORAJA_OP.AUTOPLAY_OFF,
    BEATORAJA_OP.NOW_LOADING,
  ];
  if (input.replay === true) ops.push(BEATORAJA_OP.REPLAY_PLAYING);
  else if (!input.autoPlay) ops.push(BEATORAJA_OP.REPLAY_OFF);
  if (input.bga !== undefined) ops.push(input.bga ? BEATORAJA_OP.BGA_ON : BEATORAJA_OP.BGA_OFF);
  const { traits } = input;
  if (traits !== undefined) ops.push(...resolveBeatorajaChartOps({ ...input, traits }));
  else {
    const keysong = beatorajaKeysongOp(input.playVariant);
    if (keysong !== undefined) ops.push(keysong);
  }
  return ops;
}

/** The op playback starting lights (`LOADED`), in place of `NOW_LOADING`. */
export const BEATORAJA_PLAY_STARTED_OPS: { readonly on: number; readonly off: number } = {
  on: BEATORAJA_OP.LOADED,
  off: BEATORAJA_OP.NOW_LOADING,
};

/**
 * The CONSTANT op (`OPTION_CONSTANT`, 400) while the player's CONSTANT setting is on, from the select screen to the
 * result (beatoraja 0.9.0; the select and play screens alone before). beatoraja's
 * `BooleanPropertyFactory` reads the player's play config, not the lane renderer's copy, so a course's `NO_SPEED`
 * constraint, which stops CONSTANT drawing, leaves the op lit.
 */
export function resolveBeatorajaConstantOps(constant: boolean | undefined): number[] {
  return constant === true ? [BEATORAJA_OP.CONSTANT] : [];
}

/**
 * The judgment display ops: `JUDGE_DISPLAY_HIDDEN` (synthetic) while the play runs LR2's SILENT automatic judge timing,
 * which draws no judgment or combo (OpenLR2 `LR2f.cpp` 2513), so the skin's `judge[]` display goes as the built-in and
 * LR2 play screens' does. `judgeTimingAutoAdjust` is the play's mode (`PlayOptions.judgeTimingAutoAdjust`, a replay's
 * as it recorded it). `chartHidesJudge` is a chart's `774:CRAZY_HIDJUDGE` in force (#931), which hides it the same way.
 */
export function resolveBeatorajaJudgeDisplayOps(
  judgeTimingAutoAdjust: string | undefined,
  chartHidesJudge = false,
): number[] {
  return judgeTimingAutoAdjust === 'LR2-SILENT' || chartHidesJudge ? [BEATORAJA_OP.JUDGE_DISPLAY_HIDDEN] : [];
}

/** The lane cover ops a play skin keeps up to date (270-273). */
export const BEATORAJA_COVER_OPS: readonly number[] = [
  BEATORAJA_OP.LANECOVER1_CHANGING,
  BEATORAJA_OP.LANECOVER1_ON,
  BEATORAJA_OP.LIFT1_ON,
  BEATORAJA_OP.HIDDEN1_ON,
];

/**
 * The lane cover ops lit for the 1P covers: `LANECOVER1_ON` (271), `LIFT1_ON` (272) and `HIDDEN1_ON` (273) while the
 * lane cover, the LIFT and HIDDEN+ are switched on, however far they come (`PlayConfig.isEnable…`), and
 * `LANECOVER1_CHANGING` (270) while `changing` (START or SELECT held, or the player moved a cover a moment ago; skins
 * gate the cover's readouts on it).
 */
export function resolveBeatorajaCoverOps(cover: LaneCoverState | undefined, changing: boolean): number[] {
  const ops: number[] = [];
  if (changing) ops.push(BEATORAJA_OP.LANECOVER1_CHANGING);
  if (cover !== undefined) {
    if (cover.suddenOn) ops.push(BEATORAJA_OP.LANECOVER1_ON);
    if (cover.liftOn ?? cover.lift > 0) ops.push(BEATORAJA_OP.LIFT1_ON);
    if (cover.hiddenOn) ops.push(BEATORAJA_OP.HIDDEN1_ON);
  }
  return ops;
}

/**
 * The FAST / SLOW op of a judge plate for a timed judgment (`_1p_early` 1242 / `_1p_late` 1243, 1262 / 1263 for 2P,
 * 1362 / 1363 for POPN 9 KEY's third plate): early below 0 ms, late above. `undefined` on time: less than 1 ms off, as
 * beatoraja compares whole milliseconds (`JudgeManager` L690). A PERFECT lights neither op, whatever its offset:
 * `resolveBeatorajaJudgeEffect` leaves it out.
 */
export function beatorajaFastSlowOp(plate: BeatorajaSide, deltaMs: number): number | undefined {
  if (Math.trunc(deltaMs) === 0) return undefined;
  const isEarly = deltaMs < 0;
  if (plate === 1) return isEarly ? BEATORAJA_OP.P1_JUDGE_EARLY : BEATORAJA_OP.P1_JUDGE_LATE;
  if (plate === 2) return isEarly ? BEATORAJA_OP.P2_JUDGE_EARLY : BEATORAJA_OP.P2_JUDGE_LATE;
  return isEarly ? BEATORAJA_OP.P3_JUDGE_EARLY : BEATORAJA_OP.P3_JUDGE_LATE;
}

/**
 * The POOR BGA ops (`OPTION_1P_POORBGA_OFF` 247 / `_ON` 248, and 267 / 268 for the 2P side of two players' BATTLE), one
 * of each pair, by whether each player's POOR BGA shows. None before the play is ready.
 */
export function resolveBeatorajaPoorBGAOps(showing: { readonly p1: boolean; readonly p2?: boolean }): number[] {
  return [
    showing.p1 ? BEATORAJA_OP.P1_POOR_BGA_ON : BEATORAJA_OP.P1_POOR_BGA_OFF,
    ...(showing.p2 !== undefined ? [showing.p2 ? BEATORAJA_OP.P2_POOR_BGA_ON : BEATORAJA_OP.P2_POOR_BGA_OFF] : []),
  ];
}

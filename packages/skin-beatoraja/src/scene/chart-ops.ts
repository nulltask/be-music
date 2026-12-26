import { BEATORAJA_OP } from '../runtime-ids.ts';

/**
 * What a chart has, for the ops that show or hide chrome by it. A trait left out lights neither of its ops (the select
 * screen reads no `#TEXT`, the play screen no `#RANDOM`).
 */
export interface BeatorajaChartTraits {
  readonly longNote?: boolean;
  readonly bpmChange?: boolean;
  /** STOPs: `HAS_BPMSTOP` (1177) has no "none" op. */
  readonly stop?: boolean;
  readonly text?: boolean;
  readonly bga?: boolean;
  readonly random?: boolean;
  readonly stageFile?: boolean;
  readonly banner?: boolean;
  readonly backBMP?: boolean;
}

function pick(ops: number[], value: boolean | undefined, has: number, none: number | undefined): void {
  if (value === true) ops.push(has);
  else if (value === false && none !== undefined) ops.push(none);
}

/**
 * The chart-trait ops (`HAS_LN` / `NO_LN`, `HAS_BPMCHANGE` / `NO_BPMCHANGE`, `HAS_BPMSTOP`, `HAS_TEXT` / `NO_TEXT`,
 * `HAS_BGA` / `NO_BGA`, `HAS_RANDOMSEQUENCE` / `NO_RANDOMSEQUENCE`, and the STAGEFILE / BANNER / BACKBMP pairs) for the
 * traits given.
 */
export function resolveBeatorajaChartTraitOps(traits: BeatorajaChartTraits): number[] {
  const ops: number[] = [];
  pick(ops, traits.longNote, BEATORAJA_OP.HAS_LN, BEATORAJA_OP.NO_LN);
  pick(ops, traits.bpmChange, BEATORAJA_OP.HAS_BPMCHANGE, BEATORAJA_OP.NO_BPMCHANGE);
  pick(ops, traits.stop, BEATORAJA_OP.HAS_BPMSTOP, undefined);
  pick(ops, traits.text, BEATORAJA_OP.HAS_TEXT, BEATORAJA_OP.NO_TEXT);
  pick(ops, traits.bga, BEATORAJA_OP.HAS_BGA, BEATORAJA_OP.NO_BGA);
  pick(ops, traits.random, BEATORAJA_OP.HAS_RANDOMSEQUENCE, BEATORAJA_OP.NO_RANDOMSEQUENCE);
  pick(ops, traits.stageFile, BEATORAJA_OP.HAS_STAGEFILE, BEATORAJA_OP.NO_STAGEFILE);
  pick(ops, traits.banner, BEATORAJA_OP.HAS_BANNER, BEATORAJA_OP.NO_BANNER);
  pick(ops, traits.backBMP, BEATORAJA_OP.HAS_BACKBMP, BEATORAJA_OP.NO_BACKBMP);
  return ops;
}

/** The key-mode op (`KEYSONG_*`: 160-164, 1160 / 1161) of a play variant (`'7'`, `'14'`, `'24'`, `'48'`, …). */
export function beatorajaKeysongOp(playVariant: string | undefined): number | undefined {
  switch (playVariant) {
    case '5':
      return BEATORAJA_OP.KEYSONG_5K;
    case '7':
      return BEATORAJA_OP.KEYSONG_7K;
    case '9':
      return BEATORAJA_OP.KEYSONG_9K;
    case '10':
      return BEATORAJA_OP.KEYSONG_10K;
    case '14':
      return BEATORAJA_OP.KEYSONG_14K;
    case '24':
      return BEATORAJA_OP.KEYSONG_24K;
    case '48':
      return BEATORAJA_OP.KEYSONG_24K_DP;
    default:
      return undefined;
  }
}

/**
 * The difficulty ops of a chart's `#DIFFICULTY` (1 BEGINNER … 5 INSANE): beatoraja's `LEVEL_*` op (70-74) and LR2's
 * `DIFFICULTY_*` one (151-155), which skins gate on either of. Without a difficulty only `DIFFICULTY_UNDEFINED` (150).
 */
export function beatorajaDifficultyOps(difficulty: number | undefined): number[] {
  switch (difficulty) {
    case 1:
      return [BEATORAJA_OP.LEVEL_BEGINNER, BEATORAJA_OP.DIFFICULTY_BEGINNER];
    case 2:
      return [BEATORAJA_OP.LEVEL_NORMAL, BEATORAJA_OP.DIFFICULTY_NORMAL];
    case 3:
      return [BEATORAJA_OP.LEVEL_HYPER, BEATORAJA_OP.DIFFICULTY_HYPER];
    case 4:
      return [BEATORAJA_OP.LEVEL_ANOTHER, BEATORAJA_OP.DIFFICULTY_ANOTHER];
    case 5:
      return [BEATORAJA_OP.LEVEL_INSANE, BEATORAJA_OP.DIFFICULTY_INSANE];
    default:
      return [BEATORAJA_OP.DIFFICULTY_UNDEFINED];
  }
}

/**
 * The judge-rank op (`JUDGE_*` 180-184) of a chart's `#RANK` (0 VERY HARD … 4 VERY EASY), or of a rank in percent
 * (`#DEFEXRANK`, bmson's `judge_rank`): below 35 VERY HARD, 60 HARD, 85 NORMAL, 110 EASY. NORMAL for a chart without
 * one or with a value `#RANK` does not define, as beatoraja reads a chart without `#RANK`.
 */
export function beatorajaJudgeRankOp(rank: number | undefined): number {
  if (rank === 0 || (rank !== undefined && rank >= 10 && rank < 35)) return BEATORAJA_OP.JUDGE_VERYHARD;
  if (rank === 1 || (rank !== undefined && rank >= 35 && rank < 60)) return BEATORAJA_OP.JUDGE_HARD;
  if (rank === 3 || (rank !== undefined && rank >= 85 && rank < 110)) return BEATORAJA_OP.JUDGE_EASY;
  if (rank === 4 || (rank !== undefined && rank >= 110)) return BEATORAJA_OP.JUDGE_VERYEASY;
  return BEATORAJA_OP.JUDGE_NORMAL;
}

/** A chart as every screen's ops read it: its key mode, traits, difficulty and judge rank. */
export interface BeatorajaChartOpInput {
  readonly playVariant?: string;
  readonly traits: BeatorajaChartTraits;
  /** `#DIFFICULTY`. */
  readonly difficulty?: number;
  /** `#RANK`, or a rank in percent. */
  readonly judgeRank?: number;
}

/**
 * The ops of a chart, which the select, decide, play and result screens all light from the song's data
 * (`SongDataBooleanProperty`): the key mode, the traits, the difficulty and the judge rank.
 */
export function resolveBeatorajaChartOps(chart: BeatorajaChartOpInput): number[] {
  const keysong = beatorajaKeysongOp(chart.playVariant);
  return [
    ...(keysong !== undefined ? [keysong] : []),
    ...resolveBeatorajaChartTraitOps(chart.traits),
    ...beatorajaDifficultyOps(chart.difficulty),
    beatorajaJudgeRankOp(chart.judgeRank),
  ];
}

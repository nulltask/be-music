import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_OP } from '../runtime-ids.ts';
import {
  beatorajaDifficultyOps,
  beatorajaJudgeRankOp,
  beatorajaKeysongOp,
  resolveBeatorajaChartOps,
  resolveBeatorajaChartTraitOps,
} from './chart-ops.ts';

describe('resolveBeatorajaChartTraitOps', () => {
  it('lights the HAS or NO op of each trait given and nothing for one left out', () => {
    expect(
      resolveBeatorajaChartTraitOps({
        longNote: true,
        bpmChange: false,
        stop: true,
        text: false,
        bga: true,
        stageFile: true,
        banner: false,
        backBMP: false,
      }),
    ).toEqual([
      BEATORAJA_OP.HAS_LN,
      BEATORAJA_OP.NO_BPMCHANGE,
      BEATORAJA_OP.HAS_BPMSTOP,
      BEATORAJA_OP.NO_TEXT,
      BEATORAJA_OP.HAS_BGA,
      BEATORAJA_OP.HAS_STAGEFILE,
      BEATORAJA_OP.NO_BANNER,
      BEATORAJA_OP.NO_BACKBMP,
    ]);
    // A chart without STOPs lights no stop op; `random` only when given.
    expect(resolveBeatorajaChartTraitOps({ stop: false, random: false })).toEqual([BEATORAJA_OP.NO_RANDOMSEQUENCE]);
    expect(resolveBeatorajaChartTraitOps({ random: true })).toEqual([BEATORAJA_OP.HAS_RANDOMSEQUENCE]);
    expect(resolveBeatorajaChartTraitOps({})).toEqual([]);
  });
});

describe('beatorajaKeysongOp', () => {
  it('maps every play variant onto its key-mode op', () => {
    expect(['5', '7', '9', '10', '14', '24', '48'].map(beatorajaKeysongOp)).toEqual([
      BEATORAJA_OP.KEYSONG_5K,
      BEATORAJA_OP.KEYSONG_7K,
      BEATORAJA_OP.KEYSONG_9K,
      BEATORAJA_OP.KEYSONG_10K,
      BEATORAJA_OP.KEYSONG_14K,
      BEATORAJA_OP.KEYSONG_24K,
      BEATORAJA_OP.KEYSONG_24K_DP,
    ]);
    expect(beatorajaKeysongOp('popn')).toBeUndefined();
    expect(beatorajaKeysongOp(undefined)).toBeUndefined();
  });
});

describe('beatorajaDifficultyOps / beatorajaJudgeRankOp', () => {
  it('lights the LEVEL and DIFFICULTY ops of a difficulty, and the judge rank op', () => {
    expect(beatorajaDifficultyOps(1)).toEqual([BEATORAJA_OP.LEVEL_BEGINNER, BEATORAJA_OP.DIFFICULTY_BEGINNER]);
    expect(beatorajaDifficultyOps(5)).toEqual([BEATORAJA_OP.LEVEL_INSANE, BEATORAJA_OP.DIFFICULTY_INSANE]);
    expect(beatorajaDifficultyOps(undefined)).toEqual([BEATORAJA_OP.DIFFICULTY_UNDEFINED]);
    expect([0, 1, 2, 3, 4, undefined].map(beatorajaJudgeRankOp)).toEqual([
      BEATORAJA_OP.JUDGE_VERYHARD,
      BEATORAJA_OP.JUDGE_HARD,
      BEATORAJA_OP.JUDGE_NORMAL,
      BEATORAJA_OP.JUDGE_EASY,
      BEATORAJA_OP.JUDGE_VERYEASY,
      BEATORAJA_OP.JUDGE_NORMAL,
    ]);
  });
});

it('reads a judge rank in percent (#DEFEXRANK, judge_rank) by its range', () => {
  expect([10, 34, 35, 59, 60, 84, 85, 109, 110, 200].map(beatorajaJudgeRankOp)).toEqual([
    BEATORAJA_OP.JUDGE_VERYHARD,
    BEATORAJA_OP.JUDGE_VERYHARD,
    BEATORAJA_OP.JUDGE_HARD,
    BEATORAJA_OP.JUDGE_HARD,
    BEATORAJA_OP.JUDGE_NORMAL,
    BEATORAJA_OP.JUDGE_NORMAL,
    BEATORAJA_OP.JUDGE_EASY,
    BEATORAJA_OP.JUDGE_EASY,
    BEATORAJA_OP.JUDGE_VERYEASY,
    BEATORAJA_OP.JUDGE_VERYEASY,
  ]);
});

describe('resolveBeatorajaChartOps', () => {
  it("lights the key mode, the traits, the difficulty and the judge rank of a screen's chart", () => {
    expect(
      resolveBeatorajaChartOps({ playVariant: '14', traits: { longNote: true }, difficulty: 3, judgeRank: 1 }),
    ).toEqual([
      BEATORAJA_OP.KEYSONG_14K,
      BEATORAJA_OP.HAS_LN,
      BEATORAJA_OP.LEVEL_HYPER,
      BEATORAJA_OP.DIFFICULTY_HYPER,
      BEATORAJA_OP.JUDGE_HARD,
    ]);
    expect(resolveBeatorajaChartOps({ traits: {} })).toEqual([
      BEATORAJA_OP.DIFFICULTY_UNDEFINED,
      BEATORAJA_OP.JUDGE_NORMAL,
    ]);
  });
});

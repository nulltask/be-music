import { resolveReplayRecordPolicy } from '@be-music/player-engine/records';
import { type BeMusicReplay, createReplayRules } from '@be-music/player-engine/replay';
import { createEmptyScore } from '@be-music/player-engine/ruleset';
import { describe, expect, it } from 'vite-plus/test';
import { LR2_NUM, LR2_OP } from '../ids/index.ts';
import type { LR2BestRecord } from './chart-facts.ts';
import { lr2PlayerStats } from './score.ts';
import { lr2RecordAfter, resolveLR2UpdateNumber, resolveLR2UpdateOps } from './updates.ts';

/** A play of 100 notes, all of them judged: 90 PERFECT or GREAT, 6 BAD, 4 POOR. */
function played(exScore: number) {
  const perfect = exScore - 90;
  const score = { ...createEmptyScore(100), perfect, great: 90 - perfect, bad: 6, poor: 4, exScore, score: 123_456 };
  return { ...lr2PlayerStats(score, { combo: 0, maxCombo: 60, gauge: 80 }), missCount: 10 };
}

const judgments = { perfect: 1, great: 2, good: 3, bad: 4, poor: 5 };
const BEFORE: LR2BestRecord = {
  lamp: 'HARD',
  exScore: 150,
  maxCombo: 70,
  missCount: 12,
  playCount: 3,
  score: 99_999,
  judgments,
};

describe('lr2RecordAfter', () => {
  const save = (exScore: number, before?: LR2BestRecord) =>
    lr2RecordAfter(before, { lamp: 'NORMAL', exScore, maxCombo: 60 }, played(exScore));

  it('takes the play as the record of a chart never played', () => {
    expect(save(160)).toMatchObject({
      lamp: 'NORMAL',
      exScore: 160,
      maxCombo: 60,
      missCount: 10,
      playCount: 1,
      score: 123_456,
      judgments: { perfect: 70, great: 20, good: 0, bad: 6, poor: 4 },
    });
  });

  it('keeps each best, with the judgments and the score of the higher EX score', () => {
    expect(save(160, BEFORE)).toMatchObject({
      lamp: 'HARD',
      exScore: 160,
      maxCombo: 70,
      missCount: 10,
      playCount: 4,
      score: 123_456,
      judgments: { perfect: 70 },
    });
    expect(save(140, BEFORE)).toMatchObject({ exScore: 150, missCount: 10, playCount: 4, score: 99_999, judgments });
  });
});

describe('lr2RecordAfter under a record policy', () => {
  const play = { lamp: 'HARD' as const, exScore: 160, maxCombo: 60, lr2ClearOptions: 1 << 24 };
  const policyOf = (option: object) =>
    resolveReplayRecordPolicy({
      chart: { notes: [] },
      play: {
        mode: 'manual',
        rules: createReplayRules('lr2'),
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        end: { reason: 'complete' },
        ...option,
      },
    } as unknown as BeMusicReplay);

  it('moves no score for an assisted play, only its lamp, counts and options', () => {
    const after = lr2RecordAfter(BEFORE, play, played(160), policyOf({ autoScratch: { p1: true, p2: false } }));
    expect(after).toEqual({
      ...BEFORE,
      judgments: { ...judgments, emptyPoor: 0 },
      playCount: 4,
      clearCount: 1,
      lr2ClearOptions: 1 << 24,
    });
  });

  it('adds to the counts alone for a play with a lamp of its own', () => {
    const policy = policyOf({ battle: { mode: 'D-BATTLE', sourceVariant: '7', assist: { p1: false, p2: false } } });
    expect(lr2RecordAfter(BEFORE, play, played(160), policy)).toMatchObject({
      lamp: 'HARD',
      exScore: 150,
      playCount: 4,
    });
    expect(lr2RecordAfter(undefined, play, played(160), policy)).toEqual({
      lamp: 'NO_PLAY',
      playCount: 1,
      clearCount: 1,
      lr2ClearOptions: 0,
    });
  });

  it('leaves the record of a play saved nowhere as it was', () => {
    const policy = { ...policyOf({}), keepsRecord: false };
    expect(lr2RecordAfter(BEFORE, play, played(160), policy)).toBe(BEFORE);
    expect(lr2RecordAfter(undefined, play, played(160), policy)).toBeUndefined();
  });
});

describe('resolveLR2UpdateOps', () => {
  it.each<[string, number, LR2BestRecord | undefined, number[]]>([
    ['a first play', 160, undefined, [LR2_OP.SCORE_UPDATED, LR2_OP.MAX_COMBO_UPDATED]],
    ['a higher score of the same rank', 151, BEFORE, [322, LR2_OP.SCORE_UPDATED, LR2_OP.MIN_BP_UPDATED]],
    ['a higher rank', 160, BEFORE, [322, LR2_OP.SCORE_UPDATED, LR2_OP.MIN_BP_UPDATED, LR2_OP.RANK_UPDATED]],
    ['the same misses', 140, { ...BEFORE, missCount: 10 }, [322]],
    ['a longer combo', 140, { ...BEFORE, missCount: 10, maxCombo: 59 }, [322, LR2_OP.MAX_COMBO_UPDATED]],
    // A record that keeps the lamp alone has no score to have had a rank.
    ['a record without an EX score', 140, { lamp: 'EASY' }, [LR2_OP.SCORE_UPDATED, LR2_OP.MAX_COMBO_UPDATED]],
  ])('lights what %s updated', (_what, exScore, before, expected) => {
    expect(resolveLR2UpdateOps(played(exScore), before).sort((a, b) => a - b)).toEqual(expected);
  });
});

it.each([
  // [number, against the record, on a first play]
  [LR2_NUM.RESULT_EXSCORE_BEFORE, 150, 0],
  [LR2_NUM.RESULT_EXSCORE, 160, 160],
  [LR2_NUM.RESULT_EXSCORE_DIFF, 10, 160],
  [LR2_NUM.RESULT_MAX_COMBO_BEFORE, 70, 0],
  [LR2_NUM.RESULT_MAX_COMBO, 60, 60],
  [LR2_NUM.RESULT_MAX_COMBO_DIFF, -10, 60],
  [LR2_NUM.RESULT_MIN_BP_BEFORE, 12, 0],
  [LR2_NUM.RESULT_MIN_BP, 10, 10],
  [LR2_NUM.RESULT_MIN_BP_DIFF, -2, 10],
  [LR2_NUM.RESULT_RATE_BEFORE, 75, 0],
  [LR2_NUM.RESULT_RATE_BEFORE_AFTERDOT, 0, 0],
  [LR2_NUM.EXSCORE, undefined, undefined],
])('reads the update number %i as %s, and as %s on a first play', (num, value, first) => {
  expect(resolveLR2UpdateNumber(num, played(160), BEFORE)).toBe(value);
  expect(resolveLR2UpdateNumber(num, played(160), undefined)).toBe(first);
});

import type { LaneCoverState } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_OP } from '../runtime-ids.ts';
import {
  BEATORAJA_COVER_OPS,
  BEATORAJA_PLAY_STARTED_OPS,
  beatorajaFastSlowOp,
  resolveBeatorajaConstantOps,
  resolveBeatorajaCoverOps,
  resolveBeatorajaJudgeDisplayOps,
  resolveBeatorajaPlayStartOps,
  resolveBeatorajaPoorBGAOps,
  resolveBeatorajaGaugeTypeOps,
} from './play-ops.ts';

describe('resolveBeatorajaPlayStartOps', () => {
  // Every screen's ops: no online ranking, a play that saves its score, no result flip.
  const SCREEN = [50, 61, 62, 350];

  it('starts loading with the autoplay, gauge, key-mode and trait ops', () => {
    expect(resolveBeatorajaPlayStartOps({ playVariant: '7', autoPlay: false, traits: { longNote: false } })).toEqual([
      ...SCREEN,
      BEATORAJA_OP.AUTOPLAY_OFF,
      BEATORAJA_OP.NOW_LOADING,
      BEATORAJA_OP.REPLAY_OFF,
      BEATORAJA_OP.KEYSONG_7K,
      BEATORAJA_OP.NO_LN,
      // A chart without #DIFFICULTY and #RANK.
      BEATORAJA_OP.DIFFICULTY_UNDEFINED,
      BEATORAJA_OP.JUDGE_NORMAL,
    ]);
    expect(resolveBeatorajaPlayStartOps({ playVariant: '48', autoPlay: true })).toEqual([
      ...SCREEN,
      BEATORAJA_OP.AUTOPLAY_ON,
      BEATORAJA_OP.NOW_LOADING,
      BEATORAJA_OP.KEYSONG_24K_DP,
    ]);
    expect(BEATORAJA_PLAY_STARTED_OPS).toEqual({ on: BEATORAJA_OP.LOADED, off: BEATORAJA_OP.NOW_LOADING });
  });

  it("lights the replay, the BGA setting and the chart's difficulty and judge rank", () => {
    const ops = resolveBeatorajaPlayStartOps({
      playVariant: '7',
      autoPlay: false,
      replay: true,
      bga: false,
      traits: {},
      difficulty: 4,
      judgeRank: 1,
    });
    expect(ops).toEqual([
      ...SCREEN,
      BEATORAJA_OP.AUTOPLAY_OFF,
      BEATORAJA_OP.NOW_LOADING,
      BEATORAJA_OP.REPLAY_PLAYING,
      BEATORAJA_OP.BGA_OFF,
      BEATORAJA_OP.KEYSONG_7K,
      BEATORAJA_OP.LEVEL_ANOTHER,
      BEATORAJA_OP.DIFFICULTY_ANOTHER,
      BEATORAJA_OP.JUDGE_HARD,
    ]);
    expect(resolveBeatorajaPlayStartOps({ playVariant: '7', autoPlay: true, online: true })).toContain(
      BEATORAJA_OP.ONLINE,
    );
    expect(resolveBeatorajaPlayStartOps({ playVariant: '7', autoPlay: true, online: false })).toContain(
      BEATORAJA_OP.OFFLINE,
    );
    // beatoraja's AUTO PLAY is neither a play nor a replay.
    const auto = resolveBeatorajaPlayStartOps({ playVariant: '7', autoPlay: true, bga: true });
    expect(auto).toContain(BEATORAJA_OP.BGA_ON);
    expect(auto).not.toContain(BEATORAJA_OP.REPLAY_OFF);
    expect(auto).not.toContain(BEATORAJA_OP.REPLAY_PLAYING);
  });
});

describe('resolveBeatorajaConstantOps', () => {
  it('lights OPTION_CONSTANT (400) only while CONSTANT is on', () => {
    expect(resolveBeatorajaConstantOps(true)).toEqual([400]);
    expect(resolveBeatorajaConstantOps(false)).toEqual([]);
    expect(resolveBeatorajaConstantOps(undefined)).toEqual([]);
  });
});

describe('resolveBeatorajaJudgeDisplayOps', () => {
  it('hides the judgment display only while the play runs LR2 SILENT', () => {
    expect(resolveBeatorajaJudgeDisplayOps('LR2-SILENT')).toEqual([BEATORAJA_OP.JUDGE_DISPLAY_HIDDEN]);
    for (const mode of ['OFF', 'BEATORAJA', 'LR2-ON', undefined])
      expect(resolveBeatorajaJudgeDisplayOps(mode)).toEqual([]);
  });

  it("hides it while a chart's HIDJUDGE is in force", () => {
    expect(resolveBeatorajaJudgeDisplayOps('OFF', true)).toEqual([BEATORAJA_OP.JUDGE_DISPLAY_HIDDEN]);
    expect(resolveBeatorajaJudgeDisplayOps('LR2-SILENT', true)).toEqual([BEATORAJA_OP.JUDGE_DISPLAY_HIDDEN]);
  });
});

describe('resolveBeatorajaCoverOps', () => {
  const cover = (overrides: Partial<LaneCoverState>): LaneCoverState => ({
    side: '1P',
    sudden: 0,
    suddenOn: false,
    hidden: 0,
    hiddenOn: false,
    lift: 0,
    ...overrides,
  });

  it('lights the lane cover, LIFT and HIDDEN+ ops while on, and the changing op while changing', () => {
    expect(resolveBeatorajaCoverOps(cover({ sudden: 0.3, suddenOn: true, lift: 0.1 }), true)).toEqual([
      BEATORAJA_OP.LANECOVER1_CHANGING,
      BEATORAJA_OP.LANECOVER1_ON,
      BEATORAJA_OP.LIFT1_ON,
    ]);
    // A cover switched off keeps its height but is not drawn.
    expect(resolveBeatorajaCoverOps(cover({ sudden: 0.3 }), false)).toEqual([]);
    // One switched on is, however far it comes (`PlayConfig.isEnablelift`, `isEnablehidden`).
    expect(resolveBeatorajaCoverOps(cover({ suddenOn: true, liftOn: true, hiddenOn: true }), false)).toEqual([
      BEATORAJA_OP.LANECOVER1_ON,
      BEATORAJA_OP.LIFT1_ON,
      BEATORAJA_OP.HIDDEN1_ON,
    ]);
    expect(resolveBeatorajaCoverOps(cover({ lift: 0.1, liftOn: false }), false)).toEqual([]);
    expect(resolveBeatorajaCoverOps(undefined, true)).toEqual([BEATORAJA_OP.LANECOVER1_CHANGING]);
    expect(BEATORAJA_COVER_OPS).toEqual([
      BEATORAJA_OP.LANECOVER1_CHANGING,
      BEATORAJA_OP.LANECOVER1_ON,
      BEATORAJA_OP.LIFT1_ON,
      BEATORAJA_OP.HIDDEN1_ON,
    ]);
  });
});

describe('beatorajaFastSlowOp', () => {
  it("lights each plate's FAST op early and SLOW op late, neither on time", () => {
    expect(beatorajaFastSlowOp(1, -3)).toBe(BEATORAJA_OP.P1_JUDGE_EARLY);
    expect(beatorajaFastSlowOp(1, 4)).toBe(BEATORAJA_OP.P1_JUDGE_LATE);
    expect(beatorajaFastSlowOp(2, -1)).toBe(BEATORAJA_OP.P2_JUDGE_EARLY);
    expect(beatorajaFastSlowOp(2, 1)).toBe(BEATORAJA_OP.P2_JUDGE_LATE);
    expect(beatorajaFastSlowOp(3, -1)).toBe(BEATORAJA_OP.P3_JUDGE_EARLY);
    expect(beatorajaFastSlowOp(3, 1)).toBe(BEATORAJA_OP.P3_JUDGE_LATE);
    expect(beatorajaFastSlowOp(1, 0)).toBeUndefined();
  });

  it('compares whole milliseconds, as beatoraja does', () => {
    expect(beatorajaFastSlowOp(1, -0.9)).toBeUndefined();
    expect(beatorajaFastSlowOp(1, 0.9)).toBeUndefined();
    expect(beatorajaFastSlowOp(1, -1)).toBe(BEATORAJA_OP.P1_JUDGE_EARLY);
    expect(beatorajaFastSlowOp(1, 1)).toBe(BEATORAJA_OP.P1_JUDGE_LATE);
  });
});

it.each([
  ['GROOVE', [42]],
  ['ASSISTED-EASY', [42, 1046]],
  ['DEATH', [43, 1046]],
  ['GRADE', [43]],
  ['COURSE', [43]],
  ['COURSE-EASY', [43]],
  ['GRADE-HARD', [43, 1046]],
  ['COURSE-HARD', [43, 1046]],
  ['GRADE-DEATH', [43, 1046]],
  ['COURSE-DEATH', [43, 1046]],
  [undefined, []],
] as const)('shares the gauge renderer mapping for %s', (type, expected) => {
  expect(resolveBeatorajaGaugeTypeOps(type)).toEqual(expected);
});

describe('resolveBeatorajaPoorBGAOps', () => {
  it("lights one op of each player's pair, the 2P side's only when two players play", () => {
    expect(resolveBeatorajaPoorBGAOps({ p1: false })).toEqual([BEATORAJA_OP.P1_POOR_BGA_OFF]);
    expect(resolveBeatorajaPoorBGAOps({ p1: true })).toEqual([BEATORAJA_OP.P1_POOR_BGA_ON]);
    expect(resolveBeatorajaPoorBGAOps({ p1: true, p2: false })).toEqual([248, 267]);
    expect(resolveBeatorajaPoorBGAOps({ p1: false, p2: true })).toEqual([247, 268]);
  });
});

import { DEFAULT_PLAY_OPTIONS, type PlayOptions } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { LR2_BUTTON, LR2_NUM, LR2_OP, LR2_SLIDER, LR2_TEXT } from '../ids/index.ts';
import {
  addLR2PlayOptionOps,
  isLR2RedGauge,
  lr2TargetName,
  resolveLR2OptionButton,
  stepLR2TargetRate,
  resolveLR2OptionNumber,
  resolveLR2OptionSlider,
  resolveLR2OptionText,
  type LR2OpContext,
  type LR2OpOptions,
} from './options.ts';

function lit(options: LR2OpOptions, context?: LR2OpContext): Set<number> {
  const ops = new Set<number>();
  addLR2PlayOptionOps(ops, options, context);
  return ops;
}

function within(ops: ReadonlySet<number>, from: number, to: number): number[] {
  return [...ops].filter((op) => op >= from && op <= to).sort((a, b) => a - b);
}

describe('addLR2PlayOptionOps', () => {
  it.each<[string, LR2OpOptions, LR2OpContext, number, number, number[]]>([
    // [what, options, context, from, to, the ops lit from … to]
    ['the BGA off', { bga: 'OFF' }, { autoPlay: true }, 40, 41, [LR2_OP.BGA_OFF]],
    ['the BGA on', { bga: 'ON' }, {}, 40, 41, [LR2_OP.BGA_ON]],
    ['the BGA in AUTOPLAY only', { bga: 'AUTOPLAY_ONLY' }, {}, 40, 41, []],
    ['the BGA in AUTOPLAY only, during one', { bga: 'AUTOPLAY_ONLY' }, { autoPlay: true }, 40, 41, [LR2_OP.BGA_ON]],
    ['the BGA in AUTOPLAY only, during a replay', { bga: 'AUTOPLAY_ONLY' }, { replay: true }, 40, 41, [LR2_OP.BGA_ON]],
    ['AUTOPLAY', {}, { autoPlay: true }, 32, 33, [LR2_OP.AUTOPLAY_ON]],
    ['no AUTOPLAY', {}, {}, 32, 33, [LR2_OP.AUTOPLAY_OFF]],
    ['the gauges', { gauge1P: 'EASY', gauge2P: 'G-ATTACK' }, {}, 42, 45, [LR2_OP.GAUGE_1P_NORMAL, LR2_OP.GAUGE_2P_RED]],
    ['a course’s gauge', { gauge1P: 'EASY' }, { course: true }, 42, 45, [LR2_OP.GAUGE_1P_RED, LR2_OP.GAUGE_2P_RED]],
    ['the difficulty filter', {}, {}, 46, 47, [LR2_OP.DIFFICULTY_FILTER_ON]],
    ['EXTRA MODE', { lr2ExtraMode: true }, {}, 52, 53, [LR2_OP.EXTRA_MODE_ON]],
    ['auto scratch', { autoScratch2P: true }, {}, 54, 57, [LR2_OP.AUTO_SCRATCH_1P_OFF, LR2_OP.AUTO_SCRATCH_2P_ON]],
    ['the score graph', { scoreGraph: true }, {}, 38, 39, [LR2_OP.SCORE_GRAPH_ON]],
    ['a replay', {}, { replay: true }, 82, 84, [LR2_OP.REPLAY_PLAYING]],
    ['the BGA size', { bgaSize: 'NORMAL' }, {}, 30, 31, [LR2_OP.BGA_NORMAL]],
    ['a BGA size the skin fixed', { bgaSize: 'NORMAL' }, { customBGASize: true }, 30, 31, []],
  ])('lights %s', (_what, options, context, from, to, expected) => {
    expect(within(lit(options, context), from, to)).toEqual(expected);
  });

  // [options, saves its score, the best lamp it can save], after OpenLR2 `CheckCourseScoreSaveCondition` and
  // `CheckClearLampChallenge`.
  it.each<[LR2OpOptions, boolean, number]>([
    [{}, true, LR2_OP.CLEAR_SAVE_NORMAL],
    [{ gauge1P: 'EASY' }, true, LR2_OP.CLEAR_SAVE_EASY],
    [{ gauge1P: 'HARD' }, true, LR2_OP.CLEAR_SAVE_HARD],
    [{ gauge1P: 'G-ATTACK' }, true, LR2_OP.CLEAR_SAVE_HARD],
    [{ gauge1P: 'DEATH' }, true, LR2_OP.CLEAR_SAVE_FULL_COMBO],
    [{ gauge1P: 'P-ATTACK' }, true, LR2_OP.CLEAR_SAVE_FULL_COMBO],
    // Another ruleset's gauge saves as the LR2 gauge it is nearest to.
    [{ gauge1P: 'beatoraja:EX-HARD' }, true, LR2_OP.CLEAR_SAVE_HARD],
    [{ gauge1P: 'plugout:EX-EASY' }, true, LR2_OP.CLEAR_SAVE_EASY],
    [{ gauge1P: 'plugout:EX-DEATH' }, true, LR2_OP.CLEAR_SAVE_FULL_COMBO],
    [{ gauge1P: 'HARD', autoScratch1P: true }, false, LR2_OP.CLEAR_SAVE_EASY],
    [{ gauge1P: 'HARD', hsFix: 'CONSTANT' }, false, LR2_OP.CLEAR_SAVE_EASY],
    [{ gauge1P: 'HARD', random1P: 'SCATTER' }, false, LR2_OP.CLEAR_SAVE_EASY],
    [{ random1P: 'S-RANDOM' }, true, LR2_OP.CLEAR_SAVE_NORMAL],
    // Auto scratch on 2P assists a double-play chart only.
    [{ autoScratch2P: true }, true, LR2_OP.CLEAR_SAVE_NORMAL],
    [{ lr2AddNotes: 1 }, false, LR2_OP.CLEAR_SAVE_OFF],
    [{ battleMode: 'TWO-PLAYER' }, false, LR2_OP.CLEAR_SAVE_OFF],
    [{ battleMode: 'D-BATTLE' }, false, LR2_OP.CLEAR_SAVE_NORMAL],
    [{ lr2ExtraMode: true }, false, LR2_OP.CLEAR_SAVE_NORMAL],
  ])('reads what %o can save', (options, savesScore, clearOp) => {
    expect(within(lit(options), 60, 66)).toEqual([savesScore ? LR2_OP.SCORE_SAVE_ON : LR2_OP.SCORE_SAVE_OFF, clearOp]);
  });

  it('saves no score of a replay, nor of auto scratch on 2P in double play', () => {
    expect(lit({}, { replay: true }).has(LR2_OP.SCORE_SAVE_OFF)).toBe(true);
    expect(lit({ autoScratch2P: true }, { doublePlay: true }).has(LR2_OP.SCORE_SAVE_OFF)).toBe(true);
  });
});

it.each<[string, boolean]>([
  ['GROOVE', false],
  ['EASY', false],
  ['ASSIST-EASY', false],
  ['HARD', true],
  ['DEATH', true],
  ['P-ATTACK', true],
  ['G-ATTACK', true],
  ['EX-HARD', true],
  ['beatoraja:HARD', true],
  ['plugout:EX-DEATH', true],
  ['plugout:EX-GROOVE', false],
  // The ids a play reports.
  ['NORMAL', false],
  ['EX-EASY', false],
  ['HAZARD', true],
  ['EXCLASS', true],
  ['COURSE-HAZARD', true],
])('reads the %s gauge as red: %s', (gauge, red) => {
  expect(isLR2RedGauge(gauge)).toBe(red);
});

describe('option numbers and sliders', () => {
  const options = {
    hiSpeed: 2.5,
    judgeTimingMs: -7,
    shutter: 0.35,
    laneCover: true,
    lift1P: 0.1,
    lift2P: 0.2,
    liftOn1P: true,
    liftOn2P: false,
    scoreTargetRate: 85,
  };
  it.each([
    [LR2_NUM.HISPEED_1P, 250],
    [LR2_NUM.HISPEED_2P, 250],
    [LR2_NUM.JUDGE_TIMING, -7],
    [LR2_NUM.TARGET_RATE, 85],
    [LR2_NUM.LANE_COVER_1P, 35],
    [LR2_NUM.LANE_COVER_2P, 35],
    [LR2_NUM.LIFT_1P, 10],
    // Both sides share the 1P lift outside a two-player BATTLE.
    [LR2_NUM.LIFT_2P, 10],
    [LR2_NUM.EXSCORE, undefined],
  ])('reads number %i as %s', (num, value) => {
    expect(resolveLR2OptionNumber(num, options)).toBe(value);
  });

  it.each([
    [LR2_SLIDER.HISPEED_1P, 240 / 980, 0],
    [LR2_SLIDER.HISPEED_2P, 240 / 980, 0],
    [LR2_SLIDER.LANE_COVER_1P, 0.35, 0],
    [LR2_SLIDER.LANE_COVER_2P, 0.35, 0],
    [LR2_SLIDER.LIFT_1P, 0.1, 0],
    [LR2_SLIDER.LIFT_2P, 0.1, 0],
  ])('places slider %i at %d, and at %d with everything off', (type, value, off) => {
    expect(resolveLR2OptionSlider(type, options)).toBeCloseTo(value);
    const none = { ...options, hiSpeed: 0.1, laneCover: false, liftOn1P: false };
    expect(resolveLR2OptionSlider(type, none)).toBeCloseTo(off);
  });

  it('gives 2P a lift of its own in a two-player BATTLE', () => {
    const battle = { ...options, battleMode: 'TWO-PLAYER' as const };
    expect(resolveLR2OptionNumber(LR2_NUM.LIFT_2P, battle)).toBe(20);
    // Its lift is put away.
    expect(resolveLR2OptionSlider(LR2_SLIDER.LIFT_2P, battle)).toBe(0);
  });
});

describe('option labels and buttons', () => {
  it('names the HS-FIX setting on text 74', () => {
    // OpenLR2 `SetObjectStrings_SongSelect`.
    expect(resolveLR2OptionText(LR2_TEXT.OPTION_SCROLL_TYPE, { hsFix: 'MAXBPM' }, undefined)).toBe('MAXBPM');
    expect(resolveLR2OptionText(LR2_TEXT.OPTION_SCROLL_TYPE, DEFAULT_PLAY_OPTIONS, undefined)).toBe(
      DEFAULT_PLAY_OPTIONS.hsFix,
    );
  });

  it('answers nothing for an option a screen does not have', () => {
    expect(resolveLR2OptionText(LR2_TEXT.OPTION_GAUGE_1P, {}, undefined)).toBeUndefined();
    expect(resolveLR2OptionButton(LR2_BUTTON.GAUGE_1P, {})).toBeUndefined();
    expect(resolveLR2OptionButton(LR2_BUTTON.DIFFICULTY_FILTER_ALL, {})).toBeUndefined();
    expect(resolveLR2OptionButton(9999, DEFAULT_PLAY_OPTIONS)).toBeUndefined();
  });

  it.each<[PlayOptions['scoreTarget'], string | undefined, number]>([
    ['RATE_AAA', 'RANK AAA', 2],
    ['RATE_AA', 'RANK AA', 3],
    ['RATE_A', 'RANK A', 4],
    ['SCORE_RATE', '85%', 5],
    ['IR_RANK_1', 'IR TOP', 6],
    ['IR_NEXT_1', 'IR NEXT', 7],
    ['MAX', undefined, 0],
  ])('names the target %s %s, on cell %i of button 77', (scoreTarget, name, cell) => {
    expect(lr2TargetName({ scoreTarget, scoreTargetRate: 85 })).toBe(name);
    expect(resolveLR2OptionButton(LR2_BUTTON.TARGET, { scoreTarget })).toBe(cell);
  });
});

describe('stepLR2TargetRate', () => {
  it('goes round between 50 and 100 %', () => {
    expect(stepLR2TargetRate(75, 1)).toBe(76);
    expect(stepLR2TargetRate(75, -1)).toBe(74);
    expect(stepLR2TargetRate(100, 1)).toBe(50);
    expect(stepLR2TargetRate(50, -1)).toBe(100);
    // A rate the Options dialog set outside the range comes back into it.
    expect(stepLR2TargetRate(20, 1)).toBe(100);
    expect(stepLR2TargetRate(20, -1)).toBe(100);
  });
});

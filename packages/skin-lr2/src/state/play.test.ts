import { createEmptyScore, type ScoreSummary } from '@be-music/player-engine/ruleset';
import { DEFAULT_PLAY_OPTIONS, type LaneCoverState } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { LR2_BARGRAPH, LR2_BUTTON, LR2_NUM, LR2_OP, LR2_SLIDER, LR2_TEXT, LR2_TIMER } from '../ids/index.ts';
import {
  isLR2AutoLane,
  resolveLR2GaugeRangeOp,
  resolveLR2GaugeTypeOps,
  resolveLR2LaneTimer,
  resolveLR2PlayKeyModeOp,
  resolveLR2PlayKeyModeOps,
  resolveLR2PlayState,
  resolveLR2PlayTimers,
  resolveLR2RankOp,
  type LR2PlayFrame,
  type LR2PlaySetup,
} from './play.ts';
import { makeChartWith } from './test-support.ts';

const SETUP: LR2PlaySetup = {
  chart: makeChartWith({ difficulty: 3 }, { title: 'T', artist: 'A', bpm: 150, playLevel: 9 }),
  lanes: { playVariant: '7', channels: ['11', '12', '16', '18'] },
  features: { longNote: true, bpmChange: false, bga: true },
  options: {
    autoPlay: false,
    autoScratch1P: true,
    autoScratch2P: false,
    scoreGraph: true,
    bga: 'ON',
    bgaSize: 'EXTEND',
  },
  gauge: 'GROOVE',
};

function score(overrides: Partial<ScoreSummary> = {}): ScoreSummary {
  return { ...createEmptyScore(100), ...overrides };
}

function frame(overrides: Partial<LR2PlayFrame> = {}): LR2PlayFrame {
  return {
    play: { gauge: 54, combo: 12, maxCombo: 30, view: { hiSpeed: { player: 2.5 } } },
    score: score(),
    seconds: 75,
    time: { playedSeconds: 75, lengthSeconds: 120 },
    ...overrides,
  };
}

describe('resolveLR2PlayState ops', () => {
  it('lights REPLAY PLAYING (op 84) for a replay played back, REPLAY OFF (op 82) otherwise', () => {
    const live = resolveLR2PlayState(SETUP, frame()).ops;
    expect(live.has(LR2_OP.REPLAY_OFF)).toBe(true);
    expect(live.has(LR2_OP.REPLAY_PLAYING)).toBe(false);
    const replay = resolveLR2PlayState({ ...SETUP, replay: true }, frame()).ops;
    expect(replay.has(LR2_OP.REPLAY_PLAYING)).toBe(true);
    expect(replay.has(LR2_OP.REPLAY_OFF)).toBe(false);
  });

  it('lights per-side judgment gates used by LITONE4 lasers, including the initial miss state', () => {
    const initial = resolveLR2PlayState(SETUP, frame()).ops;
    expect(initial.has(LR2_OP.JUDGE_1P_MISS)).toBe(true);
    const judged = resolveLR2PlayState(SETUP, frame({ judgments: { '1P': 'PERFECT', '2P': 'BAD' } })).ops;
    expect(judged.has(LR2_OP.JUDGE_1P_PERFECT)).toBe(true);
    expect(judged.has(LR2_OP.JUDGE_2P_BAD)).toBe(true);
    expect(judged.has(LR2_OP.JUDGE_1P_MISS)).toBe(false);
    expect(judged.has(LR2_OP.JUDGE_2P_PERFECT)).toBe(false);
  });

  it('lights the play’s fixed ops from its setup', () => {
    const { ops } = resolveLR2PlayState(SETUP, frame());
    for (const op of [
      LR2_OP.PLAYABLE_BAR,
      LR2_OP.EXTRA_MODE_OFF,
      // Auto scratch is an assist: LR2 saves no score with it and the EASY lamp at best.
      LR2_OP.SCORE_SAVE_OFF,
      LR2_OP.CLEAR_SAVE_EASY,
      LR2_OP.AUTO_SCRATCH_1P_ON,
      LR2_OP.AUTO_SCRATCH_2P_OFF,
      LR2_OP.GAUGE_1P_NORMAL,
      LR2_OP.GAUGE_2P_NORMAL,
      LR2_OP.SCORE_GRAPH_ON,
      LR2_OP.BGA_ON,
      LR2_OP.BGA_EXTEND,
      LR2_OP.AUTOPLAY_OFF,
      LR2_OP.KEYS_7,
      LR2_OP.HAS_LN,
      LR2_OP.NO_BPM_CHANGE,
      LR2_OP.HAS_BGA,
      LR2_OP.NO_STAGEFILE,
      LR2_OP.LOADED,
    ]) {
      expect(ops.has(op)).toBe(true);
    }
  });

  it('lights what LR2 reads off the bar chosen on select: the difficulty, the record, the folder, the readme', () => {
    const { ops } = resolveLR2PlayState(
      {
        ...SETUP,
        chart: makeChartWith({ difficulty: 3 }, { playLevel: 13, totalNotes: 100 }),
        record: { lamp: 'FULL_COMBO', exScore: 160 },
        rival: { exScore: 120, lamp: 'EASY' },
        ranking: { players: 3, clearedPlayers: 2 },
        readme: true,
        replayExists: true,
      },
      frame(),
    );
    for (const op of [
      LR2_OP.SONG_BAR,
      LR2_OP.NO_PANEL,
      LR2_OP.LAMP_FULL_COMBO,
      LR2_OP.BEST_RANK_AAA + 1,
      LR2_OP.DIFFICULTY_HYPER,
      LR2_OP.HAS_TEXT,
      LR2_OP.HAS_REPLAY,
      LR2_OP.JUDGE_NORMAL,
      LR2_OP.NO_RANDOM,
      LR2_OP.LEVEL_OVER,
      LR2_OP.ONLINE,
      LR2_OP.IR_LOADED,
      LR2_OP.RANKING_HIDDEN,
      LR2_OP.GHOST_BATTLE_OFF,
      LR2_OP.RIVAL_SCORE_SHOWN,
    ]) {
      expect(ops.has(op), `op ${op}`).toBe(true);
    }
    expect(ops.has(LR2_OP.DIFFICULTY_UNDEFINED)).toBe(false);
    expect(ops.has(LR2_OP.OFFLINE)).toBe(false);
  });

  it.each([
    [undefined, LR2_OP.RESULT_FLIP_OFF, LR2_OP.RESULT_FLIP_ON],
    [false, LR2_OP.RESULT_FLIP_OFF, LR2_OP.RESULT_FLIP_ON],
    [true, LR2_OP.RESULT_FLIP_ON, LR2_OP.RESULT_FLIP_OFF],
  ])('reads #FLIPRESULT %s as op %i', (flipResult, lit, unlit) => {
    const { ops } = resolveLR2PlayState({ ...SETUP, ...(flipResult !== undefined ? { flipResult } : {}) }, frame());
    expect(ops.has(lit)).toBe(true);
    expect(ops.has(unlit)).toBe(false);
  });

  it('lights the miss layer of each side for the second after its miss', () => {
    const idle = resolveLR2PlayState(SETUP, frame()).ops;
    expect([247, 248, 267, 268].map((op) => idle.has(op))).toEqual([true, false, true, false]);
    const missed = resolveLR2PlayState(SETUP, frame({ missShown: { '1P': true } })).ops;
    expect([247, 248, 267, 268].map((op) => missed.has(op))).toEqual([false, true, true, false]);
  });

  it('lights the lane cover ops while it is moved (270 / 271) and unless it was put away (274 / 275)', () => {
    const covers = (suddenOn: boolean, lift = 0) => [
      { side: '1P' as const, sudden: 0.3, suddenOn, hidden: 0, hiddenOn: false, lift },
    ];
    const play = (suddenOn: boolean, lift = 0) => ({
      ...frame().play,
      view: { hiSpeed: { player: 1 }, covers: covers(suddenOn, lift) },
    });
    const covered = { ...SETUP, options: { ...SETUP.options, laneCover: true } };
    const lit = (setup: LR2PlaySetup, overrides: Partial<LR2PlayFrame>) =>
      [270, 271, 274, 275].map((op) => resolveLR2PlayState(setup, frame(overrides)).ops.has(op));
    expect(lit(SETUP, {})).toEqual([false, false, true, true]);
    expect(lit(covered, { play: play(true), coverKeysHeld: { '1P': true } })).toEqual([true, false, true, true]);
    // One player's 2P buttons move the same cover; in a two-player BATTLE they are the other player's.
    expect(lit(covered, { play: play(true), coverKeysHeld: { '2P': true } })).toEqual([true, true, true, true]);
    const secondPlayer = { play: play(true), score: score({}) };
    expect(lit(covered, { play: play(true), coverKeysHeld: { '2P': true }, secondPlayer })).toEqual([
      false,
      true,
      true,
      true,
    ]);
    // Without a cover or a lift there is nothing to move.
    expect(lit(covered, { play: play(false), coverKeysHeld: { '1P': true } })).toEqual([false, false, false, false]);
    expect(lit(covered, { play: play(false, 0.1), coverKeysHeld: { '1P': true } })).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(lit(covered, { play: play(false) })).toEqual([false, false, false, false]);
  });

  it('lights the ranks over every note and who is ahead of the target', () => {
    const { ops } = resolveLR2PlayState(
      SETUP,
      frame({
        score: score({ perfect: 60, exScore: 120 }),
        target: { exScore: 100, finalEXScore: 178 },
      }),
    );
    // 120 of 200 secures B; over the 60 notes judged it is AAA.
    for (const op of [LR2_OP.RANK_1P_AAA, 223, 303, 314, 343, LR2_OP.RESULT_WIN]) {
      expect(ops.has(op), `op ${op}`).toBe(true);
    }
    expect(ops.has(222)).toBe(false);
    const start = resolveLR2PlayState(SETUP, frame()).ops;
    for (const op of [LR2_OP.RANK_SECURED_AAA + 7, 308, 318, 347, LR2_OP.RESULT_DRAW]) {
      expect(start.has(op), `op ${op}`).toBe(true);
    }
  });

  it('leaves the rank before and the updates (320-335) to the result', () => {
    const { ops } = resolveLR2PlayState({ ...SETUP, record: { lamp: 'EASY', exScore: 20 } }, frame());
    expect([...ops].filter((op) => op >= 320 && op <= 335)).toEqual([]);
  });

  it('keeps the setup’s ops per setup object', () => {
    const setup = { ...SETUP };
    const first = resolveLR2PlayState(setup, frame({ missShown: { '1P': true } })).ops;
    const second = resolveLR2PlayState(setup, frame()).ops;
    expect(first.has(248)).toBe(true);
    expect(second.has(248)).toBe(false);
  });

  it('reports a course stage’s gauge as the red one and keeps a skin’s own BGA size', () => {
    const { ops } = resolveLR2PlayState({ ...SETUP, courseGauge: true, customOps: [LR2_OP.BGA_NORMAL, 905] }, frame());
    expect(ops.has(LR2_OP.GAUGE_1P_RED)).toBe(true);
    expect(ops.has(LR2_OP.BGA_NORMAL)).toBe(true);
    expect(ops.has(LR2_OP.BGA_EXTEND)).toBe(false);
    expect(ops.has(905)).toBe(true);
  });

  it('lights the frame’s ops: loading, the rank so far and the gauge range', () => {
    const loading = resolveLR2PlayState(SETUP, frame({ loaded: false })).ops;
    expect(loading.has(LR2_OP.LOADING)).toBe(true);
    expect(loading.has(LR2_OP.LOADED)).toBe(false);
    const { ops } = resolveLR2PlayState(SETUP, frame({ score: score({ perfect: 90, exScore: 180 }) }));
    expect(ops.has(LR2_OP.RANK_1P_AAA)).toBe(true);
    expect(ops.has(LR2_OP.GAUGE_1P_50_59)).toBe(true);
  });

  it('lights the course ops and moves a NONSTOP play’s stage ops to the stage it shows', () => {
    const course = {
      kind: 'nonstop' as const,
      title: 'Course',
      stages: [{ title: 'one' }, { title: 'two' }, { title: 'three' }],
      stageIndex: 0,
    };
    const first = resolveLR2PlayState({ ...SETUP, course }, frame({ nonstopStage: 0 }));
    expect(first.ops.has(LR2_OP.COURSE_NONSTOP)).toBe(true);
    expect(first.ops.has(LR2_OP.COURSE_STAGE1)).toBe(true);
    expect(first.text(LR2_TEXT.TITLE)).toBe('T');
    const second = resolveLR2PlayState({ ...SETUP, course }, frame({ nonstopStage: 1 }));
    expect(second.ops.has(LR2_OP.COURSE_STAGE1)).toBe(false);
    expect(second.ops.has(LR2_OP.COURSE_STAGE2)).toBe(true);
    expect(second.text(LR2_TEXT.TITLE)).toBe('two');
  });
});

describe('resolveLR2PlayState numbers', () => {
  it('reads the score, combo, gauge, judgement counts, time and BPM', () => {
    const state = resolveLR2PlayState(
      SETUP,
      frame({
        score: score({ perfect: 50, great: 10, poor: 3, exScore: 110, score: 120000 }),
        displayedScore: 119_999.6,
        bpm: 151,
        fps: 59.6,
      }),
    );
    expect(state.number(LR2_NUM.HISPEED_1P)).toBe(250);
    expect(state.number(LR2_NUM.FPS)).toBe(60);
    // The judge timing reads 0 until the frame carries the live value an automatic adjustment moves.
    expect(state.number(LR2_NUM.JUDGE_TIMING)).toBe(0);
    expect(resolveLR2PlayState(SETUP, frame({ judgeTimingMs: 7 })).number(LR2_NUM.JUDGE_TIMING)).toBe(7);
    expect(state.number(LR2_NUM.SCORE)).toBe(120000);
    expect(state.number(LR2_NUM.EXSCORE)).toBe(110);
    expect(state.number(LR2_NUM.COMBO)).toBe(12);
    expect(state.number(LR2_NUM.MAX_COMBO)).toBe(30);
    expect(state.number(LR2_NUM.NOTES)).toBe(100);
    expect(state.number(LR2_NUM.GAUGE)).toBe(54);
    expect(state.number(LR2_NUM.PERFECT)).toBe(50);
    expect(state.number(LR2_NUM.POOR)).toBe(3);
    expect(state.number(LR2_NUM.TOTAL_RATE)).toBe(55);
    // 102 is the score rate, not the frame rate: 110 of the 126 points of the 63 notes judged, 87.30 %.
    expect(state.number(LR2_NUM.SCORE_RATE)).toBe(87);
    expect(state.number(LR2_NUM.SCORE_RATE_AFTERDOT)).toBe(30);
    expect(state.number(LR2_NUM.PLAY_MINUTE)).toBe(1);
    expect(state.number(LR2_NUM.PLAY_SECOND)).toBe(15);
    expect(state.number(LR2_NUM.REMAINING_SECOND)).toBe(45);
    // The readouts follow the time played, not the chart second: 75 s into a 120 s chart at tempo 0.5.
    const slowed = resolveLR2PlayState(SETUP, frame({ time: { playedSeconds: 150, lengthSeconds: 240 } }));
    expect(slowed.number(LR2_NUM.PLAY_MINUTE)).toBe(2);
    expect(slowed.number(LR2_NUM.PLAY_SECOND)).toBe(30);
    expect(slowed.number(LR2_NUM.REMAINING_MINUTE)).toBe(1);
    expect(slowed.number(LR2_NUM.REMAINING_SECOND)).toBe(30);
    expect(state.number(LR2_NUM.BPM)).toBe(151);
    expect(resolveLR2PlayState(SETUP, frame()).number(LR2_NUM.BPM)).toBe(150);
    // 110 of 200 points is rank 4 (C): B's border is floor(200 × 5 / 9) = 111, one point away.
    expect(state.number(LR2_NUM.NEXT_RANK_DIFF)).toBe(-1);
    expect(state.number(LR2_NUM.NEXT_RANK_DIFF_ALT)).toBe(-1);
  });

  it('reads LR2’s distance to the next rank on 109 / 154: negative, toward the maximum from AAA', () => {
    const diff = (exScore: number, total = 100): number | undefined =>
      resolveLR2PlayState(SETUP, frame({ score: { ...createEmptyScore(total), exScore } })).number(
        LR2_NUM.NEXT_RANK_DIFF,
      );
    // F counts down to E's border (floor(200 × 2 / 9) = 44), from no score as well.
    expect(diff(0)).toBe(-44);
    expect(diff(30)).toBe(-14);
    // AA counts down to AAA's border (floor(200 × 8 / 9) = 177), and AAA to the maximum.
    expect(diff(156)).toBe(-21);
    expect(diff(178)).toBe(-22);
    expect(diff(199)).toBe(-1);
    // 0 at the maximum and on a chart without notes.
    expect(diff(200)).toBe(0);
    expect(diff(0, 0)).toBe(0);
  });

  it('counts the whole course in the combo numbers of an expert or grade course', () => {
    const course = { kind: 'grade' as const, title: 'Dan', stages: [{ title: 'one', level: 11 }], stageIndex: 0 };
    const play = { ...frame().play, courseCombo: { combo: 412, maxCombo: 500 } };
    const grade = resolveLR2PlayState({ ...SETUP, course }, frame({ play }));
    expect(grade.number(LR2_NUM.COMBO)).toBe(412);
    expect(grade.number(LR2_NUM.MAX_COMBO)).toBe(500);
    expect(grade.number(LR2_NUM.COURSE_STAGE1_LEVEL)).toBe(11);
    const nonstop = resolveLR2PlayState({ ...SETUP, course: { ...course, kind: 'nonstop' } }, frame({ play }));
    expect(nonstop.number(LR2_NUM.COMBO)).toBe(12);
  });
});

describe('resolveLR2PlayState two-player BATTLE', () => {
  const BATTLE: LR2PlaySetup = { ...SETUP, options: { ...SETUP.options, battleMode: 'TWO-PLAYER' }, gauge2P: 'HARD' };
  const second = {
    play: { gauge: 37, combo: 4, maxCombo: 9 },
    score: score({ perfect: 20, great: 5, exScore: 45, score: 50000 }),
  };

  it('reads the 2P player on numbers 120-136 and the EX score gap on 108 / 128', () => {
    const state = resolveLR2PlayState(BATTLE, frame({ score: score({ exScore: 60 }), secondPlayer: second }));
    expect(state.number(LR2_NUM.SCORE_2P)).toBe(50000);
    expect(state.number(LR2_NUM.EXSCORE_2P)).toBe(45);
    expect(state.number(LR2_NUM.COMBO_2P)).toBe(4);
    expect(state.number(LR2_NUM.MAX_COMBO_2P)).toBe(9);
    expect(state.number(LR2_NUM.NOTES_2P)).toBe(100);
    // LR2 draws both gauges in steps of 2.
    expect(state.number(LR2_NUM.GAUGE_2P)).toBe(36);
    expect(state.number(LR2_NUM.PERFECT_2P)).toBe(20);
    expect(state.number(LR2_NUM.GREAT_2P)).toBe(5);
    // 45 of the 50 points of the 25 notes judged; 45 of 200 over every note.
    expect(state.number(LR2_NUM.SCORE_RATE_2P)).toBe(90);
    expect(state.number(LR2_NUM.TOTAL_RATE_2P)).toBe(22);
    expect(state.number(LR2_NUM.TOTAL_RATE_AFTERDOT_2P)).toBe(50);
    expect(state.number(LR2_NUM.EXSCORE_DIFF)).toBe(15);
    expect(state.number(LR2_NUM.EXSCORE_DIFF_2P)).toBe(-15);
    // Without a second player and a target LR2 reads 0.
    expect(resolveLR2PlayState(SETUP, frame()).number(LR2_NUM.SCORE_2P)).toBe(0);
  });

  it('fills the second player with the target outside a BATTLE', () => {
    const state = resolveLR2PlayState(
      SETUP,
      frame({ score: score({ perfect: 40, great: 10, exScore: 90 }), target: { exScore: 80, finalEXScore: 160 } }),
    );
    expect(state.number(LR2_NUM.EXSCORE_2P)).toBe(80);
    expect(state.number(LR2_NUM.PERFECT_2P)).toBe(30);
    expect(state.number(LR2_NUM.GREAT_2P)).toBe(20);
    expect(state.number(LR2_NUM.EXSCORE_DIFF)).toBe(10);
    expect(state.number(LR2_NUM.EXSCORE_DIFF_2P)).toBe(-10);
    expect(state.bargraph(LR2_BARGRAPH.EXSCORE_2P)).toBe(0.4);
  });

  it('lights the battle ops, the 2P gauge type, rank and gauge range', () => {
    const { ops } = resolveLR2PlayState(BATTLE, frame({ secondPlayer: second }));
    for (const op of [
      LR2_OP.BATTLE,
      LR2_OP.DOUBLE_OR_BATTLE,
      LR2_OP.GHOST_BATTLE_OR_BATTLE,
      LR2_OP.GAUGE_1P_NORMAL,
      LR2_OP.GAUGE_2P_RED,
      LR2_OP.RANK_2P_AAA,
      LR2_OP.GAUGE_2P_0_9 + 3,
    ])
      expect(ops.has(op)).toBe(true);
    expect(ops.has(LR2_OP.DOUBLE)).toBe(false);
    expect(ops.has(LR2_OP.GAUGE_2P_NORMAL)).toBe(false);
  });

  it('keeps the source chart’s key-mode op: 7 KEYS in BATTLE, 7 and 14 KEYS in D-BATTLE', () => {
    const lanes = { playVariant: '14' as const, channels: ['11', '18', '21', '28'], battleSourceVariant: '7' as const };
    expect(resolveLR2PlayKeyModeOps(lanes, 'TWO-PLAYER')).toEqual([LR2_OP.KEYS_7]);
    expect(resolveLR2PlayKeyModeOps(lanes, 'D-BATTLE')).toEqual([LR2_OP.KEYS_7, LR2_OP.KEYS_14]);
    expect(resolveLR2PlayKeyModeOps({ ...lanes, battleSourceVariant: '5' }, 'SP-TO-DP')).toEqual([
      LR2_OP.KEYS_5,
      LR2_OP.KEYS_10,
    ]);
    // A DP chart's BATTLE (COUPLE) and SP TO DP keep the DP op.
    expect(resolveLR2PlayKeyModeOps({ ...lanes, battleSourceVariant: '14' }, 'SP-TO-DP')).toEqual([LR2_OP.KEYS_14]);
    expect(resolveLR2PlayKeyModeOps({ playVariant: '14', channels: lanes.channels }, undefined)).toEqual([
      LR2_OP.KEYS_14,
    ]);
  });

  it('lights op 10 and 12 for D-BATTLE and EXTRA MODE from its option', () => {
    const setup = { ...SETUP, options: { ...SETUP.options, battleMode: 'D-BATTLE' as const, lr2ExtraMode: true } };
    const { ops } = resolveLR2PlayState(setup, frame());
    expect([LR2_OP.DOUBLE, LR2_OP.DOUBLE_OR_BATTLE, LR2_OP.EXTRA_MODE_ON].every((op) => ops.has(op))).toBe(true);
    expect(ops.has(LR2_OP.BATTLE) || ops.has(LR2_OP.EXTRA_MODE_OFF)).toBe(false);
  });
});

describe('resolveLR2PlayState values off the setup', () => {
  const setup: LR2PlaySetup = {
    ...SETUP,
    chart: makeChartWith({ difficulty: 3 }, { bpm: 150, playLevel: 9, totalNotes: 100 }),
    options: {
      ...DEFAULT_PLAY_OPTIONS,
      autoPlay: false,
      shutter: 0.3,
      laneCover: true,
      random1P: 'MIRROR',
      scoreTarget: 'RATE_AA',
    },
    record: { lamp: 'HARD', exScore: 150, maxCombo: 77, missCount: 6, playCount: 12 },
    rival: { name: 'RIVAL', exScore: 140, lamp: 'EASY' },
    bpmRange: { min: 75, max: 300 },
    gaugeTotal: 260.8,
    laneLayouts: { '1P': 7_654_321 },
    playerName: 'ME',
  };

  it.each([
    // [number, value]
    [LR2_NUM.PLAY_LEVEL, 9],
    [LR2_NUM.PLAY_LEVEL_ALT, 9],
    [LR2_NUM.FOLDER_LEVEL_HYPER, 9],
    [LR2_NUM.FOLDER_LEVEL_ANOTHER, -1],
    [LR2_NUM.BEST_EXSCORE, 150],
    [LR2_NUM.BEST_RATE, 75],
    [LR2_NUM.BEST_MAX_COMBO, 77],
    [LR2_NUM.BEST_MIN_BP, 6],
    [LR2_NUM.PLAY_COUNT, 12],
    [LR2_NUM.MAX_BPM, 300],
    [LR2_NUM.MIN_BPM, 75],
    [LR2_NUM.MAX_BPM_ALT, 300],
    [LR2_NUM.MIN_BPM_ALT, 75],
    [LR2_NUM.RIVAL_EXSCORE_DIFF, 10],
    [LR2_NUM.GAUGE_TOTAL, 260],
    [LR2_NUM.LANE_LAYOUT_1P, 7_654_321],
    [LR2_NUM.LANE_LAYOUT_2P, 0],
    [LR2_NUM.COURSE_STAGE1_LEVEL, -1],
    [LR2_NUM.YEAR, undefined],
    [9999, undefined],
  ])('reads number %i as %s', (num, value) => {
    expect(resolveLR2PlayState(setup, frame()).number(num)).toBe(value);
  });

  it('reads the option buttons and labels, the target, the player and the record’s graphs', () => {
    const state = resolveLR2PlayState(setup, frame());
    expect(state.button(LR2_BUTTON.RANDOM_1P)).toBe(1);
    expect(state.button(LR2_BUTTON.LANE_COVER)).toBe(1);
    expect(state.button(9999)).toBeUndefined();
    expect(resolveLR2PlayState(SETUP, frame()).button(LR2_BUTTON.RANDOM_1P)).toBeUndefined();
    expect(state.text(LR2_TEXT.OPTION_RANDOM_1P)).toBe('MIRROR');
    expect(state.text(LR2_TEXT.RIVAL)).toBe('RANK AA');
    expect(state.text(LR2_TEXT.PLAYER)).toBe('ME');
    const ghost = frame({ target: { exScore: 0, finalEXScore: 1, name: 'GHOST' } });
    expect(resolveLR2PlayState(setup, ghost).text(LR2_TEXT.RIVAL)).toBe('GHOST');
    expect(state.bargraph(LR2_BARGRAPH.BEST_EXSCORE)).toBe(0.75);
    expect(state.bargraph(LR2_BARGRAPH.BEST_MAX_COMBO)).toBe(0.77);
    expect(state.bargraph(LR2_BARGRAPH.PLAY_LEVEL)).toBeCloseTo(9 / 9);
  });
});

describe('resolveLR2PlayState values off the frame', () => {
  it('reads the BPM whole, and the number rolled for the frame while it is not above 0', () => {
    const bpm = (overrides: Partial<LR2PlayFrame>) => resolveLR2PlayState(SETUP, frame(overrides)).number(LR2_NUM.BPM);
    expect(bpm({ bpm: 173.9 })).toBe(173);
    expect(bpm({ bpm: 149.9999999 })).toBe(150);
    expect(bpm({ bpm: -120, rolledBPM: 573 })).toBe(573);
    expect(bpm({ bpm: 0 })).toBe(0);
  });

  it('reads the loading progress on number 165 and bar graph 2', () => {
    const read = (overrides: Partial<LR2PlayFrame>) => {
      const state = resolveLR2PlayState(SETUP, frame(overrides));
      return [state.number(LR2_NUM.LOADING_PROGRESS), state.bargraph(LR2_BARGRAPH.LOADING_PROGRESS)];
    };
    expect(read({})).toEqual([100, 1]);
    expect(read({ loaded: false })).toEqual([0, 0]);
    expect(read({ loaded: false, loadProgress: 0.42 })).toEqual([42, 0.42]);
  });

  it('counts an empty POOR in the POORs shown and not in the notes judged', () => {
    const counted = score({ perfect: 8, poor: 5, emptyPoor: 3, exScore: 16 });
    const state = resolveLR2PlayState(SETUP, frame({ score: counted, judgedPoor: 2 }));
    expect(state.number(LR2_NUM.POOR)).toBe(5);
    expect(state.number(LR2_NUM.SCORE_RATE)).toBe(80);
  });

  it('counts a mine hit in the POORs shown, and not in the notes judged or the combo breaks', () => {
    // 1 BAD, 1 missed note, 2 mine hits and 3 empty POORs.
    const counted = score({ perfect: 8, bad: 1, poor: 6, minePoor: 2, emptyPoor: 3, exScore: 16 });
    const state = resolveLR2PlayState(SETUP, frame({ score: counted, judgedPoor: 3 }));
    expect(state.number(LR2_NUM.POOR)).toBe(6);
    expect(state.number(LR2_NUM.IR_HARD_COUNT)).toBe(2);
    expect(state.number(LR2_NUM.IR_FULL_COMBO_COUNT)).toBe(10);
  });

  it('reads the best record’s pace on 150 / 152 / 155 and bar graphs 12 / 13', () => {
    const state = resolveLR2PlayState(
      SETUP,
      frame({ score: score({ exScore: 50 }), best: { exScore: 45, finalEXScore: 170 } }),
    );
    expect(state.number(LR2_NUM.HIGH_SCORE)).toBe(45);
    expect(state.number(LR2_NUM.HIGH_SCORE_DIFF)).toBe(5);
    expect(state.number(LR2_NUM.HIGH_SCORE_RATE)).toBe(22);
    expect(state.number(LR2_NUM.HIGH_SCORE_RATE_AFTERDOT)).toBe(50);
    expect(state.bargraph(LR2_BARGRAPH.HIGH_SCORE)).toBe(0.225);
    expect(state.bargraph(LR2_BARGRAPH.HIGH_SCORE_FINAL)).toBe(0.85);
  });

  it('reads the lane cover and the lift of the running play, 0 while they are put away', () => {
    const cover = { side: '1P' as const, sudden: 0.35, suddenOn: true, hidden: 0, hiddenOn: false, lift: 0.12 };
    const read = (overrides: Partial<LaneCoverState>) => {
      const play = { ...frame().play, view: { hiSpeed: { player: 1 }, covers: [{ ...cover, ...overrides }] } };
      return resolveLR2PlayState(SETUP, frame({ play }));
    };
    const shown = read({});
    expect(shown.number(LR2_NUM.LANE_COVER_1P)).toBe(35);
    expect(shown.number(LR2_NUM.LIFT_1P)).toBe(12);
    expect(shown.slider(LR2_SLIDER.LANE_COVER_1P)).toBe(0.35);
    expect(shown.slider(LR2_SLIDER.LANE_COVER_2P)).toBe(0.35);
    expect(shown.slider(LR2_SLIDER.LIFT_1P)).toBe(0.12);
    expect(read({ suddenOn: false }).slider(LR2_SLIDER.LANE_COVER_1P)).toBe(0);
    expect(read({ liftOn: false }).slider(LR2_SLIDER.LIFT_1P)).toBe(0);
  });

  it('reads OpenLR2’s hit offset, FAST / SLOW and notes judged', () => {
    const play = {
      ...frame().play,
      earlyLate: { GREAT: { early: 6, late: 2 }, GOOD: { early: 1, late: 1 }, BAD: { early: 0, late: 1 } },
    };
    const state = resolveLR2PlayState(
      SETUP,
      frame({
        play,
        score: score({ perfect: 20, great: 8, good: 2, bad: 1, poor: 4 }),
        judgments: { '1P': 'GREAT', '2P': 'POOR' },
        lastHitMs: { '1P': -13.7, '2P': 4 },
      }),
    );
    expect([201, 213, 210, 211, 212, 214, 216, 217, 218].map((num) => state.number(num))).toEqual([
      -13, 4, 1, 2, 7, 4, 5, 100, 35,
    ]);
    expect(state.bargraph(LR2_BARGRAPH.SLOW_1P)).toBeCloseTo(4 / 11);
    expect(state.bargraph(LR2_BARGRAPH.FAST_1P)).toBeCloseTo(7 / 11);
    const idle = resolveLR2PlayState(SETUP, frame());
    expect([201, 210, 212, 218].map((num) => idle.number(num))).toEqual([0, 0, 0, 0]);
  });

  it('fills the players’ and the prediction graphs', () => {
    const state = resolveLR2PlayState(
      SETUP,
      frame({ score: score({ perfect: 40, great: 10, exScore: 90, score: 90_000 }) }),
    );
    expect(state.bargraph(LR2_BARGRAPH.EXSCORE_PREDICTED)).toBe(0.9);
    expect(state.bargraph(LR2_BARGRAPH.PERFECT)).toBe(0.4);
    expect(state.bargraph(LR2_BARGRAPH.MAX_COMBO)).toBe(0.3);
    expect(state.bargraph(LR2_BARGRAPH.SCORE)).toBe(0.45);
  });
});

describe('resolveLR2PlayState texts, sliders and bar graphs', () => {
  it('draws the chart’s texts, an empty tag and the INSANE level', () => {
    const state = resolveLR2PlayState(SETUP, frame());
    expect(state.text(LR2_TEXT.TITLE)).toBe('T');
    expect(state.text(LR2_TEXT.ARTIST)).toBe('A');
    expect(state.text(LR2_TEXT.DIFFICULTY)).toBe('3');
    // LR2's name for no target.
    expect(state.text(LR2_TEXT.RIVAL)).toBe('NO TARGET');
    expect(state.text(LR2_TEXT.TAG)).toBe('');
    expect(state.text(LR2_TEXT.INSANE_LEVEL)).toBe('');
    const insane = { ...SETUP, chart: makeChartWith({ difficulty: 5 }, { playLevel: 12 }) };
    expect(resolveLR2PlayState(insane, frame()).text(LR2_TEXT.INSANE_LEVEL)).toBe('12');
    expect(resolveLR2PlayState({ ...SETUP, chart: undefined }, frame()).text(LR2_TEXT.TITLE)).toBeUndefined();
  });

  it('places the hi-speed and progress sliders and fills the bar graphs', () => {
    const state = resolveLR2PlayState(SETUP, frame({ score: score({ exScore: 50 }) }));
    // LR2's hi-speed slider runs from 10 to 990.
    expect(state.slider(LR2_SLIDER.HISPEED_1P)).toBeCloseTo((250 - 10) / 980);
    expect(state.slider(LR2_SLIDER.PLAY_PROGRESS)).toBe(0.625);
    expect(state.slider(LR2_SLIDER.LANE_COVER_1P)).toBe(0);
    expect(state.bargraph(1)).toBe(0.625);
    expect(state.bargraph(2)).toBe(1);
    expect(state.bargraph(10)).toBe(0.25);
    expect(state.bargraph(99)).toBe(0);
  });

  it('paces numbers 151 / 153 and bar graphs 14 / 15 against a target, and holds them empty without one', () => {
    const none = resolveLR2PlayState(SETUP, frame({ score: score({ exScore: 50 }) }));
    expect(none.number(LR2_NUM.TARGET_SCORE)).toBe(0);
    expect(none.number(LR2_NUM.TARGET_SCORE_DIFF)).toBe(50);
    expect(none.bargraph(14)).toBe(0);
    expect(none.bargraph(15)).toBe(0);
    const paced = resolveLR2PlayState(
      SETUP,
      frame({ score: score({ exScore: 50 }), target: { exScore: 60, finalEXScore: 150 } }),
    );
    expect(paced.number(LR2_NUM.TARGET_SCORE)).toBe(60);
    expect(paced.number(LR2_NUM.TARGET_SCORE_DIFF)).toBe(-10);
    expect(paced.bargraph(14)).toBe(0.3);
    expect(paced.bargraph(15)).toBe(0.75);
  });
});

describe('play ops', () => {
  it('lights the key mode of the lanes in use', () => {
    expect(resolveLR2PlayKeyModeOp({ playVariant: '9', channels: ['11'] })).toBe(LR2_OP.KEYS_9);
    expect(resolveLR2PlayKeyModeOp({ playVariant: '5', channels: ['11', '15'] })).toBe(LR2_OP.KEYS_5);
    expect(resolveLR2PlayKeyModeOp({ playVariant: '10', channels: ['11', '21'] })).toBe(LR2_OP.KEYS_10);
    expect(resolveLR2PlayKeyModeOp({ playVariant: '14', channels: ['11', '29'] })).toBe(LR2_OP.KEYS_14);
  });

  it('lights the red gauge ops for HARD and DEATH, the normal ones for GROOVE and EASY', () => {
    expect(resolveLR2GaugeTypeOps('HARD')).toEqual([43, 45]);
    expect(resolveLR2GaugeTypeOps('DEATH')).toEqual([43, 45]);
    expect(resolveLR2GaugeTypeOps('EX-HARD')).toEqual([43, 45]);
    expect(resolveLR2GaugeTypeOps('GROOVE')).toEqual([42, 44]);
    expect(resolveLR2GaugeTypeOps('EASY')).toEqual([42, 44]);
  });

  it('maps each 10 % band of the gauge to 230-240', () => {
    expect(resolveLR2GaugeRangeOp(0)).toBe(230);
    expect(resolveLR2GaugeRangeOp(9.9)).toBe(230);
    expect(resolveLR2GaugeRangeOp(10)).toBe(231);
    expect(resolveLR2GaugeRangeOp(79.9)).toBe(237);
    expect(resolveLR2GaugeRangeOp(99.9)).toBe(239);
    expect(resolveLR2GaugeRangeOp(100)).toBe(240);
    expect(resolveLR2GaugeRangeOp(-5)).toBe(230);
    expect(resolveLR2GaugeRangeOp(150)).toBe(240);
  });

  it('lights the rank op of the EX score over the notes judged so far, as LR2 does', () => {
    // Nothing is lit before the first note is judged, whatever the chart's notes.
    expect(resolveLR2RankOp(score())).toBeUndefined();
    // 10 notes judged of the chart's 100, all PGREAT: AAA, not the F the EX score over every note would give.
    expect(resolveLR2RankOp(score({ perfect: 10, exScore: 20 }))).toBe(LR2_OP.RANK_1P_AAA);
    // 16 of 18 points is exactly 8/9: AAA; 15 of 18 is AA.
    expect(resolveLR2RankOp(score({ perfect: 7, great: 2, exScore: 16 }))).toBe(LR2_OP.RANK_1P_AAA);
    expect(resolveLR2RankOp(score({ perfect: 6, great: 3, exScore: 15 }))).toBe(LR2_OP.RANK_1P_AA);
    // POORs are notes judged; an empty POOR is not.
    expect(resolveLR2RankOp(score({ perfect: 1, poor: 9, emptyPoor: 50, exScore: 2 }))).toBe(LR2_OP.RANK_1P_F);
    expect(resolveLR2RankOp(score({ perfect: 1, emptyPoor: 50, exScore: 2 }))).toBe(LR2_OP.RANK_1P_AAA);
  });
});

describe('isLR2AutoLane', () => {
  it('draws the 1P scratch as an auto lane while 1P auto scratch is on', () => {
    const autoScratch = new Set([LR2_OP.AUTO_SCRATCH_1P_ON]);
    expect(isLR2AutoLane(0, autoScratch)).toBe(true);
    expect(isLR2AutoLane(1, autoScratch)).toBe(false);
    expect(isLR2AutoLane(0, new Set([LR2_OP.AUTO_SCRATCH_1P_OFF]))).toBe(false);
  });

  it('draws the 2P scratch as an auto lane while 2P auto scratch is on', () => {
    const autoScratch = new Set([LR2_OP.AUTO_SCRATCH_1P_OFF, LR2_OP.AUTO_SCRATCH_2P_ON]);
    expect(isLR2AutoLane(10, autoScratch)).toBe(true);
    for (const lane of [0, 1, 11]) expect(isLR2AutoLane(lane, autoScratch)).toBe(false);
  });

  it('takes no lane for an auto lane under EXTRA MODE (op 53) or full AUTOPLAY (op 33)', () => {
    const ops = new Set([LR2_OP.EXTRA_MODE_ON, LR2_OP.AUTOPLAY_ON, LR2_OP.AUTO_SCRATCH_1P_OFF]);
    for (const lane of [0, 1, 7]) expect(isLR2AutoLane(lane, ops)).toBe(false);
  });
});

describe('resolveLR2LaneTimer', () => {
  it('adds the lane to its side’s bank', () => {
    expect(resolveLR2LaneTimer('bomb', { channel: '13', laneIndex: 3, playVariant: '7' })).toBe(53);
    expect(resolveLR2LaneTimer('bomb', { channel: '26', laneIndex: 0, playVariant: '14' })).toBe(60);
    expect(resolveLR2LaneTimer('ln-hold', { channel: '21', laneIndex: 1, playVariant: '14' })).toBe(81);
    expect(resolveLR2LaneTimer('key-on', { channel: '17', laneIndex: 7, playVariant: '7' })).toBe(107);
    expect(resolveLR2LaneTimer('key-off', { channel: '27', laneIndex: 7, playVariant: '14' })).toBe(137);
  });

  it('runs every 9 KEYS lane through the 1P bank', () => {
    expect(resolveLR2LaneTimer('key-on', { channel: '22', laneIndex: 9, playVariant: '9' })).toBe(109);
    expect(resolveLR2LaneTimer('bomb', { channel: '25', laneIndex: 8, playVariant: '9' })).toBe(58);
  });

  it('gives a lane past the bank no timer', () => {
    expect(resolveLR2LaneTimer('bomb', { channel: '1A', laneIndex: 10, playVariant: '24' })).toBeUndefined();
    expect(resolveLR2LaneTimer('key-on', { channel: '1A', laneIndex: 8, playVariant: '24' })).toBeUndefined();
    expect(resolveLR2LaneTimer('bomb', { channel: 'xx', laneIndex: -1, playVariant: '7' })).toBeUndefined();
  });
});

describe('resolveLR2PlayTimers', () => {
  it('starts the scene-stage and judgement timers', () => {
    expect(resolveLR2PlayTimers({ kind: 'scene-start', at: 1 }).start.get(LR2_TIMER.SCENE_START)).toBe(1);
    expect(resolveLR2PlayTimers({ kind: 'load-end', at: 2 }).start.get(LR2_TIMER.READY)).toBe(2);
    expect(resolveLR2PlayTimers({ kind: 'play-start', at: 3 }).start.get(LR2_TIMER.PLAY)).toBe(3);
    expect(resolveLR2PlayTimers({ kind: 'exit-close', at: 4 }).start.get(LR2_TIMER.FAILED)).toBe(4);
    expect(resolveLR2PlayTimers({ kind: 'judge', side: '2P', at: 5 }).start.get(LR2_TIMER.JUDGE_2P)).toBe(5);
    expect([...resolveLR2PlayTimers({ kind: 'full-combo', at: 6 }).start.keys()]).toEqual([48, 49]);
  });

  it('starts the gauge-up timer on a rise and runs the gauge-max timer while the gauge is full', () => {
    expect(resolveLR2PlayTimers({ kind: 'gauge', previous: 98, next: 100, at: 7 })).toEqual({
      // The full gauge's animation takes the rise's place.
      start: new Map([[LR2_TIMER.GAUGE_MAX_1P, 7]]),
      stop: [LR2_TIMER.GAUGE_UP_1P],
    });
    expect(resolveLR2PlayTimers({ kind: 'gauge', previous: 90, next: 92, at: 7 })).toEqual({
      start: new Map([[LR2_TIMER.GAUGE_UP_1P, 7]]),
      // Below 100 % the full gauge's timer never runs on, not even one a play started with.
      stop: [LR2_TIMER.GAUGE_MAX_1P],
    });
    expect(resolveLR2PlayTimers({ kind: 'gauge', previous: 62, next: 62, at: 7 })).toEqual({
      start: new Map(),
      stop: [LR2_TIMER.GAUGE_MAX_1P],
    });
    expect(resolveLR2PlayTimers({ kind: 'gauge', previous: 100, next: 100, at: 7 })).toEqual({
      start: new Map(),
      stop: [],
    });
    // LR2 compares the even percentages it draws: 90.2 to 91.8 is no rise.
    expect(resolveLR2PlayTimers({ kind: 'gauge', previous: 90.2, next: 91.8, at: 7 }).start.size).toBe(0);
    expect(resolveLR2PlayTimers({ kind: 'gauge', previous: 100, next: 94, at: 8 })).toEqual({
      start: new Map(),
      stop: [LR2_TIMER.GAUGE_MAX_1P],
    });
    expect(resolveLR2PlayTimers({ kind: 'gauge', side: '2P', previous: 98, next: 100, at: 9 })).toEqual({
      start: new Map([[LR2_TIMER.GAUGE_MAX_2P, 9]]),
      stop: [LR2_TIMER.GAUGE_UP_2P],
    });
  });

  it('starts the play’s second timer, and the full combo and the last note of the side they are for', () => {
    const started = (event: Parameters<typeof resolveLR2PlayTimers>[0]) => [
      ...resolveLR2PlayTimers(event).start.keys(),
    ];
    expect(started({ kind: 'play-start', at: 1 })).toEqual([41, 142]);
    expect(started({ kind: 'full-combo', side: '1P', at: 1 })).toEqual([48]);
    expect(started({ kind: 'full-combo', side: '2P', at: 1 })).toEqual([49]);
    expect(started({ kind: 'last-note', at: 1 })).toEqual([143]);
    expect(started({ kind: 'last-note', side: '2P', at: 1 })).toEqual([144]);
  });

  it('stops what the judgments and lanes started on a seek, and keeps the scene timers', () => {
    const update = resolveLR2PlayTimers({ kind: 'seek', gauge: 80, at: 10 });
    expect(update.start.size).toBe(0);
    for (const timer of [42, 44, 46, 47, 48, 49, 50, 59, 69, 70, 89, 100, 119, 120, 139]) {
      expect(update.stop).toContain(timer);
    }
    for (const timer of [0, 1, 2, 3, 40, 41, 140, 142]) expect(update.stop).not.toContain(timer);
    for (const timer of [143, 144]) expect(update.stop).toContain(timer);
    // A full gauge runs its timer again from the seek.
    expect(resolveLR2PlayTimers({ kind: 'seek', gauge: 100, at: 11 }).start.get(LR2_TIMER.GAUGE_MAX_1P)).toBe(11);
    expect([...resolveLR2PlayTimers({ kind: 'seek', gauge: 50, gauge2P: 100, at: 11 }).start.keys()]).toEqual([45]);
  });

  it('starts a lane’s bank timer', () => {
    const lane = { channel: '12', laneIndex: 2, playVariant: '7' as const };
    expect(resolveLR2PlayTimers({ kind: 'lane', bank: 'bomb', lane, at: 9 }).start.get(52)).toBe(9);
    expect(
      resolveLR2PlayTimers({ kind: 'lane', bank: 'bomb', lane: { ...lane, laneIndex: 12 }, at: 9 }).start.size,
    ).toBe(0);
  });
});

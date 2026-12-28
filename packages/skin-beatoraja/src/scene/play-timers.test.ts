import { describe, expect, it } from 'vite-plus/test';
import {
  BEATORAJA_OP,
  bombTimerId,
  keyOffTimerId,
  keyOnTimerId,
  lnHoldTimerId,
  TIMER_COMBO_1P,
  TIMER_COMBO_2P,
  TIMER_COMBO_3P,
  TIMER_ENDOFNOTE_1P,
  TIMER_ENDOFNOTE_2P,
  TIMER_FAILED,
  TIMER_FULLCOMBO_1P,
  TIMER_FULLCOMBO_2P,
  TIMER_GAUGE_INCREASE_1P,
  TIMER_GAUGE_INCREASE_2P,
  TIMER_GAUGE_MAX_1P,
  TIMER_JUDGE_1P,
  TIMER_JUDGE_2P,
  TIMER_JUDGE_3P,
} from '../runtime-ids.ts';
import {
  beatorajaJudgeIndex,
  beatorajaLaneJudgeValue,
  isBeatorajaCleanHit,
  advanceBeatorajaRhythm,
  resolveBeatorajaFrameTimers,
  resolveBeatorajaSeekTimers,
  resolveBeatorajaJudgeEffect,
  resolveBeatorajaLanePlacement,
  resolveBeatorajaLaneTimers,
  type BeatorajaJudgeInput,
} from './play-timers.ts';

describe('resolveBeatorajaLanePlacement', () => {
  it("places a lane on its player's side and plate", () => {
    expect(resolveBeatorajaLanePlacement('13', '7', 3)).toEqual({ side: 1, plate: 1, lane: 3 });
    expect(resolveBeatorajaLanePlacement('26', '14', 0)).toEqual({ side: 2, plate: 2, lane: 0 });
    // A channel the variant has no lane for keeps its side and plate.
    expect(resolveBeatorajaLanePlacement('28', '10', -1)).toEqual({ side: 2, plate: 2 });
  });

  it('puts every POPN 9 KEY lane on the 1P side and its judgments on the plate of its three-lane group', () => {
    expect(resolveBeatorajaLanePlacement('11', '9', 1)).toEqual({ side: 1, plate: 1, lane: 1 });
    expect(resolveBeatorajaLanePlacement('15', '9', 5)).toEqual({ side: 1, plate: 2, lane: 5 });
    expect(resolveBeatorajaLanePlacement('25', '9', 9)).toEqual({ side: 1, plate: 3, lane: 9 });
    expect(resolveBeatorajaLanePlacement('29', '9', -1)).toEqual({ side: 1, plate: 1 });
  });
});

describe('resolveBeatorajaLaneTimers', () => {
  const key3 = { side: 1, plate: 1, lane: 3 } as const;

  it('starts the key-on timer on a press or flash and the key-off one on a release or the flash end', () => {
    expect(resolveBeatorajaLaneTimers('press', key3)).toEqual({
      start: [keyOnTimerId(1, 3)],
      startOnce: [],
      stop: [keyOffTimerId(1, 3)],
    });
    expect(resolveBeatorajaLaneTimers('flash', key3)).toEqual(resolveBeatorajaLaneTimers('press', key3));
    // The hold timer is the long note's, which may outlive the release by the ruleset's margin.
    expect(resolveBeatorajaLaneTimers('release', key3)).toEqual({
      start: [keyOffTimerId(1, 3)],
      startOnce: [],
      stop: [keyOnTimerId(1, 3)],
    });
    expect(resolveBeatorajaLaneTimers('flash-end', key3)).toEqual(resolveBeatorajaLaneTimers('release', key3));
  });

  it('starts and stops the long-note hold timer', () => {
    const scratch2P = { side: 2, plate: 2, lane: 0 } as const;
    expect(resolveBeatorajaLaneTimers('hold', scratch2P)).toEqual({
      start: [lnHoldTimerId(2, 0)],
      startOnce: [],
      stop: [],
    });
    expect(resolveBeatorajaLaneTimers('hold-end', scratch2P)).toEqual({
      start: [],
      startOnce: [],
      stop: [lnHoldTimerId(2, 0)],
    });
  });

  it('changes nothing for a channel without a lane', () => {
    expect(resolveBeatorajaLaneTimers('press', { side: 1, plate: 1 })).toEqual({ start: [], startOnce: [], stop: [] });
  });
});

describe('resolveBeatorajaJudgeEffect', () => {
  const key2 = { side: 1, plate: 1, lane: 2 } as const;

  it('lights the judgment and FAST op and starts the judge, combo, bomb and gauge timers on a clean hit', () => {
    expect(resolveBeatorajaJudgeEffect({ judge: 'GREAT', combo: 10, deltaMs: -24 }, key2, 100)).toEqual({
      judgeOp: BEATORAJA_OP.P1_JUDGE_GREAT,
      timing: { deltaMs: -24, fastSlowOp: BEATORAJA_OP.P1_JUDGE_EARLY },
      timers: {
        start: [TIMER_JUDGE_1P, TIMER_COMBO_1P, bombTimerId(1, 2), TIMER_GAUGE_INCREASE_1P],
        startOnce: [],
        stop: [],
      },
      laneJudge: 2,
    });
  });

  it("starts the bomb up to the skin's judgetimer", () => {
    const start = (judge: string, bombJudge?: number): readonly number[] =>
      resolveBeatorajaJudgeEffect({ judge, combo: 1 }, key2, 100, bombJudge !== undefined ? { bombJudge } : {}).timers
        .start;
    expect(start('GOOD')).not.toContain(bombTimerId(1, 2));
    expect(start('GOOD', 2)).toContain(bombTimerId(1, 2));
    expect(start('GREAT', 0)).not.toContain(bombTimerId(1, 2));
  });

  it('reads the POOR of a press on nothing as MISS', () => {
    const judge = { judge: 'POOR', combo: 12, emptyPoor: true, emptyPoorDeltaMs: -300 };
    const effect = resolveBeatorajaJudgeEffect(judge, key2, 100);
    expect(effect.judgeOp).toBe(BEATORAJA_OP.P1_JUDGE_MISS);
    expect(effect.timing).toEqual({ deltaMs: -300, fastSlowOp: BEATORAJA_OP.P1_JUDGE_EARLY });
    expect(effect.laneJudge).toBe(10);
    expect(effect.timers.start).toEqual([TIMER_JUDGE_1P, TIMER_COMBO_1P]);
  });

  it("stops the other plates' combo timers on a three-plate skin", () => {
    const at = (plate: 1 | 2 | 3) =>
      resolveBeatorajaJudgeEffect({ judge: 'GREAT', combo: 1 }, { side: 1, plate, lane: 1 }, 100, { plates: 3 }).timers
        .stop;
    expect(at(1)).toEqual([TIMER_COMBO_2P, TIMER_COMBO_3P]);
    expect(at(3)).toEqual([TIMER_COMBO_1P, TIMER_COMBO_2P]);
  });

  it('lights neither FAST nor SLOW on a PERFECT, but keeps its offset for the timing number', () => {
    for (const plate of [1, 2, 3] as const) {
      const placement = { side: plate === 2 ? 2 : 1, plate, lane: 2 } as const;
      const timing = (deltaMs?: number) =>
        resolveBeatorajaJudgeEffect(
          { judge: 'PERFECT', combo: 10, ...(deltaMs !== undefined ? { deltaMs } : {}) },
          placement,
          100,
        ).timing;
      expect(timing(-14)).toEqual({ deltaMs: -14 });
      expect(timing(14)).toEqual({ deltaMs: 14 });
      // AUTO PLAY's PERFECT has no timing of its own; beatoraja judges it 0 ms off.
      expect(timing()).toEqual({ deltaMs: 0 });
    }
  });

  it("shows an empty POOR with MISS's op and a missed POOR with POOR's, on every plate", () => {
    const judgeOp = (plate: 1 | 2 | 3, emptyPoor: boolean) =>
      resolveBeatorajaJudgeEffect(
        { judge: 'POOR', combo: 0, ...(emptyPoor ? { emptyPoor, emptyPoorDeltaMs: -300 } : { deltaMs: 200 }) },
        { side: plate === 2 ? 2 : 1, plate, lane: 2 },
        100,
      ).judgeOp;
    expect(judgeOp(1, true)).toBe(BEATORAJA_OP.P1_JUDGE_MISS);
    expect(judgeOp(1, false)).toBe(BEATORAJA_OP.P1_JUDGE_POOR);
    expect(judgeOp(2, true)).toBe(BEATORAJA_OP.P2_JUDGE_MISS);
    expect(judgeOp(2, false)).toBe(BEATORAJA_OP.P2_JUDGE_POOR);
    expect(judgeOp(3, true)).toBe(BEATORAJA_OP.P3_JUDGE_MISS);
    expect(judgeOp(3, false)).toBe(BEATORAJA_OP.P3_JUDGE_POOR);
  });

  it("leaves the bomb timer out under a chart's DARK2", () => {
    expect(
      resolveBeatorajaJudgeEffect({ judge: 'PERFECT', combo: 10, deltaMs: -4 }, key2, 100, { bombs: false }).timers
        .start,
    ).toEqual([TIMER_JUDGE_1P, TIMER_COMBO_1P, TIMER_GAUGE_INCREASE_1P]);
  });

  it('starts the judge and combo timers on any judgment, and no bomb or sparkle on GOOD or a break', () => {
    expect(resolveBeatorajaJudgeEffect({ judge: 'GOOD', combo: 11, deltaMs: 30 }, key2, 100).timers.start).toEqual([
      TIMER_JUDGE_1P,
      TIMER_COMBO_1P,
    ]);
    const bad = resolveBeatorajaJudgeEffect({ judge: 'BAD', combo: 0, deltaMs: 90 }, key2, 100);
    expect(bad.timers.start).toEqual([TIMER_JUDGE_1P, TIMER_COMBO_1P]);
    expect(bad.judgeOp).toBe(BEATORAJA_OP.P1_JUDGE_BAD);
    expect(bad.timing).toEqual({ deltaMs: 90, fastSlowOp: BEATORAJA_OP.P1_JUDGE_LATE });
    expect(bad.laneJudge).toBe(7);
  });

  it('leaves the FAST / SLOW op alone without a timing and clears it on time', () => {
    expect(resolveBeatorajaJudgeEffect({ judge: 'POOR', combo: 0 }, key2, 100).timing).toBeUndefined();
    expect(resolveBeatorajaJudgeEffect({ judge: 'GREAT', combo: 1, deltaMs: 0 }, key2, 100).timing).toEqual({
      deltaMs: 0,
    });
  });

  it("times an empty POOR by its press and a missed POOR as late, on the lane's plate", () => {
    const timing = (judge: Omit<BeatorajaJudgeInput, 'judge' | 'combo'>, plate: 1 | 2 = 1) =>
      resolveBeatorajaJudgeEffect({ judge: 'POOR', combo: 0, ...judge }, { side: plate, plate, lane: 2 }, 100).timing;
    expect(timing({ emptyPoor: true, emptyPoorDeltaMs: -300 })).toEqual({
      deltaMs: -300,
      fastSlowOp: BEATORAJA_OP.P1_JUDGE_EARLY,
    });
    expect(timing({ emptyPoor: true, emptyPoorDeltaMs: 140 }, 2)).toEqual({
      deltaMs: 140,
      fastSlowOp: BEATORAJA_OP.P2_JUDGE_LATE,
    });
    expect(timing({ deltaMs: 200 })).toEqual({ deltaMs: 200, fastSlowOp: BEATORAJA_OP.P1_JUDGE_LATE });
    // A cue without the press's timing changes nothing.
    expect(timing({ emptyPoor: true })).toBeUndefined();
  });

  it('starts the full-combo timer once the combo reaches every note, on the side of the lane', () => {
    const side2 = { side: 2, plate: 2, lane: 1 } as const;
    expect(resolveBeatorajaJudgeEffect({ judge: 'GREAT', combo: 100, deltaMs: 2 }, side2, 100).timers).toEqual({
      start: [TIMER_JUDGE_2P, TIMER_COMBO_2P, bombTimerId(2, 1), TIMER_GAUGE_INCREASE_2P],
      startOnce: [TIMER_FULLCOMBO_2P],
      stop: [],
    });
    expect(resolveBeatorajaJudgeEffect({ judge: 'GOOD', combo: 100 }, key2, 100).timers.startOnce).toEqual([
      TIMER_FULLCOMBO_1P,
    ]);
    expect(resolveBeatorajaJudgeEffect({ judge: 'GREAT', combo: 99 }, key2, 100).timers.startOnce).toEqual([]);
    expect(resolveBeatorajaJudgeEffect({ judge: 'GREAT', combo: 0 }, key2, 0).timers.startOnce).toEqual([]);
  });

  it("follows the engine's own full-combo verdict over the note count", () => {
    const startOnce = (combo: number, fullCombo: boolean) =>
      resolveBeatorajaJudgeEffect({ judge: 'GREAT', combo }, key2, 100, { fullCombo }).timers.startOnce;
    expect(startOnce(100, false)).toEqual([]);
    expect(startOnce(90, true)).toEqual([TIMER_FULLCOMBO_1P]);
  });

  it("uses POPN 9 KEY's third plate and the 1P side for its lanes", () => {
    const effect = resolveBeatorajaJudgeEffect(
      { judge: 'GREAT', combo: 5, deltaMs: 21 },
      { side: 1, plate: 3, lane: 8 },
      50,
    );
    expect(effect.judgeOp).toBe(BEATORAJA_OP.P3_JUDGE_GREAT);
    expect(effect.timing).toEqual({ deltaMs: 21, fastSlowOp: BEATORAJA_OP.P3_JUDGE_LATE });
    expect(effect.timers.start).toEqual([TIMER_JUDGE_3P, TIMER_COMBO_3P, bombTimerId(1, 8), TIMER_GAUGE_INCREASE_1P]);
    expect(resolveBeatorajaJudgeEffect({ judge: 'BAD', combo: 0 }, { side: 1, plate: 3, lane: 8 }, 50).judgeOp).toBe(
      BEATORAJA_OP.P3_JUDGE_BAD,
    );
  });

  it('judges on the 1P plate without a lane and keeps no lane judgment', () => {
    const effect = resolveBeatorajaJudgeEffect({ judge: 'PERFECT', combo: 1 }, undefined, 10);
    expect(effect.timers.start).toEqual([TIMER_JUDGE_1P, TIMER_COMBO_1P, TIMER_GAUGE_INCREASE_1P]);
    expect(effect.laneJudge).toBeUndefined();
    expect(resolveBeatorajaJudgeEffect({ judge: 'READY', combo: 0 }, key2, 10)).toEqual({
      timers: { start: [TIMER_JUDGE_1P, TIMER_COMBO_1P], startOnce: [], stop: [] },
    });
  });
});

describe('beatorajaLaneJudgeValue', () => {
  it.each([
    ['PERFECT', 1, 1],
    ['GREAT', 2, 3],
    ['GOOD', 4, 5],
    ['BAD', 6, 7],
    ['MISS', 10, 11],
  ])('gives %s its FAST and SLOW value, and SLOW to one on time or without a timing', (judge, fast, slow) => {
    expect(beatorajaLaneJudgeValue({ judge, deltaMs: -0.5 })).toBe(fast);
    expect(beatorajaLaneJudgeValue({ judge, deltaMs: 0.5 })).toBe(slow);
    expect(beatorajaLaneJudgeValue({ judge, deltaMs: 0 })).toBe(slow);
    expect(beatorajaLaneJudgeValue({ judge })).toBe(slow);
  });

  it("takes an empty POOR's side from its own timing", () => {
    expect(beatorajaLaneJudgeValue({ judge: 'POOR', emptyPoor: true, emptyPoorDeltaMs: -300 })).toBe(10);
    expect(beatorajaLaneJudgeValue({ judge: 'POOR', emptyPoor: true, emptyPoorDeltaMs: 140 })).toBe(11);
    expect(beatorajaLaneJudgeValue({ judge: 'POOR', emptyPoor: true })).toBe(11);
  });

  it('keeps the value of the lane on a missed POOR and on no judgment', () => {
    expect(beatorajaLaneJudgeValue({ judge: 'POOR', deltaMs: 200 })).toBeUndefined();
    expect(beatorajaLaneJudgeValue({ judge: 'READY' })).toBeUndefined();
    const key2 = { side: 1, plate: 1, lane: 2 } as const;
    expect(resolveBeatorajaJudgeEffect({ judge: 'POOR', combo: 0, deltaMs: 200 }, key2, 10).laneJudge).toBeUndefined();
  });
});

describe('judgment helpers', () => {
  it('orders the judgments as beatoraja does and tells the clean hits', () => {
    expect(['PERFECT', 'great', 'GOOD', 'BAD', 'POOR', 'MISS', 'READY'].map(beatorajaJudgeIndex)).toEqual([
      0, 1, 2, 3, 4, 5, -1,
    ]);
    expect(['PERFECT', 'GREAT', 'GOOD', 'POOR'].map(isBeatorajaCleanHit)).toEqual([true, true, false, false]);
  });
});

describe('resolveBeatorajaFrameTimers', () => {
  it('starts no timer on a beat, as the rhythm timer runs apart', () => {
    expect(resolveBeatorajaFrameTimers({ beat: 1.05 })).toEqual({ start: [], startOnce: [], stop: [] });
    expect(resolveBeatorajaFrameTimers({ beat: Number.NaN, lastNoteBeats: { 1: 1 } }).startOnce).toEqual([]);
  });

  it("starts each side's end-of-notes timer once the beat passes its last note", () => {
    const lastNoteBeats = { 1: 16, 2: 20 };
    expect(resolveBeatorajaFrameTimers({ beat: 15.9, lastNoteBeats }).startOnce).toEqual([]);
    expect(resolveBeatorajaFrameTimers({ beat: 17, lastNoteBeats }).startOnce).toEqual([TIMER_ENDOFNOTE_1P]);
    expect(resolveBeatorajaFrameTimers({ beat: 20, lastNoteBeats }).startOnce).toEqual([
      TIMER_ENDOFNOTE_1P,
      TIMER_ENDOFNOTE_2P,
    ]);
  });

  it('starts the failure timer when the gauge drops to 0 from above, not on a frame that starts at 0', () => {
    const gauge = { current: 0, max: 100 };
    expect(resolveBeatorajaFrameTimers({ beat: 3, gauge, previousGauge: 2 }).startOnce).toEqual([TIMER_FAILED]);
    expect(resolveBeatorajaFrameTimers({ beat: 3, gauge }).startOnce).toEqual([]);
    expect(resolveBeatorajaFrameTimers({ beat: 3, gauge, previousGauge: 0 }).startOnce).toEqual([]);
  });

  it('starts the full-gauge timer at the maximum', () => {
    expect(resolveBeatorajaFrameTimers({ beat: 3, gauge: { current: 100, max: 100 } }).start).toEqual([
      TIMER_GAUGE_MAX_1P,
    ]);
    expect(resolveBeatorajaFrameTimers({ beat: 3, gauge: { current: 0, max: 0 } })).toEqual({
      start: [],
      startOnce: [],
      stop: [TIMER_GAUGE_MAX_1P],
    });
  });
});

describe('GAUGE_MAX transitions', () => {
  it.each([100, 200])('stops below max and restarts each full interval with max %s', (max) => {
    let previousGauge: number | undefined;
    const frames = [max - 1, max, max, max - 1, max, max];
    const changes = frames.map((current) => {
      const change = resolveBeatorajaFrameTimers({
        beat: 3,
        gauge: { current, max },
        ...(previousGauge !== undefined ? { previousGauge } : {}),
      });
      previousGauge = current;
      return change;
    });
    expect(changes.map((change) => change.start.includes(TIMER_GAUGE_MAX_1P))).toEqual([
      false,
      true,
      false,
      false,
      true,
      false,
    ]);
    expect(changes.map((change) => change.stop.includes(TIMER_GAUGE_MAX_1P))).toEqual([
      true,
      false,
      false,
      true,
      false,
      false,
    ]);
    expect(changes.every((change) => !change.startOnce.includes(TIMER_GAUGE_MAX_1P))).toBe(true);
  });

  it('starts at full on a fresh scene and treats invalid maximum as off', () => {
    expect(resolveBeatorajaFrameTimers({ beat: 3, gauge: { current: 50, max: 50 } }).start).toEqual([
      TIMER_GAUGE_MAX_1P,
    ]);
    expect(resolveBeatorajaFrameTimers({ beat: 3, gauge: { current: 0, max: 0 } }).stop).toEqual([TIMER_GAUGE_MAX_1P]);
  });
});

describe('advanceBeatorajaRhythm', () => {
  const barBeats = [0, 4, 7];
  const at = (seconds: number, beat: number, bpm = 120) => ({ seconds, beat, bpm, barBeats });

  it('counts 1,000 ms a beat at the tempo of the moment', () => {
    const start = advanceBeatorajaRhythm(undefined, at(0, 0));
    expect(start).toEqual({ elapsedMs: 0, bars: 1, seconds: 0 });
    const second = advanceBeatorajaRhythm(start, at(1, 2));
    expect(second.elapsedMs).toBeCloseTo(2000);
    expect(advanceBeatorajaRhythm(second, at(1.25, 3, 240)).elapsedMs).toBeCloseTo(3000);
  });

  it('starts over at each bar line, and passes several at once', () => {
    const before = advanceBeatorajaRhythm(undefined, at(1.9, 3.8));
    expect(before.elapsedMs).toBeCloseTo(3800);
    expect(advanceBeatorajaRhythm(before, at(2, 4))).toEqual({ elapsedMs: 0, bars: 2, seconds: 2 });
    expect(advanceBeatorajaRhythm(before, at(4, 8))).toEqual({ elapsedMs: 0, bars: 3, seconds: 4 });
    // Past the last bar line it counts on.
    const last = advanceBeatorajaRhythm(undefined, at(4, 8));
    expect(last.elapsedMs).toBeCloseTo(1000);
    expect(advanceBeatorajaRhythm(last, at(14, 28)).elapsedMs).toBeCloseTo(21_000);
  });

  it('counts through a STOP, where the beat stands still', () => {
    const before = advanceBeatorajaRhythm(undefined, at(1, 2));
    expect(advanceBeatorajaRhythm(before, at(2, 2)).elapsedMs).toBeCloseTo(4000);
  });

  it('stands still on a frame with no clock, and before the first bar line', () => {
    const before = advanceBeatorajaRhythm(undefined, at(1, 2));
    expect(advanceBeatorajaRhythm(before, at(1, Number.NaN))).toEqual(before);
    expect(advanceBeatorajaRhythm(before, at(Number.NaN, 2)).elapsedMs).toBeCloseTo(2000);
    expect(advanceBeatorajaRhythm(undefined, at(0, -1)).elapsedMs).toBe(0);
    expect(advanceBeatorajaRhythm(undefined, at(0, Number.NaN))).toEqual({ elapsedMs: 0, bars: 0, seconds: 0 });
  });
});

describe('resolveBeatorajaSeekTimers', () => {
  it("stops every running timer but the scene's", () => {
    const changes = resolveBeatorajaSeekTimers({
      started: [0, 1, 3, 40, 41, 141, 46, 446, 51, 101, 71, 48, 143, 140],
      beat: 4,
    });
    expect(changes.stop).toEqual([46, 446, 51, 101, 71, 48, 143, 140]);
    expect(changes.start).toEqual([]);
    expect(changes.startOnce).toEqual([]);
  });

  it('starts the full gauge and the end of the notes once when the second sought is past them', () => {
    const changes = resolveBeatorajaSeekTimers({
      started: [],
      beat: 18,
      gauge: { current: 100, max: 100 },
      lastNoteBeats: { 1: 16, 2: 20 },
    });
    expect(changes.startOnce).toEqual([TIMER_GAUGE_MAX_1P, TIMER_ENDOFNOTE_1P]);
  });
});

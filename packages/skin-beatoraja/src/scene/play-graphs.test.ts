import type { LaneCoverState, PlayJudgment } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { ZERO_BEATORAJA_OFFSET, type BeatorajaSkinOffsetValue } from '../elements/destination.ts';
import { BEATORAJA_GAUGE_MODE } from '../elements/gauge.ts';
import {
  OFFSET_ALL,
  OFFSET_HIDDEN_COVER,
  OFFSET_LIFT,
  OFFSET_LANECOVER,
  SYNTHETIC_OFFSET_JUDGE_WORD_SHIFT_1P,
  SYNTHETIC_OFFSET_JUDGE_WORD_SHIFT_2P,
} from '../runtime-ids.ts';
import {
  BeatorajaJudgeStateTracker,
  beatorajaGaugePercent,
  beatorajaJudgeStateSlot,
  beatorajaLaneJudgeRef,
  beatorajaNoteGraphHeight,
  initialBeatorajaLaneJudgeValues,
  resolveBeatorajaGaugeState,
  resolveBeatorajaPlayGraphValue,
  resolveBeatorajaPlaySliderValue,
  writeBeatorajaPlayOffset,
  type BeatorajaJudgeGraphNote,
  type BeatorajaPlayOffsetInput,
} from './play-graphs.ts';
import type { BeatorajaPlayClock } from './play-numbers.ts';

const SCORE = { total: 10, perfect: 5, great: 2, good: 1, bad: 1, poor: 1, exScore: 12, score: 12 };

/** A play at chart second `currentSeconds` of a chart `totalSeconds` long, at tempo 1: the time played is chart time. */
function clockAt(currentSeconds: number, totalSeconds: number): BeatorajaPlayClock {
  const time = { playedSeconds: currentSeconds, lengthSeconds: totalSeconds };
  return { currentSeconds, totalSeconds, time };
}

function cover(overrides: Partial<LaneCoverState>): LaneCoverState {
  return { side: '1P', sudden: 0, suddenOn: false, hidden: 0, hiddenOn: false, lift: 0, ...overrides };
}

describe('resolveBeatorajaGaugeState', () => {
  it("names the gauge's mode and keeps its border", () => {
    expect(resolveBeatorajaGaugeState({ current: 64, max: 100, clearThreshold: 80, type: 'CLASS' })).toEqual({
      value: 64,
      max: 100,
      border: 80,
      mode: BEATORAJA_GAUGE_MODE.CLASS,
    });
    expect(resolveBeatorajaGaugeState({ current: 64, max: 100, type: 'GRADE-HARD' })).toMatchObject({
      border: 0,
      mode: BEATORAJA_GAUGE_MODE.EXCLASS,
    });
    expect(resolveBeatorajaGaugeState({ current: 64, max: 100, clearThreshold: 2, type: 'HARD' })).toMatchObject({
      border: 2,
      mode: BEATORAJA_GAUGE_MODE.HARD,
    });
    expect(resolveBeatorajaGaugeState({ current: 0, max: 0 })).toBeUndefined();
    expect(resolveBeatorajaGaugeState(undefined)).toBeUndefined();
    expect(beatorajaGaugePercent({ current: 30, max: 120 })).toBe(25);
    expect(beatorajaGaugePercent(undefined)).toBe(0);
  });
});

describe('resolveBeatorajaPlayGraphValue / resolveBeatorajaPlaySliderValue', () => {
  const clock = clockAt(30, 120);

  it('fills the progress and loading bars, and leaves the select screen its own types', () => {
    // 30 s of 120 s and the 5 s a play goes on after its last note.
    expect(resolveBeatorajaPlayGraphValue(6, { clock })).toBe(30 / 125);
    expect(resolveBeatorajaPlayGraphValue(101, { clock })).toBe(30 / 125);
    // At tempo 0.5 the 5 s after the last note are as long as ever.
    const slowed = { ...clock, time: { playedSeconds: 60, lengthSeconds: 240 } };
    expect(resolveBeatorajaPlayGraphValue(6, { clock: slowed })).toBe(60 / 245);
    expect(resolveBeatorajaPlayGraphValue(102, { clock })).toBe(1);
    expect(resolveBeatorajaPlayGraphValue(101, { clock: clockAt(1, 0) })).toBe(0);
    expect(resolveBeatorajaPlayGraphValue(101, {})).toBe(0);
    // 1 is the place in the song list, 2 and 3 are no rate in beatoraja: a gauge graph is `gauge` there.
    expect([1, 2, 3].map((type) => resolveBeatorajaPlayGraphValue(type, { clock }))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('fills the score bars: the score, the best record and the target, by now and whole', () => {
    // 10 notes, all judged: 12 of 20 points against a best of 16 and a target of 18.
    const graph = { clock, score: SCORE, bestEXScore: 16, targetEXScore: 18 };
    expect([110, 111, 112, 113, 114, 115, 147].map((type) => resolveBeatorajaPlayGraphValue(type, graph))).toEqual([
      0.6, 0.6, 0.8, 0.8, 0.9, 0.9, 0.6,
    ]);
    const half = { ...graph, score: { ...SCORE, perfect: 5, great: 0, good: 0, bad: 0, poor: 0, exScore: 10 } };
    expect([110, 111, 112, 113, 114, 115].map((type) => resolveBeatorajaPlayGraphValue(type, half))).toEqual([
      0.5, 1, 0.4, 0.8, 0.45, 0.9,
    ]);
    // The target's own pace, a ghost's, stands before its share.
    expect(resolveBeatorajaPlayGraphValue(114, { ...half, targetPaceEXScore: 7 })).toBe(0.35);
    expect(resolveBeatorajaPlayGraphValue(115, { clock, score: SCORE })).toBe(0);
  });

  it("rests the score's bars at 0 before the first judgment", () => {
    const start = { ...SCORE, perfect: 0, great: 0, good: 0, bad: 0, poor: 0, exScore: 0 };
    const rates = (score?: typeof start & { emptyPoor?: number }) =>
      [110, 111, 112, 113].map((type) => resolveBeatorajaPlayGraphValue(type, { clock, bestEXScore: 16, score }));
    expect(rates()).toEqual([0, 0, 0, 0]);
    expect(rates(start)).toEqual([0, 0, 0, 0.8]);
    // An empty POOR is a judgment, over no notes yet.
    expect(rates({ ...start, emptyPoor: 1 })).toEqual([0, 1, 0, 0.8]);
  });

  it('fills the judgment, combo and volume bars', () => {
    const graph = { score: SCORE, maxCombo: 8, volumes: { system: 1, key: 0.5, background: 0.25 } };
    expect([140, 141, 142, 143, 144, 145].map((type) => resolveBeatorajaPlayGraphValue(type, graph))).toEqual([
      0.5, 0.2, 0.1, 0.1, 0.1, 0.8,
    ]);
    expect([17, 18, 19].map((type) => resolveBeatorajaPlayGraphValue(type, graph))).toEqual([1, 0.5, 0.25]);
    expect(resolveBeatorajaPlayGraphValue(140, {})).toBe(0);
  });

  it('moves the lane cover and progress sliders', () => {
    const sliders = { clock, cover: cover({ sudden: 0.4, suddenOn: true }) };
    expect(resolveBeatorajaPlaySliderValue(4, sliders)).toBe(0.4);
    expect(resolveBeatorajaPlaySliderValue(5, sliders)).toBe(0.4);
    expect(resolveBeatorajaPlaySliderValue(6, sliders)).toBe(30 / 125);
    expect(resolveBeatorajaPlaySliderValue(6, { clock: clockAt(200, 120) })).toBe(1);
    expect(resolveBeatorajaPlaySliderValue(6, {})).toBe(0);
    expect(resolveBeatorajaPlaySliderValue(4, {})).toBe(0);
    expect(resolveBeatorajaPlaySliderValue(17, sliders)).toBeUndefined();
  });
});

describe('beatorajaNoteGraphHeight', () => {
  it('holds 20 notes, or the next ten above the busiest second up to 100', () => {
    expect(beatorajaNoteGraphHeight([])).toBe(20);
    expect(beatorajaNoteGraphHeight([3, 20])).toBe(20);
    expect(beatorajaNoteGraphHeight([21])).toBe(30);
    expect(beatorajaNoteGraphHeight([30])).toBe(40);
    // 35 fits the 40 the second before it made room for.
    expect(beatorajaNoteGraphHeight([30, 35])).toBe(40);
    expect(beatorajaNoteGraphHeight([95])).toBe(100);
    expect(beatorajaNoteGraphHeight([250])).toBe(100);
  });
});

describe('BeatorajaJudgeStateTracker', () => {
  const tap = (channel: string, startMs: number): BeatorajaJudgeGraphNote => ({ channel, startMs, endMs: startMs });
  const bucketsOf = (tracker: BeatorajaJudgeStateTracker, type = 1) => tracker.graph(type)?.buckets;

  it('starts with every note unjudged in its second', () => {
    const tracker = new BeatorajaJudgeStateTracker([tap('11', 0), tap('12', 0), tap('11', 1500)], 3, 2400);
    expect(tracker.graph(1)).toEqual({
      buckets: [
        [2, 0, 0, 0, 0, 0],
        [1, 0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0, 0],
      ],
      maxCount: 20,
      totalMs: 2400,
      popn: false,
    });
    expect(tracker.graph(2)?.buckets[0]).toEqual([2, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(tracker.graph(0)).toBeUndefined();
    expect(new BeatorajaJudgeStateTracker([], 0, 0).graph(1)).toBeUndefined();
    expect(new BeatorajaJudgeStateTracker([tap('11', 0)], 1, 0, true).graph(2)?.popn).toBe(true);
  });

  it("moves the judged lane's nearest note, in the second the note is in", () => {
    const tracker = new BeatorajaJudgeStateTracker([tap('11', 950), tap('11', 1050), tap('12', 990)], 2, 1050);
    // Judged past the second's edge: the note itself is in second 0.
    const first: PlayJudgment = { judge: 'GREAT', seconds: 1.01, deltaMs: 60, channel: '11' };
    tracker.follow([first]);
    expect(bucketsOf(tracker)).toEqual([
      [1, 0, 1, 0, 0, 0],
      [1, 0, 0, 0, 0, 0],
    ]);
    tracker.follow([first, { judge: 'PERFECT', seconds: 1.05, deltaMs: 0, channel: '11' }]);
    expect(bucketsOf(tracker)).toEqual([
      [1, 0, 1, 0, 0, 0],
      [0, 1, 0, 0, 0, 0],
    ]);
  });

  it('gives a judgment without an offset (AUTO PLAY) to the first note due on its lane', () => {
    const tracker = new BeatorajaJudgeStateTracker([tap('11', 900), tap('11', 1000), tap('11', 2500)], 3, 2500);
    const auto = (judge: PlayJudgment['judge']): PlayJudgment => ({ judge, seconds: 1.2, channel: '11' });
    // The third has no note due yet.
    tracker.follow([auto('GREAT'), auto('PERFECT'), auto('PERFECT')]);
    expect(bucketsOf(tracker)).toEqual([
      [0, 0, 1, 0, 0, 0],
      [0, 1, 0, 0, 0, 0],
      [1, 0, 0, 0, 0, 0],
    ]);
  });

  it('parts type 2 into early and late, but a PERFECT', () => {
    const tracker = new BeatorajaJudgeStateTracker(
      [1, 2, 3, 4, 5].map((n) => tap(`1${n}`, 0)),
      1,
      0,
    );
    tracker.follow([
      { judge: 'PERFECT', seconds: 0.005, deltaMs: 5, channel: '11' },
      { judge: 'GREAT', seconds: -0.02, deltaMs: -20, channel: '12' },
      // Whole ms count: half a ms late is on time, which goes with the early ones.
      { judge: 'GREAT', seconds: 0.0005, deltaMs: 0.5, channel: '13' },
      { judge: 'BAD', seconds: 0.12, deltaMs: 120, channel: '14' },
      { judge: 'POOR', seconds: 0.3, deltaMs: 300, channel: '15' },
    ]);
    expect(bucketsOf(tracker, 2)).toEqual([[0, 1, 2, 0, 0, 0, 0, 0, 1, 1]]);
    expect(bucketsOf(tracker)).toEqual([[0, 1, 2, 0, 1, 1]]);
  });

  it('counts a long note judged at its end in the second of its head', () => {
    const long = { channel: '11', startMs: 500, endMs: 3500 };
    const tracker = new BeatorajaJudgeStateTracker([long, tap('11', 4000)], 5, 4000);
    tracker.follow([{ judge: 'GOOD', seconds: 3.4, deltaMs: 40, channel: '11' }]);
    expect(bucketsOf(tracker)?.[0]).toEqual([0, 0, 0, 1, 0, 0]);
  });

  it('finds a note held past later ones, and passes over the notes judged or left behind', () => {
    const held = { channel: '11', startMs: 0, endMs: 9000 };
    const tracker = new BeatorajaJudgeStateTracker([held, tap('11', 2000), tap('11', 4000), tap('11', 8900)], 10, 9000);
    tracker.follow([
      // No other note is near: the held one, though two notes start between its start and here.
      { judge: 'GREAT', seconds: 6, deltaMs: 0, channel: '11' },
      { judge: 'GOOD', seconds: 4, deltaMs: 0, channel: '11' },
      { judge: 'PERFECT', seconds: 8.9, deltaMs: 0, channel: '11' },
      // No timed judgment came for the note at 2 s: the first that waits is still due.
      { judge: 'BAD', seconds: 9, channel: '11' },
      { judge: 'POOR', seconds: 9, channel: '11' },
    ]);
    const waiting = bucketsOf(tracker)!.map((bucket) => bucket[0]);
    expect(waiting).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(bucketsOf(tracker)![0]).toEqual([0, 0, 1, 0, 0, 0]);
    expect(bucketsOf(tracker)![2]).toEqual([0, 0, 0, 0, 1, 0]);
    expect(bucketsOf(tracker)![4]).toEqual([0, 0, 0, 1, 0, 0]);
    // A seek back: the notes wait again, from the first.
    tracker.follow([{ judge: 'PERFECT', seconds: 0, channel: '11' }]);
    expect(bucketsOf(tracker)!.map((bucket) => bucket[0])).toEqual([0, 0, 1, 0, 1, 0, 0, 0, 1, 0]);
  });

  it('counts a CN missed at its head as missed at its end too', () => {
    const head = (startMs: number): BeatorajaJudgeGraphNote => ({ ...tap('11', startMs), head: true });
    const tracker = new BeatorajaJudgeStateTracker([head(500), tap('11', 2500), head(3500), tap('11', 4500)], 5, 4500);
    tracker.follow([
      { judge: 'POOR', seconds: 0.8, deltaMs: 300, channel: '11' },
      // The end waits for a judgment of its own after any other judgment of the head.
      { judge: 'BAD', seconds: 3.6, deltaMs: 100, channel: '11' },
    ]);
    expect(bucketsOf(tracker)?.map((bucket) => bucket[5])).toEqual([1, 0, 1, 0, 0]);
    expect(bucketsOf(tracker)?.map((bucket) => bucket[0])).toEqual([0, 0, 0, 0, 1]);
  });

  it('takes a note of another lane when the judged one has none (a chart shown with its sides swapped)', () => {
    const tracker = new BeatorajaJudgeStateTracker([tap('21', 100), tap('22', 5000)], 6, 5000);
    // The second is far from every note, and counts nowhere.
    tracker.follow([
      { judge: 'PERFECT', seconds: 0.1, deltaMs: 0, channel: '11' },
      { judge: 'PERFECT', seconds: 2, deltaMs: 0, channel: '11' },
    ]);
    expect(bucketsOf(tracker)?.map((bucket) => bucket[1])).toEqual([1, 0, 0, 0, 0, 0]);
    expect(bucketsOf(tracker)?.[5]).toEqual([1, 0, 0, 0, 0, 0]);
  });

  it('starts over for judgments that do not continue the last ones (a seek)', () => {
    const tracker = new BeatorajaJudgeStateTracker([tap('11', 0), tap('11', 1000)], 2, 1000);
    const first: PlayJudgment = { judge: 'PERFECT', seconds: 0, deltaMs: 0, channel: '11' };
    tracker.follow([first, { judge: 'GREAT', seconds: 1.02, deltaMs: 20, channel: '11' }]);
    tracker.follow([{ ...first, judge: 'BAD' }]);
    expect(bucketsOf(tracker)).toEqual([
      [0, 0, 0, 0, 1, 0],
      [1, 0, 0, 0, 0, 0],
    ]);
    tracker.follow([]);
    expect(bucketsOf(tracker)?.map((bucket) => bucket[0])).toEqual([1, 1]);
  });

  it("numbers a judgment's slot", () => {
    expect(['PERFECT', 'GREAT', 'GOOD', 'BAD', 'POOR', 'MISS', 'READY'].map(beatorajaJudgeStateSlot)).toEqual([
      1, 2, 3, 4, 5, 5, 0,
    ]);
  });
});

describe('lane judgments', () => {
  it('names the side and lane of a lane-judgment ref', () => {
    expect(beatorajaLaneJudgeRef(500)).toEqual({ side: 1, lane: 0 });
    expect(beatorajaLaneJudgeRef(509)).toEqual({ side: 1, lane: 9 });
    expect(beatorajaLaneJudgeRef(513)).toEqual({ side: 2, lane: 3 });
    expect(beatorajaLaneJudgeRef(520)).toBeUndefined();
    expect(beatorajaLaneJudgeRef(11)).toBeUndefined();
  });

  it('starts the lanes of the play variant at 0 and gives the others -1', () => {
    const lanes = (count: number) => Array.from({ length: 10 }, (_, lane) => (lane < count ? 0 : -1));
    expect(initialBeatorajaLaneJudgeValues('5', 1)).toEqual(lanes(7));
    expect(initialBeatorajaLaneJudgeValues('7', 1)).toEqual(lanes(9));
    expect(initialBeatorajaLaneJudgeValues('9', 1)).toEqual(lanes(10));
    for (const single of ['5', '7', '9', '24', 'generic-6']) {
      expect(initialBeatorajaLaneJudgeValues(single, 2)).toEqual(lanes(0));
    }
    for (const side of [1, 2] as const) {
      expect(initialBeatorajaLaneJudgeValues('10', side)).toEqual(lanes(7));
      expect(initialBeatorajaLaneJudgeValues('14', side)).toEqual(lanes(9));
      expect(initialBeatorajaLaneJudgeValues('48', side)).toEqual(lanes(10));
    }
    expect(initialBeatorajaLaneJudgeValues('generic-6', 1)).toEqual(lanes(10));
  });
});

describe('writeBeatorajaPlayOffset', () => {
  const offsets = (overrides: Partial<BeatorajaPlayOffsetInput> = {}): BeatorajaPlayOffsetInput => ({
    laneHeight: 580,
    comboDigits: { 1: { width: 40, space: 0 }, 2: { width: 30, space: 6 } },
    ...overrides,
  });
  const write = (id: number, input: BeatorajaPlayOffsetInput): BeatorajaSkinOffsetValue | undefined => {
    const out = { ...ZERO_BEATORAJA_OFFSET };
    return writeBeatorajaPlayOffset(id, input, out) ? out : undefined;
  };

  it('raises the lane by the LIFT and leaves the offset to the skin without one', () => {
    expect(write(OFFSET_LIFT, offsets({ cover: cover({ lift: 0.25 }) }))).toMatchObject({ x: 0, y: 145, a: 0 });
    expect(write(OFFSET_LIFT, offsets({ cover: cover({}) }))).toBeUndefined();
    expect(write(OFFSET_LIFT, offsets())).toBeUndefined();
  });

  it('hides HIDDEN+ while off and raises its edge within the lane above the LIFT', () => {
    expect(write(OFFSET_HIDDEN_COVER, offsets({ cover: cover({ hidden: 0.5 }) }))).toMatchObject({ a: -255 });
    expect(write(OFFSET_HIDDEN_COVER, offsets())).toMatchObject({ a: -255 });
    expect(write(OFFSET_HIDDEN_COVER, offsets({ cover: cover({ hidden: 0.5, hiddenOn: true }) }))).toMatchObject({
      y: 290,
      a: 0,
    });
    expect(
      write(OFFSET_HIDDEN_COVER, offsets({ cover: cover({ hidden: 0.5, hiddenOn: true, lift: 0.5 }) })),
    ).toMatchObject({ y: 145, a: 0 });
  });

  it('moves cover readouts down by SUDDEN+ above the active LIFT and resets when off', () => {
    expect(
      write(OFFSET_LANECOVER, offsets({ cover: cover({ sudden: 0.5, suddenOn: true, lift: 0.25 }) })),
    ).toMatchObject({ y: -217.5 });
    expect(
      write(OFFSET_LANECOVER, offsets({ cover: cover({ sudden: 0.5, suddenOn: false, lift: 0.25 }) })),
    ).toMatchObject({ y: 0 });
    expect(
      write(OFFSET_LANECOVER, offsets({ cover: cover({ sudden: 0.5, suddenOn: true, lift: 0.25, liftOn: false }) })),
    ).toMatchObject({ y: -290 });
    expect(write(OFFSET_LIFT, offsets({ cover: cover({ lift: 0.25, liftOn: false }) }))).toBeUndefined();
  });

  it("shifts the judge word left by half its combo digits' width", () => {
    expect(write(SYNTHETIC_OFFSET_JUDGE_WORD_SHIFT_1P, offsets())?.x).toBe(-20);
    expect(write(SYNTHETIC_OFFSET_JUDGE_WORD_SHIFT_1P, offsets({ plateCombos: [0, 45, 0] }))?.x).toBe(-20);
    expect(write(SYNTHETIC_OFFSET_JUDGE_WORD_SHIFT_1P, offsets({ plateCombos: [123, 45, 0] }))?.x).toBe(-60);
    expect(write(SYNTHETIC_OFFSET_JUDGE_WORD_SHIFT_2P, offsets({ plateCombos: [123, 45, 0] }))?.x).toBe(-36);
  });

  it('sets no other offset', () => {
    expect(write(OFFSET_ALL, offsets())).toBeUndefined();
  });
});

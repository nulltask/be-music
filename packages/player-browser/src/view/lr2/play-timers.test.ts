import type { LR2Skin } from '@be-music/skin-lr2';
import { LR2_TIMER } from '@be-music/skin-lr2/ids';
import type { ChartPlayVariant } from '@be-music/chart-model';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { KEY_ON_FADE_OUT_MS } from '../../stage/design.ts';
import type { PlayViewEvent } from '../types.ts';
import { LR2_BOMB_FALLBACK_MS, LR2PlayTimers, type LR2PlayTimerFrame, type LR2PlayTimerSource } from './play-timers.ts';

type Gauge = LR2PlayTimerFrame['standing']['gauge'];

/** A running play and the frame its timers read: the play clock, intro, beat, key beams and gauges are the test's to set. */
function createPlay(overrides: { variant?: ChartPlayVariant; footPedalChannel?: string } = {}) {
  const state = { now: 0, seconds: undefined as number | undefined, intro: false, beat: 0, disposed: false };
  const play: LR2PlayTimerSource = {
    chart: {},
    chartPlayVariant: overrides.variant ?? '7',
    ...(overrides.footPedalChannel !== undefined ? { footPedalChannel: overrides.footPedalChannel } : {}),
    get disposed() {
      return state.disposed;
    },
    keyBeamStartedAt: new Map<string, number>(),
    keyBeamFadeStartedAt: new Map<string, number>(),
    playClock: () => state.now,
    isIntroPlaying: () => state.intro,
    currentBeat: () => state.beat,
  };
  const heldLanes = new Set<string>();
  const frame: { -readonly [Key in keyof LR2PlayTimerFrame]: LR2PlayTimerFrame[Key] } = {
    get seconds() {
      return state.seconds ?? state.now / 1000;
    },
    heldLanes,
    standing: { gauge: { type: 'GROOVE', current: 20, max: 100 } },
  };
  return { play, state, frame, heldLanes, timers: new LR2PlayTimers({ play, playFrame: frame }) };
}

/** A skin with one element on each of `timers`, whose keyframes end at `spanMs`. */
function skinWithSpans(timers: readonly number[], spanMs: number): LR2Skin {
  return {
    images: timers.map((timer) => ({
      destination: { timer },
      keyframes: [
        { time: 0, timer },
        { time: spanMs, timer },
      ],
    })),
    numbers: [],
    texts: [],
    sliders: [],
    bargraphs: [],
    judgeLines: [],
    grooveGauges: [],
    nowCombos: [],
    judges: {},
    judges2P: {},
  } as unknown as LR2Skin;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('LR2PlayTimers', () => {
  test('the scene start starts timer 0, and timer 1 at once without #STARTINPUT', () => {
    const { timers } = createPlay();
    timers.handle({ kind: 'scene-start', atMs: 100 }, undefined);
    expect(timers.startedAt(LR2_TIMER.SCENE_START)).toBe(100);
    expect(timers.startedAt(LR2_TIMER.START_INPUT)).toBe(100);
    expect(timers.isActive(LR2_TIMER.READY)).toBe(false);
  });

  test('timer 1 starts #STARTINPUT after the scene start, counted from the moment', () => {
    vi.useFakeTimers();
    const { timers, state } = createPlay();
    // The view hears of the scene start a frame late: the wait counts from the moment, not from the frame.
    state.now = 116;
    timers.handle({ kind: 'scene-start', atMs: 100 }, 500);
    expect(timers.isActive(LR2_TIMER.START_INPUT)).toBe(false);
    vi.advanceTimersByTime(483);
    expect(timers.isActive(LR2_TIMER.START_INPUT)).toBe(false);
    state.now = 600;
    vi.advanceTimersByTime(1);
    expect(timers.startedAt(LR2_TIMER.START_INPUT)).toBe(600);
  });

  test('READY, play start, the exit and the full combo start their timers at their moments', () => {
    const { timers } = createPlay();
    timers.handle({ kind: 'load-end', atMs: 10 }, undefined);
    timers.handle({ kind: 'play-start', atMs: 20 }, undefined);
    timers.handle({ kind: 'exit-fade-out', atMs: 30 }, undefined);
    timers.handle({ kind: 'exit-close', atMs: 40 }, undefined);
    timers.handle({ kind: 'full-combo', atMs: 50 }, undefined);
    expect(timers.startedAt(LR2_TIMER.READY)).toBe(10);
    expect(timers.startedAt(LR2_TIMER.PLAY)).toBe(20);
    expect(timers.startedAt(LR2_TIMER.FADE_OUT)).toBe(30);
    expect(timers.startedAt(LR2_TIMER.FAILED)).toBe(40);
    expect(timers.startedAt(LR2_TIMER.FULL_COMBO_1P)).toBe(50);
    expect(timers.startedAt(LR2_TIMER.FULL_COMBO_2P)).toBe(50);
  });

  test('a judge timer runs only once its side has judged, and restarts on each judgment', () => {
    const { timers, state } = createPlay();
    timers.handle({ kind: 'scene-start', atMs: 100 }, undefined);
    state.now = 400;
    expect(timers.isActive(LR2_TIMER.JUDGE_1P)).toBe(false);
    timers.handle({ kind: 'judge', judge: 'GREAT', side: '2P', atMs: 350 }, undefined);
    expect(timers.elapsed(LR2_TIMER.JUDGE_2P)).toBe(50);
    expect(timers.isActive(LR2_TIMER.JUDGE_1P)).toBe(false);
    timers.handle({ kind: 'judge', judge: 'GREAT', side: '2P', atMs: 400 }, undefined);
    expect(timers.elapsed(LR2_TIMER.JUDGE_2P)).toBe(0);
  });

  test("a judgment on a skin of beatoraja's dialect starts its place's timers, one of three on 9 keys", () => {
    const plates = { perfect: { destination: { timer: 46 }, keyframes: [] } };
    const skin = {
      ...skinWithSpans([], 0),
      dialect: 'beatoraja',
      informationType: 4,
      judges: plates,
    } as unknown as LR2Skin;
    const nine = createPlay({ variant: '9' });
    nine.timers.setSpans({ ...skin, judges2P: plates, judges3P: plates } as unknown as LR2Skin);
    nine.state.now = 400;
    nine.timers.handle({ kind: 'judge', judge: 'GREAT', side: '1P', channel: '11', atMs: 350 }, undefined);
    expect([46, 446, 47, 447].map((timer) => nine.timers.isActive(timer))).toEqual([true, true, false, false]);
    nine.timers.handle({ kind: 'judge', judge: 'GREAT', side: '1P', channel: '25', atMs: 400 }, undefined);
    // The other places' combos go out; their plates play on.
    expect([46, 446, 247, 448].map((timer) => nine.timers.isActive(timer))).toEqual([true, false, true, true]);

    const seven = createPlay();
    seven.timers.setSpans({ ...skin, judges2P: plates, judges3P: plates } as unknown as LR2Skin);
    seven.timers.handle({ kind: 'judge', judge: 'GREAT', side: '1P', channel: '19', atMs: 0 }, undefined);
    expect([46, 47, 247].map((timer) => seven.timers.isActive(timer))).toEqual([true, false, false]);
  });

  test("a score past beatoraja's marks starts their timers on a skin of its dialect alone", () => {
    const score = { exScore: 160, totalNotes: 100, hasJudgment: true, bestEXScore: 150, targetEXScore: 170 };
    const { timers } = createPlay();
    timers.setSpans({ ...skinWithSpans([], 0), dialect: 'beatoraja' } as LR2Skin);
    timers.followScore(score, 40);
    expect([348, 349, 350, 351, 352].map((timer) => timers.startedAt(timer))).toEqual([
      40,
      40,
      undefined,
      40,
      undefined,
    ]);
    timers.followScore({ ...score, exScore: 180 }, 60);
    expect([348, 350, 352].map((timer) => timers.startedAt(timer))).toEqual([40, 60, 60]);

    const lr2 = createPlay();
    lr2.timers.setSpans({ ...skinWithSpans([], 0), dialect: 'lr2' } as LR2Skin);
    lr2.timers.followScore(score, 40);
    expect(lr2.timers.isActive(348)).toBe(false);
  });

  test.each([
    ['17', '7'],
    ['26', '14'],
  ] as const)("a pedal chart's lane timers follow the lanes its notes are drawn in (pedal %s)", (pedal, variant) => {
    const { timers } = createPlay({ variant, footPedalChannel: pedal });
    const lanes = ['11', '18', '19', pedal, '16'];
    // A FOOTPEDAL or 9KEYS skin: keys 1-7, the pedal 8, the scratch 9.
    for (const informationType of [19, 4]) {
      timers.setSpans({ ...skinWithSpans([], 0), informationType } as LR2Skin);
      expect(lanes.map((channel) => timers.laneTimer('bomb', channel))).toEqual([51, 56, 57, 58, 59]);
      expect(lanes.map((channel) => timers.laneTimer('key-on', channel))).toEqual([101, 106, 107, 108, 109]);
    }
    // A 14KEYS skin: the pedal is the 2P scratch.
    timers.setSpans({ ...skinWithSpans([], 0), informationType: 2 } as LR2Skin);
    expect(lanes.map((channel) => timers.laneTimer('bomb', channel))).toEqual([51, 56, 57, 60, 50]);
    expect(lanes.map((channel) => timers.laneTimer('key-on', channel))).toEqual([101, 106, 107, 110, 100]);
  });

  test("a 10KEYS chart's 2P lanes light keys 3 to 7 of a 14KEYS skin, next to its right scratch", () => {
    const { timers } = createPlay({ variant: '10' });
    timers.setSpans({
      ...skinWithSpans([], 0),
      informationType: 2,
      scratchFlip: { scratchSide1P: 0, scratchSide2P: 1 },
    } as LR2Skin);
    expect(['11', '15', '21', '25', '26'].map((channel) => timers.laneTimer('bomb', channel))).toEqual([
      51, 55, 63, 67, 60,
    ]);
  });

  test('a bomb starts its lane bomb timer until the playfield retires it', () => {
    const { timers } = createPlay();
    timers.handle({ kind: 'bomb', channel: '13', atMs: 5 }, undefined);
    timers.handle({ kind: 'bomb', channel: '26', atMs: 6 }, undefined);
    expect(timers.startedAt(LR2_TIMER.BOMB_1P + 3)).toBe(5);
    expect(timers.startedAt(LR2_TIMER.BOMB_2P)).toBe(6);
    timers.bombRetired('13');
    expect(timers.isActive(LR2_TIMER.BOMB_1P + 3)).toBe(false);
    expect(timers.isActive(LR2_TIMER.BOMB_2P)).toBe(true);
  });

  test("a skin's #JUDGETIMER sets the bombs off from the judgments up to it", () => {
    const skin = (judgeTimer: number) =>
      ({ ...skinWithSpans([], 0), dialect: 'beatoraja', dialectElements: { judgeTimer } }) as unknown as LR2Skin;
    const bombOf = (judgeTimer: number, event: Partial<Extract<PlayViewEvent, { kind: 'judge' }>>) => {
      const { timers } = createPlay();
      timers.setSpans(skin(judgeTimer));
      const judged = { kind: 'judge', judge: 'GREAT', side: '1P', channel: '11', atMs: 10, ...event } as const;
      timers.handle(judged, undefined);
      return timers.isActive(51);
    };
    expect([0, 2, 3].map((judgeTimer) => bombOf(judgeTimer, { judge: 'GOOD' }))).toEqual([false, true, true]);
    expect([0, 2].map((judgeTimer) => bombOf(judgeTimer, { judge: 'GREAT' }))).toEqual([false, true]);
    expect(bombOf(0, { judge: 'PERFECT' })).toBe(true);
    expect(bombOf(3, { judge: 'BAD' })).toBe(true);
    expect(bombOf(3, { judge: 'POOR' })).toBe(false);
    expect(bombOf(3, { judge: 'POOR', emptyPoor: true })).toBe(false);

    // The playfield's own bombs, for a PERFECT and a GREAT, neither start nor stop these.
    const { timers } = createPlay();
    timers.setSpans(skin(0));
    timers.handle({ kind: 'bomb', channel: '11', atMs: 10 }, undefined);
    expect(timers.isActive(51)).toBe(false);
    timers.handle({ kind: 'judge', judge: 'PERFECT', side: '1P', channel: '11', atMs: 20 }, undefined);
    timers.bombRetired('11');
    expect(timers.startedAt(51)).toBe(20);
    // GREAT is what LR2 has: the playfield's bombs.
    timers.setSpans(skin(1));
    timers.handle({ kind: 'bomb', channel: '12', atMs: 30 }, undefined);
    expect(timers.startedAt(52)).toBe(30);
  });

  test("a bomb lasts the skin's span on its timer, else LR2's 150 ms", () => {
    const { timers } = createPlay();
    expect(timers.bombDurationMs('11')).toBe(LR2_BOMB_FALLBACK_MS);
    timers.setSpans(skinWithSpans([LR2_TIMER.BOMB_1P + 1], 240));
    expect(timers.bombDurationMs('11')).toBe(240);
    expect(timers.bombDurationMs('12')).toBe(LR2_BOMB_FALLBACK_MS);
  });

  test("a key beam fades over the skin's span on its key-on timer, else the default fade", () => {
    const { timers } = createPlay();
    expect(timers.keyOnFadeMs('11')).toBe(KEY_ON_FADE_OUT_MS);
    timers.setSpans(skinWithSpans([LR2_TIMER.KEY_ON_1P + 1], 90));
    expect(timers.keyOnFadeMs('11')).toBe(90);
    expect(timers.keyOnFadeMsOfTimer(LR2_TIMER.KEY_ON_1P + 1)).toBe(90);
  });

  test('switches an authored beam from key-on to key-off without leaving the held sprite visible', () => {
    const { timers, play, state } = createPlay();
    const keyOn = LR2_TIMER.KEY_ON_1P + 1;
    const keyOff = LR2_TIMER.KEY_OFF_1P + 1;
    timers.setSpans(skinWithSpans([keyOff], 100));
    play.keyBeamStartedAt.set('11', 10);
    expect(timers.isActive(keyOn)).toBe(true);
    state.now = 20;
    timers.handle({ kind: 'lane', channel: '11', action: 'release', atMs: state.now }, undefined);
    expect(timers.isActive(keyOn)).toBe(false);
    expect(timers.isActive(keyOff)).toBe(true);
    timers.handle({ kind: 'lane', channel: '11', action: 'press', atMs: state.now }, undefined);
    expect(timers.isActive(keyOn)).toBe(true);
    expect(timers.isActive(keyOff)).toBe(false);
  });

  test('starts a key-off timer on release and cancels it when the key is pressed again', () => {
    const { timers, state } = createPlay();
    state.now = 200;
    timers.handle({ kind: 'lane', channel: '11', action: 'release', atMs: state.now }, undefined);
    expect(timers.isActive(LR2_TIMER.KEY_OFF_1P + 1)).toBe(true);
    expect(timers.elapsed(LR2_TIMER.KEY_OFF_1P + 1)).toBe(0);
    state.now = 250;
    expect(timers.elapsed(LR2_TIMER.KEY_OFF_1P + 1)).toBe(50);
    timers.handle({ kind: 'lane', channel: '11', action: 'press', atMs: state.now }, undefined);
    expect(timers.isActive(LR2_TIMER.KEY_OFF_1P + 1)).toBe(false);
  });

  test('a gauge rise starts timer 42, which runs on; reaching 100 % starts 44 in its place until the gauge falls', () => {
    const { timers } = createPlay();
    timers.handle({ kind: 'gauge', previous: 90, next: 92, atMs: 0 }, undefined);
    expect(timers.startedAt(LR2_TIMER.GAUGE_UP_1P)).toBe(0);
    expect(timers.isActive(LR2_TIMER.GAUGE_MAX_1P)).toBe(false);
    timers.handle({ kind: 'gauge', previous: 98, next: 100, atMs: 200 }, undefined);
    expect(timers.isActive(LR2_TIMER.GAUGE_UP_1P)).toBe(false);
    expect(timers.startedAt(LR2_TIMER.GAUGE_MAX_1P)).toBe(200);
    timers.handle({ kind: 'gauge', previous: 100, next: 96, atMs: 400 }, undefined);
    expect(timers.isActive(LR2_TIMER.GAUGE_MAX_1P)).toBe(false);
  });

  test('the last note starts timer 143 once, and again after a seek before it', () => {
    const { timers } = createPlay();
    const player = (notesDone: boolean) => ({ '1P': { notesDone, fullCombo: false, gauge: 80 } });
    timers.follow(player(false), 0);
    expect(timers.isActive(LR2_TIMER.LAST_NOTE_1P)).toBe(false);
    timers.follow(player(true), 100);
    timers.follow(player(true), 200);
    expect(timers.startedAt(LR2_TIMER.LAST_NOTE_1P)).toBe(100);
    expect(timers.isActive(LR2_TIMER.LAST_NOTE_2P)).toBe(false);
    timers.handle({ kind: 'seek', seconds: 1, gauge: 80, judgments: [], atMs: 300 }, undefined);
    expect(timers.isActive(LR2_TIMER.LAST_NOTE_1P)).toBe(false);
    timers.follow(player(false), 400);
    timers.follow(player(true), 500);
    expect(timers.startedAt(LR2_TIMER.LAST_NOTE_1P)).toBe(500);
  });

  test('the timer of a full gauge runs from the start of a play whose gauge starts full', () => {
    const startedOn = (gauge: Gauge, dialect: 'lr2' | 'beatoraja' = 'lr2') => {
      const { timers, frame } = createPlay();
      timers.setSpans({ ...skinWithSpans([], 0), dialect });
      frame.standing = { gauge };
      timers.handle({ kind: 'play-start', atMs: 20 }, undefined);
      return timers.startedAt(LR2_TIMER.GAUGE_MAX_1P);
    };
    expect(startedOn({ type: 'HARD', current: 100, max: 100 })).toBe(20);
    expect(startedOn({ type: 'COURSE-HARD', current: 100, max: 100 })).toBe(20);
    expect(startedOn({ type: 'EXHARDCLASS', current: 100, max: 100 })).toBe(20);
    expect(startedOn({ type: 'GROOVE', current: 20, max: 100 })).toBeUndefined();
    expect(startedOn({ type: 'GROOVE', current: 20, max: 100 }, 'beatoraja')).toBeUndefined();
    // LR2 goes by the gauge alone, so a course stage entered below 100 % has it too; beatoraja by where the gauge is.
    expect(startedOn({ type: 'COURSE-HARD', current: 62, max: 100 })).toBe(20);
    expect(startedOn({ type: 'GRADE-DEATH', current: 62, max: 100 })).toBe(20);
    expect(startedOn({ type: 'EXCLASS', current: 62, max: 100 })).toBe(20);
    expect(startedOn({ type: 'COURSE-HAZARD', current: 62, max: 100 })).toBe(20);
    expect(startedOn({ type: 'GRADE', current: 62, max: 100 })).toBeUndefined();
    expect(startedOn({ type: 'COURSE-HARD', current: 62, max: 100 }, 'beatoraja')).toBeUndefined();
    // LR2 starts a course's GROOVE at 100 % without the timer; beatoraja runs it for any gauge at its top.
    expect(startedOn({ type: 'GRADE', current: 100, max: 100 })).toBeUndefined();
    expect(startedOn({ type: 'GRADE', current: 100, max: 100 }, 'beatoraja')).toBe(20);
    // beatoraja's CLASS is the course gauge of the same picks.
    expect(startedOn({ type: 'CLASS', current: 100, max: 100 })).toBeUndefined();
    expect(startedOn({ type: 'CLASS', current: 100, max: 100 }, 'beatoraja')).toBe(20);
  });

  test('the first judgment below 100 % stops the timer a course stage started with', () => {
    const judge = { kind: 'judge', judge: 'GOOD', side: '1P', atMs: 40 } as const;
    const enter = (current: number, max = 100) => {
      const { timers, frame } = createPlay();
      frame.standing = { gauge: { type: 'GRADE-HARD', current, max } };
      timers.handle({ kind: 'play-start', atMs: 20 }, undefined);
      return timers;
    };
    // One that leaves the gauge as it is, and one that raises it.
    const kept = enter(62);
    kept.handle(judge, undefined);
    expect(kept.isActive(LR2_TIMER.GAUGE_MAX_1P)).toBe(false);
    const raised = enter(62);
    raised.handle({ kind: 'gauge', previous: 62, next: 62.1, atMs: 40 }, undefined);
    expect(raised.isActive(LR2_TIMER.GAUGE_MAX_1P)).toBe(false);
    const full = enter(100);
    full.handle(judge, undefined);
    expect(full.startedAt(LR2_TIMER.GAUGE_MAX_1P)).toBe(20);
    // 100 is not the top of a gauge that runs to 120.
    const ofNineKeys = enter(100, 120);
    ofNineKeys.handle(judge, undefined);
    expect(ofNineKeys.isActive(LR2_TIMER.GAUGE_MAX_1P)).toBe(false);
  });

  test('a judgment of a two-player play stops the full gauge of its own side', () => {
    const { timers, frame } = createPlay();
    frame.standing = { gauge: { type: 'HARD', current: 100, max: 100 } };
    frame.second = { state: { gauge: 62 }, gauge: { type: 'HARD', current: 62, max: 100 } };
    const first = { notesDone: false, fullCombo: false, gauge: 100 };
    timers.handle({ kind: 'play-start', atMs: 20 }, undefined);
    timers.follow({ '1P': first, '2P': { notesDone: false, fullCombo: false } }, 0);
    timers.follow({ '1P': first, '2P': { notesDone: false, fullCombo: false, gauge: 62 } }, 20);
    const running = () => [LR2_TIMER.GAUGE_MAX_1P, LR2_TIMER.GAUGE_MAX_2P].map((timer) => timers.isActive(timer));
    expect(running()).toEqual([true, true]);
    timers.handle({ kind: 'judge', judge: 'GOOD', side: '1P', atMs: 30 }, undefined);
    expect(running()).toEqual([true, true]);
    timers.handle({ kind: 'judge', judge: 'GOOD', side: '2P', atMs: 40 }, undefined);
    expect(running()).toEqual([true, false]);
  });

  test('goes by the 2P player of the frame being drawn, who may join after the timers were made', () => {
    const { timers, frame } = createPlay();
    const running = () => [LR2_TIMER.FULL_COMBO_1P, LR2_TIMER.FULL_COMBO_2P].map((timer) => timers.isActive(timer));
    timers.handle({ kind: 'full-combo', atMs: 10 }, undefined);
    const alone = running();
    timers.handle({ kind: 'seek', seconds: 0, gauge: 20, judgments: [], atMs: 20 }, undefined);
    frame.second = { state: { gauge: 20 } };
    timers.handle({ kind: 'full-combo', atMs: 30 }, undefined);
    expect([alone, running()]).toEqual([
      [true, true],
      [true, false],
    ]);
  });

  test('the first gauge of the 2P player is where it starts, not a rise', () => {
    const { timers, frame } = createPlay();
    const first = { notesDone: false, fullCombo: false, gauge: 20 };
    const start = (type: Gauge['type'], gauge: number) => {
      frame.second = { state: { gauge }, gauge: { type, current: gauge, max: 100 } };
      timers.follow({ '1P': first, '2P': { notesDone: false, fullCombo: false } }, 0);
      timers.follow({ '1P': first, '2P': { notesDone: false, fullCombo: false, gauge } }, 10);
    };
    start('GROOVE', 20);
    expect(timers.isActive(LR2_TIMER.GAUGE_UP_2P)).toBe(false);
    expect(timers.isActive(LR2_TIMER.GAUGE_MAX_2P)).toBe(false);
    start('HARD', 100);
    expect(timers.startedAt(LR2_TIMER.GAUGE_MAX_2P)).toBe(10);
  });

  test('the 2P player of a two-player play has timers of their own', () => {
    const { timers, frame } = createPlay();
    frame.second = { state: { gauge: 100 } };
    const first = { notesDone: false, fullCombo: false, gauge: 80 };
    timers.follow({ '1P': first, '2P': { notesDone: false, fullCombo: false, gauge: 90 } }, 0);
    timers.follow({ '1P': first, '2P': { notesDone: false, fullCombo: false, gauge: 94 } }, 100);
    expect(timers.startedAt(LR2_TIMER.GAUGE_UP_2P)).toBe(100);
    expect(timers.isActive(LR2_TIMER.GAUGE_UP_1P)).toBe(false);
    timers.follow({ '1P': first, '2P': { notesDone: true, fullCombo: true, gauge: 100 } }, 200);
    expect(timers.startedAt(LR2_TIMER.GAUGE_MAX_2P)).toBe(200);
    expect(timers.startedAt(LR2_TIMER.LAST_NOTE_2P)).toBe(200);
    expect(timers.startedAt(LR2_TIMER.FULL_COMBO_2P)).toBe(200);
    // The play's own full combo is the 1P player's alone then.
    expect(timers.isActive(LR2_TIMER.FULL_COMBO_1P)).toBe(false);
    timers.handle({ kind: 'full-combo', atMs: 300 }, undefined);
    expect(timers.startedAt(LR2_TIMER.FULL_COMBO_1P)).toBe(300);
    expect(timers.startedAt(LR2_TIMER.FULL_COMBO_2P)).toBe(200);
    // A seek leaves the full gauge of either side running from there.
    timers.handle({ kind: 'seek', seconds: 1, gauge: 80, judgments: [], atMs: 400 }, undefined);
    expect(timers.isActive(LR2_TIMER.FULL_COMBO_2P)).toBe(false);
    expect(timers.startedAt(LR2_TIMER.GAUGE_MAX_2P)).toBe(400);
  });

  test('a long-note hold runs its timer, and fades it out after the release', () => {
    vi.useFakeTimers();
    const { timers, state } = createPlay();
    const hold = LR2_TIMER.LN_HOLD_1P + 2;
    state.now = 1000;
    timers.handle({ kind: 'lane-hold', channel: '12', untilBeat: 8, atMs: state.now }, undefined);
    expect(timers.startedAt(hold)).toBe(1000);
    expect(timers.releaseFadeAlpha(hold)).toBeUndefined();
    state.now = 2000;
    timers.handle({ kind: 'lane', channel: '12', action: 'release', atMs: state.now }, undefined);
    state.now = 2000 + KEY_ON_FADE_OUT_MS / 2;
    expect(timers.releaseFadeAlpha(hold)).toBeCloseTo(0.5);
    vi.advanceTimersByTime(KEY_ON_FADE_OUT_MS);
    expect(timers.isActive(hold)).toBe(false);
  });

  test('a view that takes over a running play has the timers of one that was there from the start', () => {
    vi.useFakeTimers();
    const gone = LR2_TIMER.LN_HOLD_1P + 2;
    const held = LR2_TIMER.LN_HOLD_1P + 3;
    const fading = LR2_TIMER.LN_HOLD_1P + 4;
    const events: readonly PlayViewEvent[] = [
      { kind: 'scene-start', atMs: 100 },
      { kind: 'load-end', atMs: 700 },
      { kind: 'play-start', atMs: 800 },
      { kind: 'gauge', previous: 98, next: 100, atMs: 900 },
      { kind: 'lane-hold', channel: '12', untilBeat: 8, atMs: 1000 },
      { kind: 'lane', channel: '12', action: 'release', atMs: 1100 },
      { kind: 'lane-hold', channel: '13', untilBeat: 64, atMs: 1200 },
      { kind: 'lane-hold', channel: '14', untilBeat: 10, atMs: 1300 },
      { kind: 'judge', judge: 'GREAT', side: '1P', channel: '15', combo: 4, atMs: 1980 },
      { kind: 'full-combo', atMs: 1980 },
      { kind: 'lane', channel: '14', action: 'release', atMs: 1990 },
    ];
    const ids = Array.from({ length: 150 }, (_, id) => id);
    const player = (notesDone: boolean) => ({ '1P': { notesDone, fullCombo: notesDone, gauge: 100 } });

    const live = createPlay();
    for (const event of events) {
      while (live.state.now < event.atMs) {
        live.state.now += 10;
        vi.advanceTimersByTime(10);
      }
      live.timers.handle(event, 500);
      live.timers.follow(player(event.atMs >= 1980), event.atMs);
    }
    const joined = createPlay();
    live.state.now = joined.state.now = 2000;
    vi.advanceTimersByTime(10);
    for (const event of events) joined.timers.handle(event, 500);
    joined.timers.follow(player(true), 2000);

    const started = ({ timers }: typeof live) => ids.map((id) => [id, timers.startedAt(id)]);
    expect(started(live)[LR2_TIMER.LAST_NOTE_1P]![1]).toBe(1980);
    expect(started(live)[held]![1]).toBe(1200);
    expect(started(live)[gone]![1]).toBeUndefined();
    expect(started(joined)).toEqual(started(live));
    expect(joined.timers.releaseFadeAlpha(fading)).toBeCloseTo(live.timers.releaseFadeAlpha(fading)!);
    // The release's fade ends at its own time, not as long after the take-over.
    vi.advanceTimersByTime(KEY_ON_FADE_OUT_MS - 10);
    expect(joined.timers.isActive(fading)).toBe(false);
    expect(joined.timers.isActive(held)).toBe(true);
  });

  test('a view that takes over a two-player play finds what the 2P player reached', () => {
    const { timers, frame, state } = createPlay();
    const hard = (current: number) => ({
      state: { gauge: current },
      gauge: { type: 'HARD', current, max: 100 } satisfies Gauge,
    });
    const first = { notesDone: false, fullCombo: false, gauge: 80 };
    frame.second = hard(100);
    state.now = 5000;
    timers.handle({ kind: 'play-start', atMs: 20 }, undefined);
    timers.handle({ kind: 'judge', judge: 'PERFECT', side: '2P', atMs: 4000 }, undefined);
    timers.follow({ '1P': first, '2P': { notesDone: true, fullCombo: true, gauge: 100 } }, 5000);
    const { GAUGE_MAX_2P, LAST_NOTE_1P, LAST_NOTE_2P, FULL_COMBO_2P } = LR2_TIMER;
    const of = (...ids: number[]) => ids.map((id) => timers.startedAt(id));
    expect(of(GAUGE_MAX_2P, LAST_NOTE_1P, LAST_NOTE_2P, FULL_COMBO_2P)).toEqual([20, undefined, 4000, 4000]);
  });

  test("a seek stops the judgments' and the lanes' timers and their deferred work, and keeps the scene's", () => {
    vi.useFakeTimers();
    const { timers, state } = createPlay();
    timers.handle({ kind: 'scene-start', atMs: 0 }, undefined);
    timers.handle({ kind: 'play-start', atMs: 10 }, undefined);
    timers.handle({ kind: 'judge', side: '1P', judge: 'PERFECT', atMs: 20 }, undefined);
    timers.handle({ kind: 'bomb', channel: '12', atMs: 20 }, undefined);
    timers.handle({ kind: 'full-combo', atMs: 20 }, undefined);
    timers.handle({ kind: 'gauge', previous: 98, next: 100, atMs: 20 }, undefined);
    state.now = 30;
    timers.handle({ kind: 'lane-hold', channel: '13', untilBeat: 8, atMs: state.now }, undefined);
    timers.handle({ kind: 'lane', channel: '13', action: 'release', atMs: state.now }, undefined);
    state.now = 40;
    timers.handle({ kind: 'seek', seconds: 5, gauge: 80, judgments: [], atMs: 40 }, undefined);
    for (const timer of [
      LR2_TIMER.BOMB_1P + 2,
      LR2_TIMER.FULL_COMBO_1P,
      LR2_TIMER.GAUGE_UP_1P,
      LR2_TIMER.GAUGE_MAX_1P,
    ]) {
      expect(timers.isActive(timer)).toBe(false);
    }
    // The judge timer stops too, as before the first judgment.
    expect(timers.isActive(LR2_TIMER.JUDGE_1P)).toBe(false);
    expect(timers.releaseFadeAlpha(LR2_TIMER.LN_HOLD_1P + 3)).toBeUndefined();
    expect(timers.startedAt(LR2_TIMER.SCENE_START)).toBe(0);
    expect(timers.startedAt(LR2_TIMER.PLAY)).toBe(10);
    // A full gauge there runs its timer again from the seek.
    timers.handle({ kind: 'seek', seconds: 9, gauge: 100, judgments: [], atMs: 50 }, undefined);
    expect(timers.startedAt(LR2_TIMER.GAUGE_MAX_1P)).toBe(50);
  });

  test("reads the play's key beams on the key-on bank, and retires a faded beam unless its key is still down", () => {
    const { timers, play, state, heldLanes } = createPlay();
    const keyOn = LR2_TIMER.KEY_ON_1P + 1;
    play.keyBeamStartedAt.set('11', 10);
    play.keyBeamFadeStartedAt.set('11', 20);
    state.now = 20 + KEY_ON_FADE_OUT_MS / 4;
    expect(timers.isActive(keyOn)).toBe(true);
    expect(timers.startedAt(keyOn)).toBe(10);
    expect(timers.releaseFadeAlpha(keyOn)).toBeCloseTo(0.75);
    state.now = 20 + KEY_ON_FADE_OUT_MS;
    expect(timers.releaseFadeAlpha(keyOn)).toBe(0);
    expect(play.keyBeamFadeStartedAt.has('11')).toBe(false);
    expect(play.keyBeamStartedAt.has('11')).toBe(false);
    expect(timers.isActive(keyOn)).toBe(false);
    // A key held again keeps its beam through the cleanup.
    play.keyBeamStartedAt.set('11', 30);
    play.keyBeamFadeStartedAt.set('11', 30);
    heldLanes.add('11');
    state.now = 30 + KEY_ON_FADE_OUT_MS;
    expect(timers.releaseFadeAlpha(keyOn)).toBe(0);
    expect(timers.isActive(keyOn)).toBe(true);
    expect(play.keyBeamStartedAt.get('11')).toBe(30);
  });

  test("puts each lane's key beam on its own key-on timer: 100 + lane on 1P, 110 + lane on 2P", () => {
    const { timers, play } = createPlay({ variant: '14' });
    play.keyBeamStartedAt.set('16', 1);
    play.keyBeamStartedAt.set('18', 2);
    play.keyBeamStartedAt.set('19', 3);
    play.keyBeamStartedAt.set('23', 4);
    play.keyBeamStartedAt.set('26', 5);
    expect(timers.startedAt(LR2_TIMER.KEY_ON_1P)).toBe(1);
    expect(timers.startedAt(LR2_TIMER.KEY_ON_1P + 6)).toBe(2);
    expect(timers.startedAt(LR2_TIMER.KEY_ON_1P + 7)).toBe(3);
    expect(timers.startedAt(LR2_TIMER.KEY_ON_2P + 3)).toBe(4);
    expect(timers.startedAt(LR2_TIMER.KEY_ON_2P)).toBe(5);
    expect(timers.isActive(LR2_TIMER.KEY_ON_1P + 1)).toBe(false);
    expect(timers.isActive(LR2_TIMER.KEY_ON_2P + 7)).toBe(false);
  });

  test('runs every 9 KEY lane through the 1P key-on bank, the PMS-STD keys 6-9 on 2P channels included', () => {
    const { timers, play, state } = createPlay({ variant: '9' });
    play.keyBeamStartedAt.set('13', 1);
    play.keyBeamStartedAt.set('22', 2);
    play.keyBeamStartedAt.set('25', 3);
    expect(timers.startedAt(LR2_TIMER.KEY_ON_1P + 3)).toBe(1);
    expect(timers.startedAt(LR2_TIMER.KEY_ON_1P + 6)).toBe(2);
    expect(timers.startedAt(LR2_TIMER.KEY_ON_1P + 9)).toBe(3);
    expect(timers.isActive(LR2_TIMER.KEY_ON_2P + 2)).toBe(false);
    // The fade retires the 2P channel's own beam.
    play.keyBeamFadeStartedAt.set('22', 10);
    state.now = 10 + KEY_ON_FADE_OUT_MS;
    expect(timers.releaseFadeAlpha(LR2_TIMER.KEY_ON_1P + 6)).toBe(0);
    expect(play.keyBeamStartedAt.has('22')).toBe(false);
    expect(play.keyBeamStartedAt.has('25')).toBe(true);
  });

  test("leaves a key beam's fade to its own timer, and other timers to the view", () => {
    const { timers, play, state } = createPlay();
    play.keyBeamStartedAt.set('12', 0);
    play.keyBeamFadeStartedAt.set('12', 0);
    state.now = KEY_ON_FADE_OUT_MS / 2;
    expect(timers.releaseFadeAlpha(LR2_TIMER.KEY_ON_1P + 3)).toBeUndefined();
    expect(timers.releaseFadeAlpha(LR2_TIMER.BOMB_1P + 2)).toBeUndefined();
    expect(timers.releaseFadeAlpha(LR2_TIMER.KEY_ON_1P + 2)).toBeCloseTo(0.5);
  });

  test("runs the full-combo timers on after the skin's animation has played out", () => {
    const { timers, state } = createPlay();
    timers.setSpans(skinWithSpans([LR2_TIMER.FULL_COMBO_1P], 1200));
    timers.handle({ kind: 'full-combo', atMs: 0 }, undefined);
    state.now = 5000;
    expect(timers.elapsed(LR2_TIMER.FULL_COMBO_1P)).toBe(5000);
    expect(timers.isActive(LR2_TIMER.FULL_COMBO_2P)).toBe(true);
  });

  test('the rhythm timer runs once the chart plays, one beat being 1000 ms', () => {
    const { timers, state } = createPlay();
    state.intro = true;
    expect(timers.isActive(LR2_TIMER.RHYTHM)).toBe(false);
    state.intro = false;
    state.beat = 12.25;
    expect(timers.isActive(LR2_TIMER.RHYTHM)).toBe(true);
    expect(timers.elapsed(LR2_TIMER.RHYTHM)).toBe(250);
  });

  test('the rhythm timer counts the beats before the chart, and not those a reversal scrolls back to', () => {
    const { timers, state } = createPlay();
    state.beat = -3.75;
    state.seconds = -1.875;
    expect(timers.elapsed(LR2_TIMER.RHYTHM)).toBe(250);
    state.seconds = 12;
    expect(timers.elapsed(LR2_TIMER.RHYTHM)).toBe(0);
  });

  test('a disposed set of timers runs none of its deferred work', () => {
    vi.useFakeTimers();
    const { timers } = createPlay();
    timers.handle({ kind: 'scene-start', atMs: 0 }, 300);
    timers.dispose();
    vi.advanceTimersByTime(300);
    expect(timers.isActive(LR2_TIMER.START_INPUT)).toBe(false);
  });
});

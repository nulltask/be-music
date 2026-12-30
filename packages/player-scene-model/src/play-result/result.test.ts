import { createReplayRules } from '@be-music/player-engine/replay';
import { describe, expect, test } from 'vite-plus/test';
import { createPlayState, reducePlayState, type PlayEvent, type PlayState } from '../play-state/state.ts';
import { makeChart } from '../test-support/library.ts';
import {
  isAutoPlayResult,
  playResultFromPlayState,
  playResultRun,
  resolveResultPresentation,
  type PlayResult,
} from './result.ts';

const chartEntry = makeChart('song', 'Pack/x');
const counts = { total: 4, perfect: 3, great: 1, good: 0, bad: 0, poor: 0, emptyPoor: 0, exScore: 7, score: 7 };
const score = { ...counts, shownPoor: 0 };

function played(...events: PlayEvent[]): PlayState {
  return events.reduce(reducePlayState, createPlayState({ gauge: 20, totalSeconds: 100 }));
}

describe('playResultFromPlayState', () => {
  const frame = (exScore: number, current: number, cleared = false): PlayEvent => ({
    type: 'frame',
    frame: { totalSeconds: 100, summary: { exScore, gauge: { current, max: 100, cleared, type: 'GROOVE' } } },
  });
  const judge = (combo: number, seconds: number, deltaMs?: number): PlayEvent => ({
    type: 'judge',
    judge: { judge: 'PERFECT', combo, ...(deltaMs !== undefined ? { deltaMs } : {}) },
    seconds,
    atMs: seconds * 1000,
  });

  test("limits a single play's lamp by its assisted options under the judge ruleset", () => {
    const state = played(frame(7, 82, true));
    const replay = {
      chart: { notes: [] },
      play: {
        mode: 'manual',
        rules: createReplayRules('lr2'),
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        randomLane: { p1: 'H-RANDOM' },
      },
    } as unknown as NonNullable<import('./result.ts').PlayResult['replay']>;
    const facts = {
      chart: chartEntry,
      score: { ...score, perfect: 2, great: 1, total: 4 },
      seconds: 90,
      tempo: {},
      replay,
    };
    expect(playResultFromPlayState(state, { ...facts, judgeRuleset: 'beatoraja' }).lamp).toBe('LIGHT_ASSIST_EASY');
    expect(playResultFromPlayState(state, { ...facts, judgeRuleset: 'lr2' }).lamp).toBe('EASY');
    expect(playResultFromPlayState(state, { ...facts, judgeRuleset: 'dx' }).lamp).toBe('ASSIST_EASY');
    // A course stage keeps the course's rules; its lamp is the gauge's.
    expect(playResultFromPlayState(state, { ...facts, judgeRuleset: 'beatoraja', run: 'stage' }).lamp).toBe('NORMAL');
    // Played back, which records no replay, the play gets the lamp it got live.
    const { replay: playedReplay, ...playback } = facts;
    for (const judgeRuleset of ['beatoraja', 'lr2', 'dx'])
      expect(playResultFromPlayState(state, { ...playback, playedReplay, judgeRuleset }).lamp).toBe(
        playResultFromPlayState(state, { ...facts, judgeRuleset }).lamp,
      );
  });

  describe('states the facts of the play every screen shows', () => {
    const facts = { chart: chartEntry, score, seconds: 90, tempo: {}, judgeRuleset: 'lr2' };
    const recorded = (play: object = {}) =>
      ({
        chart: { notes: [] },
        play: {
          mode: 'manual',
          rules: createReplayRules('lr2'),
          autoScratch: { p1: false, p2: false },
          gauge: { p1: 'GROOVE' },
          ...play,
        },
      }) as unknown as NonNullable<PlayResult['replay']>;
    const state = played(frame(7, 82, true));

    test('whether it was assisted and saves its score, alike live and played back', () => {
      const read = (play: object) => {
        const live = playResultFromPlayState(state, { ...facts, replay: recorded(play) });
        const playback = playResultFromPlayState(state, { ...facts, playedReplay: recorded(play) });
        expect(playback).toMatchObject({ assisted: live.assisted, savesScore: live.savesScore, lamp: live.lamp });
        return [live.assisted, live.savesScore, live.lamp];
      };
      expect(read({})).toEqual([false, true, 'FULL_COMBO']);
      expect(read({ autoScratch: { p1: true, p2: false } })).toEqual([true, false, 'EASY']);
      // A practice saves nothing whatever its options; a play without a replay used none that a replay records.
      expect(playResultFromPlayState(state, { ...facts, practice: true })).toMatchObject({ savesScore: false });
      expect(playResultFromPlayState(state, facts)).toMatchObject({ assisted: false, savesScore: true });
    });

    test('the BATTLE mode: the one its replay recorded, else the one the chart was prepared in', () => {
      const battle = { battle: { mode: 'D-BATTLE' } };
      const read = (more: object) => playResultFromPlayState(state, { ...facts, ...more }).battleMode;
      expect(read({ replay: recorded(battle) })).toBe('D-BATTLE');
      // The options of the player who plays it back do not matter.
      expect(read({ playedReplay: recorded(battle), battleMode: 'OFF' })).toBe('D-BATTLE');
      expect(read({ playedReplay: recorded(), battleMode: 'D-BATTLE' })).toBe('OFF');
      expect(read({ battleMode: 'TWO-PLAYER' })).toBe('TWO-PLAYER');
      expect(read({})).toBe('OFF');
    });

    test('the BP, over the notes of the `#CONDITIONAL` branches taken, each empty POOR once', () => {
      const read = (counts: object, shownPoor = 0) =>
        playResultFromPlayState(state, { ...facts, score: { ...score, ...counts, shownPoor } }).missCount;
      // Three of four notes judged, one of them a POOR; LR2 shows the two empty POORs in it.
      expect(read({ perfect: 2, great: 0, poor: 1, emptyPoor: 2 }, 3)).toBe(1 + 1 + 2);
      expect(read({ total: 10, perfect: 8, great: 0, playedNoteCount: 8, fullCombo: true })).toBe(0);
    });

    test('the gauge on its own scale, with its border and TOTAL', () => {
      const pms = played({
        type: 'frame',
        frame: {
          totalSeconds: 100,
          summary: {
            exScore: 0,
            gauge: { current: 114, max: 120, clearThreshold: 85, effectiveTotal: 300, cleared: true, type: 'NORMAL' },
          },
        },
      });
      const result = playResultFromPlayState(pms, facts);
      expect(result.finalGauge).toEqual({ current: 114, max: 120, border: 85, total: 300 });
      expect(result).toMatchObject({ gauge: 95, gaugeTotal: 300 });
      expect(result.gaugeBorder).toBeCloseTo((85 / 120) * 100);
      // A play without a frame has the percentage alone.
      const none = playResultFromPlayState(played(), facts);
      expect(none.finalGauge).toEqual({ current: 20, max: 100 });
      expect(none).not.toHaveProperty('gaugeBorder');
      expect(none).not.toHaveProperty('gaugeTotal');
    });
  });

  test('marks the result of a replay played back, and does not pass the replay off as one the play recorded', () => {
    const facts = { chart: chartEntry, score, seconds: 90, tempo: {} };
    const playedReplay = {
      chart: { notes: [] },
      play: {
        mode: 'manual',
        rules: createReplayRules('lr2'),
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
      },
    } as unknown as NonNullable<import('./result.ts').PlayResult['replay']>;
    const result = playResultFromPlayState(played(), { ...facts, playedReplay });
    expect(result.fromReplay).toBe(true);
    expect(result).not.toHaveProperty('replay');
    expect(playResultFromPlayState(played(), facts)).not.toHaveProperty('fromReplay');
  });

  test('lamps a gauge of another source by that source, under the judge ruleset’s top lamp', () => {
    // LR2's DEATH under beatoraja judging (`lr2:DEATH`) clears on NORMAL, as LR2 lamps it; beatoraja's own is EX HARD.
    const death = (source?: string): PlayEvent => ({
      type: 'frame',
      frame: {
        totalSeconds: 100,
        summary: {
          exScore: 7,
          gauge: { current: 82, max: 100, cleared: true, type: 'DEATH', ...(source ? { source } : {}) },
        },
      },
    });
    const facts = { chart: chartEntry, score: { ...score, perfect: 2, great: 1, total: 4 }, seconds: 90, tempo: {} };
    expect(playResultFromPlayState(played(death('lr2')), { ...facts, judgeRuleset: 'beatoraja' }).lamp).toBe('NORMAL');
    expect(playResultFromPlayState(played(death()), { ...facts, judgeRuleset: 'beatoraja' }).lamp).toBe('EX_HARD');
  });

  test('reads the score, gauge, combo and graphs, ending the graphs where the play ended', () => {
    const state = played(frame(2, 24), judge(1, 10, -3), frame(7, 82, true), judge(4, 60, 5));
    const result = playResultFromPlayState(state, {
      chart: chartEntry,
      score,
      seconds: 90,
      tempo: {},
      judgeRuleset: 'lr2',
    });
    expect(result).toMatchObject({
      score: counts,
      maxCombo: 4,
      gauge: 82,
      cleared: true,
      playSeconds: 90,
      gaugeType: 'GROOVE',
      judgeRuleset: 'lr2',
    });
    expect(result.gaugeHistory).toEqual([
      { progress: 0, value: 20 },
      { progress: 0.1, value: 24 },
      { progress: 0.6, value: 82 },
      { progress: 0.9, value: 82 },
    ]);
    expect(result.scoreHistory.at(-1)).toEqual({ progress: 0.9, exScore: 7 });
    expect(result.judgeTimings).toHaveLength(2);
    expect(result.judgments?.map(({ seconds }) => seconds)).toEqual([10, 60]);
    expect(result.judgeWindows).toBeUndefined();
    expect(result.earlyLate?.PERFECT).toEqual({ early: 1, late: 1 });
  });

  test('keeps the judge windows the play was judged by', () => {
    const window = { earlyMs: 21, lateMs: 21 };
    const judgeWindows = { perfect: window, great: window, good: window, bad: window };
    const result = playResultFromPlayState(played(), {
      chart: chartEntry,
      score,
      seconds: 90,
      tempo: {},
      judgeWindows,
    });
    expect(result.judgeWindows).toBe(judgeWindows);
  });

  test('shows an LR2 full combo as cleared even when the physical gauge is below its border', () => {
    const state = played(frame(7, 40), judge(4, 60));
    expect(state.cleared).toBe(false);
    const result = playResultFromPlayState(state, {
      chart: chartEntry,
      score,
      seconds: 100,
      tempo: {},
      judgeRuleset: 'lr2',
    });
    expect(result).toMatchObject({ lamp: 'FULL_COMBO', cleared: true, gauge: 40 });
  });

  test('lamps the play by the one clear-lamp rule', () => {
    const broken = playResultFromPlayState(played(frame(7, 82, true)), {
      chart: chartEntry,
      score: { ...score, fullCombo: false },
      seconds: 100,
      tempo: {},
      judgeRuleset: 'beatoraja',
    });
    expect(broken.lamp).toBe('NORMAL');

    const cleared = played(frame(7, 82, true));
    // Every note judged GREAT or better on a cleared gauge: LR2 tops out at FULL COMBO.
    expect(
      playResultFromPlayState(cleared, { chart: chartEntry, score, seconds: 100, tempo: {}, judgeRuleset: 'lr2' }).lamp,
    ).toBe('FULL_COMBO');
    expect(
      playResultFromPlayState(cleared, { chart: chartEntry, score, seconds: 100, tempo: {}, judgeRuleset: 'beatoraja' })
        .lamp,
    ).toBe('PERFECT');
    expect(
      playResultFromPlayState(played(frame(7, 40)), { chart: chartEntry, score, seconds: 100, tempo: {} }).lamp,
    ).toBe('FAILED');
  });

  test('keeps the scroll modifier the play ran with, and none for a play without one', () => {
    const facts = { chart: chartEntry, score, seconds: 100, tempo: {} };
    expect(playResultFromPlayState(played(), { ...facts, scrollModifier: 'REMOVE' }).scrollModifier).toBe('REMOVE');
    expect(playResultFromPlayState(played(), { ...facts, scrollModifier: 'OFF' })).not.toHaveProperty('scrollModifier');
    expect(playResultFromPlayState(played(), facts)).not.toHaveProperty('scrollModifier');
    const scrollModifierTimeline = [{ beat: 0, speed: 1.5 }];
    expect(
      playResultFromPlayState(played(), { ...facts, scrollModifier: 'ADD', scrollModifierTimeline }),
    ).toMatchObject({ scrollModifier: 'ADD', scrollModifierTimeline });
    expect(playResultFromPlayState(played(), facts)).not.toHaveProperty('scrollModifierTimeline');
  });

  test('carries the run and the course a stage belongs to', () => {
    const course = { kind: 'grade' as const, title: 'Dan', stages: [{ title: 'song' }], stageIndex: 0 };
    const result = playResultFromPlayState(played(), {
      chart: chartEntry,
      score,
      seconds: 100,
      tempo: {},
      run: 'stage',
      course,
    });
    expect(result).toMatchObject({ run: 'stage', course });
  });

  test('counts the time played at the tempo the play ran at, and places its graphs by the chart time', () => {
    const facts = { chart: chartEntry, score, seconds: 50 };
    const state = played(judge(1, 50));
    expect(playResultFromPlayState(state, { ...facts, tempo: {} })).toMatchObject({
      playSeconds: 50,
      playLengthSeconds: 100,
      chartSeconds: 100,
    });
    const slow = playResultFromPlayState(state, { ...facts, tempo: { tempo: 0.5 } });
    expect(slow).toMatchObject({ playSeconds: 100, playLengthSeconds: 200, chartSeconds: 100 });
    expect(slow.gaugeHistory).toEqual(playResultFromPlayState(state, { ...facts, tempo: {} }).gaugeHistory);
    // The first half of the chart at 0.5, the rest at 1; a chart's own base speed multiplies both.
    const tempo = { tempo: 0.5, changes: [{ timeUs: 50_000_000, tempo: 1 }] };
    expect(playResultFromPlayState(state, { ...facts, seconds: 100, tempo })).toMatchObject({
      playSeconds: 150,
      playLengthSeconds: 150,
    });
    expect(playResultFromPlayState(state, { ...facts, seconds: 100, tempo: { ...tempo, baseSpeed: 2 } })).toMatchObject(
      {
        playSeconds: 75,
        playLengthSeconds: 75,
      },
    );
  });
});

describe('isAutoPlayResult', () => {
  const replayOf = (mode: 'manual' | 'auto') =>
    ({
      play: { autoScratch: { p1: false, p2: false }, gauge: { p1: 'GROOVE' }, rules: createReplayRules('lr2'), mode },
    }) as unknown as NonNullable<import('./result.ts').PlayResult['replay']>;

  test('reads the AUTO flag the play carried, or the mode of the replay it recorded', () => {
    expect(isAutoPlayResult({ autoPlay: true })).toBe(true);
    expect(isAutoPlayResult({ replay: replayOf('auto') })).toBe(true);
  });

  test('reads a manual play, with or without a replay, as not AUTO', () => {
    expect(isAutoPlayResult({})).toBe(false);
    expect(isAutoPlayResult({ autoPlay: false, replay: replayOf('manual') })).toBe(false);
  });

  test('carries the AUTO flag from the facts onto the result, and leaves a manual play unflagged', () => {
    const state = played();
    const facts = { chart: chartEntry, score, seconds: 90, tempo: {} };
    expect(playResultFromPlayState(state, { ...facts, autoPlay: true }).autoPlay).toBe(true);
    expect(playResultFromPlayState(state, facts)).not.toHaveProperty('autoPlay');
  });
});

describe('playResultRun', () => {
  test('reads a result without a run as a single play', () => {
    expect(playResultRun({})).toBe('single');
    expect(playResultRun({ run: 'nonstop' })).toBe('nonstop');
  });
});

describe('resolveResultPresentation', () => {
  test('shows a course run on the course-result skin with the course jingles and no retry', () => {
    expect(resolveResultPresentation('course')).toEqual({
      courseResultSkin: true,
      courseJingles: true,
      quickRetry: false,
    });
  });

  test('shows a NONSTOP run as LR2 does: the result skin, the clear / fail jingles and quick retry', () => {
    expect(resolveResultPresentation('nonstop')).toEqual({
      courseResultSkin: false,
      courseJingles: false,
      quickRetry: true,
    });
  });

  test('offers quick retry on a single play only, not on a course stage', () => {
    expect(resolveResultPresentation('single').quickRetry).toBe(true);
    expect(resolveResultPresentation('stage').quickRetry).toBe(false);
  });
});

test('a practice result keeps the practice flag and drops any replay', () => {
  const result = playResultFromPlayState(played(), {
    chart: chartEntry,
    score,
    seconds: 10,
    tempo: {},
    practice: true,
    replay: {
      chart: { notes: [] },
      play: {
        mode: 'manual',
        rules: createReplayRules('lr2'),
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
      },
    } as unknown as NonNullable<PlayResult['replay']>,
  });
  expect(result.practice).toBe(true);
  expect(result.replay).toBeUndefined();
});

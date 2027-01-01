import type { PlayerUIFramePayload } from '@be-music/player-engine/signals';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import type { PlayViewTiming } from '../../view/types.ts';
import {
  beginExitSequence,
  isEveryNoteJudged,
  resolvePlayEnding,
  type PlayEndingContext,
  type PlayEndingInput,
} from './play-ending.ts';
import type { PlayMoment } from './play-session-theme.ts';

const timing = { beatToSeconds: (beat: number) => beat * 0.5 };
const notes = [
  { beat: 4, seconds: 2 },
  { beat: 12, seconds: 6 },
];

function input(overrides: Partial<PlayEndingInput>): PlayEndingInput {
  return { summary: undefined, notes, timing, currentSeconds: 6, tempo: 1, ...overrides };
}

const failedMidPlay = { gauge: { failedMidPlay: true } } as PlayEndingInput['summary'];

describe('resolvePlayEnding', () => {
  test('holds a finished play for the lead-out', () => {
    expect(resolvePlayEnding(input({}))).toEqual({ failed: false, leadOutMs: 4000 });
  });

  test('uses the family music-end target and a wall-clock finish margin', () => {
    expect(resolvePlayEnding(input({ musicEndDelayMs: 5000, finishMarginMs: 300, tempo: 2 }))).toEqual({
      failed: false,
      musicEndAtSeconds: 11,
      finishMarginMs: 300,
      leadOutMs: 2800,
    });
    expect(resolvePlayEnding(input({ musicEndDelayMs: 5000, chartEndSeconds: 9, finishMarginMs: 100 }))).toEqual({
      failed: false,
      musicEndAtSeconds: 14,
      finishMarginMs: 100,
      leadOutMs: 8100,
    });
    expect(resolvePlayEnding(input({ musicEndDelayMs: 5000, currentSeconds: 20 })).leadOutMs).toBe(0);
  });

  test('a failed play never emits a music-end stage or waits for its margin', () => {
    expect(
      resolvePlayEnding(
        input({ summary: failedMidPlay, currentSeconds: 3, musicEndDelayMs: 5000, finishMarginMs: 1000 }),
      ),
    ).toEqual({ failed: true, leadOutMs: 0 });
  });

  test('includes a long-note tail when calculating the family music-end target', () => {
    expect(
      resolvePlayEnding(input({ notes: [{ beat: 4, endBeat: 12, seconds: 2 }], musicEndDelayMs: 5000 }))
        .musicEndAtSeconds,
    ).toBe(11);
  });

  test('takes the lead-out in chart time: at another tempo it is 1 / tempo as long', () => {
    expect(resolvePlayEnding(input({ tempo: 2 })).leadOutMs).toBe(2000);
  });

  test('waits for the last background sound to start when that is past the lead-out', () => {
    expect(resolvePlayEnding(input({ lastBackgroundSoundSeconds: 40, tempo: 2 }))).toEqual({
      failed: false,
      lastSoundAtSeconds: 40,
      leadOutMs: 17_000,
    });
    // A sound that starts within the lead-out changes nothing.
    expect(resolvePlayEnding(input({ lastBackgroundSoundSeconds: 10 }))).toEqual({ failed: false, leadOutMs: 4000 });
  });

  test('leaves a family that times its own music end, and a failed play, without the wait', () => {
    expect(resolvePlayEnding(input({ lastBackgroundSoundSeconds: 40, musicEndDelayMs: 5000 })).musicEndAtSeconds).toBe(
      11,
    );
    expect(
      resolvePlayEnding(input({ summary: failedMidPlay, currentSeconds: 3, lastBackgroundSoundSeconds: 40 })),
    ).toEqual({ failed: true, leadOutMs: 0 });
  });

  test('ends a play cut short by its gauge at once', () => {
    expect(resolvePlayEnding(input({ summary: failedMidPlay, currentSeconds: 3 }))).toEqual({
      failed: true,
      leadOutMs: 0,
    });
  });

  test('ends normally when the gauge emptied but the play went on past the last note', () => {
    expect(resolvePlayEnding(input({ summary: failedMidPlay, currentSeconds: 6 })).failed).toBe(false);
  });
});

/** A play's exit as the session drives it: its theme's timing, the moments raised, the audio bus and a play clock. */
function createExit(viewTiming: Pick<PlayViewTiming, 'fadeOutMs' | 'closeMs'>) {
  const moments: PlayMoment[] = [];
  const fadeOutAudibleTo = vi.fn();
  const state = {
    theme: {
      timing: () => ({ loadEndOffsetMs: 0, playStartOffsetMs: 0, ...viewTiming }),
      moment: (moment: PlayMoment) => moments.push(moment),
      keyOnFadeMs: () => 0,
    },
    disposed: false,
    exiting: false,
    exitFadeOutMs: 0,
    exitFadeStartedAt: undefined,
    exitFadeOutHandle: undefined,
    exitCloseHandle: undefined,
    audioBus: { fadeOutAudibleTo },
    playClock: () => 10_000,
  };
  return {
    ctx: state as unknown as PlayEndingContext,
    moments,
    fadeOutAudibleTo,
    callback: vi.fn(),
    dispose: () => {
      state.disposed = true;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('beginExitSequence', () => {
  // The stock LR2 play skins: `#FADEOUT,550`, `#CLOSE,2050`.
  const lr2 = { fadeOutMs: 550, closeMs: 2050 };

  test('a normal exit fades out on timer 2 alone and moves on after the fade-out, never waiting for #CLOSE', () => {
    const exit = createExit(lr2);
    beginExitSequence(exit.ctx, exit.callback);
    expect(exit.moments).toEqual([{ kind: 'exit-fade-out', at: 10_000 }]);
    expect(exit.fadeOutAudibleTo).toHaveBeenCalledWith(0, 550);
    expect([exit.ctx.exitFadeStartedAt, exit.ctx.exitFadeOutMs]).toEqual([10_000, 550]);
    vi.advanceTimersByTime(549);
    expect(exit.callback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(exit.callback).toHaveBeenCalledTimes(1);
    // No timer 3 (`exit-close`): the FAILED plate is for failures only.
    vi.advanceTimersByTime(5000);
    expect(exit.moments).toEqual([{ kind: 'exit-fade-out', at: 10_000 }]);
    expect(exit.callback).toHaveBeenCalledOnce();
  });

  test('the chart’s end lets its keysounds ring through the fade-out', () => {
    const exit = createExit(lr2);
    beginExitSequence(exit.ctx, exit.callback, { fadeAudio: false });
    expect(exit.moments.map((moment) => moment.kind)).toEqual(['exit-fade-out']);
    expect(exit.fadeOutAudibleTo).not.toHaveBeenCalled();
  });

  test('a theme without a fade-out moves on at once on a normal exit', () => {
    const exit = createExit({ fadeOutMs: 0, closeMs: 2050 });
    beginExitSequence(exit.ctx, exit.callback);
    expect(exit.callback).toHaveBeenCalledTimes(1);
    expect(exit.moments).toEqual([]);
  });

  test('a failed play stops at once: timer 3, the sound fading over #CLOSE, the result after it, no fade-out', () => {
    const exit = createExit(lr2);
    beginExitSequence(exit.ctx, exit.callback, { failed: true });
    expect(exit.moments).toEqual([{ kind: 'exit-close', at: 10_000 }]);
    // The sound fades with the skin's closing animation, over its close time.
    expect(exit.fadeOutAudibleTo).toHaveBeenCalledWith(0, 2050);
    // The picture does not fade: the skin's timer-3 chrome is what shows.
    expect([exit.ctx.exitFadeStartedAt, exit.ctx.exitFadeOutMs]).toEqual([undefined, 0]);
    vi.advanceTimersByTime(2049);
    expect(exit.callback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(exit.callback).toHaveBeenCalledTimes(1);
    expect(exit.moments.map((moment) => moment.kind)).toEqual(['exit-close']);
  });

  test('a failed play on a theme without a close time holds for the minimum, fading its picture', () => {
    const exit = createExit({ fadeOutMs: 450, closeMs: 0 });
    beginExitSequence(exit.ctx, exit.callback, { failed: true });
    expect(exit.moments).toEqual([{ kind: 'exit-close', at: 10_000 }]);
    // Picture and sound fade together over the hold.
    expect(exit.fadeOutAudibleTo).toHaveBeenCalledWith(0, 1500);
    expect([exit.ctx.exitFadeStartedAt, exit.ctx.exitFadeOutMs]).toEqual([10_000, 1500]);
    vi.advanceTimersByTime(1500 - 1);
    expect(exit.callback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(exit.callback).toHaveBeenCalledTimes(1);
  });

  test('a second exit while one runs hands over at once', () => {
    const exit = createExit(lr2);
    beginExitSequence(exit.ctx, exit.callback);
    const second = vi.fn();
    beginExitSequence(exit.ctx, second);
    expect(second).toHaveBeenCalledTimes(1);
    expect(exit.moments).toHaveLength(1);
  });

  test.each([
    ['fade-out', {}],
    ['close of a failed play', { failed: true }],
  ])('a second exit during the %s takes the place of the pending hand-over', (_stage, options) => {
    const exit = createExit(lr2);
    beginExitSequence(exit.ctx, exit.callback, options);
    vi.advanceTimersByTime(100);
    const second = vi.fn();
    beginExitSequence(exit.ctx, second);
    vi.advanceTimersByTime(5000);
    expect(second).toHaveBeenCalledTimes(1);
    expect(exit.callback).not.toHaveBeenCalled();
  });

  test.each([
    ['with a fade-out', lr2],
    ['without one', { fadeOutMs: 0, closeMs: 0 }],
  ])('an exit after the hand-over does nothing, on a theme %s', (_theme, viewTiming) => {
    const exit = createExit(viewTiming);
    beginExitSequence(exit.ctx, exit.callback);
    vi.advanceTimersByTime(5000);
    beginExitSequence(exit.ctx, exit.callback);
    vi.advanceTimersByTime(5000);
    expect(exit.callback).toHaveBeenCalledTimes(1);
  });

  test('disposing during fade-out suppresses the pending callback', () => {
    const exit = createExit(lr2);
    beginExitSequence(exit.ctx, exit.callback);
    exit.dispose();
    vi.advanceTimersByTime(1000);
    expect(exit.callback).not.toHaveBeenCalled();
  });
});

describe('isEveryNoteJudged', () => {
  const counts = (
    total: number,
    judged: Partial<Record<'perfect' | 'great' | 'good' | 'bad' | 'poor', number>> = {},
  ): PlayerUIFramePayload['summary'] =>
    ({ total, perfect: 0, great: 0, good: 0, bad: 0, poor: 0, ...judged }) as PlayerUIFramePayload['summary'];

  test("holds once the judged notes reach the chart's judgment count", () => {
    expect(isEveryNoteJudged({ summary: counts(4), judgedNoteCount: 3 })).toBe(false);
    expect(isEveryNoteJudged({ summary: counts(4), judgedNoteCount: 4 })).toBe(true);
  });

  test('never holds without a judged count or with nothing to judge', () => {
    expect(isEveryNoteJudged(undefined)).toBe(false);
    expect(isEveryNoteJudged({ summary: counts(4) })).toBe(false);
    expect(isEveryNoteJudged({ summary: counts(0), judgedNoteCount: 0 })).toBe(false);
  });

  test("waits for a two-player play's 2P notes too", () => {
    const frame = { summary: counts(4), judgedNoteCount: 4 };
    expect(isEveryNoteJudged({ ...frame, summary2P: counts(3, { perfect: 1, poor: 1 }) })).toBe(false);
    expect(isEveryNoteJudged({ ...frame, summary2P: counts(3, { perfect: 1, great: 1, poor: 1 }) })).toBe(true);
    // A mine the 2P player hit is a POOR that judges no note.
    const mineHit = { ...counts(3, { perfect: 2, poor: 1 }), minePoor: 1 };
    expect(isEveryNoteJudged({ ...frame, summary2P: mineHit })).toBe(false);
  });
});

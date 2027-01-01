import { createHiSpeedState, createPlayState } from '@be-music/player-scene-model';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import type { ChartPlayVariant } from '@be-music/chart-model';
import { createLaneBindings, resolvePlayVariantLaneChannels } from '@be-music/player-engine/lanes';
import { createPlayerInputSignalBus } from '@be-music/player-engine/signals';
import {
  handleSharedEngineExitKey,
  heldCoverKeys,
  heldStartSelect,
  isQuickRetryHeld,
  QUICK_RETRY_HOLD_MS,
  recordControlKey,
  START_SELECT_QUIT_MS,
  trackPlayKey,
  windowHoldsStart,
} from './play-input.ts';
import { HISPEED_STEP } from '@be-music/player-scene-model';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import { PlaySession } from './play-session.ts';
import * as viewSettings from './play-view-settings.ts';

function key(key: string, overrides: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return {
    key,
    code: key,
    repeat: false,
    shiftKey: false,
    preventDefault: vi.fn(),
    ...overrides,
  } as KeyboardEvent;
}

function coveredPlay() {
  const play = new PlaySession({ initialHiSpeed: 2, coverKeys: true });
  play.playState = createPlayState({
    view: {
      hiSpeed: createHiSpeedState({ hiSpeed: 2 }),
      covers: [{ side: '1P', sudden: 0, suddenOn: false, hidden: 0, hiddenOn: false, lift: 0 }],
    },
  });
  return play;
}

describe('play adjustment keys', () => {
  test('holding either hi-speed arrow keeps stepping the speed', () => {
    const play = new PlaySession({ initialHiSpeed: 2 });
    for (const name of ['ArrowUp', 'ArrowDown']) {
      handleSharedEngineExitKey(play, key(name));
      for (let i = 0; i < 3; i++) handleSharedEngineExitKey(play, key(name, { repeat: true }));
      expect(play.getHiSpeed()).toBe(name === 'ArrowUp' ? 2.4 : 2);
    }
  });

  test('holding cover and lift keys repeats adjustments without changing normal hi-speed', () => {
    const play = coveredPlay();
    for (const name of ['PageDown', 'End']) {
      handleSharedEngineExitKey(play, key(name));
      handleSharedEngineExitKey(play, key(name, { repeat: true }));
    }
    expect(play.playState.view.covers[0]).toMatchObject({ sudden: 0.02, lift: 0.02 });
    for (const name of ['PageUp', 'Home']) {
      handleSharedEngineExitKey(play, key(name));
      handleSharedEngineExitKey(play, key(name, { repeat: true }));
    }
    expect(play.playState.view.covers[0]).toMatchObject({ sudden: 0, lift: 0 });
    expect(play.getHiSpeed()).toBe(2);
  });

  test.each([
    ['lr2', 'ArrowRight', 'ArrowLeft'],
    ['beatoraja', 'ArrowDown', 'ArrowUp'],
  ] as const)('%s cover arrows repeat in both directions', (scheme, more, less) => {
    const play = coveredPlay();
    play.options.controlScheme = scheme;
    handleSharedEngineExitKey(play, key(more));
    for (let i = 0; i < 3; i++) handleSharedEngineExitKey(play, key(more, { repeat: true }));
    expect(play.playState.view.covers[0]?.sudden).toBeCloseTo(0.04);
    handleSharedEngineExitKey(play, key(less));
    handleSharedEngineExitKey(play, key(less, { repeat: true }));
    expect(play.playState.view.covers[0]?.sudden).toBeCloseTo(0.02);
    expect(play.getHiSpeed()).toBe(2);
  });

  test('holding H toggles HIDDEN only once', () => {
    const play = coveredPlay();
    handleSharedEngineExitKey(play, key('h', { code: 'KeyH' }));
    const repeat = key('h', { code: 'KeyH', repeat: true });
    handleSharedEngineExitKey(play, repeat);
    expect(play.playState.view.covers[0]?.hiddenOn).toBe(true);
    expect(repeat.preventDefault).toHaveBeenCalled();
  });

  test('left and right arrows seek five seconds only while AUTO play is on', () => {
    const auto = new PlaySession({ autoPlay: true });
    vi.spyOn(auto, 'currentSeconds').mockReturnValue(12);
    const seek = vi.spyOn(auto, 'seek').mockResolvedValue();
    const left = key('ArrowLeft');
    const right = key('ArrowRight');
    handleSharedEngineExitKey(auto, left);
    handleSharedEngineExitKey(auto, right);
    handleSharedEngineExitKey(auto, key('ArrowRight', { repeat: true }));
    expect(seek).toHaveBeenCalledTimes(2);
    expect(seek).toHaveBeenNthCalledWith(1, 7);
    expect(seek).toHaveBeenNthCalledWith(2, 17);
    expect(left.preventDefault).toHaveBeenCalledOnce();
    expect(right.preventDefault).toHaveBeenCalledOnce();

    const manual = new PlaySession({ autoPlay: false });
    const practice = new PlaySession({ autoPlay: false, allowSeek: 'practice' });
    const replay = new PlaySession({ autoPlay: false });
    Object.assign(replay.options, { replay: { play: {} } });
    for (const play of [manual, practice, replay]) {
      const blocked = vi.spyOn(play, 'seek').mockResolvedValue();
      const back = key('ArrowLeft');
      const forward = key('ArrowRight');
      handleSharedEngineExitKey(play, back);
      handleSharedEngineExitKey(play, forward);
      expect(blocked).not.toHaveBeenCalled();
      // LR2's ← / → move the lane cover instead.
      expect(back.preventDefault).toHaveBeenCalledOnce();
      expect(forward.preventDefault).toHaveBeenCalledOnce();
    }
  });

  test('Fn navigation keys never fall through to hi-speed or seek when cover keys are disabled', () => {
    const play = new PlaySession({ initialHiSpeed: 2, autoPlay: true });
    const seek = vi.spyOn(play, 'seek').mockResolvedValue();
    for (const [name, code] of [
      ['PageUp', 'ArrowUp'],
      ['PageDown', 'ArrowDown'],
      ['Home', 'ArrowLeft'],
      ['End', 'ArrowRight'],
    ] as const) {
      handleSharedEngineExitKey(play, key(name, { code }));
      expect(play.getHiSpeed()).toBe(2);
    }
    expect(seek).not.toHaveBeenCalled();
  });

  test('Fn PageDown adjusts only the cover when cover keys are enabled', () => {
    const play = coveredPlay();
    handleSharedEngineExitKey(play, key('PageDown', { code: 'ArrowDown' }));
    handleSharedEngineExitKey(play, key('PageDown', { code: 'ArrowDown', repeat: true }));
    expect(play.playState.view.covers[0]?.sudden).toBe(0.02);
    expect(play.getHiSpeed()).toBe(2);
  });

  test('a course lock blocks held hi-speed and cover adjustments', () => {
    const play = coveredPlay();
    play.playState = createPlayState({
      view: { ...play.playState.view, hiSpeed: createHiSpeedState({ hiSpeed: 2, locked: true }) },
    });
    const state = play.playState;
    for (const name of ['ArrowUp', 'ArrowDown', 'PageDown', 'End']) {
      handleSharedEngineExitKey(play, key(name));
      handleSharedEngineExitKey(play, key(name, { repeat: true }));
    }
    expect(play.playState).toBe(state);
  });

  test.each(['Numpad0', 'Digit0'])('%s switches floating hi-speed', (code) => {
    const play = new PlaySession();
    handleSharedEngineExitKey(play, key(code));
    expect(play.playState.view.hiSpeed.floating).toBeDefined();
    handleSharedEngineExitKey(play, key(code));
    expect(play.playState.view.hiSpeed.floating).toBeUndefined();
  });

  test('a lane bound to the number-row 0 takes precedence over floating hi-speed', () => {
    const play = new PlaySession();
    play.preparedChart = { laneBindings: [{ inputTokens: ['0'] }] } as unknown as typeof play.preparedChart;
    handleSharedEngineExitKey(play, key('Digit0'));
    expect(play.playState.view.hiSpeed.floating).toBeUndefined();
    handleSharedEngineExitKey(play, key('Numpad0'));
    expect(play.playState.view.hiSpeed.floating).toBeDefined();
  });

  test('held one-shot keys do not pause, restart or switch floating mode', () => {
    const play = new PlaySession();
    const restart = vi.spyOn(play, 'requestRestart');
    for (const name of ['Pause', 'Tab', 'F5', 'Numpad0', 'Digit0']) {
      handleSharedEngineExitKey(play, key(name, { repeat: true }));
    }
    expect(play.paused).toBe(false);
    expect(restart).not.toHaveBeenCalled();
    expect(play.playState.view.hiSpeed.floating).toBeUndefined();
  });

  test('floating hi-speed keeps its fine adjustment on held PageDown with both covers off', () => {
    const play = new PlaySession({ initialHiSpeed: 2, coverKeys: true });
    play.playState = createPlayState({ view: { hiSpeed: createHiSpeedState({ hiSpeed: 2, floating: true }) } });
    handleSharedEngineExitKey(play, key('PageDown'));
    const once = play.getHiSpeed();
    handleSharedEngineExitKey(play, key('PageDown', { repeat: true }));
    expect(play.getHiSpeed()).toBeLessThan(once);
    expect(play.playState.view.covers[0]?.suddenOn).not.toBe(true);
  });
});

describe('play pause and control keys', () => {
  test('Pause and Tab pause and resume the play, and Space is no longer the pause key', () => {
    const play = new PlaySession();
    handleSharedEngineExitKey(play, key('Space'));
    expect(play.paused).toBe(false);
    handleSharedEngineExitKey(play, key('Pause'));
    expect(play.paused).toBe(true);
    handleSharedEngineExitKey(play, key('Tab'));
    expect(play.paused).toBe(false);
  });

  test('START and SELECT go to the engine for the replay, with the physical key; a key the chart’s lanes take does not', () => {
    const inputSignals = createPlayerInputSignalBus();
    const play = new PlaySession({ controlKeys: { '1P-select': ['z'] } });
    play.sharedEngineInputSignals = inputSignals;
    handleSharedEngineExitKey(play, key('KeyQ'));
    recordControlKey(play, 'up', key('KeyQ'));
    // Auto-repeats record nothing.
    handleSharedEngineExitKey(play, key('KeyQ', { repeat: true }));
    expect(inputSignals.drainCommands()).toEqual([
      { kind: 'control-input', button: '1P-start', action: 'down', code: 'KeyQ' },
      { kind: 'control-input', button: '1P-start', action: 'up', code: 'KeyQ' },
    ]);
    // SELECT moved to Z, which the chart's 1P key 1 takes: it is the lane.
    play.preparedChart = { laneBindings: [{ inputTokens: ['z'] }] } as unknown as typeof play.preparedChart;
    recordControlKey(play, 'down', key('KeyZ'));
    expect(inputSignals.drainCommands()).toEqual([]);
  });
});

describe('START and SELECT in a play', () => {
  const up = (code: string, overrides: Partial<KeyboardEvent> = {}) => key(code, overrides);
  const release = (play: PlaySession, code: string, timeStamp = 0) =>
    trackPlayKey(play, 'up', up(code, { timeStamp } as Partial<KeyboardEvent>));

  test('tells the view which of the two are held', () => {
    const play = new PlaySession({});
    expect(heldStartSelect(play)).toEqual({ start: false, select: false });
    handleSharedEngineExitKey(play, key('KeyQ'));
    expect(heldStartSelect(play)).toEqual({ start: true, select: false });
    expect(heldCoverKeys(play)).toEqual({ '1P': true, '2P': false });
    handleSharedEngineExitKey(play, key('KeyW'));
    release(play, 'KeyQ');
    expect(heldStartSelect(play)).toEqual({ start: false, select: true });
    expect(heldCoverKeys(play)).toEqual({ '1P': true, '2P': false });
  });

  test('LR2: START or SELECT + keys 1 / 3 / 5 step the hi-speed down, 2 / 4 up', () => {
    const play = new PlaySession({ initialHiSpeed: 2 });
    handleSharedEngineExitKey(play, key('KeyQ'));
    handleSharedEngineExitKey(play, key('KeyS'));
    expect(play.getHiSpeed()).toBeCloseTo(2 + HISPEED_STEP);
    handleSharedEngineExitKey(play, key('KeyZ'));
    handleSharedEngineExitKey(play, key('KeyX'));
    expect(play.getHiSpeed()).toBeCloseTo(2 - HISPEED_STEP);
    release(play, 'KeyQ');
    handleSharedEngineExitKey(play, key('KeyW'));
    handleSharedEngineExitKey(play, key('KeyD'));
    expect(play.getHiSpeed()).toBeCloseTo(2);
    // Without START or SELECT, a lane key steps nothing.
    release(play, 'KeyW');
    handleSharedEngineExitKey(play, key('KeyS'));
    expect(play.getHiSpeed()).toBeCloseTo(2);
  });

  test('beatoraja: START + odd keys down, even keys up, and START + the turntable moves the lane cover', () => {
    const play = coveredPlay();
    play.options.controlScheme = 'beatoraja';
    handleSharedEngineExitKey(play, key('KeyQ'));
    handleSharedEngineExitKey(play, key('KeyF'));
    expect(play.getHiSpeed()).toBeCloseTo(2 + HISPEED_STEP);
    // The turntable's first key covers more of the lane, as beatoraja's `changeCoverValue(…, true)`.
    handleSharedEngineExitKey(play, key('ShiftLeft'));
    expect(play.playState.view.covers[0]?.sudden).toBeCloseTo(0.01);
  });

  test('beatoraja: SELECT + a key changes the visible time by 1 ms, odd keys shorter and even keys longer', () => {
    const play = coveredPlay();
    play.options.controlScheme = 'beatoraja';
    const adjust = vi.spyOn(viewSettings, 'adjustWhiteNumber').mockReturnValue(true);
    handleSharedEngineExitKey(play, key('KeyW'));
    handleSharedEngineExitKey(play, key('KeyZ'));
    handleSharedEngineExitKey(play, key('KeyS'));
    expect(adjust.mock.calls.map(([, delta]) => delta)).toEqual([-1, 1]);
    expect(play.getHiSpeed()).toBe(2);
    adjust.mockRestore();
  });

  test("beatoraja's WINDOW HOLD takes START as held until the last note, in the player's own play only (#1131)", () => {
    const play = coveredPlay();
    play.options.controlScheme = 'beatoraja';
    play.options.windowHold = true;
    expect(windowHoldsStart(play)).toBe(true);
    // A lane key alone steps the hi-speed, and the turntable moves the cover, as with START held.
    handleSharedEngineExitKey(play, key('KeyF'));
    expect(play.getHiSpeed()).toBeCloseTo(2 + HISPEED_STEP);
    handleSharedEngineExitKey(play, key('ShiftLeft'));
    expect(play.playState.view.covers[0]?.sudden).toBeCloseTo(0.01);
    // START never comes up, so pressing it twice switches nothing.
    const suddenOn = play.playState.view.covers[0]?.suddenOn;
    handleSharedEngineExitKey(play, key('KeyQ', { timeStamp: 0 }));
    release(play, 'KeyQ', 50);
    handleSharedEngineExitKey(play, key('KeyQ', { timeStamp: 100 }));
    expect(play.playState.view.covers[0]?.suddenOn).toBe(suddenOn);
    release(play, 'KeyQ', 150);
    // After the last note, in AUTO play or in a replay, keys are only keys.
    play.playMoments.allNotesDoneAtMs = 1000;
    expect(windowHoldsStart(play)).toBe(false);
    play.playMoments.allNotesDoneAtMs = undefined;
    play.options.autoPlay = true;
    expect(windowHoldsStart(play)).toBe(false);
    play.options.autoPlay = false;
    play.options.windowHold = false;
    handleSharedEngineExitKey(play, key('KeyD'));
    expect(play.getHiSpeed()).toBeCloseTo(2 + HISPEED_STEP);
  });

  test('START pressed twice switches the lane cover', () => {
    const play = coveredPlay();
    handleSharedEngineExitKey(play, key('KeyQ', { timeStamp: 0 }));
    release(play, 'KeyQ', 50);
    handleSharedEngineExitKey(play, key('KeyQ', { timeStamp: 100 }));
    expect(play.playState.view.covers[0]?.suddenOn).toBe(true);
  });

  describe('where lanes take their keys', () => {
    /** A play of `playVariant` on its default lane keys, or the player's own. */
    function playOn(playVariant: ChartPlayVariant, options: ConstructorParameters<typeof PlaySession>[0] = {}) {
      const play = new PlaySession({ initialHiSpeed: 2, ...options });
      play.playState = coveredPlay().playState;
      play.chartPlayVariant = playVariant;
      play.preparedChart = {
        laneBindings: createLaneBindings(resolvePlayVariantLaneChannels([], playVariant), {
          playVariant,
          ...(options.laneKeys !== undefined ? { laneKeys: options.laneKeys } : {}),
        }),
      } as unknown as typeof play.preparedChart;
      return play;
    }
    const suddenOn = (play: PlaySession) => play.playState.view.covers[0]?.suddenOn;
    const pressTwice = (play: PlaySession, code: string) => {
      handleSharedEngineExitKey(play, key(code, { timeStamp: 0 }));
      release(play, code, 50);
      handleSharedEngineExitKey(play, key(code, { timeStamp: 100 }));
      release(play, code, 150);
    };

    const collisions = ['KeyQ', 'KeyW', 'KeyO', 'KeyP'] as const;
    const keyboards = (['24', '48', 'generic-28'] as const).flatMap((variant) =>
      (['lr2', 'beatoraja'] as const).map((scheme) => [variant, scheme] as const),
    );

    test.each(keyboards)(
      '%s KEY, %s controls: Q, W, O or P pressed twice switches no lane cover',
      (variant, scheme) => {
        const play = playOn(variant, { controlScheme: scheme });
        for (const code of collisions) {
          pressTwice(play, code);
          expect(suddenOn(play)).toBe(false);
        }
      },
    );

    test.each(keyboards)('%s KEY, %s controls: Q, W, O or P held with a key steps no hi-speed', (variant, scheme) => {
      const play = playOn(variant, { controlScheme: scheme });
      const adjust = vi.spyOn(viewSettings, 'adjustWhiteNumber').mockReturnValue(true);
      for (const held of collisions) {
        handleSharedEngineExitKey(play, key(held));
        expect(heldStartSelect(play)).toEqual({ start: false, select: false });
        for (const code of ['KeyZ', 'KeyS', 'KeyB', 'KeyH']) {
          handleSharedEngineExitKey(play, key(code));
          release(play, code);
          expect(play.getHiSpeed()).toBe(2);
        }
        release(play, held);
      }
      expect(adjust).not.toHaveBeenCalled();
      adjust.mockRestore();
    });

    test.each(keyboards)('%s KEY, %s controls: Q + W or O + P held does not quit the play', (variant, scheme) => {
      vi.useFakeTimers();
      try {
        const play = playOn(variant, { controlScheme: scheme });
        const exit = vi.spyOn(play, 'requestExit').mockImplementation(() => {});
        for (const code of collisions) handleSharedEngineExitKey(play, key(code));
        vi.advanceTimersByTime(START_SELECT_QUIT_MS);
        for (const code of collisions) release(play, code);
        // Nor does one of them alone after the last note.
        play.playMoments.allNotesDoneAtMs = 1000;
        for (const code of collisions) handleSharedEngineExitKey(play, key(code));
        expect(exit).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    test.each(keyboards)('%s KEY, %s controls: START moved to a key no lane takes works', (variant, scheme) => {
      const play = playOn(variant, { controlScheme: scheme, controlKeys: { '1P-start': ['y'] } });
      pressTwice(play, 'KeyY');
      expect(suddenOn(play)).toBe(true);
      handleSharedEngineExitKey(play, key('KeyY', { timeStamp: 1000 }));
      handleSharedEngineExitKey(play, key('KeyS'));
      expect(play.getHiSpeed()).toBeCloseTo(2 + HISPEED_STEP);
    });

    test.each(['5', '7', '9', '10', '14', 'generic-10'] as const)(
      '%s KEY: Q is START, as no lane takes it',
      (variant) => {
        const play = playOn(variant);
        pressTwice(play, 'KeyQ');
        expect(suddenOn(play)).toBe(true);
      },
    );

    test.each([
      ['a lane moved to START', { laneKeys: { popn: { '1': ['q'] } } }, 'KeyQ'],
      ['START moved to a lane', { controlKeys: { '1P-start': ['g'] } }, 'KeyG'],
    ])('9 KEY: %s is only the lane', (_case, options, code) => {
      const play = playOn('9', options);
      pressTwice(play, code);
      expect(suddenOn(play)).toBe(false);
      handleSharedEngineExitKey(play, key(code));
      expect(heldStartSelect(play).start).toBe(false);
      // The same START works where no lane takes its key.
      const other = playOn('7', options);
      pressTwice(other, code);
      expect(suddenOn(other)).toBe(true);
    });

    test('START held since before the chart was ready comes up with its key', () => {
      const play = new PlaySession();
      handleSharedEngineExitKey(play, key('KeyQ'));
      expect(heldStartSelect(play).start).toBe(true);
      const { chartPlayVariant, preparedChart } = playOn('24');
      Object.assign(play, { chartPlayVariant, preparedChart });
      release(play, 'KeyQ');
      expect(heldStartSelect(play).start).toBe(false);
    });
  });

  test('START and SELECT held for START_SELECT_QUIT_MS quit; after the last note either one ends the play', () => {
    vi.useFakeTimers();
    try {
      const play = new PlaySession();
      const exit = vi.spyOn(play, 'requestExit').mockImplementation(() => {});
      handleSharedEngineExitKey(play, key('KeyQ'));
      handleSharedEngineExitKey(play, key('KeyW'));
      vi.advanceTimersByTime(START_SELECT_QUIT_MS - 1);
      expect(exit).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(exit).toHaveBeenCalledOnce();

      const ended = new PlaySession();
      const end = vi.spyOn(ended, 'requestExit').mockImplementation(() => {});
      ended.playMoments.allNotesDoneAtMs = 1000;
      handleSharedEngineExitKey(ended, key('KeyW'));
      expect(end).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  describe('the START and SELECT hold', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    });

    /** A play holding START and SELECT, and its exits. */
    function holding() {
      const play = new PlaySession();
      const exit = vi.spyOn(play, 'requestExit').mockImplementation(() => {});
      const hold = () => {
        handleSharedEngineExitKey(play, key('KeyQ'));
        handleSharedEngineExitKey(play, key('KeyW'));
      };
      return { play, exit, hold };
    }

    test.each([
      ['the two came up', (play: PlaySession) => ['KeyQ', 'KeyW'].forEach((code) => release(play, code))],
      ['one of them came up', (play: PlaySession) => release(play, 'KeyW')],
      ['the window lost focus', (play: PlaySession) => play.cancelQuitHold()],
    ])('starts over once %s', (_case, letGo) => {
      const { play, exit, hold } = holding();
      hold();
      vi.advanceTimersByTime(START_SELECT_QUIT_MS - 100);
      letGo(play);
      hold();
      vi.advanceTimersByTime(START_SELECT_QUIT_MS - 1);
      expect(exit).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(exit).toHaveBeenCalledOnce();
    });

    test('does not quit a play that left the stage', () => {
      const target = { addEventListener: () => undefined, removeEventListener: () => undefined };
      vi.stubGlobal('window', { ...target, setInterval, clearInterval });
      vi.stubGlobal('document', { ...target, hidden: false, visibilityState: 'visible', hasFocus: () => true });
      const { play, exit, hold } = holding();
      play.attachInput({ app: { canvas: target } } as unknown as PixiSceneHost);
      hold();
      play.detachInput();
      expect(heldStartSelect(play)).toEqual({ start: false, select: false });
      vi.advanceTimersByTime(START_SELECT_QUIT_MS);
      expect(exit).not.toHaveBeenCalled();
    });
  });

  test('the quit key held for QUICK_RETRY_HOLD_MS asks for a quick retry', () => {
    const play = new PlaySession();
    vi.spyOn(play, 'requestExit').mockImplementation(() => {});
    handleSharedEngineExitKey(play, key('Escape', { timeStamp: 100 }));
    expect(isQuickRetryHeld(play, 100 + QUICK_RETRY_HOLD_MS - 1)).toBe(false);
    expect(isQuickRetryHeld(play, 100 + QUICK_RETRY_HOLD_MS)).toBe(true);
    release(play, 'Escape', 200);
    expect(isQuickRetryHeld(play, 100 + QUICK_RETRY_HOLD_MS)).toBe(false);
  });

  test('beatoraja’s ↑ / ↓ move the lane cover; LR2’s step the hi-speed', () => {
    const play = coveredPlay();
    play.options.controlScheme = 'beatoraja';
    handleSharedEngineExitKey(play, key('ArrowDown'));
    expect(play.playState.view.covers[0]?.sudden).toBeCloseTo(0.01);
    expect(play.getHiSpeed()).toBe(2);
  });
});

describe('number keys in a play', () => {
  const up = (play: PlaySession, code: string) => trackPlayKey(play, 'up', key(code));

  test('LR2: 1 + an arrow moves the skin, 2 + an arrow scales it, and the play tells the host', () => {
    const onSkinAdjustChange = vi.fn();
    const play = new PlaySession({ onSkinAdjustChange });
    handleSharedEngineExitKey(play, key('Digit1'));
    handleSharedEngineExitKey(play, key('ArrowRight'));
    handleSharedEngineExitKey(play, key('ArrowUp', { shiftKey: true }));
    up(play, 'Digit1');
    expect(play.skinAdjust).toEqual({ x: 1, y: -10, scale: 1 });
    handleSharedEngineExitKey(play, key('Digit2'));
    handleSharedEngineExitKey(play, key('ArrowUp'));
    expect(play.skinAdjust.scale).toBeCloseTo(1.01);
    expect(onSkinAdjustChange).toHaveBeenLastCalledWith(play.skinAdjust);
    // With no number key held, the arrows are the hi-speed's again.
    up(play, 'Digit2');
    const hiSpeed = play.getHiSpeed();
    handleSharedEngineExitKey(play, key('ArrowUp'));
    expect(play.getHiSpeed()).not.toBe(hiSpeed);
  });

  test('beatoraja: AUTO plays faster while 3 is held, and goes back as it comes up', () => {
    const play = new PlaySession({ autoPlay: true, controlScheme: 'beatoraja' });
    const setTempo = vi.spyOn(play, 'setTempo').mockReturnValue(true);
    vi.spyOn(play, 'getTempo').mockReturnValue(1);
    handleSharedEngineExitKey(play, key('Digit3'));
    expect(setTempo).toHaveBeenLastCalledWith(2);
    up(play, 'Digit3');
    expect(setTempo).toHaveBeenLastCalledWith(1);
    // Not outside AUTO play.
    const manual = new PlaySession({ controlScheme: 'beatoraja' });
    const manualTempo = vi.spyOn(manual, 'setTempo');
    handleSharedEngineExitKey(manual, key('Digit3'));
    expect(manualTempo).not.toHaveBeenCalled();
  });
});

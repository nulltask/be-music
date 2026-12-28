import { createPlayerInputSignalBus } from '@be-music/player-engine/signals';
import { describe, expect, test } from 'vite-plus/test';
import type { PlaySessionOptions } from './play-options.ts';
import { canSeekPlay, canSwitchAutoPlay, setPlayAutoPlay, type PlayAutoSwitchContext } from './play-seek.ts';

/** Handing a play's lanes between the player and AUTO (`setPlayAutoPlay`), as the play session does it. */

function play(options: PlaySessionOptions, overrides: Partial<PlayAutoSwitchContext> = {}) {
  const input = createPlayerInputSignalBus();
  const context = {
    options,
    disposed: false,
    exiting: false,
    sharedEngineInputSignals: input,
    seekWaiters: [],
    ...overrides,
  };
  return { context, commands: () => input.drainCommands() };
}

describe('setPlayAutoPlay', () => {
  test('sends the engine the command and turns the autoPlay option the frames read', () => {
    const { context, commands } = play({ autoPlaySwitch: true, autoPlay: true });
    expect(setPlayAutoPlay(context, false)).toBe(true);
    expect(context.options.autoPlay).toBe(false);
    expect(setPlayAutoPlay(context, true)).toBe(true);
    expect(context.options.autoPlay).toBe(true);
    expect(commands()).toEqual([
      { kind: 'auto-play', enabled: false },
      { kind: 'auto-play', enabled: true },
    ]);
  });

  test('takes the side that already has the lanes without a command', () => {
    const { context, commands } = play({ autoPlaySwitch: true });
    expect(setPlayAutoPlay(context, false)).toBe(true);
    expect(commands()).toEqual([]);
  });

  test('sets who starts the chart before the engine is up', () => {
    const { context } = play({ autoPlaySwitch: true }, { sharedEngineInputSignals: undefined });
    expect(setPlayAutoPlay(context, true)).toBe(true);
    expect(context.options.autoPlay).toBe(true);
  });

  test('refuses a play that cannot switch, and leaves its option alone', () => {
    const refused = [
      play({ autoPlay: true }),
      play({ autoPlaySwitch: true, autoPlay: true, replay: {} as NonNullable<PlaySessionOptions['replay']> }),
      play({ autoPlaySwitch: true, autoPlay: true }, { secondPlayer: {} }),
      play({ autoPlaySwitch: true, autoPlay: true }, { disposed: true }),
      play({ autoPlaySwitch: true, autoPlay: true }, { exiting: true }),
    ];
    for (const { context, commands } of refused) {
      expect(setPlayAutoPlay(context, false)).toBe(false);
      expect(context.options.autoPlay).toBe(true);
      expect(commands()).toEqual([]);
    }
  });
});

test('canSwitchAutoPlay: a play made to switch that is neither a replay nor a two-player play', () => {
  expect(canSwitchAutoPlay({ options: { autoPlaySwitch: true } })).toBe(true);
  expect(canSwitchAutoPlay({ options: {} })).toBe(false);
  expect(canSwitchAutoPlay({ options: { autoPlaySwitch: true }, secondPlayer: {} })).toBe(false);
});

test('a play that can switch seeks while the player has the lanes too', () => {
  expect(canSeekPlay(play({ autoPlaySwitch: true, autoPlay: false }).context)).toBe(true);
  expect(canSeekPlay(play({ autoPlay: false }).context)).toBe(false);
});

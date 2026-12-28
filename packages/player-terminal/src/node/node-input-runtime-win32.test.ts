import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { createPlayerInputSignalBus } from '@be-music/player-engine/signals';
import { createNodeInputRuntime } from './node-input-runtime.ts';

// `CSI virtual key ; scan code ; character ; down ; control state ; repeat count _`
const Z_DOWN = '\u001b[90;44;122;1;0;1_';
const Z_UP = '\u001b[90;44;122;0;0;1_';
const LEFT_SHIFT_DOWN = '\u001b[16;42;0;1;16;1_';
const RIGHT_SHIFT_DOWN = '\u001b[16;54;0;1;16;1_';

describe('node input runtime with win32-input-mode', () => {
  const stdin = process.stdin as NodeJS.ReadStream & { isTTY?: boolean; setRawMode?: (value: boolean) => unknown };
  const original = { isTTY: stdin.isTTY, setRawMode: stdin.setRawMode, resume: stdin.resume };

  beforeEach(() => {
    stdin.isTTY = true;
    stdin.setRawMode = () => stdin;
    stdin.resume = () => stdin;
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  });

  afterEach(() => {
    stdin.removeAllListeners('keypress');
    stdin.removeAllListeners('data');
    stdin.isTTY = original.isTTY;
    stdin.setRawMode = original.setRawMode;
    stdin.resume = original.resume;
    vi.restoreAllMocks();
  });

  /** Sends each chunk to a fresh runtime, 33 ms apart, and returns what the engine gets. */
  function commandsFor(chunks: readonly string[]) {
    const inputSignals = createPlayerInputSignalBus();
    const runtime = createNodeInputRuntime({
      mode: 'manual',
      inputSignals,
      inputTokenToChannels: new Map([['z', ['11']]]),
    });
    const now = vi.spyOn(Date, 'now');
    runtime.start();
    for (const [index, chunk] of chunks.entries()) {
      now.mockReturnValue(10_000 + index * 33);
      stdin.emit('data', Buffer.from(chunk));
    }
    runtime.stop();
    return inputSignals.drainCommands();
  }

  const lanePresses = (chunks: readonly string[]) =>
    commandsFor(chunks).flatMap((command) => (command.kind === 'lane-input' ? [command.tokens] : []));

  test('presses a held key once although Windows repeats its key-down', () => {
    const commands = commandsFor([Z_DOWN, Z_DOWN, Z_DOWN, Z_UP]);

    expect(commands.filter((command) => command.kind === 'lane-input')).toHaveLength(1);
    expect(
      commands.flatMap((command) =>
        command.kind === 'kitty-state' ? [[command.pressTokens, command.repeatTokens, command.releaseTokens]] : [],
      ),
    ).toEqual([
      [['z'], [], []],
      [[], ['z'], []],
      [[], ['z'], []],
      [[], [], ['z']],
    ]);
  });

  test('presses a key again after it came up', () => {
    expect(lanePresses([Z_DOWN, Z_UP, Z_DOWN, Z_DOWN])).toEqual([['z'], ['z']]);
    expect(lanePresses([Z_DOWN, `${Z_UP}${Z_DOWN}`])).toEqual([['z'], ['z']]);
  });

  test('takes a first key-down as a press even when it already counts repeats', () => {
    expect(lanePresses(['\u001b[90;44;122;1;0;3_', Z_DOWN])).toEqual([['z']]);
  });

  test('tells two keys that share a virtual-key code apart', () => {
    expect(lanePresses([LEFT_SHIFT_DOWN, RIGHT_SHIFT_DOWN, RIGHT_SHIFT_DOWN])).toHaveLength(2);
  });

  test('starts each play with no key held', () => {
    expect(lanePresses([Z_DOWN])).toEqual([['z']]);
    expect(lanePresses([Z_DOWN])).toEqual([['z']]);
  });
});

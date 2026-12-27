import { EventEmitter } from 'node:events';
import { isAbortError } from '@be-music/shared-utils/core';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import type { WorkerOptions } from 'node:worker_threads';
import { createEmptyJSON } from '../../../chart-source/src/index.ts';
import { createPlayerStateSignals, createPlayerUISignalBus } from '@be-music/player-engine/signals';

type MockWorker = EventEmitter & {
  postMessage: ReturnType<typeof vi.fn>;
  terminate: ReturnType<typeof vi.fn>;
};

const workerState = vi.hoisted(() => ({
  lastWorker: undefined as MockWorker | undefined,
  lastWorkerOptions: undefined as WorkerOptions | undefined,
  autoAckLifecycle: true,
  autoReadyOnConstruct: true,
  readyMessage: { kind: 'ready' } as { kind: 'ready'; bgaPlaybackEndSeconds?: number },
}));

vi.mock('node:worker_threads', async () => {
  const actual = await vi.importActual<typeof import('node:worker_threads')>('node:worker_threads');
  return {
    ...actual,
    Worker: class MockWorker extends EventEmitter {
      readonly postMessage = vi.fn((message: unknown) => {
        if (!workerState.autoAckLifecycle || typeof message !== 'object' || message === null || !('kind' in message)) {
          return;
        }
        if (message.kind === 'stop') {
          queueMicrotask(() => {
            this.emit('message', { kind: 'stopped' });
          });
          return;
        }
        if (message.kind === 'dispose') {
          queueMicrotask(() => {
            this.emit('message', { kind: 'disposed' });
          });
        }
      });

      readonly terminate = vi.fn(async () => 0);

      constructor(..._args: unknown[]) {
        super();
        workerState.lastWorkerOptions = _args[1] as WorkerOptions | undefined;
        workerState.lastWorker = this;
        if (workerState.autoReadyOnConstruct) {
          queueMicrotask(() => {
            this.emit('message', workerState.readyMessage);
          });
        }
      }
    },
  };
});

import { createNodeUIRuntime } from './node-ui-runtime.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  workerState.lastWorker = undefined;
  workerState.lastWorkerOptions = undefined;
  workerState.autoAckLifecycle = true;
  workerState.autoReadyOnConstruct = true;
  workerState.readyMessage = { kind: 'ready' };
});

describe('node ui runtime', () => {
  test('coalesces frames before posting them to the UI worker', async () => {
    vi.useFakeTimers();
    const uiSignals = createPlayerUISignalBus(createFrame());
    const runtime = await createNodeUIRuntime(createContext(uiSignals));
    const worker = getLastWorker();

    worker.postMessage.mockClear();
    uiSignals.publishFrame(createFrame({ currentBeat: 1, currentSeconds: 1 }));
    uiSignals.publishFrame(createFrame({ currentBeat: 2, currentSeconds: 2 }));

    expect(messagesOfKind(worker, 'frame')).toHaveLength(0);

    await vi.runAllTimersAsync();

    const frameMessages = messagesOfKind(worker, 'frame');
    expect(frameMessages).toHaveLength(1);
    expect(frameMessages[0]).toMatchObject({
      kind: 'frame',
      frame: {
        currentBeat: 2,
        currentSeconds: 2,
      },
    });

    await runtime.dispose();
  });

  test('posts static landmine and invisible note collections only once', async () => {
    vi.useFakeTimers();
    const uiSignals = createPlayerUISignalBus(
      createFrame({
        landmineNotes: [{ channel: 'D1', beat: 1, seconds: 0.5, judged: false, mine: true }],
        invisibleNotes: [{ channel: '11', beat: 2, seconds: 1, judged: false, invisible: true }],
      }),
    );
    const runtime = await createNodeUIRuntime(createContext(uiSignals));
    const worker = getLastWorker();

    const initialFrameMessages = messagesOfKind(worker, 'frame');
    expect(initialFrameMessages).toHaveLength(1);
    expect(initialFrameMessages[0]).toMatchObject({
      kind: 'frame',
      frame: {
        landmineNotes: [{ channel: 'D1' }],
        invisibleNotes: [{ channel: '11' }],
      },
    });

    worker.postMessage.mockClear();
    uiSignals.publishFrame(createFrame({ currentBeat: 4, currentSeconds: 2 }));
    await vi.runAllTimersAsync();

    const frameMessages = messagesOfKind(worker, 'frame');
    expect(frameMessages).toHaveLength(1);
    expect(frameMessages[0]).toMatchObject({
      kind: 'frame',
      frame: {
        currentBeat: 4,
        currentSeconds: 2,
      },
    });
    const frameMessage = frameMessages[0] as
      | { frame?: { landmineNotes?: unknown; invisibleNotes?: unknown } }
      | undefined;
    expect(frameMessage?.frame?.landmineNotes).toBeUndefined();
    expect(frameMessage?.frame?.invisibleNotes).toBeUndefined();

    await runtime.dispose();
  });

  test('posts note state updates without resending static note arrays', async () => {
    vi.useFakeTimers();
    const notes: Array<{
      channel: string;
      beat: number;
      seconds: number;
      judged: boolean;
      visibleUntilBeat?: number;
    }> = [{ channel: '11', beat: 1, seconds: 0.5, judged: false }];
    const uiSignals = createPlayerUISignalBus(createFrame({ notes }));
    const runtime = await createNodeUIRuntime(createContext(uiSignals));
    const worker = getLastWorker();

    worker.postMessage.mockClear();
    notes[0]!.judged = true;
    notes[0]!.visibleUntilBeat = 2;
    uiSignals.publishFrame(createFrame({ currentBeat: 1, currentSeconds: 0.5, notes }));
    await vi.runAllTimersAsync();

    const frameMessages = messagesOfKind(worker, 'frame');
    expect(frameMessages).toHaveLength(1);
    expect(frameMessages[0]).toMatchObject({
      kind: 'frame',
      frame: {
        currentBeat: 1,
        currentSeconds: 0.5,
        noteStateUpdates: [{ index: 0, judged: true, visibleUntilBeat: 2 }],
      },
    });
    const frameMessage = frameMessages[0] as
      | { frame?: { notes?: unknown; landmineNotes?: unknown; invisibleNotes?: unknown } }
      | undefined;
    expect(frameMessage?.frame?.notes).toBeUndefined();
    expect(frameMessage?.frame?.landmineNotes).toBeUndefined();
    expect(frameMessage?.frame?.invisibleNotes).toBeUndefined();

    await runtime.dispose();
  });

  test('posts lifecycle and state updates to the UI worker', async () => {
    vi.useFakeTimers();
    const stateSignals = createPlayerStateSignals(1);
    const uiSignals = createPlayerUISignalBus(createFrame());
    const runtime = await createNodeUIRuntime(createContext(uiSignals, stateSignals));
    const worker = getLastWorker();

    worker.postMessage.mockClear();

    runtime.start();
    expect(messagesOfKind(worker, 'start')).toHaveLength(1);

    stateSignals.setPaused(true);
    expect(messagesOfKind(worker, 'set-paused')).toHaveLength(1);

    stateSignals.setHighSpeed(1.5);
    expect(messagesOfKind(worker, 'set-high-speed')).toHaveLength(1);

    stateSignals.publishJudgeCombo('GREAT', 12, '11', 1_234);
    const judgeMessages = messagesOfKind(worker, 'set-judge-combo');
    expect(judgeMessages).toHaveLength(1);
    expect(judgeMessages[0]).toMatchObject({
      kind: 'set-judge-combo',
      state: {
        judge: 'GREAT',
        combo: 12,
        channel: '11',
        updatedAtMs: 1_234,
      },
    });

    await runtime.stop();
    expect(messagesOfKind(worker, 'stop')).toHaveLength(1);

    await runtime.dispose();
    expect(messagesOfKind(worker, 'dispose')).toHaveLength(1);
  });

  test('passes remapped SWBGA selections through the UI worker initialization', async () => {
    const keyBoundBGACues = [
      {
        seconds: 2,
        endSeconds: 4,
        definitionId: 'stage:0:61',
        definition: {
          frameIntervalMs: 100,
          durationMs: 0,
          channel: '11',
          loop: true,
          argb: { a: 255, r: 255, g: 255, b: 255 },
          frames: ['longImage'],
        },
      },
    ];
    const uiSignals = createPlayerUISignalBus(createFrame());
    const bmsonBGACues = [
      {
        seconds: 2,
        stage: 0,
        endSeconds: 4,
        condition: 'play' as const,
        plane: 'layer' as const,
        interval: 0,
        sequences: [{ id: 10, frames: [{ elapsedSeconds: 0, key: 'longImage' }] }],
      },
    ];
    const runtime = await createNodeUIRuntime({ ...createContext(uiSignals), keyBoundBGACues, bmsonBGACues });
    expect(workerState.lastWorkerOptions?.workerData).toMatchObject({ keyBoundBGACues, bmsonBGACues });
    await runtime.dispose();
  });

  test('passes the source-conditions exec flag to the UI worker in source runs', async () => {
    const uiSignals = createPlayerUISignalBus(createFrame());
    const runtime = await createNodeUIRuntime(createContext(uiSignals));
    const workerExecArgv = workerState.lastWorkerOptions?.execArgv;
    const workerData = workerState.lastWorkerOptions?.workerData as
      | {
          stdinIsTTY?: boolean;
          stdoutIsTTY?: boolean;
          uiFPS?: number;
          tuiVisibleNotesLimit?: number;
          tuiNoteHeight?: string;
          imageResizeAlgorithm?: string;
          videoBGAStreaming?: boolean;
        }
      | undefined;

    expect(workerExecArgv).toContain('--conditions=source');
    expect(workerData).toMatchObject({
      stdinIsTTY: Boolean(process.stdin.isTTY),
      stdoutIsTTY: Boolean(process.stdout.isTTY),
      useAlternateScreen: true,
      uiFPS: 60,
      tuiVisibleNotesLimit: 8192,
      tuiNoteHeight: 8,
      imageResizeAlgorithm: 'nearest',
      videoBGAStreaming: true,
    });

    await runtime.dispose();
  });

  test('passes the judge ruleset of the play to the UI worker', async () => {
    const context = { ...createContext(createPlayerUISignalBus(createFrame())), judgeRuleset: 'plugout' as const };
    const runtime = await createNodeUIRuntime(context);

    expect(workerState.lastWorkerOptions?.workerData).toMatchObject({ judgeRuleset: 'plugout' });

    await runtime.dispose();
  });

  test('disables alternate screen for Windows worker init', async () => {
    const platformSpy = vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
    const uiSignals = createPlayerUISignalBus(createFrame());
    const runtime = await createNodeUIRuntime(createContext(uiSignals));
    const workerData = workerState.lastWorkerOptions?.workerData as { useAlternateScreen?: boolean } | undefined;

    expect(workerData?.useAlternateScreen).toBe(false);

    await runtime.dispose();
    platformSpy.mockRestore();
  });

  test('waits for stop acknowledgement before resolving lifecycle cleanup', async () => {
    workerState.autoAckLifecycle = false;
    const uiSignals = createPlayerUISignalBus(createFrame());
    const runtime = await createNodeUIRuntime(createContext(uiSignals));
    const worker = getLastWorker();

    let resolved = false;
    const stopPromise = runtime.stop().then(() => {
      resolved = true;
    });

    await Promise.resolve();
    expect(resolved).toBe(false);
    expect(messagesOfKind(worker, 'stop')).toHaveLength(1);

    worker.emit('message', { kind: 'stopped' });
    await stopPromise;
    expect(resolved).toBe(true);

    const disposePromise = runtime.dispose();
    worker.emit('message', { kind: 'disposed' });
    await disposePromise;
  });

  test('creates a dedicated bridge port for direct UI IPC', async () => {
    const uiSignals = createPlayerUISignalBus(createFrame());
    const runtime = await createNodeUIRuntime(createContext(uiSignals));
    const worker = getLastWorker();

    worker.postMessage.mockClear();

    const bridgePort = runtime.createBridgePort();
    expect(bridgePort).toBeDefined();
    expect(messagesOfKind(worker, 'attach-bridge-port')).toHaveLength(1);

    await runtime.dispose();
  });

  test('captures BGA playback end seconds from the UI worker ready message', async () => {
    workerState.readyMessage = { kind: 'ready', bgaPlaybackEndSeconds: 3.25 };
    const uiSignals = createPlayerUISignalBus(createFrame());
    const runtime = await createNodeUIRuntime(createContext(uiSignals));

    expect(runtime.playbackEndSeconds).toBe(3.25);

    await runtime.dispose();
  });

  test('forwards UI worker log messages to the caller', async () => {
    const onLog = vi.fn();
    const uiSignals = createPlayerUISignalBus(createFrame());
    const runtime = await createNodeUIRuntime({
      ...createContext(uiSignals),
      onLog,
    });
    const worker = getLastWorker();

    worker.emit('message', {
      kind: 'log',
      entry: {
        source: 'ui-worker',
        level: 'info',
        event: 'ui-worker.ready',
        fields: { hasBGARenderer: true },
      },
    });

    expect(onLog).toHaveBeenCalledWith({
      source: 'ui-worker',
      level: 'info',
      event: 'ui-worker.ready',
      fields: { hasBGARenderer: true },
    });

    await runtime.dispose();
  });

  test('aborts UI worker initialization cooperatively through an abort message', async () => {
    workerState.autoReadyOnConstruct = false;
    const controller = new AbortController();
    const uiSignals = createPlayerUISignalBus(createFrame());
    const promise = createNodeUIRuntime({
      ...createContext(uiSignals),
      loadSignal: controller.signal,
    });
    const worker = getLastWorker();

    controller.abort();

    await expect(promise).rejects.toSatisfy((error: unknown) => isAbortError(error));
    expect(messagesOfKind(worker, 'abort')).toHaveLength(1);
    expect(messagesOfKind(worker, 'abort')[0]).toMatchObject({ kind: 'abort' });
    expect(worker.terminate).not.toHaveBeenCalled();
  });
});

function createContext(
  uiSignals: ReturnType<typeof createPlayerUISignalBus>,
  stateSignals = createPlayerStateSignals(1),
): Parameters<typeof createNodeUIRuntime>[0] {
  return {
    json: createEmptyJSON('bms'),
    mode: 'MANUAL',
    laneDisplayMode: '7 KEY',
    laneBindings: [
      { channel: '16', keyLabel: 'A', inputTokens: ['a'], isScratch: true, side: '1P' },
      { channel: '11', keyLabel: 'S', inputTokens: ['s'], isScratch: false, side: '1P' },
      { channel: '12', keyLabel: 'D', inputTokens: ['d'], isScratch: false, side: '1P' },
    ],
    speed: 1,
    uiFPS: 60,
    tuiVisibleNotesLimit: 8192,
    tuiNoteHeight: 8,
    imageResizeAlgorithm: 'nearest',
    judgeWindowMs: 16.67,
    judgeRuleset: 'lr2',
    highSpeed: 1,
    videoBGAStreaming: true,
    stateSignals,
    uiSignals,
    baseDir: process.cwd(),
    onBGALoadProgress: () => undefined,
  };
}

function createFrame(
  overrides: Partial<Parameters<ReturnType<typeof createPlayerUISignalBus>['publishFrame']>[0]> = {},
): Parameters<ReturnType<typeof createPlayerUISignalBus>['publishFrame']>[0] {
  return {
    currentBeat: 0,
    currentSeconds: 0,
    totalSeconds: 120,
    summary: {
      total: 100,
      perfect: 0,
      fast: 0,
      slow: 0,
      great: 0,
      good: 0,
      bad: 0,
      poor: 0,
      emptyPoor: 0,
      exScore: 0,
      score: 0,
    },
    notes: [],
    ...overrides,
  };
}

function getLastWorker(): MockWorker {
  if (!workerState.lastWorker) {
    throw new Error('worker was not created');
  }
  return workerState.lastWorker;
}

function messagesOfKind(worker: MockWorker, kind: string): unknown[] {
  return worker.postMessage.mock.calls
    .map((call) => call[0])
    .filter(
      (message): message is { kind: string } => typeof message === 'object' && message !== null && 'kind' in message,
    )
    .filter((message) => message.kind === kind);
}

import { createEmptyJSON } from '@be-music/chart-source';
import { PlayerInterruptedError, type PlayerSummary } from '@be-music/player-engine';
import {
  createPlayerInputSignalBus,
  type PlayerInputCommand,
  type PlayerInputSignalBus,
  type PlayerUIFramePayload,
} from '@be-music/player-engine/signals';
import type { LibraryChart } from '@be-music/player-scene-model';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { runEngineDriver, type EngineDriverOptions } from '../../runtime/engine-driver.ts';
import { launchSharedEngine } from './play-engine.ts';
import { handleSharedEngineExitKey } from './play-input.ts';
import { canSeekPlay } from './play-seek.ts';
import type { PlaySessionOptions } from './play-options.ts';
import { PlaySession } from './play-session.ts';

vi.mock('../../runtime/engine-driver.ts', () => ({ runEngineDriver: vi.fn() }));

/**
 * Seeking an AUTO play (`PlaySession.seek`) against a fake engine that answers a `seek` input command as the play loop
 * does (ADR 0016): a `seek` UI command with the snapshot of the notes before the second sought, then a frame of the
 * next generation there. The chart has a PGREAT every half second.
 */

const CHART: LibraryChart = {
  id: 'chart',
  sourceId: 'source',
  sourceLabel: 'Source',
  sourceKind: 'directory',
  chartPath: 'song/chart.bms',
  directoryLabel: 'song',
  fileLabel: 'chart.bms',
  title: 'Chart',
  totalNotes: 20,
  chart: createEmptyJSON('bms'),
};

/** The notes judged by chart second `seconds`: one every half second. */
const judgedBy = (seconds: number): number => Math.min(20, Math.floor(seconds * 2));

function summaryOf(perfect: number): PlayerSummary {
  return {
    total: 20,
    perfect,
    fast: 0,
    slow: 0,
    great: 0,
    good: 0,
    bad: 0,
    poor: 0,
    emptyPoor: 0,
    exScore: perfect * 2,
    score: Math.round((perfect / 20) * 200_000),
    combo: perfect,
    maxCombo: perfect,
  };
}

/** The engine run the session launched: its options, its input bus, and what it does as the real one does. */
interface FakeRun {
  readonly options: EngineDriverOptions;
  readonly inputSignals: PlayerInputSignalBus;
  /** The seek commands the session sent. */
  readonly seeks: number[];
  /** Publishes a frame at chart second `seconds` of seek generation `generation`, as the run's UI runtime does. */
  frame(seconds: number, generation?: number): void;
  /** Publishes a judge cue. */
  judge(combo: number): void;
  /** The engine's tick: applies the last seek asked for, if any, and answers it. */
  tick(): void;
}

interface FakeContext {
  readonly play: PlaySession;
  readonly runs: FakeRun[];
  readonly audioContext: { currentTime: number };
  /** Whether the engine's clock is paused (the session's toggle-pause commands flip it). */
  readonly engine: { paused: boolean };
}

/** An AUTO play on a fake audio clock and a fake engine; every launched run is kept in `runs`. */
function createSeekablePlay(
  setup: {
    startRequested?: boolean;
    paused?: boolean;
    practice?: boolean;
    practiceRange?: PlaySessionOptions['practiceRange'];
  } = {},
): FakeContext {
  const audioContext = { currentTime: 100, resume: async () => {}, suspend: async () => {} };
  const engine = { paused: false };
  const runs: FakeRun[] = [];
  vi.mocked(runEngineDriver).mockImplementation((options) => {
    const inputSignals = createPlayerInputSignalBus();
    options.onInputSignalsReady?.({ inputSignals });
    const seeks: number[] = [];
    let generation = 0;
    let pendingSeek: number | undefined;
    // The run ends when the session interrupts it, as the engine does.
    let reject: (error: unknown) => void = () => {};
    const promise = new Promise<PlayerSummary>((_resolve, rejectRun) => {
      reject = rejectRun;
    });
    const drain = (commands: readonly PlayerInputCommand[]): void => {
      for (const command of commands) {
        if (command.kind === 'interrupt') reject(new PlayerInterruptedError(command.reason));
        else if (command.kind === 'toggle-pause') engine.paused = !engine.paused;
        else if (command.kind === 'seek') {
          seeks.push(command.seconds);
          pendingSeek = command.seconds;
        }
      }
    };
    const frameAt = (seconds: number, frameGeneration = generation): PlayerUIFramePayload => ({
      currentBeat: seconds * 2,
      currentSeconds: seconds,
      totalSeconds: 10,
      summary: summaryOf(judgedBy(seconds)),
      notes: [],
      generation: frameGeneration,
      clock: { outputSeconds: audioContext.currentTime, tempo: 1, paused: engine.paused },
    });
    const run: FakeRun = {
      options,
      inputSignals,
      seeks,
      frame: (seconds, frameGeneration) => options.ui.onFrame?.(frameAt(seconds, frameGeneration)),
      judge: (combo) =>
        options.ui.onJudgeCombo?.({
          judge: 'PERFECT',
          combo,
          channel: '11',
          updatedAtMs: audioContext.currentTime * 1000,
        }),
      tick: () => {
        drain(inputSignals.drainCommands());
        if (pendingSeek === undefined) return;
        const target = Math.max(0, Math.min(pendingSeek, 10));
        pendingSeek = undefined;
        generation += 1;
        const perfect = judgedBy(target);
        options.ui.onCommand?.({
          kind: 'seek',
          generation,
          seconds: target,
          snapshot: {
            summary: summaryOf(perfect),
            combo: perfect,
            maxCombo: perfect,
            judgments: Array.from({ length: perfect }, (_, index) => ({
              judge: 'PERFECT',
              combo: index + 1,
              channel: '11',
              seconds: (index + 1) / 2,
              exScore: (index + 1) * 2,
            })),
          },
        });
        options.ui.onFrame?.(frameAt(target));
      },
    };
    runs.push(run);
    return promise as ReturnType<typeof runEngineDriver>;
  });
  const play = new PlaySession(
    setup.practiceRange !== undefined
      ? { practice: true, practiceRange: setup.practiceRange }
      : { autoPlay: true, practice: setup.practice },
  );
  Object.assign(play, {
    chart: CHART,
    engineStartRequested: setup.startRequested ?? false,
    paused: setup.paused ?? false,
    audioContext,
    audioBus: {},
    chartDurationSeconds: 10,
    startTime: performance.now(),
    audioContextStartTime: audioContext.currentTime,
  });
  launchSharedEngine(play);
  return { play, runs, audioContext, engine };
}

/** The play runs from 0 to 3 s: six notes judged, one cue each, and a frame there. */
function playFirstThreeSeconds(context: FakeContext): FakeRun {
  const run = context.runs[0]!;
  run.frame(0);
  for (let combo = 1; combo <= 6; combo += 1) run.judge(combo);
  context.audioContext.currentTime += 3;
  run.frame(3);
  return run;
}

/** Seeks to `seconds` and lets the engine answer on its next tick; resolves when the seek does. */
async function seekAndTick(context: FakeContext, seconds: number): Promise<void> {
  const sought = context.play.seek(seconds);
  context.runs[0]!.tick();
  await sought;
}

beforeEach(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.mocked(runEngineDriver).mockReset();
  vi.unstubAllGlobals();
});

describe('PlaySession.seek (a play-loop command)', () => {
  test('sends the running engine a seek, without starting it again, and resolves once it applied it', async () => {
    const context = createSeekablePlay();
    playFirstThreeSeconds(context);
    let resolved = false;
    const sought = context.play.seek(5).then(() => {
      resolved = true;
    });
    await Promise.resolve();
    expect(resolved).toBe(false);
    context.runs[0]!.tick();
    await sought;
    expect(context.runs).toHaveLength(1);
    expect(context.runs[0]!.seeks).toEqual([5]);
    expect(context.play.seekGeneration).toBe(1);
  });

  test('resolves the seeks a later one replaced, and at once for a play that cannot seek', async () => {
    const context = createSeekablePlay();
    playFirstThreeSeconds(context);
    const first = context.play.seek(4);
    const second = context.play.seek(6);
    context.runs[0]!.tick();
    await Promise.all([first, second]);
    expect(context.play.currentSeconds()).toBeCloseTo(6, 6);
    const manual = new PlaySession({ autoPlay: false });
    expect(canSeekPlay(manual)).toBe(false);
    await manual.seek(3);
  });

  test('scene arrows seek an AUTO play and not a replay or practice play', () => {
    const context = createSeekablePlay();
    playFirstThreeSeconds(context);
    const event = { code: 'ArrowLeft', preventDefault: vi.fn() } as unknown as KeyboardEvent;
    handleSharedEngineExitKey(context.play, event);
    context.runs[0]!.tick();
    expect(context.runs[0]!.seeks).toEqual([-2]);
    expect(event.preventDefault).toHaveBeenCalledOnce();

    Object.assign(context.play.options, { autoPlay: false, replay: { play: {} } });
    expect(canSeekPlay(context.play)).toBe(true);
    const replayArrow = { code: 'ArrowRight', preventDefault: vi.fn() } as unknown as KeyboardEvent;
    handleSharedEngineExitKey(context.play, replayArrow);
    context.runs[0]!.tick();
    expect(context.runs[0]!.seeks).toEqual([-2]);
    // Outside AUTO play, LR2's ← / → move the lane cover instead.
    expect(replayArrow.preventDefault).toHaveBeenCalledOnce();

    Object.assign(context.play.options, { replay: undefined, allowSeek: 'practice' });
    expect(canSeekPlay(context.play)).toBe(true);
    const practiceArrow = { code: 'ArrowLeft', preventDefault: vi.fn() } as unknown as KeyboardEvent;
    handleSharedEngineExitKey(context.play, practiceArrow);
    context.runs[0]!.tick();
    expect(context.runs[0]!.seeks).toEqual([-2]);
    expect(practiceArrow.preventDefault).toHaveBeenCalledOnce();
  });

  test.each([
    { altKey: true },
    { ctrlKey: true },
    { metaKey: true },
    { isComposing: true },
    { defaultPrevented: true },
    { target: { tagName: 'INPUT' } },
    { target: { tagName: 'TEXTAREA' } },
    { target: { tagName: 'SELECT' } },
    { target: { isContentEditable: true } },
  ])('seeking arrows leave modified keys and editable fields alone: %j', (overrides) => {
    const context = createSeekablePlay();
    playFirstThreeSeconds(context);
    const event = { code: 'ArrowRight', preventDefault: vi.fn(), ...overrides } as unknown as KeyboardEvent;
    handleSharedEngineExitKey(context.play, event);
    context.runs[0]!.tick();
    expect(context.runs[0]!.seeks).toEqual([]);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  test('keeps the applied clock stable when the engine reuses its frame bus before the next drain', () => {
    const context = createSeekablePlay();
    const frame: PlayerUIFramePayload = {
      currentBeat: 6,
      currentSeconds: 3,
      totalSeconds: 10,
      notes: [],
      summary: summaryOf(6),
      generation: 0,
      clock: { outputSeconds: context.audioContext.currentTime, tempo: 1, paused: true },
    };
    const onFrame = context.runs[0]!.options.ui.onFrame!;
    onFrame(frame);
    frame.currentSeconds = 0;
    frame.currentBeat = 0;
    frame.summary = summaryOf(0);
    frame.generation = 1;
    expect(context.play.currentSeconds()).toBe(3);
    expect(context.play.score.perfect).toBe(6);
    onFrame(frame);
    expect(context.play.currentSeconds()).toBe(0);
    expect(context.play.score.perfect).toBe(0);
  });

  // D1: the relaunched run's frames moved the counts to the target, while the combo only followed judge cues, which a
  // run started partway published none of. The engine's seek snapshot rebuilds the combo, max combo and graphs.
  test('shows the combo of the notes before the second sought', async () => {
    const context = createSeekablePlay();
    playFirstThreeSeconds(context);
    await seekAndTick(context, 5);
    expect(context.play.score.perfect).toBe(10);
    expect(context.play.playState.combo).toBe(10);
    expect(context.play.playState.maxCombo).toBe(10);
    expect(context.play.playState.scoreHistory.at(-1)).toEqual({ progress: 0.5, exScore: 20 });
  });

  test('shows a lower combo after seeking back, and the same HUD as a play that reached the second', async () => {
    const context = createSeekablePlay();
    playFirstThreeSeconds(context);
    await seekAndTick(context, 1);
    expect(context.play.playState.combo).toBe(2);
    expect(context.play.playState.maxCombo).toBe(2);
    // Reached without seeking: two cues and a frame at 1 s.
    const straight = createSeekablePlay();
    const run = straight.runs.at(-1)!;
    run.frame(0);
    run.judge(1);
    run.judge(2);
    run.frame(1);
    expect(context.play.playState).toMatchObject({
      combo: straight.play.playState.combo,
      maxCombo: straight.play.playState.maxCombo,
      exScore: straight.play.playState.exScore,
    });
    expect(context.play.score).toEqual(straight.play.score);
  });

  // D2: the view's clock was anchored once, so a stale frame of the stopped run could move it. It now runs on from
  // every frame, and a frame older than the last seek is dropped.
  test('follows the second sought when a stale frame of the old position arrives', async () => {
    const context = createSeekablePlay();
    const run = playFirstThreeSeconds(context);
    await seekAndTick(context, 5);
    run.frame(3.1, 0);
    expect(context.play.currentSeconds()).toBeCloseTo(5, 6);
    context.audioContext.currentTime += 1;
    expect(context.play.currentSeconds()).toBeCloseTo(6, 6);
  });

  test('stays paused when sought while paused, at the second sought', async () => {
    const context = createSeekablePlay();
    playFirstThreeSeconds(context);
    context.play.requestTogglePause();
    context.runs[0]!.tick();
    await seekAndTick(context, 7);
    expect(context.play.isPaused()).toBe(true);
    expect(context.engine.paused).toBe(true);
    context.audioContext.currentTime += 2;
    expect(context.play.currentSeconds()).toBeCloseTo(7, 6);
  });

  test('voids what the play showed of the old position', async () => {
    const context = createSeekablePlay();
    playFirstThreeSeconds(context);
    context.runs[0]!.options.ui.onCommand?.({ kind: 'press-lane', channel: '11' });
    context.runs[0]!.options.ui.onCommand?.({ kind: 'trigger-poor-bga', seconds: 2.9 });
    expect(context.play.pressedChannels.has('11')).toBe(true);
    await seekAndTick(context, 1);
    expect(context.play.pressedChannels.size).toBe(0);
    expect(context.play.keyBeamStartedAt.size).toBe(0);
    expect(context.play.lastPoorAt).toBe(-Number.POSITIVE_INFINITY);
    expect(context.play.displayedScore).toBe(context.play.score.score);
  });

  test('plays on when sought back out of its lead-out', async () => {
    const context = createSeekablePlay();
    playFirstThreeSeconds(context);
    context.runs[0]!.options.engineOptions?.holdAfterChart?.onSettled?.();
    expect(context.play.chartEnded).toBe(true);
    expect(context.play.chartEndTimeout).toBeDefined();
    await seekAndTick(context, 2);
    expect(context.play.chartEnded).toBe(false);
    expect(context.play.chartEndTimeout).toBeUndefined();
    expect(context.play.sharedEngineChartSettled).toBe(false);
  });
});

describe('a play whose background sounds go on after its last note', () => {
  /** A settled play whose last background sound starts at chart second 30. */
  function settleWithOutro(extra: object = {}) {
    const context = createSeekablePlay();
    Object.assign(context.play, {
      autoSampleTriggers: [
        { event: { measure: 15, position: [0, 1], channel: '01', value: '01' }, channel: '01', seconds: 30 },
      ],
      ...extra,
    });
    const run = playFirstThreeSeconds(context);
    run.options.engineOptions?.holdAfterChart?.onSettled?.();
    return { ...context, run };
  }

  test('fades out once the last of them starts, however long a pause holds it', () => {
    vi.useFakeTimers();
    try {
      const { play, run } = settleWithOutro();
      run.frame(29.9);
      vi.advanceTimersByTime(60_000);
      expect(play.exiting).toBe(false);
      run.frame(30);
      expect(play.exiting).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  test('does not wait in an LRX chart, which ends at its own end', () => {
    const { play } = settleWithOutro({ resolvedChart: { ...createEmptyJSON('bms'), sourceFormat: 'lrx' } });
    expect(play.chartEndGate).toBeUndefined();
    expect(play.chartEndTimeout).toBeDefined();
    clearTimeout(play.chartEndTimeout);
  });

  test('drops the wait when sought back into the chart', async () => {
    const context = settleWithOutro();
    expect(context.play.chartEndGate).toBeTypeOf('function');
    await seekAndTick(context, 2);
    expect(context.play.chartEndGate).toBeUndefined();
    expect(context.play.chartEnded).toBe(false);
  });
});

test('manual seeking requires the practice option and marks the result', async () => {
  const context = createSeekablePlay();
  playFirstThreeSeconds(context);
  Object.assign(context.play.options, { autoPlay: false, allowSeek: 'practice' });
  expect(canSeekPlay(context.play)).toBe(true);
  const waiting = context.play.seek(5);
  context.runs[0]!.tick();
  await waiting;
  expect(context.play.practice).toBe(true);
  expect(context.play.getResultData()?.practice).toBe(true);
});

test('exiting a reversed stage with outstanding notes shows the finalized failed result', async () => {
  vi.useFakeTimers();
  try {
    const play = new PlaySession({ onChartFinished: vi.fn(), onExit: vi.fn() });
    const inputSignals = createPlayerInputSignalBus();
    let finish!: (summary: PlayerSummary) => void;
    const finished = new Promise<PlayerSummary>((resolve) => {
      finish = resolve;
    });
    vi.mocked(runEngineDriver).mockImplementation((options) => {
      options.onInputSignalsReady?.({ inputSignals });
      options.ui.onFrame?.({
        currentBeat: 8,
        displayBeat: 0,
        currentSeconds: 4,
        totalSeconds: 100,
        reversalActivation: { seconds: 2, beat: 4 },
        notes: [],
        judgedNoteCount: 1,
        summary: summaryOf(1),
      });
      return finished;
    });
    Object.assign(play, {
      chart: CHART,
      audioContext: { currentTime: 4 },
      audioBus: {},
      chartDurationSeconds: 100,
      engineStartRequested: true,
      theme: { timing: () => ({ fadeOutMs: 100, closeMs: 0, musicEndDelayMs: 90000 }), moment: vi.fn() },
    });
    launchSharedEngine(play);
    const escape = { code: 'Escape', key: 'Escape', preventDefault: vi.fn() } as unknown as KeyboardEvent;
    handleSharedEngineExitKey(play, escape);
    expect(escape.preventDefault).toHaveBeenCalledOnce();
    expect(inputSignals.drainCommands()).toContainEqual({ kind: 'interrupt', reason: 'escape' });
    expect(play.options.onChartFinished).not.toHaveBeenCalled();
    finish({ ...summaryOf(1), gauge: { ...play.gaugeState, current: 0, cleared: false } });
    await play.sharedEnginePromise;
    await vi.advanceTimersByTimeAsync(100);
    expect(play.options.onChartFinished).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ cleared: false, lamp: 'FAILED' }),
    );
    expect(play.options.onExit).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

test('prepares the engine behind a command gate and forwards a start already requested by the skin', () => {
  const waiting = createSeekablePlay();
  expect(waiting.runs[0]!.options.engineOptions).toMatchObject({ leadInMs: 0, waitForStart: true });
  expect(waiting.runs[0]!.inputSignals.drainCommands()).toEqual([]);
  const ready = createSeekablePlay({ startRequested: true, paused: true });
  expect(ready.runs[0]!.inputSignals.drainCommands()).toEqual([{ kind: 'toggle-pause' }, { kind: 'start' }]);
});

test('later practice stages do not create a replay recorder and no replay waiter survives engine completion', async () => {
  const context = createSeekablePlay({ practice: true });
  expect(context.play.practice).toBe(true);
  expect(context.runs[0]!.options.engineOptions?.onReplayRecorded).toBeUndefined();
  context.play.sharedEnginePromise = Promise.resolve();
  expect(await context.play.waitForReplay()).toBeUndefined();
  expect(context.play.replayWaiters).toHaveLength(0);
});

test('seeking an AUTO course stage also makes its result practice', async () => {
  const context = createSeekablePlay();
  Object.assign(context.play.options, { course: { kind: 'grade' } });
  const waiting = context.play.seek(5);
  context.runs[0]!.tick();
  await waiting;
  expect(context.play.getResultData()?.practice).toBe(true);
});

describe('PRACTICE loop (#949)', () => {
  const practiceRange = { startMs: 2000, endMs: 4000, gauge: 'NORMAL', startGauge: 20 } as const;

  test('asks the engine to loop the range in place', () => {
    const context = createSeekablePlay({ practiceRange });
    expect(context.runs[0]!.options.engineOptions?.practice).toEqual({ ...practiceRange, loop: true });
  });

  test('takes the engine going back to the start as a seek: same run, the practice score, and no finish', () => {
    const context = createSeekablePlay({ practiceRange });
    const onChartFinished = vi.fn();
    const onExit = vi.fn();
    Object.assign(context.play.options, { onChartFinished, onExit });
    playFirstThreeSeconds(context);
    expect(context.play.score.perfect).toBe(6);
    // The engine's own restart (`restartPractice`): a seek back to the play's start, 1000 ms before the range.
    context.runs[0]!.inputSignals.pushCommand({ kind: 'seek', seconds: 1 });
    context.runs[0]!.tick();
    expect(context.runs).toHaveLength(1);
    expect(context.play.seekGeneration).toBe(1);
    expect(context.play.currentSeconds()).toBeCloseTo(1, 6);
    expect(context.play.score.perfect).toBe(2);
    expect(context.play.chartEnded).toBe(false);
    expect(context.play.exiting).toBe(false);
    expect(onChartFinished).not.toHaveBeenCalled();
    expect(onExit).not.toHaveBeenCalled();
  });
});

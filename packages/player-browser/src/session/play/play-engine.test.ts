import { parseBMS } from '@be-music/chart-parser';
import {
  resolveRulesetResultMissCount,
  type BeMusicReplay,
  type PlayedTempo,
  createReplayRules,
} from '@be-music/player-engine/replay';
import { createEmptyDisplayedScore } from './play-state.ts';
import { PlaySession } from './play-session.ts';
import {
  createPlayerUISignalBus,
  type PlayerUICommand,
  type PlayerGaugeSummary,
  type PlayerUIFramePayload,
  createPlayerStateSignals,
} from '@be-music/player-engine/signals';
import { manualPlay, type PlayerSummary } from '@be-music/player-engine';
import { courseStageRecordPlayFromResult, recordPlayFromResult } from '@be-music/player-engine/records';
import {
  createHiSpeedState,
  createPlayState,
  HiSpeedTransition,
  type LibraryChart,
  type PlayState,
} from '@be-music/player-scene-model';
import { LR2_NUM } from '@be-music/skin-lr2/ids';
import { resolveLR2ResultState } from '@be-music/skin-lr2/state';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { LongNoteTracker } from './long-note-tracker.ts';
import { createPlaceholderGaugeState } from './placeholder-gauge.ts';
import {
  applyFinalSummary,
  drainSharedEngineSignals,
  finishPlayOnExit,
  type PlayEngineContext,
} from './play-engine.ts';
import { getResultData } from './play-ending.ts';

/** The chart's length the graphs are taken over, in seconds. */
const CHART_SECONDS = 10;
const SONG = { id: 'song', title: 'Song', chart: {} } as unknown as LibraryChart;

/** A play of `total` notes as the engine side of a built-in / LR2 scene sees it: the scene's state and its buses. */
function createPlay(options: {
  total: number;
  autoPlay?: boolean;
  courseCarryIn?: { combo: number; maxCombo: number };
  judgeRuleset?: 'lr2' | 'beatoraja' | 'dx';
  chartPlayVariant?: string;
  footPedalChannel?: string;
  replay?: BeMusicReplay;
  /** The tempo the play ran at; 1 by default. */
  playedTempo?: PlayedTempo;
}) {
  const judgeRuleset = options.judgeRuleset ?? 'lr2';
  const gauge = createPlaceholderGaugeState('GROOVE');
  const uiSignals = createPlayerUISignalBus(frameAt(0, { gauge }));
  const stateSignals = createPlayerStateSignals(2);
  const clock = { seconds: 0, ms: 0 };
  const events: string[] = [];
  /** The same moments whole. */
  const moments: { kind: string }[] = [];
  /** The channels the play asked the view's key-beam fade of. */
  const fadeAsked: string[] = [];
  const ctx = {
    options: {
      autoPlay: options.autoPlay === true,
      ...(options.replay !== undefined ? { replay: options.replay } : {}),
    },
    chart: SONG,
    playedTempo: options.playedTempo ?? {},
    replay: undefined,
    disposed: false,
    sharedEngineSignals: { uiSignals, stateSignals },
    sharedEngineLastJudgeComboTick: 0,
    sharedEngineClockAnchored: true,
    audioContext: undefined,
    score: createEmptyDisplayedScore(options.total),
    gaugeState: gauge,
    fastCount: 0,
    slowCount: 0,
    fullComboFired: false,
    playState: createPlayState({
      gauge: gauge.current,
      totalSeconds: CHART_SECONDS,
      ...(options.courseCarryIn !== undefined ? { courseCarryIn: options.courseCarryIn } : {}),
      view: { hiSpeed: createHiSpeedState({ hiSpeed: 2 }) },
    }),
    scrollHiSpeed: new HiSpeedTransition(2),
    playMoments: {},
    lastJudge: '',
    lastJudgeUntil: 0,
    lastJudgeAt: undefined,
    lastImpulseAt: undefined,
    scratchInputs: new Map<string, { angle: number; direction: 1 | -1; atMs: number }>(),
    lastImpulseKind: undefined,
    lastPoorAt: 0,
    judgeSideState: { '1P': { judge: '', until: 0, combo: 0 }, '2P': { judge: '', until: 0, combo: 0 } },
    chartPlayVariant: options.chartPlayVariant ?? '7',
    footPedalChannel: options.footPedalChannel,
    longNotes: new LongNoteTracker(),
    lanePressedAt: new Map<string, number>(),
    laneReleasedAt: new Map<string, number>(),
    pressedChannels: new Set<string>(),
    keyBeamStartedAt: new Map<string, number>(),
    keyBeamFadeStartedAt: new Map<string, number>(),
    keyFlashTimeouts: new Set<number>(),
    bombStartedAt: new Map<string, number>(),
    bombJudge: new Map<string, string>(),
    theme: {
      moment: (event: { kind: string }) => {
        events.push(event.kind);
        moments.push(event);
      },
      keyOnFadeMs: (channel: string) => {
        fadeAsked.push(channel);
        return 120;
      },
    },
    playClock: () => clock.ms,
    currentSeconds: () => clock.seconds,
    resolveChartDurationSeconds: () => CHART_SECONDS,
    // As `PlaySession` decides it: only LR2 shows the empty POORs inside its POOR counter.
    resolveEmptyPoorCountsInPoorDisplay: () => judgeRuleset === 'lr2',
    resolveJudgeRuleset: () => judgeRuleset,
  } as unknown as PlayEngineContext;
  /** One engine frame at chart time `seconds` (play clock `seconds × 1000`), with its judgments and commands. */
  const step = (
    seconds: number,
    frame: { exScore?: number; gauge?: number; counts?: Partial<PlayerSummary> },
    judgments: readonly {
      judge: string;
      combo: number;
      channel?: string;
      deltaMs?: number;
      poor?: 'empty';
      keepsNote?: true;
    }[] = [],
    commands: readonly PlayerUICommand[] = [],
  ): void => {
    clock.seconds = seconds;
    clock.ms = seconds * 1000;
    uiSignals.publishFrame(
      frameAt(seconds, {
        gauge: { ...gauge, current: frame.gauge ?? gauge.current },
        exScore: frame.exScore ?? 0,
        counts: frame.counts ?? {},
      }),
    );
    for (const command of commands) uiSignals.pushCommand(command);
    for (const judgment of judgments) {
      const { judge, combo, channel, deltaMs, poor, keepsNote } = judgment;
      stateSignals.publishJudgeCombo(judge, combo, channel, clock.ms, deltaMs, poor, undefined, keepsNote);
    }
    drainSharedEngineSignals(ctx);
  };
  return { ctx, step, events, moments, fadeAsked, clock, state: (): PlayState => ctx.playState };
}

function frameAt(
  seconds: number,
  input: { gauge: PlayerGaugeSummary; exScore?: number; counts?: Partial<PlayerSummary> },
): PlayerUIFramePayload {
  return {
    currentBeat: seconds * 2,
    currentSeconds: seconds,
    totalSeconds: 12,
    notes: [],
    summary: {
      total: 4,
      perfect: 0,
      fast: 0,
      slow: 0,
      great: 0,
      good: 0,
      bad: 0,
      poor: 0,
      emptyPoor: 0,
      exScore: input.exScore ?? 0,
      score: 0,
      ...input.counts,
      gauge: input.gauge,
    },
  } as PlayerUIFramePayload;
}

function summary(counts: Partial<PlayerSummary>, gauge: number): PlayerSummary {
  return {
    total: 4,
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
    ...counts,
    gauge: { ...createPlaceholderGaugeState('GROOVE'), current: gauge, cleared: gauge >= 80 },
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

describe('the play state of a built-in / LR2 play, fed from the engine', () => {
  test('an empty POOR stamps the pause-aware millisecond clock even when chart time differs', () => {
    const play = createPlay({ total: 4 });
    // At tempo 2, chart second 10 is not play-clock millisecond 10. A queued command has no judgment overwrite.
    play.step(10, {}, [], [{ kind: 'trigger-poor-bga', seconds: 20 }]);
    expect(play.ctx.lastPoorAt).toBe(10000);
    // No judgment moves or ends the window: which of them show the image is the engine's to say.
    play.step(10.1, {}, [
      { judge: 'PERFECT', combo: 1, channel: '11', deltaMs: 0 },
      { judge: 'BAD', combo: 0, channel: '12', deltaMs: 90 },
    ]);
    expect(play.ctx.lastPoorAt).toBe(10000);
    play.step(10.2, {}, [], [{ kind: 'clear-poor-bga' }]);
    expect(play.ctx.lastPoorAt).toBe(-Number.POSITIVE_INFINITY);
  });

  test('a paused seek cancels the old music-end gate and finish-margin timeout', () => {
    const play = new PlaySession();
    const frame = frameAt(0, { gauge: createPlaceholderGaugeState('GROOVE') });
    const bus = createPlayerUISignalBus(frame);
    play.sharedEngineSignals = { uiSignals: bus };
    play.paused = true;
    play.chartEnded = true;
    const ended = vi.fn();
    play.chartEndGate = (seconds) => {
      if (seconds >= 5) ended();
    };
    play.chartEndTimeout = window.setTimeout(ended, 10);
    bus.pushCommand({
      kind: 'seek',
      generation: 1,
      seconds: 2,
      snapshot: { summary: frame.summary, combo: 0, maxCombo: 0, judgments: [] },
    });
    drainSharedEngineSignals(play);
    expect(play.chartEndGate).toBeUndefined();
    expect(play.chartEndTimeout).toBeUndefined();
    expect(play.chartEnded).toBe(false);
    expect(play.paused).toBe(true);
    vi.advanceTimersByTime(20);
    expect(ended).not.toHaveBeenCalled();
    play.dispose();
  });

  test.each([
    ['at the chart end', 8],
    ['past the chart end', 9],
  ])('a seek %s after the chart settled starts the outro over', (_, seconds) => {
    const play = new PlaySession();
    const frame = { ...frameAt(0, { gauge: createPlaceholderGaugeState('GROOVE') }), totalSeconds: 8 };
    const bus = createPlayerUISignalBus(frame);
    play.sharedEngineSignals = { uiSignals: bus };
    play.engineFrame = frame;
    play.paused = true;
    // The engine reported the chart settled and the outro is under way.
    play.sharedEngineChartSettled = true;
    play.chartEnded = true;
    const oldGate = vi.fn();
    play.chartEndGate = oldGate;
    bus.pushCommand({
      kind: 'seek',
      generation: 1,
      seconds,
      snapshot: { summary: frame.summary, combo: 0, maxCombo: 0, judgments: [] },
    });
    drainSharedEngineSignals(play);
    // The engine stays settled and reports nothing more: the play's own outro runs again from the second sought.
    expect(play.sharedEngineChartSettled).toBe(true);
    expect(play.chartEnded).toBe(true);
    expect(play.chartEndFade).toBeTypeOf('function');
    expect(play.chartEndGate === undefined || play.chartEndGate !== oldGate).toBe(true);
    play.dispose();
  });

  test('a seek back before the chart end after it settled waits for the engine to settle it again', () => {
    const play = new PlaySession();
    const frame = { ...frameAt(0, { gauge: createPlaceholderGaugeState('GROOVE') }), totalSeconds: 8 };
    const bus = createPlayerUISignalBus(frame);
    play.sharedEngineSignals = { uiSignals: bus };
    play.engineFrame = frame;
    play.paused = true;
    play.sharedEngineChartSettled = true;
    play.chartEnded = true;
    bus.pushCommand({
      kind: 'seek',
      generation: 1,
      seconds: 3,
      snapshot: { summary: frame.summary, combo: 0, maxCombo: 0, judgments: [] },
    });
    drainSharedEngineSignals(play);
    expect(play.sharedEngineChartSettled).toBe(false);
    expect(play.chartEnded).toBe(false);
    expect(play.chartEndFade).toBeUndefined();
    play.dispose();
  });

  test('drives a chart-end milestone from authoritative frames and allows the gate to clear itself once', () => {
    const h = createPlay({ total: 1 });
    const reached = vi.fn();
    h.ctx.chartEndGate = (seconds) => {
      if (seconds >= 5) {
        h.ctx.chartEndGate = undefined;
        reached(seconds);
      }
    };
    h.step(1, {});
    h.step(4.9, {});
    expect(reached).not.toHaveBeenCalled();
    // A paused clock produces no progress; a faster playback simply reaches the same chart second sooner.
    h.step(4.9, {});
    expect(reached).not.toHaveBeenCalled();
    h.step(5, {});
    h.step(6, {});
    expect(reached).toHaveBeenCalledExactlyOnceWith(5);
  });

  test('frames, judgments and empty POORs reach one PlayState', () => {
    const play = createPlay({ total: 4 });
    play.step(1, { exScore: 2, gauge: 22 }, [{ judge: 'PERFECT', combo: 1, channel: '11', deltaMs: -3 }]);
    play.step(
      2,
      { exScore: 2, gauge: 20 },
      [{ judge: 'POOR', combo: 1, channel: '11', poor: 'empty' }],
      [{ kind: 'trigger-poor-bga', seconds: 2 }],
    );
    play.step(3, { exScore: 3, gauge: 21 }, [{ judge: 'GREAT', combo: 2, channel: '12', deltaMs: 12 }]);
    play.step(4, { exScore: 3, gauge: 15 }, [{ judge: 'BAD', combo: 0, channel: '13', deltaMs: 40 }]);
    play.step(5, { exScore: 5, gauge: 17 }, [{ judge: 'PERFECT', combo: 1, channel: '14' }]);
    const state = play.state();
    expect(state.combo).toBe(1);
    expect(state.maxCombo).toBe(2);
    expect(state.gauge).toBe(17);
    expect(state.exScore).toBe(5);
    // Each sample takes the gauge and EX score of the frame drained with it, at its chart-time fraction.
    expect([...state.gaugeHistory]).toEqual([
      { progress: 0, value: 20 },
      { progress: 0.1, value: 22 },
      { progress: 0.2, value: 20 },
      { progress: 0.3, value: 21 },
      { progress: 0.4, value: 15 },
      { progress: 0.5, value: 17 },
    ]);
    expect([...state.scoreHistory].map((sample) => sample.exScore)).toEqual([0, 2, 2, 3, 3, 5]);
    // Only judgments with a timing are kept, on the play clock and with their lane; the last one had none.
    expect([...state.judgeTimings]).toEqual([
      { atMs: 1000, deltaMs: -3, judge: 'PERFECT', channel: '11' },
      { atMs: 3000, deltaMs: 12, judge: 'GREAT', channel: '12' },
      { atMs: 4000, deltaMs: 40, judge: 'BAD', channel: '13' },
    ]);
    expect(state.lastJudgeDeltaMs).toBe(40);
    expect(state.earlyLate.PERFECT).toEqual({ early: 1, late: 0 });
    expect(state.earlyLate.GREAT).toEqual({ early: 0, late: 1 });
    // The per-side judge plate shows the combo at the side's last judgment.
    expect(play.ctx.judgeSideState['1P']).toMatchObject({ judge: 'PERFECT', combo: 1 });
  });

  test("a 2P empty POOR of a two-player play goes to the 2P player's plate and state alone", async () => {
    const play = createPlay({ total: 1 });
    play.ctx.secondPlayer = {
      score: createEmptyDisplayedScore(1),
      playState: createPlayState({ totalSeconds: CHART_SECONDS }),
    };
    play.step(0.1, {}, [{ judge: 'PERFECT', combo: 3, channel: '11' }]);
    play.ctx.sharedEngineLastJudgeComboTick = 0;
    // The engine plays one note, on key 1 at 1.0 s. The 2P player alone presses it, 600 ms early: past BAD, inside
    // LR2's empty-POOR reach.
    const run = manualPlay(parseBMS('#PLAYER 1\n#BPM 120\n#WAV01 a.wav\n#00011:0001'), {
      judgeRuleset: 'lr2',
      battleMode: 'TWO-PLAYER',
      leadInMs: 0,
      tui: false,
      audio: false,
      writeOutput: () => {},
      createInputRuntime: ({ inputSignals, inputTokenToChannels }) => {
        const [token] = [...inputTokenToChannels].find(([, channels]) => channels.includes('21'))!;
        const press = (): void => {
          inputSignals.pushCommand({ kind: 'lane-input', tokens: [token] });
          inputSignals.pushCommand({ kind: 'kitty-state', pressTokens: [token], repeatTokens: [], releaseTokens: [] });
        };
        return { reportsKeyReleases: true, start: () => void setTimeout(press, 400), stop: () => {} };
      },
      createUIRuntime: async ({ uiSignals, stateSignals }) => {
        play.ctx.sharedEngineSignals = { uiSignals, stateSignals };
        return {
          tuiEnabled: true,
          start: () => {},
          stop: () => {},
          dispose: () => {},
          triggerPoor: () => {},
          clearPoor: () => {},
        };
      },
    });
    await vi.advanceTimersByTimeAsync(700);
    drainSharedEngineSignals(play.ctx);
    expect(play.ctx.score.emptyPoor).toBe(0);
    expect(play.ctx.secondPlayer.score.emptyPoor).toBe(1);
    expect(play.ctx.judgeSideState['2P'].judge).toBe('POOR');
    expect(play.ctx.judgeSideState['1P']).toMatchObject({ judge: 'PERFECT', combo: 3 });
    // The judgment is a sample of the 2P player's graphs.
    expect(play.ctx.secondPlayer.playState.scoreHistory).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(10_000);
    await run;
  });

  test("each plate of a two-player play shows its own player's combo", () => {
    const play = createPlay({ total: 8 });
    play.ctx.secondPlayer = {
      score: createEmptyDisplayedScore(8),
      playState: createPlayState({ totalSeconds: CHART_SECONDS }),
    };
    play.step(1, { counts: { total: 8 } }, [
      { judge: 'PERFECT', combo: 7, channel: '11' },
      { judge: 'PERFECT', combo: 2, channel: '21' },
    ]);
    expect(play.ctx.judgeSideState['1P']).toMatchObject({ judge: 'PERFECT', combo: 7 });
    expect(play.ctx.judgeSideState['2P']).toMatchObject({ judge: 'PERFECT', combo: 2 });
    // One player's break leaves the other's combo alone.
    play.step(2, { counts: { total: 8 } }, [
      { judge: 'BAD', combo: 0, channel: '11' },
      { judge: 'GREAT', combo: 3, channel: '21' },
    ]);
    expect(play.ctx.judgeSideState['1P']).toMatchObject({ judge: 'BAD', combo: 0 });
    expect(play.ctx.judgeSideState['2P']).toMatchObject({ judge: 'GREAT', combo: 3 });
  });

  test('both plates of a one-player double play show its one combo, the course combo included', () => {
    const play = createPlay({ total: 8, chartPlayVariant: '14', courseCarryIn: { combo: 5, maxCombo: 5 } });
    play.step(1, { counts: { total: 8 } }, [
      { judge: 'PERFECT', combo: 1, channel: '11' },
      { judge: 'PERFECT', combo: 2, channel: '21' },
    ]);
    expect(play.ctx.judgeSideState['1P']).toMatchObject({ judge: 'PERFECT', combo: 1, courseCombo: 6 });
    expect(play.ctx.judgeSideState['2P']).toMatchObject({ judge: 'PERFECT', combo: 2, courseCombo: 7 });
  });

  test('a course stage runs the course combo on from the one carried in', () => {
    const play = createPlay({ total: 4, courseCarryIn: { combo: 5, maxCombo: 10 } });
    play.step(1, {}, [{ judge: 'PERFECT', combo: 1 }]);
    play.step(2, {}, [{ judge: 'PERFECT', combo: 2 }]);
    expect(play.state().courseCombo).toMatchObject({ combo: 7, maxCombo: 10 });
    expect(play.ctx.judgeSideState['1P'].courseCombo).toBe(7);
    play.step(3, {}, [{ judge: 'POOR', combo: 0 }]);
    expect(play.state().courseCombo).toMatchObject({ combo: 0, maxCombo: 10 });
    expect(getResultData(play.ctx)?.stageOutcome).toMatchObject({
      noteCount: 4,
      course: { combo: 0, maxCombo: 10 },
    });
  });

  test("a course stage's outcome tells its mine hits apart, so they judge none of the course's notes", () => {
    const play = createPlay({ total: 4, courseCarryIn: { combo: 0, maxCombo: 0 } });
    play.step(1, { counts: { total: 4, perfect: 3, poor: 2, minePoor: 2, emptyPoor: 1 } });
    const outcome = getResultData(play.ctx)!.stageOutcome!;
    expect(outcome).toMatchObject({ judge: { poor: 2, emptyPoor: 1 }, minePoor: 2 });
    // 2 mine hits, the empty POOR, and the one note the stage did not reach.
    expect(resolveRulesetResultMissCount(outcome)).toBe(4);
  });

  test("a course stage's outcome keeps the play's own count of the notes judged", () => {
    const play = createPlay({ total: 4, courseCarryIn: { combo: 0, maxCombo: 0 } });
    play.step(1, { counts: { total: 4, perfect: 2, bad: 2, judgedNotes: 3 } });
    const outcome = getResultData(play.ctx)!.stageOutcome!;
    expect(outcome).toMatchObject({ judge: { bad: 2 }, judgedNotes: 3 });
    expect(resolveRulesetResultMissCount(outcome)).toBe(3);
  });

  test('a note that went by after its miss is missed on the graphs, without a judgment shown', () => {
    const play = createPlay({ total: 2 });
    play.step(1, {}, [{ judge: 'BAD', combo: 0, channel: '11', deltaMs: -150, keepsNote: true }]);
    expect([...play.state().judgments]).toEqual([]);
    play.step(2, {}, [], [{ kind: 'note-passed', channel: '11', seconds: 0.85, deltaMs: -150 }]);
    expect([...play.state().judgments]).toEqual([{ judge: 'POOR', seconds: 0.85, deltaMs: -150, channel: '11' }]);
  });

  test('the full combo event fires once the combo reaches every note', () => {
    const play = createPlay({ total: 2 });
    play.step(1, { counts: { total: 2, perfect: 1 } }, [{ judge: 'PERFECT', combo: 1 }]);
    expect(play.events).not.toContain('full-combo');
    play.step(2, { counts: { total: 2, perfect: 2 } }, [{ judge: 'PERFECT', combo: 2 }]);
    expect(play.events.filter((kind) => kind === 'full-combo')).toHaveLength(1);
  });

  test('an empty POOR, which breaks no combo, leaves the full combo event to come', () => {
    const play = createPlay({ total: 2 });
    play.step(1, { counts: { total: 2, perfect: 1 } }, [{ judge: 'PERFECT', combo: 1 }]);
    play.step(2, { counts: { total: 2, perfect: 1, emptyPoor: 1 } }, [{ judge: 'POOR', combo: 1 }]);
    // LR2 shows it among the POORs; no note was missed.
    expect(play.ctx.score).toMatchObject({ poor: 0, shownPoor: 1 });
    expect(play.events).not.toContain('full-combo');
    play.step(3, { counts: { total: 2, perfect: 2, emptyPoor: 1 } }, [{ judge: 'PERFECT', combo: 2 }]);
    expect(play.events.filter((kind) => kind === 'full-combo')).toHaveLength(1);
  });

  test("the full combo event follows the engine's verdict where it gives one", () => {
    // A branch longer than the default's: the combo reaches the note count with notes still to come.
    const longer = createPlay({ total: 2 });
    longer.step(1, { counts: { total: 2, perfect: 2, fullCombo: false } }, [{ judge: 'PERFECT', combo: 2 }]);
    expect(longer.events).not.toContain('full-combo');
    longer.step(2, { counts: { total: 2, perfect: 3, fullCombo: true } }, [{ judge: 'PERFECT', combo: 3 }]);
    longer.step(3, { counts: { total: 2, perfect: 3, fullCombo: true } });
    expect(longer.events.filter((kind) => kind === 'full-combo')).toHaveLength(1);
    // A branch without notes, taken after the last judgment.
    const shorter = createPlay({ total: 4 });
    shorter.step(1, { counts: { total: 4, perfect: 2, fullCombo: false } }, [{ judge: 'PERFECT', combo: 2 }]);
    expect(shorter.events).not.toContain('full-combo');
    shorter.step(2, { counts: { total: 4, perfect: 2, fullCombo: true } });
    expect(shorter.events.filter((kind) => kind === 'full-combo')).toHaveLength(1);
  });

  test('the result counts the time played, not the chart time, of a play at another tempo', () => {
    const play = createPlay({ total: 4, playedTempo: { tempo: 0.5 } });
    play.step(1, { exScore: 2, gauge: 22, counts: { perfect: 1 } }, [{ judge: 'PERFECT', combo: 1 }]);
    play.step(8, { exScore: 2, gauge: 22, counts: { perfect: 1 } });
    const result = getResultData(play.ctx)!;
    expect(result.playSeconds).toBe(16);
    expect(result.playLengthSeconds).toBe(2 * CHART_SECONDS);
    // The graphs stay on the chart.
    expect(result.gaugeHistory.at(-1)).toEqual({ progress: 0.8, value: 22 });
  });

  test('the result is read off the play state, its graphs ending at the playhead', () => {
    const play = createPlay({ total: 4 });
    play.step(1, { exScore: 2, gauge: 22, counts: { perfect: 1 } }, [{ judge: 'PERFECT', combo: 1, deltaMs: 5 }]);
    play.step(6, { exScore: 2, gauge: 18, counts: { perfect: 1, poor: 1 } }, [{ judge: 'POOR', combo: 0 }]);
    play.step(8, { exScore: 2, gauge: 18, counts: { perfect: 1, poor: 1 } });
    const result = getResultData(play.ctx)!;
    expect(result.maxCombo).toBe(1);
    expect(result.gauge).toBe(18);
    expect(result.cleared).toBe(false);
    expect(result.gaugeType).toBe('GROOVE');
    expect(result.playSeconds).toBe(8);
    expect(result.gaugeHistory).toEqual([
      { progress: 0, value: 20 },
      { progress: 0.1, value: 22 },
      { progress: 0.6, value: 18 },
      { progress: 0.8, value: 18 },
    ]);
    expect(result.judgeTimings).toEqual([{ atMs: 1000, deltaMs: 5, judge: 'PERFECT' }]);
    expect(result.judgments).toEqual([
      { judge: 'PERFECT', seconds: 1, deltaMs: 5 },
      { judge: 'POOR', seconds: 6 },
    ]);
    expect(result.earlyLate?.PERFECT).toEqual({ early: 0, late: 1 });
    expect(result.judgeRuleset).toBe('lr2');
    expect(result.lamp).toBe('FAILED');
    expect(result.chart).toBe(SONG);
  });

  test('the result of a replay played back says so, so its skins can mark it', () => {
    expect(getResultData(createPlay({ total: 4 }).ctx)!.fromReplay).toBeUndefined();
    const replay = {
      play: {
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
      },
    } as unknown as BeMusicReplay;
    expect(getResultData(createPlay({ total: 4, replay }).ctx)!.fromReplay).toBe(true);
  });

  test('an assisted play gets the same lamp played back as it got live', () => {
    const recorded = {
      chart: { notes: [] },
      play: {
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        mode: 'manual',
        rules: createReplayRules('lr2'),
        randomLane: { p1: 'H-RANDOM' },
        end: { reason: 'complete' },
      },
    } as unknown as BeMusicReplay;
    const finish = (play: ReturnType<typeof createPlay>) => {
      const full = summary({ perfect: 4, exScore: 8 }, 100);
      applyFinalSummary(play.ctx, { ...full, gauge: { ...full.gauge!, cleared: true } });
      return getResultData(play.ctx)!;
    };
    const live = createPlay({ total: 4 });
    Object.assign(live.ctx, { replay: recorded });
    expect(finish(live)).toMatchObject({ lamp: 'EASY', replay: recorded });
    const playback = finish(createPlay({ total: 4, replay: recorded }));
    expect(playback).toMatchObject({ lamp: 'EASY', fromReplay: true });
    // The playback records nothing, so its result has no replay to save or send.
    expect(playback.replay).toBeUndefined();
  });

  test('under LR2 an empty POOR is in the POOR count, the POOR judgments alone beside it, and in the BP once', () => {
    const play = createPlay({ total: 4 });
    play.step(1, { counts: { perfect: 1, bad: 1, poor: 1, emptyPoor: 2 } });
    const result = getResultData(play.ctx)!;
    expect(result.score).toMatchObject({ bad: 1, poor: 3, emptyPoor: 2 });
    expect(result.judgedPoor).toBe(1);
    // BAD + POOR + empty POOR, and the fourth note the play has not judged yet.
    expect(recordPlayFromResult(result).missCount).toBe(5);
  });

  test('a ruleset with its own empty-POOR figure keeps it apart from the POOR count', () => {
    const play = createPlay({ total: 4, judgeRuleset: 'beatoraja' });
    play.step(1, { counts: { perfect: 1, bad: 1, poor: 1, emptyPoor: 2 } });
    const result = getResultData(play.ctx)!;
    expect(result.score).toMatchObject({ bad: 1, poor: 1, emptyPoor: 2 });
    expect(result.judgedPoor).toBeUndefined();
    expect(recordPlayFromResult(result).missCount).toBe(5);
  });

  test("an AUTO play's full combo counts every note as its max combo", () => {
    const play = createPlay({ total: 4, autoPlay: true });
    // An autoplayed chord publishes one combo for two notes.
    play.step(1, {}, [{ judge: 'PERFECT', combo: 1 }]);
    play.step(2, {}, [{ judge: 'PERFECT', combo: 3 }]);
    expect(play.state().maxCombo).toBe(3);
    applyFinalSummary(play.ctx, summary({ perfect: 4, exScore: 8, minePoor: 1 }, 30));
    expect(play.ctx.score.minePoor).toBe(1);
    applyFinalSummary(play.ctx, summary({ perfect: 4, exScore: 8 }, 30));
    expect(play.ctx.score).not.toHaveProperty('minePoor');
    applyFinalSummary(play.ctx, summary({ perfect: 4, exScore: 8, fullCombo: false }, 30));
    expect(play.ctx.score.fullCombo).toBe(false);
    applyFinalSummary(play.ctx, summary({ perfect: 4, exScore: 8 }, 30));
    expect(play.ctx.score).not.toHaveProperty('fullCombo');
    applyFinalSummary(play.ctx, summary({ perfect: 4, exScore: 8, playedNoteCount: 7 }, 30));
    expect(play.ctx.score.playedNoteCount).toBe(7);
    applyFinalSummary(play.ctx, summary({ perfect: 4, exScore: 8 }, 30));
    expect(play.ctx.score).not.toHaveProperty('playedNoteCount');

    expect(play.state().maxCombo).toBe(4);
    expect(play.state().combo).toBe(4);
    expect(getResultData(play.ctx)!.maxCombo).toBe(4);
  });

  test('a played full combo counts every note as its max combo too, the course combo included', () => {
    const play = createPlay({ total: 4, courseCarryIn: { combo: 2, maxCombo: 2 } });
    // The combo the engine published reached three of the four notes.
    play.step(1, {}, [{ judge: 'PERFECT', combo: 1, deltaMs: -2 }]);
    play.step(2, {}, [{ judge: 'GREAT', combo: 3, deltaMs: 9 }]);
    applyFinalSummary(play.ctx, summary({ perfect: 3, great: 1, exScore: 7 }, 30));
    expect(play.state().maxCombo).toBe(4);
    expect(play.state().courseCombo).toMatchObject({ combo: 6, maxCombo: 6 });
    expect(getResultData(play.ctx)!.maxCombo).toBe(4);
  });

  test("a two-player play's result takes each player's full combo from that player's own verdict", () => {
    const play = createPlay({ total: 4, judgeRuleset: 'beatoraja' });
    const second = { score: createEmptyDisplayedScore(4), playState: createPlayState({ totalSeconds: CHART_SECONDS }) };
    play.ctx.secondPlayer = second;
    // Both players hit every note; the 2P player's empty POOR after the first broke that player's combo alone.
    applyFinalSummary(play.ctx, {
      ...summary({ perfect: 4, exScore: 8, combo: 4, maxCombo: 4 }, 100),
      secondPlayer: summary({ perfect: 4, exScore: 8, emptyPoor: 1, combo: 3, maxCombo: 3, fullCombo: false }, 98),
    });
    const result = getResultData(play.ctx)!;
    expect(result).toMatchObject({ lamp: 'MAX', maxCombo: 4 });
    expect(result.score).not.toHaveProperty('fullCombo');
    expect(result.secondPlayer).toMatchObject({
      lamp: 'NORMAL',
      maxCombo: 3,
      score: { emptyPoor: 1, fullCombo: false },
    });
  });

  test('both players of an LR2 battle read the same numbers for the same play', () => {
    const play = createPlay({ total: 4 });
    play.ctx.secondPlayer = {
      score: createEmptyDisplayedScore(4),
      playState: createPlayState({ totalSeconds: CHART_SECONDS }),
    };
    // Every note hit, with 5 empty POORs and 3 mine hits: POOR 8, and a rate over the 4 notes alone.
    const same = { perfect: 4, exScore: 8, poor: 3, minePoor: 3, emptyPoor: 5, combo: 4, maxCombo: 4 };
    applyFinalSummary(play.ctx, { ...summary(same, 100), secondPlayer: summary(same, 100) });
    expect(play.ctx.secondPlayer.score).toEqual(play.ctx.score);
    const result = getResultData(play.ctx)!;
    expect(result.score).not.toHaveProperty('judgedPoor');
    expect(result).toMatchObject({ judgedPoor: 3, secondPlayer: { judgedPoor: 3, score: { poor: 8, minePoor: 3 } } });
    const chart = { ...SONG, chart: parseBMS('#00111:01'), playVariant: '7' } as LibraryChart;
    const state = resolveLR2ResultState({ result: { ...result, chart } });
    for (const base of [LR2_NUM.SCORE, LR2_NUM.SCORE_2P]) {
      expect([state.number(base + 14), state.number(base + 2)]).toEqual([8, 100]);
    }
    expect([200, 210].map((aaa) => state.ops.has(aaa))).toEqual([true, true]);
  });

  test('a mine hit does not end the notes to judge early', () => {
    const play = createPlay({ total: 4 });
    play.step(1, { counts: { perfect: 3, poor: 1, minePoor: 1 } });
    expect(play.ctx.playMoments.allNotesDoneAtMs).toBeUndefined();
    play.step(2, { counts: { perfect: 4, poor: 1, minePoor: 1 } });
    expect(play.ctx.playMoments.allNotesDoneAtMs).toBe(2000);
  });

  test('a play that broke its combo keeps the longest combo it reached', () => {
    const play = createPlay({ total: 4 });
    play.step(1, {}, [{ judge: 'PERFECT', combo: 1 }]);
    play.step(2, {}, [{ judge: 'PERFECT', combo: 2 }]);
    play.step(3, {}, [{ judge: 'POOR', combo: 0 }]);
    play.step(4, {}, [{ judge: 'PERFECT', combo: 1 }]);
    applyFinalSummary(play.ctx, summary({ perfect: 3, poor: 1, exScore: 6 }, 30));
    expect(play.state().maxCombo).toBe(2);
  });
});

describe('the BP a play records from its result', () => {
  // 3 PERFECT, 1 BAD and 2 POOR over the 6 notes, and 3 empty POORs: BAD + POOR + empty POOR is 6 under every ruleset.
  const counts = { total: 6, perfect: 3, bad: 1, poor: 2, emptyPoor: 3, exScore: 6 };

  test.each([
    { judgeRuleset: 'lr2', displayedPoor: 5 },
    { judgeRuleset: 'beatoraja', displayedPoor: 2 },
    { judgeRuleset: 'dx', displayedPoor: 2 },
  ] as const)('counts each empty POOR once under $judgeRuleset', ({ judgeRuleset, displayedPoor }) => {
    const play = createPlay({ total: 6, judgeRuleset });
    applyFinalSummary(play.ctx, summary(counts, 30));
    const result = getResultData(play.ctx)!;
    // The result shows the POOR as the ruleset does: LR2 folds the empty POORs in.
    expect(result.score.poor).toBe(displayedPoor);
    expect(result.score.emptyPoor).toBe(3);
    expect(recordPlayFromResult(result).missCount).toBe(6);
    expect(courseStageRecordPlayFromResult(result).missCount).toBe(6);
  });

  test('counts the unjudged notes of the `#CONDITIONAL` branches played, in a record and in a course stage', () => {
    // A shorter branch played to its end, and one with a note left.
    for (const [playedNoteCount, missCount] of [
      [6, 6],
      [7, 7],
    ] as const) {
      const play = createPlay({ total: 9, courseCarryIn: { combo: 0, maxCombo: 0 } });
      applyFinalSummary(play.ctx, summary({ ...counts, total: 9, fullCombo: false, playedNoteCount }, 30));
      const result = getResultData(play.ctx)!;
      expect(result.score.total).toBe(9);
      expect(recordPlayFromResult(result).missCount).toBe(missCount);
      expect(result.stageOutcome).toMatchObject({ noteCount: 9, playedNoteCount });
    }
  });
});

describe('the key beams of a play, by channel', () => {
  test("a press turns its lane's beam on, and a release fades it over the view's fade before it goes", () => {
    const play = createPlay({ total: 4 });
    play.step(1, {}, [], [{ kind: 'press-lane', channel: '16' }]);
    expect(play.ctx.keyBeamStartedAt.get('16')).toBe(1000);
    expect(play.ctx.keyBeamFadeStartedAt.has('16')).toBe(false);
    play.step(1.5, {}, [], [{ kind: 'release-lane', channel: '16' }]);
    expect(play.ctx.keyBeamFadeStartedAt.get('16')).toBe(1500);
    expect(play.ctx.keyBeamStartedAt.get('16')).toBe(1000);
    expect(play.fadeAsked).toEqual(['16']);
    vi.advanceTimersByTime(119);
    expect(play.ctx.keyBeamStartedAt.has('16')).toBe(true);
    vi.advanceTimersByTime(1);
    expect(play.ctx.keyBeamStartedAt.has('16')).toBe(false);
    expect(play.ctx.keyBeamFadeStartedAt.has('16')).toBe(false);
  });

  test('a press during the fade turns the beam fully on again and keeps it through the cleanup', () => {
    const play = createPlay({ total: 4 });
    play.step(1, {}, [], [{ kind: 'press-lane', channel: '11' }]);
    play.step(1.05, {}, [], [{ kind: 'release-lane', channel: '11' }]);
    play.step(1.1, {}, [], [{ kind: 'press-lane', channel: '11' }]);
    expect(play.ctx.keyBeamStartedAt.get('11')).toBe(1100);
    expect(play.ctx.keyBeamFadeStartedAt.has('11')).toBe(false);
    vi.advanceTimersByTime(120);
    expect(play.ctx.keyBeamStartedAt.get('11')).toBe(1100);
  });

  test('an autoplayed note flashes its beam, holding it fully on for 60 ms before it fades', () => {
    const play = createPlay({ total: 4 });
    play.step(2, {}, [], [{ kind: 'flash-lane', channel: '13' }]);
    expect(play.ctx.keyBeamStartedAt.get('13')).toBe(2000);
    vi.advanceTimersByTime(59);
    expect(play.ctx.keyBeamFadeStartedAt.has('13')).toBe(false);
    vi.advanceTimersByTime(1);
    expect(play.ctx.keyBeamFadeStartedAt.has('13')).toBe(true);
    vi.advanceTimersByTime(120);
    expect(play.ctx.keyBeamStartedAt.has('13')).toBe(false);
  });

  test("a long note's hold keeps its beam on past the flash until its release", () => {
    const play = createPlay({ total: 4 });
    play.step(
      3,
      {},
      [],
      [
        { kind: 'flash-lane', channel: '22' },
        { kind: 'hold-lane-until-beat', channel: '22', beat: 12 },
      ],
    );
    vi.advanceTimersByTime(500);
    expect(play.ctx.keyBeamStartedAt.get('22')).toBe(3000);
    expect(play.ctx.keyBeamFadeStartedAt.has('22')).toBe(false);
    play.step(4, {}, [], [{ kind: 'release-lane', channel: '22' }]);
    expect(play.ctx.keyBeamFadeStartedAt.get('22')).toBe(4000);
  });

  test('keeps each lane apart, whatever the play mode, with no LR2 timer of its own', () => {
    // A 24-key play's keys past the seventh have no LR2 key-on timer; the play keeps their beams all the same.
    const play = createPlay({ total: 4, chartPlayVariant: '24' });
    play.step(
      1,
      {},
      [],
      [
        { kind: 'press-lane', channel: '11' },
        { kind: 'press-lane', channel: '1A' },
        { kind: 'press-lane', channel: '1P' },
      ],
    );
    expect([...play.ctx.keyBeamStartedAt.keys()]).toEqual(['11', '1A', '1P']);
    play.step(1.2, {}, [], [{ kind: 'release-lane', channel: '1A' }]);
    expect([...play.ctx.keyBeamFadeStartedAt.keys()]).toEqual(['1A']);
  });
});

test('keeps a raw PMS maximum for the skin and normalizes the result gauge and border', () => {
  const play = createPlay({ total: 2, judgeRuleset: 'beatoraja', chartPlayVariant: '9' });
  const final = summary({}, 30);
  final.gauge = { ...final.gauge!, current: 30, max: 120, initial: 30, clearThreshold: 85, type: 'NORMAL' };
  applyFinalSummary(play.ctx, final);
  expect(play.ctx.gaugeState).toMatchObject({ current: 30, max: 120, clearThreshold: 85 });
  expect(play.state().gauge).toBe(25);
  expect(getResultData(play.ctx)).toMatchObject({ gauge: 25, gaugeBorder: (85 * 100) / 120 });
});

test('tells the view of the gauge in percent, so a 9 KEY gauge at 100 of its 120 is not full', () => {
  const play = createPlay({ total: 2, judgeRuleset: 'beatoraja', chartPlayVariant: '9' });
  const at = (current: number) => {
    const next = summary({}, current);
    next.gauge = { ...next.gauge!, current, max: 120, initial: 30, clearThreshold: 85, type: 'NORMAL' };
    applyFinalSummary(play.ctx, next);
  };
  at(30);
  at(90);
  at(102);
  expect(play.moments.filter(({ kind }) => kind === 'gauge').slice(-2)).toMatchObject([
    { previous: 25, next: 75 },
    { previous: 75, next: 85 },
  ]);
  expect(play.ctx.playMoments.gaugeMaxAtMs).toBeUndefined();
  at(120);
  expect(play.moments.at(-1)).toMatchObject({ kind: 'gauge', previous: 85, next: 100 });
  expect(play.ctx.playMoments.gaugeMaxAtMs).toBeDefined();
});

test('engine calibration updates the display setting without moving the input or play clock', () => {
  const play = createPlay({ total: 2, judgeRuleset: 'beatoraja' });
  const onChange = vi.fn();
  Object.assign(play.ctx.options, { judgeTimingAutoAdjust: true, judgeTimingMs: 500, onJudgeTimingChange: onChange });
  play.step(2, {}, [], [{ kind: 'judge-timing', value: 505 }]);
  expect(play.ctx.options.judgeTimingMs).toBe(505);
  expect(onChange).toHaveBeenCalledWith(505);
  expect(play.ctx.currentSeconds()).toBe(2);
  expect(play.ctx.playState.judgeTimings).toHaveLength(0);
});

test('scratch input reverses its marker without jumping at the direction change', () => {
  const play = createPlay({ total: 4 });
  play.step(1, {}, [], [{ kind: 'scratch-spin', channels: ['16'], spin: 'cw' }]);
  expect(play.ctx.scratchInputs.get('16')).toEqual({ angle: 0, direction: 1, atMs: 1000 });
  play.step(1.12, {}, [], [{ kind: 'scratch-spin', channels: ['16'], spin: 'ccw' }]);
  expect(play.ctx.scratchInputs.get('16')?.angle).toBeCloseTo((Math.PI / 2) * (1 - Math.exp(-1)));
  expect(play.ctx.scratchInputs.get('16')?.direction).toBe(-1);
});

describe('ESC on a play whose notes are all judged', () => {
  /** A play of 4 notes in its last bars, with the outro's members `finishPlayOnExit` reaches. */
  function createEndingPlay() {
    const h = createPlay({ total: 4 });
    const onChartFinished = vi.fn();
    const onExit = vi.fn();
    const hold = new AbortController();
    Object.assign(h.ctx, {
      options: { ...h.ctx.options, onChartFinished, onExit },
      sharedEngineInputSignals: {},
      chartEndHold: hold,
      exiting: false,
      chartEnded: false,
      notes: [{ beat: 8, seconds: 4 }],
      autoSampleTriggers: [],
      timingResolver: { beatToSeconds: (beat: number) => beat / 2 },
      tempo: 1,
      theme: { ...h.ctx.theme, timing: () => ({ fadeOutMs: 500, closeMs: 0 }) },
      getResultData: () => ({ cleared: true }),
    });
    /** The engine's frame at `seconds`, with `judged` of the 4 notes judged. */
    const judgedAt = (seconds: number, judged: number): void => {
      h.step(seconds, { counts: { perfect: judged } });
      h.ctx.engineFrame = { ...h.ctx.engineFrame!, judgedNoteCount: judged };
    };
    return { ...h, hold, judgedAt, onChartFinished, onExit };
  }

  test('leaves a play with notes still to judge to the host', () => {
    const h = createEndingPlay();
    h.judgedAt(3, 3);
    expect(finishPlayOnExit(h.ctx)).toBe(false);
    expect(h.ctx.exiting).toBe(false);
    expect(h.hold.signal.aborted).toBe(false);
  });

  test('skips the lead-out, fades out, lets the engine go and shows the result', () => {
    const h = createEndingPlay();
    h.judgedAt(4.2, 4);
    expect(finishPlayOnExit(h.ctx)).toBe(true);
    // No lead-out: the fade-out starts with the ESC.
    expect(h.events).toContain('exit-fade-out');
    expect(h.hold.signal.aborted).toBe(false);
    vi.advanceTimersByTime(500);
    // The fade-out is over: the engine's hold is let go, and the result waits for its final summary.
    expect(h.hold.signal.aborted).toBe(true);
    expect(h.ctx.onHeldPlayEnded).toBeDefined();
    h.ctx.onHeldPlayEnded!(summary({ perfect: 4 }, 100));
    expect(h.onChartFinished).toHaveBeenCalledOnce();
    expect(h.onExit).not.toHaveBeenCalled();
  });

  test('ignores a second ESC during the fade-out', () => {
    const h = createEndingPlay();
    h.judgedAt(4.2, 4);
    expect(finishPlayOnExit(h.ctx)).toBe(true);
    expect(finishPlayOnExit(h.ctx)).toBe(true);
    expect(h.events.filter((kind) => kind === 'exit-fade-out')).toHaveLength(1);
    vi.advanceTimersByTime(500);
    expect(h.onExit).not.toHaveBeenCalled();
  });

  test('cuts short a lead-out already under way', () => {
    const h = createEndingPlay();
    h.judgedAt(6, 4);
    const fade = vi.fn();
    Object.assign(h.ctx, { chartEnded: true, chartEndFade: fade });
    expect(finishPlayOnExit(h.ctx)).toBe(true);
    expect(fade).toHaveBeenCalledOnce();
  });

  test('leaves a looping PRACTICE play to the host', () => {
    const h = createEndingPlay();
    Object.assign(h.ctx.options, { practiceRange: { startSeconds: 0 } });
    h.judgedAt(4.2, 4);
    expect(finishPlayOnExit(h.ctx)).toBe(false);
  });
});

describe('the side and lane class a judgment shows on', () => {
  test.each([
    ['14 KEY, 2P scratch', { chartPlayVariant: '14' }, '26', '2P', 'scratch'],
    ['14 KEY, 2P key', { chartPlayVariant: '14' }, '21', '2P', 'keys'],
    ['7 KEY scratch', { chartPlayVariant: '7' }, '16', '1P', 'scratch'],
    ['foot pedal on 26', { chartPlayVariant: '14', footPedalChannel: '26' }, '26', '1P', 'keys'],
    ['foot pedal on 17', { chartPlayVariant: '7', footPedalChannel: '17' }, '17', '1P', 'keys'],
    ['the key an 8-key keyboard has on 16', { chartPlayVariant: 'generic-8' }, '16', '1P', 'keys'],
    ['a 2x key of a 70-key keyboard', { chartPlayVariant: 'generic-70' }, '21', '1P', 'keys'],
  ] as const)('%s', (_label, chart, channel, side, lane) => {
    const { ctx, step } = createPlay({ total: 2, ...chart });
    step(1, {}, [{ judge: 'GREAT', combo: 1, channel, deltaMs: -8 }]);
    expect(ctx.judgeSideState[side].judge).toBe('GREAT');
    expect(ctx.judgeSideState[side === '1P' ? '2P' : '1P'].judge).toBe('');
    expect(ctx.judgeSideState[side].timings).toMatchObject({ [lane]: { judge: 'GREAT', deltaMs: -8 } });
    expect(ctx.judgeSideState[side].timings?.[lane === 'keys' ? 'scratch' : 'keys']).toBeUndefined();
  });
});

import { applyBranchScroll } from './scroll-modifier.ts';
import { BmsonBGAController } from './bmson-bga.ts';
import { resolveConditionalBranches } from './conditional-branches.ts';
import { listNotesInPlay } from './notes-in-play.ts';
import { isConditionalSoundPlayed, type ConditionalPlay } from './conditional-play.ts';
import { resolveChartJudgeOption } from '../ruleset/chart-judge.ts';
import { countJudgedNotes } from '../ruleset/judgment-totals.ts';
import { ChartTextController } from './chart-text.ts';
import type { SecondPlayer } from './two-player.ts';
import { buildAutoKeyBoundBGAInputs, KeyBoundBGAController } from './key-bound-bga.ts';
import { resolveAutoScratchChannels, resolveAutoScratchSides } from './auto-scratch.ts';
import {
  firesBeforeTempoReversal,
  buildKeyBoundBGATimeline,
  buildBmsonBGAEventTimeline,
  buildChartTextTimeline,
  resolveChartOptionsAt,
  type ChartOptionProgram,
  type ResolvedChart,
  type TempoReversalPoint,
} from '@be-music/chart-model';
import { throwIfAborted } from '@be-music/shared-utils/core';
import { type BeMusicEvent, type BeMusicJSON, resolveIdBase } from '@be-music/chart-source';
import { createPlayerStateSignals, type PlayerStateSignals } from '../state-signals.ts';
import { resolveHighSpeedMultiplier } from './high-speed-control.ts';
import { createPlayerUISignalBus, type PlayerUISignalBus, type PlayerHCNLaneState } from './ui-signal-bus.ts';
import { createPlayerInputSignalBus, type PlayerInputSignalBus } from './input-signal-bus.ts';
import { createNoopPlaybackStateLogger, createUIFramePublisher, type PlaybackStateLogger } from './playback-support.ts';
import { judgeWindowLateReachUs, type RulesetConfig } from '../ruleset/index.ts';
import type { JudgeCoreEffectSink, JudgeCoreScore } from './judge-core.ts';
import type { ReplayRecorder } from '../replay/recorder.ts';
import type { ChartInPlay, SessionPlaybackChart } from './chart-in-play.ts';
import { createDebugActiveAudioEstimator } from './engine-audio.ts';
import { createAudioPlaybackClockSource, type PlaybackClock, type PlaybackClockSource } from './engine-clock.ts';
import { createJudgeEffectHandler } from './engine-effects.ts';
import { isLR2JudgeTimingAutoAdjust } from './judge-timing.ts';
import { createTempoClock, type TempoClock } from './tempo-clock.ts';
import {
  initializePlaybackRuntimeResources,
  reportLoadProgress,
  resolveAudioBackendLabel,
} from './engine-preparation.ts';
import {
  createNoopPlaybackEventTracer,
  createNoTUIPlaybackEventTracer,
  createNoTUIPlaybackStateLogger,
  emitPlayerLog,
  resolveOutputWriter,
  writePlayableSampleTriggerEventLog,
  writeRealtimeTriggeredEventLog,
  writeRealtimeVolumeEventLog,
  type NoTUIPlaybackEventTracer,
} from './engine-trace.ts';
import type {
  AudioSession,
  AudioSessionBackgroundSound,
  CreatePlayerUIRuntimeContext,
  PlayerInputRuntime,
  PlayerOptions,
  PlayerSummary,
  PlayerUIRuntime,
} from './engine-types.ts';
import { createRealtimeAudioCursor, createVolumeChangeCursor, type RealtimeAudioCursor } from './play-audio-cursor.ts';
import { createChainSoundQueue, type ChainSoundQueue } from './chain-audio.ts';
import { findChartModifierMismatch, resolveChartModifiers, resolvePracticeChartModifiers } from './chart-modifiers.ts';
import type { JudgeStrategy } from './play-strategy.ts';
import { prepareSessionChart, resolveTextPlaybackEndSeconds, type SessionChart } from './play-session-chart.ts';
import { createSessionReplayRecorder } from './play-session-replay.ts';
import { createSessionScores, resolveSessionRuleset } from './play-session-ruleset.ts';

/** A chart sound the realtime audio fires at its time. */
type TimedChartSound = { readonly event: BeMusicEvent; readonly seconds: number };

/**
 * A play session: everything a play is set up with before its loop runs — the chart resolved for play, the tempo clock,
 * the ruleset, the score, the replay recorder, the UI / input buses and runtimes, the audio session, the no-TUI
 * trace and the realtime audio. The same for every judge strategy.
 */
export interface PlaySession {
  readonly options: PlayerOptions;
  readonly strategy: JudgeStrategy;
  readonly writeOutput: (text: string) => void;
  /** The chart after control flow, as the engine plays it. */
  readonly resolvedJSON: BeMusicJSON;
  /** What a `#CONDITIONAL` branch can change about the chart. */
  readonly chartInPlay: ChartInPlay;
  readonly reversalAnchor?: TempoReversalPoint;
  /**
   * The chart's KaleidBeat `#CONDITIONAL` blocks in play, when the host plays them: the 1P player's in a two-player play
   * (the 2P player's are `secondPlayer.conditional`).
   */
  readonly conditional?: ConditionalPlay;
  readonly playbackChart: SessionPlaybackChart;
  readonly randomPatternSummary: string | undefined;
  readonly ruleset: RulesetConfig;
  /** The score and gauge every judgment goes through; `score.summary` is the play's summary. */
  readonly score: JudgeCoreScore;
  readonly summary: PlayerSummary;
  /** Chart seconds the play lasts: its last note or sound, or the UI runtime's own end. */
  readonly totalSeconds: number;
  readonly speed: number;
  readonly chartBaseSpeed: number;
  /** HIGH-SPEED at the start of the play. */
  readonly highSpeed: number;
  /** The play tempo over the play clock: `speed` at the start, re-anchored by every tempo change. */
  readonly tempoClock: TempoClock;
  readonly leadInMs: number;
  /**
   * Where the play's chart time starts: 0, or below it for a play that starts before its chart
   * (`PlayerOptions.openingMeasureSeconds`). The earliest second it can be sought to.
   */
  readonly chartStartSeconds: number;
  /**
   * The chart second the play starts at (`PlayerOptions.startAtSeconds`, its first seek): {@link chartStartSeconds} unless
   * asked for later.
   */
  readonly startAtSeconds: number;
  /** Where a looping PRACTICE play goes back to (`restartPractice`): its start, unless the first round led in earlier. */
  readonly practiceLoopStartSeconds: number;
  readonly audioOffsetMs: number;
  readonly beatAtSeconds: (seconds: number) => number;
  readonly idBase: 36 | 62;
  readonly wavResources: Readonly<Record<string, string>>;
  /** AUTO SCRATCH in a manual play: the judge plays the scratch lanes. */
  readonly autoScratch: boolean;
  /** ANY KEY in a manual play: the judge routes each press to the nearest note on any lane. */
  readonly anyKey: boolean;
  readonly endOnFailure: boolean;
  /** The play re-drives a recorded play (`PlayerOptions.replayInputs`). */
  readonly replay: boolean;
  readonly replayRecorder: ReplayRecorder | undefined;
  readonly stateSignals: PlayerStateSignals;
  readonly uiSignals: PlayerUISignalBus;
  readonly inputSignals: PlayerInputSignalBus;
  readonly uiRuntime: PlayerUIRuntime | undefined;
  readonly uiEnabled: boolean;
  /** The state signals while a UI runtime shows them. */
  readonly activeStateSignals: PlayerStateSignals | undefined;
  readonly audioSession: AudioSession | undefined;
  readonly inputRuntime: PlayerInputRuntime | undefined;
  readonly tracer: NoTUIPlaybackEventTracer;
  readonly stateLogger: PlaybackStateLogger;
  readonly publishUIFrame: (seconds: number, beat: number) => void;
  readonly keyBoundBGA?: KeyBoundBGAController;
  readonly bmsonBGA?: BmsonBGAController;
  readonly chartText?: ChartTextController;
  readonly chartOptions: ChartOptionProgram;
  /** The judge supplies HCN display facts from its existing state; no second simulation. */
  readHCNLanes?: (seconds: number) => readonly PlayerHCNLaneState[];
  /** Maps the judge's effects onto audio, the UI buses, the replay and the trace. */
  readonly applyJudgeEffect: JudgeCoreEffectSink;
  /** Ends a judging pass of a manual play: LR2's automatic judge timing steps here (`JudgeEffectHandler`). */
  readonly settleJudgeTiming: () => void;
  /**
   * Queues a realtime sound due at chart second `seconds` to the audio session: at its due time on the output clock when
   * the session schedules ahead (`AudioSession.scheduleEventAt`), otherwise at once (`triggerEvent`).
   */
  readonly queueAudioEvent: (event: BeMusicEvent, seconds: number) => void;
  /** The chart's volume changes (`#97` / `#98`), queued against the audio write head. */
  readonly volumeChanges: RealtimeAudioCursor<TimedChartSound>;
  /** The chart's background sounds, queued against the audio write head. */
  readonly backgroundAudio: RealtimeAudioCursor<TimedChartSound>;
  /** LRX chain notes a press queued (`chain-audio.ts`), fired against the play clock. */
  readonly chainSounds: ChainSoundQueue;
  /** What the play clock runs on: the audio session's output clock, or the engine scheduler's. */
  readonly clockSource: PlaybackClockSource;
  /** The play clock, from the moment the chart starts (after the lead-in). */
  clock: PlaybackClock | undefined;
  /** The seek generation: one more for every seek applied (`play-seek.ts`); a play that sought records no replay. */
  seekGeneration: number;
  /** The last seek went past a reversal the play ends at (`ChartInPlay.reversalEndSeconds`): it ends on the next tick. */
  endsAtReversal: boolean;
  /** How often the lanes changed hands between the player and AUTO (`play-takeover.ts`); such a play records no replay. */
  autoTakeovers: number;
  /** Puts the score, the gauge and the combos back to the play's start, in place (a seek rebuilds from there). */
  readonly resetScore: () => void;
  /** The 2P player of a two-player play (`battleMode: 'TWO-PLAYER'`); the session's own score is the 1P player's. */
  readonly secondPlayer?: SecondPlayer;
}

/** The UI runtime's label for the mode. */
function uiModeLabel(strategy: JudgeStrategy, autoScratch: boolean): CreatePlayerUIRuntimeContext['mode'] {
  if (strategy.mode === 'auto') return 'AUTO';
  return autoScratch ? 'AUTO SCRATCH' : 'MANUAL';
}

function reportPlaybackPrepared(options: PlayerOptions, facts: Parameters<typeof emitPlayerLog>[3]): void {
  reportLoadProgress(options, 1, 'Ready');
  options.onLoadComplete?.();
  emitPlayerLog(options, 'info', 'playback.prepared', facts);
}

/**
 * When the play ends: `totalSeconds`, or with `#CONDITIONAL` blocks as the branches taken so far have it. The host's end
 * can follow the branches too (its last sound, as the browser player's audio tail).
 */
function resolveSessionEndSeconds(
  options: PlayerOptions,
  conditional: ConditionalPlay | undefined,
  totalSeconds: number,
  hostEndSeconds: number | undefined,
): number {
  if (options.practice) return conditional?.endSeconds ?? totalSeconds;
  if (conditional?.playEndSeconds === undefined) return totalSeconds;
  return Math.max(conditional.playEndSeconds(hostEndSeconds !== undefined), hostEndSeconds ?? 0);
}

/** Sets a play up: resolves its chart, builds its judging setup and starts its runtimes (not the play itself). */
export async function createPlaySession(
  json: BeMusicJSON,
  callerOptions: PlayerOptions,
  strategy: JudgeStrategy,
): Promise<PlaySession> {
  // The run changes its own copy (LR2's automatic judge timing, a chart's ADDMINE), never the caller's.
  const options = { ...callerOptions };
  const { mode } = strategy;
  if (options.practice !== undefined) assertPracticeOptions(options);
  throwIfAborted(options.signal);
  const writeOutput = resolveOutputWriter(options);
  const chart = await prepareSessionChart(json, options, mode);
  const { resolvedJSON, playbackChart, chartInPlay, startChart, chartPlay, chartOptions, beatAtSeconds } = chart;
  const { chartStartSeconds, startAtSeconds, practiceLoopStartSeconds, reversalAnchor } = chart;
  const chartPlayOptions = chartPlay.program;
  const chartJudge = resolveChartJudgeOption(chartPlayOptions);
  const scratchSides = resolveAutoScratchSides(options);
  const autoScratch = mode === 'manual' && (scratchSides.p1 || scratchSides.p2);
  const anyKey = mode === 'manual' && options.anyKey === true;
  const playerSpeed = options.speed ?? 1;
  const replay = options.replayInputs !== undefined;
  const chartBaseSpeed = chartPlayOptions.options.baseSpeed ?? 1;
  const speed = playerSpeed * chartBaseSpeed;
  // Constant for the whole play and read on every tick and judgment: hoisted out of the hot paths.
  const idBase = resolveIdBase(resolvedJSON);
  const wavResources = resolvedJSON.resources.wav;

  const rulesetInput = {
    resolvedJSON,
    playbackChart,
    options,
    replay,
    autoScratch,
    chartInPlay,
    chartJudge,
  };
  const sessionRuleset = resolveSessionRuleset(rulesetInput);
  const { ruleset, twoPlayer, endOnFailure } = sessionRuleset;
  const { score, summary, resetScore, secondPlayer } = createSessionScores(rulesetInput, sessionRuleset, chart);
  const replayRecorder = createSessionReplayRecorder({
    json,
    chart,
    options,
    mode,
    ruleset: sessionRuleset,
    secondPlayer,
    autoScratch: mode === 'manual' ? scratchSides : { p1: false, p2: false },
    anyKey,
    playerSpeed,
    replay,
  });

  const { highSpeed, stateSignals, uiSignals, inputSignals, playEndSeconds } = createSessionSignals(
    options,
    chart,
    summary,
  );
  const { laneBindings, laneDisplayMode, inputTokenToChannels } = playbackChart;
  const { uiRuntime, totalSeconds, uiEnabled, activeStateSignals, audioSession } =
    await initializePlaybackRuntimeResources({
      resolvedJSON,
      resolvedChart: startChart,
      options,
      mode: uiModeLabel(strategy, autoScratch),
      laneDisplayMode,
      laneBindings,
      speed,
      // The BAD gate as a single width, for the host's judge-window readout.
      judgeWindowMs: mode === 'auto' ? 0 : judgeWindowLateReachUs(ruleset.windows.note) / 1000,
      highSpeed,
      randomPatternSummary: chart.randomPatternSummary,
      stateSignals,
      uiSignals,
      totalSeconds: playEndSeconds,
      fixedEnd: playbackChart.fixedEnd === true,
      audioMode: mode,
    });

  const inputRuntime = options.createInputRuntime?.({ mode, inputSignals, inputTokenToChannels });
  const { tracer, stateLogger } = createSessionTraces(uiEnabled, startChart, writeOutput, options, summary, idBase);

  throwIfAborted(options.signal);
  const audioBackendLabel = resolveAudioBackendLabel(options, audioSession);
  const activeAudioEstimator = await createSessionActiveAudioEstimator(strategy, startChart, options);
  reportPlaybackPrepared(options, { mode, uiEnabled, audioEnabled: audioSession !== undefined, totalSeconds });
  const tempoClock = createTempoClock(speed, chartStartSeconds);
  const clockSource = createAudioPlaybackClockSource(audioSession);
  // `session` is returned below; the frames read its clock and seek generation as they are published.
  let session: PlaySession | undefined;
  const presentation = createChartPresentation(chart, options, mode);
  const { keyBoundBGA, bmsonBGA, chartText } = presentation;
  const publishUIFrame = createSessionFramePublisher({
    current: () => session,
    options,
    chart,
    uiEnabled,
    uiSignals,
    totalSeconds,
    summary,
    ruleset,
    secondPlayer,
    presentation,
    audioSession,
    audioBackendLabel,
    activeAudioEstimator,
    tempoClock,
    clockSource,
  });
  const audio = createSessionRealtimeAudio({
    current: () => session,
    audioSession,
    uiEnabled,
    writeOutput,
    wavResources,
    idBase,
    tempoClock,
    chart,
  });
  const applyJudgeEffect = createJudgeEffectHandler({
    ...presentationInputHandlers(presentation, replay),
    chainSounds: audio.chainSounds,
    judgeTiming: createSessionJudgeTiming(options, mode, twoPlayer, () => session, tempoClock, chartStartSeconds),
    uiEnabled,
    writeOutput,
    wavResources,
    idBase,
    audioSession,
    playbackStateLogger: stateLogger,
    playbackEventTracer: tracer,
    uiSignals,
    activeStateSignals,
    replayRecorder,
    publishUIFrame,
    beatAtSeconds,
  });

  session = {
    options,
    strategy,
    writeOutput,
    resolvedJSON,
    chartInPlay,
    playbackChart,
    randomPatternSummary: chart.randomPatternSummary,
    ruleset,
    score,
    summary,
    get totalSeconds() {
      return resolveSessionEndSeconds(options, chart.conditional, totalSeconds, uiRuntime?.playbackEndSeconds);
    },
    speed,
    chartBaseSpeed,
    highSpeed,
    tempoClock,
    leadInMs: options.leadInMs ?? 1500,
    chartStartSeconds,
    startAtSeconds,
    practiceLoopStartSeconds,
    audioOffsetMs: options.audioOffsetMs ?? 0,
    beatAtSeconds,
    idBase,
    wavResources,
    autoScratch,
    anyKey,
    endOnFailure,
    replay,
    replayRecorder,
    stateSignals,
    uiSignals,
    inputSignals,
    uiRuntime,
    uiEnabled,
    activeStateSignals,
    audioSession,
    inputRuntime,
    tracer,
    stateLogger,
    publishUIFrame,
    ...(keyBoundBGA ? { keyBoundBGA } : {}),
    ...(bmsonBGA ? { bmsonBGA } : {}),
    ...(chartText ? { chartText } : {}),
    chartOptions,
    applyJudgeEffect,
    settleJudgeTiming: () => applyJudgeEffect.settleJudgeTiming(),
    ...audio,
    clockSource,
    clock: undefined,
    seekGeneration: 0,
    endsAtReversal: false,
    autoTakeovers: 0,
    resetScore,
    reversalAnchor,
    ...(chart.conditional !== undefined ? { conditional: chart.conditional } : {}),
    ...(secondPlayer !== undefined ? { secondPlayer } : {}),
  };
  return session;
}

/** The play's state, UI and input buses, and the second its UI runs to (its notes, or the chart text after them). */
function createSessionSignals(
  options: PlayerOptions,
  { playbackChart, chartInPlay, chartOptions, conditional, chartStartSeconds, beatAtSeconds }: SessionChart,
  summary: PlayerSummary,
): {
  highSpeed: number;
  stateSignals: PlayerStateSignals;
  uiSignals: PlayerUISignalBus;
  inputSignals: PlayerInputSignalBus;
  playEndSeconds: number;
} {
  const highSpeed = resolveHighSpeedMultiplier(options.highSpeed);
  const inPlay = listNotesInPlay(playbackChart);
  const playEndSeconds =
    conditional?.playEndSeconds?.() ??
    Math.max(
      playbackChart.totalSeconds,
      resolveTextPlaybackEndSeconds(chartOptions, { fixedEnd: playbackChart.fixedEnd, chartInPlay }, options),
    );
  return {
    highSpeed,
    stateSignals: createPlayerStateSignals(highSpeed),
    uiSignals: createPlayerUISignalBus({
      currentBeat: beatAtSeconds(chartStartSeconds),
      currentSeconds: chartStartSeconds,
      totalSeconds: playEndSeconds,
      summary,
      notes: inPlay.drawNotes,
      landmineNotes: inPlay.mineNotes,
      invisibleNotes: inPlay.invisibleNotes,
    }),
    inputSignals: createPlayerInputSignalBus(),
    playEndSeconds,
  };
}

/** The no-TUI trace and state log: written only when no UI runtime shows the play. */
function createSessionTraces(
  uiEnabled: boolean,
  resolvedChart: ResolvedChart,
  writeOutput: (text: string) => void,
  options: PlayerOptions,
  summary: PlayerSummary,
  idBase: 36 | 62,
): { tracer: NoTUIPlaybackEventTracer; stateLogger: PlaybackStateLogger } {
  if (uiEnabled) return { tracer: createNoopPlaybackEventTracer(), stateLogger: createNoopPlaybackStateLogger() };
  return {
    tracer: createNoTUIPlaybackEventTracer({
      resolved: resolvedChart,
      writeOutput,
      judgeWindowMs: options.judgeWindowMs,
    }),
    stateLogger: createNoTUIPlaybackStateLogger({ writeOutput, summary, base: idBase }),
  };
}

/** The judge's inputs the chart's text, bmson BGA events and key-bound BGA follow (a replay's key-bound BGA reads its recorded inputs). */
function presentationInputHandlers(
  presentation: ReturnType<typeof createChartPresentation>,
  replay: boolean,
): Pick<Parameters<typeof createJudgeEffectHandler>[0], 'onChartTextInput' | 'onBmsonBGAInput' | 'onInput'> {
  const { keyBoundBGA, bmsonBGA, chartText } = presentation;
  return {
    ...(chartText ? { onChartTextInput: (input) => chartText.addInput(input) } : {}),
    ...(bmsonBGA ? { onBmsonBGAInput: (input) => bmsonBGA.addInput(input) } : {}),
    ...(keyBoundBGA && !replay
      ? {
          onInput: (input: { seconds: number; action: 'down' | 'up'; channels: ReadonlySet<string> }) =>
            keyBoundBGA.addInput({ seconds: input.seconds, action: input.action, channels: [...input.channels] }),
        }
      : {}),
  };
}

/** A chart's events and when they are due. */
type PlacedChart = Pick<ResolvedChart, 'source' | 'timing'>;

/** The session as it is once built: the closures below read its clock and seek generation as they run. */
type CurrentSession = () => PlaySession | undefined;

interface SessionFramePublisherInput {
  readonly current: CurrentSession;
  readonly options: PlayerOptions;
  readonly chart: SessionChart;
  readonly uiEnabled: boolean;
  readonly uiSignals: PlayerUISignalBus;
  readonly totalSeconds: number;
  readonly summary: PlayerSummary;
  readonly ruleset: RulesetConfig;
  readonly secondPlayer: SecondPlayer | undefined;
  readonly presentation: ReturnType<typeof createChartPresentation>;
  readonly audioSession: AudioSession | undefined;
  readonly audioBackendLabel: ReturnType<typeof resolveAudioBackendLabel>;
  readonly activeAudioEstimator: Awaited<ReturnType<typeof createSessionActiveAudioEstimator>>;
  readonly tempoClock: TempoClock;
  readonly clockSource: PlaybackClockSource;
}

/** Publishes the play's UI frames: the score, the chart's BGA and text, and the clock the host draws against. */
function createSessionFramePublisher(input: SessionFramePublisherInput): (seconds: number, beat: number) => void {
  const { current, options, chart, summary, audioSession } = input;
  const { playbackChart, chartInPlay, chartOptions } = chart;
  const { keyBoundBGA, bmsonBGA, chartText } = input.presentation;
  const { activeAudioEstimator, tempoClock, clockSource } = input;
  let inPlay = listNotesInPlay(playbackChart);
  const publish = createUIFramePublisher({
    uiEnabled: input.uiEnabled,
    uiSignals: input.uiSignals,
    get totalSeconds() {
      return current()?.totalSeconds ?? input.totalSeconds;
    },
    summary,
    get notes() {
      return inPlay.drawNotes;
    },
    get landmineNotes() {
      return inPlay.mineNotes;
    },
    get invisibleNotes() {
      return inPlay.invisibleNotes;
    },
    audioBackend: input.audioBackendLabel,
    ...(input.secondPlayer !== undefined ? { summary2P: input.secondPlayer.summary } : {}),
    ...(bmsonBGA ? { resolveBmsonBGA: (seconds: number) => bmsonBGA.read(seconds) } : {}),
    ...(Object.keys(chartOptions.initial).length > 0 ||
    chartOptions.cues.length > 0 ||
    playbackChart.conditionalTimeline?.events.some((event) => event.channel === 'A6')
      ? {
          resolveChartOptions: (seconds: number) =>
            resolveChartOptionsAt(chartOptions, Math.round(Math.min(seconds, chartInPlay.freezeSeconds) * 1_000_000)),
        }
      : {}),
    ...(chartText ? { resolveChartText: (seconds: number) => chartText.read(seconds) } : {}),
    resolveHCNLanes: (seconds) => current()?.readHCNLanes?.(seconds),
    ...(keyBoundBGA ? { resolveKeyBoundBGA: (seconds: number) => keyBoundBGA.read(seconds) } : {}),
    resolveJudgedNoteCount: () => countJudgedNotes(summary),
    resolveDebugActiveAudioState: (seconds) => {
      if (options.debugActiveAudio !== true) {
        return {};
      }
      const activeAudioFiles = audioSession?.getActiveAudioFiles?.() ?? [];
      const activeAudioVoiceCount = audioSession?.getActiveAudioVoiceCount?.() ?? 0;
      if (activeAudioEstimator === undefined || activeAudioVoiceCount > 0 || activeAudioFiles.length > 0) {
        return { activeAudioFiles, activeAudioVoiceCount };
      }
      const estimated = activeAudioEstimator.resolve(seconds);
      return {
        activeAudioFiles: estimated?.activeAudioFiles ?? [],
        activeAudioVoiceCount: estimated?.activeAudioVoiceCount ?? 0,
      };
    },
    get reversal() {
      return chartInPlay.reversal;
    },
    reversalAnchor: chart.reversalAnchor,
    resolveClock: (seconds) => {
      const clock = current()?.clock;
      return {
        generation: current()?.seekGeneration ?? 0,
        clock: {
          outputSeconds:
            (clock === undefined ? clockSource.nowMs() : clock.sourceMsAt(tempoClock.clockMsAt(seconds))) / 1000,
          tempo: tempoClock.tempo,
          paused: clock?.isPaused() ?? true,
        },
      };
    },
  });
  const { conditional, conditional2P: second, readBranchChart } = chart;
  const blocks = options.conditionalChart?.prepared?.conditionalBlocks;
  if (conditional === undefined || readBranchChart === undefined) return publish;
  let revision = conditional.revision;
  let secondRevision = second?.revision;
  return (seconds, beat) => {
    if (revision !== conditional.revision || secondRevision !== second?.revision) {
      revision = conditional.revision;
      secondRevision = second?.revision;
      inPlay = listNotesInPlay(playbackChart);
      input.presentation.follow(readBranchChart());
      playbackChart.onConditionalTimeline?.(
        applyBranchScroll(readBranchChart(), playbackChart),
        resolveConditionalBranches(blocks, conditional.selections),
        second && resolveConditionalBranches(blocks, second.selections),
      );
    }
    publish(seconds, beat);
  };
}

/** LR2's automatic judge timing (`judgeTimingAutoAdjust`): what it adjusts, and when it runs. */
function createSessionJudgeTiming(
  options: PlayerOptions,
  mode: 'auto' | 'manual',
  twoPlayer: boolean,
  current: CurrentSession,
  tempoClock: TempoClock,
  chartStartSeconds: number,
): Parameters<typeof createJudgeEffectHandler>[0]['judgeTiming'] {
  return {
    // Manual play only, under any judge rules; LR2 skips its own adjustment in a two-player BATTLE (`battle` 1).
    mode:
      mode !== 'manual' ||
      options.replayInputs !== undefined ||
      (twoPlayer && isLR2JudgeTimingAutoAdjust(options.judgeTimingAutoAdjust))
        ? 'OFF'
        : (options.judgeTimingAutoAdjust ?? 'OFF'),
    currentSeconds: () => {
      const clock = current()?.clock;
      return clock ? tempoClock.chartSecondsAt(clock.nowMs()) : chartStartSeconds;
    },
    get value() {
      return options.judgeTimingMs ?? 0;
    },
    set value(value: number) {
      options.judgeTimingMs = value;
    },
  };
}

interface SessionRealtimeAudioInput {
  readonly current: CurrentSession;
  readonly audioSession: AudioSession | undefined;
  readonly uiEnabled: boolean;
  readonly writeOutput: (text: string) => void;
  readonly wavResources: Readonly<Record<string, string>>;
  readonly idBase: 36 | 62;
  readonly tempoClock: TempoClock;
  readonly chart: Pick<SessionChart, 'volumeEvents' | 'backgroundTriggers' | 'conditional' | 'chartInPlay'>;
}

/** The chart's realtime audio: volume changes, background sounds and LRX chain notes, queued to the audio session. */
function createSessionRealtimeAudio(
  input: SessionRealtimeAudioInput,
): Pick<PlaySession, 'queueAudioEvent' | 'volumeChanges' | 'backgroundAudio' | 'chainSounds'> {
  const { current, audioSession, uiEnabled, writeOutput, wavResources, idBase, tempoClock } = input;
  const chainSounds = createChainSoundQueue((event, seconds) => {
    if (!uiEnabled)
      writePlayableSampleTriggerEventLog(writeOutput, event, seconds, wavResources, 'chain-note', '01', idBase);
    audioSession?.triggerEvent?.(event);
  });
  // Realtime audio goes only to a session that takes it; without one nothing is queued (or traced).
  const queuesAudio = audioSession?.triggerEvent !== undefined;
  // The engine queues these as its write head reaches them; a session that schedules ahead gets each one's due time on
  // its output clock, so it sounds when due rather than on the tick that reached it.
  const queueAudioEvent = (event: BeMusicEvent, seconds: number): void => {
    const clock = current()?.clock;
    if (clock !== undefined && audioSession?.scheduleEventAt !== undefined) {
      audioSession.scheduleEventAt(event, clock.sourceMsAt(tempoClock.clockMsAt(seconds)) / 1000);
      return;
    }
    audioSession?.triggerEvent?.(event);
  };
  const { volumeEvents, backgroundTriggers, conditional, chartInPlay } = input.chart;
  const volumeChanges = createVolumeChangeCursor(
    queuesAudio ? volumeEvents : [],
    conditional,
    chartInPlay,
    (change) => {
      if (!uiEnabled) {
        writeRealtimeVolumeEventLog(writeOutput, change.seconds, change.event);
      }
      queueAudioEvent(change.event, change.seconds);
    },
  );
  const added = new Map(audioSession?.backgroundSounds?.map((sound) => [sound.event, sound]));
  const backgroundAudio = createRealtimeAudioCursor(
    queuesAudio ? withSessionSounds(backgroundTriggers, [...added.values()]) : [],
    (trigger) => {
      // A `#CONDITIONAL` branch sounds only where it is played: the play loop queues these sounds after the judge on such
      // a chart, so a block the tick reaches has taken its branch. In a two-player play they follow the 1P player's.
      if (!firesBeforeTempoReversal(chartInPlay.reversal, trigger.seconds, trigger.channel)) return;
      if (!isConditionalSoundPlayed(conditional, trigger.event, trigger.seconds)) return;
      if (!uiEnabled) {
        const path = added.get(trigger.event)?.path ?? wavResources[trigger.sampleKey];
        writeRealtimeTriggeredEventLog(writeOutput, trigger, path, 'realtime');
      }
      queueAudioEvent(trigger.event, trigger.seconds);
    },
    undefined,
    conditional,
  );
  return { queueAudioEvent, volumeChanges, backgroundAudio, chainSounds };
}

type BackgroundTrigger = Pick<
  SessionChart['backgroundTriggers'][number],
  'event' | 'seconds' | 'channel' | 'sampleKey'
>;

/** The chart's background sounds with the audio session's own (`AudioSession.backgroundSounds`) in time order. */
function withSessionSounds(
  triggers: readonly BackgroundTrigger[],
  sounds: readonly AudioSessionBackgroundSound[],
): readonly BackgroundTrigger[] {
  if (sounds.length === 0) return triggers;
  const added = sounds.map(({ event, seconds }) => ({
    event,
    seconds,
    channel: event.channel,
    sampleKey: event.value,
  }));
  return [...added, ...triggers].sort((left, right) => left.seconds - right.seconds);
}

/** The estimate of the sounds still ringing that `debugActiveAudio` shows, for a strategy that wants one. */
async function createSessionActiveAudioEstimator(
  strategy: JudgeStrategy,
  resolvedChart: ResolvedChart,
  options: PlayerOptions,
): Promise<Awaited<ReturnType<typeof createDebugActiveAudioEstimator>> | undefined> {
  if (!strategy.estimatesActiveAudio) return undefined;
  const estimator = options.debugActiveAudio
    ? await createDebugActiveAudioEstimator(resolvedChart, {
        baseDir: options.audioBaseDir,
        signal: options.signal,
        loadSampleDurations: options.loadAudioSampleDurations,
      })
    : undefined;
  throwIfAborted(options.signal);
  return estimator;
}

/** What the frames show besides the notes and the ordinary BGA, each only when the chart has any. */
interface ChartPresentation {
  readonly keyBoundBGA?: KeyBoundBGAController;
  readonly bmsonBGA?: BmsonBGAController;
  readonly chartText?: ChartTextController;
  /** Puts them on `active`, the chart of the branches in play, after a `#CONDITIONAL` block picked one. */
  readonly follow: (active: ResolvedChart) => void;
}

/** The chart's key-bound BGA, bmson BGA events and chart text. */
function createChartPresentation(
  { playbackChart, chartInPlay }: Pick<SessionChart, 'playbackChart' | 'chartInPlay'>,
  options: PlayerOptions,
  mode: 'auto' | 'manual',
): ChartPresentation {
  const { resolvedChart } = playbackChart;
  const branchEvents = options.conditionalChart?.events ?? [];
  const readKeyBoundCues = ({ source, timing }: PlacedChart) =>
    options.keyBoundBGACues ?? buildKeyBoundBGATimeline(source, timing);
  const readBmsonCues = ({ source, timing }: PlacedChart) =>
    options.bmsonBGACues ?? buildBmsonBGAEventTimeline(source, timing, { includeOrdinaryLayerClears: true });

  const assistedChannels = resolveAutoScratchChannels(
    resolveAutoScratchSides(options),
    playbackChart.laneBindings.filter((lane) => lane.isScratch).map((lane) => lane.channel),
  );
  /** The key presses known ahead: a replay's, and those AUTO makes on the notes in play. */
  const readKeyBoundInputs = () => [
    ...(options.replayInputs ?? []).map((input) => ({
      seconds: input.timeUs / 1e6,
      action: input.action,
      channels: input.channels,
    })),
    ...buildAutoKeyBoundBGAInputs(
      playbackChart.scorableNotes.filter(
        (note) =>
          note.conditionalHidden !== true &&
          note.seconds <= chartInPlay.freezeSeconds &&
          (mode === 'auto' || assistedChannels.has(note.channel)),
      ),
    ),
  ];
  const keyBoundCues = readKeyBoundCues(resolvedChart);
  const keyBoundBGA =
    keyBoundCues.length > 0 || branchEvents.some((event) => event.channel === 'A5')
      ? new KeyBoundBGAController(keyBoundCues, {
          inputs: readKeyBoundInputs(),
          get freezeSeconds() {
            return chartInPlay.freezeSeconds;
          },
        })
      : undefined;
  const bmsonCues = readBmsonCues(resolvedChart);
  const bmsonBGA = bmsonCues.length > 0 ? new BmsonBGAController(bmsonCues, chartInPlay) : undefined;
  const textTimeline = buildChartTextTimeline(resolvedChart.source, resolvedChart.timing);
  const chartText =
    branchEvents.some((event) => event.channel === '99') ||
    options.chartTextStages !== undefined ||
    textTimeline.cues.length ||
    textTimeline.missText !== undefined
      ? new ChartTextController(textTimeline, chartInPlay, options.chartTextStages)
      : undefined;
  return {
    ...(keyBoundBGA ? { keyBoundBGA } : {}),
    ...(bmsonBGA ? { bmsonBGA } : {}),
    ...(chartText ? { chartText } : {}),
    follow: (active) => {
      keyBoundBGA?.replaceChart(readKeyBoundCues(active), readKeyBoundInputs());
      bmsonBGA?.replaceCues(readBmsonCues(active));
      chartText?.replaceTimeline(buildChartTextTimeline(active.source, active.timing));
    },
  };
}

/**
 * PRACTICE is a single play without chart modifiers, under every ruleset (#933): beatoraja applies them only in PLAY /
 * AUTOPLAY.
 */
function assertPracticeOptions(options: Readonly<PlayerOptions>): void {
  if (options.course !== undefined) throw new RangeError('PRACTICE plays a single chart.');
  const modifiers = options.preparedChart?.modifiers ?? resolveChartModifiers(options);
  // The preparation leaves LR2's generators out of a PRACTICE play itself.
  const refused = findChartModifierMismatch(resolvePracticeChartModifiers(modifiers), {
    ...modifiers,
    lr2Mania: undefined,
  });
  if (refused !== undefined) throw new RangeError(`PRACTICE applies no chart modifier (${refused}).`);
}

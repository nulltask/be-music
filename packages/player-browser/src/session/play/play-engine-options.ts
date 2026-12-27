/**
 * The options a play hands the shared engine (`runEngineDriver`) that follow from the scene's state alone: its audio
 * backend, the chart it plays and the judging setup, a replay's recorded one or the player's.
 */

import type { EngineDriverAudioContext, EngineDriverOptions } from '../../runtime/engine-driver.ts';
import type { AudioBusHandle } from '../../runtime/audio-bus.ts';
import { supportsLiveTempoChange } from '../../runtime/play-tempo.ts';
import { resolvePlayedLongNoteOverride } from '@be-music/player-engine/lanes';
import type { PlayEngineContext } from './play-engine.ts';
import { resolvePlayerMineModifier } from './play-options.ts';
import { samplePlaybackRate } from './play-media.ts';
import { followTempoChange } from './play-view-settings.ts';

/** The options `runEngineDriver` forwards to the engine. */
export type SharedEngineOptions = NonNullable<EngineDriverOptions['engineOptions']>;

/**
 * How long a PRACTICE play fades in as it starts, and how long each loop back to its start crossfades: the end of the
 * round fades out under the start of the next (#949).
 */
const PRACTICE_LOOP_CROSSFADE_SECONDS = 0.5;

/** The audio backend the engine's session plays the chart through. */
export function buildEngineAudio(
  ctx: PlayEngineContext,
  audioContext: AudioContext,
  audioBus: AudioBusHandle,
): EngineDriverAudioContext {
  return {
    audioContext,
    audioBus,
    decodedSamples: ctx.decodedSamples,
    wavCmdVolumeMultipliers: ctx.wavCmdVolumeMultipliers,
    bmsonSlicePlayback: ctx.bmsonSlicePlayback,
    synthesizedSamples: ctx.synthesizedSamples,
    synthesizedVoices: ctx.synthesizedVoices,
    // The engine plays through its own session: a stitched NONSTOP chart's stage rates (FIT) and fades go with it.
    ...(ctx.nonstopMixer !== undefined ? { stageMixer: ctx.nonstopMixer } : {}),
    playbackRate: samplePlaybackRate(ctx),
    playbackRateFollowsTempo: supportsLiveTempoChange(ctx.options.tempoPitchMode ?? 'pitch'),
    tempo: ctx.playbackTempo ?? ctx.tempo,
    // A looping PRACTICE play fades in and crossfades back to its start each time round (#949).
    ...(!ctx.options.replay && ctx.options.practiceRange !== undefined
      ? { seekCrossfadeSeconds: PRACTICE_LOOP_CROSSFADE_SECONDS }
      : {}),
    // Read as the engine's session starts, after the play-start gate has measured it.
    getOutputDelaySeconds: () => ctx.outputDelaySeconds,
  };
}

/**
 * The engine options that set the play up: the chart's random draws and `#CONDITIONAL` branches, the start gate and
 * tempo, the judging setup ({@link resolveEngineJudgeOptions}) and the prepared chart ({@link resolveEngineChartOptions}).
 */
export function resolveEngineSetupOptions(ctx: PlayEngineContext): Partial<SharedEngineOptions> {
  return {
    // The draws `resolvedChart` was resolved with; the engine plays that chart as is and names them in its summary.
    ...(ctx.randomDraws !== undefined ? { randomDraws: ctx.randomDraws } : {}),
    // KaleidBeat `#CONDITIONAL` blocks: the branches to choose from, the LAMP they read, and a replay's recorded picks.
    ...(ctx.conditionalChart !== undefined
      ? {
          conditionalChart: ctx.conditionalChart,
          ...resolveConditionalPlayback(ctx.options),
        }
      : {}),
    // Prepare during the skin intro; chart time and audio wait for its PLAY START command.
    leadInMs: 0,
    waitForStart: true,
    // The play tempo: the engine's clock runs `tempo` times as fast and judges in chart time. A change during the
    // play comes back through `onTempoChange`, at the chart second the engine took it.
    speed: ctx.tempo,
    onTempoChange: (change) => followTempoChange(ctx, change),
    ...resolveEngineJudgeOptions(ctx),
    ...resolveEngineChartOptions(ctx),
  };
}

/** The judging setup: a replay's recorded options, a fixed arrangement's, or the player's. */
function resolveEngineJudgeOptions(ctx: PlayEngineContext): Partial<SharedEngineOptions> {
  return {
    // Only the selected side's scratch lanes are assisted by the engine.
    autoScratch: ctx.options.autoScratch1P === true || ctx.options.autoScratch2P === true,
    bottomShiftableGauge: ctx.options.replay?.play.bottomShiftableGauge ?? ctx.options.bottomShiftableGauge,
    gaugeAutoShift:
      ctx.options.replay !== undefined ? ctx.options.replay.play.gaugeAutoShift : ctx.options.gaugeAutoShift,
    judgeAlgorithm: ctx.options.replay?.play.judgeAlgorithm ?? ctx.options.judgeAlgorithm,
    bmsonTotalMode: ctx.options.replay
      ? (ctx.options.replay.play.bmsonTotalMode ?? 'beatoraja')
      : ctx.options.bmsonTotalMode,
    customJudge: ctx.options.replay ? ctx.options.replay.play.customJudge : ctx.options.customJudge,
    lr2Gambol: ctx.options.replay ? ctx.options.replay.play.lr2Gambol : ctx.options.lr2Gambol,
    judgeTimingAutoAdjust: ctx.options.replay === undefined ? (ctx.options.judgeTimingAutoAdjust ?? 'OFF') : 'OFF',
    judgeTimingMs: ctx.options.judgeTimingMs,
    battleMode: ctx.options.replay
      ? (ctx.options.replay.play.battleMode ?? 'OFF')
      : ctx.options.fixedArrangement
        ? (ctx.options.fixedArrangement.play.battleMode ?? 'OFF')
        : ctx.options.battleMode,
    // A PRACTICE play loops its range in place until ESC (#949): the engine goes back to the start where the play would
    // end, and the scene takes it as a seek, keeping its samples, BGA and skin.
    practice:
      ctx.options.replay || ctx.options.practiceRange === undefined
        ? undefined
        : { ...ctx.options.practiceRange, loop: true },
    openingMeasureSeconds: -ctx.chartStartSeconds,
    dBattleScratch: ctx.options.replay
      ? (ctx.options.replay.play.dBattleScratch ?? false)
      : ctx.options.fixedArrangement
        ? (ctx.options.fixedArrangement.play.dBattleScratch ?? false)
        : (ctx.preparedChart?.dBattleScratch ?? ctx.options.dBattleScratch),
    lr2ExtraMode: ctx.options.replay
      ? (ctx.options.replay.play.lr2ExtraMode ?? false)
      : ctx.options.fixedArrangement
        ? (ctx.options.fixedArrangement.play.lr2ExtraMode ?? false)
        : ctx.options.lr2ExtraMode,
    lr2ExtraLevel: ctx.options.replay
      ? (ctx.options.replay.play.lr2ExtraLevel ?? 0)
      : ctx.options.fixedArrangement
        ? (ctx.options.fixedArrangement.play.lr2ExtraLevel ?? 0)
        : ctx.options.lr2ExtraLevel,
    extraNoteDepth: ctx.options.replay
      ? (ctx.options.replay.play.extraNoteDepth ?? 0)
      : ctx.options.fixedArrangement
        ? (ctx.options.fixedArrangement.play.extraNoteDepth ?? 0)
        : ctx.options.extraNoteDepth,
    extraNoteScratch: ctx.options.replay
      ? (ctx.options.replay.play.extraNoteScratch ?? false)
      : ctx.options.fixedArrangement
        ? (ctx.options.fixedArrangement.play.extraNoteScratch ?? false)
        : ctx.options.extraNoteScratch,
    longNoteRate:
      ctx.options.replay?.play.longNoteRate ??
      ctx.options.fixedArrangement?.play.longNoteRate ??
      ctx.options.longNoteRate,
    longNoteModifier:
      ctx.options.replay?.play.longNoteModifier ??
      ctx.options.fixedArrangement?.play.longNoteModifier ??
      ctx.options.longNoteModifier,
    longNoteOverride: resolvePlayedLongNoteOverride(ctx.options),
    scrollSection:
      ctx.options.replay?.play.scrollSection ??
      ctx.options.fixedArrangement?.play.scrollSection ??
      ctx.options.scrollSection,
    scrollRate:
      ctx.options.replay?.play.scrollRate ?? ctx.options.fixedArrangement?.play.scrollRate ?? ctx.options.scrollRate,
    scrollModifier:
      ctx.options.replay?.play.scrollModifier ??
      ctx.options.fixedArrangement?.play.scrollModifier ??
      ctx.options.scrollModifier,
    mineModifier:
      ctx.options.replay?.play.mineModifier ??
      ctx.options.fixedArrangement?.play.mineModifier ??
      ctx.chartPlay?.selection.mineModifier ??
      resolvePlayerMineModifier(ctx.options),
    // The chart's gameplay program (#844): a replay's recorded one, or none for an older replay without it.
    chartPlayOptionProgram: ctx.options.replay
      ? (ctx.options.replay.chart.chartPlayOptions ?? { version: 1 as const, options: {} })
      : ctx.chartPlay?.program,
    autoScratch1P: ctx.options.autoScratch1P === true,
    autoScratch2P: ctx.options.autoScratch2P === true,
    anyKey: ctx.options.replay ? ctx.options.replay.play.anyKey === true : ctx.options.anyKey === true,
  };
}

/** The prepared chart the renderer reads, the gauge, a course, and a stitched NONSTOP chart's stage data. */
function resolveEngineChartOptions(ctx: PlayEngineContext): Partial<SharedEngineOptions> {
  return {
    // Hand the engine the same `PreparedPlaybackChartData` instance the renderer is already pointing at
    // (`this.notes` / `this.mineNotes` / `this.invisibleNotes` are references into this bundle). The
    // engine's `autoPlay` / `manualPlay` use it verbatim instead of running their own
    // `preparePlaybackChartData` pass, so the renderer's parallel arrays and the engine's playable note
    // arrays are guaranteed to be the same instances — no `inferBmsLNTypeWhenMissing` flag to keep in
    // sync, no `laneModeExtension` to forward separately (the bundle already encodes the lane bindings
    // computed under the right extension), no `bms.controlFlow` re-resolve to deduplicate, no
    // `random1P: 'OFF'` truthy-check to fix. Every "view extracted differently than engine" bug is
    // structurally impossible because there is only one extract.
    preparedChart: ctx.preparedChart,
    sevenToNinePattern: ctx.preparedChart?.sevenToNinePattern,
    sevenToNineType: ctx.preparedChart?.sevenToNineType,
    hRandomThresholdBPM: ctx.preparedChart?.sevenToNineThresholdBPM,
    // The gauge is part of the judging setup, not just a skin colour: the engine resolves it against the active
    // ruleset's gauge line-up and runs its curve, so HARD really drains and DEATH really ends the run.
    // `resolveSelectedGauge` prefers the replay's recorded pick, so a played-back log runs its original gauge.
    gauge: ctx.resolveSelectedGauge(),
    ...(ctx.options.replay !== undefined
      ? ctx.options.replay.play.gauge2P !== undefined
        ? { gauge2P: ctx.options.replay.play.gauge2P }
        : {}
      : ctx.options.gauge2P !== undefined
        ? { gauge2P: ctx.options.gauge2P }
        : {}),
    ...(ctx.options.replay === undefined && ctx.options.course !== undefined ? { course: ctx.options.course } : {}),
    keyBoundBGACues: ctx.options.nonstop?.keyBoundBGA,
    bmsonBGACues: ctx.options.nonstop?.bmsonBGA,
    ...(ctx.options.replay
      ? {
          chartOptionProgram: ctx.options.replay.chart.chartOptions ?? { version: 1 as const, initial: {}, cues: [] },
        }
      : {
          chartOptionProgram: ctx.options.nonstop?.chartOptions,
          chartOptionDiagnostics: [
            ...(ctx.options.nonstop?.chartOptionDiagnostics ?? []),
            ...(ctx.chartPlay?.diagnostics ?? []),
          ],
        }),
    chartTextStages: ctx.options.nonstop?.chartText,
    // Each stitched NONSTOP stage's mines explode with its own #WAV00.
    landmineSampleKeys: ctx.options.nonstop?.landmineSampleKeys,
    // A stitched NONSTOP chart's later stages take over the judge rank (a replay restores the recorded changes).
    ...(ctx.options.replay === undefined && ctx.options.nonstop !== undefined
      ? { stageRanks: ctx.options.nonstop.stageRanks }
      : {}),
    ...(ctx.options.replay?.chart.judgeRank.stageRanks !== undefined
      ? {
          stageRanks: ctx.options.replay.chart.judgeRank.stageRanks.map((change) => ({
            ...change,
            seconds: change.timeUs / 1_000_000,
          })),
        }
      : {}),
  };
}

/**
 * The `LAMP` of a play's `#CONDITIONAL` conditions and, for a replay, the branches it took: a replay plays its recorded
 * branches with its recorded LAMP, each player of a two-player play their own; a new play reads the host's.
 */
export function resolveConditionalPlayback(options: Pick<PlayEngineContext['options'], 'conditionalLamp' | 'replay'>): {
  conditionalLamp?: number;
  conditionalSelections?: Array<number | undefined>;
  conditionalSelections2P?: Array<number | undefined>;
} {
  const chart = options.replay?.chart;
  if (chart === undefined)
    return options.conditionalLamp !== undefined ? { conditionalLamp: options.conditionalLamp } : {};
  return {
    ...(chart.conditionalLamp !== undefined ? { conditionalLamp: chart.conditionalLamp } : {}),
    ...(chart.conditionalBlocks !== undefined
      ? { conditionalSelections: chart.conditionalBlocks.map((block) => block.branch) }
      : {}),
    ...(chart.conditionalBlocks?.some((block) => block.secondPlayer !== undefined)
      ? { conditionalSelections2P: chart.conditionalBlocks.map((block) => block.secondPlayer?.branch) }
      : {}),
  };
}

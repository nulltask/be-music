/**
 * The options a play hands the shared engine (`runEngineDriver`) that follow from the scene's state alone: its audio
 * backend, the chart it plays and the judging setup, a replay's recorded one or the player's.
 */

import type { ClearLamp } from '@be-music/player-engine/ruleset';
import type { EngineDriverAudioContext, EngineDriverOptions } from '../../runtime/engine-driver.ts';
import type { AudioBusHandle } from '../../runtime/audio-bus.ts';
import { supportsLiveTempoChange } from '../../runtime/play-tempo.ts';
import { CHART_OPTION_PROGRAM_VERSION, CHART_PLAY_OPTION_PROGRAM_VERSION } from '@be-music/chart-model';
import type { PlayerPlaySettings } from '@be-music/player-engine';
import { resolvePlayedLongNoteOverride } from '@be-music/player-engine/lanes';
import type { ReplayPlay } from '@be-music/player-engine/replay';
import { withoutUndefined, type EveryField } from '@be-music/shared-utils/core';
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
    midiFiles: ctx.midiFiles,
    // The engine plays through its own session: a stitched NONSTOP chart's stage rates (FIT) and fades go with it.
    ...(ctx.nonstopMixer !== undefined ? { stageMixer: ctx.nonstopMixer } : {}),
    playbackRate: samplePlaybackRate(ctx),
    playbackRateFollowsTempo: supportsLiveTempoChange(ctx.options.tempoPitchMode ?? 'pitch'),
    tempo: ctx.playbackTempo,
    // A looping PRACTICE play fades in and crossfades back to its start each time round (#949).
    ...(!ctx.options.replay && ctx.options.practiceRange !== undefined
      ? { seekCrossfadeSeconds: PRACTICE_LOOP_CROSSFADE_SECONDS }
      : {}),
    // Read as the engine's session starts, after the play-start gate has measured it.
    getOutputDelaySeconds: () => ctx.outputDelaySeconds,
  };
}

/**
 * The engine's play settings a browser play decides elsewhere: AUTO or manual is the driver's `mode`; the prepared
 * chart already has the lane mode, the implied long notes, LR2's mania notes and a recorded scroll timeline; the scene
 * seeks by command; and AUTO SCRATCH is set for each side.
 */
type DecidedElsewhere =
  | 'auto'
  | 'inferBmsLNTypeWhenMissing'
  | 'laneModeExtension'
  | 'playVariant'
  | 'lr2Mania'
  | 'scrollModifierTimeline'
  | 'startAtSeconds'
  | 'autoScratch';

/**
 * The play settings a browser play hands the engine. A setting added to `PlayerPlaySettings` does not compile until
 * {@link resolveEnginePlaySettings} names it, with a replay's recorded value in place of the player's, or it is listed
 * in {@link DecidedElsewhere}.
 */
type EnginePlaySettings = Omit<PlayerPlaySettings, DecidedElsewhere>;

/**
 * The engine options that set the play up: the start gate, the judging setup and tempo
 * ({@link resolveEnginePlaySettings}) and the prepared chart ({@link resolveEngineChartOptions}).
 */
export function resolveEngineSetupOptions(ctx: PlayEngineContext): Partial<SharedEngineOptions> {
  return {
    // Prepare during the skin intro; chart time and audio wait for its PLAY START command.
    leadInMs: 0,
    waitForStart: true,
    onTempoChange: (change) => followTempoChange(ctx, change),
    ...resolveEnginePlaySettings(ctx),
    ...resolveEngineChartOptions(ctx),
  };
}

/** The judging setup: a replay's recorded options, a fixed arrangement's, or the player's. */
export function resolveEnginePlaySettings(ctx: PlayEngineContext): EnginePlaySettings {
  const { options } = ctx;
  const replay = options.replay?.play;
  // What a repeated arrangement plays as recorded, as a replay does.
  const recorded = replay ?? options.fixedArrangement?.play;
  // KaleidBeat `#CONDITIONAL` blocks: the branches to choose from, the LAMP they read, and a replay's recorded picks.
  const conditional: ReturnType<typeof resolveConditionalPlayback> =
    ctx.conditionalChart !== undefined ? resolveConditionalPlayback(options) : {};
  return withoutUndefined<EnginePlaySettings>({
    // The draws `resolvedChart` was resolved with; the engine plays that chart as is and names them in its summary.
    randomDraws: ctx.randomDraws,
    conditionalChart: ctx.conditionalChart,
    conditionalLamp: conditional.conditionalLamp,
    conditionalSelections: conditional.conditionalSelections,
    conditionalSelections2P: conditional.conditionalSelections2P,
    // The play tempo: the engine's clock runs `tempo` times as fast and judges in chart time. A change during the
    // play comes back through `onTempoChange`, at the chart second the engine took it.
    speed: ctx.tempo,
    judgeRuleset: replay !== undefined ? replay.rules.ruleset : options.judgeRuleset,
    // A replay ends on failure only when its play did.
    endOnFailure: replay !== undefined ? replay.endOnFailure === true : undefined,
    // Only the selected side's scratch lanes are assisted by the engine.
    autoScratch1P: replay !== undefined ? replay.autoScratch.p1 : options.autoScratch1P === true,
    autoScratch2P: replay !== undefined ? replay.autoScratch.p2 : options.autoScratch2P === true,
    anyKey: replay !== undefined ? replay.anyKey === true : options.anyKey === true,
    // The gauge is part of the judging setup, not just a skin colour: the engine resolves it against the active
    // ruleset's gauge line-up and runs its curve, so HARD really drains and DEATH really ends the run.
    // `resolveSelectedGauge` prefers the replay's recorded pick, so a played-back log runs its original gauge.
    gauge: ctx.resolveSelectedGauge(),
    gauge2P: replay !== undefined ? replay.gauge.p2 : options.gauge2P,
    bottomShiftableGauge: replay !== undefined ? replay.bottomShiftableGauge : options.bottomShiftableGauge,
    gaugeAutoShift: replay !== undefined ? replay.gaugeAutoShift : options.gaugeAutoShift,
    judgeAlgorithm: replay !== undefined ? replay.judgeAlgorithm : options.judgeAlgorithm,
    bmsonTotalMode: replay !== undefined ? (replay.bmsonTotalMode ?? 'beatoraja') : options.bmsonTotalMode,
    customJudge: replay !== undefined ? replay.customJudge : options.customJudge,
    lr2Gambol: replay !== undefined ? replay.lr2Gambol : options.lr2Gambol,
    judgeTimingAutoAdjust: replay === undefined ? (options.judgeTimingAutoAdjust ?? 'OFF') : 'OFF',
    judgeTimingMs: options.judgeTimingMs,
    course: replay !== undefined ? replay.course : options.course,
    // A stitched NONSTOP chart's later stages take over the judge rank (a replay restores the recorded changes).
    stageRanks:
      options.replay !== undefined
        ? options.replay.chart.judgeRank.stageRanks?.map((change) => ({
            ...change,
            seconds: change.timeUs / 1_000_000,
          }))
        : options.nonstop?.stageRanks,
    // A PRACTICE play loops its range in place until ESC (#949): the engine goes back to the start where the play would
    // end, and the scene takes it as a seek, keeping its samples, BGA and skin.
    practice:
      replay !== undefined || options.practiceRange === undefined
        ? undefined
        : { ...options.practiceRange, loop: true },
    openingMeasureSeconds: -ctx.chartStartSeconds,
    ...resolveEngineModifiers(ctx, recorded),
    longNoteOverride: resolvePlayedLongNoteOverride(options),
    sevenToNinePattern: ctx.preparedChart?.sevenToNinePattern,
    sevenToNineType: ctx.preparedChart?.sevenToNineType,
    hRandomThresholdBPM: ctx.preparedChart?.sevenToNineThresholdBPM,
  });
}

/** The engine's settings of the options that change the chart. */
type EngineModifiers = Pick<
  EnginePlaySettings,
  | 'battleMode'
  | 'dBattleScratch'
  | 'lr2ExtraMode'
  | 'lr2ExtraLevel'
  | 'extraNoteDepth'
  | 'extraNoteScratch'
  | 'longNoteModifier'
  | 'longNoteRate'
  | 'scrollModifier'
  | 'scrollSection'
  | 'scrollRate'
  | 'mineModifier'
>;

/** The options that change the chart: a recorded play's, off where it recorded none, else the player's. */
function resolveEngineModifiers(
  { options, preparedChart, chartPlay }: PlayEngineContext,
  recorded: ReplayPlay | undefined,
): EveryField<EngineModifiers> {
  if (recorded !== undefined) {
    const { longNotes, mines, scroll, battle, lr2Extra, extraNotes } = recorded;
    const addition = scroll?.modifier === 'ADD' ? scroll : undefined;
    return {
      battleMode: battle?.mode ?? 'OFF',
      dBattleScratch: battle?.scratch ?? false,
      lr2ExtraMode: lr2Extra !== undefined,
      lr2ExtraLevel: lr2Extra?.level ?? 0,
      extraNoteDepth: extraNotes?.depth ?? 0,
      extraNoteScratch: extraNotes?.scratch ?? false,
      longNoteModifier: longNotes?.modifier ?? 'OFF',
      longNoteRate: longNotes !== undefined && 'rate' in longNotes ? longNotes.rate : undefined,
      scrollModifier: scroll?.modifier ?? 'OFF',
      scrollSection: addition?.section,
      scrollRate: addition?.rate,
      mineModifier: mines?.modifier ?? 'OFF',
    };
  }
  return {
    battleMode: options.battleMode,
    dBattleScratch: preparedChart?.dBattleScratch ?? options.dBattleScratch,
    lr2ExtraMode: options.lr2ExtraMode,
    lr2ExtraLevel: options.lr2ExtraLevel,
    extraNoteDepth: options.extraNoteDepth,
    extraNoteScratch: options.extraNoteScratch,
    longNoteModifier: options.longNoteModifier,
    longNoteRate: options.longNoteRate,
    scrollModifier: options.scrollModifier,
    scrollSection: options.scrollSection,
    scrollRate: options.scrollRate,
    mineModifier: chartPlay?.selection.mineModifier ?? resolvePlayerMineModifier(options),
  };
}

/** The prepared chart the renderer reads, its option programs, and a stitched NONSTOP chart's stage data. */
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
    // The chart's gameplay program (#844): a replay's recorded one, or an empty one when it recorded none.
    chartPlayOptionProgram: ctx.options.replay
      ? (ctx.options.replay.chart.chartPlayOptions ?? { version: CHART_PLAY_OPTION_PROGRAM_VERSION, options: {} })
      : ctx.chartPlay?.program,
    keyBoundBGACues: ctx.options.nonstop?.keyBoundBGA,
    bmsonBGACues: ctx.options.nonstop?.bmsonBGA,
    ...(ctx.options.replay
      ? {
          chartOptionProgram: ctx.options.replay.chart.chartOptions ?? {
            version: CHART_OPTION_PROGRAM_VERSION,
            initial: {},
            cues: [],
          },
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
  };
}

/**
 * The `LAMP` of a play's `#CONDITIONAL` conditions and, for a replay, the branches it took: a replay plays its recorded
 * branches with its recorded LAMP, each player of a two-player play their own; a new play reads the host's.
 */
export function resolveConditionalPlayback(options: Pick<PlayEngineContext['options'], 'conditionalLamp' | 'replay'>): {
  conditionalLamp?: ClearLamp;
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

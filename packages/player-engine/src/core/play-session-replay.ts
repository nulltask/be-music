import type { PlayerChartPlayOptions } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import type { RulesetConfig } from '../ruleset/index.ts';
import { withoutUndefined } from '@be-music/shared-utils/core';
import { createReplayRecorder, type ReplayRecorder, type ReplayRecorderPlaySettings } from '../replay/recorder.ts';
import type { resolveAutoScratchSides } from './auto-scratch.ts';
import type { SessionPlaybackChart } from './chart-in-play.ts';
import type { PlayerOptions } from './engine-types.ts';
import type { SessionChart } from './play-session-chart.ts';
import type { SessionRuleset } from './play-session-ruleset.ts';
import { isSoftLanding } from './scroll-modifier.ts';

/** The replay half of a play session (`play-session.ts`): what the recorder writes down about the play. */

/** The host's own play settings in `PlayerOptions.recordReplay`, without what describes the chart and the recorder. */
type HostPlaySettings = Omit<
  NonNullable<PlayerOptions['recordReplay']>,
  'chartSHA256' | 'chartMD5' | 'recorder' | 'sourceChart' | 'chartPath' | 'includeDeviceNames'
>;

export interface SessionReplayInput {
  /** The chart the engine was handed, before control flow. */
  readonly json: BeMusicJSON;
  readonly chart: SessionChart;
  readonly options: PlayerOptions;
  readonly mode: 'auto' | 'manual';
  readonly ruleset: SessionRuleset;
  readonly autoScratch: boolean;
  readonly scratchSides: ReturnType<typeof resolveAutoScratchSides>;
  readonly anyKey: boolean;
  /** The player's tempo (`PlayerOptions.speed`). */
  readonly playerSpeed: number;
  readonly replay: boolean;
}

/** What {@link replayPlaySettings} reads about the play. */
export interface ReplayPlayFacts {
  readonly options: PlayerOptions;
  readonly mode: 'auto' | 'manual';
  readonly playbackChart: SessionPlaybackChart;
  readonly playerChartPlayOptions: PlayerChartPlayOptions | undefined;
  readonly ruleset: Pick<RulesetConfig, 'rulesetId'>;
  readonly autoScratch: boolean;
  readonly scratchSides: ReturnType<typeof resolveAutoScratchSides>;
  readonly anyKey: boolean;
  readonly endOnFailure: boolean;
  readonly selectedGauge: PlayerOptions['gauge'];
  readonly playerSpeed: number;
  readonly replay: boolean;
}

/** The play's recorder, when the host takes its replay; PRACTICE saves none. */
export function createSessionReplayRecorder(input: SessionReplayInput): ReplayRecorder | undefined {
  const { options, chart } = input;
  if (!options.onReplayRecorded || options.practice !== undefined) return undefined;
  const { ruleset, endOnFailure, selectedGauge } = input.ruleset;
  const { playbackChart, chartInPlay } = chart;
  const { chartSHA256, chartMD5, recorder, sourceChart, chartPath, includeDeviceNames, ...hostPlaySettings } =
    options.recordReplay ?? {};
  return createReplayRecorder({
    json: chart.resolvedJSON,
    chartOptions: chart.chartOptions,
    chartPlayOptions: chart.chartPlay.program,
    // The native result carries the score whenever the ruleset has one of its own (LR2's, plugout's).
    moneyScore: ruleset.moneyScore || ruleset.plugoutScore === true,
    chart: playbackChart,
    chartSHA256,
    chartMD5,
    recorder,
    ...(includeDeviceNames === true ? { includeDeviceNames: true } : {}),
    ...(chartPath !== undefined ? { chartPath } : {}),
    laneModeExtension: options.laneModeExtension,
    // The chart the engine was handed is the source when it resolved the control flow itself.
    sourceChart: sourceChart ?? input.json,
    get dynamicJudgeRankChanges() {
      return chartInPlay.judgeRankChanges;
    },
    ...(options.stageRanks !== undefined ? { stageRanks: options.stageRanks } : {}),
    get reversalSeconds() {
      return chartInPlay.reversal?.seconds;
    },
    ...(chart.conditional !== undefined ? { conditional: chart.conditional } : {}),
    ...(chart.conditional2P !== undefined ? { conditional2P: chart.conditional2P } : {}),
    play: replayPlaySettings(
      {
        ...input,
        playbackChart,
        playerChartPlayOptions: chart.chartPlay.playerOptions,
        ruleset,
        endOnFailure,
        selectedGauge,
      },
      hostPlaySettings,
    ),
  });
}

/**
 * The play settings a replay records: the host's own, and what the engine played. A setting added to the replay does not
 * compile until it is given a value here.
 */
export function replayPlaySettings(input: ReplayPlayFacts, host: HostPlaySettings): ReplayRecorderPlaySettings {
  const { options, mode, playbackChart: chart, scratchSides } = input;
  const hasSideScratch = options.autoScratch1P !== undefined || options.autoScratch2P !== undefined;
  const isScrollAdded = options.scrollModifier === 'ADD';
  const hasSevenToNine = chart.sevenToNinePattern !== undefined;
  const hasBattle = options.battleMode !== undefined || chart.battleMode !== undefined;
  const hasLR2Extra = options.lr2ExtraMode !== undefined || chart.lr2ExtraMode !== undefined;
  const hasExtraNotes =
    options.extraNoteDepth !== undefined ||
    options.extraNoteScratch !== undefined ||
    chart.extraNoteDepth !== undefined;
  const { longNoteModifier, longNoteOverride = 'AUTO' } = options;
  return withoutUndefined<ReplayRecorderPlaySettings>({
    mode,
    autoScratch: input.autoScratch,
    judgeAlgorithm: input.ruleset.rulesetId === 'beatoraja' ? (options.judgeAlgorithm ?? 'combo') : undefined,
    bmsonTotalMode: options.bmsonTotalMode,
    customJudge: options.customJudge && { ...options.customJudge },
    beatorajaRules: options.beatorajaRules,
    lr2Gambol: options.lr2Gambol === 1 || options.lr2Gambol === 2 ? options.lr2Gambol : undefined,
    autoScratch1P: hasSideScratch ? mode === 'manual' && scratchSides.autoScratch1P : undefined,
    autoScratch2P: hasSideScratch ? mode === 'manual' && scratchSides.autoScratch2P : undefined,
    anyKey: input.anyKey ? true : undefined,
    judgeWindowOverrideMs: options.judgeWindowMs,
    judgeRuleset: options.judgeRuleset,
    randomDraws: options.randomDraws,
    course: options.course,
    playerChartPlayOptions: host.playerChartPlayOptions ?? input.playerChartPlayOptions,
    randomLane: host.randomLane,
    dpFlip: host.dpFlip,
    view: host.view,
    native: host.native,
    analogScratch: host.analogScratch,
    options:
      options.judgeTimingMs !== undefined || options.judgeTimingAutoAdjust !== undefined
        ? {
            ...host.options,
            judgeTimingAutoAdjust: options.judgeTimingAutoAdjust ?? 'OFF',
            judgeTimingMs: options.judgeTimingMs ?? 0,
          }
        : host.options,
    openingMeasureSeconds: options.openingMeasureSeconds,
    scrollModifier: options.scrollModifier,
    scrollModifierChanged: options.scrollModifier !== undefined ? (chart.scrollModifierChanged ?? false) : undefined,
    scrollSection: isScrollAdded ? chart.scrollSection : undefined,
    scrollRate: isScrollAdded ? chart.scrollRate : undefined,
    // SOFTLANDING's holds the drawn factors, which a replay plays back instead of drawing again.
    scrollModifierTimeline:
      isScrollAdded || isSoftLanding(options.scrollModifier) ? chart.scrollModifierTimeline : undefined,
    mineModifier: options.mineModifier,
    mineModifierChangeCount: options.mineModifier !== undefined ? (chart.mineModifierChangeCount ?? 0) : undefined,
    sevenToNinePattern: chart.sevenToNinePattern,
    sevenToNineType: hasSevenToNine ? chart.sevenToNineType : undefined,
    sevenToNineThresholdBPM: hasSevenToNine ? chart.sevenToNineThresholdBPM : undefined,
    sevenToNineApplied: hasSevenToNine ? chart.sevenToNineApplied : undefined,
    battleMode: hasBattle ? (chart.battleMode ?? 'OFF') : undefined,
    battleSourceVariant: hasBattle ? (chart.battleSourceVariant ?? chart.resolvedChart.playVariant) : undefined,
    battleTempo: hasBattle ? (chart.battleTempo ?? 1) : undefined,
    battleAssist1P: hasBattle ? (chart.battleAssist1P ?? false) : undefined,
    battleAssist2P: hasBattle ? (chart.battleAssist2P ?? false) : undefined,
    battleChangedObjectCount: hasBattle ? (chart.battleChangedObjectCount ?? 0) : undefined,
    battleDroppedObjectCount: hasBattle ? (chart.battleDroppedObjectCount ?? 0) : undefined,
    dBattleScratch: hasBattle ? chart.dBattleScratch : undefined,
    lr2Mania: chart.lr2Mania,
    lr2ExtraMode: hasLR2Extra ? (chart.lr2ExtraMode ?? false) : undefined,
    lr2ExtraLevel: hasLR2Extra ? (chart.lr2ExtraLevel ?? 0) : undefined,
    lr2ExtraEffectiveLevel: hasLR2Extra ? (chart.lr2ExtraEffectiveLevel ?? 0) : undefined,
    lr2ExtraConvertedObjectCount: hasLR2Extra ? (chart.lr2ExtraConvertedObjectCount ?? 0) : undefined,
    lr2ExtraTempo: hasLR2Extra ? (chart.lr2ExtraTempo ?? 1) : undefined,
    extraNoteDepth: hasExtraNotes ? (chart.extraNoteDepth ?? 0) : undefined,
    extraNoteScratch: hasExtraNotes ? (chart.extraNoteScratch ?? false) : undefined,
    extraNoteChangeCount: hasExtraNotes ? (chart.extraNoteChangeCount ?? 0) : undefined,
    longNoteModifier,
    longNoteRate: longNoteModifier?.startsWith('ADD_') ? (chart.longNoteModifierRate ?? 1) : undefined,
    // The count tells a chart the modifier changed from one it left alone: LEGACY NOTE and LN REMOVE assist only an
    // actual conversion, as the additions do.
    longNoteModifierChangeCount:
      longNoteModifier !== undefined && longNoteModifier !== 'OFF'
        ? (chart.longNoteModifierChangeCount ?? 0)
        : undefined,
    longNoteOverride: longNoteOverride === 'AUTO' ? undefined : longNoteOverride,
    longNoteOverrideChangeCount: longNoteOverride === 'AUTO' ? undefined : (chart.longNoteOverrideChangeCount ?? 0),
    gaugeAutoShift: options.gaugeAutoShift,
    bottomShiftableGauge: options.bottomShiftableGauge,
    endOnFailure: input.endOnFailure ? true : undefined,
    gauge: input.selectedGauge,
    // The tempo a live play ran at (its inputs are in chart time either way). A replay's `speed` only sets how fast it
    // is re-driven, so it records none.
    tempo: input.playerSpeed !== 1 && !input.replay ? input.playerSpeed : undefined,
  });
}

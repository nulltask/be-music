import type { PlayerChartPlayOptions } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import type { RulesetConfig } from '../ruleset/index.ts';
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

/** The play settings a replay records: the host's own, overlaid with what the engine played. */
export function replayPlaySettings(
  input: ReplayPlayFacts,
  hostPlaySettings: HostPlaySettings,
): ReplayRecorderPlaySettings {
  const { options, mode, playbackChart, scratchSides } = input;
  return {
    mode,
    autoScratch: input.autoScratch,
    judgeAlgorithm: input.ruleset.rulesetId === 'beatoraja' ? (options.judgeAlgorithm ?? 'combo') : undefined,
    ...(options.bmsonTotalMode !== undefined ? { bmsonTotalMode: options.bmsonTotalMode } : {}),
    ...(options.customJudge !== undefined ? { customJudge: { ...options.customJudge } } : {}),
    ...(options.lr2Gambol === 1 || options.lr2Gambol === 2 ? { lr2Gambol: options.lr2Gambol } : {}),
    longNoteModifier: options.longNoteModifier,
    ...(options.autoScratch1P !== undefined || options.autoScratch2P !== undefined
      ? {
          autoScratch1P: mode === 'manual' && scratchSides.autoScratch1P,
          autoScratch2P: mode === 'manual' && scratchSides.autoScratch2P,
        }
      : {}),
    ...(input.anyKey ? { anyKey: true } : {}),
    judgeWindowOverrideMs: options.judgeWindowMs,
    judgeRuleset: options.judgeRuleset,
    ...(options.randomDraws !== undefined ? { randomDraws: options.randomDraws } : {}),
    ...(options.course !== undefined ? { course: options.course } : {}),
    ...(input.playerChartPlayOptions !== undefined ? { playerChartPlayOptions: input.playerChartPlayOptions } : {}),
    ...hostPlaySettings,
    ...(options.openingMeasureSeconds !== undefined ? { openingMeasureSeconds: options.openingMeasureSeconds } : {}),
    ...(options.scrollModifier !== undefined
      ? {
          scrollModifier: options.scrollModifier,
          scrollModifierChanged: playbackChart.scrollModifierChanged ?? false,
          ...(options.scrollModifier === 'ADD'
            ? {
                scrollSection: playbackChart.scrollSection,
                scrollRate: playbackChart.scrollRate,
                scrollModifierTimeline: playbackChart.scrollModifierTimeline,
              }
            : {}),
          // SOFTLANDING's drawn factors, which a replay plays back instead of drawing again.
          ...(isSoftLanding(options.scrollModifier)
            ? { scrollModifierTimeline: playbackChart.scrollModifierTimeline }
            : {}),
        }
      : {}),
    ...(options.judgeTimingMs !== undefined || options.judgeTimingAutoAdjust !== undefined
      ? {
          options: {
            ...hostPlaySettings.options,
            judgeTimingAutoAdjust: options.judgeTimingAutoAdjust ?? 'OFF',
            judgeTimingMs: options.judgeTimingMs ?? 0,
          },
        }
      : {}),
    ...(options.mineModifier !== undefined
      ? { mineModifier: options.mineModifier, mineModifierChangeCount: playbackChart.mineModifierChangeCount ?? 0 }
      : {}),
    ...(playbackChart.sevenToNinePattern !== undefined
      ? {
          sevenToNinePattern: playbackChart.sevenToNinePattern,
          sevenToNineType: playbackChart.sevenToNineType,
          sevenToNineThresholdBPM: playbackChart.sevenToNineThresholdBPM,
          sevenToNineApplied: playbackChart.sevenToNineApplied,
        }
      : {}),
    ...(options.battleMode !== undefined || playbackChart.battleMode !== undefined
      ? {
          battleMode: playbackChart.battleMode ?? 'OFF',
          battleSourceVariant: playbackChart.battleSourceVariant ?? playbackChart.resolvedChart.playVariant,
          battleTempo: playbackChart.battleTempo ?? 1,
          battleAssist1P: playbackChart.battleAssist1P ?? false,
          battleAssist2P: playbackChart.battleAssist2P ?? false,
          battleChangedObjectCount: playbackChart.battleChangedObjectCount ?? 0,
          battleDroppedObjectCount: playbackChart.battleDroppedObjectCount ?? 0,
          ...(playbackChart.dBattleScratch !== undefined ? { dBattleScratch: playbackChart.dBattleScratch } : {}),
        }
      : {}),
    ...(playbackChart.lr2Mania !== undefined ? { lr2Mania: playbackChart.lr2Mania } : {}),
    ...(options.lr2ExtraMode !== undefined || playbackChart.lr2ExtraMode !== undefined
      ? {
          lr2ExtraMode: playbackChart.lr2ExtraMode ?? false,
          lr2ExtraLevel: playbackChart.lr2ExtraLevel ?? 0,
          lr2ExtraEffectiveLevel: playbackChart.lr2ExtraEffectiveLevel ?? 0,
          lr2ExtraConvertedObjectCount: playbackChart.lr2ExtraConvertedObjectCount ?? 0,
          lr2ExtraTempo: playbackChart.lr2ExtraTempo ?? 1,
        }
      : {}),
    ...(options.extraNoteDepth !== undefined ||
    options.extraNoteScratch !== undefined ||
    playbackChart.extraNoteDepth !== undefined
      ? {
          extraNoteDepth: playbackChart.extraNoteDepth ?? 0,
          extraNoteScratch: playbackChart.extraNoteScratch ?? false,
          extraNoteChangeCount: playbackChart.extraNoteChangeCount ?? 0,
        }
      : {}),
    ...(options.longNoteModifier?.startsWith('ADD_') ? { longNoteRate: playbackChart.longNoteModifierRate ?? 1 } : {}),
    // The count tells a chart the modifier changed from one it left alone: LEGACY NOTE and LN REMOVE assist only an
    // actual conversion, as the additions do.
    ...(options.longNoteModifier !== undefined && options.longNoteModifier !== 'OFF'
      ? { longNoteModifierChangeCount: playbackChart.longNoteModifierChangeCount ?? 0 }
      : {}),
    ...((options.longNoteOverride ?? 'AUTO') !== 'AUTO'
      ? {
          longNoteOverride: options.longNoteOverride,
          longNoteOverrideChangeCount: playbackChart.longNoteOverrideChangeCount ?? 0,
        }
      : {}),
    gaugeAutoShift: options.gaugeAutoShift,
    ...(options.bottomShiftableGauge !== undefined ? { bottomShiftableGauge: options.bottomShiftableGauge } : {}),
    endOnFailure: input.endOnFailure ? true : undefined,
    gauge: input.selectedGauge,
    // The tempo a live play ran at (its inputs are in chart time either way). A replay's `speed` only sets how fast it
    // is re-driven, so it records none.
    ...(input.playerSpeed !== 1 && !input.replay ? { tempo: input.playerSpeed } : {}),
  };
}

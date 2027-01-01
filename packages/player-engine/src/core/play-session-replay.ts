import type { PlayerChartPlayOptions } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import type { RulesetConfig } from '../ruleset/index.ts';
import { withoutUndefined } from '@be-music/shared-utils/core';
import { createReplayRecorder, type ReplayRecorder, type ReplayRecorderPlaySettings } from '../replay/recorder.ts';
import type { ReplayPlay } from '../replay/format.ts';
import type { AutoScratchSides } from './auto-scratch.ts';
import type { SessionPlaybackChart } from './chart-in-play.ts';
import type { PlayerOptions } from './engine-types.ts';
import type { SessionChart } from './play-session-chart.ts';
import type { SessionRuleset } from './play-session-ruleset.ts';
import type { SecondPlayer } from './two-player.ts';
import { recordScrollTimeline } from './scroll-modifier.ts';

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
  /** The 2P player of a two-player play. */
  readonly secondPlayer?: Pick<SecondPlayer, 'endOnFailure'> | undefined;
  /** The sides AUTO SCRATCH plays; none in an AUTO play. */
  readonly autoScratch: Readonly<AutoScratchSides>;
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
  /** The sides AUTO SCRATCH plays; none in an AUTO play. */
  readonly autoScratch: Readonly<AutoScratchSides>;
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
        // Each player's gauge decides whether it ends their judging, and one can play on where the other does not.
        endOnFailure: endOnFailure || input.secondPlayer?.endOnFailure === true,
        selectedGauge,
      },
      hostPlaySettings,
    ),
  });
}

/**
 * The play settings a replay records: the host's own, and what the engine played. A setting added to the replay does not
 * compile until it is given a value here. An option that was off is left out.
 */
export function replayPlaySettings(input: ReplayPlayFacts, host: HostPlaySettings): ReplayRecorderPlaySettings {
  const { options, mode, playbackChart: chart } = input;
  const { longNoteOverride } = chart.modifiers;
  return withoutUndefined<ReplayRecorderPlaySettings>({
    mode,
    judgeRuleset: options.judgeRuleset,
    autoScratch: { ...input.autoScratch },
    judgeAlgorithm: input.ruleset.rulesetId === 'beatoraja' ? (options.judgeAlgorithm ?? 'combo') : undefined,
    bmsonTotalMode: options.bmsonTotalMode,
    customJudge: options.customJudge && { ...options.customJudge },
    lr2Gambol: options.lr2Gambol === 1 || options.lr2Gambol === 2 ? options.lr2Gambol : undefined,
    anyKey: input.anyKey ? true : undefined,
    judgeWindowOverrideMs: options.judgeWindowMs,
    randomDraws: options.randomDraws,
    course: options.course,
    playerChartPlayOptions: host.playerChartPlayOptions ?? input.playerChartPlayOptions,
    randomLane: host.randomLane,
    dpFlip: host.dpFlip,
    view: host.view,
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
    longNotes: recordedLongNoteModifier(chart),
    longNoteOverride: longNoteOverride === 'AUTO' ? undefined : longNoteOverride,
    mines: recordedMineModifier(chart),
    scroll: recordedScrollModifier(chart),
    battle: recordedBattle(chart),
    sevenToNine: recordedSevenToNine(chart),
    extraNotes: recordedExtraNotes(chart),
    lr2Extra: chart.lr2ExtraMode
      ? { level: chart.modifiers.lr2ExtraLevel, tempo: chart.lr2ExtraTempo ?? 1 }
      : undefined,
    lr2Mania: recordedLR2Mania(chart),
    gaugeAutoShift: options.gaugeAutoShift,
    bottomShiftableGauge: options.bottomShiftableGauge,
    endOnFailure: input.endOnFailure ? true : undefined,
    gauge: input.selectedGauge,
    // The tempo a live play ran at (its inputs are in chart time either way). A replay's `speed` only sets how fast it
    // is re-driven, so it records none.
    tempo: input.playerSpeed !== 1 && !input.replay ? input.playerSpeed : undefined,
  });
}

function recordedLongNoteModifier({ modifiers }: SessionPlaybackChart): ReplayPlay['longNotes'] {
  const { longNoteModifier: modifier, longNoteRate: rate } = modifiers;
  if (modifier === 'OFF') return undefined;
  if (modifier === 'LEGACY' || modifier === 'REMOVE') return { modifier };
  return { modifier, rate };
}

function recordedMineModifier(chart: SessionPlaybackChart): ReplayRecorderPlaySettings['mines'] {
  const { mineModifier: modifier } = chart.modifiers;
  if (modifier === 'OFF') return undefined;
  return modifier === 'REMOVE' ? { modifier, removed: chart.removedMines ?? [] } : { modifier };
}

/** The scroll modifier, with the speeds it drew in chart time: a replay plays them back instead of drawing again. */
function recordedScrollModifier(chart: SessionPlaybackChart): ReplayPlay['scroll'] {
  const { scrollModifier: modifier, scrollSection: section, scrollRate: rate } = chart.modifiers;
  if (modifier === 'OFF') return undefined;
  if (modifier === 'REMOVE') return { modifier, changed: chart.scrollModifierChanged ?? false };
  const timeline = recordScrollTimeline(chart.scrollModifierTimeline ?? [], chart.resolvedChart.timing);
  if (modifier !== 'ADD') return { modifier, timeline };
  return { modifier, section, rate, timeline };
}

function recordedBattle(chart: SessionPlaybackChart): ReplayPlay['battle'] {
  const mode = chart.battleMode ?? 'OFF';
  if (mode === 'OFF') return undefined;
  return {
    mode,
    sourceVariant: chart.battleSourceVariant ?? chart.resolvedChart.playVariant,
    tempo: chart.battleTempo ?? 1,
    assist: { p1: chart.battleAssist1P ?? false, p2: chart.battleAssist2P ?? false },
    ...(chart.dBattleScratch === true ? { scratch: true } : {}),
  };
}

function recordedSevenToNine(chart: SessionPlaybackChart): ReplayPlay['sevenToNine'] {
  const { sevenToNinePattern: pattern, sevenToNineType: type, hRandomThresholdBPM: thresholdBPM } = chart.modifiers;
  if (pattern === 0) return undefined;
  return { pattern, type, thresholdBPM, applied: chart.sevenToNineApplied ?? false };
}

function recordedExtraNotes(chart: SessionPlaybackChart): ReplayRecorderPlaySettings['extraNotes'] {
  const { extraNoteDepth: depth, extraNoteScratch: scratch } = chart.modifiers;
  return depth === 0 ? undefined : { depth, scratch, sounds: chart.extraNoteSounds ?? [] };
}

function recordedLR2Mania({ lr2Mania }: SessionPlaybackChart): ReplayPlay['lr2Mania'] {
  if (lr2Mania === undefined) return undefined;
  const { addNotes, loudness, addLongNotes, addMines, seed } = lr2Mania;
  return { addNotes, loudness, addLongNotes, addMines, seed };
}

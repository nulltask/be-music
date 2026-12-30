import { linkJudgedZones } from './judged-zones.ts';
import { compareLaneSoundNotes, inBeatOrder, orderBySeconds } from './note-order.ts';
import { addConditionalAlternatives, branchChartOptions, type ConditionalChanges } from './conditional-branches.ts';
import { numberAlternates, rankAlternates } from './conditional-shared-objects.ts';
import {
  addLR2LongNotes,
  addLR2Mines,
  addLR2Notes,
  applyLR2Loudness,
  clampLR2ManiaRate,
  createLR2ManiaLocator,
  hasLR2ManiaChart,
  resolveLR2ManiaEndSeconds,
  resolveRecordedLR2ManiaEndSeconds,
  resolveLR2ManiaSides,
  type LR2ManiaChartChanges,
  type LR2ManiaChartRates,
} from './lr2-mania-chart.ts';
import { createBeatorajaLaneRandom, type LaneRandomSource } from '../lane-random-source.ts';
import { getPlayModeLayouts, PLAY_MODE_LAYOUTS, type ChartNotesOption } from '@be-music/chart-model';
import { chartNotesCopies, chartNotesDoubles, copyChartNotes, resolveChartNotesOption } from './chart-notes-options.ts';
import { createDoubledKeyNoteResolver, doubleNanasiChartNotes, type RecordedLongNote } from './nanasi-notes-double.ts';
import { withChartOverrides } from './resolved-chart-overrides.ts';
import { duplicateBattleChart } from './battle-chart.ts';
import {
  applyPracticeRange,
  createPracticeLoopPreviewNotes,
  resolvePracticeLoopShift,
  resolvePracticePlayWindow,
  resolvePracticeRange,
} from './practice.ts';
import { isDuplicatedBattleMode, resolveEffectiveBattleMode } from './battle-mode.ts';
import { isTwoPlayerChart } from './two-player.ts';
import { convertLR2SPToDPChart } from './lr2-sp-to-dp-chart.ts';
import type { EffectiveBattleMode } from './battle-mode.ts';
import { convertLR2ExtraChart } from './lr2-extra-chart.ts';
import type { LR2ExtraLevel } from './lr2-extra-lanes.ts';
import { addExtraNotes, clampExtraNoteDepth, type RecordedObject } from './extra-note-modifier.ts';
import { isLR2AddedMine, prepareMineModifier, type MineModifier, type MinePlacement } from './mine-modifier.ts';
import {
  addScrollChanges,
  addSoftLanding,
  isSoftLanding,
  removeScrollChanges,
  type ScrollModifier,
} from './scroll-modifier.ts';
import { applyLongNoteOverride, type LongNoteOverride } from './long-note-override.ts';
import { addLongNotes, clampLongNoteRate, removeLongNoteTails, type LongNoteModifier } from './long-note-modifier.ts';
import { throwIfAborted } from '@be-music/shared-utils/core';
import {
  buildChartTextTimeline,
  resolveChart,
  resolveLRXPlayEndSeconds,
  type ResolvedChart,
} from '@be-music/chart-model';
import { normalizeChannel, type BeMusicJSON } from '@be-music/chart-source';
import { type GrooveGaugeJudgmentKind } from './groove-gauge.ts';
import {
  GAUGE_JUDGE_BAD,
  GAUGE_JUDGE_EMPTY_POOR,
  GAUGE_JUDGE_GOOD,
  GAUGE_JUDGE_GREAT,
  GAUGE_JUDGE_MISS_POOR,
  GAUGE_JUDGE_PGREAT,
  RulesetGauge,
  type GaugeJudgeIndex,
  type RulesetConfig,
} from '../ruleset/index.ts';
import { type PlayerGaugeSummary, type PlayerUISignalBus } from './ui-signal-bus.ts';
import type { CreatePlayerUIRuntimeContext, PlayerOptions, PlayerSummary, PlayerUIRuntime } from './engine-types.ts';
import {
  toTimedDummyNote,
  toTimedInvisibleNote,
  toTimedPotionNote,
  toTimedPlayableNote,
  type TimedLandmineNote,
  type TimedPlayableNote,
} from '../playable-notes.ts';
import {
  appendFreeZoneInputChannels,
  type ChannelLike,
  createInputTokenToChannelsMap,
  createLaneBindings,
  type LaneKeyOverrides,
  resolveLaneDisplayMode,
  type LaneBinding,
} from './lane-layout.ts';
import { DEFAULT_IMAGE_RESIZE_ALGORITHM } from '../image-resize-algorithm.ts';
import { type PlayerStateSignals } from '../state-signals.ts';
import { DEFAULT_TUI_NOTE_HEIGHT } from './ui-options.ts';

/**
 * Browser-safe default for `audioBaseDir`. Browsers don't have `process.cwd()`, so a bare reference there
 * `ReferenceError`s the moment any web caller leaves `audioBaseDir` undefined. Falls back to `'.'` (the
 * conventional CWD shorthand). The asset-resolution path below then joins `'.'` against the chart-relative
 * resource paths, which yields the same string the browser caller would have passed; the actual asset bytes
 * land via the asset-source closure inside the host (drag-dropped File handles), not via Node fs reads, so the
 * `baseDir` field is essentially a label here.
 */
export function resolveDefaultBaseDir(): string {
  const proc = (globalThis as { process?: { cwd?: () => string } }).process;
  return proc?.cwd?.() ?? '.';
}

export interface PreparedPlaybackChartData {
  scrollModifierApplied?: ScrollModifier;
  scrollSection?: number;
  scrollRate?: number;
  scrollModifierTimeline?: import('@be-music/chart-model').ScrollTimelinePoint[];
  /** Whether the selected modifier actually changed BPM, STOP or SCROLL; separate from the selected option. */
  scrollModifierChanged?: boolean;
  notes: TimedPlayableNote[];
  laneSoundNotes: TimedPlayableNote[];
  landmineNotes: TimedLandmineNote[];
  sevenToNinePattern?: import('./seven-to-nine.ts').SevenToNinePattern;
  sevenToNineType?: import('./seven-to-nine.ts').SevenToNineType;
  sevenToNineThresholdBPM?: number;
  sevenToNineApplied?: boolean;
  battleMode?: EffectiveBattleMode;
  dBattleScratch?: boolean;
  /** beatoraja PRACTICE: the range played and the note counts before `PracticeModifier`. */
  practiceStartSeconds?: number;
  /** Where a PRACTICE play starts: a bar before the range's at least (`resolvePracticePlayWindow`'s first start). */
  practicePlayStartSeconds?: number;
  /** Where a looping PRACTICE play goes back to: the head of the rest bars before the range, or the range itself. */
  practiceLoopStartSeconds?: number;
  practicePreviewShift?: { seconds: number; beats: number };
  practiceEndSeconds?: number;
  practiceSourceNotes?: import('../ruleset/facts.ts').RulesetNoteCounts;
  practiceChangedObjectCount?: number;
  battleSourceVariant?: import('@be-music/chart-model').ChartPlayVariant;
  battleTempo?: number;
  battleAssist1P?: boolean;
  battleAssist2P?: boolean;
  battleChangedObjectCount?: number;
  battleDroppedObjectCount?: number;
  /** The chart's NOTES conversion that took effect (#932), and the objects it added. */
  chartNotes?: ChartNotesOption;
  chartNotesChangedObjectCount?: number;
  /** LR2's mania chart generators as applied: the rates, the seed they drew from and what each changed. */
  lr2Mania?: PreparedLR2Mania;
  lr2ExtraMode?: boolean;
  lr2ExtraLevel?: LR2ExtraLevel;
  lr2ExtraEffectiveLevel?: LR2ExtraLevel;
  lr2ExtraConvertedObjectCount?: number;
  lr2ExtraTempo?: number;
  extraNoteDepth?: number;
  extraNoteScratch?: boolean;
  extraNoteChangeCount?: number;
  /** See `ReplayChart.backgroundNotes`. Absent too in the playback of a replay that does not tell. */
  backgroundNotes?: BackgroundNotes;
  longNoteModifierApplied?: LongNoteModifier;
  longNoteModifierRate?: number;
  longNoteModifierChangeCount?: number;
  /** The Long Note Override the notes were prepared with, and how many notes changed kind. */
  longNoteOverrideApplied?: LongNoteOverride;
  longNoteOverrideChangeCount?: number;
  /** Number of mines actually changed; selection alone does not imply a source assist. */
  mineModifierChangeCount?: number;
  mineModifierApplied?: MineModifier;
  invisibleNotes: TimedPlayableNote[];
  /**
   * KaleidBeat dummy taps and dummy long notes: in `renderNotes` to be drawn, in no list the judge reads. The judge
   * retires each one as it reaches the judgment line. Absent when the chart has none.
   */
  dummyNotes?: TimedPlayableNote[];
  /**
   * What the playfield draws, in beat order: `notes` with the dummy notes and a PRACTICE loop's next round, the mines and
   * the invisible notes. The judge walks `scorableNotes`, `landmineNotes` and `invisibleNotes` in time order. The two
   * orders differ when the branches of a `#CONDITIONAL` block run at other tempos, so a chart with blocks has arrays of
   * its own for the drawn mines and invisible notes.
   */
  renderNotes: TimedPlayableNote[];
  renderLandmineNotes: TimedLandmineNote[];
  renderInvisibleNotes: TimedPlayableNote[];
  totalSeconds: number;
  /**
   * `totalSeconds` is the chart's own end (an LRX chart's, `resolveLRXPlayEndSeconds`): option text, BGA and audio
   * running longer do not extend it.
   */
  fixedEnd?: true;
  laneBindings: LaneBinding[];
  laneDisplayMode: string;
  activeFreeZoneChannels: ReadonlySet<string>;
  scorableNotes: TimedPlayableNote[];
  inputTokenToChannels: ReadonlyMap<string, readonly string[]>;
  /**
   * Duplicate notes that lost their lane and position to a note in `notes` but carry a different keysound (see
   * `extractTimedNotes`). Manual play sounds them as background audio. Omitted means none.
   */
  shadowedNotes?: TimedPlayableNote[];
  /** The resolved chart the notes were prepared from (`resolveChart`): its tempo map, triggers and chart facts. */
  resolvedChart: ResolvedChart;
  /**
   * Refresh host timelines after a branch switch or seek. `branches` holds the branch in play of each `#CONDITIONAL`
   * block, as `resolveConditionalBranches` gives it. In a two-player play it is the 1P player's, whose branches `active`
   * is made of, and `secondPlayerBranches` holds the 2P player's, who plays the notes of their own.
   */
  onConditionalTimeline?: (
    active: ResolvedChart,
    branches: readonly (number | undefined)[],
    secondPlayerBranches?: readonly (number | undefined)[],
  ) => void;
  conditionalTimeline?: BeMusicJSON;
  /**
   * The chart with the objects of every `#CONDITIONAL` branch, before the player's options converted it: present when the
   * play has to settle its notes at each choice (`conditional-settled-notes.ts`).
   */
  conditionalCandidates?: ResolvedChart;
  conditionalTimings?: ReadonlyMap<number, ReadonlyMap<number, ResolvedChart['timing']>>;
  /** The volume and `#EXRANKxx` changes of every `#CONDITIONAL` branch, when the chart has any. */
  conditionalChanges?: ConditionalChanges;
}

export interface InitializedPlayerUIRuntime {
  uiRuntime: PlayerUIRuntime | undefined;
  totalSeconds: number;
  uiEnabled: boolean;
  activeStateSignals: PlayerStateSignals | undefined;
}

export function createInitialPlayerSummary(
  ruleset: RulesetConfig,
  totalNotes: number,
): {
  summary: PlayerSummary;
  applyGaugeJudge: (judge: GrooveGaugeJudgmentKind) => void;
  applyGaugeDelta: (delta: number) => void;
  applyGaugeTick: (judge: GaugeJudgeIndex, rate: number) => void;
  /** Empties the gauge for good (LR2's `HP = 0` on leaving a reversed play with notes outstanding). */
  drainGaugeToZero: () => void;
  /** Puts the summary and the gauge back to the play's start, in place (a seek rebuilds the play from there). */
  reset: () => void;
} {
  let gauge = new RulesetGauge(ruleset.gauge, ruleset.gaugeFallback, ruleset.gaugeBank);
  const gaugeSummary: PlayerGaugeSummary = {
    current: gauge.value,
    max: gauge.spec.max,
    clearThreshold: gauge.spec.border,
    initial: gauge.spec.initial,
    effectiveTotal: ruleset.effectiveTotal,
    cleared: gauge.cleared(),
    // Ruleset-scoped gauge id (`GROOVE` / `NORMAL` / `HARD` / `EX-HARD` / …) so consumers can label the run's
    // clear lamp without inferring from the threshold, which collides between line-ups.
    type: gauge.spec.id,
    ...(ruleset.gaugeSource !== ruleset.rulesetId ? { source: ruleset.gaugeSource } : {}),
    survival: gauge.spec.survival,
    failedMidPlay: gauge.failedMidPlay,
    ...(gauge.values ? { values: gauge.values } : {}),
  };
  const syncGaugeSummary = (): void => {
    if (gauge.values) gaugeSummary.values = gauge.values;
    gaugeSummary.type = gauge.spec.id;
    gaugeSummary.max = gauge.spec.max;
    gaugeSummary.clearThreshold = gauge.spec.border;
    gaugeSummary.initial = gauge.spec.initial;
    gaugeSummary.survival = gauge.spec.survival;
    gaugeSummary.current = gauge.value;
    gaugeSummary.cleared = gauge.cleared();
    gaugeSummary.failedMidPlay = gauge.failedMidPlay;
  };

  const summary: PlayerSummary = {
    total: totalNotes,
    perfect: 0,
    fast: 0,
    slow: 0,
    great: 0,
    good: 0,
    bad: 0,
    poor: 0,
    emptyPoor: 0,
    ...(ruleset.oneMissPerNote === true ? { judgedNotes: 0 } : {}),
    exScore: 0,
    score: 0,
    combo: 0,
    maxCombo: 0,
    gauge: gaugeSummary,
  };

  return {
    summary,
    applyGaugeJudge: (judge: GrooveGaugeJudgmentKind): void => {
      gauge.applyJudge(GROOVE_GAUGE_JUDGE_TO_RULESET_INDEX[judge]);
      syncGaugeSummary();
    },
    applyGaugeDelta: (delta: number): void => {
      // Raw deltas (mine damage) bypass the per-judge table, the guts softening, and the TOTAL modifier — every
      // ruleset specifies mine damage directly as a gauge percentage — but still kill a survival gauge that bottoms out.
      gauge.applyRawDelta(delta);
      syncGaugeSummary();
    },
    applyGaugeTick: (judge: GaugeJudgeIndex, rate: number): void => {
      gauge.applyJudge(judge, rate);
      syncGaugeSummary();
    },
    drainGaugeToZero: (): void => {
      gauge.drainToZero();
      syncGaugeSummary();
    },
    reset: (): void => {
      gauge = new RulesetGauge(ruleset.gauge, ruleset.gaugeFallback, ruleset.gaugeBank);
      syncGaugeSummary();
      delete summary.minePoor;
      if (summary.judgedNotes !== undefined) summary.judgedNotes = 0;
      for (const key of ['perfect', 'fast', 'slow', 'great', 'good', 'bad', 'poor', 'emptyPoor', 'exScore'] as const) {
        summary[key] = 0;
      }
      summary.score = 0;
    },
  };
}

/** Engine judge kinds mapped onto the ruleset gauge tables' beatoraja-ordered indices. */
const GROOVE_GAUGE_JUDGE_TO_RULESET_INDEX: Record<GrooveGaugeJudgmentKind, GaugeJudgeIndex> = {
  PERFECT: GAUGE_JUDGE_PGREAT,
  GREAT: GAUGE_JUDGE_GREAT,
  GOOD: GAUGE_JUDGE_GOOD,
  BAD: GAUGE_JUDGE_BAD,
  POOR: GAUGE_JUDGE_MISS_POOR,
  EMPTY_POOR: GAUGE_JUDGE_EMPTY_POOR,
};

/** What a recorded play's chart holds, by the lane each object had before the lane options. */
export interface RecordedChartObjects {
  /** The notes without a tail. */
  notes: readonly RecordedObject[];
  longNotes: readonly RecordedLongNote[];
  mines: readonly (RecordedObject & Pick<MinePlacement, 'damage' | 'silent'>)[];
  /** Whether the placements hold the replay's `ReplayChart.backgroundNotes`. Those are not among the objects above. */
  tellsBackground?: boolean;
}

/** What the options put at random on the scratch lanes of a battle that plays those in the background. */
export interface BackgroundNotes {
  longNotes: readonly TimedPlayableNote[];
  mines: readonly TimedLandmineNote[];
}

/** The play options {@link preparePlaybackChart} reads. */
type PreparePlaybackChartOptions = Pick<
  PlayerOptions,
  | 'laneModeExtension'
  | 'longNoteModifier'
  | 'battleMode'
  | 'dBattleScratch'
  | 'practice'
  | 'openingMeasureSeconds'
  | 'judgeRuleset'
  | 'autoScratch'
  | 'autoScratch1P'
  | 'autoScratch2P'
  | 'lr2ExtraMode'
  | 'lr2ExtraLevel'
  | 'lr2Mania'
  | 'course'
  | 'speed'
  | 'extraNoteDepth'
  | 'extraNoteScratch'
  | 'longNoteRate'
  | 'longNoteModifierPlacements'
  | 'longNoteOverride'
  | 'mineModifier'
  | 'mineModifierPlacements'
  | 'scrollModifier'
  | 'scrollSection'
  | 'scrollRate'
  | 'scrollModifierTimeline'
  | 'conditionalChart'
> & {
  /**
   * The chart's NOTES conversion (#932), from its gameplay program (a replay's recorded one). It replaces the player's
   * battle conversion when it copies the chart, and is narrowed to what can take effect (`resolveChartNotesOption`).
   */
  chartNotes?: ChartNotesOption;
  /** The player's own lane keys (`LaneModeOptions.laneKeys`). */
  laneKeys?: LaneKeyOverrides;
  /** The side a single-play chart is played on (`LaneModeOptions.playSide`). */
  playSide?: '1P' | '2P';
  /**
   * LR2 two-player BATTLE (`TWO-PLAYER`) with the same lane option on both sides: LR2 copies the arranged 1P lanes to
   * 2P, mines included (OpenLR2 `LR2f.cpp` L27473-L27492), so 2P gets the mines too. With different options LR2
   * copies only the note cells at load time (L26244) and 2P gets none.
   */
  twoPlayerMines?: boolean;
  /**
   * A recorded play's notes and mines, by the lane each had before the lane options. The generators settle by them what
   * neither the seed nor the other recorded options tell.
   */
  recordedObjects?: RecordedChartObjects;
};

/**
 * Prepares a play from a resolved chart (`resolveChart` in `@be-music/chart-model`): fresh mutable note arrays for the engine
 * and the renderer, the lane bindings for the chart's play variant, and the scorable notes (FREE ZONE columns the
 * layout does not bind are left out).
 */
export function preparePlaybackChart(
  resolved: ResolvedChart,
  options: PreparePlaybackChartOptions = {},
  auxiliaryPlaybackEndSeconds = 0,
  random?: () => number,
): PreparedPlaybackChartData {
  const converted = convertPlaybackChart(resolved, options, random);
  const { lr2ExtraMode, lr2Extra, battleSourceVariant, chartNotes, battleMode, battleAssist1P, battleAssist2P } =
    converted;
  const { battle, scrollAddition, softLanding, scrollResult } = converted;
  const { conditionalTimeline, conditionalCandidates, conditionalTimings, conditionalChanges } = converted;
  const placed = placePlaybackNotes(converted, options, random);
  const { notes, mania, longMode, longChanges, mineResult, landmineNotes, dummyNotes, extraResult } = placed;
  const { backgroundNotes } = placed;
  const { invisibleNotes, chartNotesChangedObjectCount, dBattleScratch, duplicateBattle, longNoteOverrideChanges } =
    placed;
  const laid = layOutPlaybackChart(converted, placed, options, auxiliaryPlaybackEndSeconds);
  resolved = laid.chart;
  const { totalSeconds, practiceRange, practice, practiceWindow, loopShift, fixedEnd, laneSoundNotes } = laid;
  const { renderNotes, renderLandmineNotes, renderInvisibleNotes } = laid;
  const { laneBindings, laneDisplayMode, activeFreeZoneChannels, scorableNotes, inputTokenToChannels } = laid;

  return {
    ...(chartNotes !== undefined ? { chartNotes, chartNotesChangedObjectCount } : {}),
    ...(options.battleMode !== undefined
      ? {
          battleMode,
          battleSourceVariant,
          battleTempo: options.speed ?? 1,
          battleAssist1P,
          battleAssist2P,
          battleChangedObjectCount: duplicateBattle?.changedObjectCount ?? battle?.changedObjectCount ?? 0,
          battleDroppedObjectCount: battle?.droppedObjectCount ?? 0,
          ...(battleMode === 'D-BATTLE' ? { dBattleScratch } : {}),
        }
      : {}),
    ...(practiceRange && practice
      ? {
          practicePlayStartSeconds: practiceWindow?.firstStartSeconds ?? 0,
          practiceLoopStartSeconds: practiceWindow?.startSeconds ?? 0,
          practicePreviewShift: loopShift,
          practiceStartSeconds: practiceRange.startMs / 1000,
          practiceEndSeconds: practiceRange.endMs / 1000,
          practiceSourceNotes: practice.sourceNotes,
          practiceChangedObjectCount: practice.changedObjectCount,
        }
      : {}),
    ...(mania !== undefined ? { lr2Mania: { ...mania.rates, seed: mania.seed, changes: mania.changes } } : {}),
    ...(options.lr2ExtraMode !== undefined
      ? {
          lr2ExtraMode,
          lr2ExtraLevel: options.lr2ExtraLevel ?? 0,
          lr2ExtraEffectiveLevel: lr2Extra?.level ?? options.lr2ExtraLevel ?? 0,
          lr2ExtraConvertedObjectCount: lr2Extra?.changes ?? 0,
          lr2ExtraTempo: options.speed ?? 1,
        }
      : {}),
    ...(options.extraNoteDepth !== undefined || options.extraNoteScratch !== undefined
      ? {
          extraNoteDepth: clampExtraNoteDepth(options.extraNoteDepth ?? 0),
          extraNoteScratch: options.extraNoteScratch ?? false,
          extraNoteChangeCount: extraResult.changes,
        }
      : {}),
    ...(backgroundNotes !== undefined ? { backgroundNotes } : {}),
    notes,
    ...(options.longNoteModifier !== undefined
      ? {
          longNoteModifierApplied: longMode,
          longNoteModifierChangeCount: longChanges,
          longNoteModifierRate: clampLongNoteRate(options.longNoteRate ?? 1),
        }
      : {}),
    ...(options.longNoteOverride !== undefined
      ? {
          longNoteOverrideApplied: options.longNoteOverride,
          longNoteOverrideChangeCount: longNoteOverrideChanges,
        }
      : {}),
    laneSoundNotes,
    landmineNotes,
    ...(options.mineModifier !== undefined
      ? { mineModifierChangeCount: mineResult.changes, mineModifierApplied: options.mineModifier }
      : {}),
    invisibleNotes,
    ...(dummyNotes.length > 0 ? { dummyNotes } : {}),
    renderNotes,
    renderLandmineNotes,
    renderInvisibleNotes,
    totalSeconds,
    ...(fixedEnd ? { fixedEnd } : {}),
    laneBindings,
    laneDisplayMode,
    activeFreeZoneChannels,
    scorableNotes,
    inputTokenToChannels,
    shadowedNotes: resolved.shadowedNotes.map(toTimedPlayableNote),
    resolvedChart: resolved,
    ...(conditionalTimeline ? { conditionalTimeline } : {}),
    ...(conditionalCandidates ? { conditionalCandidates } : {}),
    ...(conditionalTimings ? { conditionalTimings } : {}),
    ...(conditionalChanges ? { conditionalChanges } : {}),
    ...(scrollAddition
      ? {
          scrollSection: scrollAddition.section,
          scrollRate: scrollAddition.rate,
          scrollModifierTimeline: scrollAddition.timeline,
        }
      : {}),
    ...(softLanding ? { scrollModifierTimeline: softLanding.timeline } : {}),
    ...(options.scrollModifier !== undefined
      ? { scrollModifierApplied: options.scrollModifier, scrollModifierChanged: scrollResult?.changed ?? false }
      : {}),
  };
}

/**
 * The chart conversions that replace the chart before its notes are prepared: `#CONDITIONAL` branches, LR2's EXTRA
 * mode, the battle conversions and the scroll modifiers.
 */
function convertPlaybackChart(
  resolved: ResolvedChart,
  options: PreparePlaybackChartOptions,
  random: (() => number) | undefined,
) {
  const battleSourceVariant = resolved.playVariant;
  const chartNotes = resolveChartNotesOption(options.chartNotes, {
    playVariant: battleSourceVariant,
    course: options.course !== undefined,
  });
  // A chart that copies itself onto the 2P side decides the double-play chart, in place of the player's conversion.
  const battleMode = chartNotesCopies(chartNotes)
    ? 'OFF'
    : resolveEffectiveBattleMode(
        options.battleMode ?? 'OFF',
        options.judgeRuleset ?? 'lr2',
        battleSourceVariant,
        options.course !== undefined,
        resolved.sourceFormat === 'bms' ? resolved.source.bms.player : undefined,
      );
  // The other branches of `#CONDITIONAL` blocks join the play on the default chart's lane mode; the judge keeps them
  // dormant until their block takes them (`conditional-play.ts`).
  let conditionalTimeline: BeMusicJSON | undefined;
  let conditionalCandidates: ResolvedChart | undefined;
  let conditionalTimings: PreparedPlaybackChartData['conditionalTimings'];
  let conditionalChanges: ConditionalChanges | undefined;
  if (options.conditionalChart !== undefined) {
    const alternatives = addConditionalAlternatives(
      resolved,
      options.conditionalChart,
      branchChartOptions(resolved),
      // The players of a two-player play can take different branches on one clock, so no branch comes timed on its own.
      options.practice !== undefined || options.scrollModifier === 'REMOVE' || isTwoPlayerChart({ battleMode }),
    );
    resolved = alternatives.chart;
    conditionalTimeline = alternatives.carry;
    if (alternatives.settles === true) conditionalCandidates = alternatives.chart;
    conditionalTimings = alternatives.timings;
    conditionalChanges = alternatives.changes;
  }
  const lr2ExtraMode = options.lr2ExtraMode === true && options.course === undefined;
  const lr2Extra = lr2ExtraMode
    ? convertLR2ExtraChart(resolved, { level: options.lr2ExtraLevel ?? 0, tempo: options.speed })
    : undefined;
  resolved = lr2Extra?.chart ?? resolved;
  if (battleMode === 'COUPLE' && (resolved.playVariant === '5' || resolved.playVariant === '7')) {
    const playVariant = resolved.playVariant === '5' ? '10' : '14';
    resolved = withChartOverrides(resolved, { playVariant, layouts: getPlayModeLayouts(playVariant) });
  }
  const battleAssist1P = options.autoScratch1P ?? options.autoScratch ?? false;
  const battleAssist2P = options.autoScratch2P ?? options.autoScratch ?? false;
  const battle =
    battleMode === 'SP-TO-DP'
      ? convertLR2SPToDPChart(resolved, {
          tempo: options.speed,
          assist1P: battleAssist1P,
          assist2P: battleAssist2P,
        })
      : undefined;
  resolved = battle?.chart ?? resolved;
  const scrollAddition =
    options.scrollModifier === 'ADD'
      ? addScrollChanges(resolved, {
          section: options.scrollSection,
          rate: options.scrollRate,
          timeline: options.scrollModifierTimeline,
          random,
        })
      : undefined;
  const softLanding = isSoftLanding(options.scrollModifier)
    ? addSoftLanding(resolved, {
        level: options.scrollModifier === 'SOFTLANDING-1' ? 1 : 2,
        timeline: options.scrollModifierTimeline,
        random,
      })
    : undefined;
  const scrollResult =
    scrollAddition ??
    softLanding ??
    (options.scrollModifier === 'REMOVE' ? removeScrollChanges(resolved, !!conditionalTimeline) : undefined);
  resolved = scrollResult?.chart ?? resolved;
  return {
    chart: resolved,
    lr2ExtraMode,
    lr2Extra,
    battleSourceVariant,
    chartNotes,
    battleMode,
    battleAssist1P,
    battleAssist2P,
    battle,
    scrollAddition,
    softLanding,
    scrollResult,
    conditionalTimeline,
    conditionalCandidates,
    conditionalTimings,
    conditionalChanges,
  };
}

/**
 * The play's notes, mines and invisible notes under the note options: LR2's mania generators, the long-note, mine and
 * extra-note modifiers, the chart's NOTES conversion, the duplicated battle chart and the long-note override.
 */
function placePlaybackNotes(
  converted: ReturnType<typeof convertPlaybackChart>,
  options: PreparePlaybackChartOptions,
  random: (() => number) | undefined,
) {
  let resolved = converted.chart;
  const { lr2ExtraMode, battleSourceVariant, chartNotes, battleMode } = converted;
  const { recordedObjects } = options;
  let playVariant = resolved.playVariant;
  const notes = resolved.notes.map(toTimedPlayableNote);
  // LR2's mania chart generators (#1110-#1113), outside courses and PRACTICE as LR2 skips them in a course. One seeded
  // source feeds all four, so the recorded seed rebuilds the chart.
  const maniaRates = options.lr2Mania;
  const maniaSides =
    hasLR2ManiaChart(maniaRates) && options.course === undefined && options.practice === undefined
      ? resolveLR2ManiaSides(resolved, options.laneModeExtension)
      : [];
  const mania = maniaSides.length > 0 ? startLR2Mania(maniaRates!, random) : undefined;
  if (mania !== undefined) {
    if (mania.rates.addNotes > 0)
      mania.changes.addNotes = addLR2Notes(notes, resolved.mines, maniaSides, mania.rates.addNotes, mania.random);
    if (mania.rates.loudness > 0)
      mania.changes.loudness = applyLR2Loudness(notes, resolved.mines, maniaSides, mania.rates.loudness, mania.random);
  }
  const maniaKeyLanes = new Set(maniaSides.flatMap(({ keys }) => keys));
  const longMode = options.longNoteModifier ?? 'OFF';
  const longChanges =
    longMode === 'ADD_LN' || longMode === 'ADD_CN' || longMode === 'ADD_HCN' || longMode === 'ADD_ALL'
      ? addLongNotes(resolved, notes, longMode, {
          rate: options.longNoteRate,
          random,
          laneModeExtension: options.laneModeExtension,
          placements: options.longNoteModifierPlacements,
          lr2AddLongNotes:
            mania !== undefined && mania.rates.addLongNotes > 0
              ? { rate: mania.rates.addLongNotes, keyLanes: maniaKeyLanes }
              : undefined,
          branchTimings: converted.conditionalTimings,
          conditionalBlocks: options.conditionalChart?.prepared?.conditionalBlocks,
        })
      : removeLongNoteTails(notes, longMode, resolved.lnMode);
  // Invisible 3x/4x objects are not score targets, but they do update the lane's current keysound in manual play.
  // They are always prepared, independently of the debug overlay option, so audio never depends on rendering settings.
  const mineMode = options.mineModifier ?? 'OFF';
  const dBattleScratch = battleMode === 'D-BATTLE' && options.dBattleScratch === true;
  const backgroundScratch = battleMode === 'BATTLE-AS' || (battleMode === 'D-BATTLE' && !dBattleScratch);
  // The long notes and the mines that go to the background with the scratch are not among the notes of a replay.
  const addsLongNotes = longMode !== 'OFF' && longMode !== 'LEGACY' && longMode !== 'REMOVE';
  const unrecordedLanes =
    backgroundScratch && playVariant !== '9' && isDuplicatedBattleMode(battleMode, battleSourceVariant)
      ? new Set(PLAY_MODE_LAYOUTS[playVariant].lanes.filter(({ kind }) => kind !== 'key').map(({ channel }) => channel))
      : undefined;
  const mineResult = prepareMineModifier(resolved, mineMode, {
    notes,
    laneModeExtension: options.laneModeExtension,
    random,
    placements: options.mineModifierPlacements,
    lr2AddMines: (mania?.rates.addMines ?? 0) > 0,
    unrecordedLanes,
  });
  const addsMinesAtRandom = mineMode === 'ADD_RANDOM' || mineMode === 'NANASI_ADD';
  const tellsBackground = recordedObjects === undefined || recordedObjects.tellsBackground === true;
  const backgroundNotes =
    unrecordedLanes !== undefined && (addsLongNotes || addsMinesAtRandom) && tellsBackground
      ? collectBackgroundNotes(notes, addsMinesAtRandom ? mineResult.added : [], unrecordedLanes)
      : undefined;
  const landmineNotes = mineResult.mines;
  // KaleidBeat potions travel with the mines and outlive mine REMOVE; dummy mines leave with the mines, and every
  // potion and dummy leaves in LR2's EXTRA mode, whose chart is rebuilt from the notes, as the mines do.
  const dummySources = lr2ExtraMode ? [] : resolved.dummyNotes;
  const potionNotes = [
    ...(lr2ExtraMode ? [] : resolved.potions),
    ...dummySources.filter((note) => note.kind === 'potion' || (note.kind === 'mine' && mineMode !== 'REMOVE')),
  ].map(toTimedPotionNote);
  if (potionNotes.length > 0) {
    landmineNotes.push(...potionNotes);
    landmineNotes.sort((left, right) => left.seconds - right.seconds);
  }
  const dummyNotes = dummySources.filter((note) => note.kind === 'tap' || note.kind === 'ln').map(toTimedDummyNote);
  if (mania !== undefined) {
    if (mania.rates.addLongNotes > 0)
      mania.changes.addLongNotes = addLR2LongNotes(
        notes,
        landmineNotes,
        maniaSides,
        mania.rates.addLongNotes,
        mania.random,
        resolveRecordedLR2ManiaEndSeconds(resolved, notes, options.longNoteModifierPlacements ?? [], maniaKeyLanes) ??
          resolveLR2ManiaEndSeconds(resolved, notes),
        (seconds) => createLR2ManiaLocator(resolved)(seconds).beat,
      );
    const playStartSeconds = -(options.openingMeasureSeconds ?? 0);
    if (mania.rates.addMines > 0)
      mania.changes.addMines = addLR2Mines(
        notes,
        landmineNotes,
        maniaSides,
        mania.rates.addMines,
        mania.random,
        createLR2ManiaLocator(resolved, playStartSeconds),
        playStartSeconds,
        // REMOVE drops them after this: the replay has none.
        mineMode === 'REMOVE' || recordedObjects === undefined
          ? undefined
          : new Map(
              recordedObjects.mines
                .filter((mine) => isLR2AddedMine(mine, mineMode))
                .map(({ channel, timeUs, damage }) => [`${channel}:${timeUs}`, damage]),
            ),
      );
  }
  const extraResult = addExtraNotes(resolved, notes, landmineNotes, {
    depth: options.extraNoteDepth,
    scratch: options.extraNoteScratch,
    laneModeExtension: options.laneModeExtension,
    recorded: recordedObjects && {
      unrecordedLanes,
      unsure: (addsLongNotes || addsMinesAtRandom) && !tellsBackground,
      notes: recordedObjects.notes,
      resolveCopies: chartNotesDoubles(chartNotes)
        ? createDoubledKeyNoteResolver(
            notes,
            resolved.invisibleNotes.map(toTimedInvisibleNote),
            playVariant,
            recordedObjects.longNotes,
          )
        : undefined,
    },
  });
  resolved = extraResult.chart;
  const invisibleNotes = resolved.invisibleNotes.map(toTimedInvisibleNote);
  // The chart's NOTES conversion, after the note and mine modifiers and before the battle conversion it replaces.
  // nanasigroove copies the chart first and doubles the double-play chart.
  let chartNotesChangedObjectCount = 0;
  if (chartNotesCopies(chartNotes)) {
    const copied = copyChartNotes(resolved, notes, landmineNotes, invisibleNotes);
    resolved = copied.chart;
    chartNotesChangedObjectCount += copied.changedObjectCount;
  }
  if (chartNotesDoubles(chartNotes))
    chartNotesChangedObjectCount += doubleNanasiChartNotes(notes, invisibleNotes, resolved.playVariant);
  const duplicateBattle = isDuplicatedBattleMode(battleMode, battleSourceVariant)
    ? duplicateBattleChart(resolved, notes, landmineNotes, invisibleNotes, {
        // LR2 copies only 1x/3x/5x cells (D-BATTLE, BATTLE); That-Which-Must-Not-Be-Named gives both players one chart.
        duplicateMines: !(
          battleMode === 'D-BATTLE' ||
          (battleMode === 'TWO-PLAYER' && options.judgeRuleset !== 'dx' && options.twoPlayerMines !== true)
        ),
        backgroundScratch,
        backgroundMineSample: battleMode === 'D-BATTLE',
      })
    : undefined;
  resolved = duplicateBattle?.chart ?? resolved;
  playVariant = resolved.playVariant;
  // Last of the note options, over every long note the play judges, whatever added or copied it, and over the notes of
  // every `#CONDITIONAL` branch. The resolved chart keeps its own kinds.
  const longNoteOverrideChanges = applyLongNoteOverride(notes, options.longNoteOverride ?? 'AUTO', resolved.lnMode);
  // The lane options come after this, for the play and for its replay.
  for (const list of [notes, landmineNotes, invisibleNotes]) numberAlternates(list);
  return {
    chart: resolved,
    playVariant,
    notes,
    mania,
    longMode,
    longChanges,
    mineResult,
    backgroundNotes,
    landmineNotes,
    dummyNotes,
    extraResult,
    invisibleNotes,
    chartNotesChangedObjectCount,
    dBattleScratch,
    duplicateBattle,
    longNoteOverrideChanges,
  };
}

/** The long notes the options made of `notes` on `lanes`, and those of `addedMines` there. */
function collectBackgroundNotes(
  notes: readonly TimedPlayableNote[],
  addedMines: readonly TimedLandmineNote[],
  lanes: ReadonlySet<string>,
): BackgroundNotes {
  const longNotes = notes.filter((note) => note.generatedLongNote === true && lanes.has(note.channel));
  // They leave the notes before those are numbered.
  const ranks = longNotes.length > 0 ? rankAlternates(notes) : new Map<TimedPlayableNote, number>();
  for (const note of longNotes) if (ranks.get(note)! > 0) note.alternate = ranks.get(note)!;
  return { longNotes, mines: addedMines.filter((mine) => lanes.has(mine.channel)) };
}

/** The 7-key bindings of a foot pedal chart, with the pedal on its own key and the scratch lane last. */
export function createFootPedalLaneBindings(
  channels: readonly string[],
  pedal: string,
  options: NonNullable<Parameters<typeof createLaneBindings>[1]>,
): LaneBinding[] {
  const pedalKeys = options.laneKeys?.footPedal;
  const laneBindings = createLaneBindings(['16', ...channels.filter((channel) => channel !== pedal)], {
    ...options,
    playVariant: '7',
    playSide: '1P',
    laneKeys: { beat: pedalKeys },
  });
  const assigned = (pedalKeys?.fp ?? options.laneKeys?.beat?.fp)?.filter(Boolean);
  const used = new Set(laneBindings.flatMap((binding) => binding.inputTokens));
  const fallback = ['b', 'a', 'g', 'p', 'u', 'i', 'o'].find((token) => !used.has(token)) ?? 'b';
  const tokens = assigned?.length ? [...assigned] : [fallback];
  laneBindings.push({ channel: pedal, keyLabel: tokens[0]!, inputTokens: tokens, side: '1P', isScratch: false });
  const scratch = laneBindings.findIndex((binding) => binding.channel === '16');
  if (scratch >= 0) laneBindings.push(...laneBindings.splice(scratch, 1));
  return laneBindings;
}

/**
 * Where a chart's text holds its play open until: one chart second to present the final selection, even after the last
 * playable note.
 */
export function resolveChartTextEndSeconds(chart: Pick<ResolvedChart, 'source' | 'timing' | 'reversal'>): number {
  const last = buildChartTextTimeline(chart.source, chart.timing)
    .cues.filter((cue) => cue.seconds <= (chart.reversal?.seconds ?? Infinity))
    .at(-1);
  return last === undefined ? 0 : last.seconds + 1;
}

/** The play's length, its PRACTICE range and the lanes the notes are bound to. */
function layOutPlaybackChart(
  { battleMode, chartNotes }: ReturnType<typeof convertPlaybackChart>,
  placed: ReturnType<typeof placePlaybackNotes>,
  options: PreparePlaybackChartOptions,
  auxiliaryPlaybackEndSeconds: number,
) {
  let resolved = placed.chart;
  const { playVariant, notes, landmineNotes, dummyNotes, invisibleNotes } = placed;
  let totalSeconds = Math.max(
    resolved.lastNoteSeconds,
    auxiliaryPlaybackEndSeconds,
    resolveChartTextEndSeconds(resolved),
  );
  for (const note of notes) totalSeconds = Math.max(totalSeconds, note.endSeconds ?? note.seconds);
  for (const mine of landmineNotes) totalSeconds = Math.max(totalSeconds, mine.seconds);
  // An LRX chart plays for as long as plugout plays it: to its end-of-song note, else 3 s past its last sound note,
  // whatever still sounds or shows then. A note still to be judged keeps the play going (`play-loop.ts`).
  const lrxEndSeconds = resolveLRXPlayEndSeconds(resolved);
  if (lrxEndSeconds !== undefined) totalSeconds = lrxEndSeconds;
  const practiceRange =
    options.practice !== undefined
      ? resolvePracticeRange(
          options.practice,
          Math.floor(Math.max(totalSeconds, resolved.sampleTriggers.at(-1)?.seconds ?? 0) * 1000),
        )
      : undefined;
  const practice = practiceRange
    ? applyPracticeRange(resolved, notes, landmineNotes, practiceRange, options.practice?.carriedLongNotes === true)
    : undefined;
  resolved = practice?.chart ?? resolved;
  // A practice play runs from the head of the bar before its range to the head of the bar after it (#954).
  const practiceWindow =
    practiceRange && options.practice
      ? resolvePracticePlayWindow(
          resolved,
          options.practice,
          practiceRange,
          practice?.carriedFromMs,
          options.openingMeasureSeconds,
        )
      : undefined;
  if (practiceWindow) totalSeconds = practiceWindow.endSeconds;
  const fixedEnd = lrxEndSeconds !== undefined && practiceWindow === undefined;
  const laneSoundNotes = [...notes, ...invisibleNotes].sort(compareLaneSoundNotes);
  // A seamless PRACTICE loop draws the next round's notes past the range's end, so they come down the lane (#949).
  const loopShift =
    practiceWindow && options.practice
      ? resolvePracticeLoopShift(resolved, options.practice, practiceWindow)
      : undefined;
  const playedRenderNotes = loopShift ? [...notes, ...createPracticeLoopPreviewNotes(notes, loopShift)] : notes;
  const renderNotes = inBeatOrder(dummyNotes.length > 0 ? [...playedRenderNotes, ...dummyNotes] : playedRenderNotes);
  const channels = collectUniqueNoteChannels(notes, landmineNotes, invisibleNotes);
  const laneModeOptions = {
    player: resolved.source.bms.player,
    chartExtension: options.laneModeExtension,
    playVariant,
    laneKeys: options.laneKeys,
    playSide: options.playSide,
  };
  const pedal = battleMode === 'OFF' && !chartNotesCopies(chartNotes) ? resolved.footPedalChannel : undefined;
  const laneBindings = pedal
    ? createFootPedalLaneBindings(channels, pedal, laneModeOptions)
    : createLaneBindings(channels, laneModeOptions);
  const inputTokenToChannels = createInputTokenToChannelsMap(laneBindings);
  appendFreeZoneInputChannels(inputTokenToChannels, laneBindings, channels);
  const laneDisplayMode = pedal ? 'FOOTPEDAL' : resolveLaneDisplayMode(channels, laneModeOptions);
  const activeFreeZoneChannels = resolveActiveFreeZoneChannels(channels, laneBindings);
  const scorableNotes = notes.filter((note) => !isActiveFreeZoneChannel(note.channel, activeFreeZoneChannels));
  // A judged FREE ZONE is one note of its scratch lane, and the taps inside it are not judged themselves.
  linkJudgedZones({ notes, scorableNotes, activeFreeZoneChannels });
  // The judge walks its lists by time.
  for (const list of [scorableNotes, landmineNotes, invisibleNotes]) orderBySeconds(list);

  return {
    chart: resolved,
    totalSeconds,
    practiceRange,
    practice,
    practiceWindow,
    loopShift,
    fixedEnd,
    laneSoundNotes,
    renderNotes,
    // The judge puts its own lists in another order when a branch moves the notes (`orderNotesByTime`).
    renderLandmineNotes: inBeatOrder(options.conditionalChart ? [...landmineNotes] : landmineNotes),
    renderInvisibleNotes: inBeatOrder(options.conditionalChart ? [...invisibleNotes] : invisibleNotes),
    laneBindings,
    laneDisplayMode,
    activeFreeZoneChannels,
    scorableNotes,
    inputTokenToChannels,
  };
}

/**
 * Resolves `resolvedJSON` (a chart without control flow) with `resolveChart` and prepares it with
 * {@link preparePlaybackChart}. The play variant is the host-declared one, else the shared `resolveChartPlayVariant`
 * rule over the chart's events and `laneModeExtension`.
 */
export function preparePlaybackChartData(
  resolvedJSON: BeMusicJSON,
  options: Pick<PlayerOptions, 'showInvisibleNotes' | 'laneModeExtension' | 'playVariant'>,
  inferBmsLNTypeWhenMissing: boolean,
  auxiliaryPlaybackEndSeconds: number,
): PreparedPlaybackChartData {
  return preparePlaybackChart(
    resolveChart(resolvedJSON, {
      chartPath: options.laneModeExtension,
      playVariant: options.playVariant,
      inferBmsLNTypeWhenMissing,
    }),
    options,
    auxiliaryPlaybackEndSeconds,
  );
}

export async function initializePlayerUIRuntime({
  options,
  resolvedJSON,
  mode,
  laneDisplayMode,
  laneBindings,
  speed,
  judgeWindowMs,
  highSpeed,
  randomPatternSummary,
  stateSignals,
  uiSignals,
  totalSeconds,
  fixedEnd = false,
  onLoadProgress,
}: {
  options: PlayerOptions;
  resolvedJSON: BeMusicJSON;
  mode: CreatePlayerUIRuntimeContext['mode'];
  laneDisplayMode: string;
  laneBindings: LaneBinding[];
  speed: number;
  judgeWindowMs: number;
  highSpeed: number;
  randomPatternSummary: string | undefined;
  stateSignals: PlayerStateSignals;
  uiSignals: PlayerUISignalBus;
  totalSeconds: number;
  /** `totalSeconds` is the chart's own end, which a longer BGA does not extend. */
  fixedEnd?: boolean;
  onLoadProgress: (ratio: number, message: string, detail?: string) => void;
}): Promise<InitializedPlayerUIRuntime> {
  throwIfAborted(options.signal);
  onLoadProgress(0.18, 'Preparing BGA...');
  const uiRuntime = await options.createUIRuntime?.({
    json: resolvedJSON,
    mode,
    laneDisplayMode,
    laneBindings,
    speed,
    uiFPS: options.uiFPS,
    tuiVisibleNotesLimit: options.tuiVisibleNotesLimit,
    tuiNoteHeight: options.tuiNoteHeight ?? DEFAULT_TUI_NOTE_HEIGHT,
    judgeWindowMs,
    highSpeed,
    imageResizeAlgorithm: options.imageResizeAlgorithm ?? DEFAULT_IMAGE_RESIZE_ALGORITHM,
    videoBGAStreaming: options.videoBGAStreaming,
    keyBoundBGACues: options.keyBoundBGACues,
    bmsonBGACues: options.bmsonBGACues,
    showLaneChannels: Boolean(options.debugActiveAudio),
    randomPatternSummary,
    stateSignals,
    uiSignals,
    baseDir: options.audioBaseDir ?? resolveDefaultBaseDir(),
    loadSignal: options.signal,
    onBGALoadProgress: (progress) => {
      onLoadProgress(0.18 + progress.ratio * 0.12, 'Preparing BGA...', progress.detail);
    },
  });
  throwIfAborted(options.signal);
  const updatedTotalSeconds = fixedEnd ? totalSeconds : Math.max(totalSeconds, uiRuntime?.playbackEndSeconds ?? 0);
  const uiEnabled = Boolean(uiRuntime?.tuiEnabled);

  return {
    uiRuntime,
    totalSeconds: updatedTotalSeconds,
    uiEnabled,
    activeStateSignals: uiEnabled ? stateSignals : undefined,
  };
}

export function collectUniqueNoteChannels(
  notes: readonly ChannelLike[],
  landmineNotes: readonly ChannelLike[],
  invisibleNotes: readonly ChannelLike[],
): string[] {
  const seen = new Set<string>();
  const channels: string[] = [];
  const collect = (channel: string): void => {
    if (!seen.has(channel)) {
      seen.add(channel);
      channels.push(channel);
    }
  };
  for (const note of notes) {
    collect(note.channel);
  }
  for (const landmine of landmineNotes) {
    collect(landmine.channel);
  }
  for (const invisible of invisibleNotes) {
    collect(invisible.channel);
  }
  return channels;
}

export function resolveActiveFreeZoneChannels(
  channels: ReadonlyArray<string>,
  laneBindings: ReadonlyArray<LaneBinding>,
): ReadonlySet<string> {
  const existingChannels = new Set(channels.map((channel) => normalizeChannel(channel)));
  const boundChannels = new Set(laneBindings.map((binding) => normalizeChannel(binding.channel)));
  const activeFreeZoneChannels = new Set<string>();

  if (existingChannels.has('17') && boundChannels.has('16') && !boundChannels.has('17')) {
    activeFreeZoneChannels.add('17');
  }
  if (existingChannels.has('27') && boundChannels.has('26') && !boundChannels.has('27')) {
    activeFreeZoneChannels.add('27');
  }

  return activeFreeZoneChannels;
}

export function isActiveFreeZoneChannel(channel: string, activeFreeZoneChannels: ReadonlySet<string>): boolean {
  return activeFreeZoneChannels.has(normalizeChannel(channel));
}

/** LR2's mania chart generators as a prepared chart applied them. */
export interface PreparedLR2Mania extends Required<LR2ManiaChartRates> {
  /** The seed every draw came from; with the rates it rebuilds the chart. */
  seed: string;
  changes: LR2ManiaChartChanges;
}

/** The generators' clamped rates and their one seeded source: the recorded seed, or a fresh one drawn from `random`. */
function startLR2Mania(
  rates: LR2ManiaChartRates & { seed?: string },
  random: (() => number) | undefined,
): { rates: Required<LR2ManiaChartRates>; seed: string; random: LaneRandomSource; changes: LR2ManiaChartChanges } {
  let seed = rates.seed;
  if (seed === undefined) {
    const draw = random?.();
    if (draw === undefined || !Number.isFinite(draw) || draw < 0 || draw >= 1)
      throw new RangeError("LR2's mania chart options require supplied randomness in [0, 1) or a recorded seed.");
    seed = String(Math.floor(draw * 16_777_216));
  }
  return {
    rates: {
      addNotes: clampLR2ManiaRate(rates.addNotes),
      loudness: clampLR2ManiaRate(rates.loudness),
      addLongNotes: clampLR2ManiaRate(rates.addLongNotes),
      addMines: clampLR2ManiaRate(rates.addMines),
    },
    seed,
    random: createBeatorajaLaneRandom(seed),
    changes: { addNotes: 0, loudness: 0, addLongNotes: 0, addMines: 0 },
  };
}

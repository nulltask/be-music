import { linkJudgedZones } from './judged-zones.ts';
import { compareLaneSoundNotes, inBeatOrder, orderBySeconds } from './note-order.ts';
import { hideDormantBranches } from './notes-in-play.ts';
import { addConditionalAlternatives, branchChartOptions, type ConditionalChanges } from './conditional-branches.ts';
import type { ChangedObject } from './conditional-changed-objects.ts';
import { numberAlternates, rankAlternates } from './conditional-shared-objects.ts';
import { listChartObjects, selectDefaultObjects, type ChartObjects, type ChartWithoutObjects } from './every-branch.ts';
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
import { addExtraNotes, type RecordedObject } from './extra-note-modifier.ts';
import { isLR2AddedMine, prepareMineModifier, type MinePlacement } from './mine-modifier.ts';
import { addScrollChanges, addSoftLanding, isSoftLanding, removeScrollChanges } from './scroll-modifier.ts';
import { applyLongNoteOverride } from './long-note-override.ts';
import { addLongNotes, removeLongNoteTails } from './long-note-modifier.ts';
import { throwIfAborted } from '@be-music/shared-utils/core';
import {
  buildChartTextTimeline,
  resolveChart,
  resolveLRXPlayEndSeconds,
  type ResolvedChart,
} from '@be-music/chart-model';
import { normalizeChannel, type BeMusicJSON } from '@be-music/chart-source';
import { type PlayerUISignalBus } from './ui-signal-bus.ts';
import type { CreatePlayerUIRuntimeContext, PlayerOptions, PlayerUIRuntime } from './engine-types.ts';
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
import { resolveChartModifiers, type ChartModifiers, type PickedChartModifiers } from './chart-modifiers.ts';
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
  /**
   * The options that change the chart, as this chart was prepared with them. The engine plays and records these, so a host
   * that prepares the chart does not name them again. What came of them is in the fields next to it: `battleMode` and
   * `lr2ExtraMode` are what took effect, and a course or the chart itself can turn a picked one off.
   */
  modifiers: ChartModifiers;
  scrollModifierTimeline?: import('@be-music/chart-model').ScrollTimelinePoint[];
  /** Whether the selected modifier actually changed BPM, STOP or SCROLL; separate from the selected option. */
  scrollModifierChanged?: boolean;
  notes: TimedPlayableNote[];
  laneSoundNotes: TimedPlayableNote[];
  landmineNotes: TimedLandmineNote[];
  /** Whether 7 TO 9 converted the chart. Absent until `applySevenToNine` has run, which comes after the lane options. */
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
  /** The judged notes of the whole chart, before the range was cut: PRACTICE's TOTAL scales against their count. */
  practiceSourceNotes?: readonly TimedPlayableNote[];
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
  lr2ExtraEffectiveLevel?: LR2ExtraLevel;
  lr2ExtraConvertedObjectCount?: number;
  lr2ExtraTempo?: number;
  /** The background sounds EXTRA NOTE made notes of, in every branch of the chart. */
  extraNoteSounds?: readonly ChangedObject[];
  /** See `ReplayChart.backgroundNotes`. Absent too in the playback of a replay that does not tell. */
  backgroundNotes?: BackgroundNotes;
  longNoteModifierChangeCount?: number;
  /** How many notes the Long Note Override changed the kind of. */
  longNoteOverrideChangeCount?: number;
  /** The mines REMOVE took out, in every branch of the chart; selection alone does not imply a source assist. */
  removedMines?: readonly ChangedObject[];
  invisibleNotes: TimedPlayableNote[];
  /**
   * KaleidBeat dummy taps and dummy long notes: in `renderNotes` to be drawn, in no list the judge reads. The judge
   * retires each one as it reaches the judgment line. Absent when the chart has none.
   */
  dummyNotes?: TimedPlayableNote[];
  /** The notes of the active FREE ZONE columns that no judge reads: `notes` has them too, to be drawn. */
  freeZoneNotes: TimedPlayableNote[];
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
  /**
   * The resolved chart the notes were prepared from (`resolveChart`), without its objects: its tempo map, timelines and
   * chart facts. The objects are in {@link defaultChart} and {@link everyBranch}, which say what branches theirs are of.
   */
  resolvedChart: ChartWithoutObjects;
  /**
   * The chart of the `#DEFAULT` branches, objects included: what the play starts on and is counted by. For a chart
   * without `#CONDITIONAL` blocks, the chart.
   */
  defaultChart: ResolvedChart;
  /**
   * The objects of every `#CONDITIONAL` branch, the ones the play never takes among them. For whoever loads what the play
   * can come to sound; what is in play is `listNotesInPlay`'s and the `active` chart of {@link onConditionalTimeline}.
   */
  everyBranch: ChartObjects;
  /**
   * Refresh host timelines, and the notes in play (`listNotesInPlay`), after a branch switch or seek. `branches` holds
   * the branch in play of each `#CONDITIONAL` block, as `resolveConditionalBranches` gives it. In a two-player play it is
   * the 1P player's, whose branches `active` is made of, and `secondPlayerBranches` holds the 2P player's, who plays the
   * notes of their own.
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
export type PreparePlaybackChartOptions = Pick<
  PlayerOptions,
  | 'laneModeExtension'
  | 'practice'
  | 'openingMeasureSeconds'
  | 'judgeRuleset'
  | 'autoScratch'
  | 'autoScratch1P'
  | 'autoScratch2P'
  | 'course'
  | 'speed'
  | 'longNoteModifierPlacements'
  | 'mineModifierPlacements'
  | 'scrollModifierTimeline'
  | 'conditionalChart'
> &
  PickedChartModifiers & {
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
  const modifiers = resolveChartModifiers(options);
  const converted = convertPlaybackChart(resolved, options, modifiers, random);
  const { lr2ExtraMode, lr2Extra, battleSourceVariant, chartNotes, battleMode, battleAssist1P, battleAssist2P } =
    converted;
  const { battle, scrollAddition, softLanding, scrollResult } = converted;
  const { conditionalTimeline, conditionalCandidates, conditionalTimings, conditionalChanges } = converted;
  const placed = placePlaybackNotes(converted, options, modifiers, random);
  const { notes, mania, longChanges, removedMines, landmineNotes, dummyNotes, extraResult } = placed;
  const { backgroundNotes } = placed;
  const { invisibleNotes, chartNotesChangedObjectCount, dBattleScratch, duplicateBattle, longNoteOverrideChanges } =
    placed;
  const laid = layOutPlaybackChart(converted, placed, options, auxiliaryPlaybackEndSeconds);
  resolved = laid.chart;
  const defaultChart = selectDefaultObjects(resolved, options.conditionalChart?.prepared?.conditionalBlocks);
  const { totalSeconds, practiceRange, practice, practiceWindow, loopShift, fixedEnd, laneSoundNotes } = laid;
  const { renderNotes, renderLandmineNotes, renderInvisibleNotes } = laid;
  const { laneBindings, laneDisplayMode, activeFreeZoneChannels, scorableNotes, freeZoneNotes, inputTokenToChannels } =
    laid;

  return {
    modifiers,
    ...(chartNotes !== undefined ? { chartNotes, chartNotesChangedObjectCount } : {}),
    battleMode,
    battleSourceVariant,
    battleTempo: options.speed ?? 1,
    battleAssist1P,
    battleAssist2P,
    battleChangedObjectCount: duplicateBattle?.changedObjectCount ?? battle?.changedObjectCount ?? 0,
    battleDroppedObjectCount: battle?.droppedObjectCount ?? 0,
    ...(battleMode === 'D-BATTLE' ? { dBattleScratch } : {}),
    ...(practiceRange && practice
      ? {
          practicePlayStartSeconds: practiceWindow?.firstStartSeconds ?? 0,
          practiceLoopStartSeconds: practiceWindow?.startSeconds ?? 0,
          practicePreviewShift: loopShift,
          practiceStartSeconds: practiceRange.startMs / 1000,
          practiceEndSeconds: practiceRange.endMs / 1000,
          practiceSourceNotes: laid.practiceSourceNotes,
          practiceChangedObjectCount: practice.changedObjectCount,
        }
      : {}),
    ...(mania !== undefined ? { lr2Mania: { ...mania.rates, seed: mania.seed, changes: mania.changes } } : {}),
    lr2ExtraMode,
    lr2ExtraEffectiveLevel: lr2Extra?.level ?? modifiers.lr2ExtraLevel,
    lr2ExtraConvertedObjectCount: lr2Extra?.changes ?? 0,
    lr2ExtraTempo: options.speed ?? 1,
    extraNoteSounds: extraResult.converted,
    ...(backgroundNotes !== undefined ? { backgroundNotes } : {}),
    notes,
    longNoteModifierChangeCount: longChanges,
    longNoteOverrideChangeCount: longNoteOverrideChanges,
    laneSoundNotes,
    landmineNotes,
    removedMines,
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
    freeZoneNotes,
    inputTokenToChannels,
    shadowedNotes: resolved.shadowedNotes.map(toTimedPlayableNote),
    resolvedChart: defaultChart,
    defaultChart,
    everyBranch: listChartObjects(resolved),
    ...(conditionalTimeline ? { conditionalTimeline } : {}),
    ...(conditionalCandidates ? { conditionalCandidates } : {}),
    ...(conditionalTimings ? { conditionalTimings } : {}),
    ...(conditionalChanges ? { conditionalChanges } : {}),
    ...(scrollAddition ? { scrollModifierTimeline: scrollAddition.timeline } : {}),
    ...(softLanding ? { scrollModifierTimeline: softLanding.timeline } : {}),
    scrollModifierChanged: scrollResult?.changed ?? false,
  };
}

/**
 * The chart conversions that replace the chart before its notes are prepared: `#CONDITIONAL` branches, LR2's EXTRA
 * mode, the battle conversions and the scroll modifiers.
 */
function convertPlaybackChart(
  resolved: ResolvedChart,
  options: PreparePlaybackChartOptions,
  modifiers: ChartModifiers,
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
        modifiers.battleMode,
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
      options.practice !== undefined || modifiers.scrollModifier === 'REMOVE' || isTwoPlayerChart({ battleMode }),
    );
    resolved = alternatives.chart;
    conditionalTimeline = alternatives.carry;
    if (alternatives.settles === true) conditionalCandidates = alternatives.chart;
    conditionalTimings = alternatives.timings;
    conditionalChanges = alternatives.changes;
  }
  const lr2ExtraMode = modifiers.lr2ExtraMode && options.course === undefined;
  const lr2Extra = lr2ExtraMode
    ? convertLR2ExtraChart(resolved, { level: modifiers.lr2ExtraLevel, tempo: options.speed })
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
    modifiers.scrollModifier === 'ADD'
      ? addScrollChanges(resolved, {
          section: modifiers.scrollSection,
          rate: modifiers.scrollRate,
          timeline: options.scrollModifierTimeline,
          random,
        })
      : undefined;
  const softLanding = isSoftLanding(modifiers.scrollModifier)
    ? addSoftLanding(resolved, {
        level: modifiers.scrollModifier === 'SOFTLANDING-1' ? 1 : 2,
        timeline: options.scrollModifierTimeline,
        random,
      })
    : undefined;
  const scrollResult =
    scrollAddition ??
    softLanding ??
    (modifiers.scrollModifier === 'REMOVE' ? removeScrollChanges(resolved, !!conditionalTimeline) : undefined);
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
  modifiers: ChartModifiers,
  random: (() => number) | undefined,
) {
  let resolved = converted.chart;
  const { lr2ExtraMode, battleSourceVariant, chartNotes, battleMode } = converted;
  const { recordedObjects } = options;
  let playVariant = resolved.playVariant;
  const notes = resolved.notes.map(toTimedPlayableNote);
  // LR2's mania chart generators (#1110-#1113), outside courses and PRACTICE as LR2 skips them in a course. One seeded
  // source feeds all four, so the recorded seed rebuilds the chart.
  const maniaRates = modifiers.lr2Mania;
  const maniaSides =
    hasLR2ManiaChart(maniaRates) && options.course === undefined && options.practice === undefined
      ? resolveLR2ManiaSides(resolved, options.laneModeExtension)
      : [];
  const mania = maniaSides.length > 0 ? startLR2Mania(maniaRates, random) : undefined;
  if (mania !== undefined) {
    if (mania.rates.addNotes > 0)
      mania.changes.addNotes = addLR2Notes(notes, resolved.mines, maniaSides, mania.rates.addNotes, mania.random);
    if (mania.rates.loudness > 0)
      mania.changes.loudness = applyLR2Loudness(notes, resolved.mines, maniaSides, mania.rates.loudness, mania.random);
  }
  const maniaKeyLanes = new Set(maniaSides.flatMap(({ keys }) => keys));
  const longMode = modifiers.longNoteModifier;
  const longChanges =
    longMode === 'ADD_LN' || longMode === 'ADD_CN' || longMode === 'ADD_HCN' || longMode === 'ADD_ALL'
      ? addLongNotes(resolved, notes, longMode, {
          rate: modifiers.longNoteRate,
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
  const mineMode = modifiers.mineModifier;
  const dBattleScratch = battleMode === 'D-BATTLE' && modifiers.dBattleScratch;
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
    depth: modifiers.extraNoteDepth,
    scratch: modifiers.extraNoteScratch,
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
  const longNoteOverrideChanges = applyLongNoteOverride(notes, modifiers.longNoteOverride, resolved.lnMode);
  // The lane options come after this, for the play and for its replay.
  for (const list of [notes, landmineNotes, invisibleNotes]) numberAlternates(list);
  return {
    chart: resolved,
    playVariant,
    notes,
    mania,
    longChanges,
    removedMines: mineMode === 'REMOVE' ? converted.chart.mines : [],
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

/** Binds the lanes of a chart's notes, and lists the notes a play judges on them. */
function bindJudgedNotes(
  {
    notes,
    landmineNotes,
    invisibleNotes,
  }: Pick<ReturnType<typeof placePlaybackNotes>, 'notes' | 'landmineNotes' | 'invisibleNotes'>,
  bindLanes: (channels: string[]) => LaneBinding[],
) {
  const channels = collectUniqueNoteChannels(notes, landmineNotes, invisibleNotes);
  const laneBindings = bindLanes(channels);
  const activeFreeZoneChannels = resolveActiveFreeZoneChannels(channels, laneBindings);
  const scorableNotes = notes.filter((note) => !isActiveFreeZoneChannel(note.channel, activeFreeZoneChannels));
  // A judged FREE ZONE is one note of its scratch lane, and the taps inside it are not judged themselves.
  linkJudgedZones({ notes, scorableNotes, activeFreeZoneChannels });
  return { channels, laneBindings, activeFreeZoneChannels, scorableNotes };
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
  const laneModeOptions = {
    player: resolved.source.bms.player,
    chartExtension: options.laneModeExtension,
    playVariant,
    laneKeys: options.laneKeys,
    playSide: options.playSide,
  };
  const pedal = battleMode === 'OFF' && !chartNotesCopies(chartNotes) ? resolved.footPedalChannel : undefined;
  const bindLanes = (channels: string[]): LaneBinding[] =>
    pedal
      ? createFootPedalLaneBindings(channels, pedal, laneModeOptions)
      : createLaneBindings(channels, laneModeOptions);
  const conditionalBlocks = options.conditionalChart?.prepared?.conditionalBlocks;
  // First of all: which taps a judged FREE ZONE holds depends on it.
  hideDormantBranches(conditionalBlocks, { notes, landmineNotes, invisibleNotes, dummyNotes });
  // Listed on the whole chart as a play of it does, before PRACTICE takes the notes outside its range out.
  const practiceSourceNotes = options.practice ? bindJudgedNotes(placed, bindLanes).scorableNotes : undefined;
  // Without an `END TIME` the range reaches the end of the longest branch, so the one taken keeps its notes. The play
  // itself ends with the branches it takes (`createSessionPlayEnd`).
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
  const { channels, laneBindings, activeFreeZoneChannels, scorableNotes } = bindJudgedNotes(placed, bindLanes);
  const inputTokenToChannels = createInputTokenToChannelsMap(laneBindings);
  appendFreeZoneInputChannels(inputTokenToChannels, laneBindings, channels);
  const laneDisplayMode = pedal ? 'FOOTPEDAL' : resolveLaneDisplayMode(channels, laneModeOptions);
  const zoneColumns = new Set(scorableNotes.map(({ zone }) => zone?.column));
  const freeZoneNotes = notes.filter(
    (note) => isActiveFreeZoneChannel(note.channel, activeFreeZoneChannels) && !zoneColumns.has(note),
  );
  // The judge walks its lists by time.
  for (const list of [scorableNotes, landmineNotes, invisibleNotes]) orderBySeconds(list);

  return {
    chart: resolved,
    totalSeconds,
    practiceRange,
    practice,
    practiceSourceNotes,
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
    freeZoneNotes,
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

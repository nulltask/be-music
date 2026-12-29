import { chartDeclaredOptions } from '../../chart/chart-declared-options.ts';
import type { WebAudioSessionSlicePlayback } from '../../runtime/web-audio-session.ts';
import type { PlayJudgeSideState } from './play-presentation.ts';
import {
  buildChartOptionTimeline,
  compileChartPlayOptions,
  isLegacyChartPlayOptionProgram,
  type BGAOpacityTimelines,
  type ChartOptionDiagnostic,
  type ChartPlayOptionProgram,
  type PlayerChartPlayOptions,
} from '@be-music/chart-model';
/**
 * Chart preparation for a play (`PlaySession`), whichever family draws it: resolves the chart's `#RANDOM` / `#SWITCH`
 * control flow, prepares the notes the engine judges and the view draws (one shared `PreparedPlaybackChartData`),
 * applies the lane options (DP FLIP, RANDOM / MIRROR / S-RANDOM) or a replay's recorded arrangement, and
 * resets the play's state for the new chart.
 *
 * `prepareChart` reads and writes the play's state through {@link PlayChartContext}; the play session passes itself.
 */

import { isDuplicatedBattleChoice, isRandomModeChoice, normalizeFloatingLaneCover } from '@be-music/player-scene-model';
import type { PlaySide } from '@be-music/player-scene-model';
import {
  resolveChartLongNoteMode,
  resolvePoorBGAMode,
  buildBGAOpacityTimelines,
  buildKeyBoundBGATimeline,
  getPlayModeLayouts,
  isInvisibleNoteChannel,
  isLandmineChannel,
  resolveChart,
  resolveChartPlayVariant,
  resolveChartReferenceBPM,
  type RandomDraws,
  type ResolvedChart,
  type TimedSampleTrigger,
  type TimingResolver,
  type ChartPlayVariant,
  createBeatAtSecondsResolverFromTimingResolver,
} from '@be-music/chart-model';
import type { BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';
import {
  applyChartPlayOptions,
  preparePlaybackChart,
  resolveChartNotesPlayVariant,
  resolveOpeningMeasureSeconds,
  resolvePlayChart,
  type ChartPlaySelection,
  type PreparedPlaybackChartData,
} from '@be-music/player-engine';
import {
  hasNativeLongNotes,
  resolveChartPlayProgram,
  resolveReplayArrangedNotes,
  type BeMusicReplay,
  type ReplayNote,
} from '@be-music/player-engine/replay';
import { resolvePlayedLongNoteOverride } from '@be-music/player-engine/lanes';
import {
  applySevenToNine,
  arrangeChartLanes,
  isPlayableInputChannel,
  parseLaneRandomSeed,
  resolvePlayVariantLaneChannels,
} from '@be-music/player-engine/lanes';
import {
  createScrollDistanceMapper,
  createLR2ConstantScrollMapper,
  resolveConditionalBranches,
  type ScrollDistanceMapperLike,
  type TimedLandmineNote,
  type TimedPlayableNote,
} from '@be-music/player-engine/display';
import type { PlayerGaugeSummary } from '@be-music/player-engine/signals';
import { resolveOptionSource, type GaugePick } from '@be-music/player-engine/ruleset';
import { collectChartVolumeMultipliers } from '../../chart/play-audio.ts';
import { resolvePoorBGAFallbackKey } from '../../chart/play-bga.ts';
import { selectNotesInPlay } from './notes-in-play.ts';
import { applyReplayArrangement } from '../../chart/replay-arrangement.ts';
import {
  chartVideoFileCue,
  splitNonstopBGATimeline,
  toBrowserBGATimeline,
  type BGACue,
  type NonstopStageBGATimeline,
} from '../../chart/bga-timeline.ts';
import { resolvePlayTempoRange, type PlayTempoRange } from './tempo-range.ts';
import { resolvePlayerMineModifier, type PlaySessionOptions } from './play-options.ts';
import type { LongNoteTracker } from './long-note-tracker.ts';
import { changesScrollRate, collectResolvedLaneTimelineBeats } from '../../chart/note-draw-window.ts';
import { createPlaceholderGaugeState } from './placeholder-gauge.ts';
import {
  createHiSpeedState,
  createPlayState,
  gaugePercent,
  laneCoversFromPlayOptions,
  reducePlayState,
  resolveConstantVisibility,
  resolveHSFixMultiplier,
  resolveLibraryChartPlayVariant,
  SHUTTER_DEFAULT,
  type DisplayedScore,
  type HiSpeedTransition,
  type LaneCoverState,
  type LibraryChart,
  type PlayState,
} from '@be-music/player-scene-model';
import { resolveLaneSides } from '../../chart/lane-sides.ts';
import { collectBPMGuideEvents, type BPMGuideEvent } from '../../chart/bpm-guide.ts';
import { createEmptyDisplayedScore, type SecondPlayerState } from './play-state.ts';
import { isSilentJudgeTimingPlay } from './play-media.ts';
import { applyUndefinedLongNoteMode } from '@be-music/player-engine/course';
import { collectTriggerVoicePlayback } from '../../runtime/play-tempo.ts';

/** Whether a battle mode copies one SP chart onto both sides (each copy keeps a 2P source channel). */
const isDuplicatedBattle = (mode: string): boolean =>
  isDuplicatedBattleChoice(mode as Parameters<typeof isDuplicatedBattleChoice>[0]);

/** The play state {@link prepareChart} resets and fills for a new chart: the play session's fields of these names. */

export interface PlayChartContext {
  readonly options: Readonly<
    Pick<
      PlaySessionOptions,
      | 'visualConstant'
      | 'judgeTimingAutoAdjust'
      | 'hsFix'
      | 'classicHiSpeed'
      | 'floatingHiSpeed'
      | 'fixedDisplayArea'
      | 'normalHiSpeedLevel'
      | 'preResolved'
      | 'conditionalLamp'
      | 'hiSpeedLocked'
      | 'hiSpeedMax'
      | 'hiddenSudden1P'
      | 'hiddenSudden2P'
      | 'lift1P'
      | 'lift2P'
      | 'liftOn1P'
      | 'liftOn2P'
      | 'shutter'
      | 'laneCover'
      | 'coverStart'
      | 'replay'
      | 'fixedArrangement'
      | 'chartSHA256'
      | 'chartMD5'
      | 'dpFlip'
      | 'randomSeed1P'
      | 'randomSeed2P'
      | 'randomFixedLane1P'
      | 'randomFixedLane2P'
      | 'lr2RandomScratch1P'
      | 'lr2RandomScratch2P'
      | 'hRandomThresholdBPM'
      | 'random1P'
      | 'random2P'
      | 'course'
      | 'nonstop'
      | 'judgeRuleset'
      | 'longNoteModifier'
      | 'longNoteRate'
      | 'longNoteOverride'
      | 'sevenToNinePattern'
      | 'sevenToNineType'
      | 'battleMode'
      | 'dBattleScratch'
      | 'practiceRange'
      | 'openingMeasure'
      | 'mRan1P'
      | 'mRan2P'
      | 'longNoteMode'
      | 'lr2ExtraMode'
      | 'lr2ExtraLevel'
      | 'lr2Mania'
      | 'tempo'
      | 'extraNoteDepth'
      | 'extraNoteScratch'
      | 'laneKeys'
      | 'playSide'
      | 'scrollSection'
      | 'scrollRate'
      | 'scrollModifier'
      | 'mineModifier'
      | 'crazyAddMine'
      | 'crazyJudge'
      | 'crazyHellJudge'
      | 'crazyNotes'
      | 'autoScratch1P'
      | 'autoScratch2P'
    >
  >;
  chart: LibraryChart | undefined;
  resolvedChart: BeMusicJSON | undefined;
  resolvedPlayChart: ResolvedChart | undefined;
  /** The chart on the path its `#CONDITIONAL` blocks have picked so far. */
  activePlayChart: ResolvedChart | undefined;
  /** In a two-player play, the events of {@link conditionalChart} the 2P player's branches leave in play. */
  secondPlayerEvents?: readonly BeMusicEvent[] | undefined;
  randomDraws: RandomDraws | undefined;
  /** The chart with every KaleidBeat `#CONDITIONAL` branch, when it has blocks the play takes (`resolvePlayChart`). */
  conditionalChart?: BeMusicJSON | undefined;
  randomSeeds?: { p1?: string; p2?: string };
  /**
   * The chart's own gameplay options (#844, #932): the program the play runs and records (a replay's recorded one, else
   * the compiled one narrowed to what takes effect), the lane / mine selection after the chart's choices replaced the
   * player's, and the declarations that lost their effect here (a NOTES COPY in a course).
   */
  chartPlay:
    | {
        program: ChartPlayOptionProgram | undefined;
        /** The options of {@link program} the player added (#1243), which the replay records apart from the chart's. */
        player: PlayerChartPlayOptions;
        selection: ChartPlaySelection;
        diagnostics: readonly ChartOptionDiagnostic[];
      }
    | undefined;
  /**
   * The chart second the play starts at: 0, or below 0 for a play that starts one measure before a chart whose first
   * note stands at its very start.
   */
  chartStartSeconds: number;
  beatAtSeconds: ((seconds: number) => number) | undefined;
  scrollMapper: ScrollDistanceMapperLike | undefined;
  laneTimelineBeats: Float64Array;
  preparedChart: PreparedPlaybackChartData | undefined;
  notes: TimedPlayableNote[];
  drawNotes: TimedPlayableNote[];
  mineNotes: TimedLandmineNote[];
  invisibleNotes: TimedPlayableNote[];
  maxLongNoteBeatSpan: number;
  chartDurationSeconds: number;
  laneChannels: string[];
  chartPlayVariant: ChartPlayVariant;
  footPedalChannel: string | undefined;
  battleSourceVariant: ChartPlayVariant | undefined;
  playSide: PlaySide | undefined;
  touchTokenByChannel: Map<string, string> | undefined;
  wavCmdVolumeMultipliers: Map<string, number>;
  bmsonSlicePlayback: Map<BeMusicEvent, WebAudioSessionSlicePlayback> | undefined;
  autoSampleTriggers: TimedSampleTrigger[];
  score: DisplayedScore;
  playState: PlayState;
  secondPlayer: SecondPlayerState | undefined;
  readonly scrollHiSpeed: HiSpeedTransition;
  readonly longNotes: LongNoteTracker;
  chartBPMRange: PlayTempoRange | undefined;
  autoScratchChannels: ReadonlySet<string>;
  playMoments: {
    failedAtMs?: number;
    allNotesDoneAtMs?: number;
    outroAtMs?: number;
    gaugeRiseAtMs?: number;
    gaugeMaxAtMs?: number;
  };
  readonly lanePressedAt: Map<string, number>;
  readonly laneReleasedAt: Map<string, number>;
  lastJudge: string;
  lastJudgeUntil: number;
  judgeSideState: Record<'1P' | '2P', PlayJudgeSideState>;
  gaugeState: PlayerGaugeSummary;
  fastCount: number;
  slowCount: number;
  fullComboFired: boolean;
  timingResolver: TimingResolver | undefined;
  /** The chart's BPM GUIDE labels: its BPM changes, STOPs and `#SCROLL` / `#SPEED` changes. */
  bpmGuideEvents: readonly BPMGuideEvent[];
  nonstopBGATimelines: NonstopStageBGATimeline[] | undefined;
  bgaTimeline: {
    videoFile?: BGACue;
    base: BGACue[];
    layer: BGACue[];
    layer2?: BGACue[];
    poor: BGACue[];
    opacity?: BGAOpacityTimelines;
  };
  poorBGAMode: 0 | 1 | 2;
  poorBGAFallbackKey: string | undefined;
  poorBGAFallbackUntilSeconds: number;
  hasBGA: boolean;
  displayedScore: number;
  chartEnded: boolean;
  /** The gauge the run plays on (a replay's recorded pick wins). */
  resolveSelectedGauge(): GaugePick;
}

/** A replay, or the arrangement of a previous play a retry keeps (`fixedArrangement`). */
type RecordedArrangement = NonNullable<PlayChartContext['options']['fixedArrangement']>;

/** The chart's gameplay options as the play runs them: compiled for a new play, recorded for a replay. */
interface ChartPlayEffect {
  program: ChartPlayOptionProgram | undefined;
  diagnostics: readonly ChartOptionDiagnostic[];
  playerOptions: PlayerChartPlayOptions;
}

/**
 * How long before its chart the play starts, in chart seconds: as the player's option has it, or as the replay (or the
 * retried play) recorded it. 0 when the play starts with its chart.
 */
function resolvePlayedOpeningSeconds(
  options: Pick<PlayChartContext['options'], 'openingMeasure'>,
  arrangement: RecordedArrangement | undefined,
  chart: BeMusicJSON,
  chartPath: string | undefined,
): number {
  if (arrangement !== undefined) return (arrangement.play.openingMeasureUs ?? 0) / 1_000_000;
  return resolveOpeningMeasureSeconds(chart, options.openingMeasure ?? 'lr2', { chartPath }) ?? 0;
}

export function prepareChart(ctx: PlayChartContext, chartEntry: LibraryChart): void {
  const arrangement = ctx.options.replay ?? ctx.options.fixedArrangement;
  validatePlayRequest(ctx.options);
  // Resolve `#RANDOM` / `#SETRANDOM` / `#SWITCH` control flow once, first, so every play-time consumer below and the
  // engine see the same chosen branches. The draws are fresh each play (LR2 re-rolls each play); a replay resolves
  // with the draws its log recorded, so it plays the recorded branches.
  const preResolved = arrangement === undefined ? ctx.options.preResolved : undefined;
  // Every `#CONDITIONAL` branch is kept for the play to choose from. A replay recorded without its blocks played
  // `#DEFAULT` only, and plays it again.
  const conditionalBranches =
    ctx.options.replay === undefined || ctx.options.replay.chart.conditionalBlocks !== undefined;
  const {
    chart: branchResolved,
    randomDraws,
    conditionalChart: branchChart,
  } = preResolved ??
  resolvePlayChart(chartEntry.chart, {
    ...(arrangement?.play.randomDraws !== undefined ? { randomDraws: arrangement.play.randomDraws } : {}),
    conditionalBranches,
  });
  // A chart's conditional LONGMODE must be known before filling the user's default.
  const resolved = resolvePlayerLongNoteChart(ctx, branchResolved, arrangement?.chart.lnMode);
  // The other branches' notes are resolved on this chart, so it takes the same mode.
  const conditionalChart =
    branchChart !== undefined ? resolvePlayerLongNoteChart(ctx, branchChart, arrangement?.chart.lnMode) : undefined;
  const openingSeconds = resolvePlayedOpeningSeconds(ctx.options, arrangement, resolved, chartEntry.chartPath);
  ctx.chartStartSeconds = openingSeconds > 0 ? -openingSeconds : 0;
  ctx.resolvedChart = resolved;
  ctx.randomDraws = randomDraws;
  ctx.conditionalChart = conditionalChart;
  ctx.randomSeeds = {};
  // BMS spec — `#WAVCMD 01 xx vv` and `#EXWAVxx` per-slot volumes, collected once so every sample trigger is a single
  // Map lookup; slots without an entry take the unity-gain fast path.
  ctx.wavCmdVolumeMultipliers = collectChartVolumeMultipliers(resolved);
  // Resolve the chart's intended play variant up front so the lane-binding pass sees the host's classification instead
  // of the engine's content heuristic: a `.bme` POPN-9 chart would otherwise classify as 7 KEY, and a `.bms` chart of
  // PMS-STD content as 10 KEY. Classify the RESOLVED chart: lanes that only a chosen `#RANDOM` / `#SWITCH` branch adds
  // are not in `song.chart.events`, and missing them would lay out (and judge) a 7 KEY play as 5 KEY.
  const sourceVariant =
    arrangement === undefined
      ? resolveLibraryChartPlayVariant(chartEntry, resolved)
      : resolveReplaySourceVariant(arrangement, chartEntry, resolved);
  if (ctx.options.replay === undefined) validateLaneOptions(ctx.options, sourceVariant);
  const chartPlayEffect = resolveChartPlayEffect(ctx.options, arrangement, resolved, sourceVariant);
  const chartNotes = chartPlayEffect.program?.options.notes;
  const arrangedVariant = resolveChartNotesPlayVariant(sourceVariant, chartNotes);
  const chartArrangement = applyChartPlayOptions(
    {
      random1P: ctx.options.random1P,
      random2P: ctx.options.random2P,
      randomFixedLane1P: ctx.options.randomFixedLane1P,
      randomFixedLane2P: ctx.options.randomFixedLane2P,
      lr2RandomScratch1P: ctx.options.lr2RandomScratch1P,
      lr2RandomScratch2P: ctx.options.lr2RandomScratch2P,
      mRan1P: ctx.options.mRan1P,
      mRan2P: ctx.options.mRan2P,
      mineModifier: resolvePlayerMineModifier(ctx.options),
    },
    arrangement === undefined ? chartPlayEffect.program : undefined,
    { doublePlay: ['10', '14', '48'].includes(arrangedVariant), hasScratch: arrangedVariant !== '9' },
  );
  const lanes = chartArrangement.selection;
  ctx.chartPlay = {
    program: chartPlayEffect.program,
    player: chartPlayEffect.playerOptions,
    selection: lanes,
    diagnostics: chartPlayEffect.diagnostics,
  };
  if (arrangement !== undefined) validateRecordedScrollModifier(arrangement);
  // The engine's own preparation builds the playable / landmine / invisible note arrays, so the view holds the exact
  // instances the engine judges: there is no second extract that could disagree with it (`engineOptions.preparedChart`).
  // The invisible / keysound array is always prepared, so the overlay can turn on mid-song without a chart restart.
  const preparation = {
    ...resolvePlaybackPreparation(ctx, arrangement, lanes, chartPlayEffect.program),
    ...(conditionalChart !== undefined ? { conditionalChart } : {}),
  };
  const prepare = (keep: { mines: boolean; notes: boolean }): PreparedPlaybackChartData =>
    preparePlaybackChart(
      resolveChart(resolved, {
        chartPath: ctx.chart?.chartPath,
        recordedLaneMode: arrangement?.chart.laneMode,
        randomDraws,
        playVariant: sourceVariant,
        inferBmsLNTypeWhenMissing: false,
        keepCoveredMines: keep.mines,
        keepCoveredNotes: keep.notes,
      }),
      preparation,
      0,
      Math.random,
    );
  let prepared = prepare({ mines: false, notes: false });
  if (arrangement !== undefined) {
    // A replay from before the notes inside a long note, or the mines there and on a note, were left out plays, and is
    // judged, with them.
    const notes = countRecordedNotes(arrangement.chart.notes) > prepared.notes.length;
    if (notes) prepared = prepare({ mines: false, notes });
    if (countRecordedMines(arrangement.chart.notes) > countChartMines(prepared.landmineNotes))
      prepared = prepare({ mines: true, notes });
  }
  if (arrangement !== undefined) validateRecordedLR2Mania(arrangement, prepared);
  ctx.preparedChart = prepared;
  ctx.touchTokenByChannel = undefined;
  ctx.notes = prepared.notes;
  // The same notes, and past a seamless PRACTICE loop's end the next round's: drawn only. The mines and the invisible
  // notes are the engine's too, in the order they are drawn in.
  ctx.drawNotes = prepared.renderNotes;
  ctx.mineNotes = prepared.renderLandmineNotes;
  ctx.invisibleNotes = prepared.renderInvisibleNotes;
  const sevenToNine = resolveSevenToNine(ctx.options, arrangement);
  if (arrangement !== undefined) {
    ctx.randomSeeds = resolveRecordedSeeds(arrangement);
    // The recorded replay carries the FINAL note arrangement (post-flip, post-shuffle), so instead of re-rolling the
    // lane transforms the recorded channels go onto the freshly prepared notes. A mismatch means the loaded chart is
    // not the one the replay was recorded against — a prepare failure rather than replaying garbage.
    applySevenToNine(prepared, sevenToNine);
    const arranged = applyReplayArrangement(resolveReplayArrangedNotes(arrangement.chart), prepared);
    if (!arranged.ok) throw new Error(`replay replay chart mismatch: ${arranged.reason}`);
  } else {
    ctx.randomSeeds = arrangeChartLanes(prepared, {
      selection: lanes,
      crossSide: chartArrangement.crossSide,
      ruleset: ctx.options.judgeRuleset,
      dpFlip: ctx.options.dpFlip,
      battleMode: ctx.options.battleMode,
      randomSeed1P: ctx.options.randomSeed1P,
      randomSeed2P: ctx.options.randomSeed2P,
      hRandomThresholdBPM: ctx.options.hRandomThresholdBPM,
      course: ctx.options.course !== undefined,
      random: Math.random,
    }).seeds;
    applySevenToNine(prepared, sevenToNine);
  }
  const resolvedPlay = prepared.resolvedChart;
  ctx.resolvedPlayChart = resolvedPlay;
  ctx.activePlayChart = undefined;
  ctx.secondPlayerEvents = undefined;
  adoptChartLayout(ctx, prepared);
  const branches = resolveConditionalBranches(conditionalChart?.bms.conditionalBlocks);
  adoptChartTimelines(ctx, resolvedPlay, resolvedPlay, branches);
  ctx.bmsonSlicePlayback = resolveSlicePlayback(resolved, resolvedPlay);
  adoptPlayLength(ctx);
  // Initialize gauge with the actual playable-note count and the chart's #TOTAL value so PG/GR gain matches LR2: a
  // long chart with TOTAL=300 and 1000 notes gets +0.3 per PG/GR, while a short TOTAL=160 100-note chart gets +1.6
  // per PG/GR.
  ctx.gaugeState = createPlaceholderGaugeState(ctx.resolveSelectedGauge(), resolveCourseStartGaugeInput(ctx));
  // The one BPM range of the play: HS-FIX, the HUD and the replay's visible time all take the main BPM from it.
  ctx.chartBPMRange = resolvePlayTempoRange(
    resolvedPlay,
    resolved.metadata.bpm > 0 ? resolved.metadata.bpm : ctx.chart?.bpm,
  );
  ctx.playState = createChartPlayState(ctx, resolvedPlay.timing, resolveChartReferenceBPM(resolved, ctx.chart?.bpm));
  // A two-player play's 2P player starts from the same clean slate; the engine's frames fill its gauge in.
  ctx.secondPlayer =
    prepared.battleMode === 'TWO-PLAYER' || prepared.battleMode === 'COUPLE'
      ? {
          score: createEmptyDisplayedScore(
            prepared.scorableNotes.filter((note) => note.channel.startsWith('2')).length,
          ),
          playState: createPlayState({ totalSeconds: ctx.chartDurationSeconds }),
        }
      : undefined;
  // Chart setup, before the notes are on screen — no glide.
  ctx.scrollHiSpeed.jump(ctx.playState.view.hiSpeed.drawn);
  resetPlayProgress(ctx);
  adoptChartBGA(ctx, resolved, resolvedPlay);
  if (conditionalChart) {
    if (
      !isSilentJudgeTimingPlay(ctx.options) &&
      (conditionalChart.events.some((event) => ['04', '06', '07', '0A'].includes(event.channel)) ||
        buildKeyBoundBGATimeline(conditionalChart, resolvedPlay.timing).length > 0)
    )
      ctx.hasBGA = true;
    prepared.onConditionalTimeline = (active, branches, secondPlayerBranches) => {
      ctx.activePlayChart = active;
      ctx.secondPlayerEvents =
        secondPlayerBranches &&
        conditionalChart.events.filter(
          ({ conditional: tag }) => tag === undefined || secondPlayerBranches[tag.block] === tag.branch,
        );
      adoptChartTimelines(ctx, active, resolvedPlay, branches);
      adoptPlayLength(ctx);
      // A branch that lengthens a measure lengthens the long notes across it.
      ctx.maxLongNoteBeatSpan = longestNoteBeatSpan(ctx.notes);
      // The beatoraja layer retains the cue object it received when mounted.
      const mounted = ctx.bgaTimeline;
      const hadBGA = ctx.hasBGA;
      adoptChartBGA(ctx, active.source, active);
      // A branch still ahead may bring the only BGA.
      ctx.hasBGA ||= hadBGA;
      delete mounted.opacity;
      delete mounted.videoFile;
      ctx.bgaTimeline = Object.assign(mounted, ctx.bgaTimeline);
    };
  }
}

/**
 * Rejects a play the options cannot run: a retry's kept arrangement from other judgment rules or another source chart,
 * or a lane option the judge ruleset does not offer.
 */
function validatePlayRequest(options: PlayChartContext['options']): void {
  const fixed = options.fixedArrangement;
  if (fixed !== undefined && options.replay === undefined) {
    if ((options.judgeRuleset ?? 'lr2') !== (fixed.play.judgeRuleset ?? 'lr2'))
      throw new RangeError('The previous arrangement was played under other judgment rules.');
    const recorded = fixed.chart;
    if (
      (recorded.sha256 && options.chartSHA256 && recorded.sha256 !== options.chartSHA256) ||
      (recorded.md5 && options.chartMD5 && recorded.md5 !== options.chartMD5)
    )
      throw new RangeError('The previous arrangement belongs to a different source chart.');
  }
  if (options.replay !== undefined) return;
  const ruleset = options.judgeRuleset ?? 'lr2';
  for (const [mode, duplicated1P] of [
    [options.random1P, isDuplicatedBattleChoice(options.battleMode)],
    [options.random2P, false],
  ] as const) {
    if (mode !== undefined && !isRandomModeChoice(mode, duplicated1P))
      throw new RangeError(`${String(mode)} is unavailable for ${ruleset}.`);
  }
}

/**
 * Rejects a lane option the chart's key mode cannot take. A source-qualified lane option runs its source's algorithm;
 * a bare RANDOM, S-RANDOM or CONVERGE is the judge ruleset's own (ADR 0019).
 */
function validateLaneOptions(options: PlayChartContext['options'], playVariant: ChartPlayVariant): void {
  const modes = [options.random1P, options.random2P];
  const laneSources = modes.map((mode) => resolveOptionSource(mode ?? 'OFF', options.judgeRuleset ?? 'lr2'));
  if (
    laneSources.some(
      ({ source, name }) => (name === 'CONVERGE' && source === 'lr2') || name === 'CONVERGE-CORRECTED',
    ) &&
    !['5', '7', '9', '10', '14'].includes(playVariant)
  )
    throw new RangeError('LR2 CONVERGE supports 5/7/9/10/14 KEY charts.');
  if (playVariant === '9' && modes.some((mode) => mode === 'ALL-SCR' || mode === 'RANDOM-EX' || mode === 'S-RANDOM-EX'))
    throw new RangeError(
      'beatoraja PMS uses its own arrangements; ALL-SCR and RANDOM-EX/S-RANDOM-EX require scratch lanes.',
    );
  if (
    playVariant !== '9' &&
    laneSources.some(
      ({ source, name }) =>
        (name === 'CONVERGE' && source === 'beatoraja') || name === 'RANDOM_PLAYABLE' || name === 'S_RANDOM_PLAYABLE',
    )
  )
    throw new RangeError('beatoraja CONVERGE and playable RANDOM/S-RANDOM are PMS arrangements.');
}

/**
 * The chart's gameplay options. A chart's RANDOM and ADDMINE (#844) replace the player's lane and mine options, as the
 * chart author's staging. A replay's recorded notes already hold their result, so only its recorded program is kept
 * (for the engine's judging). Its NOTES conversion (#932) runs in the engine's chart preparation; COPY makes the chart
 * double-play (outside a course, whose stages keep one key mode), so the arrangement maps onto the double-play lanes.
 */
function resolveChartPlayEffect(
  options: PlayChartContext['options'],
  arrangement: RecordedArrangement | undefined,
  resolved: BeMusicJSON,
  playVariant: ChartPlayVariant,
): ChartPlayEffect {
  if (arrangement !== undefined)
    return {
      program: arrangement.chart.chartPlayOptions,
      diagnostics: [],
      playerOptions: { ...arrangement.play.playerChartPlayOptions },
    };
  return resolveChartPlayProgram(
    compileChartPlayOptions(buildChartOptionTimeline(resolved)),
    {
      ...(options.crazyJudge === 'GOOD2BAD' || options.crazyJudge === 'GREAT2BAD' ? { judge: options.crazyJudge } : {}),
      ...(options.crazyHellJudge === true ? { hellJudge: true as const } : {}),
      ...(options.crazyNotes !== undefined && options.crazyNotes !== 'OFF' ? { notes: options.crazyNotes } : {}),
    },
    { playVariant, course: options.course !== undefined },
  );
}

/** A recorded SOFTLANDING or scroll ADD replays only from the effective timeline it recorded. */
function validateRecordedScrollModifier(arrangement: RecordedArrangement): void {
  const { play } = arrangement;
  if (
    (play.scrollModifier === 'SOFTLANDING-1' || play.scrollModifier === 'SOFTLANDING-2') &&
    play.scrollModifierTimeline === undefined
  )
    throw new RangeError('A recorded SOFTLANDING requires its effective timeline.');
  if (
    play.scrollModifier === 'ADD' &&
    (play.scrollModifierTimeline === undefined || play.scrollSection === undefined || play.scrollRate === undefined)
  )
    throw new RangeError('A recorded scroll ADD requires its effective timeline.');
}

/** The recorded rates and seed must rebuild what the play recorded: a different count means another chart. */
function validateRecordedLR2Mania(arrangement: RecordedArrangement, prepared: PreparedPlaybackChartData): void {
  const recorded = arrangement.play.lr2Mania;
  if (
    recorded !== undefined &&
    (['addNotes', 'loudness', 'addLongNotes', 'addMines'] as const).some(
      (field) => prepared.lr2Mania?.changes[field] !== recorded.changes[field],
    )
  )
    throw new RangeError('The recorded LR2 mania chart could not be rebuilt from its seed.');
}

/** The 7 TO 9 conversion the play runs: a replay's recorded one, else the player's. */
function resolveSevenToNine(
  options: PlayChartContext['options'],
  arrangement: RecordedArrangement | undefined,
): Parameters<typeof applySevenToNine>[1] {
  return {
    sevenToNinePattern: arrangement ? (arrangement.play.sevenToNinePattern ?? 0) : options.sevenToNinePattern,
    sevenToNineType: arrangement ? (arrangement.play.sevenToNineType ?? 0) : options.sevenToNineType,
    hRandomThresholdBPM: arrangement ? arrangement.play.sevenToNineThresholdBPM : options.hRandomThresholdBPM,
    laneKeys: options.laneKeys,
  };
}

/** Each side's lane random seed a replay recorded. */
function resolveRecordedSeeds(arrangement: RecordedArrangement): { p1?: string; p2?: string } {
  const seeds: { p1?: string; p2?: string } = {};
  for (const [side, key] of [
    ['p1', 'randomSeed1P'],
    ['p2', 'randomSeed2P'],
  ] as const) {
    const seed = parseLaneRandomSeed(arrangement.play.options?.[key]);
    if (seed !== undefined) seeds[side] = seed;
  }
  return seeds;
}

/**
 * The engine's chart preparation options: a recorded play's modifiers (a replay or a retry's kept arrangement), else
 * the player's. A recorded play rebuilds its generated objects from the placements it recorded.
 */
function resolvePlaybackPreparation(
  ctx: Pick<PlayChartContext, 'options' | 'chart' | 'chartStartSeconds'>,
  arrangement: RecordedArrangement | undefined,
  lanes: ChartPlaySelection,
  chartPlayProgram: ChartPlayOptionProgram | undefined,
): Parameters<typeof preparePlaybackChart>[1] {
  const { options } = ctx;
  const play = arrangement?.play;
  const chartNotes = chartPlayProgram?.options.notes;
  const recordedNotes = arrangement && resolveReplayArrangedNotes(arrangement.chart);
  // A recorded copy's 2P side (a duplicated BATTLE, a chart NOTES COPY) is rebuilt from the 1P side's placements.
  const modifierNotes =
    arrangement !== undefined &&
    (isDuplicatedBattle(play!.battleMode ?? 'OFF') || chartNotes === 'COPY' || chartNotes === 'DBLCOPY')
      ? recordedNotes!.filter((note) => !(note.sourceChannel ?? note.channel).startsWith('2'))
      : recordedNotes;
  const common = {
    laneModeExtension: extractChartExtension(ctx.chart?.chartPath),
    laneKeys: options.laneKeys,
    playSide: options.playSide,
    longNoteModifier: play?.longNoteModifier ?? options.longNoteModifier,
    longNoteRate: play?.longNoteRate ?? options.longNoteRate,
    longNoteOverride: resolvePlayedLongNoteOverride(options),
    // A replay whose ruleset converted its long notes plays them as it did; a retry is a new play and has none.
    ...(options.replay !== undefined && !hasNativeLongNotes(options.replay)
      ? { legacyLongNotes: options.replay.play.judgeRuleset ?? 'lr2' }
      : {}),
    judgeRuleset: play?.judgeRuleset ?? options.judgeRuleset,
    course: options.course,
    openingMeasureSeconds: -ctx.chartStartSeconds,
    mineModifier: play?.mineModifier ?? lanes.mineModifier,
    scrollModifier: play?.scrollModifier ?? options.scrollModifier,
    scrollSection: play?.scrollSection ?? options.scrollSection,
    scrollRate: play?.scrollRate ?? options.scrollRate,
    scrollModifierTimeline: play?.scrollModifierTimeline,
    chartNotes,
    chartNotesLegacy: chartPlayProgram !== undefined && isLegacyChartPlayOptionProgram(chartPlayProgram),
  };
  if (play === undefined)
    return {
      ...common,
      battleMode: options.battleMode,
      dBattleScratch: options.dBattleScratch || lanes.lr2RandomScratch1P || lanes.lr2RandomScratch2P,
      // A PRACTICE play loops its range (`play-engine.ts`), which a seamless loop's drawn notes need to know.
      practice: options.practiceRange === undefined ? undefined : { ...options.practiceRange, loop: true },
      autoScratch1P: options.autoScratch1P,
      autoScratch2P: options.autoScratch2P,
      lr2ExtraMode: options.lr2ExtraMode,
      lr2ExtraLevel: options.lr2ExtraLevel,
      lr2Mania: options.lr2Mania,
      speed: options.tempo,
      extraNoteDepth: options.extraNoteDepth,
      extraNoteScratch: options.extraNoteScratch,
      // LR2 copies 1P's arranged lanes to 2P, mines included, when both players pick the same lane option (#1086).
      twoPlayerMines: (lanes.random1P ?? 'OFF') === (lanes.random2P ?? 'OFF'),
    };
  return {
    ...common,
    battleMode: play.battleMode ?? 'OFF',
    dBattleScratch: play.dBattleScratch ?? false,
    practice: undefined,
    autoScratch1P: play.battleAssist1P ?? play.autoScratch1P ?? play.autoScratch,
    autoScratch2P: play.battleAssist2P ?? play.autoScratch2P ?? play.autoScratch,
    lr2ExtraMode: play.lr2ExtraMode ?? false,
    lr2ExtraLevel: play.lr2ExtraLevel ?? 0,
    // A recorded play rebuilds its generated chart from the recorded rates and seed.
    lr2Mania: play.lr2Mania,
    speed: play.battleTempo ?? play.lr2ExtraTempo ?? play.tempo ?? 1,
    extraNoteDepth: play.extraNoteDepth ?? 0,
    extraNoteScratch: play.extraNoteScratch ?? false,
    ...(play.longNoteModifier?.startsWith('ADD_')
      ? {
          longNoteModifierPlacements: modifierNotes!
            .filter((note) => note.generatedLongNote)
            .map((note) => ({
              sourceChannel: note.sourceChannel ?? note.channel,
              timeUs: note.timeUs,
              endTimeUs: note.endTimeUs!,
              // The mode the addition gave the note, before the Long Note Override.
              lnMode: note.sourceLNMode ?? note.lnMode!,
            })),
        }
      : {}),
    ...(play.mineModifier?.startsWith('ADD_') || play.mineModifier === 'NANASI_ADD'
      ? {
          mineModifierPlacements: modifierNotes!
            .filter((note) => note.type === 'mine')
            .map((note) => ({
              channel: note.channel,
              sourceChannel: note.sourceChannel,
              timeUs: note.timeUs,
              damage: note.damage,
              silent: note.silent,
            })),
        }
      : {}),
    // A replay rebuilds its 2P mines only when it recorded them.
    twoPlayerMines: recordedNotes!.some(
      (note) => note.type === 'mine' && (note.sourceChannel ?? note.channel).startsWith('2'),
    ),
  };
}

/** The notes a replay records as {@link PreparedPlaybackChartData.notes} holds them: taps, long notes and FREE ZONEs. */
function countRecordedNotes(notes: readonly ReplayNote[]): number {
  return notes.reduce(
    (count, { type }) => (type === 'normal' || type === 'long' || type === 'freezone' ? count + 1 : count),
    0,
  );
}

/** The mines of a replay, without the KaleidBeat potions, which it records as notes of their own type. */
function countRecordedMines(notes: readonly ReplayNote[]): number {
  return notes.reduce((count, note) => (note.type === 'mine' ? count + 1 : count), 0);
}

/** The mines of a prepared chart as a replay counts them: without the KaleidBeat potions and dummies beside them. */
function countChartMines(mines: PreparedPlaybackChartData['landmineNotes']): number {
  return mines.reduce((count, mine) => (mine.potion === true || mine.dummy === true ? count : count + 1), 0);
}

/**
 * The play variant of a replay's chart when it was played. In a replay from before mines and invisible notes counted,
 * it is the one the other notes tell, so the play keeps the lanes, the judge windows and the gauge it had.
 */
function resolveReplaySourceVariant(
  arrangement: Pick<BeMusicReplay, 'chart' | 'play'>,
  chartEntry: LibraryChart,
  resolved: BeMusicJSON,
): ChartPlayVariant {
  if (arrangement.play.battleSourceVariant !== undefined) return arrangement.play.battleSourceVariant;
  const variant = resolveLibraryChartPlayVariant(chartEntry, resolved);
  const former = resolveChartPlayVariant({
    ...resolved,
    chartPath: chartEntry.chartPath,
    events: resolved.events.filter(({ channel }) => !isLandmineChannel(channel) && !isInvisibleNoteChannel(channel)),
  });
  if (former === variant) return variant;
  const notes = arrangement.chart.chartPlayOptions?.options.notes;
  const isRecorded = (mode: ChartPlayVariant): boolean =>
    getPlayModeLayouts(resolveChartNotesPlayVariant(mode, notes)).some(
      (layout) => layout.label === arrangement.chart.laneMode,
    );
  return isRecorded(former) && !isRecorded(variant) ? former : variant;
}

/** The beats the longest long note of `notes` covers: how far behind the playhead a note still drawn can start. */
function longestNoteBeatSpan(notes: PlayChartContext['notes']): number {
  return notes.reduce((max, note) => (note.endBeat === undefined ? max : Math.max(max, note.endBeat - note.beat)), 0);
}

/** How long the chart plays: to its last note, mine or background sound of the `#CONDITIONAL` branches in play. */
function adoptPlayLength(ctx: PlayChartContext): void {
  let end = ctx.autoSampleTriggers.at(-1)?.seconds ?? 0;
  for (const note of selectNotesInPlay(ctx, ctx.notes)) end = Math.max(end, note.endSeconds ?? note.seconds);
  for (const mine of selectNotesInPlay(ctx, ctx.mineNotes)) end = Math.max(end, mine.seconds);
  ctx.chartDurationSeconds = end;
}

/**
 * The arranged chart's extent and lanes. The play lays out the whole keyboard of the chart's play variant (5 / 7 / 9 /
 * 10 / 14 / 24 / 48 KEY), not just the lanes the chart uses, so a sparse chart still plays on full lanes; the variant
 * also decides channel `17` (a lane in 9 KEY, FREE ZONE elsewhere).
 */
function adoptChartLayout(ctx: PlayChartContext, prepared: PreparedPlaybackChartData): void {
  ctx.maxLongNoteBeatSpan = longestNoteBeatSpan(ctx.notes);
  ctx.chartEnded = false;
  ctx.chartPlayVariant = prepared.resolvedChart.playVariant;
  ctx.footPedalChannel = prepared.laneDisplayMode === 'FOOTPEDAL' ? prepared.resolvedChart.footPedalChannel : undefined;
  ctx.battleSourceVariant =
    prepared.battleMode !== undefined && prepared.battleMode !== 'OFF' ? prepared.battleSourceVariant : undefined;
  ctx.playSide = ctx.options.playSide;
  // Keep the source PMS layout even when an arrangement empties its distinguishing channels.
  // Original LR2 SCATTER may place an object outside it; that object must not create a tenth input/display lane.
  ctx.laneChannels =
    ctx.chartPlayVariant === '9' || ctx.footPedalChannel !== undefined
      ? prepared.laneBindings.map((binding) => binding.channel)
      : resolvePlayVariantLaneChannels(ctx.notes, ctx.chartPlayVariant);
  // The engine's scorable count (Free-Zone channels excluded), so the view's `score.total` matches the engine's and the
  // full-combo cue's `combo === score.total` can fire.
  ctx.score = createEmptyDisplayedScore(prepared.scorableNotes.length);
  ctx.autoScratchChannels = resolveAutoScratchEnabled(ctx)
    ? new Set(prepared.laneBindings.filter((binding) => binding.isScratch).map((binding) => binding.channel))
    : new Set();
}

/**
 * The background sounds of a play, by time: those of the `#CONDITIONAL` `branches` in play, on the clock (`timing`) of
 * the chart they make.
 */
function collectAutoSampleTriggers(
  chart: ResolvedChart,
  branches: readonly (number | undefined)[],
  timing: ResolvedChart['timing'],
): TimedSampleTrigger[] {
  return chart.sampleTriggers
    .filter(({ channel, event: { conditional: tag } }) => {
      if (isPlayableInputChannel(channel)) return false;
      return tag === undefined || branches[tag.block] === tag.branch;
    })
    .map((trigger) =>
      timing === chart.timing ? trigger : { ...trigger, seconds: timing.eventToSeconds(trigger.event) },
    )
    .sort((left, right) => left.seconds - right.seconds);
}

/**
 * The timing, scroll and sample timelines the play reads each frame, by the clock of `path`: the chart prepared, or that
 * of the `#CONDITIONAL` branches in play. The sounds are those of `prepared`, which holds every branch's.
 */
function adoptChartTimelines(
  ctx: PlayChartContext,
  path: ResolvedChart,
  prepared: ResolvedChart,
  branches: readonly (number | undefined)[],
): void {
  const { timing } = path;
  ctx.timingResolver = timing;
  ctx.bpmGuideEvents = collectBPMGuideEvents(timing, path.scroll, path.speed);
  // A STOP-aware seconds→beat resolver for `currentBeat`.
  ctx.beatAtSeconds = createBeatAtSecondsResolverFromTimingResolver(timing, ctx.chartStartSeconds);
  ctx.scrollMapper = resolveScrollMapper(ctx.options, path);
  ctx.laneTimelineBeats = collectResolvedLaneTimelineBeats(path);
  ctx.autoSampleTriggers = collectAutoSampleTriggers(prepared, branches, timing);
}

/** The slice of its sample each sound of a bmson or LRX chart plays. */
function resolveSlicePlayback(
  resolved: BeMusicJSON,
  resolvedPlay: ResolvedChart,
): PlayChartContext['bmsonSlicePlayback'] {
  if (resolved.sourceFormat === 'lrx') return collectTriggerVoicePlayback(resolvedPlay.sampleTriggers);
  if (resolved.sourceFormat !== 'bmson') return undefined;
  // Use the model's source-channel slicing, including boundaries whose up event has no matching LN.
  // Recomputing from displayed notes would omit those silent boundaries and lengthen the preceding slice.
  return new Map(
    resolvedPlay.sampleTriggers.map((trigger) => [
      trigger.event,
      {
        offsetSeconds: trigger.sampleOffsetSeconds,
        durationSeconds: trigger.sampleDurationSeconds,
        sliceId: trigger.sampleSliceId ?? `${trigger.sampleKey}:beat:${trigger.beat}`,
      },
    ]),
  );
}

/**
 * The #SCROLL / #SPEED distance integrator, or LR2's CONSTANT one. None when the chart has no such events, or only ones
 * at 1, so the common case stays on the plain beat-diff path with no extra cost (and on its ruleset's drawing rules).
 */
function resolveScrollMapper(
  options: PlayChartContext['options'],
  resolvedPlay: ResolvedChart,
): ScrollDistanceMapperLike | undefined {
  // CONSTANT ignores `#SPEED`, unless a NO_SPEED course turns it off.
  // A chart that declares KaleidBeat's CONSTANT is drawn with it whatever the player's option says.
  const constant = resolveConstantVisibility({
    enabled: options.visualConstant === true || chartDeclaredOptions(resolvedPlay.source).constant,
    noSpeed: options.hiSpeedLocked,
  });
  const speedTimeline = constant.enabled ? [] : resolvedPlay.speed;
  const lr2Constant =
    options.hsFix === 'CONSTANT' &&
    !options.floatingHiSpeed &&
    !options.classicHiSpeed &&
    !((options.normalHiSpeedLevel ?? 0) > 0);
  if (lr2Constant)
    return createLR2ConstantScrollMapper(resolvedPlay.timing.tempoPoints, resolvedPlay.timing.openingBPM);
  return changesScrollRate(resolvedPlay.scroll, speedTimeline)
    ? createScrollDistanceMapper(resolvedPlay.scroll, speedTimeline, { invalidDistance: 0 })
    : undefined;
}

/**
 * Clears the previous chart's progress: judge and combo snapshots (whose `until` times are in the previous chart's
 * time, so a fresh chart would paint the previous verdict until it crossed them), counters, held long notes, lane
 * presses and the play's moments.
 */
function resetPlayProgress(ctx: PlayChartContext): void {
  ctx.lastJudge = '';
  ctx.lastJudgeUntil = 0;
  ctx.judgeSideState = {
    '1P': { judge: '', until: 0, combo: 0 },
    '2P': { judge: '', until: 0, combo: 0 },
  };
  ctx.fastCount = 0;
  ctx.slowCount = 0;
  ctx.fullComboFired = false;
  ctx.displayedScore = 0;
  ctx.longNotes.clear();
  ctx.playMoments = {};
  ctx.lanePressedAt.clear();
  ctx.laneReleasedAt.clear();
}

/** The chart's BGA timelines, its POOR BGA fallback and whether the play has any BGA to load. */
function adoptChartBGA(ctx: PlayChartContext, resolved: BeMusicJSON, resolvedPlay: ResolvedChart): void {
  ctx.bgaTimeline = toBrowserBGATimeline(resolvedPlay.bga);
  const opacity = buildBGAOpacityTimelines(resolvedPlay.source, resolvedPlay.timing);
  if ([opacity.base, opacity.layer, opacity.layer2, opacity.poor].some((cues) => cues.length > 0)) {
    ctx.bgaTimeline.opacity = opacity;
  }
  const videoFile = chartVideoFileCue(resolved);
  if (videoFile !== undefined) ctx.bgaTimeline.videoFile = videoFile;
  ctx.nonstopBGATimelines =
    ctx.options.nonstop !== undefined
      ? splitNonstopBGATimeline(ctx.bgaTimeline, ctx.options.nonstop.stages)
      : undefined;
  // BMS spec — when `#BMP00` exists (and `#POORBGA` is not 2), BMP00 becomes the implicit POOR placeholder until an
  // explicit `#xxx06` cue fires, as the TUI BGA renderer's `poorFallbackKey` does.
  ctx.poorBGAMode = resolvePoorBGAMode(resolved.bms.poorBGA);
  ctx.poorBGAFallbackKey = resolvePoorBGAFallbackKey(resolved);
  ctx.poorBGAFallbackUntilSeconds = ctx.bgaTimeline.poor[0]?.seconds ?? Number.POSITIVE_INFINITY;
  // LR2's SILENT automatic judge timing loads no BGA.
  ctx.hasBGA =
    !isSilentJudgeTimingPlay(ctx.options) &&
    (ctx.bgaTimeline.videoFile !== undefined ||
      ctx.nonstopBGATimelines?.some((timeline) => timeline.videoFile !== undefined) === true ||
      ctx.bgaTimeline.base.length > 0 ||
      ctx.bgaTimeline.layer.length > 0 ||
      (ctx.bgaTimeline.layer2?.length ?? 0) > 0 ||
      ctx.bgaTimeline.poor.length > 0 ||
      (resolved.lrx?.bga?.length ?? 0) > 0 ||
      (ctx.options.nonstop?.bmsonBGA?.some((cue) => cue.sequences.length > 0) ?? false) ||
      (ctx.options.nonstop?.keyBoundBGA ?? buildKeyBoundBGATimeline(resolvedPlay.source, resolvedPlay.timing)).length >
        0);
}

/**
 * The play state a new chart starts from: the starting gauge (LR2's 20 %, a course stage's carried-in gauge) seeding
 * the graphs at the chart's start, the chart's length the graphs are taken over, a course stage's carried-in combo,
 * and the view — the player's hi-speed (the one in force, so a host's setting before the chart is kept) under the
 * chart's HS-FIX, and each side's lane covers from the play options.
 *
 * HS-FIX keeps the player's hi-speed at the chart's reference BPM (`#BASEBPM`, else the start BPM:
 * `resolveChartReferenceBPM` prefers `#BASEBPM` so a chart whose `#BPM` is its peak or average still calibrates at the
 * speed the author intended) and rescales it at the chart's MAXBPM, MINBPM or main BPM (`resolveHSFixMultiplier`), the
 * main BPM being the play's (`chartBPMRange`), which the replay's visible time reads too.
 */
function createChartPlayState(
  ctx: PlayChartContext,
  resolver: TimingResolver,
  referenceBPM: number | undefined,
): PlayState {
  const hsFix =
    ctx.options.floatingHiSpeed || ctx.options.classicHiSpeed || (ctx.options.normalHiSpeedLevel ?? 0) > 0
      ? 'OFF'
      : (ctx.options.hsFix ?? 'OFF');
  const mainBPM = ctx.chartBPMRange?.mainBPM;
  const covers = resolveStartingCovers(ctx);
  const firstCover = covers[0];
  const hiSpeed = createHiSpeedState({
    hiSpeed: ctx.playState.view.hiSpeed.player,
    classic: ctx.options.classicHiSpeed,
    floating: ctx.options.floatingHiSpeed,
    visibleFraction: Math.max(
      0,
      1 - (firstCover?.suddenOn ? firstCover.sudden : 0) - (firstCover?.liftOn ? firstCover.lift : 0),
    ),
    normalLevel: ctx.options.classicHiSpeed ? undefined : ctx.options.normalHiSpeedLevel,
    bpm: resolver.bpmAtBeat(0),
    multiplier: resolveHSFixMultiplier(hsFix, {
      ...(referenceBPM !== undefined ? { referenceBPM } : {}),
      startBPM: ctx.resolvedChart?.metadata.bpm || ctx.chart?.bpm || resolver.tempoPoints[0]?.bpm,
      bpms: resolver.tempoPoints.map((point) => point.bpm),
      ...(mainBPM !== undefined ? { mainBPM } : {}),
    }),
    locked: ctx.options.hiSpeedLocked === true,
    max: ctx.options.hiSpeedMax,
  });
  const course = ctx.options.course;
  const started = createPlayState({
    gauge: gaugePercent(ctx.gaugeState),
    totalSeconds: ctx.chartDurationSeconds,
    ...(course !== undefined ? { courseCarryIn: course.carryIn ?? { combo: 0, maxCombo: 0 } } : {}),
    view: {
      hiSpeed,
      covers,
      ...(ctx.options.fixedDisplayArea ? { fixedDisplayArea: true as const } : {}),
      hsFix,
    },
  });
  // The starting gauge's type and verdict, so a play given up before the engine's first frame still names its gauge.
  return reducePlayState(started, {
    type: 'frame',
    frame: { totalSeconds: ctx.chartDurationSeconds, summary: { exScore: 0, gauge: ctx.gaugeState } },
  });
}

/**
 * Each side's lane covers as the play starts: from the play options (`laneCoversFromPlayOptions`), or every cover at 0
 * and off for a play that starts without them (`coverStart: 'none'`).
 */
function resolveStartingCovers(ctx: PlayChartContext): LaneCoverState[] {
  const sides = resolveLaneSides(ctx.laneChannels, ctx.chartPlayVariant, ctx.footPedalChannel);
  if (ctx.options.coverStart === 'none' || ctx.options.hiSpeedLocked === true) {
    return sides.map((side) => ({ side, sudden: 0, suddenOn: false, hidden: 0, hiddenOn: false, lift: 0 }));
  }
  const covers = laneCoversFromPlayOptions(
    {
      hiddenSudden1P: ctx.options.hiddenSudden1P ?? 'OFF',
      hiddenSudden2P: ctx.options.hiddenSudden2P ?? 'OFF',
      shutter: ctx.options.shutter ?? SHUTTER_DEFAULT,
      lift1P: ctx.options.lift1P ?? 0.1,
      lift2P: ctx.options.lift2P ?? 0.1,
      liftOn1P: ctx.options.liftOn1P ?? false,
      liftOn2P: ctx.options.liftOn2P ?? false,

      laneCover: ctx.options.laneCover !== false,
      floatingHiSpeed: ctx.options.floatingHiSpeed,
    },
    sides,
  );
  return ctx.options.floatingHiSpeed || ctx.options.classicHiSpeed || (ctx.options.normalHiSpeedLevel ?? 0) > 0
    ? covers.map(normalizeFloatingLaneCover)
    : covers;
}

/** The course stage the play runs (a replay's recorded one wins), with its ruleset, for the placeholder gauge. */
function resolveCourseStartGaugeInput(ctx: PlayChartContext): Parameters<typeof createPlaceholderGaugeState>[1] {
  const stage = ctx.options.replay !== undefined ? ctx.options.replay.play.course : ctx.options.course;
  if (stage === undefined) return undefined;
  const ruleset = ctx.options.replay?.play.judgeRuleset ?? ctx.options.judgeRuleset ?? 'lr2';
  return { stage, ruleset };
}

/**
 * Whether the engine runs with auto-scratch, mirroring the `autoScratch` engine option: a replay's recorded flag, or
 * either side's toggle (the engine has one flag for both scratch lanes).
 */
function resolveAutoScratchEnabled(ctx: PlayChartContext): boolean {
  if (ctx.options.replay !== undefined) return ctx.options.replay.play.autoScratch === true;
  return ctx.options.autoScratch1P === true || ctx.options.autoScratch2P === true;
}

/**
 * Returns the lowercased filename extension (including the leading dot, e.g. `.pms` / `.bme` / `.bms`) of
 * `chartPath`, or `undefined` if the path doesn't include a recognizable suffix. The engine's
 * `resolveLaneMode` consumes this via `laneModeExtension` so PMS / BME / BMS charts route to the right binding
 * family even when the chart's content alone is ambiguous (e.g. PMS charts that don't use channel `17`, or
 * BME charts on `#PLAYER 1` that omit the 6 / 7 keys). Returning `undefined` falls back to the engine's
 * content-based heuristics, matching the pre-fix behavior on chart paths the host doesn't surface.
 */
export function extractChartExtension(chartPath: string | undefined): string | undefined {
  if (typeof chartPath !== 'string' || chartPath.length === 0) {
    return undefined;
  }
  const lastDot = chartPath.lastIndexOf('.');
  if (lastDot < 0) {
    return undefined;
  }
  // Anchor on the last path segment so `.` characters that appear in directory names (e.g. `Bok.fps/01.bms`)
  // don't get mistaken for the chart's own extension.
  const lastSlash = Math.max(chartPath.lastIndexOf('/'), chartPath.lastIndexOf('\\'));
  if (lastDot < lastSlash) {
    return undefined;
  }
  const ext = chartPath.slice(lastDot).toLowerCase();
  return ext.length > 1 ? ext : undefined;
}

const LONG_NOTE_MODE_VALUES = { LN: 1, CN: 2, HCN: 3 } as const;

/**
 * beatoraja's LN MODE (`PlayerConfig.lnmode`) for a chart whose long-note mode is undefined, under every ruleset; a
 * chart (or course) mode takes precedence. A replay applies the effective chart mode it recorded.
 */
function resolvePlayerLongNoteChart(
  ctx: Pick<PlayChartContext, 'options'>,
  chart: BeMusicJSON,
  recordedMode: 1 | 2 | 3 | 4 | undefined,
): BeMusicJSON {
  if (recordedMode !== undefined && resolveChartLongNoteMode(chart) === recordedMode) return chart;
  if (recordedMode !== undefined)
    return chart.sourceFormat === 'bms'
      ? { ...chart, bms: { ...chart.bms, lnMode: recordedMode } }
      : { ...chart, bmson: { ...chart.bmson, info: { ...chart.bmson.info, lnType: recordedMode } } };
  const mode = ctx.options.longNoteMode ?? 'LN';
  if (mode === 'LN') return chart;
  return applyUndefinedLongNoteMode(chart, LONG_NOTE_MODE_VALUES[mode]);
}

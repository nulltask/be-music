import { withChartOverrides } from './resolved-chart-overrides.ts';
import { measurePosition, removeScrollChanges } from './scroll-modifier.ts';
import { branchChartOptions, conditionalMeasures } from './conditional-branches.ts';
import { createChartInPlay, type ChartFreeze, type ChartInPlay, type SessionPlaybackChart } from './chart-in-play.ts';
import { isLaneObject } from './conditional-shared-objects.ts';
import { linkJudgedZones, moveJudgedZoneNotes } from './judged-zones.ts';
import { createConditionalPlayEnd, type ConditionalPlayContent } from './conditional-end.ts';
import {
  conditionalClock,
  createConditionalPlay,
  isConditionalChangeInPlay,
  keepsJudgedHead,
  keepsJudgedTail,
  rememberPlace,
  timeConditionalBlocks,
  type ConditionalPlay,
} from './conditional-play.ts';
import {
  createNoteSettler,
  endBehindHead,
  type NoteSettlerInput,
  type SettledCharts,
  type TailPlace,
} from './conditional-settled-notes.ts';
import {
  buildChartOptionTimeline,
  compileChartOptions,
  compileChartPlayOptions,
  resolveChart,
  createBeatResolver,
  createTimingResolver,
  createBeatAtSecondsResolverFromTimingResolver,
  isInvisibleNoteChannel,
  isPlayLaneSoundChannel,
  isReversingBPMEvent,
  type ChartOptionDiagnostic,
  type ChartOptionProgram,
  type ChartPlayOptionProgram,
  type PlayerChartPlayOptions,
  type ResolvedChart,
  type TempoReversalPoint,
} from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { resolveEffectiveBattleMode } from './battle-mode.ts';
import { preparePlaybackChart, resolveChartTextEndSeconds, type PreparedPlaybackChartData } from './bootstrap.ts';
import { chartNotesCopies } from './chart-notes-options.ts';
import { arrangeChartPlayLanes } from './chart-play-lanes.ts';
import { CHART_ADD_MINE_MODIFIER, resolveChartPlayProgram } from './chart-play-options.ts';
import { appendShadowedNoteTriggers, collectRealtimeAudioTriggers } from './engine-audio.ts';
import {
  collectRealtimeAudioVolumeEvents,
  formatRandomPatternSummary,
  reportLoadProgress,
  resolveEngineChart,
  resolvePlayerChart,
} from './engine-preparation.ts';
import { emitPlayerLog } from './engine-trace.ts';
import type { PlayerOptions } from './engine-types.ts';
import { clampExtraNoteDepth } from './extra-note-modifier.ts';
import { toJudgeUs } from './judge-core-score.ts';
import { resolvePracticePlayWindow } from './practice.ts';
import { applySevenToNine } from './seven-to-nine.ts';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import { isSideChannel, isTwoPlayerChart } from './two-player.ts';

/**
 * The chart half of a play session (`play-session.ts`): the chart's own play options, the playable chart and the checks
 * that a host-prepared chart carries the options the player picked.
 */

/**
 * A copy of the options for one run, with the calibration a host-prepared chart was built with filled in where the
 * player left it unset. The run may change its copy (LR2's automatic judge timing does), never the caller's.
 */
export function withPreparedChartCalibration(options: PlayerOptions): PlayerOptions {
  const run = { ...options };
  run.scrollModifier ??= run.preparedChart?.scrollModifierApplied;
  run.scrollSection ??= run.preparedChart?.scrollSection;
  run.scrollRate ??= run.preparedChart?.scrollRate;
  run.sevenToNinePattern ??= run.preparedChart?.sevenToNinePattern;
  run.sevenToNineType ??= run.preparedChart?.sevenToNineType;
  run.hRandomThresholdBPM ??= run.preparedChart?.sevenToNineThresholdBPM;
  return run;
}

export interface SessionChartPlay {
  readonly program: ChartPlayOptionProgram;
  readonly diagnostics: readonly ChartOptionDiagnostic[];
  /** The player's choices the program honoured, for the replay; none when the host supplied the program. */
  readonly playerOptions: PlayerChartPlayOptions | undefined;
}

/** The chart's own play options (`#OPTION`): the host's effective program, or compiled from the chart here. */
export function resolveSessionChartPlay(resolvedChart: ResolvedChart, options: PlayerOptions): SessionChartPlay {
  // A host providing the effective program also supplies its player options through recordReplay.
  if (options.chartPlayOptionProgram !== undefined)
    return { program: structuredClone(options.chartPlayOptionProgram), diagnostics: [], playerOptions: undefined };
  return resolveChartPlayProgram(
    compileChartPlayOptions(buildChartOptionTimeline(resolvedChart.source, resolvedChart.timing)),
    options.playerChartPlayOptions,
    { playVariant: resolvedChart.playVariant, course: options.course !== undefined },
  );
}

/** The options {@link preparePlaybackChart} builds a play's notes with. */
export function playbackChartPreparationOptions(
  options: PlayerOptions,
  chartPlayOptions: ChartPlayOptionProgram,
): Parameters<typeof preparePlaybackChart>[1] {
  return {
    laneModeExtension: options.laneModeExtension,
    longNoteModifier: options.longNoteModifier,
    longNoteRate: options.longNoteRate,
    battleMode: options.battleMode,
    dBattleScratch: options.dBattleScratch,
    practice: options.practice,
    judgeRuleset: options.judgeRuleset,
    autoScratch: options.autoScratch,
    autoScratch1P: options.autoScratch1P,
    autoScratch2P: options.autoScratch2P,
    lr2ExtraMode: options.lr2ExtraMode,
    lr2ExtraLevel: options.lr2ExtraLevel,
    lr2Mania: options.lr2Mania,
    speed: options.speed,
    course: options.course,
    extraNoteDepth: options.extraNoteDepth,
    extraNoteScratch: options.extraNoteScratch,
    openingMeasureSeconds: options.openingMeasureSeconds,
    longNoteModifierPlacements: options.longNoteModifierPlacements,
    longNoteOverride: options.longNoteOverride,
    mineModifier: options.mineModifier,
    mineModifierPlacements: options.mineModifierPlacements,
    recordedObjects: options.recordedObjects,
    scrollModifier: options.scrollModifier,
    scrollSection: options.scrollSection,
    scrollRate: options.scrollRate,
    scrollModifierTimeline: options.scrollModifierTimeline,
    conditionalChart: options.conditionalChart,
    chartNotes: chartPlayOptions.options.notes,
  };
}

/**
 * The play's notes: the host's `preparedChart`, or extracted here. Without a host-prepared chart, `arrangesLanes` applies
 * the chart's own lane arrangement in place of the player's, as the browser host does (#932).
 */
export function resolveSessionPlaybackChart(
  resolvedChart: ResolvedChart,
  options: PlayerOptions,
  chartPlayOptions: ChartPlayOptionProgram,
  realtimeAudioEndSeconds: number,
  arrangesLanes: boolean,
): PreparedPlaybackChartData {
  // Prefer the host-provided `preparedChart` over running our own extract pass. See `PlayerOptions.preparedChart`
  // for the why — sharing the playable / landmine / invisible note arrays with the renderer eliminates a whole
  // class of "view and engine each ran `extractTimedNotes` with subtly different arguments and the parallel
  // arrays drifted" bugs.
  const playbackChart =
    options.preparedChart ??
    preparePlaybackChart(
      resolvedChart,
      playbackChartPreparationOptions(options, chartPlayOptions),
      realtimeAudioEndSeconds,
      Math.random,
    );
  if (arrangesLanes && chartPlayOptions.options.random !== undefined)
    arrangeChartPlayLanes(
      [playbackChart.notes, playbackChart.landmineNotes, playbackChart.invisibleNotes],
      chartPlayOptions.options.random,
      playbackChart.laneDisplayMode === 'FOOTPEDAL' ? '7' : playbackChart.resolvedChart.playVariant,
      Math.random,
    );
  // The lanes are final here, whoever arranged them.
  linkJudgedZones(playbackChart);
  return playbackChart;
}

/**
 * Where a play starts, and where a looping PRACTICE play goes back to. `chartStartSeconds` is the earliest second of the
 * play: 0, or below it for a play that starts before its chart.
 */
export function resolveSessionStart(
  options: Pick<PlayerOptions, 'startAtSeconds' | 'practice' | 'openingMeasureSeconds'>,
  playbackChart: Pick<
    PreparedPlaybackChartData,
    'resolvedChart' | 'practicePlayStartSeconds' | 'practiceLoopStartSeconds'
  >,
): { chartStartSeconds: number; startAtSeconds: number; practiceLoopStartSeconds: number } {
  const lead = options.openingMeasureSeconds ?? 0;
  const chartStartSeconds = Number.isFinite(lead) && lead > 0 ? -lead : 0;
  // PRACTICE starts at the head of the bar before its range's (#954; beatoraja's `starttimeoffset` is 1000 ms).
  const requested =
    options.startAtSeconds ??
    (options.practice !== undefined
      ? (playbackChart.practicePlayStartSeconds ??
        resolvePracticePlayWindow(playbackChart.resolvedChart, options.practice, {
          startMs: Math.max(0, Math.trunc(options.practice.startMs)),
          endMs: Math.max(0, Math.trunc(options.practice.startMs)) + 1000,
        }).firstStartSeconds)
      : 0);
  const startAtSeconds = Number.isFinite(requested) && requested > 0 ? requested : chartStartSeconds;
  const practiceLoopStartSeconds =
    options.startAtSeconds === undefined && playbackChart.practiceLoopStartSeconds !== undefined
      ? Math.max(chartStartSeconds, playbackChart.practiceLoopStartSeconds)
      : startAtSeconds;
  return { chartStartSeconds, startAtSeconds, practiceLoopStartSeconds };
}

/**
 * Background audio: every sound that is not a play lane's — a play lane's keysound is the judge strategy's to play (on
 * the player's press, or AUTO play's own note keysounds).
 */
export function collectBackgroundTriggers(
  resolvedChart: ResolvedChart,
  mode: 'auto' | 'manual',
): ReturnType<typeof collectRealtimeAudioTriggers> {
  const triggers = collectRealtimeAudioTriggers(resolvedChart, (channel) => !isPlayLaneSoundChannel(channel));
  // An LRX chain note tied to a note sounds after the press that sounds that note (`chainSounds`), not at its own time.
  // AUTO play sounds every note at its time, which puts each chain note at its own time: it stays background audio.
  if (mode === 'auto') return triggers;
  const chained = new Set(resolvedChart.notes.flatMap((note) => note.chainSounds?.map((sound) => sound.event) ?? []));
  return chained.size > 0 ? triggers.filter((trigger) => !chained.has(trigger.event)) : triggers;
}

/** Throws unless the chart carries the battle mode and LR2 EXTRA mode the player picked. */
export function assertPreparedBattleOptions(playbackChart: PreparedPlaybackChartData, options: PlayerOptions): void {
  const resolvedChart = playbackChart.resolvedChart;
  const battleRequested = options.battleMode ?? playbackChart.battleMode ?? 'OFF';
  // A chart that copies itself onto the 2P side replaced the player's battle conversion (#932).
  const expectedBattle = chartNotesCopies(playbackChart.chartNotes)
    ? 'OFF'
    : resolveEffectiveBattleMode(
        battleRequested,
        options.judgeRuleset ?? 'lr2',
        playbackChart.battleSourceVariant ?? resolvedChart.playVariant,
        options.course !== undefined,
        resolvedChart.sourceFormat === 'bms' ? resolvedChart.source.bms.player : undefined,
      );
  if ((playbackChart.battleMode ?? 'OFF') !== expectedBattle)
    throw new RangeError('The shared prepared chart must include the selected battle mode.');
  const lr2ExtraRequested = options.lr2ExtraMode ?? playbackChart.lr2ExtraMode ?? false;
  if ((playbackChart.lr2ExtraMode ?? false) !== (lr2ExtraRequested && options.course === undefined))
    throw new RangeError('The shared prepared chart must include the selected LR2 EXTRA mode.');
  if (lr2ExtraRequested && options.lr2ExtraLevel !== undefined && playbackChart.lr2ExtraLevel !== options.lr2ExtraLevel)
    throw new RangeError('The shared prepared chart must include the selected LR2 EXTRA level.');
}

/** Applies beatoraja's 7-to-9 conversion to a chart prepared here, or checks that a host-prepared chart has it. */
export function applySessionSevenToNine(playbackChart: PreparedPlaybackChartData, options: PlayerOptions): void {
  if (!options.preparedChart) {
    if (options.sevenToNinePattern !== undefined || options.sevenToNineType !== undefined)
      applySevenToNine(playbackChart, options);
    return;
  }
  if (
    (options.sevenToNinePattern !== undefined &&
      options.sevenToNinePattern !== (playbackChart.sevenToNinePattern ?? 0)) ||
    (options.sevenToNineType !== undefined && options.sevenToNineType !== (playbackChart.sevenToNineType ?? 0)) ||
    (options.hRandomThresholdBPM !== undefined &&
      options.hRandomThresholdBPM !== (playbackChart.sevenToNineThresholdBPM ?? 120))
  )
    throw new RangeError('Prepared 7-to-9 conversion does not match selected options.');
}

/** Throws unless the chart carries the EXTRA note, scroll, long-note and mine modifiers the player picked. */
export function assertPreparedChartModifiers(
  playbackChart: PreparedPlaybackChartData,
  options: Pick<
    PlayerOptions,
    'extraNoteDepth' | 'extraNoteScratch' | 'scrollModifier' | 'longNoteModifier' | 'longNoteOverride' | 'mineModifier'
  >,
): void {
  const extraDepth = clampExtraNoteDepth(options.extraNoteDepth ?? playbackChart.extraNoteDepth ?? 0);
  const extraScratch = options.extraNoteScratch ?? playbackChart.extraNoteScratch ?? false;
  if ((playbackChart.extraNoteDepth ?? 0) !== extraDepth || (playbackChart.extraNoteScratch ?? false) !== extraScratch)
    throw new RangeError('The shared prepared chart must include the selected EXTRA note options.');
  if ((options.scrollModifier ?? 'OFF') !== (playbackChart.scrollModifierApplied ?? 'OFF'))
    throw new RangeError('The shared prepared chart must include the selected scroll modifier.');
  if (
    options.longNoteModifier?.startsWith('ADD_') &&
    playbackChart.longNoteModifierApplied !== options.longNoteModifier
  )
    throw new RangeError('The shared prepared chart must include the selected long-note modifier.');
  if ((options.longNoteOverride ?? 'AUTO') !== (playbackChart.longNoteOverrideApplied ?? 'AUTO'))
    throw new RangeError('The shared prepared chart must include the selected Long Note Override.');
  if (options.mineModifier?.startsWith('ADD_') && playbackChart.mineModifierApplied !== options.mineModifier)
    throw new RangeError('The shared prepared chart must include the selected mine modifier.');
}

/** Mine REMOVE: drops the chart's mines and counts them as the modifier's changes. */
export function removeSessionMines(
  playbackChart: PreparedPlaybackChartData,
  options: Pick<PlayerOptions, 'mineModifier'>,
): void {
  if (options.mineModifier !== 'REMOVE') return;
  // KaleidBeat potions stay, with the dummy potions; a dummy mine leaves with the mines without counting as one.
  const removed = playbackChart.landmineNotes.filter((mine) => mine.potion !== true && mine.dummy !== true).length;
  playbackChart.mineModifierChangeCount = (playbackChart.mineModifierChangeCount ?? 0) + removed;
  // Keep the shared array identity when the host prepared the chart before choosing REMOVE.
  for (const mines of new Set([playbackChart.landmineNotes, playbackChart.renderLandmineNotes])) {
    const kept = mines.filter((mine) => mine.potion === true);
    mines.length = 0;
    mines.push(...kept);
  }
}

/** LR2 dispatches generated measure lines through bar 999, even beyond the last authored note. */
function isFinalReversalEvent(chart: ResolvedChart, reversal: TempoReversalPoint): boolean {
  for (let measure = 999; measure >= 0; measure--) {
    if (chart.timing.beatToSeconds(chart.beatResolver.measureToBeat(measure)) > reversal.seconds) return false;
  }
  let foundReversal = false;
  for (const event of chart.sortedEvents) {
    const seconds = chart.timing.eventToSeconds(event);
    if (seconds < reversal.seconds) continue;
    if (seconds > reversal.seconds) return false;
    const channel = event.channel.toUpperCase();
    if (['01', '02', '03', '04', '06', '07', '0A'].includes(channel)) continue;
    if (channel !== '08' || foundReversal) return false;
    if (isReversingBPMEvent(chart.source, event)) foundReversal = true;
  }
  return foundReversal;
}

function reversalSongEnd(
  chart: ResolvedChart,
  playback: PreparedPlaybackChartData,
  auto: boolean,
  durations?: ReadonlyMap<string, number>,
): number {
  if (isFinalReversalEvent(chart, chart.reversal!)) return -Infinity;
  let end = 0;
  // The song has no notes of a `#CONDITIONAL` branch not taken.
  for (const note of playback.notes)
    if (note.conditionalHidden !== true) end = Math.max(end, (note.endSeconds ?? note.seconds) + 2);
  for (const mine of playback.landmineNotes) if (mine.conditionalHidden !== true) end = Math.max(end, mine.seconds + 2);
  for (const trigger of chart.sampleTriggers) {
    if (trigger.channel === '01' || (auto && !isInvisibleNoteChannel(trigger.channel))) {
      end = Math.max(end, trigger.seconds + (durations?.get(trigger.sampleKey) ?? 0));
    }
  }
  if (auto) for (const cues of [chart.bga.base, chart.bga.layer]) end = Math.max(end, cues.at(-1)?.seconds ?? 0);
  return end;
}

export interface SessionReversal {
  readonly reversalAnchor?: TempoReversalPoint;
  /** LR2 checks this deadline once, immediately after dispatching the reversing event. */
  readonly reversalEndSeconds?: number;
}

/** The LR2 negative-BPM reversal (#134): where the play anchors it, and the deadline a live play ends at. */
export async function resolveSessionReversal(
  playbackChart: PreparedPlaybackChartData,
  options: PlayerOptions,
  auto: boolean,
  replay: boolean,
  beatAtSeconds: (seconds: number) => number,
): Promise<SessionReversal> {
  const resolvedChart = playbackChart.resolvedChart;
  const reversal = resolvedChart.reversal;
  if (reversal === undefined) return {};
  const reversalEndSeconds =
    !replay && !options.practice
      ? reversalSongEnd(
          resolvedChart,
          playbackChart,
          auto,
          auto ? await loadReversalDurations(resolvedChart, options) : undefined,
        )
      : undefined;
  const activationSeconds = replay
    ? options.replayReversalActivationUs === undefined
      ? reversal.seconds
      : options.replayReversalActivationUs / 1e6
    : undefined;
  return {
    reversalAnchor: {
      seconds: activationSeconds ?? Infinity,
      beat: activationSeconds === undefined ? reversal.beat : beatAtSeconds(activationSeconds),
    },
    ...(reversalEndSeconds !== undefined ? { reversalEndSeconds } : {}),
  };
}

/**
 * Where chart text keeps a play going past its last note: a second after the last option cue before the reversal, or
 * after a NONSTOP stage's last text cue. PRACTICE and a chart with a fixed end (LRX) end where their notes do.
 */
export function resolveTextPlaybackEndSeconds(
  chartOptions: Pick<ChartOptionProgram, 'cues'>,
  { fixedEnd, chartInPlay }: { readonly fixedEnd?: boolean | undefined; readonly chartInPlay: ChartFreeze },
  options: Pick<PlayerOptions, 'practice' | 'chartTextStages'>,
): number {
  if (options.practice !== undefined || fixedEnd === true) return 0;
  const freezeUs = chartInPlay.freezeSeconds * 1_000_000;
  const finalOptionCue = chartOptions.cues.filter((cue) => cue.timeUs <= freezeUs).at(-1);
  let end = finalOptionCue ? finalOptionCue.timeUs / 1_000_000 + 1 : 0;
  for (const stage of options.chartTextStages ?? []) {
    const last = stage.timeline.cues.filter((cue) => cue.seconds <= (stage.freezeSeconds ?? Infinity)).at(-1);
    if (last) end = Math.max(end, Math.min(stage.endSeconds, stage.offsetSeconds + (last.seconds + 1) / stage.rate));
  }
  return end;
}

/** A play's chart, resolved, prepared and checked against the player's options (`prepareSessionChart`). */
export interface SessionChart {
  /** The chart after control flow, as the engine plays it. */
  readonly resolvedJSON: BeMusicJSON;
  readonly randomPatternSummary: string | undefined;
  /** The chart's notes; its `resolvedChart` is the chart played: arranged, converted and with its modifiers applied. */
  readonly playbackChart: SessionPlaybackChart;
  /** What a `#CONDITIONAL` branch can change about the chart. */
  readonly chartInPlay: ChartInPlay;
  /** The chart the play starts on, as the host's audio and the no-TUI trace take it. */
  readonly startChart: ResolvedChart;
  readonly chartPlay: SessionChartPlay;
  readonly chartOptions: ChartOptionProgram;
  /** The `97` / `98` volume changes: those of every branch on a chart with `#CONDITIONAL` blocks. */
  readonly volumeEvents: ReturnType<typeof collectRealtimeAudioVolumeEvents>;
  readonly backgroundTriggers: ReturnType<typeof collectRealtimeAudioTriggers>;
  readonly beatAtSeconds: (seconds: number) => number;
  readonly chartStartSeconds: number;
  readonly startAtSeconds: number;
  readonly practiceLoopStartSeconds: number;
  readonly reversalAnchor?: TempoReversalPoint;
  /**
   * The chart's KaleidBeat `#CONDITIONAL` blocks, when the host plays them (`PlayerOptions.conditionalChart`): the 1P
   * player's in a two-player play.
   */
  readonly conditional?: ConditionalPlay;
  /** The blocks as the 2P player of a two-player play plays them. */
  readonly conditional2P?: ConditionalPlay;
  /** The chart of the branches in play, on a chart with `#CONDITIONAL` blocks: resolved again after each choice. */
  readonly readBranchChart?: () => ResolvedChart;
}

/**
 * Resolves a play's chart and prepares its notes. Without a host-prepared chart (the terminal) this applies the
 * chart's own ADDMINE to `options` (the run's copy) and its lane arrangement, as the browser host does (#932).
 */
export async function prepareSessionChart(
  json: BeMusicJSON,
  options: PlayerOptions,
  mode: 'auto' | 'manual',
): Promise<SessionChart> {
  reportLoadProgress(options, 0.02, 'Resolving chart...');
  const controlFlowResolution = resolvePlayerChart(json, options);
  const resolvedJSON = controlFlowResolution.resolvedJSON;
  options.onResolvedChart?.(resolvedJSON);
  const randomPatternSummary = formatRandomPatternSummary(controlFlowResolution.randomPatterns);
  const replay = options.replayInputs !== undefined;
  const sourceChart = options.preparedChart?.resolvedChart ?? resolveEngineChart(resolvedJSON, options);
  const chartPlay = resolveSessionChartPlay(sourceChart, options);
  // A replay's recorded notes already hold the chart's ADDMINE and arrangement.
  const preparesChartPlayOptions = options.preparedChart === undefined && !replay;
  if (preparesChartPlayOptions && chartPlay.program.options.addMine === true)
    options.mineModifier = CHART_ADD_MINE_MODIFIER;
  const defaultVolumeEvents = collectRealtimeAudioVolumeEvents(sourceChart);
  const realtimeAudioEndSeconds =
    options.audio === false
      ? 0
      : Math.max(
          collectRealtimeAudioTriggers(sourceChart, (channel) => !isPlayLaneSoundChannel(channel)).at(-1)?.seconds ?? 0,
          defaultVolumeEvents.at(-1)?.seconds ?? 0,
        );
  const playbackChart = resolveSessionPlaybackChart(
    sourceChart,
    options,
    chartPlay.program,
    realtimeAudioEndSeconds,
    preparesChartPlayOptions,
  );
  const { chartStartSeconds, startAtSeconds, practiceLoopStartSeconds } = resolveSessionStart(options, playbackChart);
  const all = playbackChart.conditionalTimeline;
  const dynamicReversal = all?.events.some((event) => isReversingBPMEvent(all, event));
  // An alternative may remove the default reversal. Gate these sounds at dispatch instead.
  const withoutSoundCut = (chart: ResolvedChart): ResolvedChart =>
    dynamicReversal ? withChartOverrides(chart, { reversal: undefined }) : chart;
  const backgroundTriggers = collectBackgroundTriggers(withoutSoundCut(playbackChart.resolvedChart), mode);
  assertPreparedBattleOptions(playbackChart, options);
  applySessionSevenToNine(playbackChart, options);
  assertPreparedChartModifiers(playbackChart, options);
  // From here on the chart is the one played: arranged, converted and with its modifiers applied.
  const resolvedChart = playbackChart.resolvedChart;
  const compiledOptions =
    options.chartOptionProgram === undefined
      ? compileChartOptions(buildChartOptionTimeline(resolvedChart.source, resolvedChart.timing))
      : { program: structuredClone(options.chartOptionProgram), diagnostics: [] };
  for (const diagnostic of [
    ...compiledOptions.diagnostics,
    ...chartPlay.diagnostics,
    ...(options.chartOptionDiagnostics ?? []),
  ])
    emitPlayerLog(options, 'warn', 'chart.option', { ...diagnostic });
  const defaultBeat = createBeatAtSecondsResolverFromTimingResolver(resolvedChart.timing, chartStartSeconds);
  const reversal = dynamicReversal
    ? conditionalReversal(options, replay, defaultBeat)
    : await resolveSessionReversal(playbackChart, options, mode === 'auto', replay, defaultBeat);
  const durations =
    dynamicReversal && !options.practice && mode === 'auto' && !replay
      ? await loadReversalDurations(resolvedChart, options)
      : undefined;
  removeSessionMines(playbackChart, options);
  // BMS duplicate keysounds play as BGM. bmson layers belong to the judged note's input instead.
  const shadowedTriggers = appendShadowedNoteTriggers(
    backgroundTriggers,
    withoutSoundCut(resolvedChart),
    resolvedJSON.sourceFormat === 'bmson' ? undefined : playbackChart.shadowedNotes,
  );
  const conditionals = createSessionConditionalPlays(playbackChart, options, mode);
  const { conditional, conditional2P } = conditionals;
  const fixedReversal = dynamicReversal ? undefined : sourceChart.reversal;
  const branchChanges = followBranchChanges(playbackChart, conditional, fixedReversal);
  const volumeEvents = branchChanges?.volumeEvents ?? defaultVolumeEvents;
  const inPlay = createChartInPlay({
    reversal: { point: resolvedChart.reversal, endSeconds: reversal.reversalEndSeconds },
    readJudgeRankChanges: branchChanges?.readJudgeRankChanges ?? (() => sourceChart.judgeRank.changes),
    conditional,
  });
  // The branches' objects are placed by the variant from before a battle option converted the chart.
  const branchOptions = branchChartOptions(resolvedChart, playbackChart.battleSourceVariant);
  const branchSource = all ?? options.conditionalChart;
  const readBranchChart =
    conditional && branchSource && createBranchChartReader(branchSource, conditional, branchOptions);
  let beatAtSeconds = resolveBranchBeatClock(playbackChart, conditional, defaultBeat);
  if (conditional && all)
    beatAtSeconds = followBranchTiming(all, conditional, conditional2P, {
      playbackChart,
      options,
      start: { chartStartSeconds, startAtSeconds, practiceLoopStartSeconds },
      defaultBeat,
      backgroundTriggers,
      shadowedTriggers,
      chartOptions: compiledOptions.program,
      readBranchChart: readBranchChart!,
      ...(conditional2P !== undefined
        ? { readBranchChart2P: createBranchChartReader(all, conditional2P, branchOptions) }
        : {}),
      onRebuilt: (active, beatAt) => {
        branchChanges?.moveToClock(active.timing);
        if (!dynamicReversal) return;
        const point = active.timing.reversal;
        inPlay.setReversal(
          point && !replay && !options.practice
            ? {
                point,
                // Read at the reversal: by then the blocks ahead of it have switched both players' notes.
                get endSeconds() {
                  return reversalSongEnd(active, playbackChart, mode === 'auto', durations);
                },
              }
            : { point },
        );
        const { reversalAnchor } = reversal;
        if (replay && reversalAnchor && Number.isFinite(reversalAnchor.seconds))
          reversalAnchor.beat = beatAt(reversalAnchor.seconds);
      },
    });
  if (conditional && !options.practice)
    conditional.playEndSeconds = createSessionPlayEnd(
      conditional,
      {
        playbackChart,
        chartInPlay: inPlay.chart,
        backgroundTriggers,
        volumeEvents,
        chartOptions: compiledOptions.program,
        conditional2P,
        readBranchChart: readBranchChart ?? (() => resolvedChart),
      },
      options,
    );
  return {
    ...conditionals,
    resolvedJSON,
    randomPatternSummary,
    playbackChart,
    chartInPlay: inPlay.chart,
    startChart: resolvedChart,
    ...(readBranchChart !== undefined ? { readBranchChart } : {}),
    chartPlay,
    chartOptions: compiledOptions.program,
    volumeEvents,
    backgroundTriggers,
    beatAtSeconds,
    chartStartSeconds,
    startAtSeconds,
    practiceLoopStartSeconds,
    ...(reversal.reversalAnchor !== undefined ? { reversalAnchor: reversal.reversalAnchor } : {}),
  };
}

/**
 * Puts the notes, sounds and options of a play on the clock of the branches in play: `conditional.rebuildTiming` moves
 * them after each choice, and back when the play starts over. Returns the beat of a chart second on that clock.
 */
function followBranchTiming(
  all: BeMusicJSON,
  conditional: ConditionalPlay,
  conditional2P: ConditionalPlay | undefined,
  input: {
    readonly playbackChart: PreparedPlaybackChartData;
    readonly options: PlayerOptions;
    readonly start: ReturnType<typeof resolveSessionStart>;
    readonly defaultBeat: (seconds: number) => number;
    readonly backgroundTriggers: SessionChart['backgroundTriggers'];
    readonly shadowedTriggers: ReturnType<typeof appendShadowedNoteTriggers>;
    /** Its cues are replaced by those of the branch. */
    readonly chartOptions: ChartOptionProgram;
    readonly readBranchChart: () => ResolvedChart;
    readonly readBranchChart2P?: () => ResolvedChart;
    /** Called once the clock is that of `active`, the chart of the branches in play. */
    readonly onRebuilt: (active: ResolvedChart, beatAtSeconds: (seconds: number) => number) => void;
  },
): (seconds: number) => number {
  const { playbackChart, options, defaultBeat, backgroundTriggers, shadowedTriggers, readBranchChart2P } = input;
  const { chartStartSeconds, startAtSeconds, practiceLoopStartSeconds } = input.start;
  const { resolvedChart } = playbackChart;
  const blocks = all.prepared!.conditionalBlocks!;
  const rebuildOptions =
    options.chartOptionProgram === undefined &&
    options.replayInputs === undefined &&
    all.events.some((event) => event.channel === 'A6');
  const remove = playbackChart.scrollModifierApplied === 'REMOVE';
  const resize = remove || blocks.some((block) => block.measureLengths);
  const defaultStart = { play: startAtSeconds, loop: practiceLoopStartSeconds };
  const practiceBeats = options.practice && {
    play: defaultBeat(startAtSeconds),
    loop: defaultBeat(practiceLoopStartSeconds),
    end: defaultBeat(playbackChart.totalSeconds),
  };
  const { tails, positions } = conditionalTailPositions(
    playbackChart,
    resize,
    Object.values(practiceBeats ?? {}).filter((beat) => beat >= 0),
  );
  const laidOut = readNotePlaces(playbackChart);
  let currentBeat = defaultBeat;
  let taken: SettledCharts = { chart: resolvedChart, clock: resolvedChart };
  settleSessionNotes(
    playbackChart,
    { conditional, ...(conditional2P !== undefined ? { conditional2P } : {}) },
    {
      all,
      tails,
      sounds: backgroundTriggers
        .filter(({ event }) => isLaneObject(event))
        .map((sound) => ({ event: sound.event, shadowed: shadowedTriggers.has(sound) })),
      readCharts: () => taken,
      ...(readBranchChart2P !== undefined ? { readBranchChart2P } : {}),
    },
  );
  conditional.rebuildTiming = (index) => {
    const selected = index === undefined ? resolvedChart : input.readBranchChart();
    const removed = remove && index !== undefined ? removeScrollChanges(selected, true) : undefined;
    const active = removed?.chart ?? selected;
    if (index !== undefined) rememberReversal(conditional, index, taken.clock, active);
    taken = { chart: selected, clock: active };
    conditional.scrollModifierChanged = removed?.changed;
    const resolver = active.beatResolver;
    const beats = blocks.map(({ measure }) =>
      resolver.measureToBeat(Math.floor(measure), measure - Math.floor(measure)),
    );
    const timing = active.timing;
    if (rebuildOptions)
      input.chartOptions.cues = compileChartOptions(buildChartOptionTimeline(active.source, timing)).program.cues;
    currentBeat = createBeatAtSecondsResolverFromTimingResolver(timing, chartStartSeconds);
    conditional.clockSeconds = beats.map((beat) => timing.beatToSeconds(beat));
    for (const play of [conditional, conditional2P])
      if (play !== undefined) timeConditionalBlocks(play, conditional.clockSeconds);
    if (index === undefined) putNotesBack(laidOut);
    else
      moveNotesToClock(laidOut, conditional, index, {
        active,
        start: resolvedChart,
        from: beats[index]!,
        resize,
        tails,
      });
    moveJudgedZoneNotes(playbackChart.scorableNotes);
    if (resize) {
      // Measure lengths move the beats too, but not of a note judged early. The playfield draws in beat order.
      const { renderNotes, renderLandmineNotes, renderInvisibleNotes } = playbackChart;
      for (const drawn of [renderNotes, renderLandmineNotes, renderInvisibleNotes])
        drawn.sort((left, right) => left.beat - right.beat);
    }
    for (const trigger of backgroundTriggers) {
      if (resize) trigger.beat = resolver.eventToBeat(trigger.event);
      trigger.seconds = timing.eventToSeconds(trigger.event);
    }
    input.onRebuilt(active, currentBeat);
    if (practiceBeats) {
      // Keep the picked objects and rest bars fixed in the score, even when their clock moves.
      const placed = (beat: number): number => {
        const pos = positions.get(beat);
        return pos ? resolver.measureToBeat(...pos) : beat;
      };
      const lastBeat = placed(practiceBeats.end);
      const end = index === undefined ? playbackChart.totalSeconds : timing.beatToSeconds(lastBeat);
      conditional.endSeconds = index === undefined ? undefined : end;
      // A start the host gave is a chart second, not a place in the score. One before the chart is ahead of every block.
      const startOf = (from: 'play' | 'loop'): number =>
        index === undefined || options.startAtSeconds !== undefined || defaultStart[from] < 0
          ? defaultStart[from]
          : timing.beatToSeconds(placed(practiceBeats[from]));
      const start = { play: startOf('play'), loop: startOf('loop') };
      conditional.practiceStart = start;
      const shift = playbackChart.practicePreviewShift;
      if (shift) {
        shift.seconds = end - start.loop;
        shift.beats = lastBeat - currentBeat(start.loop);
      }
    }
  };
  return (seconds) => currentBeat(seconds);
}

/** Keeps the reversal that block `index` changes, for the replay: an input before the block was judged by it. */
function rememberReversal(
  conditional: ConditionalPlay,
  index: number,
  { timing: { reversal: before } }: ResolvedChart,
  { timing: { reversal: after } }: ResolvedChart,
): void {
  if (before === undefined ? after === undefined : after && toJudgeUs(before.seconds) === toJudgeUs(after.seconds))
    return;
  (conditional.previousReversals ??= new Map()).set(index, before?.seconds);
}

/**
 * The volume and `#EXRANKxx` changes of every branch, for a play that takes its branches in `conditional`. `reversal` is
 * the chart's own, where no branch can change it. `undefined` when the chart has no such change or the play evaluates no
 * blocks.
 */
function followBranchChanges(
  { conditionalChanges }: PreparedPlaybackChartData,
  conditional: ConditionalPlay | undefined,
  reversal: ResolvedChart['reversal'],
):
  | {
      volumeEvents: SessionChart['volumeEvents'];
      /** Reads those of the branches in play ({@link ChartInPlay.judgeRankChanges}), when the chart has any. */
      readJudgeRankChanges?: () => ChartInPlay['judgeRankChanges'];
      moveToClock: (timing: ResolvedChart['timing']) => void;
    }
  | undefined {
  if (conditional === undefined || conditionalChanges === undefined) return undefined;
  const volumeEvents = collectRealtimeAudioVolumeEvents({ volumeChanges: conditionalChanges.volume, reversal });
  const judgeRank = conditionalChanges.judgeRank.map((change) => ({ ...change }));
  return {
    volumeEvents,
    ...(judgeRank.length > 0
      ? {
          readJudgeRankChanges: () =>
            judgeRank
              .filter(({ event, seconds }) =>
                isConditionalChangeInPlay(conditional, event.prepared?.conditional, seconds),
              )
              .sort((left, right) => left.seconds - right.seconds),
        }
      : {}),
    moveToClock: (timing) => {
      for (const change of [...volumeEvents, ...judgeRank])
        change.seconds = Math.max(0, timing.eventToSeconds(change.event));
    },
  };
}

/** Where a play with `#CONDITIONAL` blocks ends, as `layOutPlaybackChart` and the session end any other chart. */
function createSessionPlayEnd(
  conditional: ConditionalPlay,
  chart: Pick<
    SessionChart,
    'playbackChart' | 'chartInPlay' | 'backgroundTriggers' | 'volumeEvents' | 'chartOptions' | 'conditional2P'
  > &
    Required<Pick<SessionChart, 'readBranchChart'>>,
  options: PlayerOptions,
): NonNullable<ConditionalPlay['playEndSeconds']> {
  const { playbackChart, chartInPlay, chartOptions, readBranchChart } = chart;
  // A play without a host-prepared chart also waits for its sounds (`realtimeAudioEndSeconds`).
  const waitsForSounds = options.preparedChart === undefined && options.audio !== false;
  const content: ConditionalPlayContent = {
    notes: playbackChart.notes,
    // As `ResolvedChart.lastNoteSeconds`, an invisible object counts.
    objects: [playbackChart.landmineNotes, playbackChart.invisibleNotes],
    ...(waitsForSounds
      ? { sounds: [...chart.backgroundTriggers, ...chart.volumeEvents] }
      : { hostSounds: chart.backgroundTriggers }),
    changeTags: (options.conditionalChart?.events ?? []).flatMap((event) =>
      event.prepared?.conditional && (event.channel === '99' || event.channel === 'A6')
        ? [event.prepared?.conditional]
        : [],
    ),
    changesEnd: () =>
      Math.max(
        resolveChartTextEndSeconds(readBranchChart()),
        resolveTextPlaybackEndSeconds(chartOptions, { chartInPlay }, options),
      ),
  };
  return createConditionalPlayEnd(conditional, content, chart.conditional2P);
}

/**
 * The chart of `all` with the branches `conditional` took, a block yet to pick counting as its `#DEFAULT`. The measures and
 * the tempo are those of its clock, the 1P player's in a two-player play.
 */
function resolveBranchChart(
  all: BeMusicJSON,
  conditional: ConditionalPlay,
  options: ReturnType<typeof branchChartOptions>,
): ResolvedChart {
  const clock = conditionalClock(conditional);
  return resolveChart(
    {
      ...all,
      measures: conditionalMeasures(all, clock.selections),
      events: all.events.filter(({ channel, prepared: { conditional: tag } = {} }) => {
        if (tag === undefined) return true;
        const { selections, blocks } = isTempoChannel(channel) ? clock : conditional;
        return tag.branch === (selections[tag.block] ?? blocks[tag.block]!.defaultBranch);
      }),
    },
    options,
  );
}

/** Reads {@link resolveBranchChart}, which it works out once for each choice. */
function createBranchChartReader(
  ...[all, conditional, options]: Parameters<typeof resolveBranchChart>
): () => ResolvedChart {
  let chart: ResolvedChart | undefined;
  let revisions: readonly (number | undefined)[] = [];
  return () => {
    const now = [conditional.revision, conditionalClock(conditional).revision];
    if (chart === undefined || now.some((revision, index) => revision !== revisions[index])) {
      chart = resolveBranchChart(all, conditional, options);
      revisions = now;
    }
    return chart;
  };
}

/** Whether the objects of `channel` move the chart's clock: BPM changes and STOPs. */
function isTempoChannel(channel: string): boolean {
  return channel === '03' || channel === '08' || channel === '09';
}

/** Lets each player settle the notes at each choice, in a chart whose tags do not tell which are in play. */
function settleSessionNotes(
  { conditionalCandidates: candidates }: PreparedPlaybackChartData,
  { conditional, conditional2P }: Pick<SessionChart, 'conditional' | 'conditional2P'>,
  {
    all,
    tails,
    sounds,
    readCharts,
    readBranchChart2P,
  }: Pick<NoteSettlerInput, 'all' | 'tails' | 'sounds'> & {
    readonly readCharts: () => SettledCharts;
    readonly readBranchChart2P?: () => ResolvedChart;
  },
): void {
  if (candidates === undefined) return;
  for (const play of [conditional, conditional2P]) {
    if (play === undefined) continue;
    play.settleNotes = createNoteSettler(play, {
      all,
      candidates,
      tails,
      // The sounds follow the 1P player's branches, as the clock does.
      ...(play === conditional
        ? { sounds, resolveCharts: readCharts }
        : { resolveCharts: () => ({ chart: readBranchChart2P!(), clock: readCharts().clock }) }),
    });
  }
}

type ClockedNote = TimedPlayableNote | TimedLandmineNote;

/** The beats and seconds a note was laid out at, before any branch moved it. */
type NotePlace = Pick<TimedPlayableNote, 'beat' | 'seconds' | 'endBeat' | 'endSeconds' | 'visibleUntilBeat'>;

function readNotePlaces(playbackChart: PreparedPlaybackChartData): Map<ClockedNote, NotePlace> {
  const places = new Map<ClockedNote, NotePlace>();
  for (const notes of [
    playbackChart.notes,
    playbackChart.landmineNotes,
    playbackChart.invisibleNotes,
    playbackChart.dummyNotes ?? [],
  ]) {
    for (const note of notes) {
      const { beat, seconds } = note;
      const { endBeat, endSeconds, visibleUntilBeat }: Partial<NotePlace> = 'endBeat' in note ? note : {};
      places.set(note, { beat, seconds, endBeat, endSeconds, visibleUntilBeat });
    }
  }
  return places;
}

/**
 * Puts the notes back where they were laid out. Their beats alone do not tell: a generator that works in time, as LR2's
 * ADD LONGNOTES and ADD MINES do, can end or place one during a STOP, which is a single beat, or before the chart.
 */
function putNotesBack(places: ReadonlyMap<ClockedNote, NotePlace>): void {
  for (const [note, { beat, seconds, endBeat, endSeconds, visibleUntilBeat }] of places) {
    note.beat = beat;
    note.seconds = seconds;
    if (!('endBeat' in note)) continue;
    note.endBeat = endBeat;
    note.endSeconds = endSeconds;
    note.visibleUntilBeat = visibleUntilBeat;
  }
}

/**
 * Moves the notes from beat `from` on to the clock of `active`, the chart with the branches taken at block `index`. With
 * `resize`, where measure lengths change, `tails` places the long notes' ends again. `start` is the chart the notes were
 * laid out on.
 */
function moveNotesToClock(
  places: ReadonlyMap<ClockedNote, NotePlace>,
  conditional: ConditionalPlay,
  index: number,
  {
    active,
    start,
    from,
    resize,
    tails,
  }: {
    active: ResolvedChart;
    start: ResolvedChart;
    from: number;
    resize: boolean;
    tails: ReadonlyMap<object, TailPlace>;
  },
): void {
  const { beatResolver: resolver, timing } = active;
  const placeHead = (note: ClockedNote, laidOut: NotePlace): number => {
    if (!resize) return note.beat;
    const beat = resolver.eventToBeat(note.event);
    // The event of a note placed by time has a rounded position.
    return beat === start.beatResolver.eventToBeat(note.event) ? laidOut.beat : beat;
  };
  for (const [note, laidOut] of places) {
    // A head judged before its block switched keeps its time; its tail is still ahead and follows the clock.
    const headJudged = keepsJudgedHead(conditional, note);
    const beat = placeHead(note, laidOut);
    if (beat >= from && !headJudged) {
      note.beat = beat;
      const seconds = secondsOnClock(timing, beat, start.timing, laidOut);
      if (seconds !== note.seconds) {
        (conditional.movedAtSeconds ??= new Map()).set(note, conditional.blocks[index]!.seconds);
        // The 2P player takes branches of their own.
        const isOther = conditional.shared !== undefined && isSideChannel(note.channel, 2);
        rememberPlace(isOther ? conditional.shared!.second : conditional, note, index);
      }
      note.seconds = seconds;
    }
    // A long note can start before the block and end after it.
    if (!('endBeat' in note) || note.endBeat === undefined) continue;
    const place = tails.get(note);
    const endBeat = place ? resolver.measureToBeat(...place) : note.endBeat;
    if (endBeat < from) continue;
    if (note.visibleUntilBeat === note.endBeat) note.visibleUntilBeat = endBeat;
    note.endBeat = endBeat;
    if (keepsJudgedTail(conditional, note)) continue;
    // One that ended where it starts was judged as a tap, and stays one.
    if (headJudged && note.endSeconds! <= note.seconds) continue;
    const endSeconds = secondsOnClock(timing, endBeat, start.timing, {
      beat: laidOut.endBeat!,
      seconds: laidOut.endSeconds!,
    });
    note.endSeconds = endBehindHead(note, endSeconds, headJudged);
  }
}

/** How far from a STOP's beat an object placed by time can be read, its position rounded to a millionth of a measure. */
const STOP_BEAT_TOLERANCE = 1e-5;
/** The rounding between a second and the second of its beat. */
const ON_BEAT_TOLERANCE_SECONDS = 1e-9;

/**
 * The second of `beat` on the clock of `timing`, for an object laid out at `laidOut` on the clock of `start`. One laid out
 * during a STOP stays as far into the STOP of the new clock, or at its end when that is shorter.
 */
function secondsOnClock(
  timing: ResolvedChart['timing'],
  beat: number,
  start: ResolvedChart['timing'],
  laidOut: Pick<NotePlace, 'beat' | 'seconds'>,
): number {
  const seconds = timing.beatToSeconds(beat);
  const laidOutBeatSeconds = start.beatToSeconds(laidOut.beat);
  const intoStop = laidOut.seconds - laidOutBeatSeconds;
  if (!(intoStop > ON_BEAT_TOLERANCE_SECONDS)) return seconds === laidOutBeatSeconds ? laidOut.seconds : seconds;
  const stop = timing.stopPoints.find((point) => Math.abs(point.beat - beat) < STOP_BEAT_TOLERANCE);
  if (stop === undefined) return seconds;
  const stopStart = timing.beatToSeconds(stop.beat);
  // Not the sum on a clock that did not move it: its last bit can differ.
  if (stopStart === laidOutBeatSeconds && stop.seconds >= intoStop) return laidOut.seconds;
  return stopStart + Math.max(0, Math.min(intoStop, stop.seconds));
}

function conditionalTailPositions(
  playbackChart: PreparedPlaybackChartData,
  resize: boolean,
  practiceBeats: readonly number[],
) {
  const resolvedChart = playbackChart.resolvedChart;
  // REMOVE stores display beats. Recover the original LN endpoint before changing clocks.
  const remove = playbackChart.scrollModifierApplied === 'REMOVE';
  const base = remove ? createBeatResolver(resolvedChart.source) : resolvedChart.beatResolver;
  const originalBeat = remove
    ? createBeatAtSecondsResolverFromTimingResolver(createTimingResolver(resolvedChart.source))
    : undefined;
  // LN tails carry a beat rather than a source event. Recover their original measure fraction once.
  const positions = new Map<number, [number, number]>();
  const place = (key: number): [number, number] => {
    const known = positions.get(key);
    if (known !== undefined) return known;
    const position = measurePosition(base, originalBeat ? originalBeat(resolvedChart.timing.beatToSeconds(key)) : key);
    positions.set(key, position);
    return position;
  };
  const tails = new Map<object, TailPlace>();
  if (resize) {
    for (const beat of practiceBeats) place(beat);
    for (const note of playbackChart.notes) if (note.endBeat !== undefined) tails.set(note, place(note.endBeat));
  }
  return { tails, positions };
}

function conditionalReversal(
  options: PlayerOptions,
  replay: boolean,
  beatAtSeconds: (seconds: number) => number,
): SessionReversal {
  const activationUs = replay ? options.replayReversalActivationUs : Infinity;
  // A replay without the activation mirrors its inputs around the reversal in play, as its re-judging does.
  if (activationUs === undefined) return {};
  const seconds = activationUs / 1e6;
  return { reversalAnchor: { seconds, beat: Number.isFinite(seconds) ? beatAtSeconds(seconds) : 0 } };
}

function loadReversalDurations(chart: ResolvedChart, options: PlayerOptions) {
  return options.loadAudioSampleDurations?.(chart, { baseDir: options.audioBaseDir, signal: options.signal });
}

function resolveBranchBeatClock(
  playbackChart: PreparedPlaybackChartData,
  conditional: ConditionalPlay | undefined,
  defaultBeat: SessionChart['beatAtSeconds'],
): SessionChart['beatAtSeconds'] {
  const branchBeats = Array.from(playbackChart.conditionalTimings ?? [], ([block, choices]) => ({
    block,
    choices: new Map(
      Array.from(
        choices,
        ([branch, timing]) => [branch, createBeatAtSecondsResolverFromTimingResolver(timing)] as const,
      ),
    ),
  }));
  return branchBeats.length === 0
    ? defaultBeat
    : (seconds: number) => {
        if (conditional)
          for (const { block, choices } of branchBeats) {
            const selected = conditional.selections[block];
            if (
              selected === undefined ||
              seconds < conditional.blocks[block]!.seconds ||
              seconds >= (conditional.blocks[block + 1]?.seconds ?? Infinity)
            )
              continue;
            return (choices.get(selected) ?? defaultBeat)(seconds);
          }
        return defaultBeat(seconds);
      };
}

/** Each player's `#CONDITIONAL` blocks: they take their branches by their own values, over their own notes. */
function createSessionConditionalPlays(
  playbackChart: PreparedPlaybackChartData,
  options: PlayerOptions,
  mode: 'auto' | 'manual',
): Pick<SessionChart, 'conditional' | 'conditional2P'> {
  const create = (selections: PlayerOptions['conditionalSelections']): ConditionalPlay | undefined =>
    createConditionalPlay(options.conditionalChart?.prepared?.conditionalBlocks, playbackChart.resolvedChart, {
      auto: mode === 'auto',
      ...(options.conditionalLamp !== undefined ? { lamp: options.conditionalLamp } : {}),
      ...(selections !== undefined ? { forcedSelections: selections } : {}),
    });
  const twoPlayer = isTwoPlayerChart(playbackChart);
  const conditional = create(options.conditionalSelections);
  if (conditional === undefined) return {};
  if (!twoPlayer) return { conditional };
  const conditional2P = create(options.conditionalSelections2P);
  return { conditional, ...(conditional2P !== undefined ? { conditional2P } : {}) };
}

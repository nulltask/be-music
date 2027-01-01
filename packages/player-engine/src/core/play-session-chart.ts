import { withChartOverrides } from './resolved-chart-overrides.ts';
import { measurePosition, removeScrollChanges } from './scroll-modifier.ts';
import { branchChartOptions, conditionalMeasures } from './conditional-branches.ts';
import {
  createChartInPlay,
  type ChartFreeze,
  type ChartInPlay,
  type ReversalInPlay,
  type SessionPlaybackChart,
} from './chart-in-play.ts';
import { chartOfEveryBranch } from './every-branch.ts';
import { isLaneObject } from './conditional-shared-objects.ts';
import { linkJudgedZones, moveJudgedZoneNotes } from './judged-zones.ts';
import { listChartNotes } from './note-lists.ts';
import type { NotePlaceField } from './note-state.ts';
import { createConditionalPlayEnd, type ConditionalPlayContent } from './conditional-end.ts';
import {
  conditionalClock,
  createConditionalPlay,
  endBehindHead,
  isConditionalChangeInPlay,
  keepsJudgedHead,
  keepsJudgedTail,
  timeConditionalBlocks,
  type ConditionalPlay,
} from './conditional-play.ts';
import {
  createNoteSettler,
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
  isPlayLaneSoundChannel,
  isReversingBPMEvent,
  listAutoPlaySounds,
  type ChartOptionDiagnostic,
  type ChartOptionProgram,
  type ChartPlayOptionProgram,
  type PlayerChartPlayOptions,
  type ResolvedChart,
  type TempoReversalPoint,
} from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { withoutUndefined, type EveryField } from '@be-music/shared-utils/core';
import { resolveEffectiveBattleMode } from './battle-mode.ts';
import {
  preparePlaybackChart,
  resolveChartTextEndSeconds,
  type PreparedPlaybackChartData,
  type PreparePlaybackChartOptions,
} from './bootstrap.ts';
import { findChartModifierMismatch, resolveChartModifiers } from './chart-modifiers.ts';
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
import { resolvePracticeChartEndSeconds, resolvePracticePlayWindow } from './practice.ts';
import { applySevenToNine } from './seven-to-nine.ts';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import { isTwoPlayerChart } from './two-player.ts';
import { toMicroseconds } from '../microseconds.ts';

/**
 * The chart half of a play session (`play-session.ts`): the chart's own play options, the playable chart and the checks
 * that a host-prepared chart carries the options the player picked.
 */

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

/**
 * The options {@link preparePlaybackChart} builds a play's notes with. An option added to it does not compile until this
 * names it.
 */
export function playbackChartPreparationOptions(
  options: PlayerOptions,
  chartPlayOptions: ChartPlayOptionProgram,
): PreparePlaybackChartOptions {
  return withoutUndefined<PreparePlaybackChartOptions>({
    ...resolveChartModifiers(options),
    laneModeExtension: options.laneModeExtension,
    practice: options.practice,
    judgeRuleset: options.judgeRuleset,
    autoScratch: options.autoScratch,
    autoScratch1P: options.autoScratch1P,
    autoScratch2P: options.autoScratch2P,
    speed: options.speed,
    course: options.course,
    openingMeasureSeconds: options.openingMeasureSeconds,
    longNoteModifierPlacements: options.longNoteModifierPlacements,
    mineModifierPlacements: options.mineModifierPlacements,
    recordedObjects: options.recordedObjects,
    scrollModifierTimeline: options.scrollModifierTimeline,
    conditionalChart: options.conditionalChart,
    chartNotes: chartPlayOptions.options.notes,
    // The host's own keys and side: a play it leaves to the engine has the default ones.
    laneKeys: undefined,
    playSide: undefined,
    // LR2 copies the 1P's mines to the 2P player where both picked one lane option, and a play left to the engine has none
    // to pick. A replay's 2P player has the mines it recorded.
    twoPlayerMines: options.recordedObjects?.mines.some(({ channel }) => channel.startsWith('2')) ?? true,
  });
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

/**
 * Throws unless the chart is the one the play asks for: prepared with the options that change it as the player picked
 * them, where the host names any beside a chart of its own, and under the judge rules and the course of the play, which
 * decide the battle and EXTRA modes that take effect.
 */
export function assertPreparedChartModifiers(playbackChart: PreparedPlaybackChartData, options: PlayerOptions): void {
  const { modifiers, resolvedChart } = playbackChart;
  const mismatch = findChartModifierMismatch(modifiers, options);
  if (mismatch !== undefined)
    throw new RangeError(`The shared prepared chart must be prepared with the selected ${mismatch}.`);
  // A chart that copies itself onto the 2P side replaced the player's battle conversion (#932).
  const battleMode = chartNotesCopies(playbackChart.chartNotes)
    ? 'OFF'
    : resolveEffectiveBattleMode(
        modifiers.battleMode,
        options.judgeRuleset ?? 'lr2',
        playbackChart.battleSourceVariant ?? resolvedChart.playVariant,
        options.course !== undefined,
        resolvedChart.sourceFormat === 'bms' ? resolvedChart.source.bms.player : undefined,
      );
  if ((playbackChart.battleMode ?? 'OFF') !== battleMode)
    throw new RangeError("The shared prepared chart must have the battle mode of the play's judge rules and course.");
  if ((playbackChart.lr2ExtraMode ?? false) !== (modifiers.lr2ExtraMode && options.course === undefined))
    throw new RangeError("The shared prepared chart must have the LR2 EXTRA mode of the play's course.");
}

/** Mine REMOVE: drops the mines of a chart prepared with it and lists them among those the modifier took out. */
export function removeSessionMines(playbackChart: PreparedPlaybackChartData): void {
  if (playbackChart.modifiers.mineModifier !== 'REMOVE') return;
  // KaleidBeat potions stay, with the dummy potions; a dummy mine leaves with the mines without counting as one.
  const removed = playbackChart.landmineNotes.filter((mine) => mine.potion !== true && mine.dummy !== true);
  playbackChart.removedMines = [...(playbackChart.removedMines ?? []), ...removed];
  // The host shows the same arrays.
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

/** `chart` is that of the branches in play: LR2's song has no other objects. */
function reversalSongEnd(
  chart: ResolvedChart,
  playback: PreparedPlaybackChartData,
  auto: boolean,
  durations?: ReadonlyMap<string, number>,
): number {
  if (isFinalReversalEvent(chart, chart.reversal!)) return -Infinity;
  let end = 0;
  for (const note of playback.notes)
    if (note.conditionalHidden !== true) end = Math.max(end, (note.endSeconds ?? note.seconds) + 2);
  for (const mine of playback.landmineNotes) if (mine.conditionalHidden !== true) end = Math.max(end, mine.seconds + 2);
  // The sounds past the reversal count too, though the play never reaches them.
  for (const trigger of listAutoPlaySounds({ sampleTriggers: chart.sampleTriggers, reversal: undefined })) {
    if (auto || trigger.channel === '01')
      end = Math.max(end, trigger.seconds + (durations?.get(trigger.sampleKey) ?? 0));
  }
  if (auto) for (const cues of [chart.bga.base, chart.bga.layer]) end = Math.max(end, cues.at(-1)?.seconds ?? 0);
  return end;
}

/** Where the play anchors the LR2 negative-BPM reversal (#134) that no `#CONDITIONAL` branch can change. */
function anchorReversal(
  reversal: TempoReversalPoint | undefined,
  options: PlayerOptions,
  replay: boolean,
  beatAtSeconds: (seconds: number) => number,
): TempoReversalPoint | undefined {
  if (reversal === undefined) return undefined;
  if (!replay) return { seconds: Infinity, beat: reversal.beat };
  const seconds =
    options.replayReversalActivationUs === undefined ? reversal.seconds : options.replayReversalActivationUs / 1e6;
  return { seconds, beat: beatAtSeconds(seconds) };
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
  /** The chart the play starts on, that of the `#DEFAULT` branches, as the no-TUI trace takes it. */
  readonly startChart: ResolvedChart;
  /** The chart with the sounds of every branch, as the host's audio loads them. */
  readonly everyBranchChart: ResolvedChart;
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
  const sourceChart = options.preparedChart?.defaultChart ?? resolveEngineChart(resolvedJSON, options);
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
  // The sounds of every branch, as the play picks its branches while they are due.
  const backgroundTriggers = collectBackgroundTriggers(withoutSoundCut(chartOfEveryBranch(playbackChart)), mode);
  assertPreparedChartModifiers(playbackChart, options);
  // beatoraja's 7 TO 9 comes after the lane options, which a host that prepared the chart has applied itself.
  if (playbackChart.sevenToNineApplied === undefined) applySevenToNine(playbackChart);
  // From here on the chart is the one played: arranged, converted and with its modifiers applied.
  const { resolvedChart, defaultChart } = playbackChart;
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
  const everyBranch = chartOfEveryBranch(playbackChart);
  const defaultBeat = createBeatAtSecondsResolverFromTimingResolver(resolvedChart.timing, chartStartSeconds);
  const reversalAnchor = dynamicReversal
    ? anchorConditionalReversal(options, replay, defaultBeat)
    : anchorReversal(resolvedChart.reversal, options, replay, defaultBeat);
  // A live play checks at the reversal whether LR2's song has ended by then.
  const endsAtReversal = !replay && !options.practice;
  const durations =
    endsAtReversal && mode === 'auto' && (dynamicReversal || resolvedChart.reversal !== undefined)
      ? await options.loadAudioSampleDurations?.(everyBranch, { baseDir: options.audioBaseDir, signal: options.signal })
      : undefined;
  /** Reads its end once the play is at `point`: by then the blocks ahead of it have switched the notes and the sounds. */
  const reversalOf = (point: TempoReversalPoint | undefined, readChart: () => ResolvedChart): ReversalInPlay =>
    point === undefined || !endsAtReversal
      ? { point }
      : {
          point,
          get endSeconds() {
            return reversalSongEnd(readChart(), playbackChart, mode === 'auto', durations);
          },
        };
  removeSessionMines(playbackChart);
  // BMS duplicate keysounds play as BGM. bmson layers belong to the judged note's input instead.
  const shadowedTriggers = appendShadowedNoteTriggers(
    backgroundTriggers,
    withoutSoundCut(everyBranch),
    resolvedJSON.sourceFormat === 'bmson' ? undefined : playbackChart.shadowedNotes,
  );
  const conditionals = createSessionConditionalPlays(playbackChart, options, mode);
  const { conditional, conditional2P } = conditionals;
  const fixedReversal = dynamicReversal ? undefined : sourceChart.reversal;
  const branchChanges = followBranchChanges(playbackChart, conditional, fixedReversal);
  const volumeEvents = branchChanges?.volumeEvents ?? defaultVolumeEvents;
  const inPlay = createChartInPlay({
    reversal: reversalOf(resolvedChart.reversal, () => readBranchChart?.() ?? defaultChart),
    readJudgeRankChanges: branchChanges?.readJudgeRankChanges ?? (() => sourceChart.judgeRank.changes),
    conditional,
  });
  // The branches' objects are placed by the variant from before a battle option converted the chart.
  const branchOptions = branchChartOptions(resolvedChart, playbackChart.battleSourceVariant);
  const branchSource = all ?? options.conditionalChart;
  const readBranchChart =
    conditional && branchSource && createBranchChartReader(branchSource, conditional, branchOptions);
  let playedClock: PlayedClock = resolvedChart;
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
        playedClock = active;
        branchChanges?.moveToClock(active.timing);
        if (!dynamicReversal) return;
        inPlay.setReversal(reversalOf(active.timing.reversal, () => active));
        if (replay && reversalAnchor && Number.isFinite(reversalAnchor.seconds))
          reversalAnchor.beat = beatAt(reversalAnchor.seconds);
      },
    });
  // A PRACTICE range with an `END TIME` keeps that end (`conditional.endSeconds`).
  if (conditional && options.practice?.endMs === undefined)
    conditional.playEndSeconds = createSessionPlayEnd(
      conditional,
      {
        playbackChart,
        chartInPlay: inPlay.chart,
        backgroundTriggers,
        volumeEvents,
        chartOptions: compiledOptions.program,
        conditional2P,
        readBranchChart: readBranchChart ?? (() => defaultChart),
        readPlayedClock: () => playedClock,
      },
      options,
    );
  return {
    ...conditionals,
    resolvedJSON,
    randomPatternSummary,
    playbackChart,
    chartInPlay: inPlay.chart,
    startChart: defaultChart,
    everyBranchChart: everyBranch,
    ...(readBranchChart !== undefined ? { readBranchChart } : {}),
    chartPlay,
    chartOptions: compiledOptions.program,
    volumeEvents,
    backgroundTriggers,
    beatAtSeconds,
    chartStartSeconds,
    startAtSeconds,
    practiceLoopStartSeconds,
    ...(reversalAnchor !== undefined ? { reversalAnchor } : {}),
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
  const { defaultChart } = playbackChart;
  const blocks = all.prepared!.conditionalBlocks!;
  const rebuildOptions =
    options.chartOptionProgram === undefined &&
    options.replayInputs === undefined &&
    all.events.some((event) => event.channel === 'A6');
  const remove = playbackChart.modifiers.scrollModifier === 'REMOVE';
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
  let taken: SettledCharts = { chart: defaultChart, clock: defaultChart };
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
    const selected = index === undefined ? defaultChart : input.readBranchChart();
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
      moveNotesToClock(laidOut, conditional, {
        active,
        start: defaultChart,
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
  if (
    before === undefined
      ? after === undefined
      : after && toMicroseconds(before.seconds) === toMicroseconds(after.seconds)
  )
    return;
  conditional.run.previousReversals.set(index, before?.seconds);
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

/** The bars and the tempo a play runs on, which a branch taken can change. */
type PlayedClock = Pick<ResolvedChart, 'beatResolver' | 'timing'>;

/** Where a play with `#CONDITIONAL` blocks ends, as `layOutPlaybackChart` and the session end any other chart. */
function createSessionPlayEnd(
  conditional: ConditionalPlay,
  chart: Pick<
    SessionChart,
    'playbackChart' | 'chartInPlay' | 'backgroundTriggers' | 'volumeEvents' | 'chartOptions' | 'conditional2P'
  > &
    Required<Pick<SessionChart, 'readBranchChart'>> & {
      /** The chart whose bars and tempo the play runs on. */
      readonly readPlayedClock: () => PlayedClock;
    },
  options: PlayerOptions,
): NonNullable<ConditionalPlay['playEndSeconds']> {
  const { playbackChart, chartInPlay, chartOptions, readBranchChart, readPlayedClock } = chart;
  const { practice } = options;
  // A play without a host-prepared chart also waits for its sounds (`realtimeAudioEndSeconds`).
  const waitsForSounds = options.preparedChart === undefined && options.audio !== false;
  const content: ConditionalPlayContent = {
    notes: playbackChart.notes,
    scorableNotes: playbackChart.scorableNotes,
    // As `ResolvedChart.lastNoteSeconds`, an invisible object counts.
    objects: [playbackChart.landmineNotes, playbackChart.invisibleNotes],
    // PRACTICE runs to the chart's last sound whoever plays it (`layOutPlaybackChart`).
    ...(waitsForSounds || practice
      ? { sounds: [...chart.backgroundTriggers, ...(waitsForSounds ? chart.volumeEvents : [])] }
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
  const chartEnd = createConditionalPlayEnd(conditional, content, chart.conditional2P);
  if (!practice) return chartEnd;
  let last: { clock: PlayedClock; chartEndSeconds: number; endSeconds: number } | undefined;
  return () => {
    const [clock, chartEndSeconds] = [readPlayedClock(), chartEnd()];
    if (last?.clock !== clock || last.chartEndSeconds !== chartEndSeconds)
      last = { clock, chartEndSeconds, endSeconds: resolvePracticeChartEndSeconds(clock, practice, chartEndSeconds) };
    return last.endSeconds;
  };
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
      measures: conditionalMeasures(all, clock.run.selections),
      events: all.events.filter(({ channel, prepared: { conditional: tag } = {} }) => {
        if (tag === undefined) return true;
        const { run, blocks } = isTempoChannel(channel) ? clock : conditional;
        return tag.branch === (run.selections[tag.block] ?? blocks[tag.block]!.defaultBranch);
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

/**
 * The beats and seconds a note was laid out at, before any branch moved it. `visibleUntilBeat` is a mark, but also a beat
 * of the clock the note leaves.
 */
type NotePlace = EveryField<Pick<TimedPlayableNote, NotePlaceField | 'visibleUntilBeat'>>;

/**
 * The places of the laid-out notes. The notes made of them follow: a judged FREE ZONE's by `moveJudgedZoneNotes`, and the
 * preview of a PRACTICE loop reads its place from its note.
 */
function readNotePlaces(playbackChart: PreparedPlaybackChartData): Map<ClockedNote, NotePlace> {
  const places = new Map<ClockedNote, NotePlace>();
  for (const { kind, notes } of listChartNotes(playbackChart)) {
    if (kind !== 'laid out') continue;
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
 * Moves the notes from beat `from` on to the clock of `active`, the chart with the branches taken at a block. With
 * `resize`, where measure lengths change, `tails` places the long notes' ends again. `start` is the chart the notes were
 * laid out on.
 */
function moveNotesToClock(
  places: ReadonlyMap<ClockedNote, NotePlace>,
  conditional: ConditionalPlay,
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
      note.seconds = secondsOnClock(timing, beat, start.timing, laidOut);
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
  const remove = playbackChart.modifiers.scrollModifier === 'REMOVE';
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

/** {@link anchorReversal} for the reversal of a chart whose branches can change it. */
function anchorConditionalReversal(
  options: PlayerOptions,
  replay: boolean,
  beatAtSeconds: (seconds: number) => number,
): TempoReversalPoint | undefined {
  const activationUs = replay ? options.replayReversalActivationUs : Infinity;
  // A replay without the activation mirrors its inputs around the reversal in play, as its re-judging does.
  if (activationUs === undefined) return undefined;
  const seconds = activationUs / 1e6;
  return { seconds, beat: Number.isFinite(seconds) ? beatAtSeconds(seconds) : 0 };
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
            const selected = conditional.run.selections[block];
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

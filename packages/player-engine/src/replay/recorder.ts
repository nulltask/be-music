import type { TimedPlayableNote, TimedLandmineNote } from '../playable-notes.ts';
import type { SessionPlaybackChart } from '../core/chart-in-play.ts';
import { isDormantConditionalTag, type ConditionalPlay } from '../core/conditional-play.ts';
import { unpickedBranch } from '../core/conditional-branches.ts';
import { isSideChannel } from '../core/two-player.ts';
import { isReplayDefaultNote, isReplayNotePlayed } from './conditional-blocks.ts';
import {
  hasChartPlayOptions,
  resolveLandmineDamageBase,
  type ChartOptionProgram,
  type ChartPlayOptionProgram,
} from '@be-music/chart-model';
import { LONG_NOTE_SEMANTICS } from './legacy-long-notes.ts';
import { resolveReplaySourceChannel } from './source-channel.ts';
import type { ScratchSpin } from '../core/scratch-spin.ts';
import { createInputSourceTable, type InputSource } from '../core/input-source.ts';
import {
  diffReplayOptions,
  parseReplayOptionState,
  type ReplayOptionState,
  type ReplayOptionChange,
} from './options.ts';
import type { ReplayTempoChange, ReplayViewChange, ReplayViewState } from './view.ts';
import {
  computeChartFingerprint,
  computePlayFingerprint,
  hasControlFlow,
  resolveChart,
  type RandomDraws,
} from '@be-music/chart-model';
import { resolveBMSControlFlowWithDraws } from '@be-music/chart-parser/core';
import { resolveBMSBase, type BeMusicJSON } from '@be-music/chart-source';
import type { PlayerSummary } from '../core/engine.ts';
import type { PreparedPlaybackChartData } from '../core/bootstrap.ts';
import { resolveChartJudgeRankFacts, toRulesetRankTimeline } from '../ruleset/index.ts';
import { resolveLandmineGaugeEffect } from '../core/landmine.ts';
import { resolveDXRankLabel } from '../ruleset/score.ts';
import { CURRENT_BEATORAJA_RULES } from '../ruleset/beatoraja-rules.ts';
import type { GaugePick } from '../ruleset/gauge-type.ts';
import packageJSON from '../../package.json' with { type: 'json' };
import { withoutUndefined } from '@be-music/shared-utils/core';
import {
  BE_MUSIC_REPLAY_FORMAT,
  BE_MUSIC_REPLAY_VERSION,
  type BeMusicReplay,
  type ReplayChart,
  type ReplayInputAction,
  type ReplayControlInputEvent,
  type ReplayInputEvent,
  type ReplayNote,
  type ReplayPlay,
  type ReplayRecorderInfo,
  type ReplayRulesetResult,
} from './format.ts';

/** Ruleset id used for the engine's own summary cached into `results` at record time. */
export const REPLAY_NATIVE_RULESET_ID = 'be-music/native';

/** `@be-music/player-engine` version stamped into `recorder.engine` of every log this engine records. */
export const REPLAY_ENGINE_VERSION: string = packageJSON.version;
const ENGINE_VERSION = REPLAY_ENGINE_VERSION;

/**
 * Chart data the recorder snapshots — structurally a subset of the engine's `PreparedPlaybackChartData`, so the
 * engine can hand its prepared bundle over verbatim.
 */
export type ReplayRecorderChartData = Pick<
  PreparedPlaybackChartData,
  'notes' | 'landmineNotes' | 'invisibleNotes' | 'activeFreeZoneChannels' | 'scorableNotes' | 'laneDisplayMode'
> &
  Partial<Pick<SessionPlaybackChart, 'resolvedChart'>>;

/** The fields of a replay's `play` that the recorder writes from what happened during the play, not from its settings. */
type RecordedPlayField =
  | 'inputSources'
  | 'longNoteSemantics'
  | 'gauge2P'
  | 'aborted'
  | 'abortedAtUs'
  | 'exitedReversal'
  | 'completedAtReversal'
  | 'openingMeasureUs'
  | 'tempoChanges'
  | 'optionChanges'
  | 'viewChanges'
  | 'controlInputs';

/** The settings a play starts with, as its replay records them: every field of {@link ReplayPlay} of that kind. */
export interface ReplayRecorderPlaySettings extends Omit<ReplayPlay, RecordedPlayField | 'gauge' | 'randomDraws'> {
  /** The gauge the engine ran (`PlayerOptions.gauge`, else `recordReplay.gauge`); `GROOVE` when neither is set. */
  gauge?: GaugePick;
  /** The play's `#RANDOM` / `#SWITCH` outcomes (`PlayerOptions.randomDraws`). Recorded when non-empty. */
  randomDraws?: RandomDraws;
  /** `PlayerPlaySettings.openingMeasureSeconds`, recorded as `openingMeasureUs`. */
  openingMeasureSeconds?: number;
}

/**
 * Host-declared subset of the recording inputs — the fields the engine cannot know by itself. Passed through
 * `PlayerOptions.recordReplay`. `chartSHA256` is the SHA-256 (lowercase hex) of the source chart FILE bytes;
 * hosts that have the raw file compute it so dropped logs can be matched back to their chart by content. `chartMD5` is
 * the MD5 of the same bytes, the key LR2 and LR2IR use.
 * `sourceChart` is the chart as loaded, before `#RANDOM` / `#SWITCH` resolution and before any lane option; hosts that
 * resolve control flow or rewrite lanes on the chart themselves pass it so the fingerprints describe the chart, not
 * their working copy. Without it the engine uses the chart it was given. `chartPath` is that chart's path as the host
 * fingerprints it: the fingerprints read the lane mode and nanasi's foot pedal from it, and nothing else does.
 * `recorder` identifies the host application; the engine version is added by the recorder itself.
 */
export type ReplayRecordingOptions = Pick<
  ReplayRecorderPlaySettings,
  'gauge' | 'randomLane' | 'playerChartPlayOptions' | 'dpFlip' | 'view' | 'native' | 'options' | 'analogScratch'
> & {
  chartSHA256?: string;
  chartMD5?: string;
  sourceChart?: BeMusicJSON;
  chartPath?: string;
  recorder?: Omit<ReplayRecorderInfo, 'engine'>;
  /** Record each input source's device name (`ReplayRecorderOptions.includeDeviceNames`). Off by default. */
  includeDeviceNames?: boolean;
};

export interface ReplayRecorderOptions {
  chartOptions?: ChartOptionProgram;
  /** The chart-authored gameplay options the play ran with; recorded when it forces anything. */
  chartPlayOptions?: ChartPlayOptionProgram;
  /** Resolved chart JSON (post `#RANDOM` control flow) — metadata source. */
  json: BeMusicJSON;
  chart: ReplayRecorderChartData;
  /** SHA-256 (lowercase hex) of the source chart file bytes, when the host computed one. */
  chartSHA256?: string;
  /** MD5 (lowercase hex) of the source chart file bytes, when the host computed one. */
  chartMD5?: string;
  /**
   * The source chart's path (`ReplayRecordingOptions.chartPath`), the fingerprints' lane-mode and pedal input. Without
   * it the recorder goes by {@link laneModeExtension} and the lane mode played.
   */
  chartPath?: string;
  /**
   * The chart file's extension (`PlayerOptions.laneModeExtension`), the fingerprint's lane-mode input. Without it the
   * recorder infers `.pms` from a 9 KEY lane mode.
   */
  laneModeExtension?: string;
  /**
   * The chart before `#RANDOM` / `#SWITCH` resolution and before any lane option — the fingerprint source. Used when
   * `play.randomDraws` were drawn for its control flow; otherwise the fingerprints fall back to {@link json}.
   */
  sourceChart?: BeMusicJSON;
  play: ReplayRecorderPlaySettings;
  /** True when the ruleset the play ran under keeps LR2's money score; the native result then carries `score`. */
  moneyScore?: boolean;
  /** Host application that records the play. `engine` is always overwritten with this package's version. */
  recorder?: Omit<ReplayRecorderInfo, 'engine'>;
  /**
   * Record each input source's device name (`InputSource.deviceName`, a browser's `Gamepad.id`) in
   * `play.inputSources`. Off by default, and only the player turns it on: a device name can identify the player's
   * hardware, and judging never reads it.
   */
  includeDeviceNames?: boolean;
  /**
   * Dynamic `#EXRANKxx` changes the engine collected (chart order). Read again when the replay of a play with
   * `#CONDITIONAL` blocks is finalized, as {@link reversalSeconds} is: the branches taken can change them.
   */
  readonly dynamicJudgeRankChanges?: ReadonlyArray<{ seconds: number; exRankValue: number }>;
  /** A stitched NONSTOP chart's later stages taking over the judge rank (`PlayerPlaySettings.stageRanks`). */
  stageRanks?: ReadonlyArray<{
    seconds: number;
    rank: number;
    table: 'chart' | 'lr2-nonstop' | 'bmson' | 'bms-exrank' | 'bms-exrank-change';
  }>;
  /** LR2 negative-BPM reversal (chart seconds, #134) — recorded so re-simulations freeze judging at the same point. */
  readonly reversalSeconds?: number | undefined;
  /** The play's KaleidBeat `#CONDITIONAL` blocks: recorded with the branch each took by the end of the play. */
  conditional?: ConditionalPlay;
  /** The blocks as the 2P player of a two-player play played them, whose branches are recorded beside the 1P player's. */
  conditional2P?: ConditionalPlay;
  /** Clock source for `createdAt` — injectable for tests. Defaults to `Date`. */
  now?: () => Date;
}

export interface ReplayRecorderFinalizeInput {
  summary: PlayerSummary;
  maxCombo?: number;
  aborted?: boolean;
  /** Chart seconds the judge had settled through when the play was aborted. */
  abortedAtSeconds?: number;
  completedAtReversal?: boolean;
  exitedReversal?: boolean;
  reversalActivationSeconds?: number;
  /** The 2P player of a two-player play: its summary, max combo and gauge (recorded as `results.secondPlayer`). */
  secondPlayer?: { summary: PlayerSummary; maxCombo: number; gauge: GaugePick };
}

export interface ReplayRecorder {
  /** Discards recorded data and ignores later input after a practice seek. Finalization is no longer allowed. */
  discard(): void;
  /**
   * Records a press or release from `source` (numbered into `play.inputSources`); `inferred` marks a release the engine
   * inferred from input without releases, `spin` the way a scratch press turned the turntable, `code` the physical
   * input (`ReplayInputEvent.code`). An input without a source is recorded under {@link UNKNOWN_INPUT_SOURCE}.
   * `undecided` is what a press shortly before a `#CONDITIONAL` block had ahead on its lanes, in chart seconds
   * (`ReplayInputEvent.undecided`).
   */
  recordInput(
    action: ReplayInputAction,
    timeSeconds: number,
    source: InputSource | undefined,
    channels: Iterable<string>,
    inferred?: boolean,
    spin?: ScratchSpin,
    code?: string,
    undecided?: { noteSeconds?: number },
  ): void;
  /** The press recorded last waits for a `#CONDITIONAL` block (`ReplayInputEvent.undecided`). */
  recordWait(): void;
  /** Counts an LR2-style empty POOR — cached into the native result for diagnostics. */
  recordEmptyPoor(): void;
  /** Records a press or release of a control button (`ReplayControlInputEvent`) at a chart time. */
  recordControlInput(action: ReplayInputAction, timeSeconds: number, button: string, code?: string): void;
  /** Records a view change (hi-speed, covers, lift) at a chart time. An empty change is dropped. */
  recordViewChange(timeSeconds: number, change: ReplayViewState): void;
  /** Records selected options at the chart clock; repeated values are dropped. */
  recordOptionChange(timeSeconds: number, values: ReplayOptionState): void;
  /** Records a tempo change at a chart time. A change to the tempo already in force is dropped. */
  recordTempoChange(timeSeconds: number, tempo: number): void;
  finalize(input: ReplayRecorderFinalizeInput): BeMusicReplay;
}

/**
 * The source an input that named none is recorded under (a host or a test that drives the engine without sources). A
 * controller button, so a scratch hold it starts plays the lenient single-source rule, as an unknown source does.
 */
export const UNKNOWN_INPUT_SOURCE: InputSource = { kind: 'button', device: 'controller', label: 'unknown' };

export function createReplayRecorder(options: ReplayRecorderOptions): ReplayRecorder {
  const branchHeads = options.conditional ? new Map<TimedPlayableNote | TimedLandmineNote, ReplayNote>() : undefined;
  const chart = buildReplayChart(options, branchHeads);
  const inputs: ReplayInputEvent[] = [];
  const inputSources = createInputSourceTable({ deviceNames: options.includeDeviceNames === true });
  let discarded = false;
  let seq = 0;
  let emptyPoorCount = 0;
  /** The last input, when it is a press that was recorded. */
  let lastPress: ReplayInputEvent | undefined;
  const viewChanges: ReplayViewChange[] = [];
  const controlInputs: ReplayControlInputEvent[] = [];
  const initialOptions = options.play.options === undefined ? undefined : parseReplayOptionState(options.play.options);
  let currentOptions = { ...initialOptions };
  const optionChanges: ReplayOptionChange[] = [];
  const tempoChanges: ReplayTempoChange[] = [];
  let currentTempo = options.play.tempo ?? 1;

  return {
    discard: () => {
      discarded = true;
      inputs.length = 0;
      inputSources.clear();
      viewChanges.length = 0;
      controlInputs.length = 0;
      optionChanges.length = 0;
      tempoChanges.length = 0;
      emptyPoorCount = 0;
    },
    recordInput: (action, timeSeconds, source, channels, inferred, spin, code, undecided): void => {
      lastPress = undefined;
      if (discarded) return;
      const channelList = [...channels];
      if (channelList.length === 0) {
        return;
      }
      const event: ReplayInputEvent = {
        seq: seq++,
        timeUs: secondsToMicroseconds(timeSeconds),
        action,
        channels: channelList,
        source: inputSources.idOf(source ?? UNKNOWN_INPUT_SOURCE),
      };
      if (code !== undefined && code.length > 0) {
        event.code = code;
      }
      if (inferred === true && action === 'up') {
        event.inferred = true;
      }
      if (spin !== undefined && action === 'down') {
        event.spin = spin;
      }
      if (undecided !== undefined && action === 'down') {
        const { noteSeconds } = undecided;
        event.undecided = noteSeconds === undefined ? {} : { noteTimeUs: secondsToMicroseconds(noteSeconds) };
      }
      inputs.push(event);
      if (action === 'down') lastPress = event;
    },
    recordWait: (): void => {
      if (lastPress !== undefined) lastPress.undecided = { waited: true, ...lastPress.undecided };
    },
    recordEmptyPoor: (): void => {
      if (discarded) return;
      emptyPoorCount += 1;
    },
    recordOptionChange: (timeSeconds, values): void => {
      if (discarded) return;
      const change = diffReplayOptions(currentOptions, parseReplayOptionState(values));
      if (!change) return;
      const timeUs = secondsToMicroseconds(timeSeconds);
      if (!Number.isSafeInteger(timeUs) || timeUs < (optionChanges.at(-1)?.timeUs ?? -Infinity))
        throw new RangeError('Option changes must use nondecreasing chart times.');
      optionChanges.push({ timeUs, values: change });
      currentOptions = { ...currentOptions, ...change };
    },
    recordControlInput: (action, timeSeconds, button, code): void => {
      if (discarded || button === '') return;
      const event: ReplayControlInputEvent = {
        seq: controlInputs.length,
        timeUs: secondsToMicroseconds(timeSeconds),
        action,
        button,
      };
      if (code !== undefined && code.length > 0) event.code = code;
      controlInputs.push(event);
    },
    recordViewChange: (timeSeconds, change): void => {
      if (discarded) return;
      const entries = Object.entries(change).filter(([, value]) => value !== undefined);
      if (entries.length === 0) return;
      const recorded: ReplayViewChange = { timeUs: secondsToMicroseconds(timeSeconds), ...change };
      if (change.covers !== undefined) recorded.covers = change.covers.map((cover) => ({ ...cover }));
      viewChanges.push(recorded);
    },
    recordTempoChange: (timeSeconds, tempo): void => {
      if (discarded) return;
      if (!(tempo > 0) || tempo === currentTempo) return;
      currentTempo = tempo;
      tempoChanges.push({ timeUs: secondsToMicroseconds(timeSeconds), tempo });
    },
    finalize: ({
      summary,
      maxCombo,
      aborted,
      abortedAtSeconds,
      completedAtReversal,
      exitedReversal,
      reversalActivationSeconds,
      secondPlayer,
    }): BeMusicReplay => {
      if (discarded) throw new Error('Cannot finalize a discarded practice replay');
      recordSelectedTimeline(chart, options, reversalActivationSeconds);
      if (branchHeads) recordSelectedNotes(chart, options, branchHeads);
      const play = buildReplayPlay(
        options,
        {
          summary,
          maxCombo,
          aborted,
          abortedAtSeconds,
          completedAtReversal,
          exitedReversal,
          secondPlayer,
        },
        {
          inputSources: inputSources.list(),
          tempoChanges,
          initialOptions,
          optionChanges,
          viewChanges,
          controlInputs,
        },
      );

      const createdAt = (options.now?.() ?? new Date()).toISOString();
      return {
        format: BE_MUSIC_REPLAY_FORMAT,
        version: BE_MUSIC_REPLAY_VERSION,
        createdAt,
        recorder: { ...options.recorder, engine: ENGINE_VERSION },
        clock: { unit: 'us', origin: 'chart-zero' },
        chart,
        inputs,
        play,
        results: {
          // Two players share the recorder: each side's empty POORs are its own summary's.
          native: buildNativeResult(
            summary,
            maxCombo,
            secondPlayer === undefined ? emptyPoorCount : summary.emptyPoor,
            play.gauge,
            options.moneyScore === true,
          ),
          ...(secondPlayer !== undefined
            ? {
                secondPlayer: buildNativeResult(
                  secondPlayer.summary,
                  secondPlayer.maxCombo,
                  secondPlayer.summary.emptyPoor,
                  secondPlayer.gauge,
                  options.moneyScore === true,
                ),
              }
            : {}),
        },
      };
    },
  };
}

/** What a recorder collected during the play, as {@link buildReplayPlay} copies it into the replay. */
interface RecordedPlayChanges {
  inputSources: ReplayPlay['inputSources'];
  tempoChanges: ReplayTempoChange[];
  initialOptions: ReplayOptionState | undefined;
  optionChanges: ReplayOptionChange[];
  viewChanges: ReplayViewChange[];
  controlInputs: ReplayControlInputEvent[];
}

/**
 * The replay's `play` section: the play settings, the end of the play and the changes recorded during it, in the
 * replay's key order. A field added to {@link ReplayPlay} does not compile until it is given a value here.
 */
function buildReplayPlay(
  { play: settings, conditional }: ReplayRecorderOptions,
  {
    aborted,
    abortedAtSeconds,
    completedAtReversal,
    exitedReversal,
    secondPlayer,
  }: Omit<ReplayRecorderFinalizeInput, 'reversalActivationSeconds'>,
  recorded: RecordedPlayChanges,
): ReplayPlay {
  const isAborted = aborted === true;
  const { openingMeasureSeconds = 0, playerChartPlayOptions = {}, lr2Mania } = settings;
  return withoutUndefined<ReplayPlay>({
    inputSources: recorded.inputSources,
    mode: settings.mode,
    autoScratch: settings.autoScratch,
    gauge: settings.gauge ?? 'GROOVE',
    longNoteSemantics: LONG_NOTE_SEMANTICS,
    beatorajaRules: settings.beatorajaRules ?? CURRENT_BEATORAJA_RULES,
    gauge2P: secondPlayer?.gauge,
    randomLane: settings.randomLane,
    playerChartPlayOptions: Object.keys(playerChartPlayOptions).length > 0 ? { ...playerChartPlayOptions } : undefined,
    dpFlip: settings.dpFlip,
    judgeWindowOverrideMs: settings.judgeWindowOverrideMs,
    judgeRuleset: settings.judgeRuleset,
    randomDraws: copyUnlessEmpty(settings.randomDraws),
    completedAtReversal: completedAtReversal ? true : undefined,
    aborted: isAborted ? true : undefined,
    exitedReversal: isAborted && exitedReversal ? true : undefined,
    abortedAtUs: isAborted && abortedAtSeconds !== undefined ? secondsToMicroseconds(abortedAtSeconds) : undefined,
    bmsonTotalMode: settings.bmsonTotalMode,
    bottomShiftableGauge: settings.bottomShiftableGauge,
    gaugeAutoShift: settings.gaugeAutoShift,
    endOnFailure: settings.endOnFailure === true ? true : undefined,
    course: structuredClone(settings.course),
    openingMeasureUs: openingMeasureSeconds > 0 ? secondsToMicroseconds(openingMeasureSeconds) : undefined,
    tempo: settings.tempo === 1 ? undefined : settings.tempo,
    tempoChanges: copyUnlessEmpty(recorded.tempoChanges),
    view: structuredClone(settings.view),
    judgeAlgorithm: settings.judgeAlgorithm,
    lr2Gambol: settings.lr2Gambol,
    customJudge: settings.customJudge && { ...settings.customJudge },
    scrollModifier: settings.scrollModifier,
    scrollSection: settings.scrollSection,
    scrollRate: settings.scrollRate,
    scrollModifierTimeline: settings.scrollModifierTimeline?.map((point) => ({ ...point })),
    scrollModifierChanged:
      settings.scrollModifierChanged === undefined
        ? undefined
        : (conditional?.scrollModifierChanged ?? settings.scrollModifierChanged),
    mineModifier: settings.mineModifier,
    mineModifierChangeCount: settings.mineModifierChangeCount,
    sevenToNinePattern: settings.sevenToNinePattern,
    sevenToNineType: settings.sevenToNineType,
    sevenToNineThresholdBPM: settings.sevenToNineThresholdBPM,
    sevenToNineApplied: settings.sevenToNineApplied,
    battleMode: settings.battleMode,
    battleSourceVariant: settings.battleSourceVariant,
    battleTempo: settings.battleTempo,
    battleAssist1P: settings.battleAssist1P,
    battleAssist2P: settings.battleAssist2P,
    battleChangedObjectCount: settings.battleChangedObjectCount,
    battleDroppedObjectCount: settings.battleDroppedObjectCount,
    dBattleScratch: settings.dBattleScratch,
    lr2ExtraMode: settings.lr2ExtraMode,
    lr2ExtraLevel: settings.lr2ExtraLevel,
    lr2ExtraEffectiveLevel: settings.lr2ExtraEffectiveLevel,
    lr2ExtraConvertedObjectCount: settings.lr2ExtraConvertedObjectCount,
    lr2ExtraTempo: settings.lr2ExtraTempo,
    lr2Mania: lr2Mania && { ...lr2Mania, changes: { ...lr2Mania.changes } },
    extraNoteDepth: settings.extraNoteDepth,
    extraNoteScratch: settings.extraNoteScratch,
    extraNoteChangeCount: settings.extraNoteChangeCount,
    longNoteRate: settings.longNoteRate,
    longNoteModifierChangeCount: settings.longNoteModifierChangeCount,
    longNoteModifier: settings.longNoteModifier,
    longNoteOverride: settings.longNoteOverride,
    longNoteOverrideChangeCount: settings.longNoteOverrideChangeCount,
    autoScratch1P: settings.autoScratch1P,
    autoScratch2P: settings.autoScratch2P,
    anyKey: settings.anyKey === true ? true : undefined,
    options: recorded.initialOptions && { ...recorded.initialOptions },
    optionChanges: recorded.optionChanges.length > 0 ? structuredClone(recorded.optionChanges) : undefined,
    viewChanges: recorded.viewChanges.length > 0 ? structuredClone(recorded.viewChanges) : undefined,
    controlInputs: copyUnlessEmpty(recorded.controlInputs),
    analogScratch: settings.analogScratch && { ...settings.analogScratch },
    native: settings.native,
  });
}

function copyUnlessEmpty<Entry extends object>(entries: readonly Entry[] = []): Entry[] | undefined {
  return entries.length > 0 ? entries.map((entry) => ({ ...entry })) : undefined;
}

function buildReplayChart(
  options: ReplayRecorderOptions,
  branchHeads?: Map<TimedPlayableNote | TimedLandmineNote, ReplayNote>,
): ReplayChart {
  const { json, chart } = options;
  const idBase = resolveBMSBase(json);
  const resolved = chart.resolvedChart ?? resolveChart(json);
  const chartLNMode = resolved.lnMode;
  const notes: ReplayNote[] = [];
  function withConditionalTag(entry: ReplayNote, note: TimedPlayableNote | TimedLandmineNote): ReplayNote {
    // A host can play the `#DEFAULT` content on its own: a chart without blocks has no branches to tag.
    const tag = options.conditional && note.event.conditional;
    if (tag) entry.conditional = { block: tag.block, branch: tag.branch };
    if (tag || options.conditional?.rebuildTiming) branchHeads?.set(note, entry);
    return entry;
  }
  // The judged FREE ZONEs as the play links them: the notes they are drawn as, and their inner notes.
  const zoneColumns = new Set<TimedPlayableNote>();
  const zoneInnerNotes = new Set<TimedPlayableNote>();
  for (const note of chart.scorableNotes) {
    if (note.zone === undefined) continue;
    zoneColumns.add(note.zone.column);
    for (const inner of note.zone.inner) zoneInnerNotes.add(inner);
  }

  for (const note of chart.notes) {
    const isFreeZone = chart.activeFreeZoneChannels.has(note.channel);
    const hasTail =
      typeof note.endSeconds === 'number' && Number.isFinite(note.endSeconds) && note.endSeconds > note.seconds;
    const entry: ReplayNote = {
      id: 0,
      channel: note.channel,
      ...(resolveReplaySourceChannel(note) !== note.channel ? { sourceChannel: resolveReplaySourceChannel(note) } : {}),
      type: isFreeZone ? 'freezone' : hasTail ? 'long' : 'normal',
      timeUs: secondsToMicroseconds(note.seconds),
    };
    if (hasTail) {
      entry.endTimeUs = secondsToMicroseconds(note.endSeconds!);
      if (!isFreeZone) {
        entry.lnMode = note.longNoteMode ?? chartLNMode;
        if (note.sourceLongNoteMode !== undefined) entry.sourceLNMode = note.sourceLongNoteMode;
        if (note.generatedLongNote) entry.generatedLongNote = true;
      }
    }
    if (note.event.lrx?.chain === true && !isFreeZone) entry.uncounted = true;
    if (zoneColumns.has(note)) entry.zone = true;
    if (zoneInnerNotes.has(note)) entry.zoneInner = true;
    notes.push(withConditionalTag(entry, note));
  }
  for (const mine of chart.landmineNotes) {
    // A dummy mine or dummy potion is only drawn: the replay does not need it.
    if (mine.dummy === true) continue;
    if (mine.potion === true) {
      notes.push(
        withConditionalTag(
          {
            id: 0,
            channel: mine.channel,
            ...(resolveReplaySourceChannel(mine) !== mine.channel
              ? { sourceChannel: resolveReplaySourceChannel(mine) }
              : {}),
            type: 'potion',
            timeUs: secondsToMicroseconds(mine.seconds),
            recovery: mine.recovery ?? 0,
          },
          mine,
        ),
      );
      continue;
    }
    notes.push(
      withConditionalTag(
        {
          id: 0,
          channel: mine.channel,
          ...(resolveReplaySourceChannel(mine) !== mine.channel
            ? { sourceChannel: resolveReplaySourceChannel(mine) }
            : {}),
          type: 'mine',
          timeUs: secondsToMicroseconds(mine.seconds),
          damage: resolveLandmineGaugeEffect(mine.event, idBase, json.sourceFormat, resolveLandmineDamageBase(json))
            .damage,
          ...(mine.silent ? { silent: true } : {}),
        },
        mine,
      ),
    );
  }
  for (const invisible of chart.invisibleNotes) {
    notes.push(
      withConditionalTag(
        {
          id: 0,
          channel: invisible.channel,
          ...(resolveReplaySourceChannel(invisible) !== invisible.channel
            ? { sourceChannel: resolveReplaySourceChannel(invisible) }
            : {}),
          type: 'invisible',
          timeUs: secondsToMicroseconds(invisible.seconds),
        },
        invisible,
      ),
    );
  }
  notes.sort(compareReplayNotes);
  for (let index = 0; index < notes.length; index += 1) {
    notes[index]!.id = index;
  }

  const judgeRank: ReplayChart['judgeRank'] = resolveChartJudgeRankFacts(json, resolved);
  if (options.stageRanks !== undefined && options.stageRanks.length > 0) {
    judgeRank.stageRanks = options.stageRanks.map((change) => ({
      timeUs: secondsToMicroseconds(change.seconds),
      rank: change.rank,
      table: change.table,
    }));
  }

  const conditionalBlocks = options.conditional?.blocks;
  const result: ReplayChart = {
    sourceFormat: json.sourceFormat === 'bmson' || json.sourceFormat === 'lrx' ? json.sourceFormat : 'bms',
    laneMode: chart.laneDisplayMode,
    lnMode: chartLNMode,
    judgeRank,
    // A chart with `#CONDITIONAL` blocks is counted with its `#DEFAULT` branches.
    noteCount:
      conditionalBlocks === undefined
        ? chart.scorableNotes.length
        : chart.scorableNotes.filter((note) => !isDormantConditionalTag(note.event.conditional, conditionalBlocks))
            .length,
    ...(options.conditional !== undefined
      ? {
          conditionalBlocks: options.conditional.blocks.map((block) => ({
            timeUs: secondsToMicroseconds(block.seconds),
            defaultBranch: block.defaultBranch,
          })),
          conditionalLamp: options.conditional.lamp,
        }
      : {}),
    notes,
  };
  if (json.bms.bmd === true) result.bmd = true;
  if (Number.isFinite(json.metadata.bpm)) result.headerBPM = json.metadata.bpm;
  let minBPM = Infinity;
  let maxBPM = -Infinity;
  for (const { bpm } of resolved.timing.tempoPoints) {
    if (!Number.isFinite(bpm)) continue;
    minBPM = Math.min(minBPM, bpm);
    maxBPM = Math.max(maxBPM, bpm);
  }
  if (minBPM <= maxBPM) result.bpmRange = { min: minBPM, max: maxBPM };
  if (json.bmson.info.totalUnit !== undefined) result.totalUnit = json.bmson.info.totalUnit;
  recordBranchFacts(result, options);
  if (typeof options.chartSHA256 === 'string' && options.chartSHA256.length > 0) {
    result.sha256 = options.chartSHA256.toLowerCase();
  }
  if (typeof options.chartMD5 === 'string' && options.chartMD5.length > 0) {
    result.md5 = options.chartMD5.toLowerCase();
  }
  const { chartFingerprint, playFingerprint } = computeReplayFingerprints(options);
  if (chartFingerprint !== undefined) result.chartFingerprint = chartFingerprint;
  if (playFingerprint !== undefined) result.playFingerprint = playFingerprint;
  if (typeof json.metadata.title === 'string' && json.metadata.title.length > 0) result.title = json.metadata.title;
  if (typeof json.metadata.subtitle === 'string' && json.metadata.subtitle.length > 0) {
    result.subtitle = json.metadata.subtitle;
  }
  if (typeof json.metadata.artist === 'string' && json.metadata.artist.length > 0) result.artist = json.metadata.artist;
  if (typeof json.metadata.genre === 'string' && json.metadata.genre.length > 0) result.genre = json.metadata.genre;
  const playLevel = json.metadata.playLevel;
  if (
    (typeof playLevel === 'number' && Number.isFinite(playLevel)) ||
    (typeof playLevel === 'string' && playLevel !== '')
  ) {
    result.playLevel = String(playLevel);
  }
  if (typeof json.metadata.difficulty === 'number' && Number.isFinite(json.metadata.difficulty)) {
    result.difficulty = json.metadata.difficulty;
  }
  if (resolved.total.value !== undefined) {
    result.total = resolved.total.value;
  }
  if (hasChartPlayOptions(options.chartPlayOptions))
    result.chartPlayOptions = structuredClone(options.chartPlayOptions);
  return result;
}

/**
 * Chart and play fingerprints (`bmfp0:…`) of the play. Their lane-mode input is the source chart's path, or its
 * extension, which the engine passes as `laneModeExtension`; without either, a 9 KEY play stands in for `.pms` (it is
 * 9 KEY exactly when the chart is `.pms` or its content says so).
 *
 * The source chart rebuilds both whatever the host did to its working copy (a DP flip baked into the chart JSON, the
 * control flow resolved away), provided `play.randomDraws` were drawn for its control flow. Without a usable source the
 * engine's chart gives the play fingerprint, and the chart fingerprint only when the play has no draws — a chart with
 * control flow has none to resolve there, so its chart fingerprint is unknown and omitted. A failure only drops a
 * field — it must never break recording.
 */
function computeReplayFingerprints(options: ReplayRecorderOptions): {
  chartFingerprint?: string;
  playFingerprint?: string;
} {
  const chartPath =
    options.chartPath ??
    (options.chart.laneDisplayMode === 'FOOTPEDAL'
      ? 'pedal.bms'
      : (options.laneModeExtension ?? (options.chart.laneDisplayMode.startsWith('9 KEY') ? '.pms' : undefined)));
  const draws = options.play.randomDraws ?? [];
  const source = options.sourceChart;
  const played = source !== undefined ? tryResolveSource(source, draws) : undefined;
  if (source !== undefined && played !== undefined) {
    return {
      chartFingerprint: tryFingerprint(() => computeChartFingerprint(source, { chartPath })),
      playFingerprint: tryFingerprint(() => computePlayFingerprint(played, { chartPath })),
    };
  }
  const playFingerprint = tryFingerprint(() => computePlayFingerprint(options.json, { chartPath }));
  return draws.length === 0 ? { chartFingerprint: playFingerprint, playFingerprint } : { playFingerprint };
}

/** The source chart resolved with the play's draws, or `undefined` when they were not drawn for its control flow. */
function tryResolveSource(source: BeMusicJSON, draws: RandomDraws): BeMusicJSON | undefined {
  if (!hasControlFlow(source)) {
    return draws.length === 0 ? source : undefined;
  }
  try {
    return resolveBMSControlFlowWithDraws(source, draws);
  } catch {
    return undefined;
  }
}

function tryFingerprint(compute: () => string): string | undefined {
  try {
    return compute();
  } catch {
    return undefined;
  }
}

function buildNativeResult(
  summary: PlayerSummary,
  maxCombo: number | undefined,
  emptyPoorCount: number,
  declaredGauge: GaugePick,
  moneyScore: boolean,
): ReplayRulesetResult {
  // Reported the way the simulators report a ruleset result: the judgment count as `noteCount`, the DJ LEVEL, a money
  // score only where the ruleset has one, and the mid-play death flag.
  const result: ReplayRulesetResult = {
    ruleset: REPLAY_NATIVE_RULESET_ID,
    judge: {
      pgreat: summary.perfect,
      great: summary.great,
      good: summary.good,
      bad: summary.bad,
      poor: summary.poor,
      emptyPoor: emptyPoorCount,
    },
    fast: summary.fast,
    slow: summary.slow,
    exScore: summary.exScore,
    noteCount: summary.total,
    maxCombo: maxCombo ?? 0,
    djLevel: resolveDXRankLabel(summary.exScore, summary.total),
    gauge: {
      type: summary.gauge?.type ?? declaredGauge,
      ...(summary.gauge?.source !== undefined ? { source: summary.gauge.source } : {}),
      ...(summary.gauge?.values ? { values: { ...summary.gauge.values } } : {}),
      final:
        summary.gauge?.max === 100
          ? summary.gauge.current
          : summary.gauge !== undefined && summary.gauge.max > 0
            ? (summary.gauge.current / summary.gauge.max) * 100
            : 0,
      cleared: summary.gauge?.cleared ?? false,
    },
  };
  if (summary.minePoor !== undefined) result.minePoor = summary.minePoor;
  if (summary.judgedNotes !== undefined) result.judgedNotes = summary.judgedNotes;
  if (summary.fullCombo !== undefined) result.fullCombo = summary.fullCombo;
  if (summary.playedNoteCount !== undefined) result.playedNoteCount = summary.playedNoteCount;

  if (summary.gauge?.failedMidPlay === true) {
    result.gauge.failedMidPlay = true;
  }
  if (moneyScore) {
    result.score = summary.score;
  }
  if (summary.course !== undefined) {
    result.course = { combo: summary.course.combo, maxCombo: summary.course.maxCombo };
  }
  return result;
}

function compareReplayNotes(left: ReplayNote, right: ReplayNote): number {
  if (left.timeUs !== right.timeUs) {
    return left.timeUs - right.timeUs;
  }
  if (left.channel !== right.channel) {
    return left.channel < right.channel ? -1 : 1;
  }
  if (left.type !== right.type) {
    return left.type < right.type ? -1 : 1;
  }
  return 0;
}

function secondsToMicroseconds(seconds: number): number {
  return Math.round(seconds * 1_000_000);
}

/** Records the facts of the chart that a `#CONDITIONAL` branch can change, as they stand. */
function recordBranchFacts(chart: ReplayChart, options: ReplayRecorderOptions): void {
  const { dynamicJudgeRankChanges = [], reversalSeconds } = options;
  if (dynamicJudgeRankChanges.length > 0) chart.judgeRank.timeline = toRulesetRankTimeline(dynamicJudgeRankChanges);
  else delete chart.judgeRank.timeline;
  if (reversalSeconds !== undefined && Number.isFinite(reversalSeconds))
    chart.reversalTimeUs = secondsToMicroseconds(reversalSeconds);
  else delete chart.reversalTimeUs;
}

function recordSelectedTimeline(
  chart: ReplayChart,
  options: ReplayRecorderOptions,
  reversalActivationSeconds?: number,
): void {
  // A branch can change both the A6 cues and their effective times during play.
  if (options.chartOptions && (Object.keys(options.chartOptions.initial).length || options.chartOptions.cues.length))
    chart.chartOptions = structuredClone(options.chartOptions);
  // So can the `#EXRANKxx` changes: a play judged again reads its windows from these.
  if (options.conditional) recordBranchFacts(chart, options);
  if (
    reversalActivationSeconds !== undefined &&
    Number.isFinite(reversalActivationSeconds) &&
    chart.reversalTimeUs !== undefined
  ) {
    chart.reversalActivationUs = secondsToMicroseconds(reversalActivationSeconds);
  }
  // The branch each `#CONDITIONAL` block took; a block the play never reached keeps none.
  chart.conditionalBlocks?.forEach((block, index) => {
    const branch = options.conditional?.selections[index];
    if (branch !== undefined) block.branch = branch;
    // A branch's tempo moves the blocks after it, and an ancestor's choice closes a nested one with it.
    if (options.conditional) block.timeUs = secondsToMicroseconds(options.conditional.blocks[index]!.seconds);
    if (options.conditional2P === undefined) return;
    const branch2P = options.conditional2P.selections[index];
    const timeUs2P = secondsToMicroseconds(options.conditional2P.blocks[index]!.seconds);
    block.secondPlayer = {
      ...(branch2P !== undefined ? { branch: branch2P } : {}),
      ...(timeUs2P !== block.timeUs ? { timeUs: timeUs2P } : {}),
    };
  });
}

/** Writes the notes as the branches taken played them: their early hits, and their times on the clock of those branches. */
function recordSelectedNotes(
  chart: ReplayChart,
  options: ReplayRecorderOptions,
  branchHeads: ReadonlyMap<TimedPlayableNote | TimedLandmineNote, ReplayNote>,
): void {
  // A playback lays its notes out before any branch is taken, so it needs them as they stood then.
  const arranged = chart.notes.map((note) => ({ ...note }));
  let changed = false;
  // Encode early hits as unconditional heads and remove the displaced alternatives.
  const { conditional, conditional2P } = options;
  const earlyHeads = [...(conditional?.earlyHeads ?? []), ...(conditional2P?.earlyHeads ?? [])];
  if (earlyHeads.length > 0) {
    const omitted = new Set<ReplayNote>();
    for (const [note, action] of earlyHeads) {
      const entry = branchHeads.get(note);
      if (!entry) continue;
      if (action === 'keep') delete entry.conditional;
      else if (action === 'omit') omitted.add(entry);
      changed = true;
    }
    chart.notes = chart.notes.filter((note) => !omitted.has(note));
    chart.notes.forEach((note, index) => {
      note.id = index;
    });
  }
  if (conditional?.rebuildTiming && chart.conditionalBlocks) {
    const blocks = chart.conditionalBlocks;
    const first = blocks.findIndex((block) => block.branch !== undefined && block.branch !== block.defaultBranch);
    if (first >= 0) {
      const anchor = blocks[first]!;
      for (const [note, entry] of branchHeads) {
        const timeUs = secondsToMicroseconds(note.seconds);
        const endTimeUs =
          'endSeconds' in note && note.endSeconds !== undefined && entry.endTimeUs !== undefined
            ? secondsToMicroseconds(note.endSeconds)
            : entry.endTimeUs;
        const movedAtSeconds = conditional.movedAtSeconds?.get(note);
        const movedAtUs = movedAtSeconds === undefined ? undefined : secondsToMicroseconds(movedAtSeconds);
        if (timeUs === entry.timeUs && endTimeUs === entry.endTimeUs) {
          // A later branch can bring the note back to where it started.
          if (movedAtUs !== undefined) entry.movedAtUs = movedAtUs;
          continue;
        }
        changed = true;
        const tag = entry.conditional;
        const owner = tag ? blocks[tag.block] : undefined;
        // The 2P player takes branches of their own, but the 1P player's moved the note.
        const player = isSideChannel(entry.channel, 2) ? (conditional2P ?? conditional) : conditional;
        const onClock = (branch: number): ReplayNote['conditional'] => ({ block: first, branch, clock: true });
        // The default layout remains available to the fingerprint verifier. A
        // changed shared head belongs to the first choice that left that path.
        if (!tag || tag.branch === owner?.defaultBranch) {
          if (timeUs === entry.timeUs) {
            // Only the tail lies behind the choice: the note is played either way, its head possibly before it.
            entry.playedEndTimeUs = endTimeUs;
            if (movedAtUs !== undefined) entry.movedAtUs = movedAtUs;
            continue;
          }
          const taken = tag && player.selections[tag.block];
          // The block's branch replaces the notes from its time on; the ones before it are played.
          if (
            owner &&
            taken !== undefined &&
            taken !== owner.defaultBranch &&
            note.conditionalHidden === true &&
            timeUs >= secondsToMicroseconds(player.blocks[tag!.block]!.seconds)
          ) {
            entry.conditional = onClock(anchor.defaultBranch);
            continue;
          }
          chart.notes.push({ ...entry, conditional: onClock(anchor.defaultBranch) });
          entry.conditional = onClock(anchor.branch!);
        }
        if (movedAtUs !== undefined) entry.movedAtUs = movedAtUs;
        entry.timeUs = timeUs;
        if (endTimeUs !== undefined) entry.endTimeUs = endTimeUs;
      }
      chart.notes.sort(compareReplayNotes);
      chart.notes.forEach((note, id) => {
        note.id = id;
      });
    }
  }
  if (recordSettledNotes(chart, options, branchHeads)) changed = true;
  if (changed) chart.arrangedNotes = arranged;
}

/**
 * Tags the notes a play settled at its choices (`ConditionalPlay.settleNotes`) by what it played: the tag of a note need
 * not tell then. A note of the default chart keeps its place in that chart, which the fingerprint holds. Returns whether
 * it changed any.
 */
function recordSettledNotes(
  chart: ReplayChart,
  { conditional, conditional2P }: ReplayRecorderOptions,
  branchHeads: ReadonlyMap<TimedPlayableNote | TimedLandmineNote, ReplayNote>,
): boolean {
  const blocks = chart.conditionalBlocks;
  if (conditional?.settleNotes === undefined || blocks === undefined) return false;
  let changed = false;
  for (const [note, entry] of branchHeads) {
    const player = isSideChannel(entry.channel, 2) ? (conditional2P ?? conditional) : conditional;
    const isDefault = isReplayDefaultNote(entry, blocks);
    // The clock is the 1P player's, and only its moves are recorded above. The 2P player's branches can end a note too.
    // A note the clock moved off its default place, untaken, was played nowhere: its entry there keeps its own tail.
    const isInPlace = entry.timeUs === secondsToMicroseconds(note.seconds);
    const endSeconds = isInPlace && 'endSeconds' in note ? note.endSeconds : undefined;
    const endTimeUs = endSeconds === undefined ? undefined : secondsToMicroseconds(endSeconds);
    if (entry.endTimeUs !== undefined && endTimeUs !== undefined && endTimeUs !== readPlayedEndTimeUs(entry)) {
      if (isDefault) entry.playedEndTimeUs = endTimeUs;
      else entry.endTimeUs = endTimeUs;
      changed = true;
    }
    const settledAt = player.settledAt?.get(note);
    const inPlay = note.conditionalHidden !== true;
    if (settledAt === undefined || isReplayNotePlayed(entry, blocks) === inPlay) continue;
    changed = true;
    if (isDefault) {
      if (inPlay) delete entry.conditional;
      else entry.conditional = { block: settledAt, branch: blocks[settledAt]!.defaultBranch };
      continue;
    }
    const { block: own } = entry.conditional!;
    const taken = player.selections[own];
    const block = inPlay && (taken === undefined || taken === blocks[own]!.defaultBranch) ? settledAt : own;
    entry.conditional = { block, branch: inPlay ? player.selections[block]! : unpickedBranch(player.blocks[block]!) };
  }
  return changed;
}

function readPlayedEndTimeUs(note: ReplayNote): number | undefined {
  return note.playedEndTimeUs ?? note.endTimeUs;
}

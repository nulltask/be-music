import type { TimedPlayableNote, TimedLandmineNote } from '../playable-notes.ts';
import { isDormantConditionalTag, type ConditionalPlay } from '../core/conditional-play.ts';
import { unpickedBranch } from '../core/conditional-branches.ts';
import { isSideChannel } from '../core/two-player.ts';
import { isReplayDefaultNote, isReplayNotePlayed } from './conditional-blocks.ts';
import {
  hasChartPlayOptions,
  resolveLandmineDamageBase,
  type ChartOptionProgram,
  type ChartPlayOptionProgram,
  type PlayerChartPlayOptions,
} from '@be-music/chart-model';
import type { BeatorajaCustomJudge } from '../ruleset/custom-judge.ts';
import type { EffectiveBattleMode } from '../core/battle-mode.ts';
import type { ChartPlayVariant } from '@be-music/chart-model';
import type { LR2ExtraLevel } from '../core/lr2-extra-lanes.ts';
import type { ScrollTimelinePoint } from '@be-music/chart-model';
import type { ScrollModifier } from '../core/scroll-modifier.ts';
import type { LongNoteModifier } from '../core/long-note-modifier.ts';
import type { LongNoteOverride } from '../core/long-note-override.ts';
import { LONG_NOTE_SEMANTICS } from './legacy-long-notes.ts';
import { resolveReplaySourceChannel } from './source-channel.ts';
import type { MineModifier } from '../core/mine-modifier.ts';
import type { ScratchSpin } from '../core/scratch-spin.ts';
import { createInputSourceTable, type InputSource } from '../core/input-source.ts';
import type { ReplayAnalogScratch } from './input-sources.ts';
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
import { resolveChartBPMs, resolveOpeningMeasureSeconds } from '../core/opening-measure.ts';
import { resolveDXRankLabel } from '../ruleset/score.ts';
import type { GaugePick, GaugeAutoShift, GaugeShiftBottom } from '../ruleset/gauge-type.ts';
import type { RulesetId } from '../ruleset/definitions.ts';
import packageJSON from '../../package.json' with { type: 'json' };
import {
  BE_MUSIC_REPLAY_FORMAT,
  BE_MUSIC_REPLAY_VERSION,
  type BeMusicReplay,
  type ReplayChart,
  type ReplayCourseStage,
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
  Partial<Pick<PreparedPlaybackChartData, 'resolvedChart'>>;

export interface ReplayRecorderPlaySettings {
  /** Absent retains beatoraja-compatible bmson zero-total recovery. */
  bmsonTotalMode?: import('../ruleset/bmson-total.ts').BmsonTotalMode;
  options?: ReplayOptionState;
  mode: 'manual' | 'auto';
  autoScratch: boolean;
  judgeAlgorithm?: 'combo' | 'duration' | 'lowest';
  lr2Gambol?: 1 | 2;
  customJudge?: BeatorajaCustomJudge;
  longNoteModifier?: LongNoteModifier;
  longNoteRate?: number;
  sevenToNinePattern?: import('../core/seven-to-nine.ts').SevenToNinePattern;
  sevenToNineType?: import('../core/seven-to-nine.ts').SevenToNineType;
  sevenToNineThresholdBPM?: number;
  sevenToNineApplied?: boolean;
  battleMode?: EffectiveBattleMode;
  battleSourceVariant?: ChartPlayVariant;
  battleTempo?: number;
  battleAssist1P?: boolean;
  battleAssist2P?: boolean;
  battleChangedObjectCount?: number;
  battleDroppedObjectCount?: number;
  dBattleScratch?: boolean;
  lr2ExtraMode?: boolean;
  lr2ExtraLevel?: LR2ExtraLevel;
  lr2Mania?: import('./format.ts').ReplayLR2Mania;
  lr2ExtraEffectiveLevel?: LR2ExtraLevel;
  lr2ExtraConvertedObjectCount?: number;
  lr2ExtraTempo?: number;
  extraNoteDepth?: number;
  extraNoteScratch?: boolean;
  /** Actual source conversions, including overwritten additions; independent of record policy. */
  extraNoteChangeCount?: number;
  longNoteModifierChangeCount?: number;
  /** See `ReplayPlay.longNoteOverride`. */
  longNoteOverride?: LongNoteOverride;
  longNoteOverrideChangeCount?: number;
  mineModifier?: MineModifier;
  scrollModifier?: ScrollModifier;
  scrollSection?: number;
  scrollRate?: number;
  scrollModifierTimeline?: ScrollTimelinePoint[];
  scrollModifierChanged?: boolean;
  mineModifierChangeCount?: number;
  autoScratch1P?: boolean;
  autoScratch2P?: boolean;
  /** ANY KEY routed the play's presses (`PlayerOptions.anyKey`). */
  anyKey?: boolean;
  /** The gauge the engine ran (`PlayerOptions.gauge`, else `recordReplay.gauge`); `GROOVE` when neither is set. */
  gauge?: GaugePick;
  randomLane?: { p1?: string; p2?: string };
  /** The player's CRAZY selections the play ran with (`ReplayPlay.playerChartPlayOptions`); recorded when not empty. */
  playerChartPlayOptions?: PlayerChartPlayOptions;
  dpFlip?: boolean;
  judgeWindowOverrideMs?: number;
  /** Judgment-window ruleset the engine ran (`PlayerOptions.judgeRuleset`). Absent = `'lr2'`. */
  judgeRuleset?: RulesetId;
  /** The play's `#RANDOM` / `#SWITCH` outcomes (`PlayerOptions.randomDraws`). Recorded when non-empty. */
  randomDraws?: RandomDraws;
  /** The play ended the moment its survival gauge emptied (`PlayerOptions.endOnFailure`). Recorded when true. */
  endOnFailure?: boolean;
  gaugeAutoShift?: GaugeAutoShift;
  bottomShiftableGauge?: GaugeShiftBottom;
  /** The course stage the play was (`PlayerOptions.course`). */
  course?: ReplayCourseStage;
  /** The play tempo (`PlayerOptions.speed`). Recorded when it is not 1. */
  tempo?: number;
  /** What the player sees at the start (`PlayerOptions.recordReplay.view`): hi-speed, covers and lift. */
  view?: ReplayViewState;
  /** How the host turned an analog turntable axis into presses and releases (`ReplayPlay.analogScratch`). */
  analogScratch?: ReplayAnalogScratch;
  native?: Record<string, string | number | boolean | null>;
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
  /** Dynamic `#EXRANKxx` changes the engine collected (chart order). */
  dynamicJudgeRankChanges?: ReadonlyArray<{ seconds: number; exRankValue: number }>;
  /** A stitched NONSTOP chart's later stages taking over the judge rank (`PlayerPlaySettings.stageRanks`). */
  stageRanks?: ReadonlyArray<{
    seconds: number;
    rank: number;
    table: 'chart' | 'lr2-nonstop' | 'bmson' | 'bms-exrank' | 'bms-exrank-change';
  }>;
  /** LR2 negative-BPM reversal (chart seconds, #134) — recorded so re-simulations freeze judging at the same point. */
  reversalSeconds?: number;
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
      if (!Number.isSafeInteger(timeUs) || timeUs < (optionChanges.at(-1)?.timeUs ?? 0))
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
 * replay's key order.
 */
function buildReplayPlay(
  options: ReplayRecorderOptions,
  {
    aborted,
    abortedAtSeconds,
    completedAtReversal,
    exitedReversal,
    secondPlayer,
  }: Omit<ReplayRecorderFinalizeInput, 'reversalActivationSeconds'>,
  recorded: RecordedPlayChanges,
): ReplayPlay {
  const play: ReplayPlay = {
    inputSources: recorded.inputSources,
    mode: options.play.mode,
    autoScratch: options.play.autoScratch,
    gauge: options.play.gauge ?? 'GROOVE',
    longNoteSemantics: LONG_NOTE_SEMANTICS,
  };
  if (secondPlayer !== undefined) play.gauge2P = secondPlayer.gauge;
  if (options.play.randomLane !== undefined) play.randomLane = options.play.randomLane;
  if (options.play.playerChartPlayOptions !== undefined && Object.keys(options.play.playerChartPlayOptions).length > 0)
    play.playerChartPlayOptions = { ...options.play.playerChartPlayOptions };
  if (options.play.dpFlip !== undefined) play.dpFlip = options.play.dpFlip;
  if (options.play.judgeWindowOverrideMs !== undefined) {
    play.judgeWindowOverrideMs = options.play.judgeWindowOverrideMs;
  }
  if (options.play.judgeRuleset !== undefined) play.judgeRuleset = options.play.judgeRuleset;
  if (options.play.randomDraws !== undefined && options.play.randomDraws.length > 0) {
    play.randomDraws = options.play.randomDraws.map((draw) => ({ ...draw }));
  }
  if (completedAtReversal) play.completedAtReversal = true;
  if (aborted === true) {
    play.aborted = true;
    if (exitedReversal) play.exitedReversal = true;
    if (abortedAtSeconds !== undefined) play.abortedAtUs = secondsToMicroseconds(abortedAtSeconds);
  }
  if (options.play.bmsonTotalMode !== undefined) play.bmsonTotalMode = options.play.bmsonTotalMode;
  if (options.play.bottomShiftableGauge !== undefined) play.bottomShiftableGauge = options.play.bottomShiftableGauge;
  if (options.play.gaugeAutoShift !== undefined) play.gaugeAutoShift = options.play.gaugeAutoShift;
  if (options.play.endOnFailure === true) play.endOnFailure = true;
  if (options.play.course !== undefined) play.course = structuredClone(options.play.course);
  if (options.play.tempo !== undefined && options.play.tempo !== 1) play.tempo = options.play.tempo;
  if (recorded.tempoChanges.length > 0) play.tempoChanges = recorded.tempoChanges.map((change) => ({ ...change }));
  if (options.play.view !== undefined) play.view = structuredClone(options.play.view);
  if (options.play.judgeAlgorithm !== undefined) play.judgeAlgorithm = options.play.judgeAlgorithm;
  if (options.play.lr2Gambol !== undefined) play.lr2Gambol = options.play.lr2Gambol;
  if (options.play.customJudge !== undefined) play.customJudge = { ...options.play.customJudge };
  if (options.play.scrollModifier !== undefined) play.scrollModifier = options.play.scrollModifier;
  if (options.play.scrollSection !== undefined) play.scrollSection = options.play.scrollSection;
  if (options.play.scrollRate !== undefined) play.scrollRate = options.play.scrollRate;
  if (options.play.scrollModifierTimeline !== undefined)
    play.scrollModifierTimeline = options.play.scrollModifierTimeline.map((point) => ({ ...point }));
  if (options.play.scrollModifierChanged !== undefined)
    play.scrollModifierChanged = options.conditional?.scrollModifierChanged ?? options.play.scrollModifierChanged;
  if (options.play.mineModifier !== undefined) play.mineModifier = options.play.mineModifier;
  if (options.play.mineModifierChangeCount !== undefined)
    play.mineModifierChangeCount = options.play.mineModifierChangeCount;
  for (const field of [
    'sevenToNinePattern',
    'sevenToNineType',
    'sevenToNineThresholdBPM',
    'sevenToNineApplied',
    'battleMode',
    'battleSourceVariant',
    'battleTempo',
    'battleAssist1P',
    'battleAssist2P',
    'battleChangedObjectCount',
    'battleDroppedObjectCount',
    'dBattleScratch',
  ] as const)
    if (options.play[field] !== undefined) Object.assign(play, { [field]: options.play[field] });
  for (const field of [
    'lr2ExtraMode',
    'lr2ExtraLevel',
    'lr2ExtraEffectiveLevel',
    'lr2ExtraConvertedObjectCount',
    'lr2ExtraTempo',
  ] as const)
    if (options.play[field] !== undefined) Object.assign(play, { [field]: options.play[field] });
  if (options.play.lr2Mania !== undefined)
    play.lr2Mania = { ...options.play.lr2Mania, changes: { ...options.play.lr2Mania.changes } };
  if (options.play.extraNoteDepth !== undefined) play.extraNoteDepth = options.play.extraNoteDepth;
  if (options.play.extraNoteScratch !== undefined) play.extraNoteScratch = options.play.extraNoteScratch;
  if (options.play.extraNoteChangeCount !== undefined) play.extraNoteChangeCount = options.play.extraNoteChangeCount;
  if (options.play.longNoteRate !== undefined) play.longNoteRate = options.play.longNoteRate;
  if (options.play.longNoteModifierChangeCount !== undefined)
    play.longNoteModifierChangeCount = options.play.longNoteModifierChangeCount;
  if (options.play.longNoteModifier !== undefined) play.longNoteModifier = options.play.longNoteModifier;
  if (options.play.longNoteOverride !== undefined) play.longNoteOverride = options.play.longNoteOverride;
  if (options.play.longNoteOverrideChangeCount !== undefined)
    play.longNoteOverrideChangeCount = options.play.longNoteOverrideChangeCount;
  if (options.play.autoScratch1P !== undefined) play.autoScratch1P = options.play.autoScratch1P;
  if (options.play.autoScratch2P !== undefined) play.autoScratch2P = options.play.autoScratch2P;
  if (options.play.anyKey === true) play.anyKey = true;
  if (recorded.initialOptions !== undefined) play.options = { ...recorded.initialOptions };
  if (recorded.optionChanges.length > 0) play.optionChanges = structuredClone(recorded.optionChanges);
  if (recorded.viewChanges.length > 0) play.viewChanges = structuredClone(recorded.viewChanges);
  if (recorded.controlInputs.length > 0) play.controlInputs = recorded.controlInputs.map((input) => ({ ...input }));
  if (options.play.analogScratch !== undefined) play.analogScratch = { ...options.play.analogScratch };
  if (options.play.native !== undefined) play.native = options.play.native;
  return play;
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
  const timelineSource = options.dynamicJudgeRankChanges ?? [];
  if (timelineSource.length > 0) judgeRank.timeline = toRulesetRankTimeline(timelineSource);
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
  const openingMeasureSeconds = resolveOpeningMeasureSeconds(json);
  if (openingMeasureSeconds !== undefined) result.openingMeasureUs = secondsToMicroseconds(openingMeasureSeconds);
  if (json.bms.bmd === true) result.bmd = true;
  if (Number.isFinite(json.metadata.bpm)) result.headerBPM = json.metadata.bpm;
  let minBPM = Infinity;
  let maxBPM = -Infinity;
  for (const bpm of resolveChartBPMs(resolved)) {
    if (!Number.isFinite(bpm)) continue;
    minBPM = Math.min(minBPM, bpm);
    maxBPM = Math.max(maxBPM, bpm);
  }
  if (minBPM <= maxBPM) result.bpmRange = { min: minBPM, max: maxBPM };
  if (json.bmson.info.totalUnit !== undefined) result.totalUnit = json.bmson.info.totalUnit;
  if (typeof options.reversalSeconds === 'number' && Number.isFinite(options.reversalSeconds)) {
    result.reversalTimeUs = secondsToMicroseconds(options.reversalSeconds);
  }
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
  // A chart moved behind a blank measure is not the chart its fingerprints name, whether the host passed it as the source
  // or the engine took the chart it was handed. A NONSTOP course's stitched chart is one of its own, which was stitched
  // with that measure in it.
  const isMoved = (chart: BeMusicJSON): boolean =>
    chart.bms.openingMeasure === true && options.play.course?.kind !== 'nonstop';
  if (source !== undefined && isMoved(source)) return {};
  const played = source !== undefined ? tryResolveSource(source, draws) : undefined;
  if (source !== undefined && played !== undefined) {
    return {
      chartFingerprint: tryFingerprint(() => computeChartFingerprint(source, { chartPath })),
      playFingerprint: tryFingerprint(() => computePlayFingerprint(played, { chartPath })),
    };
  }
  if (isMoved(options.json)) return {};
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

function recordSelectedTimeline(
  chart: ReplayChart,
  options: ReplayRecorderOptions,
  reversalActivationSeconds?: number,
): void {
  // A branch can change both the A6 cues and their effective times during play.
  if (options.chartOptions && (Object.keys(options.chartOptions.initial).length || options.chartOptions.cues.length))
    chart.chartOptions = structuredClone(options.chartOptions);
  // So can the `#EXRANKxx` changes: a play judged again reads its windows from these.
  if (options.conditional?.judgeRankChanges) {
    const timeline = toRulesetRankTimeline(options.conditional.judgeRankChanges());
    if (timeline.length > 0) chart.judgeRank.timeline = timeline;
    else delete chart.judgeRank.timeline;
  }
  if (options.conditional?.reversal) {
    const point = options.conditional.reversal.point;
    if (point) chart.reversalTimeUs = secondsToMicroseconds(point.seconds);
    else delete chart.reversalTimeUs;
  }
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
    const endSeconds = 'endSeconds' in note ? note.endSeconds : undefined;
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

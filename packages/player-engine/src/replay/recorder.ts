import { buildRulesetResult } from './ruleset-result.ts';
import type { TimedPlayableNote, TimedLandmineNote } from '../playable-notes.ts';
import type { SessionPlaybackChart } from '../core/chart-in-play.ts';
import { createConditionalHistory, PRESS_REACH_US, type WatchedNote } from '../core/conditional-history.ts';
import { countChangedObjectsInPlay, type ChangedObject } from '../core/conditional-changed-objects.ts';
import { chartPlaceOf, type ConditionalPlay } from '../core/conditional-play.ts';
import { unpickedBranch } from '../core/conditional-branches.ts';
import { isSideChannel } from '../core/two-player.ts';
import { isReplayDefaultNote, isReplayNotePlayed, type ReplayBlockTime } from './conditional-blocks.ts';
import {
  hasChartPlayOptions,
  resolveLandmineDamageBase,
  type ChartOptionProgram,
  type ChartPlayOptionProgram,
} from '@be-music/chart-model';
import { resolveReplaySourceChannel } from './source-channel.ts';
import type { ScratchSpin } from '../core/scratch-spin.ts';
import { createInputSourceTable, type InputSource } from '../core/input-source.ts';
import type { ReplayEnd } from './end.ts';
import {
  diffReplayOptions,
  parseReplayOptionState,
  selectReplayOptions,
  type ReplayOptionState,
  type ReplayOptionChange,
} from './options.ts';
import { REPLAY_NATIVE_RULESET_ID } from './parse-results.ts';
import type { ReplayTempoChange, ReplayViewChange, ReplayViewState } from './view.ts';
import {
  computeChartFingerprint,
  computePlayFingerprint,
  hasControlFlow,
  resolveChart,
  type RandomDraws,
} from '@be-music/chart-model';
import { resolveBMSControlFlowWithDraws } from '@be-music/chart-parser/core';
import { resolveIdBase, type BeMusicJSON } from '@be-music/chart-source';
import type { PlayerSummary } from '../core/engine.ts';
import type { PreparedPlaybackChartData } from '../core/bootstrap.ts';
import { readChartJudgeRank } from '../core/judge-window.ts';
import { readChartTotal, toRulesetRankTimeline } from '../ruleset/chart-facts.ts';
import { comparePlayedNotes, compareReplayNotes, diffArrangedNotes } from './arranged-notes.ts';
import { resolveLandmineGaugeEffect } from '../core/landmine.ts';
import type { RulesetId } from '../ruleset/definitions.ts';
import type { GaugeAutoShift, GaugePick } from '../ruleset/gauge-type.ts';
import {
  recordedGaugeAutoShift,
  recordedRandomLane,
  type ReplayExtraNotes,
  type ReplayMineModifier,
} from './modifiers.ts';
import packageJSON from '../../package.json' with { type: 'json' };
import { withoutUndefined } from '@be-music/shared-utils/core';
import {
  BE_MUSIC_REPLAY_FORMAT,
  BE_MUSIC_REPLAY_VERSION,
  createReplayRules,
  type BeMusicReplay,
  type ReplayChart,
  type ReplayInputAction,
  type ReplayControlInputEvent,
  type ReplayInputEvent,
  type ReplayNote,
  type ReplayPlay,
  type ReplayRecorderInfo,
} from './format.ts';

export { REPLAY_NATIVE_RULESET_ID };

/** `@be-music/player-engine` version stamped into `recorder.engine` of every log this engine records. */
export const REPLAY_ENGINE_VERSION: string = packageJSON.version;
const ENGINE_VERSION = REPLAY_ENGINE_VERSION;

/**
 * Chart data the recorder snapshots — structurally a subset of the engine's `PreparedPlaybackChartData`, so the
 * engine can hand its prepared bundle over verbatim.
 */
export type ReplayRecorderChartData = Pick<
  PreparedPlaybackChartData,
  | 'notes'
  | 'landmineNotes'
  | 'invisibleNotes'
  | 'backgroundNotes'
  | 'activeFreeZoneChannels'
  | 'scorableNotes'
  | 'laneDisplayMode'
> &
  Partial<Pick<SessionPlaybackChart, 'resolvedChart'>>;

/** The fields of a replay's `play` that the recorder writes from what happened during the play, not from its settings. */
type RecordedPlayField =
  | 'inputSources'
  | 'rules'
  | 'end'
  | 'openingMeasureUs'
  | 'tempoChanges'
  | 'optionChanges'
  | 'viewChanges'
  | 'controlInputs';

/** The settings a play starts with, as its replay records them: every field of {@link ReplayPlay} of that kind. */
export interface ReplayRecorderPlaySettings extends Omit<
  ReplayPlay,
  RecordedPlayField | 'gauge' | 'randomDraws' | 'dpFlip' | 'gaugeAutoShift' | 'mines' | 'extraNotes'
> {
  /** The mine modifier, REMOVE with the mines it took out: the replay counts those the play had by the branches taken. */
  mines?:
    | Exclude<ReplayMineModifier, { modifier: 'REMOVE' }>
    | { modifier: 'REMOVE'; removed: readonly ChangedObject[] };
  /** EXTRA NOTE, with the background sounds it made notes of: the replay tells whether the play had one of them. */
  extraNotes?: Omit<ReplayExtraNotes, 'changed'> & { sounds: readonly ChangedObject[] };
  /** Whether the sides were swapped. Recorded when they were. */
  dpFlip?: boolean;
  /** `PlayerOptions.gaugeAutoShift`. Recorded unless it is `NONE`. */
  gaugeAutoShift?: GaugeAutoShift;
  /** `PlayerOptions.judgeRuleset`, recorded as `rules.ruleset`; `lr2` when it is not set. */
  judgeRuleset?: RulesetId;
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
  'gauge' | 'randomLane' | 'playerChartPlayOptions' | 'dpFlip' | 'view' | 'options' | 'analogScratch'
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

/** {@link ReplayEnd}, as the engine has it: a play given up has the chart second the judge had settled through. */
export type RecordedPlayEnd =
  | Exclude<ReplayEnd, { timeUs: number }>
  | { reason: Extract<ReplayEnd, { timeUs: number }>['reason']; seconds: number };

export interface ReplayRecorderFinalizeInput {
  summary: PlayerSummary;
  maxCombo?: number;
  /** How the play ended (`ReplayPlay.end`), in chart seconds. Absent: the chart was over. */
  end?: RecordedPlayEnd;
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
   */
  recordInput(
    action: ReplayInputAction,
    timeSeconds: number,
    source: InputSource | undefined,
    channels: Iterable<string>,
    inferred?: boolean,
    spin?: ScratchSpin,
    code?: string,
  ): void;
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
  if (branchHeads !== undefined) followChoices(options, branchHeads);
  const inputs: ReplayInputEvent[] = [];
  const inputSources = createInputSourceTable({ deviceNames: options.includeDeviceNames === true });
  let discarded = false;
  let emptyPoorCount = 0;
  const viewChanges: ReplayViewChange[] = [];
  const controlInputs: ReplayControlInputEvent[] = [];
  const initialOptions =
    options.play.options === undefined ? undefined : parseReplayOptionState(selectReplayOptions(options.play.options));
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
    recordInput: (action, timeSeconds, source, channels, inferred, spin, code): void => {
      if (discarded) return;
      const channelList = [...channels];
      if (channelList.length === 0) {
        return;
      }
      const event: ReplayInputEvent = {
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
      inputs.push(event);
    },
    recordEmptyPoor: (): void => {
      if (discarded) return;
      emptyPoorCount += 1;
    },
    recordOptionChange: (timeSeconds, values): void => {
      if (discarded) return;
      const change = diffReplayOptions(currentOptions, parseReplayOptionState(selectReplayOptions(values)));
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
    finalize: ({ summary, maxCombo, end, reversalActivationSeconds, secondPlayer }): BeMusicReplay => {
      if (discarded) throw new Error('Cannot finalize a discarded practice replay');
      recordSelectedTimeline(chart, options, reversalActivationSeconds);
      if (branchHeads) recordSelectedNotes(chart, options, branchHeads);
      const play = buildReplayPlay(
        options,
        {
          summary,
          maxCombo,
          end,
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
          native: buildRulesetResult(REPLAY_NATIVE_RULESET_ID, summary, {
            maxCombo,
            // Two players share the recorder: each side\'s empty POORs are its own summary\'s.
            emptyPoor: secondPlayer === undefined ? emptyPoorCount : summary.emptyPoor,
            gauge: play.gauge.p1,
            score: options.moneyScore === true,
          }),
          ...(secondPlayer !== undefined
            ? {
                secondPlayer: buildRulesetResult(REPLAY_NATIVE_RULESET_ID, secondPlayer.summary, {
                  maxCombo: secondPlayer.maxCombo,
                  emptyPoor: secondPlayer.summary.emptyPoor,
                  gauge: secondPlayer.gauge,
                  score: options.moneyScore === true,
                }),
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
  { play: settings, conditional, conditional2P }: ReplayRecorderOptions,
  { end = { reason: 'complete' }, secondPlayer }: Omit<ReplayRecorderFinalizeInput, 'reversalActivationSeconds'>,
  recorded: RecordedPlayChanges,
): ReplayPlay {
  const { openingMeasureSeconds = 0, playerChartPlayOptions = {} } = settings;
  return withoutUndefined<ReplayPlay>({
    inputSources: recorded.inputSources,
    mode: settings.mode,
    rules: createReplayRules(settings.judgeRuleset ?? 'lr2'),
    autoScratch: { ...settings.autoScratch },
    gauge: { p1: settings.gauge ?? 'GROOVE', ...(secondPlayer !== undefined ? { p2: secondPlayer.gauge } : {}) },
    randomLane: recordedRandomLane(settings.randomLane),
    playerChartPlayOptions: Object.keys(playerChartPlayOptions).length > 0 ? { ...playerChartPlayOptions } : undefined,
    dpFlip: settings.dpFlip === true ? true : undefined,
    judgeWindowOverrideMs: settings.judgeWindowOverrideMs,
    randomDraws: copyUnlessEmpty(settings.randomDraws),
    end: 'seconds' in end ? { reason: end.reason, timeUs: secondsToMicroseconds(end.seconds) } : { ...end },
    bmsonTotalMode: settings.bmsonTotalMode,
    bottomShiftableGauge: settings.bottomShiftableGauge,
    gaugeAutoShift: recordedGaugeAutoShift(settings.gaugeAutoShift),
    endOnFailure: settings.endOnFailure === true ? true : undefined,
    course: structuredClone(settings.course),
    openingMeasureUs: openingMeasureSeconds > 0 ? secondsToMicroseconds(openingMeasureSeconds) : undefined,
    tempo: settings.tempo === 1 ? undefined : settings.tempo,
    tempoChanges: copyUnlessEmpty(recorded.tempoChanges),
    view: structuredClone(settings.view),
    judgeAlgorithm: settings.judgeAlgorithm,
    lr2Gambol: settings.lr2Gambol,
    customJudge: settings.customJudge && { ...settings.customJudge },
    longNotes: settings.longNotes && { ...settings.longNotes },
    longNoteOverride: settings.longNoteOverride,
    mines: recordedMines(settings.mines, { conditional, conditional2P }),
    scroll: recordedScroll(settings.scroll, conditional),
    battle: structuredClone(settings.battle),
    sevenToNine: settings.sevenToNine && { ...settings.sevenToNine },
    extraNotes: recordedExtraNotes(settings.extraNotes, { conditional, conditional2P }),
    lr2Extra: settings.lr2Extra && { ...settings.lr2Extra },
    lr2Mania: settings.lr2Mania && { ...settings.lr2Mania },
    anyKey: settings.anyKey === true ? true : undefined,
    options: recorded.initialOptions && { ...recorded.initialOptions },
    optionChanges: recorded.optionChanges.length > 0 ? structuredClone(recorded.optionChanges) : undefined,
    viewChanges: recorded.viewChanges.length > 0 ? structuredClone(recorded.viewChanges) : undefined,
    controlInputs: copyUnlessEmpty(recorded.controlInputs),
    analogScratch: settings.analogScratch && { ...settings.analogScratch },
  });
}

type PlayersBlocks = Pick<ReplayRecorderOptions, 'conditional' | 'conditional2P'>;

/** The mine modifier of the play: REMOVE counts no mine of a `#CONDITIONAL` branch the play did not take. */
function recordedMines(mines: ReplayRecorderPlaySettings['mines'], players: PlayersBlocks): ReplayPlay['mines'] {
  if (mines?.modifier !== 'REMOVE') return mines && { ...mines };
  return { modifier: mines.modifier, removed: countChangedObjectsInPlay(mines.removed, players) };
}

/** EXTRA NOTE as the play had it: the notes it made in a `#CONDITIONAL` branch not taken changed nothing. */
function recordedExtraNotes(
  extraNotes: ReplayRecorderPlaySettings['extraNotes'],
  players: PlayersBlocks,
): ReplayPlay['extraNotes'] {
  if (extraNotes === undefined) return undefined;
  const { sounds, ...settings } = extraNotes;
  return { ...settings, changed: countChangedObjectsInPlay(sounds, players) > 0 };
}

/** The scroll modifier of the play: a `#CONDITIONAL` branch taken can give the chart changes to take out. */
function recordedScroll(scroll: ReplayPlay['scroll'], conditional: ConditionalPlay | undefined): ReplayPlay['scroll'] {
  if (scroll?.modifier !== 'REMOVE') return structuredClone(scroll);
  return { ...scroll, changed: conditional?.scrollModifierChanged ?? scroll.changed };
}

function copyUnlessEmpty<Entry extends object>(entries: readonly Entry[] = []): Entry[] | undefined {
  return entries.length > 0 ? entries.map((entry) => ({ ...entry })) : undefined;
}

function buildReplayChart(
  options: ReplayRecorderOptions,
  branchHeads?: Map<TimedPlayableNote | TimedLandmineNote, ReplayNote>,
): ReplayChart {
  const { json, chart } = options;
  const idBase = resolveIdBase(json);
  const resolved = chart.resolvedChart ?? resolveChart(json);
  const chartLNMode = resolved.lnMode;
  const notes: ReplayNote[] = [];
  const numbers = new Map<ReplayNote, number | undefined>();
  function writeConditionalTag(entry: ReplayNote, note: TimedPlayableNote | TimedLandmineNote): boolean {
    // A host can play the `#DEFAULT` content on its own: a chart without blocks has no branches to tag.
    const tag = options.conditional && note.event.prepared?.conditional;
    if (!tag) return false;
    const { alternate } = note;
    entry.conditional = { block: tag.block, branch: tag.branch, ...(alternate !== undefined ? { alternate } : {}) };
    return true;
  }
  function withConditionalTag(entry: ReplayNote, note: TimedPlayableNote | TimedLandmineNote): ReplayNote {
    const tag = writeConditionalTag(entry, note);
    if (!tag) numbers.set(entry, note.alternate);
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

  const toReplayMine = (mine: TimedLandmineNote): ReplayNote => ({
    channel: mine.channel,
    ...(resolveReplaySourceChannel(mine) !== mine.channel ? { sourceChannel: resolveReplaySourceChannel(mine) } : {}),
    type: 'mine',
    timeUs: secondsToMicroseconds(mine.seconds),
    damage: resolveLandmineGaugeEffect(mine.event, idBase, json.sourceFormat, resolveLandmineDamageBase(json)).damage,
    ...(mine.silent ? { silent: true } : {}),
    ...(mine.recordsBeat ? { beat: mine.beat } : {}),
  });

  for (const note of chart.notes) {
    const isFreeZone = chart.activeFreeZoneChannels.has(note.channel);
    const hasTail =
      typeof note.endSeconds === 'number' && Number.isFinite(note.endSeconds) && note.endSeconds > note.seconds;
    const entry: ReplayNote = {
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
    if (note.tailRemoved) entry.tailRemoved = true;
    if (note.doubled) entry.doubled = true;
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
    notes.push(withConditionalTag(toReplayMine(mine), mine));
  }
  for (const invisible of chart.invisibleNotes) {
    notes.push(
      withConditionalTag(
        {
          channel: invisible.channel,
          ...(resolveReplaySourceChannel(invisible) !== invisible.channel
            ? { sourceChannel: resolveReplaySourceChannel(invisible) }
            : {}),
          type: 'invisible',
          timeUs: secondsToMicroseconds(invisible.seconds),
          ...(invisible.doubled ? { doubled: true as const } : {}),
        },
        invisible,
      ),
    );
  }
  numberPartedNotes(numbers);
  // A play with `#CONDITIONAL` blocks judges its notes in the order of `compareReplayNotes` (`orderNotesByTime`).
  notes.sort(options.conditional === undefined ? comparePlayedNotes : compareReplayNotes);

  const judgeRank: ReplayChart['judgeRank'] = readChartJudgeRank(json);
  if (options.stageRanks !== undefined && options.stageRanks.length > 0) {
    judgeRank.stageRanks = options.stageRanks.map((change) => ({
      timeUs: secondsToMicroseconds(change.seconds),
      rank: change.rank,
      table: change.table,
    }));
  }

  const result: ReplayChart = {
    sourceFormat: json.sourceFormat,
    laneMode: chart.laneDisplayMode,
    lnMode: chartLNMode,
    judgeRank,
    ...(options.conditional !== undefined
      ? {
          conditionalBlocks: options.conditional.blocks.map((block) => ({
            timeUs: secondsToMicroseconds(block.seconds),
            defaultBranch: block.defaultBranch,
            ...(block.parent !== undefined
              ? { parent: { block: block.parent.block, branch: block.parent.branch } }
              : {}),
          })),
          conditionalLamp: options.conditional.lamp,
        }
      : {}),
    notes,
  };
  if (chart.backgroundNotes !== undefined) {
    const { longNotes, mines } = chart.backgroundNotes;
    result.backgroundNotes = [
      ...longNotes.map((note): ReplayNote => {
        const entry: ReplayNote = {
          channel: note.channel,
          type: 'long',
          timeUs: secondsToMicroseconds(note.seconds),
          endTimeUs: secondsToMicroseconds(note.endSeconds!),
          lnMode: note.longNoteMode ?? chartLNMode,
          generatedLongNote: true,
        };
        // Nothing records the notes it shares a place with, so its number is always written.
        if (!writeConditionalTag(entry, note) && note.alternate !== undefined) entry.alternate = note.alternate;
        return entry;
      }),
      ...mines.map(toReplayMine),
    ].sort(compareReplayNotes);
  }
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
  const total = readChartTotal(resolved);
  if (total !== undefined) result.total = total;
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

/**
 * Writes the numbers of the notes that share a source lane and a time where the order of the notes does not tell which is
 * which: a lane option parted them, or an option made one of them a long note.
 */
function numberPartedNotes(numbers: ReadonlyMap<ReplayNote, number | undefined>): void {
  const alike = new Map<string, ReplayNote[]>();
  for (const note of numbers.keys()) {
    const list = note.type === 'long' ? 'normal' : note.type;
    const key = [list, note.timeUs, note.sourceChannel ?? note.channel].join(':');
    const notes = alike.get(key);
    if (notes) notes.push(note);
    else alike.set(key, [note]);
  }
  for (const notes of alike.values()) {
    const [first] = notes;
    if (notes.every(({ channel, type }) => channel === first!.channel && type === first!.type)) continue;
    for (const note of notes) {
      const alternate = numbers.get(note);
      if (alternate !== undefined) note.alternate = alternate;
    }
  }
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
    const branch = options.conditional?.run.selections[index];
    if (branch !== undefined) block.branch = branch;
    // A branch's tempo moves the blocks after it, and an ancestor's choice closes a nested one with it.
    if (options.conditional) {
      block.timeUs = secondsToMicroseconds(options.conditional.blocks[index]!.seconds);
      const { previousReversals } = options.conditional.run;
      const seconds = previousReversals.get(index);
      if (previousReversals.has(index))
        block.previousReversal = seconds === undefined ? {} : { timeUs: secondsToMicroseconds(seconds) };
      const earlierTimes = readEarlierTimes(options.conditional, index);
      if (earlierTimes !== undefined) block.earlierTimes = earlierTimes;
    }
    if (options.conditional2P === undefined) return;
    const branch2P = options.conditional2P.run.selections[index];
    const timeUs2P = secondsToMicroseconds(options.conditional2P.blocks[index]!.seconds);
    block.secondPlayer = {
      ...(branch2P !== undefined ? { branch: branch2P } : {}),
      ...(timeUs2P !== block.timeUs ? { timeUs: timeUs2P } : {}),
    };
    const earlierTimes = readEarlierTimes(options.conditional2P, index);
    if (earlierTimes !== undefined) block.secondPlayer.earlierTimes = earlierTimes;
  });
}

/** When block `index` was due for the player of `conditional` until the choices that moved or closed it. */
function readEarlierTimes(conditional: ConditionalPlay, index: number): ReplayBlockTime[] | undefined {
  return conditional.history
    ?.times(conditional)
    .get(index)
    ?.map(({ seconds, until }) => ({ timeUs: secondsToMicroseconds(seconds), until }));
}

/** Follows what the choices of the play do to the notes the replay holds ({@link ReplayNote.changes}). */
function followChoices(
  { chart, conditional, conditional2P }: ReplayRecorderOptions,
  branchHeads: ReadonlyMap<TimedPlayableNote | TimedLandmineNote, ReplayNote>,
): void {
  const zoneNotes = new Map<TimedPlayableNote | TimedLandmineNote, TimedPlayableNote>();
  for (const note of chart.scorableNotes) if (note.zone !== undefined) zoneNotes.set(note.zone.column, note);
  const watched: WatchedNote[] = [];
  // Without a chart to lay out again, the choices only switch the notes by their tags.
  if (conditional?.rebuildTiming !== undefined)
    for (const [note, { type, zone }] of branchHeads)
      if (type !== 'invisible' && (type !== 'freezone' || zone === true))
        watched.push({ note, state: zoneNotes.get(note) ?? note });
  const history = createConditionalHistory(watched);
  for (const play of [conditional, conditional2P]) if (play !== undefined) play.history = history;
}

/** Writes the notes as the branches taken played them: their early hits, and their times on the clock of those branches. */
function recordSelectedNotes(
  chart: ReplayChart,
  options: ReplayRecorderOptions,
  branchHeads: ReadonlyMap<TimedPlayableNote | TimedLandmineNote, ReplayNote>,
): void {
  recordDecidingBlocks(options, branchHeads);
  // The notes as they stood before any branch was taken, for a playback, which lays its notes out then, and with what
  // each choice did to them, for a judge.
  const arrangedOf = new Map(chart.notes.map((note) => [note, { ...note }]));
  let changed = false;
  const { conditional, conditional2P } = options;
  const changesOf = conditional?.history?.readChanges();
  for (const [note, entry] of branchHeads) {
    const changes = changesOf?.get(note);
    if (changes === undefined) continue;
    arrangedOf.get(entry)!.changes = changes.map(({ block, clock, place, inPlay }) => ({
      block,
      ...(clock === true ? { clock } : {}),
      ...(place !== undefined ? { timeUs: secondsToMicroseconds(place.seconds) } : {}),
      ...(place?.endSeconds !== undefined ? { endTimeUs: secondsToMicroseconds(place.endSeconds) } : {}),
      ...(inPlay !== undefined ? { inPlay } : {}),
    }));
    changed = true;
  }
  if (recordDefaultTimes(options, branchHeads, arrangedOf)) changed = true;
  // Encode early hits as unconditional heads and remove the displaced alternatives.
  const earlyHeads = [...(conditional?.run.earlyHeads ?? []), ...(conditional2P?.run.earlyHeads ?? [])];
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
        // A later branch can have brought the note back to where it started.
        if (timeUs === entry.timeUs && endTimeUs === entry.endTimeUs) continue;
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
            continue;
          }
          const taken = tag && player.run.selections[tag.block];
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
        entry.timeUs = timeUs;
        if (endTimeUs !== undefined) entry.endTimeUs = endTimeUs;
      }
      chart.notes.sort(compareReplayNotes);
    }
  }
  if (recordSettledNotes(chart, options, branchHeads)) changed = true;
  if (recordEndsAtHead(branchHeads)) changed = true;
  if (changed)
    chart.arrangedNotes = { ...diffArrangedNotes(chart.notes, [...arrangedOf.values()]), changesRecorded: true };
}

/**
 * Tells of each note that a branch with a clock of its own brought in where the note of the `#DEFAULT` branches in its
 * place was ({@link ReplayNote.defaultTimeUs}), when a press before the block could reach that one. A play that lays its
 * notes out again after each choice has them on one clock until then. Returns whether it told any.
 */
function recordDefaultTimes(
  { conditional, conditional2P }: ReplayRecorderOptions,
  branchHeads: ReadonlyMap<TimedPlayableNote | TimedLandmineNote, ReplayNote>,
  arrangedOf: ReadonlyMap<ReplayNote, ReplayNote>,
): boolean {
  if (conditional === undefined || conditional.rebuildTiming !== undefined) return false;
  const leaving = new Map<string, number>();
  const entering: Array<readonly [place: string, arranged: ReplayNote]> = [];
  for (const [note, entry] of branchHeads) {
    const tag = note.event.prepared?.conditional;
    if (tag === undefined || 'mine' in note || entry.type === 'invisible') continue;
    const { blocks, run } = isSideChannel(entry.channel, 2) ? (conditional2P ?? conditional) : conditional;
    const { defaultBranch, seconds } = blocks[tag.block]!;
    const taken = run.selections[tag.block];
    if (taken === undefined || taken === defaultBranch) continue;
    const arranged = arrangedOf.get(entry)!;
    if (tag.branch === taken) entering.push([chartPlaceOf(note), arranged]);
    else if (tag.branch === defaultBranch && arranged.timeUs <= secondsToMicroseconds(seconds) + PRESS_REACH_US)
      leaving.set(chartPlaceOf(note), arranged.timeUs);
  }
  let told = false;
  for (const [place, arranged] of entering) {
    const timeUs = leaving.get(place);
    if (timeUs === undefined || timeUs === arranged.timeUs) continue;
    arranged.defaultTimeUs = timeUs;
    told = true;
  }
  return told;
}

/** Names the blocks that have a say in a note where its tag does not tell ({@link ReplayNote.deciding}). */
function recordDecidingBlocks(
  { conditional, conditional2P }: ReplayRecorderOptions,
  branchHeads: ReadonlyMap<TimedPlayableNote | TimedLandmineNote, ReplayNote>,
): void {
  for (const [note, entry] of branchHeads) {
    const player = isSideChannel(entry.channel, 2) ? (conditional2P ?? conditional) : conditional;
    const deciding = player?.readDecidingBlocks?.(note);
    if (player === undefined || deciding === undefined) continue;
    const { blocks, leaves } = deciding;
    const tag = note.event.prepared?.conditional;
    const isToldByTag =
      tag === undefined
        ? blocks.length === 0
        : blocks.length === 1 &&
          blocks[0] === tag.block &&
          entry.timeUs >= secondsToMicroseconds(player.startSeconds[tag.block]!);
    if (isToldByTag) continue;
    // The blocks behind the one it left at would seem to have a say yet.
    const isLeft = leaves !== undefined && blocks.some((block) => block > leaves);
    entry.deciding = { blocks: [...blocks], ...(isLeft ? { leaves } : {}) };
  }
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
  const changes = conditional.history?.readChanges();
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
    // The last choice whose layout put it in play or took it out.
    const settledAt = (changes?.get(note) ?? []).filter((change) => change.inPlay !== undefined).at(-1)?.block;
    const inPlay = note.conditionalHidden !== true;
    const leaving = inPlay || isDefault ? undefined : player.readDecidingBlocks?.(note)?.leaves;
    if (leaving !== undefined) {
      // Its tag can name a later block, which would seem to have a say yet.
      if (entry.conditional!.block === leaving && !isReplayNotePlayed(entry, blocks)) continue;
      entry.conditional = { block: leaving, branch: unpickedBranch(player.blocks[leaving]!) };
      changed = true;
      continue;
    }
    if (settledAt === undefined) continue;
    if (isReplayNotePlayed(entry, blocks) === inPlay) {
      // The tag says that its own block decided it, but an earlier one can have brought it in, or taken a default one.
      const { block: own, clock } = entry.conditional ?? {};
      if (inPlay === isDefault || own === settledAt || clock === true) continue;
    }
    changed = true;
    if (isDefault) {
      if (inPlay) delete entry.conditional;
      else entry.conditional = { block: settledAt, branch: blocks[settledAt]!.defaultBranch };
      continue;
    }
    const block = inPlay ? settledAt : entry.conditional!.block;
    entry.conditional = {
      block,
      branch: inPlay ? player.run.selections[block]! : unpickedBranch(player.blocks[block]!),
    };
  }
  return changed;
}

/**
 * Marks the long notes whose tail a branch took back to the head (`endBehindHead`): the play judged each as a tap. The
 * microseconds alone do not tell, as a long note of a very fast tempo can end in the one it starts in.
 */
function recordEndsAtHead(branchHeads: ReadonlyMap<TimedPlayableNote | TimedLandmineNote, ReplayNote>): boolean {
  let changed = false;
  for (const [note, entry] of branchHeads) {
    if (entry.type !== 'long' || !('endSeconds' in note) || note.endSeconds === undefined) continue;
    if (note.endSeconds > note.seconds || entry.timeUs !== secondsToMicroseconds(note.seconds)) continue;
    entry.playedEndTimeUs = entry.timeUs;
    changed = true;
  }
  return changed;
}

function readPlayedEndTimeUs(note: ReplayNote): number | undefined {
  return note.playedEndTimeUs ?? note.endTimeUs;
}

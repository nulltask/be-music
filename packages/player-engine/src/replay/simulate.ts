import { AnyKeyRoutes, anyKeyRouteKeys, selectAnyKeyLane, type AnyKeyCandidate } from '../core/any-key.ts';
import { resolvePlugoutScore } from '../ruleset/plugout.ts';
import { resolveReplayNoteEntry } from './conditional-blocks.ts';
import {
  firstNoteInReach,
  isAwaited,
  isInView,
  resolvePressView,
  SEES_EVERY_BRANCH,
  type ActiveHold,
  type SimEntry,
  type SimLane,
  type SimLongStyle,
  type SimMine,
  type SimNote,
} from './simulate-lane.ts';
import { buildSimZones, isSimZoneInner, pressSimZones, resolveSimZoneJudge } from './simulate-zone.ts';
import { resolveAutoScratchSides } from '../core/auto-scratch.ts';
import { resolveScratchChannels } from './scratch-channels.ts';
import { longNoteJudgmentUnits } from '../ruleset/long-note.ts';
import { resolve____RankLabel, resolveLR2MoneyScore } from '../ruleset/score.ts';
import {
  isReplayDefaultNote,
  isReplayNotePlayed,
  resolveReplayConditionalBranch,
  type BeMusicReplay,
  type ReplayInputEvent,
  type ReplayNote,
  type ReplayRulesetResult,
} from './format.ts';
import type { ReplayGaugeHistory } from './gauge-histories.ts';
import {
  createInputSourceLookup,
  endsBackSpinScratch,
  hasScratchCounterpart,
  inputSourceKey,
  isSameInputSource,
  releasesScratchHold,
  type InputSource,
} from '../core/input-source.ts';
import {
  classifyRulesetJudge,
  ignoresLateLongNoteHeadBad,
  hasHellChargeTicks,
  isBackSpinScratch,
  noteLateReachUs,
  addHCNPassing,
  judgeWindowLateReachUs,
  longNoteOwesTailMiss,
  preferJudgeCandidate,
  HCNTickCounter,
  resolveLNEarlyRelease,
  RULESET_JUDGE_NONE,
  RulesetGauge,
  resolveGaugeEndOnFailure,
  selectJudgeWindowSet,
  type GaugeJudgeIndex,
  type JudgeSelectionCandidate,
  type LNJudgeIndex,
  type RulesetJudgeIndex,
} from '../ruleset/index.ts';
import {
  courseStageCarryCombo,
  resolveRulesetConfig,
  type JudgeWindowSetUs,
  type RulesetId,
  type ResolveRulesetOptions,
  type RulesetConfig,
  type RulesetWindowTables,
} from './rulesets.ts';

import { withJudgedLongNotes } from './legacy-long-notes.ts';

export type { RulesetId, BeatorajaJudgeAlgorithm, ResolveRulesetOptions } from './rulesets.ts';
export {
  resolveRulesetConfig,
  resolveLR2DefaultTotal,
  resolveBeatorajaDefaultTotal,
  resolve____GaugeUnit,
  resolveLR2HardDamageMultiplier,
  resolveBeatorajaHardRecoverMultiplier,
} from './rulesets.ts';

export interface SimulateReplayOptions extends ResolveRulesetOptions {
  ruleset: RulesetId;
  /** Side of a recorded two-player play; defaults to player 1. Player 2 uses its recorded gauge. */
  player?: 1 | 2;
  /** Overrides the log's `play.endOnFailure`: whether judging stops the moment a survival gauge empties. */
  endOnFailure?: boolean;
  /**
   * Hears every judgment as the simulation scores it, in the order it scores them (`judgment-timeline.ts` builds a
   * replay's judgment timeline from them). Observing changes nothing the simulation derives.
   */
  onJudgment?: ReplayJudgmentObserver;
  /**
   * Hears the chart µs of the judgment that first empties the survival gauge mid-play, once (`rejudgeReplay` stops
   * the other rulesets there). Observing changes nothing the simulation derives.
   */
  onFailure?: (atUs: number) => void;
}

/** A judgment's kind in a {@link ReplayJudgmentEvent}: a scored window, a missed POOR, or an empty POOR. */
export type ReplayJudgmentKind = 'pgreat' | 'great' | 'good' | 'bad' | 'poor' | 'empty-poor';

/** One judgment a replay simulation scored, with the running totals just after it. */
export interface ReplayJudgmentEvent {
  /** Chart µs the judgment happened at: the press or release that made it, or the deadline that settled it. */
  readonly atUs: number;
  readonly judgment: ReplayJudgmentKind;
  /** The lane judged; absent for an empty POOR no lane is known for. */
  readonly channel?: string;
  /** The judged note's head time (µs); absent for an empty POOR, which takes no note. */
  readonly noteTimeUs?: number;
  /** Whether the note is done with this judgment (a tap, a long note's last judgment); false for a charge head. */
  readonly settlesNote: boolean;
  /** Note time minus input time (µs) for a timed judgment: positive is early (FAST). */
  readonly deltaUs?: number;
  readonly combo: number;
  readonly maxCombo: number;
  readonly exScore: number;
  /** The gauge after the judgment, in percent of its maximum. */
  readonly gauge: number;
}

/** Hears a replay simulation's judgments ({@link SimulateReplayOptions.onJudgment}). */
export type ReplayJudgmentObserver = (event: ReplayJudgmentEvent) => void;

const JUDGMENT_KINDS: readonly ReplayJudgmentKind[] = ['pgreat', 'great', 'good', 'bad', 'poor', 'empty-poor'];

/** The rulesets `simulateReplay` scores under, in display order. */
export const REPLAY_SIMULATOR_RULESETS: readonly ['lr2', 'beatoraja', '____', 'plugout'] = [
  'lr2',
  'beatoraja',
  '____',
  'plugout',
];

/**
 * Re-derives one ruleset's judgments / EX-SCORE / combo / gauge from a replay's canonical data (resolved chart +
 * raw input stream + play settings). Pure function — never mutates the replay.
 *
 * The LR2 simulation follows lr2oraja / OpenLR2 semantics, the beatoraja simulation the current beatoraja master,
 * and the That-Which-Must-Not-Be-Named simulation the community-measured behavior of recent arcade versions (with documented stand-ins
 * where no measurement exists — see `rulesets.ts`).
 */
export function simulateReplay(replay: BeMusicReplay, options: SimulateReplayOptions): ReplayRulesetResult {
  return simulateReplayWithRuleset(replay, options.ruleset, options);
}

function simulateReplayWithRuleset(
  replay: BeMusicReplay,
  ruleset: RulesetId,
  options: Omit<SimulateReplayOptions, 'ruleset'>,
): ReplayRulesetResult {
  replay = withJudgedLongNotes(replayForPlayer(replay, options.player), ruleset);
  const config = resolveRulesetConfig(replay, ruleset, options);
  const endOnFailure =
    options.endOnFailure ??
    resolveGaugeEndOnFailure(
      replay.play.gaugeAutoShift,
      replay.play.endOnFailure === true,
      replay.play.course === undefined ? config.gaugeSource : undefined,
    );
  return new ReplaySimulation(replay, config, endOnFailure, options.onJudgment, options.onFailure).run();
}

function replayForPlayer(replay: BeMusicReplay, player: 1 | 2 | undefined): BeMusicReplay {
  const twoPlayer = replay.play.battleMode === 'TWO-PLAYER' || replay.play.battleMode === 'COUPLE';
  if (player === 2 && !twoPlayer) throw new RangeError('Player 2 requires a recorded two-player play.');
  if (twoPlayer) {
    player ??= 1;
    const own = (channel: string): boolean => channel.startsWith(String(player));
    const notes = replay.chart.notes.filter((note) => own(note.channel));
    return {
      ...replay,
      chart: {
        ...replay.chart,
        notes,
        // A judged FREE ZONE counts as one note, and its inner notes as none.
        // A `#CONDITIONAL` chart is counted with its `#DEFAULT` branches.
        noteCount: notes.filter(
          (note) =>
            ((note.type === 'normal' && note.zoneInner !== true) || note.type === 'long' || note.zone === true) &&
            isReplayDefaultNote(note, replay.chart.conditionalBlocks),
        ).length,
      },
      play: { ...replay.play, ...(player === 2 ? { gauge: replay.play.gauge2P ?? replay.play.gauge } : {}) },
      inputs: replay.inputs
        .map((input) => ({ ...input, channels: input.channels.filter(own) }))
        .filter((input) => input.channels.length > 0),
    };
  }
  return replay;
}

/** Internal gauge-history path. With failure stopping disabled, the chosen gauge never changes a judgment. */
export function simulateReplayGaugeSamples(
  replay: BeMusicReplay,
  ruleset: RulesetId,
  gauges: readonly string[],
  untilUs: number,
): ReplayGaugeHistory[] {
  const played = replayForPlayer(replay, undefined);
  const configs = gauges.map((gauge) => resolveRulesetConfig(played, ruleset, { gauge, gaugeAutoShift: 'NONE' }));
  const tracks = configs.map(({ gauge, gaugeFallback, gaugeBank }): GaugeTrack => ({
    state: new RulesetGauge(gauge, gaugeFallback, gaugeBank),
    samples: [],
  }));
  const first = configs[0];
  if (first !== undefined) {
    new ReplaySimulation(withJudgedLongNotes(played, ruleset), first, false, undefined, undefined, {
      tracks,
      untilUs,
    }).run();
  }
  return gauges.map((gauge, index) => {
    // The initial marker has always used the full chart, even when the samples are for player 1.
    const spec =
      played === replay
        ? configs[index]!.gauge
        : resolveRulesetConfig(replay, ruleset, { gauge, gaugeAutoShift: 'NONE' }).gauge;
    return {
      gauge,
      initial: spec.max > 0 ? (spec.initial / spec.max) * 100 : 0,
      samples: tracks[index]!.samples,
    };
  });
}

interface GaugeHistory {
  tracks: readonly GaugeTrack[];
  untilUs: number;
}

interface GaugeTrack {
  state: RulesetGauge;
  samples: { atUs: number; gauge: number }[];
}

/** Runs {@link simulateReplay} for each requested ruleset (default: LR2, beatoraja, That-Which-Must-Not-Be-Named). */
export function simulateReplayRulesets(
  replay: BeMusicReplay,
  rulesets: readonly RulesetId[] = REPLAY_SIMULATOR_RULESETS,
  options: ResolveRulesetOptions = {},
): Record<string, ReplayRulesetResult> {
  const results: Record<string, ReplayRulesetResult> = {};
  for (const ruleset of rulesets) {
    results[ruleset] = simulateReplayWithRuleset(replay, ruleset, options);
  }
  return results;
}

/** At one instant: tails, then auto notes, then misses, then mines (see `advanceTime`). */
const TIMED_EVENT_ORDER = {
  'ln-complete': 0,
  'hold-deadline': 0,
  'release-settle': 0,
  'hcn-tick': 0.5,
  auto: 1,
  miss: 2,
  mine: 3,
  'mine-settle': 3,
} as const;

// Judgment indices follow beatoraja: 0 PG / 1 GR / 2 GD / 3 BD / 4 missed POOR / 5 empty POOR.
const JUDGE_PGREAT = 0;
const JUDGE_GREAT = 1;
const JUDGE_GOOD = 2;
const JUDGE_BAD = 3;
const JUDGE_MISS_POOR = 4;
const JUDGE_EMPTY_POOR = 5;
/** Selection-time marker: no window matched. Never reaches the gauge. */
const JUDGE_NONE = 6;

/**
 * A classification result: a {@link GaugeJudgeIndex} or {@link JUDGE_NONE}. Selection works in this wider space
 * because "no window matched" is a real outcome there; only scored judgments reach the gauge.
 */
type JudgeClassification = GaugeJudgeIndex | typeof JUDGE_NONE;

interface SelectionCandidate {
  lane: SimLane;
  note: SimNote;
  dmUs: number;
  /** 0..3 scoreable, 4 pending-in-MS-window, 5 judged-in-MS-window. */
  judge: GaugeJudgeIndex;
}

class ReplaySimulation {
  private readonly lanes = new Map<string, SimLane>();
  /** {@link lanes} in insertion order, for the per-advance sweeps (an array walk instead of a map iterator). */
  private readonly laneList: SimLane[] = [];
  private readonly counts = [0, 0, 0, 0, 0, 0];
  private readonly gauge: RulesetGauge;
  private readonly gaugeHistory: GaugeHistory | undefined;
  private combo = 0;
  private maxCombo = 0;
  private minePoor = 0;
  /** The course-wide combo and max combo, for a course stage (carried in from the previous stage). */
  private readonly course: { combo: number; maxCombo: number } | undefined;
  /** Judging stops the moment the survival gauge empties (`play.endOnFailure`). */
  private readonly endOnFailure: boolean;
  private fast = 0;
  private slow = 0;
  private exScore = 0;
  private lastAdvanceUs = Number.NEGATIVE_INFINITY;
  private readonly replay: BeMusicReplay;
  private readonly config: RulesetConfig;
  /** The scratch lanes of the play mode the log was played in (none in PMS and the keyboard modes). */
  private readonly scratchChannels: ReadonlySet<string>;
  private readonly observer: ReplayJudgmentObserver | undefined;
  /** Where the next judgment happens, for the {@link observer}: its time, and the lane and note it judges. */
  private judgeAtUs = 0;
  /** Hears where the survival gauge first emptied mid-play ({@link SimulateReplayOptions.onFailure}). */
  private readonly onFailure: ((atUs: number) => void) | undefined;
  private failed = false;
  private judgeLane: SimLane | undefined;
  private judgeNote: SimNote | undefined;
  /** ANY KEY (`play.anyKey`): the lanes each pressed key was routed to; absent when the play did not use it. */
  private readonly anyKeyRoutes: AnyKeyRoutes | undefined;
  /** The source each input names (`play.inputSources`). */
  private readonly sourceOf: (id: number | undefined) => InputSource | undefined;

  constructor(
    replay: BeMusicReplay,
    config: RulesetConfig,
    endOnFailure: boolean,
    observer?: ReplayJudgmentObserver,
    onFailure?: (atUs: number) => void,
    gaugeHistory?: GaugeHistory,
  ) {
    this.onFailure = onFailure;
    this.gaugeHistory = gaugeHistory;
    this.replay = replay;
    this.config = config;
    this.endOnFailure = endOnFailure;
    this.observer = observer;
    this.course = replay.play.course === undefined ? undefined : courseStageCarryCombo(replay.play.course);
    this.scratchChannels = resolveScratchChannels(replay.chart.laneMode);
    this.gauge =
      gaugeHistory?.tracks[0]?.state ?? new RulesetGauge(config.gauge, config.gaugeFallback, config.gaugeBank);
    this.anyKeyRoutes = replay.play.anyKey === true && replay.play.mode !== 'auto' ? new AnyKeyRoutes() : undefined;
    this.sourceOf = createInputSourceLookup(replay.play.inputSources);
    this.buildLanes();
  }

  run(): ReplayRulesetResult {
    const reversalUs = this.replay.chart.reversalTimeUs;
    const activationUs = this.replay.chart.reversalActivationUs ?? reversalUs;
    const inputs = [...this.replay.inputs].sort((left, right) => left.timeUs - right.timeUs || left.seq - right.seq);
    for (const input of inputs) {
      this.advanceTime(input.timeUs);
      // LR2 negative-BPM reversal (#134): past the reversal R presses and releases are judged on the mirrored clock
      // t' = 2R - now (OpenLR2 `LR2f.cpp:12624,12931`), exactly as the engine does. `advanceTime` stays clamped to R,
      // so nothing past it is ever swept into a miss.
      const judged =
        activationUs !== undefined && input.timeUs > activationUs
          ? { ...input, timeUs: 2 * activationUs - input.timeUs }
          : input;
      if (input.action === 'down') {
        // The engine's mine press leg is dead past the reversal too (`processLandminePassage`).
        this.handleDown(judged, reversalUs === undefined || input.timeUs <= reversalUs);
      } else {
        this.handleUp(judged);
      }
    }
    // ESC stops at the recorded instant. Older aborted replays did not apply the reversal exit rule.
    const abortedAtUs = this.replay.play.aborted === true ? this.replay.play.abortedAtUs : undefined;
    this.advanceTime(abortedAtUs ?? Number.POSITIVE_INFINITY);
    if (
      reversalUs !== undefined &&
      (abortedAtUs === undefined || (this.replay.play.exitedReversal === true && abortedAtUs >= reversalUs)) &&
      !this.closed() &&
      this.hasOutstandingNotes()
    ) {
      // LR2 zeroes HP when a play ends with notes unjudged (OpenLR2 `LR2f.cpp:12980-12982`): a reversed run that
      // leaves notes past the reversal behind — open holds included — is always FAILED.
      this.gauge.drainToZero();
    }

    const result: ReplayRulesetResult = {
      ruleset: this.config.id,
      judge: {
        pgreat: this.counts[JUDGE_PGREAT]!,
        great: this.counts[JUDGE_GREAT]!,
        good: this.counts[JUDGE_GOOD]!,
        bad: this.counts[JUDGE_BAD]!,
        poor: this.counts[JUDGE_MISS_POOR]!,
        emptyPoor: this.counts[JUDGE_EMPTY_POOR]!,
      },
      fast: this.fast,
      slow: this.slow,
      exScore: this.exScore,
      noteCount: this.config.noteCount,
      maxCombo: this.maxCombo,
      djLevel: resolve____RankLabel(this.exScore, this.config.noteCount),
      gauge: {
        type: this.gauge.spec.id,
        ...(this.config.gaugeSource !== this.config.rulesetId ? { source: this.config.gaugeSource } : {}),
        ...(this.gauge.values ? { values: this.gauge.values } : {}),
        final:
          this.gauge.spec.max === 100
            ? this.gauge.value
            : this.gauge.spec.max > 0
              ? (this.gauge.value / this.gauge.spec.max) * 100
              : 0,
        cleared: this.gauge.cleared(),
      },
    };
    if (this.minePoor > 0) result.minePoor = this.minePoor;
    const fullCombo = this.fullComboVerdict();
    if (fullCombo !== undefined) result.fullCombo = fullCombo;
    if (this.replay.chart.conditionalBlocks !== undefined) result.playedNoteCount = this.countPlayedNotes();

    if (this.gauge.failedMidPlay) {
      result.gauge.failedMidPlay = true;
    }
    if (this.course !== undefined) {
      result.course = { combo: this.course.combo, maxCombo: this.course.maxCombo };
    }
    if (this.config.plugoutScore === true) {
      result.score = resolvePlugoutScore(
        { pgreat: this.counts[JUDGE_PGREAT]!, great: this.counts[JUDGE_GREAT]!, good: this.counts[JUDGE_GOOD]! },
        this.config.noteCount,
      );
    } else if (this.config.moneyScore) {
      result.score = resolveLR2MoneyScore({
        total: this.config.noteCount,
        perfect: this.counts[JUDGE_PGREAT]!,
        great: this.counts[JUDGE_GREAT]!,
        good: this.counts[JUDGE_GOOD]!,
      });
    }
    return result;
  }

  /** Whether the play is a full combo, where the counts cannot tell ({@link ReplayRulesetResult.fullCombo}). */
  private fullComboVerdict(): boolean | undefined {
    const comboBroke = this.config.comboBreaksOnEmptyPoor && this.counts[JUDGE_EMPTY_POOR]! > 0;
    const { conditionalBlocks, notes } = this.replay.chart;
    if (conditionalBlocks === undefined) {
      return comboBroke ? this.config.noteCount > 0 && this.combo === this.config.noteCount : undefined;
    }
    // The engine's rule (`isConditionalFullCombo`): every note the play played is judged, all of them GOOD or better,
    // and no block the play never evaluated could have brought in more. A play that failed passes the notes left over
    // without a judgment.
    const hits = this.counts[JUDGE_PGREAT]! + this.counts[JUDGE_GREAT]! + this.counts[JUDGE_GOOD]!;
    return (
      hits > 0 &&
      this.counts[JUDGE_BAD] === 0 &&
      this.counts[JUDGE_MISS_POOR] === this.minePoor &&
      (!comboBroke || this.combo === hits) &&
      !this.hasOutstandingNotes() &&
      hits >= this.countPlayedNotes() &&
      !notes.some(
        (note) =>
          (note.type === 'normal' || note.type === 'long') &&
          note.zoneInner !== true &&
          note.conditional?.clock !== true &&
          !isReplayDefaultNote(note, conditionalBlocks) &&
          resolveReplayConditionalBranch(conditionalBlocks[note.conditional!.block] ?? {}, note.channel) === undefined,
      )
    );
  }

  /** How many judgments the notes the play played yield ({@link ReplayRulesetResult.playedNoteCount}). */
  private countPlayedNotes(): number {
    let count = 0;
    for (const lane of this.laneList) {
      for (const note of lane.notes) count += note.isLong ? longNoteJudgmentUnits(note.longStyle ?? 1) : 1;
    }
    return count;
  }

  private hasOutstandingNotes(): boolean {
    for (const lane of this.laneList) {
      if (lane.notes.some((note) => !note.judged)) {
        return true;
      }
    }
    return false;
  }

  private buildLanes(): void {
    const autoPlay = this.replay.play.mode === 'auto';
    const autoScratch = resolveAutoScratchSides(this.replay.play);
    // The judged FREE ZONEs first: a zone is a note of its scratch lane, and its inner notes are not lane notes.
    // Only the notes the play played: a `#CONDITIONAL` block's notes follow the branch it took.
    const { conditionalBlocks } = this.replay.chart;
    const played =
      conditionalBlocks === undefined
        ? this.replay.chart.notes
        : this.replay.chart.notes.filter((note) => isReplayNotePlayed(note, conditionalBlocks));
    const entryOf = (note: ReplayNote): { entry?: SimEntry } => {
      const entry = resolveReplayNoteEntry(note, conditionalBlocks);
      return entry === undefined ? {} : { entry };
    };
    buildSimZones<SimNote, SimLane>(
      played,
      (channel) => {
        const lane = this.laneFor(channel, autoPlay, autoScratch);
        return this.config.autoScratchUnjudged === true && lane.auto && !autoPlay ? undefined : lane;
      },
      (lane, timeUs, recorded) => {
        const set = selectJudgeWindowSet(this.config.windowsAt(timeUs), { scratch: lane.scratch });
        const missDeadlineUs = timeUs + noteLateReachUs(this.config, set, undefined);
        return {
          timeUs,
          scratch: lane.scratch,
          isLong: false,
          judged: false,
          holding: false,
          missDeadlineUs,
          ...entryOf(recorded),
        };
      },
    );
    for (const note of played) {
      if (note.type === 'invisible' || note.type === 'freezone') {
        continue;
      }
      if (isSimZoneInner(this.lanes.get(note.channel), note)) continue;
      const lane = this.laneFor(note.channel, autoPlay, autoScratch);
      // plugout's AUTO SCRATCH only sounds its notes: they are neither judged nor counted.
      const passed = note.type === 'mine' || note.type === 'potion';
      if (this.config.autoScratchUnjudged === true && lane.auto && !autoPlay && !passed) continue;
      if (note.type === 'mine') {
        lane.mines.push({ timeUs: note.timeUs, damage: note.damage ?? 0, applied: false, ...entryOf(note) });
        continue;
      }
      if (note.type === 'potion') {
        // The opposite of a mine: taken on the same crossing check, never on a press ahead of it.
        lane.mines.push({
          timeUs: note.timeUs,
          damage: -(note.recovery ?? 0),
          applied: false,
          potion: true,
          ...entryOf(note),
        });
        continue;
      }
      const endTimeUs = note.playedEndTimeUs ?? note.endTimeUs;
      const isLong = note.type === 'long' && typeof endTimeUs === 'number' && endTimeUs > note.timeUs;
      const playedMode = isLong ? (note.lnMode ?? this.replay.chart.lnMode) : undefined;
      // An HLN is judged as an LN; only its gauge ticks set it apart.
      const longStyle: SimLongStyle | undefined = playedMode === 4 ? 1 : playedMode;
      const windows = this.config.windowsAt(note.timeUs);
      const noteWindows = selectJudgeWindowSet(windows, { scratch: lane.scratch });
      const simNote: SimNote = {
        timeUs: note.timeUs,
        scratch: lane.scratch,
        isLong,
        judged: false,
        holding: false,
        missDeadlineUs: note.timeUs + noteLateReachUs(this.config, noteWindows, longStyle),
        ...entryOf(note),
      };
      if (isLong) {
        simNote.endTimeUs = endTimeUs;
        simNote.longStyle = longStyle;
        if (hasHellChargeTicks(playedMode)) simNote.hellTicks = true;
        if (playedMode === 4) simNote.freeRelease = true;
      }
      lane.notes.push(simNote);
    }
    // A lane can have had notes ahead of a press that all left with the branch taken.
    for (const { channels, undecided } of this.replay.inputs)
      if (undecided?.noteTimeUs !== undefined)
        for (const channel of channels) this.laneFor(channel, autoPlay, autoScratch);
    for (const lane of this.laneList) {
      lane.notes.sort((left, right) => left.timeUs - right.timeUs);
      lane.mines.sort((left, right) => left.timeUs - right.timeUs);
    }
  }

  private laneFor(
    channel: string,
    autoPlay: boolean,
    autoScratch: ReturnType<typeof resolveAutoScratchSides>,
  ): SimLane {
    let lane = this.lanes.get(channel);
    if (!lane) {
      const scratch = this.scratchChannels.has(channel);
      lane = {
        channel,
        scratch,
        notes: [],
        mines: [],
        sweepCursor: 0,
        mineCursor: 0,
        held: false,
        downTokens: new Set(),
        auto:
          autoPlay || (scratch && (channel.startsWith('2') ? autoScratch.autoScratch2P : autoScratch.autoScratch1P)),
        autoCursor: 0,
      };
      this.lanes.set(channel, lane);
      this.laneList.push(lane);
    }
    return lane;
  }

  // ---- time advancement --------------------------------------------------------------------------------------

  private advanceTime(untilUs: number): void {
    const reversalUs = this.replay.chart.reversalTimeUs;
    if (reversalUs !== undefined && untilUs > reversalUs) {
      // The LR2 event pump froze at the reversal and the mirrored judge clock never passes it: misses, mines, hold
      // deadlines, and auto judgements past it never happen.
      untilUs = reversalUs;
    }
    interface TimedEvent {
      timeUs: number;
      kind: 'ln-complete' | 'hold-deadline' | 'release-settle' | 'hcn-tick' | 'auto' | 'miss' | 'mine' | 'mine-settle';
      lane: SimLane;
      note?: SimNote;
      mine?: SimMine;
      gain?: boolean;
    }
    const events: TimedEvent[] = [];
    for (const lane of this.laneList) {
      if (lane.auto) {
        for (let index = lane.autoCursor; index < lane.notes.length; index += 1) {
          const note = lane.notes[index]!;
          if (note.timeUs >= untilUs) break;
          // LN-style longs score once at the tail; a charge note scores its head at the head and its tail at the tail
          // (beatoraja's autoplay); a tap at its time.
          if (note.isLong && note.longStyle !== 1 && !note.autoHeadDone) {
            events.push({ timeUs: note.timeUs, kind: 'auto', lane, note });
          }
          const autoAt = note.isLong ? note.endTimeUs! : note.timeUs;
          if (autoAt >= untilUs) continue;
          events.push({ timeUs: autoAt, kind: 'auto', lane, note });
        }
      } else {
        for (let index = lane.sweepCursor; index < lane.notes.length; index += 1) {
          const note = lane.notes[index]!;
          // Deadlines are not monotonic along a lane (an LR2 LN head reaches only its GOOD leg), so the scan runs on
          // note times and tests each deadline.
          if (note.timeUs >= untilUs) break;
          if (!note.judged && !note.holding && note.missDeadlineUs < untilUs) {
            events.push({ timeUs: note.missDeadlineUs, kind: 'miss', lane, note });
            // No input falls inside this span, so a missed Hell Charge head starts ticking at its deadline.
            if (note.isLong && note.hellTicks === true && note.missDeadlineUs >= this.lastAdvanceUs) {
              this.startHCNPassing(lane, note, note.missDeadlineUs);
            }
          }
        }
        if (lane.hold && lane.hold.tailMissDeadlineUs < untilUs) {
          events.push({ timeUs: lane.hold.tailMissDeadlineUs, kind: 'hold-deadline', lane, note: lane.hold.note });
        }
        const pending = lane.hold?.pendingRelease;
        if (lane.hold && pending && pending.atUs < untilUs) {
          events.push({ timeUs: pending.atUs, kind: 'release-settle', lane, note: lane.hold.note });
        }
        if (lane.hold && lane.hold.note.longStyle === 1 && lane.hold.note.endTimeUs! < untilUs) {
          // An LN held to its tail confirms its deferred head judgment there, in time order with everything else.
          events.push({ timeUs: lane.hold.note.endTimeUs!, kind: 'ln-complete', lane, note: lane.hold.note });
        }
      }
      for (let index = lane.mineCursor; index < lane.mines.length; index += 1) {
        const mine = lane.mines[index]!;
        // Mines at or behind the reversal are frozen with the pump: not even LR2's early GREAT reach detonates them.
        if (reversalUs !== undefined && mine.timeUs >= reversalUs) break;
        if (mine.timeUs >= untilUs) break;
        if (mine.applied) continue;
        // Each point is visited once: in the advance whose span [lastAdvanceUs, untilUs) holds it.
        if (mine.timeUs >= this.lastAdvanceUs) {
          events.push({ timeUs: mine.timeUs, kind: 'mine', lane, mine });
        }
        const deadline =
          mine.timeUs - (this.config.strictMine ? this.config.windowsAt(mine.timeUs).note.judges[1][0] : 0);
        if (deadline >= this.lastAdvanceUs && deadline < untilUs)
          events.push({ timeUs: deadline, kind: 'mine-settle', lane, mine });
      }
    }
    for (const lane of this.laneList) {
      if (lane.auto) continue;
      for (let passing = lane.passing; passing !== undefined; passing = passing.next) {
        passing.counter.advance(Math.min(untilUs, passing.endUs), (gain, atUs) =>
          events.push({ timeUs: atUs, kind: 'hcn-tick', lane, gain }),
        );
        lane.passing = passing.endUs >= untilUs ? passing : passing.next;
        if (passing.endUs >= untilUs) break;
      }
    }

    // One instant settles tails first, then auto notes, then misses, then mines, each in channel order — the order the
    // engine's judge core settles them in.
    if (events.length > 1)
      events.sort(
        (left, right) =>
          left.timeUs - right.timeUs ||
          TIMED_EVENT_ORDER[left.kind] - TIMED_EVENT_ORDER[right.kind] ||
          (left.lane.channel < right.lane.channel ? -1 : left.lane.channel > right.lane.channel ? 1 : 0),
      );

    for (const event of events) {
      this.judgingAt(event.timeUs, event.lane, event.note);
      if (event.kind === 'auto') {
        const note = event.note!;
        if (note.judged) continue;
        if (note.isLong && note.longStyle !== 1 && !note.autoHeadDone) {
          note.autoHeadDone = true;
          this.applyJudge(JUDGE_PGREAT, undefined);
          continue;
        }
        note.judged = true;
        this.applyJudge(JUDGE_PGREAT, undefined);
      } else if (event.kind === 'miss') {
        const note = event.note!;
        if (note.judged || note.holding) continue;
        note.judged = true;
        // A judged FREE ZONE somebody pressed is judged here; one nobody pressed is missed like any note.
        const zoneJudge = note.zone && resolveSimZoneJudge(note.zone);
        if (zoneJudge === JUDGE_PGREAT || zoneJudge === JUDGE_GREAT) {
          this.applyJudge(zoneJudge, 0);
          continue;
        }
        this.applyJudge(JUDGE_MISS_POOR, undefined);
        if (longNoteOwesTailMiss(this.config, note.isLong ? note.longStyle : undefined)) {
          // beatoraja: a missed CN/HCN head also POORs the tail. That-Which-Must-Not-Be-Named (headBadSkipsTail) skips it.
          this.applyJudge(JUDGE_MISS_POOR, undefined);
        }
      } else if (event.kind === 'mine') {
        // Held as it crosses the line (every ruleset).
        if (event.lane.downTokens.size > 0) this.detonateMine(event.mine!);
      } else if (event.kind === 'mine-settle') {
        event.mine!.applied = true;
      } else if (event.kind === 'hcn-tick') {
        this.applyHCNTick(event.gain!);
      } else if (event.kind === 'release-settle') {
        const lane = event.lane;
        const hold = lane.hold;
        if (!hold || hold.note !== event.note || !hold.pendingRelease) continue;
        lane.hold = undefined;
        hold.note.holding = false;
        hold.note.judged = true;
        this.applyJudge(hold.pendingRelease.judge, hold.pendingRelease.dmUs);
      } else if (event.kind === 'ln-complete') {
        const lane = event.lane;
        const hold = lane.hold;
        if (!hold || hold.note !== event.note) continue;
        lane.hold = undefined;
        hold.note.holding = false;
        hold.note.judged = true;
        this.applyJudge(hold.headJudge ?? JUDGE_BAD, hold.headDmUs);
      } else {
        // Charge tail held past its late window — the tail resolves as a missed POOR (beatoraja / That-Which-Must-Not-Be-Named);
        // under plugout a key's is a BAD, and a scratch's a PGREAT already at its end (`heldChargeTail`).
        const lane = event.lane;
        const hold = lane.hold;
        if (!hold || hold.note !== event.note) continue;
        lane.hold = undefined;
        hold.note.holding = false;
        hold.note.judged = true;
        const heldTail = this.config.heldChargeTail;
        if (heldTail === undefined) {
          this.applyJudge(JUDGE_MISS_POOR, undefined);
        } else {
          this.judgingAt(event.timeUs, lane, hold.note);
          this.applyJudge(hold.note.scratch ? JUDGE_PGREAT : JUDGE_BAD, hold.note.endTimeUs! - event.timeUs);
        }
      }
    }

    // Advance sweep cursors past settled notes.
    for (const lane of this.laneList) {
      while (lane.sweepCursor < lane.notes.length) {
        const note = lane.notes[lane.sweepCursor]!;
        if (note.judged || (note.missDeadlineUs < untilUs && !note.holding)) {
          lane.sweepCursor += 1;
        } else {
          break;
        }
      }
      while (lane.autoCursor < lane.notes.length && lane.notes[lane.autoCursor]!.judged) {
        lane.autoCursor += 1;
      }
      while (lane.mineCursor < lane.mines.length && lane.mines[lane.mineCursor]!.applied) {
        lane.mineCursor += 1;
      }
    }
    this.lastAdvanceUs = untilUs;
  }

  private detonateMine(mine: SimMine): void {
    if (mine.applied) return;
    mine.applied = true;
    if (this.closed()) return;
    // Applied even at 0 damage, as the engine does: the raw path still settles a gauge sitting on its floor.
    if (this.config.mineTrigger === 'press-ahead-or-hold' && mine.potion !== true) {
      this.counts[JUDGE_MISS_POOR]! += 1;
      this.minePoor += 1;
    }
    if (this.gaugeHistory === undefined) {
      this.gauge.applyRawDelta(-mine.damage);
    } else {
      for (const track of this.gaugeHistory.tracks) track.state.applyRawDelta(-mine.damage);
    }
    this.noteFailure();
  }

  /**
   * LR2beta3's strict ahead-only GREAT reach, which That-Which-Must-Not-Be-Named imports on its own GREAT window. Under KaleidBeat's `STRICTMINE`
   * the first mine or potion in reach on a lane takes its press instead, as the engine's `absorbPressOnStrictItems` does;
   * returns those lanes.
   */
  private detonateMinesOnPress(lanes: readonly SimLane[], timeUs: number, viewUs: number): SimLane[] | undefined {
    const strictMine = this.config.strictMine === true;
    if (this.config.mineTrigger === 'hold' && !strictMine) return undefined;
    const reversalUs = this.replay.chart.reversalTimeUs;
    const greatUs = this.config.windowsAt(timeUs).note.judges[1][1];
    if (!strictMine && viewUs !== SEES_EVERY_BRANCH) {
      // The engine looks again once the block has brought in a mine the press reaches (`detonateDecidedLandmines`).
      const reaches = (mine: SimMine): boolean =>
        mine.potion !== true && isAwaited(mine, timeUs) && mine.timeUs - timeUs < greatUs;
      if (lanes.some((lane) => lane.mines.some(reaches))) viewUs = SEES_EVERY_BRANCH;
    }
    let absorbed: SimLane[] | undefined;
    for (const lane of lanes) {
      if (strictMine && lane.hold !== undefined) continue;
      for (let index = lane.mineCursor; index < lane.mines.length; index += 1) {
        const mine = lane.mines[index]!;
        if (reversalUs !== undefined && mine.timeUs >= reversalUs) break;
        // Mines further ahead than any GREAT reach cannot be hit.
        if (mine.timeUs - timeUs > 1_000_000) break;
        if (mine.applied || !isInView(mine, viewUs)) continue;
        if (
          mine.timeUs < timeUs &&
          (!strictMine || mine.timeUs - timeUs <= this.config.windowsAt(mine.timeUs).note.judges[1][0])
        )
          continue;
        if (!strictMine) {
          // Read the window at the press, including a dynamic LR2 rank.
          if (mine.potion !== true && mine.timeUs - timeUs < greatUs) this.detonateMine(mine);
          continue;
        }
        if (!this.hasWaitingNoteAtOrBefore(lane, mine.timeUs, viewUs)) {
          (absorbed ??= []).push(lane);
          if (mine.timeUs - timeUs < greatUs) this.detonateMine(mine);
        }
        break;
      }
    }
    return absorbed;
  }

  private hasWaitingNoteAtOrBefore(lane: SimLane, timeUs: number, viewUs: number): boolean {
    for (let index = lane.sweepCursor; index < lane.notes.length; index += 1) {
      const note = lane.notes[index]!;
      if (note.timeUs > timeUs) return false;
      if (!note.judged && note.zone === undefined && isInView(note, viewUs)) return true;
    }
    return false;
  }

  /**
   * Starts the gauge ticks of a Hell Charge note whose head was judged at `judgedUs` (pressed, or missed at its
   * deadline), as the engine does: from the later of the head and that instant until the tail passes.
   */
  private startHCNPassing(lane: SimLane, note: SimNote, judgedUs: number): void {
    if (lane.auto || !note.isLong || note.hellTicks !== true) return;
    for (let passing = lane.passing; passing !== undefined; passing = passing.next) {
      if (passing.note === note) return;
    }
    const startUs = Math.max(note.timeUs, judgedUs);
    const counter = new HCNTickCounter(startUs);
    counter.setGaining(lane.downTokens.size > 0, startUs, () => undefined);
    lane.passing = addHCNPassing(lane.passing, { note, endUs: note.endTimeUs!, counter, tailGood: false }, startUs);
  }

  /** Re-reads whether a lane's passing Hell Charge note gains: a key on it is down, or its tail went well. */
  private setHCNGaining(lane: SimLane, atUs: number): void {
    for (let passing = lane.passing; passing !== undefined; passing = passing.next) {
      passing.counter.setGaining(passing.tailGood || lane.downTokens.size > 0, Math.min(atUs, passing.endUs), (gain) =>
        this.applyHCNTick(gain),
      );
    }
  }

  private applyHCNTick(gain: boolean): void {
    if (this.closed()) return;
    const tick = this.config.hcnTick;
    this.applyGaugeJudge(
      (gain ? tick.heldJudge : tick.releasedJudge) as GaugeJudgeIndex,
      gain ? tick.heldRate : tick.releasedRate,
    );
    this.noteFailure();
  }

  // ---- input handling ----------------------------------------------------------------------------------------

  private handleDown(input: ReplayInputEvent, minePressLegLive: boolean): void {
    const timeUs = input.timeUs;
    this.judgeAtUs = timeUs;
    const windows = this.config.windowsAt(timeUs);
    const source = this.sourceOf(input.source);
    let viewUs = resolvePressView(input);
    let pressed: SimLane[];
    if (this.anyKeyRoutes) ({ lanes: pressed, viewUs } = this.routeAnyKeyPress(input, windows, viewUs));
    else pressed = this.resolveInputLanes(input);
    for (const lane of pressed) {
      lane.held = true;
      lane.downTokens.add(this.inputKey(input));
      this.setHCNGaining(lane, timeUs);
    }
    // The mines come first, whatever the press then judges: a lane whose long note is held sets off its mines too.
    const absorbed = minePressLegLive ? this.detonateMinesOnPress(pressed, timeUs, viewUs) : undefined;
    // Pressing a lane whose release is waiting out the margin resumes its hold: that press judges nothing else. A lane
    // whose long note is held (pressed by another key bound to it) judges no other note either: its current note is
    // the long note, and the ruleset says what the press does instead.
    const unheld = pressed.filter((lane) => {
      if (lane.hold === undefined) return true;
      if (lane.hold.pendingRelease !== undefined) {
        lane.hold.pendingRelease = undefined;
      } else if (lane.hold.backSpinScratch === true && endsBackSpinScratch(lane.hold.headSource, source)) {
        this.judgeBackSpinScratchTail(lane, lane.hold, timeUs);
      } else {
        this.applyPressDuringLongNote(lane, lane.hold, timeUs);
      }
      return false;
    });
    const lanes = absorbed === undefined ? unheld : unheld.filter((lane) => !absorbed.includes(lane));
    if (lanes.length === 0) {
      return;
    }

    let selected = this.selectCandidate(lanes, timeUs, windows, viewUs);
    if (this.waitsForBranch(lanes, timeUs, windows, viewUs, selected)) {
      viewUs = SEES_EVERY_BRANCH;
      selected = this.selectCandidate(lanes, timeUs, windows, viewUs);
    }
    // A press in a judged FREE ZONE hits an inner note or is silent; otherwise it is judged as any press.
    const scored =
      selected !== undefined && selected.judge < JUDGE_MISS_POOR
        ? { note: selected.note, judge: selected.judge as RulesetJudgeIndex }
        : undefined;
    if (pressSimZones(lanes, timeUs, scored)) {
      return;
    }
    if (!selected || selected.judge >= JUDGE_MISS_POOR) {
      // Empty POOR — the note is never consumed.
      const lane =
        input.undecided === undefined ? selected?.lane : this.findEmptyPoorLane(lanes, input, windows, viewUs);
      if (lane === undefined) return;
      this.judgingAt(timeUs, lane, undefined);
      this.applyJudge(JUDGE_EMPTY_POOR, undefined);
      return;
    }

    const { note, lane, dmUs } = selected;
    this.judgingAt(timeUs, lane, note);
    if (note.isLong) {
      this.startLongNote(lane, note, selected.judge, dmUs, source);
      this.startHCNPassing(lane, note, timeUs);
    } else {
      note.judged = true;
      this.applyJudge(selected.judge, dmUs);
    }
    if (this.config.multiBad) {
      // Only scoreable judgments (PGREAT..BAD) consume a note, so the judge is a real window index here.
      this.applyLR2RejudgeChain(lane, timeUs, windows, note, selected.judge as RulesetJudgeIndex, viewUs);
    }
  }

  /** A back-spin scratch's tail, judged on the reverse spin's timing against the long-scratch-end windows. */
  private judgeBackSpinScratchTail(lane: SimLane, hold: ActiveHold, timeUs: number): void {
    const note = hold.note;
    const endWindows = selectJudgeWindowSet(this.config.windowsAt(timeUs), {
      scratch: note.scratch,
      longNoteEnd: true,
    });
    const dmUs = note.endTimeUs! - timeUs;
    const endJudge = classifyJudge(dmUs, endWindows);
    this.settleChargeTail(lane, note, timeUs, endJudge === JUDGE_NONE ? JUDGE_MISS_POOR : endJudge, dmUs);
  }

  /** Settles a charge tail at `timeUs` with `judge`: a released CN / HCN, or a back-spin scratch spun back. */
  private settleChargeTail(lane: SimLane, note: SimNote, timeUs: number, judge: GaugeJudgeIndex, dmUs: number): void {
    lane.hold = undefined;
    note.holding = false;
    note.judged = true;
    this.judgingAt(timeUs, lane, note);
    this.applyJudge(judge, dmUs);
    for (let passing = lane.passing; passing !== undefined; passing = passing.next) {
      if (passing.note === note && note.freeRelease !== true && judge <= JUDGE_GOOD) {
        // A Hell Charge tail released at GOOD or better keeps its lane gaining until the tail passes.
        passing.tailGood = true;
      }
    }
    this.setHCNGaining(lane, timeUs);
  }

  /** The ruleset's {@link RulesetConfig.pressDuringLongNote}: LR2 re-judges the LN head or charges an empty POOR. */
  private applyPressDuringLongNote(lane: SimLane, hold: ActiveHold, timeUs: number): void {
    if (this.config.pressDuringLongNote === 'ignore') {
      return;
    }
    if (hold.note.longStyle === 1) {
      const dmUs = hold.note.timeUs - timeUs;
      const judge = classifyJudge(dmUs, selectJudgeWindowSet(this.config.windowsAt(timeUs), { scratch: lane.scratch }));
      if (judge !== JUDGE_NONE) {
        hold.headJudge = judge;
        hold.headDmUs = dmUs;
        return;
      }
    }
    this.judgingAt(timeUs, lane, undefined);
    this.applyJudge(JUDGE_EMPTY_POOR, undefined);
  }

  private handleUp(input: ReplayInputEvent): void {
    const timeUs = input.timeUs;
    this.judgeAtUs = timeUs;
    const source = this.sourceOf(input.source);
    for (const lane of this.anyKeyRoutes ? this.releaseAnyKey(input) : this.resolveInputLanes(input)) {
      lane.downTokens.delete(this.inputKey(input));
      const hold = lane.hold;
      if (
        hold !== undefined &&
        hold.note.longStyle === 1 &&
        hold.headSource !== undefined &&
        !releasesScratchHold(hold.headSource, source)
      ) {
        // beatoraja: a scratch LN is let go only by the key that hit its head; another key's release is ignored.
        this.setHCNGaining(lane, timeUs);
        continue;
      }
      lane.held = false;
      if (!hold || (hold.backSpinScratch === true && !this.endsBackSpinScratchOnRelease(hold, source, timeUs))) {
        // A back-spin scratch is not settled by a release (but for beatoraja's early POOR release of its head's source).
        this.setHCNGaining(lane, timeUs);
        continue;
      }
      const note = hold.note;
      const endWindows = selectJudgeWindowSet(this.config.windowsAt(timeUs), {
        scratch: note.scratch,
        longNoteEnd: true,
      });
      const dmUs = note.endTimeUs! - timeUs;
      let released: { judge: GaugeJudgeIndex; dmUs: number };
      if (note.longStyle === 1) {
        // LN: the ruleset decides how a release before the tail combines with the deferred head judgment.
        const headJudge = hold.headJudge ?? JUDGE_BAD;
        const head = {
          judge: (headJudge > JUDGE_MISS_POOR ? JUDGE_MISS_POOR : headJudge) as LNJudgeIndex,
          dmUs: hold.headDmUs ?? 0,
        };
        released = note.freeRelease === true ? head : resolveLNEarlyRelease(this.config, head, dmUs, endWindows);
      } else {
        // CN / HCN tail: judged by the release timing; early releases beyond the windows are POOR (BAD under plugout,
        // `heldChargeTail.earlyRelease`).
        const endJudge = classifyJudge(dmUs, endWindows);
        const outside = this.config.heldChargeTail !== undefined && dmUs > 0 ? JUDGE_BAD : JUDGE_MISS_POOR;
        released = { judge: endJudge === JUDGE_NONE ? outside : endJudge, dmUs };
      }
      const marginUs = note.scratch
        ? this.config.longNoteReleaseMarginUs.scratch
        : this.config.longNoteReleaseMarginUs.note;
      if (marginUs > 0 && note.freeRelease !== true && released.judge >= JUDGE_BAD && released.dmUs > 0) {
        // beatoraja: a release that would score BAD or worse before the tail waits out the margin (`releasetime`).
        hold.pendingRelease = { atUs: timeUs + marginUs, ...released };
        this.setHCNGaining(lane, timeUs);
        continue;
      }
      this.settleChargeTail(lane, note, timeUs, released.judge, released.dmUs);
    }
  }

  /**
   * The key an input holds a lane by: its source's key, as the engine's judge core keys lane holds and ANY KEY routes,
   * or its id when the table does not hold it.
   */
  private inputKey(input: ReplayInputEvent): string {
    const source = this.sourceOf(input.source);
    return source === undefined ? `#${input.source}` : inputSourceKey(source);
  }

  /**
   * beatoraja's "BSS途中離し": releasing the source that hit a back-spin scratch's head ends it when the release would
   * judge POOR against the long-scratch-end windows. As the engine's judge core (`endsBackSpinScratchOnRelease`).
   */
  private endsBackSpinScratchOnRelease(hold: ActiveHold, source: InputSource | undefined, timeUs: number): boolean {
    if (!this.config.scratchHoldsBySource || !hasScratchCounterpart(hold.headSource)) return false;
    if (!isSameInputSource(hold.headSource, source)) return false;
    const endWindows = selectJudgeWindowSet(this.config.windowsAt(timeUs), {
      scratch: hold.note.scratch,
      longNoteEnd: true,
    });
    return classifyJudge(hold.note.endTimeUs! - timeUs, endWindows) === JUDGE_NONE;
  }

  private resolveInputLanes(input: ReplayInputEvent): SimLane[] {
    const lanes: SimLane[] = [];
    for (const channel of input.channels) {
      const lane = this.lanes.get(channel);
      if (lane && !lane.auto) {
        lanes.push(lane);
      }
    }
    return lanes;
  }

  /**
   * The lanes an ANY KEY press goes to, as the engine's judge core routes it (`resolveAnyKeyPressRoute`): the lane of
   * the nearest unjudged note it reaches on any lane but an auto-played one or one whose long note is held, or the
   * keys' own lanes when it reaches none. Its keys hold the lane until they come up.
   */
  private routeAnyKeyPress(
    input: ReplayInputEvent,
    windows: RulesetWindowTables,
    viewUs: number,
  ): { lanes: SimLane[]; viewUs: number } {
    const own = this.resolveInputLanes(input);
    const timeUs = input.timeUs;
    const inView: AnyKeyCandidate[] = [];
    const candidates: AnyKeyCandidate[] = [];
    const native = this.isNativeRuleset();
    for (const lane of this.laneList) {
      if (lane.auto || lane.hold !== undefined) continue;
      const set = selectJudgeWindowSet(windows, { scratch: lane.scratch });
      // The widest legs of the four windows: nothing guarantees the tables are monotonic.
      const scanLate = Math.min(...set.judges.map((window) => window[0]));
      const scanEarly = Math.max(...set.judges.map((window) => window[1]));
      for (let index = firstNoteInReach(lane.notes, timeUs, scanLate); index < lane.notes.length; index += 1) {
        const note = lane.notes[index]!;
        const dmUs = note.timeUs - timeUs;
        if (dmUs > scanEarly) break;
        if (note.judged || note.holding || note.zone !== undefined) continue;
        const judge = classifyJudge(dmUs, set);
        if (judge === JUDGE_NONE) continue;
        if (ignoresLateLongNoteHeadBad(this.config, judge, dmUs < 0, note.isLong ? (note.longStyle ?? 1) : undefined))
          continue;
        const candidate = { channel: lane.channel, noteTimeUs: note.timeUs, dmUs };
        if (isInView(note, viewUs)) inView.push(candidate);
        else if (native || !isAwaited(note, timeUs)) continue;
        candidates.push(candidate);
      }
    }
    // The press waits when the nearest note is one a block ahead brings in.
    const routed = selectAnyKeyLane(candidates);
    if (candidates.length > inView.length && routed !== selectAnyKeyLane(inView)) viewUs = SEES_EVERY_BRANCH;
    const lanes = routed === undefined ? own : [this.lanes.get(routed)!];
    this.anyKeyRoutes!.route(
      anyKeyRouteKeys([this.inputKey(input)], this.ownChannels(input)),
      lanes.map((lane) => lane.channel),
    );
    return { lanes, viewUs };
  }

  /** The lanes an ANY KEY release lets go: those its keys were routed to, or its own lanes for keys never routed. */
  private releaseAnyKey(input: ReplayInputEvent): SimLane[] {
    const own = this.ownChannels(input);
    const lanes: SimLane[] = [];
    for (const channel of this.anyKeyRoutes!.release(anyKeyRouteKeys([this.inputKey(input)], own), own)) {
      const lane = this.lanes.get(channel);
      if (lane && !lane.auto) lanes.push(lane);
    }
    return lanes;
  }

  /** The input's own lanes without the auto-played ones, as the engine hands them to its judge core. */
  private ownChannels(input: ReplayInputEvent): string[] {
    return input.channels.filter((channel) => this.lanes.get(channel)?.auto !== true);
  }

  private startLongNote(
    lane: SimLane,
    note: SimNote,
    judge: GaugeJudgeIndex,
    dmUs: number,
    source: InputSource | undefined,
  ): void {
    const style = note.longStyle ?? 1;
    if (style === 1) {
      note.holding = true;
      lane.hold = {
        note,
        headJudge: judge,
        headDmUs: dmUs,
        tailMissDeadlineUs: Number.POSITIVE_INFINITY,
        // beatoraja: a scratch LN remembers the key that hit its head (the engine's `headSource`).
        ...(this.config.scratchHoldsBySource && source !== undefined && lane.scratch ? { headSource: source } : {}),
      };
      return;
    }
    // Charge styles score the head immediately. That-Which-Must-Not-Be-Named: a BAD head cancels the tail judgment
    // entirely, so the head settles the note.
    const skipsTail = this.config.headBadSkipsTail && judge >= JUDGE_BAD;
    if (skipsTail) note.judged = true;
    this.applyJudge(judge, dmUs);
    if (skipsTail) return;
    note.holding = true;
    // The tail's late window as it stands at the tail, like a note's miss deadline at the note.
    const endWindows = selectJudgeWindowSet(this.config.windowsAt(note.endTimeUs!), {
      scratch: note.scratch,
      longNoteEnd: true,
    });
    lane.hold = {
      note,
      // plugout settles a scratch held to its end at the end itself (`heldChargeTail`).
      tailMissDeadlineUs:
        this.config.heldChargeTail !== undefined && note.scratch
          ? note.endTimeUs!
          : note.endTimeUs! + judgeWindowLateReachUs(endWindows),
      // plugout has no back-spin scratch: a release ends a scratch charge like a key's.
      ...(this.config.heldChargeTail === undefined && isBackSpinScratch(style, lane.scratch)
        ? { backSpinScratch: true as const, ...(source !== undefined ? { headSource: source } : {}) }
        : {}),
    };
  }

  private selectCandidate(
    lanes: readonly SimLane[],
    timeUs: number,
    windows: RulesetWindowTables,
    viewUs: number,
    awaited = false,
  ): SelectionCandidate | undefined {
    const candidates: SelectionCandidate[] = [];
    const accepts = (note: SimNote): boolean => (awaited ? isAwaited(note, timeUs) : isInView(note, viewUs));
    for (const lane of lanes) {
      const set = selectJudgeWindowSet(windows, { scratch: lane.scratch });
      const scanLate = Math.min(set.judges[JUDGE_BAD]![0], set.ms?.[0] ?? 0);
      const scanEarly = Math.max(set.judges[JUDGE_BAD]![1], set.ms?.[1] ?? 0);
      for (let index = firstNoteInReach(lane.notes, timeUs, scanLate); index < lane.notes.length; index += 1) {
        const note = lane.notes[index]!;
        const dmUs = note.timeUs - timeUs;
        if (dmUs > scanEarly) break;
        if (note.holding || note.zone !== undefined || !accepts(note)) continue;
        let judge: JudgeClassification;
        if (note.judged) {
          judge = set.ms && dmUs >= set.ms[0] && dmUs <= set.ms[1] ? JUDGE_EMPTY_POOR : JUDGE_NONE;
        } else {
          judge = classifyJudge(dmUs, set);
          if (judge === JUDGE_NONE && set.ms && dmUs >= set.ms[0] && dmUs <= set.ms[1]) {
            judge = JUDGE_MISS_POOR;
          }
          if (
            ignoresLateLongNoteHeadBad(this.config, judge, dmUs < 0, note.isLong ? (note.longStyle ?? 1) : undefined)
          ) {
            // LR2: long-note heads have no late BAD — the press falls through.
            judge = JUDGE_NONE;
          }
        }
        if (judge === JUDGE_NONE) continue;
        candidates.push({ lane, note, dmUs, judge });
      }
      // The inner notes of the lane's judged FREE ZONEs, scoreable only: no empty POOR is measured against them.
      for (const zone of lane.zones ?? []) {
        if (zone.note.judged) continue;
        for (const note of zone.inner) {
          const judge = note.judged || !accepts(note) ? JUDGE_NONE : classifyJudge(note.timeUs - timeUs, set);
          if (judge !== JUDGE_NONE) candidates.push({ lane, note, dmUs: note.timeUs - timeUs, judge });
        }
      }
    }
    if (candidates.length === 0) {
      return undefined;
    }
    candidates.sort((left, right) => left.note.timeUs - right.note.timeUs);

    let best: SelectionCandidate | undefined;
    for (const candidate of candidates) {
      if (!best) {
        best = candidate;
        continue;
      }
      const bestScoreable = best.judge < JUDGE_MISS_POOR;
      const candScoreable = candidate.judge < JUDGE_MISS_POOR;
      if (!bestScoreable) {
        if (candScoreable) {
          best = candidate;
        } else if (Math.abs(candidate.dmUs) < Math.abs(best.dmUs)) {
          best = candidate;
        }
        continue;
      }
      if (!candScoreable) {
        continue;
      }
      if (this.shouldSwitchCandidate(best, candidate, timeUs, windows)) {
        best = candidate;
      }
    }
    return best;
  }

  /** Whether the replay is re-judged by the ruleset it was played under. */
  private isNativeRuleset(): boolean {
    return (this.replay.play.judgeRuleset ?? 'lr2') === this.config.rulesetId;
  }

  /**
   * Whether a press waits for a `#CONDITIONAL` block, as the engine's judge core decides it (`waitsForBranch`). The
   * replay says so for the ruleset it was played under; another ruleset can reach a note the play's own could not.
   */
  private waitsForBranch(
    lanes: readonly SimLane[],
    timeUs: number,
    windows: RulesetWindowTables,
    viewUs: number,
    selected: SelectionCandidate | undefined,
  ): boolean {
    if (viewUs === SEES_EVERY_BRANCH || this.isNativeRuleset()) return false;
    const awaited = this.selectCandidate(lanes, timeUs, windows, viewUs, true);
    if (awaited === undefined || awaited.judge >= JUDGE_MISS_POOR) return false;
    if (selected === undefined || selected.judge >= JUDGE_MISS_POOR) return true;
    if (
      awaited.note.timeUs === selected.note.timeUs ||
      selected.note.missDeadlineUs < awaited.note.entry!.awaitedUntilUs!
    )
      return false;
    return awaited.note.timeUs < selected.note.timeUs
      ? !this.shouldSwitchCandidate(awaited, selected, timeUs, windows)
      : this.shouldSwitchCandidate(selected, awaited, timeUs, windows);
  }

  /**
   * The lane a press shortly before a `#CONDITIONAL` block charges its empty POOR on: one with a note in the ruleset's
   * miss window. The notes ahead are those the press had, which it recorded.
   */
  private findEmptyPoorLane(
    lanes: readonly SimLane[],
    { timeUs, undecided }: ReplayInputEvent,
    windows: RulesetWindowTables,
    viewUs: number,
  ): SimLane | undefined {
    const aheadUs = undecided?.noteTimeUs;
    return lanes.find((lane) => {
      const { ms } = selectJudgeWindowSet(windows, { scratch: lane.scratch });
      if (ms === undefined) return false;
      if (aheadUs !== undefined && aheadUs - timeUs >= ms[0] && aheadUs - timeUs <= ms[1]) return true;
      for (let index = firstNoteInReach(lane.notes, timeUs, ms[0]); index < lane.notes.length; index += 1) {
        const note = lane.notes[index]!;
        if (note.timeUs >= timeUs) return false;
        if (note.zone === undefined && isInView(note, viewUs)) return true;
      }
      return false;
    });
  }

  private shouldSwitchCandidate(
    best: SelectionCandidate,
    candidate: SelectionCandidate,
    timeUs: number,
    windows: RulesetWindowTables,
  ): boolean {
    const toSelection = (entry: SelectionCandidate): JudgeSelectionCandidate => ({
      noteTimeUs: entry.note.timeUs,
      dmUs: entry.dmUs,
      // Only scoreable candidates reach this comparison, so the classification is a real judge index.
      judge: entry.judge as RulesetJudgeIndex,
      windows: windowSetFor(entry, windows),
    });
    return preferJudgeCandidate(this.config.selection, toSelection(best), toSelection(candidate), timeUs);
  }

  /** LR2's forward tap chain: every BAD reuses this press for the next tap, until a non-BAD stops it. */
  private applyLR2RejudgeChain(
    lane: SimLane,
    timeUs: number,
    windows: RulesetWindowTables,
    consumed: SimNote,
    consumedJudge: RulesetJudgeIndex,
    viewUs: number,
  ): void {
    if (consumedJudge !== JUDGE_BAD || consumed.isLong || this.closed()) return;
    const set = selectJudgeWindowSet(windows, { scratch: lane.scratch });
    const bad = set.judges[JUDGE_BAD]!;
    for (let index = lane.notes.indexOf(consumed) + 1; index < lane.notes.length; index += 1) {
      const note = lane.notes[index]!;
      if (note.judged || note.holding || note.zone !== undefined) continue;
      const ahead = !isInView(note, viewUs);
      if (ahead && !isAwaited(note, timeUs)) continue;
      if (note.isLong && !ahead) break;
      const deltaUs = note.timeUs - timeUs;
      if (deltaUs < bad[0] || deltaUs > bad[1]) break;
      if (this.config.multiBadAheadUs !== undefined && deltaUs >= this.config.multiBadAheadUs) break;
      if (ahead) {
        // The chain waits for the branch and goes on with every note it brings in or moves.
        this.applyLR2RejudgeChain(lane, timeUs, windows, consumed, consumedJudge, SEES_EVERY_BRANCH);
        return;
      }
      const judge = classifyRulesetJudge(deltaUs, set);
      if (judge === RULESET_JUDGE_NONE || judge > JUDGE_BAD) break;
      note.judged = true;
      this.judgingAt(timeUs, lane, note);
      this.applyJudge(judge, deltaUs);
      if (judge !== JUDGE_BAD || this.closed()) break;
    }
  }

  /**
   * Judging has stopped: the survival gauge emptied in a play that ends on failure. Nothing after the judgment that
   * emptied it counts, as in the engine (`isJudgingClosed`).
   */
  private closed(): boolean {
    return this.endOnFailure && this.gauge.failedMidPlay;
  }

  /** Where the next judgment happens, for the {@link observer}. */
  private judgingAt(atUs: number, lane: SimLane | undefined, note: SimNote | undefined): void {
    this.judgeAtUs = atUs;
    this.judgeLane = lane;
    this.judgeNote = note;
  }

  private applyJudge(judgeIndex: GaugeJudgeIndex, dmUs: number | undefined): void {
    if (this.closed()) return;
    this.counts[judgeIndex]! += 1;
    if (judgeIndex === JUDGE_PGREAT) {
      this.exScore += 2;
    } else if (judgeIndex === JUDGE_GREAT) {
      this.exScore += 1;
    }
    const course = this.course;
    if (judgeIndex <= JUDGE_GOOD) {
      this.combo += 1;
      if (this.combo > this.maxCombo) {
        this.maxCombo = this.combo;
      }
      if (course !== undefined) {
        course.combo += 1;
        course.maxCombo = Math.max(course.maxCombo, course.combo);
      }
    } else if (
      judgeIndex === JUDGE_BAD ||
      judgeIndex === JUDGE_MISS_POOR ||
      (judgeIndex === JUDGE_EMPTY_POOR && this.config.comboBreaksOnEmptyPoor)
    ) {
      this.combo = 0;
      if (course !== undefined) course.combo = 0;
    }
    if (dmUs !== undefined && (judgeIndex === JUDGE_GREAT || judgeIndex === JUDGE_GOOD)) {
      // A delta of exactly 0 is neither, as in the engine (it is always inside PGREAT, so this is only consistency).
      if (dmUs > 0) {
        this.fast += 1;
      } else if (dmUs < 0) {
        this.slow += 1;
      }
    }
    this.applyGaugeJudge(judgeIndex, 1, this.judgeAtUs);
    this.noteFailure();
    if (this.observer !== undefined) this.notifyJudgment(judgeIndex, dmUs);
  }

  private applyGaugeJudge(judge: GaugeJudgeIndex, rate: number, atUs?: number): void {
    const history = this.gaugeHistory;
    if (history === undefined) {
      this.gauge.applyJudge(judge, rate);
      return;
    }
    for (const { state, samples } of history.tracks) {
      state.applyJudge(judge, rate);
      // Mine damage and HCN ticks change the gauge, but only scored judgments add a sample.
      if (atUs !== undefined && atUs <= history.untilUs) samples.push({ atUs, gauge: gaugePercent(state) });
    }
  }

  /** Tells {@link onFailure} where the survival gauge first emptied mid-play. */
  private noteFailure(): void {
    if (this.failed || !this.gauge.failedMidPlay) return;
    this.failed = true;
    this.onFailure?.(this.judgeAtUs);
  }

  private notifyJudgment(judgeIndex: GaugeJudgeIndex, dmUs: number | undefined): void {
    const note = judgeIndex === JUDGE_EMPTY_POOR ? undefined : this.judgeNote;
    this.observer!({
      atUs: this.judgeAtUs,
      judgment: JUDGMENT_KINDS[judgeIndex]!,
      ...(this.judgeLane !== undefined ? { channel: this.judgeLane.channel } : {}),
      ...(note !== undefined ? { noteTimeUs: note.timeUs } : {}),
      settlesNote: note?.judged === true,
      ...(dmUs !== undefined ? { deltaUs: dmUs } : {}),
      combo: this.combo,
      maxCombo: this.maxCombo,
      exScore: this.exScore,
      gauge: gaugePercent(this.gauge),
    });
  }
}

function gaugePercent(gauge: RulesetGauge): number {
  const max = gauge.spec.max;
  return max === 100 ? gauge.value : max > 0 ? (gauge.value / max) * 100 : 0;
}

function classifyJudge(dmUs: number, set: JudgeWindowSetUs): JudgeClassification {
  const judge = classifyRulesetJudge(dmUs, set);
  return judge === RULESET_JUDGE_NONE ? JUDGE_NONE : judge;
}

function windowSetFor(candidate: SelectionCandidate, windows: RulesetWindowTables): JudgeWindowSetUs {
  return selectJudgeWindowSet(windows, { scratch: candidate.lane.scratch });
}

/** Play-mode layout per leading key count, for lane-mode strings that are not a layout label (`'7keys'`, `'14K'`). */

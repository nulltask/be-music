import { isTwoPlayerReplay, resolveReplayGaugePick } from './modifiers.ts';
import { keepReplayNotes } from './arranged-notes.ts';
import { AnyKeyRoutes, anyKeyRouteKeys } from '../core/any-key.ts';
import { resolvePlugoutScore } from '../ruleset/plugout.ts';
import {
  blockAheadUs,
  compareLaneNotes,
  isAwaited,
  isInView,
  compareTimeUs,
  createSimMine,
  createSimNote,
  placeReplayNotes,
  type PlacedNote,
  SEES_EVERY_BRANCH,
  type ActiveHold,
  type SimLane,
  type SimMine,
  type SimNote,
  type SimView,
  hasNoteInLongNote,
} from './simulate-lane.ts';
import {
  classifyJudge,
  findEmptyPoorTarget,
  JUDGE_BAD,
  JUDGE_EMPTY_POOR,
  JUDGE_GOOD,
  JUDGE_GREAT,
  JUDGE_MISS_POOR,
  JUDGE_NONE,
  JUDGE_PGREAT,
  noteAheadUs,
  routeAnyKeyPress,
  selectCandidate,
  waitsForBranch,
  type EmptyPoorTarget,
  type PressReach,
  type SelectionCandidate,
} from './simulate-select.ts';
import {
  crossesLine,
  findChainedMine,
  mineDeadlineUs,
  minesWaitBehindNotes,
  pressMines,
  settleMinesBehind,
} from './simulate-mines.ts';
import { addHoldEvents, compareTimedEvents, type TimedEvent } from './simulate-timed.ts';
import { ReopenedMines, ReplayBlockWaits } from './simulate-wait.ts';
import {
  buildSimZones,
  findOpenSimZone,
  isSimZoneInner,
  pressSimZones,
  resolveSimZoneJudge,
  type SimZone,
} from './simulate-zone.ts';
import type { AutoScratchSides } from '../core/auto-scratch.ts';
import { resolveReplayQuitUs } from './end.ts';
import { resolveReplayJudgedAtUs } from './judged-time.ts';
import { JUDGMENT_KINDS, type ReplayJudgmentObserver } from './judgment-event.ts';
import { resolveScratchChannels } from './scratch-channels.ts';
import { longNoteJudgmentUnits } from '../ruleset/long-note.ts';
import { resolveDXRankLabel, resolveLR2MoneyScore } from '../ruleset/score.ts';
import {
  isReplayDefaultNote,
  resolveReplayConditionalBranch,
  type BeMusicReplay,
  type ReplayInputEvent,
  type ReplayRulesetResult,
} from './format.ts';
import type { ReplayGaugeHistory } from './gauge-histories.ts';
import {
  createInputSourceLookup,
  endsBackSpinScratch,
  hasScratchCounterpart,
  inputSourceKey,
  isSameInputSource,
  keepsScratchLaneDown,
  releasesScratchHold,
  type InputSource,
} from '../core/input-source.ts';
import {
  classifyRulesetJudge,
  isBackSpinScratch,
  noteLateReachUs,
  addHCNPassing,
  judgeWindowLateReachUs,
  longNoteOwesTailMiss,
  HCNTickCounter,
  resolveLNEarlyRelease,
  RULESET_JUDGE_NONE,
  RulesetGauge,
  resolveGaugeEndOnFailure,
  selectJudgeWindowSet,
  type GaugeJudgeIndex,
  type LNJudgeIndex,
  type RulesetJudgeIndex,
} from '../ruleset/index.ts';
import {
  courseStageCarryCombo,
  resolveRulesetConfig,
  type RulesetId,
  type ResolveRulesetOptions,
  type RulesetConfig,
} from './rulesets.ts';

export type { RulesetId, BeatorajaJudgeAlgorithm, ResolveRulesetOptions } from './rulesets.ts';
export {
  resolveRulesetConfig,
  resolveLR2DefaultTotal,
  resolveBeatorajaDefaultTotal,
  resolveDXGaugeUnit,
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
   * Hears the chart µs of the judgment that empties a survival gauge and so ends the judging, once (`rejudgeReplay`
   * stops the other rulesets there). Observing changes nothing the simulation derives.
   */
  onFailure?: (atUs: number) => void;
}

/** The rulesets `simulateReplay` scores under, in display order. */
export const REPLAY_SIMULATOR_RULESETS: readonly ['lr2', 'beatoraja', 'dx', 'plugout'] = [
  'lr2',
  'beatoraja',
  'dx',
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
  replay = replayForPlayer(replay, options.player);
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
  const twoPlayer = isTwoPlayerReplay(replay.play);
  if (player === 2 && !twoPlayer) throw new RangeError('Player 2 requires a recorded two-player play.');
  if (twoPlayer) {
    player ??= 1;
    const own = (channel: string): boolean => channel.startsWith(String(player));
    return {
      ...replay,
      chart: keepReplayNotes(replay.chart, (note) => own(note.channel)),
      play: { ...replay.play, gauge: { p1: resolveReplayGaugePick(replay.play, player) } },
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
    new ReplaySimulation(played, first, false, undefined, undefined, {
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
    const { state, samples } = tracks[index]!;
    const initial = spec.max > 0 ? (spec.initial / spec.max) * 100 : 0;
    const final = untilUs === Number.POSITIVE_INFINITY ? gaugePercent(state) : (samples.at(-1)?.gauge ?? initial);
    return { gauge, initial, samples, final };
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

/** Runs {@link simulateReplay} for each requested ruleset (default: LR2, beatoraja, DX Mode). */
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

/** A release at the instant it is judged at: past an LR2 reversal, the mirrored one. */
interface SimRelease {
  readonly input: ReplayInputEvent;
  readonly timeUs: number;
  /** The µs it happened at, on the running clock. */
  readonly clockUs: number;
  /** The chart µs it is judged at: later for one that waited for a block behind a press. */
  readonly viewUs: number;
}

/** A press on its way to a judgment. */
interface SimPress extends PressReach {
  readonly input: ReplayInputEvent;
  readonly source: InputSource | undefined;
  /** The lanes it can still judge a note on. */
  readonly lanes: readonly SimLane[];
  /** It can set off mines: the engine's mine press leg is dead past the reversal (`processLandminePassage`). */
  readonly minesLive: boolean;
  /**
   * It waited for a `#CONDITIONAL` block. It then charges an empty POOR on `emptyPoor`, by the notes the player saw, and
   * `zone` is the judged FREE ZONE it fell in, which may have ended since.
   */
  readonly waited?: { readonly emptyPoor: EmptyPoorTarget | undefined; readonly zone?: SimZone<SimNote> | undefined };
}

/** The replay without `undecided` presses when its chart has no `#CONDITIONAL` block a press could have waited for. */
function dropStrayUndecided(replay: BeMusicReplay): BeMusicReplay {
  if (replay.chart.conditionalBlocks !== undefined || replay.inputs.every((input) => input.undecided === undefined))
    return replay;
  return { ...replay, inputs: replay.inputs.map((input) => ({ ...input, undecided: undefined })) };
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
  private judgedNotes = 0;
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
  /** The chart µs the input last taken was made at. The clock runs on past an LR2 reversal, unlike the judged time. */
  private clockUs = Number.NEGATIVE_INFINITY;
  /** Hears where the survival gauge first emptied mid-play ({@link SimulateReplayOptions.onFailure}). */
  private readonly onFailure: ((atUs: number) => void) | undefined;
  private failed = false;
  private judgeLane: SimLane | undefined;
  private judgeNote: SimNote | undefined;
  /** ANY KEY (`play.anyKey`): the lanes each pressed key was routed to; absent when the play did not use it. */
  private readonly anyKeyRoutes: AnyKeyRoutes | undefined;
  /** The source each input names (`play.inputSources`). */
  private readonly sourceOf: (id: number | undefined) => InputSource | undefined;
  /** {@link inputKey} by source id: a play has thousands of inputs and a few sources. */
  private readonly inputKeys = new Map<number | undefined, string>();
  /** Whether the chart has judged FREE ZONEs, which every press is otherwise looked for in. */
  private hasZones = false;
  /** The `#CONDITIONAL` blocks ahead and the inputs that wait for them. */
  private readonly waits: ReplayBlockWaits;
  /** ANY KEY: the mines that passed while a press waited for its lane. */
  private readonly reopenedMines = new ReopenedMines((mine) => mineDeadlineUs(this.config, mine));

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
    this.replay = dropStrayUndecided(replay);
    this.config = config;
    this.endOnFailure = endOnFailure;
    this.observer = observer;
    this.course = replay.play.course === undefined ? undefined : courseStageCarryCombo(replay.play.course);
    this.scratchChannels = resolveScratchChannels(replay.chart.laneMode);
    this.gauge =
      gaugeHistory?.tracks[0]?.state ?? new RulesetGauge(config.gauge, config.gaugeFallback, config.gaugeBank);
    this.anyKeyRoutes = replay.play.anyKey === true && replay.play.mode !== 'auto' ? new AnyKeyRoutes() : undefined;
    this.sourceOf = createInputSourceLookup(replay.play.inputSources);
    this.waits = new ReplayBlockWaits(replay.chart, replay.inputs[0]?.channels[0] ?? '', gaugeHistory?.untilUs);
    this.buildLanes();
  }

  run(): ReplayRulesetResult {
    const reversalUs = this.replay.chart.reversalTimeUs;
    const inputs = [...this.replay.inputs].sort((left, right) => left.timeUs - right.timeUs);
    for (const input of inputs) {
      this.advanceThrough(input.timeUs);
      this.clockUs = input.timeUs;
      // Past an LR2 reversal R `advanceTime` stays clamped to R, so nothing past it is ever swept into a miss.
      const timeUs = resolveReplayJudgedAtUs(this.replay.chart, input.timeUs);
      if (input.action === 'down') {
        // Only a press shortly before a block has `undecided`. No branch changes what any other press can reach.
        const view = this.viewAt(input.undecided === undefined ? SEES_EVERY_BRANCH : input.timeUs);
        this.handleDown(input, timeUs, view, reversalUs === undefined || input.timeUs <= reversalUs);
      } else {
        this.handleUp({ input, timeUs, clockUs: input.timeUs, viewUs: input.timeUs });
      }
    }
    // ESC stops at the recorded instant.
    const quitUs = resolveReplayQuitUs(this.replay.play.end);
    // One that stopped past the reversal ends as a finished play does: a release still in its margin is settled.
    const finished =
      quitUs === undefined ||
      (this.replay.play.end.reason === 'quit-after-reversal' && reversalUs !== undefined && quitUs >= reversalUs);
    this.advanceThrough(finished ? Number.POSITIVE_INFINITY : quitUs);
    if (quitUs !== undefined) this.waits.abandon(quitUs);
    if (reversalUs !== undefined && finished && !this.closed() && this.hasOutstandingNotes()) {
      // LR2 zeroes HP when a play ends with notes unjudged (OpenLR2 `LR2f.cpp:12980-12982`): a reversed run that
      // leaves notes past the reversal behind — open holds included — is always FAILED.
      this.gauge.drainToZero();
      for (const { state } of this.gaugeHistory?.tracks ?? []) state.drainToZero();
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
      djLevel: resolveDXRankLabel(this.exScore, this.config.noteCount),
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
    if (this.config.oneMissPerNote === true) result.judgedNotes = this.judgedNotes;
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
    const { comboBreaksOnEmptyPoor, oneMissPerNote } = this.config;
    const keptBads = oneMissPerNote === true ? this.counts[JUDGE_BAD]! : 0;
    const comboBroke = comboBreaksOnEmptyPoor && this.counts[JUDGE_EMPTY_POOR]! + keptBads > 0;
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
      this.counts[JUDGE_BAD] === keptBads &&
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
    const autoScratch = this.replay.play.autoScratch;
    const { chart } = this.replay;
    const places = placeReplayNotes(chart);
    this.hasZones = chart.notes.some((note) => note.zone === true);
    // The judged FREE ZONEs first: a zone is a note of its scratch lane, and its inner notes are not lane notes.
    if (this.hasZones) this.buildZones(places, autoPlay, autoScratch);
    for (const { note, taken, entry } of places) {
      if (note.type === 'invisible' || note.type === 'freezone' || (!taken && note.zoneInner === true)) continue;
      if (taken && isSimZoneInner(this.lanes.get(note.channel), note)) continue;
      const lane = this.laneFor(note.channel, autoPlay, autoScratch);
      // plugout's AUTO SCRATCH only sounds its notes: they are neither judged nor counted.
      const passed = note.type === 'mine' || note.type === 'potion';
      if (this.config.autoScratchUnjudged === true && lane.auto && !autoPlay && !passed) continue;
      const { notes, mines } = taken ? lane : (lane.untaken ??= { notes: [], mines: [] });
      if (note.type === 'mine') mines.push(createSimMine(note.timeUs, note.damage ?? 0, entry));
      // The opposite of a mine: taken on the same crossing check, never on a press ahead of it.
      else if (note.type === 'potion')
        mines.push(createSimMine(note.timeUs, -(note.recovery ?? 0), entry, { potion: true }));
      else notes.push(createSimNote(this.config, lane.scratch, note, chart.lnMode, entry));
    }
    // A lane can have had notes ahead of a press that all left with the branch taken.
    for (const { channels, undecided } of this.replay.inputs)
      for (const channel of undecided === undefined ? [] : channels)
        if (noteAheadUs(undecided!, channel) !== undefined) this.laneFor(channel, autoPlay, autoScratch);
    for (const lane of this.laneList) {
      lane.notes.sort(compareTimeUs);
      lane.mines.sort(compareTimeUs);
      lane.untaken?.notes.sort(compareTimeUs);
      lane.untaken?.mines.sort(compareTimeUs);
    }
  }

  /** Builds the judged FREE ZONEs of the notes the play played: a `#CONDITIONAL` block's follow the branch it took. */
  private buildZones(places: readonly PlacedNote[], autoPlay: boolean, autoScratch: Readonly<AutoScratchSides>): void {
    const played = new Map(places.filter(({ taken }) => taken).map(({ note, entry }) => [note, entry]));
    buildSimZones<SimNote, SimLane>(
      [...played.keys()],
      (channel) => {
        const lane = this.laneFor(channel, autoPlay, autoScratch);
        return this.config.autoScratchUnjudged === true && lane.auto && !autoPlay ? undefined : lane;
      },
      (lane, timeUs, recorded) => {
        const set = selectJudgeWindowSet(this.config.windowsAt(timeUs), { scratch: lane.scratch });
        const missDeadlineUs = timeUs + noteLateReachUs(this.config, set, undefined);
        const entry = played.get(recorded);
        return {
          timeUs,
          scratch: lane.scratch,
          isLong: false,
          judged: false,
          holding: false,
          missDeadlineUs,
          ...(entry !== undefined ? { entry } : {}),
        };
      },
    );
  }

  private laneFor(channel: string, autoPlay: boolean, autoScratch: Readonly<AutoScratchSides>): SimLane {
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
        downTokens: new Set(),
        auto: autoPlay || (scratch && (channel.startsWith('2') ? autoScratch.p2 : autoScratch.p1)),
        autoCursor: 0,
      };
      this.lanes.set(channel, lane);
      this.laneList.push(lane);
    }
    return lane;
  }

  // ---- time advancement --------------------------------------------------------------------------------------

  /** Advances to `untilUs`, judging the inputs that waited for each `#CONDITIONAL` block on the way as it is reached. */
  private advanceThrough(untilUs: number): void {
    if (this.waits.nextUs !== undefined) this.waits.pass(untilUs, (blockUs) => this.advanceTime(blockUs));
    this.advanceTime(untilUs);
  }

  private advanceTime(untilUs: number): void {
    const clockUs = untilUs;
    const reversalUs = this.replay.chart.reversalTimeUs;
    if (reversalUs !== undefined && untilUs > reversalUs) {
      // The LR2 event pump froze at the reversal and the mirrored judge clock never passes it: misses, mines, hold
      // deadlines, and auto judgements past it never happen.
      untilUs = reversalUs;
    }
    const events: TimedEvent[] = [];
    for (const lane of this.laneList) {
      const minesWait = lane.mineCursor < lane.mines.length && minesWaitBehindNotes(this.config);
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
            if (minesWait) events.push({ timeUs: note.missDeadlineUs, kind: 'mines-behind', lane });
            // No input falls inside this span, so a missed Hell Charge head starts ticking at its deadline.
            if (note.isLong && note.hellTicks === true && note.missDeadlineUs >= this.lastAdvanceUs) {
              this.startHCNPassing(lane, note, note.missDeadlineUs);
            }
          }
        }
        addHoldEvents(events, lane, untilUs, clockUs);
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
        const deadline = mineDeadlineUs(this.config, mine);
        if (deadline >= this.lastAdvanceUs && deadline < untilUs)
          events.push({ timeUs: deadline, kind: 'mine-settle', lane, mine });
      }
      // A note a `#CONDITIONAL` block takes away leaves the mines behind it too.
      for (const { entry } of (minesWait && lane.untaken?.notes) || []) {
        const leavesUs = (entry?.untilUs ?? Number.POSITIVE_INFINITY) - 1;
        if (leavesUs >= this.lastAdvanceUs && leavesUs < untilUs)
          events.push({ timeUs: leavesUs, kind: 'mines-behind', lane });
      }
    }
    const { pendingLane } = this.reopenedMines;
    if (pendingLane !== undefined) events.push({ timeUs: this.lastAdvanceUs, kind: 'late-mines', lane: pendingLane });
    for (const lane of this.laneList) {
      if (lane.auto) continue;
      for (let passing = lane.passing; passing !== undefined; passing = passing.next) {
        passing.counter.advance(Math.min(untilUs, passing.endUs), (gain, atUs) =>
          events.push({ timeUs: atUs, kind: 'hcn-tick', lane, gain }),
        );
        if (passing.endUs < untilUs) lane.passing = passing.next;
      }
    }

    if (events.length > 1) events.sort(compareTimedEvents);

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
        // A note that drew its one miss before goes by without another.
        if (note.missCharged !== true) this.applyJudge(JUDGE_MISS_POOR, undefined);
        else if (!this.closed()) this.judgedNotes += 1;
        if (longNoteOwesTailMiss(this.config, note.isLong ? note.longStyle : undefined)) {
          // beatoraja: a missed CN/HCN head also POORs the tail. That-Which-Must-Not-Be-Named (headBadSkipsTail) skips it.
          this.applyJudge(JUDGE_MISS_POOR, undefined);
        }
      } else if (event.kind === 'mine') {
        // Held as it crosses the line (every ruleset).
        const { lane, mine } = event;
        if (crossesLine(this.config, lane, mine!, this.viewAt(event.timeUs + 1))) this.detonateMine(mine!);
      } else if (event.kind === 'mine-settle') {
        if (event.mine!.behindNote === undefined) event.mine!.applied = true;
      } else if (event.kind === 'mines-behind') {
        const held = event.lane.downTokens.size > 0;
        this.settleMinesBehind(event.lane, this.viewAt(event.timeUs + 1), () => held);
      } else if (event.kind === 'late-mines') {
        this.reopenedMines.settleAll((mine) => this.detonateMine(mine));
      } else if (event.kind === 'hcn-tick') {
        this.applyHCNTick(event.gain!);
      } else {
        this.settleHold(event);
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

  /** Settles the long note `event` finds held: at its tail, once its release waited out the margin, or missed. */
  private settleHold({ kind, lane, note, timeUs }: TimedEvent): void {
    const { hold } = lane;
    if (hold === undefined || hold.note !== note) return;
    const { pendingRelease } = hold;
    if (kind === 'release-settle' && pendingRelease === undefined) return;
    lane.hold = undefined;
    hold.note.holding = false;
    hold.note.judged = true;
    const heldTail = this.config.heldChargeTail;
    if (kind === 'release-settle') {
      this.applyJudge(pendingRelease!.judge, pendingRelease!.dmUs);
    } else if (kind === 'ln-complete') {
      if (pendingRelease?.tailDmUs !== undefined) this.applyJudge(pendingRelease.judge, pendingRelease.tailDmUs);
      else this.applyJudge(hold.headJudge ?? JUDGE_BAD, hold.headDmUs);
    } else if (heldTail === undefined) {
      // Charge tail held past its late window — the tail resolves as a missed POOR (beatoraja / That-Which-Must-Not-Be-Named);
      // under plugout a key's is a BAD, and a scratch's a PGREAT already at its end (`heldChargeTail`).
      this.applyJudge(JUDGE_MISS_POOR, undefined);
    } else {
      this.applyJudge(hold.note.scratch ? JUDGE_PGREAT : JUDGE_BAD, hold.note.endTimeUs! - timeUs);
    }
  }

  /** Settles the long notes that fall due before an input of chart µs `timeUs` that waited, as if none had waited. */
  private settleHoldsBefore(timeUs: number): void {
    const events: TimedEvent[] = [];
    for (const lane of this.laneList) addHoldEvents(events, lane, timeUs, timeUs);
    for (const event of events.sort(compareTimedEvents)) {
      this.judgingAt(event.timeUs, event.lane, event.note);
      this.settleHold(event);
    }
  }

  private detonateMine(mine: SimMine): void {
    if (mine.applied) return;
    mine.applied = true;
    mine.detonated = true;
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

  private settleMinesBehind(lane: SimLane, view: SimView, isHeld: (mine: SimMine) => boolean): void {
    settleMinesBehind(this.config, lane, view, isHeld, (mine) => this.detonateMine(mine));
  }

  /** A press judged a note of `lane`: it holds the lane, so the mines that crossed the line behind the note go off. */
  private settleMinesBehindPress(lane: SimLane, press: SimPress): void {
    if (!press.minesLive) return;
    this.settleMinesBehind(
      lane,
      press,
      (mine) =>
        mine.timeUs <= press.timeUs || mine.behindNote?.held === true || this.reopenedMines.wasHeld(lane, mine.timeUs),
    );
  }

  /** How far Hell Charge ticks have run at `atUs`: they stop at an LR2 reversal, past which `atUs` is mirrored. */
  private hcnTickUs(atUs: number): number {
    const reversalUs = this.replay.chart.reversalTimeUs ?? Number.POSITIVE_INFINITY;
    return this.clockUs > reversalUs ? reversalUs : Math.min(atUs, reversalUs);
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
    const startUs = Math.max(note.timeUs, this.hcnTickUs(judgedUs));
    const counter = new HCNTickCounter(startUs);
    counter.setGaining(lane.downTokens.size > 0, startUs, () => undefined);
    lane.passing = addHCNPassing(lane.passing, { note, endUs: note.endTimeUs!, counter, tailGood: false }, startUs);
  }

  /** Re-reads whether a lane's passing Hell Charge note gains: a key on it is down, or its tail went well. */
  private setHCNGaining(lane: SimLane, eventUs: number): void {
    const atUs = this.hcnTickUs(eventUs);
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

  private handleDown(input: ReplayInputEvent, timeUs: number, view: SimView, minesLive: boolean): void {
    this.stampAt(timeUs);
    const press: SimPress = {
      viewUs: view.viewUs,
      decidedUs: view.decidedUs,
      input,
      timeUs,
      windows: this.config.windowsAt(timeUs),
      source: this.sourceOf(input.source),
      lanes: this.resolveInputLanes(input),
      minesLive,
      waits: input.undecided === undefined || !this.isNativeRuleset() ? undefined : input.undecided.waited === true,
    };
    if (this.anyKeyRoutes) this.pressAnyKey(this.anyKeyRoutes, press);
    else this.pressLanes(press);
  }

  /** What an input judged at chart µs `viewUs` sees of the `#CONDITIONAL` blocks. */
  private viewAt(viewUs: number): SimView {
    return { viewUs, decidedUs: this.waits.nextUs === undefined ? SEES_EVERY_BRANCH : viewUs };
  }

  /**
   * Leaves an input of chart µs `timeUs` waiting for the next block, to go on with `judge` then (`waitToJudge` of the
   * engine's judge core).
   */
  private waitForBlock(
    timeUs: number,
    lanes: readonly SimLane[],
    judge: (view: SimView) => void,
    keys?: readonly string[],
  ): void {
    const resume = (viewUs: number): void => {
      this.settleHoldsBefore(timeUs);
      this.stampAt(viewUs);
      judge(this.viewAt(viewUs));
    };
    this.waits.add({ lanes, judge: resume, ...(keys !== undefined ? { keys } : {}) }, this.closed());
  }

  /** Leaves a press waiting for the next block, to go on with `resume` then. What it saw is read as it happens. */
  private waitForBranch(press: SimPress, resume: (press: SimPress) => void): void {
    const waited = {
      emptyPoor:
        press.waited === undefined
          ? findEmptyPoorTarget(this.config, press.lanes, press, press.input)
          : press.waited.emptyPoor,
      zone: this.findPressedZone(press, press.lanes),
    };
    this.waitForBlock(press.timeUs, press.lanes, (view) => resume({ ...press, ...view, waited, waits: undefined }));
  }

  /** The judged FREE ZONE a press on `lanes` falls in: the one it fell in as it happened, for a press that waited. */
  private findPressedZone(press: SimPress, lanes: readonly SimLane[]): SimZone<SimNote> | undefined {
    if (!this.hasZones) return undefined;
    const zone = press.waited?.zone;
    if (zone !== undefined && lanes.some((lane) => lane.zones?.includes(zone))) return zone;
    return findOpenSimZone(lanes, press.timeUs);
  }

  /** Puts a press down on its lanes, and gives it to their mines. */
  private pressLanes(press: SimPress): void {
    const key = this.inputKey(press.input);
    for (const lane of press.lanes) {
      lane.downTokens.add(key);
      this.setHCNGaining(lane, press.timeUs);
    }
    this.takePress(press);
  }

  /** Gives a press to the mines of its lanes, then to the notes of the lanes where no mine takes it. */
  private takePress(press: SimPress): void {
    if (this.waits.holdsLane(press.lanes)) {
      this.waitBehindLane(press, (waited) => this.takePress(waited));
      return;
    }
    // A mine takes the press or leaves it to a note, so what is ahead on the lane has to be decided first.
    const mines = pressMines(this.config, press, this.waits.reversalAt(press.viewUs));
    if (mines === undefined) {
      this.waitForBranch(press, (waited) => this.takePress(waited));
      return;
    }
    for (const mine of mines.goOff) this.detonateMine(mine);
    this.judgePress(press, mines.absorbed);
  }

  /** Leaves a press waiting behind an earlier input of its lanes: they are judged in the order they happened. */
  private waitBehindLane(press: SimPress, resume: (press: SimPress) => void): void {
    // Its judged FREE ZONE may end first, so it is pressed now.
    const zone = this.findPressedZone(press, press.lanes);
    if (zone !== undefined && press.lanes.some((lane) => lane.hold === undefined && lane.zones?.includes(zone)))
      zone.pressed = true;
    this.waitForBranch(press, resume);
  }

  /** Judges a press on the notes of its lanes but the `absorbed` ones, or leaves it waiting for a `#CONDITIONAL` block. */
  private judgePress(press: SimPress, absorbed?: readonly SimLane[]): void {
    const { input, source, timeUs, waited } = press;
    if (this.waits.holdsLane(press.lanes)) {
      this.waitBehindLane(press, (resumed) => this.judgePress(resumed, absorbed));
      return;
    }
    // Pressing a lane whose release is waiting out the margin resumes its hold: that press judges nothing else. A lane
    // whose long note is held (pressed by another key bound to it) judges no other note either: its current note is
    // the long note, and the ruleset says what the press does instead.
    const lanes = press.lanes.filter((lane) => {
      if (lane.hold === undefined) return absorbed?.includes(lane) !== true;
      if (lane.hold.pendingRelease !== undefined) {
        lane.hold.pendingRelease = undefined;
      } else if (lane.hold.backSpinScratch === true && endsBackSpinScratch(lane.hold.headSource, source)) {
        this.judgeBackSpinScratchTail(lane, lane.hold, timeUs);
      } else {
        this.applyPressDuringLongNote(lane, lane.hold, timeUs);
      }
      return false;
    });
    if (lanes.length === 0) {
      return;
    }

    const selected = selectCandidate(this.config, lanes, press);
    const zone = this.findPressedZone(press, lanes);
    if (this.waitsForBranch(press, lanes, selected)) {
      if (zone !== undefined) zone.pressed = true;
      this.waitForBranch({ ...press, lanes }, (resumed) => this.judgePress(resumed));
      return;
    }
    // A press in a judged FREE ZONE hits an inner note or is silent; otherwise it is judged as any press.
    if (this.hasZones) {
      const scored =
        selected !== undefined && selected.judge < JUDGE_MISS_POOR
          ? { note: selected.note, judge: selected.judge as RulesetJudgeIndex }
          : undefined;
      if (pressSimZones(lanes, timeUs, scored, zone)) return;
    }
    if (!selected || selected.judge >= JUDGE_MISS_POOR) {
      // Empty POOR — the note is never consumed.
      const near =
        waited !== undefined
          ? waited.emptyPoor
          : input.undecided === undefined
            ? selected
            : findEmptyPoorTarget(this.config, lanes, press, input);
      if (near === undefined || !lanes.includes(near.lane)) return;
      if (this.config.oneMissPerNote === true && near.note !== undefined) {
        // An earlier press may have taken the note or drawn its miss while this one waited.
        if (near.note.judged || near.note.holding || near.note.missCharged === true) return;
        near.note.missCharged = true;
      }
      this.judgingAt(timeUs, near.lane, undefined);
      this.applyJudge(JUDGE_EMPTY_POOR, undefined);
      return;
    }

    const { note, lane, dmUs } = selected;
    this.judgingAt(timeUs, lane, note);
    if (this.config.oneMissPerNote === true && selected.judge === JUDGE_BAD) {
      // The BAD is charged to the note, which stays on the lane.
      note.missCharged = true;
      this.applyJudge(JUDGE_BAD, dmUs, true);
      return;
    }
    if (note.isLong) {
      this.startLongNote(lane, note, selected.judge, dmUs, source);
      this.startHCNPassing(lane, note, timeUs);
    } else {
      note.judged = true;
      this.applyJudge(selected.judge, dmUs);
    }
    if (this.config.multiBad) {
      // Only scoreable judgments (PGREAT..BAD) consume a note, so the judge is a real window index here.
      this.applyLR2RejudgeChain(press, lane, note, selected.judge as RulesetJudgeIndex);
    }
    this.settleMinesBehindPress(lane, press);
  }

  /**
   * Whether a press waits for a `#CONDITIONAL` block ({@link waitsForBranch}). The replay says so for the ruleset it was
   * played under; another ruleset can reach a note the play's own could not.
   */
  private waitsForBranch(
    press: SimPress,
    lanes: readonly SimLane[],
    selected: SelectionCandidate | undefined,
  ): boolean {
    if (press.decidedUs === SEES_EVERY_BRANCH) return false;
    if (press.waited === undefined && this.isNativeRuleset()) return press.waits === true;
    return waitsForBranch(this.config, lanes, press, selected);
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

  private handleUp(release: SimRelease): void {
    this.stampAt(release.timeUs);
    if (this.anyKeyRoutes) this.releaseAnyKey(this.anyKeyRoutes, release);
    else this.releaseLanes(release, this.resolveInputLanes(release.input));
  }

  private releaseLanes(release: SimRelease, lanes: readonly SimLane[]): void {
    const key = this.inputKey(release.input);
    for (const lane of lanes) {
      lane.downTokens.delete(key);
      this.setHCNGaining(lane, release.timeUs);
      if (keepsScratchLaneDown(this.config.scratchHoldsBySource, lane.scratch, lane.downTokens)) continue;
      if (lane.hold !== undefined) this.releaseLongNote(release, lane, lane.hold);
      else this.releaseWithWaitingPress(release, lane);
    }
  }

  /** The press waiting on `lane`, if there is one, may hit a long note, so its release waits with it. */
  private releaseWithWaitingPress(release: SimRelease, lane: SimLane): void {
    if (!this.waits.holdsLane([lane])) return;
    this.waitForBlock(release.timeUs, [lane], ({ viewUs }) => {
      if (lane.hold !== undefined) this.releaseLongNote({ ...release, viewUs }, lane, lane.hold);
    });
  }

  private releaseLongNote({ input, timeUs, clockUs, viewUs }: SimRelease, lane: SimLane, hold: ActiveHold): void {
    const source = this.sourceOf(input.source);
    const note = hold.note;
    // beatoraja: a scratch LN is let go only by the key that hit its head; another key's release is ignored.
    if (note.longStyle === 1 && hold.headSource !== undefined && !releasesScratchHold(hold.headSource, source)) return;
    // A back-spin scratch is not settled by a release (but for beatoraja's early POOR release of its head's source).
    if (hold.backSpinScratch === true && !this.endsBackSpinScratchOnRelease(hold, source, timeUs)) return;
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
    const { longNoteReleaseMarginUs } = this.config;
    const marginUs = note.scratch ? longNoteReleaseMarginUs.scratch : longNoteReleaseMarginUs.note;
    // A release at the tail is not early, whatever the timing of the head it is judged by.
    if (note.freeRelease !== true && dmUs > 0 && released.dmUs > 0) {
      const waitsForTail = this.lnReleaseWaitsForTail(note, viewUs);
      if (released.judge >= JUDGE_BAD && marginUs > 0) {
        // beatoraja: a release that would score BAD or worse before the tail waits out the margin (`releasetime`).
        hold.pendingRelease = { atUs: clockUs + marginUs, tailDmUs: waitsForTail ? dmUs : undefined, ...released };
        return;
      }
      if (released.judge < JUDGE_BAD && waitsForTail && !hasNoteInLongNote(lane, note, clockUs)) {
        hold.pendingRelease = { atUs: Number.POSITIVE_INFINITY, tailDmUs: dmUs, ...released };
        return;
      }
    }
    this.settleChargeTail(lane, note, timeUs, released.judge, released.dmUs);
  }

  /** Whether an LN let go early for a GOOD or better waits for its tail, as the engine's judge core has it. */
  private lnReleaseWaitsForTail({ longStyle, endTimeUs }: SimNote, viewUs: number): boolean {
    if (this.config.lnReleaseWaitsForTail !== true || longStyle !== 1) return false;
    return endTimeUs! < (this.waits.reversalAt(viewUs) ?? Number.POSITIVE_INFINITY);
  }

  /**
   * The key an input holds a lane by: its source's key, as the engine's judge core keys lane holds and ANY KEY routes,
   * or its id when the table does not hold it.
   */
  private inputKey(input: ReplayInputEvent): string {
    let key = this.inputKeys.get(input.source);
    if (key === undefined) {
      const source = this.sourceOf(input.source);
      key = source === undefined ? `#${input.source}` : inputSourceKey(source);
      this.inputKeys.set(input.source, key);
    }
    return key;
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
   * An ANY KEY press goes to the lane of a note ({@link routeAnyKeyPress}), or to the keys' own lanes when it reaches
   * none. Its keys hold the lane until they come up. While a `#CONDITIONAL` block ahead decides the lane, it waits and
   * holds none.
   */
  private pressAnyKey(routes: AnyKeyRoutes, press: SimPress): void {
    const { input, waited } = press;
    if (waited !== undefined) this.reopenedMines.reopen(this.laneList, press.timeUs);
    const own = this.resolveInputLanes(input);
    const keys = anyKeyRouteKeys([this.inputKey(input)], this.ownChannels(input));
    const { lane, undecided } = routeAnyKeyPress(
      this.config,
      this.laneList,
      press,
      this.waits.holdsPress(),
      this.waits.nextUs,
    );
    const lanes = lane === undefined ? own : [lane];
    // The replay says whether the press waited under its own ruleset.
    const waits =
      waited === undefined && this.isNativeRuleset() && press.decidedUs !== SEES_EVERY_BRANCH
        ? press.waits === true
        : undecided || this.awaitsBranchOnLanes(press, lanes);
    if (waits) {
      if (waited === undefined) routes.release(keys, []);
      const seen = waited ?? { emptyPoor: findEmptyPoorTarget(this.config, own, press, input) };
      this.waitForBlock(
        press.timeUs,
        own,
        (view) => this.pressAnyKey(routes, { ...press, ...view, waited: seen, waits: undefined }),
        keys,
      );
      return;
    }
    routes.route(
      keys,
      lanes.map(({ channel }) => channel),
    );
    if (waited !== undefined) {
      this.reopenedMines.hold(lanes, this.inputKey(input), press.timeUs);
      this.reopenedMines.settle(press.timeUs, (mine) => this.detonateMine(mine));
    }
    this.pressLanes({ ...press, lanes });
  }

  /** Whether an ANY KEY press would wait on `lanes`, as the engine's judge core reads it (`awaitsBranchOnLanes`). */
  private awaitsBranchOnLanes(press: SimPress, lanes: readonly SimLane[]): boolean {
    if (press.decidedUs === SEES_EVERY_BRANCH) return false;
    const mines = pressMines(this.config, { ...press, lanes }, this.waits.reversalAt(press.viewUs));
    if (mines === undefined) return true;
    const judged = lanes.filter((lane) => lane.hold === undefined && !mines.absorbed.includes(lane));
    return judged.length > 0 && waitsForBranch(this.config, judged, press, selectCandidate(this.config, judged, press));
  }

  /**
   * An ANY KEY release lets go the lanes its keys were routed to, or its own lanes for keys never routed. It waits with
   * a press that has no lane yet.
   */
  private releaseAnyKey(routes: AnyKeyRoutes, release: SimRelease): void {
    const { input } = release;
    const own = this.ownChannels(input);
    const key = this.inputKey(input);
    const keys = anyKeyRouteKeys([key], own);
    if (this.waits.holdsKey(keys)) {
      const lanes = this.resolveInputLanes(input);
      this.waitForBlock(
        release.timeUs,
        lanes,
        ({ viewUs }) => this.releaseAnyKey(routes, { ...release, viewUs }),
        keys,
      );
      return;
    }
    this.reopenedMines.release(key, release.timeUs);
    const lanes: SimLane[] = [];
    for (const channel of routes.release(keys, own)) {
      const lane = this.lanes.get(channel);
      if (lane && !lane.auto) lanes.push(lane);
    }
    this.releaseLanes(release, lanes);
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

  /** Whether the replay is re-judged by the ruleset it was played under. */
  private isNativeRuleset(): boolean {
    return this.replay.play.rules.ruleset === this.config.rulesetId;
  }

  /**
   * LR2's forward chain: after a BAD the press goes to the lane's next object, until one it judges better, a mine, or a CN
   * or HCN stops it. An LN is judged once, as a tap.
   */
  private applyLR2RejudgeChain(
    press: SimPress,
    lane: SimLane,
    consumed: SimNote,
    consumedJudge: RulesetJudgeIndex,
  ): void {
    if (consumedJudge !== JUDGE_BAD || consumed.isLong || this.closed()) return;
    const { timeUs } = press;
    const set = selectJudgeWindowSet(press.windows, { scratch: lane.scratch });
    const bad = set.judges[JUDGE_BAD]!;
    const { multiBadAheadUs = Number.POSITIVE_INFINITY } = this.config;
    const isInReach = (atUs: number): boolean =>
      atUs - timeUs >= bad[0] && atUs - timeUs <= bad[1] && atUs - timeUs < multiBadAheadUs;
    // The chain goes on once the block has picked its branch.
    const waitForBranch = (): void =>
      this.waitForBlock(timeUs, [lane], (view) => {
        this.applyLR2RejudgeChain({ ...press, ...view }, lane, consumed, consumedJudge);
        this.settleMinesBehindPress(lane, { ...press, ...view });
      });
    // Gives the press to the mine before `untilUs`, if one is next.
    const pressMineBefore = (untilUs: number): boolean => {
      const mine = findChainedMine(this.config, lane, consumed, press, this.waits.reversalAt(press.viewUs));
      if (mine === undefined || mine.timeUs >= untilUs) return false;
      if (!isInReach(mine.timeUs)) return true;
      if (blockAheadUs(mine, press) !== undefined) waitForBranch();
      else if (mine.timeUs - timeUs < press.windows.note.judges[1][1]) this.detonateMine(mine);
      return true;
    };
    const isCharge = ({ longStyle = 1 }: SimNote): boolean => longStyle !== 1;
    const following = lane.notes.slice(lane.notes.indexOf(consumed) + 1);
    // A charge note the block takes away stops the chain while it is there. A tap or an LN the chain reached was judged,
    // and stayed.
    for (const note of lane.untaken?.notes ?? [])
      if (compareLaneNotes(note, consumed) >= 0 && (isCharge(note) || isAwaited(note, press))) following.push(note);
    // Of two of a kind at one place, the one the block has yet to decide is waited for.
    if (lane.untaken !== undefined)
      following.sort(
        (left, right) =>
          compareLaneNotes(left, right) || Number(isAwaited(right, press)) - Number(isAwaited(left, press)),
      );
    for (const note of following) {
      if (note.judged || note.holding || note.zone !== undefined) continue;
      const awaited = isAwaited(note, press);
      if (!awaited && !isInView(note, press.viewUs)) continue;
      if (pressMineBefore(note.timeUs) || !isInReach(note.timeUs)) return;
      if (awaited) {
        waitForBranch();
        return;
      }
      const deltaUs = note.timeUs - timeUs;
      const judge = classifyRulesetJudge(deltaUs, set);
      if (isCharge(note) || judge === RULESET_JUDGE_NONE || judge > JUDGE_BAD) return;
      note.judged = true;
      this.startHCNPassing(lane, note, timeUs);
      this.judgingAt(timeUs, lane, note);
      this.applyJudge(judge, deltaUs);
      if (judge !== JUDGE_BAD || this.closed()) return;
    }
    pressMineBefore(Number.POSITIVE_INFINITY);
  }

  /**
   * Judging has stopped: the survival gauge emptied in a play that ends on failure. Nothing after the judgment that
   * emptied it counts, as in the engine (`isJudgingClosed`), but for an input that was waiting for a block by then.
   */
  private closed(): boolean {
    return !this.waits.judgesWaitingInput && this.endOnFailure && this.gauge.failedMidPlay;
  }

  /** When the next judgment happens: at `atUs`, but not before an input judged already, whether it waited or not. */
  private stampAt(atUs: number): void {
    this.judgeAtUs = Math.max(atUs, this.waits.judgedAtUs, this.clockUs);
  }

  /** What the next judgment judges and when it happens, for the {@link observer}. */
  private judgingAt(atUs: number, lane: SimLane | undefined, note: SimNote | undefined): void {
    this.stampAt(atUs);
    this.judgeLane = lane;
    this.judgeNote = note;
  }

  /** `keepsNote`: a BAD that leaves its note to be judged again (`RulesetConfig.oneMissPerNote`). */
  private applyJudge(judgeIndex: GaugeJudgeIndex, dmUs: number | undefined, keepsNote = false): void {
    if (this.closed()) return;
    this.counts[judgeIndex]! += 1;
    if (judgeIndex !== JUDGE_EMPTY_POOR && !keepsNote) this.judgedNotes += 1;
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
    if (this.failed || !this.endOnFailure || !this.gauge.failedMidPlay) return;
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
      ...(this.config.oneMissPerNote === true ? { judgedNotes: this.judgedNotes } : {}),
    });
  }
}

function gaugePercent(gauge: RulesetGauge): number {
  const max = gauge.spec.max;
  return max === 100 ? gauge.value : max > 0 ? (gauge.value / max) * 100 : 0;
}

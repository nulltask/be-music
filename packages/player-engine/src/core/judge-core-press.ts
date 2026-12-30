import { breakTrackedCombo } from './scoring.ts';
import {
  awaitedZoneBlock,
  findOpenJudgedZone,
  forEachReachableZoneInnerNote,
  hitZoneInnerNote,
} from './judge-core-zone.ts';
import { resolveZonePress } from '../ruleset/judged-zone.ts';
import { notePlugoutLaneJudged, notePlugoutLaneReleased, resolvePlugoutLaneSound } from './plugout-lane-sound.ts';
import { findLaneSoundCandidate, lowerBoundBySeconds } from '../judging.ts';
import type { TimedPlayableNote } from '../playable-notes.ts';
import { GAUGE_JUDGE_BAD, GAUGE_JUDGE_GOOD } from '../ruleset/gauge.ts';
import { classifyRulesetJudge, RULESET_JUDGE_NONE, type RulesetJudgeIndex } from '../ruleset/judge.ts';
import {
  ignoresLateLongNoteHeadBad,
  isBackSpinScratch,
  isChargeLongNoteMode,
  isSingleJudgmentLongNoteMode,
} from '../ruleset/long-note.ts';
import { preferJudgeCandidate, type JudgeSelectionCandidate } from '../ruleset/selection.ts';
import {
  awaitedConditionalBlock,
  awaitsConditionalBlock,
  EMPTY_POOR_REACH_US,
  keepJudgedTail,
  nextConditionalSeconds,
} from './conditional-play.ts';
import {
  isLongPlayableNote,
  judgeDeltaMs,
  judgeDeltaUs,
  RULESET_JUDGE_KINDS,
  resolveLongNoteEarlyReleaseJudge,
  resolveManualTimedJudge,
  resolvePlayableLongNoteMode,
  toUILongNoteMode,
} from './judge-rules.ts';
import {
  advanceJudgeState,
  finalizeActiveLongNote,
  lnReleaseWaitsForTail,
  setHCNGaining,
  startHCNPassing,
  waitToJudge,
} from './judge-core-advance.ts';
import {
  findChainedLandmine,
  findPressedLandmines,
  isSilencedByLandmine,
  laneHoldHistory,
  mayPressLandmines,
  pressChainedLandmine,
  pressLandmines,
  processLandminePassage,
  settleLandminesBehind,
} from './judge-core-mines.ts';
import { recordLaneDown, recordLaneUp } from './lane-hold.ts';
import type { ScratchSpin } from './scratch-spin.ts';
import {
  endsBackSpinScratch,
  hasScratchCounterpart,
  isSameInputSource,
  keepsScratchLaneDown,
  releasesScratchHold,
  type InputSource,
} from './input-source.ts';
import {
  applyGaugeJudge,
  applyResolvedManualJudge,
  judgeWindowsFor,
  markScorableJudged,
  maxJudgeEarlyReachSeconds,
  maxJudgeReachSeconds,
  lowerBoundByJudgeUs,
  resolveMissDeadlineUs,
  setCombo,
  toJudgeClock,
  toJudgeUs,
  isJudgingClosed,
} from './judge-core-score.ts';
import {
  type ActiveLongNoteState,
  type JudgeCoreEffectSink,
  type JudgeCoreInput,
  type JudgeCoreState,
  type JudgedZoneState,
  type UndecidedPressFacts,
} from './judge-core-types.ts';

/**
 * Judgment-core input handling: which note a press resolves against, multi-BAD, empty POOR and
 * releases.
 */

// ---- presses --------------------------------------------------------------------------------------------------

/**
 * The first note a press scan visits: one microsecond wider than the reach, since the windows are compared in whole
 * microseconds (`judgeDeltaUs`) while note times are float seconds. A note just outside is rejected by its windows.
 */
function scanStartIndex(notes: readonly TimedPlayableNote[], nowSec: number, reachSeconds: number): number {
  return lowerBoundBySeconds(notes, nowSec - reachSeconds - 1e-6);
}

/** True once a scan has passed every note a press at `inputTimeUs` can reach, compared in whole microseconds. */
function isBeyondScanReach(note: TimedPlayableNote, inputTimeUs: number, reachSeconds: number): boolean {
  return toJudgeUs(note.seconds) - inputTimeUs > Math.round(reachSeconds * 1e6);
}

/**
 * Visits each unjudged note a press at `nowSec` reaches on a lane `accepts` takes, in ascending time order, with the
 * judgment it would get. Reachability is per note: the note's own lane (key vs scratch) and its own chart time (the
 * `#EXRANKxx` rank in force there) pick its window set, and both legs are checked separately. A note inside the coarse
 * scan radius but outside its own windows is not visited, nor an LR2 long-note head a late press would BAD.
 * `awaited` visits the notes a `#CONDITIONAL` block ahead can still bring into play instead.
 */
export function forEachReachableNote(
  state: JudgeCoreState,
  nowSec: number,
  accepts: (channel: string) => boolean,
  visit: (note: TimedPlayableNote, selection: JudgeSelectionCandidate) => void,
  awaited = false,
): void {
  const { config } = state;
  const { ruleset, scorableNotes } = config;
  const reachSeconds = maxJudgeReachSeconds(config, nowSec);
  const inputTimeUs = Math.round(nowSec * 1e6);
  for (let index = scanStartIndex(scorableNotes, nowSec, reachSeconds); index < scorableNotes.length; index += 1) {
    const note = scorableNotes[index]!;
    if (isBeyondScanReach(note, inputTimeUs, reachSeconds)) {
      break;
    }
    // A judged FREE ZONE's note is judged when the zone ends, never by a press.
    if ((awaited ? !awaitsBranch(state, note) : note.judged) || note.zone !== undefined || !accepts(note.channel)) {
      continue;
    }
    // The windows in force at the press, as LR2 reads its judge widths (`#EXRANK` can change them mid-chart).
    const windows = judgeWindowsFor(config, note.channel, nowSec);
    const judge = classifyRulesetJudge(judgeDeltaUs(note.seconds, nowSec), windows);
    if (judge === RULESET_JUDGE_NONE) {
      continue;
    }
    const playedMode =
      typeof note.endSeconds === 'number' && note.endSeconds > note.seconds
        ? resolvePlayableLongNoteMode(note)
        : undefined;
    // A note that drew its one miss (`oneMissPerNote`) is taken within GOOD only.
    if (note.missDeltaMs !== undefined && judge > GAUGE_JUDGE_GOOD) continue;
    if (ignoresLateLongNoteHeadBad(ruleset, judge, note.seconds < nowSec, playedMode)) {
      // LR2: a long-note head has no LATE bad — the press falls through to whatever else is in reach. That
      // covers the notes with an LN's single judgment; a CN or HCN head keeps its late BAD.
      continue;
    }
    visit(note, {
      noteTimeUs: Math.round(note.seconds * 1e6),
      dmUs: judgeDeltaUs(note.seconds, nowSec),
      judge,
      windows,
    });
  }
}

/** Whether `note` is off the lane only until a `#CONDITIONAL` block still ahead takes its branch. */
function awaitsBranch(state: JudgeCoreState, note: TimedPlayableNote): boolean {
  return (
    note.conditionalHidden === true && awaitsConditionalBlock(state.config.conditional, state.conditionalCursor, note)
  );
}

/** A note a press resolves against, with its ruleset judgment and, for a judged FREE ZONE's inner note, its zone. */
type PressCandidate = { note: TimedPlayableNote; selection: JudgeSelectionCandidate; zone?: JudgedZoneState };

/**
 * The note a press resolves against, chosen by the ruleset's own selection algorithm among the notes it reaches
 * ({@link forEachReachableNote}, `awaited` included). With none, the press falls through to the lane keysound /
 * empty-POOR path instead of consuming a note as a POOR.
 */
function selectPressCandidate(
  state: JudgeCoreState,
  nowSec: number,
  candidateChannels: ReadonlySet<string>,
  awaited = false,
): PressCandidate | undefined {
  const { ruleset } = state.config;
  const inputTimeUs = Math.round(nowSec * 1e6);
  if (state.judgedZones !== undefined) {
    // The inner notes of a judged FREE ZONE are picked among the lane's notes, by the ruleset's own selection.
    const candidates: PressCandidate[] = [];
    const accepts = (channel: string): boolean => candidateChannels.has(channel);
    forEachReachableNote(state, nowSec, accepts, (note, selection) => candidates.push({ note, selection }), awaited);
    forEachReachableZoneInnerNote(
      state,
      nowSec,
      accepts,
      (note, zone, selection) => candidates.push({ note, selection, zone }),
      awaited,
    );
    // Stable, so the ascending order the selection algorithms assume holds across the two scans.
    candidates.sort((left, right) => left.selection.noteTimeUs - right.selection.noteTimeUs);
    let best: PressCandidate | undefined;
    for (const candidate of candidates) {
      if (
        best === undefined ||
        preferJudgeCandidate(ruleset.selection, best.selection, candidate.selection, inputTimeUs)
      ) {
        best = candidate;
      }
    }
    return best;
  }
  let bestNote: TimedPlayableNote | undefined;
  let bestSelection: JudgeSelectionCandidate | undefined;
  // `scorableNotes` is sorted by time, so the scan visits candidates in the ascending order the selection algorithms
  // assume (`lowest` keeps the first, the others may displace it).
  forEachReachableNote(
    state,
    nowSec,
    (channel) => candidateChannels.has(channel),
    (note, selection) => {
      if (
        bestSelection === undefined ||
        preferJudgeCandidate(ruleset.selection, bestSelection, selection, inputTimeUs)
      ) {
        bestNote = note;
        bestSelection = selection;
      }
    },
    awaited,
  );
  const note = bestNote as TimedPlayableNote | undefined;
  const selection = bestSelection as JudgeSelectionCandidate | undefined;
  return note === undefined || selection === undefined ? undefined : { note, selection };
}

/**
 * Whether a press at `judgeSec` waits for a `#CONDITIONAL` block still ahead: the note it would resolve against,
 * `selected` aside, is one that block has yet to bring into play. The press is then judged at its own instant once the
 * block has picked its branch, as re-judging the replay judges it. A note in play at the same instant takes the press at
 * once, and so does one the wait would miss.
 */
function waitsForBranch(
  state: JudgeCoreState,
  judgeSec: number,
  channels: ReadonlySet<string>,
  selected: PressCandidate | undefined,
): boolean {
  const { config } = state;
  const { conditional, ruleset } = config;
  if (conditional === undefined || state.conditionalCursor >= conditional.blocks.length) return false;
  if (selected?.zone !== undefined && awaitedZoneBlock(state, selected.zone, selected.note) !== undefined) return true;
  const awaited = selectPressCandidate(state, judgeSec, channels, true);
  if (awaited === undefined) return false;
  if (selected === undefined) return true;
  const awaitedUs = awaited.selection.noteTimeUs;
  const selectedUs = selected.selection.noteTimeUs;
  const block =
    awaited.zone === undefined
      ? awaitedConditionalBlock(conditional, state.conditionalCursor, awaited.note)!
      : awaitedZoneBlock(state, awaited.zone, awaited.note)!;
  const blockUs = toJudgeUs(conditional.blocks[block]!.seconds);
  if (awaitedUs === selectedUs || resolveMissDeadlineUs(config, selected.note) < blockUs) return false;
  // The selection takes its candidates in time order.
  const inputTimeUs = Math.round(judgeSec * 1e6);
  return awaitedUs < selectedUs
    ? !preferJudgeCandidate(ruleset.selection, awaited.selection, selected.selection, inputTimeUs)
    : preferJudgeCandidate(ruleset.selection, selected.selection, awaited.selection, inputTimeUs);
}

/**
 * Whether a press at `nowSec` on `channels` would wait there for a `#CONDITIONAL` block still ahead, for the mines of the
 * lanes or for their notes ({@link waitsForBranch}). Reads the state only.
 */
export function awaitsBranchOnLanes(state: JudgeCoreState, channels: ReadonlySet<string>, nowSec: number): boolean {
  const mines = findPressedLandmines(state, channels, nowSec);
  if (mines === 'undecided') return true;
  const judged = new Set(
    [...channels].filter((channel) => !state.activeLongNotes.has(channel) && mines?.absorbed.has(channel) !== true),
  );
  const judgeSec = toJudgeClock(state.config, nowSec);
  return judged.size > 0 && waitsForBranch(state, judgeSec, judged, selectPressCandidate(state, judgeSec, judged));
}

/** Whether a press that went on from a BAD reaches an object at `seconds`: inside the BAD window (`multiBadAheadUs`). */
function isInRejudgeReach(state: JudgeCoreState, channel: string, seconds: number, nowSec: number): boolean {
  const { config } = state;
  const { multiBadAheadUs = Number.POSITIVE_INFINITY } = config.ruleset;
  const [lateUs, earlyUs] = judgeWindowsFor(config, channel, nowSec).judges[3];
  const deltaUs = judgeDeltaUs(seconds, nowSec);
  return deltaUs >= lateUs && deltaUs <= earlyUs && deltaUs < multiBadAheadUs;
}

/**
 * LR2 `ProcSinglenote` gives a press that was BAD to the lane's next object too, when that is inside the BAD window, and
 * so on until one is judged better: a tap by its own timing, an LN once, as a tap, and a mine, which ends the chain. A
 * CN or HCN, which LR2 does not have and which is judged twice, ends it untouched. Effect times retain the true clock
 * past reversal.
 */
function applyLR2RejudgeChain(
  state: JudgeCoreState,
  nowSec: number,
  consumed: TimedPlayableNote,
  consumedJudge: RulesetJudgeIndex,
  atSeconds: number,
  emit: JudgeCoreEffectSink,
): void {
  if (consumedJudge !== 3 || isLongPlayableNote(consumed) || isJudgingClosed(state)) return;
  const { config } = state;
  const { channel } = consumed;
  // The chain goes on once the block has picked its branch.
  const waitForBranch = (): void =>
    waitToJudge(state, atSeconds, {
      channels: new Set([channel]),
      judge: (sink) => {
        applyLR2RejudgeChain(state, nowSec, consumed, consumedJudge, atSeconds, sink);
        settleLandminesBehind(state, channel, atSeconds, sink);
      },
    });
  // Gives the press to the mine before chart second `untilSeconds`, if one is next.
  const pressMineBefore = (untilSeconds: number): boolean => {
    const next = findChainedLandmine(state, consumed, atSeconds);
    if (next === undefined || toJudgeUs(next.landmine.seconds) >= toJudgeUs(untilSeconds)) return false;
    if (!isInRejudgeReach(state, channel, next.landmine.seconds, nowSec)) return true;
    if (next.awaited) waitForBranch();
    else pressChainedLandmine(state, next.landmine, nowSec, emit);
    return true;
  };
  let passedConsumed = false;
  for (
    let index = lowerBoundBySeconds(config.scorableNotes, consumed.seconds);
    index < config.scorableNotes.length;
    index += 1
  ) {
    const note = config.scorableNotes[index]!;
    if (!passedConsumed) {
      passedConsumed = note === consumed;
      continue;
    }
    if (note.zone !== undefined || note.channel !== channel) continue;
    const awaited = note.judged && awaitsBranch(state, note);
    if (note.judged && !awaited) continue;
    if (pressMineBefore(note.seconds) || !isInRejudgeReach(state, channel, note.seconds, nowSec)) return;
    if (awaited || awaitsNoteBeside(state, index)) {
      waitForBranch();
      return;
    }
    const longNoteMode = resolvePlayableLongNoteMode(note);
    if (longNoteMode !== undefined && isChargeLongNoteMode(longNoteMode)) return;
    if (!markScorableJudged(state, note)) return;
    emit({ kind: 'ui', command: { kind: 'flash-lane', channel } });
    for (const event of note.soundEvents ?? [note.event])
      emit({ kind: 'sound', source: 'manual-note', event, seconds: atSeconds, channel });
    if (note.chainSounds) emit({ kind: 'chain-sounds', sounds: note.chainSounds, seconds: atSeconds, channel });
    notePlugoutLaneJudged(state, channel, note);
    if (longNoteMode !== undefined) {
      // The LN is not held: it goes by like a missed one.
      note.visibleUntilBeat = note.endBeat;
      startHCNPassing(state, note, toJudgeUs(atSeconds), emit);
    }
    const judge = resolveManualTimedJudge(judgeDeltaMs(note.seconds, nowSec), judgeWindowsFor(config, channel, nowSec));
    applyResolvedManualJudge(state, channel, judge, atSeconds, emit, longNoteMode !== undefined);
    if (judge.kind !== 'BAD' || isJudgingClosed(state)) return;
  }
  pressMineBefore(Number.POSITIVE_INFINITY);
}

/**
 * Whether a `#CONDITIONAL` block ahead can bring a note of the same kind into play at the place of the note at `index`:
 * long notes come before the taps of their instant, and of one kind the undecided one is waited for.
 */
function awaitsNoteBeside(state: JudgeCoreState, index: number): boolean {
  if (state.config.conditional === undefined) return false;
  const { scorableNotes } = state.config;
  const beside = scorableNotes[index]!;
  const timeUs = toJudgeUs(beside.seconds);
  for (let next = index + 1; next < scorableNotes.length; next += 1) {
    const note = scorableNotes[next]!;
    if (toJudgeUs(note.seconds) !== timeUs) return false;
    if (note.channel !== beside.channel || note.zone !== undefined) continue;
    if (isLongPlayableNote(note) === isLongPlayableNote(beside) && awaitsBranch(state, note)) return true;
  }
  return false;
}

/** The lane a note-less press charges an empty POOR on, and how late (ms, < 0 early) the press is for its nearest note. */
export interface EmptyPoorPress {
  readonly channel: string;
  readonly signedDeltaMs: number;
  /**
   * The note it is about, whose sound it plays. A ruleset that charges a note one miss at most (`oneMissPerNote`)
   * charges it to the note.
   */
  readonly note: TimedPlayableNote;
}

/**
 * The first pressed lane with a note near enough for a note-less press to charge an empty POOR, if any. The reach is the
 * ruleset's own miss (`ms`) window, which is not symmetric: LR2's is early-only, beatoraja's reaches 500 ms early and
 * 150 ms late. Both neighbours of the press are tested, since the late side matters where the ruleset has one, and the
 * nearer one in reach times the press (the earlier note on a tie), as beatoraja picks its note (`JudgeManager.java`
 * L384-L418). LR2 and plugout look at the lane's next unjudged note alone (`emptyPoorOnNextNoteOnly`). The notes are
 * those in play at the press: a `#CONDITIONAL` block ahead has its `#DEFAULT` notes on the lane until then.
 */
function findEmptyPoorPress(
  state: JudgeCoreState,
  channels: ReadonlySet<string>,
  nowSec: number,
): EmptyPoorPress | undefined {
  const { oneMissPerNote, emptyPoorOnNextNoteOnly } = state.config.ruleset;
  if (oneMissPerNote === true) return findUnchargedPoorPress(state, channels, nowSec);
  for (const channel of channels) {
    const notes = state.emptyPoorNotesByChannel.get(channel);
    const missWindow = judgeWindowsFor(state.config, channel, nowSec).ms;
    if (notes === undefined || missWindow === undefined) continue;
    let index = lowerBoundByJudgeUs(notes, nowSec);
    const neighbours = [notes[index]];
    if (emptyPoorOnNextNoteOnly === true) {
      while (notes[index]?.judged === true) index += 1;
      neighbours[0] = notes[index];
    } else neighbours.unshift(notes[index - 1]);
    let nearest: { note: TimedPlayableNote; dmUs: number } | undefined;
    for (const note of neighbours) {
      if (note === undefined) continue;
      const dmUs = judgeDeltaUs(note.seconds, nowSec);
      if (dmUs < missWindow[0] || dmUs > missWindow[1]) continue;
      if (nearest === undefined || Math.abs(dmUs) < Math.abs(nearest.dmUs)) nearest = { note, dmUs };
    }
    if (nearest !== undefined) return { channel, signedDeltaMs: -nearest.dmUs / 1000, note: nearest.note };
  }
  return undefined;
}

/**
 * {@link findEmptyPoorPress} under a ruleset that charges a note one miss at most (`oneMissPerNote`): the note nearest to
 * the press in the miss window (the earlier one on a tie), of those not judged yet that have drawn no miss, as
 * beatoraja's `MissCondition.ONE` picks it.
 */
function findUnchargedPoorPress(
  { config }: JudgeCoreState,
  channels: ReadonlySet<string>,
  nowSec: number,
): EmptyPoorPress | undefined {
  const { scorableNotes } = config;
  let nearest: { note: TimedPlayableNote; dmUs: number } | undefined;
  for (const channel of channels) {
    const missWindow = judgeWindowsFor(config, channel, nowSec).ms;
    if (!missWindow) continue;
    for (
      let index = scanStartIndex(scorableNotes, nowSec, -missWindow[0] / 1e6);
      index < scorableNotes.length;
      index += 1
    ) {
      const note = scorableNotes[index]!;
      const dmUs = judgeDeltaUs(note.seconds, nowSec);
      if (dmUs > missWindow[1]) break;
      if (dmUs < missWindow[0] || note.channel !== channel) continue;
      if (note.judged || note.missDeltaMs !== undefined || note.zone !== undefined) continue;
      const closer = nearest === undefined ? -1 : Math.abs(dmUs) - Math.abs(nearest.dmUs);
      if (closer < 0 || (closer === 0 && dmUs < nearest!.dmUs)) nearest = { note, dmUs };
    }
  }
  return nearest && { channel: nearest.note.channel, signedDeltaMs: -nearest.dmUs / 1000, note: nearest.note };
}

/**
 * What the replay records of a press on `channels` when a `#CONDITIONAL` block is so near that the notes after it could
 * matter: the first note ahead on each of its lanes, and the first one not judged yet. The replay's notes are those of
 * the branches taken, so re-judging it could not tell what was on the lanes at the press.
 */
function readUndecidedPress(
  state: JudgeCoreState,
  channels: ReadonlySet<string>,
  nowSec: number,
): UndecidedPressFacts | undefined {
  const { config } = state;
  const next = nextConditionalSeconds(config.conditional, state.conditionalCursor);
  // Notes are judged on the chart's time, whatever tempo it plays at.
  if (next === undefined || judgeDeltaUs(next, nowSec) > EMPTY_POOR_REACH_US) return undefined;
  const judgeSec = toJudgeClock(config, nowSec);
  const noteSeconds = new Map<string, number>();
  const unjudgedSeconds = new Map<string, number>();
  for (const channel of channels) {
    const notes = state.emptyPoorNotesByChannel.get(channel) ?? [];
    let index = lowerBoundByJudgeUs(notes, judgeSec);
    const ahead = notes[index];
    if (ahead === undefined) continue;
    noteSeconds.set(channel, ahead.seconds);
    while (notes[index]?.judged === true) index += 1;
    const unjudged = notes[index];
    if (unjudged === undefined || unjudged === ahead) continue;
    if (judgeDeltaUs(unjudged.seconds, judgeSec) <= EMPTY_POOR_REACH_US) unjudgedSeconds.set(channel, unjudged.seconds);
  }
  return { noteSeconds, unjudgedSeconds };
}

/** The note a press on `channels` at chart second `nowSec` would resolve against, if any. Reads the state only. */
export function findPressNote(
  state: JudgeCoreState,
  channels: ReadonlySet<string>,
  nowSec: number,
): TimedPlayableNote | undefined {
  return selectPressCandidate(state, toJudgeClock(state.config, nowSec), channels)?.note;
}

/** Whether a press on `channels` at chart second `nowSec` has a note in reach to judge. Reads the state only. */
export function hasPressCandidate(state: JudgeCoreState, channels: ReadonlySet<string>, nowSec: number): boolean {
  return findPressNote(state, channels, nowSec) !== undefined;
}

const NO_CHANNELS: readonly string[] = [];

/** A press as its driver hands it over. */
export interface LanePressInput {
  /** The lanes pressed. */
  readonly channels: ReadonlySet<string>;
  /**
   * The lanes the replay records: the keys' own lanes, which differ from the lanes judged only when ANY KEY routed the
   * press.
   */
  readonly recordedChannels: ReadonlySet<string>;
  /** The keys the lanes are held by (the source's key, when there is one). */
  readonly tokens: readonly string[];
  readonly nowMs: number;
  readonly nowSec: number;
  /**
   * The physical input the press came from (`input-source.ts`): a scratch long note remembers the source that hit its
   * head.
   */
  readonly source?: InputSource;
  /** The way a scratch press turned the turntable, for display. */
  readonly spin?: ScratchSpin;
  /** The physical input the replay records. */
  readonly code?: string;
  /** The press waited for a `#CONDITIONAL` block: it is recorded, and its lane sounded, already. */
  readonly waited?: WaitedPress;
}

/** What happened with a press before the `#CONDITIONAL` block it waited for. */
export interface WaitedPress {
  /** The note its lane sounded. */
  readonly sounded: TimedPlayableNote | undefined;
  /** The empty POOR it charges when the branch taken has no note for it ({@link findEmptyPoorPress}). */
  readonly emptyPoor: EmptyPoorPress | undefined;
}

/** Records a press before any judging, so the replay stays a raw input log. */
export function recordLanePress(state: JudgeCoreState, input: LanePressInput, emit: JudgeCoreEffectSink): void {
  const undecided = readUndecidedPress(state, input.recordedChannels, input.nowSec);
  emit({
    kind: 'record-input',
    action: 'down',
    seconds: input.nowSec,
    source: input.source,
    channels: input.recordedChannels,
    ...(input.spin !== undefined ? { spin: input.spin } : {}),
    ...(input.code !== undefined ? { code: input.code } : {}),
    ...(undecided !== undefined ? { undecided } : {}),
  });
}

/** A press on `input.channels`. */
export function handleLanePress(state: JudgeCoreState, input: LanePressInput, emit: JudgeCoreEffectSink): void {
  const { config } = state;
  const { channels, nowSec, source, waited } = input;
  if (waited === undefined) recordLanePress(state, input, emit);

  for (const channel of channels) {
    emit({ kind: 'ui', command: { kind: 'flash-lane', channel } });
  }

  // Record the press before settling any crossings: a mine at this instant finds the lane held.
  for (const channel of channels) {
    recordLaneDown(laneHoldHistory(state, channel), input.tokens, toJudgeUs(nowSec));
  }
  processLandminePassage(state, nowSec, emit);
  // A key going down on a lane with a passing Hell Charge note makes it gain.
  for (const channel of channels) {
    setHCNGaining(state, channel, toJudgeUs(nowSec), emit);
  }

  // Past an LR2 negative-BPM reversal the press is judged on the mirrored clock (#134; see `toJudgeClock`): note
  // selection, timing deltas, windows, the lane keysound and the empty-POOR reach all read `judgeSec`, while the
  // judgments, logs, gauge history and UI cues keep the true `nowSec`.
  takeLanePress(
    state,
    {
      channels,
      absorbedChannels: undefined,
      judgeSec: toJudgeClock(config, nowSec),
      nowSec,
      source,
      ...(waited !== undefined ? { waited } : {}),
    },
    emit,
  );
}

/** Gives a press to the mines and potions of its lanes, where one can take it, then to the notes of the other lanes. */
function takeLanePress(state: JudgeCoreState, press: LanePress, emit: JudgeCoreEffectSink): void {
  if (!mayPressLandmines(state.config.ruleset)) {
    judgeLanePress(state, press, emit);
    return;
  }
  // A mine takes the press or leaves it to a note, so what is ahead on the lane has to be decided first.
  if (isLaneWaiting(state, press.channels)) {
    waitBehindLane(state, press, emit, takeLanePress);
    return;
  }
  const landmines = pressLandmines(state, press.channels, press.nowSec, emit);
  if (landmines.undecided === true) waitForBranch(state, press, emit, takeLanePress);
  else judgeLanePress(state, { ...press, absorbedChannels: landmines.absorbed }, emit);
}

/** What a press is judged by, once its lanes are down and the mines are settled. */
interface LanePress {
  readonly channels: ReadonlySet<string>;
  /** The lanes whose press a mine or potion took. */
  readonly absorbedChannels: ReadonlySet<string> | undefined;
  readonly judgeSec: number;
  readonly nowSec: number;
  readonly source: InputSource | undefined;
  /** The press is also part of a long note's sustain on another of its lanes. */
  readonly pressesLongNote?: boolean;
  /** The press waited for a `#CONDITIONAL` block, and what its lane sounded when it happened. */
  readonly waited?: WaitedPress;
  /** The judged FREE ZONE a press that waited fell in, which may have ended since. */
  readonly zone?: JudgedZoneState;
}

/** The judged FREE ZONE a press on `channels` falls in, unless the zone left with its `#CONDITIONAL` branch. */
function findPressedZone(
  state: JudgeCoreState,
  press: LanePress,
  channels: ReadonlySet<string>,
): JudgedZoneState | undefined {
  if (state.judgedZones === undefined) return undefined;
  const { zone, judgeSec } = press;
  if (zone !== undefined && zone.note.conditionalHidden !== true && channels.has(zone.note.channel)) return zone;
  return findOpenJudgedZone(state, channels, judgeSec);
}

/** Judges a press on the long notes and notes of its lanes, or leaves it waiting for a `#CONDITIONAL` block. */
function judgeLanePress(state: JudgeCoreState, press: LanePress, emit: JudgeCoreEffectSink): void {
  const { channels: candidateChannels, absorbedChannels, judgeSec, nowSec, source } = press;
  if (isLaneWaiting(state, candidateChannels)) {
    waitBehindLane(state, press, emit, judgeLanePress);
    return;
  }
  // A press on a lane whose long note is still unresolved is part of that long note: it judges no other note there.
  let pressesLongNote = press.pressesLongNote === true;
  // Lanes whose long note was let go and is waiting out the ruleset's release margin: pressing again resumes the hold,
  // so the press judges nothing else on them (beatoraja's re-press, `releasetime` reset).
  // Allocated only on a re-press: most presses hold no long note.
  let resumedChannels: Set<string> | undefined;
  for (const channel of candidateChannels) {
    if (!state.activeLongNotes.has(channel)) {
      continue;
    }
    if (state.longHoldReleaseSeconds.delete(channel)) {
      state.longNoteSettleMs.delete(channel);
      (resumedChannels ??= new Set<string>()).add(channel);
    }
    pressesLongNote = true;
  }
  // A lane whose long note is held is pressed again by another key bound to it: its current note is the long note, so
  // the press never judges another note there; the ruleset says what it does instead.
  const heldLongNoteChannels = pressesLongNote
    ? [...candidateChannels].filter(
        (channel) => state.activeLongNotes.has(channel) && resumedChannels?.has(channel) !== true,
      )
    : NO_CHANNELS;
  for (const channel of heldLongNoteChannels) {
    const hold = state.activeLongNotes.get(channel)!;
    if (hold.backSpinScratch === true && endsBackSpinScratch(hold.headSource, source)) {
      judgeBackSpinScratchTail(state, channel, judgeSec, nowSec, emit);
    } else {
      applyPressDuringLongNote(state, channel, judgeSec, nowSec, emit);
    }
  }
  const judgedChannels =
    resumedChannels === undefined && heldLongNoteChannels.length === 0 && absorbedChannels === undefined
      ? candidateChannels
      : new Set(
          [...candidateChannels].filter(
            (channel) =>
              resumedChannels?.has(channel) !== true &&
              !heldLongNoteChannels.includes(channel) &&
              absorbedChannels?.has(channel) !== true,
          ),
        );
  if (judgedChannels.size === 0) {
    return;
  }
  const selected = selectPressCandidate(state, judgeSec, judgedChannels);
  // A judged FREE ZONE: a press inside it marks it pressed, an inner note it hits goes to the zone, and it charges no
  // empty POOR and no BAD on a tap outside the zone's inner notes (`resolveZonePress`).
  const open = findPressedZone(state, press, judgedChannels);
  if (open !== undefined) open.pressed = true;
  if (waitsForBranch(state, judgeSec, judgedChannels, selected)) {
    waitForBranch(state, { ...press, channels: judgedChannels, pressesLongNote }, emit);
    return;
  }
  let zonePress: 'inner' | 'silent' | 'judge' = 'judge';
  if (state.judgedZones !== undefined) {
    zonePress = resolveZonePress(
      open !== undefined,
      selected === undefined
        ? 'none'
        : selected.zone !== undefined
          ? 'inner'
          : isLongPlayableNote(selected.note)
            ? 'long'
            : 'tap',
      selected?.selection.judge,
    );
    if (zonePress === 'inner') {
      hitZoneInnerNote(selected!.zone!, selected!.note, selected!.selection.judge, nowSec, emit, press.waited);
      return;
    }
  }

  if (!selected || zonePress === 'silent') {
    if (pressesLongNote) {
      // The press is part of a long note's sustain, not a phantom press.
      return;
    }
    // Without a note in the ruleset's miss window, or inside a judged FREE ZONE, the press is harmless: only the lane
    // keysound plays.
    const { waited } = press;
    const emptyPoor =
      zonePress === 'silent'
        ? undefined
        : waited === undefined
          ? findEmptyPoorPress(state, judgedChannels, judgeSec)
          : waited.emptyPoor;
    if (waited === undefined) playLaneSound(state, judgedChannels, judgeSec, nowSec, emit, emptyPoor?.note);
    if (emptyPoor !== undefined && judgedChannels.has(emptyPoor.channel)) {
      chargeEmptyPoor(state, emptyPoor, nowSec, emit);
    }
    return;
  }
  judgeSelectedPress(state, selected, press, emit);
  settleLandminesBehind(state, selected.note.channel, nowSec, emit);
}

/** Leaves `press` waiting behind an earlier input of its lanes: they are judged in the order they happened. */
function waitBehindLane(
  state: JudgeCoreState,
  press: LanePress,
  emit: JudgeCoreEffectSink,
  resume: typeof judgeLanePress,
): void {
  // Its judged FREE ZONE may end first, so it is pressed now.
  const zone = findPressedZone(state, press, press.channels);
  if (zone !== undefined && !state.activeLongNotes.has(zone.note.channel)) zone.pressed = true;
  waitForBranch(state, press, emit, resume);
}

/** Whether an input on one of `channels` is waiting for a `#CONDITIONAL` block. */
function isLaneWaiting(state: JudgeCoreState, channels: ReadonlySet<string>): boolean {
  for (const waiting of state.waitingInputs) {
    // An ANY KEY press is on no lane until it is routed.
    if (waiting.keys !== undefined) continue;
    for (const channel of channels) if (waiting.channels.has(channel)) return true;
  }
  return false;
}

/**
 * Leaves `press` waiting for the next `#CONDITIONAL` block, to go on with `resume` then. Its lane sounds as it happens,
 * as for any press.
 */
function waitForBranch(
  state: JudgeCoreState,
  press: LanePress,
  emit: JudgeCoreEffectSink,
  resume: typeof judgeLanePress = judgeLanePress,
): void {
  // The driver may reuse the set it handed over.
  const channels = new Set(press.channels);
  const waited = press.waited ?? startWaiting(state, channels, press, emit);
  const zone = findPressedZone(state, press, channels);
  waitToJudge(state, press.nowSec, {
    channels,
    judge: (sink) => {
      for (const channel of channels) state.heldChannels.add(channel);
      resume(state, { ...press, channels, waited, ...(zone !== undefined ? { zone } : {}) }, sink);
    },
  });
}

/**
 * What a press that starts to wait for a `#CONDITIONAL` block does at once: it is recorded as waiting and sounds
 * `channels`. Whether it is near a note is read now, with the notes the player saw.
 */
export function startWaiting(
  state: JudgeCoreState,
  channels: ReadonlySet<string>,
  { judgeSec, nowSec }: Pick<LanePress, 'judgeSec' | 'nowSec'>,
  emit: JudgeCoreEffectSink,
  ownChannels: ReadonlySet<string> = channels,
): WaitedPress {
  emit({ kind: 'record-wait' });
  const emptyPoor = findEmptyPoorPress(state, ownChannels, judgeSec);
  const reached = findLikelyNote(state, channels, judgeSec);
  return { sounded: playLaneSound(state, channels, judgeSec, nowSec, emit, reached ?? emptyPoor?.note), emptyPoor };
}

/** The note a press that waits may yet hit: one the block can still bring in, or else one in play. */
function findLikelyNote(
  state: JudgeCoreState,
  channels: ReadonlySet<string>,
  judgeSec: number,
): TimedPlayableNote | undefined {
  const { note, zone } =
    selectPressCandidate(state, judgeSec, channels, true) ?? selectPressCandidate(state, judgeSec, channels) ?? {};
  // Two branches can have an inner note of a judged FREE ZONE at one place: the one in play may be about to leave.
  const twin = zone?.inner.find(
    (inner) => inner.channel === note?.channel && inner.seconds === note?.seconds && awaitsBranch(state, inner),
  );
  return twin ?? note;
}

/**
 * Plays the lane keysound of a press that judges no note, and returns the note it is the sound of: `about`, the note an
 * empty POOR is about, as LR2 (OpenLR2 `ProcSinglenote`, `LR2f.cpp:7524-7527`) and beatoraja play it, or else the lane's
 * own sound ({@link findLaneSoundCandidate}). plugout's lane has a sound of its own for both. The notes of a
 * `#CONDITIONAL` branch not in play are not on the lane.
 */
function playLaneSound(
  state: JudgeCoreState,
  judgedChannels: ReadonlySet<string>,
  judgeSec: number,
  nowSec: number,
  emit: JudgeCoreEffectSink,
  about: TimedPlayableNote | undefined,
): TimedPlayableNote | undefined {
  const { config } = state;
  let channels = judgedChannels;
  for (const channel of judgedChannels) {
    if (about?.channel === channel || !isSilencedByLandmine(state, channel, nowSec)) continue;
    if (channels === judgedChannels) channels = new Set(judgedChannels);
    (channels as Set<string>).delete(channel);
  }
  const fallback =
    state.plugoutLaneSounds !== undefined
      ? resolvePlugoutLaneSound(state, channels, judgeSec)
      : (about ??
        findLaneSoundCandidate(
          config.laneSoundNotes,
          channels,
          judgeSec,
          maxJudgeEarlyReachSeconds(config, judgeSec),
          (note) => note.conditionalHidden !== true,
        ));
  if (fallback) {
    for (const event of fallback.soundEvents ?? [fallback.event])
      emit({ kind: 'sound', source: 'lane-fallback', event, seconds: nowSec, channel: fallback.channel });
    // plugout plays the chain after any press that sounds the note, an empty one included (0x43bcd0).
    if (fallback.chainSounds)
      emit({ kind: 'chain-sounds', sounds: fallback.chainSounds, seconds: nowSec, channel: fallback.channel });
  }
  return fallback;
}

/** A press that resolves against `selected`: plays its keysound and judges it, starting a long note's hold on its head. */
function judgeSelectedPress(
  state: JudgeCoreState,
  selected: PressCandidate,
  press: LanePress,
  emit: JudgeCoreEffectSink,
): void {
  const { judgeSec, nowSec, source } = press;
  const { config } = state;
  const { ruleset } = config;
  const candidate = selected.note;
  // Under `oneMissPerNote` a BAD is charged to its note, which stays on the lane.
  const keepsNote = ruleset.oneMissPerNote === true && selected.selection.judge === GAUGE_JUDGE_BAD;
  if (!keepsNote && !markScorableJudged(state, candidate)) {
    return;
  }
  const channel = candidate.channel;
  const signedDeltaMs = judgeDeltaMs(candidate.seconds, judgeSec);
  if (keepsNote) {
    candidate.missDeltaMs = signedDeltaMs;
    candidate.missIsBad = true;
  } else {
    delete candidate.missDeltaMs;
    delete candidate.missIsBad;
  }
  // A press that waited for its branch flashed its lane when it happened, and may have sounded the note.
  if (press.waited === undefined) emit({ kind: 'ui', command: { kind: 'flash-lane', channel } });
  if (press.waited?.sounded !== candidate) {
    for (const event of candidate.soundEvents ?? [candidate.event])
      emit({ kind: 'sound', source: 'manual-note', event, seconds: nowSec, channel });
    if (candidate.chainSounds) emit({ kind: 'chain-sounds', sounds: candidate.chainSounds, seconds: nowSec, channel });
  }
  if (keepsNote) {
    const bad = resolveManualTimedJudge(signedDeltaMs, judgeWindowsFor(config, channel, judgeSec));
    applyResolvedManualJudge(state, channel, bad, nowSec, emit, isLongPlayableNote(candidate), true);
    return;
  }
  notePlugoutLaneJudged(state, channel, candidate);
  const endSeconds = candidate.endSeconds;
  if (typeof endSeconds === 'number' && Number.isFinite(endSeconds) && endSeconds > candidate.seconds) {
    const longNoteMode = resolvePlayableLongNoteMode(candidate);
    emit({
      kind: 'long-note',
      seconds: nowSec,
      channel,
      state: 'start',
      mode: longNoteMode === 2 || longNoteMode === 3 ? longNoteMode : 1,
      event: candidate.event,
      endSeconds,
    });
    candidate.visibleUntilBeat = candidate.endBeat;
    // Light the renderer's LN-hold timer on the head; the matching `release-lane` comes when the note resolves.
    if (longNoteMode !== undefined) {
      emit({
        kind: 'ui',
        command: { kind: 'hold-lane-until-beat', channel, beat: candidate.endBeat ?? candidate.beat },
      });
      emit({
        kind: 'ui',
        command: { kind: 'long-note-start', channel, beat: candidate.beat, mode: toUILongNoteMode(longNoteMode) },
      });
    }
    const headJudge = resolveManualTimedJudge(signedDeltaMs, judgeWindowsFor(config, channel, judgeSec));
    if (longNoteMode !== undefined && isChargeLongNoteMode(longNoteMode)) {
      // Charge modes score the head right here — it is a judgment of its own, not half of a deferred one.
      applyResolvedManualJudge(state, channel, headJudge, nowSec, emit, true);
      startHCNPassing(state, candidate, toJudgeUs(nowSec), emit);
      if (ruleset.headBadSkipsTail && (headJudge.kind === 'BAD' || headJudge.kind === 'POOR')) {
        // That-Which-Must-Not-Be-Named: a broken charge-note head cancels the tail; the note is finished with a single judgment.
        state.activeLongNotes.delete(channel);
        state.longNoteSettleMs.delete(channel);
        emit({ kind: 'ui', command: { kind: 'long-note-end', channel, outcome: 'dropped' } });
        emit({ kind: 'ui', command: { kind: 'release-lane', channel } });
        if (ruleset.multiBad) applyLR2RejudgeChain(state, judgeSec, candidate, selected.selection.judge, nowSec, emit);
        return;
      }
      state.activeLongNotes.set(channel, {
        endSeconds,
        note: candidate,
        mode: longNoteMode === 3 ? 3 : 2,
        headJudge,
        headScored: true,
        audioStopped: false,
        ...(ruleset.heldChargeTail === undefined && isBackSpinScratch(longNoteMode, config.scratchChannels.has(channel))
          ? { backSpinScratch: true as const, ...(source !== undefined ? { headSource: source } : {}) }
          : {}),
      });
      state.longNoteSettleMs.delete(channel);
      state.longHoldReleaseSeconds.delete(channel);
      if (ruleset.multiBad) applyLR2RejudgeChain(state, judgeSec, candidate, selected.selection.judge, nowSec, emit);
      return;
    }
    if (isSingleJudgmentLongNoteMode(longNoteMode)) {
      // An HLN is held and judged as an LN, and its gauge ticks from the head on as an HCN's do.
      startHCNPassing(state, candidate, toJudgeUs(nowSec), emit);
      state.activeLongNotes.set(channel, {
        endSeconds,
        note: candidate,
        mode: 1,
        ...(longNoteMode === 4 ? { freeRelease: true as const } : {}),
        headJudge,
        headScored: false,
        audioStopped: false,
        // beatoraja: a scratch LN remembers the key that hit its head, and only that key's release lets it go.
        ...(ruleset.scratchHoldsBySource && source !== undefined && config.scratchChannels.has(channel)
          ? { headSource: source }
          : {}),
      });
      state.longNoteSettleMs.delete(channel);
      state.longHoldReleaseSeconds.delete(channel);
      if (ruleset.multiBad) applyLR2RejudgeChain(state, judgeSec, candidate, selected.selection.judge, nowSec, emit);
      return;
    }
    state.activeLongNotes.delete(channel);
    state.longNoteSettleMs.delete(channel);
    if (ruleset.multiBad) applyLR2RejudgeChain(state, judgeSec, candidate, selected.selection.judge, nowSec, emit);
    return;
  }
  state.activeLongNotes.delete(channel);
  state.longNoteSettleMs.delete(channel);

  applyResolvedManualJudge(
    state,
    channel,
    resolveManualTimedJudge(signedDeltaMs, judgeWindowsFor(config, channel, judgeSec)),
    nowSec,
    emit,
  );
  if (ruleset.multiBad) applyLR2RejudgeChain(state, judgeSec, candidate, selected.selection.judge, nowSec, emit);
}

/**
 * A back-spin scratch's tail, judged on the press that spun the turntable the other way (beatoraja's "BSS終端処理"): the
 * press's timing against the tail's long-scratch-end windows, POOR outside them. It settles at once — no release
 * margin — and plays the tail's keysound like a released charge tail.
 */
function judgeBackSpinScratchTail(
  state: JudgeCoreState,
  channel: string,
  judgeSec: number,
  nowSec: number,
  emit: JudgeCoreEffectSink,
): void {
  const hold = state.activeLongNotes.get(channel)!;
  emit({
    kind: 'long-note',
    seconds: nowSec,
    channel,
    state: 'complete',
    mode: hold.mode,
    event: hold.note.event,
    endSeconds: hold.endSeconds,
  });
  const tail = resolveManualTimedJudge(
    judgeDeltaMs(hold.endSeconds, judgeSec),
    judgeWindowsFor(state.config, channel, judgeSec, true),
  );
  // The tail resolves on this press as a charge tail does on its release.
  state.longHoldReleaseSeconds.set(channel, nowSec);
  finalizeActiveLongNote(state, channel, tail, nowSec, emit);
}

/**
 * A press on a lane whose long note is held, by the ruleset's {@link PressDuringLongNoteRule}: LR2 judges the LN's head
 * again when the press is within its BAD window and charges an empty POOR otherwise, and plays the LN's sound either way
 * (OpenLR2 `ProcLongnote`); beatoraja and That-Which-Must-Not-Be-Named ignore it.
 */
function applyPressDuringLongNote(
  state: JudgeCoreState,
  channel: string,
  judgeSec: number,
  nowSec: number,
  emit: JudgeCoreEffectSink,
): void {
  const { config } = state;
  if (config.ruleset.pressDuringLongNote === 'ignore') {
    return;
  }
  const hold = state.activeLongNotes.get(channel)!;
  const { note } = hold;
  for (const event of note.soundEvents ?? [note.event])
    emit({ kind: 'sound', source: 'lane-fallback', event, seconds: nowSec, channel });
  const dmUs = judgeDeltaUs(note.seconds, judgeSec);
  if (hold.mode === 1 && !hold.headScored) {
    const judge = classifyRulesetJudge(dmUs, judgeWindowsFor(config, channel, judgeSec));
    if (judge !== RULESET_JUDGE_NONE) {
      hold.headJudge = { kind: RULESET_JUDGE_KINDS[judge], signedDeltaMs: -dmUs / 1000 };
      return;
    }
  }
  chargeEmptyPoor(state, { channel, signedDeltaMs: -dmUs / 1000, note }, nowSec, emit);
}

/**
 * Empty POOR (空POOR): a phantom press near a note but outside every judgable window. It costs gauge and fires the POOR
 * cue of the lane pressed without consuming the note, so it never reaches EX-SCORE. Repeatable per note (as LR2 and
 * beatoraja's `MissCondition.ALWAYS`), or charged to the note once where the ruleset says so (`oneMissPerNote`). Whether
 * it breaks the combo is the ruleset's call.
 */
function chargeEmptyPoor(
  state: JudgeCoreState,
  press: EmptyPoorPress,
  nowSec: number,
  emit: JudgeCoreEffectSink,
): void {
  const { ruleset } = state.config;
  const { note } = press;
  if (ruleset.oneMissPerNote === true) {
    // The press may have waited for a `#CONDITIONAL` block, and an earlier one taken the note or drawn its miss since.
    if (note.missDeltaMs !== undefined || (note.judged && note.conditionalHidden !== true)) return;
    note.missDeltaMs = press.signedDeltaMs;
  }
  if (isJudgingClosed(state)) {
    return;
  }
  state.summary.emptyPoor += 1;
  applyGaugeJudge(state, nowSec, 'EMPTY_POOR', emit, 'empty-poor');
  if (ruleset.comboBreaksOnEmptyPoor) {
    // The score tracker keeps the combo the max combo is measured on, so it breaks too.
    breakTrackedCombo(state.scoreTracker);
    setCombo(state, nowSec, 0, 'judge', emit, 'POOR');
  }
  emit({ kind: 'record-empty-poor' });
  emit({ kind: 'poor-bga', action: 'trigger', seconds: nowSec });
  if (!state.config.omitTraceEffects) {
    emit({
      kind: 'trace',
      name: 'judge',
      seconds: nowSec,
      fields: [
        ['result', 'EMPTY_POOR'],
        ['reason', 'empty-poor'],
      ],
    });
  }
  // The UI maps this back to the LR2 `'poor'` skin slot (NOWJUDGE 0/1 share one kind in our model).
  emit({
    kind: 'judge-combo',
    judge: 'POOR',
    combo: state.combo,
    channel: press.channel,
    poor: 'empty',
    emptyPoorDeltaMs: press.signedDeltaMs,
  });
}

/** A release of `input.channels`; `recordedChannels` are the lanes the replay records (see {@link handleLanePress}). */
export function handleLaneRelease(
  state: JudgeCoreState,
  input: Extract<JudgeCoreInput, { kind: 'release' }>,
  emit: JudgeCoreEffectSink,
  recordedChannels: ReadonlySet<string> = input.channels,
): void {
  if (recordedChannels.size > 0) {
    emit({
      kind: 'record-input',
      action: 'up',
      seconds: input.nowSec,
      source: input.source,
      channels: recordedChannels,
      ...(input.inferred === true ? { inferred: true } : {}),
      ...(input.code !== undefined ? { code: input.code } : {}),
    });
  }
  let settleNow = false;
  for (const channel of input.channels) {
    const history = laneHoldHistory(state, channel);
    recordLaneUp(history, input.tokens, toJudgeUs(input.nowSec));
    setHCNGaining(state, channel, toJudgeUs(input.nowSec), emit);
    const hold = state.activeLongNotes.get(channel);
    const { ruleset, scratchChannels } = state.config;
    const scratch = scratchChannels.has(channel);
    if (
      keepsScratchHold(hold, input.source) ||
      keepsScratchLaneDown(ruleset.scratchHoldsBySource, scratch, history.activeTokens)
    ) {
      continue;
    }
    state.heldChannels.delete(channel);
    // The lane still shows as pressed while another source holds a scratch, whatever the release does to its long note.
    if (input.inferred !== true && !(scratch && history.activeTokens.size > 0)) {
      emit({ kind: 'ui', command: { kind: 'release-lane', channel } });
    }
    if (hold !== undefined) {
      settleNow = releaseLongNote(state, channel, hold, input) || settleNow;
    } else if (state.waitingInputs.length > 0) {
      waitToRelease(state, channel, input);
    }
  }
  // What fell due before the release has settled (`settleBeforeInput`): only the released long notes are left.
  if (settleNow) {
    advanceJudgeState(state, input.nowSec, input.nowMs, emit);
  }
}

/**
 * beatoraja: a scratch LN is let go only by the key that hit its head; another key's release is ignored, and the lane
 * stays held.
 */
function keepsScratchHold(hold: ActiveLongNoteState | undefined, source: InputSource | undefined): boolean {
  return (
    hold !== undefined &&
    hold.mode === 1 &&
    hold.headSource !== undefined &&
    !releasesScratchHold(hold.headSource, source)
  );
}

/** Lets go of the long note `channel` holds. Returns whether the release settles it at once. */
function releaseLongNote(
  state: JudgeCoreState,
  channel: string,
  hold: ActiveLongNoteState,
  input: Extract<JudgeCoreInput, { kind: 'release' }>,
): boolean {
  if (hold.backSpinScratch === true) {
    // A back-spin scratch is not settled by a release, except, under beatoraja, a release of the head's own source
    // that would judge POOR ("BSS途中離し"): its tail is then judged at once.
    if (!endsBackSpinScratchOnRelease(state, channel, hold, input)) return false;
    state.longHoldReleaseSeconds.set(channel, input.nowSec);
    state.longNoteSettleMs.set(channel, Number.NEGATIVE_INFINITY);
    return true;
  }
  notePlugoutLaneReleased(state, channel);
  state.longHoldReleaseSeconds.set(channel, input.nowSec);
  const marginMs = resolveLongNoteReleaseMarginMs(state, channel, input.nowSec);
  // A release settles its long note at once, unless the ruleset lets it wait, for a margin (beatoraja's
  // `longnoteMargin`) or for the tail, while the lane can be pressed again.
  state.longNoteSettleMs.set(channel, marginMs > 0 ? input.nowMs + marginMs : Number.NEGATIVE_INFINITY);
  if (marginMs > 0) {
    // The release was judged against this tail, though the judgment waits to be given. A `#CONDITIONAL` branch leaves the
    // tail there, as it does one that settled, also when the lane is pressed again: a replay holds one tail for the note.
    keepJudgedTail(state.config.conditional, hold.note);
  }
  return marginMs === 0;
}

/** A release on a lane whose press waits for a `#CONDITIONAL` block waits with it: the press may hit a long note. */
function waitToRelease(
  state: JudgeCoreState,
  channel: string,
  input: Extract<JudgeCoreInput, { kind: 'release' }>,
): void {
  const channels = new Set([channel]);
  if (!isLaneWaiting(state, channels)) return;
  // The driver may reuse the tokens and channels it handed over.
  const release = { ...input, channels, tokens: [...input.tokens] };
  waitToJudge(state, input.nowSec, {
    channels,
    judge: (sink) => {
      const hold = state.activeLongNotes.get(channel);
      if (keepsScratchHold(hold, release.source)) return;
      state.heldChannels.delete(channel);
      if (hold === undefined) return;
      if (release.inferred !== true) sink({ kind: 'ui', command: { kind: 'release-lane', channel } });
      if (releaseLongNote(state, channel, hold, release)) {
        advanceJudgeState(state, release.nowSec, release.nowMs, sink);
      }
    },
  });
}

/**
 * beatoraja's "BSS途中離し" (`JudgeManager` L494-L511): under a ruleset that keys scratch holds by source, releasing the
 * source that hit a back-spin scratch's head ends it when the release would judge POOR against the long-scratch-end
 * windows (too early for any of them). Any other release, and every release of a hold that plays the lenient
 * single-source rule (`hasScratchCounterpart`), is ignored.
 */
function endsBackSpinScratchOnRelease(
  state: JudgeCoreState,
  channel: string,
  hold: ActiveLongNoteState,
  input: Extract<JudgeCoreInput, { kind: 'release' }>,
): boolean {
  const { config } = state;
  if (!config.ruleset.scratchHoldsBySource || !hasScratchCounterpart(hold.headSource)) return false;
  if (!isSameInputSource(hold.headSource, input.source)) return false;
  const judgeSec = toJudgeClock(config, input.nowSec);
  const tail = resolveManualTimedJudge(
    judgeDeltaMs(hold.endSeconds, judgeSec),
    judgeWindowsFor(config, channel, judgeSec, true),
  );
  return tail.kind === 'POOR';
}

/**
 * How long (ms on the judge's clock) a long note released at `nowSec` waits before it settles: the ruleset's release
 * margin when the release would score an early BAD or worse before the tail (`JudgeManager` L509, L537), until the tail
 * for a better LN under `lnReleaseWaitsForTail` (`Infinity`) that has the lane to itself, 0 otherwise.
 */
function resolveLongNoteReleaseMarginMs(state: JudgeCoreState, channel: string, nowSec: number): number {
  const { config } = state;
  const hold = state.activeLongNotes.get(channel)!;
  const margins = config.ruleset.longNoteReleaseMarginUs;
  const marginUs = config.scratchChannels.has(channel) ? margins.scratch : margins.note;
  const judgeSec = toJudgeClock(config, nowSec);
  const waitsForTail = hold.mode === 1 && lnReleaseWaitsForTail(config, hold);
  const releaseDeltaMs = judgeDeltaMs(hold.endSeconds, judgeSec);
  if ((marginUs === 0 && !waitsForTail) || releaseDeltaMs >= 0 || hold.freeRelease === true) {
    return 0;
  }
  const endWindows = judgeWindowsFor(config, channel, judgeSec, true);
  const judge =
    hold.mode === 1
      ? resolveLongNoteEarlyReleaseJudge(config.ruleset, hold.headJudge, releaseDeltaMs, endWindows)
      : resolveManualTimedJudge(releaseDeltaMs, endWindows);
  // beatoraja waits only when the judgment is BAD or worse AND its timing is early (`judge >= 3 && dmtime > 0`); an
  // LN's timing is the head's when the head was further off than the release, so a late head settles at once.
  if (judge.signedDeltaMs >= 0) return 0;
  if (judge.kind === 'BAD' || judge.kind === 'POOR') return (marginUs / 1e6) * config.judgeMsPerChartSecond;
  return waitsForTail && !hasNoteInLongNote(state, channel, hold) ? Number.POSITIVE_INFINITY : 0;
}

/**
 * Whether a note stands on the lane after the head of `hold` and no later than its tail. beatoraja drops such notes, so
 * it has no rule for them. Here a release settles the long note at once, and the next press is free to hit the note.
 */
function hasNoteInLongNote(state: JudgeCoreState, channel: string, { note, endSeconds }: ActiveLongNoteState): boolean {
  const notes = state.emptyPoorNotesByChannel.get(channel) ?? [];
  const headUs = toJudgeUs(note.seconds);
  let index = lowerBoundBySeconds(notes, note.seconds);
  while (index < notes.length && toJudgeUs(notes[index]!.seconds) === headUs) index += 1;
  return index < notes.length && toJudgeUs(notes[index]!.seconds) <= toJudgeUs(endSeconds);
}

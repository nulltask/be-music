import { preferAnyKeyCandidate, type AnyKeyCandidate } from '../core/any-key.ts';
import {
  classifyRulesetJudge,
  ignoresLateLongNoteHeadBad,
  judgeWindowEarlyReachUs,
  judgeWindowLateReachUs,
  preferJudgeCandidate,
  RULESET_JUDGE_NONE,
  selectJudgeWindowSet,
  type GaugeJudgeIndex,
  type JudgeSelectionCandidate,
  type RulesetJudgeIndex,
} from '../ruleset/index.ts';
import type { ReplayInputEvent } from './format.ts';
import type { JudgeWindowSetUs, RulesetConfig, RulesetWindowTables } from './rulesets.ts';
import {
  blockAheadUs,
  firstNoteInReach,
  isAwaited,
  isInView,
  notesToBeMoved,
  SEES_EVERY_BRANCH,
  type SimLane,
  type SimNote,
  type SimView,
} from './simulate-lane.ts';
import { firstPendingSimZone } from './simulate-zone.ts';

/**
 * Which note a press of the replay simulator (`simulate.ts`) is judged against, and whether it waits for a
 * `#CONDITIONAL` block to decide that, as the engine's judge core picks it (`core/judge-core-press.ts`).
 */

// Judgment indices follow beatoraja: 0 PG / 1 GR / 2 GD / 3 BD / 4 missed POOR / 5 empty POOR.
export const JUDGE_PGREAT = 0;
export const JUDGE_GREAT = 1;
export const JUDGE_GOOD = 2;
export const JUDGE_BAD = 3;
export const JUDGE_MISS_POOR = 4;
export const JUDGE_EMPTY_POOR = 5;
/** Selection-time marker: no window matched. Never reaches the gauge. */
export const JUDGE_NONE = 6;

/**
 * A classification result: a {@link GaugeJudgeIndex} or {@link JUDGE_NONE}. Selection works in this wider space
 * because "no window matched" is a real outcome there; only scored judgments reach the gauge.
 */
export type JudgeClassification = GaugeJudgeIndex | typeof JUDGE_NONE;

export interface SelectionCandidate {
  lane: SimLane;
  note: SimNote;
  dmUs: number;
  /** 0..3 scoreable, 4 pending-in-MS-window, 5 judged-in-MS-window. */
  judge: GaugeJudgeIndex;
}

/** A press as the selection reads it: its own instant, the windows there, and the branches it sees. */
export interface PressReach extends SimView {
  readonly timeUs: number;
  readonly windows: RulesetWindowTables;
  /**
   * `true` when the replay says it waited for a `#CONDITIONAL` block, and it has yet to. A note whose place it saw
   * changes with the block then left with it: the replay does not tell the notes a branch's tempo only moved from those.
   * `false` when the replay says it did not wait, though a block was shortly ahead. `undefined` when it does not say:
   * under another ruleset than the play's, or once the press has waited.
   */
  readonly waits?: boolean | undefined;
}

export function classifyJudge(dmUs: number, set: JudgeWindowSetUs): JudgeClassification {
  const judge = classifyRulesetJudge(dmUs, set);
  return judge === RULESET_JUDGE_NONE ? JUDGE_NONE : judge;
}

/** The chart µs of the block that has yet to decide whether `note`, or the judged FREE ZONE it is in, is in play. */
function awaitedBlockUs(note: SimNote, view: SimView): number | undefined {
  return blockAheadUs(note, view) ?? (note.innerOf === undefined ? undefined : blockAheadUs(note.innerOf.note, view));
}

/** What a press at `dmUs` from `note` would score on it under the windows `set`, or that it reaches the miss window alone. */
function classifyCandidate(
  config: RulesetConfig,
  note: SimNote,
  dmUs: number,
  set: JudgeWindowSetUs,
): JudgeClassification {
  const inMissWindow = set.ms !== undefined && dmUs >= set.ms[0] && dmUs <= set.ms[1];
  if (note.judged) {
    const draws = config.oneMissPerNote !== true && config.emptyPoorOnNextNoteOnly !== true;
    return inMissWindow && draws ? JUDGE_EMPTY_POOR : JUDGE_NONE;
  }
  const scored = classifyJudge(dmUs, set);
  // A note that drew its one miss is taken within GOOD only.
  if (note.missCharged === true && scored > JUDGE_GOOD) return JUDGE_NONE;
  const judge = scored === JUDGE_NONE && inMissWindow ? JUDGE_MISS_POOR : scored;
  // LR2: long-note heads have no late BAD — the press falls through.
  return ignoresLateLongNoteHeadBad(config, judge, dmUs < 0, note.isLong ? (note.longStyle ?? 1) : undefined)
    ? JUDGE_NONE
    : judge;
}

/**
 * The note `press` is judged against on `lanes`, by the ruleset's own selection, or the one nearest to it in the miss
 * window when it reaches none. `awaited` looks among the notes a `#CONDITIONAL` block ahead can still bring into play
 * instead, of any branch.
 */
export function selectCandidate(
  config: RulesetConfig,
  lanes: readonly SimLane[],
  press: PressReach,
  awaited = false,
): SelectionCandidate | undefined {
  const { timeUs, windows } = press;
  const candidates: SelectionCandidate[] = [];
  for (const lane of lanes) {
    const set = selectJudgeWindowSet(windows, { scratch: lane.scratch });
    // Every window, not the BAD one alone: HELLJUDGE narrows BAD to less than GOOD.
    const scanLate = Math.min(-judgeWindowLateReachUs(set), set.ms?.[0] ?? 0);
    const scanEarly = Math.max(judgeWindowEarlyReachUs(set), set.ms?.[1] ?? 0);
    // The notes in play, and those a block ahead can still bring in.
    for (
      let notes: readonly SimNote[] | undefined = lane.notes;
      notes !== undefined;
      notes = awaited && notes === lane.notes ? lane.untaken?.notes : undefined
    ) {
      for (let index = firstNoteInReach(notes, timeUs, scanLate); index < notes.length; index += 1) {
        const note = notes[index]!;
        const dmUs = note.timeUs - timeUs;
        if (dmUs > scanEarly) break;
        if (note.holding || note.zone !== undefined) continue;
        if (awaited ? !isAwaited(note, press) : !isInView(note, press.viewUs)) continue;
        const judge = classifyCandidate(config, note, dmUs, set);
        if (judge !== JUDGE_NONE) candidates.push({ lane, note, dmUs, judge });
      }
    }
    if (lane.zones === undefined) continue;
    // The inner notes of the lane's judged FREE ZONEs, scoreable only: no empty POOR is measured against them.
    const zoneReachUs = judgeWindowEarlyReachUs(set);
    for (let index = firstPendingSimZone(lane); index < lane.zones.length; index += 1) {
      const zone = lane.zones[index]!;
      if (zone.startUs - timeUs > zoneReachUs) break;
      if (zone.note.judged) continue;
      for (const note of zone.inner) {
        const accepted = awaited ? awaitedBlockUs(note, press) !== undefined : isInView(note, press.viewUs);
        const judge = note.judged || !accepted ? JUDGE_NONE : classifyJudge(note.timeUs - timeUs, set);
        if (judge !== JUDGE_NONE) candidates.push({ lane, note, dmUs: note.timeUs - timeUs, judge });
      }
    }
  }
  if (candidates.length === 0) {
    return undefined;
  }
  if (candidates.length > 1) candidates.sort((left, right) => left.note.timeUs - right.note.timeUs);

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
    if (shouldSwitchCandidate(config, best, candidate, press)) {
      best = candidate;
    }
  }
  return best;
}

/**
 * Whether `press`, which would be judged against `selected`, waits for a `#CONDITIONAL` block still ahead, as the
 * engine's judge core decides it (`waitsForBranch`): the note it would take otherwise is one that block has yet to
 * bring into play.
 */
export function waitsForBranch(
  config: RulesetConfig,
  lanes: readonly SimLane[],
  press: PressReach,
  selected: SelectionCandidate | undefined,
): boolean {
  if (press.decidedUs === SEES_EVERY_BRANCH) return false;
  if (selected?.note.innerOf !== undefined && awaitedBlockUs(selected.note, press) !== undefined) return true;
  const awaited = selectCandidate(config, lanes, press, true);
  if (awaited === undefined || awaited.judge >= JUDGE_MISS_POOR) return false;
  if (selected === undefined || selected.judge >= JUDGE_MISS_POOR) return true;
  if (
    awaited.note.timeUs === selected.note.timeUs ||
    selected.note.missDeadlineUs < awaitedBlockUs(awaited.note, press)!
  )
    return false;
  return awaited.note.timeUs < selected.note.timeUs
    ? !shouldSwitchCandidate(config, awaited, selected, press)
    : shouldSwitchCandidate(config, selected, awaited, press);
}

function shouldSwitchCandidate(
  config: RulesetConfig,
  best: SelectionCandidate,
  candidate: SelectionCandidate,
  { timeUs, windows }: PressReach,
): boolean {
  const toSelection = (entry: SelectionCandidate): JudgeSelectionCandidate => ({
    noteTimeUs: entry.note.timeUs,
    dmUs: entry.dmUs,
    // Only scoreable candidates reach this comparison, so the classification is a real judge index.
    judge: entry.judge as RulesetJudgeIndex,
    windows: selectJudgeWindowSet(windows, { scratch: entry.lane.scratch }),
  });
  return preferJudgeCandidate(config.selection, toSelection(best), toSelection(candidate), timeUs);
}

/**
 * The lane an ANY KEY press goes to, as the engine's judge core routes it (`resolveAnyKeyPressRoute`): the one of the
 * nearest unjudged note it reaches on any lane but an auto-played one or one whose long note is held, or none when it
 * reaches none. A block ahead leaves the route `undecided` while it may bring in a nearer note, or while an earlier
 * press waits (`earlierWaits`) and may take the note, unless the note in play would be missed by then (`nextBlockUs`).
 */
export function routeAnyKeyPress(
  config: RulesetConfig,
  lanes: readonly SimLane[],
  press: PressReach,
  earlierWaits: boolean,
  nextBlockUs = SEES_EVERY_BRANCH,
): { lane: SimLane | undefined; undecided: boolean } {
  type Reached = AnyKeyCandidate & { readonly lane: SimLane; readonly note: SimNote };
  const nearer = (best: Reached | undefined, candidate: Reached): Reached =>
    best === undefined || preferAnyKeyCandidate(best, candidate) ? candidate : best;
  let inPlay: Reached | undefined;
  let awaited: Reached | undefined;
  for (const lane of lanes) {
    if (lane.auto || lane.hold !== undefined) continue;
    const set = selectJudgeWindowSet(press.windows, { scratch: lane.scratch });
    const scanLate = -judgeWindowLateReachUs(set);
    const scanEarly = judgeWindowEarlyReachUs(set);
    for (const notes of [lane.notes, lane.untaken?.notes ?? []]) {
      for (let index = firstNoteInReach(notes, press.timeUs, scanLate); index < notes.length; index += 1) {
        const note = notes[index]!;
        const dmUs = note.timeUs - press.timeUs;
        if (dmUs > scanEarly) break;
        if (note.judged || note.holding || note.zone !== undefined) continue;
        const judge = classifyJudge(dmUs, set);
        if (judge === JUDGE_NONE || (note.missCharged === true && judge > JUDGE_GOOD)) continue;
        if (ignoresLateLongNoteHeadBad(config, judge, dmUs < 0, note.isLong ? (note.longStyle ?? 1) : undefined))
          continue;
        const candidate = { channel: lane.channel, noteTimeUs: note.timeUs, dmUs, lane, note };
        if (isAwaited(note, press)) awaited = nearer(awaited, candidate);
        else if (isInView(note, press.viewUs)) inPlay = nearer(inPlay, candidate);
      }
    }
  }
  const route = { lane: inPlay?.lane, undecided: false };
  if (press.decidedUs === SEES_EVERY_BRANCH) return route;
  const mayWait =
    earlierWaits ||
    (awaited !== undefined &&
      (inPlay === undefined ||
        blockAheadUs(inPlay.note, press) !== undefined ||
        (press.waits === true && inPlay.note.entry?.untilUs !== undefined) ||
        preferAnyKeyCandidate(inPlay, awaited)));
  const decidedAtUs = earlierWaits || awaited === undefined ? nextBlockUs : blockAheadUs(awaited.note, press)!;
  return { ...route, undecided: mayWait && (inPlay === undefined || inPlay.note.missDeadlineUs >= decidedAtUs) };
}

/**
 * The chart µs of the note a press shortly before a `#CONDITIONAL` block had ahead on `channel`, one of its lanes. A
 * `noteTimeUs` is of the press's one lane; the replays that have one on a press of several do not say of which.
 */
export function noteAheadUs(
  { noteTimeUs, noteTimesUs }: NonNullable<ReplayInputEvent['undecided']>,
  channel: string,
): number | undefined {
  return noteTimesUs === undefined ? noteTimeUs : noteTimesUs[channel];
}

/** What a press recorded of the notes ahead on one of its lanes, in chart µs. */
interface RecordedAhead {
  /** The first note, judged or not; `Infinity` for none. */
  readonly firstUs: number;
  /** The first one that was not judged yet, where another press had judged the first. */
  readonly unjudgedUs: number | undefined;
}

/** What `input` recorded of the notes ahead on `channel`; `undefined` where it does not tell of the lane. */
function readRecordedAhead(
  { channels, undecided }: Pick<ReplayInputEvent, 'channels' | 'undecided'>,
  channel: string,
): RecordedAhead | undefined {
  if (undecided === undefined || !channels.includes(channel)) return undefined;
  return { firstUs: noteAheadUs(undecided, channel) ?? Infinity, unjudgedUs: undecided.unjudgedTimesUs?.[channel] };
}

/** What a press charges its empty POOR on: a lane, and the note there where a note draws one miss at most. */
export interface EmptyPoorTarget {
  readonly lane: SimLane;
  readonly note?: SimNote;
}

/**
 * What a press shortly before a `#CONDITIONAL` block charges its empty POOR on: a lane with a note in the ruleset's miss
 * window. The note ahead on the lanes of its keys is the one the press recorded. ANY KEY may send it to another lane,
 * where the notes are those in play at the press.
 */
export function findEmptyPoorTarget(
  config: RulesetConfig,
  lanes: readonly SimLane[],
  press: PressReach,
  input: Pick<ReplayInputEvent, 'channels' | 'undecided'>,
): EmptyPoorTarget | undefined {
  const { timeUs, windows, viewUs } = press;
  const { channels, undecided } = input;
  if (config.oneMissPerNote === true)
    return findUnchargedNote(lanes, press, (channel) => readRecordedAhead(input, channel));
  if (config.emptyPoorOnNextNoteOnly === true) {
    const lane = lanes.find((candidate) => hasNextNote(candidate, press, readRecordedAhead(input, candidate.channel)));
    return lane && { lane };
  }
  const lane = lanes.find((candidate) => {
    const { ms } = selectJudgeWindowSet(windows, { scratch: candidate.scratch });
    if (ms === undefined) return false;
    const recorded = channels.includes(candidate.channel);
    const aheadUs = undecided && noteAheadUs(undecided, candidate.channel);
    if (recorded && aheadUs !== undefined && aheadUs - timeUs >= ms[0] && aheadUs - timeUs <= ms[1]) return true;
    return [candidate.notes, candidate.untaken?.notes ?? []].some((notes) => {
      for (let index = firstNoteInReach(notes, timeUs, ms[0]); index < notes.length; index += 1) {
        const note = notes[index]!;
        if (note.timeUs - timeUs > ms[1] || (recorded && note.timeUs >= timeUs)) return false;
        if (note.zone === undefined && isInView(note, viewUs)) return true;
      }
      return false;
    });
  });
  return lane && { lane };
}

/**
 * {@link findEmptyPoorTarget} where only the lane's next unjudged note counts (`RulesetConfig.emptyPoorOnNextNoteOnly`):
 * whether `lane` had one in the miss window of the press. A note of the replay before the first one the press recorded
 * ahead came into play later, and those it recorded can be missing from the replay.
 */
function hasNextNote(
  lane: SimLane,
  { timeUs, windows, viewUs }: PressReach,
  ahead: RecordedAhead | undefined,
): boolean {
  const { ms } = selectJudgeWindowSet(windows, { scratch: lane.scratch });
  if (ms === undefined) return false;
  const missingUs = new Set(
    [ahead?.firstUs, ahead?.unjudgedUs].filter(
      (noteUs) => noteUs !== undefined && noteUs - timeUs >= ms[0] && noteUs - timeUs <= ms[1],
    ),
  );
  for (const notes of [lane.notes, lane.untaken?.notes ?? []]) {
    for (let index = firstNoteInReach(notes, timeUs, ms[0]); index < notes.length; index += 1) {
      const note = notes[index]!;
      if (note.timeUs - timeUs > ms[1]) break;
      if (note.zone !== undefined || !isInView(note, viewUs)) continue;
      if (ahead !== undefined && note.timeUs >= timeUs && note.timeUs < ahead.firstUs) continue;
      if (!note.judged && !note.holding) return true;
      missingUs.delete(note.timeUs);
    }
  }
  return missingUs.size > 0;
}

/**
 * {@link findEmptyPoorTarget} where a note draws one miss at most (`RulesetConfig.oneMissPerNote`): the note nearest to
 * the press of those in play then that were not judged and have drawn no miss, as the engine's judge core picks it
 * (`findUnchargedPoorPress`). `aheadOf` reads the notes ahead that the press recorded for a lane.
 */
function findUnchargedNote(
  lanes: readonly SimLane[],
  { timeUs, windows, viewUs }: PressReach,
  aheadOf: (channel: string) => RecordedAhead | undefined,
): EmptyPoorTarget | undefined {
  let nearest: { lane: SimLane; note: SimNote; dmUs: number } | undefined;
  for (const lane of lanes) {
    const { ms } = selectJudgeWindowSet(windows, { scratch: lane.scratch });
    if (ms === undefined) continue;
    const ahead = aheadOf(lane.channel);
    const { firstUs = Infinity, unjudgedUs = Infinity } = ahead ?? {};
    const consider = (note: SimNote, noteUs: number): void => {
      if (note.judged || note.holding || note.missCharged === true) return;
      // One before the first that the press recorded ahead came into play later.
      if (ahead !== undefined && noteUs >= timeUs && noteUs < firstUs) return;
      const dmUs = noteUs - timeUs;
      const closer = nearest === undefined ? -1 : Math.abs(dmUs) - Math.abs(nearest.dmUs);
      if (closer < 0 || (closer === 0 && dmUs < nearest!.dmUs)) nearest = { lane, note, dmUs };
    };
    const moving = notesToBeMoved(lane, viewUs);
    for (const { note, timeUs: noteUs } of moving)
      if (noteUs - timeUs >= ms[0] && noteUs - timeUs <= ms[1]) consider(note, noteUs);
    // The lane can have one of those at the place it is moved from, too, and the press names it as one ahead.
    const isMoving = (noteUs: number): boolean => moving.some((moved) => moved.timeUs === noteUs);
    const passing = [firstUs, unjudgedUs].flatMap((noteUs) =>
      noteUs === Infinity || isMoving(noteUs) ? [] : (findPassingNote(lane, noteUs, viewUs) ?? []),
    );
    for (const notes of [lane.notes, lane.untaken?.notes ?? [], passing]) {
      for (let index = firstNoteInReach(notes, timeUs, ms[0]); index < notes.length; index += 1) {
        const note = notes[index]!;
        if (note.timeUs - timeUs > ms[1]) break;
        if (!isInView(note, viewUs) || (notes !== lane.notes && isMoving(note.timeUs))) continue;
        consider(note, note.timeUs);
      }
    }
  }
  return nearest;
}

/**
 * The note a press recorded ahead on `lane` at `aheadUs`, when the replay has none there: one block moved it to that
 * place and a later one took it away, so it was never judged. It draws its one miss as any other note does.
 */
function findPassingNote(lane: SimLane, aheadUs: number, viewUs: number): SimNote | undefined {
  const isThere = (note: SimNote): boolean => note.timeUs === aheadUs && isInView(note, viewUs);
  if (lane.notes.some(isThere) || lane.untaken?.notes.some(isThere) === true) return undefined;
  const passing = (lane.passingNotes ??= new Map());
  let note = passing.get(aheadUs);
  if (note === undefined) {
    note = {
      timeUs: aheadUs,
      scratch: lane.scratch,
      isLong: false,
      judged: false,
      holding: false,
      missDeadlineUs: aheadUs,
    };
    passing.set(aheadUs, note);
  }
  return note;
}

import { resolveReplayArrangedNotes } from './arranged-notes.ts';
import type { LongNoteMode } from '@be-music/chart-model';
import type { InputSource } from '../core/input-source.ts';
import {
  hasHellChargeTicks,
  noteLateReachUs,
  selectJudgeWindowSet,
  type GaugeJudgeIndex,
  type HCNTickCounter,
} from '../ruleset/index.ts';
import {
  isReplayDefaultNote,
  isReplayNotePlayed,
  resolveReplayNoteEntry,
  type ReplayConditionalBlock,
  type ReplayNoteEntry,
} from './conditional-blocks.ts';
import type { ReplayChart, ReplayNote, ReplayNotePlace } from './format.ts';
import type { RulesetConfig } from './rulesets.ts';
import type { SimZone, SimZoneLane } from './simulate-zone.ts';

/** The lanes of the replay simulator (`simulate.ts`): their notes and mines, and which of them a press sees. */

export type SimLongStyle = 1 | 2 | 3;

export interface SimHCNPassing {
  note: SimNote;
  endUs: number;
  counter: HCNTickCounter;
  tailGood: boolean;
  /** The lane's next Hell Charge note, judged before this one has passed. */
  next?: SimHCNPassing;
}

export interface SimNote {
  timeUs: number;
  endTimeUs?: number;
  scratch: boolean;
  isLong: boolean;
  /** How the note is judged, from its mode: 1 once (LN, HLN), 2 / 3 head and tail (CN, HCN). */
  longStyle?: SimLongStyle;
  /** The gauge ticks while the note passes: an HCN, and a KaleidBeat HLN (which is judged as style 1). */
  hellTicks?: true;
  /** KaleidBeat's HLN: an early release keeps the head judgment. */
  freeRelease?: true;
  judged: boolean;
  holding: boolean;
  /** The note drew its one miss and waits on the lane, or went by (`RulesetConfig.oneMissPerNote`). */
  missCharged?: boolean;
  /** AUTO: a charge note's head was cleared; its tail clears at the tail. */
  autoHeadDone?: boolean;
  /**
   * Miss-sweep deadline (input time past which the head can no longer be judged). For a judged FREE ZONE's note, the
   * time the zone is judged past (`judgedZoneDueUs`), which moves as its inner notes are hit.
   */
  missDeadlineUs: number;
  /** The note a judged FREE ZONE is judged as: at the zone's end on its scratch lane, never a press candidate. */
  zone?: SimZone<SimNote>;
  /** An inner note of a judged FREE ZONE: a press candidate that is not in its lane's `notes`. */
  innerOf?: SimZone<SimNote>;
  /** What `#CONDITIONAL` blocks have to do with the note; absent when they have nothing to. */
  entry?: SimEntry;
  /** Where the note was before blocks moved it ({@link ReplayNote.movedFrom}). */
  movedFrom?: readonly ReplayNotePlace[];
}

/** When a note or mine is at a place on its lane. */
export interface SimEntry extends ReplayNoteEntry {
  /** The chart µs it leaves the place at: its block takes it away, or a branch's tempo moves it. It is not judged there. */
  readonly untilUs?: number;
  /** A press before this chart µs waits for the note at its earlier place, which has an entry of its own. */
  readonly awaitedFromUs?: number;
  /** A press before this chart µs waits for the note here, when a later block can bring it back after {@link untilUs}. */
  readonly awaitedUntilUs?: number;
}

/** A note of a replay's chart at a place it had. Only a `taken` one is judged there. */
export interface PlacedNote {
  readonly note: ReplayNote;
  readonly taken: boolean;
  readonly entry?: SimEntry;
}

/**
 * The notes of `chart` where the play had them: those it played, those a `#CONDITIONAL` block took away or did not bring
 * in or left out for one hit before it, and the places the notes stood at before a branch's tempo moved them. Of those
 * between two moves, the replay tells only the ones a press could reach ({@link ReplayNote.movedFrom}).
 */
export function placeReplayNotes(chart: ReplayChart): PlacedNote[] {
  const { conditionalBlocks: blocks, notes, reversalTimeUs = Number.MAX_VALUE } = chart;
  if (blocks === undefined) return notes.map((note) => ({ note, taken: true }));
  const arrangedNotes = chart.arrangedNotes === undefined ? [] : resolveReplayArrangedNotes(chart);
  // `movedAtUs` is of the last move of a note, which can be its second.
  const movedUs = notes.reduce(
    (firstUs, { movedAtUs = Infinity, movedFrom }) => Math.min(firstUs, movedFrom?.[0]?.untilUs ?? movedAtUs),
    Infinity,
  );
  const readEntry = (note: ReplayNote): SimEntry | undefined => {
    const entry = resolveReplayNoteEntry(note, blocks);
    // The judge never gets to a block past an LR2 negative-BPM reversal.
    if (entry?.blockUs === undefined || entry.blockUs <= reversalTimeUs) return entry;
    const { blockUs: _, tagUs = Infinity, ...known } = entry;
    return tagUs > reversalTimeUs ? known : { ...known, blockUs: tagUs };
  };
  const placed: PlacedNote[] = [];
  const standing = new Set<string>();
  const placeOf = ({ channel, timeUs, type }: ReplayNote): string => `${channel}/${timeUs}/${type}`;
  // The notes of several branches can share a place.
  const keyOf = (note: ReplayNote): string =>
    note.conditional === undefined
      ? placeOf(note)
      : `${placeOf(note)}/${note.conditional.block}/${note.conditional.branch}`;
  for (const note of notes) {
    const taken = isReplayNotePlayed(note, blocks);
    // A moved note is also left at its first place, for the chart's fingerprint. `arrangedNotes` has it with its block.
    if (note.conditional?.clock === true && !taken) continue;
    let entry = readEntry(note);
    if (note.movedAtUs === undefined) standing.add(keyOf(note));
    else if (entry !== undefined && arrangedNotes.length > 0) {
      // The last of its earlier places can be the one it is at, until the block that took it away.
      const awaitedFromUs = Math.max(note.movedAtUs, note.movedFrom?.at(-1)?.untilUs ?? -Infinity);
      entry = { ...entry, awaitedFromUs };
    }
    const played = keepPlayedPlaces(note, blocks);
    if (taken) placed.push({ note: played, taken, ...(entry !== undefined ? { entry } : {}) });
    else if (entry?.blockUs !== undefined) placed.push({ note: played, taken, entry: leaveAt(entry) });
  }
  // `notes` has a `#DEFAULT` note hit before its block as one of no branch, and leaves out the note that the branch taken
  // has at that place. A press before the block could still wait for the one left out.
  const hitEarly = new Set<string>();
  // One that `notes` has at the same place under another tag is tagged there with the block that decided it.
  const retagged = new Set(
    (chart.arrangedNotes?.removed ?? []).flatMap((index) => {
      const note = notes[index];
      const isOnClock = note?.conditional?.clock === true || note?.movedAtUs !== undefined;
      return note?.conditional === undefined || isOnClock ? [] : [placeOf(note)];
    }),
  );
  const gone = arrangedNotes.filter((note) => {
    if (standing.has(keyOf(note))) return false;
    const { channel, conditional: tag, timeUs } = note;
    const isDefault = tag !== undefined && tag.branch === blocks[tag.block]?.defaultBranch;
    if (!isDefault || !standing.has(placeOf(note))) return !retagged.has(placeOf(note));
    hitEarly.add(`${channel}/${timeUs}`);
    return false;
  });
  // `arrangedNotes` does not tell when a note was out of play. The one of `notes` that moved from its place does.
  const absences = new Map(
    notes.flatMap(({ movedFrom: [first] = [], absence, ...note }) =>
      first === undefined || absence === undefined ? [] : [[placeOf({ ...note, timeUs: first.timeUs }), absence]],
    ),
  );
  const firstPlaces = new Set<string>();
  for (const note of gone) {
    const isDefault = isReplayDefaultNote(note, blocks);
    const absence = isDefault ? absences.get(placeOf(note)) : undefined;
    const read = readEntry(absence === undefined ? note : { ...note, absence });
    // Before its block, a note of a `#WHEN` branch is never in play.
    if (read === undefined && !isDefault) continue;
    const entry = read ?? { fromUs: -Infinity };
    const moved = isReplayNotePlayed(note, blocks) && !hitEarly.has(`${note.channel}/${note.timeUs}`);
    const left = moved ? { ...entry, untilUs: movedUs } : leaveAt(entry, movedUs);
    if (left.untilUs === Infinity) continue;
    firstPlaces.add(placeOf(note));
    placed.push({ note, taken: false, entry: left });
  }
  for (const note of notes) {
    if (note.movedFrom === undefined) continue;
    const read = readEntry({ ...note, movedAtUs: undefined });
    // As above, a note of a `#WHEN` branch before its block is never in play.
    if (read === undefined && note.conditional?.clock !== true && !isReplayDefaultNote(note, blocks)) continue;
    // It may be at the place it had before the first block that moved any already.
    const between = placeBetweenMoves(note, read).filter(
      ({ note: there, entry }) => entry.untilUs !== movedUs || !firstPlaces.has(placeOf(there)),
    );
    placed.push(...between);
  }
  return placed;
}

/** `note` at each of its {@link ReplayNote.movedFrom}. `entry` is its own, without its moves. */
function placeBetweenMoves(
  { movedFrom = [], ...note }: ReplayNote,
  entry: SimEntry = { fromUs: -Infinity },
): (PlacedNote & { readonly entry: SimEntry })[] {
  return movedFrom.map(({ timeUs, untilUs }, index) => ({
    note: {
      ...note,
      timeUs,
      ...(note.endTimeUs !== undefined ? { endTimeUs: Math.max(note.endTimeUs, timeUs) } : {}),
    },
    taken: false,
    entry: readPlaceEntry(entry, movedFrom[index - 1]?.untilUs, untilUs),
  }));
}

/** `entry` of a note at a place it was at from chart µs `sinceUs` to `untilUs`, in play or waiting for its block. */
function readPlaceEntry(entry: SimEntry, sinceUs = -Infinity, untilUs: number): SimEntry {
  return { ...entry, fromUs: Math.max(entry.fromUs, sinceUs), awaitedFromUs: sinceUs, untilUs };
}

/** `note` with only those of its {@link ReplayNote.movedFrom} at which it was in play. */
function keepPlayedPlaces(note: ReplayNote, blocks: readonly ReplayConditionalBlock[]): ReplayNote {
  if (note.movedFrom === undefined) return note;
  const fromUs = resolveReplayNoteEntry({ ...note, movedAtUs: undefined }, blocks)?.fromUs ?? -Infinity;
  return { ...note, movedFrom: note.movedFrom.filter(({ untilUs }) => untilUs > fromUs) };
}

/** `entry` of a note that leaves its place at the block of its tag, or at `movedUs` when a branch moves it before. */
function leaveAt(entry: SimEntry, movedUs = Infinity): SimEntry & { readonly untilUs: number } {
  const { blockUs = movedUs, tagUs = blockUs } = entry;
  const untilUs = Math.min(movedUs, tagUs);
  return tagUs < blockUs ? { ...entry, untilUs, awaitedUntilUs: movedUs } : { ...entry, untilUs };
}

/** Every branch: what a press sees when no block is shortly ahead. */
export const SEES_EVERY_BRANCH = Number.POSITIVE_INFINITY;

/** What an input sees of the `#CONDITIONAL` blocks when it is judged. */
export interface SimView {
  /** The notes and mines are those on the lanes at this chart µs. */
  readonly viewUs: number;
  /** The blocks after this chart µs have yet to pick their branches: `viewUs`, or every branch once none is left. */
  readonly decidedUs: number;
}

/** Whether a press that sees the branches up to `viewUs` finds the note or mine of `entry` where it is recorded. */
export function isInView({ entry }: { readonly entry?: SimEntry }, viewUs: number): boolean {
  if (entry === undefined) return true;
  const { fromUs, untilUs, absence } = entry;
  if (absence !== undefined && viewUs >= absence.fromUs && viewUs < absence.untilUs) return false;
  return fromUs <= viewUs && (untilUs === undefined || viewUs < untilUs);
}

/** The chart µs of the block that has yet to decide whether the note or mine of `entry` is in play, if one has. */
export function blockAheadUs({ entry }: { readonly entry?: SimEntry }, { decidedUs }: SimView): number | undefined {
  if (entry?.blockUs === undefined || entry.blockUs <= decidedUs) return undefined;
  const { awaitedFromUs = -Infinity, untilUs = Infinity, awaitedUntilUs = untilUs } = entry;
  return awaitedFromUs <= decidedUs && decidedUs < awaitedUntilUs ? entry.blockUs : undefined;
}

/** Whether the note or mine of `entry` is off the lane only until a block ahead takes its branch. */
export function isAwaited(entry: { readonly entry?: SimEntry }, view: SimView): boolean {
  return blockAheadUs(entry, view) !== undefined && !isInView(entry, view.viewUs);
}

/** Whether a block ahead may take the note or mine of `entry` off its lane, or bring it in. */
export function isUndecided(
  item: { readonly entry?: SimEntry },
  view: SimView & { readonly waits?: boolean | undefined },
): boolean {
  if (blockAheadUs(item, view) !== undefined) return true;
  return view.waits === true && item.entry?.untilUs !== undefined && isInView(item, view.viewUs);
}

export interface SimMine {
  timeUs: number;
  damage: number;
  /** Settled: detonated, or past the crossing, where it no longer can. */
  applied: boolean;
  /** It went off, rather than being passed. */
  detonated?: true;
  /**
   * It crossed the line while a note before it was still to be judged, and waits for that note to leave the lane.
   * `held`: whether the lane was down as it crossed.
   */
  behindNote?: { readonly held: boolean };
  /** A KaleidBeat potion: `damage` is its recovery, negated; no POOR, no press-ahead reach. */
  potion?: true;
  /** As {@link SimNote.entry}. */
  entry?: SimEntry;
}

export interface ActiveHold {
  note: SimNote;
  /** Deferred LN head judge (style 1). */
  headJudge?: GaugeJudgeIndex;
  headDmUs?: number;
  /** That-Which-Must-Not-Be-Named charge heads that BAD/POOR'd skip the tail — such notes never become holds. */
  /** Held-past-end deadline for charge tails. */
  tailMissDeadlineUs: number;
  /**
   * A release waiting out the ruleset's long-note release margin: settled with `judge` at `atUs` unless the lane is
   * pressed again first, which resumes the hold. With `tailDmUs`, its time against the tail, it settles the LN at the
   * tail if that comes first ({@link RulesetConfig.lnReleaseWaitsForTail}).
   */
  pendingRelease?: { atUs: number; judge: GaugeJudgeIndex; dmUs: number; tailDmUs?: number | undefined };
  /** A back-spin scratch: its tail is judged on a press from another source than {@link headSource} (`endsBackSpinScratch`). */
  backSpinScratch?: true;
  /** The source that hit the head of a scratch long note (beatoraja's `sckey`), as the engine's judge core keeps it. */
  headSource?: InputSource;
}

export interface SimLane extends SimZoneLane<SimNote> {
  channel: string;
  scratch: boolean;
  notes: SimNote[];
  mines: SimMine[];
  sweepCursor: number;
  mineCursor: number;
  /**
   * The input sources holding the lane down now, by key (`inputKey`). Mines ask whether ANY key on the lane is down, so
   * a second key keeps the lane down while the first is released, as the engine's lane history does.
   */
  downTokens: Set<string>;
  /** The Hell Charge notes passing the lane, in tail order, while their gauge ticks run (see `HCNTickCounter`). */
  passing?: SimHCNPassing;
  hold?: ActiveHold;
  /** Auto-played lane (AUTO mode or AUTO SCRATCH): every note resolves PGREAT on schedule. */
  auto: boolean;
  autoCursor: number;
  /**
   * The notes and mines a `#CONDITIONAL` block took away or did not bring in, and the places a branch's tempo moved the
   * others from, by time: never judged, but a press before the block found them or waited for them.
   */
  untaken?: { readonly notes: SimNote[]; readonly mines: SimMine[] };
  /** The notes only a press tells of (`ReplayInputEvent.undecided`), by chart µs: those that drew a miss are kept here. */
  passingNotes?: Map<number, SimNote>;
  /** The notes of the lane with a {@link SimNote.movedFrom}, once {@link notesToBeMoved} asked for them. */
  movedNotes?: readonly SimNote[];
}

/**
 * The notes of `lane` that a block moves after chart µs `viewUs`, with the chart µs they are at until then. A note that
 * draws its miss there has drawn it at its last place, where it is judged. Older replays do not tell them.
 */
export function notesToBeMoved(lane: SimLane, viewUs: number): { readonly note: SimNote; readonly timeUs: number }[] {
  lane.movedNotes ??= [...lane.notes, ...(lane.untaken?.notes ?? [])].filter((note) => note.movedFrom !== undefined);
  return lane.movedNotes.flatMap((note) => {
    const place = note.movedFrom!.find(({ untilUs }) => viewUs < untilUs);
    return place === undefined ? [] : [{ note, timeUs: place.timeUs }];
  });
}

/** The order the play's judge has the notes of a lane in: by time and, at one instant, a long note before a tap. */
export function compareLaneNotes(
  left: Pick<SimNote, 'isLong' | 'timeUs'>,
  right: Pick<SimNote, 'isLong' | 'timeUs'>,
): number {
  return left.timeUs - right.timeUs || Number(right.isLong) - Number(left.isLong);
}

/**
 * Index of a lane's first note a press at `timeUs` can reach: the first whose `timeUs - pressUs` is not below `lateUs`
 * (the window's late edge, negative). A lane's notes are sorted by time, so a binary search finds it where a walk from
 * the lane's start would cost every note already passed, on every press.
 */
export function firstNoteInReach(notes: readonly SimNote[], pressUs: number, lateUs: number): number {
  let low = 0;
  let high = notes.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (notes[middle]!.timeUs - pressUs < lateUs) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/**
 * Whether a note is on the lane after the head of `hold` and no later than its tail, at chart µs `viewUs`: a release
 * then settles the LN at once, as in the engine's judge core.
 */
export function hasNoteInLongNote({ notes }: Pick<SimLane, 'notes'>, hold: SimNote, viewUs: number): boolean {
  for (let index = firstNoteInReach(notes, hold.timeUs + 1, 0); index < notes.length; index += 1) {
    const note = notes[index]!;
    if (note.timeUs > hold.endTimeUs!) return false;
    if (note.zone === undefined && isInView(note, viewUs)) return true;
  }
  return false;
}

/**
 * A note of a lane (`scratch`: a scratch lane) with its miss deadline under `config`. `entry` is what `#CONDITIONAL`
 * blocks have to do with it, and `chartMode` the mode of a long note that has none of its own.
 */
export function createSimNote(
  config: RulesetConfig,
  scratch: boolean,
  note: ReplayNote,
  chartMode: LongNoteMode,
  entry: SimEntry | undefined,
): SimNote {
  const endTimeUs = note.playedEndTimeUs ?? note.endTimeUs;
  // In a very fast tempo one ends in the microsecond it starts in, and is a long note all the same. One whose tail a
  // branch took back to its head was played as a tap.
  const isLong =
    note.type === 'long' &&
    typeof endTimeUs === 'number' &&
    endTimeUs >= note.timeUs &&
    note.playedEndTimeUs !== note.timeUs;
  const playedMode = isLong ? (note.lnMode ?? chartMode) : undefined;
  // An HLN is judged as an LN; only its gauge ticks set it apart.
  const longStyle: SimLongStyle | undefined = playedMode === 4 ? 1 : playedMode;
  const windows = selectJudgeWindowSet(config.windowsAt(note.timeUs), { scratch });
  const simNote: SimNote = {
    timeUs: note.timeUs,
    scratch,
    isLong,
    judged: false,
    holding: false,
    missDeadlineUs: note.timeUs + noteLateReachUs(config, windows, longStyle),
  };
  if (note.movedFrom !== undefined) simNote.movedFrom = note.movedFrom;
  if (entry !== undefined) {
    simNote.entry = entry;
    // A block that stood back behind a later one brings its notes in after their time: they are missed right then.
    if (entry.blockUs !== undefined && entry.fromUs >= entry.blockUs)
      simNote.missDeadlineUs = Math.max(simNote.missDeadlineUs, entry.blockUs - 1);
  }
  if (isLong) {
    simNote.endTimeUs = endTimeUs;
    simNote.longStyle = longStyle;
    if (hasHellChargeTicks(playedMode)) simNote.hellTicks = true;
    if (playedMode === 4) simNote.freeRelease = true;
  }
  return simNote;
}

/** A mine, or a `potion`, whose `damage` is its recovery negated. */
export function createSimMine(
  timeUs: number,
  damage: number,
  entry: SimEntry | undefined,
  { potion = false }: { potion?: boolean } = {},
): SimMine {
  const mine: SimMine = { timeUs, damage, applied: false };
  if (potion) mine.potion = true;
  if (entry !== undefined) mine.entry = entry;
  return mine;
}

/** The order of a lane's notes and mines: by time. */
export function compareTimeUs(left: { readonly timeUs: number }, right: { readonly timeUs: number }): number {
  return left.timeUs - right.timeUs;
}

const NO_MINES: readonly SimMine[] = [];

/**
 * The mines and potions of `lane` a press can still set off, by time: those in play, and those a `#CONDITIONAL` block
 * ahead decides. The ones at or past an LR2 negative-BPM reversal (`reversalUs`) stay out of reach.
 */
export function minesAhead(
  lane: SimLane,
  press: SimView & { readonly timeUs: number },
  reversalUs = Number.POSITIVE_INFINITY,
): readonly SimMine[] {
  if (lane.mineCursor >= lane.mines.length && lane.untaken === undefined) return NO_MINES;
  // Mines further ahead than any GREAT reach cannot be hit.
  const inReach = (mine: SimMine): boolean => mine.timeUs < reversalUs && mine.timeUs - press.timeUs <= 1_000_000;
  const canGoOff = (mine: SimMine): boolean =>
    !mine.applied && inReach(mine) && (isInView(mine, press.viewUs) || blockAheadUs(mine, press) !== undefined);
  const ahead: SimMine[] = [];
  for (let index = lane.mineCursor; index < lane.mines.length && inReach(lane.mines[index]!); index += 1) {
    if (canGoOff(lane.mines[index]!)) ahead.push(lane.mines[index]!);
  }
  const untaken = lane.untaken?.mines.filter(canGoOff) ?? [];
  return untaken.length === 0 ? ahead : [...ahead, ...untaken].sort((left, right) => left.timeUs - right.timeUs);
}

/**
 * Whether `lane` has an unjudged note at or before `timeUs`: one in play whatever comes, or only one that a
 * `#CONDITIONAL` block ahead decides. `waits` as in `PressReach`.
 */
export function findWaitingNoteAtOrBefore(
  lane: SimLane,
  timeUs: number,
  view: SimView & { readonly waits?: boolean | undefined },
): 'in-play' | 'undecided' | undefined {
  let found: 'undecided' | undefined;
  for (const [notes, from] of [[lane.notes, lane.sweepCursor] as const, [lane.untaken?.notes ?? [], 0] as const]) {
    for (let index = from; index < notes.length && notes[index]!.timeUs <= timeUs; index += 1) {
      const note = notes[index]!;
      if (note.zone !== undefined || note.holding) continue;
      if (isUndecided(note, view)) found = 'undecided';
      else if (!note.judged && isInView(note, view.viewUs)) return 'in-play';
    }
  }
  return found;
}

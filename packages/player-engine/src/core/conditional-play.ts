import { collectZoneInnerNotes, relinkZoneInnerNotes } from './judged-zones.ts';
import {
  selectConditionalBranch,
  type ConditionalBranch,
  type ConditionalPlayState,
  type ResolvedChart,
} from '@be-music/chart-model';
import type { BMSConditionalBlock, BeMusicConditionalTag, BeMusicEvent } from '@be-music/chart-source';
import { baselineBranch } from './conditional-branches.ts';
import type { ConditionalHistory } from './conditional-history.ts';
import { laneObjectKey } from './conditional-shared-objects.ts';
import { resolveMissCount, CLEAR_LAMPS, type ClearLamp } from '../ruleset/clear-lamp.ts';
import type { JudgedZoneLink, TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import type { JudgeCoreSummary } from './judge-core-types.ts';
import { rewindDummyNotes } from './dummy-notes.ts';
import { toJudgeUs } from './judge-core-score.ts';
import { orderNotesByTime, type TimeOrderedNotes } from './note-order.ts';

/** A `#CONDITIONAL` block of a play: when it takes effect and its branches. */
export interface ConditionalPlayBlock {
  readonly parent?: BeMusicConditionalTag;
  /**
   * Chart second the branch taken replaces the default from. A block whose parent took another branch takes effect
   * with it, from the parent's second ({@link closingConditionalBlock}).
   */
  seconds: number;
  /** Where the block is in the chart, in measures: no clock moves it. A block read from a replay does not have it. */
  readonly measure?: number;
  readonly branches: readonly ConditionalBranch[];
  /** The `#DEFAULT` branch's index, or that of the empty branch past the last one without a `#DEFAULT`. */
  readonly defaultBranch: number;
}

/**
 * The `#CONDITIONAL` blocks as one player plays them, and what their conditions read besides the judge's own values. In
 * a two-player play each player has their own: they take their branches by their own values.
 */
export interface ConditionalPlay {
  scrollModifierChanged?: boolean;
  revision?: number;
  rebuildTiming?: (block?: number) => void;
  /**
   * Puts the notes in play that the chart of the branches taken has, after the choice at `block`, or those of the start.
   * Set when the tags do not tell them (`conditional-settled-notes.ts`).
   */
  settleNotes?: (notes: ConditionalPlayNotes, block?: number) => void;
  /**
   * The blocks that have a say in whether a note is in play, where {@link settleNotes} decides it; `undefined` for a note
   * whose tag tells.
   */
  readDecidingBlocks?: (note: Pick<TimedPlayableNote | TimedLandmineNote, 'event'>) => DecidingBlocks | undefined;
  /** What the choices so far did to the notes and the blocks, kept for a play that is recorded. */
  history?: ConditionalHistory;
  /**
   * In a play judged again: puts the notes where the recorded play had them after the choice at `block`, in place of
   * {@link rebuildTiming} and {@link settleNotes}, which need the chart.
   */
  followRecording?: (block: number) => void;
  /**
   * In a play judged again whose replay does not tell that the taps follow the FREE ZONEs in play
   * ({@link ReplayArrangedNotes.changesRecorded}): each stays with the zone it is in at the start, as it was played.
   */
  readonly keepsZoneLinks?: true | undefined;
  /** Called after each choice, before the judge goes on: the volume changes held back at the block apply. */
  onBranchTaken?: () => void;
  /** The end of a PRACTICE range with an `END TIME`, on the clock of the branches taken. */
  endSeconds?: number;
  /**
   * Where the play ends by the branches taken so far (`conditional-end.ts`); absent for a PRACTICE range with an
   * `END TIME`, which has its own. A host that waits for its last sound
   * (`hostWaitsForSounds`) also waits for the blocks that can still bring one in.
   */
  playEndSeconds?: (hostWaitsForSounds?: boolean) => number;
  /** Whether the player's judge has stopped scoring on an emptied gauge; absent for a judge that never does. */
  isClosed?: (() => boolean) | undefined;
  /** `false` when one player of a two-player replay is judged alone: the other one can have played on. */
  readonly closesAlone?: false | undefined;
  readonly blocks: readonly ConditionalPlayBlock[];
  /** The blocks' own seconds on the chart's default clock, to start again from. */
  readonly startSeconds: readonly number[];
  /** The clear lamp of the player's best on the chart when play started (`PlayerOptions.conditionalLamp`). */
  readonly lamp: ClearLamp;
  /** `AUTO`: the play is AUTO play. */
  readonly auto: boolean;
  /** The second each block is due at on the clock of the branches taken, closed or not ({@link rebuildTiming}). */
  clockSeconds?: readonly number[];
  /**
   * In a two-player play, on the 2P player's blocks: the 1P player's, whose branches the chart's clock follows, and how
   * to bring the 1P judge to a chart second. A block moves the clock before the 2P player takes a branch of it.
   */
  clock?: { readonly play: ConditionalPlay; readonly reach: (seconds: number) => void };
  /** In a two-player play, on the 1P player's blocks: what their clock moves besides the player's own notes. */
  shared?: {
    /** The 2P player's blocks and the notes they judge. */
    readonly second: ConditionalPlay;
    readonly secondNotes: ConditionalPlayNotes;
    /** Every list of the notes: the whole chart's and each side's. */
    readonly lists: readonly ConditionalPlayNotes[];
  };
  /** PRACTICE: the chart seconds the play and its loop start at, on the clock of the branches taken. */
  practiceStart?: { readonly play: number; readonly loop: number };
  /** What the run going on has made of the blocks. {@link resetConditionalPlay} puts a new one in its place. */
  run: ConditionalRun;
  /** The branches a replay recorded: a block takes these and is not evaluated. */
  readonly forcedSelections?: ReadonlyArray<number | undefined>;
}

/**
 * What one run of a play, from its start on, has made of the blocks. All of it goes when the play starts over, so what a
 * run has to remember belongs here and nowhere else on the {@link ConditionalPlay}.
 */
export interface ConditionalRun {
  /**
   * The branch each block took, by block, filled in as the play evaluates them. A replay gives them instead
   * ({@link ConditionalPlay.forcedSelections}).
   */
  readonly selections: Array<number | undefined>;
  /**
   * The notes judged before a block at or before them switched. A branch's tempo leaves them where they were judged
   * (`hold`); a `#DEFAULT` one also stays in the layout of the branch taken (`keep`), in place of that branch's note
   * there (`omit`).
   */
  readonly earlyHeads: Map<TimedPlayableNote | TimedLandmineNote, 'hold' | 'keep' | 'omit'>;
  /** The long notes that have settled, let go or held to their tail: no later block moves the tail they were judged at. */
  readonly judgedTails: Set<TimedPlayableNote | TimedLandmineNote>;
  /** The objects of the notes judged before their block replaced them. They have sounded. */
  readonly heardEarly: Set<string>;
  /**
   * Whether a background sound of a lane object is in play, by its event, where {@link ConditionalPlay.settleNotes}
   * decided it.
   */
  readonly soundsInPlay: Map<BeMusicEvent, boolean>;
  /**
   * The inner notes of each judged FREE ZONE at the start, from the first choice on: from there on they follow the zones
   * in play ({@link relinkZoneInnerNotes}).
   */
  innerNotesAtStart?: ReadonlyMap<JudgedZoneLink, Pick<JudgedZoneLink, 'inner' | 'waiting'>>;
  /**
   * The chart second of the LR2 negative-BPM reversal until a block whose branch changed it, by block; `undefined` for a
   * chart that had none until then.
   */
  readonly previousReversals: Map<number, number | undefined>;
}

/** The run of a play of `blockCount` blocks before it takes the first. */
export function createConditionalRun(blockCount: number): ConditionalRun {
  return {
    selections: Array.from({ length: blockCount }, () => undefined),
    earlyHeads: new Map(),
    judgedTails: new Set(),
    heardEarly: new Set(),
    soundsInPlay: new Map(),
    previousReversals: new Map(),
  };
}

/** The blocks of a play and the branches it took. */
export interface ConditionalChoices {
  readonly blocks: ConditionalPlay['blocks'];
  readonly run: Pick<ConditionalRun, 'selections'>;
}

/** The blocks that have a say in a note, in the order the play takes them. */
export interface DecidingBlocks {
  readonly blocks: readonly number[];
  /** The block whose choice left the note out for good: whatever the later ones take, none has a say any more. */
  readonly leaves?: number | undefined;
}

/** The notes a {@link ConditionalPlay} switches on and off, and keeps in time order. */
export type ConditionalPlayNotes = TimeOrderedNotes;

/** The blocks of `blocks` timed on `resolved` (the play's chart). */
export function resolveConditionalPlayBlocks(
  blocks: ReadonlyArray<BMSConditionalBlock>,
  resolved: Pick<ResolvedChart, 'beatResolver' | 'timing'>,
): ConditionalPlayBlock[] {
  return blocks.map((block, index) => {
    const measure = Math.floor(block.measure);
    const beat = resolved.beatResolver.measureToBeat(measure, block.measure - measure);
    return {
      seconds: resolved.timing.beatToSeconds(beat),
      measure: block.measure,
      branches: block.branches,
      ...(block.parent ? { parent: block.parent } : {}),
      defaultBranch: baselineBranch(blocks, index),
    };
  });
}

/** The {@link ConditionalPlay} of a player on `resolved`, or `undefined` when `blocks` is empty. */
export function createConditionalPlay(
  blocks: ReadonlyArray<BMSConditionalBlock> | undefined,
  resolved: Pick<ResolvedChart, 'beatResolver' | 'timing'>,
  options: { lamp?: ClearLamp; auto: boolean; forcedSelections?: ReadonlyArray<number | undefined> },
): ConditionalPlay | undefined {
  if (blocks === undefined || blocks.length === 0) return undefined;
  const playBlocks = resolveConditionalPlayBlocks(blocks, resolved);
  return {
    blocks: playBlocks,
    startSeconds: playBlocks.map((block) => block.seconds),
    lamp: options.lamp ?? 'NO_PLAY',
    auto: options.auto,
    run: createConditionalRun(playBlocks.length),
    ...(options.forcedSelections !== undefined ? { forcedSelections: options.forcedSelections } : {}),
  };
}

/** Whether a note of `tag` is in a branch other than its block's default: dormant until its block takes it. */
export function isDormantConditionalTag(
  tag: BeMusicConditionalTag | undefined,
  blocks: readonly ConditionalPlayBlock[],
): boolean {
  if (tag === undefined) return false;
  const block = blocks[tag.block];
  return block === undefined || tag.branch !== block.defaultBranch;
}

/**
 * The values a condition reads, from the judge's summary and combo. `noteCount` is what `RATE` is measured against: the
 * judgments the player's notes yield with the `#DEFAULT` branches (`RulesetConfig.noteCount`), as in the result.
 */
export function conditionalPlayValues(
  conditional: Pick<ConditionalPlay, 'lamp' | 'auto'>,
  noteCount: number,
  summary: JudgeCoreSummary,
  combo: number,
  maxCombo: number,
): ConditionalPlayState {
  return {
    SCORE: summary.exScore,
    RATE: noteCount > 0 ? (summary.exScore / (noteCount * 2)) * 100 : 0,
    COMBO: combo,
    MAXCOMBO: maxCombo,
    PGREAT: summary.perfect,
    GREAT: summary.great,
    GOOD: summary.good,
    BAD: summary.bad,
    POOR: summary.poor + summary.emptyPoor,
    MISS: resolveMissCount(summary),
    GAUGE: summary.gauge?.current ?? 0,
    // beatoraja's `ClearType` order: 0 NO PLAY to 10 MAX.
    LAMP: CLEAR_LAMPS.indexOf(conditional.lamp),
    AUTO: conditional.auto ? 1 : 0,
  };
}

/**
 * Puts the notes in their state at the start of play: the `#DEFAULT` branches' notes shown and live, the others judged
 * and hidden, in a new {@link ConditionalRun}. Call it before counting the notes left to judge.
 */
export function resetConditionalPlay(conditional: ConditionalPlay, notes: ConditionalPlayNotes): void {
  for (const [link, atStart] of conditional.run.innerNotesAtStart ?? []) Object.assign(link, atStart);
  conditional.run = createConditionalRun(conditional.blocks.length);
  conditional.history?.clear();
  // The clock of a two-player play can already stand past the start: the 1P judge is rebuilt before the 2P one.
  timeConditionalBlocks(conditional, conditional.clock?.play.clockSeconds ?? conditional.startSeconds);
  conditional.revision = (conditional.revision ?? 0) + 1;
  retimeConditionalNotes(conditional, notes);
  const reset = (note: TimedPlayableNote | TimedLandmineNote, judges: boolean): void => {
    if (note.event.prepared?.conditional === undefined) return;
    if (isDormantConditionalTag(note.event.prepared?.conditional, conditional.blocks)) {
      if (judges) note.judged = true;
      note.conditionalHidden = true;
    } else {
      delete note.conditionalHidden;
    }
  };
  for (const note of notes.scorableNotes) reset(note, true);
  for (const note of notes.landmineNotes) reset(note, true);
  for (const note of notes.invisibleNotes) reset(note, true);
  for (const note of notes.dummyNotes ?? []) reset(note, false);
  for (const note of notes.freeZoneNotes ?? []) reset(note, false);
  for (const note of collectZoneInnerNotes(notes.scorableNotes)) reset(note, false);
}

/**
 * Where a new judge picks the blocks up from: a judge built partway (AUTO taking the lanes over) carries on after the
 * blocks already taken; a judge built before any was taken puts the notes in their starting state first
 * ({@link resetConditionalPlay}). `isClosed` is the judge's own ({@link ConditionalPlay.isClosed}). Returns the judge's
 * first block to evaluate.
 */
export function startConditionalPlay(
  conditional: ConditionalPlay,
  notes: ConditionalPlayNotes,
  isClosed?: () => boolean,
): number {
  conditional.isClosed = isClosed;
  let taken = 0;
  while (taken < conditional.run.selections.length && conditional.run.selections[taken] !== undefined) taken += 1;
  if (taken === 0) resetConditionalPlay(conditional, notes);
  return taken;
}

/**
 * Puts the two players of a play on `chart`, who judge `sides`, on one clock: that of the branches the 1P player takes.
 * `reach` brings the 1P judge to a chart second.
 */
export function shareConditionalClock(
  [first, second]: readonly [ConditionalPlay, ConditionalPlay],
  chart: ConditionalPlayNotes,
  sides: readonly [ConditionalPlayNotes, ConditionalPlayNotes],
  reach: (seconds: number) => void,
): void {
  first.shared = { second, secondNotes: sides[1], lists: [chart, ...sides] };
  second.clock = { play: first, reach };
}

/** The blocks whose branches the chart's clock follows: the 1P player's in a two-player play. */
export function conditionalClock(conditional: ConditionalPlay): ConditionalPlay;
export function conditionalClock(conditional: ConditionalPlay | undefined): ConditionalPlay | undefined;
export function conditionalClock(conditional: ConditionalPlay | undefined): ConditionalPlay | undefined {
  return conditional?.clock?.play ?? conditional;
}

/** Whether the clock of `conditional` leaves `note` where it was judged ({@link ConditionalRun.earlyHeads}). */
export function keepsJudgedHead(conditional: ConditionalPlay, note: TimedPlayableNote | TimedLandmineNote): boolean {
  return conditional.run.earlyHeads.has(note) || conditional.shared?.second.run.earlyHeads.has(note) === true;
}

/** Leaves the tail of the settled `note` at the second it was judged against ({@link ConditionalRun.judgedTails}). */
export function keepJudgedTail(conditional: ConditionalPlay | undefined, note: TimedPlayableNote): void {
  if (conditional !== undefined) conditional.run.judgedTails.add(note);
}

/** Whether the clock of `conditional` leaves the tail of `note` where it was judged ({@link ConditionalRun.judgedTails}). */
export function keepsJudgedTail(conditional: ConditionalPlay, note: TimedPlayableNote | TimedLandmineNote): boolean {
  return conditional.run.judgedTails.has(note) || conditional.shared?.second.run.judgedTails.has(note) === true;
}

/** How long a long note stays at least when a branch's clock or its end moves the tail to before the judged head. */
const SHORTEST_LONG_NOTE_SECONDS = 1e-6;

/**
 * The tail of `note`, which a block moved to chart second `end`. A clock can bring it to the head or before: the note is
 * then a tap, also when only a rounding error keeps the two apart, or still a long one when its head was judged as such.
 */
export function endBehindHead(
  { seconds }: Pick<TimedPlayableNote, 'seconds'>,
  end: number,
  headJudged: boolean,
): number {
  if (toJudgeUs(end) > toJudgeUs(seconds)) return end;
  return headJudged ? seconds + SHORTEST_LONG_NOTE_SECONDS : seconds;
}

/** Times the blocks of `conditional`, due at `seconds`: a closed one at the block that closed it. */
export function timeConditionalBlocks(conditional: ConditionalPlay, seconds: readonly number[]): void {
  conditional.blocks.forEach((block, index) => {
    block.seconds = seconds[closingConditionalBlock(conditional, index) ?? index]!;
  });
}

/**
 * The block that closed block `index`: the outermost ancestor that took another branch than the one `index` is in, or
 * `undefined` while `index` can still be evaluated. A closed block takes none of its branches, from the second its
 * ancestor took effect.
 */
export function closingConditionalBlock(conditional: ConditionalChoices, index: number): number | undefined {
  let closing: number | undefined;
  for (let parent = conditional.blocks[index]?.parent; parent; parent = conditional.blocks[parent.block]?.parent) {
    const selected = conditional.run.selections[parent.block];
    if (selected !== undefined && selected !== parent.branch) closing = parent.block;
  }
  return closing;
}

/** Whether block `index` has yet to pick its branch, for a judge at `cursor` ({@link advanceConditionalPlay}). */
export function isConditionalBlockAhead(
  conditional: Pick<ConditionalChoices, 'run'>,
  cursor: number,
  index: number,
): boolean {
  return index >= cursor && conditional.run.selections[index] === undefined;
}

/** The player's own next block, for a judge at `cursor`: the first from there on that has yet to pick its branch. */
export function nextConditionalBlock(
  conditional: ConditionalChoices | undefined,
  cursor: number,
): ConditionalPlayBlock | undefined {
  if (conditional === undefined) return undefined;
  const {
    blocks,
    run: { selections },
  } = conditional;
  for (let index = cursor; index < blocks.length; index += 1) if (selections[index] === undefined) return blocks[index];
  return undefined;
}

/**
 * The chart second a judge at `cursor` stops at next: that of its next block or, in a two-player play, of a block only
 * the 1P player still has to evaluate, since its branch can move the clock.
 */
export function nextConditionalSeconds(conditional: ConditionalPlay | undefined, cursor = 0): number | undefined {
  if (conditional === undefined) return undefined;
  const {
    blocks,
    run: { selections },
    clock,
  } = conditional;
  for (let index = cursor; index < blocks.length; index += 1) {
    if (selections[index] === undefined) return blocks[index]!.seconds;
    if (clock !== undefined && clock.play.run.selections[index] === undefined) return clock.play.blocks[index]!.seconds;
  }
  return undefined;
}

/**
 * The block still ahead of a judge at `cursor` that decides whether `note` is in play: its own, also for a `#DEFAULT`
 * note that an outer block takes away with it, or the next of those that can change its place on the lane
 * ({@link ConditionalPlay.readDecidingBlocks}). `undefined` when none does.
 */
export function awaitedConditionalBlock(
  conditional: (ConditionalChoices & Pick<ConditionalPlay, 'readDecidingBlocks'>) | undefined,
  cursor: number,
  note: Pick<TimedPlayableNote | TimedLandmineNote, 'event' | 'seconds'>,
): number | undefined {
  if (conditional === undefined || cursor >= conditional.blocks.length) return undefined;
  const deciding = conditional.readDecidingBlocks?.(note);
  if (deciding !== undefined) {
    if (deciding.leaves !== undefined) return undefined;
    return deciding.blocks.find((block) => isConditionalBlockAhead(conditional, cursor, block));
  }
  const tag = note.event.prepared?.conditional;
  if (tag === undefined || !isConditionalBlockAhead(conditional, cursor, tag.block)) return undefined;
  const own = conditional.blocks[tag.block];
  if (own === undefined) return undefined;
  if (isFromBlockOn(note, own.seconds)) return tag.block;
  if (tag.branch !== own.defaultBranch) return undefined;
  for (let parent = own.parent; parent; parent = conditional.blocks[parent.block]?.parent) {
    if (!isConditionalBlockAhead(conditional, cursor, parent.block)) continue;
    if (isFromBlockOn(note, conditional.blocks[parent.block]!.seconds)) return tag.block;
  }
  return undefined;
}

/** Whether a block still ahead of a judge at `cursor` decides if `note` is in play ({@link awaitedConditionalBlock}). */
export function awaitsConditionalBlock(...input: Parameters<typeof awaitedConditionalBlock>): boolean {
  return awaitedConditionalBlock(...input) !== undefined;
}

/**
 * Whether `note` lies at or after `seconds`, where a block switches. In the judge's microseconds, as a replay's times, so
 * that rounding in the seconds of either does not part a block from the notes at its position.
 */
export function isFromBlockOn(note: { readonly seconds: number }, seconds: number): boolean {
  return toJudgeUs(note.seconds) >= toJudgeUs(seconds);
}

/**
 * Evaluates the blocks whose evaluation the judge has reached at `nowSec`, from `cursor` on, and switches their notes.
 * Returns the new cursor. `values` reads the judge's values at this point. A block past `readReversalSeconds()`, the
 * second the branches in play reverse the chart at, is never reached.
 */
export function advanceConditionalPlay(
  conditional: ConditionalPlay,
  notes: ConditionalPlayNotes,
  cursor: number,
  nowSec: number,
  readReversalSeconds: () => number | undefined,
  values: () => ConditionalPlayState,
): number {
  const {
    blocks,
    run: { selections },
    clock,
  } = conditional;
  let next = cursor;
  while (next < blocks.length) {
    // An ancestor that took another branch already closed the block.
    const evaluates = selections[next] === undefined;
    const clockAhead = clock !== undefined && clock.play.run.selections[next] === undefined;
    if (!evaluates && !clockAhead) {
      next += 1;
      continue;
    }
    const { seconds } = evaluates ? blocks[next]! : clock!.play.blocks[next]!;
    if (toJudgeUs(seconds) > toJudgeUs(readReversalSeconds() ?? Infinity)) return blocks.length;
    if (toJudgeUs(nowSec) < toJudgeUs(seconds)) break;
    // A 2P player who failed looks whether the 1P one has by now, too.
    if (clockAhead || conditional.isClosed?.() === true) clock?.reach(seconds);
    // The play ended before this block, however far a seek or a late tick runs on.
    if (isPlayClosed(conditional)) return blocks.length;
    if (evaluates) {
      evaluateConditionalBlock(conditional, notes, next, values);
      conditional.onBranchTaken?.();
    }
    next += 1;
  }
  return next;
}

/** Whether judging has stopped for every player of the play, which ends it. */
function isPlayClosed(conditional: ConditionalPlay): boolean {
  const other = conditional.clock?.play ?? conditional.shared?.second;
  if (conditional.isClosed?.() !== true || conditional.closesAlone === false) return false;
  return other === undefined || other.isClosed?.() === true;
}

/** Takes the branch block `index` picks by `values`, or the one a replay recorded, and switches the notes to it. */
function evaluateConditionalBlock(
  conditional: ConditionalPlay,
  notes: ConditionalPlayNotes,
  index: number,
  values: () => ConditionalPlayState,
): void {
  const block = conditional.blocks[index]!;
  const { seconds } = block;
  const { followRecording, forcedSelections } = conditional;
  const branch =
    forcedSelections?.[index] ??
    // A replay does not hold the conditions.
    (followRecording === undefined
      ? selectConditionalBranch({ measure: 0, branches: block.branches }, values())
      : undefined) ??
    block.defaultBranch;
  const watch = conditional.history?.follow(conditional, index);
  const switched = takeConditionalBranch(conditional, index, branch);
  switchConditionalBlocks(conditional, notes, switched, seconds);
  watch?.switched();
  if (branch !== block.defaultBranch) {
    conditional.revision = (conditional.revision ?? 0) + 1;
    layOutConditionalBranch(conditional, notes, index);
  }
  followRecording?.(index);
  if (conditional.keepsZoneLinks !== true) followZonesInPlay(conditional, notes.scorableNotes);
  watch?.settled();
}

/** Links the inner notes of the judged FREE ZONEs to those in play after a choice. */
function followZonesInPlay({ run }: ConditionalPlay, scorableNotes: readonly TimedPlayableNote[]): void {
  run.innerNotesAtStart ??= new Map(
    scorableNotes.flatMap(({ zone }) =>
      zone === undefined ? [] : [[zone, { inner: zone.inner, waiting: zone.waiting }] as const],
    ),
  );
  relinkZoneInnerNotes(scorableNotes);
}

/** Whether a tap of the run got into another FREE ZONE than the one it was linked to at the start. */
export function hasRelinkedZoneNotes({ run }: Pick<ConditionalPlay, 'run'>): boolean {
  return [...(run.innerNotesAtStart ?? [])].some(([link, atStart]) => link.inner !== atStart.inner);
}

/** Puts the notes on the clock and in the layout of the branch taken at block `index`, but for the ones judged by now. */
function layOutConditionalBranch(conditional: ConditionalPlay, notes: ConditionalPlayNotes, index: number): void {
  // The other player's notes judged before the clock moves stay where they were judged, too.
  const { shared } = conditional;
  if (shared !== undefined && conditional.rebuildTiming !== undefined)
    holdJudgedNotes(shared.second, shared.secondNotes, conditional.blocks[index]!.seconds);
  retimeConditionalNotes(conditional, notes, index);
}

/** Puts the notes on the clock of the branches taken, from block `index` on or from the start, and back in time order. */
function retimeConditionalNotes(conditional: ConditionalPlay, notes: ConditionalPlayNotes, index?: number): void {
  // Only the 1P player's branches move the clock of a two-player play.
  if (conditional.clock === undefined) conditional.rebuildTiming?.(index);
  conditional.settleNotes?.(notes, index);
  if (conditional.clock !== undefined) return;
  for (const list of conditional.shared?.lists ?? [notes]) {
    orderNotesByTime(list);
    rewindDummyNotes(list.dummyNotes);
  }
}

/**
 * The lane of `note` and its place in the chart, which the versions of a note in several branches share. Neither its time
 * nor its beat tells: a branch can have a clock of its own, and in a two-player play the 1P player's branch moves both.
 */
export function chartPlaceOf({ channel, event }: Pick<TimedPlayableNote, 'channel' | 'event'>): string {
  const { measure, position } = event;
  return `${channel}/${measure}/${position[0] / position[1]}`;
}

/** Whether `note`, at or after a block's `seconds`, was judged before that block switched. */
function isJudgedEarly(note: TimedPlayableNote | TimedLandmineNote, seconds: number): boolean {
  return isFromBlockOn(note, seconds) && isJudgedInPlay(note);
}

/** Whether `note` is in play and judged, also by a BAD that left it on the lane (`RulesetConfig.oneMissPerNote`). */
export function isJudgedInPlay(
  note: Pick<TimedPlayableNote | TimedLandmineNote, 'judged' | 'conditionalHidden'> &
    Pick<Partial<TimedPlayableNote>, 'missIsBad'>,
): boolean {
  return (note.judged === true || note.missIsBad === true) && note.conditionalHidden !== true;
}

/** Marks the notes judged ahead of `seconds`, where the clock is about to move, to stay where they were judged. */
function holdJudgedNotes(conditional: ConditionalPlay, notes: ConditionalPlayNotes, seconds: number): void {
  for (const list of [notes.scorableNotes, collectZoneInnerNotes(notes.scorableNotes), notes.landmineNotes]) {
    for (const note of list) {
      if (!isJudgedEarly(note, seconds) || conditional.run.earlyHeads.has(note)) continue;
      conditional.run.earlyHeads.set(note, 'hold');
    }
  }
}

/**
 * Selects `branch` for block `index` and closes the blocks nested in its other branches. Returns the branch each block
 * that leaves its default takes, by block.
 */
function takeConditionalBranch(conditional: ConditionalPlay, index: number, branch: number): Map<number, number> {
  const {
    blocks,
    run: { selections },
  } = conditional;
  const switched = new Map<number, number>();
  const take = (at: number, taken: number): void => {
    selections[at] = taken;
    if (taken !== blocks[at]!.defaultBranch) switched.set(at, taken);
  };
  take(index, branch);
  // A block comes after the one it is nested in.
  for (let child = index + 1; child < blocks.length; child += 1) {
    if (selections[child] !== undefined || closingConditionalBlock(conditional, child) === undefined) continue;
    // A replay holds no branches to count, but what the block closed with.
    const recorded = conditional.followRecording === undefined ? undefined : conditional.forcedSelections?.[child];
    take(child, recorded ?? blocks[child]!.branches.length);
    blocks[child]!.seconds = blocks[index]!.seconds;
  }
  return switched;
}

/** Switches the notes of `switched` (the branch each block takes, by block) from chart second `seconds` on. */
function switchConditionalBlocks(
  conditional: ConditionalPlay,
  notes: ConditionalPlayNotes,
  switched: ReadonlyMap<number, number>,
  seconds: number,
): void {
  if (switched.size === 0) return;
  const leaves = (tag: BeMusicConditionalTag | undefined): boolean =>
    tag !== undefined && switched.has(tag.block) && tag.branch === conditional.blocks[tag.block]!.defaultBranch;
  const enters = (tag: BeMusicConditionalTag | undefined): boolean =>
    tag !== undefined && switched.get(tag.block) === tag.branch;
  // A note that leaves play counts as judged, as nothing; the notes drawn only (`judges` false) are not judged.
  const visit = (note: TimedPlayableNote | TimedLandmineNote, judges: boolean): void => {
    if (!isFromBlockOn(note, seconds)) return;
    const tag = note.event.prepared?.conditional;
    if (enters(tag)) {
      delete note.conditionalHidden;
      if (judges) note.judged = false;
    } else if (leaves(tag)) {
      note.conditionalHidden = true;
      if (judges) note.judged = true;
    }
  };
  // A press inside the early window can precede the switch. Keep its original tail too.
  const occupied = new Set<string>();
  const judgedEarly = (note: TimedPlayableNote | TimedLandmineNote): boolean => isJudgedEarly(note, seconds);
  for (const note of notes.scorableNotes) {
    if (!judgedEarly(note)) continue;
    if (leaves(note.event.prepared?.conditional)) {
      occupied.add(chartPlaceOf(note));
      conditional.run.heardEarly.add(laneObjectKey(note.event));
      conditional.run.earlyHeads.set(note, 'keep');
    } else if (!conditional.run.earlyHeads.has(note)) {
      conditional.run.earlyHeads.set(note, 'hold');
    }
  }
  // The inner notes of a judged FREE ZONE are judged with their zone, not as notes of their own.
  const zoneInnerNotes = collectZoneInnerNotes(notes.scorableNotes);
  for (const note of zoneInnerNotes) {
    if (judgedEarly(note)) conditional.run.earlyHeads.set(note, 'hold');
  }
  for (const note of notes.landmineNotes) {
    const block = note.event.prepared?.conditional?.block;
    if (judgedEarly(note) && (block === undefined || !switched.has(block))) {
      conditional.run.earlyHeads.set(note, 'hold');
    }
  }
  for (const note of notes.scorableNotes) {
    if (conditional.run.earlyHeads.has(note)) continue;
    if (enters(note.event.prepared?.conditional) && occupied.has(chartPlaceOf(note))) {
      conditional.run.earlyHeads.set(note, 'omit');
      continue;
    }
    visit(note, true);
  }
  for (const note of notes.landmineNotes) visit(note, true);
  for (const note of notes.invisibleNotes) visit(note, true);
  for (const note of notes.dummyNotes ?? []) visit(note, false);
  for (const note of notes.freeZoneNotes ?? []) visit(note, false);
  for (const note of zoneInnerNotes) visit(note, false);
}

/**
 * Whether the sound of `event` at `seconds` plays: always for an untagged sound; before its block's time only for the
 * `#DEFAULT` branch; from it on only for the branch its block took, once taken. An object that made way to the note of a
 * branch sounds in the background, unless a press ahead of the block sounded it.
 */
export function isConditionalSoundPlayed(
  conditional: ConditionalPlay | undefined,
  event: BeMusicEvent,
  seconds: number,
): boolean {
  if (conditional === undefined) return true;
  const { heardEarly, soundsInPlay } = conditional.run;
  if (heardEarly.size > 0 && heardEarly.has(laneObjectKey(event))) return false;
  const settled = soundsInPlay.get(event);
  if (settled !== undefined) return settled;
  const tag = event.prepared?.conditional;
  if (tag === undefined) return true;
  const block = conditional.blocks[tag.block];
  if (block === undefined) return false;
  if (!isFromBlockOn({ seconds }, block.seconds)) return tag.branch === block.defaultBranch;
  return conditional.run.selections[tag.block] === tag.branch;
}

/**
 * Whether a change of `tag` at `seconds` applies to the play as it stands: as {@link isConditionalSoundPlayed}, but a
 * block yet to pick counts as its `#DEFAULT` branch.
 */
export function isConditionalChangeInPlay(
  conditional: ConditionalChoices,
  tag: BeMusicConditionalTag | undefined,
  seconds: number,
): boolean {
  if (tag === undefined) return true;
  const block = conditional.blocks[tag.block];
  if (block === undefined) return false;
  const selected = isFromBlockOn({ seconds }, block.seconds) ? conditional.run.selections[tag.block] : undefined;
  return (selected ?? block.defaultBranch) === tag.branch;
}

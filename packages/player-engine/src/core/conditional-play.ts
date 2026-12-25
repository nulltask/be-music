import { collectZoneInnerNotes } from './judged-zones.ts';
import {
  selectConditionalBranch,
  type ConditionalBranch,
  type ConditionalPlayState,
  type ResolvedChart,
} from '@be-music/chart-model';
import type { BMSConditionalBlock, BeMusicConditionalTag } from '@be-music/chart-source';
import { baselineBranch } from './conditional-branches.ts';
import { resolveMissCount } from '../ruleset/clear-lamp.ts';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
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
  readonly branches: readonly ConditionalBranch[];
  /** The `#DEFAULT` branch's index. */
  readonly defaultBranch: number;
}

/** The `#CONDITIONAL` blocks of a play and what their conditions read besides the judge's own values. */
export interface ConditionalPlay {
  reversal?: { point: ResolvedChart['reversal']; deadline?: number };
  scrollModifierChanged?: boolean;
  revision?: number;
  rebuildTiming?: (block?: number) => void;
  /** The end of a PRACTICE range on the clock of the branches taken. */
  endSeconds?: number;
  /** The second the text of the branches taken holds a play open until; unset before any branch is taken. */
  textEndSeconds?: number;
  /**
   * Where the play ends by the branches taken so far (`conditional-end.ts`). A host that waits for its last sound
   * (`hostWaitsForSounds`) also waits for the blocks that can still bring one in.
   */
  playEndSeconds?: (hostWaitsForSounds?: boolean) => number;
  readonly blocks: readonly ConditionalPlayBlock[];
  /** The blocks' own seconds on the chart's default clock, to start again from. */
  readonly startSeconds: readonly number[];
  /** `LAMP`: the clear lamp of the player's best on the chart when play started (`PlayerOptions.conditionalLamp`). */
  readonly lamp: number;
  /** `AUTO`: the play is AUTO play. */
  readonly auto: boolean;
  /** The note count `RATE` is measured against: the chart's notes with its `#DEFAULT` branches. */
  readonly noteCount: number;
  /**
   * The notes judged before a block at or before them switched. A branch's tempo leaves them where they were judged
   * (`hold`); a `#DEFAULT` one also stays in the layout of the branch taken (`keep`), in place of that branch's note
   * there (`omit`).
   */
  earlyHeads?: Map<TimedPlayableNote | TimedLandmineNote, 'hold' | 'keep' | 'omit'>;
  /** The long notes let go before their tail. A branch's tempo leaves the tail at the second it was judged against. */
  judgedTails?: Set<TimedPlayableNote>;
  /**
   * The branch each block took, by block, filled in as the play evaluates them. A replay gives them instead
   * ({@link forcedSelections}).
   */
  readonly selections: Array<number | undefined>;
  /** The branches a replay recorded: a block takes these and is not evaluated. */
  readonly forcedSelections?: ReadonlyArray<number | undefined>;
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
      branches: block.branches,
      ...(block.parent ? { parent: block.parent } : {}),
      defaultBranch: baselineBranch(blocks, index) ?? 0,
    };
  });
}

/** The {@link ConditionalPlay} of a play on `resolved`, or `undefined` when `blocks` is empty. */
export function createConditionalPlay(
  blocks: ReadonlyArray<BMSConditionalBlock> | undefined,
  resolved: Pick<ResolvedChart, 'beatResolver' | 'timing'>,
  scorableNotes: readonly TimedPlayableNote[],
  options: { lamp?: number; auto: boolean; forcedSelections?: ReadonlyArray<number | undefined> },
): ConditionalPlay | undefined {
  if (blocks === undefined || blocks.length === 0) return undefined;
  const playBlocks = resolveConditionalPlayBlocks(blocks, resolved);
  let noteCount = 0;
  for (const note of scorableNotes) if (!isDormantConditionalTag(note.event.conditional, playBlocks)) noteCount += 1;
  return {
    blocks: playBlocks,
    startSeconds: playBlocks.map((block) => block.seconds),
    lamp: options.lamp ?? 0,
    auto: options.auto,
    noteCount,
    selections: playBlocks.map(() => undefined),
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

/** The values a condition reads, from the judge's summary and combo. */
export function conditionalPlayValues(
  conditional: Pick<ConditionalPlay, 'lamp' | 'auto' | 'noteCount'>,
  summary: JudgeCoreSummary,
  combo: number,
  maxCombo: number,
): ConditionalPlayState {
  return {
    SCORE: summary.exScore,
    RATE: conditional.noteCount > 0 ? (summary.exScore / (conditional.noteCount * 2)) * 100 : 0,
    COMBO: combo,
    MAXCOMBO: maxCombo,
    PGREAT: summary.perfect,
    GREAT: summary.great,
    GOOD: summary.good,
    BAD: summary.bad,
    POOR: summary.poor + summary.emptyPoor,
    MISS: resolveMissCount(summary),
    GAUGE: summary.gauge?.current ?? 0,
    LAMP: conditional.lamp,
    AUTO: conditional.auto ? 1 : 0,
  };
}

/**
 * Puts the notes in their state at the start of play: the `#DEFAULT` branches' notes shown and live, the others judged
 * and hidden. Clears the blocks' selections. Call it before counting the notes left to judge.
 */
export function resetConditionalPlay(conditional: ConditionalPlay, notes: ConditionalPlayNotes): void {
  conditional.selections.fill(undefined);
  conditional.blocks.forEach((block, index) => {
    block.seconds = conditional.startSeconds[index]!;
  });
  conditional.revision = (conditional.revision ?? 0) + 1;
  conditional.earlyHeads?.clear();
  conditional.judgedTails?.clear();
  delete conditional.textEndSeconds;
  retimeConditionalNotes(conditional, notes);
  const reset = (note: TimedPlayableNote | TimedLandmineNote, judges: boolean): void => {
    if (note.event.conditional === undefined) return;
    if (isDormantConditionalTag(note.event.conditional, conditional.blocks)) {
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
  for (const note of collectZoneInnerNotes(notes.scorableNotes)) reset(note, false);
}

/**
 * Where a new judge picks the blocks up from: a judge built partway (AUTO taking the lanes over) carries on after the
 * blocks already taken; a judge built before any was taken puts the notes in their starting state first
 * ({@link resetConditionalPlay}). Returns the judge's first block to evaluate.
 */
export function startConditionalPlay(conditional: ConditionalPlay, notes: ConditionalPlayNotes): number {
  let taken = 0;
  while (taken < conditional.selections.length && conditional.selections[taken] !== undefined) taken += 1;
  if (taken === 0) resetConditionalPlay(conditional, notes);
  return taken;
}

/**
 * The block that closed block `index`: the outermost ancestor that took another branch than the one `index` is in, or
 * `undefined` while `index` can still be evaluated. A closed block takes none of its branches, from the second its
 * ancestor took effect.
 */
export function closingConditionalBlock(
  conditional: Pick<ConditionalPlay, 'blocks' | 'selections'>,
  index: number,
): number | undefined {
  let closing: number | undefined;
  for (let parent = conditional.blocks[index]?.parent; parent; parent = conditional.blocks[parent.block]?.parent) {
    const selected = conditional.selections[parent.block];
    if (selected !== undefined && selected !== parent.branch) closing = parent.block;
  }
  return closing;
}

/** Whether block `index` has yet to pick its branch, for a judge at `cursor` ({@link advanceConditionalPlay}). */
export function isConditionalBlockAhead(
  conditional: Pick<ConditionalPlay, 'selections'>,
  cursor: number,
  index: number,
): boolean {
  return index >= cursor && conditional.selections[index] === undefined;
}

/** Whether a block still ahead of a judge at `cursor` decides if `note` is in play. */
export function awaitsConditionalBlock(
  conditional: Pick<ConditionalPlay, 'blocks' | 'selections'> | undefined,
  cursor: number,
  note: Pick<TimedPlayableNote | TimedLandmineNote, 'event' | 'seconds'>,
): boolean {
  const index = note.event.conditional?.block;
  if (conditional === undefined || index === undefined || !isConditionalBlockAhead(conditional, cursor, index))
    return false;
  const block = conditional.blocks[index];
  return block !== undefined && note.seconds >= block.seconds;
}

/** What switching a block's notes does to the judge's own bookkeeping. */
export interface ConditionalSwitchHooks {
  /** A note of the branch taken comes into play: it was judged and is not anymore. */
  wake(note: TimedPlayableNote | TimedLandmineNote, list: 'scorable' | 'landmine' | 'invisible'): void;
  /** A `#DEFAULT` note leaves play: mark it judged as nothing. Returns nothing; a judged note is left alone. */
  retire(note: TimedPlayableNote | TimedLandmineNote, list: 'scorable' | 'landmine' | 'invisible'): void;
}

/**
 * Evaluates the blocks whose evaluation the judge has reached at `nowSec`, from `cursor` on, and switches their notes.
 * Returns the new cursor. `values` reads the judge's values at this point.
 */
export function advanceConditionalPlay(
  conditional: ConditionalPlay,
  notes: ConditionalPlayNotes,
  cursor: number,
  nowSec: number,
  values: () => ConditionalPlayState,
  hooks: ConditionalSwitchHooks,
): number {
  let next = cursor;
  while (next < conditional.blocks.length) {
    // An ancestor that took another branch already closed the block.
    if (conditional.selections[next] !== undefined) {
      next += 1;
      continue;
    }
    const block = conditional.blocks[next]!;
    if (conditional.reversal?.point && block.seconds > conditional.reversal.point.seconds)
      return conditional.blocks.length;
    if (toJudgeUs(nowSec) < toJudgeUs(block.seconds)) break;
    const branch =
      conditional.forcedSelections?.[next] ??
      selectConditionalBranch({ measure: 0, branches: block.branches }, values()) ??
      block.defaultBranch;
    switchConditionalBlocks(conditional, notes, takeConditionalBranch(conditional, next, branch), block.seconds, hooks);
    if (branch !== block.defaultBranch) {
      conditional.revision = (conditional.revision ?? 0) + 1;
      retimeConditionalNotes(conditional, notes, next);
    }
    next += 1;
  }
  return next;
}

/** Puts the notes on the clock of the branches taken, from block `index` on or from the start, and back in time order. */
function retimeConditionalNotes(conditional: ConditionalPlay, notes: ConditionalPlayNotes, index?: number): void {
  conditional.rebuildTiming?.(index);
  orderNotesByTime(notes);
  rewindDummyNotes(notes.dummyNotes);
}

/**
 * Selects `branch` for block `index` and closes the blocks nested in its other branches. Returns the branch each block
 * that leaves its default takes, by block.
 */
function takeConditionalBranch(conditional: ConditionalPlay, index: number, branch: number): Map<number, number> {
  const { blocks, selections } = conditional;
  const switched = new Map<number, number>();
  const take = (at: number, taken: number): void => {
    selections[at] = taken;
    if (taken !== blocks[at]!.defaultBranch) switched.set(at, taken);
  };
  take(index, branch);
  // A block comes after the one it is nested in.
  for (let child = index + 1; child < blocks.length; child += 1) {
    if (selections[child] !== undefined || closingConditionalBlock(conditional, child) === undefined) continue;
    take(child, blocks[child]!.branches.length);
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
  hooks: ConditionalSwitchHooks,
): void {
  if (switched.size === 0) return;
  const leaves = (tag: BeMusicConditionalTag | undefined): boolean =>
    tag !== undefined && switched.has(tag.block) && tag.branch === conditional.blocks[tag.block]!.defaultBranch;
  const enters = (tag: BeMusicConditionalTag | undefined): boolean =>
    tag !== undefined && switched.get(tag.block) === tag.branch;
  const visit = (
    note: TimedPlayableNote | TimedLandmineNote,
    list: 'scorable' | 'landmine' | 'invisible' | undefined,
  ): void => {
    if (note.seconds < seconds) return;
    const tag = note.event.conditional;
    if (enters(tag)) {
      delete note.conditionalHidden;
      if (list !== undefined) hooks.wake(note, list);
    } else if (leaves(tag)) {
      note.conditionalHidden = true;
      if (list !== undefined) hooks.retire(note, list);
    }
  };
  // A press inside the early window can precede the switch. Keep its original tail too.
  const occupied = new Set<string>();
  const slot = (note: TimedPlayableNote) => note.channel + '/' + note.beat;
  const judgedEarly = (note: TimedPlayableNote | TimedLandmineNote): boolean =>
    note.seconds >= seconds && note.judged && !note.conditionalHidden;
  for (const note of notes.scorableNotes) {
    if (!judgedEarly(note)) continue;
    if (leaves(note.event.conditional)) {
      occupied.add(slot(note));
      (conditional.earlyHeads ??= new Map()).set(note, 'keep');
    } else if (conditional.earlyHeads?.has(note) !== true) {
      (conditional.earlyHeads ??= new Map()).set(note, 'hold');
    }
  }
  // The inner notes of a judged FREE ZONE are judged with their zone, not as notes of their own.
  const zoneInnerNotes = collectZoneInnerNotes(notes.scorableNotes);
  for (const note of zoneInnerNotes) {
    if (judgedEarly(note)) (conditional.earlyHeads ??= new Map()).set(note, 'hold');
  }
  for (const note of notes.landmineNotes) {
    const block = note.event.conditional?.block;
    if (judgedEarly(note) && (block === undefined || !switched.has(block))) {
      (conditional.earlyHeads ??= new Map()).set(note, 'hold');
    }
  }
  for (const note of notes.scorableNotes) {
    if (conditional.earlyHeads?.has(note)) continue;
    if (enters(note.event.conditional) && occupied.has(slot(note))) {
      conditional.earlyHeads!.set(note, 'omit');
      continue;
    }
    visit(note, 'scorable');
  }
  for (const note of notes.landmineNotes) visit(note, 'landmine');
  for (const note of notes.invisibleNotes) visit(note, 'invisible');
  for (const note of notes.dummyNotes ?? []) visit(note, undefined);
  for (const note of zoneInnerNotes) visit(note, undefined);
}

/**
 * Whether a sound of `tag` at `seconds` plays: always for an untagged sound; before its block's time only for the
 * `#DEFAULT` branch; from it on only for the branch its block took, once taken.
 */
export function isConditionalSoundPlayed(
  conditional: ConditionalPlay | undefined,
  tag: BeMusicConditionalTag | undefined,
  seconds: number,
): boolean {
  if (tag === undefined || conditional === undefined) return true;
  const block = conditional.blocks[tag.block];
  if (block === undefined) return false;
  if (seconds < block.seconds) return tag.branch === block.defaultBranch;
  return conditional.selections[tag.block] === tag.branch;
}

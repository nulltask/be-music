import {
  findConditionalDefaultBranch,
  selectConditionalBranch,
  type ConditionalBranch,
  type ConditionalPlayState,
  type ResolvedChart,
} from '@be-music/chart-model';
import type { BMSConditionalBlock, BeMusicConditionalTag } from '@be-music/chart-source';
import { resolveMissCount } from '../ruleset/clear-lamp.ts';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import type { JudgeCoreSummary } from './judge-core-types.ts';

/*
 * KaleidBeat's `#CONDITIONAL` blocks during play. A block is evaluated from the play's values when the judge reaches
 * {@link CONDITIONAL_LOOKAHEAD_SECONDS} before its time, so the notes and sounds of the branch taken are in place before
 * they come into reach. From the block's time on, the notes of the branch taken replace those of its `#DEFAULT`
 * branch; before it, the `#DEFAULT` branch's notes play and the others never do. The other branches' notes start
 * dormant: judged already, hidden, and not counted.
 */

/** How long before a block's time the judge evaluates it: longer than any early window and the audio lead. */
export const CONDITIONAL_LOOKAHEAD_SECONDS = 0.5;

/** A `#CONDITIONAL` block of a play: when it takes effect and its branches. */
export interface ConditionalPlayBlock {
  /** Chart second the branch taken replaces the default from. */
  readonly seconds: number;
  readonly branches: readonly ConditionalBranch[];
  /** The `#DEFAULT` branch's index. */
  readonly defaultBranch: number;
}

/**
 * The `#CONDITIONAL` blocks as one player plays them, and what their conditions read besides the judge's own values. In
 * a two-player play each player has their own: they take their branches by their own values.
 */
export interface ConditionalPlay {
  readonly blocks: readonly ConditionalPlayBlock[];
  /** `LAMP`: the clear lamp of the player's best on the chart when play started (`PlayerOptions.conditionalLamp`). */
  readonly lamp: number;
  /** `AUTO`: the play is AUTO play. */
  readonly auto: boolean;
  /** The note count `RATE` is measured against: the player's notes with the `#DEFAULT` branches. */
  readonly noteCount: number;
  /**
   * The branch each block took, by block, filled in as the play evaluates them. A replay gives them instead
   * ({@link forcedSelections}).
   */
  readonly selections: Array<number | undefined>;
  /** The branches a replay recorded: a block takes these and is not evaluated. */
  readonly forcedSelections?: ReadonlyArray<number | undefined>;
}

/** The notes a {@link ConditionalPlay} switches on and off. */
export interface ConditionalPlayNotes {
  readonly scorableNotes: readonly TimedPlayableNote[];
  readonly landmineNotes: readonly TimedLandmineNote[];
  readonly invisibleNotes: readonly TimedPlayableNote[];
  readonly dummyNotes?: readonly TimedPlayableNote[];
}

/** The blocks of `blocks` timed on `resolved` (the play's chart). */
export function resolveConditionalPlayBlocks(
  blocks: ReadonlyArray<BMSConditionalBlock>,
  resolved: Pick<ResolvedChart, 'beatResolver' | 'timing'>,
): ConditionalPlayBlock[] {
  return blocks.map((block) => {
    const measure = Math.floor(block.measure);
    const beat = resolved.beatResolver.measureToBeat(measure, block.measure - measure);
    return {
      seconds: resolved.timing.beatToSeconds(beat),
      branches: block.branches,
      defaultBranch: findConditionalDefaultBranch(block) ?? 0,
    };
  });
}

/**
 * The {@link ConditionalPlay} of the player whose notes are `scorableNotes`, on `resolved`, or `undefined` when `blocks`
 * is empty.
 */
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
    const block = conditional.blocks[next]!;
    if (nowSec < block.seconds - CONDITIONAL_LOOKAHEAD_SECONDS) break;
    const forced = conditional.forcedSelections?.[next];
    const branch =
      forced ?? selectConditionalBranch({ measure: 0, branches: block.branches }, values()) ?? block.defaultBranch;
    conditional.selections[next] = branch;
    switchConditionalBlock(conditional, notes, next, branch, hooks);
    next += 1;
  }
  return next;
}

function switchConditionalBlock(
  conditional: ConditionalPlay,
  notes: ConditionalPlayNotes,
  blockIndex: number,
  branch: number,
  hooks: ConditionalSwitchHooks,
): void {
  const block = conditional.blocks[blockIndex]!;
  if (branch === block.defaultBranch) return;
  const visit = (
    note: TimedPlayableNote | TimedLandmineNote,
    list: 'scorable' | 'landmine' | 'invisible' | undefined,
  ): void => {
    const tag = note.event.conditional;
    if (tag === undefined || tag.block !== blockIndex || note.seconds < block.seconds) return;
    if (tag.branch === branch) {
      delete note.conditionalHidden;
      if (list !== undefined) hooks.wake(note, list);
    } else if (tag.branch === block.defaultBranch) {
      note.conditionalHidden = true;
      if (list !== undefined) hooks.retire(note, list);
    }
  };
  for (const note of notes.scorableNotes) visit(note, 'scorable');
  for (const note of notes.landmineNotes) visit(note, 'landmine');
  for (const note of notes.invisibleNotes) visit(note, 'invisible');
  for (const note of notes.dummyNotes ?? []) visit(note, undefined);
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

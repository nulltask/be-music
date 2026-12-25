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
import { toJudgeUs } from './judge-core-score.ts';

/** A `#CONDITIONAL` block of a play: when it takes effect and its branches. */
export interface ConditionalPlayBlock {
  readonly parent?: BeMusicConditionalTag;
  /** Chart second the branch taken replaces the default from. */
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
  endSeconds?: number;
  readonly blocks: readonly ConditionalPlayBlock[];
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
  conditional.revision = (conditional.revision ?? 0) + 1;
  conditional.rebuildTiming?.();
  conditional.earlyHeads?.clear();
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
    if (conditional.reversal?.point && block.seconds > conditional.reversal.point.seconds)
      return conditional.blocks.length;
    if (toJudgeUs(nowSec) < toJudgeUs(block.seconds)) break;
    const forced = conditional.forcedSelections?.[next];
    const branch =
      block.parent && conditional.selections[block.parent.block] !== block.parent.branch
        ? block.branches.length
        : (forced ??
          selectConditionalBranch({ measure: 0, branches: block.branches }, values()) ??
          block.defaultBranch);
    conditional.selections[next] = branch;
    switchConditionalBlock(conditional, notes, next, branch, hooks);
    if (branch !== block.defaultBranch) {
      conditional.revision = (conditional.revision ?? 0) + 1;
      conditional.rebuildTiming?.(next);
    }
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
  // A press inside the early window can precede the switch. Keep its original tail too.
  const occupied = new Set<string>();
  const slot = (note: TimedPlayableNote) => note.channel + '/' + note.beat;
  const judgedEarly = (note: TimedPlayableNote | TimedLandmineNote): boolean =>
    note.seconds >= block.seconds && note.judged && !note.conditionalHidden;
  for (const note of notes.scorableNotes) {
    if (!judgedEarly(note)) continue;
    const tag = note.event.conditional;
    if (tag?.block === blockIndex && tag.branch === block.defaultBranch) {
      occupied.add(slot(note));
      (conditional.earlyHeads ??= new Map()).set(note, 'keep');
    } else if (conditional.earlyHeads?.has(note) !== true) {
      (conditional.earlyHeads ??= new Map()).set(note, 'hold');
    }
  }
  for (const note of notes.landmineNotes) {
    if (judgedEarly(note) && note.event.conditional?.block !== blockIndex) {
      (conditional.earlyHeads ??= new Map()).set(note, 'hold');
    }
  }
  for (const note of notes.scorableNotes) {
    if (conditional.earlyHeads?.has(note)) continue;
    const tag = note.event.conditional;
    if (tag?.block === blockIndex && tag.branch === branch && occupied.has(slot(note))) {
      conditional.earlyHeads!.set(note, 'omit');
      continue;
    }
    visit(note, 'scorable');
  }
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

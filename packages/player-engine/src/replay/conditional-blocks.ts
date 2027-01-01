import type { ReplayNote } from './format.ts';
import {
  expectFields,
  expectFiniteNumber,
  expectNonNegativeInteger,
  ReplayParseError,
  type FieldNames,
} from './parse.ts';

/** A KaleidBeat `#CONDITIONAL` block of a replay's chart. */
export interface ReplayConditionalBlock {
  /** Chart µs from which the branch taken replaces the default; before it the default branch's notes are played. */
  timeUs: number;
  /** The index of the block's `#DEFAULT` branch. */
  defaultBranch: number;
  /** The branch the play took; absent when the play ended before the block was evaluated. */
  branch?: number;
  /**
   * In a two-player play, the block as the 2P player played it; `branch` and `timeUs` are then the 1P player's. Its
   * `timeUs` is present when it differs: a nested block closes with the choice that left its branch. Absent in other
   * plays.
   */
  secondPlayer?: { branch?: number; timeUs?: number; earlierTimes?: ReplayBlockTime[] };
  /** The branch of another block the block is nested in: it closes, untaken, when that one takes another branch. */
  parent?: { block: number; branch: number };
  /**
   * When the block was due before `timeUs`, the first time first: a branch's tempo moves the blocks behind it, and the
   * choice that closes a nested block does so at its own time. Without the times that no press before the next choice
   * was near enough to tell apart. A press waits for a block by when it is due.
   */
  earlierTimes?: ReplayBlockTime[];
  /**
   * The LR2 negative-BPM reversal the chart had until this block, where the branch taken changed it: its chart µs, or no
   * `timeUs` when there was none. `chart.reversalTimeUs` is the one after the last block. An input before the block was
   * judged by the reversal of then: LR2 has no mine at or past it.
   */
  previousReversal?: { timeUs?: number };
}

/** The chart µs a `#CONDITIONAL` block was due at until the choice at block `until`. */
export interface ReplayBlockTime {
  timeUs: number;
  until: number;
}

/**
 * The `#CONDITIONAL` blocks that have a say in whether a note is in play. The choice at `leaves` left it out for good:
 * from then on none has.
 */
export interface ReplayDecidingBlocks {
  blocks: number[];
  leaves?: number;
}

/** What the choice at a `#CONDITIONAL` block did to a note besides switching it by its tag. */
export interface ReplayNoteChange {
  block: number;
  /** In a two-player play: the 1P player's choice did it to a note of the 2P player, whose clock is theirs. */
  clock?: true;
  /** Where the note is from the choice on, and its tail when it has one. A tail at the head makes it a tap. */
  timeUs?: number;
  endTimeUs?: number;
  /** Whether the note is in play from the choice on. */
  inPlay?: boolean;
}

/**
 * The branch `block` took for the player of the lane `channel`; `undefined` when the play never evaluated it for them.
 */
export function resolveReplayConditionalBranch(
  block: Pick<ReplayConditionalBlock, 'branch' | 'secondPlayer'>,
  channel: string,
): number | undefined {
  return block.secondPlayer !== undefined && channel.startsWith('2') ? block.secondPlayer.branch : block.branch;
}

/** Whether `note` is part of the chart with its `#DEFAULT` branches, the chart the fingerprints are taken of. */
export function isReplayDefaultNote(
  note: Pick<ReplayNote, 'conditional'>,
  blocks: readonly ReplayConditionalBlock[] | undefined,
): boolean {
  const tag = note.conditional;
  return tag === undefined || blocks?.[tag.block]?.defaultBranch === tag.branch;
}

/**
 * Whether the play played `note`: every note outside a `#CONDITIONAL` branch, a `#DEFAULT` note before its block's time,
 * and from its time on a note of the branch the block took for the player of the note's lane (the default when the play
 * never evaluated it).
 */
export function isReplayNotePlayed(
  note: Pick<ReplayNote, 'channel' | 'conditional' | 'timeUs'>,
  blocks: readonly ReplayConditionalBlock[] | undefined,
): boolean {
  const tag = note.conditional;
  if (tag === undefined) return true;
  const block = blocks?.[tag.block];
  if (block === undefined) return false;
  const player = tag.clock === true ? block : readPlayerBlock(block, note.channel);
  const branch = note.timeUs < player.timeUs ? undefined : player.branch;
  return tag.branch === (branch ?? block.defaultBranch);
}

/**
 * The notes of a replay's chart the play played ({@link isReplayNotePlayed}). `chart.notes` holds the notes of every
 * `#CONDITIONAL` branch, so what asks about the play reads this list.
 */
export function listReplayNotesPlayed<Note extends Parameters<typeof isReplayNotePlayed>[0]>({
  notes,
  conditionalBlocks,
}: {
  readonly notes: readonly Note[];
  readonly conditionalBlocks?: readonly ReplayConditionalBlock[] | undefined;
}): readonly Note[] {
  return conditionalBlocks === undefined ? notes : notes.filter((note) => isReplayNotePlayed(note, conditionalBlocks));
}

/** `block` as the player of the lane `channel` played it. */
function readPlayerBlock(
  { timeUs, branch, secondPlayer }: ReplayConditionalBlock,
  channel: string,
): { readonly timeUs: number; readonly branch: number | undefined } {
  return secondPlayer !== undefined && channel.startsWith('2')
    ? { timeUs: secondPlayer.timeUs ?? timeUs, branch: secondPlayer.branch }
    : { timeUs, branch };
}

const BLOCK_FIELDS: FieldNames<ReplayConditionalBlock> = {
  timeUs: true,
  defaultBranch: true,
  branch: true,
  secondPlayer: true,
  previousReversal: true,
  parent: true,
  earlierTimes: true,
};
type SecondPlayerBlock = NonNullable<ReplayConditionalBlock['secondPlayer']>;
const SECOND_PLAYER_BLOCK_FIELDS: FieldNames<SecondPlayerBlock> = {
  branch: true,
  timeUs: true,
  earlierTimes: true,
};
const BLOCK_TIME_FIELDS: FieldNames<ReplayBlockTime> = { timeUs: true, until: true };
type ParentBranch = NonNullable<ReplayConditionalBlock['parent']>;
const PARENT_BRANCH_FIELDS: FieldNames<ParentBranch> = { block: true, branch: true };
const DECIDING_BLOCKS_FIELDS: FieldNames<ReplayDecidingBlocks> = { blocks: true, leaves: true };
const NOTE_CHANGE_FIELDS: FieldNames<ReplayNoteChange> = {
  block: true,
  clock: true,
  timeUs: true,
  endTimeUs: true,
  inPlay: true,
};
type PreviousReversal = NonNullable<ReplayConditionalBlock['previousReversal']>;
const PREVIOUS_REVERSAL_FIELDS: FieldNames<PreviousReversal> = { timeUs: true };
type ConditionalTag = NonNullable<ReplayNote['conditional']>;
const CONDITIONAL_TAG_FIELDS: FieldNames<ConditionalTag> = {
  block: true,
  branch: true,
  clock: true,
  alternate: true,
};

/** Reads `chart.conditionalBlocks`. Throws {@link ReplayParseError} on structural problems. */
export function parseConditionalBlocks(value: unknown): ReplayConditionalBlock[] {
  if (!Array.isArray(value)) throw new ReplayParseError('chart.conditionalBlocks: expected an array');
  return value.map((entry, index) => {
    const path = `chart.conditionalBlocks[${index}]`;
    const record = expectFields<ReplayConditionalBlock>(entry, path, BLOCK_FIELDS);
    const block: ReplayConditionalBlock = {
      timeUs: expectFiniteNumber(record.timeUs, `${path}.timeUs`),
      defaultBranch: expectNonNegativeInteger(record.defaultBranch, `${path}.defaultBranch`),
    };
    if (record.branch !== undefined) block.branch = expectNonNegativeInteger(record.branch, `${path}.branch`);
    if (record.secondPlayer !== undefined) {
      const { branch, timeUs, earlierTimes } = expectFields<SecondPlayerBlock>(
        record.secondPlayer,
        `${path}.secondPlayer`,
        SECOND_PLAYER_BLOCK_FIELDS,
      );
      block.secondPlayer = {
        ...(branch !== undefined ? { branch: expectNonNegativeInteger(branch, `${path}.secondPlayer.branch`) } : {}),
        ...(timeUs !== undefined ? { timeUs: expectFiniteNumber(timeUs, `${path}.secondPlayer.timeUs`) } : {}),
        ...(earlierTimes !== undefined
          ? { earlierTimes: parseBlockTimes(earlierTimes, `${path}.secondPlayer.earlierTimes`, value.length) }
          : {}),
      };
    }
    if (record.previousReversal !== undefined) {
      const { timeUs } = expectFields<PreviousReversal>(
        record.previousReversal,
        `${path}.previousReversal`,
        PREVIOUS_REVERSAL_FIELDS,
      );
      block.previousReversal =
        timeUs === undefined ? {} : { timeUs: expectFiniteNumber(timeUs, `${path}.previousReversal.timeUs`) };
    }
    if (record.parent !== undefined) {
      const parent = expectFields<ParentBranch>(record.parent, `${path}.parent`, PARENT_BRANCH_FIELDS);
      block.parent = {
        // A block comes after the one it is nested in.
        block: expectBlock(parent.block, `${path}.parent.block`, index),
        branch: expectNonNegativeInteger(parent.branch, `${path}.parent.branch`),
      };
    }
    if (record.earlierTimes !== undefined)
      block.earlierTimes = parseBlockTimes(record.earlierTimes, `${path}.earlierTimes`, value.length);
    return block;
  });
}

function parseBlockTimes(value: unknown, path: string, blockCount: number): ReplayBlockTime[] {
  if (!Array.isArray(value)) throw new ReplayParseError(`${path}: expected an array`);
  return value.map((entry, index) => {
    const { timeUs, until } = expectFields<ReplayBlockTime>(entry, `${path}[${index}]`, BLOCK_TIME_FIELDS);
    return {
      timeUs: expectFiniteNumber(timeUs, `${path}[${index}].timeUs`),
      until: expectBlock(until, `${path}[${index}].until`, blockCount),
    };
  });
}

/** Reads the index of one of the first `count` blocks. */
function expectBlock(value: unknown, path: string, count: number): number {
  const block = expectNonNegativeInteger(value, path);
  if (block >= count) throw new ReplayParseError(`${path}: expected a block of chart.conditionalBlocks`);
  return block;
}

/** Reads the `deciding` of a note. Throws {@link ReplayParseError} on structural problems. */
export function parseDecidingBlocks(value: unknown, path: string): ReplayDecidingBlocks {
  const { blocks, leaves } = expectFields<ReplayDecidingBlocks>(value, path, DECIDING_BLOCKS_FIELDS);
  if (!Array.isArray(blocks)) throw new ReplayParseError(`${path}.blocks: expected an array`);
  return {
    blocks: blocks.map((block, index) => expectNonNegativeInteger(block, `${path}.blocks[${index}]`)),
    ...(leaves !== undefined ? { leaves: expectNonNegativeInteger(leaves, `${path}.leaves`) } : {}),
  };
}

/** Reads the `changes` of a note. Throws {@link ReplayParseError} on structural problems. */
export function parseNoteChanges(value: unknown, path: string): ReplayNoteChange[] {
  if (!Array.isArray(value)) throw new ReplayParseError(`${path}: expected an array`);
  return value.map((entry, index) => {
    const at = `${path}[${index}]`;
    const { block, clock, timeUs, endTimeUs, inPlay } = expectFields<ReplayNoteChange>(entry, at, NOTE_CHANGE_FIELDS);
    if (clock !== undefined && clock !== true) throw new ReplayParseError(`${at}.clock: expected true`);
    if (inPlay !== undefined && typeof inPlay !== 'boolean')
      throw new ReplayParseError(`${at}.inPlay: expected a boolean`);
    return {
      block: expectNonNegativeInteger(block, `${at}.block`),
      ...(clock === true ? { clock } : {}),
      ...(timeUs !== undefined ? { timeUs: expectFiniteNumber(timeUs, `${at}.timeUs`) } : {}),
      ...(endTimeUs !== undefined ? { endTimeUs: expectFiniteNumber(endTimeUs, `${at}.endTimeUs`) } : {}),
      ...(inPlay !== undefined ? { inPlay } : {}),
    };
  });
}

/**
 * Throws {@link ReplayParseError} when a note names a block the chart does not have. The simulation would leave one
 * tagged with it out as a note of a branch not taken, while the chart verification finds it where the chart has it.
 */
export function assertConditionalTags(
  notes: readonly Pick<ReplayNote, 'conditional' | 'deciding' | 'changes'>[],
  blocks: readonly ReplayConditionalBlock[] = [],
  path = 'chart.notes',
): void {
  for (const [index, { conditional, deciding, changes }] of notes.entries()) {
    const named = {
      'conditional.block': [conditional?.block],
      deciding: [...(deciding?.blocks ?? []), deciding?.leaves],
      changes: (changes ?? []).map(({ block }) => block),
    };
    for (const [field, tagged] of Object.entries(named))
      if (tagged.some((block) => block !== undefined && !(block < blocks.length)))
        throw new ReplayParseError(`${path}[${index}].${field}: expected a block of chart.conditionalBlocks`);
  }
}

/** Reads the `conditional` of a note. Throws {@link ReplayParseError} on structural problems. */
export function parseConditionalTag(value: unknown, path: string): ConditionalTag {
  const { block, branch, clock, alternate } = expectFields<ConditionalTag>(value, path, CONDITIONAL_TAG_FIELDS);
  if (clock !== undefined && clock !== true) throw new ReplayParseError(`${path}.clock: expected true`);
  if (alternate === 0) throw new ReplayParseError(`${path}.alternate: expected a positive integer`);
  return {
    block: expectNonNegativeInteger(block, `${path}.block`),
    branch: expectNonNegativeInteger(branch, `${path}.branch`),
    ...(clock === true ? { clock } : {}),
    ...(alternate !== undefined ? { alternate: expectNonNegativeInteger(alternate, `${path}.alternate`) } : {}),
  };
}

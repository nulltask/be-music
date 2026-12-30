import type { ReplayNote, ReplayNoteAbsence } from './format.ts';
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
  secondPlayer?: { branch?: number; timeUs?: number };
  /**
   * The LR2 negative-BPM reversal the chart had until this block, where the branch taken changed it: its chart µs, or no
   * `timeUs` when there was none. `chart.reversalTimeUs` is the one after the last block. An input before the block was
   * judged by the reversal of then: LR2 has no mine at or past it.
   */
  previousReversal?: { timeUs?: number };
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

/** `block` as the player of the lane `channel` played it. */
function readPlayerBlock(
  { timeUs, branch, secondPlayer }: ReplayConditionalBlock,
  channel: string,
): { readonly timeUs: number; readonly branch: number | undefined } {
  return secondPlayer !== undefined && channel.startsWith('2')
    ? { timeUs: secondPlayer.timeUs ?? timeUs, branch: secondPlayer.branch }
    : { timeUs, branch };
}

/**
 * The chart µs at which the play of the player of the lane `channel` decides each block. The blocks are taken in the
 * order the chart has them, so one stands back until those before it are past. One nested in a branch that was not taken
 * closes with the outer block instead: the replay gives it that block's time and a branch past its last.
 */
export function resolveReplayBlockTimes(blocks: readonly ReplayConditionalBlock[], channel: string): number[] {
  let reachedUs = Number.NEGATIVE_INFINITY;
  const earlier = new Set<number>();
  return blocks.map((block) => {
    const { timeUs, branch = block.defaultBranch } = readPlayerBlock(block, channel);
    if (branch > block.defaultBranch && earlier.has(timeUs)) return timeUs;
    earlier.add(timeUs);
    return (reachedUs = Math.max(reachedUs, timeUs));
  });
}

/** What the `#CONDITIONAL` blocks have to do with a note of a replay's chart. */
export interface ReplayNoteEntry {
  /** The chart µs the note came to the place it is recorded at; `-Infinity` when it was there from the start. */
  readonly fromUs: number;
  /** The chart µs the play reaches the last block that decides whether the note is in play. */
  readonly blockUs?: number;
  /**
   * The chart µs the play reaches the block of the note's tag, where a note of a branch not taken leaves the lane. Only
   * where a later block can still bring it back.
   */
  readonly tagUs?: number;
  /** When the note was out of play, before a block brought it back ({@link ReplayNote.absence}). */
  readonly absence?: ReplayNoteAbsence;
}

/**
 * The {@link ReplayNoteEntry} of `note`, or `undefined` for a note no block has anything to do with. A press before
 * `fromUs` saw the note elsewhere or not at all. One before `blockUs` could wait for the block: a note of a `#WHEN` branch
 * may come in then, and a `#DEFAULT` one at or after the block may leave.
 */
export function resolveReplayNoteEntry(
  note: Pick<ReplayNote, 'channel' | 'conditional' | 'timeUs' | 'movedAtUs' | 'decidingBlock' | 'absence'>,
  blocks: readonly ReplayConditionalBlock[] = [],
): ReplayNoteEntry | undefined {
  const entry = readNoteEntry(note, blocks);
  return note.absence === undefined ? entry : { fromUs: -Infinity, ...entry, absence: note.absence };
}

function readNoteEntry(
  note: Pick<ReplayNote, 'channel' | 'conditional' | 'timeUs' | 'movedAtUs' | 'decidingBlock'>,
  blocks: readonly ReplayConditionalBlock[],
): ReplayNoteEntry | undefined {
  const { channel, conditional: tag, decidingBlock, movedAtUs = -Infinity } = note;
  const block = tag === undefined || tag.clock === true ? undefined : blocks[tag.block];
  // The branches have no say before their block: a `#DEFAULT` note there is in play, and one of a `#WHEN` branch never is.
  const isDecidedByTag = block !== undefined && note.timeUs >= readPlayerBlock(block, channel).timeUs;
  const isDefault = block === undefined || tag?.branch === block.defaultBranch;
  if (!isDecidedByTag && (decidingBlock === undefined || !isDefault))
    return movedAtUs === -Infinity ? undefined : { fromUs: movedAtUs };
  const times = resolveReplayBlockTimes(blocks, channel);
  const lastUs = times[decidingBlock ?? -1] ?? -Infinity;
  if (!isDecidedByTag) return { fromUs: movedAtUs, blockUs: lastUs };
  const tagUs = times[tag!.block]!;
  const fromUs = Math.max(isDefault ? -Infinity : tagUs, movedAtUs);
  return lastUs > tagUs ? { fromUs, blockUs: lastUs, tagUs } : { fromUs, blockUs: tagUs };
}

const BLOCK_FIELDS: FieldNames<ReplayConditionalBlock> = {
  timeUs: true,
  defaultBranch: true,
  branch: true,
  secondPlayer: true,
  previousReversal: true,
};
type SecondPlayerBlock = NonNullable<ReplayConditionalBlock['secondPlayer']>;
const SECOND_PLAYER_BLOCK_FIELDS: FieldNames<SecondPlayerBlock> = { branch: true, timeUs: true };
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
      const { branch, timeUs } = expectFields<SecondPlayerBlock>(
        record.secondPlayer,
        `${path}.secondPlayer`,
        SECOND_PLAYER_BLOCK_FIELDS,
      );
      block.secondPlayer = {
        ...(branch !== undefined ? { branch: expectNonNegativeInteger(branch, `${path}.secondPlayer.branch`) } : {}),
        ...(timeUs !== undefined ? { timeUs: expectFiniteNumber(timeUs, `${path}.secondPlayer.timeUs`) } : {}),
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
    return block;
  });
}

/**
 * Throws {@link ReplayParseError} when a note names a block the chart does not have. The simulation would leave one
 * tagged with it out as a note of a branch not taken, while the chart verification finds it where the chart has it.
 */
export function assertConditionalTags(
  notes: readonly Pick<ReplayNote, 'conditional' | 'decidingBlock'>[],
  blocks: readonly ReplayConditionalBlock[] = [],
  path = 'chart.notes',
): void {
  for (const [index, { conditional, decidingBlock }] of notes.entries()) {
    const named = { 'conditional.block': conditional?.block, decidingBlock };
    for (const [field, block] of Object.entries(named))
      if (block !== undefined && !(block < blocks.length))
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

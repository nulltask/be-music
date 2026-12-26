import type { ReplayNote } from './format.ts';
import { expectFiniteNumber, expectNonNegativeInteger, expectRecord, ReplayParseError } from './parse.ts';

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
   * plays, and in replays recorded before each player had their own branches, whose `branch` stands for both.
   */
  secondPlayer?: { branch?: number; timeUs?: number };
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
  const player = tag.clock !== true && note.channel.startsWith('2') ? (block.secondPlayer ?? block) : block;
  const branch = note.timeUs < (player.timeUs ?? block.timeUs) ? undefined : player.branch;
  return tag.branch === (branch ?? block.defaultBranch);
}

/**
 * When `note`, a note the play played ({@link isReplayNotePlayed}), came to the place it is recorded at, or `undefined`
 * for a note that was there from the start. A press before `fromUs` saw it elsewhere or not at all; one before
 * `awaitedUntilUs` could wait for the branch that brings it in (`ReplayInputEvent.undecided`).
 */
export function resolveReplayNoteEntry(
  note: Pick<ReplayNote, 'channel' | 'conditional' | 'movedAtUs'>,
  blocks: readonly ReplayConditionalBlock[] | undefined,
): { fromUs: number; awaitedUntilUs?: number } | undefined {
  const { conditional: tag, movedAtUs } = note;
  const block = tag === undefined ? undefined : blocks?.[tag.block];
  if (tag === undefined || block === undefined || tag.branch === block.defaultBranch || tag.clock === true)
    return movedAtUs === undefined ? undefined : { fromUs: movedAtUs };
  const player = note.channel.startsWith('2') ? (block.secondPlayer ?? block) : block;
  const awaitedUntilUs = player.timeUs ?? block.timeUs;
  return { fromUs: Math.max(awaitedUntilUs, movedAtUs ?? -Infinity), awaitedUntilUs };
}

/** Reads `chart.conditionalBlocks`. Throws {@link ReplayParseError} on structural problems. */
export function parseConditionalBlocks(value: unknown): ReplayConditionalBlock[] {
  if (!Array.isArray(value)) throw new ReplayParseError('chart.conditionalBlocks: expected an array');
  return value.map((entry, index) => {
    const path = `chart.conditionalBlocks[${index}]`;
    const record = expectRecord(entry, path);
    const block: ReplayConditionalBlock = {
      timeUs: expectFiniteNumber(record.timeUs, `${path}.timeUs`),
      defaultBranch: expectNonNegativeInteger(record.defaultBranch, `${path}.defaultBranch`),
    };
    if (record.branch !== undefined) block.branch = expectNonNegativeInteger(record.branch, `${path}.branch`);
    if (record.secondPlayer !== undefined) {
      const { branch, timeUs } = expectRecord(record.secondPlayer, `${path}.secondPlayer`);
      block.secondPlayer = {
        ...(branch !== undefined ? { branch: expectNonNegativeInteger(branch, `${path}.secondPlayer.branch`) } : {}),
        ...(timeUs !== undefined ? { timeUs: expectFiniteNumber(timeUs, `${path}.secondPlayer.timeUs`) } : {}),
      };
    }
    return block;
  });
}

/**
 * Throws {@link ReplayParseError} when a note is tagged with a block the chart does not have. The simulation would leave
 * the note out as one of a branch not taken, while the chart verification finds it where the chart has it.
 */
export function assertConditionalTags(
  notes: readonly Pick<ReplayNote, 'conditional'>[],
  blocks: readonly ReplayConditionalBlock[] = [],
  path = 'chart.notes',
): void {
  const index = notes.findIndex((note) => note.conditional !== undefined && !(note.conditional.block < blocks.length));
  if (index >= 0)
    throw new ReplayParseError(`${path}[${index}].conditional.block: expected a block of chart.conditionalBlocks`);
}

/** Reads the `conditional` of a note. Throws {@link ReplayParseError} on structural problems. */
export function parseConditionalTag(value: unknown, path: string): NonNullable<ReplayNote['conditional']> {
  const { block, branch, clock } = expectRecord(value, path);
  if (clock !== undefined && clock !== true) throw new ReplayParseError(`${path}.clock: expected true`);
  return {
    block: expectNonNegativeInteger(block, `${path}.block`),
    branch: expectNonNegativeInteger(branch, `${path}.branch`),
    ...(clock === true ? { clock } : {}),
  };
}

import type { BeMusicEvent } from '@be-music/chart-source';
import { closingConditionalBlock, type ConditionalPlay } from './conditional-play.ts';
import { chartPosition } from './conditional-shared-objects.ts';
import { isSideChannel } from './two-player.ts';

/**
 * An object of a chart that an option changed: a mine that REMOVE took out, a background sound that EXTRA NOTE made a
 * note of.
 *
 * A prepared chart holds the objects of every `#CONDITIONAL` branch, so an option also changes ones the play never has.
 * How many it changed is therefore no fact of the chart. The chart names the objects, and
 * {@link countChangedObjectsInPlay} tells how many of them a play had.
 */
export interface ChangedObject {
  readonly channel: string;
  readonly event: BeMusicEvent;
}

/** Positions nearer than this are one place: a block's and an object's can differ by a rounding error. */
const SAME_PLACE = 1e-9;

/**
 * How many of `objects` a play had by the branches its blocks took, those of a lane by the blocks of its player. The
 * objects are gone from the play, so no branch's clock moved them: they are told by their place in the chart. A chart
 * duplicated for two players names its objects on the 1P side; no record is kept of a two-player play.
 */
export function countChangedObjectsInPlay(
  objects: readonly ChangedObject[],
  { conditional, conditional2P }: { conditional?: ConditionalPlay; conditional2P?: ConditionalPlay },
): number {
  return objects.filter(({ channel, event }) => {
    const player = isSideChannel(channel, 2) ? (conditional2P ?? conditional) : conditional;
    return player === undefined || isEventInPlay(player, event);
  }).length;
}

/** Whether a play had `event`: before its block the `#DEFAULT` branch counts, and from it on the one the block took. */
function isEventInPlay(conditional: ConditionalPlay, event: BeMusicEvent): boolean {
  const tag = event.prepared?.conditional;
  if (tag === undefined) return true;
  const block = conditional.blocks[tag.block];
  if (block === undefined) return false;
  const switching = conditional.blocks[closingConditionalBlock(conditional, tag.block) ?? tag.block]!;
  const isSwitched = chartPosition(event) >= (switching.measure ?? 0) - SAME_PLACE;
  const taken = isSwitched ? conditional.run.selections[tag.block] : undefined;
  return (taken ?? block.defaultBranch) === tag.branch;
}

import type { BMSConditionalBlock, BeMusicConditionalTag, BeMusicEvent } from '@be-music/chart-source';
import { findConditionalDefaultBranch } from './conditional.ts';

/** The channels that set a chart's clock and scroll: BPM, extended BPM, STOP and SCROLL. */
const TIMING_CHANNELS: ReadonlySet<string> = new Set(['03', '08', '09', 'SC']);

/** How far ahead of a block, in measures, an object still counts as at the block: positions are fractions. */
const POSITION_TOLERANCE = 1e-9;

/**
 * `events`, the objects of every branch of `blocks`, with the tempo, STOP and scroll changes that a branch places ahead
 * of its block settled. The play has passed them when it picks a branch, so the choice cannot change them. The
 * `#DEFAULT` branch is in play until then, so its changes hold whatever branch the block takes; those of the other
 * branches never do. A change ahead of a nested block belongs to the enclosing branch by the same rule.
 */
export function settleConditionalTiming(
  events: readonly BeMusicEvent[],
  blocks: readonly BMSConditionalBlock[],
): BeMusicEvent[] {
  return events.flatMap((event) => {
    if (event.prepared?.conditional === undefined || !TIMING_CHANNELS.has(event.channel)) return [event];
    const at = event.measure + event.position[0] / event.position[1] + POSITION_TOLERANCE;
    let tag: BeMusicConditionalTag | undefined = event.prepared?.conditional;
    while (tag !== undefined) {
      const block: BMSConditionalBlock | undefined = blocks[tag.block];
      if (block === undefined || at >= block.measure) break;
      if (tag.branch !== findConditionalDefaultBranch(block)) return [];
      tag = block.parent;
    }
    if (tag === event.prepared?.conditional) return [event];
    const { prepared: _, ...settled } = event;
    return [tag === undefined ? settled : { ...settled, prepared: { ...event.prepared, conditional: { ...tag } } }];
  });
}

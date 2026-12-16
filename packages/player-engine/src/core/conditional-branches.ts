import {
  findConditionalDefaultBranch,
  resolveChart,
  type ResolveChartOptions,
  type ResolvedChart,
  type ResolvedNote,
  type TimedSampleTrigger,
} from '@be-music/chart-model';
import type { BMSConditionalBlock, BeMusicConditionalTag, BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';
import { withChartOverrides } from './resolved-chart-overrides.ts';

/*
 * KaleidBeat's `#CONDITIONAL` blocks in play. The chart a play resolves keeps every branch (`resolvePlayChart` with
 * `conditionalBranches`); the play is built on its `#DEFAULT` content, which is what is counted for TOTAL and the note
 * count, and the notes of the other branches are added to it as alternatives that wait until their block picks them.
 */

/** Whether `event` belongs to a branch of a `#CONDITIONAL` block other than its default: an alternative. */
export function isConditionalAlternative(
  event: Pick<BeMusicEvent, 'conditional'>,
  blocks: ReadonlyArray<BMSConditionalBlock> | undefined,
): boolean {
  const tag = event.conditional;
  if (tag === undefined || blocks === undefined) return false;
  const block = blocks[tag.block];
  return block === undefined || findConditionalDefaultBranch(block) !== tag.branch;
}

/** The chart of `all`'s untagged content and its `#DEFAULT` branches: the chart a play is counted and started on. */
export function selectConditionalDefaultChart(all: BeMusicJSON): BeMusicJSON {
  const blocks = all.bms.conditionalBlocks;
  if (blocks === undefined || blocks.length === 0) return all;
  return { ...all, events: all.events.filter((event) => !isConditionalAlternative(event, blocks)) };
}

/**
 * Adds the notes, mines, invisible objects and BGM of `all`'s alternative branches to `resolved` (the chart of its
 * default content). Each alternative is resolved on the chart its branch makes in place of its block's default, with
 * the other blocks at their defaults, so its long notes pair and its notes stack as they would were it the default.
 */
export function addConditionalAlternatives(
  resolved: ResolvedChart,
  all: BeMusicJSON,
  options: ResolveChartOptions,
): ResolvedChart {
  const blocks = all.bms.conditionalBlocks;
  if (blocks === undefined || blocks.length === 0) return resolved;
  const notes: ResolvedNote[] = [...resolved.notes];
  const mines: ResolvedNote[] = [...resolved.mines];
  const potions: ResolvedNote[] = [...resolved.potions];
  const invisibleNotes: ResolvedNote[] = [...resolved.invisibleNotes];
  const dummyNotes: ResolvedNote[] = [...resolved.dummyNotes];
  const shadowedNotes: ResolvedNote[] = [...resolved.shadowedNotes];
  const sampleTriggers: TimedSampleTrigger[] = [...resolved.sampleTriggers];
  let added = false;
  for (let block = 0; block < blocks.length; block += 1) {
    const defaultBranch = findConditionalDefaultBranch(blocks[block]!);
    for (let branch = 0; branch < blocks[block]!.branches.length; branch += 1) {
      if (branch === defaultBranch) continue;
      const tag: BeMusicConditionalTag = { block, branch };
      const isAlternative = (event: BeMusicEvent): boolean =>
        event.conditional?.block === block && event.conditional.branch === branch;
      const events = all.events.filter(
        (event) =>
          isAlternative(event) || (!isConditionalAlternative(event, blocks) && event.conditional?.block !== tag.block),
      );
      if (!events.some(isAlternative)) continue;
      const alternative = resolveChart({ ...all, events }, options);
      const pick = <Item extends { event: BeMusicEvent }>(items: ReadonlyArray<Item>, into: Item[]): void => {
        for (const item of items) if (isAlternative(item.event)) into.push(item);
      };
      pick(alternative.notes, notes);
      pick(alternative.mines, mines);
      pick(alternative.potions, potions);
      pick(alternative.invisibleNotes, invisibleNotes);
      pick(alternative.dummyNotes, dummyNotes);
      pick(alternative.shadowedNotes, shadowedNotes);
      pick(alternative.sampleTriggers, sampleTriggers);
      added = true;
    }
  }
  if (!added) return resolved;
  const byTime = (left: { beat: number; channel: string }, right: { beat: number; channel: string }): number =>
    left.beat - right.beat || (left.channel < right.channel ? -1 : left.channel > right.channel ? 1 : 0);
  return withChartOverrides(resolved, {
    notes: notes.sort(byTime),
    mines: mines.sort(byTime),
    potions: potions.sort(byTime),
    invisibleNotes: invisibleNotes.sort(byTime),
    dummyNotes: dummyNotes.sort(byTime),
    shadowedNotes: shadowedNotes.sort(byTime),
    sampleTriggers: sampleTriggers.sort((left, right) => left.seconds - right.seconds),
  });
}

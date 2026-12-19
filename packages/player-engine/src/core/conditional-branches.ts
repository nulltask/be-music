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

// A single timing block can own the shared suffix without enumerating combinations of choices.
// Give each version of that suffix a normal branch tag so audio, judgment and replay agree.
function timingSuffix(all: BeMusicJSON, blocks: readonly BMSConditionalBlock[]): number | undefined {
  const last = blocks.length - 1;
  if (findConditionalDefaultBranch(blocks[last]!) === undefined) return undefined;
  if (
    Object.values(all.resources.bpm).some((value) => value < 0) ||
    Object.values(all.resources.stop).some((value) => value < 0)
  )
    return undefined;
  let first = Infinity;
  for (const event of all.events) {
    if (!event.conditional) continue;
    const at = event.measure + event.position[0] / event.position[1];
    if (event.conditional.block !== last) {
      if (at >= blocks[last]!.measure || ['03', '08', '09'].includes(event.channel)) return undefined;
      continue;
    }
    if (!['03', '08', '09'].includes(event.channel)) continue;
    if (at < blocks[last]!.measure) return undefined;
    first = Math.min(first, at);
  }
  return Number.isFinite(first) ? first : undefined;
}

function tagSuffix<T extends { event: BeMusicEvent }>(item: T, after: number, conditional: BeMusicConditionalTag): T {
  const { event } = item;
  if (event.conditional || event.measure + event.position[0] / event.position[1] <= after) return item;
  return { ...item, event: { ...event, conditional } };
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
): { chart: ResolvedChart; timings?: ReadonlyMap<number, ResolvedChart['timing']> } {
  const blocks = all.bms.conditionalBlocks;
  if (blocks === undefined || blocks.length === 0) return { chart: resolved };
  const after = timingSuffix(all, blocks);
  const timings = new Map<number, ResolvedChart['timing']>();
  const defaultTag = {
    block: blocks.length - 1,
    branch: findConditionalDefaultBranch(blocks[blocks.length - 1]!) ?? 0,
  };
  const defaults = <T extends { event: BeMusicEvent }>(items: readonly T[]): T[] =>
    after === undefined ? [...items] : items.map((item) => tagSuffix(item, after, defaultTag));
  const notes: ResolvedNote[] = defaults(resolved.notes);
  const mines: ResolvedNote[] = defaults(resolved.mines);
  const potions: ResolvedNote[] = defaults(resolved.potions);
  const invisibleNotes: ResolvedNote[] = defaults(resolved.invisibleNotes);
  const dummyNotes: ResolvedNote[] = defaults(resolved.dummyNotes);
  const shadowedNotes: ResolvedNote[] = defaults(resolved.shadowedNotes);
  const sampleTriggers: TimedSampleTrigger[] = defaults(resolved.sampleTriggers);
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
      const retime = after !== undefined && block === defaultTag.block;
      if (!retime && !events.some(isAlternative)) continue;
      const alternative = resolveChart({ ...all, events }, options);
      if (retime) timings.set(branch, alternative.timing);
      const pick = <Item extends { event: BeMusicEvent }>(items: ReadonlyArray<Item>, into: Item[]): void => {
        for (const item of items) {
          const candidate = !retime ? item : tagSuffix(item, after, tag);
          if (isAlternative(candidate.event)) into.push(candidate);
        }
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
  if (!added) return { chart: resolved };
  const byTime = (left: ResolvedNote, right: ResolvedNote): number =>
    (after === undefined ? 0 : left.seconds - right.seconds) ||
    left.beat - right.beat ||
    (left.channel < right.channel ? -1 : left.channel > right.channel ? 1 : 0);
  return {
    timings: timings.size ? timings : undefined,
    chart: withChartOverrides(resolved, {
      notes: notes.sort(byTime),
      mines: mines.sort(byTime),
      potions: potions.sort(byTime),
      invisibleNotes: invisibleNotes.sort(byTime),
      dummyNotes: dummyNotes.sort(byTime),
      shadowedNotes: shadowedNotes.sort(byTime),
      sampleTriggers: sampleTriggers.sort((left, right) => left.seconds - right.seconds),
    }),
  };
}

/**
 * Lanes for a chart with `#CONDITIONAL` branches under LR2's object-by-object lane options (S-RANDOM, SCATTER,
 * CONVERGE). Those options give every visible object of a row its own lane and refuse a row with more objects than
 * lanes. A chart prepared with all its branches holds the objects of every branch, but a play takes one branch of each
 * block: a row can hold more objects than lanes although no play does.
 *
 * A chart the option refuses ({@link LaneRoomError}) is drawn again with fewer objects: where a row is too full, objects
 * that no play shows together share a lane, and the option draws one lane for them all. Objects a play can show
 * together never share one.
 */
import type { BeMusicConditionalTag } from '@be-music/chart-source';
import { isFromBlockOn } from './core/conditional-play.ts';
import type { SRandomNote } from './lane-random.ts';

/** A lane option has no lane left for an object: more objects at one time than the lanes it can place them on. */
export class LaneRoomError extends RangeError {
  /** How many objects the option can place at one time. */
  readonly capacity: number;

  constructor(message: string, capacity: number) {
    super(message);
    this.capacity = capacity;
  }
}

/** What the lane options need of a `#CONDITIONAL` block: when it takes effect, its default and the branch it is in. */
export interface LaneBranchBlock {
  readonly seconds: number;
  readonly defaultBranch: number;
  /** The branch this block is nested in. A block comes after the one it is nested in. */
  readonly parent?: BeMusicConditionalTag;
}

/** The branch each block must take for an object to be in play, by block; `undefined` when no play shows the object. */
export type LaneBranchPath = ReadonlyMap<number, number> | undefined;

/**
 * The branches an object of `tag` at `seconds` depends on. Before a block's time its `#DEFAULT` branch is in play
 * whatever the block takes, and its other branches never are.
 */
export function resolveLaneBranchPath(
  tag: BeMusicConditionalTag | undefined,
  seconds: number,
  blocks: readonly LaneBranchBlock[],
): LaneBranchPath {
  const path = new Map<number, number>();
  for (let at = tag; at !== undefined; at = blocks[at.block]!.parent) {
    const block = blocks[at.block];
    if (block === undefined) return undefined;
    if (isFromBlockOn({ seconds }, block.seconds)) path.set(at.block, at.branch);
    else if (at.branch !== block.defaultBranch) return undefined;
  }
  return path;
}

/**
 * Runs `draw` with one object for each group of `notes` that shares a lane, and gives the group's lane to all of it.
 * `lanes` are the lanes whose objects the option moves, and `capacity` how many it can place at one time.
 */
export function drawBranchLanes(
  notes: readonly SRandomNote[],
  paths: readonly LaneBranchPath[],
  room: { readonly lanes: readonly string[]; readonly capacity: number },
  draw: (notes: readonly SRandomNote[]) => string[],
): string[] {
  const drawn = [...notes];
  const leaders = notes.map((_, index) => index);
  for (const [leader, ...followers] of groupBranchObjects(notes, paths, room)) {
    for (const index of followers) {
      leaders[index] = leader!;
      if (endTimeMs(notes[index]!) <= endTimeMs(drawn[leader!]!)) continue;
      const { endBeat, beat } = notes[index]!;
      drawn[leader!] = { ...drawn[leader!]!, endTimeMs: endTimeMs(notes[index]!), endBeat: endBeat ?? beat };
    }
  }
  const kept = leaders.flatMap((leader, index) => (leader === index ? [index] : []));
  const channels = draw(kept.map((index) => drawn[index]!));
  const channelByLeader = new Map(kept.map((index, position) => [index, channels[position]!]));
  return leaders.map((leader) => channelByLeader.get(leader)!);
}

/**
 * The groups of objects that share a lane, as indices into `notes`, each group's first object first.
 *
 * Each object takes one of `capacity` slots, an empty one while there is one. In a full row it takes a slot whose
 * objects no play shows with it, one of its own source lane first, so the branches' versions of a note stay on one lane.
 * When there is none, two slots exchange objects to clear one. The objects of a slot that overlap are a group.
 */
function groupBranchObjects(
  notes: readonly SRandomNote[],
  paths: readonly LaneBranchPath[],
  { lanes, capacity }: { readonly lanes: readonly string[]; readonly capacity: number },
): number[][] {
  const visible = notes
    .map((_, index) => index)
    .filter((index) => notes[index]!.kind !== 'invisible' && lanes.includes(notes[index]!.channel))
    .sort(
      (a, b) =>
        notes[a]!.timeMs - notes[b]!.timeMs ||
        // An object fewer branches decide has fewer objects to share with, so it picks first.
        (paths[a]?.size ?? Infinity) - (paths[b]?.size ?? Infinity) ||
        lanes.indexOf(notes[a]!.channel) - lanes.indexOf(notes[b]!.channel) ||
        a - b,
    );
  const conflicts = (a: number, b: number): boolean =>
    notes[a]!.timeMs <= endTimeMs(notes[b]!) &&
    notes[b]!.timeMs <= endTimeMs(notes[a]!) &&
    canPlayTogether(paths[a], paths[b]);

  const groups: number[][] = [];
  let slots: Array<Set<number>> = [];
  let endMs = Number.NEGATIVE_INFINITY;
  for (const index of visible) {
    const { timeMs, channel } = notes[index]!;
    if (timeMs > endMs) {
      // Nothing is held into this row: the slots start over.
      groups.push(...slots.flatMap((slot) => groupOverlaps(notes, slot)));
      slots = Array.from({ length: capacity }, () => new Set<number>());
    }
    endMs = Math.max(endMs, endTimeMs(notes[index]!));
    // An LN holds its lane through its tail's row, as the options hold it.
    const held = slots.map((slot) => [...slot].filter((other) => endTimeMs(notes[other]!) >= timeMs));
    const free = held.map((others) => others.every((other) => !conflicts(index, other)));
    let at = held.findIndex((others) => others.length === 0);
    if (at < 0) at = held.findIndex((others, i) => free[i] && others.every((o) => notes[o]!.channel === channel));
    if (at < 0) at = free.indexOf(true);
    if (at < 0) at = clearSlot(slots, index, conflicts);
    // A play shows more objects than there are lanes: the option refuses the chart, as it does without branches.
    if (at >= 0) slots[at]!.add(index);
  }
  groups.push(...slots.flatMap((slot) => groupOverlaps(notes, slot)));
  return groups;
}

/**
 * Makes room for `index` in a slot by moving the objects it conflicts with to other slots, each in exchange for the
 * objects it conflicts with there. Returns the slot, or -1 when none can be cleared.
 */
function clearSlot(slots: Array<Set<number>>, index: number, conflicts: (a: number, b: number) => boolean): number {
  const moveOut = (object: number, from: Set<number>): boolean => {
    for (const to of slots) {
      if (to === from) continue;
      const moved = new Set([object]);
      for (const member of moved)
        for (const slot of [from, to]) for (const other of slot) if (conflicts(member, other)) moved.add(other);
      const incoming = [...moved].filter((member) => to.has(member));
      if (incoming.some((member) => conflicts(member, index))) continue;
      for (const member of moved) if (from.delete(member)) to.add(member);
      for (const member of incoming) {
        to.delete(member);
        from.add(member);
      }
      return true;
    }
    return false;
  };
  return slots.findIndex((slot) =>
    [...slot].every((object) => !slot.has(object) || !conflicts(object, index) || moveOut(object, slot)),
  );
}

/** The runs of two or more objects of `slot` that overlap in time, each in time order. */
function groupOverlaps(notes: readonly SRandomNote[], slot: ReadonlySet<number>): number[][] {
  const runs: number[][] = [];
  let endMs = Number.NEGATIVE_INFINITY;
  for (const index of [...slot].sort((a, b) => notes[a]!.timeMs - notes[b]!.timeMs)) {
    if (notes[index]!.timeMs <= endMs) runs.at(-1)!.push(index);
    else runs.push([index]);
    endMs = Math.max(endMs, endTimeMs(notes[index]!));
  }
  return runs.filter((run) => run.length > 1);
}

/** Whether a play can show objects of both paths: each is in play in some, and no block needs two branches. */
function canPlayTogether(a: LaneBranchPath, b: LaneBranchPath): boolean {
  if (a === undefined || b === undefined) return false;
  for (const [block, branch] of a) if ((b.get(block) ?? branch) !== branch) return false;
  return true;
}

function endTimeMs(note: SRandomNote): number {
  return Math.max(note.timeMs, note.endTimeMs ?? note.timeMs);
}

import {
  createLaneRoleReader,
  findConditionalDefaultBranch,
  isFreeZoneChannel,
  pairLaneObjects,
  type LaneSpot,
  type ResolveChartOptions,
  type ResolvedChart,
  type ResolvedNote,
  type TimedSampleTrigger,
} from '@be-music/chart-model';
import {
  normalizeChannel,
  type BMSConditionalBlock,
  type BeMusicConditionalTag,
  type BeMusicEvent,
  type BeMusicJSON,
} from '@be-music/chart-source';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import { resolveReplaySourceChannel } from '../replay/source-channel.ts';
import { createZoneLookup, judgedZoneLane } from '../ruleset/judged-zone.ts';
import { toMicroseconds } from '../microseconds.ts';

/*
 * What a branch of a `#CONDITIONAL` block does to the objects outside it. A lane holds one note at a position, and a long
 * note ends at the next end object of its lane, so a branch can replace a note of the rest of the chart, turn it into a
 * long note or move its tail. Such a note is resolved once for each branch and tagged with it, as the block's own notes
 * are; where one tag does not tell whether a note is in play, the play settles its notes at each choice
 * (`conditional-settled-notes.ts`).
 */

/** The lists of a chart that hold the objects of its lanes. */
export const LANE_OBJECT_LISTS = [
  'notes',
  'mines',
  'potions',
  'invisibleNotes',
  'dummyNotes',
  'shadowedNotes',
  'sampleTriggers',
] as const;

export type LaneObjectList = (typeof LANE_OBJECT_LISTS)[number];

export type LaneObject = ResolvedNote | TimedSampleTrigger;

/** The objects outside a block that its branches change. */
export interface SharedObjects {
  /** Notes what a branch of `block` changes: `alternative` is the chart it makes. */
  compare: (block: number, alternative: ResolvedChart) => void;
  /** Whether a branch of `block` changes `item` of `list`, so that each branch has the object as it resolves it. */
  isDecidedBy: (block: number, list: LaneObjectList, item: LaneObject) => boolean;
  /** The first block that changes `item` of `list`, which tags the object as the default chart has it. */
  decidingBlock: (list: LaneObjectList, item: LaneObject) => number | undefined;
  /** Whether the tags do not tell every note in play, or its tail: the play then settles its notes at each choice. */
  readonly settles: boolean;
}

/** Whether `event` is an object of a lane: a note, an invisible object, a mine or a FREE ZONE. */
export function isLaneObject(event: Pick<BeMusicEvent, 'channel'>): boolean {
  return /^(?:[1-6DE][0-9A-Z]|S[F-I])$/iu.test(event.channel);
}

/** The place of `event` in the chart, in measures. */
export function chartPosition({ measure, position }: Pick<BeMusicEvent, 'measure' | 'position'>): number {
  return measure + position[0] / position[1];
}

/** What tells one object of a chart from another, whatever branch it is tagged with. */
export function laneObjectKey(event: BeMusicEvent): string {
  const { channel, measure, position, value, bmsLineOrder = '' } = event;
  return `${normalizeChannel(channel)}:${measure}:${position[0] / position[1]}:${value}:${bmsLineOrder}`;
}

/**
 * The lanes the branches of a block can change, by block: those the blocks nested with it have objects on. Resolving a
 * branch switches those blocks together, and what a lane plays depends on its own objects alone.
 *
 * `undefined` for a chart where the objects of one lane can change another: bmson cuts one sound across lanes, `#4K` and
 * its like rename the lanes, a FREE ZONE has the notes of the lane beside it, and a missing `#LNTYPE` can be inferred
 * from the long notes of every lane.
 */
export function collectBlockLanes(
  all: BeMusicJSON,
  blocks: readonly BMSConditionalBlock[],
  { playVariant, inferBmsLNTypeWhenMissing }: Pick<ResolveChartOptions, 'playVariant' | 'inferBmsLNTypeWhenMissing'>,
): ReadonlyArray<ReadonlySet<string>> | undefined {
  if (all.sourceFormat !== 'bms' || all.bms.keyMode || playVariant === undefined) return undefined;
  const hasFreeZone = isFreeZoneChannel('17', playVariant);
  const infersLNType = inferBmsLNTypeWhenMissing === true && all.bms.lnType === undefined;
  const roots = rootBlocks(blocks);
  const lanes = new Map(roots.map((root) => [root, new Set<string>()]));
  for (const event of all.events) {
    if (!isLaneObject(event)) continue;
    const lane = laneName(event.channel);
    if (hasFreeZone && (lane.startsWith('S') || lane === '17' || lane === '27')) return undefined;
    if (infersLNType && /^[56]/u.test(event.channel)) return undefined;
    if (event.prepared?.conditional !== undefined) lanes.get(roots[event.prepared.conditional.block]!)?.add(lane);
  }
  return roots.map((root) => lanes.get(root)!);
}

/**
 * Compares the branches of `blocks` with `resolved`, the chart of the `#DEFAULT` ones. With the `lanes` each block can
 * change ({@link collectBlockLanes}), only those are compared.
 */
export function collectSharedObjects(
  resolved: ResolvedChart,
  blocks: readonly BMSConditionalBlock[],
  lanes?: ReadonlyArray<ReadonlySet<string>>,
): SharedObjects {
  // The charts of the branches share their events, so each key is written once.
  const keys = new WeakMap<BeMusicEvent, string>();
  const keyOf = (event: BeMusicEvent): string => {
    const known = keys.get(event);
    if (known !== undefined) return known;
    const key = taggedKey(event);
    keys.set(event, key);
    return key;
  };
  const standing = new Map(LANE_OBJECT_LISTS.map((list) => [list, indexObjects(resolved[list], keyOf)]));
  // A tap in a judged FREE ZONE belongs to that zone, so a branch that puts it in another one changes it.
  const zoneOf = new Map(findZonesOfInnerNotes(resolved, keyOf));
  const roots = rootBlocks(blocks);
  const isInTree = (tag: BeMusicConditionalTag | undefined, block: number): boolean =>
    tag !== undefined && roots[tag.block] === roots[block];
  const nested = new Set(blocks.flatMap(({ parent }, block) => (parent === undefined ? [] : [parent.block, block])));
  /** The blocks that decide an object, by list and object, in the order they were compared. */
  const decided = new Map(LANE_OBJECT_LISTS.map((list) => [list, new Map<string, Set<number>>()]));
  let settles = false;
  const decide = (list: LaneObjectList, { event }: LaneObject, block: number): void => {
    const key = keyOf(event);
    const others = decided.get(list)!.get(key);
    if (others === undefined) decided.get(list)!.set(key, new Set([block]));
    else others.add(block);
    // The tag of its own branch, the choice of another block, or that of a block around or inside this one decides too.
    if (event.prepared?.conditional !== undefined || (others?.size ?? 0) > 1 || nested.has(block)) settles = true;
    // A note that loses its place still sounds: its sound goes with it.
    if (list === 'shadowedNotes') decide('sampleTriggers', { event } as TimedSampleTrigger, block);
  };
  const compareLane = (block: number, list: LaneObjectList, before: LaneIndex, after: LaneIndex): void => {
    const from = blocks[block]!.measure;
    for (const [key, item] of before) {
      if (isInTree(item.event.prepared?.conditional, block)) continue;
      const other = after.get(key);
      const movesTail = isLongNote(item) && (other === undefined || tailOf(other) !== tailOf(item));
      if (chartPosition(item.event) < from) {
        // Its head is past at the choice: the branch only decides where it ends.
        if (movesTail) settles = true;
      } else if (other === undefined || !isSameShape(item, other) || zoneOf.get(item) !== zoneOf.get(other)) {
        decide(list, item, block);
        // A press ahead of the block can already hold it.
        if (movesTail && other !== undefined && isLongNote(other)) settles = true;
      }
    }
    for (const [key, item] of after) {
      if (before.has(key) || isInTree(item.event.prepared?.conditional, block)) continue;
      if (chartPosition(item.event) >= from) decide(list, item, block);
    }
  };
  return {
    compare(block, alternative) {
      for (const [item, zone] of findZonesOfInnerNotes(alternative, keyOf)) zoneOf.set(item, zone);
      for (const list of LANE_OBJECT_LISTS) {
        const before = standing.get(list)!;
        const after = indexObjects(alternative[list], keyOf);
        for (const lane of lanes?.[block] ?? new Set([...before.keys(), ...after.keys()]))
          compareLane(block, list, before.get(lane) ?? EMPTY_LANE, after.get(lane) ?? EMPTY_LANE);
      }
    },
    isDecidedBy: (block, list, { event }) => {
      const objects = decided.get(list)!;
      return objects.size > 0 && objects.get(keyOf(event))?.has(block) === true;
    },
    decidingBlock: (list, { event }) => {
      const [first] = decided.get(list)!.get(keyOf(event)) ?? [];
      return first;
    },
    get settles() {
      return settles;
    },
  };
}

/** Where on a lane the branches of `block` can put objects in play or take them out, in measures. */
interface BlockSpan {
  readonly block: number;
  readonly from: number;
  readonly to: number;
}

/** An object of a branch on a lane. */
interface LanePlace extends LaneSpot {
  readonly block: number;
  readonly branch: number;
}

/** The objects of a lane that branches have, and those outside the blocks, each by position. */
interface LanePlaces {
  readonly places: readonly LanePlace[];
  readonly shared: readonly LaneSpot[];
}

/** The lane objects of `all`, by lane. Those that make long notes have the lane of their channel. */
function groupLanePlaces(all: BeMusicJSON): ReadonlyMap<string, LanePlaces> {
  const readRole = createZoneAndLaneRoleReader(all);
  const lanes = new Map<string, { places: LanePlace[]; shared: LaneSpot[] }>();
  for (const event of all.events) {
    const { prepared: { conditional: tag } = {} } = event;
    if (!isLaneObject(event)) continue;
    const channel = normalizeChannel(event.channel);
    const role = readRole(event);
    const isLongLane = role === 'in-turn' && !channel.startsWith('S');
    const name = isLongLane ? `${Number(channel[0]) - 4}${channel[1]}` : channel;
    const lane = lanes.get(name) ?? { places: [], shared: [] };
    lanes.set(name, lane);
    const place: LaneSpot = { at: chartPosition(event), role, order: event.bmsLineOrder };
    if (tag === undefined) lane.shared.push(place);
    else lane.places.push({ ...place, ...tag });
  }
  for (const { places, shared } of lanes.values())
    for (const list of [places, shared]) list.sort((left, right) => left.at - right.at);
  return lanes;
}

/** The scratch lanes, each with the lanes whose objects place the judged FREE ZONEs beside it and with their column. */
const ZONE_LANES = [
  { scratch: '16', zones: ['SF', 'SG'], column: '17' },
  { scratch: '26', zones: ['SH', 'SI'], column: '27' },
] as const;

/** Where each branch of a lane has an object, and where it changes the long notes or the zones of the lane. */
function collectChangedSpans(all: BeMusicJSON, name: string, { places, shared }: LanePlaces): BlockSpan[] {
  return [
    ...places.map(({ at, block }) => ({ block, from: at, to: at })),
    ...changedSpans(places, shared, isInPairs(all, name)),
  ];
}

/**
 * The pairs of blocks of `all` that meet on a lane: they have objects at one position, or one has an object where a long
 * note of the other can be. Those that can put one tap in a judged FREE ZONE meet as well, and so do one that can and
 * the block of the tap. No branch resolved on its own shows what two such branches make together.
 */
export function findMeetingBlocks(all: BeMusicJSON): Array<readonly [number, number]> {
  const lanes = groupLanePlaces(all);
  const pairs = new Map<string, readonly [number, number]>();
  const meet = (blocks: ReadonlySet<number>): void => {
    const sorted = [...blocks].sort((left, right) => left - right);
    for (const [index, block] of sorted.entries())
      for (const other of sorted.slice(index + 1)) pairs.set(`${block}/${other}`, [block, other]);
  };
  const spansAt = (spans: readonly BlockSpan[], at: number): number[] =>
    spans.filter(({ from, to }) => from <= at && at <= to).map(({ block }) => block);
  for (const [name, lane] of lanes) {
    const { places } = lane;
    if (places.every(({ block }) => block === places[0]!.block)) continue;
    for (const { block, from, to } of collectChangedSpans(all, name, lane))
      for (const other of places) if (from <= other.at && other.at <= to) meet(new Set([block, other.block]));
  }
  for (const { scratch, zones, column } of ZONE_LANES) {
    // Where the branches change which taps are inside a zone.
    const spans = zones.flatMap((name) => (lanes.has(name) ? collectChangedSpans(all, name, lanes.get(name)!) : []));
    if (spans.length === 0) continue;
    const { places = [], shared = [] } = lanes.get(scratch) ?? {};
    for (const { at, block } of places) meet(new Set([block, ...spansAt(spans, at)]));
    for (const { at } of shared) meet(new Set(spansAt(spans, at)));
    // The column holds one zone or FREE ZONE at a position, whichever channel it is written on.
    const starts = new Map<number, Set<number>>();
    for (const name of [...zones, column])
      for (const { at, block } of lanes.get(name)?.places ?? [])
        starts.set(at, (starts.get(at) ?? new Set()).add(block));
    for (const blocks of starts.values()) meet(blocks);
  }
  return [...pairs.values()];
}

/**
 * Reads which blocks of `all` can put a lane object of it in play or take it out, in the order the play takes them: its
 * own, those that change its place on the lane, and those that these are nested in. A block changes nothing before it.
 */
export function createDecidingBlockReader(all: BeMusicJSON): (event: BeMusicEvent) => readonly number[] {
  const blocks = all.prepared?.conditionalBlocks ?? [];
  const lanes = collectBlockSpans(all);
  return (event) => {
    const at = chartPosition(event);
    const deciding = new Set<number>();
    const add = (block: number | undefined): void => {
      for (let index = block; index !== undefined; index = blocks[index]?.parent?.block)
        if (blocks[index] !== undefined && blocks[index]!.measure <= at) deciding.add(index);
    };
    add(event.prepared?.conditional?.block);
    for (const { block, from, to } of lanes.get(laneName(event.channel)) ?? []) if (from <= at && at <= to) add(block);
    return [...deciding].sort((left, right) => left - right);
  };
}

/** The role of a lane object, where the objects of a FREE ZONE channel count as those of a long-note channel. */
function createZoneAndLaneRoleReader(all: BeMusicJSON): (event: BeMusicEvent) => LaneSpot['role'] {
  const readRole = createLaneRoleReader(all);
  return (event) => (normalizeChannel(event.channel).startsWith('S') ? 'in-turn' : readRole(event));
}

/**
 * Whether each two objects of a lane's long-note channel make a long note. `#LNTYPE 2` joins the objects that follow each
 * other, and without one a chart can read so. The objects of `SG` / `SI` are the start and the end of a FREE ZONE; those
 * of `SF` / `SH` join when they are near.
 */
function isInPairs(all: BeMusicJSON, lane: string): boolean {
  return lane.startsWith('S') ? /^S[GI]$/u.test(lane) : all.bms.lnType === 1;
}

type BranchTag = NonNullable<NonNullable<BeMusicEvent['prepared']>['conditional']>;

/**
 * The branch `block` takes when no condition holds: its `#DEFAULT`, or without one the empty branch past its last, as an
 * `#IF` that does not hold plays nothing.
 */
export function defaultBranchOf(block: BMSConditionalBlock): number {
  return findConditionalDefaultBranch(block) ?? block.branches.length;
}

/**
 * The branch that brings the lane object `event` of `all` into play: its own, or for one of a `#DEFAULT` branch before
 * its block the one that block is nested in. `'always'` or `'never'` where the play has no say.
 */
export function findDecidingBranch(all: BeMusicJSON, event: BeMusicEvent): BranchTag | 'always' | 'never' {
  const at = chartPosition(event);
  for (let own = event.prepared?.conditional; own !== undefined;) {
    const block = all.prepared?.conditionalBlocks?.[own.block];
    if (block === undefined || block.measure <= at) return own;
    if (own.branch !== defaultBranchOf(block)) return 'never';
    own = block.parent;
  }
  return 'always';
}

/**
 * Where each block of `all` can change something, by lane: at its own objects and, on a lane with long notes, up to the
 * end object behind its last one. One that can change how the long notes behind it pair up goes on to the end of the
 * chart: its branches differ by an odd number of long-note objects, or the pairs do not follow from their number.
 */
function collectBlockSpans(all: BeMusicJSON): ReadonlyMap<string, readonly BlockSpan[]> {
  const readRole = createZoneAndLaneRoleReader(all);
  interface Lane {
    readonly places: Array<BranchTag & Pick<LaneSpot, 'at' | 'role'>>;
    /** The objects of long notes before the block of their branch, at the block. */
    readonly early: Lane['places'];
    /** The objects of long notes, and where those are that no block decides. */
    readonly ends: Array<Pick<LaneSpot, 'at' | 'role'>>;
    readonly fixedEnds: number[];
  }
  const lanes = new Map<string, Lane>();
  for (const event of all.events) {
    if (!isLaneObject(event)) continue;
    const name = laneName(event.channel);
    const lane = lanes.get(name) ?? { places: [], early: [], ends: [], fixedEnds: [] };
    lanes.set(name, lane);
    const at = chartPosition(event);
    const branch = findDecidingBranch(all, event);
    const tag = event.prepared?.conditional;
    // The value of a mine or an invisible object is none of an end object.
    const role = /^[1256S]/iu.test(event.channel) ? readRole(event) : 'note';
    if (role !== 'note') lane.ends.push({ at, role });
    if (typeof branch !== 'string') lane.places.push({ block: branch.block, branch: branch.branch, at, role });
    if (role === 'note') continue;
    if (tag === undefined) lane.fixedEnds.push(at);
    // One before its block pairs up the objects behind the block all the same.
    else if (tag !== branch)
      lane.early.push({ ...tag, at: all.prepared!.conditionalBlocks![tag.block]!.measure, role });
  }
  const spans = new Map<string, readonly BlockSpan[]>();
  for (const [name, { places, early, ends, fixedEnds }] of lanes) {
    const lane: BlockSpan[] = places.map(({ block, at }) => ({ block, from: at, to: at }));
    spans.set(name, lane);
    if (ends.length === 0) continue;
    const isCounted = isInPairs(all, name) && ends.every(({ role }) => role === 'in-turn');
    const last = new Map<number, number>();
    const odd = new Set<string>();
    for (const { block, branch, at, role } of [...places, ...early]) {
      last.set(block, Math.max(at, last.get(block) ?? 0));
      const key = `${block}/${branch}`;
      if (role === 'in-turn' && !odd.delete(key)) odd.add(key);
      if (role !== 'note' && !isCounted) last.set(block, Infinity);
    }
    for (const key of odd) last.set(Number(key.split('/')[0]), Infinity);
    for (const [block, at] of last)
      lane.push({ block, from: -Infinity, to: Math.min(...fixedEnds.filter((end) => end > at)) });
  }
  return spans;
}

/**
 * The objects of the lanes that more than one block of `all` has objects on: only there can the branches of two blocks
 * do something to each other's objects. A scratch lane and the judged FREE ZONEs beside it count as one lane. Every lane
 * when a FREE ZONE is on one of them, which other lanes can decide the meaning of.
 */
export function selectContestedObjects(all: BeMusicJSON): BeMusicEvent[] {
  const objects = all.events.filter(isLaneObject);
  const blocks = new Map<string, Set<number>>();
  const channels = new Set<string>();
  for (const { channel, prepared: { conditional: tag } = {} } of objects) {
    const lane = laneName(channel);
    channels.add(lane);
    if (tag !== undefined) blocks.set(lane, (blocks.get(lane) ?? new Set()).add(tag.block));
  }
  const isContested = (...lanes: readonly string[]): boolean =>
    new Set(lanes.flatMap((lane) => [...(blocks.get(lane) ?? [])])).size > 1;
  const isZoneContested = ZONE_LANES.some(
    ({ scratch, zones, column }) =>
      isContested(column) || (zones.some((zone) => channels.has(zone)) && isContested(scratch, column, ...zones)),
  );
  if (isZoneContested) return objects;
  return objects.filter(({ channel }) => isContested(laneName(channel)));
}

/** The lane of the objects of `channel`, by the channel of its notes: `11` for `31`, `51` and `D1`. */
export function laneName(channel: string): string {
  const [kind = '', lane = ''] = normalizeChannel(channel);
  return `${'35D'.includes(kind) ? 1 : '46E'.includes(kind) ? 2 : kind}${lane}`;
}

/**
 * Where on a lane each branch of `places` changes the long notes that the objects outside the blocks (`shared`) make
 * alone: the spans of those it adds and of those it takes away. Both are sorted by position. Where the objects of the
 * long-note channels are not known to be `inPairs`, a branch with one of them can change the whole lane.
 */
function changedSpans(places: readonly LanePlace[], shared: readonly LaneSpot[], inPairs: boolean): BlockSpan[] {
  const branches = new Map<string, LanePlace[]>();
  for (const place of places) {
    const key = `${place.block}/${place.branch}`;
    const own = branches.get(key);
    if (own === undefined) branches.set(key, [place]);
    else own.push(place);
  }
  const alone = pairLongSpans(shared);
  return [...branches.values()].flatMap((own) => {
    const { block } = own[0]!;
    if (!inPairs && own.some(({ role }) => role === 'in-turn')) return [{ block, from: -Infinity, to: Infinity }];
    const together = pairLongSpans([...shared, ...own].sort((left, right) => left.at - right.at));
    const changed = [
      ...[...together].filter(([key]) => !alone.has(key)),
      ...[...alone].filter(([key]) => !together.has(key)),
    ];
    return changed.map(([, span]) => ({ block, ...span }));
  });
}

/**
 * The long notes `objects` make on their lane, by start and end: to the end of the chart for one without an end. One that
 * starts while the lane is still held is none, so a branch can bring it back, or take it away, with the note before it.
 */
function pairLongSpans(objects: readonly LaneSpot[]): Map<string, { from: number; to: number }> {
  const { pairs, open, strayEnds } = pairLaneObjects(objects);
  let heldTo = -Infinity;
  const spans = [
    ...pairs.flatMap(({ start, end }) => {
      if (start.at <= heldTo) return [];
      heldTo = end.at;
      return [{ from: start.at, to: end.at }];
    }),
    ...(open === undefined ? [] : [{ from: open.at, to: Infinity }]),
    // A branch of another block can hold the note an end object without one would end.
    ...strayEnds.map(({ at }) => ({ from: -Infinity, to: at })),
  ];
  return new Map(spans.map((span) => [`${span.from}/${span.to}`, span]));
}

/** The objects of one lane by their {@link taggedKey}. */
type LaneIndex = ReadonlyMap<string, LaneObject>;

const EMPTY_LANE: LaneIndex = new Map();

/** The lane objects among `items`, by lane. */
function indexObjects(
  items: readonly LaneObject[],
  keyOf: (event: BeMusicEvent) => string,
): ReadonlyMap<string, LaneIndex> {
  const lanes = new Map<string, Map<string, LaneObject>>();
  for (const item of items) {
    if (!isLaneObject(item.event)) continue;
    const name = laneName(item.event.channel);
    const lane = lanes.get(name) ?? new Map<string, LaneObject>();
    lanes.set(name, lane.set(keyOf(item.event), item));
  }
  return lanes;
}

/** The judged FREE ZONE each tap inside one belongs to in `chart`, by its key and end: the one that starts first. */
function* findZonesOfInnerNotes(
  chart: ResolvedChart,
  keyOf: (event: BeMusicEvent) => string,
): Generator<readonly [LaneObject, string]> {
  const zones = chart.notes.flatMap(({ judgedZone, event, channel, seconds, endBeat, endSeconds = seconds }) =>
    judgedZone === true
      ? [{ lane: judgedZoneLane(channel), key: `${keyOf(event)}/${endBeat}`, ...toZoneSpan(seconds, endSeconds) }]
      : [],
  );
  if (zones.length === 0) return;
  zones.sort((left, right) => left.startUs - right.startUs);
  const find = createZoneLookup(zones);
  for (const note of chart.notes) {
    if (note.zoneInner !== true) continue;
    const zone = find(toMicroseconds(note.seconds), ({ lane }) => lane === note.channel);
    if (zone !== undefined) yield [note, zone.key];
  }
}

function toZoneSpan(seconds: number, endSeconds: number): { startUs: number; endUs: number } {
  return { startUs: toMicroseconds(seconds), endUs: toMicroseconds(endSeconds) };
}

/** The version of a lane object `event` is: {@link laneObjectKey}, or `key` in its place, with the branch that has it. */
export function taggedKey(event: BeMusicEvent, key: string = laneObjectKey(event)): string {
  const { prepared: { conditional: tag } = {} } = event;
  return `${tag === undefined ? '' : `${tag.block}/${tag.branch}`}/${key}`;
}

/**
 * Numbers the notes of one list that share a microsecond, a lane of the chart and a tag, or have none
 * (`TimedPlayableNote.alternate`). With a tag they are different objects, of which the play takes the one its branches
 * together make: the tag has a branch no block takes. Without one the play has them all: LR2's EXTRA MODE can put a sound
 * where a note is, and a very fast tempo several rows in a microsecond.
 */
export function numberAlternates(notes: ReadonlyArray<TimedPlayableNote | TimedLandmineNote>): void {
  for (const [note, number] of rankAlternates(notes)) if (number > 0) note.alternate = number;
}

/** The number {@link numberAlternates} gives each note, 0 for the first of a place. */
export function rankAlternates<Note extends TimedPlayableNote | TimedLandmineNote>(
  notes: readonly Note[],
): Map<Note, number> {
  const counts = new Map<string, number>();
  const ranks = new Map<Note, number>();
  for (const note of notes) {
    const tag = note.event.prepared?.conditional;
    const isDoubled = 'doubled' in note && note.doubled === true;
    const key = [
      tag?.block,
      tag?.branch,
      resolveReplaySourceChannel(note),
      toMicroseconds(note.seconds),
      isDoubled,
    ].join('/');
    const count = counts.get(key) ?? 0;
    counts.set(key, count + 1);
    ranks.set(note, count);
  }
  return ranks;
}

function isLongNote(item: LaneObject): boolean {
  // The tail of a FREE ZONE is fixed, and nobody judges it.
  return tailOf(item) !== undefined && !('freeZone' in item && item.freeZone === true);
}

function tailOf(item: LaneObject): number | undefined {
  return 'endBeat' in item ? item.endBeat : undefined;
}

/** Whether the branches make the same of an object but for its time, which follows the tempo. */
function isSameShape(left: LaneObject, right: LaneObject): boolean {
  if (isPlainTap(left) && isPlainTap(right)) return true;
  return shapeOf(left) === shapeOf(right);
}

/** Whether {@link shapeOf} has nothing to tell of `item` but that it is a tap, as for most notes of a chart. */
function isPlainTap(item: LaneObject): boolean {
  return (
    'kind' in item &&
    item.kind === 'tap' &&
    item.endBeat === undefined &&
    item.lnMode === undefined &&
    item.judgedZone === undefined &&
    item.zoneInner === undefined &&
    item.soundEvents === undefined &&
    item.endSoundEvent === undefined
  );
}

/** All of `item` that a branch can change but its time. */
function shapeOf(item: LaneObject): string {
  if (!('kind' in item)) return '';
  const { kind, endBeat, lnMode, judgedZone, zoneInner, soundEvents, endSoundEvent } = item;
  return JSON.stringify([
    kind,
    endBeat,
    lnMode,
    judgedZone,
    zoneInner,
    soundEvents?.map(laneObjectKey),
    endSoundEvent && laneObjectKey(endSoundEvent),
  ]);
}

/** The outermost block around each block, or the block itself: resolving a block on its path switches all of them. */
function rootBlocks(blocks: readonly BMSConditionalBlock[]): readonly number[] {
  const roots: number[] = [];
  // A block comes after the one it is nested in.
  for (const [block, { parent }] of blocks.entries())
    roots.push(parent === undefined ? block : (roots[parent.block] ?? block));
  return roots;
}

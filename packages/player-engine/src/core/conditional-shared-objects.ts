import {
  createLaneRoleReader,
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
      } else if (other === undefined || !isSameShape(item, other)) {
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

/** An object of a branch on a lane. */
interface LanePlace extends LaneSpot {
  readonly block: number;
  readonly branch: number;
}

/**
 * The pairs of blocks of `all` that meet on a lane: they have objects at one position, or one has an object where a long
 * note of the other can be. No branch resolved on its own shows what two such branches make together.
 */
export function findMeetingBlocks(all: BeMusicJSON): Array<readonly [number, number]> {
  const readRole = createLaneRoleReader(all);
  // `#LNTYPE 2` joins the objects of the long-note channels that follow each other; without one a chart can read so.
  const inPairs = all.bms.lnType === 1;
  const lanes = new Map<string, { places: LanePlace[]; shared: LaneSpot[] }>();
  for (const event of all.events) {
    const { prepared: { conditional: tag } = {} } = event;
    if (!isLaneObject(event)) continue;
    const channel = normalizeChannel(event.channel);
    const role = readRole(event);
    const name = role === 'in-turn' ? `${Number(channel[0]) - 4}${channel[1]}` : channel;
    const lane = lanes.get(name) ?? { places: [], shared: [] };
    lanes.set(name, lane);
    const place: LaneSpot = { at: chartPosition(event), role, order: event.bmsLineOrder };
    if (tag === undefined) lane.shared.push(place);
    else lane.places.push({ ...place, ...tag });
  }
  const pairs = new Map<string, readonly [number, number]>();
  for (const { places, shared } of lanes.values()) {
    if (places.every(({ block }) => block === places[0]!.block)) continue;
    places.sort((left, right) => left.at - right.at);
    shared.sort((left, right) => left.at - right.at);
    const spans = [
      ...places.map(({ at, block }) => ({ block, from: at, to: at })),
      ...changedSpans(places, shared, inPairs),
    ];
    for (const { block, from, to } of spans)
      for (const other of places) {
        if (other.block === block || other.at < from || other.at > to) continue;
        const pair = [Math.min(block, other.block), Math.max(block, other.block)] as const;
        pairs.set(pair.join('/'), pair);
      }
  }
  return [...pairs.values()];
}

/**
 * The objects of the lanes that more than one block of `all` has objects on: only there can the branches of two blocks
 * do something to each other's objects. Every lane when a FREE ZONE channel is one of them, which other lanes can decide
 * the meaning of.
 */
export function selectContestedObjects(all: BeMusicJSON): BeMusicEvent[] {
  const objects = all.events.filter(isLaneObject);
  const blocks = new Map<string, Set<number>>();
  for (const { channel, prepared: { conditional: tag } = {} } of objects) {
    if (tag === undefined) continue;
    const lane = laneName(channel);
    blocks.set(lane, (blocks.get(lane) ?? new Set()).add(tag.block));
  }
  const isContested = (lane: string): boolean => (blocks.get(lane)?.size ?? 0) > 1;
  if (isContested('17') || isContested('27')) return objects;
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
function changedSpans(
  places: readonly LanePlace[],
  shared: readonly LaneSpot[],
  inPairs: boolean,
): Array<{ block: number; from: number; to: number }> {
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

function taggedKey(event: BeMusicEvent): string {
  const { prepared: { conditional: tag } = {} } = event;
  return `${tag === undefined ? '' : `${tag.block}/${tag.branch}`}/${laneObjectKey(event)}`;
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

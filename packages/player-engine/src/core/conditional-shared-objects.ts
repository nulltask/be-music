import type { ResolvedChart, ResolvedNote, TimedSampleTrigger } from '@be-music/chart-model';
import {
  normalizeChannel,
  normalizeObjectKey,
  resolveBMSBase,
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

/** Compares the branches of `blocks` with `resolved`, the chart of the `#DEFAULT` ones. */
export function collectSharedObjects(resolved: ResolvedChart, blocks: readonly BMSConditionalBlock[]): SharedObjects {
  const standing = new Map(LANE_OBJECT_LISTS.map((list) => [list, indexObjects(resolved[list])]));
  const decided = new Map<string, Set<number>>();
  let settles = false;
  const decide = (list: LaneObjectList, { event }: LaneObject, block: number): void => {
    const key = `${list}/${taggedKey(event)}`;
    const others = decided.get(key);
    if (others === undefined) decided.set(key, new Set([block]));
    else others.add(block);
    // The tag of its own branch, the choice of another block, or that of a block around or inside this one decides too.
    if (event.conditional !== undefined || (others?.size ?? 0) > 1 || isNested(blocks, block)) settles = true;
    // A note that loses its place still sounds: its sound goes with it.
    if (list === 'shadowedNotes') decide('sampleTriggers', { event } as TimedSampleTrigger, block);
  };
  return {
    compare(block, alternative) {
      const from = blocks[block]!.measure;
      for (const list of LANE_OBJECT_LISTS) {
        const before = standing.get(list)!;
        const after = indexObjects(alternative[list]);
        for (const [key, item] of before) {
          if (isInTree(blocks, item.event.conditional, block)) continue;
          const other = after.get(key);
          const movesTail = isLongNote(item) && (other === undefined || tailOf(other) !== tailOf(item));
          if (chartPosition(item.event) < from) {
            // Its head is past at the choice: the branch only decides where it ends.
            if (movesTail) settles = true;
          } else if (other === undefined || shapeOf(item) !== shapeOf(other)) {
            decide(list, item, block);
            // A press ahead of the block can already hold it.
            if (movesTail && other !== undefined && isLongNote(other)) settles = true;
          }
        }
        for (const [key, item] of after) {
          if (before.has(key) || isInTree(blocks, item.event.conditional, block)) continue;
          if (chartPosition(item.event) >= from) decide(list, item, block);
        }
      }
    },
    isDecidedBy: (block, list, { event }) => decided.get(`${list}/${taggedKey(event)}`)?.has(block) === true,
    decidingBlock: (list, { event }) => {
      const [first] = decided.get(`${list}/${taggedKey(event)}`) ?? [];
      return first;
    },
    get settles() {
      return settles;
    },
  };
}

/** An object on a lane, in the order of the lane. */
interface LaneSpot {
  readonly at: number;
  /** An object of the long-note channels, or an end object among the normal ones. */
  readonly long: 'object' | 'end' | undefined;
  /** The order of its line, where the chart has several for its measure and channel. */
  readonly order: number | undefined;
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
  const base = resolveBMSBase(all);
  const { lnObjs = [], cnObjs = [], hcnObjs = [], hlnObjs = [] } = all.bms;
  const ends = new Set([lnObjs, cnObjs, hcnObjs, hlnObjs].flat().map((value) => normalizeObjectKey(value, base)));
  // `#LNTYPE 2` joins the objects of the long-note channels that follow each other; without one a chart can read so.
  const inPairs = all.bms.lnType === 1;
  const lanes = new Map<string, { places: LanePlace[]; shared: LaneSpot[] }>();
  for (const event of all.events) {
    const { conditional: tag } = event;
    if (!isLaneObject(event)) continue;
    const channel = normalizeChannel(event.channel);
    const isLong = /^[56]/u.test(channel);
    const name = isLong ? `${Number(channel[0]) - 4}${channel[1]}` : channel;
    const long = isLong ? 'object' : ends.has(normalizeObjectKey(event.value, base)) ? 'end' : undefined;
    const lane = lanes.get(name) ?? { places: [], shared: [] };
    lanes.set(name, lane);
    const place: LaneSpot = { at: chartPosition(event), long, order: event.bmsLineOrder };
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
  for (const { channel, conditional: tag } of objects) {
    if (tag === undefined) continue;
    const lane = laneName(channel);
    blocks.set(lane, (blocks.get(lane) ?? new Set()).add(tag.block));
  }
  const isContested = (lane: string): boolean => (blocks.get(lane)?.size ?? 0) > 1;
  if (isContested('17') || isContested('27')) return objects;
  return objects.filter(({ channel }) => isContested(laneName(channel)));
}

/** The lane of the objects of `channel`, by the channel of its notes: `11` for `31`, `51` and `D1`. */
function laneName(channel: string): string {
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
    if (!inPairs && own.some(({ long }) => long === 'object')) return [{ block, from: -Infinity, to: Infinity }];
    const together = pairLongSpans([...shared, ...own].sort((left, right) => left.at - right.at));
    const changed = [
      ...[...together].filter(([key]) => !alone.has(key)),
      ...[...alone].filter(([key]) => !together.has(key)),
    ];
    return changed.map(([, span]) => ({ block, ...span }));
  });
}

/** The long notes `objects` make on their lane, by start and end: to the end of the chart for one without an end. */
function pairLongSpans(objects: readonly LaneSpot[]): Map<string, { from: number; to: number }> {
  const spans = new Map<string, { from: number; to: number }>();
  const add = (from: number, to: number): void => void spans.set(`${from}/${to}`, { from, to });
  /** The object an end ties to: the open one of the long-note channels, or the last normal one. */
  let open: number | undefined;
  let last: number | undefined;
  for (const { at, long } of keepLaterLines(objects)) {
    if (long === undefined) last = at;
    else if (long === 'end') {
      add(last ?? -Infinity, at);
      last = undefined;
    } else if (open !== undefined && at > open) {
      add(open, at);
      open = undefined;
    }
    // As `resolveBMSLongNotesType1` has it, an object that ends no note begins one, also where another just ended.
    else open = at;
  }
  if (open !== undefined) add(open, Infinity);
  return spans;
}

/** `objects` without the normal ones that a later line replaces: a lane has one of them at a position. */
function keepLaterLines(objects: readonly LaneSpot[]): LaneSpot[] {
  const kept: LaneSpot[] = [];
  let last = -1;
  for (const object of objects) {
    const rival = kept[last];
    if (object.long === 'object') kept.push(object);
    else if (rival === undefined || rival.at !== object.at) last = kept.push(object) - 1;
    else if ((object.order ?? -1) >= (rival.order ?? -1)) kept[last] = object;
  }
  return kept;
}

function indexObjects(items: readonly LaneObject[]): Map<string, LaneObject> {
  const index = new Map<string, LaneObject>();
  for (const item of items) if (isLaneObject(item.event)) index.set(taggedKey(item.event), item);
  return index;
}

function taggedKey(event: BeMusicEvent): string {
  const { conditional: tag } = event;
  return `${tag === undefined ? '' : `${tag.block}/${tag.branch}`}/${laneObjectKey(event)}`;
}

function isLongNote(item: LaneObject): boolean {
  // The tail of a FREE ZONE is fixed, and nobody judges it.
  return tailOf(item) !== undefined && !('freeZone' in item && item.freeZone === true);
}

function tailOf(item: LaneObject): number | undefined {
  return 'endBeat' in item ? item.endBeat : undefined;
}

/** All of `item` that a branch can change but its time, which follows the tempo. */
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

/** Whether another block is inside `block` or around it. */
function isNested(blocks: readonly BMSConditionalBlock[], block: number): boolean {
  return blocks[block]!.parent !== undefined || blocks.some(({ parent }) => parent?.block === block);
}

/** Whether the branch of `tag` is in a block nested with `block`: resolving either on its path switches both. */
function isInTree(
  blocks: readonly BMSConditionalBlock[],
  tag: BeMusicConditionalTag | undefined,
  block: number,
): boolean {
  return tag !== undefined && rootBlock(blocks, tag.block) === rootBlock(blocks, block);
}

function rootBlock(blocks: readonly BMSConditionalBlock[], block: number): number {
  let root = block;
  for (let parent = blocks[root]?.parent; parent !== undefined; parent = blocks[root]?.parent) root = parent.block;
  return root;
}

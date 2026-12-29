import {
  findConditionalDefaultBranch,
  isBMSDynamicVolumeChangeChannel,
  isReversingBPMEvent,
  replacesMeasureLength,
  resolveChart,
  type ResolveChartOptions,
  type ResolvedChart,
  type ResolvedNote,
  type ResolvedVolumeChange,
  type TimedSampleTrigger,
} from '@be-music/chart-model';
import {
  normalizeChannel,
  type BMSConditionalBlock,
  type BeMusicConditionalTag,
  type BeMusicEvent,
  type BeMusicJSON,
} from '@be-music/chart-source';
import {
  LANE_OBJECT_LISTS,
  chartPosition,
  collectBlockLanes,
  collectSharedObjects,
  findMeetingBlocks,
  isLaneObject,
  laneName,
  laneObjectKey,
  selectContestedObjects,
  type LaneObject,
} from './conditional-shared-objects.ts';
import { withChartOverrides } from './resolved-chart-overrides.ts';

/*
 * KaleidBeat's `#CONDITIONAL` blocks in play. The chart a play resolves keeps every branch (`resolvePlayChart` with
 * `conditionalBranches`); the play is built on its `#DEFAULT` content, which is what is counted for TOTAL and the note
 * count, and the notes of the other branches are added to it as alternatives that wait until their block picks them.
 */

/**
 * The branch `block` takes when no condition holds: its `#DEFAULT`, or without one the empty branch past its last, as an
 * `#IF` that does not hold plays nothing.
 */
function defaultBranchOf(block: BMSConditionalBlock): number {
  return findConditionalDefaultBranch(block) ?? block.branches.length;
}

/** A branch `block` never takes: past the empty one that stands for a missing `#DEFAULT` and for a closed block. */
export function unpickedBranch(block: { readonly branches: readonly unknown[] }): number {
  return block.branches.length + 1;
}

/**
 * The branch block `index` is counted and started on. The empty branch past its last keeps a block inside a branch that
 * is not the default out of the default count and replay layout.
 */
export function baselineBranch(blocks: readonly BMSConditionalBlock[], index: number): number {
  const block = blocks[index]!;
  let parent = block.parent;
  while (parent) {
    if (parent.block >= index || !blocks[parent.block] || defaultBranchOf(blocks[parent.block]!) !== parent.branch)
      return block.branches.length;
    index = parent.block;
    parent = blocks[index]!.parent;
  }
  return defaultBranchOf(block);
}

/** `event` as an object of the `#CONDITIONAL` branch `tag`. */
function tagEvent(event: BeMusicEvent, tag: BeMusicConditionalTag): BeMusicEvent {
  return { ...event, prepared: { ...event.prepared, conditional: tag } };
}

/** Whether `event` belongs to a branch of a `#CONDITIONAL` block other than its default: an alternative. */
export function isConditionalAlternative(
  event: Pick<BeMusicEvent, 'prepared'>,
  blocks: ReadonlyArray<BMSConditionalBlock> | undefined,
): boolean {
  const tag = event.prepared?.conditional;
  if (tag === undefined || blocks === undefined) return false;
  const block = blocks[tag.block];
  return block === undefined || baselineBranch(blocks, tag.block) !== tag.branch;
}

/**
 * How to resolve a chart of other branches of `resolved` (the chart of the default ones): its lanes are read as those of
 * `resolved`, which are bound. `playVariant` is the variant before a play option converted `resolved` to another.
 */
export function branchChartOptions(
  resolved: Pick<ResolvedChart, 'randomDraws' | 'footPedalChannel' | 'playVariant' | 'inferBmsLNTypeWhenMissing'>,
  playVariant: ResolvedChart['playVariant'] = resolved.playVariant,
): ResolveChartOptions {
  return {
    randomDraws: resolved.randomDraws,
    // Channel 17 is what the default chart plays it as: the pedal or a FREE ZONE.
    ...(resolved.footPedalChannel === '17' ? { recordedLaneMode: 'FOOTPEDAL' } : {}),
    playVariant,
    inferBmsLNTypeWhenMissing: resolved.inferBmsLNTypeWhenMissing,
  };
}

/**
 * The branch each block of a chart with `#CONDITIONAL` blocks plays, given those already taken: the `#DEFAULT` branch
 * for a block yet to pick. An object tagged with a block and a branch is in play when they match.
 */
export function resolveConditionalBranches(
  blocks: readonly BMSConditionalBlock[] | undefined,
  selections: readonly (number | undefined)[] = [],
): readonly number[] {
  return blocks?.map((_, index) => selections[index] ?? baselineBranch(blocks, index)) ?? [];
}

export function conditionalMeasures(
  all: BeMusicJSON,
  selections: readonly (number | undefined)[] = [],
): BeMusicJSON['measures'] {
  const blocks = all.prepared?.conditionalBlocks;
  if (!blocks?.some((block) => block.measureLengths)) return all.measures;
  const measures = new Map(all.measures.map((entry) => [entry.index, entry]));
  const choices = resolveConditionalBranches(blocks, selections);
  for (const [i, block] of blocks.entries()) {
    const choice = choices[i];
    for (const { branch, ...next } of block.measureLengths ?? []) {
      // A decision cannot resize the elapsed part of a measure, and a later line of the file keeps the length it sets.
      if (branch === choice && next.index >= block.measure && replacesMeasureLength(next, measures.get(next.index)))
        measures.set(next.index, next);
    }
  }
  return [...measures.values()].sort((a, b) => a.index - b.index);
}

/** The chart of `all`'s untagged content and its `#DEFAULT` branches: the chart a play is counted and started on. */
export function selectConditionalDefaultChart(all: BeMusicJSON): BeMusicJSON {
  const blocks = all.prepared?.conditionalBlocks;
  if (blocks === undefined || blocks.length === 0) return all;
  return {
    ...all,
    measures: conditionalMeasures(all),
    events: all.events.filter((event) => !isConditionalAlternative(event, blocks)),
  };
}

/** How close two beats count as one place, as for the tempo points (`createTimingResolver`). */
const BEAT_EPSILON = 1e-9;

interface TimingInterval {
  block: number;
  after: number;
  until: number;
}

/**
 * The BPM `timing` arrives at `beat` with. A change at `beat` itself does not count: at a block it can belong to a branch
 * the play does not take, and then the BPM from before the block goes on.
 */
function bpmAheadOf({ tempoPoints }: ResolvedChart['timing'], beat: number): number | undefined {
  return tempoPoints.filter((point) => point.beat < beat - BEAT_EPSILON).at(-1)?.bpm;
}

// A shared note needs only one branch tag if every previous choice has rejoined
// the default clock before the next block. Return undefined when subsequent decisions need a live clock.
function timingIntervals(
  all: BeMusicJSON,
  blocks: readonly BMSConditionalBlock[],
  resolved: ResolvedChart,
  alternative: (block: number, branch: number) => ResolvedChart,
): TimingInterval[] | undefined {
  // Only a referenced reversal freezes the LR2 event pump. A negative STOP changes the clock.
  if (all.events.some((event) => isReversingBPMEvent(all, event))) return undefined;
  if (blocks.some((block) => block.measureLengths)) return undefined;
  if (blocks.some((block) => block.parent))
    return all.events.some((event) => event.prepared?.conditional && ['03', '08', '09'].includes(event.channel))
      ? undefined
      : [];
  const starts = new Map<number, number>();
  for (const event of all.events) {
    if (!event.prepared?.conditional) continue;
    const block = event.prepared.conditional.block;
    const at = chartPosition(event);
    if (at >= (blocks[block + 1]?.measure ?? Infinity)) return undefined;
    if (!['03', '08', '09'].includes(event.channel)) continue;
    starts.set(block, Math.min(at, starts.get(block) ?? Infinity));
  }
  const intervals: TimingInterval[] = [];
  for (const [block, after] of starts) {
    const current = blocks[block]!;
    const fallback = defaultBranchOf(current);
    const until = blocks[block + 1]?.measure ?? Infinity;
    if (Number.isFinite(until)) {
      const measure = Math.floor(until);
      const beat = resolved.beatResolver.measureToBeat(measure, until - measure);
      for (let branch = 0; branch < current.branches.length; branch++) {
        if (branch === fallback) continue;
        const timing = alternative(block, branch).timing;
        if (
          Math.abs(timing.beatToSeconds(beat) - resolved.timing.beatToSeconds(beat)) > 1e-9 ||
          bpmAheadOf(timing, beat) !== bpmAheadOf(resolved.timing, beat)
        )
          return undefined;
      }
    }
    intervals.push({ block, after, until });
  }
  return intervals.length > 0 && crossesInterval(all, blocks, intervals, resolved, alternative) ? undefined : intervals;
}

/** Whether a long note starts before a tempo change another block decides and ends on the clock of the branch taken. */
function crossesInterval(
  all: BeMusicJSON,
  blocks: readonly BMSConditionalBlock[],
  intervals: readonly TimingInterval[],
  resolved: ResolvedChart,
  alternative: (block: number, branch: number) => ResolvedChart,
): boolean {
  const starts = intervals.map(({ block, after }) => {
    const measure = Math.floor(after);
    return { block, after, beat: resolved.beatResolver.measureToBeat(measure, after - measure) };
  });
  const crosses = (chart: ResolvedChart): boolean =>
    [chart.notes, chart.invisibleNotes, chart.dummyNotes].some((notes) =>
      notes.some(({ event, endBeat }) => {
        if (endBeat === undefined) return false;
        // The branch that changes the tempo resolves its own long notes on its clock.
        return starts.some(
          ({ block, after, beat }) =>
            event.prepared?.conditional?.block !== block && chartPosition(event) <= after && endBeat > beat,
        );
      }),
    );
  if (crosses(resolved)) return true;
  const alternatives = new Map<string, BeMusicConditionalTag>();
  for (const event of all.events) {
    const tag = event.prepared?.conditional;
    if (tag && isConditionalAlternative(event, blocks)) alternatives.set(tag.block + '/' + tag.branch, tag);
  }
  return [...alternatives.values()].some(({ block, branch }) => crosses(alternative(block, branch)));
}

/**
 * The volume (`97` / `98`) and `#EXRANKxx` (`A0`) changes of every branch of a chart with `#CONDITIONAL` blocks, in time
 * order, each on the clock of its branch. A play applies those of the branches it takes.
 */
export interface ConditionalChanges {
  readonly volume: readonly ResolvedVolumeChange[];
  readonly judgeRank: ResolvedChart['judgeRank']['changes'];
}

/**
 * Collects the {@link ConditionalChanges} of `all`, or returns `undefined` when it has none. A shared change behind a
 * tempo change of a block (`intervals`) is given once for each branch, on that branch's clock (`timings`).
 */
function collectConditionalChanges(
  all: BeMusicJSON,
  resolved: ResolvedChart,
  options: ResolveChartOptions,
  intervals: readonly TimingInterval[],
  timings: ReadonlyMap<number, ReadonlyMap<number, ResolvedChart['timing']>>,
): ConditionalChanges | undefined {
  if (!all.events.some(({ channel }) => channel === 'A0' || isBMSDynamicVolumeChangeChannel(channel))) return undefined;
  const place = <T extends { readonly event: BeMusicEvent; readonly seconds: number }>(changes: readonly T[]): T[] =>
    changes
      .flatMap((change) => {
        const { event } = change;
        const on = (item: T, timing: ResolvedChart['timing']): T => ({
          ...item,
          seconds: Math.max(0, timing.eventToSeconds(event)),
        });
        const tag = event.prepared?.conditional;
        if (tag) return [on(change, timings.get(tag.block)?.get(tag.branch) ?? resolved.timing)];
        const interval = intervals.find(
          (range) => chartPosition(event) > range.after && chartPosition(event) < range.until,
        );
        if (!interval) return [on(change, resolved.timing)];
        const fallback = defaultBranchOf(all.prepared!.conditionalBlocks![interval.block]!);
        return [[fallback, resolved.timing] as const, ...(timings.get(interval.block) ?? [])].map(([branch, timing]) =>
          on(tagInterval(change, interval, branch), timing),
        );
      })
      .sort((left, right) => left.seconds - right.seconds);
  // Changes at one position apply in the order the chart written without blocks has them: that of all its events.
  const every = resolveChart(all, options);
  return { volume: place(every.volumeChanges), judgeRank: place(every.judgeRank.changes) };
}

function tagInterval<T extends { event: BeMusicEvent }>(item: T, interval: TimingInterval, branch: number): T {
  const { event } = item;
  if (event.prepared?.conditional || chartPosition(event) <= interval.after || chartPosition(event) >= interval.until)
    return item;
  return { ...item, event: tagEvent(event, { block: interval.block, branch }) };
}

/** What {@link addConditionalAlternatives} makes of a chart. */
export interface ConditionalAlternatives {
  readonly chart: ResolvedChart;
  /** The chart of every branch, when a play has to follow its branches on a live clock. */
  readonly carry?: BeMusicJSON | undefined;
  /** Whether the play settles its notes at each choice: their tags do not tell all of what the branches do to them. */
  readonly settles?: boolean;
  readonly timings?: ReadonlyMap<number, ReadonlyMap<number, ResolvedChart['timing']>> | undefined;
  readonly changes?: ConditionalChanges | undefined;
}

/**
 * Adds the notes, mines, invisible objects and BGM of `all`'s alternative branches to `resolved` (the chart of its
 * default content). Each alternative is resolved on the chart its branch makes in place of its block's default, with
 * the other blocks at their defaults, so its long notes pair and its notes stack as they would were it the default. A
 * note outside a block that its branches change is there once for each branch, tagged with it.
 */
export function addConditionalAlternatives(
  resolved: ResolvedChart,
  all: BeMusicJSON,
  options: ResolveChartOptions,
  useLiveClock = false,
): ConditionalAlternatives {
  const blocks = all.prepared?.conditionalBlocks;
  if (blocks === undefined || blocks.length === 0) return { chart: resolved };
  const lanes = collectBlockLanes(all, blocks, options);
  const resolveAlternative = createAlternativeResolver(resolved, all, blocks, options, lanes);
  const intervalsForChart = timingIntervals(all, blocks, resolved, resolveAlternative);
  const dynamicOptions = all.events.some(
    (event) => event.channel === 'A6' && (event.prepared?.conditional || intervalsForChart?.length),
  );
  const liveScroll = useLiveClock && all.events.some((event) => event.prepared?.conditional && event.channel === 'SC');
  const plan =
    dynamicOptions || liveScroll || (useLiveClock && intervalsForChart?.length) ? undefined : intervalsForChart;
  const collect = (intervals: readonly TimingInterval[] | undefined) =>
    collectAlternatives(resolved, all, blocks, intervals, resolveAlternative, lanes);
  const meeting = findMeetingBlocks(all);
  let alternatives = collect(meeting.length > 0 ? undefined : plan);
  const settles = meeting.length > 0 || alternatives.settles;
  // The notes a play settles follow a live clock, so no branch comes timed on its own.
  if (alternatives.settles && meeting.length === 0 && plan !== undefined) alternatives = collect(undefined);
  if (settles && blocks.length > 1)
    addUnmetObjects(alternatives.lists, meeting, all, blocks, resolved, options, lanes !== undefined);
  const intervals = settles ? undefined : plan;
  const { lists, timings } = alternatives;
  const changes = collectConditionalChanges(all, resolved, options, intervals ?? [], timings);
  const carry = intervals === undefined ? all : undefined;
  if (!alternatives.added) return { chart: resolved, carry, changes };
  const byTime = (left: ResolvedNote, right: ResolvedNote): number =>
    (!intervals?.length ? 0 : left.seconds - right.seconds) ||
    left.beat - right.beat ||
    (left.channel < right.channel ? -1 : left.channel > right.channel ? 1 : 0);
  const { sampleTriggers, ...notes } = lists;
  for (const list of Object.values(notes)) list.sort(byTime);
  sampleTriggers.sort((left, right) => left.seconds - right.seconds);
  return {
    carry,
    settles,
    changes,
    timings: timings.size ? timings : undefined,
    chart: withChartOverrides(resolved, lists),
  };
}

/**
 * Resolves the chart a branch makes in place of its block's default, with the other blocks at their defaults. Without
 * `whole`, a chart whose `lanes` are known can lack what the branch leaves as the default chart has it: the objects of
 * the lanes the block does not change, and the BGM outside the blocks. Its tempo is always that of the branch.
 */
type AlternativeResolver = {
  (block: number, branch: number, whole?: boolean): ResolvedChart;
  /** Lets go of the charts of the branches of `block`. */
  forget: (block: number) => void;
};

function createAlternativeResolver(
  resolved: ResolvedChart,
  all: BeMusicJSON,
  blocks: readonly BMSConditionalBlock[],
  options: ResolveChartOptions,
  lanes: ReadonlyArray<ReadonlySet<string>> | undefined,
): AlternativeResolver {
  const filled = new Set<string>();
  for (const { prepared: { conditional: tag } = {} } of all.events) if (tag) filled.add(tag.block + '/' + tag.branch);
  const nesting = new Set(blocks.map(({ parent }) => parent?.block));
  // An event without a lane here is in every chart: it can change the tempo, or it is a block's own.
  const laneOf = all.events.map((event): string | undefined => {
    if (isLaneObject(event)) return laneName(event.channel);
    return event.prepared?.conditional === undefined && normalizeChannel(event.channel) === '01' ? 'BGM' : undefined;
  });
  // Every branch without an object makes the same chart.
  const cache = new Map<number, Map<string, ResolvedChart>>();
  const resolve = (block: number, branch: number, whole = false): ResolvedChart => {
    const charts = cache.get(block) ?? new Map<string, ResolvedChart>();
    cache.set(block, charts);
    const changed = whole ? undefined : lanes?.[block];
    const isOwn = nesting.has(block) || filled.has(block + '/' + branch);
    const slot = `${isOwn ? branch : ''}/${changed === undefined}`;
    const cached = charts.get(slot);
    if (cached) return cached;
    // Resolve on the path to this branch, so a sibling's default cannot shadow the same lane.
    const path = new Map([[block, branch]]);
    let parent = blocks[block]!.parent;
    while (parent && !path.has(parent.block)) {
      path.set(parent.block, parent.branch);
      parent = blocks[parent.block]?.parent;
    }
    const choices: (number | undefined)[] = [];
    for (const [index, current] of blocks.entries()) {
      const owner = current.parent;
      choices.push(
        owner && choices[owner.block] !== owner.branch ? undefined : (path.get(index) ?? defaultBranchOf(current)),
      );
    }
    const events = all.events.filter(({ prepared: { conditional: tag } = {} }, index) => {
      if (tag && choices[tag.block] !== tag.branch) return false;
      const lane = laneOf[index];
      return changed === undefined || lane === undefined || changed.has(lane);
    });
    const chart = resolveChart({ ...all, measures: resolved.source.measures, events }, options);
    charts.set(slot, chart);
    return chart;
  };
  return Object.assign(resolve, { forget: (block: number) => void cache.delete(block) });
}

type LaneObjects = {
  notes: ResolvedNote[];
  mines: ResolvedNote[];
  potions: ResolvedNote[];
  invisibleNotes: ResolvedNote[];
  dummyNotes: ResolvedNote[];
  shadowedNotes: ResolvedNote[];
  sampleTriggers: TimedSampleTrigger[];
};

/**
 * The objects of the default chart and of every other branch, tagged with the branch they are played in. On the clocks
 * of the branches (`intervals`), or on the default one when a play follows its branches on a live clock.
 */
function collectAlternatives(
  resolved: ResolvedChart,
  all: BeMusicJSON,
  blocks: readonly BMSConditionalBlock[],
  intervals: readonly TimingInterval[] | undefined,
  resolveAlternative: AlternativeResolver,
  lanes: ReadonlyArray<ReadonlySet<string>> | undefined,
): {
  lists: LaneObjects;
  timings: Map<number, Map<number, ResolvedChart['timing']>>;
  added: boolean;
  settles: boolean;
} {
  const shared = collectSharedObjects(resolved, blocks, lanes);
  const timings = new Map<number, Map<number, ResolvedChart['timing']>>();
  const added = Object.fromEntries(LANE_OBJECT_LISTS.map((list) => [list, []])) as unknown as LaneObjects;
  let adds = false;
  let crossesClock = false;
  const intervalOf = (event: BeMusicEvent): TimingInterval | undefined => {
    if (event.prepared?.conditional || !intervals?.length) return undefined;
    const at = chartPosition(event);
    return intervals.find((range) => at > range.after && at < range.until);
  };
  const eventsOf = blocks.map((): BeMusicEvent[] => []);
  for (const event of all.events) {
    const tag = event.prepared?.conditional;
    if (tag) eventsOf[tag.block]?.push(event);
  }
  for (let block = 0; block < blocks.length; block += 1) {
    const own = eventsOf[block]!;
    const interval = intervals?.find((range) => range.block === block);
    const defaultBranch = baselineBranch(blocks, block);
    const onLanes = own.some(isLaneObject);
    const alternatives = blocks[block]!.branches.flatMap((_, branch) =>
      branch !== defaultBranch &&
      (interval !== undefined || onLanes || own.some(({ prepared }) => prepared!.conditional!.branch === branch))
        ? // The clock of a branch moves everything up to the next block.
          [{ branch, chart: resolveAlternative(block, branch, interval !== undefined) }]
        : [],
    );
    if (onLanes) for (const { chart } of alternatives) shared.compare(block, chart);
    for (const { branch, chart } of alternatives) {
      if (interval) {
        const choices = timings.get(block) ?? new Map<number, ResolvedChart['timing']>();
        choices.set(branch, chart.timing);
        timings.set(block, choices);
      }
      for (const list of LANE_OBJECT_LISTS) {
        const into: LaneObject[] = added[list];
        for (const item of chart[list]) {
          const { event } = item;
          const isOwn = event.prepared?.conditional?.block === block && event.prepared.conditional.branch === branch;
          const isDecided = !isOwn && shared.isDecidedBy(block, list, item);
          const clock = intervalOf(event);
          if (!isOwn && !isDecided && clock?.block !== block) continue;
          if (isDecided && clock !== undefined && clock.block !== block) crossesClock = true;
          const tagged = isOwn ? item : { ...item, event: tagEvent(event, { block, branch }) };
          into.push(intervals === undefined ? onDefaultClock(tagged, resolved.timing) : tagged);
        }
      }
      adds = true;
    }
    resolveAlternative.forget(block);
  }
  const lists = Object.fromEntries(
    LANE_OBJECT_LISTS.map((list) => {
      const standing = (resolved[list] as readonly LaneObject[]).map((item) => {
        const { event } = item;
        if (event.prepared?.conditional) return item;
        const block = shared.decidingBlock(list, item);
        const clock = intervalOf(event);
        if (block !== undefined && clock !== undefined && clock.block !== block) crossesClock = true;
        const owner = block ?? clock?.block;
        if (owner === undefined) return item;
        return { ...item, event: tagEvent(event, { block: owner, branch: baselineBranch(blocks, owner) }) };
      });
      return [list, [...standing, ...added[list]]];
    }),
  ) as unknown as LaneObjects;
  return { lists, timings, added: adds, settles: shared.settles || crossesClock };
}

/** `item` on the default clock: a play keeps every candidate in beat order on one clock until its first choice. */
function onDefaultClock<Item extends LaneObject>(item: Item, timing: ResolvedChart['timing']): Item {
  const endBeat = 'endBeat' in item ? item.endBeat : undefined;
  return {
    ...item,
    seconds: timing.eventToSeconds(item.event),
    ...(typeof endBeat === 'number' ? { endSeconds: timing.beatToSeconds(endBeat) } : {}),
  };
}

/**
 * Adds the objects, or the kinds of them, that no chart with one branch switched has: they lose their place to a
 * `#DEFAULT` object of another block, or are a long note only where several `meeting` blocks leave their defaults.
 * They wait for the play to settle its notes, tagged with a branch no block takes.
 */
function addUnmetObjects(
  lists: LaneObjects,
  meeting: ReadonlyArray<readonly [number, number]>,
  all: BeMusicJSON,
  blocks: readonly BMSConditionalBlock[],
  resolved: ResolvedChart,
  options: ResolveChartOptions,
  areLanesApart: boolean,
): void {
  const objects = selectContestedObjects(all);
  if (objects.length === 0) return;
  const laneOf = objects.map(({ channel }) => laneName(channel));
  const kindOf = (item: LaneObject): string =>
    `${laneObjectKey(item.event)}/${'kind' in item ? `${item.kind}/${item.endBeat !== undefined}` : ''}`;
  const known = new Map(LANE_OBJECT_LISTS.map((list) => [list, new Set(lists[list].map(kindOf))]));
  const first = Math.min(...blocks.map(({ measure }) => measure));
  const tags = new Map<string, BeMusicConditionalTag>();
  for (const event of objects) {
    const tag = event.prepared?.conditional;
    if (tag) tags.set(`${tag.block}/${tag.branch}`, tag);
  }
  // An added note brings its sound with it, also where another version of the object has one.
  const sounded = new Set<string>();
  const single = [...tags.values()];
  for (const together of [[], ...single.map((tag) => [tag]), ...combineMeetingBranches(blocks, single, meeting)]) {
    const path = new Set<string>();
    for (const tag of together)
      for (let at: BeMusicConditionalTag | undefined = tag; at !== undefined; at = blocks[at.block]?.parent)
        path.add(`${at.block}/${at.branch}`);
    const isOnPath = ({ prepared: { conditional: tag } = {} }: BeMusicEvent): boolean =>
      tag !== undefined && path.has(`${tag.block}/${tag.branch}`);
    // The chart without a branch, which comes first, has all the other lanes play.
    const changed =
      areLanesApart && path.size > 0 ? new Set(laneOf.filter((_, index) => isOnPath(objects[index]!))) : undefined;
    // The tempo does not matter: the objects go on the default clock.
    const events = objects.filter((event, index) =>
      event.prepared?.conditional ? isOnPath(event) : changed === undefined || changed.has(laneOf[index]!),
    );
    const chart = resolveChart({ ...all, measures: resolved.source.measures, events }, options);
    const unmet = new Set<string>();
    for (const list of LANE_OBJECT_LISTS) {
      const into: LaneObject[] = lists[list];
      for (const item of chart[list]) {
        const { event } = item;
        const kind = kindOf(item);
        const key = `${laneObjectKey(event)}/${event.prepared?.conditional?.block}`;
        const sounds = list === 'sampleTriggers' && unmet.has(key) && !sounded.has(key);
        if (chartPosition(event) < first || (known.get(list)!.has(kind) && !sounds)) continue;
        known.get(list)!.add(kind);
        (list === 'sampleTriggers' ? sounded : unmet).add(key);
        const block = event.prepared?.conditional?.block ?? 0;
        const tag = { block, branch: unpickedBranch(blocks[block]!) };
        into.push(onDefaultClock({ ...item, event: tagEvent(event, tag) }, resolved.timing));
      }
    }
  }
}

/** Beyond this many ways for blocks that meet to take their branches, each two of them are looked at alone. */
const MAX_TOGETHER = 256;

/** The branches to look at together: every way each group of blocks that meet can take theirs. */
function combineMeetingBranches(
  blocks: readonly BMSConditionalBlock[],
  tags: readonly BeMusicConditionalTag[],
  meeting: ReadonlyArray<readonly [number, number]>,
): BeMusicConditionalTag[][] {
  const groups: Array<Set<number>> = [];
  for (const pair of meeting) {
    const joined = groups.filter((group) => pair.some((block) => group.has(block)));
    for (const group of joined) groups.splice(groups.indexOf(group), 1);
    groups.push(new Set([...pair, ...joined.flatMap((group) => [...group])]));
  }
  const waysOf = (group: ReadonlySet<number>): BeMusicConditionalTag[][] => {
    let ways: BeMusicConditionalTag[][] = [[]];
    // A block comes after the one it is nested in.
    for (const block of [...group].sort((left, right) => left - right)) {
      const { branches, parent } = blocks[block]!;
      const full = new Set([
        ...tags.filter((tag) => tag.block === block).map(({ branch }) => branch),
        ...[...group].map((other) => blocks[other]!.parent).flatMap((tag) => (tag?.block === block ? tag.branch : [])),
      ]);
      const options = [...full].map((branch) => [{ block, branch }]);
      const canBeEmpty = full.size < branches.length || findConditionalDefaultBranch(blocks[block]!) === undefined;
      ways = ways.flatMap((way) => {
        const isReached =
          parent === undefined ||
          !group.has(parent.block) ||
          way.some((tag) => tag.block === parent.block && tag.branch === parent.branch);
        return isReached ? [...(canBeEmpty ? [[]] : []), ...options].map((tag) => [...way, ...tag]) : [way];
      });
    }
    return ways;
  };
  return groups.flatMap((group) => {
    const ways = waysOf(group);
    return ways.length <= MAX_TOGETHER
      ? ways
      : meeting.filter(([block]) => group.has(block)).flatMap((pair) => waysOf(new Set(pair)));
  });
}

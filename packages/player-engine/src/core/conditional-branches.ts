import {
  findConditionalDefaultBranch,
  isBMSDynamicVolumeChangeChannel,
  resolveChart,
  type ResolveChartOptions,
  type ResolvedChart,
  type ResolvedNote,
  type ResolvedVolumeChange,
  type TimedSampleTrigger,
} from '@be-music/chart-model';
import type { BMSConditionalBlock, BeMusicConditionalTag, BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';
import { withChartOverrides } from './resolved-chart-overrides.ts';

/*
 * KaleidBeat's `#CONDITIONAL` blocks in play. The chart a play resolves keeps every branch (`resolvePlayChart` with
 * `conditionalBranches`); the play is built on its `#DEFAULT` content, which is what is counted for TOTAL and the note
 * count, and the notes of the other branches are added to it as alternatives that wait until their block picks them.
 */

// The extra empty branch keeps an inactive subtree out of the default count and replay layout.
export function baselineBranch(blocks: readonly BMSConditionalBlock[], index: number): number | undefined {
  const block = blocks[index];
  if (!block) return undefined;
  let parent = block.parent;
  while (parent) {
    if (
      parent.block >= index ||
      !blocks[parent.block] ||
      findConditionalDefaultBranch(blocks[parent.block]!) !== parent.branch
    )
      return block.branches.length;
    index = parent.block;
    parent = blocks[index]!.parent;
  }
  return findConditionalDefaultBranch(block);
}

/** Whether `event` belongs to a branch of a `#CONDITIONAL` block other than its default: an alternative. */
export function isConditionalAlternative(
  event: Pick<BeMusicEvent, 'conditional'>,
  blocks: ReadonlyArray<BMSConditionalBlock> | undefined,
): boolean {
  const tag = event.conditional;
  if (tag === undefined || blocks === undefined) return false;
  const block = blocks[tag.block];
  return block === undefined || baselineBranch(blocks, tag.block) !== tag.branch;
}

/**
 * The branch each block of a chart with `#CONDITIONAL` blocks plays, given those already taken: the `#DEFAULT` branch
 * for a block yet to pick. An object tagged with a block and a branch is in play when they match.
 */
export function resolveConditionalBranches(
  blocks: readonly BMSConditionalBlock[] | undefined,
  selections: readonly (number | undefined)[] = [],
): readonly (number | undefined)[] {
  return blocks?.map((_, index) => selections[index] ?? baselineBranch(blocks, index)) ?? [];
}

export function conditionalMeasures(
  all: BeMusicJSON,
  selections: readonly (number | undefined)[] = [],
): BeMusicJSON['measures'] {
  const blocks = all.bms.conditionalBlocks;
  if (!blocks?.some((block) => block.measureLengths)) return all.measures;
  const measures = new Map(all.measures.map((entry) => [entry.index, entry]));
  const choices = resolveConditionalBranches(blocks, selections);
  for (const [i, block] of blocks.entries()) {
    const choice = choices[i];
    for (const { branch, index, length } of block.measureLengths ?? []) {
      // A decision cannot resize the elapsed part of a measure.
      if (branch === choice && index >= block.measure) measures.set(index, { index, length });
    }
  }
  return [...measures.values()].sort((a, b) => a.index - b.index);
}

/** The chart of `all`'s untagged content and its `#DEFAULT` branches: the chart a play is counted and started on. */
export function selectConditionalDefaultChart(all: BeMusicJSON): BeMusicJSON {
  const blocks = all.bms.conditionalBlocks;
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

function position(event: BeMusicEvent): number {
  return event.measure + event.position[0] / event.position[1];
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
  if (all.events.some((event) => event.channel === '08' && Math.trunc(all.resources.bpm[event.value] ?? 0) < 0))
    return undefined;
  if (blocks.some((block) => block.measureLengths)) return undefined;
  if (blocks.some((block) => block.parent))
    return all.events.some((event) => event.conditional && ['03', '08', '09'].includes(event.channel)) ? undefined : [];
  const starts = new Map<number, number>();
  for (const event of all.events) {
    if (!event.conditional) continue;
    const block = event.conditional.block;
    const at = position(event);
    if (at >= (blocks[block + 1]?.measure ?? Infinity)) return undefined;
    if (!['03', '08', '09'].includes(event.channel)) continue;
    starts.set(block, Math.min(at, starts.get(block) ?? Infinity));
  }
  const intervals: TimingInterval[] = [];
  for (const [block, after] of starts) {
    const current = blocks[block]!;
    const fallback = findConditionalDefaultBranch(current);
    if (fallback === undefined) return [];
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
          ({ block, after, beat }) => event.conditional?.block !== block && position(event) <= after && endBeat > beat,
        );
      }),
    );
  if (crosses(resolved)) return true;
  const alternatives = new Map<string, BeMusicConditionalTag>();
  for (const event of all.events) {
    const tag = event.conditional;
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
        const tag = event.conditional;
        if (tag) return [on(change, timings.get(tag.block)?.get(tag.branch) ?? resolved.timing)];
        const interval = intervals.find((range) => position(event) > range.after && position(event) < range.until);
        if (!interval) return [on(change, resolved.timing)];
        const fallback = findConditionalDefaultBranch(all.bms.conditionalBlocks![interval.block]!)!;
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
  if (event.conditional || position(event) <= interval.after || position(event) >= interval.until) return item;
  return { ...item, event: { ...event, conditional: { block: interval.block, branch } } };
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
  useLiveClock = false,
): {
  chart: ResolvedChart;
  carry?: BeMusicJSON;
  timings?: ReadonlyMap<number, ReadonlyMap<number, ResolvedChart['timing']>>;
  changes?: ConditionalChanges;
} {
  const blocks = all.bms.conditionalBlocks;
  if (blocks === undefined || blocks.length === 0) return { chart: resolved };
  const cache = new Map<string, ResolvedChart>();
  const resolveAlternative = (block: number, branch: number) => {
    const key = block + '/' + branch;
    const cached = cache.get(key);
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
        owner && choices[owner.block] !== owner.branch
          ? undefined
          : (path.get(index) ?? findConditionalDefaultBranch(current)),
      );
    }
    const events = all.events.filter(({ conditional: tag }) => !tag || choices[tag.block] === tag.branch);
    const chart = resolveChart({ ...all, measures: resolved.source.measures, events }, options);
    cache.set(key, chart);
    return chart;
  };
  const intervalsForChart = timingIntervals(all, blocks, resolved, resolveAlternative);
  const dynamicOptions = all.events.some(
    (event) => event.channel === 'A6' && (event.conditional || intervalsForChart?.length),
  );
  const liveScroll = useLiveClock && all.events.some((event) => event.conditional && event.channel === 'SC');
  const plan =
    dynamicOptions || liveScroll || (useLiveClock && intervalsForChart?.length) ? undefined : intervalsForChart;
  const carry = plan === undefined ? all : undefined;
  const intervals = plan ?? [];
  const timings = new Map<number, Map<number, ResolvedChart['timing']>>();
  const defaults = <T extends { event: BeMusicEvent }>(items: readonly T[]): T[] =>
    items.map((item) => {
      const interval = intervals.find(
        (range) => position(item.event) > range.after && position(item.event) < range.until,
      );
      return interval ? tagInterval(item, interval, findConditionalDefaultBranch(blocks[interval.block]!)!) : item;
    });
  const notes: ResolvedNote[] = defaults(resolved.notes);
  const mines: ResolvedNote[] = defaults(resolved.mines);
  const potions: ResolvedNote[] = defaults(resolved.potions);
  const invisibleNotes: ResolvedNote[] = defaults(resolved.invisibleNotes);
  const dummyNotes: ResolvedNote[] = defaults(resolved.dummyNotes);
  const shadowedNotes: ResolvedNote[] = defaults(resolved.shadowedNotes);
  const sampleTriggers: TimedSampleTrigger[] = defaults(resolved.sampleTriggers);
  let added = false;
  for (let block = 0; block < blocks.length; block += 1) {
    const defaultBranch = baselineBranch(blocks, block);
    for (let branch = 0; branch < blocks[block]!.branches.length; branch += 1) {
      if (branch === defaultBranch) continue;

      const isAlternative = (event: BeMusicEvent): boolean =>
        event.conditional?.block === block && event.conditional.branch === branch;
      const interval = intervals.find((range) => range.block === block);
      if (!interval && !all.events.some(isAlternative)) continue;
      const alternative = resolveAlternative(block, branch);
      cache.delete(block + '/' + branch);
      if (interval) {
        const choices = timings.get(block) ?? new Map<number, ResolvedChart['timing']>();
        choices.set(branch, alternative.timing);
        timings.set(block, choices);
      }
      const pick = <Item extends { event: BeMusicEvent }>(items: ReadonlyArray<Item>, into: Item[]): void => {
        for (const item of items) {
          const candidate = !interval ? item : tagInterval(item, interval, branch);
          if (!isAlternative(candidate.event)) continue;
          if (!carry) {
            into.push(candidate);
            continue;
          }
          // Keep all candidates in beat order on one clock until the first choice.
          const endBeat = 'endBeat' in candidate ? candidate.endBeat : undefined;
          into.push({
            ...candidate,
            seconds: resolved.timing.eventToSeconds(candidate.event),
            ...(typeof endBeat === 'number' ? { endSeconds: resolved.timing.beatToSeconds(endBeat) } : {}),
          });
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
  const changes = collectConditionalChanges(all, resolved, options, intervals, timings);
  if (!added) return { chart: resolved, carry, changes };
  const byTime = (left: ResolvedNote, right: ResolvedNote): number =>
    (!intervals.length ? 0 : left.seconds - right.seconds) ||
    left.beat - right.beat ||
    (left.channel < right.channel ? -1 : left.channel > right.channel ? 1 : 0);
  return {
    carry,
    changes,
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

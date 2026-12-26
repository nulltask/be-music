import {
  type BeMusicJSON,
  type BeMusicEvent,
  type BMSConditionalBlock,
  type ConditionalReversalPath,
  normalizeObjectKey,
  resolveBMSBase,
} from '@be-music/chart-source';
import { collectConditionalBranches, isRandomDrawCommand } from './control-flow.ts';
import { findConditionalDefaultBranch } from './conditional.ts';
import { settleConditionalTiming } from './conditional-timing.ts';
import { createBeatResolver, replacesMeasureLength } from './beats.ts';
import { createTimingResolver } from './timing.ts';

/** Bind alternative LR2 reversals to the source, including the time of each decision. */
export function conditionalReversalPaths(json: BeMusicJSON): ConditionalReversalPath[] | undefined {
  const flow = json.bms.controlFlow;
  const bmson = json.bmson.conditional;
  if (!bmson && !flow.length) return readConditionalReversalPaths(json.bms.conditionalReversals);
  if (!Object.values(json.resources.bpm).some((value) => Math.trunc(value) < 0)) return undefined;
  if (
    flow.some((entry) => entry.kind === 'header' || (entry.kind === 'directive' && isRandomDrawCommand(entry.command)))
  )
    return undefined;
  const timed = (event: BeMusicEvent) => ['03', '08', '09'].includes(event.channel);
  // A bmson chart keeps the tag of a `default` branch's object apart until a play asks for every branch.
  const every = json.events
    .filter(timed)
    .map((event) => (event.bmson?.conditional ? { ...event, conditional: event.bmson.conditional } : event));
  let blocks: BMSConditionalBlock[];
  if (bmson) {
    blocks = bmson.blocks;
    for (const event of bmson.events) if (timed(event)) every.push(event);
  } else {
    const collected = collectConditionalBranches(json, []);
    blocks = collected.blocks;
    for (const { entry, block, branch } of collected.lines) {
      if (entry.measureLength !== undefined) {
        const { measure: index, measureLength: length, bmsLineOrder } = entry;
        (blocks[block]!.measureLengths ??= []).push({
          branch,
          index,
          length,
          ...(bmsLineOrder !== undefined ? { bmsLineOrder } : {}),
        });
      }
      for (const event of entry.events) if (timed(event)) every.push({ ...event, conditional: { block, branch } });
    }
  }
  if (!blocks.length || blocks.length > 64) return undefined;
  const events = settleConditionalTiming(every, blocks);
  const base = resolveBMSBase(json);
  if (
    !events.some(
      (event) =>
        event.channel === '08' &&
        Math.trunc(json.resources.bpm[normalizeObjectKey(event.value, base, !!bmson)] ?? 0) < 0,
    )
  )
    return undefined;
  // Expand only bounded programs. Never publish a partial table as exhaustive.
  const defaults = blocks.map((block) => findConditionalDefaultBranch(block));
  if (defaults.includes(undefined)) return undefined;
  const rows: ConditionalReversalPath[] = [];
  const choices: number[] = [];
  const baseline: number[] = [];
  const visit = (i: number): boolean => {
    const block = blocks[i];
    if (block) {
      const parent = block.parent;
      const empty = block.branches.length;
      baseline[i] = parent && baseline[parent.block] !== parent.branch ? empty : defaults[i]!;
      if (parent && choices[parent.block] !== parent.branch) {
        choices[i] = empty;
        return visit(i + 1);
      }
      for (let branch = 0; branch < empty; branch++) {
        choices[i] = branch;
        if (!visit(i + 1)) return false;
      }
      return true;
    }
    if (rows.length >= 256 || (rows.length + 1) * (events.length + json.measures.length) > 100000) return false;
    const measures = new Map(json.measures.map((measure) => [measure.index, measure]));
    blocks.forEach((owner, index) => {
      for (const { branch, ...next } of owner.measureLengths ?? [])
        if (
          next.index >= owner.measure &&
          branch === choices[index] &&
          replacesMeasureLength(next, measures.get(next.index))
        )
          measures.set(next.index, next);
    });
    const active = {
      ...json,
      measures: [...measures.values()],
      events: events.filter(({ conditional: tag }) => !tag || choices[tag.block] === tag.branch),
    };
    const timing = createTimingResolver(active);
    const beats = createBeatResolver(active);
    const times: number[] = [];
    for (const [index, { measure, parent }] of blocks.entries())
      times[index] =
        parent && choices[parent.block] !== parent.branch
          ? // The choice that left a block's branch closes the block with it, at its own time.
            times[parent.block]!
          : Math.round(timing.beatToSeconds(beats.measureToBeat(Math.floor(measure), measure % 1)) * 1e6);
    rows.push({
      blocks: blocks.map((_, index) => ({
        branch: choices[index]!,
        defaultBranch: baseline[index]!,
        timeUs: times[index]!,
      })),
      reversalTimeUs: timing.reversal ? Math.round(timing.reversal.seconds * 1e6) : null,
    });
    return true;
  };
  return visit(0) ? readConditionalReversalPaths(rows) : undefined;
}

/** Read the same bounded reversal table from a chart or fingerprint document. */
export function readConditionalReversalPaths(input: unknown): ConditionalReversalPath[] | undefined {
  if (!Array.isArray(input) || !input.length || input.length > 256) return undefined;
  const valid = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  const rows: ConditionalReversalPath[] = [];
  for (const row of input) {
    if (
      !row ||
      !Array.isArray(row.blocks) ||
      !row.blocks.length ||
      row.blocks.length > 64 ||
      (row.reversalTimeUs !== null && !valid(row.reversalTimeUs))
    )
      return undefined;
    if (rows.length && rows[0]!.blocks.length !== row.blocks.length) return undefined;
    const blocks: ConditionalReversalPath['blocks'] = [];
    for (const block of row.blocks) {
      if (!block || !valid(block.branch) || !valid(block.defaultBranch) || !valid(block.timeUs)) return undefined;
      blocks.push({ branch: block.branch, defaultBranch: block.defaultBranch, timeUs: block.timeUs });
    }
    rows.push({ blocks, reversalTimeUs: row.reversalTimeUs });
  }
  return rows.some((row) => row.reversalTimeUs !== null) ? rows : undefined;
}

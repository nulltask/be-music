import type { BMSConditionalBlock, BmsonConditionalBranches } from '@be-music/chart-source';
import { lineOrderOf, normalizeEvents } from './event-utils.ts';

/** The `#CONDITIONAL` blocks of a JSON document as written; a block or branch of another shape is left out. */
export function normalizeConditionalBlocks(raw: unknown): BMSConditionalBlock[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const blocks: BMSConditionalBlock[] = [];
  for (const block of raw) {
    if (typeof block !== 'object' || block === null) continue;
    const { measure, branches, measureLengths } = block as Record<string, unknown>;
    if (typeof measure !== 'number' || !Number.isFinite(measure) || measure < 0 || !Array.isArray(branches)) continue;
    const parent = (block as { parent?: { block: number; branch: number } }).parent;
    const owner = parent && Number.isInteger(parent.block) ? blocks[parent.block] : undefined;
    const nested =
      owner && parent && Number.isInteger(parent.branch) && owner.branches[parent.branch] && owner.measure <= measure;
    const lengths = Array.isArray(measureLengths)
      ? measureLengths.flatMap((entry) => {
          if (!entry || typeof entry !== 'object') return [];
          const { branch, index, length, bmsLineOrder } = entry;
          return Number.isInteger(branch) &&
            branch >= 0 &&
            branch < branches.length &&
            Number.isInteger(index) &&
            index >= 0 &&
            index <= 999 &&
            Number.isFinite(length) &&
            length > 0
            ? [{ branch, index, length, ...lineOrderOf(bmsLineOrder) }]
            : [];
        })
      : [];
    blocks.push({
      ...(lengths.length ? { measureLengths: lengths } : {}),
      ...(nested ? { parent: { block: parent.block, branch: parent.branch } } : {}),
      measure,
      branches: branches.flatMap((branch): Array<{ when?: string; default?: true }> => {
        if (typeof branch !== 'object' || branch === null) return [];
        const { when, default: isDefault } = branch as Record<string, unknown>;
        if (isDefault === true) return [{ default: true as const }];
        return typeof when === 'string' ? [{ when }] : [];
      }),
    });
  }
  return blocks.length > 0 ? blocks : undefined;
}

/**
 * `bmson.conditional` as written: the blocks, the objects of the branches other than their `default` in the order they were
 * read, and the WAV keys only the branches use. The `default` branches' objects are in the chart's events. An object that
 * does not say its branch is left out: it would play whatever branch the block takes.
 */
export function normalizeBmsonConditionalBranches(raw: unknown, idBase: 36 | 62): BmsonConditionalBranches | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { blocks: rawBlocks, events, wavKeys } = raw as Record<string, unknown>;
  const blocks = normalizeConditionalBlocks(rawBlocks);
  if (blocks === undefined) return undefined;
  return {
    blocks,
    events: Array.isArray(events)
      ? normalizeEvents(events, idBase, true).filter((event) => event.bmson?.conditional !== undefined)
      : [],
    wavKeys: Array.isArray(wavKeys) ? wavKeys.filter((key): key is string => typeof key === 'string') : [],
  };
}

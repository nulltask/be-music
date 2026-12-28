import type { BeMusicJSON, BMSConditionalBlock, BeMusicPosition } from '@be-music/chart-source';

/**
 * KaleidBeat's bmson `conditional_blocks`: each block is evaluated at its pulse `y`, and each of its `branches` holds a
 * `when` condition (as BMS `#WHEN` writes it) or `default: true`, and the bmson fields of the objects it plays.
 */
export interface BmsonConditionalBlockSource {
  readonly y: number;
  readonly branches: ReadonlyArray<BmsonConditionalBranchSource>;
}

export interface BmsonConditionalBranchSource {
  readonly when?: string;
  readonly default?: true;
  /** The branch's own fields (`sound_channels`, `text_events`, ...), read as a document's fields are. */
  readonly fields: Readonly<Record<string, unknown>>;
}

/**
 * The blocks of `document.conditional_blocks` in the order a play reaches them: by pulse, those at one pulse in the order
 * of the document. A block without a pulse or a branch list, or a branch that is neither `when` nor `default`, is left out.
 */
export function readBmsonConditionalBlocks(document: unknown): BmsonConditionalBlockSource[] {
  if (!isRecord(document) || !Array.isArray(document.conditional_blocks)) return [];
  const blocks: BmsonConditionalBlockSource[] = [];
  for (const raw of document.conditional_blocks) {
    if (!isRecord(raw) || typeof raw.y !== 'number' || !Number.isFinite(raw.y) || raw.y < 0) continue;
    if (!Array.isArray(raw.branches)) continue;
    const branches: BmsonConditionalBranchSource[] = [];
    for (const branch of raw.branches) {
      if (!isRecord(branch)) continue;
      if (branch.default === true) branches.push({ default: true, fields: branch });
      else if (typeof branch.when === 'string') branches.push({ when: branch.when, fields: branch });
    }
    if (branches.length > 0) blocks.push({ y: raw.y, branches });
  }
  return blocks.sort((left, right) => left.y - right.y);
}

/** The blocks as `bms.conditionalBlocks` lists them: the pulse as a measure, its fraction the position in it. */
export function toConditionalBlocks(
  blocks: ReadonlyArray<BmsonConditionalBlockSource>,
  positionResolver: (y: number) => { measure: number; position: BeMusicPosition },
): BMSConditionalBlock[] {
  return blocks.map((block) => {
    const { measure, position } = positionResolver(block.y);
    return {
      measure: measure + position[0] / position[1],
      branches: block.branches.map((branch) => (branch.default === true ? { default: true } : { when: branch.when! })),
    };
  });
}

/**
 * Takes the objects `push` adds to `json.events` as branch `branch` of block `block`: a `default` branch's objects stay
 * and are marked (`event.bmson.conditional`), the others move to `json.bmson.conditional.events`, tagged.
 */
export function collectBmsonConditionalBranch(
  json: BeMusicJSON,
  tag: { block: number; branch: number },
  isDefault: boolean,
  push: () => void,
): void {
  const start = json.events.length;
  push();
  const added = json.events.splice(start);
  const conditional = json.bmson.conditional!;
  for (const event of added) {
    if (isDefault) {
      event.bmson = { ...event.bmson, conditional: { ...tag } };
      json.events.push(event);
    } else {
      event.conditional = { ...tag };
      conditional.events.push(event);
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Makes a bmson chart's `conditional_blocks` play as resolved BMS `#CONDITIONAL` blocks do with every branch kept:
 * tags the `default` branches' objects, adds the other branches' and lists the blocks in `bms.conditionalBlocks`.
 * `json` is changed in place; it has no `bmson.conditional` afterwards, so a second call does nothing.
 */
export function expandBmsonConditionalBranches(json: BeMusicJSON): void {
  const conditional = json.bmson.conditional;
  if (conditional === undefined) return;
  delete json.bmson.conditional;
  for (const event of json.events) {
    const tag = event.bmson?.conditional;
    if (tag !== undefined) event.conditional = { ...tag };
  }
  for (const event of conditional.events) json.events.push(event);
  json.events.sort(
    (left, right) =>
      left.measure - right.measure || left.position[0] / left.position[1] - right.position[0] / right.position[1],
  );
  json.bms.conditionalBlocks = conditional.blocks;
}

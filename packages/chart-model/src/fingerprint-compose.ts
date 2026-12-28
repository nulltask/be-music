/**
 * Composition of play documents from a chart model or a chart document: the play document of one outcome. The
 * differential tests use it to check the chart model against the parser, and `matchChartDocumentOutcome` (part of the
 * package API) lets a verifier without the chart file tell whether a play document is an outcome of a chart document.
 */
import type { BeMusicJSON } from '@be-music/chart-source';
import type { RandomDraws } from './control-flow.ts';
import type { Rational } from './fingerprint-rational.ts';
import { classOfDraws } from './fingerprint-control-flow.ts';
import {
  dropCoveredMineItems,
  parseJudge,
  parseMine,
  parseNote,
  parseRational,
  parseTimeline,
  parseTotal,
  type FingerprintMine,
  type FlatItems,
  type NoteItem,
} from './fingerprint-items.ts';
import {
  type BeMusicChartFingerprintDocument,
  type BeMusicFingerprintDocument,
  type BeMusicFingerprintOptions,
  type BeMusicPlayFingerprintDocument,
  type FingerprintBranch,
  type FingerprintRandomNode,
  assemblePlayDocument,
  canonicalizeJSONValue,
} from './fingerprint-document.ts';
import { type ItemDelta, applyDelta, parseDelta } from './fingerprint-delta.ts';
import { buildChartModel } from './fingerprint-chart-model.ts';

// ---------------------------------------------------------------------------------------------------------------------
// Composition (used by tests and by verifiers): the play document of one outcome
// ---------------------------------------------------------------------------------------------------------------------

/**
 * A function from an outcome (the chart's `RandomDraws`, as a replay records them) to its play document, composed
 * from the chart model rather than by resolving the chart. The function throws for an outcome of an opaque factor. Not
 * part of the package API; used to check the model against the parser.
 */
export function createOutcomeComposer(
  json: BeMusicJSON,
  options: BeMusicFingerprintOptions,
): (draws: RandomDraws) => BeMusicPlayFingerprintDocument {
  const model = buildChartModel(json, options.chartPath);
  return (draws) => {
    if (!model.topFlat || !model.analysis) {
      return model.document as BeMusicPlayFingerprintDocument;
    }
    const analysis = model.analysis;
    const items: FlatItems = { ...model.topFlat };
    for (const factor of model.factors) {
      if (!factor.tree) {
        throw new Error('fingerprint: an opaque factor has no per-outcome content');
      }
      let tree = factor.tree;
      while (tree.kind === 'node') {
        const variable = analysis.variables[tree.variable]!;
        const valueClass = classOfDraws(variable, draws);
        tree = tree.branches.find((branch) => branch.classes.includes(valueClass))!.tree;
      }
      applyDelta(items, tree.delta);
    }
    return assemblePlayDocument(items, model.source);
  };
}

/**
 * Every outcome a chart document stands for, with its probability, composed from the document alone: one entry per
 * combination of branch paths of its `random` nodes. Not part of the package API; used to check documents in tests.
 */
export function expandChartFingerprintDocument(
  document: BeMusicFingerprintDocument,
): Array<{ probability: Rational; document: BeMusicPlayFingerprintDocument }> {
  if (!('random' in document)) {
    return [{ probability: { n: 1n, d: 1n }, document }];
  }
  const top = topItems(document);
  let combos: Array<{ probability: Rational; deltas: ItemDelta[] }> = [{ probability: { n: 1n, d: 1n }, deltas: [] }];
  for (const node of document.random) {
    if ('opaque' in node) {
      throw new Error('fingerprint: an opaque node has no per-outcome content');
    }
    const leaves = expandNode(node);
    const next: typeof combos = [];
    for (const combo of combos) {
      for (const leaf of leaves) {
        next.push({
          probability: { n: combo.probability.n * leaf.probability.n, d: combo.probability.d * leaf.probability.d },
          deltas: [...combo.deltas, leaf.delta],
        });
      }
    }
    combos = next;
  }
  return combos.map((combo) => ({
    probability: combo.probability,
    document: composeOutcome(top, combo.deltas, document),
  }));
}

/** The content outside control flow of a chart document, as the items its deltas apply to. */
function topItems(document: BeMusicChartFingerprintDocument): FlatItems {
  return {
    notes: document.notes.map(parseNote),
    mines: document.mines.map(parseMine),
    timeline: document.timeline.map(parseTimeline),
    lengths: new Map(document.measures.lengths.map(([measure, length]) => [Number(measure), parseRational(length)])),
    header: {
      bpm: parseRational(document.bpm),
      baseBPM: document.baseBPM === null ? null : parseRational(document.baseBPM),
      judge: parseJudge(document.judge),
      total: parseTotal(document.total),
      player3: document.lanes.player3,
      modeHint: document.lanes.modeHint ?? null,
      lrxLaneType: document.lanes.lrxLaneType ?? null,
      extensionLanes: document.lanes.extensionLanes ?? [],
      unjudgedLanes: document.lanes.unjudgedLanes ?? [],
      barLines: true,
      playOptions: { ...document.playOptions },
    },
  };
}

function composeOutcome(
  top: FlatItems,
  deltas: readonly ItemDelta[],
  document: BeMusicChartFingerprintDocument,
): BeMusicPlayFingerprintDocument {
  const items: FlatItems = { ...top };
  for (const delta of deltas) {
    applyDelta(items, delta);
  }
  const { extension, footPedal } = document.lanes;
  return assemblePlayDocument(items, { extension, ...(Array.isArray(footPedal) ? { footPedal } : {}) });
}

/** Whether a play document is one of the outcomes of a chart document ({@link matchChartDocumentOutcome}). */
export type ChartDocumentOutcomeMatch =
  /** Some combination of the chart document's branches composes to exactly this play document. */
  | 'outcome'
  /** Every combination was composed and none is this play document. */
  | 'not-an-outcome'
  /** Not decided: an opaque factor, more combinations than the limit, or a chart document that cannot be read. */
  | 'undecidable';

/** How many outcomes {@link matchChartDocumentOutcome} composes at most before it gives up. */
export const CHART_DOCUMENT_OUTCOME_LIMIT = 256;

/**
 * Tells whether `playDocument` is an outcome of `chartDocument`, from the documents alone (docs/fingerprint-spec.md
 * section 3.6): a verifier without the chart file uses it to check that the chart a play claims to have resolved from
 * `#RANDOM` / `#SWITCH` really is one the chart can resolve to. Both documents must already be bound to their
 * fingerprints by the caller.
 *
 * Outcomes are composed and compared as canonical JSON. When the chart document has more combinations of branches
 * than `limit`, each factor is first narrowed to the leaves whose added notes and mines are in the play document (or,
 * for a mine, in the place of a note there) and whose removed ones are not; the factors of a chart document do not
 * interact, so the right leaf always survives. The narrowing only chooses what to compose: a match is always an exact
 * one. `not-an-outcome` is returned only when every combination was composed.
 */
export function matchChartDocumentOutcome(
  chartDocument: BeMusicFingerprintDocument,
  playDocument: BeMusicPlayFingerprintDocument,
  limit: number = CHART_DOCUMENT_OUTCOME_LIMIT,
): ChartDocumentOutcomeMatch {
  try {
    const expected = canonicalizeJSONValue(playDocument);
    if (!('random' in chartDocument)) {
      return canonicalizeJSONValue(chartDocument) === expected ? 'outcome' : 'not-an-outcome';
    }
    if (chartDocument.random.some((node) => 'opaque' in node)) return 'undecidable';
    const factors = chartDocument.random.map((node) => collectLeaves(node as FingerprintRandomNode));
    let candidates = factors;
    let exhaustive = true;
    if (countCombinations(candidates, limit) > limit) {
      const present = presentObjects(playDocument);
      candidates = factors.map((leaves) => leaves.filter((leaf) => leafFits(leaf, present)));
      exhaustive = false;
      if (countCombinations(candidates, limit) > limit) return 'undecidable';
    }
    const top = topItems(chartDocument);
    const chosen: ItemDelta[] = [];
    const search = (index: number): boolean => {
      if (index === candidates.length) {
        return canonicalizeJSONValue(composeOutcome(top, chosen, chartDocument)) === expected;
      }
      for (const leaf of candidates[index]!) {
        chosen[index] = parseDelta(leaf);
        if (search(index + 1)) return true;
      }
      return false;
    };
    if (search(0)) return 'outcome';
    return exhaustive ? 'not-an-outcome' : 'undecidable';
  } catch {
    // A chart document is a client's: one that does not parse decides nothing.
    return 'undecidable';
  }
}

/** The leaves of a factor's decision tree: the branches that carry a delta. */
function collectLeaves(node: FingerprintRandomNode): FingerprintBranch[] {
  return node.branches.flatMap((branch) => (branch.next ? collectLeaves(branch.next) : [branch]));
}

/** The number of combinations of one leaf per factor, counted no further than just past `limit`. */
function countCombinations(factors: ReadonlyArray<ReadonlyArray<unknown>>, limit: number): number {
  let count = 1;
  for (const leaves of factors) {
    count *= leaves.length;
    if (count > limit) return limit + 1;
  }
  return count;
}

const notePositionKey = (item: { lane: string; m: string; p: string }): string => `${item.lane}|${item.m}|${item.p}`;

/** What a play document holds: the positions of its notes and mines, and the notes. */
interface PresentObjects {
  notes: Set<string>;
  mines: Set<string>;
  noteItems: NoteItem[];
}

function presentObjects(document: BeMusicPlayFingerprintDocument): PresentObjects {
  return {
    notes: new Set(document.notes.map(notePositionKey)),
    mines: new Set(document.mines.map(notePositionKey)),
    // A FREE ZONE note of a play document has no end, so it covers its own position only.
    noteItems: document.notes.map(parseNote),
  };
}

/**
 * Whether a leaf's delta is consistent with a play document: what it adds is there, but for the mines a note takes the
 * place of, and what it removes without adding it back (a long note whose end changes is removed and added) is not.
 */
function leafFits(leaf: FingerprintBranch, present: PresentObjects): boolean {
  for (const list of ['notes', 'mines'] as const) {
    const added = new Set((leaf.add?.[list] ?? []).map(notePositionKey));
    const missing = (leaf.add?.[list] ?? []).filter((item) => !present[list].has(notePositionKey(item)));
    if (list === 'notes' && missing.length > 0) return false;
    if (list === 'mines' && missing.length > 0) {
      const mines = (missing as FingerprintMine[]).map(parseMine);
      if (dropCoveredMineItems(mines, present.noteItems, true).length > 0) return false;
    }
    for (const item of leaf.remove?.[list] ?? []) {
      const key = notePositionKey(item);
      if (!added.has(key) && present[list].has(key)) return false;
    }
  }
  return true;
}

function expandNode(node: FingerprintRandomNode): Array<{ probability: Rational; delta: ItemDelta }> {
  const max = BigInt(node.random);
  const result: Array<{ probability: Rational; delta: ItemDelta }> = [];
  for (const branch of node.branches) {
    let count = 0n;
    for (const range of branch.values) {
      const dash = range.indexOf('-');
      count += dash < 0 ? 1n : BigInt(range.slice(dash + 1)) - BigInt(range.slice(0, dash)) + 1n;
    }
    const children = branch.next
      ? expandNode(branch.next)
      : [{ probability: { n: 1n, d: 1n }, delta: parseDelta(branch) }];
    for (const child of children) {
      result.push({
        probability: { n: count * child.probability.n, d: max * child.probability.d },
        delta: child.delta,
      });
    }
  }
  return result;
}

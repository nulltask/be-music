import {
  conditionalReversalPaths,
  collectConditionalBranches,
  evaluateControlFlow,
  keepWAVDeclarations,
  mergeBranchWAVDeclarations,
  type ActiveControlFlowEntry,
  type RandomDraws,
} from '@be-music/chart-model';
import { expandBmsonConditionalBranches } from './bmson-conditional.ts';
import {
  cloneJSON,
  type BMSControlFlowCommand,
  type BeMusicConditionalTag,
  type BeMusicEvent,
  type BeMusicJSON,
  type BeMusicMeasure,
  normalizeChannel,
  normalizeObjectKey,
} from '@be-music/chart-source';
import { lineOrderOf, sortAndNormalizeEvents, upsertMeasureLength } from './event-utils.ts';

type ControlFlowCommand = BMSControlFlowCommand;

export type ControlFlowCaptureFrameType = 'random' | 'if' | 'switch' | 'conditional';

export interface ResolveControlFlowOptions {
  /**
   * Re-applies a captured `#xxx ...` header entry against `json`.
   *
   * `command` is the uppercased canonical form used for keyword dispatch. `commandRaw` is the case-preserved original —
   * set only when the captured entry differed in case (typically a lowercase indexed-header key from a `#BASE 62`
   * chart). Callers should fall back to `command` when `commandRaw` is undefined, which is the common base-36
   * case-insensitive path.
   */
  applyHeader: (json: BeMusicJSON, command: string, commandRaw: string | undefined, value: string) => void;
  /**
   * Keeps the object lines of every KaleidBeat `#CONDITIONAL` branch, each event tagged with its branch
   * (`event.prepared.conditional`), and lists the blocks in `prepared.conditionalBlocks`, for a player that picks
   * the branch during play. Header lines are applied from the `#DEFAULT` branch only, either way. Without it only
   * `#DEFAULT` is kept.
   */
  conditionalBranches?: boolean;
}

/**
 * Builds the chart `input`'s control flow resolves to under `draws`: the header and object lines
 * `evaluateControlFlow` (`@be-music/chart-model`) reports active are applied on a copy of `input`, in file order, and the
 * copy's `bms.controlFlow` is emptied.
 */
export function resolveControlFlow(
  input: BeMusicJSON,
  draws: RandomDraws,
  options: ResolveControlFlowOptions,
): BeMusicJSON {
  const json = cloneJSON(input);
  const paths = conditionalReversalPaths(input);
  if (paths) json.prepared = { ...json.prepared, conditionalReversals: paths };
  // Evaluated on the copy so the applied events never share `position` / `bmson` objects with `input`. Draws that do
  // not belong to this chart throw here, including for a chart without control flow handed non-empty draws.
  const activeEntries = evaluateControlFlow(json, draws);
  // A bmson chart's `conditional_blocks` are kept apart from its objects until a player asks for every branch.
  if (options.conditionalBranches === true) expandBmsonConditionalBranches(json);
  if (json.bms.controlFlow.length === 0) {
    return json;
  }

  if (json.bms.optionHeadersInControlFlow) {
    // This complete program owns option declaration order; do not append its unconditional base twice.
    delete json.bms.options;
    delete json.bms.optionHeadersInControlFlow;
  }
  // Before the lines of the branches change the names.
  const wavDeclarations = mergeBranchWAVDeclarations(json, activeEntries);
  const measureByIndex = new Map<number, BeMusicMeasure>();
  for (const measure of json.measures) {
    measureByIndex.set(measure.index, measure);
  }
  const conditional = options.conditionalBranches === true ? collectConditionalBranches(json, draws) : undefined;
  // Every branch's lines are applied below with their branch, the `#DEFAULT` ones included.
  const branchLines = new Set<ActiveControlFlowEntry>(conditional?.lines.map((line) => line.entry));
  for (const entry of activeEntries) {
    if (branchLines.has(entry)) continue;
    applyActiveControlFlowEntry(json, entry, options.applyHeader, measureByIndex);
  }
  if (wavDeclarations !== undefined && json.idBase !== 62) keepWAVDeclarations(json, wavDeclarations);
  if (conditional !== undefined && conditional.blocks.length > 0) {
    json.prepared = { ...json.prepared, conditionalBlocks: conditional.blocks };
    for (const line of conditional.lines) {
      if (line.entry.measureLength !== undefined) {
        const block = conditional.blocks[line.block]!;
        (block.measureLengths ??= []).push({
          branch: line.branch,
          index: line.entry.measure,
          length: line.entry.measureLength,
          ...lineOrderOf(line.entry.bmsLineOrder),
        });
        continue;
      }
      applyActiveControlFlowEntry(json, line.entry, options.applyHeader, measureByIndex, {
        block: line.block,
        branch: line.branch,
      });
    }
  }

  const skippedBranches = json.bms.controlFlow.filter(
    (entry) => entry.kind === 'directive' && (entry.command === 'WHEN' || entry.command === 'ELSEWHEN'),
  ).length;
  if (skippedBranches > 0 && conditional === undefined) {
    // KaleidBeat picks a `#CONDITIONAL` branch from the play so far; here only `#DEFAULT` is ever played.
    json.diagnostics = [
      ...(json.diagnostics ?? []),
      {
        code: 'unsupported-conditional',
        message: `Played the #DEFAULT content of #CONDITIONAL; ${skippedBranches} #WHEN / #ELSEWHEN branch(es) are not evaluated.`,
        subject: '#CONDITIONAL',
        position: { kind: 'field', path: '#CONDITIONAL' },
      },
    ];
  }

  // The branches are applied: the result is a resolved chart. Dropping the control flow makes that visible to every
  // consumer and makes resolving twice a no-op instead of stacking a second branch on top.
  json.bms.controlFlow = [];
  json.measures.sort((left, right) => left.index - right.index);
  // Honor `#BASE 62` so post-control-flow event normalization preserves lowercase IDs instead of folding them. The
  // base was recorded on the chart by the initial `parseBMS` pass.
  const replayBase: 36 | 62 = json.idBase === 62 ? 62 : 36;
  json.events = sortAndNormalizeEvents(json.events, replayBase, false, true);
  return json;
}

export function updateControlFlowCaptureStack(stack: ControlFlowCaptureFrameType[], command: ControlFlowCommand): void {
  if (command === 'RANDOM' || command === 'SETRANDOM') {
    stack.push('random');
    return;
  }
  if (command === 'SWITCH' || command === 'SETSWITCH') {
    stack.push('switch');
    return;
  }
  if (command === 'IF') {
    stack.push('if');
    return;
  }
  if (command === 'ENDIF') {
    removeCurrentCaptureFrame(stack, 'if');
    return;
  }
  if (command === 'ENDRANDOM') {
    removeCurrentCaptureFrame(stack, 'random');
    return;
  }
  if (command === 'ENDSW') {
    removeCurrentCaptureFrame(stack, 'switch');
    return;
  }
  if (command === 'CONDITIONAL') {
    stack.push('conditional');
    return;
  }
  if (command === 'ENDCONDITIONAL') {
    removeCurrentCaptureFrame(stack, 'conditional');
  }
}

/**
 * Maps real-world control-flow spelling variants onto their canonical commands: `#END IF` / bare `#END` → `#ENDIF`,
 * `#ELSE IF n` → `#ELSEIF n`. hitkey's command memo records these misspellings in released charts; without the
 * aliases the enclosing `#IF` never closes, and on a non-matching `#RANDOM` roll every line down to EOF silently
 * disappears. `#END <anything else>` and a plain `#ELSE` are NOT aliased — they fall through to normal header
 * handling.
 */
export function resolveControlFlowAliasDirective(
  command: string,
  value: string,
): { command: ControlFlowCommand; value?: string } | undefined {
  if (command === 'END') {
    const trimmed = value.trim();
    if (trimmed.length === 0 || trimmed.toUpperCase() === 'IF') {
      return { command: 'ENDIF' };
    }
    return undefined;
  }
  if (command === 'ELSE') {
    const match = value.match(/^IF\b\s*(.*)$/i);
    if (match) {
      const rest = match[1]!.trim();
      return { command: 'ELSEIF', value: rest.length > 0 ? rest : undefined };
    }
  }
  return undefined;
}

export function normalizeControlFlowCommand(input: unknown): ControlFlowCommand | undefined {
  if (typeof input !== 'string') {
    return undefined;
  }
  const normalized = input.toUpperCase();
  if (
    normalized === 'RANDOM' ||
    normalized === 'SETRANDOM' ||
    normalized === 'IF' ||
    normalized === 'ELSEIF' ||
    normalized === 'ELSE' ||
    normalized === 'ENDIF' ||
    normalized === 'ENDRANDOM' ||
    normalized === 'SWITCH' ||
    normalized === 'SETSWITCH' ||
    normalized === 'CASE' ||
    normalized === 'SKIP' ||
    normalized === 'DEF' ||
    normalized === 'ENDSW' ||
    normalized === 'CONDITIONAL' ||
    normalized === 'WHEN' ||
    normalized === 'ELSEWHEN' ||
    normalized === 'DEFAULT' ||
    normalized === 'ENDCONDITIONAL'
  ) {
    return normalized;
  }
  return undefined;
}

function removeCurrentCaptureFrame(stack: ControlFlowCaptureFrameType[], type: ControlFlowCaptureFrameType): void {
  for (let index = stack.length - 1; index >= 0; index -= 1) {
    if (stack[index] === type) {
      stack.splice(index, 1);
      return;
    }
  }
}

function applyActiveControlFlowEntry(
  json: BeMusicJSON,
  entry: ActiveControlFlowEntry,
  applyHeader: (json: BeMusicJSON, command: string, commandRaw: string | undefined, value: string) => void,
  measureByIndex: Map<number, BeMusicMeasure>,
  conditional?: BeMusicConditionalTag,
): void {
  if (entry.kind === 'header') {
    // A later top-level line defines the same header and already won, as file order decides in LR2 and beatoraja.
    if (entry.overriddenByLaterHeader !== true) {
      applyHeader(json, entry.command, entry.commandRaw, entry.value);
    }
    return;
  }
  if (entry.kind === 'object') {
    if (typeof entry.measureLength === 'number' && entry.measureLength > 0) {
      const next = { index: entry.measure, length: entry.measureLength, ...lineOrderOf(entry.bmsLineOrder) };
      upsertMeasureLength(json, next, measureByIndex);
    }
    const replayBase: 36 | 62 = json.idBase === 62 ? 62 : 36;
    for (const event of entry.events) {
      // Optional fields are assigned, not spread, to keep the hidden classes of the parser's other events.
      const resolved: BeMusicEvent = {
        measure: entry.measure,
        channel: normalizeChannel(entry.channel),
        position: event.position,
        value: normalizeObjectKey(event.value, replayBase),
      };
      if (event.bmsLineOrder !== undefined) resolved.bmsLineOrder = event.bmsLineOrder;
      if (event.bmson) resolved.bmson = event.bmson;
      if (conditional !== undefined) resolved.prepared = { conditional: { ...conditional } };
      json.events.push(resolved);
    }
  }
}

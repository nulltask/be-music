import type {
  BMSControlFlowCommand,
  BMSControlFlowEntry,
  BMSControlFlowHeaderEntry,
  BMSControlFlowObjectEntry,
  BMSConditionalBlock,
} from '@be-music/chart-source';

/** The control-flow lines that set a `#RANDOM` / `#SWITCH` value: two that draw it and two that fix it. */
export type RandomDrawCommand = 'RANDOM' | 'SETRANDOM' | 'SWITCH' | 'SETSWITCH';

/**
 * The value one `#RANDOM` / `#SETRANDOM` / `#SWITCH` / `#SETSWITCH` line put in force.
 *
 * - `#RANDOM n` / `#SWITCH n` draw `value` from `1..n`; `range` is `n`. A missing, zero, negative or non-numeric `n`
 *   is a single-outcome line: `range` 1, `value` 1, and nothing is drawn for it.
 * - `#SETRANDOM n` / `#SETSWITCH n` fix the value to `n` (1 when `n` is missing or not positive); `range` is 1, since
 *   the line has one outcome, and `value` is `n`.
 */
export interface RandomDraw {
  readonly command: RandomDrawCommand;
  /** Number of outcomes the line offers. */
  readonly range: number;
  /** The value in force after the line, `1..range` for a drawing line. */
  readonly value: number;
}

/**
 * The outcome of a chart's control flow for one play: one {@link RandomDraw} per `#RANDOM` / `#SETRANDOM` /
 * `#SWITCH` / `#SETSWITCH` line, in file order. Every such line has an entry, including the ones nested in a branch
 * that is not taken, because the evaluator walks every line whatever the branch state.
 *
 * Draw it once with {@link drawRandomOutcomes}, then hand the same value to everything that needs the play's
 * branches (the resolver, the engine's RANDOM summary, the replay, hashing), so nothing rolls `#RANDOM` again.
 */
export type RandomDraws = ReadonlyArray<RandomDraw>;

/** Anything carrying a BMS control-flow list (a `BeMusicJSON`, or just its `bms` part). */
export interface ControlFlowSource {
  readonly bms: { readonly controlFlow: ReadonlyArray<BMSControlFlowEntry> };
}

/** A captured `#xxx` header or object line that is active under a set of draws. */
export type ActiveControlFlowEntry = BMSControlFlowHeaderEntry | BMSControlFlowObjectEntry;

/**
 * Draws the outcome of every `#RANDOM` / `#SETRANDOM` / `#SWITCH` / `#SETSWITCH` line of `source`, in file order.
 *
 * `random` returns a value in `[0, 1)` (out-of-range and non-finite values are clamped) and is called exactly once
 * per line with more than one outcome; single-outcome lines and the `#SET…` lines do not consume it.
 */
export function drawRandomOutcomes(source: ControlFlowSource, random: () => number): RandomDraws {
  const draws: RandomDraw[] = [];
  for (const entry of source.bms.controlFlow) {
    if (entry.kind !== 'directive' || !isRandomDrawCommand(entry.command)) {
      continue;
    }
    if (entry.command === 'SETRANDOM' || entry.command === 'SETSWITCH') {
      draws.push({ command: entry.command, range: 1, value: parseControlFlowInteger(entry.value) ?? 1 });
      continue;
    }
    const range = parseControlFlowInteger(entry.value) ?? 1;
    draws.push({ command: entry.command, range, value: range <= 1 ? 1 : drawValue(range, random()) });
  }
  return draws;
}

/**
 * Lists the captured header and object lines of `source` that are active when its control flow takes `draws`, in
 * file order. This is the one evaluator of the control-flow semantics; the parser applies its result to build the
 * resolved chart.
 *
 * Semantics (LR2 / beatoraja compatible):
 * - One stack holds `#RANDOM`, `#IF` and `#SWITCH` frames. `#ENDIF` / `#ENDRANDOM` / `#ENDSW` remove the innermost
 *   frame of their kind, so an `#IF` left open (a missing `#ENDIF`) outlives its `#ENDRANDOM` and keeps gating the
 *   lines after it, up to the next `#IF`.
 * - `#IF n` tests the innermost `#RANDOM` value; `#ELSEIF` / `#ELSE` act on the innermost `#IF`. `#CASE` / `#DEF` /
 *   `#SKIP` act on the innermost `#SWITCH`, with fall-through until `#SKIP`.
 * - A line is active when the innermost `#IF` frame and every `#SWITCH` frame on the stack are active. The `#IF` frames
 *   around the innermost one do not count, as in LR2 and beatoraja. Header lines inside a taken
 *   branch (`#WAVxx`, `#BPM`, …) take effect for the whole chart, exactly like ones outside control flow.
 * - A KaleidBeat `#CONDITIONAL` block adds a frame that is active only inside its first `#DEFAULT` branch; `#WHEN` /
 *   `#ELSEWHEN` branches are never taken, because their conditions read values of the play in progress. A measure length
 *   of a measure that has begun when the block is evaluated is ignored, in every branch.
 *
 * @throws RangeError when `draws` was not drawn for this control flow (another line count, command, range, or a
 *   value outside the line's outcomes).
 */
export function evaluateControlFlow(source: ControlFlowSource, draws: RandomDraws): ActiveControlFlowEntry[] {
  const active: ActiveControlFlowEntry[] = [];
  const stack: ControlFlowFrame[] = [];
  let drawIndex = 0;
  const entries = source.bms.controlFlow;
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!;
    if (entry.kind === 'directive') {
      if (isRandomDrawCommand(entry.command)) {
        const draw = draws[drawIndex];
        assertDrawMatches(draw, drawIndex, entry.command, entry.value);
        drawIndex += 1;
        pushValueFrame(stack, entry.command, draw.value, index);
        continue;
      }
      applyBranchCommand(stack, entry.command, entry.value, index);
      continue;
    }
    if (isControlFlowActive(stack) && !resizesBegunMeasure(stack, entry)) {
      active.push(entry);
    }
  }
  if (drawIndex !== draws.length) {
    throw new RangeError(
      `RandomDraws do not match the control flow: the chart has ${drawIndex} #RANDOM / #SWITCH lines, the draws ${draws.length}.`,
    );
  }
  return active;
}

/** The `#CONDITIONAL` blocks a control flow reaches under some draws, and the object lines of each of their branches. */
export interface ConditionalBranchLines {
  /** In the order a play reaches them: by position, those at one position in file order. */
  readonly blocks: BMSConditionalBlock[];
  /** In file order, with the index of the block in `blocks` and of the branch in its `branches`. */
  readonly lines: Array<{ entry: BMSControlFlowObjectEntry; block: number; branch: number }>;
}

/**
 * Lists the `#CONDITIONAL` blocks `source` reaches when its control flow takes `draws`, with the object lines of every
 * branch, `#WHEN` / `#ELSEWHEN` ones included. {@link evaluateControlFlow} lists only the `#DEFAULT` lines among its
 * active lines; this lists them again here, with their branch.
 *
 * A block is reached where the innermost `#IF` and every `#SWITCH` frame around it are active. Nested blocks name their
 * enclosing branch. An object line belongs to its innermost block. Lines before a block's first branch belong to no
 * branch. A block whose measure cannot be read is evaluated at measure 0, and one written at a position rounded up
 * (`2.666667`) at the objects it means.
 *
 * @throws RangeError when `draws` was not drawn for this control flow, as {@link evaluateControlFlow} does.
 */
export function collectConditionalBranches(source: ControlFlowSource, draws: RandomDraws): ConditionalBranchLines {
  const blocks: BMSConditionalBlock[] = [];
  const lines: Array<{ entry: BMSControlFlowObjectEntry; block: number; branch: number }> = [];
  const stack: ControlFlowFrame[] = [];
  // The block each reached `#CONDITIONAL` frame opened; a frame missing here was not reached.
  const blockOfFrame = new Map<ControlFlowFrame, number>();
  let drawIndex = 0;
  const entries = source.bms.controlFlow;
  const innermostConditional = (): ConditionalControlFrame | undefined => getCurrentFrame(stack, 'conditional');
  const reachable = () => areBranchesActive(stack, false);
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!;
    if (entry.kind === 'directive') {
      if (isRandomDrawCommand(entry.command)) {
        const draw = draws[drawIndex];
        assertDrawMatches(draw, drawIndex, entry.command, entry.value);
        drawIndex += 1;
        pushValueFrame(stack, entry.command, draw.value, index);
        continue;
      }
      if (entry.command === 'CONDITIONAL') {
        const outer = innermostConditional();
        const owner = outer && blockOfFrame.get(outer);
        const parent = owner === undefined ? undefined : { block: owner, branch: blocks[owner]!.branches.length - 1 };
        const reached = reachable() && (!outer || (parent !== undefined && parent.branch >= 0));
        applyBranchCommand(stack, entry.command, entry.value, index);
        if (reached) {
          const frame = innermostConditional()!;
          blockOfFrame.set(frame, blocks.length);
          blocks.push({
            measure: frame.measure,
            branches: [],
            ...(parent ? { parent } : {}),
          });
        }
        continue;
      }
      if (entry.command === 'WHEN' || entry.command === 'ELSEWHEN' || entry.command === 'DEFAULT') {
        const frame = innermostConditional();
        const block = frame === undefined ? undefined : blockOfFrame.get(frame);
        if (block !== undefined) {
          blocks[block]!.branches.push(
            entry.command === 'DEFAULT' ? { default: true } : { when: (entry.value ?? '').trim() },
          );
        }
      }
      applyBranchCommand(stack, entry.command, entry.value, index);
      continue;
    }
    if (entry.kind !== 'object' || !reachable() || resizesBegunMeasure(stack, entry)) continue;
    const frame = innermostConditional();
    const block = frame === undefined ? undefined : blockOfFrame.get(frame);
    if (block === undefined) continue;
    const branch = blocks[block]!.branches.length - 1;
    if (branch >= 0) lines.push({ entry, block, branch });
  }
  if (drawIndex !== draws.length) {
    throw new RangeError(
      `RandomDraws do not match the control flow: the chart has ${drawIndex} #RANDOM / #SWITCH lines, the draws ${draws.length}.`,
    );
  }
  alignBlockPositions(blocks, lines);
  return orderBlocksByTime(blocks, lines);
}

/**
 * Lists the blocks in the order a play reaches them, whatever order the file has them in, as object lines are read. The
 * sort is stable: blocks at one position keep the order of the file, and a parent, which is never behind a block nested
 * in it, stays ahead of it.
 */
function orderBlocksByTime(
  blocks: BMSConditionalBlock[],
  lines: ConditionalBranchLines['lines'],
): ConditionalBranchLines {
  const order = blocks.map((_, index) => index).sort((left, right) => blocks[left]!.measure - blocks[right]!.measure);
  const placeOf = new Map(order.map((from, to) => [from, to]));
  for (const { parent } of blocks) if (parent) parent.block = placeOf.get(parent.block)!;
  for (const line of lines) line.block = placeOf.get(line.block)!;
  return { blocks: order.map((from) => blocks[from]!), lines };
}

/** How far past the objects it means a block's position can be, in measures: the error of six decimal places. */
const BLOCK_POSITION_ERROR = 1e-6;

/**
 * Moves each block that is just past objects of a branch back to them. An object's position is a fraction and a block's
 * a decimal number, so a block at two thirds of a measure is written past it (`2.666667`). Left there, the objects at
 * that position would be ahead of the block: only those of `#DEFAULT` would ever play.
 */
function alignBlockPositions(blocks: BMSConditionalBlock[], lines: ConditionalBranchLines['lines']): void {
  const positions = lines.flatMap(({ entry }) =>
    entry.events.map(({ measure, position }) => measure + position[0] / position[1]),
  );
  for (const block of blocks) {
    const { measure } = block;
    for (const position of positions)
      if (position < block.measure && measure - position < BLOCK_POSITION_ERROR) block.measure = position;
  }
}

/** Whether `source` holds a KaleidBeat `#CONDITIONAL` block, wherever it is in the control flow. */
export function hasConditionalBlock(source: ControlFlowSource): boolean {
  return source.bms.controlFlow.some((entry) => entry.kind === 'directive' && entry.command === 'CONDITIONAL');
}

/** The captured lines of a control flow that no `#RANDOM` / `#SWITCH` draw decides. */
export interface UndrawnControlFlow {
  /**
   * In file order: the lines of the first `#DEFAULT` branch of each `#CONDITIONAL` block, and the `#OPTION` headers a
   * parse keeps in the control flow although they are outside every block.
   */
  readonly lines: ActiveControlFlowEntry[];
  /** Whether the control flow has a `#RANDOM` / `#SETRANDOM` / `#SWITCH` / `#SETSWITCH` line, so a play draws for it. */
  readonly draws: boolean;
}

/**
 * Lists the lines `source`'s `#CONDITIONAL` blocks play by default before any draw is made, for a chart list. A line
 * inside an `#IF` or a `#SWITCH` depends on a draw and is left out, also where the draw has one outcome, as a parse
 * leaves it out of the chart's `events`; so is one inside a `#RANDOM` that is in no `#CONDITIONAL` block.
 */
export function collectUndrawnControlFlow(source: ControlFlowSource): UndrawnControlFlow {
  const lines: ActiveControlFlowEntry[] = [];
  const stack: ControlFlowFrame[] = [];
  let draws = false;
  const entries = source.bms.controlFlow;
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!;
    if (entry.kind === 'directive') {
      if (isRandomDrawCommand(entry.command)) {
        draws = true;
        // The value is never compared: a line inside an `#IF` or a `#SWITCH` is left out whatever it is.
        pushValueFrame(stack, entry.command, 1, index);
      } else {
        applyBranchCommand(stack, entry.command, entry.value, index);
      }
      continue;
    }
    if (stack.length > 0 && getCurrentFrame(stack, 'conditional') === undefined) continue;
    if (
      stack.every((frame) => frame.type === 'random' || (frame.type === 'conditional' && frame.active)) &&
      !resizesBegunMeasure(stack, entry)
    ) {
      lines.push(entry);
    }
  }
  return { lines, draws };
}

/** Whether `source` still carries control flow, i.e. has not been resolved yet. */
export function hasControlFlow(source: ControlFlowSource): boolean {
  return source.bms.controlFlow.length > 0;
}

// ---------------------------------------------------------------------------------------------------------------------
// The frame-stack semantics. Exported for the chart fingerprint, which runs them over every outcome at once
// (`fingerprint-control-flow.ts`); not part of the package API.
// ---------------------------------------------------------------------------------------------------------------------

interface ControlFrameBase {
  /** Index in `bms.controlFlow` of the directive that pushed the frame. */
  origin: number;
}

export interface RandomControlFrame extends ControlFrameBase {
  type: 'random';
  value: number;
}

export interface IfControlFrame extends ControlFrameBase {
  type: 'if';
  active: boolean;
  matched: boolean;
  hasElse: boolean;
}

export interface SwitchControlFrame extends ControlFrameBase {
  type: 'switch';
  value: number;
  active: boolean;
  matched: boolean;
  fallthrough: boolean;
  terminated: boolean;
}

/**
 * A KaleidBeat `#CONDITIONAL` block. Its `#WHEN` / `#ELSEWHEN` branches depend on values of the play in progress,
 * which this evaluator does not have, so only the first `#DEFAULT` branch is ever active.
 */
export interface ConditionalControlFrame extends ControlFrameBase {
  type: 'conditional';
  /**
   * The measure the block is evaluated at, its fraction the position in it: 0 when it cannot be read, and never before
   * the block around it.
   */
  measure: number;
  active: boolean;
  /** A `#DEFAULT` branch was already taken; a second one in the block is ignored. */
  matched: boolean;
}

/** One frame of the control-flow stack. */
export type ControlFlowFrame = RandomControlFrame | IfControlFrame | SwitchControlFrame | ConditionalControlFrame;

export function isRandomDrawCommand(command: BMSControlFlowCommand): command is RandomDrawCommand {
  return command === 'RANDOM' || command === 'SETRANDOM' || command === 'SWITCH' || command === 'SETSWITCH';
}

/**
 * The value a `#SETRANDOM` / `#SETSWITCH` line fixes, or `undefined` for a `#RANDOM` / `#SWITCH` line with more than one
 * outcome (a variable). Single-outcome `#RANDOM` / `#SWITCH` lines are fixed to 1.
 */
export function fixedDrawValue(command: RandomDrawCommand, rawValue: string | undefined): number | undefined {
  if (command === 'SETRANDOM' || command === 'SETSWITCH') {
    return parseControlFlowInteger(rawValue) ?? 1;
  }
  return (parseControlFlowInteger(rawValue) ?? 1) <= 1 ? 1 : undefined;
}

/** Number of outcomes a `#RANDOM` / `#SWITCH` line offers (1 for the `#SET…` lines). */
export function drawRange(command: RandomDrawCommand, rawValue: string | undefined): number {
  return command === 'SETRANDOM' || command === 'SETSWITCH' ? 1 : (parseControlFlowInteger(rawValue) ?? 1);
}

function assertDrawMatches(
  draw: RandomDraw | undefined,
  index: number,
  command: RandomDrawCommand,
  rawValue: string | undefined,
): asserts draw is RandomDraw {
  const prefix = `RandomDraws do not match the control flow at #${command} line ${index + 1}`;
  if (draw === undefined) {
    throw new RangeError(`${prefix}: no draw for it.`);
  }
  if (draw.command !== command) {
    throw new RangeError(`${prefix}: the draw is for #${draw.command}.`);
  }
  if (command === 'SETRANDOM' || command === 'SETSWITCH') {
    const fixed = parseControlFlowInteger(rawValue) ?? 1;
    if (draw.range !== 1 || draw.value !== fixed) {
      throw new RangeError(`${prefix}: the line fixes ${fixed}, the draw has ${draw.value}.`);
    }
    return;
  }
  const range = parseControlFlowInteger(rawValue) ?? 1;
  if (draw.range !== range) {
    throw new RangeError(`${prefix}: the line offers ${range} outcomes, the draw ${draw.range}.`);
  }
  if (!Number.isInteger(draw.value) || draw.value < 1 || draw.value > range) {
    throw new RangeError(`${prefix}: ${draw.value} is not in 1..${range}.`);
  }
}

/** Pushes the frame of a `#RANDOM` / `#SETRANDOM` / `#SWITCH` / `#SETSWITCH` line whose value is `value`. */
export function pushValueFrame(
  stack: ControlFlowFrame[],
  command: RandomDrawCommand,
  value: number,
  origin: number,
): void {
  if (command === 'RANDOM' || command === 'SETRANDOM') {
    stack.push({ type: 'random', value, origin });
    return;
  }
  stack.push({ type: 'switch', value, active: false, matched: false, fallthrough: false, terminated: false, origin });
}

/** Applies any other directive (`#IF`, `#ELSE`, `#CASE`, `#ENDSW`, …) to the stack. */
export function applyBranchCommand(
  stack: ControlFlowFrame[],
  command: BMSControlFlowCommand,
  rawValue: string | undefined,
  origin: number,
): void {
  switch (command) {
    case 'IF': {
      const label = parseControlFlowInteger(rawValue);
      const randomValue = getCurrentRandomValue(stack);
      const matched = label !== undefined && randomValue !== undefined && label === randomValue;
      stack.push({ type: 'if', active: matched, matched, hasElse: false, origin });
      return;
    }
    case 'ELSEIF': {
      const frame = getCurrentFrame(stack, 'if');
      if (!frame || frame.hasElse || frame.matched) {
        if (frame) {
          frame.active = false;
        }
        return;
      }
      const label = parseControlFlowInteger(rawValue);
      const randomValue = getCurrentRandomValue(stack);
      const matched = label !== undefined && randomValue !== undefined && label === randomValue;
      frame.active = matched;
      if (matched) {
        frame.matched = true;
      }
      return;
    }
    case 'ELSE': {
      const frame = getCurrentFrame(stack, 'if');
      if (!frame || frame.hasElse) {
        if (frame) {
          frame.active = false;
        }
        return;
      }
      frame.hasElse = true;
      frame.active = !frame.matched;
      frame.matched = true;
      return;
    }
    case 'ENDIF':
      removeCurrentFrame(stack, 'if');
      return;
    case 'ENDRANDOM':
      removeCurrentFrame(stack, 'random');
      return;
    case 'CASE':
    case 'DEF': {
      const frame = getCurrentFrame(stack, 'switch');
      if (!frame) {
        return;
      }
      if (frame.terminated) {
        frame.active = false;
        frame.fallthrough = false;
        return;
      }
      if (frame.fallthrough) {
        frame.active = true;
        return;
      }
      let matched: boolean;
      if (command === 'CASE') {
        const label = parseControlFlowInteger(rawValue);
        matched = label !== undefined && label === frame.value;
      } else {
        matched = !frame.matched;
      }
      frame.active = matched;
      frame.fallthrough = matched;
      if (matched) {
        frame.matched = true;
      }
      return;
    }
    case 'SKIP': {
      const frame = getCurrentFrame(stack, 'switch');
      if (!frame || !frame.active) {
        return;
      }
      frame.terminated = true;
      frame.active = false;
      frame.fallthrough = false;
      return;
    }
    case 'ENDSW':
      removeCurrentFrame(stack, 'switch');
      return;
    case 'CONDITIONAL': {
      const measure = Number(rawValue?.trim());
      stack.push({
        type: 'conditional',
        measure: Math.max(Number.isFinite(measure) ? measure : 0, getCurrentFrame(stack, 'conditional')?.measure ?? 0),
        // Lines between `#CONDITIONAL` and its first branch belong to no branch.
        active: false,
        matched: false,
        origin,
      });
      return;
    }
    case 'WHEN':
    case 'ELSEWHEN': {
      const frame = getCurrentFrame(stack, 'conditional');
      if (frame) frame.active = false;
      return;
    }
    case 'DEFAULT': {
      const frame = getCurrentFrame(stack, 'conditional');
      if (!frame) return;
      frame.active = !frame.matched;
      frame.matched = true;
      return;
    }
    case 'ENDCONDITIONAL':
      removeCurrentFrame(stack, 'conditional');
      return;
    // These open a frame of their own, by the value drawn (`pushValueFrame`).
    case 'RANDOM':
    case 'SETRANDOM':
    case 'SWITCH':
    case 'SETSWITCH':
      return;
  }
}

/** A control-flow line's positive integer argument (`#RANDOM n`, `#IF n`, …), or `undefined`. */
export function parseControlFlowInteger(value?: string): number | undefined {
  if (!value || value.length === 0) {
    return undefined;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) {
    return undefined;
  }
  const normalized = Math.floor(parsed);
  return normalized <= 0 ? undefined : normalized;
}

function drawValue(range: number, randomValue: number): number {
  const clamped = Number.isFinite(randomValue) ? Math.max(0, Math.min(0.999999999, randomValue)) : 0;
  return Math.floor(clamped * range) + 1;
}

/**
 * A header or object line is applied when the innermost `#IF` frame and every `#SWITCH` and `#CONDITIONAL` frame on the
 * stack are active. LR2 and beatoraja test only the last `#IF` that is open, so a taken `#IF` plays inside one that is
 * not taken, or after one whose `#ENDIF` is missing. They have no `#SWITCH` or `#CONDITIONAL`.
 */
export function isControlFlowActive(stack: ReadonlyArray<ControlFlowFrame>): boolean {
  return areBranchesActive(stack, true);
}

function areBranchesActive(stack: ReadonlyArray<ControlFlowFrame>, countConditional: boolean): boolean {
  let insideIf = false;
  for (let index = stack.length - 1; index >= 0; index -= 1) {
    const frame = stack[index]!;
    if (frame.type === 'random' || (frame.type === 'conditional' && !countConditional)) continue;
    if (frame.type === 'if') {
      if (insideIf) continue;
      insideIf = true;
    }
    if (!frame.active) return false;
  }
  return true;
}

/**
 * Whether `entry` sets the length of a measure that has begun when the `#CONDITIONAL` block it is in is evaluated. The
 * measure keeps its length: the decision cannot resize what was played.
 */
export function resizesBegunMeasure(stack: ReadonlyArray<ControlFlowFrame>, entry: ActiveControlFlowEntry): boolean {
  if (entry.kind !== 'object' || entry.measureLength === undefined) return false;
  const frame = getCurrentFrame(stack, 'conditional');
  return frame !== undefined && entry.measure < frame.measure;
}

/** The value of the innermost `#RANDOM` / `#SETRANDOM` frame, which `#IF` / `#ELSEIF` compare with. */
function getCurrentRandomValue(stack: ReadonlyArray<ControlFlowFrame>): number | undefined {
  return getCurrentFrame(stack, 'random')?.value;
}

/**
 * The innermost frame of a kind: `#IF` / `#ELSEIF` compare with the innermost `#RANDOM`, `#ELSE` / `#ELSEIF` act on the
 * innermost `#IF`, and `#CASE` / `#DEF` / `#SKIP` on the innermost `#SWITCH`.
 */
export function getCurrentFrame(stack: ReadonlyArray<ControlFlowFrame>, type: 'random'): RandomControlFrame | undefined;
export function getCurrentFrame(stack: ReadonlyArray<ControlFlowFrame>, type: 'if'): IfControlFrame | undefined;
export function getCurrentFrame(stack: ReadonlyArray<ControlFlowFrame>, type: 'switch'): SwitchControlFrame | undefined;
export function getCurrentFrame(
  stack: ReadonlyArray<ControlFlowFrame>,
  type: 'conditional',
): ConditionalControlFrame | undefined;
export function getCurrentFrame(
  stack: ReadonlyArray<ControlFlowFrame>,
  type: ControlFlowFrame['type'],
): ControlFlowFrame | undefined {
  for (let index = stack.length - 1; index >= 0; index -= 1) {
    const frame = stack[index]!;
    if (frame.type === type) {
      return frame;
    }
  }
  return undefined;
}

/** `#ENDIF` / `#ENDRANDOM` / `#ENDSW` remove the innermost frame of their kind, wherever it is on the stack. */
export function removeCurrentFrame(stack: ControlFlowFrame[], type: ControlFlowFrame['type']): void {
  for (let index = stack.length - 1; index >= 0; index -= 1) {
    if (stack[index]!.type === type) {
      stack.splice(index, 1);
      return;
    }
  }
}

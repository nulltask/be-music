/**
 * KaleidBeat's `#CONDITIONAL` blocks: branches picked during play from values of the play so far.
 *
 * ```text
 * #CONDITIONAL 65.5
 * #WHEN MISS>=100
 * #06611:00AA00AA
 * #ELSEWHEN GAUGE<30
 * #06611:AA000000
 * #DEFAULT
 * #06611:AAAAAAAA
 * #ENDCONDITIONAL
 * ```
 *
 * The block is evaluated when the play reaches its measure (the fraction is the position in the measure). The branches
 * are tried from the top and the first whose condition holds is taken; `#DEFAULT` always holds. bmson's
 * `conditional_blocks` carry the same conditions (`"when"`) and default (`"default": true`).
 */

/** A value a condition reads. Judgment names count judgments; `MISS` is the BP; `AUTO` is 1 under full AUTO. */
export type ConditionalVariable =
  | 'SCORE'
  | 'RATE'
  | 'COMBO'
  | 'MAXCOMBO'
  | 'PGREAT'
  | 'GREAT'
  | 'GOOD'
  | 'BAD'
  | 'POOR'
  | 'MISS'
  | 'GAUGE'
  | 'LAMP'
  | 'AUTO';

export type ConditionalOperator = '>' | '>=' | '<' | '<=' | '==' | '!=';

export interface ConditionalCondition {
  readonly variable: ConditionalVariable;
  readonly operator: ConditionalOperator;
  readonly value: number;
}

/** The values a condition reads at the moment its block is evaluated. */
export type ConditionalPlayState = Readonly<Record<ConditionalVariable, number>>;

export interface ConditionalBranch {
  /** A `#WHEN` / `#ELSEWHEN` branch's condition as written; absent on the `#DEFAULT` branch. */
  readonly when?: string;
  readonly default?: true;
}

export interface ConditionalBlock {
  /** Where the block is evaluated, in measures: the integer part is the measure, the fraction the position in it. */
  readonly measure: number;
  readonly branches: readonly ConditionalBranch[];
}

const VARIABLES = new Set<string>([
  'SCORE',
  'RATE',
  'COMBO',
  'MAXCOMBO',
  'PGREAT',
  'GREAT',
  'GOOD',
  'BAD',
  'POOR',
  'MISS',
  'GAUGE',
  'LAMP',
  'AUTO',
]);

const CONDITION_PATTERN = /^\s*([A-Za-z]+)\s*(>=|<=|==|!=|>|<)\s*([-+]?(?:\d+(?:\.\d*)?|\.\d+))\s*$/u;

/** Reads a condition such as `MISS>=100` or `RATE < 85.5`; the variable's case does not matter. */
export function parseConditionalCondition(text: string): ConditionalCondition | undefined {
  const match = CONDITION_PATTERN.exec(text);
  if (match === null) return undefined;
  const variable = match[1]!.toUpperCase();
  if (!VARIABLES.has(variable)) return undefined;
  const value = Number(match[3]);
  if (!Number.isFinite(value)) return undefined;
  return { variable: variable as ConditionalVariable, operator: match[2] as ConditionalOperator, value };
}

export function evaluateConditionalCondition(condition: ConditionalCondition, state: ConditionalPlayState): boolean {
  const actual = state[condition.variable];
  switch (condition.operator) {
    case '>':
      return actual > condition.value;
    case '>=':
      return actual >= condition.value;
    case '<':
      return actual < condition.value;
    case '<=':
      return actual <= condition.value;
    case '==':
      return actual === condition.value;
    case '!=':
      return actual !== condition.value;
  }
}

/**
 * The index of the branch `block` takes under `state`: the first branch from the top whose condition holds, the
 * default branch always holding. A condition that cannot be read never holds. A block without a default branch whose
 * conditions all fail takes no branch (`undefined`).
 */
export function selectConditionalBranch(block: ConditionalBlock, state: ConditionalPlayState): number | undefined {
  for (let index = 0; index < block.branches.length; index += 1) {
    const branch = block.branches[index]!;
    if (branch.default === true) return index;
    const condition = branch.when === undefined ? undefined : parseConditionalCondition(branch.when);
    if (condition !== undefined && evaluateConditionalCondition(condition, state)) return index;
  }
  return undefined;
}

/** The index of `block`'s first default branch, which is played before the block is evaluated and counted for TOTAL. */
export function findConditionalDefaultBranch(block: ConditionalBlock): number | undefined {
  const index = block.branches.findIndex((branch) => branch.default === true);
  return index < 0 ? undefined : index;
}

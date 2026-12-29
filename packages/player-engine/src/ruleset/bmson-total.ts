import type { RulesetChartFacts } from './facts.ts';

/** Default native compatibility, or bmson 1.0.0's explicit zero-total no-recovery rule. */
export type BmsonTotalMode = 'beatoraja' | 'spec';

/** Whether the selected policy disables recovery: bmson's TOTAL is a percentage, in a mixed NONSTOP chart too. */
export function isBmsonRecoveryDisabled(
  facts: Pick<RulesetChartFacts, 'total'>,
  mode: BmsonTotalMode | undefined,
): boolean {
  return mode === 'spec' && facts.total?.unit === 'percent' && facts.total.value === 0;
}

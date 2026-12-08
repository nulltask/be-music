export interface ProgressInput {
  /** How much is done, in the same unit as `max`. */
  value: number;
  /** How much there is in all. A bar with nothing to count is empty. */
  max: number;
  /** What the bar counts, for assistive technology. */
  label?: string;
}

/**
 * The bar's numbers: the value held within `0..max`, and the filled share as a CSS width. A non-finite or negative
 * input counts as nothing, so a bar never overflows or runs backwards.
 */
export function resolveProgress(input: ProgressInput): { value: number; max: number; width: string } {
  const max = Number.isFinite(input.max) && input.max > 0 ? input.max : 0;
  const value = Number.isFinite(input.value) ? Math.min(Math.max(input.value, 0), max) : 0;
  const percent = max === 0 ? 0 : Math.round((value / max) * 10000) / 100;
  return { value, max, width: `${percent}%` };
}

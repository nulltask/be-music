import type { BeMusicJSON } from '@be-music/chart-source';

/**
 * The chart's TOTAL as its source has it: an absolute gauge TOTAL (`#TOTAL`), or a percentage of the player's default
 * (bmson `info.total`). Neither converts to the other exactly, since the default depends on the ruleset and on how it
 * counts long notes, so an output only gets the TOTAL its format can say. A v0.21 bmson and a stitched course may have an
 * absolute one in `bmson.info` (`totalUnit`).
 */
export function chartTotalForOutput(json: BeMusicJSON): { value: number; unit: 'absolute' | 'percent' } | undefined {
  const { info } = json.bmson;
  const authored = typeof info.total === 'number' && Number.isFinite(info.total) ? info.total : undefined;
  const value = authored ?? json.metadata.total;
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const isBmsonTotal = authored !== undefined || json.sourceFormat === 'bmson';
  return { value, unit: info.totalUnit ?? (isBmsonTotal ? 'percent' : 'absolute') };
}

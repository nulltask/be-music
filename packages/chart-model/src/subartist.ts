import type { BeMusicJSON } from '@be-music/chart-source';

/**
 * The sub-artist line a BMS chart declares: `#SUBARTIST`, else `#MAKER`, which KaleidBeat reads the same way. Both are
 * kept in `metadata.extras`; `undefined` when the chart declares neither.
 */
export function resolveBMSSubartist(json: BeMusicJSON): string | undefined {
  // A partial document (a test fixture, a hand-made chart) may carry no `extras` at all.
  const extras: Readonly<Record<string, string>> = json.metadata.extras ?? {};
  const { SUBARTIST: subartist, MAKER: maker } = extras;
  if (subartist !== undefined && subartist.length > 0) return subartist;
  if (maker !== undefined && maker.length > 0) return maker;
  return undefined;
}

/** Two visible channel banks, each with lane codes 1–9 and A–Z. */
export const MAX_GENERIC_BMSON_KEYS = 70;

/**
 * The most keys a compact generic keyboard has: few enough to read by colour. A compact one tells its keys apart by tone
 * and the built-in playfield gives it lanes as wide as a 7 KEY side allows; one with more keys has all its keys white, in
 * equal lanes across the keyboard modes' span.
 */
export const MAX_COMPACT_GENERIC_KEYS = 8;

export type GenericBmsonPlayVariant = `generic-${number}`;

/**
 * The key count of a `generic-Nkeys` hint with 1–70 keys; undefined for any other hint. A malformed or out-of-range
 * `generic-` hint is an unknown hint like any other, so the chart is read as `beat-7k` where its lanes fit, as beatoraja
 * reads an unsupported `mode_hint` (BMSONDecoder warns and uses BEAT_7K).
 */
export function resolveGenericBmsonKeyCount(modeHint: unknown): number | undefined {
  if (typeof modeHint !== 'string') return undefined;
  const match = /^generic-(\d+)keys?$/.exec(modeHint.trim());
  if (!match) return undefined;
  const count = Number(match[1]);
  return Number.isSafeInteger(count) && count >= 1 && count <= MAX_GENERIC_BMSON_KEYS ? count : undefined;
}

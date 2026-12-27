const BASE62_DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** Base-62 object keys a stitched chart can name (`01`-`zz`), the most a two-character key reaches. */
export const NONSTOP_KEY_SPACE: number = 62 * 62 - 1;

/** The base-62 object key of `value`, at least two characters (`01`, `zz`, and longer past {@link NONSTOP_KEY_SPACE}). */
export function encodeNonstopKey(value: number): string {
  let key = '';
  let rest = value;
  do {
    key = BASE62_DIGITS[rest % 62]! + key;
    rest = Math.floor(rest / 62);
  } while (rest > 0);
  return key.padStart(2, '0');
}

/**
 * Hands out two-character base-62 object keys (`01`, `02`, … `zz`) for one resource table of a stitched chart, one per
 * distinct source key of each stage. Returns `undefined` once the key space is used up.
 */
export class NonstopKeyAllocator {
  private readonly unlimited: boolean;
  constructor(unlimited = false) {
    this.unlimited = unlimited;
  }

  private next = 1;
  private readonly keys = new Map<string, string>();

  /** The stitched key for `sourceKey` of `stage`, allocating it on first use. */
  keyFor(stage: number, sourceKey: string): string | undefined {
    const id = `${stage}:${sourceKey}`;
    const known = this.keys.get(id);
    if (known !== undefined) return known;
    if (!this.unlimited && this.next > NONSTOP_KEY_SPACE) return undefined;
    const key = encodeNonstopKey(this.next);
    this.next += 1;
    this.keys.set(id, key);
    return key;
  }

  /** A fresh key not tied to a source key (stitched STOP lengths). */
  fresh(): string | undefined {
    return this.keyFor(-1, String(this.next));
  }
}

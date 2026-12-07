/**
 * UUID version 7 (RFC 9562 §5.7): a 48-bit Unix millisecond timestamp, then random bits. Registry identifiers use it so
 * that they sort by creation time. The caller passes the time and the random bytes, so the function is deterministic
 * and runs anywhere; a Worker passes `Date.now()` and `crypto.getRandomValues(new Uint8Array(10))`.
 */

/** Random bytes `createUUIDv7` consumes: 74 random bits, rounded up. */
export const UUID_V7_RANDOM_BYTES = 10;

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAX_UNIX_MS = 2 ** 48 - 1;

/** A lower-case, hyphenated UUID v7 for `unixMs` built from 10 random bytes. */
export function createUUIDv7(unixMs: number, random: Uint8Array): string {
  if (!Number.isSafeInteger(unixMs) || unixMs < 0 || unixMs > MAX_UNIX_MS) {
    throw new RangeError('a UUID v7 timestamp is a 48-bit nonnegative integer of milliseconds');
  }
  if (random.length < UUID_V7_RANDOM_BYTES) {
    throw new RangeError(`a UUID v7 needs ${UUID_V7_RANDOM_BYTES} random bytes`);
  }
  const bytes = new Uint8Array(16);
  let time = unixMs;
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = time % 256;
    time = Math.floor(time / 256);
  }
  bytes.set(random.subarray(0, UUID_V7_RANDOM_BYTES), 6);
  bytes[6] = 0x70 | (bytes[6]! & 0x0f);
  bytes[8] = 0x80 | (bytes[8]! & 0x3f);
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The Unix millisecond timestamp of a UUID v7, or `undefined` for anything else. */
export function readUUIDv7Time(uuid: string): number | undefined {
  if (!UUID_V7.test(uuid)) {
    return undefined;
  }
  return Number.parseInt(uuid.slice(0, 8) + uuid.slice(9, 13), 16);
}

/**
 * LR2's `channelConvert` (OpenLR2 `LR2f.cpp` L25684): object channel → conversion case, `0` dropping the channel and
 * `0x3c` keeping it. Only whether a channel survives, and whether it becomes a visible note, matters here.
 */
const CHANNEL_CONVERT = [
  0x00, 0x3c, 0x3c, 0x3c, 0x3c, 0x3c, 0x3c, 0x3c, 0x3c, 0x3c, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08,
  0x09, 0x00, 0x3c, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x00, 0x0f, 0x10, 0x00, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17,
  0x18, 0x19, 0x00, 0x3c, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x00, 0x1f, 0x20, 0x00, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26,
  0x27, 0x28, 0x29, 0x00, 0x3c, 0x2a, 0x2b, 0x2c, 0x2d, 0x2e, 0x00, 0x2f, 0x30,
];
/** Conversion cases that drop the channel outside PMS: the free zones `17` / `37` / `57` and the mine `D7`. */
const NON_PMS_DROPPED_CASES = new Set([7, 23, 39, 50]);
const MINE_DROPPED = new Set([130, 140, 147]);

/** What LR2 makes of an object: a visible note of a 1P / 2P key lane (long notes included), or anything else it keeps. */
export type LR2ObjectKind = 'note' | 'other';

/**
 * What LR2's loader makes of the objects of a BMS channel, or `undefined` when it drops them. `pms` is a `.pms` chart,
 * which LR2 reads with the PMS channel table. `02` and `03` are read apart and count as dropped.
 */
export function readLR2ObjectKind(channel: string, pms: boolean): LR2ObjectKind | undefined {
  const number = lr2ChannelNumber(channel);
  if (number === undefined || !isLR2Object(number, pms)) return undefined;
  const bank = Math.floor(number / 10);
  // LR2 ops 10-29 / 50-69.
  return number % 10 !== 0 && (bank === 1 || bank === 2 || bank === 5 || bank === 6) ? 'note' : 'other';
}

/**
 * How LR2's loader reads a two-character object channel: its number (`hex(first) × 10 + digit(second)`, so `D1` is
 * 131), or `undefined` when LR2 skips the line (a second character that is not a digit, or a first one that is not hex).
 */
function lr2ChannelNumber(channel: string): number | undefined {
  if (channel.length !== 2) return undefined;
  const first = Number.parseInt(channel[0]!, 16);
  const second = channel.charCodeAt(1) - 0x30;
  if (!Number.isInteger(first) || second < 0 || second > 9) return undefined;
  return first * 10 + second;
}

/** Whether LR2 keeps an object on a channel (its converted channel is above 0). */
function isLR2Object(number: number, pms: boolean): boolean {
  if (number === 2 || number === 3) return false;
  if (number >= 150) return true;
  if (MINE_DROPPED.has(number)) return false;
  if (number >= 130) return pms || number !== 137;
  const convert = CHANNEL_CONVERT[number];
  if (convert === undefined) return true;
  if (convert === 0) return false;
  return pms || !NON_PMS_DROPPED_CASES.has(convert);
}

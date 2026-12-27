/**
 * The first one or two bytes of a WAV filename in hex, where its text alone tells them: every encoding LR2 supports
 * writes an ASCII character as itself. `undefined` for an empty name and for any other spelling, whose bytes only the
 * file holds (`bms.wavNameBytePrefixes`).
 */
export function wavNameBytePrefixOfText(name: string): string | undefined {
  if (name.length === 0) return undefined;
  const first = name.charCodeAt(0);
  if (first > 0x7f) return undefined;
  if (name.length === 1) return hexOfByte(first);
  const second = name.charCodeAt(1);
  return second > 0x7f ? undefined : hexOfByte(first) + hexOfByte(second);
}

function hexOfByte(byte: number): string {
  return byte.toString(16).padStart(2, '0');
}

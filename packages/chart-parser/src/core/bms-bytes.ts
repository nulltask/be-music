import { wavNameBytePrefixOfText } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { decodeBMSText } from './bms-text-decode.ts';
import { parseBMS, type ParseBMSOptions } from './parser.ts';

const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;
/** Bytes of a `#WAVxx ` line before the filename; any character may stand for the space. */
const WAV_NAME_OFFSET = 7;
const WAV_LINE = /^#WAV(?!CMD\s)[0-9A-Z]{2}[ -~](.+)$/i;

/** Parse BMS bytes and retain filename byte prefixes needed by LR2's EXTRA sound families. */
export function parseBMSBytes(bytes: Uint8Array, options: ParseBMSOptions = {}): BeMusicJSON {
  const decoded = decodeBMSText(bytes);
  const chart = parseBMS(decoded.text, options);
  // LR2's byte-oriented loader does not read UTF-16 BMS. Never manufacture its
  // two-byte filename identity from a decoded Unicode spelling.
  if (decoded.encoding === 'utf-16le' || decoded.encoding === 'utf-16be') return chart;
  const prefixes = readWAVNameBytePrefixes(bytes, decoded.encoding === 'utf8' ? 'utf-8' : decoded.encoding);
  if (prefixes !== undefined) chart.bms.wavNameBytePrefixes = prefixes;
  return chart;
}

/**
 * The first two bytes in hex of each `#WAVxx` filename whose text, as `encoding` reads it, does not tell them
 * (`wavNameBytePrefixOfText`), by that text.
 */
function readWAVNameBytePrefixes(bytes: Uint8Array, encoding: string): Record<string, string> | undefined {
  const { starts, ends, size, plain } = findWAVLines(bytes);
  if (plain) return undefined;
  // A chart has hundreds of these lines. They are decoded in one call, joined by line feeds: each line is then
  // followed by a line end as in the file, so it reads as it does there.
  const joined = new Uint8Array(size + starts.length);
  let cursor = 0;
  for (let index = 0; index < starts.length; index += 1) {
    const end = ends[index]!;
    for (let at = starts[index]!; at < end; at += 1) {
      joined[cursor] = bytes[at]!;
      cursor += 1;
    }
    joined[cursor] = LINE_FEED;
    cursor += 1;
  }
  const lines = new TextDecoder(encoding).decode(joined).split('\n');
  const prefixes = new Map<string, string>();
  for (let index = 0; index < starts.length; index += 1) {
    const match = WAV_LINE.exec(lines[index]!);
    if (match === null) continue;
    const name = starts[index]! + WAV_NAME_OFFSET;
    const second = name + 1 < ends[index]! ? hexOfByte(bytes[name + 1]!) : '';
    const prefix = hexOfByte(bytes[name]!) + second;
    // The last line that spells a name decides its bytes.
    const spelling = match[1]!.trim();
    if (prefix === wavNameBytePrefixOfText(spelling)) prefixes.delete(spelling);
    else prefixes.set(spelling, prefix);
  }
  return prefixes.size === 0 ? undefined : Object.fromEntries(prefixes);
}

interface WAVLines {
  /** Where each line starts and ends, without its line end. */
  readonly starts: readonly number[];
  readonly ends: readonly number[];
  /** Their total length. */
  readonly size: number;
  /** Whether the text of every filename tells its first two bytes, as in nearly every chart. */
  readonly plain: boolean;
}

/** The `#WAV` lines of a file long enough to name one. */
function findWAVLines(bytes: Uint8Array): WAVLines {
  const starts: number[] = [];
  const ends: number[] = [];
  let size = 0;
  let plain = true;
  const length = bytes.length;
  let start = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  while (start < length) {
    let end = start;
    while (end < length && bytes[end] !== LINE_FEED && bytes[end] !== CARRIAGE_RETURN) end += 1;
    const name = start + WAV_NAME_OFFSET;
    if (name < end && startsWithWAV(bytes, start)) {
      starts.push(start);
      ends.push(end);
      size += end - start;
      plain &&= isASCIIGraphic(bytes[name]!) && (name + 1 === end || isASCIIGraphic(bytes[name + 1]!));
    }
    // The line feed of a CRLF then reads as an empty line.
    start = end + 1;
  }
  return { starts, ends, size, plain };
}

/**
 * Whether `byte` is a printable ASCII character other than the space, which trimming a filename removes. A Shift_JIS
 * decoder may read a control character as another one.
 */
function isASCIIGraphic(byte: number): boolean {
  return byte > 0x20 && byte < 0x7f;
}

/** Whether `#WAV`, in either case, stands at `at`. */
function startsWithWAV(bytes: Uint8Array, at: number): boolean {
  return (
    bytes[at] === 0x23 &&
    (bytes[at + 1]! | 0x20) === 0x77 &&
    (bytes[at + 2]! | 0x20) === 0x61 &&
    (bytes[at + 3]! | 0x20) === 0x76
  );
}

function hexOfByte(byte: number): string {
  return byte < 0x10 ? `0${byte.toString(16)}` : byte.toString(16);
}

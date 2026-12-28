// JSON skin parsing.
//
// beatoraja reads `.json` skins with libGDX's permissive reader, so skins in the wild carry comments, trailing and
// missing commas, and sometimes unquoted keys. We rewrite those to strict JSON before handing the text to `JSON.parse`.

import { normalizeBeatorajaSkinCustomNumbers, normalizeBeatorajaSkinCustomOffsets } from './types.ts';
import type { BeatorajaSkin, BeatorajaSkinHeader } from './types.ts';

/**
 * Parse a beatoraja JSON skin file into a typed tree. Throws on syntax errors; callers wrap that into their own
 * load-failure surface (consistent with the Lua evaluator's Result-typed error).
 */
export function parseBeatorajaSkinJSON(source: Uint8Array | string): BeatorajaSkin {
  return parseLoose(source, skinObject);
}

/** Parses a file a JSON skin includes: a list of entries or one object, as loosely written as the skin itself. */
export function parseBeatorajaIncludedJSON(source: Uint8Array | string): unknown {
  return parseLoose(source, (value) => {
    if (typeof value !== 'object' || value === null) throw new Error('not a JSON object or array');
    return value;
  });
}

/**
 * A skin file's text: UTF-8 when its bytes are, else Shift_JIS. beatoraja reads it in the platform's encoding (a plain
 * `FileReader`), so a skin written on Japanese Windows may be either.
 */
function decodeSkinText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('shift_jis').decode(bytes);
  }
}

/** Parses JSON written for libGDX's reader. `check` refuses what bare words alone can make of any text file. */
function parseLoose<T>(source: Uint8Array | string, check: (value: unknown) => T): T {
  const text = typeof source === 'string' ? source : decodeSkinText(source);
  const sanitized = relaxBeatorajaJSON(text);
  try {
    return check(JSON.parse(sanitized));
  } catch (error) {
    // Bare keys and values are rare, so only a skin that failed pays for the second rewrite. A skin that is really
    // broken keeps the first error, whose position is closer to the author's text.
    try {
      return check(JSON.parse(quoteBareTokens(sanitized)));
    } catch {
      throw error;
    }
  }
}

/** Bare words make a string of any text file, so a skin that is no object is an error, not an empty skin. */
function skinObject(value: unknown): BeatorajaSkin {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('not a JSON object');
  return value as BeatorajaSkin;
}

/**
 * Parses a JSON skin and returns its header without the main rendering arrays.
 */
export function parseBeatorajaSkinJSONHeader(source: Uint8Array | string): BeatorajaSkinHeader {
  return headerFromBeatorajaSkinJSON(parseBeatorajaSkinJSON(source));
}

/** A copy of parsed JSON that shares nothing with it. `structuredClone` takes several times as long. */
export function copyJSON<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) return value.map(copyJSON) as T;
  const copy = { ...value };
  for (const name in copy) {
    const field = copy[name];
    if (typeof field === 'object' && field !== null) copy[name] = copyJSON(field);
  }
  return copy;
}

/** Extracts a header from a JSON skin that has already been parsed. */
export function headerFromBeatorajaSkinJSON(skin: BeatorajaSkin): BeatorajaSkinHeader {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const {
    source: _src,
    font: _font,
    image: _img,
    value: _val,
    text: _txt,
    slider: _sl,
    destination: _dst,
    ...header
  } = skin;
  return {
    ...header,
    offset: normalizeBeatorajaSkinCustomOffsets((header as Readonly<Record<string, unknown>>).offset, skin.type),
    number: normalizeBeatorajaSkinCustomNumbers((header as Readonly<Record<string, unknown>>).number),
  } as BeatorajaSkinHeader;
}

/**
 * Relax a beatoraja JSON skin source into something `JSON.parse` will accept. The reference theme's `play*.json`
 * deviates from RFC 8259 in the first three ways, verified against the bundled fixtures:
 *
 * 1. **Trailing commas** before `]` / `}` (e.g. `play5.json`'s property item array ends with `…},]`).
 * 2. **Missing commas** between adjacent objects or arrays — `}\n\t{` is accepted by beatoraja's parser as if a `,`
 *    had been written. This shows up in `play24.json` line 715 (`{...]}\n\t{...}` between `#15` and `notes`).
 * 3. **Doubled-open brace typo** `{{` in value position — `play5.json` line 307 emits
 *    `"value": {{"x":20, "y":140, ...}}` where the second `{` is a literal author typo (the matching close is
 *    NOT doubled — the `}}` at the end closes both the value object and the surrounding entry object as
 *    intended). libgdx's permissive parser silently drops the extra `{`; we mirror that by skipping the FIRST
 *    of any `{{` pair (and only the first — the closes already balance once that one is gone).
 *
 * 4. **Comments** (`//` and `/* … *\/`), which community skins use to switch entries off.
 *
 * We fix them by walking the source character-by-character with a tiny state machine that tracks string boundaries.
 * Unquoted keys and values are left as they are; {@link parseBeatorajaSkinJSON} quotes them when strict parsing fails.
 */
export function relaxBeatorajaJSON(source: string): string {
  // Untouched runs are copied as slices: `start` is where the pending run begins, and an edit flushes it.
  let result = '';
  let start = 0;
  const length = source.length;
  for (let i = 0; i < length; i += 1) {
    const code = source.charCodeAt(i);
    // Whitespace, digits, `:` and `[` are most of what stands outside strings, and nothing here acts on them.
    if (code <= 0x20 || (code >= 0x30 && code <= OPEN_BRACKET)) continue;
    if (code === QUOTE) {
      // Skip to the closing quote; nothing inside a string is relaxed.
      for (i += 1; i < length; i += 1) {
        const inner = source.charCodeAt(i);
        if (inner === BACKSLASH) i += 1;
        else if (inner === QUOTE) break;
      }
      continue;
    }
    if (code === SLASH) {
      const end = commentEnd(source, i);
      if (end !== -1) {
        result += `${source.slice(start, i)} `;
        start = end;
        i = end - 1;
      }
      continue;
    }
    if (code !== COMMA && code !== OPEN_BRACE && !isClose(code)) continue;
    // What these need depends on the character after them, past whitespace and comments.
    const after = skipWhitespace(source, i + 1);
    const next = after < length && source.charCodeAt(after) === SLASH ? peekNonWhitespace(source, after) : after;
    // No character is -1; reading past the end would make this a floating-point number.
    const nextCode = next >= 0 && next < length ? source.charCodeAt(next) : -1;
    if (code === COMMA) {
      // Trailing-comma drop: before a `]`/`}`, swallow the comma.
      if (isClose(nextCode)) {
        result += source.slice(start, i);
        start = i + 1;
      }
    } else if (code === OPEN_BRACE) {
      // `{{` doubled-open typo: when the next non-whitespace character is another `{`, drop THIS one
      // (the outer of the pair) — `play5.json` line 307 has `"value": {{"x":20, …}},` where the
      // matching `}}` only closes the entry + value pair, NOT the typo `{`. So eliding the typo open
      // alone leaves the close braces correctly balanced. Skipping the SECOND `{` instead (which the
      // earlier draft did via a stack) would make the relaxer also drop a real close brace later, and
      // a depth-balanced object falls out unclosed.
      if (nextCode === OPEN_BRACE) {
        result += source.slice(start, i);
        start = i + 1;
      }
    } else if (startsNewElement(nextCode)) {
      // Missing-comma insert: the next non-whitespace character starts a new value, so inject a `,`.
      result += `${source.slice(start, i + 1)},`;
      start = i + 1;
    }
    i = after - 1;
  }
  return start === 0 ? source : result + source.slice(start);
}

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const COMMA = 0x2c;
const OPEN_BRACE = 0x7b;
const OPEN_BRACKET = 0x5b;
const SLASH = 0x2f;
const ASTERISK = 0x2a;
const NEWLINE = 0x0a;

function isClose(code: number): boolean {
  return code === 0x7d || code === 0x5d;
}

/** The index just past the comment that starts at `index`, or -1 when no comment starts there. */
function commentEnd(source: string, index: number): number {
  const kind = source.charCodeAt(index + 1);
  if (kind === SLASH) {
    let end = index + 2;
    while (end < source.length && source.charCodeAt(end) !== NEWLINE) end += 1;
    return end;
  }
  if (kind !== ASTERISK) return -1;
  const close = source.indexOf('*/', index + 2);
  return close === -1 ? source.length : close + 2;
}

function isWhitespace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === NEWLINE || code === 0x0d;
}

/** The first index from `from` that holds no whitespace, or the end. */
function skipWhitespace(source: string, from: number): number {
  let index = from;
  while (index < source.length && isWhitespace(source.charCodeAt(index))) index += 1;
  return index;
}

/** The next character that is neither whitespace nor part of a comment. */
function peekNonWhitespace(source: string, from: number): number {
  for (let i = from; i < source.length; i += 1) {
    const c = source.charCodeAt(i);
    if (isWhitespace(c)) continue;
    const end = c === SLASH ? commentEnd(source, i) : -1;
    if (end === -1) return i;
    i = end - 1;
  }
  return -1;
}

function startsNewElement(code: number): boolean {
  if (code === OPEN_BRACE || code === OPEN_BRACKET || code === QUOTE) return true;
  // Numeric / sign starters.
  if ((code >= 0x30 && code <= 0x39) || code === 0x2d || code === 0x2b) return true;
  // Bare keywords (`true`, `false`, `null`) — rarely seen in skins, but cheap to honor.
  return (code >= 0x61 && code <= 0x7a) || (code >= 0x41 && code <= 0x5a);
}

// A string, a structural character, or a bare run. libGDX ends a bare name at `:` and a bare value at a line end, `,`
// or a closer, so a bare run may hold spaces.
const LOOSE_TOKEN = /"(?:[^"\\]|\\[\s\S])*"|[{}[\],:]|[^\s"{}[\],:][^{}[\],:\r\n]*/gu;
const LOOSE_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/u;

/** Quotes bare keys and values, adds the commas a line break stands for, and escapes raw line breaks in strings. */
function quoteBareTokens(source: string): string {
  const tokens = source.match(LOOSE_TOKEN) ?? [];
  let result = '';
  let afterValue = false;
  tokens.forEach((token, index) => {
    if (token === ',' || token === ':') {
      result += token;
      afterValue = false;
      return;
    }
    if (token === '}' || token === ']') {
      result += token;
      afterValue = true;
      return;
    }
    if (afterValue) result += ',';
    if (token === '{' || token === '[') {
      result += token;
      afterValue = false;
      return;
    }
    result += token.startsWith('"') ? escapeControls(token) : strictScalar(token.trimEnd(), tokens[index + 1] === ':');
    afterValue = true;
  });
  return result;
}

function strictScalar(token: string, isKey: boolean): string {
  if (!isKey) {
    if (token === 'true' || token === 'false' || token === 'null') return token;
    // `007`, `+1` and `.5` are numbers for libGDX and errors for JSON.
    if (LOOSE_NUMBER.test(token)) return String(Number(token));
  }
  return JSON.stringify(token);
}

function escapeControls(text: string): string {
  // oxlint-disable-next-line no-control-regex -- JSON rejects exactly these characters inside a string.
  return text.replace(/[\u0000-\u001f]/gu, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

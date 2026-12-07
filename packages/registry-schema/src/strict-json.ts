/**
 * A JSON parser for documents that are hashed and validated: RFC 8259 grammar, plus the I-JSON (RFC 7493) rules that
 * RFC 8785 canonicalization relies on. It refuses duplicate object keys and lone surrogates, which `JSON.parse` lets
 * through, and returns objects without a prototype so that a `__proto__` key stays an ordinary key.
 */

export type StrictJSONErrorCode = 'INVALID_JSON' | 'DUPLICATE_KEY' | 'LONE_SURROGATE' | 'TOO_DEEP';

export type StrictJSONResult =
  | { ok: true; value: unknown }
  | { ok: false; code: StrictJSONErrorCode; offset: number; message: string };

/** Nesting deeper than this is refused rather than risking the call stack. */
export const STRICT_JSON_MAX_DEPTH = 128;

class ParseFailure {
  readonly code: StrictJSONErrorCode;
  readonly offset: number;
  readonly message: string;

  constructor(code: StrictJSONErrorCode, offset: number, message: string) {
    this.code = code;
    this.offset = offset;
    this.message = message;
  }
}

/** Parses `text` as strict JSON; see the module comment for what it refuses beyond `JSON.parse`. */
export function parseStrictJSON(text: string): StrictJSONResult {
  const parser = new Parser(text);
  try {
    parser.skipWhitespace();
    const value = parser.parseValue(0);
    parser.skipWhitespace();
    if (parser.offset !== text.length) {
      return { ok: false, code: 'INVALID_JSON', offset: parser.offset, message: 'unexpected text after the value' };
    }
    return { ok: true, value };
  } catch (error) {
    if (error instanceof ParseFailure) {
      return { ok: false, code: error.code, offset: error.offset, message: error.message };
    }
    throw error;
  }
}

class Parser {
  offset = 0;
  private readonly text: string;

  constructor(text: string) {
    this.text = text;
  }

  skipWhitespace(): void {
    const text = this.text;
    while (this.offset < text.length) {
      const code = text.charCodeAt(this.offset);
      if (code !== 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
        return;
      }
      this.offset += 1;
    }
  }

  parseValue(depth: number): unknown {
    const char = this.text[this.offset];
    switch (char) {
      case '{':
        return this.parseObject(depth + 1);
      case '[':
        return this.parseArray(depth + 1);
      case '"':
        return this.parseString();
      case 't':
        return this.parseLiteral('true', true);
      case 'f':
        return this.parseLiteral('false', false);
      case 'n':
        return this.parseLiteral('null', null);
      default:
        if (char === '-' || (char !== undefined && char >= '0' && char <= '9')) {
          return this.parseNumber();
        }
        throw this.fail(
          'INVALID_JSON',
          char === undefined ? 'unexpected end of input' : `unexpected ${JSON.stringify(char)}`,
        );
    }
  }

  private parseObject(depth: number): Record<string, unknown> {
    this.checkDepth(depth);
    this.offset += 1;
    const object: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    this.skipWhitespace();
    if (this.text[this.offset] === '}') {
      this.offset += 1;
      return object;
    }
    for (;;) {
      if (this.text[this.offset] !== '"') {
        throw this.fail('INVALID_JSON', 'expected a string key');
      }
      const keyOffset = this.offset;
      const key = this.parseString();
      if (Object.hasOwn(object, key)) {
        throw new ParseFailure('DUPLICATE_KEY', keyOffset, `duplicate key ${JSON.stringify(key)}`);
      }
      this.skipWhitespace();
      this.expect(':');
      this.skipWhitespace();
      object[key] = this.parseValue(depth);
      this.skipWhitespace();
      const separator = this.text[this.offset];
      this.offset += 1;
      if (separator === '}') {
        return object;
      }
      if (separator !== ',') {
        this.offset -= 1;
        throw this.fail('INVALID_JSON', "expected ',' or '}'");
      }
      this.skipWhitespace();
    }
  }

  private parseArray(depth: number): unknown[] {
    this.checkDepth(depth);
    this.offset += 1;
    const array: unknown[] = [];
    this.skipWhitespace();
    if (this.text[this.offset] === ']') {
      this.offset += 1;
      return array;
    }
    for (;;) {
      array.push(this.parseValue(depth));
      this.skipWhitespace();
      const separator = this.text[this.offset];
      this.offset += 1;
      if (separator === ']') {
        return array;
      }
      if (separator !== ',') {
        this.offset -= 1;
        throw this.fail('INVALID_JSON', "expected ',' or ']'");
      }
      this.skipWhitespace();
    }
  }

  private parseString(): string {
    const text = this.text;
    const start = this.offset;
    this.offset += 1;
    let value = '';
    let runStart = this.offset;
    for (;;) {
      if (this.offset >= text.length) {
        throw new ParseFailure('INVALID_JSON', start, 'unterminated string');
      }
      const code = text.charCodeAt(this.offset);
      if (code === 0x22) {
        value += text.slice(runStart, this.offset);
        this.offset += 1;
        break;
      }
      if (code < 0x20) {
        throw this.fail('INVALID_JSON', 'unescaped control character in a string');
      }
      if (code === 0x5c) {
        value += text.slice(runStart, this.offset);
        value += this.parseEscape();
        runStart = this.offset;
        continue;
      }
      this.offset += 1;
    }
    if (!isWellFormedUTF16(value)) {
      throw new ParseFailure('LONE_SURROGATE', start, 'a string contains a lone surrogate');
    }
    return value;
  }

  private parseEscape(): string {
    const escape = this.text[this.offset + 1];
    this.offset += 2;
    switch (escape) {
      case '"':
        return '"';
      case '\\':
        return '\\';
      case '/':
        return '/';
      case 'b':
        return '\b';
      case 'f':
        return '\f';
      case 'n':
        return '\n';
      case 'r':
        return '\r';
      case 't':
        return '\t';
      case 'u': {
        const hex = this.text.slice(this.offset, this.offset + 4);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
          throw this.fail('INVALID_JSON', 'invalid \\u escape');
        }
        this.offset += 4;
        return String.fromCharCode(Number.parseInt(hex, 16));
      }
      default:
        this.offset -= 2;
        throw this.fail('INVALID_JSON', 'invalid escape');
    }
  }

  private parseNumber(): number {
    const match = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
    match.lastIndex = this.offset;
    const found = match.exec(this.text);
    if (found === null) {
      throw this.fail('INVALID_JSON', 'invalid number');
    }
    const value = Number(found[0]);
    if (!Number.isFinite(value)) {
      throw this.fail('INVALID_JSON', 'number out of range');
    }
    this.offset += found[0].length;
    return value;
  }

  private parseLiteral<T>(literal: string, value: T): T {
    if (!this.text.startsWith(literal, this.offset)) {
      throw this.fail('INVALID_JSON', `expected ${literal}`);
    }
    this.offset += literal.length;
    return value;
  }

  private expect(char: string): void {
    if (this.text[this.offset] !== char) {
      throw this.fail('INVALID_JSON', `expected '${char}'`);
    }
    this.offset += 1;
  }

  private checkDepth(depth: number): void {
    if (depth > STRICT_JSON_MAX_DEPTH) {
      throw this.fail('TOO_DEEP', `nesting deeper than ${STRICT_JSON_MAX_DEPTH}`);
    }
  }

  private fail(code: StrictJSONErrorCode, message: string): ParseFailure {
    return new ParseFailure(code, this.offset, message);
  }
}

/** Whether `text` has no lone surrogate (`String.prototype.isWellFormed`, without needing the ES2024 lib). */
export function isWellFormedUTF16(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return false;
      }
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}
